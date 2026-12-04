// server/handlers/whiteboardHandler.js
// Quản lý Bảng vẽ cộng tác thời gian thực (Collaborative Whiteboard qua TCP/WebSocket)
// Hỗ trợ đa trang, vẽ nét, hình khối, văn bản, hoàn tác và đồng bộ trực tiếp giữa các thành viên cuộc gọi.

const { getSocketRateLimiter } = require('../core/rateLimiter');
const db = require('../database/db');

const MAX_PAGES = 30;
const MAX_ITEMS_PER_PAGE = 2000;
const MAX_PATH_POINTS = 5000;
const MAX_TEXT_LENGTH = 4000;
const MAX_IMAGE_DATA_URL_LEN = 3_600_000;
const MAX_BOARDS_IN_MEMORY = 500;
const EMPTY_BOARD_TTL_MS = 15 * 60 * 1000; // 15 minutes
const IDLE_BOARD_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours
const ALLOWED_BG_STYLES = new Set(['grid', 'lined', 'dots', 'blank']);
const ALLOWED_ITEM_KINDS = new Set(['path', 'shape', 'text', 'image']);

const roomBoards = new Map(); // key: boardId -> { pages: [{ id, bgStyle, items }], updatedAt }
const CURSOR_COLORS = [
  '#ef4444', // Red
  '#2563eb', // Blue
  '#10b981', // Emerald
  '#f59e0b', // Amber
  '#8b5cf6', // Violet
  '#ec4899', // Pink
  '#06b6d4', // Cyan
  '#f97316', // Orange
  '#6366f1', // Indigo
  '#059669'  // Teal
];
const socketCursorColors = new Map();
let nextColorIdx = 0;

function getSocketCursorColor(socketId) {
  if (!socketCursorColors.has(socketId)) {
    const color = CURSOR_COLORS[nextColorIdx % CURSOR_COLORS.length];
    nextColorIdx += 1;
    socketCursorColors.set(socketId, color);
  }
  return socketCursorColors.get(socketId);
}

function isValidRoomId(roomId) {
  return typeof roomId === 'string' && roomId.length >= 1 && roomId.length <= 128 && /^[a-zA-Z0-9_:-]+$/.test(roomId);
}

function isValidPageIndex(pageIndex, maxExclusive = MAX_PAGES) {
  return Number.isInteger(pageIndex) && pageIndex >= 0 && pageIndex < maxExclusive;
}

function sanitizeFiniteNumber(val, fallback = 0, min = -50000, max = 50000) {
  if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
  return Math.max(min, Math.min(max, val));
}

function sanitizeWhiteboardItem(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  if (typeof raw.kind !== 'string' || !ALLOWED_ITEM_KINDS.has(raw.kind)) return null;

  const id = typeof raw.id === 'string' && raw.id.trim()
    ? raw.id.trim().slice(0, 80)
    : `it_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

  const color = typeof raw.color === 'string' ? raw.color.trim().slice(0, 32) : '#111827';
  const alpha = sanitizeFiniteNumber(raw.alpha, 1, 0, 1);

  if (raw.kind === 'path') {
    if (!Array.isArray(raw.points) || raw.points.length === 0 || raw.points.length > MAX_PATH_POINTS) {
      return null;
    }
    const points = [];
    for (const pt of raw.points) {
      if (!pt || typeof pt.x !== 'number' || typeof pt.y !== 'number' || !Number.isFinite(pt.x) || !Number.isFinite(pt.y)) {
        return null;
      }
      points.push({
        x: sanitizeFiniteNumber(pt.x, 0),
        y: sanitizeFiniteNumber(pt.y, 0)
      });
    }
    return {
      id,
      kind: 'path',
      points,
      color,
      size: sanitizeFiniteNumber(raw.size, 2, 0.5, 64),
      alpha
    };
  }

  if (raw.kind === 'shape') {
    const shapeType = typeof raw.shapeType === 'string' ? raw.shapeType.trim().slice(0, 32) : 'rect';
    return {
      id,
      kind: 'shape',
      shapeType,
      x1: sanitizeFiniteNumber(raw.x1, 0),
      y1: sanitizeFiniteNumber(raw.y1, 0),
      x2: sanitizeFiniteNumber(raw.x2, 0),
      y2: sanitizeFiniteNumber(raw.y2, 0),
      color,
      size: sanitizeFiniteNumber(raw.size, 2, 0.5, 64),
      alpha
    };
  }

  if (raw.kind === 'text') {
    if (typeof raw.text !== 'string') return null;
    const text = raw.text.slice(0, MAX_TEXT_LENGTH);
    if (!text.trim()) return null;
    return {
      id,
      kind: 'text',
      text,
      x: sanitizeFiniteNumber(raw.x, 0),
      y: sanitizeFiniteNumber(raw.y, 0),
      color,
      fontSize: sanitizeFiniteNumber(raw.fontSize, 16, 8, 120),
      alpha
    };
  }

  if (raw.kind === 'image') {
    if (typeof raw.src !== 'string' || raw.src.length > MAX_IMAGE_DATA_URL_LEN) return null;
    if (!/^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(raw.src)) {
      return null;
    }
    const width = sanitizeFiniteNumber(raw.width, 160, 12, 4096);
    const height = sanitizeFiniteNumber(raw.height, 120, 12, 4096);
    return {
      id,
      kind: 'image',
      src: raw.src,
      x: sanitizeFiniteNumber(raw.x, 0),
      y: sanitizeFiniteNumber(raw.y, 0),
      width,
      height,
      naturalWidth: sanitizeFiniteNumber(raw.naturalWidth, width, 1, 8192),
      naturalHeight: sanitizeFiniteNumber(raw.naturalHeight, height, 1, 8192)
    };
  }

  return null;
}

function isBoardEmpty(board) {
  if (!board || !Array.isArray(board.pages)) return true;
  return board.pages.every((p) => !p || !Array.isArray(p.items) || p.items.length === 0);
}

function pruneExpiredBoards(io = null, now = Date.now(), emptyTtlMs = EMPTY_BOARD_TTL_MS, idleTtlMs = IDLE_BOARD_TTL_MS) {
  const adapterRooms = io && io.sockets && io.sockets.adapter ? io.sockets.adapter.rooms : null;
  let removedCount = 0;

  for (const [boardKey, board] of roomBoards.entries()) {
    const roomSet = adapterRooms ? adapterRooms.get(`wb_${boardKey}`) : null;
    const hasSubscribers = Boolean(roomSet && roomSet.size > 0);
    if (hasSubscribers) continue;

    const age = now - (board.updatedAt || 0);
    if ((isBoardEmpty(board) && age >= emptyTtlMs) || age >= idleTtlMs) {
      roomBoards.delete(boardKey);
      removedCount += 1;
    }
  }

  // Enforce global memory cap by evicting oldest idle boards without subscribers
  if (roomBoards.size > MAX_BOARDS_IN_MEMORY) {
    const entries = Array.from(roomBoards.entries()).sort((a, b) => (a[1].updatedAt || 0) - (b[1].updatedAt || 0));
    for (const [boardKey] of entries) {
      if (roomBoards.size <= MAX_BOARDS_IN_MEMORY) break;
      const roomSet = adapterRooms ? adapterRooms.get(`wb_${boardKey}`) : null;
      if (!roomSet || roomSet.size === 0) {
        roomBoards.delete(boardKey);
        removedCount += 1;
      }
    }
  }
  return removedCount;
}

const boardSaveTimers = new Map();
function scheduleBoardPersist(boardKey) {
  if (!boardKey || typeof db.saveWhiteboard !== 'function') return;
  if (boardSaveTimers.has(boardKey)) {
    clearTimeout(boardSaveTimers.get(boardKey));
  }
  const timer = setTimeout(() => {
    boardSaveTimers.delete(boardKey);
    const board = roomBoards.get(boardKey);
    if (board && Array.isArray(board.pages)) {
      db.saveWhiteboard(boardKey, board.pages);
    }
  }, 1500);
  if (typeof timer.unref === 'function') timer.unref();
  boardSaveTimers.set(boardKey, timer);
}

function ensureBoard(boardId, io = null) {
  if (!roomBoards.has(boardId)) {
    if (roomBoards.size >= MAX_BOARDS_IN_MEMORY) {
      pruneExpiredBoards(io);
    }
    const persisted = typeof db.getWhiteboard === 'function' ? db.getWhiteboard(boardId) : null;
    if (persisted && Array.isArray(persisted.pages) && persisted.pages.length > 0) {
      roomBoards.set(boardId, {
        pages: persisted.pages.slice(0, MAX_PAGES).map((p, idx) => ({
          id: p.id || `page_${idx + 1}`,
          bgStyle: ALLOWED_BG_STYLES.has(p.bgStyle) ? p.bgStyle : 'grid',
          items: Array.isArray(p.items) ? p.items.slice(0, MAX_ITEMS_PER_PAGE) : []
        })),
        updatedAt: Date.now()
      });
    } else {
      roomBoards.set(boardId, {
        pages: [
          { id: 'page_1', bgStyle: 'grid', items: [] },
          { id: 'page_2', bgStyle: 'grid', items: [] }
        ],
        updatedAt: Date.now()
      });
    }
  }
  const board = roomBoards.get(boardId);
  board.updatedAt = Date.now();
  return board;
}

function joinBoardRoom(socket, boardKey) {
  const targetRoom = `wb_${boardKey}`;
  for (const roomName of Array.from(socket.rooms || [])) {
    if (typeof roomName === 'string' && roomName.startsWith('wb_') && roomName !== targetRoom) {
      socket.leave(roomName);
    }
  }
  if (!socket.rooms || !socket.rooms.has(targetRoom)) {
    socket.join(targetRoom);
  }
}

function getSpaceBoardKey(worldState, socketId, roomId) {
  const player = worldState && typeof worldState.getPlayer === 'function' ? worldState.getPlayer(socketId) : null;
  if (!player) return null;
  const spaceId = player.spaceId || 'default-office';
  return `${spaceId}:${roomId}`;
}

function cleanupSocketWhiteboard(io, socket, worldState, explicitSpaceId = null) {
  if (!socket) return;
  socketCursorColors.delete(socket.id);
  const player = worldState && typeof worldState.getPlayer === 'function' ? worldState.getPlayer(socket.id) : null;
  const spaceId = explicitSpaceId || (player && player.spaceId) || null;
  for (const roomName of Array.from(socket.rooms || [])) {
    if (typeof roomName === 'string' && roomName.startsWith('wb_')) {
      socket.leave(roomName);
    }
  }
  if (spaceId) {
    socket.to(`space_${spaceId}`).emit('WHITEBOARD_CURSOR_REMOVE', { senderId: socket.id });
  }
}

let boardPruneTimer = null;
function startBoardPruneTimer(io) {
  if (boardPruneTimer) return;
  boardPruneTimer = setInterval(() => {
    pruneExpiredBoards(io);
  }, 10 * 60 * 1000);
  if (typeof boardPruneTimer.unref === 'function') {
    boardPruneTimer.unref();
  }
}

function registerWhiteboardHandlers(io, socket, worldState) {
  startBoardPruneTimer(io);
  const limiter = getSocketRateLimiter(socket);
  const allowWbControl = (max = 40) => limiter.allow('wb_control', { windowMs: 2000, max });
  const allowWbStream = (max = 150) => limiter.allow('wb_stream', { windowMs: 2000, max });

  /**
   * Tham gia kênh bảng vẽ và nhận toàn bộ dữ liệu các trang hiện tại
   */
  socket.on('WHITEBOARD_GET_HISTORY', (payload) => {
    if (!allowWbControl(40) || !payload || !isValidRoomId(payload.roomId)) return;
    const boardKey = getSpaceBoardKey(worldState, socket.id, payload.roomId);
    if (!boardKey) return;

    joinBoardRoom(socket, boardKey);
    const board = ensureBoard(boardKey, io);
    socket.emit('WHITEBOARD_STATE', {
      roomId: payload.roomId,
      pages: board.pages
    });
  });

  /**
   * Thêm 1 đối tượng (nét vẽ, hình khối, text) vào trang hiện tại và broadcast tức thì
   */
  socket.on('WHITEBOARD_ADD_ITEM', (payload) => {
    if (!allowWbStream(150) || !payload || !isValidRoomId(payload.roomId) || !isValidPageIndex(payload.pageIndex)) return;
    const item = sanitizeWhiteboardItem(payload.item);
    if (!item) return;

    const boardKey = getSpaceBoardKey(worldState, socket.id, payload.roomId);
    if (!boardKey) return;
    joinBoardRoom(socket, boardKey);

    const board = ensureBoard(boardKey, io);
    while (board.pages.length <= payload.pageIndex && board.pages.length < MAX_PAGES) {
      board.pages.push({
        id: `page_${board.pages.length + 1}`,
        bgStyle: 'grid',
        items: []
      });
    }
    const page = board.pages[payload.pageIndex];
    if (!page) return;
    if (!page.items.some(x => x.id === item.id)) {
      page.items.push(item);
      if (page.items.length > MAX_ITEMS_PER_PAGE) page.items.shift();
    }
    scheduleBoardPersist(boardKey);
    socket.to(`wb_${boardKey}`).emit('WHITEBOARD_ADD_ITEM', {
      roomId: payload.roomId,
      pageIndex: payload.pageIndex,
      item
    });
  });

  /**
   * Cập nhật cục bộ theo từng item (Undo/Redo/Xóa/Di chuyển) mà không ghi đè nét vẽ của người khác
   */
  socket.on('WHITEBOARD_PATCH_ITEMS', (payload) => {
    if (!allowWbControl(60) || !payload || !isValidRoomId(payload.roomId) || !isValidPageIndex(payload.pageIndex)) return;
    const boardKey = getSpaceBoardKey(worldState, socket.id, payload.roomId);
    if (!boardKey) return;
    joinBoardRoom(socket, boardKey);

    const board = ensureBoard(boardKey, io);
    while (board.pages.length <= payload.pageIndex && board.pages.length < MAX_PAGES) {
      board.pages.push({
        id: `page_${board.pages.length + 1}`,
        bgStyle: 'grid',
        items: []
      });
    }
    const page = board.pages[payload.pageIndex];
    if (!page) return;

    const removedIds = Array.isArray(payload.removedIds)
      ? payload.removedIds.filter((id) => typeof id === 'string' && id.length <= 80).slice(0, MAX_ITEMS_PER_PAGE)
      : [];
    const removedSet = new Set(removedIds);
    if (removedSet.size > 0) {
      page.items = page.items.filter((it) => !removedSet.has(it.id));
    }

    const updatedItems = [];
    if (Array.isArray(payload.updatedItems)) {
      for (const rawUpd of payload.updatedItems.slice(0, MAX_ITEMS_PER_PAGE)) {
        const clean = sanitizeWhiteboardItem(rawUpd);
        if (!clean) continue;
        const idx = page.items.findIndex((it) => it.id === clean.id);
        if (idx >= 0) {
          page.items[idx] = clean;
          updatedItems.push(clean);
        }
      }
    }

    const addedItems = [];
    if (Array.isArray(payload.addedItems)) {
      for (const rawAdd of payload.addedItems.slice(0, MAX_ITEMS_PER_PAGE)) {
        const clean = sanitizeWhiteboardItem(rawAdd);
        if (!clean) continue;
        if (!page.items.some((it) => it.id === clean.id)) {
          page.items.push(clean);
          addedItems.push(clean);
        }
      }
      while (page.items.length > MAX_ITEMS_PER_PAGE) page.items.shift();
    }

    if (removedIds.length === 0 && updatedItems.length === 0 && addedItems.length === 0) return;

    scheduleBoardPersist(boardKey);
    socket.to(`wb_${boardKey}`).emit('WHITEBOARD_PATCH_ITEMS', {
      roomId: payload.roomId,
      pageIndex: payload.pageIndex,
      removedIds,
      updatedItems,
      addedItems
    });
  });

  /**
   * Đồng bộ lại danh sách đối tượng / nền của 1 trang (khi xóa, undo, redo, đổi vị trí, đổi giấy)
   */
  socket.on('WHITEBOARD_SYNC_PAGE', (payload) => {
    if (!allowWbControl(40) || !payload || !isValidRoomId(payload.roomId) || !isValidPageIndex(payload.pageIndex)) return;
    if (!payload.page || typeof payload.page !== 'object' || Array.isArray(payload.page)) return;

    const boardKey = getSpaceBoardKey(worldState, socket.id, payload.roomId);
    if (!boardKey) return;
    joinBoardRoom(socket, boardKey);

    const board = ensureBoard(boardKey, io);
    while (board.pages.length <= payload.pageIndex && board.pages.length < MAX_PAGES) {
      board.pages.push({
        id: `page_${board.pages.length + 1}`,
        bgStyle: 'grid',
        items: []
      });
    }

    const rawItems = Array.isArray(payload.page.items) ? payload.page.items.slice(0, MAX_ITEMS_PER_PAGE) : [];
    const safeItems = [];
    for (const rawIt of rawItems) {
      const clean = sanitizeWhiteboardItem(rawIt);
      if (clean) safeItems.push(clean);
    }

    const pageId = typeof payload.page.id === 'string' && payload.page.id.trim()
      ? payload.page.id.trim().slice(0, 64)
      : `page_${payload.pageIndex + 1}`;
    const bgStyle = ALLOWED_BG_STYLES.has(payload.page.bgStyle) ? payload.page.bgStyle : 'grid';

    board.pages[payload.pageIndex] = {
      id: pageId,
      bgStyle,
      items: safeItems
    };
    scheduleBoardPersist(boardKey);
    socket.to(`wb_${boardKey}`).emit('WHITEBOARD_SYNC_PAGE', {
      roomId: payload.roomId,
      pageIndex: payload.pageIndex,
      page: board.pages[payload.pageIndex]
    });
  });

  /**
   * Thêm trang mới và đồng bộ tới các thành viên
   */
  socket.on('WHITEBOARD_ADD_PAGE', (payload) => {
    if (!allowWbControl(40) || !payload || !isValidRoomId(payload.roomId)) return;
    const boardKey = getSpaceBoardKey(worldState, socket.id, payload.roomId);
    if (!boardKey) return;
    joinBoardRoom(socket, boardKey);

    const board = ensureBoard(boardKey, io);
    if (board.pages.length >= MAX_PAGES) return;

    const pageObj = payload.page && typeof payload.page === 'object' ? payload.page : {};
    const newPage = {
      id: typeof pageObj.id === 'string' && pageObj.id.trim()
        ? pageObj.id.trim().slice(0, 64)
        : `page_${board.pages.length + 1}`,
      bgStyle: ALLOWED_BG_STYLES.has(pageObj.bgStyle) ? pageObj.bgStyle : 'grid',
      items: []
    };
    board.pages.push(newPage);
    scheduleBoardPersist(boardKey);
    socket.to(`wb_${boardKey}`).emit('WHITEBOARD_ADD_PAGE', {
      roomId: payload.roomId,
      pageIndex: board.pages.length - 1,
      page: newPage
    });
  });

  /**
   * Xóa 1 trang khỏi bảng trắng (giữ lại ít nhất 1 trang) và đồng bộ trạng thái
   */
  socket.on('WHITEBOARD_DELETE_PAGE', (payload) => {
    if (!allowWbControl(40) || !payload || !isValidRoomId(payload.roomId) || !isValidPageIndex(payload.pageIndex)) return;
    const boardKey = getSpaceBoardKey(worldState, socket.id, payload.roomId);
    if (!boardKey) return;
    joinBoardRoom(socket, boardKey);

    const board = ensureBoard(boardKey, io);
    if (board.pages.length <= 1 || payload.pageIndex >= board.pages.length) return;
    board.pages.splice(payload.pageIndex, 1);
    scheduleBoardPersist(boardKey);
    socket.to(`wb_${boardKey}`).emit('WHITEBOARD_STATE', {
      roomId: payload.roomId,
      pages: board.pages
    });
  });

  /**
   * Xóa trang hiện tại
   */
  socket.on('CLEAR_BOARD', (payload) => {
    if (!allowWbControl(40) || !payload || !isValidRoomId(payload.roomId)) return;
    const pageIndex = payload.pageIndex === undefined ? 0 : payload.pageIndex;
    if (!isValidPageIndex(pageIndex)) return;

    const boardKey = getSpaceBoardKey(worldState, socket.id, payload.roomId);
    if (!boardKey) return;
    joinBoardRoom(socket, boardKey);

    const board = ensureBoard(boardKey, io);
    if (board.pages[pageIndex]) {
      board.pages[pageIndex].items = [];
    }
    scheduleBoardPersist(boardKey);
    socket.to(`wb_${boardKey}`).emit('CLEAR_BOARD', { roomId: payload.roomId, pageIndex });
  });

  /**
   * Đồng bộ vị trí con trỏ chuột theo thời gian thực của từng thành viên trong bảng trắng
   */
  socket.on('WHITEBOARD_CURSOR', (payload) => {
    if (!allowWbStream(150) || !payload || !isValidRoomId(payload.roomId)) return;
    const player = worldState && typeof worldState.getPlayer === 'function'
      ? worldState.getPlayer(socket.id)
      : null;
    if (!player) return;

    const boardKey = getSpaceBoardKey(worldState, socket.id, payload.roomId);
    if (!boardKey) return;
    joinBoardRoom(socket, boardKey);

    const pageIndex = isValidPageIndex(payload.pageIndex) ? payload.pageIndex : 0;
    const userName = player.name || 'Đồng nghiệp';
    const color = getSocketCursorColor(socket.id);

    socket.to(`wb_${boardKey}`).emit('WHITEBOARD_CURSOR', {
      roomId: payload.roomId,
      senderId: socket.id,
      userName,
      color,
      pageIndex,
      x: sanitizeFiniteNumber(payload.x, 0),
      y: sanitizeFiniteNumber(payload.y, 0),
      visible: payload.visible !== false
    });
  });

  /**
   * Truyền trước nét vẽ/hình khối đang kéo theo thời gian thực tới tất cả thành viên cùng bảng trắng
   */
  socket.on('WHITEBOARD_LIVE_STROKE', (payload) => {
    if (!allowWbStream(150) || !payload || !isValidRoomId(payload.roomId)) return;
    const boardKey = getSpaceBoardKey(worldState, socket.id, payload.roomId);
    if (!boardKey) return;
    joinBoardRoom(socket, boardKey);

    const pageIndex = isValidPageIndex(payload.pageIndex) ? payload.pageIndex : 0;
    const active = !!payload.active;
    const cleanItem = active && payload.item ? sanitizeWhiteboardItem(payload.item) : null;
    if (active && !cleanItem) return;

    socket.to(`wb_${boardKey}`).emit('WHITEBOARD_LIVE_STROKE', {
      roomId: payload.roomId,
      senderId: socket.id,
      pageIndex,
      item: cleanItem,
      active
    });
  });

  socket.on('disconnect', () => {
    cleanupSocketWhiteboard(io, socket, worldState);
  });
}

registerWhiteboardHandlers.cleanupSocketWhiteboard = cleanupSocketWhiteboard;
registerWhiteboardHandlers.pruneExpiredBoards = pruneExpiredBoards;
registerWhiteboardHandlers.roomBoards = roomBoards;
registerWhiteboardHandlers.MAX_PAGES = MAX_PAGES;
module.exports = registerWhiteboardHandlers;

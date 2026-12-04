// server/handlers/movementHandler.js
// Xử lý gói tin di chuyển tọa độ nhân vật và đồng bộ TCP

const { getSocketRateLimiter } = require('../core/rateLimiter');

const WORLD_OFFSET_TILES = 7;
const TILE_SIZE = 32;
const MAP_MAX_X = 4288;
const MAP_MAX_Y = 3520;
const ALLOWED_DIRECTIONS = new Set(['up', 'down', 'left', 'right']);

const ROOMS_BOUNDS = [
  { id: 'reception', x: 43, y: 58, w: 23, h: 18 },
  { id: 'central_lounge', x: 43, y: 32, w: 23, h: 18 },
  { id: 'zen_garden', x: 21, y: 32, w: 14, h: 18 },
  { id: 'open_workspace', x: 7, y: 58, w: 28, h: 18 },
  { id: 'large_boardroom', x: 7, y: 7, w: 28, h: 17 },
  { id: 'small_meeting', x: 7, y: 32, w: 11, h: 18 },
  { id: 'private_office_1', x: 74, y: 7, w: 13, h: 13 },
  { id: 'private_office_2', x: 91, y: 7, w: 13, h: 13 },
  { id: 'private_office_3', x: 74, y: 27, w: 13, h: 13 },
  { id: 'private_office_4', x: 91, y: 27, w: 13, h: 13 },
  { id: 'library_room', x: 74, y: 46, w: 30, h: 13 },
  { id: 'quiet_lounge', x: 74, y: 62, w: 30, h: 15 },
  { id: 'pantry_bar', x: 43, y: 7, w: 10, h: 17 },
  { id: 'cafeteria_dining', x: 55, y: 7, w: 11, h: 17 }
].map(r => ({ ...r, x: r.x + WORLD_OFFSET_TILES, y: r.y + WORLD_OFFSET_TILES }));

function resolveServerRoomId(worldX, worldY) {
  const tileX = Math.floor(worldX / TILE_SIZE);
  const tileY = Math.floor(worldY / TILE_SIZE);
  for (const r of ROOMS_BOUNDS) {
    if (tileX >= r.x && tileX < r.x + r.w && tileY >= r.y && tileY < r.y + r.h) {
      return r.id;
    }
  }
  return null;
}

function registerMovementHandlers(io, socket, worldState) {
  const limiter = getSocketRateLimiter(socket);

  /**
   * Sự kiện PLAYER_MOVE: Nhận gói tin tọa độ từ Client (đã qua Throttling 30Hz)
   */
  socket.on('PLAYER_MOVE', (payload) => {
    const player = worldState.getPlayer(socket.id);
    if (!player) return;
    if (!limiter.allow('move', { windowMs: 1000, max: 60 })) return;
    if (!payload || typeof payload.x !== 'number' || typeof payload.y !== 'number') return;
    if (!Number.isFinite(payload.x) || !Number.isFinite(payload.y)) return;

    const clampedX = Math.max(0, Math.min(MAP_MAX_X, Math.round(payload.x)));
    const clampedY = Math.max(0, Math.min(MAP_MAX_Y, Math.round(payload.y)));
    const direction = ALLOWED_DIRECTIONS.has(payload.direction) ? payload.direction : player.direction;
    const isMoving = Boolean(payload.isMoving);
    const isSitting = Boolean(payload.isSitting);
    const seatId = (isSitting && typeof payload.seatId === 'string') ? payload.seatId.trim().slice(0, 64) : null;
    const serverRoomId = resolveServerRoomId(clampedX, clampedY);

    const updated = worldState.updatePlayerPosition(socket.id, {
      x: clampedX,
      y: clampedY,
      direction,
      isMoving,
      isSitting,
      seatId,
      currentRoom: serverRoomId
    });

    if (updated) {
      const spaceRoom = `space_${updated.spaceId || 'default-office'}`;
      // Broadcast tới các client trong cùng không gian phòng (trừ người gửi)
      socket.to(spaceRoom).emit('PLAYER_MOVED', {
        id: socket.id,
        x: updated.x,
        y: updated.y,
        direction: updated.direction,
        isMoving: updated.isMoving,
        isSitting: updated.isSitting,
        seatId: updated.seatId,
        currentRoom: updated.currentRoom
      });
    }
  });
}

module.exports = registerMovementHandlers;

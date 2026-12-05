const express = require('express');
const http = require('http');
const path = require('path');
const os = require('os');
const cors = require('cors');
const { Server } = require('socket.io');
require('dotenv').config();

const worldState = require('./core/worldState');
const db = require('./database/db');
const registerMovementHandlers = require('./handlers/movementHandler');
const registerChatHandlers = require('./handlers/chatHandler');
const registerRoomHandlers = require('./handlers/roomHandler');
const registerSignalHandlers = require('./handlers/signalHandler');
const registerWhiteboardHandlers = require('./handlers/whiteboardHandler');
const registerAuthRoutes = require('./handlers/authHandler');
const { registerSfuRoutes } = require('./handlers/sfuHandler');
const { createHttpRateLimiter } = require('./core/rateLimiter');
const { setupRedisScaling } = require('./core/redisAdapter');
const npcManager = require('./npcManager');

let redisBridge = {
  enabled: false,
  connected: false,
  instanceId: worldState.instanceId,
  mode: 'memory-single-node',
  close: async () => {}
};

const app = express();
app.set('trust proxy', 1);
const server = http.createServer(app);

function buildCorsOriginChecker() {
  const configured = String(process.env.CORS_ORIGIN || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  return function corsOrigin(origin, callback) {
    if (!origin) return callback(null, true);
    if (configured.length > 0) {
      return callback(null, configured.includes(origin));
    }
    try {
      const parsed = new URL(origin);
      const host = parsed.hostname;
      if (
        host === 'localhost'
        || host === '127.0.0.1'
        || /^192\.168\.\d+\.\d+$/.test(host)
        || /^10\.\d+\.\d+\.\d+$/.test(host)
      ) {
        return callback(null, true);
      }
    } catch (_) {}
    return callback(null, false);
  };
}

const corsOriginChecker = buildCorsOriginChecker();

// Configure Socket.io with CORS whitelist & Heartbeat Ping/Pong 5s
const io = new Server(server, {
  cors: {
    origin: corsOriginChecker,
    methods: ['GET', 'POST'],
    credentials: true
  },
  maxHttpBufferSize: 5e6, // Support pasted whiteboard images up to 3.5MB while bounding payload size
  pingInterval: 5000, // 5s Heartbeat Ping
  pingTimeout: 5000    // 5s Heartbeat Timeout (Silent Disconnect Detection)
});

// Middleware
app.use(cors({ origin: corsOriginChecker, credentials: true }));
app.use(express.json());

// HTTP Rate limiters for sensitive auth & room verification routes
const authRateLimiter = createHttpRateLimiter({
  windowMs: 60 * 1000,
  max: 30,
  message: 'Too many authentication attempts. Please wait a minute and try again.'
});
const roomVerifyRateLimiter = createHttpRateLimiter({
  windowMs: 60 * 1000,
  max: 15,
  message: 'Too many passcode attempts. Please wait a minute and try again.'
});
app.use('/api/auth', authRateLimiter);
app.use('/auth/google', authRateLimiter);
app.use('/api/rooms/:slug/verify', roomVerifyRateLimiter);

// Serve static frontend files from client directory and local Three.js vendor bundle
const CLIENT_DIR = path.join(__dirname, '../client');
app.use('/vendor/three', express.static(path.join(__dirname, '../node_modules/three')));
app.use(express.static(CLIENT_DIR));

// Basic API route for health check (aggregate status only, no PII or coordinates)
app.get('/api/health', (_req, res) => {
  res.json({
    status: 'online',
    project: 'Gather Space',
    instanceId: worldState.instanceId,
    redisConnected: Boolean(redisBridge && redisBridge.connected),
    scalingMode: (redisBridge && redisBridge.mode) || 'memory-single-node',
    dbDriver: db.driver || 'json',
    onlineCount: worldState.getOnlineCount(),
    timestamp: new Date().toISOString()
  });
});

// WebRTC ICE/STUN/TURN & SFU configuration routes
registerSfuRoutes(app, { getSessionFromRequest: registerAuthRoutes.getSessionFromRequest });

function requireAuthSession(req, res, next) {
  const authUser = registerAuthRoutes.getSessionFromRequest(req);
  if (!authUser) {
    return res.status(401).json({ status: 'error', message: 'Authentication required. Please sign in first.' });
  }
  req.authUser = authUser;
  return next();
}

// REST API routes for persistent data (Phase 5)
app.get('/api/chat-history', (req, res) => {
  const limit = Math.min(200, Math.max(1, parseInt(req.query.limit, 10) || 50));
  const spaceId = String(req.query.spaceId || 'default-office').trim() || 'default-office';
  res.json({
    status: 'ok',
    messages: db.getRecentChatMessages(limit, spaceId)
  });
});

app.get('/api/rooms', (_req, res) => {
  res.json({
    status: 'ok',
    rooms: db.getRooms()
  });
});

app.get('/api/rooms/:slug', (req, res) => {
  const room = db.getRoom(req.params.slug);
  if (!room) {
    return res.status(404).json({ status: 'error', message: 'Meeting room not found.' });
  }
  return res.json({ status: 'ok', room });
});

app.post('/api/rooms', requireAuthSession, (req, res) => {
  const body = req.body || {};
  const name = String(body.name || '').trim();
  if (!name) {
    return res.status(400).json({ status: 'error', message: 'Room name is required.' });
  }
  if (body.existingSlug) {
    const existing = db.getRoomRaw(body.existingSlug);
    if (existing) {
      const isOwner = Boolean(existing.ownerKey && req.authUser.accountKey && existing.ownerKey === req.authUser.accountKey);
      if (!isOwner) {
        return res.status(403).json({ status: 'error', message: 'You do not have permission to overwrite this room.' });
      }
    }
  }
  if (body.privacy === 'locked' && !String(body.passcode || '').trim() && !body.existingSlug) {
    return res.status(400).json({ status: 'error', message: 'Passcode is required for a locked room.' });
  }
  const room = db.createRoom({
    ...body,
    ownerKey: req.authUser.accountKey || req.authUser.id || ''
  });
  if (!room) {
    return res.status(400).json({ status: 'error', message: 'Could not create room.' });
  }
  registerAuthRoutes.issueRoomAccessCookie(req, res, room.slug);
  const roomAccessToken = registerAuthRoutes.createRoomAccessToken(room.slug);
  return res.status(201).json({ status: 'ok', room, roomAccessToken });
});

app.put('/api/rooms/:slug', requireAuthSession, (req, res) => {
  const body = req.body || {};
  const existing = db.getRoomRaw(req.params.slug);
  if (!existing) {
    return res.status(404).json({ status: 'error', message: 'Meeting room not found.' });
  }

  const isOwner = Boolean(existing.ownerKey && req.authUser.accountKey && existing.ownerKey === req.authUser.accountKey);
  if (existing.privacy === 'locked') {
    const oldPasscode = String(body.currentPasscode || body.oldPasscode || '').trim();
    const passCheck = oldPasscode ? db.verifyRoomPasscode(existing.slug, oldPasscode) : { valid: false };
    if (!isOwner && !passCheck.valid) {
      return res.status(403).json({ status: 'error', message: 'Owner authorization or current room passcode is required.' });
    }
  } else if (!isOwner) {
    return res.status(403).json({ status: 'error', message: 'Only the room owner can modify this room.' });
  }

  const updated = db.updateRoom(req.params.slug, {
    ...body,
    ownerKey: existing.ownerKey || req.authUser.accountKey || req.authUser.id || ''
  });
  if (!updated) {
    return res.status(404).json({ status: 'error', message: 'Meeting room not found.' });
  }
  return res.json({ status: 'ok', room: updated });
});

app.post('/api/rooms/:slug/verify', (req, res) => {
  const passcode = String((req.body && req.body.passcode) || '');
  const result = db.verifyRoomPasscode(req.params.slug, passcode);
  if (!result.found) {
    return res.status(404).json({ status: 'error', message: 'Meeting room not found.' });
  }
  if (!result.valid) {
    return res.status(403).json({ status: 'error', valid: false, message: 'Incorrect passcode.' });
  }
  const room = db.getRoom(req.params.slug);
  registerAuthRoutes.issueRoomAccessCookie(req, res, room.slug);
  const roomAccessToken = registerAuthRoutes.createRoomAccessToken(room.slug);
  return res.json({ status: 'ok', valid: true, room, roomAccessToken });
});

app.delete('/api/rooms', requireAuthSession, (_req, res) => {
  return res.status(403).json({ status: 'error', message: 'Bulk deletion of rooms and history is disabled.' });
});

app.post('/api/rooms/history', requireAuthSession, (req, res) => {
  const body = req.body || {};
  const existing = body.slug ? db.getRoomRaw(body.slug) : null;
  if (existing && existing.privacy === 'locked') {
    const isOwner = Boolean(existing.ownerKey && req.authUser.accountKey && existing.ownerKey === req.authUser.accountKey);
    const unlocked = registerAuthRoutes.getUnlockedRoomsFromCookieHeader(req.headers && req.headers.cookie);
    if (!isOwner && !unlocked.has(existing.slug)) {
      return res.status(403).json({ status: 'error', message: 'Access to locked room history requires verification.' });
    }
  }
  const saved = db.recordRoomVisit({
    ...body,
    ownerKey: (existing && existing.ownerKey) || req.authUser.accountKey || req.authUser.id || ''
  });
  if (!saved) {
    return res.status(400).json({ status: 'error', message: 'Invalid room payload.' });
  }
  return res.json({ status: 'ok', room: saved });
});

// Google OAuth 2.0 & GIS Token & Signed Session Auth routes
registerAuthRoutes(app);

// Fallback to index.html for SPA-like navigation
app.get('*', (req, res) => {
  res.sendFile(path.join(CLIENT_DIR, 'index.html'));
});

// Socket.IO Handshake Middleware: verify gs_session and gs_room_access cookies
io.use((socket, next) => {
  const cookieHeader = (socket.handshake && socket.handshake.headers && socket.handshake.headers.cookie) || '';
  socket.data.authUser = registerAuthRoutes.getSessionFromCookieHeader(cookieHeader) || null;
  socket.data.unlockedRooms = registerAuthRoutes.getUnlockedRoomsFromCookieHeader(cookieHeader);
  next();
});

function cleanupPlayerMembership(socket, reasonLabel = 'left') {
  const existing = worldState.getPlayer(socket.id);
  const oldSpaceId = existing ? (existing.spaceId || 'default-office') : null;
  if (typeof registerSignalHandlers.releasePeerFromLockedGroup === 'function') {
    registerSignalHandlers.releasePeerFromLockedGroup(io, worldState, socket.id);
  }
  if (typeof registerWhiteboardHandlers.cleanupSocketWhiteboard === 'function') {
    registerWhiteboardHandlers.cleanupSocketWhiteboard(io, socket, worldState, oldSpaceId);
  }
  const removed = worldState.removePlayer(socket.id);
  if (removed) {
    const spaceId = removed.spaceId || 'default-office';
    socket.leave(`space_${spaceId}`);
    if (removed.currentRoom) {
      socket.leave(`space_${spaceId}_room_${removed.currentRoom}`);
      socket.to(`space_${spaceId}_room_${removed.currentRoom}`).emit('ROOM_PEER_LEFT', {
        peerId: socket.id,
        roomId: removed.currentRoom
      });
    }
    for (const r of Array.from(socket.rooms || [])) {
      if (typeof r === 'string' && (r.startsWith('space_') || r.startsWith('wb_'))) {
        socket.leave(r);
      }
    }
    console.log(`[Network] Player ${reasonLabel}: "${removed.name}" (${socket.id})`);
    socket.to(`space_${spaceId}`).emit('PLAYER_LEFT', { playerId: socket.id });
  }
  return removed;
}

// WebSocket Connection Lifecycle
io.on('connection', (socket) => {
  const transportName = socket.conn.transport.name;
  console.log(`[Network] Client connected: ${socket.id} (Initial transport: ${transportName})`);

  socket.conn.on('upgrade', (transport) => {
    console.log(`[Network] Connection upgraded to: ${transport.name} for ${socket.id}`);
  });

  // Lightweight Ping/Pong acknowledgement for real-time client RTT measurement
  socket.on('NET_PING', (payload, ack) => {
    if (typeof ack !== 'function') return;
    const clientSentAt = payload && Number.isFinite(payload.clientSentAt) ? payload.clientSentAt : null;
    ack({ clientSentAt, serverTime: Date.now() });
  });

  // 1. Quản lý sự kiện PLAYER_JOIN
  socket.on('PLAYER_JOIN', (userData = {}) => {
    const authUser = socket.data.authUser || null;
    const spaceId = String((userData && userData.spaceId) || 'default-office').trim() || 'default-office';
    const savedRoomMeta = db.getRoomRaw(spaceId);

    // Server-side authorization check for locked spaces
    if (savedRoomMeta && savedRoomMeta.privacy === 'locked') {
      const authorized = registerAuthRoutes.isRoomAccessAuthorized(socket, savedRoomMeta, userData, db);
      if (!authorized) {
        socket.emit('JOIN_ERROR', {
          code: 'ROOM_LOCKED',
          message: 'Phòng họp này đang khóa. Vui lòng xác thực mật mã trước khi tham gia.'
        });
        return;
      }
    }

    // Server-side capacity check (maxParticipants)
    const maxCap = savedRoomMeta && Number(savedRoomMeta.maxParticipants);
    if (maxCap > 0) {
      const currentHumansInSpace = worldState.getAllPlayers().filter(
        (p) => !p.isNpc && p.id !== socket.id && (p.spaceId || 'default-office') === spaceId
      ).length;
      if (currentHumansInSpace >= maxCap) {
        socket.emit('JOIN_ERROR', {
          code: 'ROOM_FULL',
          message: `Phòng đã đạt giới hạn tối đa ${maxCap} thành viên.`
        });
        return;
      }
    }

    // Full cleanup of previous membership/locks/rooms/whiteboard if re-joining on same socket
    if (worldState.getPlayer(socket.id)) {
      cleanupPlayerMembership(socket, 'rejoined/cleaned');
    }

    const roomPreset = String((userData && userData.roomPreset) || (savedRoomMeta && savedRoomMeta.preset) || 'reception').trim();
    const safeName = String((userData && userData.name) || (authUser && authUser.name) || 'Member').trim().slice(0, 64) || 'Member';
    const mergedUserData = {
      ...(userData && typeof userData === 'object' ? userData : {}),
      name: safeName,
      spaceId,
      roomPreset,
      // Do not blindly trust client-supplied email/avatarUrl without verified session
      email: authUser ? (authUser.email || '') : '',
      avatarUrl: authUser ? (authUser.avatarUrl || '') : ''
    };
    const player = worldState.addPlayer(socket.id, mergedUserData);
    socket.join(`space_${player.spaceId}`);
    db.saveUser(mergedUserData); // Lưu thông tin người dùng vào Database
    console.log(`[Network] Player joined: "${player.name}" (${socket.id}) in space "${player.spaceId}" (${player.roomPreset}) at (${player.x}, ${player.y})`);

    // Gửi vị trí spawn riêng biệt (không đè lên người khác) về cho chính Client này
    socket.emit('SPAWN_POSITION', {
      x: player.x,
      y: player.y,
      direction: player.direction,
      spaceId: player.spaceId,
      roomPreset: player.roomPreset
    });

    // Gửi danh sách tất cả những người chơi hiện tại TRONG CÙNG PHÒNG cho chính Client mới này
    const otherPlayers = worldState.getOtherPlayers(socket.id, player.spaceId);
    socket.emit('CURRENT_PLAYERS', otherPlayers);

    // Phát tán thông báo người chơi mới cho các Client khác trong cùng spaceId
    socket.to(`space_${player.spaceId}`).emit('PLAYER_JOINED', player);
  });

  socket.on('PLAYER_PROFILE_UPDATE', (profile = {}) => {
    const authUser = socket.data.authUser || null;
    if (!authUser) return;
    const player = worldState.getPlayer(socket.id);
    if (!player) return;
    if (typeof profile.email === 'string') {
      player.email = (authUser.email || profile.email).trim().toLowerCase().slice(0, 120);
    }
    if (typeof profile.avatarUrl === 'string') {
      const candidateUrl = profile.avatarUrl.trim().slice(0, 500);
      if (!candidateUrl || /^https?:\/\//i.test(candidateUrl)) {
        player.avatarUrl = authUser.avatarUrl || candidateUrl;
      }
    }
    socket.to(`space_${player.spaceId || 'default-office'}`).emit('PLAYER_PROFILE_UPDATED', {
      id: socket.id,
      email: player.email,
      avatarUrl: player.avatarUrl
    });
  });

  socket.on('PLAYER_STATUS_UPDATE', (statusData = {}) => {
    const player = worldState.getPlayer(socket.id);
    if (!player) return;
    const isOffline = Boolean(statusData.isOffline);
    player.isOffline = isOffline;
    if (isOffline && typeof registerSignalHandlers.releasePeerFromLockedGroup === 'function') {
      registerSignalHandlers.releasePeerFromLockedGroup(io, worldState, socket.id);
    }
    socket.to(`space_${player.spaceId || 'default-office'}`).emit('PLAYER_STATUS_UPDATED', {
      id: socket.id,
      isOffline
    });
  });

  // 2. Đăng ký xử lý di chuyển và Throttling
  registerMovementHandlers(io, socket, worldState);

  // 3. Đăng ký xử lý Chat (Broadcast & Geocasting)
  registerChatHandlers(io, socket, worldState);

  // 4. Đăng ký xử lý Phân nhóm Room (Application Multicast) & WebRTC Signaling
  registerRoomHandlers(io, socket, worldState);
  registerSignalHandlers(io, socket, worldState);

  // 5. Đăng ký xử lý Bảng vẽ Whiteboard cộng tác qua TCP
  registerWhiteboardHandlers(io, socket, worldState);

  // 5. Quản lý sự kiện chủ động rời phòng (PLAYER_LEAVE)
  socket.on('PLAYER_LEAVE', () => {
    cleanupPlayerMembership(socket, 'explicitly left');
  });

  // 6. Quản lý sự kiện ngắt kết nối đột ngột / Heartbeat Timeout
  socket.on('disconnect', (reason) => {
    console.log(`[Network] Client disconnected: ${socket.id} (Reason: ${reason})`);
    cleanupPlayerMembership(socket, 'disconnected');
  });
});

// Initialize ambient synchronized NPCs across campus (excluding Room #2)
npcManager.init(io, worldState);

// Start Server on 0.0.0.0 (All Network Interfaces for LAN Demo)
const PORT = process.env.PORT || 3000;
(async () => {
  redisBridge = await setupRedisScaling({ io, worldState });

  server.listen(PORT, '0.0.0.0', () => {
    const interfaces = os.networkInterfaces();
    const lanIps = [];
    for (const name of Object.keys(interfaces)) {
      for (const iface of interfaces[name]) {
        if (iface.family === 'IPv4' && !iface.internal) {
          lanIps.push(iface.address);
        }
      }
    }

    console.log('================================================================');
    console.log(`🚀 QV Virtual Office Server is running (Instance: ${worldState.instanceId}):`);
    console.log(`   - Localhost:    http://localhost:${PORT}`);
    lanIps.forEach(ip => {
      console.log(`   - Mạng LAN/Wi-Fi: http://${ip}:${PORT}`);
    });
    console.log(`🌐 Architecture: Hybrid (Client-Server Signaling & P2P WebRTC)`);
    console.log(`⚡ Protocols: TCP (Socket.io) & UDP (WebRTC)`);
    console.log(`🗄️  Persistence: ${db.driver.toUpperCase()} | Scaling: ${redisBridge.mode}`);
    console.log('================================================================');
  });
})();

function gracefulShutdown() {
  Promise.resolve(redisBridge.close())
    .catch(() => {})
    .finally(() => {
      if (db.sqliteStore && typeof db.sqliteStore.close === 'function') {
        db.sqliteStore.close();
      }
      server.close(() => process.exit(0));
      setTimeout(() => process.exit(0), 1500).unref();
    });
}

process.once('SIGTERM', gracefulShutdown);
process.once('SIGINT', gracefulShutdown);

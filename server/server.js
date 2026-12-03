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
const npcManager = require('./npcManager');

const app = express();
app.set('trust proxy', 1);
const server = http.createServer(app);

// Configure Socket.io with CORS & Heartbeat Ping/Pong 5s
const io = new Server(server, {
  cors: {
    origin: '*',
    methods: ['GET', 'POST']
  },
  maxHttpBufferSize: 10e6, // Support crisp high-res pasted whiteboard images cleanly
  pingInterval: 5000, // 5s Heartbeat Ping
  pingTimeout: 5000    // 5s Heartbeat Timeout (Silent Disconnect Detection)
});

// Middleware
app.use(cors());
app.use(express.json());

// Serve static frontend files from client directory and local Three.js vendor bundle
const CLIENT_DIR = path.join(__dirname, '../client');
app.use('/vendor/three', express.static(path.join(__dirname, '../node_modules/three')));
app.use(express.static(CLIENT_DIR));

// Basic API route for health check
app.get('/api/health', (req, res) => {
  res.json({
    status: 'online',
    project: 'Gather Space',
    onlineCount: worldState.getOnlineCount(),
    players: worldState.getAllPlayers(),
    timestamp: new Date().toISOString()
  });
});

// REST API routes for persistent data (Phase 5)
app.get('/api/chat-history', (req, res) => {
  const limit = parseInt(req.query.limit) || 50;
  const spaceId = String(req.query.spaceId || 'default-office').trim() || 'default-office';
  res.json({
    status: 'ok',
    messages: db.getRecentChatMessages(limit, spaceId)
  });
});

app.get('/api/rooms', (req, res) => {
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

app.post('/api/rooms', (req, res) => {
  const body = req.body || {};
  const name = String(body.name || '').trim();
  if (!name) {
    return res.status(400).json({ status: 'error', message: 'Room name is required.' });
  }
  if (body.privacy === 'locked' && !String(body.passcode || '').trim() && !body.existingSlug) {
    return res.status(400).json({ status: 'error', message: 'Passcode is required for a locked room.' });
  }
  const room = db.createRoom(body);
  return res.status(201).json({ status: 'ok', room });
});

app.put('/api/rooms/:slug', (req, res) => {
  const body = req.body || {};
  const updated = db.updateRoom(req.params.slug, body);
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
  return res.json({ status: 'ok', valid: true, room: db.getRoom(req.params.slug) });
});

app.delete('/api/rooms', (_req, res) => {
  db.clearAllRoomHistory();
  return res.json({ status: 'ok', rooms: [] });
});

app.post('/api/rooms/history', (req, res) => {
  const saved = db.recordRoomVisit(req.body || {});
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

// WebSocket Connection Lifecycle
io.on('connection', (socket) => {
  const transportName = socket.conn.transport.name;
  console.log(`[Network] Client connected: ${socket.id} (Initial transport: ${transportName})`);

  socket.conn.on('upgrade', (transport) => {
    console.log(`[Network] Connection upgraded to: ${transport.name} for ${socket.id}`);
  });

  // 1. Quản lý sự kiện PLAYER_JOIN
  socket.on('PLAYER_JOIN', (userData = {}) => {
    const authUser = typeof registerAuthRoutes.getSessionFromCookieHeader === 'function'
      ? registerAuthRoutes.getSessionFromCookieHeader(socket.handshake.headers && socket.handshake.headers.cookie)
      : null;
    const prevPlayer = worldState.getPlayer(socket.id);
    if (prevPlayer && prevPlayer.spaceId) {
      socket.leave(`space_${prevPlayer.spaceId}`);
    }
    const spaceId = String(userData.spaceId || 'default-office').trim() || 'default-office';
    const savedRoomMeta = db.getRoom(spaceId);
    const roomPreset = String(userData.roomPreset || (savedRoomMeta && savedRoomMeta.preset) || 'reception').trim();
    const mergedUserData = {
      ...userData,
      spaceId,
      roomPreset,
      email: (authUser && authUser.email) || userData.email || '',
      avatarUrl: (authUser && authUser.avatarUrl) || userData.avatarUrl || ''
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
    const player = worldState.getPlayer(socket.id);
    if (!player) return;
    if (typeof profile.email === 'string') {
      player.email = profile.email.trim().toLowerCase().slice(0, 120);
    }
    if (typeof profile.avatarUrl === 'string') {
      player.avatarUrl = profile.avatarUrl.trim().slice(0, 500);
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
    if (typeof registerSignalHandlers.releasePeerFromLockedGroup === 'function') {
      registerSignalHandlers.releasePeerFromLockedGroup(io, worldState, socket.id);
    }
    const removed = worldState.removePlayer(socket.id);
    if (removed) {
      const spaceId = removed.spaceId || 'default-office';
      socket.leave(`space_${spaceId}`);
      console.log(`[Network] Player explicitly left: "${removed.name}" (${socket.id})`);
      if (removed.currentRoom) {
        socket.to(`space_${spaceId}_room_${removed.currentRoom}`).emit('ROOM_PEER_LEFT', {
          peerId: socket.id,
          roomId: removed.currentRoom
        });
      }
      socket.to(`space_${spaceId}`).emit('PLAYER_LEFT', { playerId: socket.id });
    }
  });

  // 6. Quản lý sự kiện ngắt kết nối đột ngột / Heartbeat Timeout
  socket.on('disconnect', (reason) => {
    console.log(`[Network] Client disconnected: ${socket.id} (Reason: ${reason})`);
    if (typeof registerSignalHandlers.releasePeerFromLockedGroup === 'function') {
      registerSignalHandlers.releasePeerFromLockedGroup(io, worldState, socket.id);
    }
    const removed = worldState.removePlayer(socket.id);
    if (removed) {
      const spaceId = removed.spaceId || 'default-office';
      console.log(`[Network] Cleaned up player "${removed.name}" from World State on disconnect`);
      if (removed.currentRoom) {
        socket.to(`space_${spaceId}_room_${removed.currentRoom}`).emit('ROOM_PEER_LEFT', {
          peerId: socket.id,
          roomId: removed.currentRoom
        });
      }
      socket.to(`space_${spaceId}`).emit('PLAYER_LEFT', { playerId: socket.id });
    }
  });
});

// Initialize 30 ambient synchronized NPCs across campus (excluding Room #2)
npcManager.init(io, worldState);

// Start Server on 0.0.0.0 (All Network Interfaces for LAN Demo)
const PORT = process.env.PORT || 3000;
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
  console.log(`🚀 QV Virtual Office Server is running:`);
  console.log(`   - Localhost:    http://localhost:${PORT}`);
  lanIps.forEach(ip => {
    console.log(`   - Mạng LAN/Wi-Fi: http://${ip}:${PORT}`);
  });
  console.log(`🌐 Architecture: Hybrid (Client-Server Signaling & P2P WebRTC)`);
  console.log(`⚡ Protocols: TCP (Socket.io) & UDP (WebRTC)`);
  console.log('================================================================');
});

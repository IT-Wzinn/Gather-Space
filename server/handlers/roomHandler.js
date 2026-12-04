// server/handlers/roomHandler.js
// Quản lý Phân nhóm Room (Application-Layer Multicast) và trạng thái thảm họp
const signalHandler = require('./signalHandler');
const db = require('../database/db');
const registerAuthRoutes = require('./authHandler');
const { getSocketRateLimiter } = require('../core/rateLimiter');

function registerRoomHandlers(io, socket, worldState) {
  const limiter = getSocketRateLimiter(socket);

  /**
   * Sự kiện ROOM_JOIN: Khi nhân vật bước vào bounding box của một phòng
   * Payload: { roomId: string, roomName: string }
   */
  socket.on('ROOM_JOIN', (payload) => {
    if (!payload || typeof payload.roomId !== 'string' || !payload.roomId.trim()) return;
    if (!limiter.allow('room', { windowMs: 5000, max: 25 })) return;

    const roomId = payload.roomId.trim().slice(0, 64);
    if (!/^[a-zA-Z0-9_-]+$/.test(roomId)) return;
    const player = worldState.getPlayer(socket.id);
    if (!player) return;

    const spaceId = player.spaceId || 'default-office';
    const roomChannel = `space_${spaceId}_room_${roomId}`;

    // Verify locked room & capacity if the target roomId or spaceId has custom DB rules
    const targetRoomMeta = db.getRoomRaw(roomId) || db.getRoomRaw(spaceId);
    if (targetRoomMeta && targetRoomMeta.privacy === 'locked') {
      const authorized = registerAuthRoutes.isRoomAccessAuthorized(socket, targetRoomMeta, payload, db);
      if (!authorized) {
        socket.emit('PROXIMITY_LOCKED_NOTICE', {
          message: '🔒 Phòng này đang được khóa bằng mật mã.'
        });
        return;
      }
    }

    const maxCap = targetRoomMeta && Number(targetRoomMeta.maxParticipants);
    if (maxCap > 0) {
      const existingInRoom = worldState.getAllPlayers().filter(
        p => p.currentRoom === roomId && (p.spaceId || 'default-office') === spaceId && p.id !== socket.id && !p.isNpc
      ).length;
      if (existingInRoom >= maxCap) {
        socket.emit('PROXIMITY_LOCKED_NOTICE', {
          message: `🔒 Phòng đã đạt giới hạn tối đa ${maxCap} thành viên.`
        });
        return;
      }
    }

    // Rời phòng cũ nếu đang ở phòng khác
    if (player && player.currentRoom && player.currentRoom !== roomId) {
      const oldChannel = `space_${spaceId}_room_${player.currentRoom}`;
      socket.leave(oldChannel);
      socket.to(oldChannel).emit('ROOM_PEER_LEFT', {
        peerId: socket.id,
        roomId: player.currentRoom
      });
    }

    // Gia nhập socket room mới
    socket.join(roomChannel);
    if (player) {
      player.currentRoom = roomId;
    }

    console.log(`[Network:Room] 🚪 "${player ? player.name : socket.id}" joined ${roomChannel} ("${payload.roomName || roomId}")`);

    // Lấy danh sách các peer (người thật) đang có mặt trong phòng này TRONG CÙNG SPACE và không bị khóa cuộc gọi
    const roomHumanPeers = worldState.getAllPlayers().filter(
      p => p.currentRoom === roomId && (p.spaceId || 'default-office') === spaceId && p.id !== socket.id && !p.isNpc
    );
    const isBlocked = typeof signalHandler.isPairBlockedByLock === 'function'
      ? signalHandler.isPairBlockedByLock
      : () => false;
    const existingPeers = roomHumanPeers.filter(p => !isBlocked(worldState, socket.id, p.id));

    if (roomHumanPeers.length > 0 && existingPeers.length < roomHumanPeers.length) {
      socket.emit('PROXIMITY_LOCKED_NOTICE', {
        message: '🔒 Cuộc họp trong phòng này đang được khóa riêng tư.'
      });
    }

    // 1. Phản hồi cho chính người mới danh sách các peer được phép kết nối trong phòng
    socket.emit('ROOM_MEMBERS', {
      roomId: roomId,
      roomName: payload.roomName || roomId,
      peers: existingPeers
    });

    // 2. Multicast chỉ báo cho các thành viên không bị chặn bởi khóa biết có người mới bước vào
    existingPeers.forEach(p => {
      io.to(p.id).emit('ROOM_PEER_JOINED', {
        peerId: socket.id,
        player: player || { id: socket.id, name: 'Anonymous' },
        roomId: roomId
      });
    });
  });

  /**
   * Sự kiện ROOM_LEAVE: Khi nhân vật bước ra khỏi phòng
   * Payload: { roomId: string }
   */
  socket.on('ROOM_LEAVE', (payload) => {
    if (!payload || typeof payload.roomId !== 'string' || !payload.roomId.trim()) return;
    if (!limiter.allow('room', { windowMs: 5000, max: 25 })) return;

    const roomId = payload.roomId.trim().slice(0, 64);
    const player = worldState.getPlayer(socket.id);
    if (!player) return;
    const spaceId = player.spaceId || 'default-office';
    const roomChannel = `space_${spaceId}_room_${roomId}`;

    socket.leave(roomChannel);
    if (player.currentRoom === roomId) {
      player.currentRoom = null;
    }

    console.log(`[Network:Room] 🚶 "${player ? player.name : socket.id}" left ${roomChannel}`);

    // Multicast báo cho các thành viên trong phòng dọn dẹp kết nối
    socket.to(roomChannel).emit('ROOM_PEER_LEFT', {
      peerId: socket.id,
      roomId: roomId
    });
  });
}

module.exports = registerRoomHandlers;

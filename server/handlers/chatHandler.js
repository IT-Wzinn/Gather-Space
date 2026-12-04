// server/handlers/chatHandler.js
// Xử lý gói tin Chat: Broadcast toàn mạng và Geocasting theo không gian địa lý

const { getNearbySockets } = require('../core/geocastRouter');
const { resolveSameSpaceTarget, getSocketRateLimiter } = require('../core/rateLimiter');
const db = require('../database/db');

const MAX_CHAT_TEXT_LEN = 2000;
const MAX_DM_TEXT_LEN = 500;
const ALLOWED_CHANNELS = new Set(['general', 'social']);

function registerChatHandlers(io, socket, worldState) {
  const limiter = getSocketRateLimiter(socket);

  /**
   * Sự kiện CHAT_SEND: Nhận tin nhắn từ Client
   * Payload: { text: string, scope: 'everyone' | 'nearby' }
   */
  socket.on('CHAT_SEND', (payload) => {
    const player = worldState.getPlayer(socket.id);
    if (!player) return;
    if (!limiter.allow('chat', { windowMs: 10000, max: 20 })) return;
    if (!payload || typeof payload.text !== 'string') return;

    const text = payload.text.trim().slice(0, MAX_CHAT_TEXT_LEN);
    if (!text) return;

    const spaceId = player.spaceId || 'default-office';
    const senderName = player.name || 'Member';
    const scope = payload.scope === 'nearby' ? 'nearby' : 'everyone';
    const rawChannel = typeof payload.channel === 'string' ? payload.channel.trim() : 'general';
    const channel = ALLOWED_CHANNELS.has(rawChannel) ? rawChannel : 'general';

    const messageId = `msg_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const baseMessage = {
      id: messageId,
      senderId: socket.id,
      senderName,
      text,
      scope,
      spaceId,
      channel,
      timestamp: Date.now()
    };

    // Lưu trữ bền vững vào Database (Phase 5)
    db.saveChatMessage(baseMessage);

    if (scope === 'nearby') {
      // 1. Định tuyến không gian (Spatial Geocasting)
      const nearbyRecipients = getNearbySockets(socket.id, 250, worldState);
      console.log(`[Network:Chat] 📍 Geocast "Nearby" from "${senderName}" (${socket.id}) routed to ${nearbyRecipients.length} recipient(s) in 250px radius`);

      nearbyRecipients.forEach(({ socketId, distance }) => {
        io.to(socketId).emit('CHAT_RECEIVE', {
          ...baseMessage,
          distance: Math.round(distance)
        });
      });
    } else {
      // 2. Phát sóng trong không gian phòng (Space-scoped Broadcast)
      console.log(`[Network:Chat] 🌐 Space "${spaceId}" broadcast from "${senderName}" (${socket.id})`);
      io.to(`space_${spaceId}`).emit('CHAT_RECEIVE', baseMessage);
    }
  });

  /**
   * Sự kiện USER_WAVE: Gửi lời chào vẫy tay tới một người dùng cụ thể trong cùng space
   */
  socket.on('USER_WAVE', (payload) => {
    if (!payload || typeof payload.targetId !== 'string') return;
    if (!limiter.allow('chat', { windowMs: 10000, max: 20 })) return;

    const match = resolveSameSpaceTarget(worldState, socket.id, payload.targetId);
    if (!match) return;

    const senderName = match.sender.name || 'Đồng nghiệp';
    console.log(`[Network:Wave] 👋 "${senderName}" (${socket.id}) waved at "${match.target.name}" (${match.target.id})`);
    io.to(match.target.id).emit('USER_WAVED', {
      senderId: socket.id,
      senderName
    });
  });

  /**
   * Sự kiện DIRECT_DM_SEND: Nhắn tin trực tiếp 1-1 giữa 2 người dùng (profile card DM)
   */
  socket.on('DIRECT_DM_SEND', (payload) => {
    if (!payload || typeof payload.targetId !== 'string' || typeof payload.text !== 'string') return;
    if (!limiter.allow('chat', { windowMs: 10000, max: 20 })) return;

    const text = payload.text.trim().slice(0, MAX_DM_TEXT_LEN);
    if (!text) return;

    const match = resolveSameSpaceTarget(worldState, socket.id, payload.targetId);
    if (!match) return;

    const dm = {
      id: `dm_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      senderId: socket.id,
      senderName: match.sender.name || 'Đồng nghiệp',
      targetId: match.target.id,
      text,
      timestamp: Date.now()
    };
    io.to(match.target.id).emit('DIRECT_DM_RECEIVE', dm);
  });

  /**
   * Sự kiện PLAYER_EMOTE: Phát biểu cảm Emoji hiển thị trên đầu nhân vật
   */
  socket.on('PLAYER_EMOTE', (payload) => {
    const player = worldState.getPlayer(socket.id);
    if (!player) return;
    if (!limiter.allow('chat', { windowMs: 10000, max: 20 })) return;
    if (!payload || typeof payload.emoji !== 'string' || !payload.emoji.trim()) return;

    const spaceId = player.spaceId || 'default-office';
    socket.to(`space_${spaceId}`).emit('PLAYER_EMOTE', {
      playerId: socket.id,
      emoji: payload.emoji.trim().slice(0, 8),
      timestamp: Date.now()
    });
  });

  /**
   * Sự kiện PLAYER_CHAT_BUBBLE: Phát lời nhắn thoại hiển thị trực tiếp trên đầu nhân vật
   */
  socket.on('PLAYER_CHAT_BUBBLE', (payload) => {
    const player = worldState.getPlayer(socket.id);
    if (!player) return;
    if (!limiter.allow('chat', { windowMs: 10000, max: 20 })) return;
    if (!payload || typeof payload.text !== 'string' || !payload.text.trim()) return;

    const spaceId = player.spaceId || 'default-office';
    socket.to(`space_${spaceId}`).emit('PLAYER_CHAT_BUBBLE', {
      playerId: socket.id,
      text: payload.text.trim().slice(0, 120),
      timestamp: Date.now()
    });
  });
}

module.exports = registerChatHandlers;

// server/handlers/signalHandler.js
// Máy chủ Báo hiệu WebRTC (Signaling Broker qua WebSocket)
// Chuyển tiếp các gói tin bắt tay kết nối P2P: SDP Offer, SDP Answer và ICE Candidates

const { resolveSameSpaceTarget, getSocketRateLimiter } = require('../core/rateLimiter');

const LOCK_CALL_PROXIMITY_PX = 320;

function getLockedPeersSet(player) {
  const ids = new Set();
  if (!player || !player.isCallLocked) return ids;
  if (Array.isArray(player.lockedWithIds)) {
    player.lockedWithIds.forEach(id => { if (id) ids.add(id); });
  }
  if (player.callLockedWith) ids.add(player.callLockedWith);
  return ids;
}

function isPairInActiveCallRange(sender, target) {
  if (!sender || !target) return false;
  if (getLockedPeersSet(sender).has(target.id)) return true;
  if (sender.currentRoom && target.currentRoom && sender.currentRoom === target.currentRoom) return true;
  if (sender.isSitting && target.isSitting) {
    return Math.hypot((sender.x || 0) - (target.x || 0), (sender.y || 0) - (target.y || 0)) <= LOCK_CALL_PROXIMITY_PX;
  }
  return Math.hypot((sender.x || 0) - (target.x || 0), (sender.y || 0) - (target.y || 0)) <= LOCK_CALL_PROXIMITY_PX;
}

function isPairBlockedByLock(worldState, idA, idB) {
  if (!worldState || !idA || !idB || idA === idB) return false;
  const a = worldState.getPlayer(idA);
  const b = worldState.getPlayer(idB);
  if (a && a.isCallLocked) {
    const allowedA = getLockedPeersSet(a);
    if (!allowedA.has(idB)) return true;
  }
  if (b && b.isCallLocked) {
    const allowedB = getLockedPeersSet(b);
    if (!allowedB.has(idA)) return true;
  }
  return false;
}

function releasePeerFromLockedGroup(io, worldState, leavingId, onlyPartnerId = null) {
  if (!worldState || !leavingId) return;
  const leaver = worldState.getPlayer(leavingId);
  const leaverName = (leaver && leaver.name) || 'Đồng nghiệp';

  // If leaving the entire conversation (disconnect or hideProximityVideoBar), or leaving a single pair
  const relatedIds = onlyPartnerId
    ? [leavingId, onlyPartnerId]
    : Array.from(new Set([leavingId, ...(leaver ? Array.from(getLockedPeersSet(leaver)) : [])]));

  // Find every player referencing leavingId in their lock set
  const allPlayers = worldState.getAllPlayers();
  const changedMembers = new Set();

  if (!onlyPartnerId) {
    if (leaver) {
      leaver.isCallLocked = false;
      leaver.callLockedWith = null;
      leaver.lockedWithIds = [];
      changedMembers.add(leavingId);
    }
    allPlayers.forEach(p => {
      if (!p || p.id === leavingId || !p.isCallLocked) return;
      const set = getLockedPeersSet(p);
      if (!set.has(leavingId)) return;
      set.delete(leavingId);
      const remaining = Array.from(set);
      if (remaining.length === 0) {
        p.isCallLocked = false;
        p.callLockedWith = null;
        p.lockedWithIds = [];
        changedMembers.add(p.id);
        io.to(p.id).emit('CONVERSATION_LOCK_UPDATED', {
          isLocked: false,
          lockedWithIds: [],
          byPeerId: leavingId,
          byName: leaverName
        });
      } else {
        p.lockedWithIds = remaining;
        p.callLockedWith = remaining[0];
        changedMembers.add(p.id);
      }
    });
  } else {
    // Pairwise proximity end: prune each other from lock sets
    [[leavingId, onlyPartnerId], [onlyPartnerId, leavingId]].forEach(([selfId, otherId]) => {
      const selfP = worldState.getPlayer(selfId);
      if (!selfP || !selfP.isCallLocked) return;
      const set = getLockedPeersSet(selfP);
      if (!set.has(otherId)) return;
      set.delete(otherId);
      const remaining = Array.from(set);
      if (remaining.length === 0) {
        selfP.isCallLocked = false;
        selfP.callLockedWith = null;
        selfP.lockedWithIds = [];
        changedMembers.add(selfId);
        io.to(selfId).emit('CONVERSATION_LOCK_UPDATED', {
          isLocked: false,
          lockedWithIds: [],
          byPeerId: otherId
        });
      } else {
        selfP.lockedWithIds = remaining;
        selfP.callLockedWith = remaining[0];
        changedMembers.add(selfId);
      }
    });
  }

  if (changedMembers.size > 0) {
    const spaceId = (leaver && leaver.spaceId) || 'default-office';
    io.to(`space_${spaceId}`).emit('PLAYER_LOCK_STATE_CHANGED', {
      memberIds: Array.from(changedMembers),
      userId1: leavingId,
      userId2: onlyPartnerId || relatedIds.find(x => x !== leavingId) || null,
      isLocked: Array.from(changedMembers).some(id => {
        const pl = worldState.getPlayer(id);
        return !!(pl && pl.isCallLocked);
      }),
      lockMap: Array.from(changedMembers).reduce((acc, id) => {
        const pl = worldState.getPlayer(id);
        acc[id] = pl
          ? { isCallLocked: !!pl.isCallLocked, lockedWithIds: pl.lockedWithIds || [], callLockedWith: pl.callLockedWith || null }
          : { isCallLocked: false, lockedWithIds: [], callLockedWith: null };
        return acc;
      }, {})
    });
  }
}

function registerSignalHandlers(io, socket, worldState) {
  const limiter = getSocketRateLimiter(socket);

  /**
   * SIGNAL_OFFER: Peer A gửi SDP Offer tới Peer B
   * Payload: { targetPeerId: string, sdp: RTCSessionDescriptionInit, roomId: string }
   */
  socket.on('SIGNAL_OFFER', (payload) => {
    if (!limiter.allow('signal', { windowMs: 2000, max: 60 })) return;
    if (!payload || !payload.sdp || typeof payload.sdp !== 'object') return;
    const match = resolveSameSpaceTarget(worldState, socket.id, payload.targetPeerId);
    if (!match) return;
    if (isPairBlockedByLock(worldState, socket.id, match.target.id)) return;

    // Chuyển tiếp trực tiếp tới Socket đích
    io.to(match.target.id).emit('SIGNAL_OFFER', {
      senderPeerId: socket.id,
      sdp: payload.sdp,
      roomId: typeof payload.roomId === 'string' ? payload.roomId.slice(0, 64) : undefined
    });
  });

  /**
   * SIGNAL_ANSWER: Peer B phản hồi SDP Answer về Peer A
   * Payload: { targetPeerId: string, sdp: RTCSessionDescriptionInit, roomId: string }
   */
  socket.on('SIGNAL_ANSWER', (payload) => {
    if (!limiter.allow('signal', { windowMs: 2000, max: 60 })) return;
    if (!payload || !payload.sdp || typeof payload.sdp !== 'object') return;
    const match = resolveSameSpaceTarget(worldState, socket.id, payload.targetPeerId);
    if (!match) return;
    if (isPairBlockedByLock(worldState, socket.id, match.target.id)) return;

    // Chuyển tiếp trực tiếp về Socket người khởi tạo
    io.to(match.target.id).emit('SIGNAL_ANSWER', {
      senderPeerId: socket.id,
      sdp: payload.sdp,
      roomId: typeof payload.roomId === 'string' ? payload.roomId.slice(0, 64) : undefined
    });
  });

  /**
   * SIGNAL_ICE: Trao đổi ứng viên kết nối mạng (ICE Candidates thu thập từ Google STUN)
   * Payload: { targetPeerId: string, candidate: RTCIceCandidateInit, roomId: string }
   */
  socket.on('SIGNAL_ICE', (payload) => {
    if (!limiter.allow('signal', { windowMs: 2000, max: 120 })) return;
    if (!payload || !payload.candidate || typeof payload.candidate !== 'object') return;
    const match = resolveSameSpaceTarget(worldState, socket.id, payload.targetPeerId);
    if (!match) return;
    if (isPairBlockedByLock(worldState, socket.id, match.target.id)) return;

    io.to(match.target.id).emit('SIGNAL_ICE', {
      senderPeerId: socket.id,
      candidate: payload.candidate,
      roomId: typeof payload.roomId === 'string' ? payload.roomId.slice(0, 64) : undefined
    });
  });

  /**
   * PROXIMITY_START: Khi một người tiến lại gần người khác (hoặc bấm Go To tới)
   * Đồng bộ cuộc gọi video tới các thành viên (kiểm tra khóa riêng tư ở cả 2 phía)
   */
  socket.on('PROXIMITY_START', (payload) => {
    if (!limiter.allow('signal', { windowMs: 2000, max: 40 })) return;
    if (!payload) return;
    const match = resolveSameSpaceTarget(worldState, socket.id, payload.targetPeerId);
    if (!match) return;

    if (isPairBlockedByLock(worldState, socket.id, match.target.id)) {
      if (match.target.isCallLocked && !getLockedPeersSet(match.target).has(socket.id)) {
        socket.emit('PROXIMITY_LOCKED_NOTICE', {
          targetPeerId: match.target.id,
          message: `🔒 Cuộc trò chuyện của ${match.target.name || 'người này'} đang bị khóa riêng tư.`
        });
      }
      return;
    }

    io.to(match.target.id).emit('PROXIMITY_START', {
      senderPeerId: socket.id,
      senderPlayer: match.sender
    });
  });

  /**
   * CONVERSATION_LOCK_TOGGLE: Khóa hoặc mở khóa cuộc gọi (hỗ trợ cả 2 người lẫn cuộc gọi nhóm)
   */
  socket.on('CONVERSATION_LOCK_TOGGLE', (payload) => {
    if (!limiter.allow('signal', { windowMs: 3000, max: 15 })) return;
    if (!payload || !worldState) return;
    const isLocked = !!payload.isLocked;
    const sender = worldState.getPlayer(socket.id);
    if (!sender) return;
    const senderName = sender.name || 'Đồng nghiệp';

    const rawIds = Array.isArray(payload.peerIds)
      ? payload.peerIds
      : (payload.peerId ? [payload.peerId] : []);

    const validPeerIds = [];
    for (const rawId of rawIds) {
      const match = resolveSameSpaceTarget(worldState, socket.id, rawId);
      if (!match) continue;
      if (isLocked && !isPairInActiveCallRange(sender, match.target)) continue;
      validPeerIds.push(match.target.id);
    }

    const groupSet = new Set([socket.id, ...validPeerIds]);
    if (!isLocked) {
      const senderSpace = sender.spaceId || 'default-office';
      getLockedPeersSet(sender).forEach((id) => {
        const peer = worldState.getPlayer(id);
        if (peer && !peer.isNpc && (peer.spaceId || 'default-office') === senderSpace) {
          groupSet.add(id);
        }
      });
    }

    const groupIds = Array.from(groupSet);
    if (groupIds.length < 2 && isLocked) return;

    const lockMap = {};
    groupIds.forEach(id => {
      const member = worldState.getPlayer(id);
      if (!member) return;
      if (isLocked) {
        const others = groupIds.filter(otherId => otherId !== id);
        member.isCallLocked = true;
        member.lockedWithIds = others;
        member.callLockedWith = others[0] || null;
      } else {
        member.isCallLocked = false;
        member.lockedWithIds = [];
        member.callLockedWith = null;
      }
      lockMap[id] = {
        isCallLocked: !!member.isCallLocked,
        lockedWithIds: member.lockedWithIds || [],
        callLockedWith: member.callLockedWith || null
      };
    });

    groupIds.forEach(id => {
      if (id === socket.id) return;
      io.to(id).emit('CONVERSATION_LOCK_UPDATED', {
        isLocked,
        lockedWithIds: groupIds,
        byPeerId: socket.id,
        byName: senderName
      });
    });

    const lockSpace = sender.spaceId || 'default-office';
    io.to(`space_${lockSpace}`).emit('PLAYER_LOCK_STATE_CHANGED', {
      memberIds: groupIds,
      userId1: socket.id,
      userId2: groupIds.find(id => id !== socket.id) || null,
      isLocked,
      lockMap
    });
  });

  /**
   * PROXIMITY_END: Khi một thành viên rời khỏi cuộc gọi thoại
   */
  socket.on('PROXIMITY_END', (payload) => {
    if (!limiter.allow('signal', { windowMs: 2000, max: 40 })) return;
    if (!payload) return;
    const match = resolveSameSpaceTarget(worldState, socket.id, payload.targetPeerId);
    if (!match) return;

    releasePeerFromLockedGroup(io, worldState, socket.id, match.target.id);
    io.to(match.target.id).emit('PROXIMITY_END', {
      senderPeerId: socket.id,
      manualLeave: !!payload.manualLeave
    });
  });

  /**
   * SCREEN_SHARE_STATE: Thông báo trạng thái chia sẻ màn hình tới các peer trong cuộc gọi
   */
  socket.on('SCREEN_SHARE_STATE', (payload) => {
    if (!limiter.allow('signal', { windowMs: 2000, max: 20 })) return;
    if (!payload) return;
    const targets = Array.isArray(payload.targetPeerIds) && payload.targetPeerIds.length > 0
      ? payload.targetPeerIds
      : (payload.targetPeerId ? [payload.targetPeerId] : []);
    targets.forEach((tid) => {
      const match = resolveSameSpaceTarget(worldState, socket.id, tid);
      if (!match) return;
      if (isPairBlockedByLock(worldState, socket.id, match.target.id)) return;
      io.to(match.target.id).emit('SCREEN_SHARE_STATE', {
        senderPeerId: socket.id,
        isSharing: !!payload.isSharing,
        sourceLabel: typeof payload.sourceLabel === 'string' ? payload.sourceLabel.slice(0, 64) : 'Toàn màn hình',
        optimizeVideo: !!payload.optimizeVideo,
        shareAudio: !!payload.shareAudio
      });
    });
  });

  /**
   * CAMERA_STATE: Đồng bộ trạng thái bật/tắt camera để các peer cập nhật khung video và bubble trên đầu nhân vật
   */
  socket.on('CAMERA_STATE', (payload) => {
    if (!limiter.allow('signal', { windowMs: 2000, max: 20 })) return;
    const user = worldState ? worldState.getPlayer(socket.id) : null;
    if (!user) return;
    const isCameraOn = !!(payload && payload.isCameraOn);
    const spaceId = user.spaceId || 'default-office';
    user.isCameraOn = isCameraOn;
    socket.to(`space_${spaceId}`).emit('CAMERA_STATE', {
      senderPeerId: socket.id,
      isCameraOn
    });
  });

  /**
   * CALL_BOARD_SYNC: Đồng bộ boardId ổn định cho cuộc gọi ngoài hành lang giữa các thành viên
   */
  socket.on('CALL_BOARD_SYNC', (payload) => {
    if (!limiter.allow('signal', { windowMs: 2000, max: 20 })) return;
    if (!payload || typeof payload.boardId !== 'string') return;
    const boardId = payload.boardId.trim().slice(0, 128);
    if (!/^[a-zA-Z0-9_:-]+$/.test(boardId)) return;
    const targets = Array.isArray(payload.targetPeerIds)
      ? payload.targetPeerIds
      : (payload.targetPeerId ? [payload.targetPeerId] : []);
    targets.forEach((tid) => {
      const match = resolveSameSpaceTarget(worldState, socket.id, tid);
      if (!match) return;
      io.to(match.target.id).emit('CALL_BOARD_SYNC', {
        senderPeerId: socket.id,
        boardId
      });
    });
  });
}

registerSignalHandlers.isPairBlockedByLock = isPairBlockedByLock;
registerSignalHandlers.releasePeerFromLockedGroup = releasePeerFromLockedGroup;
module.exports = registerSignalHandlers;

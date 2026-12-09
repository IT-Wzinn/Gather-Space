// Network - WebSocket / Socket.io Initialization
let socket = null;
if (typeof io !== 'undefined') {
  socket = io();
  window.socket = socket;
  if (window.networkMonitor) {
    window.networkMonitor.attachSocket(socket);
  }

  socket.on('connect', () => {
    console.log('[Network] Connected to server via Socket ID:', socket.id);
    if (typeof window.emitPendingAutoJoinIfReady === 'function') {
      window.emitPendingAutoJoinIfReady();
    }
  });

  socket.on('connect_error', (err) => {
    console.warn('[Network] Socket connection error:', err.message);
  });

  socket.on('JOIN_ERROR', (errData = {}) => {
    console.warn('[Network] Join rejected:', errData.code, errData.message);
    clearMapSession();
    if (typeof showRoomBannerToast === 'function') {
      showRoomBannerToast(errData.message || 'Không thể vào phòng.');
    }
    if (errData.code === 'ROOM_LOCKED' && window.currentCreatedRoom) {
      window.currentCreatedRoom.unlocked = false;
      window.currentCreatedRoom.roomAccessToken = '';
      if (typeof window.setActiveWorkspaceRoom === 'function') {
        window.setActiveWorkspaceRoom(window.currentCreatedRoom, { skipUrlSync: true });
      }
      if (typeof switchView === 'function') {
        switchView('prejoin');
      }
    }
  });

  socket.on('disconnect', (reason) => {
    console.log('[Network] Disconnected from server:', reason);
    if (window.mapEngineInstance) {
      window.mapEngineInstance.setRemotePlayers([]);
    }
    onlineRemotePlayers = [];
    updateOnlineRoster();
  });

  // Receive server-assigned non-overlapping spawn position for self
  socket.on('SPAWN_POSITION', ({ x, y, direction }) => {
    window.hasReceivedSpawnPos = true;
    lastSentMovement = {
      x: Math.round(x),
      y: Math.round(y),
      direction: direction || 'up',
      isMoving: false
    };
    if (window.mapEngineInstance && typeof window.mapEngineInstance.setPlayerPosition === 'function') {
      window.mapEngineInstance.setPlayerPosition(x, y, direction);
      if (window.mapEngineInstance.camera && typeof window.mapEngineInstance.clampCamera === 'function') {
        window.mapEngineInstance.camera.x = x;
        window.mapEngineInstance.camera.y = y;
        window.mapEngineInstance.clampCamera();
      }
    }
  });

  // Receive full roster of existing players in office
  socket.on('CURRENT_PLAYERS', (players) => {
    console.log(`[Network] Received ${players.length} online remote player(s)`);
    if (!window.remoteCameraStates) window.remoteCameraStates = new Map();
    if (Array.isArray(players)) {
      players.forEach(p => {
        if (p && p.id && !p.isNpc) window.remoteCameraStates.set(p.id, !!p.isCameraOn);
      });
    }
    if (window.mapEngineInstance) {
      window.mapEngineInstance.setRemotePlayers(players);
    }
    onlineRemotePlayers = Array.isArray(players) ? players.filter(p => !p.isNpc) : [];
    updateOnlineRoster();
    if (typeof window.syncSpaceCameraPeerConnections === 'function') {
      window.syncSpaceCameraPeerConnections();
    }
  });

  // Batch update positions for ambient NPCs walking on the map
  socket.on('NPC_TICK', (updates) => {
    if (!Array.isArray(updates) || !window.mapEngineInstance) return;
    updates.forEach(u => window.mapEngineInstance.updateRemotePlayer(u));
  });

  // A new remote player joined the office
  socket.on('PLAYER_JOINED', (newPlayer) => {
    console.log(`[Network] Player joined office: "${newPlayer.name}" (${newPlayer.id})`);
    if (!window.remoteCameraStates) window.remoteCameraStates = new Map();
    if (newPlayer && newPlayer.id && !newPlayer.isNpc) {
      window.remoteCameraStates.set(newPlayer.id, !!newPlayer.isCameraOn);
    }
    if (window.mapEngineInstance) {
      window.mapEngineInstance.addRemotePlayer(newPlayer);
      if (typeof window.mapEngineInstance.triggerSpawnEffect === 'function') {
        const rp = window.mapEngineInstance.remotePlayers.get(newPlayer.id);
        window.mapEngineInstance.triggerSpawnEffect(newPlayer.x, newPlayer.y, rp || newPlayer, true);
      }
    }
    updateOnlineRoster();
    if (typeof window.syncSpaceCameraPeerConnections === 'function') {
      window.syncSpaceCameraPeerConnections();
    }
  });

  socket.on('PLAYER_PROFILE_UPDATED', (data) => {
    if (!data || !data.id) return;
    if (window.mapEngineInstance && window.mapEngineInstance.remotePlayers) {
      const rp = window.mapEngineInstance.remotePlayers.get(data.id);
      if (rp) {
        if (typeof data.email === 'string') rp.email = data.email;
        if (typeof data.avatarUrl === 'string') rp.avatarUrl = data.avatarUrl;
      }
    }
    const cached = (onlineRemotePlayers || []).find(p => p.id === data.id);
    if (cached) {
      if (typeof data.email === 'string') cached.email = data.email;
      if (typeof data.avatarUrl === 'string') cached.avatarUrl = data.avatarUrl;
    }
    updateOnlineRoster();
  });

  socket.on('PLAYER_STATUS_UPDATED', (data) => {
    if (!data || !data.id) return;
    const isOffline = !!data.isOffline;
    if (window.mapEngineInstance && typeof window.mapEngineInstance.updateRemotePlayer === 'function') {
      window.mapEngineInstance.updateRemotePlayer({ id: data.id, isOffline });
    }
    const cached = (onlineRemotePlayers || []).find(p => p.id === data.id);
    if (cached) {
      cached.isOffline = isOffline;
    }
    updateOnlineRoster();
  });

  // A remote player moved
  socket.on('PLAYER_MOVED', (data) => {
    if (window.mapEngineInstance) {
      window.mapEngineInstance.updateRemotePlayer(data);
    }
    if (data && !data.isNpc && typeof window.scheduleSpaceCameraSync === 'function') {
      window.scheduleSpaceCameraSync();
    }
    if (data && data.currentRoom !== undefined) {
      updateOnlineRoster();
    }
  });

  // A remote player left or disconnected
  socket.on('PLAYER_LEFT', (data) => {
    console.log(`[Network] Player left office: ${data.playerId}`);
    if (data && data.playerId && window.remoteCameraStates) {
      window.remoteCameraStates.delete(data.playerId);
    }
    if (window.webrtcManager && data && data.playerId) {
      window.webrtcManager.removePeer(data.playerId);
    }
    if (window.mapEngineInstance) {
      window.mapEngineInstance.removeRemotePlayer(data.playerId);
    }
    updateOnlineRoster();
  });

  // Receive network chat message (Broadcast or Geocasting Nearby)
  socket.on('CHAT_RECEIVE', (msgData) => {
    renderReceivedChatMessage(msgData);
  });

  // Receive network wave greeting
  socket.on('USER_WAVED', (data) => {
    const senderName = data.senderName || 'Đồng nghiệp';
    showRoomBannerToast(`👋 ${senderName} vừa vẫy tay chào bạn!`);
    if (typeof window.triggerVideoCardWaveForPeer === 'function' && data.senderId) {
      window.triggerVideoCardWaveForPeer(data.senderId);
    }
    if (typeof window.recordDirectActivity === 'function') {
      window.recordDirectActivity({ id: data.senderId, name: senderName }, {
        senderId: data.senderId,
        senderName,
        text: `${senderName} waved at you`,
        timestamp: Date.now(),
        isWave: true
      });
    }
  });

  // Receive 1-on-1 Direct Message in profile chat card -> auto-expand tall DM card + play sound
  socket.on('DIRECT_DM_RECEIVE', (dm) => {
    if (!dm) return;
    const isFromOther = Boolean(dm.senderId && (!socket || dm.senderId !== socket.id));
    let senderPeer = { id: dm.senderId, name: dm.senderName || 'Đồng nghiệp' };
    if (dm.senderId && window.mapEngineInstance && window.mapEngineInstance.remotePlayers) {
      const rp = window.mapEngineInstance.remotePlayers.get(dm.senderId);
      if (rp) senderPeer = rp;
    } else if (dm.senderId && Array.isArray(onlineRemotePlayers)) {
      const found = onlineRemotePlayers.find((p) => p && p.id === dm.senderId);
      if (found) senderPeer = found;
    }

    if (typeof window.recordDirectActivity === 'function') {
      window.recordDirectActivity(senderPeer, dm);
    }
    if (isFromOther) {
      if (typeof window.playDmNotificationSound === 'function') {
        window.playDmNotificationSound();
      }
      if (typeof window.openUserProfileCard === 'function') {
        window.openUserProfileCard(senderPeer);
        if (typeof window.setProfileChatExpanded === 'function') {
          window.setProfileChatExpanded(true);
        }
      }
    }
    showRoomBannerToast(`💬 ${dm.senderName || 'Đồng nghiệp'}: ${dm.text}`);
  });

  // Phase 4: Room Events & WebRTC Mesh Coordination
  socket.on('ROOM_MEMBERS', ({ roomId, roomName, peers }) => {
    console.log(`[Network:Room] Joined room "${roomName}" (${roomId}) with ${peers.length} existing peer(s)`);
    if (window.webrtcManager) {
      window.webrtcManager.joinMeetingRoom(roomId, peers);
    }
    peers.forEach(p => addRemoteVideoTilePlaceholder(p.id, p.name));
  });

  socket.on('ROOM_PEER_JOINED', ({ peerId, player, roomId }) => {
    console.log(`[Network:Room] Peer joined room:`, player ? player.name : peerId);
    showRoomBannerToast(`${(player && player.name) || 'Đồng nghiệp'} đã bước vào phòng`);
    addRemoteVideoTilePlaceholder(peerId, player ? player.name : 'Đồng nghiệp');
  });

  socket.on('ROOM_PEER_LEFT', ({ peerId, roomId }) => {
    console.log(`[Network:Room] Peer left room:`, peerId);
    if (window.webrtcManager) {
      window.webrtcManager.removePeer(peerId);
    }
    removeRemoteVideoTile(peerId);
    if (typeof window.removePeerFromGroupCall === 'function') {
      window.removePeerFromGroupCall(peerId, false);
    }
  });

  // Proximity & group video call synchronization across participants
  socket.on('PROXIMITY_START', ({ senderPeerId, senderPlayer }) => {
    if (typeof window.isPeerAllowedInCall === 'function' && !window.isPeerAllowedInCall(senderPlayer || senderPeerId)) {
      return;
    }
    if (window.remoteLeftCallPeers && senderPeerId) {
      window.remoteLeftCallPeers.delete(senderPeerId);
    }
    const isLocallyDismissed = (window.dismissedProximityPeerIds && window.dismissedProximityPeerIds.has(senderPeerId))
      || window.dismissedProximityPeerId === senderPeerId;
    if (isLocallyDismissed) {
      return;
    }
    let peer = null;
    if (window.mapEngineInstance && window.mapEngineInstance.remotePlayers) {
      peer = window.mapEngineInstance.remotePlayers.get(senderPeerId);
    }
    if (!peer && senderPlayer) {
      peer = senderPlayer;
    }
    if (!peer) {
      peer = { id: senderPeerId, name: 'Đồng nghiệp' };
    }
    if (typeof window.isPeerAllowedInCall === 'function' && !window.isPeerAllowedInCall(peer)) {
      return;
    }
    showProximityVideoBar(peer, false);
  });

  socket.on('PROXIMITY_END', ({ senderPeerId, manualLeave }) => {
    if (manualLeave && senderPeerId) {
      if (!window.remoteLeftCallPeers) window.remoteLeftCallPeers = new Set();
      window.remoteLeftCallPeers.add(senderPeerId);
    }
    if (typeof window.removePeerFromGroupCall === 'function') {
      window.removePeerFromGroupCall(senderPeerId, false);
    } else if (window.activeProximityPeer && window.activeProximityPeer.id === senderPeerId) {
      hideProximityVideoBar(false);
    }
  });

  socket.on('SCREEN_SHARE_STATE', ({ senderPeerId, isSharing, sourceLabel }) => {
    const inGroupCall = window.activeCallPeers && window.activeCallPeers.has(senderPeerId);
    const matchesSingle = window.activeProximityPeer && window.activeProximityPeer.id === senderPeerId;
    if (!inGroupCall && !matchesSingle) return;
    if (typeof window.applyRemoteScreenShareState === 'function') {
      window.applyRemoteScreenShareState(senderPeerId, isSharing, sourceLabel);
    }
  });

  socket.on('CAMERA_STATE', ({ senderPeerId, isCameraOn: remoteCam }) => {
    if (!senderPeerId) return;
    if (!window.remoteCameraStates) window.remoteCameraStates = new Map();
    window.remoteCameraStates.set(senderPeerId, !!remoteCam);
    if (window.mapEngineInstance && window.mapEngineInstance.remotePlayers) {
      const rp = window.mapEngineInstance.remotePlayers.get(senderPeerId);
      if (rp) rp.isCameraOn = !!remoteCam;
    }
    if (typeof renderGroupCallVideoCards === 'function') {
      renderGroupCallVideoCards();
    }
    if (typeof window.syncWhiteboardParticipantsUI === 'function') {
      window.syncWhiteboardParticipantsUI();
    }
    if (remoteCam && typeof window.ensureSpaceCameraPeerConnection === 'function') {
      window.ensureSpaceCameraPeerConnection(senderPeerId);
    }
  });

  // Khóa/mở khóa cuộc trò chuyện từ người cùng gọi
  socket.on('CONVERSATION_LOCK_UPDATED', ({ isLocked, lockedWithIds, byPeerId, byName }) => {
    const myId = socket ? socket.id : null;
    window.lockedCallMemberIds = new Set();
    if (isLocked && Array.isArray(lockedWithIds)) {
      lockedWithIds.forEach(id => { if (id && id !== myId) window.lockedCallMemberIds.add(id); });
    }
    updateCallLockUI(isLocked);
    const peerObj = byPeerId && window.mapEngineInstance?.remotePlayers?.get(byPeerId);
    const peerName = byName || (peerObj && peerObj.name) || (window.activeProximityPeer && window.activeProximityPeer.name) || 'Đồng nghiệp';
    const msg = isLocked
      ? `🔒 ${peerName} đã khóa cuộc trò chuyện này (Private).`
      : `🔓 ${peerName} đã mở khóa cuộc trò chuyện.`;
    showRoomBannerToast(msg);
  });

  // Đồng bộ trạng thái khóa cuộc gọi của tất cả người chơi (hỗ trợ cả 2 người lẫn nhóm)
  socket.on('PLAYER_LOCK_STATE_CHANGED', (payload) => {
    if (!payload) return;
    const { userId1, userId2, memberIds, isLocked, lockMap } = payload;
    const applyState = (id, state) => {
      if (!id) return;
      if (window.mapEngineInstance && window.mapEngineInstance.remotePlayers) {
        const rp = window.mapEngineInstance.remotePlayers.get(id);
        if (rp) {
          rp.isCallLocked = !!state.isCallLocked;
          rp.lockedWithIds = Array.isArray(state.lockedWithIds) ? state.lockedWithIds : [];
          rp.callLockedWith = state.callLockedWith || null;
        }
      }
      if (onlineRemotePlayers && Array.isArray(onlineRemotePlayers)) {
        const op = onlineRemotePlayers.find(x => x && x.id === id);
        if (op) {
          op.isCallLocked = !!state.isCallLocked;
          op.lockedWithIds = Array.isArray(state.lockedWithIds) ? state.lockedWithIds : [];
          op.callLockedWith = state.callLockedWith || null;
        }
      }
      if (window.activeProximityPeer && window.activeProximityPeer.id === id) {
        window.activeProximityPeer.isCallLocked = !!state.isCallLocked;
        window.activeProximityPeer.lockedWithIds = Array.isArray(state.lockedWithIds) ? state.lockedWithIds : [];
        window.activeProximityPeer.callLockedWith = state.callLockedWith || null;
      }
      if (window.activeCallPeers && window.activeCallPeers.has(id)) {
        const ap = window.activeCallPeers.get(id);
        ap.isCallLocked = !!state.isCallLocked;
        ap.lockedWithIds = Array.isArray(state.lockedWithIds) ? state.lockedWithIds : [];
        ap.callLockedWith = state.callLockedWith || null;
      }
    };

    if (lockMap && typeof lockMap === 'object') {
      Object.entries(lockMap).forEach(([id, state]) => applyState(id, state));
    } else if (Array.isArray(memberIds) && memberIds.length > 0) {
      memberIds.forEach(id => {
        const others = isLocked ? memberIds.filter(x => x !== id) : [];
        applyState(id, { isCallLocked: !!isLocked, lockedWithIds: others, callLockedWith: others[0] || null });
      });
    } else {
      applyState(userId1, { isCallLocked: !!isLocked, lockedWithIds: isLocked && userId2 ? [userId2] : [], callLockedWith: isLocked ? userId2 : null });
      applyState(userId2, { isCallLocked: !!isLocked, lockedWithIds: isLocked && userId1 ? [userId1] : [], callLockedWith: isLocked ? userId1 : null });
    }

    if (window.mapEngineInstance && typeof window.mapEngineInstance.evaluateGroupCalls === 'function') {
      window.mapEngineInstance.evaluateGroupCalls();
    }
  });

  // Thông báo khi cố gắng tham gia cuộc gọi đã bị khóa
  socket.on('CALL_BOARD_SYNC', ({ boardId }) => {
    if (typeof boardId === 'string' && boardId.trim()) {
      window.activeHallwayBoardId = boardId.trim();
    }
  });

  socket.on('PROXIMITY_LOCKED_NOTICE', ({ targetPeerId, message }) => {
    showRoomBannerToast(message || '🔒 Cuộc trò chuyện này đang bị khóa riêng tư.');
  });

  // Nhận Emoji Reaction trên đầu nhân vật từ người dùng khác
  socket.on('PLAYER_EMOTE', ({ playerId, emoji }) => {
    if (window.mapEngineInstance && typeof window.mapEngineInstance.triggerOverheadEmoji === 'function') {
      window.mapEngineInstance.triggerOverheadEmoji(emoji, playerId);
    }
  });

  // Nhận Speech Bubble Chat trên đầu nhân vật từ người dùng khác
  socket.on('PLAYER_CHAT_BUBBLE', ({ playerId, text }) => {
    if (window.mapEngineInstance && typeof window.mapEngineInstance.triggerOverheadChat === 'function') {
      window.mapEngineInstance.triggerOverheadChat(text, playerId);
    }
  });
}

// Network Movement Synchronization with Throttling (30Hz ~ 33ms)
let lastMoveEmitTime = 0;
const MOVE_THROTTLE_MS = 33; // 30Hz: Giới hạn tối đa 30 gói tin/giây chống bão mạng
let lastSentMovement = { x: null, y: null, direction: null, isMoving: false };

function setupNetworkMovementSync() {
  if (!window.mapEngineInstance || window.__networkSyncInitialized) return;
  window.__networkSyncInitialized = true;

  window.mapEngineInstance.onMovement = (pos) => {
    if (!socket || !socket.connected || !window.hasReceivedSpawnPos) return;

    const now = performance.now();
    const timeElapsed = now - lastMoveEmitTime;
    const posChanged = pos.x !== lastSentMovement.x || pos.y !== lastSentMovement.y;
    const stateChanged =
      pos.isMoving !== lastSentMovement.isMoving ||
      pos.direction !== lastSentMovement.direction ||
      !!pos.isSitting !== !!lastSentMovement.isSitting ||
      pos.seatId !== lastSentMovement.seatId;

    // Send packet if:
    // 1. Throttling interval (33ms) elapsed AND player moved
    // OR 2. State changed (e.g. stopped walking, changed direction, sat down/stood up)
    if ((timeElapsed >= MOVE_THROTTLE_MS && posChanged) || stateChanged) {
      socket.emit('PLAYER_MOVE', {
        x: pos.x,
        y: pos.y,
        direction: pos.direction,
        isMoving: pos.isMoving,
        isSitting: !!pos.isSitting,
        seatId: pos.seatId || null
      });

      lastMoveEmitTime = now;
      lastSentMovement = { ...pos };
      if (posChanged && typeof window.scheduleSpaceCameraSync === 'function') {
        window.scheduleSpaceCameraSync();
      }
    }
  };
}

// Spatial Room Detection & WebRTC Video Strip Coordination (Phase 4)
let roomToastTimer = null;

function showRoomBannerToast(text) {
  const toast = document.getElementById('roomBannerToast');
  const toastText = document.getElementById('roomBannerText');
  if (!toast || !toastText) return;

  toastText.textContent = text;
  toast.classList.remove('hidden');

  if (roomToastTimer) clearTimeout(roomToastTimer);
  roomToastTimer = setTimeout(() => {
    toast.classList.add('hidden');
  }, 3500);
}

function showMeetingVideoGridUI(roomName) {
  const grid = document.getElementById('meetingVideoGrid');
  const title = document.getElementById('meetingRoomTitle');
  const localVideo = document.getElementById('meetingLocalVideo');
  const localPlaceholder = document.getElementById('localTilePlaceholder');
  const localName = document.getElementById('localTileName');
  const currentName = userNameInput ? (userNameInput.value.trim() || 'Bạn') : 'Bạn';

  if (!grid) return;
  grid.classList.remove('hidden');
  if (title) title.textContent = `📹 ${roomName}`;
  if (localName) localName.textContent = `${currentName} (Local)`;

  // Attach local stream if active
  if (mediaStream && localVideo) {
    localVideo.srcObject = mediaStream;
    localVideo.play().catch(e => console.warn(e));
    if (localPlaceholder) localPlaceholder.style.display = 'none';
  } else if (localPlaceholder) {
    localPlaceholder.style.display = 'flex';
  }
}

function hideMeetingVideoGridUI() {
  const grid = document.getElementById('meetingVideoGrid');
  if (grid) grid.classList.add('hidden');

  // Clear remote peer video tiles
  const container = document.getElementById('videoStreamsContainer');
  if (container) {
    const tiles = container.querySelectorAll('.remote-tile');
    tiles.forEach(tile => tile.remove());
  }
}

function addRemoteVideoTilePlaceholder(peerId, peerName = 'Đồng nghiệp') {
  const container = document.getElementById('videoStreamsContainer');
  if (!container) return;

  let existing = document.getElementById(`peer-tile-${peerId}`);
  if (!existing) {
    const firstChar = (peerName || 'U').charAt(0).toUpperCase();
    const tile = document.createElement('div');
    tile.className = 'video-tile remote-tile';
    tile.id = `peer-tile-${peerId}`;
    tile.innerHTML = `
      <video id="video-stream-${peerId}" autoplay playsinline></video>
      <div class="video-tile-placeholder" id="placeholder-${peerId}">
        <div class="tile-avatar" style="background: #8b5cf6;">${firstChar}</div>
        <span>${escapeHtml(peerName)}</span>
      </div>
      <span class="video-tile-name">${escapeHtml(peerName)}</span>
    `;
    container.appendChild(tile);
  }
}

function renderRemoteVideoTile(peerId, stream) {
  addRemoteVideoTilePlaceholder(peerId);
  const videoElem = document.getElementById(`video-stream-${peerId}`);
  const placeholder = document.getElementById(`placeholder-${peerId}`);
  if (videoElem && stream) {
    videoElem.srcObject = stream;
    videoElem.play().catch(e => console.warn(e));
    if (placeholder) placeholder.style.display = 'none';
  }
}

function removeRemoteVideoTile(peerId) {
  const tile = document.getElementById(`peer-tile-${peerId}`);
  if (tile) tile.remove();
}

// Spatial Proximity Video Call Bar (Gather Town style)
window.activeProximityPeer = null;
window.isConversationLocked = false;
window.lockedCallMemberIds = new Set();

function isPeerAllowedInCall(peerOrId) {
  const peerId = typeof peerOrId === 'string' ? peerOrId : (peerOrId && peerOrId.id);
  if (!peerId) return false;
  const myId = socket ? socket.id : null;
  if (window.isConversationLocked) {
    if (!window.lockedCallMemberIds || !window.lockedCallMemberIds.has(peerId)) {
      return false;
    }
  }
  const rp = (window.mapEngineInstance && window.mapEngineInstance.remotePlayers && window.mapEngineInstance.remotePlayers.get(peerId))
    || (typeof peerOrId === 'object' ? peerOrId : null);
  if (rp && rp.isCallLocked) {
    const allowedByList = Array.isArray(rp.lockedWithIds) && rp.lockedWithIds.includes(myId);
    const allowedByLegacy = !!(rp.callLockedWith && myId && rp.callLockedWith === myId);
    if (!allowedByList && !allowedByLegacy) return false;
  }
  return true;
}
window.isPeerAllowedInCall = isPeerAllowedInCall;

function updateCallLockUI(isLocked) {
  window.isConversationLocked = !!isLocked;
  const lockBtn = document.getElementById('callLockBtn');
  const lockShackle = document.getElementById('callLockShackle');
  const footer = document.getElementById('proximityVideoFooter');

  if (lockBtn) {
    if (window.isConversationLocked) {
      lockBtn.classList.add('locked');
      lockBtn.title = 'Mở khóa cuộc trò chuyện (Unlock conversation)';
      if (lockShackle) lockShackle.setAttribute('d', 'M7 11V7a5 5 0 0 1 10 0v4');
    } else {
      lockBtn.classList.remove('locked');
      lockBtn.title = 'Khóa cuộc trò chuyện (Lock conversation)';
      if (lockShackle) lockShackle.setAttribute('d', 'M7 11V7a5 5 0 0 1 9.9-1');
    }
  }

  if (footer) {
    if (window.isConversationLocked) {
      footer.innerHTML = `🔒 Conversation is locked (Private)`;
      footer.style.color = '#fca5a5';
    } else {
      footer.textContent = 'Nearby people may listen in';
      footer.style.color = '';
    }
  }
}

function toggleConversationLock() {
  const activeIds = window.activeCallPeers && window.activeCallPeers.size > 0
    ? Array.from(window.activeCallPeers.keys()).filter(Boolean)
    : (window.activeProximityPeer && window.activeProximityPeer.id ? [window.activeProximityPeer.id] : []);
  if (activeIds.length === 0) return;

  const newLockState = !window.isConversationLocked;
  if (newLockState) {
    window.lockedCallMemberIds = new Set(activeIds);
  } else {
    window.lockedCallMemberIds = new Set();
  }
  updateCallLockUI(newLockState);

  if (socket && socket.connected) {
    socket.emit('CONVERSATION_LOCK_TOGGLE', {
      peerIds: activeIds,
      peerId: activeIds[0],
      isLocked: newLockState
    });
  }

  const msg = newLockState
    ? '🔒 Bạn đã khóa cuộc trò chuyện này. Người khác sẽ không thể tham gia.'
    : '🔓 Bạn đã mở khóa cuộc trò chuyện.';
  showRoomBannerToast(msg);
}

function setupCallLockControls() {
  const lockBtn = document.getElementById('callLockBtn');
  const bar = document.getElementById('proximityVideoBar');
  if (bar) {
    bar.addEventListener('mousedown', (e) => e.stopPropagation());
    bar.addEventListener('mouseup', (e) => e.stopPropagation());
  }
  if (lockBtn) {
    lockBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      toggleConversationLock();
    });
  }

  // Top-Right 3 Dark Buttons (PiP, Map, Grid)
  const pipBtn = document.getElementById('callPipBtn');
  const mapBtn = document.getElementById('callMapBtn');
  const gridBtn = document.getElementById('callGridBtn');
  const localCard = document.getElementById('localCallCard');
  const remoteCard = document.getElementById('remoteCallCard');

  window.activeCallPeers = window.activeCallPeers || new Map();
  window.dismissedProximityPeerIds = window.dismissedProximityPeerIds || new Set();

  function setCallSpotlight(targetCardId) {
    if (!bar) return;
    const cardsContainer = bar.querySelector('.proximity-video-cards');
    const allCards = cardsContainer ? Array.from(cardsContainer.querySelectorAll('.call-video-card')) : [];
    if (!targetCardId || !bar.classList.contains('grid-mode')) {
      bar.classList.remove('has-spotlight');
      allCards.forEach(c => c.classList.remove('spotlight-main', 'spotlight-thumb'));
      return;
    }

    bar.classList.add('has-spotlight');
    allCards.forEach(c => {
      const isMain = c.id === targetCardId;
      c.classList.toggle('spotlight-main', isMain);
      c.classList.toggle('spotlight-thumb', !isMain);
    });
  }
  window.setCallSpotlight = setCallSpotlight;

  function bindCallCardEvents(card) {
    if (!card || card.dataset.callCardBound === '1') return;
    card.dataset.callCardBound = '1';
    const unpinBtn = card.querySelector('.call-card-unpin-btn');
    if (unpinBtn) {
      unpinBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        setCallSpotlight(null);
      });
    }
    card.addEventListener('click', (e) => {
      e.stopPropagation();
      if (!bar || !bar.classList.contains('grid-mode')) return;
      if (card.classList.contains('spotlight-main')) {
        setCallSpotlight(null);
      } else {
        setCallSpotlight(card.id);
      }
    });
  }
  window.bindCallCardEvents = bindCallCardEvents;

  [localCard, remoteCard].forEach(bindCallCardEvents);

  function setCallViewMode(mode) {
    const isGrid = mode === 'grid';
    if (!isGrid) {
      setCallSpotlight(null);
    }
    if (bar) {
      bar.classList.toggle('grid-mode', isGrid);
    }
    if (gridBtn) gridBtn.classList.toggle('active', isGrid);
    if (mapBtn) mapBtn.classList.toggle('active', !isGrid);

    if (isGrid) {
      if (typeof closeUserProfileCard === 'function') {
        closeUserProfileCard(false);
      }
    } else if (window.activeProximityPeer && typeof openUserProfileCard === 'function') {
      openUserProfileCard(window.activeProximityPeer);
    }
  }
  window.setCallViewMode = setCallViewMode;

  if (pipBtn) {
    pipBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      setCallViewMode('map');
      showRoomBannerToast('📺 Chế độ xem thu nhỏ (Mini view)');
    });
  }
  if (mapBtn) {
    mapBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      setCallViewMode('map');
      if (window.mapEngineInstance) {
        window.mapEngineInstance.camera.x = window.mapEngineInstance.player.x;
        window.mapEngineInstance.camera.y = window.mapEngineInstance.player.y;
        window.mapEngineInstance.clampCamera();
      }
      showRoomBannerToast('🗺️ Chế độ thu gọn trên bản đồ (Map view)');
    });
  }
  if (gridBtn) {
    gridBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (bar && bar.classList.contains('grid-mode') && bar.classList.contains('has-spotlight')) {
        setCallSpotlight(null);
        return;
      }
      const nextMode = bar && bar.classList.contains('grid-mode') ? 'map' : 'grid';
      setCallViewMode(nextMode);
    });
  }
}

function getPeerForCallCard(videoEl, placeholderEl, stream, peerId = null) {
  if (!videoEl || !placeholderEl) return;
  if (!stream) {
    videoEl.srcObject = null;
    videoEl.classList.remove('active');
    placeholderEl.style.display = 'flex';
    return;
  }
  if (videoEl.srcObject !== stream) {
    videoEl.srcObject = stream;
  }
  const safePlay = () => {
    const p = videoEl.play();
    if (p !== undefined) {
      p.catch(() => {
        // Fallback to muted if browser blocks unmuted autoplay before interaction
        videoEl.muted = true;
        videoEl.play().catch(() => {});
      });
    }
  };
  safePlay();

  const checkDimensions = () => {
    const knownCamState = peerId && window.remoteCameraStates ? window.remoteCameraStates.get(peerId) : undefined;
    const hasLiveTrack = stream.getVideoTracks().some(t => t.readyState === 'live' && t.enabled);
    const isRealCam = knownCamState === true
      ? (videoEl.videoWidth > 0 && hasLiveTrack)
      : (knownCamState === false ? false : videoEl.videoWidth > 200);
    if (isRealCam) {
      safePlay();
      videoEl.classList.add('active');
      placeholderEl.style.display = 'none';
    } else {
      videoEl.classList.remove('active');
      placeholderEl.style.display = 'flex';
    }
  };
  videoEl.onloadedmetadata = checkDimensions;
  videoEl.onresize = checkDimensions;
  videoEl.onplaying = checkDimensions;
  checkDimensions();
}

function renderGroupCallVideoCards() {
  const bar = document.getElementById('proximityVideoBar');
  const cardsContainer = bar ? bar.querySelector('.proximity-video-cards') : null;
  if (!bar || !cardsContainer) return;

  const peers = window.activeCallPeers ? Array.from(window.activeCallPeers.values()) : [];
  bar.classList.toggle('group-multi', peers.length >= 2);

  // Remove stale extra remote peer cards (> peer #0)
  const keepIds = new Set(peers.slice(1).map(p => p.id));
  cardsContainer.querySelectorAll('.remote-peer-card').forEach(el => {
    if (!keepIds.has(el.dataset.peerId)) el.remove();
  });

  const firstPeer = peers[0] || null;
  const remoteCard = document.getElementById('remoteCallCard');
  if (remoteCard) {
    remoteCard.style.display = firstPeer ? '' : 'none';
    if (firstPeer) {
      remoteCard.dataset.peerId = firstPeer.id;
      const rNameElem = document.getElementById('remoteCallUserName');
      const rAvCircle = document.getElementById('remoteCallAvatarCircle');
      const pName = firstPeer.name || 'Đồng nghiệp';
      if (rNameElem) rNameElem.textContent = pName;
      if (rAvCircle) rAvCircle.textContent = pName.charAt(0).toUpperCase();
      const s0 = window.webrtcManager?.remoteStreams?.get(firstPeer.id) || null;
      attachRemoteCallVideoIfReal(s0, firstPeer.id);
    }
  }

  // Render cards for additional group call participants (peers[1..N])
  peers.slice(1).forEach((peer) => {
    const safeId = String(peer.id).replace(/[^a-zA-Z0-9_-]/g, '_');
    const cardId = `remoteCallCard_${safeId}`;
    let card = document.getElementById(cardId);
    const pName = peer.name || 'Đồng nghiệp';
    const initial = pName.charAt(0).toUpperCase();

    if (!card) {
      card = document.createElement('div');
      card.className = 'call-video-card remote-peer-card';
      card.id = cardId;
      card.dataset.peerId = peer.id;
      card.innerHTML = `
        <video class="call-card-video" autoplay playsinline></video>
        <div class="call-avatar-placeholder">
          <div class="call-avatar-circle">${escapeHtml(initial)}</div>
        </div>
        <div class="call-connect-spin-overlay" aria-hidden="true">
          <div class="call-connect-spinner-ring"></div>
          <span class="call-connect-spinner-label">Đang kết nối P2P...</span>
        </div>
        <div class="call-wave-badge hidden" aria-hidden="true">
          <span class="call-wave-hand">👋</span>
          <span class="call-wave-text">Vẫy chào!</span>
        </div>
        <button class="call-card-unpin-btn" type="button" title="Thu về nhiều khung" aria-label="Thu về nhiều khung">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="4 14 10 14 10 20"></polyline><polyline points="20 10 14 10 14 4"></polyline><line x1="14" y1="10" x2="21" y2="3"></line><line x1="3" y1="21" x2="10" y2="14"></line></svg>
        </button>
        <span class="call-thumb-chevron" aria-hidden="true">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"></polyline></svg>
        </span>
        <div class="call-name-badge">
          <svg class="badge-mic-icon" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><line x1="2" y1="2" x2="22" y2="22" stroke="#ea3943" stroke-width="2.5"></line><path d="M18.89 13.23A7.12 7.12 0 0 0 19 12v-2"></path><path d="M5 10v2a7 7 0 0 0 12 5"></path><path d="M15 9.34V5a3 3 0 0 0-5.68-1.33"></path><path d="M9 9v3a3 3 0 0 0 5.12 2.12"></path><line x1="12" y1="19" x2="12" y2="22"></line></svg>
          <span class="call-user-name">${escapeHtml(pName)}</span>
        </div>
      `;
      cardsContainer.appendChild(card);
      if (typeof window.bindCallCardEvents === 'function') {
        window.bindCallCardEvents(card);
      }
    } else {
      const nameEl = card.querySelector('.call-user-name');
      const avEl = card.querySelector('.call-avatar-circle');
      if (nameEl) nameEl.textContent = pName;
      if (avEl) avEl.textContent = initial;
    }

    const vid = card.querySelector('.call-card-video');
    const ph = card.querySelector('.call-avatar-placeholder');
    const stream = window.webrtcManager?.remoteStreams?.get(peer.id) || null;
    getPeerForCallCard(vid, ph, stream, peer.id);
  });
}

function showProximityVideoBar(peer, notifyPeer = true) {
  if (!peer || peer.isNpc) return;
  if (!isPeerAllowedInCall(peer)) {
    const peerName = peer.name || 'người này';
    showRoomBannerToast(window.isConversationLocked
      ? '🔒 Cuộc trò chuyện của bạn đang được khóa riêng tư.'
      : `🔒 Cuộc trò chuyện của ${peerName} đang được khóa riêng tư.`);
    return;
  }
  const bar = document.getElementById('proximityVideoBar');
  if (!bar) return;

  if (!window.activeCallPeers) window.activeCallPeers = new Map();
  const wasNewPeer = peer.id ? !window.activeCallPeers.has(peer.id) : false;
  if (peer.id) {
    window.activeCallPeers.set(peer.id, peer);
  }
  const primaryPeer = window.activeCallPeers.values().next().value || peer;
  window.activeProximityPeer = primaryPeer;

  // Local user setup
  const localNameElem = document.getElementById('localCallUserName');
  const localAvatarCircle = document.getElementById('localCallAvatarCircle');
  const localVideo = document.getElementById('localCallVideo');
  const localPlaceholder = document.getElementById('localCallPlaceholder');
  const currentName = (userNameInput && userNameInput.value.trim()) ? userNameInput.value.trim() : 'Lữ Quốc Vinh';

  if (localNameElem) localNameElem.textContent = currentName;
  if (localAvatarCircle) localAvatarCircle.textContent = currentName.charAt(0).toUpperCase();

  // Attach local media stream to both Call Bar & Chat Mini Call Dock
  const miniLocalVideo = document.getElementById('chatMiniLocalVideo');
  const miniLocalAvatar = document.getElementById('chatMiniLocalAvatar');
  if (miniLocalAvatar) miniLocalAvatar.textContent = currentName.charAt(0).toUpperCase();
  if (isCameraOn && mediaStream && localVideo) {
    localVideo.srcObject = mediaStream;
    localVideo.play().catch(e => console.warn(e));
    localVideo.classList.add('active');
    if (localPlaceholder) localPlaceholder.style.display = 'none';
    if (miniLocalVideo) {
      miniLocalVideo.srcObject = mediaStream;
      miniLocalVideo.play().catch(() => {});
      miniLocalVideo.classList.add('active');
      if (miniLocalAvatar) miniLocalAvatar.style.display = 'none';
    }
  } else {
    if (localVideo) {
      localVideo.srcObject = null;
      localVideo.classList.remove('active');
    }
    if (localPlaceholder) localPlaceholder.style.display = 'flex';
    if (miniLocalVideo) {
      miniLocalVideo.srcObject = null;
      miniLocalVideo.classList.remove('active');
      if (miniLocalAvatar) miniLocalAvatar.style.display = 'flex';
    }
  }

  // Top-left Pill Badge (Avatars + Room Title) & Lock Controls
  const bAv1 = document.getElementById('callBadgeAvatar1');
  const bAv2 = document.getElementById('callBadgeAvatar2');
  const bTitle = document.getElementById('callBadgeRoomTitle');
  if (bAv1) bAv1.textContent = currentName.charAt(0).toUpperCase();
  if (bAv2) {
    bAv2.textContent = window.activeCallPeers.size >= 2
      ? `+${window.activeCallPeers.size}`
      : (primaryPeer.name || 'Đồng nghiệp').charAt(0).toUpperCase();
  }
  let currentRoom = null;
  if (window.mapEngineInstance && typeof window.mapEngineInstance.getRoomAtPosition === 'function') {
    currentRoom = window.mapEngineInstance.getRoomAtPosition(
      window.mapEngineInstance.player.x,
      window.mapEngineInstance.player.y
    );
  }
  if (bTitle) bTitle.textContent = getEnglishConversationTitle(currentRoom);
  updateCallLockUI(window.isConversationLocked || false);

  // Connect WebRTC P2P for every peer in group call
  if (window.webrtcManager && peer.id) {
    const isInitiator = socket && socket.id ? (socket.id > peer.id) : true;
    window.webrtcManager.createPeerConnection(peer.id, isInitiator).catch(e => console.warn(e));
  }

  renderGroupCallVideoCards();

  if (wasNewPeer && peer.id) {
    triggerCallConnectSpinEffect(peer.id);
  }

  bar.classList.remove('hidden');
  updateCallDockActions(true);
  if (typeof window.syncP2PTargetPeerOptions === 'function') {
    window.syncP2PTargetPeerOptions();
  }

  // Auto-collapse left office panel when entering call
  const officeSidebar = document.querySelector('.office-left-sidebar');
  if (officeSidebar) {
    if (typeof window.wasPanelCollapsedBeforeCall !== 'boolean') {
      window.wasPanelCollapsedBeforeCall = officeSidebar.classList.contains('collapsed');
    }
    if (typeof window.setOfficePanelCollapsed === 'function') {
      window.setOfficePanelCollapsed(true, false);
    } else {
      officeSidebar.classList.add('collapsed');
    }
  }

  if (window.activeCallPeers.size === 1) {
    openUserProfileCard(primaryPeer);
  } else {
    closeUserProfileCard(false);
  }

  updateSidebarConversationsUI();
  if (typeof window.syncChatMiniCallDock === 'function') {
    window.syncChatMiniCallDock();
  }
  if (typeof window.syncWhiteboardParticipantsUI === 'function') {
    window.syncWhiteboardParticipantsUI();
  }
  if (typeof window.syncLobbyMusicState === 'function') {
    window.syncLobbyMusicState();
  }

  if (notifyPeer && wasNewPeer && peer.id && socket && socket.connected) {
    socket.emit('PROXIMITY_START', { targetPeerId: peer.id });
  }
}

function syncGroupCallPeers(eligiblePeers = []) {
  const validList = Array.isArray(eligiblePeers) ? eligiblePeers.filter(p => p && p.id && !p.isNpc) : [];
  if (!window.activeCallPeers) window.activeCallPeers = new Map();
  const validIds = new Set(validList.map(p => p.id));

  // Remove peers no longer eligible
  const toRemove = [];
  window.activeCallPeers.forEach((_, pid) => {
    if (!validIds.has(pid)) toRemove.push(pid);
  });
  toRemove.forEach(pid => removePeerFromGroupCall(pid, true));

  // Add newly eligible peers
  validList.forEach(p => {
    if (!window.activeCallPeers.has(p.id)) {
      showProximityVideoBar(p, true);
    }
  });
}
window.syncGroupCallPeers = syncGroupCallPeers;

function removePeerFromGroupCall(peerId, notifyPeer = false) {
  if (!peerId || !window.activeCallPeers || !window.activeCallPeers.has(peerId)) return;
  const removed = window.activeCallPeers.get(peerId);
  window.activeCallPeers.delete(peerId);

  if (notifyPeer && socket && socket.connected) {
    socket.emit('PROXIMITY_END', { targetPeerId: peerId });
  }

  if (window.activeCallPeers.size === 0) {
    // Restore previous single-peer reference so hideProximityVideoBar sets dismissed cleanly
    window.activeProximityPeer = removed;
    hideProximityVideoBar(false);
    return;
  }

  window.activeProximityPeer = window.activeCallPeers.values().next().value || null;
  renderGroupCallVideoCards();
  if (typeof window.syncP2PTargetPeerOptions === 'function') {
    window.syncP2PTargetPeerOptions();
  }
  updateSidebarConversationsUI();
  if (typeof window.syncChatMiniCallDock === 'function') window.syncChatMiniCallDock();
  if (typeof window.syncWhiteboardParticipantsUI === 'function') window.syncWhiteboardParticipantsUI();
  if (typeof window.syncLobbyMusicState === 'function') window.syncLobbyMusicState();
}
window.removePeerFromGroupCall = removePeerFromGroupCall;

function attachRemoteCallVideoIfReal(stream, peerId = null) {
  const remoteVideo = document.getElementById('remoteCallVideo');
  const remotePlaceholder = document.getElementById('remoteCallPlaceholder');
  const resolvedPeerId = peerId || (window.activeCallPeers && window.activeCallPeers.keys().next().value) || (window.activeProximityPeer && window.activeProximityPeer.id) || null;
  getPeerForCallCard(remoteVideo, remotePlaceholder, stream, resolvedPeerId);
}

function hideProximityVideoBar(notifyPeer = true) {
  const bar = document.getElementById('proximityVideoBar');
  if (typeof window.setCallViewMode === 'function') {
    window.setCallViewMode('map');
  } else if (bar) {
    bar.classList.remove('grid-mode');
  }
  if (bar) {
    bar.classList.remove('group-multi');
    bar.classList.add('hidden');
    bar.querySelectorAll('.remote-peer-card').forEach(el => el.remove());
  }
  updateCallDockActions(false);
  if (window.whiteboardManager && typeof window.whiteboardManager.close === 'function') {
    window.whiteboardManager.close();
  }
  if (typeof window.stopScreenShare === 'function') {
    window.stopScreenShare(false);
  }
  if (typeof window.closeScreenShareModal === 'function') {
    window.closeScreenShareModal();
  }
  if (typeof window.applyRemoteScreenShareState === 'function') {
    window.applyRemoteScreenShareState(null, false, '');
  }
  const prevPeers = window.activeCallPeers && window.activeCallPeers.size > 0
    ? Array.from(window.activeCallPeers.values())
    : (window.activeProximityPeer ? [window.activeProximityPeer] : []);
  const prevPeer = window.activeProximityPeer;
  if (notifyPeer) {
    if (prevPeer) {
      window.dismissedProximityPeerId = prevPeer.id;
    }
    if (window.dismissedProximityPeerIds) {
      prevPeers.forEach(p => { if (p && p.id) window.dismissedProximityPeerIds.add(p.id); });
    }
  }
  if (window.activeCallPeers) window.activeCallPeers.clear();
  window.activeProximityPeer = null;
  window.activeHallwayBoardId = null;
  if (window.lockedCallMemberIds) window.lockedCallMemberIds.clear();
  if (window.isConversationLocked) {
    window.isConversationLocked = false;
    updateCallLockUI(false);
  }
  if (window.mapEngineInstance && typeof window.mapEngineInstance.setSelectedPlayer === 'function') {
    window.mapEngineInstance.setSelectedPlayer(null);
  }
  const localVideo = document.getElementById('localCallVideo');
  const remoteVideo = document.getElementById('remoteCallVideo');
  if (localVideo) {
    localVideo.srcObject = null;
    localVideo.classList.remove('active');
  }
  if (remoteVideo) {
    remoteVideo.srcObject = null;
    remoteVideo.classList.remove('active');
  }
  closeUserProfileCard(false);
  updateSidebarConversationsUI();
  if (typeof window.syncChatMiniCallDock === 'function') {
    window.syncChatMiniCallDock();
  }
  if (typeof window.syncWhiteboardParticipantsUI === 'function') {
    window.syncWhiteboardParticipantsUI();
  }
  if (typeof window.syncLobbyMusicState === 'function') {
    window.syncLobbyMusicState();
  }

  // Restore left office panel to its pre-call state when call ends
  if (typeof window.wasPanelCollapsedBeforeCall === 'boolean') {
    const shouldStayCollapsed = window.wasPanelCollapsedBeforeCall;
    window.wasPanelCollapsedBeforeCall = null;
    if (typeof window.setOfficePanelCollapsed === 'function') {
      window.setOfficePanelCollapsed(shouldStayCollapsed, false);
    }
  } else {
    const officeSidebar = document.querySelector('.office-left-sidebar');
    const expandBtn = document.getElementById('officePanelExpandBtn');
    if (officeSidebar && officeSidebar.classList.contains('collapsed') && expandBtn) {
      expandBtn.classList.remove('hidden');
    }
  }

  if (notifyPeer && socket && socket.connected) {
    prevPeers.forEach((p) => {
      if (p && p.id) socket.emit('PROXIMITY_END', { targetPeerId: p.id, manualLeave: true });
    });
  }
}

function getEnglishConversationTitle(room) {
  if (!room) return 'Street Conversations';
  if (room.englishName) return `${room.englishName} Conversations`;

  const idMap = {
    'reception': 'Reception',
    'open_workspace': 'Coworking',
    'coworking': 'Coworking',
    'central_lounge': 'Central Lounge',
    'zen_garden': 'Zen Garden',
    'large_boardroom': 'Boardroom',
    'small_meeting': 'Meeting Pod',
    'private_office_1': 'CEO Office',
    'private_office_2': 'Director Office',
    'private_office_3': 'PM Office',
    'private_office_4': 'Focus Pod',
    'library_room': 'Library',
    'quiet_lounge': 'VIP Lounge',
    'pantry_bar': 'Pantry',
    'cafeteria_dining': 'Cafeteria'
  };
  if (room.id && idMap[room.id]) {
    return `${idMap[room.id]} Conversations`;
  }
  if (room.name) {
    const match = room.name.match(/\(([^)]+)\)/);
    if (match && match[1]) {
      return `${match[1].trim()} Conversations`;
    }
  }
  return 'Street Conversations';
}

function updateSidebarConversationsUI() {
  const section = document.getElementById('sidebarConversationsSection');
  if (!section) return;

  const peer = window.activeProximityPeer;
  if (!peer) {
    section.classList.add('hidden');
    return;
  }

  const titleElem = document.getElementById('conversationsRoomTitle');
  const remoteAvatar = document.getElementById('convoAvatarRemote');
  const localAvatar = document.getElementById('convoAvatarLocal');
  const card = document.getElementById('activeConversationCard');

  const currentName = (userNameInput && userNameInput.value.trim()) ? userNameInput.value.trim() : 'Lữ Quốc Vinh';
  const peerName = peer.name || 'Đồng nghiệp';

  let currentRoom = null;
  if (window.mapEngineInstance && typeof window.mapEngineInstance.getRoomAtPosition === 'function') {
    currentRoom = window.mapEngineInstance.getRoomAtPosition(
      window.mapEngineInstance.player.x,
      window.mapEngineInstance.player.y
    );
  }
  const areaLabel = getEnglishConversationTitle(currentRoom);

  if (titleElem) titleElem.textContent = areaLabel;
  const bTitle = document.getElementById('callBadgeRoomTitle');
  if (bTitle) bTitle.textContent = areaLabel;
  if (remoteAvatar) remoteAvatar.textContent = peerName.charAt(0).toUpperCase();
  if (localAvatar) localAvatar.textContent = currentName.charAt(0).toUpperCase();
  if (card) card.title = `Đang trò chuyện với ${peerName}`;

  section.classList.remove('hidden');
}

function setupSidebarConversations() {
  const headerBtn = document.getElementById('conversationsHeaderBtn');
  const section = document.getElementById('sidebarConversationsSection');
  const card = document.getElementById('activeConversationCard');

  if (headerBtn && section) {
    headerBtn.addEventListener('click', () => {
      section.classList.toggle('collapsed');
    });
  }

  if (card) {
    card.addEventListener('click', () => {
      if (window.mapEngineInstance && window.activeProximityPeer) {
        window.mapEngineInstance.camera.x = window.mapEngineInstance.player.x;
        window.mapEngineInstance.camera.y = window.mapEngineInstance.player.y;
        window.mapEngineInstance.clampCamera();
      }
    });
  }
}

window.showProximityVideoBar = showProximityVideoBar;
window.hideProximityVideoBar = hideProximityVideoBar;
window.updateSidebarConversationsUI = updateSidebarConversationsUI;

function ensureSpaceCameraPeerConnection(peerId) {
  if (!peerId || !socket || !socket.connected || !socket.id || peerId === socket.id) return;
  if (!window.webrtcManager) return;
  if (typeof window.isPeerAllowedInCall === 'function' && !window.isPeerAllowedInCall(peerId)) return;
  if (window.webrtcManager.peers && window.webrtcManager.peers.has(peerId)) return;

  const isInitiator = socket.id > peerId;
  window.webrtcManager.createPeerConnection(peerId, isInitiator).catch((err) => {
    console.warn('[WebRTC] Overhead camera connection failed:', err);
  });
}

function syncSpaceCameraPeerConnections() {
  if (!socket || !socket.connected || !window.webrtcManager) return;
  const me = window.mapEngineInstance;
  const myX = me && me.player ? me.player.x : 0;
  const myY = me && me.player ? me.player.y : 0;
  const myRoom = me && typeof me.getRoomAtPosition === 'function'
    ? me.getRoomAtPosition(myX, myY)
    : (me && me.currentRoom);
  const myRoomId = myRoom ? myRoom.id : null;
  const CAMERA_PROXIMITY_PX = 420;

  const seen = new Set();
  const candidates = [];

  if (me && me.remotePlayers) {
    me.remotePlayers.forEach((rp) => {
      if (rp && rp.id && !rp.isNpc && !seen.has(rp.id)) {
        seen.add(rp.id);
        candidates.push(rp);
      }
    });
  }

  candidates.forEach((p) => {
    const inActiveCall = !!(window.activeCallPeers && window.activeCallPeers.has(p.id));
    const rpRoom = me && typeof me.getRoomAtPosition === 'function'
      ? me.getRoomAtPosition(p.x || 0, p.y || 0)
      : null;
    const sameRoom = Boolean(myRoomId && rpRoom && rpRoom.id === myRoomId);
    const nearby = Math.hypot((p.x || 0) - myX, (p.y || 0) - myY) <= CAMERA_PROXIMITY_PX;

    if (!inActiveCall && !sameRoom && !nearby) return;

    const remoteCamOn = !!(p.isCameraOn || (window.remoteCameraStates && window.remoteCameraStates.get(p.id)));
    if (isCameraOn || remoteCamOn) {
      ensureSpaceCameraPeerConnection(p.id);
    }
  });
}

let _spaceCamSyncTimer = null;
function scheduleSpaceCameraSync() {
  if (_spaceCamSyncTimer) return;
  _spaceCamSyncTimer = setTimeout(() => {
    _spaceCamSyncTimer = null;
    syncSpaceCameraPeerConnections();
  }, 450);
}

window.ensureSpaceCameraPeerConnection = ensureSpaceCameraPeerConnection;
window.syncSpaceCameraPeerConnections = syncSpaceCameraPeerConnections;
window.scheduleSpaceCameraSync = scheduleSpaceCameraSync;

function setupSpatialRoomDetection() {
  if (!window.mapEngineInstance) return;
  if (window.webrtcManager && socket) {
    window.webrtcManager.init(socket, mediaStream);
  }
  if (window.__spatialDetectionInitialized) return;
  window.__spatialDetectionInitialized = true;

  // Initialize WebRTC Manager callbacks once
  if (window.webrtcManager) {
    window.webrtcManager.onStreamAdded = (peerId, stream) => {
      renderRemoteVideoTile(peerId, stream);
      if (window.mapEngineInstance && typeof window.mapEngineInstance.getRemoteVideoElementForPeer === 'function') {
        window.mapEngineInstance.getRemoteVideoElementForPeer(peerId);
      }
      const inGroup = (window.activeCallPeers && window.activeCallPeers.has(peerId))
        || (window.activeProximityPeer && window.activeProximityPeer.id === peerId);
      if (inGroup) {
        if (window.remoteScreenSharingPeerId === peerId) {
          const shareVideo = document.getElementById('callScreenShareVideo');
          if (shareVideo) {
            shareVideo.srcObject = stream;
            playScreenShareVideoSafely(shareVideo, false);
          }
        } else {
          renderGroupCallVideoCards();
          if (typeof window.syncWhiteboardParticipantsUI === 'function') {
            window.syncWhiteboardParticipantsUI();
          }
        }
      }
    };
    window.webrtcManager.onStreamRemoved = (peerId) => {
      removeRemoteVideoTile(peerId);
      if ((window.activeCallPeers && window.activeCallPeers.has(peerId))
        || (window.activeProximityPeer && window.activeProximityPeer.id === peerId)) {
        renderGroupCallVideoCards();
        if (typeof window.syncWhiteboardParticipantsUI === 'function') {
          window.syncWhiteboardParticipantsUI();
        }
      }
    };
  }

  window.mapEngineInstance.onRoomChange = (newRoom, oldRoom) => {
    // 1. Khi bước ra khỏi phòng cũ
    if (oldRoom && (!newRoom || newRoom.id !== oldRoom.id)) {
      console.log(`[Spatial] Left room: ${oldRoom.name}`);
      if (socket && socket.connected) {
        socket.emit('ROOM_LEAVE', { roomId: oldRoom.id });
      }
      if (window.webrtcManager) {
        window.webrtcManager.leaveMeetingRoom();
      }
      hideMeetingVideoGridUI();
      if (typeof window.syncSpaceCameraPeerConnections === 'function') {
        window.syncSpaceCameraPeerConnections();
      }
    }

    // 2. Khi bước vào phòng mới
    if (newRoom) {
      console.log(`[Spatial] Entered room: ${newRoom.name} (${newRoom.id})`);
      showRoomBannerToast(`Bạn đã bước vào ${newRoom.name}`);

      if (socket && socket.connected) {
        socket.emit('ROOM_JOIN', {
          roomId: newRoom.id,
          roomName: newRoom.name
        });
      }

      // Kích hoạt giao diện Video Grid nếu là phòng họp/phòng thảo luận
      if (newRoom.isMeetingRoom) {
        showMeetingVideoGridUI(newRoom.name);
      }

      // Kích hoạt trạng thái sóng tín hiệu đang ở trong phòng
      document.querySelectorAll('.dock-avatar-btn').forEach(btn => {
        btn.classList.add('in-active-room');
        btn.title = `Tài khoản (${userNameInput ? userNameInput.value.trim() : 'Bạn'} đang trong ${newRoom.name})`;
      });
      if (typeof window.syncSpaceCameraPeerConnections === 'function') {
        window.syncSpaceCameraPeerConnections();
      }
    } else {
      showRoomBannerToast('Bạn đang ở Hành lang');
      document.querySelectorAll('.dock-avatar-btn').forEach(btn => {
        btn.classList.remove('in-active-room');
        btn.title = `Tài khoản (${userNameInput ? userNameInput.value.trim() : 'Bạn'} - Đang phát tín hiệu)`;
      });
      if (typeof window.syncSpaceCameraPeerConnections === 'function') {
        window.syncSpaceCameraPeerConnections();
      }
    }
    updateOnlineRoster();
    updateSidebarConversationsUI();
    if (typeof window.syncLobbyMusicState === 'function') {
      window.syncLobbyMusicState();
    }
  };
}

// State variables
let isCameraOn = false;
let isMicOn = false;
let mediaStream = null;
let activeDropdown = null;

// DOM Elements - Screens
const landingView = document.getElementById('landingView');
const createRoomView = document.getElementById('createRoomView');
const signUpView = document.getElementById('signUpView');
const prejoinView = document.getElementById('prejoinView');
const officeView = document.getElementById('officeView');
const chatView = document.getElementById('chatView');
const calendarView = document.getElementById('calendarView');
const activityView = document.getElementById('activityView');

// Dock navigation buttons
const navChatBtns = document.querySelectorAll('.nav-chat-btn');
const navOfficeBtns = document.querySelectorAll('.nav-office-btn');
const navCalendarBtns = document.querySelectorAll('.nav-calendar-btn');
const navActivityBtns = document.querySelectorAll('.nav-activity-btn');
const leaveRoomBtns = document.querySelectorAll('.btn-leave-room');

// Prejoin elements
const videoDisplay = document.getElementById('videoDisplay');
const webcamVideo = document.getElementById('webcamVideo');
const cameraOffState = document.getElementById('cameraOffState');
const toggleMicBtn = document.getElementById('toggleMicBtn');
const toggleCamBtn = document.getElementById('toggleCamBtn');
const micMenuBtn = document.getElementById('micMenuBtn');
const camMenuBtn = document.getElementById('camMenuBtn');
const deviceDropdown = document.getElementById('deviceDropdown');
const dropdownTitle = document.getElementById('dropdownTitle');
const deviceList = document.getElementById('deviceList');
const userNameInput = document.getElementById('userNameInput');

// Chat elements
const chatMessageForm = document.getElementById('chatMessageForm');
const chatTextInput = document.getElementById('chatTextInput');
const dynamicMessagesList = document.getElementById('dynamicMessagesList');
const chatMessagesContainer = document.getElementById('chatMessagesContainer');

// Global User display elements
const userDisplayNames = document.querySelectorAll('.user-display-name');

// Initialize
document.addEventListener('DOMContentLoaded', () => {
  setupNavigation();
  setupAuthUI();
  setupPanelCollapse();
  setupMediaControls();
  setupChatMessaging();
  setupCharacterSelection();
  setupWhiteboardButtons();
  setupP2PFileTransferUI();
  setupNetworkMonitorHUD();
  setupPeopleSearch();
  setupUserProfileCard();
  setupLeaveConversationModal();
  setupSidebarConversations();
  setupCallLockControls();
  setupDockEmojiAndChat();
  loadSavedSettings();
  updateMicrophoneUI(isMicOn);
  updateCameraUI(isCameraOn);
  updateOnlineRoster();
  restoreInitialRoute();
  setTimeout(() => {
    setupNetworkMovementSync();
    setupSpatialRoomDetection();
    if (window.whiteboardManager && socket) {
      window.whiteboardManager.init(socket);
    }
    emitPendingAutoJoinIfReady();
  }, 150);
});

/**
 * Show or hide in-call bottom dock actions (Whiteboard and Screen Share).
 * @param {boolean} inCall Whether a proximity/video call is currently active.
 */
function triggerVideoCardWaveForPeer(peerId) {
  const bar = document.getElementById('proximityVideoBar');
  if (!bar) return;
  let card = null;
  if (peerId === '__LOCAL__') {
    card = document.getElementById('localCallCard');
  } else if (peerId) {
    card = bar.querySelector(`.call-video-card[data-peer-id="${String(peerId).replace(/"/g, '\\"')}"]`);
  }
  if (!card) return;
  const badge = card.querySelector('.call-wave-badge');
  if (!badge) return;
  badge.classList.remove('hidden');
  if (badge.__waveTimer) clearTimeout(badge.__waveTimer);
  badge.__waveTimer = setTimeout(() => {
    badge.classList.add('hidden');
  }, 2800);
}
window.triggerVideoCardWaveForPeer = triggerVideoCardWaveForPeer;

let _dmNotifyAudioCtx = null;
function playDmNotificationSound() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    if (!_dmNotifyAudioCtx) {
      _dmNotifyAudioCtx = new AudioCtx();
    }
    if (_dmNotifyAudioCtx.state === 'suspended') {
      _dmNotifyAudioCtx.resume().catch(() => {});
    }
    const now = _dmNotifyAudioCtx.currentTime;
    const notes = [587.33, 880]; // D5 -> A5 chime
    notes.forEach((freq, idx) => {
      const osc = _dmNotifyAudioCtx.createOscillator();
      const gain = _dmNotifyAudioCtx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.09);
      gain.gain.setValueAtTime(0.0001, now + idx * 0.09);
      gain.gain.exponentialRampToValueAtTime(0.075, now + idx * 0.09 + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.09 + 0.18);
      osc.connect(gain);
      gain.connect(_dmNotifyAudioCtx.destination);
      osc.start(now + idx * 0.09);
      osc.stop(now + idx * 0.09 + 0.2);
    });
  } catch (_) {}
}
window.playDmNotificationSound = playDmNotificationSound;

function triggerCallConnectSpinEffect(peerId) {
  const bar = document.getElementById('proximityVideoBar');
  const convoPill = document.getElementById('callConvoPill');
  const card = (bar && peerId)
    ? bar.querySelector(`.call-video-card[data-peer-id="${String(peerId).replace(/"/g, '\\"')}"]`)
    : document.getElementById('remoteCallCard');

  if (card) {
    card.classList.remove('just-connected');
    void card.offsetWidth;
    card.classList.add('just-connected');
    if (card.__spinTimer) clearTimeout(card.__spinTimer);
    card.__spinTimer = setTimeout(() => {
      card.classList.remove('just-connected');
    }, 900);
  }

  if (convoPill) {
    convoPill.classList.remove('just-connected');
    void convoPill.offsetWidth;
    convoPill.classList.add('just-connected');
    if (convoPill.__spinTimer) clearTimeout(convoPill.__spinTimer);
    convoPill.__spinTimer = setTimeout(() => {
      convoPill.classList.remove('just-connected');
    }, 900);
  }

  if (window.mapEngineInstance && typeof window.mapEngineInstance.triggerConnectionSpin === 'function') {
    window.mapEngineInstance.triggerConnectionSpin(peerId);
  }
}

function updateCallDockActions(inCall) {
  const bottomDock = document.querySelector('.widget-bottom-dock');
  if (bottomDock) {
    bottomDock.classList.toggle('in-call', !!inCall);
  }
  const netHudPill = document.getElementById('networkHudToggleBtn');
  if (netHudPill) {
    netHudPill.classList.toggle('in-call', !!inCall);
  }
  const wbBtn = document.getElementById('dockWhiteboardBtn');
  const ssBtn = document.getElementById('dockScreenShareBtn');
  const fileBtn = document.getElementById('dockFileShareBtn');
  [wbBtn, ssBtn, fileBtn].forEach(btn => {
    if (!btn) return;
    btn.classList.toggle('hidden', !inCall);
    if (!inCall) btn.classList.remove('active');
  });

  if (!inCall) {
    const dropOverlay = document.getElementById('p2pDropOverlay');
    if (dropOverlay) dropOverlay.classList.add('hidden');
    if (typeof window.syncP2PTargetPeerOptions === 'function') {
      window.syncP2PTargetPeerOptions();
    }
  }
}

function setupNetworkMonitorHUD() {
  const monitor = window.networkMonitor;
  const toggleBtn = document.getElementById('networkHudToggleBtn');
  const closeBtn = document.getElementById('networkHudCloseBtn');
  const hud = document.getElementById('networkMonitorHud');
  const pillRtt = document.getElementById('networkHudPillRtt');

  const transportBadge = document.getElementById('netHudTransportBadge');
  const rttEl = document.getElementById('netHudRtt');
  const moveHzEl = document.getElementById('netHudMoveHz');
  const txRxEl = document.getElementById('netHudTxRx');
  const iceBadge = document.getElementById('netHudIceBadge');
  const bitrateEl = document.getElementById('netHudBitrate');
  const jitterEl = document.getElementById('netHudJitter');
  const lossEl = document.getElementById('netHudLoss');
  const peersEl = document.getElementById('netHudPeers');
  const topologyEl = document.getElementById('netHudTopology');
  const icePolicyEl = document.getElementById('netHudIcePolicy');
  const forceTurnBtn = document.getElementById('netHudForceTurnBtn');

  if (!monitor || !toggleBtn || !hud) return;

  if (window.webrtcManager) {
    monitor.setWebRTCManager(window.webrtcManager);
    window.webrtcManager.onTopologyChange = () => {
      renderHudSnapshot(monitor.getSnapshot());
    };
  }
  if (socket) {
    monitor.attachSocket(socket);
  }

  function renderHudSnapshot(snap) {
    const qualityClass = `quality-${snap.quality || 'idle'}`;
    toggleBtn.classList.remove('quality-good', 'quality-fair', 'quality-poor', 'quality-idle');
    toggleBtn.classList.add(qualityClass);

    const rttText = Number.isFinite(snap.rttMs) ? `${snap.rttMs} ms` : '-- ms';
    if (pillRtt) pillRtt.textContent = rttText;

    if (!snap.hudOpen) return;

    if (transportBadge) transportBadge.textContent = snap.transport || 'offline';
    if (rttEl) rttEl.textContent = rttText;
    if (moveHzEl) moveHzEl.textContent = `${snap.moveHz || 0} / 30 Hz`;
    if (txRxEl) txRxEl.textContent = `${snap.txPerSec || 0} / ${snap.rxPerSec || 0} pkt/s`;

    const rtc = snap.webrtc || {};
    if (iceBadge) iceBadge.textContent = `ICE: ${rtc.iceType || 'none'}`;
    if (bitrateEl) bitrateEl.textContent = `${rtc.outboundKbps || 0} / ${rtc.inboundKbps || 0} kbps`;
    if (jitterEl) jitterEl.textContent = `${Number(rtc.jitterMs || 0).toFixed(1)} ms`;
    if (lossEl) lossEl.textContent = `${rtc.packetLossPct || 0}% (${rtc.packetsLost || 0})`;
    if (peersEl) peersEl.textContent = `${rtc.peerCount || 0} peer • ${rtc.openDataChannels || 0} open`;

    const topo = snap.topology || {};
    const threshold = topo.threshold || 4;
    if (topologyEl) {
      topologyEl.textContent = topo.mode === 'sfu'
        ? 'SFU Mode (1-Up, N-Down)'
        : `P2P Mesh (≤ ${threshold} peers)`;
    }
    const isRelay = topo.iceTransportPolicy === 'relay';
    if (icePolicyEl) {
      icePolicyEl.textContent = isRelay
        ? (topo.turnConfigured ? 'TURN Relay Only' : 'Relay (No TURN)')
        : (topo.turnConfigured ? 'All (STUN + TURN)' : 'All (Google STUN)');
    }
    if (forceTurnBtn) {
      forceTurnBtn.classList.toggle('active', isRelay);
      forceTurnBtn.textContent = isRelay ? 'Force TURN Relay: ON' : 'Force TURN Relay: OFF';
    }
  }

  if (forceTurnBtn) {
    forceTurnBtn.addEventListener('click', async () => {
      if (!window.webrtcManager) return;
      const status = window.webrtcManager.getTopologyStatus();
      const nextPolicy = status.iceTransportPolicy === 'relay' ? 'all' : 'relay';
      if (nextPolicy === 'relay' && !status.turnConfigured) {
        showRoomBannerToast('⚠️ Chưa cấu hình TURN_URLS trong .env — chạy `docker compose up -d` để bật Coturn TURN.');
      }
      await window.webrtcManager.setIceTransportPolicy(nextPolicy);
      renderHudSnapshot(monitor.getSnapshot());
    });
  }

  monitor.onUpdate(renderHudSnapshot);
  renderHudSnapshot(monitor.getSnapshot());

  function setHudVisible(open) {
    hud.classList.toggle('hidden', !open);
    toggleBtn.classList.toggle('active', !!open);
    toggleBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
    monitor.setHudOpen(open);
    renderHudSnapshot(monitor.getSnapshot());
  }

  toggleBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const willOpen = hud.classList.contains('hidden');
    setHudVisible(willOpen);
  });

  if (closeBtn) {
    closeBtn.addEventListener('click', () => setHudVisible(false));
  }
}

function setupP2PFileTransferUI() {
  const dockFileBtn = document.getElementById('dockFileShareBtn');
  const tray = document.getElementById('p2pTransferTray');
  const closeBtn = document.getElementById('p2pTrayCloseBtn');
  const targetSelect = document.getElementById('p2pTargetPeerSelect');
  const selectBtn = document.getElementById('p2pSelectFileBtn');
  const fileInput = document.getElementById('p2pFileInput');
  const listEl = document.getElementById('p2pTransferList');
  const dropHint = document.getElementById('p2pTrayDropHint');
  const dropOverlay = document.getElementById('p2pDropOverlay');
  const mapContainer = document.getElementById('officeMapContainer');

  if (!tray || !listEl) return;

  const transferStates = new Map();

  function resolvePeerDisplayName(peerId) {
    if (!peerId) return 'Đồng nghiệp';
    if (window.activeCallPeers && window.activeCallPeers.has(peerId)) {
      const p = window.activeCallPeers.get(peerId);
      if (p && p.name) return p.name;
    }
    if (typeof onlineRemotePlayers !== 'undefined' && onlineRemotePlayers && onlineRemotePlayers.has(peerId)) {
      const rp = onlineRemotePlayers.get(peerId);
      if (rp && rp.name) return rp.name;
    }
    return `Peer ${String(peerId).slice(0, 6)}`;
  }

  function syncTargetPeerOptions() {
    if (!targetSelect) return;
    const prevValue = targetSelect.value;
    targetSelect.innerHTML = '';

    const allOpt = document.createElement('option');
    allOpt.value = '__ALL__';
    const peers = window.activeCallPeers ? Array.from(window.activeCallPeers.values()) : [];
    allOpt.textContent = peers.length > 1
      ? `Tất cả trong cuộc gọi (${peers.length})`
      : 'Tất cả người đang kết nối';
    targetSelect.appendChild(allOpt);

    peers.forEach((p) => {
      if (!p || !p.id) return;
      const opt = document.createElement('option');
      opt.value = p.id;
      opt.textContent = p.name || resolvePeerDisplayName(p.id);
      targetSelect.appendChild(opt);
    });

    if (prevValue && Array.from(targetSelect.options).some(o => o.value === prevValue)) {
      targetSelect.value = prevValue;
    } else if (peers.length === 1 && peers[0].id) {
      targetSelect.value = peers[0].id;
    } else {
      targetSelect.value = '__ALL__';
    }
  }
  window.syncP2PTargetPeerOptions = syncTargetPeerOptions;

  function setTrayOpen(open) {
    tray.classList.toggle('hidden', !open);
    if (dockFileBtn) {
      dockFileBtn.classList.toggle('active', !!open);
    }
    if (open) syncTargetPeerOptions();
  }

  function renderTransferCard(item) {
    let card = listEl.querySelector(`[data-transfer-id="${item.transferId}"]`);
    if (!card) {
      card = document.createElement('div');
      card.className = 'p2p-transfer-card';
      card.dataset.transferId = item.transferId;

      const top = document.createElement('div');
      top.className = 'p2p-card-top';

      const fileWrap = document.createElement('div');
      fileWrap.className = 'p2p-card-file';

      const nameEl = document.createElement('div');
      nameEl.className = 'p2p-card-name';
      const metaEl = document.createElement('div');
      metaEl.className = 'p2p-card-meta';

      fileWrap.appendChild(nameEl);
      fileWrap.appendChild(metaEl);

      const actionsEl = document.createElement('div');
      actionsEl.className = 'p2p-card-actions';

      top.appendChild(fileWrap);
      top.appendChild(actionsEl);

      const track = document.createElement('div');
      track.className = 'p2p-progress-track';
      const fill = document.createElement('div');
      fill.className = 'p2p-progress-fill';
      track.appendChild(fill);

      const statusRow = document.createElement('div');
      statusRow.className = 'p2p-card-status';
      const statusText = document.createElement('span');
      statusText.className = 'p2p-status-label';
      const pctText = document.createElement('span');
      pctText.className = 'p2p-status-pct';
      statusRow.appendChild(statusText);
      statusRow.appendChild(pctText);

      card.appendChild(top);
      card.appendChild(track);
      card.appendChild(statusRow);
      listEl.prepend(card);
    }

    const ft = window.P2PFileTransfer;
    const sizeText = ft ? ft.formatFileSize(item.fileSize) : `${item.fileSize || 0} B`;
    const speedText = (ft && item.speedBps > 0) ? ` • ${ft.formatTransferSpeed(item.speedBps)}` : '';
    const peerLabel = resolvePeerDisplayName(item.peerId);
    const dirLabel = item.direction === 'receive' ? `Nhận từ ${peerLabel}` : `Gửi tới ${peerLabel}`;

    card.querySelector('.p2p-card-name').textContent = item.fileName || 'file';
    card.querySelector('.p2p-card-meta').textContent = `${dirLabel} • ${sizeText}`;

    const fill = card.querySelector('.p2p-progress-fill');
    const pct = Math.max(0, Math.min(100, Number(item.percent) || 0));
    fill.style.width = `${pct}%`;
    fill.className = `p2p-progress-fill ${item.status || ''}`.trim();

    const statusRow = card.querySelector('.p2p-card-status');
    statusRow.className = `p2p-card-status ${item.status || ''}`.trim();
    const statusLabel = card.querySelector('.p2p-status-label');
    const pctLabel = card.querySelector('.p2p-status-pct');
    pctLabel.textContent = `${pct}%`;

    if (item.status === 'sending') {
      statusLabel.textContent = `Đang gửi trực tiếp P2P${speedText}`;
    } else if (item.status === 'receiving') {
      statusLabel.textContent = `Đang nhận trực tiếp P2P${speedText}`;
    } else if (item.status === 'completed') {
      statusLabel.textContent = item.direction === 'receive' ? 'Đã nhận xong (P2P)' : 'Đã gửi xong (P2P)';
    } else if (item.status === 'cancelled') {
      statusLabel.textContent = item.error || 'Đã hủy truyền';
    } else if (item.status === 'error') {
      statusLabel.textContent = item.error || 'Truyền file thất bại';
    }

    const actionsEl = card.querySelector('.p2p-card-actions');
    actionsEl.innerHTML = '';

    if (item.status === 'sending' || item.status === 'receiving') {
      const cancelBtn = document.createElement('button');
      cancelBtn.type = 'button';
      cancelBtn.className = 'p2p-card-btn cancel';
      cancelBtn.textContent = 'Hủy';
      cancelBtn.addEventListener('click', () => {
        if (window.webrtcManager) {
          window.webrtcManager.cancelFileTransfer(item.transferId);
        }
      });
      actionsEl.appendChild(cancelBtn);
    } else {
      if (item.direction === 'receive' && item.status === 'completed' && item.blobUrl) {
        const dlLink = document.createElement('a');
        dlLink.className = 'p2p-card-btn download';
        dlLink.href = item.blobUrl;
        dlLink.download = item.fileName || 'download';
        dlLink.textContent = 'Tải xuống';
        actionsEl.appendChild(dlLink);
      }
      const dismissBtn = document.createElement('button');
      dismissBtn.type = 'button';
      dismissBtn.className = 'p2p-card-btn dismiss';
      dismissBtn.title = 'Xóa thẻ này';
      dismissBtn.textContent = '✕';
      dismissBtn.addEventListener('click', () => {
        if (item.blobUrl && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
          try { URL.revokeObjectURL(item.blobUrl); } catch (_) {}
        }
        transferStates.delete(item.transferId);
        card.remove();
      });
      actionsEl.appendChild(dismissBtn);
    }
  }

  async function handleFilesChosen(fileList) {
    const files = Array.from(fileList || []);
    if (files.length === 0) return;

    const activeIds = window.activeCallPeers ? Array.from(window.activeCallPeers.keys()).filter(Boolean) : [];
    if (activeIds.length === 0) {
      showRoomBannerToast('📡 Hãy đứng gần hoặc vào phòng họp với đồng nghiệp để gửi file P2P.');
      return;
    }

    const selected = targetSelect ? targetSelect.value : '__ALL__';
    const targetPeerIds = (selected && selected !== '__ALL__' && activeIds.includes(selected))
      ? [selected]
      : activeIds;

    setTrayOpen(true);

    for (const file of files) {
      if (window.P2PFileTransfer && file.size > window.P2PFileTransfer.MAX_FILE_SIZE_BYTES) {
        showRoomBannerToast(`⚠️ File "${file.name}" vượt quá giới hạn 100 MB.`);
        continue;
      }
      try {
        await window.webrtcManager.sendFileToPeers(targetPeerIds, file);
      } catch (err) {
        console.warn('[P2P File] Failed sending file:', err);
      }
    }
  }

  if (window.webrtcManager) {
    window.webrtcManager.onFileTransferUpdate = (evt) => {
      if (!evt || !evt.transferId) return;
      const prev = transferStates.get(evt.transferId) || {};
      const merged = { ...prev, ...evt };
      transferStates.set(evt.transferId, merged);
      setTrayOpen(true);
      renderTransferCard(merged);
    };
  }

  if (dockFileBtn) {
    dockFileBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const willOpen = tray.classList.contains('hidden');
      setTrayOpen(willOpen);
    });
  }

  if (closeBtn) {
    closeBtn.addEventListener('click', () => setTrayOpen(false));
  }

  if (selectBtn && fileInput) {
    selectBtn.addEventListener('click', () => {
      fileInput.value = '';
      fileInput.click();
    });
    fileInput.addEventListener('change', (e) => {
      handleFilesChosen(e.target.files);
      fileInput.value = '';
    });
  }

  const hasDraggedFiles = (e) => {
    const dt = e.dataTransfer;
    if (!dt || !dt.types) return false;
    return Array.from(dt.types).includes('Files');
  };

  if (mapContainer) {
    let dragDepth = 0;

    mapContainer.addEventListener('dragenter', (e) => {
      if (!hasDraggedFiles(e)) return;
      if (!window.activeCallPeers || window.activeCallPeers.size === 0) return;
      e.preventDefault();
      dragDepth += 1;
      if (dropOverlay) dropOverlay.classList.remove('hidden');
      if (dropHint) dropHint.classList.add('drag-over');
    });

    mapContainer.addEventListener('dragover', (e) => {
      if (!hasDraggedFiles(e)) return;
      if (!window.activeCallPeers || window.activeCallPeers.size === 0) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
    });

    mapContainer.addEventListener('dragleave', (e) => {
      if (!hasDraggedFiles(e)) return;
      dragDepth = Math.max(0, dragDepth - 1);
      if (dragDepth === 0) {
        if (dropOverlay) dropOverlay.classList.add('hidden');
        if (dropHint) dropHint.classList.remove('drag-over');
      }
    });

    mapContainer.addEventListener('drop', (e) => {
      if (!hasDraggedFiles(e)) return;
      e.preventDefault();
      dragDepth = 0;
      if (dropOverlay) dropOverlay.classList.add('hidden');
      if (dropHint) dropHint.classList.remove('drag-over');
      if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length > 0) {
        handleFilesChosen(e.dataTransfer.files);
      }
    });
  }
}

function getLocalClientUid() {
  try {
    let uid = localStorage.getItem('gather_client_uid');
    if (!uid || !/^[a-zA-Z0-9_-]{6,40}$/.test(uid)) {
      uid = `u_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
      localStorage.setItem('gather_client_uid', uid);
    }
    return uid;
  } catch (_) {
    if (!window.__ephemeralClientUid) {
      window.__ephemeralClientUid = `u_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    }
    return window.__ephemeralClientUid;
  }
}

function setupWhiteboardButtons() {
  const dockWbBtn = document.getElementById('dockWhiteboardBtn');
  const dockSsBtn = document.getElementById('dockScreenShareBtn');

  if (dockWbBtn) {
    dockWbBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const modal = document.getElementById('whiteboardModal');
      if (!window.whiteboardManager || !modal) return;
      if (modal.classList.contains('hidden')) {
        const me = window.mapEngineInstance;
        const currentRoom = me
          ? ((typeof me.getRoomAtPosition === 'function' ? me.getRoomAtPosition(me.player.x, me.player.y) : null) || me.currentRoom)
          : null;
        let boardId = currentRoom ? currentRoom.id : 'general';
        let roomName = currentRoom ? currentRoom.name : 'Văn phòng chung';
        if (!currentRoom && socket && socket.id) {
          const peerObjs = window.activeCallPeers && window.activeCallPeers.size > 0
            ? Array.from(window.activeCallPeers.values())
            : (window.activeProximityPeer ? [window.activeProximityPeer] : []);
          const peerIds = peerObjs.map(p => p && p.id).filter(Boolean);
          if (peerIds.length > 0) {
            if (window.activeHallwayBoardId) {
              boardId = window.activeHallwayBoardId;
            } else {
              const myUid = getLocalClientUid();
              const peerUids = peerObjs.map((p) => {
                const rp = me && me.remotePlayers ? me.remotePlayers.get(p.id) : null;
                return (p && p.clientUid) || (rp && rp.clientUid) || p.id;
              }).filter(Boolean);
              const uidPart = [myUid, ...peerUids]
                .sort()
                .join('_')
                .replace(/[^a-zA-Z0-9_-]/g, '_')
                .slice(0, 110);
              boardId = `call_${uidPart}`;
              window.activeHallwayBoardId = boardId;
            }
            if (socket.connected) {
              socket.emit('CALL_BOARD_SYNC', { targetPeerIds: peerIds, boardId });
            }
            roomName = peerIds.length > 1
              ? `Cuộc gọi nhóm (${peerIds.length + 1} người)`
              : `Cuộc gọi với ${(window.activeProximityPeer && window.activeProximityPeer.name) || 'Đồng nghiệp'}`;
          }
        }
        const myName = (userNameInput && userNameInput.value.trim()) ? userNameInput.value.trim() : (me?.player?.name || 'Bạn');
        window.whiteboardManager.localUserName = myName;
        window.whiteboardManager.open(boardId, roomName);
        dockWbBtn.classList.add('active');
      } else {
        window.whiteboardManager.close();
        dockWbBtn.classList.remove('active');
      }
    });
  }

  if (dockSsBtn) {
    dockSsBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (window.isLocalScreenSharing) {
        stopScreenShare(true);
      } else {
        openScreenShareModal();
      }
    });
  }

  setupScreenShareUI();
}

const SCREEN_SHARE_SOURCES = [
  { id: 'entire-screen', name: 'Toàn màn hình', appIcon: '', appBg: 'transparent', theme: 'desktop' },
  { id: 'gather-desktop', name: 'Gather Desktop', appIcon: 'G', appBg: '#4f46e5', theme: 'gather' },
  { id: 'chrome-prejoin', name: 'Muted - Phòng họp của QV | Gather ...', appIcon: 'C', appBg: '#16a34a', theme: 'browser' },
  { id: 'dark-notes', name: 'Đánh Giá Và Định Hướng Đồ...', appIcon: 'A', appBg: '#0284c7', theme: 'darkapp' },
  { id: 'whiteboard-win', name: 'Bảng trắng cộng tác (Whiteboard)', appIcon: 'W', appBg: '#0b57a4', theme: 'whiteboard' },
  { id: 'code-editor', name: 'Gather Space - Visual Studio Code', appIcon: '</>', appBg: '#007acc', theme: 'code' }
];

let selectedScreenSourceId = 'entire-screen';
let activeScreenShareStream = null;
let fallbackCaptureRaf = null;
window.isLocalScreenSharing = false;

function drawScreenSourceThumbnail(canvas, src) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  if (src.theme === 'desktop' || src.theme === 'gather') {
    const mapCanvas = document.getElementById('officeMapCanvas');
    if (mapCanvas && mapCanvas.width > 0 && mapCanvas.height > 0) {
      ctx.drawImage(mapCanvas, 0, 0, w, h);
      ctx.fillStyle = 'rgba(0,0,0,0.42)';
      ctx.fillRect(0, 0, w, h);
    } else {
      ctx.fillStyle = '#416d3b';
      ctx.fillRect(0, 0, w, h);
    }
    // Mini "Share your screen" nested frame like Gather Desktop preview
    ctx.fillStyle = '#1b1c20';
    ctx.fillRect(w * 0.16, h * 0.1, w * 0.68, h * 0.72);
    ctx.strokeStyle = 'rgba(255,255,255,0.2)';
    ctx.strokeRect(w * 0.16, h * 0.1, w * 0.68, h * 0.72);
    ctx.fillStyle = '#475df5';
    ctx.fillRect(w * 0.66, h * 0.68, w * 0.14, h * 0.08);
    if (src.theme === 'desktop') {
      ctx.fillStyle = '#111827';
      ctx.fillRect(0, h * 0.9, w, h * 0.1);
    }
  } else if (src.theme === 'browser') {
    ctx.fillStyle = '#e8eaed';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, 24);
    ctx.fillStyle = '#27282b';
    ctx.fillRect(w * 0.1, h * 0.24, w * 0.48, h * 0.56);
    ctx.fillStyle = '#3b5bf5';
    ctx.fillRect(w * 0.66, h * 0.52, w * 0.24, h * 0.1);
  } else if (src.theme === 'darkapp') {
    ctx.fillStyle = '#121316';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#1e2028';
    ctx.fillRect(0, 0, 38, h);
    ctx.fillStyle = '#2a2d36';
    ctx.fillRect(54, 24, w - 74, 26);
    ctx.fillRect(54, 64, w - 94, 52);
  } else if (src.theme === 'whiteboard') {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#e5e7eb';
    for (let x = 20; x < w; x += 20) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke(); }
    for (let y = 20; y < h; y += 20) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke(); }
    ctx.strokeStyle = '#2563eb';
    ctx.lineWidth = 2;
    ctx.strokeRect(60, 44, 110, 68);
  } else {
    ctx.fillStyle = '#1e1e1e';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#252526';
    ctx.fillRect(0, 0, 44, h);
    ctx.fillStyle = '#569cd6';
    ctx.fillRect(58, 28, 90, 6);
    ctx.fillStyle = '#ce9178';
    ctx.fillRect(68, 44, 120, 6);
    ctx.fillStyle = '#6a9955';
    ctx.fillRect(58, 60, 140, 6);
  }
}

function renderScreenShareSources() {
  const grid = document.getElementById('ssSourcesGrid');
  if (!grid) return;
  grid.innerHTML = '';

  SCREEN_SHARE_SOURCES.forEach(src => {
    const card = document.createElement('button');
    card.type = 'button';
    card.className = `ss-source-card${src.id === selectedScreenSourceId ? ' selected' : ''}`;
    card.dataset.sourceId = src.id;

    const thumbBox = document.createElement('div');
    thumbBox.className = 'ss-source-thumb-box';
    const thumbCanvas = document.createElement('canvas');
    thumbCanvas.className = 'ss-source-thumb-canvas';
    thumbCanvas.width = 280;
    thumbCanvas.height = 175;
    drawScreenSourceThumbnail(thumbCanvas, src);
    thumbBox.appendChild(thumbCanvas);

    const labelRow = document.createElement('div');
    labelRow.className = 'ss-source-label-row';
    if (src.appIcon) {
      const icon = document.createElement('span');
      icon.className = 'ss-source-app-icon';
      icon.style.background = src.appBg;
      icon.style.color = '#ffffff';
      icon.textContent = src.appIcon;
      labelRow.appendChild(icon);
    }
    const label = document.createElement('span');
    label.className = 'ss-source-name';
    label.textContent = src.name;
    labelRow.appendChild(label);

    card.appendChild(thumbBox);
    card.appendChild(labelRow);

    card.addEventListener('click', () => {
      selectedScreenSourceId = src.id;
      grid.querySelectorAll('.ss-source-card').forEach(c => c.classList.remove('selected'));
      card.classList.add('selected');
    });
    card.addEventListener('dblclick', () => {
      selectedScreenSourceId = src.id;
      startScreenShareFromSelection();
    });

    grid.appendChild(card);
  });
}

function openScreenShareModal() {
  const modal = document.getElementById('screenShareModal');
  if (!modal) return;
  renderScreenShareSources();
  modal.classList.remove('hidden');
}

function closeScreenShareModal() {
  const modal = document.getElementById('screenShareModal');
  if (modal) modal.classList.add('hidden');
}
window.closeScreenShareModal = closeScreenShareModal;

function createFallbackScreenStream(sourceObj, fps = 15) {
  const off = document.createElement('canvas');
  off.width = 640;
  off.height = 400;
  const ctx = off.getContext('2d');
  const paintFrame = () => {
    drawScreenSourceThumbnail(off, sourceObj);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
    ctx.fillRect(14, 14, 240, 26);
    ctx.fillStyle = '#ffffff';
    ctx.font = '600 13px Inter, sans-serif';
    ctx.fillText(`Sharing: ${sourceObj.name}`, 24, 31);
  };
  paintFrame();
  if (fallbackCaptureRaf) clearInterval(fallbackCaptureRaf);
  fallbackCaptureRaf = setInterval(() => {
    if (!window.isLocalScreenSharing) {
      clearInterval(fallbackCaptureRaf);
      fallbackCaptureRaf = null;
      return;
    }
    paintFrame();
  }, Math.round(1000 / Math.max(5, fps)));
  return off.captureStream(fps);
}

async function startScreenShareFromSelection() {
  const sourceObj = SCREEN_SHARE_SOURCES.find(s => s.id === selectedScreenSourceId) || SCREEN_SHARE_SOURCES[0];
  const optimizeVideo = !!document.getElementById('shareOptOptimizeVideo')?.checked;
  const shareAudio = !!document.getElementById('shareOptComputerAudio')?.checked;

  closeScreenShareModal();

  let stream = null;
  try {
    const canPromptDisplay = !navigator.webdriver
      && navigator.mediaDevices
      && typeof navigator.mediaDevices.getDisplayMedia === 'function';
    if (canPromptDisplay) {
      stream = await navigator.mediaDevices.getDisplayMedia({
        video: optimizeVideo ? { frameRate: { ideal: 60 } } : true,
        audio: shareAudio
      });
    }
  } catch (err) {
    // User denied/cancelled desktop picker or runtime lacks desktop chooser -> fallback preview stream
    stream = null;
  }

  if (!stream) {
    stream = createFallbackScreenStream(sourceObj, optimizeVideo ? 30 : 15);
  }

  activeScreenShareStream = stream;
  window.isLocalScreenSharing = true;

  const dockSsBtn = document.getElementById('dockScreenShareBtn');
  if (dockSsBtn) {
    dockSsBtn.classList.add('active');
    dockSsBtn.title = 'Dừng chia sẻ màn hình';
  }

  const videoTrack = stream.getVideoTracks()[0];
  if (videoTrack) {
    videoTrack.onended = () => stopScreenShare(true);
    if (window.webrtcManager && typeof window.webrtcManager.replaceVideoTrackForPeers === 'function') {
      window.webrtcManager.replaceVideoTrackForPeers(videoTrack, stream);
    }
  }
  const shareAudioTrack = shareAudio ? stream.getAudioTracks()[0] : null;
  if (shareAudioTrack && window.webrtcManager && typeof window.webrtcManager.replaceAudioTrackForPeers === 'function') {
    window.webrtcManager.replaceAudioTrackForPeers(shareAudioTrack, stream);
  }

  // Show presentation stage locally
  const stage = document.getElementById('callScreenShareStage');
  const badge = document.getElementById('callScreenShareBadge');
  const videoEl = document.getElementById('callScreenShareVideo');
  const stopBtn = document.getElementById('callStopScreenShareBtn');
  if (stage) stage.classList.remove('hidden');
  if (badge) badge.textContent = `Bạn đang chia sẻ màn hình: ${sourceObj.name}`;
  if (stopBtn) stopBtn.classList.remove('hidden');
  if (videoEl) {
    videoEl.srcObject = stream;
    videoEl.muted = true;
    videoEl.play().catch(() => {});
  }

  const shareTargets = window.activeCallPeers && window.activeCallPeers.size > 0
    ? Array.from(window.activeCallPeers.keys())
    : (window.activeProximityPeer && window.activeProximityPeer.id ? [window.activeProximityPeer.id] : []);
  if (shareTargets.length > 0 && socket && socket.connected) {
    socket.emit('SCREEN_SHARE_STATE', {
      targetPeerIds: shareTargets,
      targetPeerId: shareTargets[0],
      isSharing: true,
      sourceLabel: sourceObj.name,
      optimizeVideo,
      shareAudio
    });
  }
}

function stopScreenShare(notifyPeer = true) {
  if (fallbackCaptureRaf) {
    clearInterval(fallbackCaptureRaf);
    fallbackCaptureRaf = null;
  }
  if (activeScreenShareStream) {
    activeScreenShareStream.getTracks().forEach(t => t.stop());
    activeScreenShareStream = null;
  }
  const wasSharing = window.isLocalScreenSharing;
  window.isLocalScreenSharing = false;

  const dockSsBtn = document.getElementById('dockScreenShareBtn');
  if (dockSsBtn) {
    dockSsBtn.classList.remove('active');
    dockSsBtn.title = 'Chia sẻ màn hình';
  }

  const stage = document.getElementById('callScreenShareStage');
  const videoEl = document.getElementById('callScreenShareVideo');
  if (videoEl) videoEl.srcObject = null;
  if (stage) stage.classList.add('hidden');
  setScreenShareExpanded(false);

  if (window.webrtcManager) {
    const restoreStream = mediaStream || window.webrtcManager.localStream || window.webrtcManager.getOrCreatePlaceholderStream();
    const restoreTrack = restoreStream && restoreStream.getVideoTracks ? restoreStream.getVideoTracks()[0] : null;
    if (restoreTrack && typeof window.webrtcManager.replaceVideoTrackForPeers === 'function') {
      window.webrtcManager.replaceVideoTrackForPeers(restoreTrack, restoreStream);
    }
    const restoreAudioTrack = restoreStream && restoreStream.getAudioTracks ? restoreStream.getAudioTracks()[0] : null;
    if (restoreAudioTrack && typeof window.webrtcManager.replaceAudioTrackForPeers === 'function') {
      window.webrtcManager.replaceAudioTrackForPeers(restoreAudioTrack, restoreStream);
    }
  }

  const stopTargets = window.activeCallPeers && window.activeCallPeers.size > 0
    ? Array.from(window.activeCallPeers.keys())
    : (window.activeProximityPeer && window.activeProximityPeer.id ? [window.activeProximityPeer.id] : []);
  if (wasSharing && notifyPeer && stopTargets.length > 0 && socket && socket.connected) {
    socket.emit('SCREEN_SHARE_STATE', {
      targetPeerIds: stopTargets,
      targetPeerId: stopTargets[0],
      isSharing: false,
      sourceLabel: ''
    });
  }
}
window.stopScreenShare = stopScreenShare;

function applyRemoteScreenShareState(senderPeerId, isSharing, sourceLabel) {
  if (window.isLocalScreenSharing) return;
  const stage = document.getElementById('callScreenShareStage');
  const badge = document.getElementById('callScreenShareBadge');
  const videoEl = document.getElementById('callScreenShareVideo');
  const stopBtn = document.getElementById('callStopScreenShareBtn');
  if (!stage) return;

  if (!isSharing) {
    const prevPeerId = window.remoteScreenSharingPeerId || senderPeerId;
    window.remoteScreenSharingPeerId = null;
    if (videoEl) videoEl.srcObject = null;
    stage.classList.add('hidden');
    setScreenShareExpanded(false);
    if (prevPeerId && window.webrtcManager?.remoteStreams?.has(prevPeerId)) {
      const s = window.webrtcManager.remoteStreams.get(prevPeerId);
      setTimeout(() => attachRemoteCallVideoIfReal(s), 200);
    } else {
      attachRemoteCallVideoIfReal(null);
    }
    return;
  }

  window.remoteScreenSharingPeerId = senderPeerId || null;
  const peerName = (window.activeProximityPeer && window.activeProximityPeer.name) || 'Đồng nghiệp';
  if (badge) badge.textContent = `${peerName} đang chia sẻ màn hình: ${sourceLabel || 'Toàn màn hình'}`;
  if (stopBtn) stopBtn.classList.add('hidden');
  stage.classList.remove('hidden');
  attachRemoteCallVideoIfReal(null);

  if (videoEl && window.webrtcManager && window.webrtcManager.remoteStreams && senderPeerId) {
    const remoteStream = window.webrtcManager.remoteStreams.get(senderPeerId);
    if (remoteStream) {
      videoEl.srcObject = remoteStream;
      playScreenShareVideoSafely(videoEl, false);
    }
  }
}
window.applyRemoteScreenShareState = applyRemoteScreenShareState;

function playScreenShareVideoSafely(videoEl, preferMuted = false) {
  if (!videoEl) return;
  videoEl.muted = !!preferMuted;
  videoEl.play().catch(() => {
    videoEl.muted = true;
    videoEl.play().catch(() => {});
  });
}

function setScreenShareExpanded(expanded) {
  const stage = document.getElementById('callScreenShareStage');
  const bar = document.getElementById('proximityVideoBar');
  const btn = document.getElementById('callExpandScreenShareBtn');
  if (stage) stage.classList.toggle('expanded', !!expanded);
  if (bar) bar.classList.toggle('screenshare-expanded', !!expanded);
  if (btn) {
    const iconExpand = btn.querySelector('.icon-ss-expand');
    const iconCollapse = btn.querySelector('.icon-ss-collapse');
    if (iconExpand) iconExpand.classList.toggle('hidden', !!expanded);
    if (iconCollapse) iconCollapse.classList.toggle('hidden', !expanded);
    const title = expanded ? 'Thu nhỏ màn hình chia sẻ' : 'Phóng to màn hình chia sẻ';
    btn.title = title;
    btn.setAttribute('aria-label', title);
  }
}
window.setScreenShareExpanded = setScreenShareExpanded;

function setupScreenShareUI() {
  const closeBtn = document.getElementById('screenShareCloseBtn');
  const overlay = document.getElementById('screenShareOverlay');
  const confirmBtn = document.getElementById('screenShareConfirmBtn');
  const stopBtn = document.getElementById('callStopScreenShareBtn');
  const expandBtn = document.getElementById('callExpandScreenShareBtn');
  const shareVideo = document.getElementById('callScreenShareVideo');

  if (closeBtn) closeBtn.addEventListener('click', closeScreenShareModal);
  if (overlay) overlay.addEventListener('click', closeScreenShareModal);
  if (confirmBtn) confirmBtn.addEventListener('click', () => startScreenShareFromSelection());
  if (stopBtn) stopBtn.addEventListener('click', () => stopScreenShare(true));
  if (expandBtn) {
    expandBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const stage = document.getElementById('callScreenShareStage');
      setScreenShareExpanded(!(stage && stage.classList.contains('expanded')));
    });
  }
  if (shareVideo) {
    shareVideo.addEventListener('dblclick', () => {
      const stage = document.getElementById('callScreenShareStage');
      setScreenShareExpanded(!(stage && stage.classList.contains('expanded')));
    });
  }
}

// Bottom Dock Overhead Emoji Reactions & Quick Speech Bubble Chat
function setupDockEmojiAndChat() {
  const emoteBtn = document.getElementById('dockEmoteBtn');
  const thoughtBtn = document.getElementById('dockThoughtBtn');
  const emojiPopover = document.getElementById('dockEmojiPopover');
  const chatPopover = document.getElementById('dockChatPopover');
  const emojiCloseBtn = document.getElementById('dockEmojiCloseBtn');
  const emojiGrid = document.getElementById('dockEmojiGrid');
  const chatForm = document.getElementById('overheadChatForm');
  const chatInput = document.getElementById('overheadChatInput');

  function closeAllDockPopovers() {
    if (emojiPopover) emojiPopover.classList.add('hidden');
    if (chatPopover) chatPopover.classList.add('hidden');
    if (emoteBtn) emoteBtn.classList.remove('active');
    if (thoughtBtn) thoughtBtn.classList.remove('active');
  }

  if (emoteBtn && emojiPopover) {
    emoteBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const willOpen = emojiPopover.classList.contains('hidden');
      closeAllDockPopovers();
      if (willOpen) {
        emojiPopover.classList.remove('hidden');
        emoteBtn.classList.add('active');
      }
    });
  }

  if (emojiCloseBtn) {
    emojiCloseBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      closeAllDockPopovers();
    });
  }

  if (emojiGrid) {
    emojiGrid.addEventListener('click', (e) => {
      const btn = e.target.closest('.dock-emoji-item');
      if (!btn) return;
      e.stopPropagation();
      const emoji = btn.getAttribute('data-emoji') || btn.textContent.trim();
      if (!emoji) return;

      if (window.mapEngineInstance && typeof window.mapEngineInstance.triggerOverheadEmoji === 'function') {
        window.mapEngineInstance.triggerOverheadEmoji(emoji);
      }
      if (socket && socket.connected) {
        socket.emit('PLAYER_EMOTE', { emoji });
      }
      closeAllDockPopovers();
    });
  }

  if (thoughtBtn && chatPopover) {
    thoughtBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const willOpen = chatPopover.classList.contains('hidden');
      closeAllDockPopovers();
      if (willOpen) {
        chatPopover.classList.remove('hidden');
        thoughtBtn.classList.add('active');
        if (chatInput) {
          setTimeout(() => chatInput.focus(), 20);
        }
      }
    });
  }

  if (chatForm && chatInput) {
    chatForm.addEventListener('submit', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const text = chatInput.value.trim();
      if (!text) return;

      if (window.mapEngineInstance && typeof window.mapEngineInstance.triggerOverheadChat === 'function') {
        window.mapEngineInstance.triggerOverheadChat(text);
      }
      if (socket && socket.connected) {
        socket.emit('PLAYER_CHAT_BUBBLE', { text });
      }
      chatInput.value = '';
      closeAllDockPopovers();
    });
  }

  // Prevent clicks inside popovers from bubbling to map canvas
  [emojiPopover, chatPopover].forEach(pop => {
    if (pop) {
      pop.addEventListener('click', (e) => e.stopPropagation());
    }
  });

  // Close on outside click or Escape key
  document.addEventListener('click', () => {
    closeAllDockPopovers();
  });

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closeAllDockPopovers();
    }
  });
}

// Navigation logic
function setupNavigation() {
  // Join Office form & button triggers
  const joinForm = document.getElementById('joinForm');
  if (joinForm) {
    joinForm.addEventListener('submit', (e) => {
      e.preventDefault();
      handleJoin();
    });
  }
  const joinBtn = document.getElementById('joinBtn');
  if (joinBtn) {
    joinBtn.addEventListener('click', (e) => {
      e.preventDefault();
      handleJoin();
    });
  }

  // Dock items
  navChatBtns.forEach(btn => {
    btn.addEventListener('click', () => switchView('chat'));
  });

  navOfficeBtns.forEach(btn => {
    btn.addEventListener('click', () => switchView('office'));
  });

  navCalendarBtns.forEach(btn => {
    btn.addEventListener('click', () => switchView('calendar'));
  });

  navActivityBtns.forEach(btn => {
    btn.addEventListener('click', () => switchView('activity'));
  });

  // Calendar segment tabs
  const tabScheduled = document.getElementById('tabScheduled');
  const tabNotes = document.getElementById('tabNotes');
  if (tabScheduled && tabNotes) {
    tabScheduled.addEventListener('click', () => {
      tabScheduled.classList.add('active');
      tabNotes.classList.remove('active');
    });
    tabNotes.addEventListener('click', () => {
      tabNotes.classList.add('active');
      tabScheduled.classList.remove('active');
    });
  }

  // Activity controls
  const btnMarkAllRead = document.getElementById('btnMarkAllRead');
  const unreadsToggle = document.getElementById('unreadsToggle');
  const activityItems = document.querySelectorAll('.activity-item-card');
  const notificationBadges = document.querySelectorAll('.notification-count');

  if (btnMarkAllRead) {
    btnMarkAllRead.addEventListener('click', () => {
      activityItems.forEach(item => item.classList.remove('unread'));
      notificationBadges.forEach(badge => badge.style.display = 'none');
    });
  }

  if (unreadsToggle) {
    unreadsToggle.addEventListener('change', () => {
      const showOnlyUnread = unreadsToggle.checked;
      activityItems.forEach(item => {
        if (showOnlyUnread && !item.classList.contains('unread')) {
          item.style.display = 'none';
        } else {
          item.style.display = 'flex';
        }
      });
    });
  }

  // Leave room / conversation buttons
  leaveRoomBtns.forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      // If user is currently in a conversation/call, prompt to leave conversation!
      const inActiveCall = (window.activeCallPeers && window.activeCallPeers.size > 0) || !!window.activeProximityPeer;
      if (inActiveCall) {
        showLeaveConversationModal(() => {
          hideProximityVideoBar(true);
          showRoomBannerToast('Đã rời cuộc trò chuyện.');
        });
        return;
      }

      if (confirm('Bạn có muốn rời phòng và quay lại trang chọn phòng?')) {
        if (typeof window.leaveWorkspaceToRoomSelector === 'function') {
          window.leaveWorkspaceToRoomSelector();
        }
      }
    });
  });
}

// Collapsible Left Panel Logic (Gather Town Authentic Style)
function setupPanelCollapse() {
  const sidebar = document.querySelector('.office-left-sidebar');
  const collapseBtn = document.getElementById('officePanelCollapseBtn');
  const expandBtn = document.getElementById('officePanelExpandBtn');

  function setPanelCollapsed(isCollapsed, persist = true) {
    if (!sidebar) return;
    if (isCollapsed) {
      sidebar.classList.add('collapsed');
      // Hide floating expand button during an active call so it doesn't peek behind the call pill
      if (expandBtn) {
        if (window.activeProximityPeer) {
          expandBtn.classList.add('hidden');
        } else {
          expandBtn.classList.remove('hidden');
        }
      }
    } else {
      sidebar.classList.remove('collapsed');
      if (expandBtn) expandBtn.classList.add('hidden');
    }
    if (persist) {
      try {
        localStorage.setItem('gather_sidebar_collapsed', isCollapsed ? 'true' : 'false');
      } catch (e) {}
    }

    // Resize canvas smoothly during and after the 240ms CSS width transition
    const triggerResize = () => {
      if (window.mapEngineInstance && typeof window.mapEngineInstance.resizeCanvas === 'function') {
        window.mapEngineInstance.resizeCanvas();
      }
      window.dispatchEvent(new Event('resize'));
    };
    setTimeout(triggerResize, 120);
    setTimeout(triggerResize, 270);
  }

  window.setOfficePanelCollapsed = setPanelCollapsed;

  if (collapseBtn) {
    collapseBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      setPanelCollapsed(true);
    });
  }

  if (expandBtn) {
    expandBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      setPanelCollapsed(false);
    });
  }

  // Clicking office dock icon when already in office view restores panel if collapsed
  navOfficeBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      if (officeView && !officeView.classList.contains('hidden')) {
        if (sidebar && sidebar.classList.contains('collapsed')) {
          setPanelCollapsed(false);
        }
      }
    });
  });

  // Restore saved collapse state
  try {
    const saved = localStorage.getItem('gather_sidebar_collapsed');
    if (saved === 'true') {
      setPanelCollapsed(true);
    }
  } catch (e) {}
}

const VIEW_ROUTES = {
  landing: '/',
  signUp: '/signup',
  createRoom: '/create-room',
  prejoin: '/character',
  office: '/map',
  chat: '/chat',
  calendar: '/calendar',
  activity: '/activity'
};

const VIEW_TITLES = {
  landing: 'Gather Space — Virtual Spatial Office, Video & Whiteboard',
  signUp: 'Sign Up — Gather Space',
  createRoom: 'Create Room — Gather Space',
  prejoin: 'Select Character — Gather Space',
  office: 'Office Map — Gather Space',
  chat: 'Chat — Gather Space',
  calendar: 'Calendar — Gather Space',
  activity: 'Activity — Gather Space'
};

const PATH_TO_VIEW = {
  '/': 'landing',
  '/home': 'landing',
  '/signup': 'signUp',
  '/register': 'signUp',
  '/create-room': 'createRoom',
  '/rooms': 'createRoom',
  '/character': 'prejoin',
  '/select-character': 'prejoin',
  '/join': 'prejoin',
  '/map': 'office',
  '/office': 'office',
  '/chat': 'chat',
  '/calendar': 'calendar',
  '/activity': 'activity'
};

const WORKSPACE_VIEWS = new Set(['office', 'chat', 'calendar', 'activity']);
const MAP_SESSION_KEY = 'gs_map_session';
window.currentActiveView = 'landing';
window.__pendingAutoJoinData = null;

function isWorkspaceView(viewName) {
  return WORKSPACE_VIEWS.has(viewName);
}

function resolveViewFromLocation(pathname = window.location.pathname) {
  const cleanPath = String(pathname || '/').replace(/\/+$/, '') || '/';
  return PATH_TO_VIEW[cleanPath] || 'landing';
}

function getSavedMapSession() {
  try {
    const raw = sessionStorage.getItem(MAP_SESSION_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch (_) {
    return null;
  }
}

function saveMapSession(sessionObj) {
  try {
    sessionStorage.setItem(MAP_SESSION_KEY, JSON.stringify(sessionObj));
  } catch (_) {}
}

function clearMapSession() {
  try {
    sessionStorage.removeItem(MAP_SESSION_KEY);
  } catch (_) {}
}

function emitPendingAutoJoinIfReady() {
  const pending = window.__pendingAutoJoinData;
  if (!pending || !socket || !socket.connected) return;
  window.__pendingAutoJoinData = null;

  if (window.mapEngineInstance) {
    if (typeof window.mapEngineInstance.resetToDefaultSpawn === 'function') {
      window.mapEngineInstance.resetToDefaultSpawn();
    }
    if (pending.sprite && typeof window.mapEngineInstance.setPlayerCharacter === 'function') {
      window.mapEngineInstance.setPlayerCharacter(pending.sprite);
    }
    if (pending.name && typeof window.mapEngineInstance.setPlayerName === 'function') {
      window.mapEngineInstance.setPlayerName(pending.name);
    }
  }

  socket.emit('PLAYER_JOIN', {
    name: pending.name,
    clientUid: getLocalClientUid(),
    spaceId: pending.spaceId || 'default-office',
    roomPreset: pending.roomPreset || 'reception',
    roomAccessToken: pending.roomAccessToken || '',
    email: (window.currentAuthUser && window.currentAuthUser.email) || '',
    avatarUrl: (window.currentAuthUser && window.currentAuthUser.avatarUrl) || '',
    characterId: pending.characterId || 'char_1',
    sprite: pending.sprite || 'assets/characters/char_1_dev.png',
    x: 1952,
    y: 2432,
    direction: 'up',
    isCameraOn: !!isCameraOn
  });

  if (isCameraOn && mediaStream) {
    socket.emit('CAMERA_STATE', { isCameraOn: true });
  }

  setupNetworkMovementSync();
  setupSpatialRoomDetection();
  if (window.mapEngineInstance && typeof window.mapEngineInstance.triggerSpawnEffect === 'function') {
    window.mapEngineInstance.triggerSpawnEffect(1952, 2432, window.mapEngineInstance.player, true);
  }
}
window.emitPendingAutoJoinIfReady = emitPendingAutoJoinIfReady;

function restoreInitialRoute() {
  const targetView = resolveViewFromLocation();
  const params = new URLSearchParams(window.location.search);
  const urlRoomSlug = (params.get('room') || '').trim();
  const savedSession = getSavedMapSession();

  if (isWorkspaceView(targetView)) {
    if (savedSession && savedSession.joined && savedSession.name) {
      const spaceId = urlRoomSlug || savedSession.spaceId || 'default-office';
      const roomPreset = savedSession.roomPreset || 'reception';
      if (spaceId && spaceId !== 'default-office') {
        setActiveWorkspaceRoom({
          slug: spaceId,
          name: savedSession.roomName || spaceId,
          preset: roomPreset,
          unlocked: true
        }, { skipUrlSync: true });
        fetch(`/api/rooms/${encodeURIComponent(spaceId)}`)
          .then((r) => (r.ok ? r.json() : null))
          .then((data) => {
            if (data && data.room) {
              setActiveWorkspaceRoom({ ...data.room, unlocked: true }, { skipUrlSync: true });
              const latest = getSavedMapSession();
              if (latest) {
                saveMapSession({ ...latest, roomName: data.room.name, roomPreset: data.room.preset || latest.roomPreset });
              }
            }
          })
          .catch(() => {});
      }

      if (userNameInput) {
        userNameInput.value = savedSession.name;
      }
      if (typeof CHARACTERS !== 'undefined' && Array.isArray(CHARACTERS)) {
        const idx = CHARACTERS.findIndex((c) => c.id === savedSession.characterId);
        if (idx >= 0) {
          currentCharacterIndex = idx;
          try { localStorage.setItem('gather_selected_character', CHARACTERS[idx].id); } catch (_) {}
        }
      }

      window.__pendingAutoJoinData = {
        name: savedSession.name,
        spaceId,
        roomPreset,
        characterId: savedSession.characterId || 'char_1',
        sprite: savedSession.sprite || 'assets/characters/char_1_dev.png'
      };
      if (typeof window.setOfflineMode === 'function') {
        window.setOfflineMode(false, { skipEmit: true, silent: true });
      }
      const displayRoomName = savedSession.roomName || (spaceId !== 'default-office' ? spaceId : 'Phòng họp của QV');
      const applyRestoredView = () => {
        switchView(targetView, {
          replaceHistory: true,
          roomSlug: spaceId !== 'default-office' ? spaceId : ''
        });
        emitPendingAutoJoinIfReady();
      };
      if (targetView === 'office' && typeof window.showRoomLoadingScreen === 'function') {
        window.showRoomLoadingScreen({
          mode: 'rejoin',
          roomName: displayRoomName,
          presetLabel: roomPreset,
          durationMs: 800,
          onMidpoint: applyRestoredView
        });
      } else {
        applyRestoredView();
      }
      return;
    }

    // Cold open to /map without an active joined tab session -> guide to character selection
    if (urlRoomSlug) {
      fetch(`/api/rooms/${encodeURIComponent(urlRoomSlug)}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (data && data.room) {
            setActiveWorkspaceRoom({ ...data.room, unlocked: false }, { skipUrlSync: true });
          } else {
            setActiveWorkspaceRoom({ slug: urlRoomSlug, name: urlRoomSlug, preset: 'reception', unlocked: true }, { skipUrlSync: true });
          }
        })
        .catch(() => {});
    }
    switchView('prejoin', { replaceHistory: true, roomSlug: urlRoomSlug });
    return;
  }

  if (targetView === 'prejoin') {
    if (urlRoomSlug) {
      fetch(`/api/rooms/${encodeURIComponent(urlRoomSlug)}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (data && data.room) {
            setActiveWorkspaceRoom({ ...data.room, unlocked: false }, { skipUrlSync: true });
          } else {
            setActiveWorkspaceRoom({ slug: urlRoomSlug, name: urlRoomSlug, preset: 'reception', unlocked: true }, { skipUrlSync: true });
          }
        })
        .catch(() => {});
    } else if (savedSession && savedSession.spaceId && savedSession.spaceId !== 'default-office') {
      setActiveWorkspaceRoom({
        slug: savedSession.spaceId,
        name: savedSession.roomName || savedSession.spaceId,
        preset: savedSession.roomPreset || 'reception',
        unlocked: true
      }, { skipUrlSync: true });
    }
    if (userNameInput && !userNameInput.value.trim() && savedSession && savedSession.name) {
      userNameInput.value = savedSession.name;
    }
    switchView('prejoin', { replaceHistory: true, roomSlug: urlRoomSlug });
    return;
  }

  if (targetView === 'landing' && urlRoomSlug) {
    // Legacy invite link /?room=slug -> handled by applyInviteParamIfPresent or switch to prejoin
    switchView('landing', { replaceHistory: true });
    return;
  }

  switchView(targetView, { replaceHistory: true });
}

window.addEventListener('popstate', () => {
  const targetView = resolveViewFromLocation();
  const params = new URLSearchParams(window.location.search);
  const urlRoomSlug = (params.get('room') || '').trim();
  const wasInWorkspace = isWorkspaceView(window.currentActiveView);

  if (wasInWorkspace && !isWorkspaceView(targetView)) {
    if (typeof setOfflineMode === 'function') {
      setOfflineMode(false, { skipEmit: true, silent: true });
    }
    if (socket && socket.connected) {
      socket.emit('PLAYER_LEAVE');
    }
    if (window.webrtcManager && typeof window.webrtcManager.leaveMeetingRoom === 'function') {
      window.webrtcManager.leaveMeetingRoom();
    }
    if (typeof hideProximityVideoBar === 'function') {
      hideProximityVideoBar(true);
    }
    if (typeof hideMeetingVideoGridUI === 'function') {
      hideMeetingVideoGridUI();
    }
    if (window.mapEngineInstance && typeof window.mapEngineInstance.setRemotePlayers === 'function') {
      window.mapEngineInstance.setRemotePlayers([]);
    }
    window.__pendingAutoJoinData = null;
    clearMapSession();
  }

  if (isWorkspaceView(targetView)) {
    const savedSession = getSavedMapSession();
    if (!savedSession || !savedSession.joined || !savedSession.name) {
      switchView('prejoin', { replaceHistory: true, roomSlug: urlRoomSlug });
      return;
    }
  }

  switchView(targetView, { pushHistory: false, roomSlug: urlRoomSlug });
});

function switchView(viewName, options = {}) {
  document.documentElement.removeAttribute('data-boot-view');
  window.currentActiveView = viewName;

  // Hide all screens
  if (landingView) landingView.classList.add('hidden');
  if (createRoomView) createRoomView.classList.add('hidden');
  if (signUpView) signUpView.classList.add('hidden');
  if (prejoinView) prejoinView.classList.add('hidden');
  if (officeView) officeView.classList.add('hidden');
  if (chatView) chatView.classList.add('hidden');
  if (calendarView) calendarView.classList.add('hidden');
  if (activityView) activityView.classList.add('hidden');

  if (window.landingOfficeSim) {
    window.landingOfficeSim.setVisible(viewName === 'landing');
  }
  if (window.landingOfficeSim3D) {
    window.landingOfficeSim3D.setVisible(viewName === 'landing');
  }

  const currentName = userNameInput ? (userNameInput.value.trim() || 'Lữ Quốc Vinh') : 'Lữ Quốc Vinh';
  updateUserNames(currentName);

  if (viewName === 'landing') {
    if (landingView) landingView.classList.remove('hidden');
  } else if (viewName === 'signUp') {
    if (signUpView) signUpView.classList.remove('hidden');
  } else if (viewName === 'createRoom') {
    if (createRoomView) createRoomView.classList.remove('hidden');
    if (typeof window.onCreateRoomViewOpened === 'function') {
      window.onCreateRoomViewOpened();
    }
  } else if (viewName === 'office') {
    if (officeView) officeView.classList.remove('hidden');
    if (window.mapEngineInstance) {
      window.mapEngineInstance.resizeCanvas();
      if (typeof window.mapEngineInstance.resumeLoop === 'function') {
        window.mapEngineInstance.resumeLoop();
      }
      setTimeout(() => window.mapEngineInstance.resizeCanvas(), 50);
    }
  } else if (viewName === 'chat') {
    if (chatView) chatView.classList.remove('hidden');
    if (typeof window.updateChatSidebarUsers === 'function') window.updateChatSidebarUsers();
    if (typeof window.renderActiveChatThread === 'function') window.renderActiveChatThread();
    if (typeof window.syncChatMiniCallDock === 'function') window.syncChatMiniCallDock();
  } else if (viewName === 'calendar') {
    if (calendarView) calendarView.classList.remove('hidden');
  } else if (viewName === 'activity') {
    if (activityView) activityView.classList.remove('hidden');
  } else {
    if (prejoinView) prejoinView.classList.remove('hidden');
    if (typeof window.startCharacterPreviewLoop === 'function') {
      window.startCharacterPreviewLoop();
    }
  }
  if (viewName !== 'prejoin' && typeof window.stopCharacterPreviewLoop === 'function') {
    window.stopCharacterPreviewLoop();
  }

  document.title = VIEW_TITLES[viewName] || VIEW_TITLES.landing;

  const targetPath = VIEW_ROUTES[viewName] || '/';
  const supportsRoomParam = viewName === 'prejoin' || isWorkspaceView(viewName);
  let roomSlugForUrl = '';
  if (supportsRoomParam) {
    if (options.roomSlug !== undefined) {
      roomSlugForUrl = String(options.roomSlug || '').trim();
    } else {
      const fromRoom = window.currentCreatedRoom && window.currentCreatedRoom.slug;
      const fromQuery = new URLSearchParams(window.location.search).get('room');
      const rawSlug = String(fromRoom || fromQuery || '').trim();
      roomSlugForUrl = rawSlug && rawSlug !== 'default-office' ? rawSlug : '';
    }
  }

  const nextUrl = roomSlugForUrl ? `${targetPath}?room=${encodeURIComponent(roomSlugForUrl)}` : targetPath;
  const currentUrl = window.location.pathname + window.location.search;
  if (currentUrl !== nextUrl && options.pushHistory !== false) {
    try {
      if (options.replaceHistory) {
        window.history.replaceState({ view: viewName, room: roomSlugForUrl }, '', nextUrl);
      } else {
        window.history.pushState({ view: viewName, room: roomSlugForUrl }, '', nextUrl);
      }
    } catch (_) {}
  }

  if (typeof window.syncLobbyMusicState === 'function') {
    window.syncLobbyMusicState();
  }
}

window.switchView = switchView;
window.resolveViewFromLocation = resolveViewFromLocation;

// Room Creation & Entry Loading Transition Screen
let activeRoomTransitionController = null;

/**
 * Displays a brief, themed loading page when creating or entering a room.
 * Invokes `onMidpoint` while the overlay covers the viewport so view switches
 * and canvas resizing settle cleanly before fading out.
 */
function showRoomLoadingScreen(options = {}) {
  const screen = document.getElementById('roomTransitionScreen');
  const onMidpoint = typeof options.onMidpoint === 'function' ? options.onMidpoint : null;

  if (!screen) {
    if (onMidpoint) onMidpoint();
    return Promise.resolve();
  }

  if (activeRoomTransitionController) {
    activeRoomTransitionController.cancel();
    activeRoomTransitionController = null;
  }

  const mode = options.mode || 'enter'; // 'create' | 'enter' | 'rejoin'
  const roomName = String(options.roomName || 'Gather Space').trim() || 'Gather Space';
  const presetLabel = String(options.presetLabel || '').trim();
  const durationMs = Math.max(500, Number(options.durationMs) || 1000);

  const statusLabelEl = document.getElementById('rtStatusLabel');
  const titleEl = document.getElementById('rtRoomTitle');
  const stepEl = document.getElementById('rtStepText');
  const fillEl = document.getElementById('rtProgressFill');
  const pctEl = document.getElementById('rtProgressPct');
  const presetChipEl = document.getElementById('rtPresetChip');

  const PRESET_LABELS = {
    boardroom: 'Grand Meeting Hall',
    coworking: 'Co-working Hub',
    cafe: 'Pantry & Cafe Lounge',
    zen: 'Zen Koi Garden',
    reception: 'Văn phòng ảo 2D'
  };

  const MODE_CONFIG = {
    create: {
      badge: 'Đang khởi tạo phòng',
      steps: [
        'Đang tạo không gian và thiết lập quyền truy cập...',
        'Đang chuẩn bị bảng trắng và kênh cộng tác...',
        'Hoàn tất! Đang mở phòng chờ...'
      ]
    },
    rejoin: {
      badge: 'Đang khôi phục phiên',
      steps: [
        'Đang kết nối lại máy chủ không gian...',
        'Đang đồng bộ vị trí và bản đồ văn phòng...',
        'Sẵn sàng quay lại phòng!'
      ]
    },
    enter: {
      badge: 'Đang vào phòng',
      steps: [
        'Đang kết nối không gian và âm thanh...',
        'Đang tải bản đồ văn phòng và thành viên...',
        'Chào mừng bạn bước vào phòng!'
      ]
    }
  };

  const cfg = MODE_CONFIG[mode] || MODE_CONFIG.enter;
  if (statusLabelEl) statusLabelEl.textContent = cfg.badge;
  if (titleEl) titleEl.textContent = roomName;
  if (stepEl) stepEl.textContent = cfg.steps[0];
  if (presetChipEl) {
    presetChipEl.textContent = PRESET_LABELS[presetLabel] || presetLabel || 'Không gian 2D';
  }
  if (fillEl) fillEl.style.width = '0%';
  if (pctEl) pctEl.textContent = '0%';

  let isDark = false;
  try {
    const landingEl = document.getElementById('landingView');
    isDark = (landingEl && landingEl.classList.contains('gs-dark'))
      || localStorage.getItem('gs_landing_theme') === 'dark';
  } catch (_) {}
  screen.classList.toggle('rt-dark', isDark);

  screen.classList.remove('hidden', 'is-leaving', 'is-visible');
  void screen.offsetWidth;
  screen.classList.add('is-visible');

  return new Promise((resolve) => {
    let cancelled = false;
    let rafId = null;
    let hideTimer = null;
    let midpointFired = false;
    let lastStepIdx = 0;
    const startTs = performance.now();

    const cleanup = () => {
      if (rafId) cancelAnimationFrame(rafId);
      if (hideTimer) clearTimeout(hideTimer);
    };

    activeRoomTransitionController = {
      cancel: () => {
        cancelled = true;
        cleanup();
        resolve();
      }
    };

    const tick = (now) => {
      if (cancelled) return;
      const elapsed = now - startTs;
      const linear = Math.min(1, elapsed / durationMs);
      // Smooth ease-out curve so progress feels natural
      const eased = 1 - Math.pow(1 - linear, 2.2);
      const pct = Math.round(eased * 100);

      if (fillEl) fillEl.style.width = `${pct}%`;
      if (pctEl) pctEl.textContent = `${pct}%`;

      if (!midpointFired && linear >= 0.45) {
        midpointFired = true;
        if (onMidpoint) {
          try { onMidpoint(); } catch (err) { console.error('[RoomTransition] midpoint error:', err); }
        }
      }

      const nextStepIdx = linear < 0.42 ? 0 : (linear < 0.82 ? 1 : 2);
      if (nextStepIdx !== lastStepIdx && stepEl) {
        lastStepIdx = nextStepIdx;
        stepEl.textContent = cfg.steps[nextStepIdx];
      }

      if (linear < 1) {
        rafId = requestAnimationFrame(tick);
      } else {
        screen.classList.add('is-leaving');
        screen.classList.remove('is-visible');
        hideTimer = setTimeout(() => {
          if (cancelled) return;
          screen.classList.add('hidden');
          screen.classList.remove('is-leaving');
          if (activeRoomTransitionController) {
            activeRoomTransitionController = null;
          }
          resolve();
        }, 280);
      }
    };

    rafId = requestAnimationFrame(tick);
  });
}
window.showRoomLoadingScreen = showRoomLoadingScreen;

function updateUserNames(name) {
  userDisplayNames.forEach(el => {
    el.textContent = name;
  });
  const initialChar = (name || 'L').trim().charAt(0).toUpperCase();
  const avatarUrl = window.currentAuthUser && window.currentAuthUser.avatarUrl;
  document.querySelectorAll('.dock-user-avatar').forEach(el => {
    if (avatarUrl) {
      el.textContent = '';
      const img = document.createElement('img');
      img.src = avatarUrl;
      img.alt = name || 'Avatar';
      img.referrerPolicy = 'no-referrer';
      img.style.cssText = 'width:100%;height:100%;object-fit:cover;border-radius:50%;display:block;';
      img.onerror = () => { el.textContent = initialChar; };
      el.appendChild(img);
    } else {
      el.textContent = initialChar;
    }
  });
  updateOnlineRoster();
}

function updateUserEmailAndRoster() {
  if (socket && socket.connected && window.currentAuthUser) {
    socket.emit('PLAYER_PROFILE_UPDATE', {
      email: window.currentAuthUser.email || '',
      avatarUrl: window.currentAuthUser.avatarUrl || ''
    });
  }
  updateOnlineRoster();
}

// Sidebar Online Roster Management & People Search
function setupPeopleSearch() {
  const searchInput = document.getElementById('peopleSearchInput');
  if (searchInput) {
    searchInput.addEventListener('input', () => {
      updateOnlineRoster();
    });
  }

  // Ctrl + F / Cmd + F Shortcut to focus search input
  window.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
      const office = document.getElementById('officeView');
      if (office && !office.classList.contains('hidden')) {
        const input = document.getElementById('peopleSearchInput');
        if (input) {
          e.preventDefault();
          input.focus();
          input.select();
        }
      }
    }
  });
}

const avatarColors = [
  { bg: '#dbeafe', text: '#1e40af', border: '#3b82f6' }, // Blue
  { bg: '#fce7f3', text: '#9d174d', border: '#ec4899' }, // Pink
  { bg: '#ede9fe', text: '#5b21b6', border: '#8b5cf6' }, // Purple
  { bg: '#dcfce7', text: '#166534', border: '#22c55e' }, // Green
  { bg: '#fef3c7', text: '#92400e', border: '#f59e0b' }, // Amber
  { bg: '#cffafe', text: '#155e75', border: '#06b6d4' }, // Cyan
  { bg: '#ffe4e6', text: '#9f1239', border: '#f43f5e' }  // Rose
];

function getColorForString(str) {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = str.charCodeAt(i) + ((hash << 5) - hash);
  }
  const idx = Math.abs(hash) % avatarColors.length;
  return avatarColors[idx];
}

function normalizeSearchText(str) {
  return String(str || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .trim();
}

function matchesPeopleQuery(name, email, query) {
  const normQuery = normalizeSearchText(query);
  if (!normQuery) return true;
  const rawLower = String(query || '').trim().toLowerCase();
  const nName = normalizeSearchText(name);
  const nEmail = normalizeSearchText(email);
  return (
    String(name || '').toLowerCase().includes(rawLower) ||
    String(email || '').toLowerCase().includes(rawLower) ||
    nName.includes(normQuery) ||
    nEmail.includes(normQuery)
  );
}

function renderRosterAvatarCircle(letter, avatarUrl, styleStr) {
  if (avatarUrl && /^https?:\/\//i.test(avatarUrl)) {
    return `<div class="user-avatar-circle" style="${styleStr}; overflow:hidden; padding:0;"><img src="${escapeHtml(avatarUrl)}" alt="${escapeHtml(letter)}" referrerpolicy="no-referrer" style="width:100%;height:100%;object-fit:cover;border-radius:50%;display:block;" /></div>`;
  }
  return `<div class="user-avatar-circle" style="${styleStr}">${escapeHtml(letter)}</div>`;
}

function updateOnlineRoster() {
  if (typeof window.updateChatSidebarUsers === 'function') {
    window.updateChatSidebarUsers();
  }
  const container = document.getElementById('onlineUsersList');
  const countLabel = document.getElementById('onlineCountLabel');
  const searchInput = document.getElementById('peopleSearchInput');
  if (!container) return;

  const query = (searchInput ? searchInput.value : '').trim();
  const localName = (userNameInput && userNameInput.value.trim()) || 'Bạn';
  const localEmail = (window.currentAuthUser && window.currentAuthUser.email) || '';
  const localAvatarUrl = (window.currentAuthUser && window.currentAuthUser.avatarUrl) || '';
  const currentRoom = window.mapEngineInstance ? window.mapEngineInstance.currentRoom : null;
  const localRoomName = currentRoom ? currentRoom.name : 'Active';

  // Get current remote players from mapEngine or cache
  let remotes = [];
  if (window.mapEngineInstance && window.mapEngineInstance.remotePlayers) {
    remotes = Array.from(window.mapEngineInstance.remotePlayers.values()).filter(rp => !rp.isNpc);
  } else {
    remotes = (onlineRemotePlayers || []).filter(rp => !rp.isNpc);
  }

  const localOffline = !!window.isLocalOffline;
  const activeRemoteCount = remotes.filter(p => !p.isOffline).length;
  const activeLocalCount = localOffline ? 0 : 1;
  const offlineCount = (localOffline ? 1 : 0) + remotes.filter(p => !!p.isOffline).length;
  const activeCount = activeLocalCount + activeRemoteCount;
  if (countLabel) {
    countLabel.textContent = offlineCount > 0
      ? `Online (${activeCount}) · Offline (${offlineCount})`
      : `Online (${activeCount})`;
  }

  // Clear list
  container.innerHTML = '';

  let matchesCount = 0;

  // 1. Render Local User if matches character name OR Gmail
  if (matchesPeopleQuery(localName, localEmail, query)) {
    matchesCount++;
    const localFirstChar = localName.charAt(0).toUpperCase();
    const localItem = document.createElement('div');
    localItem.className = `online-user-item local-user-item${localOffline ? ' is-offline-user' : ''}`;
    localItem.title = localEmail ? `${localName} (${localEmail})` : 'Vị trí của bạn (Bạn đang ở đây)';
    const emailTag = localEmail ? `<div class="user-meta-email" title="${escapeHtml(localEmail)}">${escapeHtml(localEmail)}</div>` : '';
    const statusLabel = localOffline ? 'Offline • Tạm ẩn' : escapeHtml(localRoomName);
    localItem.innerHTML = `
      <div class="user-avatar-badge ${localOffline ? '' : 'has-signal-pulse'}">
        ${renderRosterAvatarCircle(localFirstChar, localAvatarUrl, 'background: #a7f3d0; color: #065f46; border-color: #22c55e;')}
        <span class="online-dot${localOffline ? ' offline-dot' : ''}"></span>
        ${localOffline ? '' : '<span class="sidebar-avatar-wave"></span>'}
      </div>
      <div class="user-meta">
        <div class="user-meta-name">${escapeHtml(localName)}</div>
        <div class="user-meta-status">${statusLabel} <span style="color: #6366f1; font-weight: 600;">(Bạn)</span></div>
        ${emailTag}
      </div>
    `;
    localItem.addEventListener('click', () => {
      if (window.mapEngineInstance) {
        window.mapEngineInstance.camera.x = window.mapEngineInstance.player.x;
        window.mapEngineInstance.camera.y = window.mapEngineInstance.player.y;
        window.mapEngineInstance.clampCamera();
      }
    });
    container.appendChild(localItem);
  }

  // 2. Render Remote Users matching character name OR Gmail
  remotes.forEach(p => {
    const pName = p.name || 'Đồng nghiệp';
    const pEmail = p.email || '';
    if (!matchesPeopleQuery(pName, pEmail, query)) return;

    matchesCount++;
    const firstChar = pName.charAt(0).toUpperCase();
    const c = getColorForString(p.id || pName);
    const isRemoteOff = !!p.isOffline;
    const roomText = isRemoteOff
      ? 'Offline • Tạm ẩn'
      : (p.currentRoom ? (p.currentRoom.name || p.currentRoom) : 'Active');
    const emailTag = pEmail ? `<div class="user-meta-email" title="${escapeHtml(pEmail)}">${escapeHtml(pEmail)}</div>` : '';

    const item = document.createElement('div');
    item.className = `online-user-item remote-user-item${isRemoteOff ? ' is-offline-user' : ''}`;
    item.title = pEmail ? `${pName} (${pEmail})` : `Nhấn để tương tác với ${escapeHtml(pName)}`;
    item.innerHTML = `
      <div class="user-avatar-badge">
        ${renderRosterAvatarCircle(firstChar, p.avatarUrl, `background: ${c.bg}; color: ${c.text}; border-color: ${c.border};`)}
        <span class="online-dot${isRemoteOff ? ' offline-dot' : ''}"></span>
      </div>
      <div class="user-meta">
        <div class="user-meta-name-row">
          <span class="user-meta-name">${escapeHtml(pName)}</span>
          <span class="user-badge-new">New 🎉</span>
        </div>
        <div class="user-meta-status">${escapeHtml(roomText)}</div>
        ${emailTag}
      </div>
      <div class="user-actions-group">
        <button class="user-action-btn btn-wave" title="Vẫy tay chào ${escapeHtml(pName)}">
          <span class="wave-icon-mask"></span>
        </button>
        <button class="user-action-btn btn-locate" title="Go to ${escapeHtml(pName)}">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
            <circle cx="12" cy="12" r="9" stroke-dasharray="3 3"/>
            <path d="M9 12h6"/>
            <path d="m12 9 3 3-3 3"/>
          </svg>
        </button>
        <button class="user-action-btn btn-chat" title="Nhắn tin với ${escapeHtml(pName)}">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
            <path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z"/>
          </svg>
        </button>
      </div>
    `;

    // 1. Nút Vẫy tay (Wave)
    const btnWave = item.querySelector('.btn-wave');
    if (btnWave) {
      btnWave.addEventListener('click', (e) => {
        e.stopPropagation();
        btnWave.classList.add('waving-anim');
        setTimeout(() => btnWave.classList.remove('waving-anim'), 1000);
        triggerVideoCardWaveForPeer('__LOCAL__');
        showRoomBannerToast(`👋 Bạn đã vẫy tay chào ${pName}!`);
        if (socket && socket.connected) {
          socket.emit('USER_WAVE', {
            targetId: p.id,
            targetName: pName,
            senderName: localName
          });
          socket.emit('CHAT_SEND', {
            text: `👋 Vẫy tay chào @${pName}!`,
            scope: 'everyone',
            senderName: localName
          });
        }
      });
    }

    // 2. Nút Đi tới chỗ (Locate / Go to)
    const btnLocate = item.querySelector('.btn-locate');
    if (btnLocate) {
      btnLocate.addEventListener('click', (e) => {
        e.stopPropagation();
        const startGoto = () => {
          if (window.mapEngineInstance) {
            if (!window.mapEngineInstance.navigateToPlayer(p)) return;
            closeUserProfileCard(false);
            showRoomBannerToast(`📍 Đang đi tới chỗ ${pName}...`);
          }
        };

        const shouldConfirmLeave = window.mapEngineInstance && typeof window.mapEngineInstance.shouldConfirmLeaveBeforeMove === 'function'
          ? window.mapEngineInstance.shouldConfirmLeaveBeforeMove(p.x, p.y, p)
          : !!(window.activeProximityPeer && (window.activeProximityPeer.id !== p.id && window.activeProximityPeer.name !== pName));

        if (shouldConfirmLeave) {
          showLeaveConversationModal(() => {
            hideProximityVideoBar();
            startGoto();
          });
          return;
        }

        startGoto();
      });
    }

    // 3. Nút Nhắn tin (Direct Chat)
    const btnChat = item.querySelector('.btn-chat');
    if (btnChat) {
      btnChat.addEventListener('click', (e) => {
        e.stopPropagation();
        switchView('chat');
        const chatInput = document.getElementById('chatMessageInput');
        if (chatInput) {
          chatInput.focus();
          chatInput.value = `@${pName} `;
        }
        showRoomBannerToast(`💬 Mở cuộc trò chuyện với ${pName}`);
      });
    }

    // Click vào hàng hoặc tên người dùng để mở Floating User Profile Card
    item.addEventListener('click', () => {
      openUserProfileCard(p);
    });

    container.appendChild(item);
  });

  // 3. If no matches found
  if (matchesCount === 0) {
    const emptyRow = document.createElement('div');
    emptyRow.className = 'no-people-found';
    emptyRow.textContent = `Không tìm thấy "${query}"`;
    container.appendChild(emptyRow);
  }
}

// ========================================================
// FLOATING USER PROFILE CARD & DIRECT CHAT CONTROLLER
// ========================================================
let currentProfileTarget = null;
let lastProfileCardOpenedTime = 0;
const directChatHistory = new Map();

function getDmPeerKey(user) {
  if (!user) return 'unknown';
  return user.id || user.name || 'unknown';
}

function formatDmTime(ts) {
  const d = new Date(ts || Date.now());
  let hours = d.getHours();
  const minutes = String(d.getMinutes()).padStart(2, '0');
  const ampm = hours >= 12 ? 'PM' : 'AM';
  hours = hours % 12 || 12;
  return `${hours}:${minutes} ${ampm}`;
}

function renderProfileChatMessages() {
  const listEl = document.getElementById('profileChatMessages');
  if (!listEl || !currentProfileTarget) return;

  const key = getDmPeerKey(currentProfileTarget);
  const items = directChatHistory.get(key) || [];
  listEl.innerHTML = '';

  if (items.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'profile-chat-empty-hint';
    empty.textContent = `Bắt đầu nhắn tin với ${currentProfileTarget.name || 'đồng nghiệp'}...`;
    listEl.appendChild(empty);
    return;
  }

  const divider = document.createElement('div');
  divider.className = 'profile-chat-date-divider';
  divider.textContent = 'Today';
  listEl.appendChild(divider);

  items.forEach((item) => {
    const row = document.createElement('div');
    row.className = 'profile-chat-entry';

    const avatar = document.createElement('div');
    avatar.className = 'profile-chat-entry-avatar';
    const senderName = item.senderName || 'Bạn';
    avatar.textContent = senderName.charAt(0).toUpperCase();
    const col = getColorForString(item.senderId || senderName);
    avatar.style.background = col.bg;
    avatar.style.color = col.text;

    const body = document.createElement('div');
    body.className = 'profile-chat-entry-body';

    const meta = document.createElement('div');
    meta.className = 'profile-chat-entry-meta';

    const nameSpan = document.createElement('span');
    nameSpan.className = 'profile-chat-entry-sender';
    nameSpan.textContent = senderName;

    const timeSpan = document.createElement('span');
    timeSpan.className = 'profile-chat-entry-time';
    timeSpan.textContent = formatDmTime(item.timestamp);

    meta.appendChild(nameSpan);
    meta.appendChild(timeSpan);

    const textDiv = document.createElement('div');
    textDiv.className = 'profile-chat-entry-text';
    textDiv.textContent = item.text;

    body.appendChild(meta);
    body.appendChild(textDiv);
    row.appendChild(avatar);
    row.appendChild(body);
    listEl.appendChild(row);
  });

  listEl.scrollTop = listEl.scrollHeight;
}

function recordDirectActivity(peer, entry) {
  const key = getDmPeerKey(peer);
  if (!directChatHistory.has(key)) {
    directChatHistory.set(key, []);
  }
  directChatHistory.get(key).push(entry);
  if (currentProfileTarget && getDmPeerKey(currentProfileTarget) === key) {
    renderProfileChatMessages();
  }
  if (typeof activeChatThread !== 'undefined' && activeChatThread && activeChatThread.type === 'dm' && getDmPeerKey(activeChatThread.user || activeChatThread) === key) {
    renderActiveChatThread();
  }
}
window.recordDirectActivity = recordDirectActivity;

function setProfileChatExpanded(expanded) {
  const card = document.getElementById('userProfileCard');
  const thread = document.getElementById('profileChatThread');
  const toolbar = document.getElementById('profileMsgToolbar');
  const picker = document.getElementById('profileChatEmojiPicker');
  if (!card) return;

  card.classList.toggle('chat-expanded', !!expanded);
  if (thread) thread.classList.toggle('hidden', !expanded);
  if (toolbar) toolbar.classList.toggle('hidden', !expanded);
  if (!expanded && picker) picker.classList.add('hidden');

  if (expanded) {
    renderProfileChatMessages();
  }
  if (typeof window.syncLobbyMusicState === 'function') {
    window.syncLobbyMusicState();
  }
}

window.setProfileChatExpanded = setProfileChatExpanded;

function formatProfileLocalTime() {
  const d = new Date();
  let hours = d.getHours();
  const minutes = String(d.getMinutes()).padStart(2, '0');
  const ampm = hours >= 12 ? 'PM' : 'AM';
  hours = hours % 12;
  hours = hours ? hours : 12;
  return `${hours}:${minutes} ${ampm} local time`;
}

function openUserProfileCard(targetUser) {
  if (!targetUser) return;
  const bar = document.getElementById('proximityVideoBar');
  if (bar && bar.classList.contains('grid-mode')) return;
  currentProfileTarget = targetUser;

  const card = document.getElementById('userProfileCard');
  if (!card) return;

  const pName = targetUser.name || 'Người dùng';
  const firstChar = pName.charAt(0).toUpperCase();

  // Avatar element & color
  const avatarEl = document.getElementById('profileCardAvatar');
  if (avatarEl) {
    avatarEl.textContent = firstChar;
    const c = getColorForString(targetUser.id || pName);
    avatarEl.style.background = c.bg;
    avatarEl.style.color = c.text;
  }

  // Name
  const nameEl = document.getElementById('profileCardName');
  if (nameEl) {
    nameEl.textContent = pName;
  }

  // Local Time
  const timeEl = document.getElementById('profileCardLocalTime');
  if (timeEl) {
    timeEl.textContent = formatProfileLocalTime();
  }

  // Message input placeholder
  const msgInput = document.getElementById('profileCardMsgInput');
  const sendBtn = document.getElementById('profileCardSendBtn');
  if (msgInput) {
    msgInput.placeholder = `Message ${pName}`;
    msgInput.value = '';
  }
  if (sendBtn) {
    sendBtn.classList.remove('has-text');
  }

  // Show card (remove hidden class)
  if (window.activeProximityPeer) {
    card.classList.add('in-call');
    const bar = document.getElementById('proximityVideoBar');
    if (bar) bar.classList.add('with-profile');
  } else {
    card.classList.remove('in-call');
    const bar = document.getElementById('proximityVideoBar');
    if (bar) bar.classList.remove('with-profile');
  }
  card.classList.remove('hidden');
  lastProfileCardOpenedTime = Date.now();

  // Keep compact card state cleanly when opening profile card
  if (!card.classList.contains('chat-expanded') || getDmPeerKey(currentProfileTarget) !== getDmPeerKey(targetUser)) {
    setProfileChatExpanded(false);
  } else {
    renderProfileChatMessages();
  }

  // Highlight selected player on map with glowing effect
  if (window.mapEngineInstance && typeof window.mapEngineInstance.setSelectedPlayer === 'function') {
    window.mapEngineInstance.setSelectedPlayer(targetUser);
  }
}

function closeUserProfileCard(clearMapSelection = false) {
  const card = document.getElementById('userProfileCard');
  if (card) {
    card.classList.add('hidden');
    card.classList.remove('in-call');
    setProfileChatExpanded(false);
  }
  const bar = document.getElementById('proximityVideoBar');
  if (bar) {
    bar.classList.remove('with-profile');
  }
  currentProfileTarget = null;

  // Clear highlight on map only if explicitly requested
  if (clearMapSelection && window.mapEngineInstance && typeof window.mapEngineInstance.setSelectedPlayer === 'function') {
    window.mapEngineInstance.setSelectedPlayer(null);
  }
}

window.openUserProfileCard = openUserProfileCard;
window.closeUserProfileCard = closeUserProfileCard;

function setupUserProfileCard() {
  const card = document.getElementById('userProfileCard');
  const closeBtn = document.getElementById('profileCardCloseBtn');
  const waveBtn = document.getElementById('profileCardWaveBtn');
  const gotoBtn = document.getElementById('profileCardGotoBtn');
  const videoBtn = document.getElementById('profileCardVideoBtn');
  const chatBtn = document.getElementById('profileCardChatBtn');
  const moreBtn = document.getElementById('profileCardMoreBtn');
  const msgForm = document.getElementById('profileCardMsgForm');
  const msgInput = document.getElementById('profileCardMsgInput');
  const sendBtn = document.getElementById('profileCardSendBtn');

  // 1. Close button
  if (closeBtn) {
    closeBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      closeUserProfileCard(true);
    });
  }

  // Re-open profile card when clicking remote video card in call
  const remoteCard = document.getElementById('remoteCallCard');
  if (remoteCard) {
    remoteCard.addEventListener('click', (e) => {
      e.stopPropagation();
      if (window.activeProximityPeer) {
        openUserProfileCard(window.activeProximityPeer);
      }
    });
  }

  // 2. Wave button (Blue Square with White Waving Hand)
  if (waveBtn) {
    waveBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (!currentProfileTarget) return;
      waveBtn.classList.add('waving-anim');
      setTimeout(() => waveBtn.classList.remove('waving-anim'), 1000);
      triggerVideoCardWaveForPeer('__LOCAL__');
      const targetName = currentProfileTarget.name || 'Đồng nghiệp';
      const localName = (userNameInput && userNameInput.value.trim()) || 'Bạn';
      showRoomBannerToast(`👋 Bạn đã vẫy tay chào ${targetName}!`);
      recordDirectActivity(currentProfileTarget, {
        senderId: (socket && socket.id) || 'local',
        senderName: localName,
        text: `You waved at ${targetName}`,
        timestamp: Date.now(),
        isWave: true
      });
      if (socket && socket.connected) {
        socket.emit('USER_WAVE', {
          targetId: currentProfileTarget.id,
          targetName: targetName,
          senderName: localName
        });
        socket.emit('CHAT_SEND', {
          text: `👋 Vẫy tay chào @${targetName}!`,
          scope: 'everyone',
          senderName: localName
        });
      }
    });
  }

  // 3. Go to button (Blue Pill Button)
  if (gotoBtn) {
    gotoBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (!currentProfileTarget) return;
      const targetName = currentProfileTarget.name || 'Đồng nghiệp';
      if (!isPeerAllowedInCall(currentProfileTarget)) {
        showRoomBannerToast(`🔒 Cuộc trò chuyện của ${targetName} đang được khóa riêng tư.`);
        return;
      }
      if (window.mapEngineInstance) {
        if (!window.mapEngineInstance.navigateToPlayer(currentProfileTarget)) return;
        closeUserProfileCard();
        showRoomBannerToast(`📍 Đang đi tới chỗ ${targetName}...`);
      }
    });
  }

  // 4. Video button
  if (videoBtn) {
    videoBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (!currentProfileTarget) return;
      const targetName = currentProfileTarget.name || 'Đồng nghiệp';
      if (!isPeerAllowedInCall(currentProfileTarget)) {
        showRoomBannerToast(`🔒 Cuộc trò chuyện của ${targetName} đang được khóa riêng tư.`);
        return;
      }
      if (window.mapEngineInstance) {
        if (!window.mapEngineInstance.navigateToPlayer(currentProfileTarget)) return;
        closeUserProfileCard();
        showRoomBannerToast(`📹 Bắt đầu cuộc gọi video với ${targetName}...`);
      }
    });
  }

  // 5. Chat button next to video camera -> Open Full Chat View focused on DM with that user
  const backBtn = document.getElementById('profileChatBackBtn');
  const attachBtn = document.getElementById('profileChatAttachBtn');
  const fileInput = document.getElementById('profileChatFileInput');
  const mentionBtn = document.getElementById('profileChatMentionBtn');
  const emojiBtn = document.getElementById('profileChatEmojiBtn');
  const emojiPicker = document.getElementById('profileChatEmojiPicker');

  if (chatBtn) {
    chatBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const targetUser = currentProfileTarget || window.activeProximityPeer;
      if (targetUser && typeof window.openFullChatWithTarget === 'function') {
        window.openFullChatWithTarget(targetUser);
      } else {
        switchView('chat');
      }
    });
  }

  if (backBtn) {
    backBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      setProfileChatExpanded(false);
    });
  }

  if (attachBtn && fileInput) {
    attachBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      fileInput.click();
    });
    fileInput.addEventListener('change', () => {
      if (fileInput.files && fileInput.files[0] && msgInput) {
        const fname = fileInput.files[0].name;
        msgInput.value = (msgInput.value ? msgInput.value + ' ' : '') + `📎 ${fname}`;
        msgInput.dispatchEvent(new Event('input'));
        msgInput.focus();
        fileInput.value = '';
      }
    });
  }

  if (mentionBtn && msgInput) {
    mentionBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const targetName = (currentProfileTarget && currentProfileTarget.name) || '';
      if (targetName) {
        msgInput.value = (msgInput.value ? msgInput.value + ' ' : '') + `@${targetName} `;
        msgInput.dispatchEvent(new Event('input'));
      }
      msgInput.focus();
    });
  }

  if (emojiBtn && emojiPicker) {
    emojiBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      emojiPicker.classList.toggle('hidden');
    });
    emojiPicker.querySelectorAll('.profile-emoji-opt').forEach((opt) => {
      opt.addEventListener('click', (e) => {
        e.stopPropagation();
        if (msgInput) {
          msgInput.value += opt.textContent;
          msgInput.dispatchEvent(new Event('input'));
          msgInput.focus();
        }
        emojiPicker.classList.add('hidden');
      });
    });
  }

  // 6. More button (...)
  if (moreBtn) {
    moreBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (!currentProfileTarget) return;
      const targetName = currentProfileTarget.name || 'Đồng nghiệp';
      showRoomBannerToast(`⚡ Tùy chọn tương tác với ${targetName}`);
    });
  }

  // 7. Input focus -> expand DM chat drawer, typing -> update send button
  if (msgInput) {
    msgInput.addEventListener('focus', () => {
      setProfileChatExpanded(true);
    });
    msgInput.addEventListener('click', (e) => {
      e.stopPropagation();
      setProfileChatExpanded(true);
    });
    msgInput.addEventListener('input', () => {
      if (sendBtn) {
        if (msgInput.value.trim().length > 0) {
          sendBtn.classList.add('has-text');
        } else {
          sendBtn.classList.remove('has-text');
        }
      }
    });
  }

  // 8. Quick message / DM form submit
  if (msgForm) {
    msgForm.addEventListener('submit', (e) => {
      e.preventDefault();
      if (!currentProfileTarget || !msgInput) return;
      const text = msgInput.value.trim();
      if (!text) return;

      const targetName = currentProfileTarget.name || 'Đồng nghiệp';
      const localName = (userNameInput && userNameInput.value.trim()) || 'Bạn';

      recordDirectActivity(currentProfileTarget, {
        senderId: (socket && socket.id) || 'local',
        senderName: localName,
        text,
        timestamp: Date.now()
      });

      if (socket && socket.connected && currentProfileTarget.id) {
        socket.emit('DIRECT_DM_SEND', {
          targetId: currentProfileTarget.id,
          targetName,
          senderName: localName,
          text
        });
      }
      msgInput.value = '';
      if (sendBtn) sendBtn.classList.remove('has-text');
    });
  }

  // 9. Close when clicking outside of the profile card
  document.addEventListener('click', (e) => {
    if (!card || card.classList.contains('hidden')) return;
    // Don't close if card was just opened in this event loop turn (within 150ms)
    if (Date.now() - lastProfileCardOpenedTime < 150) return;
    if (card.contains(e.target)) return;
    if (e.target.closest('.online-user-item')) return;
    closeUserProfileCard(true);
  });
}

// ========================================================
// Leave Conversation Modal Logic (Gather Town Style)
// ========================================================
let pendingLeaveCallback = null;

function showLeaveConversationModal(onConfirmCallback) {
  if (localStorage.getItem('dontShowLeaveConversationAgain') === 'true') {
    if (typeof onConfirmCallback === 'function') {
      onConfirmCallback();
    }
    return;
  }

  pendingLeaveCallback = onConfirmCallback;
  const modal = document.getElementById('leaveConversationModal');
  const checkbox = document.getElementById('leaveModalDontShowAgain');
  if (checkbox) checkbox.checked = false;
  if (modal) {
    modal.classList.remove('hidden');
  }
}

function closeLeaveConversationModal() {
  const modal = document.getElementById('leaveConversationModal');
  if (modal) {
    modal.classList.add('hidden');
  }
  pendingLeaveCallback = null;
}

function confirmLeaveConversation() {
  const checkbox = document.getElementById('leaveModalDontShowAgain');
  if (checkbox && checkbox.checked) {
    localStorage.setItem('dontShowLeaveConversationAgain', 'true');
  }
  const cb = pendingLeaveCallback;
  closeLeaveConversationModal();
  if (typeof cb === 'function') {
    cb();
  }
}

function setupLeaveConversationModal() {
  const modal = document.getElementById('leaveConversationModal');
  const closeBtn = document.getElementById('leaveModalCloseBtn');
  const cancelBtn = document.getElementById('leaveModalCancelBtn');
  const confirmBtn = document.getElementById('leaveModalConfirmBtn');

  if (closeBtn) closeBtn.addEventListener('click', closeLeaveConversationModal);
  if (cancelBtn) cancelBtn.addEventListener('click', closeLeaveConversationModal);
  if (confirmBtn) confirmBtn.addEventListener('click', confirmLeaveConversation);

  if (modal) {
    modal.addEventListener('click', (e) => {
      if (e.target === modal) {
        closeLeaveConversationModal();
      }
    });
  }

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && modal && !modal.classList.contains('hidden')) {
      e.stopPropagation();
      closeLeaveConversationModal();
    }
  });
}

window.showLeaveConversationModal = showLeaveConversationModal;
window.closeLeaveConversationModal = closeLeaveConversationModal;
window.confirmLeaveConversation = confirmLeaveConversation;

function setupMediaControls() {
  // Prejoin controls
  toggleMicBtn.addEventListener('click', toggleMicrophone);
  toggleCamBtn.addEventListener('click', toggleCamera);

  // Office & Chat controls
  document.querySelectorAll('.media-toggle-mic').forEach(btn => {
    btn.addEventListener('click', toggleMicrophone);
  });
  document.querySelectorAll('.media-toggle-cam').forEach(btn => {
    btn.addEventListener('click', toggleCamera);
  });

  // Chevrons dropdowns
  micMenuBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    openDeviceMenu('mic');
  });

  camMenuBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    openDeviceMenu('cam');
  });

  document.addEventListener('click', (e) => {
    if (activeDropdown && !deviceDropdown.contains(e.target)) {
      closeDeviceMenu();
    }
  });
}

function clearPrejoinNameInput() {
  if (userNameInput) {
    userNameInput.value = '';
    userNameInput.classList.remove('input-error');
    if (typeof userNameInput.setCustomValidity === 'function') {
      userNameInput.setCustomValidity('');
    }
  }
  const errEl = document.getElementById('userNameError');
  if (errEl) errEl.classList.add('hidden');
}

function loadSavedSettings() {
  try {
    localStorage.removeItem('gather_user_name');
  } catch (e) {
    console.warn('localStorage not accessible:', e);
  }
  clearPrejoinNameInput();

  if (userNameInput && !userNameInput.dataset.boundNameValidation) {
    userNameInput.dataset.boundNameValidation = '1';
    userNameInput.addEventListener('input', () => {
      userNameInput.classList.remove('input-error');
      if (typeof userNameInput.setCustomValidity === 'function') {
        userNameInput.setCustomValidity('');
      }
      const errEl = document.getElementById('userNameError');
      if (errEl) errEl.classList.add('hidden');
    });
  }
}

window.currentAuthUser = null;
window.googleAuthConfig = { oauthEnabled: false, gsiEnabled: false, clientId: '', jsOrigin: '', redirectUri: '' };

function applyAuthUser(user) {
  window.currentAuthUser = user || null;
  const loggedOutBox = document.getElementById('authLoggedOutBox');
  const loggedInBox = document.getElementById('authLoggedInBox');
  const avatarInitial = document.getElementById('headerAvatarInitial');
  const avatarImg = document.getElementById('headerAvatarImg');
  const menuAvatarInitial = document.getElementById('menuAvatarInitial');
  const menuAvatarImg = document.getElementById('menuAvatarImg');
  const userEmailEl = document.getElementById('headerUserEmail');
  const verifiedBadge = document.getElementById('headerVerifiedBadge');
  const menuUserName = document.getElementById('menuUserName');
  const menuUserEmail = document.getElementById('menuUserEmail');
  const providerBadge = document.getElementById('headerProviderBadge');
  const accountMenu = document.getElementById('authAccountMenu');

  if (!user) {
    if (loggedOutBox) loggedOutBox.classList.remove('hidden');
    if (loggedInBox) loggedInBox.classList.add('hidden');
    if (accountMenu) accountMenu.classList.add('hidden');
    [avatarImg, menuAvatarImg].forEach((img) => {
      if (img) {
        img.src = '';
        img.classList.add('hidden');
      }
    });
    if (verifiedBadge) verifiedBadge.classList.add('hidden');
    if (typeof window.onLandingAuthChanged === 'function') {
      window.onLandingAuthChanged(null);
    }
    return;
  }

  if (loggedOutBox) loggedOutBox.classList.add('hidden');
  if (loggedInBox) loggedInBox.classList.remove('hidden');

  const displayName = (user.name || user.email || 'Google User').trim();
  const initialChar = displayName.charAt(0).toUpperCase() || 'G';
  if (avatarInitial) avatarInitial.textContent = initialChar;
  if (menuAvatarInitial) menuAvatarInitial.textContent = initialChar;

  [avatarImg, menuAvatarImg].forEach((img) => {
    if (!img) return;
    if (user.avatarUrl) {
      img.src = user.avatarUrl;
      img.classList.remove('hidden');
    } else {
      img.src = '';
      img.classList.add('hidden');
    }
  });

  if (userEmailEl) {
    userEmailEl.textContent = user.email || displayName;
  }
  if (verifiedBadge) {
    verifiedBadge.classList.toggle('hidden', !user.emailVerified);
  }
  if (menuUserName) menuUserName.textContent = displayName;
  if (menuUserEmail) menuUserEmail.textContent = user.email || '';

  if (providerBadge) {
    if (user.emailVerified && !user.isDemo) {
      providerBadge.textContent = 'Google Đã xác thực';
      providerBadge.classList.remove('demo');
    } else {
      providerBadge.textContent = user.isDemo ? 'Tài khoản thử nghiệm' : 'Tài khoản Google';
      providerBadge.classList.toggle('demo', !!user.isDemo);
    }
  }

  if (typeof updateUserEmailAndRoster === 'function') {
    updateUserEmailAndRoster();
  }
  if (typeof window.onLandingAuthChanged === 'function') {
    window.onLandingAuthChanged(user);
  }
}

window.applyAuthUser = applyAuthUser;

function loadGoogleIdentityScript(clientId, onCredential) {
  if (!clientId || window.__gsiScriptLoaded) return;
  window.__gsiScriptLoaded = true;
  const s = document.createElement('script');
  s.src = 'https://accounts.google.com/gsi/client';
  s.async = true;
  s.defer = true;
  s.onload = () => {
    if (!window.google || !window.google.accounts || !window.google.accounts.id) return;
    window.google.accounts.id.initialize({
      client_id: clientId,
      callback: onCredential,
      auto_select: false,
      ux_mode: 'popup'
    });
    if (!window.currentAuthUser) {
      window.google.accounts.id.prompt();
    }
  };
  document.head.appendChild(s);
}

function setupAuthUI() {
  const btnGoogle = document.getElementById('btnLoginGoogle');
  const btnMenuToggle = document.getElementById('btnAccountMenuToggle');
  const accountMenu = document.getElementById('authAccountMenu');
  const btnSwitchAccount = document.getElementById('btnSwitchGoogleAccount');
  const btnLogout = document.getElementById('btnAuthLogout');
  const modal = document.getElementById('oauthLoginModal');
  const overlay = document.getElementById('oauthModalOverlay');
  const closeBtn = document.getElementById('oauthCloseBtn');
  const form = document.getElementById('oauthLoginForm');
  const nameInput = document.getElementById('oauthNameInput');
  const emailInput = document.getElementById('oauthEmailInput');
  const errorBox = document.getElementById('oauthFormError');
  const originHint = document.getElementById('oauthOriginHint');
  const redirectHint = document.getElementById('oauthRedirectHint');

  const closeMenu = () => {
    if (accountMenu) accountMenu.classList.add('hidden');
    if (btnMenuToggle) btnMenuToggle.setAttribute('aria-expanded', 'false');
  };

  const openModal = () => {
    if (!modal) return;
    closeMenu();
    if (originHint) originHint.textContent = window.googleAuthConfig.jsOrigin || window.location.origin;
    if (redirectHint) redirectHint.textContent = window.googleAuthConfig.redirectUri || `${window.location.origin}/auth/google/callback`;
    if (nameInput) nameInput.value = '';
    if (emailInput) emailInput.value = '';
    if (errorBox) errorBox.classList.add('hidden');
    modal.classList.remove('hidden');
    setTimeout(() => { if (nameInput) nameInput.focus(); }, 20);
  };

  const closeModal = () => {
    if (modal) modal.classList.add('hidden');
  };

  const handleGsiCredential = async (response) => {
    if (!response || !response.credential) return;
    try {
      const res = await fetch('/api/auth/google-token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ credential: response.credential })
      });
      const data = await res.json();
      if (res.ok && data.authenticated && data.user) {
        applyAuthUser(data.user);
        showRoomBannerToast(`✅ Đã đăng nhập Google: ${data.user.name}`);
      } else if (data && data.error) {
        showRoomBannerToast(`⚠️ ${data.error}`);
      }
    } catch {
      showRoomBannerToast('⚠️ Không thể xác thực tài khoản Google.');
    }
  };

  const startGoogleLogin = () => {
    closeMenu();
    const cfg = window.googleAuthConfig || {};
    if (cfg.oauthEnabled) {
      const w = 500;
      const h = 640;
      const left = Math.round(window.screenX + (window.outerWidth - w) / 2);
      const top = Math.round(window.screenY + (window.outerHeight - h) / 2);
      const popup = window.open(
        '/auth/google?mode=popup',
        'GatherGoogleAuth',
        `width=${w},height=${h},left=${left},top=${top},menubar=no,toolbar=no,status=no`
      );
      if (!popup || popup.closed) {
        window.location.href = '/auth/google';
      }
      return;
    }
    if (cfg.gsiEnabled && cfg.clientId && window.google?.accounts?.id) {
      window.google.accounts.id.prompt();
      return;
    }
    openModal();
  };

  window.startGoogleLogin = startGoogleLogin;

  window.addEventListener('message', (event) => {
    if (event.origin !== window.location.origin) return;
    const msg = event.data;
    if (!msg || typeof msg !== 'object') return;
    if (msg.type === 'gather-google-auth-success' && msg.user) {
      applyAuthUser(msg.user);
      closeModal();
      showRoomBannerToast(`✅ Đã đăng nhập Google: ${msg.user.name}`);
    } else if (msg.type === 'gather-google-auth-error') {
      showRoomBannerToast(`⚠️ ${msg.error || 'Đăng nhập Google thất bại.'}`);
    }
  });

  if (btnGoogle) btnGoogle.addEventListener('click', startGoogleLogin);
  if (btnSwitchAccount) btnSwitchAccount.addEventListener('click', startGoogleLogin);
  if (btnMenuToggle && accountMenu) {
    btnMenuToggle.addEventListener('click', (e) => {
      e.stopPropagation();
      const willOpen = accountMenu.classList.contains('hidden');
      accountMenu.classList.toggle('hidden', !willOpen);
      btnMenuToggle.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
    });
    document.addEventListener('click', (e) => {
      if (!accountMenu.classList.contains('hidden') && !e.target.closest('#authLoggedInBox')) {
        closeMenu();
      }
    });
  }
  if (closeBtn) closeBtn.addEventListener('click', closeModal);
  if (overlay) overlay.addEventListener('click', closeModal);

  if (form) {
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const nameVal = nameInput ? nameInput.value.trim() : '';
      const contactVal = emailInput ? emailInput.value.trim() : '';
      if (!nameVal) {
        if (errorBox) {
          errorBox.textContent = 'Vui lòng nhập họ tên hiển thị.';
          errorBox.classList.remove('hidden');
        }
        return;
      }
      try {
        const res = await fetch('/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ provider: 'google', name: nameVal, email: contactVal })
        });
        const data = await res.json();
        if (!res.ok || !data.authenticated) {
          if (errorBox) {
            errorBox.textContent = data.error || 'Không thể tạo tài khoản thử nghiệm.';
            errorBox.classList.remove('hidden');
          }
          return;
        }
        applyAuthUser(data.user);
        closeModal();
        showRoomBannerToast(`✅ Đã đăng nhập tài khoản: ${data.user.name}`);
      } catch {
        if (errorBox) {
          errorBox.textContent = 'Lỗi kết nối máy chủ.';
          errorBox.classList.remove('hidden');
        }
      }
    });
  }

  if (btnLogout) {
    btnLogout.addEventListener('click', async () => {
      closeMenu();
      try {
        await fetch('/api/auth/logout', { method: 'POST' });
      } catch {}
      if (window.google?.accounts?.id) {
        try { window.google.accounts.id.disableAutoSelect(); } catch {}
      }
      applyAuthUser(null);
      showRoomBannerToast('👋 Đã đăng xuất tài khoản Google.');
    });
  }

  fetch('/api/auth/me')
    .then(r => r.json())
    .then(data => {
      if (data && data.google) {
        window.googleAuthConfig = data.google;
        if (data.google.gsiEnabled && data.google.clientId) {
          loadGoogleIdentityScript(data.google.clientId, handleGsiCredential);
        }
      }
      applyAuthUser(data && data.authenticated ? data.user : null);
      const urlParams = new URLSearchParams(window.location.search);
      if (urlParams.get('auth_prompt') === 'google') {
        window.history.replaceState({}, '', window.location.pathname);
        openModal();
      } else if (urlParams.get('auth_error')) {
        window.history.replaceState({}, '', window.location.pathname);
        showRoomBannerToast('⚠️ Không thể xác thực Google, vui lòng thử lại.');
      }
    })
    .catch(() => {
      applyAuthUser(null);
    });
}

window.addEventListener('pageshow', (event) => {
  const prejoin = document.getElementById('prejoinView');
  if (event && event.persisted && prejoin && !prejoin.classList.contains('hidden')) {
    if (!(window.currentAuthUser && window.currentAuthUser.name)) {
      clearPrejoinNameInput();
    }
  }
});

// Camera & Microphone Controls with real getUserMedia & enumerateDevices
let selectedMicDeviceId = '';
let selectedCamDeviceId = '';

async function toggleCamera() {
  if (isCameraOn) {
    stopCameraStream();
    isCameraOn = false;
    updateCameraUI(false);
  } else {
    try {
      const videoConstraint = selectedCamDeviceId
        ? { deviceId: { exact: selectedCamDeviceId }, width: { ideal: 1280 }, height: { ideal: 720 } }
        : { width: { ideal: 1280 }, height: { ideal: 720 } };
      const audioConstraint = isMicOn
        ? (selectedMicDeviceId ? { deviceId: { exact: selectedMicDeviceId } } : true)
        : false;
      const stream = await navigator.mediaDevices.getUserMedia({
        video: videoConstraint,
        audio: audioConstraint
      });
      mediaStream = stream;
      webcamVideo.srcObject = stream;
      webcamVideo.play().catch(e => console.warn(e));
      const officeVideo = document.getElementById('officeWebcamStream');
      if (officeVideo) {
        officeVideo.srcObject = stream;
        officeVideo.play().catch(e => console.warn(e));
      }
      isCameraOn = true;
      updateCameraUI(true);
    } catch (err) {
      console.warn('Camera access denied or unavailable:', err);
      stopCameraStream();
      isCameraOn = false;
      updateCameraUI(false);
      if (typeof showRoomBannerToast === 'function') {
        showRoomBannerToast('📷 Không mở được camera (chưa cấp quyền hoặc camera đang được tab/ứng dụng khác sử dụng).');
      }
      return;
    }
  }

  // Update WebRTC Manager local stream & notify peers in real time
  if (window.webrtcManager) {
    window.webrtcManager.setLocalStream(isCameraOn ? mediaStream : null);
  }
  if (socket && socket.connected) {
    socket.emit('CAMERA_STATE', { isCameraOn: !!isCameraOn });
  }
  if (isCameraOn && typeof window.syncSpaceCameraPeerConnections === 'function') {
    window.syncSpaceCameraPeerConnections();
  }
  if (typeof renderGroupCallVideoCards === 'function') {
    renderGroupCallVideoCards();
  }
  if (typeof window.syncWhiteboardParticipantsUI === 'function') {
    window.syncWhiteboardParticipantsUI();
  }
  const meetingLocalVideo = document.getElementById('meetingLocalVideo');
  const localPlaceholder = document.getElementById('localTilePlaceholder');
  if (meetingLocalVideo && mediaStream && isCameraOn) {
    meetingLocalVideo.srcObject = mediaStream;
    meetingLocalVideo.play().catch(e => console.warn(e));
    if (localPlaceholder) localPlaceholder.style.display = 'none';
  } else if (localPlaceholder) {
    localPlaceholder.style.display = 'flex';
  }
  // Update Proximity Video local card
  const localCallVideo = document.getElementById('localCallVideo');
  const localCallPlaceholder = document.getElementById('localCallPlaceholder');
  if (localCallVideo && localCallPlaceholder) {
    if (isCameraOn && mediaStream) {
      localCallVideo.srcObject = mediaStream;
      localCallVideo.play().catch(e => console.warn(e));
      localCallVideo.classList.add('active');
      localCallPlaceholder.style.display = 'none';
    } else {
      localCallVideo.srcObject = null;
      localCallVideo.classList.remove('active');
      localCallPlaceholder.style.display = 'flex';
    }
  }
}

function stopCameraStream() {
  if (mediaStream) {
    mediaStream.getTracks().forEach(track => track.stop());
    mediaStream = null;
  }
  if (window.webrtcManager) {
    window.webrtcManager.setLocalStream(null);
  }
  if (socket && socket.connected) {
    socket.emit('CAMERA_STATE', { isCameraOn: false });
  }
  const localCallVideo = document.getElementById('localCallVideo');
  const localCallPlaceholder = document.getElementById('localCallPlaceholder');
  if (localCallVideo) {
    localCallVideo.srcObject = null;
    localCallVideo.classList.remove('active');
  }
  if (localCallPlaceholder) {
    localCallPlaceholder.style.display = 'flex';
  }
  webcamVideo.srcObject = null;
  const officeVideo = document.getElementById('officeWebcamStream');
  if (officeVideo) {
    officeVideo.srcObject = null;
  }
}

function updateCameraUI(enabled) {
  const mutedIcons = document.querySelectorAll('.icon-cam-muted, #camIconMuted');
  const activeIcons = document.querySelectorAll('.icon-cam-active, #camIconActive');

  if (enabled) {
    mutedIcons.forEach(i => i.classList.add('hidden'));
    activeIcons.forEach(i => i.classList.remove('hidden'));
    webcamVideo.classList.remove('hidden');
    cameraOffState.classList.add('hidden');
  } else {
    mutedIcons.forEach(i => i.classList.remove('hidden'));
    activeIcons.forEach(i => i.classList.add('hidden'));
    webcamVideo.classList.add('hidden');
    cameraOffState.classList.remove('hidden');
  }

  // Update pills active styling
  document.querySelectorAll('.dock-media-pill').forEach(pill => {
    if (pill.querySelector('.media-toggle-cam')) {
      if (enabled) pill.classList.add('active');
      else pill.classList.remove('active');
    }
  });
  const camPill = document.getElementById('camPill');
  if (camPill) {
    if (enabled) camPill.classList.add('active');
    else camPill.classList.remove('active');
  }

  // Notify MapEngine
  if (window.mapEngineInstance && typeof window.mapEngineInstance.setCameraActive === 'function') {
    window.mapEngineInstance.setCameraActive(enabled, mediaStream);
  }
}

// Microphone Toggle with real audio track control
async function toggleMicrophone() {
  isMicOn = !isMicOn;
  updateMicrophoneUI(isMicOn);

  if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') return;
  try {
    if (isMicOn) {
      if (mediaStream && mediaStream.getAudioTracks().length > 0) {
        mediaStream.getAudioTracks().forEach(t => { t.enabled = true; });
      } else {
        const audioConstraint = selectedMicDeviceId ? { deviceId: { exact: selectedMicDeviceId } } : true;
        const audioStream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraint });
        const newAudioTrack = audioStream.getAudioTracks()[0];
        if (newAudioTrack) {
          if (!mediaStream) mediaStream = new MediaStream();
          mediaStream.addTrack(newAudioTrack);
          if (window.webrtcManager && typeof window.webrtcManager.replaceAudioTrackForPeers === 'function') {
            window.webrtcManager.replaceAudioTrackForPeers(newAudioTrack, mediaStream);
          }
        }
      }
    } else if (mediaStream) {
      mediaStream.getAudioTracks().forEach(t => { t.enabled = false; });
    }
  } catch (err) {
    console.warn('Microphone access denied or unavailable:', err);
  }
}

function updateMicrophoneUI(enabled) {
  const mutedIcons = document.querySelectorAll('.icon-mic-muted, #micIconMuted');
  const activeIcons = document.querySelectorAll('.icon-mic-active, #micIconActive');

  if (enabled) {
    mutedIcons.forEach(i => i.classList.add('hidden'));
    activeIcons.forEach(i => i.classList.remove('hidden'));
  } else {
    mutedIcons.forEach(i => i.classList.remove('hidden'));
    activeIcons.forEach(i => i.classList.add('hidden'));
  }

  // Update pills active styling
  document.querySelectorAll('.dock-media-pill').forEach(pill => {
    if (pill.querySelector('.media-toggle-mic')) {
      if (enabled) pill.classList.add('active');
      else pill.classList.remove('active');
    }
  });
  const micPill = document.getElementById('micPill');
  if (micPill) {
    if (enabled) micPill.classList.add('active');
    else micPill.classList.remove('active');
  }
}

async function switchMediaDevice(type, deviceId) {
  if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') return;
  if (type === 'mic') {
    selectedMicDeviceId = deviceId || '';
    if (!isMicOn) return;
    try {
      const aStream = await navigator.mediaDevices.getUserMedia({
        audio: selectedMicDeviceId ? { deviceId: { exact: selectedMicDeviceId } } : true
      });
      const nextTrack = aStream.getAudioTracks()[0];
      if (!nextTrack) return;
      if (mediaStream) {
        mediaStream.getAudioTracks().forEach(t => {
          mediaStream.removeTrack(t);
          t.stop();
        });
        mediaStream.addTrack(nextTrack);
      } else {
        mediaStream = aStream;
      }
      if (window.webrtcManager && typeof window.webrtcManager.replaceAudioTrackForPeers === 'function') {
        await window.webrtcManager.replaceAudioTrackForPeers(nextTrack, mediaStream);
      }
    } catch (err) {
      console.warn('[Media] Failed to switch microphone:', err);
    }
  } else {
    selectedCamDeviceId = deviceId || '';
    if (!isCameraOn) return;
    try {
      const vStream = await navigator.mediaDevices.getUserMedia({
        video: selectedCamDeviceId
          ? { deviceId: { exact: selectedCamDeviceId }, width: { ideal: 1280 }, height: { ideal: 720 } }
          : { width: { ideal: 1280 }, height: { ideal: 720 } }
      });
      const nextTrack = vStream.getVideoTracks()[0];
      if (!nextTrack) return;
      if (mediaStream) {
        mediaStream.getVideoTracks().forEach(t => {
          mediaStream.removeTrack(t);
          t.stop();
        });
        mediaStream.addTrack(nextTrack);
      } else {
        mediaStream = vStream;
      }
      if (webcamVideo) {
        webcamVideo.srcObject = mediaStream;
        webcamVideo.play().catch(() => {});
      }
      const officeVideo = document.getElementById('officeWebcamStream');
      if (officeVideo) {
        officeVideo.srcObject = mediaStream;
        officeVideo.play().catch(() => {});
      }
      const localCallVideo = document.getElementById('localCallVideo');
      if (localCallVideo && isCameraOn) {
        localCallVideo.srcObject = mediaStream;
        localCallVideo.play().catch(() => {});
      }
      if (window.webrtcManager && typeof window.webrtcManager.replaceVideoTrackForPeers === 'function') {
        await window.webrtcManager.replaceVideoTrackForPeers(nextTrack, mediaStream);
      }
    } catch (err) {
      console.warn('[Media] Failed to switch camera:', err);
    }
  }
}

// Real Device Selection Popup backed by navigator.mediaDevices.enumerateDevices()
async function openDeviceMenu(type) {
  if (activeDropdown === type) {
    closeDeviceMenu();
    return;
  }
  activeDropdown = type;
  if (!deviceDropdown || !deviceList || !dropdownTitle) return;
  deviceDropdown.classList.remove('hidden');
  dropdownTitle.textContent = type === 'mic' ? 'Chọn Microphone' : 'Chọn Camera';
  deviceList.textContent = '';

  const loadingEl = document.createElement('div');
  loadingEl.className = 'dropdown-item';
  loadingEl.textContent = 'Đang dò thiết bị...';
  deviceList.appendChild(loadingEl);

  let devices = [];
  if (navigator.mediaDevices && typeof navigator.mediaDevices.enumerateDevices === 'function') {
    try {
      const all = await navigator.mediaDevices.enumerateDevices();
      const targetKind = type === 'mic' ? 'audioinput' : 'videoinput';
      devices = all.filter((d) => d.kind === targetKind);
    } catch (err) {
      console.warn('[Media] enumerateDevices failed:', err);
    }
  }

  if (activeDropdown !== type) return;
  deviceList.textContent = '';

  if (devices.length === 0) {
    const emptyEl = document.createElement('div');
    emptyEl.className = 'dropdown-item selected';
    emptyEl.textContent = type === 'mic' ? 'Thiết bị Microphone mặc định' : 'Thiết bị Camera mặc định';
    deviceList.appendChild(emptyEl);
    return;
  }

  const currentSelected = type === 'mic' ? selectedMicDeviceId : selectedCamDeviceId;
  devices.forEach((dev, idx) => {
    const isSelected = currentSelected ? dev.deviceId === currentSelected : idx === 0;
    const item = document.createElement('button');
    item.type = 'button';
    item.className = `dropdown-item${isSelected ? ' selected' : ''}`;
    const fallbackLabel = type === 'mic' ? `Microphone ${idx + 1}` : `Camera ${idx + 1}`;
    const label = (dev.label && dev.label.trim()) ? dev.label.trim() : fallbackLabel;
    item.textContent = isSelected ? `${label} ✓` : label;
    item.addEventListener('click', async () => {
      deviceList.querySelectorAll('.dropdown-item').forEach((el, j) => {
        el.classList.remove('selected');
        el.textContent = el.textContent.replace(/\s*✓$/, '');
        if (j === idx) {
          el.classList.add('selected');
          el.textContent = `${label} ✓`;
        }
      });
      await switchMediaDevice(type, dev.deviceId);
      setTimeout(closeDeviceMenu, 180);
    });
    deviceList.appendChild(item);
  });
}

function closeDeviceMenu() {
  deviceDropdown.classList.add('hidden');
  activeDropdown = null;
}

// Character Selection Logic
let currentCharacterIndex = 0;
let charAnimTimer = null;
let charAnimFrame = 0;
const charImageCache = {};

function setupCharacterSelection() {
  if (typeof CHARACTERS === 'undefined' || !CHARACTERS.length) return;

  const charCounterBadge = document.getElementById('charCounterBadge');
  const charRoleBadge = document.getElementById('charRoleBadge');
  const charTitleName = document.getElementById('charTitleName');
  const charOutfitDesc = document.getElementById('charOutfitDesc');
  const charPrevBtn = document.getElementById('charPrevBtn');
  const charNextBtn = document.getElementById('charNextBtn');
  const charThumbnailsStrip = document.getElementById('charThumbnailsStrip');
  const charCanvas = document.getElementById('charPreviewCanvas');

  // Load saved character
  try {
    const savedCharId = localStorage.getItem('gather_selected_character');
    if (savedCharId) {
      const idx = CHARACTERS.findIndex(c => c.id === savedCharId);
      if (idx !== -1) currentCharacterIndex = idx;
    }
  } catch (e) {
    console.warn('localStorage not accessible:', e);
  }

  // Render thumbnails
  if (charThumbnailsStrip) {
    charThumbnailsStrip.innerHTML = '';
    CHARACTERS.forEach((c, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `char-thumb-btn ${idx === currentCharacterIndex ? 'active' : ''}`;
      btn.title = `${c.name} (${c.role})`;
      btn.innerHTML = c.avatarIcon;
      btn.addEventListener('click', () => {
        selectCharacter(idx);
      });
      charThumbnailsStrip.appendChild(btn);
    });
  }

  if (charPrevBtn) {
    charPrevBtn.addEventListener('click', () => {
      selectCharacter((currentCharacterIndex - 1 + CHARACTERS.length) % CHARACTERS.length);
    });
  }

  if (charNextBtn) {
    charNextBtn.addEventListener('click', () => {
      selectCharacter((currentCharacterIndex + 1) % CHARACTERS.length);
    });
  }

  function selectCharacter(idx) {
    currentCharacterIndex = idx;
    const c = CHARACTERS[currentCharacterIndex];
    if (!c) return;

    if (charCounterBadge) charCounterBadge.textContent = `${idx + 1} / ${CHARACTERS.length}`;
    if (charRoleBadge) {
      charRoleBadge.textContent = c.role;
      charRoleBadge.style.color = c.themeColor || '#2563eb';
    }
    if (charTitleName) charTitleName.textContent = c.name;
    if (charOutfitDesc) charOutfitDesc.textContent = c.outfit;

    // Update active thumb
    if (charThumbnailsStrip) {
      const thumbs = charThumbnailsStrip.querySelectorAll('.char-thumb-btn');
      thumbs.forEach((t, i) => {
        if (i === idx) {
          t.classList.add('active');
          t.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
        } else {
          t.classList.remove('active');
        }
      });
    }

    try {
      localStorage.setItem('gather_selected_character', c.id);
    } catch (e) {}

    // Apply to MapEngine if already initialized
    if (window.mapEngineInstance && typeof window.mapEngineInstance.setPlayerCharacter === 'function') {
      window.mapEngineInstance.setPlayerCharacter(c.sprite);
    }
  }

  function getCharacterImage(character, callback) {
    if (charImageCache[character.id]) {
      callback(charImageCache[character.id]);
      return;
    }
    const img = new Image();
    img.onload = () => {
      charImageCache[character.id] = img;
      callback(img);
    };
    img.onerror = () => {
      // Fallback to default player_spritesheet.png
      if (character.fallbackSprite) {
        if (charImageCache['fallback']) {
          callback(charImageCache['fallback']);
        } else {
          const fallbackImg = new Image();
          fallbackImg.onload = () => {
            charImageCache['fallback'] = fallbackImg;
            callback(fallbackImg);
          };
          fallbackImg.src = character.fallbackSprite;
        }
      }
    };
    img.src = character.sprite;
  }

  function drawPreviewFrame(ctx) {
    const c = CHARACTERS[currentCharacterIndex];
    if (!c || !charCanvas) return;

    ctx.clearRect(0, 0, charCanvas.width, charCanvas.height);

    getCharacterImage(c, (img) => {
      if (!img || !img.complete) return;
      const frameW = 117;
      const frameH = 210;
      const col = charAnimFrame;
      const row = 0; // Down walk

      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(
        img,
        col * frameW, row * frameH, frameW, frameH,
        0, 0, charCanvas.width, charCanvas.height
      );
    });
  }

  function stopPreviewLoop() {
    if (charAnimTimer) {
      clearInterval(charAnimTimer);
      charAnimTimer = null;
    }
  }

  function startPreviewLoop() {
    if (!charCanvas) return;
    const prejoin = document.getElementById('prejoinView');
    if (prejoin && prejoin.classList.contains('hidden')) return;
    const ctx = charCanvas.getContext('2d');

    stopPreviewLoop();
    charAnimTimer = setInterval(() => {
      charAnimFrame = (charAnimFrame + 1) % 4;
      drawPreviewFrame(ctx);
    }, 180);

    drawPreviewFrame(ctx);
  }

  window.startCharacterPreviewLoop = startPreviewLoop;
  window.stopCharacterPreviewLoop = stopPreviewLoop;

  selectCharacter(currentCharacterIndex);
  startPreviewLoop();
}

// Handle Join
async function handleJoin() {
  if (window.__isJoiningOffice) return;

  const name = userNameInput ? userNameInput.value.trim() : '';
  if (!name) {
    const errEl = document.getElementById('userNameError');
    if (errEl) errEl.classList.remove('hidden');
    if (userNameInput) {
      userNameInput.classList.add('input-error');
      userNameInput.focus();
      if (typeof userNameInput.setCustomValidity === 'function') {
        userNameInput.setCustomValidity('Vui lòng nhập tên hiển thị của bạn!');
        userNameInput.reportValidity();
      }
    }
    return;
  }

  // If joining a locked custom room via invite link, verify passcode cleanly against backend
  const activeRoom = window.currentCreatedRoom;
  if (activeRoom && activeRoom.slug && activeRoom.hasPasscode && !activeRoom.unlocked) {
    const passInput = document.getElementById('prejoinPasscodeInput');
    const passErr = document.getElementById('prejoinPasscodeError');
    const passcode = passInput ? passInput.value : '';
    if (!passcode.trim()) {
      if (passErr) {
        passErr.textContent = 'Please enter the room passcode.';
        passErr.classList.remove('hidden');
      }
      if (passInput) passInput.focus();
      return;
    }
    try {
      const verifyRes = await fetch(`/api/rooms/${encodeURIComponent(activeRoom.slug)}/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ passcode })
      });
      const verifyData = await verifyRes.json();
      if (!verifyRes.ok || !verifyData.valid) {
        if (passErr) {
          passErr.textContent = (verifyData && verifyData.message) || 'Incorrect room passcode!';
          passErr.classList.remove('hidden');
        }
        if (passInput) passInput.focus();
        return;
      }
      if (passErr) passErr.classList.add('hidden');
      activeRoom.unlocked = true;
      activeRoom.roomAccessToken = verifyData.roomAccessToken || '';
    } catch {
      if (passErr) {
        passErr.textContent = 'Network error verifying passcode.';
        passErr.classList.remove('hidden');
      }
      return;
    }
  }

  window.__isJoiningOffice = true;
  try {
    try {
      localStorage.removeItem('gather_user_name');
    } catch (e) {}
    updateUserNames(name);

    let selectedCharacter = null;
    // Set character on map engine
    if (typeof CHARACTERS !== 'undefined' && CHARACTERS[currentCharacterIndex]) {
      const c = CHARACTERS[currentCharacterIndex];
      selectedCharacter = c;
      try {
        localStorage.setItem('gather_selected_character', c.id);
      } catch (e) {}
      if (window.mapEngineInstance) {
        if (typeof window.mapEngineInstance.setPlayerCharacter === 'function') {
          window.mapEngineInstance.setPlayerCharacter(c.sprite);
        }
        if (typeof window.mapEngineInstance.setPlayerName === 'function') {
          window.mapEngineInstance.setPlayerName(name);
        }
        if (typeof window.mapEngineInstance.setCameraActive === 'function') {
          window.mapEngineInstance.setCameraActive(isCameraOn, mediaStream);
        }
      }
    }

    const activeSpaceId = (activeRoom && activeRoom.slug) || new URLSearchParams(window.location.search).get('room') || 'default-office';
    const activePreset = (activeRoom && activeRoom.preset) || 'reception';
    const activeRoomDisplayName = (activeRoom && activeRoom.name) || (activeSpaceId !== 'default-office' ? activeSpaceId : 'Phòng họp của QV');
    const charId = selectedCharacter ? selectedCharacter.id : 'char_1';
    const charSprite = selectedCharacter ? selectedCharacter.sprite : 'assets/characters/char_1_dev.png';

    const enterOfficeScene = () => {
      if (window.mapEngineInstance && typeof window.mapEngineInstance.resetToDefaultSpawn === 'function') {
        window.mapEngineInstance.resetToDefaultSpawn();
      }

      saveMapSession({
        joined: true,
        name,
        spaceId: activeSpaceId,
        roomPreset: activePreset,
        roomName: (activeRoom && activeRoom.name) || '',
        characterId: charId,
        sprite: charSprite
      });

      // Network: Emit PLAYER_JOIN to Server (TCP via WebSocket)
      if (socket && socket.connected) {
        window.__pendingAutoJoinData = null;
        socket.emit('PLAYER_JOIN', {
          name: name,
          clientUid: getLocalClientUid(),
          spaceId: activeSpaceId,
          roomPreset: activePreset,
          roomAccessToken: (activeRoom && activeRoom.roomAccessToken) || '',
          email: (window.currentAuthUser && window.currentAuthUser.email) || '',
          avatarUrl: (window.currentAuthUser && window.currentAuthUser.avatarUrl) || '',
          characterId: charId,
          sprite: charSprite,
          x: 1952,
          y: 2432,
          direction: 'up',
          isCameraOn: !!isCameraOn
        });
        if (isCameraOn && mediaStream) {
          const officeVideo = document.getElementById('officeWebcamStream');
          if (officeVideo) {
            officeVideo.srcObject = mediaStream;
            officeVideo.play().catch(() => {});
          }
          if (window.webrtcManager) {
            window.webrtcManager.setLocalStream(mediaStream);
          }
          socket.emit('CAMERA_STATE', { isCameraOn: true });
        }
      } else {
        window.__pendingAutoJoinData = {
          name,
          spaceId: activeSpaceId,
          roomPreset: activePreset,
          roomAccessToken: (activeRoom && activeRoom.roomAccessToken) || '',
          characterId: charId,
          sprite: charSprite
        };
      }

      setupNetworkMovementSync();
      setupSpatialRoomDetection();
      if (typeof window.setOfflineMode === 'function') {
        window.setOfflineMode(false, { skipEmit: true, silent: true });
      }
      switchView('office', { roomSlug: activeSpaceId !== 'default-office' ? activeSpaceId : '' });
      updateOnlineRoster();
    };

    if (typeof window.showRoomLoadingScreen === 'function') {
      await window.showRoomLoadingScreen({
        mode: 'enter',
        roomName: activeRoomDisplayName,
        presetLabel: activePreset,
        durationMs: 1100,
        onMidpoint: enterOfficeScene
      });
    } else {
      enterOfficeScene();
    }

    // Trigger celestial glowing summoning spawn effect once the loading curtain reveals the office
    if (window.mapEngineInstance && typeof window.mapEngineInstance.triggerSpawnEffect === 'function') {
      window.mapEngineInstance.triggerSpawnEffect(1952, 2432, window.mapEngineInstance.player, true);
    }
  } finally {
    window.__isJoiningOffice = false;
  }
}
window.handleJoin = handleJoin;

// Full Chat View State: Channels, 1-on-1 DMs, Drafts, Rich Formatting & Mini Video Call Dock
const channelMessageHistory = { general: [], social: [] };
const chatDraftsMap = new Map();
let activeChatThread = { type: 'channel', id: 'general', name: 'general', user: null };

function getThreadStorageKey(thread = activeChatThread) {
  if (!thread) return 'ch:general';
  return thread.type === 'dm' ? `dm:${getDmPeerKey(thread.user || { id: thread.id, name: thread.name })}` : `ch:${thread.id}`;
}

function formatRichChatText(rawText) {
  let html = escapeHtml(rawText || '');
  html = html.replace(/```([\s\S]*?)```/g, '<pre>$1</pre>');
  html = html.replace(/`([^`\n]+)`/g, '<code>$1</code>');
  html = html.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
  html = html.replace(/\*([^*\n]+)\*/g, '<em>$1</em>');
  html = html.replace(/~~([^~\n]+)~~/g, '<del>$1</del>');
  html = html.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
  html = html.replace(/(^|\s)@([A-Za-z0-9_\u00C0-\u024F\u1E00-\u1EFF]+)/g, '$1<span class="chat-mention-pill">@$2</span>');
  html = html.replace(/^&gt;\s?(.*)$/gm, '<blockquote>$1</blockquote>');
  html = html.replace(/\n/g, '<br>');
  return html;
}

function updateDraftsBadge() {
  const badge = document.getElementById('chatDraftsCount');
  if (!badge) return;
  let count = 0;
  chatDraftsMap.forEach((v) => { if (v && v.trim()) count++; });
  badge.textContent = String(count);
  badge.classList.toggle('hidden', count === 0);
}

function syncChatMiniCallDock() {
  const miniDock = document.getElementById('chatMiniCallDock');
  const deskDock = document.getElementById('chatSidebarDeskDock');
  if (!miniDock || !deskDock) return;

  const peer = window.activeProximityPeer;
  const inCall = !!peer;
  miniDock.classList.toggle('hidden', !inCall);
  deskDock.classList.toggle('hidden', inCall);

  if (!inCall) return;

  const localName = (userNameInput && userNameInput.value.trim()) || 'Lữ Quốc Vinh';
  const peerName = peer.name || 'Đồng nghiệp';
  const roomTitleEl = document.getElementById('chatMiniRoomTitle');
  const badgeRoomEl = document.getElementById('callBadgeRoomTitle');
  if (roomTitleEl) {
    roomTitleEl.textContent = (badgeRoomEl && badgeRoomEl.textContent) || 'Lobby';
  }
  const localAv = document.getElementById('chatMiniLocalAvatar');
  const remoteAv = document.getElementById('chatMiniRemoteAvatar');
  if (localAv) localAv.textContent = localName.charAt(0).toUpperCase();
  if (remoteAv) remoteAv.textContent = peerName.charAt(0).toUpperCase();

  const localSrc = document.getElementById('localCallVideo');
  const miniLocalVid = document.getElementById('chatMiniLocalVideo');
  if (miniLocalVid && localSrc) {
    if (localSrc.srcObject && localSrc.classList.contains('active')) {
      miniLocalVid.srcObject = localSrc.srcObject;
      miniLocalVid.classList.add('active');
      if (localAv) localAv.style.display = 'none';
    } else {
      miniLocalVid.srcObject = null;
      miniLocalVid.classList.remove('active');
      if (localAv) localAv.style.display = 'flex';
    }
  }

  const remoteSrc = document.getElementById('remoteCallVideo');
  const miniRemoteVid = document.getElementById('chatMiniRemoteVideo');
  if (miniRemoteVid && remoteSrc) {
    if (remoteSrc.srcObject && remoteSrc.classList.contains('active')) {
      miniRemoteVid.srcObject = remoteSrc.srcObject;
      miniRemoteVid.classList.add('active');
      if (remoteAv) remoteAv.style.display = 'none';
    } else {
      miniRemoteVid.srcObject = null;
      miniRemoteVid.classList.remove('active');
      if (remoteAv) remoteAv.style.display = 'flex';
    }
  }
}
window.syncChatMiniCallDock = syncChatMiniCallDock;

function syncWhiteboardParticipantsUI() {
  const rail = document.getElementById('wbParticipantsRail');
  if (!rail) return;

  const peers = window.activeCallPeers && window.activeCallPeers.size > 0
    ? Array.from(window.activeCallPeers.values())
    : (window.activeProximityPeer ? [window.activeProximityPeer] : []);
  const inCall = peers.length > 0;
  rail.classList.toggle('hidden', !inCall);
  if (!inCall) return;

  rail.classList.toggle('compact-many', 1 + peers.length >= 4);

  const localName = (userNameInput && userNameInput.value.trim()) || 'Lữ Quốc Vinh';
  const primaryPeer = peers[0];
  const peerName = primaryPeer.name || 'Đồng nghiệp';

  const localNameEl = document.getElementById('wbLocalUserName');
  const remoteNameEl = document.getElementById('wbRemoteUserName');
  const localAvEl = document.getElementById('wbLocalAvatarCircle');
  const remoteAvEl = document.getElementById('wbRemoteAvatarCircle');
  const localPh = document.getElementById('wbLocalPlaceholder');
  const remotePh = document.getElementById('wbRemotePlaceholder');

  if (localNameEl) localNameEl.textContent = localName;
  if (remoteNameEl) remoteNameEl.textContent = peerName;
  if (localAvEl) localAvEl.textContent = localName.charAt(0).toUpperCase();
  if (remoteAvEl) remoteAvEl.textContent = peerName.charAt(0).toUpperCase();

  const localSrc = document.getElementById('localCallVideo');
  const wbLocalVid = document.getElementById('wbLocalVideo');
  if (wbLocalVid && localSrc) {
    if (localSrc.srcObject && localSrc.classList.contains('active')) {
      wbLocalVid.srcObject = localSrc.srcObject;
      wbLocalVid.classList.add('active');
      if (localPh) localPh.style.display = 'none';
    } else {
      wbLocalVid.srcObject = null;
      wbLocalVid.classList.remove('active');
      if (localPh) localPh.style.display = 'flex';
    }
  }

  const remoteSrc = document.getElementById('remoteCallVideo');
  const wbRemoteVid = document.getElementById('wbRemoteVideo');
  if (wbRemoteVid && remoteSrc) {
    if (remoteSrc.srcObject && remoteSrc.classList.contains('active')) {
      wbRemoteVid.srcObject = remoteSrc.srcObject;
      wbRemoteVid.classList.add('active');
      if (remotePh) remotePh.style.display = 'none';
    } else {
      wbRemoteVid.srcObject = null;
      wbRemoteVid.classList.remove('active');
      if (remotePh) remotePh.style.display = 'flex';
    }
  }

  // Render additional participants (3rd, 4th, 5th+ users) vertically below card #2
  rail.querySelectorAll('.wb-extra-peer-card').forEach(el => el.remove());
  peers.slice(1).forEach((p) => {
    const pName = p.name || 'Đồng nghiệp';
    const card = document.createElement('div');
    card.className = 'wb-participant-card wb-extra-peer-card';
    card.dataset.peerId = p.id;
    card.innerHTML = `
      <video class="wb-participant-video" autoplay playsinline></video>
      <div class="wb-participant-placeholder">
        <div class="call-avatar-circle">${escapeHtml(pName.charAt(0).toUpperCase())}</div>
      </div>
      <div class="call-name-badge">
        <svg class="badge-mic-icon" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><line x1="2" y1="2" x2="22" y2="22" stroke="#ea3943" stroke-width="2.5"></line><path d="M18.89 13.23A7.12 7.12 0 0 0 19 12v-2"></path><path d="M5 10v2a7 7 0 0 0 12 5"></path><path d="M15 9.34V5a3 3 0 0 0-5.68-1.33"></path><path d="M9 9v3a3 3 0 0 0 5.12 2.12"></path><line x1="12" y1="19" x2="12" y2="22"></line></svg>
        <span class="call-user-name">${escapeHtml(pName)}</span>
      </div>
    `;
    const vid = card.querySelector('.wb-participant-video');
    const ph = card.querySelector('.wb-participant-placeholder');
    const stream = window.webrtcManager?.remoteStreams?.get(p.id) || null;
    if (stream && vid && ph) {
      getPeerForCallCard(vid, ph, stream, p.id);
    }
    rail.appendChild(card);
  });
}
window.syncWhiteboardParticipantsUI = syncWhiteboardParticipantsUI;

function updateChatSidebarUsers() {
  const dmList = document.getElementById('chatDmList');
  const searchInput = document.getElementById('chatSearchInput');
  const headerOnlineNum = document.getElementById('chatHeaderOnlineNum');
  if (!dmList) return;

  const query = (searchInput ? searchInput.value : '').trim().toLowerCase();
  const localName = (userNameInput && userNameInput.value.trim()) || 'Lữ Quốc Vinh';
  let remotes = [];
  if (window.mapEngineInstance && window.mapEngineInstance.remotePlayers) {
    remotes = Array.from(window.mapEngineInstance.remotePlayers.values()).filter(rp => !rp.isNpc);
  } else if (Array.isArray(onlineRemotePlayers)) {
    remotes = onlineRemotePlayers.filter(rp => !rp.isNpc);
  }

  if (headerOnlineNum) {
    headerOnlineNum.textContent = String(1 + remotes.length);
  }

  // Filter channels if searching
  document.querySelectorAll('#chatChannelsList .channel-item').forEach((el) => {
    const ch = (el.dataset.channel || '').toLowerCase();
    el.style.display = (!query || ch.includes(query)) ? '' : 'none';
    el.classList.toggle('active', activeChatThread.type === 'channel' && activeChatThread.id === el.dataset.channel);
  });

  dmList.innerHTML = '';

  const renderDmRow = (u, isSelf) => {
    const name = u.name || 'Đồng nghiệp';
    const email = u.email || '';
    if (!matchesPeopleQuery(name, email, query)) return;
    const item = document.createElement('div');
    const isActive = !isSelf && activeChatThread.type === 'dm' && getDmPeerKey(activeChatThread.user || activeChatThread) === getDmPeerKey(u);
    item.className = `dm-user-item${isActive ? ' active' : ''}`;
    const col = getColorForString(u.id || name);
    item.innerHTML = `
      <div class="dm-avatar">
        <span class="dm-letter" style="background: ${col.bg}; color: ${col.text}; border-color: ${col.border};">${escapeHtml(name.charAt(0).toUpperCase())}</span>
        <span class="dm-online-dot"></span>
      </div>
      <span class="dm-name">${escapeHtml(name)}${isSelf ? ' (you)' : ''}</span>
    `;
    if (!isSelf) {
      item.addEventListener('click', () => {
        selectChatThread({ type: 'dm', id: getDmPeerKey(u), name, user: u });
      });
    }
    dmList.appendChild(item);
  };

  // Remote peers first (plus currently selected active peer if temporarily offline)
  const seenKeys = new Set();
  remotes.forEach((p) => {
    seenKeys.add(getDmPeerKey(p));
    renderDmRow(p, false);
  });
  if (activeChatThread.type === 'dm' && activeChatThread.user && !seenKeys.has(getDmPeerKey(activeChatThread.user))) {
    renderDmRow(activeChatThread.user, false);
  }
  renderDmRow({
    id: 'local',
    name: localName,
    email: (window.currentAuthUser && window.currentAuthUser.email) || ''
  }, true);
}
window.updateChatSidebarUsers = updateChatSidebarUsers;

function renderActiveChatThread() {
  const listEl = document.getElementById('dynamicMessagesList');
  const welcomeSection = document.getElementById('chatWelcomeSection');
  const dmBanner = document.getElementById('chatDmBanner');
  const headerHash = document.getElementById('chatHeaderHash');
  const headerDmAvatar = document.getElementById('chatHeaderDmAvatar');
  const headerTitle = document.getElementById('chatHeaderTitle');
  const headerChannelMeta = document.getElementById('chatHeaderChannelMeta');
  const headerDmActions = document.getElementById('chatHeaderDmActions');
  const scopeSelect = document.getElementById('chatScopeSelect');
  const sendBtn = document.getElementById('chatSendSubmitBtn');
  if (!listEl) return;

  listEl.innerHTML = '';

  if (activeChatThread.type === 'dm' && activeChatThread.user) {
    const peer = activeChatThread.user;
    const pName = peer.name || activeChatThread.name || 'Đồng nghiệp';
    const col = getColorForString(peer.id || pName);

    if (welcomeSection) welcomeSection.classList.add('hidden');
    if (dmBanner) {
      dmBanner.classList.remove('hidden');
      const av = document.getElementById('chatDmBannerAvatar');
      const bn = document.getElementById('chatDmBannerName');
      const bm = document.getElementById('chatDmBannerMention');
      if (av) {
        av.firstChild.textContent = pName.charAt(0).toUpperCase();
        av.style.background = col.bg;
        av.style.color = col.text;
      }
      if (bn) bn.textContent = pName;
      if (bm) bm.textContent = `@${pName}`;
    }
    if (headerHash) headerHash.classList.add('hidden');
    if (headerDmAvatar) {
      headerDmAvatar.classList.remove('hidden');
      headerDmAvatar.firstChild.textContent = pName.charAt(0).toUpperCase();
      headerDmAvatar.style.background = col.bg;
      headerDmAvatar.style.color = col.text;
    }
    if (headerTitle) headerTitle.textContent = pName;
    if (headerChannelMeta) headerChannelMeta.classList.add('hidden');
    if (headerDmActions) headerDmActions.classList.remove('hidden');
    if (scopeSelect) scopeSelect.classList.add('hidden');
    if (chatTextInput) chatTextInput.placeholder = `Message ${pName}`;

    const key = getDmPeerKey(peer);
    const items = directChatHistory.get(key) || [];
    if (items.length > 0) {
      const divider = document.createElement('div');
      divider.className = 'profile-chat-date-divider';
      divider.textContent = 'Today';
      listEl.appendChild(divider);
    }
    items.forEach((m) => appendChatRowElement(listEl, m, false));
  } else {
    const chId = activeChatThread.id || 'general';
    if (dmBanner) dmBanner.classList.add('hidden');
    if (welcomeSection) {
      welcomeSection.classList.remove('hidden');
      const wt = document.getElementById('chatWelcomeTitle');
      const ws = document.getElementById('chatWelcomeSub');
      if (wt) wt.textContent = `Gather round in #${chId}`;
      if (ws) ws.textContent = chId === 'social'
        ? 'Casual chats, coffee breaks, team fun & celebrations'
        : 'Share company-wide updates, wins, announcements';
    }
    if (headerHash) headerHash.classList.remove('hidden');
    if (headerDmAvatar) headerDmAvatar.classList.add('hidden');
    if (headerTitle) headerTitle.textContent = chId;
    if (headerChannelMeta) headerChannelMeta.classList.remove('hidden');
    if (headerDmActions) headerDmActions.classList.add('hidden');
    if (scopeSelect) scopeSelect.classList.remove('hidden');
    if (chatTextInput) chatTextInput.placeholder = `Message #${chId}`;

    const items = channelMessageHistory[chId] || [];
    items.forEach((m) => appendChatRowElement(listEl, m, true));
  }

  // Restore draft for active thread
  if (chatTextInput) {
    chatTextInput.value = chatDraftsMap.get(getThreadStorageKey()) || '';
    if (sendBtn) sendBtn.classList.toggle('has-text', chatTextInput.value.trim().length > 0);
  }
  if (chatMessagesContainer) {
    chatMessagesContainer.scrollTop = chatMessagesContainer.scrollHeight;
  }
}
window.renderActiveChatThread = renderActiveChatThread;

function appendChatRowElement(containerEl, msgData, showScopeTag) {
  const currentName = userNameInput ? (userNameInput.value.trim() || 'Lữ Quốc Vinh') : 'Lữ Quốc Vinh';
  const senderName = msgData.senderName || 'Đồng nghiệp';
  const isSelf = senderName === currentName;
  const timeStr = formatDmTime(msgData.timestamp);
  const firstChar = senderName.charAt(0).toUpperCase();
  const col = getColorForString(msgData.senderId || senderName);

  let tagHtml = '';
  if (showScopeTag) {
    if (msgData.scope === 'nearby') {
      const distText = (typeof msgData.distance === 'number' && msgData.distance > 0) ? ` (${msgData.distance}px)` : '';
      tagHtml = `<span class="chat-tag tag-nearby">📍 Gần bạn${distText}</span>`;
    } else {
      tagHtml = `<span class="chat-tag tag-broadcast">🌐 Toàn thể</span>`;
    }
  }

  const msgRow = document.createElement('div');
  msgRow.className = `chat-message-row user-posted-message ${isSelf ? 'msg-self' : ''}`;
  msgRow.innerHTML = `
    <div class="chat-msg-avatar">
      <div class="user-avatar-circle small" style="background: ${col.bg}; color: ${col.text};">${escapeHtml(firstChar)}</div>
    </div>
    <div class="chat-msg-body">
      <div class="chat-msg-header">
        <span class="chat-msg-sender">${escapeHtml(senderName)}</span>
        ${tagHtml}
        <span class="chat-msg-time">${timeStr}</span>
      </div>
      <div class="chat-msg-content">${formatRichChatText(msgData.text)}</div>
    </div>
  `;
  containerEl.appendChild(msgRow);
}

function selectChatThread(thread) {
  if (chatTextInput) {
    chatDraftsMap.set(getThreadStorageKey(), chatTextInput.value);
  }
  activeChatThread = thread;
  updateDraftsBadge();
  updateChatSidebarUsers();
  renderActiveChatThread();
  if (chatTextInput) chatTextInput.focus();
}

function openFullChatWithTarget(user) {
  if (!user) return;
  closeUserProfileCard(false);
  switchView('chat');
  selectChatThread({ type: 'dm', id: getDmPeerKey(user), name: user.name || 'Đồng nghiệp', user });
}
window.openFullChatWithTarget = openFullChatWithTarget;

// Real-time Chat Messaging & Toolbar Tools
function setupChatMessaging() {
  if (!chatMessageForm) return;

  chatMessageForm.addEventListener('submit', (e) => {
    e.preventDefault();
    sendChatMessage();
  });

  if (chatTextInput) {
    chatTextInput.addEventListener('input', () => {
      chatDraftsMap.set(getThreadStorageKey(), chatTextInput.value);
      updateDraftsBadge();
      const sendBtn = document.getElementById('chatSendSubmitBtn');
      if (sendBtn) sendBtn.classList.toggle('has-text', chatTextInput.value.trim().length > 0);
    });
  }

  // Channel clicks (#general, #social)
  document.querySelectorAll('#chatChannelsList .channel-item').forEach((el) => {
    el.addEventListener('click', () => {
      const chId = el.dataset.channel || 'general';
      selectChatThread({ type: 'channel', id: chId, name: chId, user: null });
    });
  });

  // Search filter
  const searchInput = document.getElementById('chatSearchInput');
  if (searchInput) {
    searchInput.addEventListener('input', updateChatSidebarUsers);
  }

  // Drafts shortcut: cycle to first conversation with unsent draft
  const draftsBtn = document.getElementById('chatDraftsBtn');
  if (draftsBtn) {
    draftsBtn.addEventListener('click', () => {
      for (const [k, v] of chatDraftsMap.entries()) {
        if (!v || !v.trim()) continue;
        if (k.startsWith('ch:')) {
          const id = k.slice(3);
          selectChatThread({ type: 'channel', id, name: id, user: null });
          return;
        }
        if (k.startsWith('dm:')) {
          const peerId = k.slice(3);
          const remotes = window.mapEngineInstance ? Array.from(window.mapEngineInstance.remotePlayers.values()) : [];
          const peer = remotes.find(r => getDmPeerKey(r) === peerId) || { id: peerId, name: peerId };
          selectChatThread({ type: 'dm', id: peerId, name: peer.name || peerId, user: peer });
          return;
        }
      }
      showRoomBannerToast('📝 Chưa có bản nháp nào đang viết dở.');
    });
  }

  // DM Header actions (Wave, Go to, Video, Locate Office)
  const hdWave = document.getElementById('chatHeaderWaveBtn');
  const hdGoto = document.getElementById('chatHeaderGotoBtn');
  const hdVideo = document.getElementById('chatHeaderVideoBtn');
  const hdLocate = document.getElementById('chatHeaderLocateBtn');
  const hdMore = document.getElementById('chatHeaderDmMoreBtn');

  if (hdWave) {
    hdWave.addEventListener('click', () => {
      const target = activeChatThread.user;
      if (!target) return;
      const localName = (userNameInput && userNameInput.value.trim()) || 'Bạn';
      hdWave.classList.add('waving-anim');
      setTimeout(() => hdWave.classList.remove('waving-anim'), 900);
      triggerVideoCardWaveForPeer('__LOCAL__');
      recordDirectActivity(target, {
        senderId: (socket && socket.id) || 'local',
        senderName: localName,
        text: `You waved at ${target.name || 'Đồng nghiệp'}`,
        timestamp: Date.now(),
        isWave: true
      });
      if (socket && socket.connected && target.id) {
        socket.emit('USER_WAVE', { targetId: target.id, targetName: target.name, senderName: localName });
      }
      showRoomBannerToast(`👋 Bạn đã vẫy tay chào ${target.name || 'Đồng nghiệp'}!`);
    });
  }
  const navigateBackToPeer = (toastPrefix) => {
    const target = activeChatThread.user;
    if (!target || !window.mapEngineInstance) return;
    if (!isPeerAllowedInCall(target)) {
      showRoomBannerToast(`🔒 Cuộc trò chuyện của ${target.name || 'Đồng nghiệp'} đang được khóa riêng tư.`);
      return;
    }
    switchView('office');
    if (!window.mapEngineInstance.navigateToPlayer(target)) return;
    showRoomBannerToast(`${toastPrefix} ${target.name || 'Đồng nghiệp'}...`);
  };
  if (hdGoto) hdGoto.addEventListener('click', () => navigateBackToPeer('📍 Đang đi tới chỗ'));
  if (hdVideo) hdVideo.addEventListener('click', () => navigateBackToPeer('📹 Bắt đầu cuộc gọi video với'));
  if (hdLocate) hdLocate.addEventListener('click', () => switchView('office'));
  if (hdMore) hdMore.addEventListener('click', () => {
    const name = (activeChatThread.user && activeChatThread.user.name) || 'Đồng nghiệp';
    showRoomBannerToast(`⚡ Cuộc trò chuyện trực tiếp với ${name}`);
  });

  // Mini Call Dock buttons in Chat sidebar
  const miniExpandBtn = document.getElementById('chatMiniReturnOfficeBtn');
  const miniLeaveBtn = document.getElementById('chatMiniLeaveCallBtn');
  const miniEmojiBtn = document.getElementById('chatMiniEmojiBtn');
  const miniWaveBtn = document.getElementById('chatMiniWaveBtn');
  const backOfficeBtns = document.querySelectorAll('.chat-back-office-btn');
  if (miniExpandBtn) miniExpandBtn.addEventListener('click', () => switchView('office'));
  backOfficeBtns.forEach(b => b.addEventListener('click', () => switchView('office')));
  if (miniLeaveBtn) {
    miniLeaveBtn.addEventListener('click', () => {
      if (typeof window.showLeaveConversationModal === 'function') {
        window.showLeaveConversationModal(() => hideProximityVideoBar(true));
      } else {
        hideProximityVideoBar(true);
      }
    });
  }
  if (miniEmojiBtn) {
    miniEmojiBtn.addEventListener('click', () => {
      if (window.mapEngineInstance && typeof window.mapEngineInstance.triggerOverheadEmoji === 'function') {
        window.mapEngineInstance.triggerOverheadEmoji('😊', 'local');
      }
      showRoomBannerToast('😊 Đã thả cảm xúc lên nhân vật');
    });
  }
  if (miniWaveBtn) {
    miniWaveBtn.addEventListener('click', () => {
      const target = window.activeProximityPeer;
      if (target && hdWave && activeChatThread.type === 'dm') hdWave.click();
      else if (window.mapEngineInstance) {
        window.mapEngineInstance.triggerOverheadEmoji('👋', 'local');
        showRoomBannerToast('👋 Đã vẫy tay chào!');
      }
    });
  }

  // Rich Composer Toolbar (Attach, Mention, Emoji, Bold, Italic, Strike, Link, Lists, Quote, Code)
  const fileUpload = document.getElementById('chatFileUploadInput');
  const emojiPopover = document.getElementById('chatEmojiPopover');
  const wrapSelection = (before, after, sample) => {
    if (!chatTextInput) return;
    const start = chatTextInput.selectionStart ?? chatTextInput.value.length;
    const end = chatTextInput.selectionEnd ?? chatTextInput.value.length;
    const val = chatTextInput.value;
    const selected = val.slice(start, end) || sample;
    chatTextInput.value = val.slice(0, start) + before + selected + after + val.slice(end);
    const cursorPos = start + before.length + selected.length;
    chatTextInput.focus();
    chatTextInput.setSelectionRange(cursorPos, cursorPos);
    chatTextInput.dispatchEvent(new Event('input'));
  };

  if (fileUpload && chatTextInput) {
    fileUpload.addEventListener('change', () => {
      if (fileUpload.files && fileUpload.files[0]) {
        wrapSelection(`📎 ${fileUpload.files[0].name} `, '', '');
        fileUpload.value = '';
      }
    });
  }

  document.querySelectorAll('#chatMessageForm [data-tool]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const tool = btn.dataset.tool;
      if (tool === 'attach' && fileUpload) return fileUpload.click();
      if (tool === 'emoji' && emojiPopover) return emojiPopover.classList.toggle('hidden');
      if (tool === 'mention') {
        const mentionName = activeChatThread.type === 'dm' && activeChatThread.user ? activeChatThread.user.name : 'everyone';
        return wrapSelection(`@${mentionName} `, '', '');
      }
      if (tool === 'bold') return wrapSelection('**', '**', 'bold text');
      if (tool === 'italic') return wrapSelection('*', '*', 'italic text');
      if (tool === 'strike') return wrapSelection('~~', '~~', 'text');
      if (tool === 'link') return wrapSelection('[', '](https://example.com)', 'link text');
      if (tool === 'ol') return wrapSelection('1. ', '', '');
      if (tool === 'ul') return wrapSelection('- ', '', '');
      if (tool === 'quote') return wrapSelection('> ', '', 'quote');
      if (tool === 'code') return wrapSelection('`', '`', 'code');
      if (tool === 'codeblock') return wrapSelection('```', '```', 'code');
    });
  });

  if (emojiPopover) {
    emojiPopover.querySelectorAll('.chat-emoji-item').forEach((item) => {
      item.addEventListener('click', (e) => {
        e.stopPropagation();
        wrapSelection(item.textContent, '', '');
        emojiPopover.classList.add('hidden');
      });
    });
    document.addEventListener('click', (e) => {
      if (!emojiPopover.classList.contains('hidden') && !emojiPopover.contains(e.target)) {
        emojiPopover.classList.add('hidden');
      }
    });
  }
}

function sendChatMessage() {
  if (!chatTextInput) return;
  const text = chatTextInput.value.trim();
  if (!text) return;

  const currentName = userNameInput.value.trim() || 'Lữ Quốc Vinh';

  if (activeChatThread.type === 'dm' && activeChatThread.user) {
    const target = activeChatThread.user;
    recordDirectActivity(target, {
      senderId: (socket && socket.id) || 'local',
      senderName: currentName,
      text,
      timestamp: Date.now()
    });
    if (socket && socket.connected && target.id) {
      socket.emit('DIRECT_DM_SEND', {
        targetId: target.id,
        targetName: target.name,
        senderName: currentName,
        text
      });
    }
  } else {
    const chId = activeChatThread.id || 'general';
    const scopeSelect = document.getElementById('chatScopeSelect');
    const scope = scopeSelect ? scopeSelect.value : 'everyone';
    if (socket && socket.connected) {
      socket.emit('CHAT_SEND', {
        text,
        scope,
        channel: chId,
        senderName: currentName
      });
    } else {
      renderReceivedChatMessage({
        senderName: currentName,
        text,
        scope,
        channel: chId,
        timestamp: Date.now()
      });
    }
  }

  chatTextInput.value = '';
  chatDraftsMap.delete(getThreadStorageKey());
  updateDraftsBadge();
  const sendBtn = document.getElementById('chatSendSubmitBtn');
  if (sendBtn) sendBtn.classList.remove('has-text');
}

// ========================================================
// Soft Lobby Background Music (Plays only in open lobby)
// ========================================================
const LOBBY_BGM_VOLUME = 0.08;
let lobbyBgmAudio = null;

function ensureLobbyBgmAudio() {
  if (!lobbyBgmAudio) {
    lobbyBgmAudio = new Audio('assets/audio/lobby_bgm.mp3');
    lobbyBgmAudio.loop = true;
    lobbyBgmAudio.volume = LOBBY_BGM_VOLUME;
    window.lobbyBgmAudio = lobbyBgmAudio;
  }
  return lobbyBgmAudio;
}

function shouldPlayLobbyMusic() {
  if (document.visibilityState === 'hidden') return false;
  if (window.isLocalOffline) return false;
  if (!officeView || officeView.classList.contains('hidden')) return false;

  const inCall = (window.activeCallPeers && window.activeCallPeers.size > 0) || !!window.activeProximityPeer;
  if (inCall) return false;

  const wbModal = document.getElementById('whiteboardModal');
  if (wbModal && !wbModal.classList.contains('hidden')) return false;

  const profileCard = document.getElementById('userProfileCard');
  if (profileCard && profileCard.classList.contains('chat-expanded')) return false;

  const activeEl = document.activeElement;
  if (activeEl && activeEl.id === 'profileMsgInput') return false;

  const me = window.mapEngineInstance;
  const room = me && typeof me.getRoomAtPosition === 'function'
    ? (me.getRoomAtPosition(me.player.x, me.player.y) || me.currentRoom)
    : (me && me.currentRoom);
  if (room && room.isMeetingRoom) return false;

  return true;
}

function syncLobbyMusicState() {
  const audio = ensureLobbyBgmAudio();
  if (!audio) return;

  if (shouldPlayLobbyMusic()) {
    audio.volume = LOBBY_BGM_VOLUME;
    if (audio.paused) {
      const p = audio.play();
      if (p !== undefined) {
        p.catch(() => {});
      }
    }
  } else if (!audio.paused) {
    audio.pause();
  }
}

window.syncLobbyMusicState = syncLobbyMusicState;
window.shouldPlayLobbyMusic = shouldPlayLobbyMusic;

document.addEventListener('visibilitychange', () => {
  syncLobbyMusicState();
});
window.addEventListener('pointerdown', () => {
  if (lobbyBgmAudio && lobbyBgmAudio.paused && shouldPlayLobbyMusic()) {
    syncLobbyMusicState();
  }
});
window.addEventListener('keydown', () => {
  if (lobbyBgmAudio && lobbyBgmAudio.paused && shouldPlayLobbyMusic()) {
    syncLobbyMusicState();
  }
});

function renderReceivedChatMessage(msgData) {
  const chId = msgData.channel || 'general';
  if (!channelMessageHistory[chId]) channelMessageHistory[chId] = [];
  channelMessageHistory[chId].push(msgData);

  if (activeChatThread.type === 'channel' && activeChatThread.id === chId && dynamicMessagesList) {
    appendChatRowElement(dynamicMessagesList, msgData, true);
    if (chatMessagesContainer) {
      chatMessagesContainer.scrollTop = chatMessagesContainer.scrollHeight;
    }
  }
}

function escapeHtml(string) {
  const entityMap = {
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  };
  return String(string).replace(/[&<>"']/g, s => entityMap[s]);
}

function copyTextSafe(text) {
  if (!text) return Promise.resolve(false);
  if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    return navigator.clipboard.writeText(text).then(() => true).catch(() => fallbackCopy(text));
  }
  return Promise.resolve(fallbackCopy(text));
}

function fallbackCopy(text) {
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.left = '-9999px';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

function getActiveRoomInviteUrl() {
  const slug = (window.currentCreatedRoom && window.currentCreatedRoom.slug)
    || new URLSearchParams(window.location.search).get('room')
    || '';
  const cleanSlug = String(slug).trim();
  return cleanSlug
    ? `${window.location.origin}/character?room=${encodeURIComponent(cleanSlug)}`
    : `${window.location.origin}/`;
}

function setActiveWorkspaceRoom(roomOrName, options = {}) {
  const roomObj = typeof roomOrName === 'string'
    ? { name: roomOrName.trim(), slug: (window.currentCreatedRoom && window.currentCreatedRoom.slug) || '' }
    : (roomOrName || {});

  if (roomObj.slug) {
    window.currentCreatedRoom = {
      ...(window.currentCreatedRoom && window.currentCreatedRoom.slug === roomObj.slug ? window.currentCreatedRoom : {}),
      ...roomObj
    };
    if (!options.skipUrlSync && (window.currentActiveView === 'prejoin' || isWorkspaceView(window.currentActiveView))) {
      try {
        const nextUrl = `${window.location.pathname}?room=${encodeURIComponent(roomObj.slug)}`;
        window.history.replaceState({ view: window.currentActiveView, room: roomObj.slug }, '', nextUrl);
      } catch (_) {}
    }
  }

  const displayName = (roomObj.name || '').trim();
  if (displayName) {
    const prejoinTitle = document.querySelector('#prejoinView .room-title');
    const welcomeEl = document.querySelector('#prejoinView .welcome-heading');
    if (prejoinTitle) prejoinTitle.textContent = displayName;
    if (welcomeEl) welcomeEl.textContent = `Welcome to ${displayName}`;
    document.querySelectorAll('.panel-room-title').forEach((el) => {
      el.textContent = displayName;
    });
  }

  const passBox = document.getElementById('prejoinPasscodeBox');
  const passInput = document.getElementById('prejoinPasscodeInput');
  const passErr = document.getElementById('prejoinPasscodeError');
  const needsPasscode = !!(roomObj.hasPasscode && !roomObj.unlocked);
  if (passBox) passBox.classList.toggle('hidden', !needsPasscode);
  if (passInput) passInput.value = '';
  if (passErr) passErr.classList.add('hidden');
}

function setupWorkspaceInviteUI() {
  const modal = document.getElementById('inviteShareModal');
  const overlay = document.getElementById('inviteModalOverlay');
  const closeBtn = document.getElementById('inviteModalCloseBtn');
  const urlInput = document.getElementById('inviteShareUrlInput');
  const copyModalBtn = document.getElementById('inviteModalCopyBtn');
  const copiedBanner = document.getElementById('inviteModalCopiedMsg');
  const roomNameEl = document.getElementById('inviteModalRoomName');
  const privacyBadge = document.getElementById('inviteRoomPrivacyBadge');

  const closeModal = () => {
    if (modal) modal.classList.add('hidden');
  };

  const openModal = () => {
    if (!modal) return;
    const active = window.currentCreatedRoom || {};
    if (urlInput) urlInput.value = getActiveRoomInviteUrl();
    if (roomNameEl) roomNameEl.textContent = active.name || 'Gather Space Office';
    if (privacyBadge) privacyBadge.textContent = active.hasPasscode || active.privacy === 'locked' ? 'Locked / Passcode' : 'Public Space';
    if (copiedBanner) copiedBanner.classList.add('hidden');
    modal.classList.remove('hidden');
    if (urlInput) {
      urlInput.focus();
      urlInput.select();
    }
  };

  document.querySelectorAll('.invite-main-btn').forEach((btn) => {
    btn.addEventListener('click', openModal);
  });

  document.querySelectorAll('.invite-link-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const url = getActiveRoomInviteUrl();
      copyTextSafe(url);
      if (typeof showRoomBannerToast === 'function') {
        showRoomBannerToast(`Invite link copied: ${url}`);
      }
      btn.setAttribute('data-copied', 'true');
      setTimeout(() => btn.removeAttribute('data-copied'), 1600);
    });
  });

  if (copyModalBtn) {
    copyModalBtn.addEventListener('click', () => {
      const url = (urlInput && urlInput.value) || getActiveRoomInviteUrl();
      copyTextSafe(url);
      if (copiedBanner) copiedBanner.classList.remove('hidden');
      if (typeof showRoomBannerToast === 'function') {
        showRoomBannerToast(`Invite link copied: ${url}`);
      }
    });
  }

  [overlay, closeBtn].forEach((el) => {
    if (el) el.addEventListener('click', closeModal);
  });
}

window.copyTextSafe = copyTextSafe;
window.getActiveRoomInviteUrl = getActiveRoomInviteUrl;
window.setActiveWorkspaceRoom = setActiveWorkspaceRoom;

window.isLocalOffline = false;

function syncGatherAvatarMenuState() {
  const isOff = !!window.isLocalOffline;
  const userNameEl = document.getElementById('gatherMenuUserName');
  const avatarEl = document.getElementById('gatherMenuAvatar');
  const statusPill = document.getElementById('gatherMenuStatusPill');
  const roomNameEl = document.getElementById('gatherMenuRoomName');
  const offlineTitle = document.getElementById('gatherMenuOfflineTitle');
  const offlineDesc = document.getElementById('gatherMenuOfflineDesc');
  const offlineIcon = document.getElementById('gatherMenuOfflineIcon');
  const offlineDot = document.getElementById('gatherMenuOfflineDot');
  const offlinePill = document.getElementById('offlineStatusPill');
  const offlineOverlay = document.getElementById('offlineMapOverlay');
  const officeScreen = document.getElementById('officeView');

  const displayName = (userNameInput && userNameInput.value.trim()) || 'Quốc Vinh';
  if (userNameEl) userNameEl.textContent = displayName;
  if (avatarEl) {
    const avUrl = window.currentAuthUser && window.currentAuthUser.avatarUrl;
    if (avUrl) {
      avatarEl.innerHTML = '';
      const img = document.createElement('img');
      img.src = avUrl;
      img.alt = displayName;
      img.referrerPolicy = 'no-referrer';
      avatarEl.appendChild(img);
    } else {
      avatarEl.textContent = displayName.charAt(0).toUpperCase() || 'G';
    }
  }

  const panelTitleEl = document.querySelector('#officeView .panel-room-title');
  const activeRoomName = (window.currentCreatedRoom && window.currentCreatedRoom.name)
    || (panelTitleEl && panelTitleEl.textContent.trim())
    || 'Phòng họp của QV';
  if (roomNameEl) roomNameEl.textContent = activeRoomName;

  if (statusPill) {
    statusPill.textContent = isOff ? 'Offline (Tạm ẩn)' : 'Online';
    statusPill.classList.toggle('is-offline', isOff);
  }
  if (offlineTitle) {
    offlineTitle.textContent = isOff ? 'Quay lại Online' : 'Tạm thoát Offline';
  }
  if (offlineDesc) {
    offlineDesc.textContent = isOff
      ? 'Hiển thị rõ nhân vật và kết nối lại trong phòng'
      : 'Làm mờ nhân vật trong map, giữ chỗ để quay lại sau';
  }
  if (offlineIcon) {
    offlineIcon.classList.toggle('is-online-active', isOff);
  }
  if (offlineDot) {
    offlineDot.classList.toggle('is-offline', isOff);
  }
  if (offlinePill) {
    offlinePill.classList.add('hidden');
  }
  if (offlineOverlay) {
    offlineOverlay.classList.toggle('hidden', !isOff);
  }
  if (officeScreen) {
    officeScreen.classList.toggle('is-map-offline', isOff);
  }

  document.querySelectorAll('.dock-logo-btn').forEach((btn) => {
    btn.classList.toggle('is-offline', isOff);
  });
}

function setOfflineMode(nextOffline, options = {}) {
  const isOff = !!nextOffline;
  const changed = window.isLocalOffline !== isOff;
  window.isLocalOffline = isOff;

  if (window.mapEngineInstance && typeof window.mapEngineInstance.setLocalOfflineState === 'function') {
    window.mapEngineInstance.setLocalOfflineState(isOff);
  }

  if (isOff && typeof hideProximityVideoBar === 'function') {
    hideProximityVideoBar(true);
  }

  if (!options.skipEmit && socket && socket.connected) {
    socket.emit('PLAYER_STATUS_UPDATE', { isOffline: isOff });
  }

  syncGatherAvatarMenuState();
  updateOnlineRoster();
  if (typeof window.syncLobbyMusicState === 'function') {
    window.syncLobbyMusicState();
  }

  if (changed && !options.silent && typeof showRoomBannerToast === 'function') {
    showRoomBannerToast(
      isOff
        ? '🌙 Bạn đã tạm chuyển sang Offline (nhân vật được làm mờ trên map).'
        : '🟢 Bạn đã quay lại Online!'
    );
  }
}

async function leaveWorkspaceToRoomSelector() {
  const menu = document.getElementById('gatherAvatarMenu');
  if (menu) menu.classList.add('hidden');
  document.querySelectorAll('.dock-logo-btn').forEach((b) => {
    b.classList.remove('is-menu-open');
    b.setAttribute('aria-expanded', 'false');
  });

  const modal = document.getElementById('inviteShareModal');
  if (modal) modal.classList.add('hidden');

  const panelTitleEl = document.querySelector('#officeView .panel-room-title');
  const active = window.currentCreatedRoom || {};
  const fallbackName = (panelTitleEl && panelTitleEl.textContent.trim()) || 'Phòng họp của QV';
  const roomName = (active.name || fallbackName).trim();
  const roomSlug = active.slug || new URLSearchParams(window.location.search).get('room') || '';
  const roomPreset = active.preset || 'reception';

  try {
    await fetch('/api/rooms/history', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      keepalive: true,
      body: JSON.stringify({
        slug: roomSlug || undefined,
        name: roomName,
        preset: roomPreset,
        leftAction: true
      })
    });
  } catch (_) {}

  setOfflineMode(false, { skipEmit: true, silent: true });

  if (socket && socket.connected) {
    socket.emit('PLAYER_LEAVE');
  }
  if (window.webrtcManager && typeof window.webrtcManager.leaveMeetingRoom === 'function') {
    window.webrtcManager.leaveMeetingRoom();
  }
  if (typeof hideProximityVideoBar === 'function') {
    hideProximityVideoBar(true);
  }
  if (typeof hideMeetingVideoGridUI === 'function') {
    hideMeetingVideoGridUI();
  }
  if (window.mapEngineInstance && typeof window.mapEngineInstance.setRemotePlayers === 'function') {
    window.mapEngineInstance.setRemotePlayers([]);
  }
  if (window.mapEngineInstance && typeof window.mapEngineInstance.resetToDefaultSpawn === 'function') {
    window.mapEngineInstance.resetToDefaultSpawn();
  }

  window.__pendingAutoJoinData = null;
  clearMapSession();
  window.currentCreatedRoom = null;

  switchView('createRoom', { roomSlug: '' });
}

function setupGatherAvatarDropdown() {
  const menu = document.getElementById('gatherAvatarMenu');
  const offlineBtn = document.getElementById('gatherMenuOfflineBtn');
  const leaveRoomBtn = document.getElementById('gatherMenuLeaveRoomBtn');
  const backOnlineBtn = document.getElementById('backOnlineBtn');
  const offlineReturnBtn = document.getElementById('offlineReturnBtn');
  if (!menu) return;

  let currentAnchorBtn = null;

  const closeMenu = () => {
    menu.classList.add('hidden');
    document.querySelectorAll('.dock-logo-btn').forEach((btn) => {
      btn.classList.remove('is-menu-open');
      btn.setAttribute('aria-expanded', 'false');
    });
    currentAnchorBtn = null;
  };

  const openMenu = (anchorBtn) => {
    syncGatherAvatarMenuState();
    const rect = anchorBtn.getBoundingClientRect();
    const topPos = Math.max(10, Math.min(window.innerHeight - 230, rect.top));
    const leftPos = Math.min(window.innerWidth - 310, rect.right + 10);
    menu.style.top = `${topPos}px`;
    menu.style.left = `${leftPos}px`;
    menu.classList.remove('hidden');

    document.querySelectorAll('.dock-logo-btn').forEach((btn) => {
      const isActive = btn === anchorBtn;
      btn.classList.toggle('is-menu-open', isActive);
      btn.setAttribute('aria-expanded', isActive ? 'true' : 'false');
    });
    currentAnchorBtn = anchorBtn;
  };

  document.querySelectorAll('.dock-logo-btn').forEach((btn) => {
    const toggle = (e) => {
      e.stopPropagation();
      if (!menu.classList.contains('hidden') && currentAnchorBtn === btn) {
        closeMenu();
      } else {
        openMenu(btn);
      }
    };
    btn.addEventListener('click', toggle);
    btn.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        toggle(e);
      }
    });
  });

  if (offlineBtn) {
    offlineBtn.addEventListener('click', () => {
      setOfflineMode(!window.isLocalOffline);
      closeMenu();
    });
  }

  if (backOnlineBtn) {
    backOnlineBtn.addEventListener('click', () => {
      setOfflineMode(false);
    });
  }

  if (offlineReturnBtn) {
    offlineReturnBtn.addEventListener('click', () => {
      setOfflineMode(false);
    });
  }

  if (leaveRoomBtn) {
    leaveRoomBtn.addEventListener('click', () => {
      leaveWorkspaceToRoomSelector();
    });
  }

  document.addEventListener('click', (e) => {
    if (menu.classList.contains('hidden')) return;
    if (menu.contains(e.target)) return;
    if (e.target && e.target.closest && e.target.closest('.dock-logo-btn')) return;
    closeMenu();
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !menu.classList.contains('hidden')) {
      closeMenu();
    }
  });
}

window.setOfflineMode = setOfflineMode;
window.leaveWorkspaceToRoomSelector = leaveWorkspaceToRoomSelector;

function setupMockAndUtilityBindings() {
  // Replace inline alert() stubs with clean non-blocking toast feedback
  document.querySelectorAll('.onboarding-card').forEach((card, idx) => {
    card.setAttribute('role', 'button');
    card.setAttribute('tabindex', '0');
    const triggerMsg = () => {
      const msg = idx === 0
        ? '💡 Mẹo onboarding: Chia sẻ link phòng ở nút Invite để đồng đội vào họp ngay.'
        : '🏢 Tham khảo: Nhóm thường họp ở Grand Meeting Hall và vẽ sơ đồ trên Bảng trắng.';
      showRoomBannerToast(msg);
    };
    card.addEventListener('click', triggerMsg);
    card.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        triggerMsg();
      }
    });
  });

  document.querySelectorAll('.connect-google-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      showRoomBannerToast('📅 Lịch đang đồng bộ với tài khoản Google của phiên hiện tại.');
    });
  });

  document.querySelectorAll('.cal-new-meeting-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      showRoomBannerToast('📆 Bạn có thể mời đồng đội họp trực tiếp bằng nút Invite ở thanh bên trái.');
    });
  });

  document.querySelectorAll('.activity-item-card').forEach((card) => {
    card.setAttribute('role', 'button');
    card.setAttribute('tabindex', '0');
    const toggleRead = () => card.classList.toggle('unread');
    card.addEventListener('click', toggleRead);
    card.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        toggleRead();
      }
    });
  });

  // Wire Search dock buttons & Ctrl+K to office people search
  const openSearchFocus = () => {
    if (window.currentActiveView !== 'office') switchView('office');
    setTimeout(() => {
      const input = document.getElementById('peopleSearchInput');
      if (input) {
        input.focus();
        input.select();
      }
    }, 40);
  };
  document.querySelectorAll('.dock-item[title*="Search"] .dock-btn').forEach((btn) => {
    btn.addEventListener('click', openSearchFocus);
  });
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      if (isWorkspaceView(window.currentActiveView)) {
        e.preventDefault();
        openSearchFocus();
      }
    }
  });

  // Wire right-toolbar Locate / Avatar / Menu buttons & dock Settings/Rewards
  const locateBtn = document.querySelector('.widget-right-toolbar .tool-squircle-btn[title="Vị trí"]');
  if (locateBtn) {
    locateBtn.addEventListener('click', () => {
      if (window.mapEngineInstance && window.mapEngineInstance.player) {
        window.mapEngineInstance.camera.x = window.mapEngineInstance.player.x;
        window.mapEngineInstance.camera.y = window.mapEngineInstance.player.y;
        window.mapEngineInstance.clampCamera();
      }
    });
  }
  const avatarBtn = document.querySelector('.widget-right-toolbar .tool-cap-btn[title="Avatar"]');
  if (avatarBtn) {
    avatarBtn.addEventListener('click', () => {
      switchView('prejoin');
    });
  }
  document.querySelectorAll('.dock-item[title="Settings"] .dock-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const micCount = isMicOn ? 'Đang bật' : 'Đang tắt';
      const camCount = isCameraOn ? 'Đang bật' : 'Đang tắt';
      showRoomBannerToast(`⚙️ Thiết bị: Micro (${micCount}) · Camera (${camCount}). Nhấn mũi tên cạnh Mic/Cam để đổi thiết bị.`);
    });
  });
  document.querySelectorAll('.dock-item[title="Rewards"] .dock-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      showRoomBannerToast('🏆 Không gian cộng tác Gather Space — Chúc bạn có buổi họp hiệu quả!');
    });
  });

  // Keyboard activation for clickable non-button list rows (delegated)
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const target = e.target;
    if (!target || !target.matches) return;
    if (target.matches('.channel-item, .online-user-item, .dm-user-item')) {
      e.preventDefault();
      target.click();
    }
  });
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => {
    setupWorkspaceInviteUI();
    setupGatherAvatarDropdown();
    setupMockAndUtilityBindings();
  });
} else {
  setupWorkspaceInviteUI();
  setupGatherAvatarDropdown();
  setupMockAndUtilityBindings();
}

// client/webrtcManager.js
// Quản lý Hội nghị đa phương tiện WebRTC P2P Mesh qua STUN/TURN Server
// Giao thức tầng giao vận: UDP (WebRTC / SRTP) cho Media thời gian thực độ trễ thấp (<100ms)

class WebRTCManager {
  constructor() {
    this.socket = null;
    this.localStream = null;
    this.placeholderStream = null;
    this.placeholderAudioCtx = null;
    this.placeholderOscillator = null;
    this.currentRoomId = null;

    // Quản lý các kết nối P2P Full-Mesh: Map<peerSocketId, RTCPeerConnection>
    this.peers = new Map();
    // Quản lý các luồng Media nhận được: Map<peerSocketId, MediaStream>
    this.remoteStreams = new Map();
    // Hàng đợi ICE Candidate khi gói ICE đến trước Offer/setRemoteDescription
    this.pendingIceCandidates = new Map();
    // Bộ đếm grace period khi kết nối tạm gián đoạn ('disconnected')
    this.disconnectTimers = new Map();
    // WebRTC DataChannel truyền file trực tiếp P2P: Map<peerSocketId, RTCDataChannel>
    this.dataChannels = new Map();
    // Trạng thái truyền/nhận file đang chạy: Map<transferId, object>
    this.activeOutgoingTransfers = new Map();
    this.incomingReassemblers = new Map();
    this._signalingSocket = null;
    this._boundSignalHandlers = null;
    this._rtcConfigLoaded = false;

    // Callbacks giao diện
    this.onStreamAdded = null;
    this.onStreamRemoved = null;
    this.onFileTransferUpdate = null;
    this.onDataChannelStateChange = null;
    this.onTopologyChange = null;

    // Trạng thái TURN & Adaptive Topology (Mesh <-> SFU)
    this.turnConfigured = false;
    this.topologyMode = 'mesh';
    this.sfuManager = (typeof window !== 'undefined' && window.SFUManagerModule)
      ? new window.SFUManagerModule.SFUManager()
      : null;

    // Cấu hình STUN mặc định (được bổ sung TURN từ /api/rtc-config nếu server có cấu hình)
    this.rtcConfig = {
      iceServers: [
        { urls: 'stun:stun.l.google.com:19302' },
        { urls: 'stun:stun1.l.google.com:19302' },
        { urls: 'stun:stun2.l.google.com:19302' }
      ],
      iceTransportPolicy: 'all'
    };
  }

  _emitTopologyChange() {
    if (typeof this.onTopologyChange === 'function') {
      try {
        this.onTopologyChange(this.getTopologyStatus());
      } catch (_) {}
    }
  }

  getTopologyStatus() {
    const sfuStatus = this.sfuManager ? this.sfuManager.getStatus() : {
      mode: 'mesh',
      connected: false,
      sfuEnabled: false,
      sfuUrl: '',
      threshold: 4,
      forceSfu: false,
      fallbackReason: ''
    };
    return {
      mode: this.topologyMode || sfuStatus.mode || 'mesh',
      peerCount: this.peers.size,
      threshold: sfuStatus.threshold,
      sfuEnabled: sfuStatus.sfuEnabled,
      sfuUrl: sfuStatus.sfuUrl,
      forceSfu: sfuStatus.forceSfu,
      fallbackReason: sfuStatus.fallbackReason,
      iceTransportPolicy: (this.rtcConfig && this.rtcConfig.iceTransportPolicy) || 'all',
      turnConfigured: !!this.turnConfigured
    };
  }

  async setIceTransportPolicy(policy = 'all') {
    const nextPolicy = policy === 'relay' ? 'relay' : 'all';
    this.rtcConfig = {
      ...(this.rtcConfig || {}),
      iceTransportPolicy: nextPolicy
    };
    this.peers.forEach((pc) => {
      if (!pc) return;
      try {
        if (typeof pc.setConfiguration === 'function') {
          pc.setConfiguration(this.rtcConfig);
        }
        if (typeof pc.restartIce === 'function') {
          pc.restartIce();
        }
      } catch (err) {
        console.warn('[WebRTC] Could not apply ICE policy on active peer:', err);
      }
    });
    this._emitTopologyChange();
    return this.getTopologyStatus();
  }

  async evaluateTopology(peerCountOverride = null) {
    const activePeers = Number.isFinite(peerCountOverride)
      ? Number(peerCountOverride)
      : (this.peers.size > 0 ? this.peers.size + 1 : 0);

    if (!this.sfuManager) {
      this.topologyMode = 'mesh';
      this._emitTopologyChange();
      return this.getTopologyStatus();
    }

    const desired = this.sfuManager.evaluateMode(activePeers);
    if (desired === 'sfu' && this.currentRoomId) {
      if (!this.sfuManager.connected) {
        const res = await this.sfuManager.connect({
          roomId: this.currentRoomId,
          identity: (this.socket && this.socket.id) || '',
          localStream: this.localStream || this.getOrCreatePlaceholderStream()
        });
        this.topologyMode = res && res.connected ? 'sfu' : 'mesh';
      } else {
        this.topologyMode = 'sfu';
      }
    } else {
      if (this.sfuManager.connected) {
        await this.sfuManager.disconnect();
      }
      this.topologyMode = 'mesh';
    }

    this._emitTopologyChange();
    return this.getTopologyStatus();
  }

  async loadRtcConfig() {
    if (this._rtcConfigLoaded || typeof fetch !== 'function') return;
    this._rtcConfigLoaded = true;
    try {
      const res = await fetch('/api/rtc-config');
      if (!res.ok) return;
      const data = await res.json();
      if (data && Array.isArray(data.iceServers) && data.iceServers.length > 0) {
        this.rtcConfig = {
          iceServers: data.iceServers,
          iceTransportPolicy: data.iceTransportPolicy === 'relay' ? 'relay' : 'all'
        };
      }
      this.turnConfigured = Boolean(data && data.turnConfigured);
      if (this.sfuManager && data && data.sfu) {
        this.sfuManager.configure(data.sfu);
      }
      this._emitTopologyChange();
    } catch (_) {}
  }

  /**
   * Khởi tạo WebRTC Manager gắn với Socket.io client
   */
  init(socket, localStream = null) {
    this.socket = socket;
    this.localStream = localStream;
    this.loadRtcConfig();
    this.setupSignalingListeners();
  }

  _findSenderByKind(pc, kind) {
    if (!pc) return null;
    const senders = pc.getSenders();
    let sender = senders.find(x => x.track && x.track.kind === kind);
    if (!sender && typeof pc.getTransceivers === 'function') {
      const tr = pc.getTransceivers().find(t =>
        (t.sender && t.sender.track && t.sender.track.kind === kind)
        || (t.receiver && t.receiver.track && t.receiver.track.kind === kind)
      );
      if (tr) sender = tr.sender;
    }
    return sender || null;
  }

  async _renegotiatePeer(pc, peerId) {
    if (!pc || !this.socket) return;
    if (pc.signalingState !== 'stable') {
      pc._needsRenegotiation = true;
      return;
    }
    try {
      pc._needsRenegotiation = false;
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      this.socket.emit('SIGNAL_OFFER', {
        targetPeerId: peerId,
        sdp: offer,
        roomId: this.currentRoomId
      });
    } catch (err) {
      console.warn('[WebRTC] Renegotiate offer failed:', err);
    }
  }

  async _applyTrackForPeers(kind, track, fallbackStream = null) {
    if (!track) return;
    const ops = [];
    const targetStream = fallbackStream || this.localStream || this.getOrCreatePlaceholderStream() || new MediaStream([track]);
    this.peers.forEach((pc, peerId) => {
      const sender = this._findSenderByKind(pc, kind);
      if (sender) {
        ops.push(
          sender.replaceTrack(track).catch(async (err) => {
            console.warn(`[WebRTC] replaceTrack ${kind} failed, retrying via addTrack:`, err);
            if (targetStream) {
              pc.addTrack(track, targetStream);
              await this._renegotiatePeer(pc, peerId);
            }
          })
        );
      } else if (targetStream) {
        pc.addTrack(track, targetStream);
        ops.push(this._renegotiatePeer(pc, peerId));
      }
    });
    await Promise.all(ops);
  }

  setLocalStream(stream) {
    this.localStream = stream || null;
    const replacementVideoTrack = stream
      ? stream.getVideoTracks()[0] || null
      : (this.getOrCreatePlaceholderStream()?.getVideoTracks()[0] || null);
    const replacementAudioTrack = stream
      ? stream.getAudioTracks()[0] || null
      : (this.getOrCreatePlaceholderStream()?.getAudioTracks()[0] || null);

    // Cập nhật track mới (hoặc khôi phục placeholder khi tắt cam/mic) cho toàn bộ peer đang kết nối
    if (replacementVideoTrack) {
      this._applyTrackForPeers('video', replacementVideoTrack, stream);
    }
    if (replacementAudioTrack) {
      this._applyTrackForPeers('audio', replacementAudioTrack, stream);
    }
  }

  /**
   * Thay thế video track sang luồng chia sẻ màn hình cho tất cả peer đang kết nối
   */
  async replaceVideoTrackForPeers(videoTrack, stream = null) {
    await this._applyTrackForPeers('video', videoTrack, stream);
  }

  /**
   * Thay thế audio track (khi chia sẻ âm thanh tab/hệ thống hoặc khôi phục mic)
   */
  async replaceAudioTrackForPeers(audioTrack, stream = null) {
    await this._applyTrackForPeers('audio', audioTrack, stream);
  }

  /**
   * Tạo stream giả lập (Canvas 2D + Silent Audio) nếu người dùng chưa mở Camera/Mic
   * Giúp WebRTC vẫn thiết lập được kênh UDP P2P thành công mà không bị crash
   */
  getOrCreatePlaceholderStream() {
    if (this.placeholderStream) return this.placeholderStream;

    try {
      const canvas = document.createElement('canvas');
      canvas.width = 160;
      canvas.height = 120;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = '#38bdf8';
      ctx.font = '12px sans-serif';
      ctx.fillText('No Video', 50, 65);

      const videoTrack = canvas.captureStream(10).getVideoTracks()[0];
      const tracks = videoTrack ? [videoTrack] : [];

      // Tạo dummy audio track bằng Web Audio API (nếu trình duyệt cho phép)
      try {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (AudioCtx) {
          const audioCtx = new AudioCtx();
          const osc = audioCtx.createOscillator();
          const dst = osc.connect(audioCtx.createMediaStreamDestination());
          osc.start();
          this.placeholderAudioCtx = audioCtx;
          this.placeholderOscillator = osc;
          const audioTrack = dst.stream.getAudioTracks()[0];
          if (audioTrack) {
            audioTrack.enabled = false; // mute dummy audio
            tracks.push(audioTrack);
          }
        }
      } catch (_) {}

      this.placeholderStream = new MediaStream(tracks);
      return this.placeholderStream;
    } catch (e) {
      console.warn('[WebRTC] Could not create placeholder stream:', e);
      return null;
    }
  }

  /**
   * Khi bước vào phòng họp: Đánh giá Mesh <-> SFU và thiết lập kết nối
   */
  async joinMeetingRoom(roomId, existingPeers = []) {
    this.currentRoomId = roomId;
    console.log(`[WebRTC] Entering meeting room "${roomId}" with ${existingPeers.length} peer(s)`);

    const status = await this.evaluateTopology(existingPeers.length + 1);
    if (status.mode === 'sfu') {
      return;
    }

    // Đối với nhóm nhỏ (<= threshold) hoặc fallback: Thiết lập P2P Mesh trực tiếp
    existingPeers.forEach(peer => {
      this.createPeerConnection(peer.id, true);
    });
  }

  _clearDisconnectTimer(peerId) {
    const timer = this.disconnectTimers.get(peerId);
    if (timer) {
      clearTimeout(timer);
      this.disconnectTimers.delete(peerId);
    }
  }

  async _flushPendingIce(peerId, pc) {
    const queued = this.pendingIceCandidates.get(peerId);
    if (!queued || queued.length === 0 || !pc) return;
    this.pendingIceCandidates.delete(peerId);
    for (const candidate of queued) {
      try {
        await pc.addIceCandidate(new RTCIceCandidate(candidate));
      } catch (err) {
        console.warn('[WebRTC] Error flushing queued ICE candidate:', err);
      }
    }
  }

  /**
   * Khởi tạo RTCPeerConnection cho 1 Peer cụ thể
   */
  async createPeerConnection(peerId, isInitiator = false) {
    if (this.peers.has(peerId)) {
      return this.peers.get(peerId);
    }

    console.log(`[WebRTC] Creating RTCPeerConnection for Peer: ${peerId} (Initiator: ${isInitiator})`);
    const pc = new RTCPeerConnection(this.rtcConfig);
    this.peers.set(peerId, pc);

    // 0. Thiết lập WebRTC DataChannel cho truyền file P2P trực tiếp (SCTP/UDP)
    const fileChannelLabel = (window.P2PFileTransfer && window.P2PFileTransfer.FILE_CHANNEL_LABEL) || 'file-transfer';
    pc.ondatachannel = (event) => {
      const ch = event && event.channel;
      if (ch && ch.label === fileChannelLabel) {
        this._setupFileDataChannel(peerId, ch);
      }
    };
    if (isInitiator) {
      try {
        const dc = pc.createDataChannel(fileChannelLabel, { ordered: true });
        this._setupFileDataChannel(peerId, dc);
      } catch (err) {
        console.warn('[WebRTC] Could not create initial file DataChannel:', err);
      }
    }

    // 1. Thêm các media track vào kết nối
    const streamToSend = this.localStream || this.getOrCreatePlaceholderStream();
    if (streamToSend) {
      streamToSend.getTracks().forEach(track => {
        pc.addTrack(track, streamToSend);
      });
    }

    // 2. Thu thập ứng viên ICE từ STUN/TURN và gửi qua Signaling
    pc.onicecandidate = (event) => {
      if (event.candidate && this.socket) {
        this.socket.emit('SIGNAL_ICE', {
          targetPeerId: peerId,
          candidate: event.candidate,
          roomId: this.currentRoomId
        });
      }
    };

    // 3. Tiếp nhận luồng Media UDP trực tiếp từ Peer đối diện (ontrack)
    pc.ontrack = (event) => {
      console.log(`[WebRTC] ⚡ Received remote UDP stream from Peer: ${peerId}`);
      const track = event.track;
      let remoteStream = this.remoteStreams.get(peerId);
      if (!remoteStream) {
        remoteStream = new MediaStream();
        this.remoteStreams.set(peerId, remoteStream);
      }
      if (track) {
        remoteStream.getTracks().forEach((existing) => {
          if (existing.kind === track.kind && existing.id !== track.id) {
            remoteStream.removeTrack(existing);
          }
        });
        if (!remoteStream.getTracks().some((t) => t.id === track.id)) {
          remoteStream.addTrack(track);
        }
        track.onunmute = () => {
          if (typeof this.onStreamAdded === 'function') {
            this.onStreamAdded(peerId, remoteStream);
          }
        };
      } else if (event.streams && event.streams[0]) {
        remoteStream = event.streams[0];
        this.remoteStreams.set(peerId, remoteStream);
      }
      if (typeof this.onStreamAdded === 'function') {
        this.onStreamAdded(peerId, remoteStream);
      }
    };

    pc.onsignalingstatechange = () => {
      if (pc.signalingState === 'stable' && pc._needsRenegotiation) {
        this._renegotiatePeer(pc, peerId);
      }
    };

    // Theo dõi trạng thái kết nối kèm grace period & restartIce khi mạng chập chờn
    pc.onconnectionstatechange = () => {
      console.log(`[WebRTC] Peer ${peerId} connection state: ${pc.connectionState}`);
      if (pc.connectionState === 'connected' || pc.connectionState === 'connecting') {
        this._clearDisconnectTimer(peerId);
        return;
      }
      if (pc.connectionState === 'disconnected') {
        if (!this.disconnectTimers.has(peerId)) {
          const timer = setTimeout(() => {
            this.disconnectTimers.delete(peerId);
            const curPc = this.peers.get(peerId);
            if (!curPc) return;
            if (curPc.connectionState === 'disconnected') {
              if (typeof curPc.restartIce === 'function') {
                try { curPc.restartIce(); } catch (_) {}
              }
              const finalTimer = setTimeout(() => {
                this.disconnectTimers.delete(peerId);
                const checkPc = this.peers.get(peerId);
                if (checkPc && (checkPc.connectionState === 'disconnected' || checkPc.connectionState === 'failed' || checkPc.connectionState === 'closed')) {
                  this.removePeer(peerId);
                }
              }, 3500);
              this.disconnectTimers.set(peerId, finalTimer);
            } else if (curPc.connectionState === 'failed' || curPc.connectionState === 'closed') {
              this.removePeer(peerId);
            }
          }, 1200);
          this.disconnectTimers.set(peerId, timer);
        }
        return;
      }
      if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
        this._clearDisconnectTimer(peerId);
        this.removePeer(peerId);
      }
    };

    // 4. Nếu là bên khởi tạo: Tạo SDP Offer và gửi đi
    if (isInitiator) {
      try {
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        console.log(`[WebRTC] Sending SDP Offer to Peer: ${peerId}`);
        this.socket.emit('SIGNAL_OFFER', {
          targetPeerId: peerId,
          sdp: offer,
          roomId: this.currentRoomId
        });
      } catch (err) {
        console.error('[WebRTC] Error creating offer:', err);
      }
    }

    return pc;
  }

  /**
   * Lắng nghe các sự kiện báo hiệu Signaling từ Server qua WebSocket
   */
  setupSignalingListeners() {
    if (!this.socket || this._signalingSocket === this.socket) return;

    // Gỡ listener trên socket cũ nếu khởi tạo lại
    if (this._signalingSocket && this._boundSignalHandlers) {
      const oldSock = this._signalingSocket;
      oldSock.off('SIGNAL_OFFER', this._boundSignalHandlers.onOffer);
      oldSock.off('SIGNAL_ANSWER', this._boundSignalHandlers.onAnswer);
      oldSock.off('SIGNAL_ICE', this._boundSignalHandlers.onIce);
    }

    this._signalingSocket = this.socket;

    const onOffer = async ({ senderPeerId, sdp, roomId }) => {
      console.log(`[WebRTC] Received SDP Offer from Peer: ${senderPeerId}`);
      const pc = await this.createPeerConnection(senderPeerId, false);
      try {
        if (pc.signalingState !== 'stable') {
          const myId = this.socket ? this.socket.id : '';
          const isPolite = !myId || myId < senderPeerId;
          if (!isPolite) {
            return;
          }
          await pc.setLocalDescription({ type: 'rollback' });
        }
        await pc.setRemoteDescription(new RTCSessionDescription(sdp));
        await this._flushPendingIce(senderPeerId, pc);
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        console.log(`[WebRTC] Sending SDP Answer to Peer: ${senderPeerId}`);
        this.socket.emit('SIGNAL_ANSWER', {
          targetPeerId: senderPeerId,
          sdp: answer,
          roomId: roomId || this.currentRoomId
        });
      } catch (err) {
        console.error('[WebRTC] Error handling SDP Offer:', err);
      }
    };

    const onAnswer = async ({ senderPeerId, sdp }) => {
      console.log(`[WebRTC] Received SDP Answer from Peer: ${senderPeerId}`);
      const pc = this.peers.get(senderPeerId);
      if (pc && pc.signalingState === 'have-local-offer') {
        try {
          await pc.setRemoteDescription(new RTCSessionDescription(sdp));
          await this._flushPendingIce(senderPeerId, pc);
        } catch (err) {
          console.error('[WebRTC] Error setting remote description for answer:', err);
        }
      }
    };

    const onIce = async ({ senderPeerId, candidate }) => {
      if (!senderPeerId || !candidate) return;
      const pc = this.peers.get(senderPeerId);
      if (!pc || !pc.remoteDescription || !pc.remoteDescription.type) {
        if (!this.pendingIceCandidates.has(senderPeerId)) {
          this.pendingIceCandidates.set(senderPeerId, []);
        }
        const queue = this.pendingIceCandidates.get(senderPeerId);
        if (queue.length < 64) queue.push(candidate);
        return;
      }
      try {
        await pc.addIceCandidate(new RTCIceCandidate(candidate));
      } catch (err) {
        console.warn('[WebRTC] Error adding ICE candidate:', err);
      }
    };

    this._boundSignalHandlers = { onOffer, onAnswer, onIce };
    this.socket.on('SIGNAL_OFFER', onOffer);
    this.socket.on('SIGNAL_ANSWER', onAnswer);
    this.socket.on('SIGNAL_ICE', onIce);
  }

  _emitFileTransferUpdate(payload) {
    if (typeof this.onFileTransferUpdate === 'function') {
      try {
        this.onFileTransferUpdate(payload);
      } catch (err) {
        console.warn('[WebRTC] onFileTransferUpdate callback error:', err);
      }
    }
  }

  _setupFileDataChannel(peerId, dc) {
    if (!dc) return;
    try {
      dc.binaryType = 'arraybuffer';
    } catch (_) {}

    const existing = this.dataChannels.get(peerId);
    if (!existing || existing.readyState === 'closed' || existing.readyState === 'closing') {
      this.dataChannels.set(peerId, dc);
    }

    dc.onopen = () => {
      this.dataChannels.set(peerId, dc);
      if (typeof this.onDataChannelStateChange === 'function') {
        this.onDataChannelStateChange(peerId, 'open');
      }
    };

    dc.onclose = () => {
      if (this.dataChannels.get(peerId) === dc) {
        this.dataChannels.delete(peerId);
      }
      this._abortTransfersForPeer(peerId, 'Kênh P2P đã đóng');
      if (typeof this.onDataChannelStateChange === 'function') {
        this.onDataChannelStateChange(peerId, 'closed');
      }
    };

    dc.onerror = (err) => {
      console.warn(`[WebRTC] File DataChannel error for ${peerId}:`, err);
    };

    dc.onmessage = (event) => {
      this._handleFileDataChannelMessage(peerId, event.data);
    };
  }

  _handleFileDataChannelMessage(peerId, data) {
    const ft = window.P2PFileTransfer;
    if (!ft) return;

    if (typeof data === 'string') {
      let msg = null;
      try {
        msg = JSON.parse(data);
      } catch (_) {
        return;
      }
      if (!msg || !msg.type) return;

      if (msg.type === 'file-meta') {
        try {
          const reassembler = new ft.P2PFileReassembler(msg);
          this.incomingReassemblers.set(msg.transferId, { peerId, reassembler });
          this._emitFileTransferUpdate({
            transferId: msg.transferId,
            direction: 'receive',
            peerId,
            fileName: reassembler.name,
            fileSize: reassembler.size,
            mimeType: reassembler.mimeType,
            transferredBytes: 0,
            totalBytes: reassembler.size,
            percent: reassembler.size === 0 ? 100 : 0,
            speedBps: 0,
            status: 'receiving'
          });
        } catch (err) {
          console.warn('[WebRTC] Rejected invalid incoming file-meta:', err);
        }
        return;
      }

      if (msg.type === 'file-complete' && msg.transferId) {
        const entry = this.incomingReassemblers.get(msg.transferId);
        if (!entry) return;
        this.incomingReassemblers.delete(msg.transferId);
        try {
          const result = entry.reassembler.complete();
          const blobUrl = (result.blob && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function')
            ? URL.createObjectURL(result.blob)
            : null;
          this._emitFileTransferUpdate({
            transferId: result.transferId,
            direction: 'receive',
            peerId: entry.peerId,
            fileName: result.name,
            fileSize: result.size,
            mimeType: result.mimeType,
            transferredBytes: result.size,
            totalBytes: result.size,
            percent: 100,
            speedBps: 0,
            status: 'completed',
            blobUrl,
            blob: result.blob
          });
        } catch (err) {
          this._emitFileTransferUpdate({
            transferId: msg.transferId,
            direction: 'receive',
            peerId: entry.peerId,
            fileName: entry.reassembler.name,
            fileSize: entry.reassembler.size,
            status: 'error',
            error: err && err.message ? err.message : 'Ghép file thất bại'
          });
        }
        return;
      }

      if (msg.type === 'file-cancel' && msg.transferId) {
        const entry = this.incomingReassemblers.get(msg.transferId);
        if (!entry) return;
        this.incomingReassemblers.delete(msg.transferId);
        this._emitFileTransferUpdate({
          transferId: msg.transferId,
          direction: 'receive',
          peerId: entry.peerId,
          fileName: entry.reassembler.name,
          fileSize: entry.reassembler.size,
          status: 'cancelled',
          error: msg.reason || 'Người gửi đã hủy'
        });
      }
      return;
    }

    // Binary chunk frame (ArrayBuffer / Uint8Array)
    try {
      const decoded = ft.decodeChunkFrame(data);
      const entry = this.incomingReassemblers.get(decoded.transferId);
      if (!entry) return;
      const progress = entry.reassembler.pushChunk(decoded.chunkIndex, decoded.payload);
      this._emitFileTransferUpdate({
        transferId: decoded.transferId,
        direction: 'receive',
        peerId: entry.peerId,
        fileName: entry.reassembler.name,
        fileSize: entry.reassembler.size,
        mimeType: entry.reassembler.mimeType,
        transferredBytes: progress.receivedBytes,
        totalBytes: progress.totalBytes,
        percent: progress.percent,
        speedBps: progress.speedBps,
        status: 'receiving'
      });
    } catch (err) {
      console.warn('[WebRTC] Error processing file chunk:', err);
    }
  }

  _abortTransfersForPeer(peerId, reason = 'Peer đã ngắt kết nối') {
    this.activeOutgoingTransfers.forEach((tx, transferId) => {
      if (tx.peerId === peerId) {
        tx.controller.abort();
        this.activeOutgoingTransfers.delete(transferId);
        this._emitFileTransferUpdate({
          transferId,
          direction: 'send',
          peerId,
          fileName: tx.fileName,
          fileSize: tx.fileSize,
          status: 'cancelled',
          error: reason
        });
      }
    });
    this.incomingReassemblers.forEach((entry, transferId) => {
      if (entry.peerId === peerId) {
        this.incomingReassemblers.delete(transferId);
        this._emitFileTransferUpdate({
          transferId,
          direction: 'receive',
          peerId,
          fileName: entry.reassembler.name,
          fileSize: entry.reassembler.size,
          status: 'cancelled',
          error: reason
        });
      }
    });
  }

  async ensureFileDataChannel(peerId, timeoutMs = 8000) {
    const pc = this.peers.get(peerId);
    if (!pc) {
      throw new Error('Chưa có kết nối WebRTC tới người này');
    }
    let dc = this.dataChannels.get(peerId);
    if (dc && dc.readyState === 'open') {
      return dc;
    }

    const fileChannelLabel = (window.P2PFileTransfer && window.P2PFileTransfer.FILE_CHANNEL_LABEL) || 'file-transfer';
    if (!dc || dc.readyState === 'closed' || dc.readyState === 'closing') {
      dc = pc.createDataChannel(fileChannelLabel, { ordered: true });
      this._setupFileDataChannel(peerId, dc);
      if (pc.signalingState === 'stable') {
        await this._renegotiatePeer(pc, peerId);
      } else {
        pc._needsRenegotiation = true;
      }
    }

    if (dc.readyState === 'open') return dc;

    return new Promise((resolve, reject) => {
      let timer = null;
      const cleanup = () => {
        if (timer) clearTimeout(timer);
        if (typeof dc.removeEventListener === 'function') {
          dc.removeEventListener('open', onOpen);
          dc.removeEventListener('close', onClose);
          dc.removeEventListener('error', onErr);
        }
      };
      const onOpen = () => { cleanup(); resolve(dc); };
      const onClose = () => { cleanup(); reject(new Error('Kênh P2P đã đóng trước khi sẵn sàng')); };
      const onErr = () => { cleanup(); reject(new Error('Lỗi mở kênh P2P DataChannel')); };

      if (typeof dc.addEventListener === 'function') {
        dc.addEventListener('open', onOpen);
        dc.addEventListener('close', onClose);
        dc.addEventListener('error', onErr);
      } else {
        const prevOpen = dc.onopen;
        dc.onopen = (ev) => {
          if (typeof prevOpen === 'function') prevOpen(ev);
          onOpen();
        };
      }

      timer = setTimeout(() => {
        cleanup();
        const latest = this.dataChannels.get(peerId);
        if (latest && latest.readyState === 'open') {
          resolve(latest);
        } else {
          reject(new Error('Hết thời gian chờ kết nối kênh P2P DataChannel'));
        }
      }, timeoutMs);
    });
  }

  async sendFileToPeer(peerId, file) {
    const ft = window.P2PFileTransfer;
    if (!ft) throw new Error('Thiếu module P2PFileTransfer');
    if (!peerId || !file) throw new Error('Thiếu thông tin peer hoặc file');

    const transferId = ft.generateTransferId();
    const controller = new AbortController();
    this.activeOutgoingTransfers.set(transferId, {
      peerId,
      fileName: file.name,
      fileSize: file.size,
      controller
    });

    this._emitFileTransferUpdate({
      transferId,
      direction: 'send',
      peerId,
      fileName: file.name,
      fileSize: file.size,
      mimeType: file.type || 'application/octet-stream',
      transferredBytes: 0,
      totalBytes: file.size,
      percent: 0,
      speedBps: 0,
      status: 'sending'
    });

    try {
      const dc = await this.ensureFileDataChannel(peerId);
      await ft.sendFileOverDataChannel(dc, file, {
        transferId,
        signal: controller.signal,
        onProgress: (p) => {
          this._emitFileTransferUpdate({
            transferId,
            direction: 'send',
            peerId,
            fileName: file.name,
            fileSize: file.size,
            mimeType: file.type || 'application/octet-stream',
            transferredBytes: p.sentBytes,
            totalBytes: p.totalBytes,
            percent: p.percent,
            speedBps: p.speedBps,
            status: 'sending'
          });
        }
      });

      this.activeOutgoingTransfers.delete(transferId);
      this._emitFileTransferUpdate({
        transferId,
        direction: 'send',
        peerId,
        fileName: file.name,
        fileSize: file.size,
        mimeType: file.type || 'application/octet-stream',
        transferredBytes: file.size,
        totalBytes: file.size,
        percent: 100,
        speedBps: 0,
        status: 'completed'
      });
      return transferId;
    } catch (err) {
      this.activeOutgoingTransfers.delete(transferId);
      const isCancelled = controller.signal.aborted || (err && err.message === 'Transfer cancelled');
      this._emitFileTransferUpdate({
        transferId,
        direction: 'send',
        peerId,
        fileName: file.name,
        fileSize: file.size,
        status: isCancelled ? 'cancelled' : 'error',
        error: isCancelled ? 'Đã hủy gửi' : (err && err.message ? err.message : 'Gửi file thất bại')
      });
      throw err;
    }
  }

  async sendFileToPeers(peerIds, file) {
    const uniqueIds = Array.from(new Set((peerIds || []).filter(Boolean)));
    if (uniqueIds.length === 0) {
      throw new Error('Không có đồng nghiệp nào đang kết nối P2P');
    }
    return Promise.allSettled(uniqueIds.map((pid) => this.sendFileToPeer(pid, file)));
  }

  cancelFileTransfer(transferId) {
    const outgoing = this.activeOutgoingTransfers.get(transferId);
    if (outgoing) {
      outgoing.controller.abort();
      this.activeOutgoingTransfers.delete(transferId);
      this._emitFileTransferUpdate({
        transferId,
        direction: 'send',
        peerId: outgoing.peerId,
        fileName: outgoing.fileName,
        fileSize: outgoing.fileSize,
        status: 'cancelled',
        error: 'Đã hủy bởi người gửi'
      });
      return true;
    }
    const incoming = this.incomingReassemblers.get(transferId);
    if (incoming) {
      const dc = this.dataChannels.get(incoming.peerId);
      if (dc && dc.readyState === 'open') {
        try {
          dc.send(JSON.stringify({ type: 'file-cancel', transferId, reason: 'Người nhận đã hủy' }));
        } catch (_) {}
      }
      this.incomingReassemblers.delete(transferId);
      this._emitFileTransferUpdate({
        transferId,
        direction: 'receive',
        peerId: incoming.peerId,
        fileName: incoming.reassembler.name,
        fileSize: incoming.reassembler.size,
        status: 'cancelled',
        error: 'Đã hủy bởi người nhận'
      });
      return true;
    }
    return false;
  }

  /**
   * Xóa 1 peer và giải phóng tài nguyên
   */
  removePeer(peerId) {
    this._clearDisconnectTimer(peerId);
    this.pendingIceCandidates.delete(peerId);
    this._abortTransfersForPeer(peerId, 'Người dùng đã rời kết nối');
    if (this.dataChannels.has(peerId)) {
      const dc = this.dataChannels.get(peerId);
      try {
        dc.onopen = null;
        dc.onclose = null;
        dc.onerror = null;
        dc.onmessage = null;
        dc.close();
      } catch (_) {}
      this.dataChannels.delete(peerId);
    }
    if (this.peers.has(peerId)) {
      const pc = this.peers.get(peerId);
      pc.onconnectionstatechange = null;
      pc.onicecandidate = null;
      pc.ontrack = null;
      pc.ondatachannel = null;
      pc.close();
      this.peers.delete(peerId);
    }
    this.remoteStreams.delete(peerId);
    if (typeof this.onStreamRemoved === 'function') {
      this.onStreamRemoved(peerId);
    }
    this.evaluateTopology().catch(() => {});
  }

  /**
   * Rời phòng họp: Đóng toàn bộ kết nối Mesh/SFU và giải phóng tài nguyên cục bộ
   */
  leaveMeetingRoom() {
    console.log('[WebRTC] Leaving meeting room, closing all P2P connections');
    Array.from(this.peers.keys()).forEach((peerId) => this.removePeer(peerId));
    this.pendingIceCandidates.clear();
    this.currentRoomId = null;
    if (this.sfuManager && this.sfuManager.connected) {
      this.sfuManager.disconnect().catch(() => {});
    }
    this.topologyMode = 'mesh';
    this._emitTopologyChange();

    if (this.placeholderStream) {
      this.placeholderStream.getTracks().forEach((t) => {
        try { t.stop(); } catch (_) {}
      });
      this.placeholderStream = null;
    }
    if (this.placeholderOscillator) {
      try { this.placeholderOscillator.stop(); } catch (_) {}
      this.placeholderOscillator = null;
    }
    if (this.placeholderAudioCtx) {
      try { this.placeholderAudioCtx.close(); } catch (_) {}
      this.placeholderAudioCtx = null;
    }
  }
}

// Global WebRTC Manager instance
window.webrtcManager = new WebRTCManager();

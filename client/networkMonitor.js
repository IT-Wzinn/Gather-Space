// client/networkMonitor.js
// Bộ thu thập và tổng hợp chỉ số mạng thời gian thực (TCP/Socket.io + UDP/WebRTC)

(function (root, factory) {
  const exported = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = exported;
  }
  if (root) {
    root.NetworkMonitorModule = exported;
    root.networkMonitor = new exported.NetworkMonitor();
  }
})(typeof window !== 'undefined' ? window : globalThis, function () {
  class SlidingRateCounter {
    constructor(windowMs = 1000) {
      this.windowMs = Math.max(100, Number(windowMs) || 1000);
      this.timestamps = [];
    }

    _prune(now) {
      const cutoff = now - this.windowMs;
      while (this.timestamps.length > 0 && this.timestamps[0] < cutoff) {
        this.timestamps.shift();
      }
    }

    record(now = Date.now()) {
      this.timestamps.push(now);
      this._prune(now);
    }

    getRate(now = Date.now()) {
      this._prune(now);
      if (this.windowMs === 1000) {
        return this.timestamps.length;
      }
      return Math.round((this.timestamps.length * 1000) / this.windowMs);
    }

    reset() {
      this.timestamps = [];
    }
  }

  function computeRttMs(clientSentAt, receivedAt = Date.now()) {
    if (!Number.isFinite(clientSentAt) || !Number.isFinite(receivedAt)) return null;
    return Math.max(0, Math.round(receivedAt - clientSentAt));
  }

  function classifyPingQuality(rttMs) {
    if (!Number.isFinite(rttMs)) return 'idle';
    if (rttMs < 80) return 'good';
    if (rttMs < 180) return 'fair';
    return 'poor';
  }

  function toStatsArray(stats) {
    if (!stats) return [];
    if (Array.isArray(stats)) return stats;
    if (typeof stats.forEach === 'function') {
      const items = [];
      stats.forEach((val) => items.push(val));
      return items;
    }
    return [];
  }

  /**
   * Tổng hợp chỉ số WebRTC (Bitrate kbps, Jitter ms, Packet Loss %, ICE Candidate Type)
   * từ danh sách các RTCPeerConnection.getStats()
   */
  function aggregateWebRtcStats(peerEntries = [], prevSnapshots = new Map(), nowMs = Date.now()) {
    let totalInboundKbps = 0;
    let totalOutboundKbps = 0;
    let totalPacketsReceived = 0;
    let totalPacketsLost = 0;
    let maxJitterMs = 0;
    let rttSumMs = 0;
    let rttCount = 0;
    let openDataChannels = 0;
    const candidateTypes = new Set();
    const activePeerIds = new Set();

    peerEntries.forEach((entry) => {
      if (!entry || !entry.peerId) return;
      activePeerIds.add(entry.peerId);
      if (entry.dataChannelState === 'open') {
        openDataChannels += 1;
      }

      const items = toStatsArray(entry.stats);
      const byId = new Map();
      items.forEach((s) => {
        if (s && s.id) byId.set(s.id, s);
      });

      let peerBytesRecv = 0;
      let peerBytesSent = 0;
      let nominatedPair = null;

      items.forEach((s) => {
        if (!s || !s.type) return;

        if (s.type === 'inbound-rtp' && !s.isRemote) {
          if (Number.isFinite(s.bytesReceived)) peerBytesRecv += s.bytesReceived;
          if (Number.isFinite(s.packetsReceived)) totalPacketsReceived += s.packetsReceived;
          if (Number.isFinite(s.packetsLost) && s.packetsLost > 0) totalPacketsLost += s.packetsLost;
          if (Number.isFinite(s.jitter)) {
            const jMs = s.jitter * 1000;
            if (jMs > maxJitterMs) maxJitterMs = jMs;
          }
        } else if (s.type === 'outbound-rtp' && !s.isRemote) {
          if (Number.isFinite(s.bytesSent)) peerBytesSent += s.bytesSent;
        } else if (s.type === 'candidate-pair') {
          if (s.nominated || (s.state === 'succeeded' && !nominatedPair)) {
            nominatedPair = s;
          }
        }
      });

      if (nominatedPair) {
        if (Number.isFinite(nominatedPair.currentRoundTripTime)) {
          rttSumMs += nominatedPair.currentRoundTripTime * 1000;
          rttCount += 1;
        }
        const localCand = nominatedPair.localCandidateId ? byId.get(nominatedPair.localCandidateId) : null;
        const remoteCand = nominatedPair.remoteCandidateId ? byId.get(nominatedPair.remoteCandidateId) : null;
        const chosenType = (localCand && localCand.candidateType) || (remoteCand && remoteCand.candidateType);
        if (chosenType) candidateTypes.add(chosenType);
      }

      const prev = prevSnapshots.get(entry.peerId);
      if (prev && nowMs > prev.timestamp) {
        const elapsedSec = (nowMs - prev.timestamp) / 1000;
        const deltaRecv = Math.max(0, peerBytesRecv - prev.bytesRecv);
        const deltaSent = Math.max(0, peerBytesSent - prev.bytesSent);
        totalInboundKbps += (deltaRecv * 8) / elapsedSec / 1000;
        totalOutboundKbps += (deltaSent * 8) / elapsedSec / 1000;
      }

      prevSnapshots.set(entry.peerId, {
        timestamp: nowMs,
        bytesRecv: peerBytesRecv,
        bytesSent: peerBytesSent
      });
    });

    // Dọn snapshot các peer đã rời kết nối
    Array.from(prevSnapshots.keys()).forEach((pid) => {
      if (!activePeerIds.has(pid)) {
        prevSnapshots.delete(pid);
      }
    });

    const totalPackets = totalPacketsReceived + totalPacketsLost;
    const packetLossPct = totalPackets > 0
      ? Number(((totalPacketsLost / totalPackets) * 100).toFixed(2))
      : 0;

    return {
      peerCount: peerEntries.length,
      openDataChannels,
      inboundKbps: Math.round(totalInboundKbps),
      outboundKbps: Math.round(totalOutboundKbps),
      jitterMs: Number(maxJitterMs.toFixed(1)),
      packetsLost: totalPacketsLost,
      packetLossPct,
      webrtcRttMs: rttCount > 0 ? Math.round(rttSumMs / rttCount) : null,
      iceType: candidateTypes.size > 0 ? Array.from(candidateTypes).join(' / ') : 'none'
    };
  }

  class NetworkMonitor {
    constructor() {
      this.socket = null;
      this.webrtcManager = null;
      this.hudOpen = false;
      this.rttMs = null;
      this.lastPingAt = 0;

      this.txCounter = new SlidingRateCounter(1000);
      this.rxCounter = new SlidingRateCounter(1000);
      this.moveCounter = new SlidingRateCounter(1000);

      this.prevWebRtcSnapshots = new Map();
      this.webrtcStats = aggregateWebRtcStats([], this.prevWebRtcSnapshots);

      this._pingTimer = null;
      this._hudStatsTimer = null;
      this._listeners = new Set();
    }

    onUpdate(fn) {
      if (typeof fn !== 'function') return () => {};
      this._listeners.add(fn);
      return () => this._listeners.delete(fn);
    }

    _notify() {
      const snap = this.getSnapshot();
      this._listeners.forEach((fn) => {
        try {
          fn(snap);
        } catch (_) {}
      });
    }

    attachSocket(socket) {
      if (!socket || this.socket === socket) return;
      this.socket = socket;

      if (!socket.__netMonitorWrapped && typeof socket.emit === 'function') {
        const origEmit = socket.emit.bind(socket);
        socket.emit = (...args) => {
          const eventName = args[0];
          if (eventName && eventName !== 'NET_PING') {
            const now = Date.now();
            this.txCounter.record(now);
            if (eventName === 'PLAYER_MOVE') {
              this.moveCounter.record(now);
            }
          }
          return origEmit(...args);
        };
        socket.__netMonitorWrapped = true;
      }

      if (typeof socket.onAny === 'function' && !socket.__netMonitorRxBound) {
        socket.onAny(() => {
          this.rxCounter.record(Date.now());
        });
        socket.__netMonitorRxBound = true;
      }

      socket.on('connect', () => {
        this.measurePing();
        this._notify();
      });

      socket.on('disconnect', () => {
        this.rttMs = null;
        this._notify();
      });

      this._startPingLoop();
    }

    setWebRTCManager(manager) {
      this.webrtcManager = manager || null;
    }

    _startPingLoop() {
      if (this._pingTimer) return;
      this._pingTimer = setInterval(() => {
        if (this.socket && this.socket.connected) {
          this.measurePing();
        }
      }, 2000);
      if (this.socket && this.socket.connected) {
        this.measurePing();
      }
    }

    measurePing() {
      if (!this.socket || !this.socket.connected) return;
      const sentAt = (typeof performance !== 'undefined' && typeof performance.now === 'function')
        ? performance.now()
        : Date.now();

      this.socket.emit('NET_PING', { clientSentAt: sentAt }, (res) => {
        const now = (typeof performance !== 'undefined' && typeof performance.now === 'function')
          ? performance.now()
          : Date.now();
        const origin = res && Number.isFinite(res.clientSentAt) ? res.clientSentAt : sentAt;
        this.rttMs = computeRttMs(origin, now);
        this.lastPingAt = Date.now();
        this._notify();
      });
    }

    async pollWebRtcStats() {
      if (!this.webrtcManager || !this.webrtcManager.peers || this.webrtcManager.peers.size === 0) {
        this.webrtcStats = aggregateWebRtcStats([], this.prevWebRtcSnapshots);
        return this.webrtcStats;
      }

      const entries = [];
      const tasks = [];
      this.webrtcManager.peers.forEach((pc, peerId) => {
        if (!pc || typeof pc.getStats !== 'function') return;
        const dc = this.webrtcManager.dataChannels ? this.webrtcManager.dataChannels.get(peerId) : null;
        const dcState = dc ? dc.readyState : 'none';
        tasks.push(
          pc.getStats()
            .then((stats) => entries.push({ peerId, stats, dataChannelState: dcState }))
            .catch(() => {})
        );
      });

      await Promise.all(tasks);
      this.webrtcStats = aggregateWebRtcStats(entries, this.prevWebRtcSnapshots, Date.now());
      return this.webrtcStats;
    }

    setHudOpen(open) {
      const next = !!open;
      if (this.hudOpen === next) return;
      this.hudOpen = next;

      if (this._hudStatsTimer) {
        clearInterval(this._hudStatsTimer);
        this._hudStatsTimer = null;
      }

      if (this.hudOpen) {
        if (this.socket && this.socket.connected) {
          this.measurePing();
        }
        this.pollWebRtcStats().then(() => this._notify());
        this._hudStatsTimer = setInterval(async () => {
          if (!this.hudOpen) return;
          if (this.socket && this.socket.connected) {
            this.measurePing();
          }
          await this.pollWebRtcStats();
          this._notify();
        }, 1000);
      } else {
        // Ngưng polling getStats() ngay khi đóng HUD để tiết kiệm tài nguyên
        this.prevWebRtcSnapshots.clear();
        this._notify();
      }
    }

    getTransportName() {
      try {
        if (!this.socket || !this.socket.connected) return 'offline';
        return (this.socket.io && this.socket.io.engine && this.socket.io.engine.transport && this.socket.io.engine.transport.name) || 'websocket';
      } catch (_) {
        return 'unknown';
      }
    }

    getSnapshot() {
      const now = Date.now();
      const topology = (this.webrtcManager && typeof this.webrtcManager.getTopologyStatus === 'function')
        ? this.webrtcManager.getTopologyStatus()
        : {
          mode: 'mesh',
          threshold: 4,
          sfuEnabled: false,
          iceTransportPolicy: 'all',
          turnConfigured: false
        };
      return {
        hudOpen: this.hudOpen,
        connected: !!(this.socket && this.socket.connected),
        transport: this.getTransportName(),
        rttMs: this.rttMs,
        quality: classifyPingQuality(this.rttMs),
        txPerSec: this.txCounter.getRate(now),
        rxPerSec: this.rxCounter.getRate(now),
        moveHz: this.moveCounter.getRate(now),
        webrtc: { ...this.webrtcStats },
        topology
      };
    }

    destroy() {
      if (this._pingTimer) {
        clearInterval(this._pingTimer);
        this._pingTimer = null;
      }
      if (this._hudStatsTimer) {
        clearInterval(this._hudStatsTimer);
        this._hudStatsTimer = null;
      }
      this.hudOpen = false;
    }
  }

  return {
    SlidingRateCounter,
    computeRttMs,
    classifyPingQuality,
    aggregateWebRtcStats,
    NetworkMonitor
  };
});

// client/sfuManager.js
// Lớp thích ứng Adaptive Topology (P2P Full Mesh <-> SFU 1-Up, N-Down) cho Gather Space

(function (root, factory) {
  const exported = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = exported;
  }
  if (root) {
    root.SFUManagerModule = exported;
  }
})(typeof window !== 'undefined' ? window : globalThis, function () {
  const DEFAULT_SFU_THRESHOLD = 4;

  function decideClientTopology({
    peerCount = 0,
    sfuEnabled = false,
    threshold = DEFAULT_SFU_THRESHOLD,
    forceSfu = false
  } = {}) {
    if (!sfuEnabled) return 'mesh';
    const safeThreshold = Math.max(2, Number(threshold) || DEFAULT_SFU_THRESHOLD);
    if (forceSfu || Number(peerCount) > safeThreshold) {
      return 'sfu';
    }
    return 'mesh';
  }

  class SFUManager {
    constructor() {
      this.config = {
        enabled: false,
        url: '',
        threshold: DEFAULT_SFU_THRESHOLD,
        forceSfu: false
      };
      this.activeMode = 'mesh';
      this.connected = false;
      this.roomId = null;
      this.livekitRoom = null;
      this.remoteStreams = new Map();
      this.fallbackReason = '';
      this.onStreamAdded = null;
      this.onStreamRemoved = null;
    }

    configure(sfuConfig = {}) {
      this.config = {
        enabled: Boolean(sfuConfig && sfuConfig.enabled && sfuConfig.url),
        url: String((sfuConfig && sfuConfig.url) || ''),
        threshold: Math.max(2, Number(sfuConfig && sfuConfig.threshold) || DEFAULT_SFU_THRESHOLD),
        forceSfu: Boolean(sfuConfig && sfuConfig.forceSfu)
      };
      if (!this.config.enabled) {
        this.fallbackReason = 'SFU chưa bật; sử dụng P2P Mesh';
      } else {
        this.fallbackReason = '';
      }
    }

    evaluateMode(peerCount) {
      return decideClientTopology({
        peerCount,
        sfuEnabled: this.config.enabled,
        threshold: this.config.threshold,
        forceSfu: this.config.forceSfu
      });
    }

    async connect({ roomId, peerName = 'Member', identity = '', localStream = null } = {}) {
      if (!roomId || !this.config.enabled) {
        this.activeMode = 'mesh';
        this.connected = false;
        this.fallbackReason = 'SFU chưa cấu hình; fallback P2P Mesh';
        return { connected: false, mode: 'mesh', fallback: true, reason: this.fallbackReason };
      }

      try {
        const res = await fetch('/api/sfu/token', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ roomId, peerName, identity })
        });
        if (!res.ok) {
          throw new Error(`SFU token HTTP ${res.status}`);
        }
        const data = await res.json();
        if (!data || !data.sfuEnabled || !data.token || !data.url) {
          this.activeMode = 'mesh';
          this.connected = false;
          this.fallbackReason = (data && data.reason) || 'SFU chưa sẵn sàng; fallback P2P Mesh';
          return { connected: false, mode: 'mesh', fallback: true, reason: this.fallbackReason };
        }

        const lk = typeof window !== 'undefined' ? window.LivekitClient : null;
        if (!lk || typeof lk.Room !== 'function') {
          this.activeMode = 'mesh';
          this.connected = false;
          this.fallbackReason = 'LiveKit SDK chưa nạp; fallback P2P Mesh';
          return { connected: false, mode: 'mesh', fallback: true, reason: this.fallbackReason };
        }

        const room = new lk.Room({ adaptiveStream: true, dynacast: true });
        room.on('trackSubscribed', (track, _pub, participant) => {
          const pid = participant && participant.identity;
          if (!pid || !track || !track.mediaStreamTrack) return;
          let ms = this.remoteStreams.get(pid);
          if (!ms && typeof MediaStream !== 'undefined') {
            ms = new MediaStream();
            this.remoteStreams.set(pid, ms);
          }
          if (ms) {
            ms.addTrack(track.mediaStreamTrack);
            if (typeof this.onStreamAdded === 'function') {
              this.onStreamAdded(pid, ms);
            }
          }
        });
        room.on('participantDisconnected', (participant) => {
          const pid = participant && participant.identity;
          if (pid) {
            this.remoteStreams.delete(pid);
            if (typeof this.onStreamRemoved === 'function') {
              this.onStreamRemoved(pid);
            }
          }
        });

        await room.connect(data.url, data.token);
        if (localStream && typeof localStream.getTracks === 'function') {
          for (const track of localStream.getTracks()) {
            await room.localParticipant.publishTrack(track);
          }
        }

        this.livekitRoom = room;
        this.roomId = roomId;
        this.connected = true;
        this.activeMode = 'sfu';
        this.fallbackReason = '';
        return { connected: true, mode: 'sfu', fallback: false };
      } catch (err) {
        this.activeMode = 'mesh';
        this.connected = false;
        this.fallbackReason = (err && err.message) ? `SFU offline (${err.message}) -> P2P Mesh` : 'Fallback P2P Mesh';
        return { connected: false, mode: 'mesh', fallback: true, reason: this.fallbackReason };
      }
    }

    async disconnect() {
      if (this.livekitRoom) {
        try {
          await this.livekitRoom.disconnect();
        } catch (_) {}
        this.livekitRoom = null;
      }
      this.remoteStreams.clear();
      this.connected = false;
      this.roomId = null;
      this.activeMode = 'mesh';
    }

    getStatus() {
      return {
        mode: this.activeMode,
        connected: this.connected,
        sfuEnabled: this.config.enabled,
        sfuUrl: this.config.url,
        threshold: this.config.threshold,
        forceSfu: this.config.forceSfu,
        fallbackReason: this.fallbackReason
      };
    }
  }

  return {
    DEFAULT_SFU_THRESHOLD,
    decideClientTopology,
    SFUManager
  };
});

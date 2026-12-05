// server/core/worldState.js
// Quản lý Trạng thái Thế giới tập trung (World State) trong RAM
// Hỗ trợ gắn instanceId và đồng bộ trạng thái liên node qua Redis Pub/Sub

const crypto = require('node:crypto');

class WorldState {
  constructor() {
    this.players = new Map(); // Key: socket.id -> Value: Player Object
    this.instanceId = process.env.INSTANCE_ID
      ? String(process.env.INSTANCE_ID).trim()
      : `node_${process.pid}_${crypto.randomBytes(2).toString('hex')}`;
    this.syncHandler = null;
  }

  setInstanceId(id) {
    if (id && typeof id === 'string') {
      this.instanceId = id.trim();
    }
  }

  setSyncHandler(handler) {
    this.syncHandler = typeof handler === 'function' ? handler : null;
  }

  _emitSync(evt) {
    if (!this.syncHandler || !evt) return;
    try {
      this.syncHandler({
        ...evt,
        instanceId: this.instanceId,
        sentAt: Date.now()
      });
    } catch (_) {}
  }

  /**
   * Trả về điểm spawn cố định và đồng nhất tại Sảnh Lễ Tân cho tất cả người chơi
   */
  findAvailableSpawnPosition() {
    const TILE = 32;
    const WORLD_OFFSET_TILES = 7; // +7 tiles margin around expanded campus perimeter
    return {
      x: (54 + WORLD_OFFSET_TILES) * TILE, // 1952
      y: (69 + WORLD_OFFSET_TILES) * TILE  // 2432
    };
  }

  /**
   * Thêm người chơi mới vào World State
   */
  addPlayer(socketId, data = {}) {
    const spaceId = String(data.spaceId || 'default-office').trim() || 'default-office';
    const roomPreset = String(data.roomPreset || 'reception').trim() || 'reception';
    const spawnPos = this.findAvailableSpawnPosition();
    const player = {
      id: socketId,
      instanceId: this.instanceId,
      clientUid: typeof data.clientUid === 'string' ? data.clientUid.trim().slice(0, 48) : '',
      spaceId,
      roomPreset,
      name: data.name || 'Lữ Quốc Vinh',
      email: String(data.email || '').trim().toLowerCase(),
      avatarUrl: String(data.avatarUrl || '').trim(),
      characterId: data.characterId || 'char_1',
      sprite: data.sprite || 'assets/characters/char_1_dev.png',
      x: spawnPos.x,
      y: spawnPos.y,
      direction: 'up',
      isMoving: false,
      isSitting: false,
      seatId: null,
      currentRoom: 'reception',
      isCallLocked: false,
      callLockedWith: null,
      lockedWithIds: [],
      isCameraOn: !!data.isCameraOn,
      isOffline: !!data.isOffline,
      joinedAt: Date.now()
    };
    this.players.set(socketId, player);
    if (!player.isNpc) {
      this._emitSync({ type: 'upsert', player: { ...player } });
    }
    return player;
  }

  /**
   * Xóa người chơi khi thoát hoặc rớt mạng
   */
  removePlayer(socketId) {
    const player = this.players.get(socketId);
    if (player) {
      this.players.delete(socketId);
      if (!player.isNpc && player.instanceId === this.instanceId) {
        this._emitSync({ type: 'remove', playerId: socketId });
      }
      return player;
    }
    return null;
  }

  /**
   * Lấy thông tin 1 người chơi
   */
  getPlayer(socketId) {
    return this.players.get(socketId) || null;
  }

  /**
   * Cập nhật vị trí và trạng thái di chuyển
   */
  updatePlayerPosition(socketId, movementData) {
    const player = this.players.get(socketId);
    if (!player) return null;

    if (typeof movementData.x === 'number') player.x = movementData.x;
    if (typeof movementData.y === 'number') player.y = movementData.y;
    if (movementData.direction) player.direction = movementData.direction;
    if (typeof movementData.isMoving === 'boolean') player.isMoving = movementData.isMoving;
    if (typeof movementData.isSitting === 'boolean') player.isSitting = movementData.isSitting;
    if (movementData.seatId !== undefined) player.seatId = movementData.seatId;
    if (movementData.currentRoom !== undefined) player.currentRoom = movementData.currentRoom;

    if (!player.isNpc && player.instanceId === this.instanceId) {
      this._emitSync({
        type: 'move',
        playerId: socketId,
        movement: {
          x: player.x,
          y: player.y,
          direction: player.direction,
          isMoving: player.isMoving,
          isSitting: player.isSitting,
          seatId: player.seatId,
          currentRoom: player.currentRoom
        }
      });
    }

    return player;
  }

  /**
   * Áp dụng sự kiện đồng bộ từ một Server Instance khác qua Redis Pub/Sub
   */
  applyRemoteSyncEvent(evt) {
    if (!evt || typeof evt !== 'object' || !evt.type) return { applied: false, pruned: [] };
    if (evt.instanceId && evt.instanceId === this.instanceId) {
      return { applied: false, pruned: [] };
    }

    if (evt.type === 'upsert' && evt.player && evt.player.id) {
      this.players.set(evt.player.id, {
        ...evt.player,
        instanceId: evt.instanceId || evt.player.instanceId || 'remote'
      });
      return { applied: true, pruned: [] };
    }

    if (evt.type === 'move' && evt.playerId && evt.movement) {
      const target = this.players.get(evt.playerId);
      if (!target) return { applied: false, pruned: [] };
      const m = evt.movement;
      if (typeof m.x === 'number') target.x = m.x;
      if (typeof m.y === 'number') target.y = m.y;
      if (m.direction) target.direction = m.direction;
      if (typeof m.isMoving === 'boolean') target.isMoving = m.isMoving;
      if (typeof m.isSitting === 'boolean') target.isSitting = m.isSitting;
      if (m.seatId !== undefined) target.seatId = m.seatId;
      if (m.currentRoom !== undefined) target.currentRoom = m.currentRoom;
      return { applied: true, pruned: [] };
    }

    if (evt.type === 'remove' && evt.playerId) {
      const existing = this.players.get(evt.playerId);
      if (existing && existing.instanceId !== this.instanceId) {
        this.players.delete(evt.playerId);
        return { applied: true, pruned: [existing] };
      }
      return { applied: false, pruned: [] };
    }

    if (evt.type === 'instance_down' && evt.instanceId) {
      const pruned = this.pruneInstance(evt.instanceId);
      return { applied: pruned.length > 0, pruned };
    }

    return { applied: false, pruned: [] };
  }

  /**
   * Dọn toàn bộ player thuộc một node instance khác khi node đó tắt/mất kết nối
   */
  pruneInstance(remoteInstanceId) {
    if (!remoteInstanceId || remoteInstanceId === this.instanceId) return [];
    const removed = [];
    for (const [id, player] of this.players.entries()) {
      if (player && !player.isNpc && player.instanceId === remoteInstanceId) {
        this.players.delete(id);
        removed.push(player);
      }
    }
    return removed;
  }

  getLocalHumanPlayers() {
    return Array.from(this.players.values()).filter(
      (p) => p && !p.isNpc && p.instanceId === this.instanceId
    );
  }

  /**
   * Lấy toàn bộ danh sách người chơi trực tuyến
   */
  getAllPlayers() {
    return Array.from(this.players.values());
  }

  /**
   * Lấy danh sách những người chơi khác (loại trừ socketId gọi tới)
   */
  getOtherPlayers(excludeSocketId, spaceId = 'default-office') {
    const targetSpace = String(spaceId || 'default-office').trim() || 'default-office';
    return Array.from(this.players.values()).filter(
      p => p.id !== excludeSocketId && (p.isNpc || (p.spaceId || 'default-office') === targetSpace)
    );
  }

  /**
   * Đếm tổng số người chơi online (chỉ tính người thật)
   */
  getOnlineCount() {
    return this.getHumanCount();
  }

  getHumanCount() {
    let count = 0;
    for (const p of this.players.values()) {
      if (!p.isNpc) count++;
    }
    return count;
  }
}

module.exports = new WorldState();
module.exports.WorldState = WorldState;

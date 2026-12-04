// server/core/worldState.js
// Quản lý Trạng thái Thế giới tập trung (World State) trong RAM

class WorldState {
  constructor() {
    this.players = new Map(); // Key: socket.id -> Value: Player Object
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
    return player;
  }

  /**
   * Xóa người chơi khi thoát hoặc rớt mạng
   */
  removePlayer(socketId) {
    const player = this.players.get(socketId);
    if (player) {
      this.players.delete(socketId);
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

    return player;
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

// Singleton World State
const worldState = new WorldState();
module.exports = worldState;

// server/database/db.js
// Tầng Lưu trữ Dữ liệu Bền vững (Persistence Layer) sử dụng File-based JSON Database

const fs = require('fs');
const path = require('path');

const DB_FILE = path.join(__dirname, 'data.json');

// Cấu trúc dữ liệu khởi tạo
const DEFAULT_SCHEMA = {
  users: {},
  accounts: {},
  rooms: {},
  chat_history: []
};

class Database {
  constructor() {
    this.data = this.loadData();
  }

  loadData() {
    try {
      if (fs.existsSync(DB_FILE)) {
        const raw = fs.readFileSync(DB_FILE, 'utf8');
        const parsed = JSON.parse(raw);
        if (!parsed.accounts) parsed.accounts = {};
        if (!parsed.users) parsed.users = {};
        if (!parsed.rooms) parsed.rooms = JSON.parse(JSON.stringify(DEFAULT_SCHEMA.rooms));
        if (!parsed.chat_history) parsed.chat_history = [];
        return parsed;
      }
    } catch (err) {
      console.warn('[Database] Could not read database file, initializing default:', err.message);
    }

    // Ghi khởi tạo nếu chưa có file
    this.saveData(DEFAULT_SCHEMA);
    return JSON.parse(JSON.stringify(DEFAULT_SCHEMA));
  }

  saveData(data = this.data) {
    try {
      const dir = path.dirname(DB_FILE);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      fs.writeFileSync(DB_FILE, JSON.stringify(data, null, 2), 'utf8');
    } catch (err) {
      console.error('[Database] Failed to write database file:', err);
    }
  }

  // --- Users Collection ---
  saveUser(userData) {
    if (!userData || !userData.name) return null;
    const key = userData.name.trim().toLowerCase();
    this.data.users[key] = {
      name: userData.name.trim(),
      characterId: userData.characterId || 'char_1',
      lastSeen: Date.now()
    };
    this.saveData();
    return this.data.users[key];
  }

  getUser(name) {
    if (!name) return null;
    return this.data.users[name.trim().toLowerCase()] || null;
  }

  // --- Persistent Auth Accounts Collection ---
  upsertGoogleAccount(profile) {
    if (!profile) return null;
    if (!this.data.accounts) this.data.accounts = {};
    const normEmail = String(profile.email || '').trim().toLowerCase();
    const normSub = String(profile.sub || '').trim();
    const key = normSub ? `google:${normSub}` : `email:${normEmail || String(profile.name || '').trim().toLowerCase()}`;
    if (!key || key === 'email:') return null;

    const now = Date.now();
    const existing = this.data.accounts[key];
    const record = {
      id: (existing && existing.id) || `acc_${now.toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
      key,
      provider: 'google',
      googleSub: normSub || (existing && existing.googleSub) || '',
      name: String(profile.name || (existing && existing.name) || normEmail || 'Google User').trim().slice(0, 64),
      givenName: String(profile.givenName || (existing && existing.givenName) || '').trim().slice(0, 32),
      familyName: String(profile.familyName || (existing && existing.familyName) || '').trim().slice(0, 32),
      email: normEmail || (existing && existing.email) || '',
      emailVerified: Boolean(profile.emailVerified),
      isDemo: Boolean(profile.isDemo),
      avatarUrl: typeof profile.avatarUrl === 'string' && /^https?:\/\//i.test(profile.avatarUrl)
        ? profile.avatarUrl
        : ((existing && existing.avatarUrl) || ''),
      createdAt: (existing && existing.createdAt) || now,
      lastLoginAt: now,
      loginCount: ((existing && existing.loginCount) || 0) + 1
    };

    this.data.accounts[key] = record;
    this.saveData();
    return record;
  }

  getAccountByKey(key) {
    if (!key || !this.data.accounts) return null;
    return this.data.accounts[key] || null;
  }

  createLocalAccount({ username, email, passwordHash, passwordSalt }) {
    if (!username || !passwordHash || !passwordSalt) return null;
    if (!this.data.accounts) this.data.accounts = {};
    const normUser = String(username).trim().toLowerCase();
    const key = `local:${normUser}`;
    if (this.data.accounts[key]) {
      return { conflict: true };
    }
    const now = Date.now();
    const record = {
      id: `loc_${now.toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
      key,
      provider: 'local',
      username: normUser,
      name: String(username).trim().slice(0, 48),
      email: email || `${normUser.replace(/[^a-z0-9._-]/g, '') || 'user'}@gatherspace.local`,
      emailVerified: false,
      isDemo: false,
      avatarUrl: '',
      passwordHash,
      passwordSalt,
      createdAt: now,
      lastLoginAt: now,
      loginCount: 1
    };
    this.data.accounts[key] = record;
    this.saveData();
    return record;
  }

  // --- Chat History Collection ---
  saveChatMessage(message) {
    if (!message || !message.text) return null;
    const msgRecord = {
      id: message.id || `msg_${Date.now()}`,
      senderName: message.senderName || 'Anonymous',
      text: message.text,
      scope: message.scope || 'everyone',
      spaceId: message.spaceId || 'default-office',
      timestamp: message.timestamp || Date.now()
    };
    this.data.chat_history.push(msgRecord);

    // Giữ tối đa 500 tin nhắn gần nhất để tối ưu dung lượng
    if (this.data.chat_history.length > 500) {
      this.data.chat_history.shift();
    }

    this.saveData();
    return msgRecord;
  }

  getRecentChatMessages(limit = 50, spaceId = 'default-office') {
    const filtered = (this.data.chat_history || []).filter(
      (m) => (m.spaceId || 'default-office') === spaceId
    );
    return filtered.slice(-limit);
  }

  // --- Rooms Collection ---
  _sanitizeRoomPublic(room) {
    if (!room) return null;
    const { passcode, ...rest } = room;
    return {
      ...rest,
      hasPasscode: Boolean(passcode)
    };
  }

  _slugifyRoom(raw) {
    return String(raw || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/đ/gi, 'd')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48);
  }

  getRooms() {
    return Object.values(this.data.rooms || {}).map((r) => this._sanitizeRoomPublic(r));
  }

  getRoom(slugOrId) {
    const key = this._slugifyRoom(slugOrId);
    if (!key || !this.data.rooms) return null;
    if (this.data.rooms[key]) return this._sanitizeRoomPublic(this.data.rooms[key]);
    const rawKey = String(slugOrId || '').trim();
    return this.data.rooms[rawKey] ? this._sanitizeRoomPublic(this.data.rooms[rawKey]) : null;
  }

  _buildRoomRecord(slug, payload = {}, existing = null) {
    const ALLOWED_PRESETS = ['boardroom', 'coworking', 'cafe', 'zen', 'reception'];
    const ALLOWED_CAPACITIES = [5, 15, 50, 100];
    const name = String(payload.name || (existing && existing.name) || '').trim().slice(0, 64);
    const privacy = payload.privacy === 'locked' ? 'locked' : 'public';
    const nextPass = String(payload.passcode || '').trim().slice(0, 32);
    const passcode = privacy === 'locked'
      ? (nextPass || (existing && existing.passcode) || '')
      : '';
    const preset = ALLOWED_PRESETS.includes(payload.preset)
      ? payload.preset
      : ((existing && existing.preset) || 'boardroom');
    const capNum = Number(payload.maxParticipants);
    const maxParticipants = ALLOWED_CAPACITIES.includes(capNum)
      ? capNum
      : ((existing && existing.maxParticipants) || 15);
    const rawTools = payload.tools || {};

    return {
      id: slug,
      slug,
      name,
      topic: String(payload.topic || `${preset} meeting room`).trim().slice(0, 120),
      preset,
      privacy,
      passcode,
      tools: {
        whiteboard: rawTools.whiteboard !== false,
        proximity: rawTools.proximity !== false,
        calendar: rawTools.calendar !== false
      },
      maxParticipants,
      custom: true,
      createdAt: (existing && existing.createdAt) || Date.now(),
      updatedAt: Date.now(),
      lastVisitedAt: Number(payload.lastVisitedAt) || (existing && existing.lastVisitedAt) || Date.now()
    };
  }

  recordRoomVisit(payload = {}) {
    if (!this.data.rooms) this.data.rooms = {};
    const rawSlug = this._slugifyRoom(payload.slug || payload.id || payload.name || '');
    const slug = rawSlug || 'gather-office';
    const existing = this.data.rooms[slug];
    if (existing) {
      existing.lastVisitedAt = Date.now();
      existing.updatedAt = Date.now();
      if (payload.name && String(payload.name).trim()) {
        existing.name = String(payload.name).trim().slice(0, 64);
      }
      if (payload.leftAction) {
        existing.lastLeftAt = Date.now();
      }
      this.saveData();
      return this._sanitizeRoomPublic(existing);
    }

    const displayName = String(payload.name || '').trim().slice(0, 64) || 'Gather Space Office';
    const record = this._buildRoomRecord(slug, {
      ...payload,
      name: displayName,
      preset: payload.preset || 'reception',
      lastVisitedAt: Date.now()
    }, null);
    if (payload.leftAction) {
      record.lastLeftAt = Date.now();
    }
    this.data.rooms[slug] = record;
    this.saveData();
    return this._sanitizeRoomPublic(record);
  }

  createRoom(payload = {}) {
    if (!this.data.rooms) this.data.rooms = {};
    const name = String(payload.name || '').trim().slice(0, 64);
    if (!name) return null;

    const desiredExisting = this._slugifyRoom(payload.existingSlug || '');
    if (desiredExisting && this.data.rooms[desiredExisting]) {
      const updated = this._buildRoomRecord(desiredExisting, payload, this.data.rooms[desiredExisting]);
      this.data.rooms[desiredExisting] = updated;
      this.saveData();
      return this._sanitizeRoomPublic(updated);
    }

    let baseSlug = this._slugifyRoom(payload.slug || name) || `room-${Date.now().toString(36)}`;
    let slug = baseSlug;
    let suffix = 2;
    while (this.data.rooms[slug]) {
      slug = `${baseSlug.slice(0, 42)}-${suffix++}`;
    }

    const record = this._buildRoomRecord(slug, payload, null);
    this.data.rooms[slug] = record;
    this.saveData();
    return this._sanitizeRoomPublic(record);
  }

  updateRoom(slugOrId, payload = {}) {
    const key = this._slugifyRoom(slugOrId);
    const existing = key && this.data.rooms ? this.data.rooms[key] : null;
    if (!existing) return null;
    const updated = this._buildRoomRecord(key, payload, existing);
    this.data.rooms[key] = updated;
    this.saveData();
    return this._sanitizeRoomPublic(updated);
  }

  verifyRoomPasscode(slugOrId, passcode = '') {
    const key = this._slugifyRoom(slugOrId);
    const room = key && this.data.rooms ? this.data.rooms[key] : null;
    if (!room) return { found: false, valid: false };
    if (room.privacy !== 'locked' || !room.passcode) return { found: true, valid: true };
    return { found: true, valid: String(room.passcode) === String(passcode || '').trim() };
  }

  clearAllRoomHistory() {
    this.data.rooms = {};
    this.data.chat_history = [];
    this.data.users = {};
    this.saveData();
    return true;
  }

  updateRoomTopic(roomId, topic) {
    if (this.data.rooms[roomId]) {
      this.data.rooms[roomId].topic = topic;
      this.saveData();
      return this._sanitizeRoomPublic(this.data.rooms[roomId]);
    }
    return null;
  }
}

const db = new Database();
module.exports = db;

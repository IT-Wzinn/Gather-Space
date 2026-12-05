// server/database/db.js
// Tầng Lưu trữ Dữ liệu Bền vững (Persistence Layer) sử dụng File-based JSON Database

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DB_FILE = path.join(__dirname, 'data.json');
const DEFAULT_SQLITE_PATH = path.join(__dirname, 'gatherspace.db');

// Cấu trúc dữ liệu khởi tạo
const DEFAULT_SCHEMA = {
  users: {},
  accounts: {},
  rooms: {},
  chat_history: [],
  whiteboards: {}
};

class Database {
  constructor() {
    this.driver = 'json';
    this.sqlitePath = process.env.SQLITE_PATH
      ? path.resolve(process.env.SQLITE_PATH)
      : DEFAULT_SQLITE_PATH;
    this.sqliteStore = null;

    const requestedDriver = String(process.env.DB_DRIVER || 'sqlite').trim().toLowerCase();
    if (requestedDriver !== 'json') {
      try {
        const SqliteStore = require('./sqliteStore');
        this.sqliteStore = new SqliteStore(this.sqlitePath);
        this.driver = 'sqlite';
      } catch (err) {
        console.warn('[Database] node:sqlite unavailable, falling back to JSON store:', err.message);
        this.sqliteStore = null;
        this.driver = 'json';
      }
    }

    if (this.sqliteStore && !this.sqliteStore.isEmpty()) {
      this.data = this.sqliteStore.loadAll();
      this._writeQueue = Promise.resolve();
    } else {
      this.data = this.loadData();
      if (this.sqliteStore) {
        this.sqliteStore.syncFromData(this.data);
      }
    }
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
        if (!parsed.whiteboards) parsed.whiteboards = {};
        if (this.sqliteStore) {
          this.sqliteStore.syncFromData(parsed);
        }
        return parsed;
      }
    } catch (err) {
      console.warn('[Database] Could not read database file, backing up corrupt file and initializing default:', err.message);
      try {
        if (fs.existsSync(DB_FILE)) {
          const backupPath = path.join(__dirname, `data.corrupt.${Date.now()}.json`);
          fs.copyFileSync(DB_FILE, backupPath);
        }
      } catch (backupErr) {
        console.error('[Database] Failed to backup corrupt database file:', backupErr.message);
      }
    }

    // Ghi khởi tạo nếu chưa có file
    const initial = JSON.parse(JSON.stringify(DEFAULT_SCHEMA));
    this._writeQueue = Promise.resolve();
    if (this.sqliteStore) {
      this.sqliteStore.syncFromData(initial);
    } else {
      this.saveData(initial);
    }
    return initial;
  }

  saveData(data = this.data) {
    if (!this._writeQueue) this._writeQueue = Promise.resolve();
    if (this.sqliteStore) {
      try {
        this.sqliteStore.syncFromData(data);
      } catch (err) {
        console.error('[Database] Failed to persist to SQLite:', err);
      }
      if (this.driver === 'sqlite') {
        return this._writeQueue;
      }
    }

    let serialized;
    try {
      serialized = JSON.stringify(data, null, 2);
    } catch (err) {
      console.error('[Database] Failed to serialize database:', err);
      return Promise.resolve();
    }

    this._writeQueue = this._writeQueue
      .then(async () => {
        const dir = path.dirname(DB_FILE);
        await fs.promises.mkdir(dir, { recursive: true });
        const tmpFile = `${DB_FILE}.${process.pid}.${Date.now()}.tmp`;
        try {
          await fs.promises.writeFile(tmpFile, serialized, 'utf8');
          let renamed = false;
          for (let attempt = 0; attempt < 3; attempt++) {
            try {
              await fs.promises.rename(tmpFile, DB_FILE);
              renamed = true;
              break;
            } catch (_renameErr) {
              if (attempt < 2) {
                await new Promise((r) => setTimeout(r, 25));
              }
            }
          }
          if (!renamed) {
            await fs.promises.copyFile(tmpFile, DB_FILE);
          }
        } finally {
          await fs.promises.unlink(tmpFile).catch(() => {});
        }
      })
      .catch((err) => {
        console.error('[Database] Failed to write database file:', err);
      });
    return this._writeQueue;
  }

  flush() {
    return this._writeQueue || Promise.resolve();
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

  getAccountByUsername(username) {
    if (!username || !this.data.accounts) return null;
    const normUser = String(username).trim().toLowerCase();
    return this.data.accounts[`local:${normUser}`] || null;
  }

  verifyLocalAccountPassword(username, password) {
    const account = this.getAccountByUsername(username);
    if (!account || !account.passwordHash || !account.passwordSalt) return null;
    if (typeof password !== 'string' || !password) return null;
    try {
      const derived = crypto.scryptSync(password, account.passwordSalt, 64);
      const expected = Buffer.from(account.passwordHash, 'hex');
      if (derived.length !== expected.length || !crypto.timingSafeEqual(derived, expected)) {
        return null;
      }
      account.lastLoginAt = Date.now();
      account.loginCount = (account.loginCount || 0) + 1;
      this.saveData();
      return account;
    } catch {
      return null;
    }
  }

  // --- Chat History Collection ---
  saveChatMessage(message) {
    if (!message || typeof message.text !== 'string' || !message.text.trim()) return null;
    const spaceId = String(message.spaceId || 'default-office').trim() || 'default-office';
    const msgRecord = {
      id: message.id || `msg_${Date.now()}`,
      senderName: String(message.senderName || 'Anonymous').slice(0, 64),
      text: message.text.trim().slice(0, 2000),
      scope: message.scope || 'everyone',
      spaceId,
      timestamp: message.timestamp || Date.now()
    };
    if (!Array.isArray(this.data.chat_history)) this.data.chat_history = [];
    this.data.chat_history.push(msgRecord);

    // Giữ tối đa 500 tin nhắn gần nhất theo từng spaceId
    let countForSpace = 0;
    for (const m of this.data.chat_history) {
      if ((m.spaceId || 'default-office') === spaceId) countForSpace += 1;
    }
    if (countForSpace > 500) {
      let toDrop = countForSpace - 500;
      this.data.chat_history = this.data.chat_history.filter((m) => {
        if (toDrop > 0 && (m.spaceId || 'default-office') === spaceId) {
          toDrop -= 1;
          return false;
        }
        return true;
      });
    }

    this.saveData();
    return msgRecord;
  }

  getRecentChatMessages(limit = 50, spaceId = 'default-office') {
    const safeLimit = Math.min(200, Math.max(1, parseInt(limit, 10) || 50));
    const filtered = (this.data.chat_history || []).filter(
      (m) => (m.spaceId || 'default-office') === spaceId
    );
    return filtered.slice(-safeLimit);
  }

  // --- Rooms Collection ---
  _hashRoomPasscode(passcode, salt = crypto.randomBytes(16).toString('hex')) {
    const clean = String(passcode || '').trim().slice(0, 64);
    const hash = crypto.scryptSync(clean, salt, 64).toString('hex');
    return { passcodeHash: hash, passcodeSalt: salt };
  }

  _sanitizeRoomPublic(room) {
    if (!room) return null;
    const { passcode, passcodeHash, passcodeSalt, ownerKey, ...rest } = room;
    return {
      ...rest,
      hasPasscode: Boolean(passcodeHash || passcode)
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

  getRoomRaw(slugOrId) {
    const key = this._slugifyRoom(slugOrId);
    if (!key || !this.data.rooms) return null;
    if (this.data.rooms[key]) return this.data.rooms[key];
    const rawKey = String(slugOrId || '').trim();
    return this.data.rooms[rawKey] || null;
  }

  getRoom(slugOrId) {
    const room = this.getRoomRaw(slugOrId);
    return room ? this._sanitizeRoomPublic(room) : null;
  }

  _buildRoomRecord(slug, payload = {}, existing = null) {
    const ALLOWED_PRESETS = ['boardroom', 'coworking', 'cafe', 'zen', 'reception'];
    const ALLOWED_CAPACITIES = [5, 15, 50, 100];
    const name = String(payload.name || (existing && existing.name) || '').trim().slice(0, 64);
    const privacy = payload.privacy === 'locked' ? 'locked' : 'public';
    const nextPass = String(payload.passcode || '').trim().slice(0, 64);
    let passcodeHash = '';
    let passcodeSalt = '';
    if (privacy === 'locked') {
      if (nextPass) {
        const hashed = this._hashRoomPasscode(nextPass);
        passcodeHash = hashed.passcodeHash;
        passcodeSalt = hashed.passcodeSalt;
      } else if (existing && existing.passcodeHash && existing.passcodeSalt) {
        passcodeHash = existing.passcodeHash;
        passcodeSalt = existing.passcodeSalt;
      } else if (existing && existing.passcode) {
        const hashed = this._hashRoomPasscode(existing.passcode);
        passcodeHash = hashed.passcodeHash;
        passcodeSalt = hashed.passcodeSalt;
      }
    }
    const preset = ALLOWED_PRESETS.includes(payload.preset)
      ? payload.preset
      : ((existing && existing.preset) || 'boardroom');
    const capNum = Number(payload.maxParticipants);
    const maxParticipants = ALLOWED_CAPACITIES.includes(capNum)
      ? capNum
      : ((existing && existing.maxParticipants) || 15);
    const rawTools = payload.tools || {};
    const ownerKey = String(payload.ownerKey || (existing && existing.ownerKey) || '').trim();

    return {
      id: slug,
      slug,
      name,
      topic: String(payload.topic || `${preset} meeting room`).trim().slice(0, 120),
      preset,
      privacy,
      passcodeHash,
      passcodeSalt,
      ownerKey,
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
    const room = this.getRoomRaw(slugOrId);
    if (!room) return { found: false, valid: false };
    if (room.privacy !== 'locked' || (!room.passcodeHash && !room.passcode)) {
      return { found: true, valid: true };
    }
    const candidate = String(passcode || '').trim().slice(0, 64);
    if (!candidate) return { found: true, valid: false };

    if (room.passcodeHash && room.passcodeSalt) {
      try {
        const derived = crypto.scryptSync(candidate, room.passcodeSalt, 64);
        const expected = Buffer.from(room.passcodeHash, 'hex');
        const valid = derived.length === expected.length && crypto.timingSafeEqual(derived, expected);
        return { found: true, valid };
      } catch {
        return { found: true, valid: false };
      }
    }

    // Legacy plaintext fallback (migrated on next update) using timingSafeEqual
    const digestA = crypto.createHash('sha256').update(String(room.passcode)).digest();
    const digestB = crypto.createHash('sha256').update(candidate).digest();
    return { found: true, valid: crypto.timingSafeEqual(digestA, digestB) };
  }

  clearAllRoomHistory() {
    this.data.rooms = {};
    this.data.chat_history = [];
    this.data.users = {};
    this.saveData();
    return true;
  }

  updateRoomTopic(roomId, topic) {
    const key = this._slugifyRoom(roomId);
    const targetKey = (key && this.data.rooms && this.data.rooms[key])
      ? key
      : (this.data.rooms && this.data.rooms[roomId] ? roomId : null);
    if (targetKey) {
      this.data.rooms[targetKey].topic = String(topic || '').trim().slice(0, 120);
      this.saveData();
      return this._sanitizeRoomPublic(this.data.rooms[targetKey]);
    }
    return null;
  }

  // --- Whiteboards Collection ---
  getWhiteboard(boardKey) {
    if (!boardKey || !this.data.whiteboards) return null;
    return this.data.whiteboards[boardKey] || null;
  }

  saveWhiteboard(boardKey, pages) {
    if (!boardKey || !Array.isArray(pages)) return;
    if (!this.data.whiteboards) this.data.whiteboards = {};
    const hasContent = pages.some((p) => p && Array.isArray(p.items) && p.items.length > 0);
    if (!hasContent) {
      if (this.data.whiteboards[boardKey]) {
        delete this.data.whiteboards[boardKey];
        this.saveData();
      }
      return;
    }

    this.data.whiteboards[boardKey] = {
      pages,
      updatedAt: Date.now()
    };

    // Cap persisted boards at 200 (evict oldest)
    const keys = Object.keys(this.data.whiteboards);
    if (keys.length > 200) {
      keys.sort((a, b) => (this.data.whiteboards[a].updatedAt || 0) - (this.data.whiteboards[b].updatedAt || 0));
      for (let i = 0; i < keys.length - 200; i++) {
        delete this.data.whiteboards[keys[i]];
      }
    }
    this.saveData();
  }
}

const db = new Database();
module.exports = db;

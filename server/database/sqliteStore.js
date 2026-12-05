// server/database/sqliteStore.js
// Tầng lưu trữ bền vững SQLite sử dụng `node:sqlite` (DatabaseSync tích hợp sẵn trên Node 24+)

const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

class SqliteStore {
  constructor(dbPath) {
    this.dbPath = dbPath;
    const dir = path.dirname(dbPath);
    fs.mkdirSync(dir, { recursive: true });
    this.conn = new DatabaseSync(dbPath);
    this.conn.exec('PRAGMA journal_mode = WAL;');
    this.conn.exec('PRAGMA synchronous = NORMAL;');
    this._initSchema();
  }

  _initSchema() {
    this.conn.exec(`
      CREATE TABLE IF NOT EXISTS users (
        key TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        character_id TEXT NOT NULL,
        last_seen INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS accounts (
        key TEXT PRIMARY KEY,
        id TEXT NOT NULL,
        provider TEXT NOT NULL,
        username TEXT,
        email TEXT,
        name TEXT,
        payload_json TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS rooms (
        slug TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        privacy TEXT NOT NULL,
        preset TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS chat_history (
        id TEXT PRIMARY KEY,
        space_id TEXT NOT NULL,
        sender_name TEXT NOT NULL,
        text TEXT NOT NULL,
        scope TEXT NOT NULL,
        timestamp INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_chat_space_ts
        ON chat_history (space_id, timestamp);

      CREATE TABLE IF NOT EXISTS whiteboards (
        board_key TEXT PRIMARY KEY,
        pages_json TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );
    `);
  }

  isEmpty() {
    const tables = ['users', 'accounts', 'rooms', 'chat_history', 'whiteboards'];
    for (const t of tables) {
      const row = this.conn.prepare(`SELECT COUNT(1) AS cnt FROM ${t}`).get();
      if (row && Number(row.cnt) > 0) return false;
    }
    return true;
  }

  loadAll() {
    const users = {};
    for (const r of this.conn.prepare('SELECT key, name, character_id, last_seen FROM users').all()) {
      users[r.key] = {
        name: r.name,
        characterId: r.character_id,
        lastSeen: r.last_seen
      };
    }

    const accounts = {};
    for (const r of this.conn.prepare('SELECT key, payload_json FROM accounts').all()) {
      try {
        accounts[r.key] = JSON.parse(r.payload_json);
      } catch (_) {}
    }

    const rooms = {};
    for (const r of this.conn.prepare('SELECT slug, payload_json FROM rooms').all()) {
      try {
        rooms[r.slug] = JSON.parse(r.payload_json);
      } catch (_) {}
    }

    const chat_history = this.conn
      .prepare('SELECT id, space_id, sender_name, text, scope, timestamp FROM chat_history ORDER BY timestamp ASC, rowid ASC')
      .all()
      .map((r) => ({
        id: r.id,
        senderName: r.sender_name,
        text: r.text,
        scope: r.scope,
        spaceId: r.space_id,
        timestamp: r.timestamp
      }));

    const whiteboards = {};
    for (const r of this.conn.prepare('SELECT board_key, pages_json, updated_at FROM whiteboards').all()) {
      try {
        whiteboards[r.board_key] = {
          pages: JSON.parse(r.pages_json),
          updatedAt: r.updated_at
        };
      } catch (_) {}
    }

    return { users, accounts, rooms, chat_history, whiteboards };
  }

  syncFromData(data = {}) {
    const users = data.users && typeof data.users === 'object' ? data.users : {};
    const accounts = data.accounts && typeof data.accounts === 'object' ? data.accounts : {};
    const rooms = data.rooms && typeof data.rooms === 'object' ? data.rooms : {};
    const chatHistory = Array.isArray(data.chat_history) ? data.chat_history : [];
    const whiteboards = data.whiteboards && typeof data.whiteboards === 'object' ? data.whiteboards : {};

    const insertUser = this.conn.prepare(
      'INSERT INTO users (key, name, character_id, last_seen) VALUES (?, ?, ?, ?)'
    );
    const insertAccount = this.conn.prepare(
      'INSERT INTO accounts (key, id, provider, username, email, name, payload_json, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
    );
    const insertRoom = this.conn.prepare(
      'INSERT INTO rooms (slug, name, privacy, preset, payload_json, updated_at) VALUES (?, ?, ?, ?, ?, ?)'
    );
    const insertChat = this.conn.prepare(
      'INSERT OR REPLACE INTO chat_history (id, space_id, sender_name, text, scope, timestamp) VALUES (?, ?, ?, ?, ?, ?)'
    );
    const insertWb = this.conn.prepare(
      'INSERT INTO whiteboards (board_key, pages_json, updated_at) VALUES (?, ?, ?)'
    );

    this.conn.exec('BEGIN IMMEDIATE');
    try {
      this.conn.exec('DELETE FROM users; DELETE FROM accounts; DELETE FROM rooms; DELETE FROM chat_history; DELETE FROM whiteboards;');

      for (const [key, u] of Object.entries(users)) {
        if (!u) continue;
        insertUser.run(
          key,
          String(u.name || key),
          String(u.characterId || 'char_1'),
          Number(u.lastSeen) || Date.now()
        );
      }

      for (const [key, acc] of Object.entries(accounts)) {
        if (!acc) continue;
        insertAccount.run(
          key,
          String(acc.id || key),
          String(acc.provider || 'local'),
          String(acc.username || ''),
          String(acc.email || ''),
          String(acc.name || ''),
          JSON.stringify(acc),
          Number(acc.lastLoginAt || acc.createdAt) || Date.now()
        );
      }

      for (const [slug, room] of Object.entries(rooms)) {
        if (!room) continue;
        insertRoom.run(
          slug,
          String(room.name || slug),
          String(room.privacy || 'public'),
          String(room.preset || 'boardroom'),
          JSON.stringify(room),
          Number(room.updatedAt || room.createdAt) || Date.now()
        );
      }

      chatHistory.forEach((m, idx) => {
        if (!m || !m.text) return;
        const msgId = String(m.id || `msg_${m.timestamp || Date.now()}_${idx}`);
        insertChat.run(
          msgId,
          String(m.spaceId || 'default-office'),
          String(m.senderName || 'Anonymous'),
          String(m.text),
          String(m.scope || 'everyone'),
          Number(m.timestamp) || Date.now()
        );
      });

      for (const [boardKey, wb] of Object.entries(whiteboards)) {
        if (!wb || !Array.isArray(wb.pages)) continue;
        insertWb.run(
          boardKey,
          JSON.stringify(wb.pages),
          Number(wb.updatedAt) || Date.now()
        );
      }

      this.conn.exec('COMMIT');
    } catch (err) {
      try {
        this.conn.exec('ROLLBACK');
      } catch (_) {}
      throw err;
    }
  }

  close() {
    if (this.conn) {
      try {
        this.conn.close();
      } catch (_) {}
      this.conn = null;
    }
  }
}

module.exports = SqliteStore;

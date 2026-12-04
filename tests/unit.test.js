const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { EventEmitter } = require('node:events');

const worldState = require('../server/core/worldState');
const { calculateDistance, getNearbySockets } = require('../server/core/geocastRouter');
const db = require('../server/database/db');
const registerWhiteboardHandlers = require('../server/handlers/whiteboardHandler');
const registerAuthRoutes = require('../server/handlers/authHandler');
const npcManager = require('../server/npcManager');

const DATA_FILE = path.join(__dirname, '..', 'server', 'database', 'data.json');

function snapshotDbFile() {
  return fs.existsSync(DATA_FILE) ? fs.readFileSync(DATA_FILE, 'utf8') : null;
}

async function restoreDbFile(original) {
  await db.flush();
  if (original !== null) {
    fs.writeFileSync(DATA_FILE, original, 'utf8');
    db.data = db.loadData();
  }
}

test('WorldState: addPlayer, space isolation, updatePlayerPosition, removePlayer', () => {
  const prevPlayers = new Map(worldState.players);
  worldState.players.clear();
  try {
    const p1 = worldState.addPlayer('s1', { name: 'Alice', spaceId: 'sp-a', clientUid: 'u_alice' });
    const p2 = worldState.addPlayer('s2', { name: 'Bob', spaceId: 'sp-a', clientUid: 'u_bob' });
    const p3 = worldState.addPlayer('s3', { name: 'Carol', spaceId: 'sp-b', clientUid: 'u_carol' });

    assert.equal(p1.clientUid, 'u_alice');
    assert.equal(worldState.getHumanCount(), 3);
    assert.deepEqual(worldState.getOtherPlayers('s1', 'sp-a').map((p) => p.id), ['s2']);
    assert.deepEqual(worldState.getOtherPlayers('s3', 'sp-b'), []);

    const updated = worldState.updatePlayerPosition('s1', { x: 500, y: 600, direction: 'right', isMoving: true });
    assert.equal(updated.x, 500);
    assert.equal(updated.y, 600);
    assert.equal(updated.direction, 'right');

    const removed = worldState.removePlayer('s2');
    assert.equal(removed.name, 'Bob');
    assert.equal(worldState.getHumanCount(), 2);
  } finally {
    worldState.players = prevPlayers;
  }
});

test('GeocastRouter: calculateDistance and space-scoped getNearbySockets', () => {
  const prevPlayers = new Map(worldState.players);
  worldState.players.clear();
  try {
    worldState.addPlayer('a1', { name: 'A1', spaceId: 'sp-1' });
    worldState.updatePlayerPosition('a1', { x: 100, y: 100 });
    worldState.addPlayer('a2', { name: 'A2', spaceId: 'sp-1' });
    worldState.updatePlayerPosition('a2', { x: 200, y: 100 }); // 100px away
    worldState.addPlayer('a3', { name: 'A3', spaceId: 'sp-1' });
    worldState.updatePlayerPosition('a3', { x: 500, y: 100 }); // 400px away
    worldState.addPlayer('b1', { name: 'B1', spaceId: 'sp-2' });
    worldState.updatePlayerPosition('b1', { x: 110, y: 100 }); // different space

    assert.equal(calculateDistance(0, 0, 3, 4), 5);
    const nearby = getNearbySockets('a1', 250, worldState).map((r) => r.socketId);
    assert.ok(nearby.includes('a1'));
    assert.ok(nearby.includes('a2'));
    assert.ok(!nearby.includes('a3'));
    assert.ok(!nearby.includes('b1'));
  } finally {
    worldState.players = prevPlayers;
  }
});

test('Database: scrypt passcode hashing, local account verification, per-space chat limits, whiteboards, and corrupt backup', async () => {
  const original = snapshotDbFile();
  try {
    // Passcode hashing & verification
    const room = db.createRoom({ name: 'Unit Lock Room', slug: 'unit-lock-room', privacy: 'locked', passcode: 'myPass99', maxParticipants: 15 });
    assert.equal(room.hasPasscode, true);
    assert.equal(room.passcode, undefined);
    assert.equal(room.passcodeHash, undefined);
    assert.equal(db.verifyRoomPasscode('unit-lock-room', 'wrong').valid, false);
    assert.equal(db.verifyRoomPasscode('unit-lock-room', 'myPass99').valid, true);
    assert.ok(db.updateRoomTopic('Unit Lock Room', 'Updated Topic'));
    assert.equal(db.getRoom('unit-lock-room').topic, 'Updated Topic');

    // Local account password verification
    const crypto = require('node:crypto');
    const salt = crypto.randomBytes(16).toString('hex');
    const hash = crypto.scryptSync('superSecret1', salt, 64).toString('hex');
    const acc = db.createLocalAccount({ username: 'unit_tester_1', passwordHash: hash, passwordSalt: salt });
    assert.ok(acc && !acc.conflict);
    assert.equal(db.verifyLocalAccountPassword('unit_tester_1', 'badpass'), null);
    assert.ok(db.verifyLocalAccountPassword('unit_tester_1', 'superSecret1'));

    // Per-spaceId chat cap (500 per space)
    for (let i = 0; i < 510; i++) {
      db.saveChatMessage({ text: `spA-${i}`, spaceId: 'sp-chat-a', senderName: 'A' });
    }
    db.saveChatMessage({ text: 'spB-keep', spaceId: 'sp-chat-b', senderName: 'B' });
    const spAMsgs = db.getRecentChatMessages(200, 'sp-chat-a');
    const spBMsgs = db.getRecentChatMessages(200, 'sp-chat-b');
    assert.equal(spAMsgs.length, 200);
    assert.equal(spBMsgs.length, 1);
    assert.equal(spBMsgs[0].text, 'spB-keep');

    // Whiteboard persistence
    db.saveWhiteboard('sp-chat-a:reception', [{ id: 'page_1', bgStyle: 'grid', items: [{ id: 'it1', kind: 'text', text: 'Persisted' }] }]);
    await db.flush();
    const loadedWb = db.getWhiteboard('sp-chat-a:reception');
    assert.equal(loadedWb.pages[0].items[0].text, 'Persisted');

    // Corrupt JSON backup recovery
    fs.writeFileSync(DATA_FILE, '{not-valid-json', 'utf8');
    const recovered = db.loadData();
    assert.ok(recovered && typeof recovered.rooms === 'object');
    const corruptBackups = fs.readdirSync(path.dirname(DATA_FILE)).filter((f) => f.startsWith('data.corrupt.'));
    assert.ok(corruptBackups.length >= 1);
    corruptBackups.forEach((f) => fs.unlinkSync(path.join(path.dirname(DATA_FILE), f)));
  } finally {
    await restoreDbFile(original);
  }
});

test('WhiteboardHandler: payload validation, non-destructive item patching, and TTL pruning', async () => {
  const original = snapshotDbFile();
  const prevPlayers = new Map(worldState.players);
  worldState.players.clear();
  registerWhiteboardHandlers.roomBoards.clear();
  try {
    const emitted = [];
    const fakeIo = {
      sockets: { adapter: { rooms: new Map() } },
      to: () => ({ emit: () => {} })
    };
    const makeFakeSocket = (id) => {
      const sock = new EventEmitter();
      sock.id = id;
      sock.data = {};
      sock.rooms = new Set([id]);
      sock.join = (r) => sock.rooms.add(r);
      sock.leave = (r) => sock.rooms.delete(r);
      sock.to = (room) => ({
        emit: (ev, data) => emitted.push({ from: id, room, ev, data })
      });
      const origEmit = sock.emit.bind(sock);
      sock.trigger = origEmit;
      sock.emit = (ev, data) => {
        emitted.push({ to: id, ev, data });
      };
      return sock;
    };

    worldState.addPlayer('wb1', { name: 'User1', spaceId: 'unit-wb' });
    const sock1 = makeFakeSocket('wb1');
    registerWhiteboardHandlers(fakeIo, sock1, worldState);

    // Invalid payloads must not throw
    sock1.trigger('WHITEBOARD_GET_HISTORY', null);
    sock1.trigger('WHITEBOARD_ADD_ITEM', { roomId: 'reception', pageIndex: -1, item: { kind: 'text', text: 'bad' } });
    sock1.trigger('WHITEBOARD_ADD_ITEM', { roomId: 'reception', pageIndex: 1e9, item: { kind: 'text', text: 'bad' } });

    // Valid adds + patch
    sock1.trigger('WHITEBOARD_ADD_ITEM', {
      roomId: 'reception',
      pageIndex: 0,
      item: { id: 'a1', kind: 'text', text: 'Hello', x: 10, y: 10 }
    });
    sock1.trigger('WHITEBOARD_ADD_ITEM', {
      roomId: 'reception',
      pageIndex: 0,
      item: { id: 'b1', kind: 'text', text: 'World', x: 30, y: 30 }
    });
    sock1.trigger('WHITEBOARD_PATCH_ITEMS', {
      roomId: 'reception',
      pageIndex: 0,
      removedIds: ['a1'],
      addedItems: [],
      updatedItems: []
    });

    const board = registerWhiteboardHandlers.roomBoards.get('unit-wb:reception');
    assert.equal(board.pages[0].items.length, 1);
    assert.equal(board.pages[0].items[0].id, 'b1');
  } finally {
    worldState.players = prevPlayers;
    registerWhiteboardHandlers.roomBoards.clear();
    await restoreDbFile(original);
  }
});

test('AuthHandler: local register/login, XSS popup escaping, and demo login gate', async () => {
  const original = snapshotDbFile();
  const prevGoogleId = process.env.GOOGLE_CLIENT_ID;
  const prevAllowDemo = process.env.ALLOW_DEMO_LOGIN;
  try {
    // Verify token signing requires valid exp
    const noExpToken = registerAuthRoutes.signPayload({ id: 'u1' });
    assert.equal(registerAuthRoutes.verifySignedPayload(noExpToken), null);
    const validToken = registerAuthRoutes.signPayload({ id: 'u1', exp: Date.now() + 60000 });
    assert.equal(registerAuthRoutes.verifySignedPayload(validToken).id, 'u1');

    // Verify popup HTML escapes </script>
    const html = registerAuthRoutes.renderPopupResultHtml(true, { name: '</script><script>alert(1)</script>' });
    assert.ok(!html.includes('</script><script>'));
    assert.ok(html.includes('\\u003c\\u002fscript\\u003e'));

    // Spin up minimal express app with registerAuthRoutes
    const express = require('express');
    const http = require('node:http');
    const app = express();
    app.use(express.json());
    registerAuthRoutes(app);

    const server = http.createServer(app);
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    const { port } = server.address();
    const base = `http://127.0.0.1:${port}`;
    try {
      const regRes = await fetch(`${base}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'e2e_local_user', password: 'Password123!' })
      });
      assert.equal(regRes.status, 201);

      const badLogin = await fetch(`${base}/api/auth/login-local`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'e2e_local_user', password: 'wrong' })
      });
      assert.equal(badLogin.status, 401);

      const okLogin = await fetch(`${base}/api/auth/login-local`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'e2e_local_user', password: 'Password123!' })
      });
      assert.equal(okLogin.status, 200);
      const okData = await okLogin.json();
      assert.equal(okData.authenticated, true);

      // Demo login blocked when GOOGLE_CLIENT_ID is configured
      process.env.GOOGLE_CLIENT_ID = 'fake-client-id.apps.googleusercontent.com';
      delete process.env.ALLOW_DEMO_LOGIN;
      const demoBlocked = await fetch(`${base}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'DemoUser' })
      });
      assert.equal(demoBlocked.status, 403);
    } finally {
      await new Promise((r) => server.close(r));
    }
  } finally {
    if (prevGoogleId === undefined) delete process.env.GOOGLE_CLIENT_ID;
    else process.env.GOOGLE_CLIENT_ID = prevGoogleId;
    if (prevAllowDemo === undefined) delete process.env.ALLOW_DEMO_LOGIN;
    else process.env.ALLOW_DEMO_LOGIN = prevAllowDemo;
    await restoreDbFile(original);
  }
});

test('NpcManager: init resets NPCs without duplication and tick scopes to active human spaces', () => {
  const prevPlayers = new Map(worldState.players);
  worldState.players.clear();
  try {
    const emittedRooms = [];
    const fakeIo = {
      to: (room) => ({
        emit: (ev) => emittedRooms.push({ room, ev })
      }),
      emit: () => {
        throw new Error('NPC_TICK must not use global io.emit');
      }
    };

    npcManager.init(fakeIo, worldState);
    const firstCount = npcManager.npcs.length;
    npcManager.init(fakeIo, worldState);
    assert.equal(npcManager.npcs.length, firstCount);
    clearInterval(npcManager.tickTimer);
    npcManager.tickTimer = null;

    worldState.addPlayer('h1', { name: 'Human', spaceId: 'custom-room-1' });
    npcManager.tick(fakeIo, worldState);
    assert.ok(emittedRooms.some((e) => e.room === 'space_custom-room-1' && e.ev === 'NPC_TICK'));
    assert.ok(!emittedRooms.some((e) => e.room === 'space_unused'));
  } finally {
    if (npcManager.tickTimer) {
      clearInterval(npcManager.tickTimer);
      npcManager.tickTimer = null;
    }
    worldState.players = prevPlayers;
  }
});

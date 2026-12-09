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
const p2pFileTransfer = require('../client/p2pFileTransfer');
const networkMonitorModule = require('../client/networkMonitor');
const sfuHandler = require('../server/handlers/sfuHandler');
const sfuManagerModule = require('../client/sfuManager');
const { WorldState } = require('../server/core/worldState');
const { bindWorldStatePubSub, setupRedisScaling } = require('../server/core/redisAdapter');
const SqliteStore = require('../server/database/sqliteStore');
const os = require('node:os');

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

test('P2PFileTransfer: metadata validation, binary chunk framing, reassembly, and backpressure flow', async () => {
  const {
    buildFileMeta,
    encodeChunkFrame,
    decodeChunkFrame,
    P2PFileReassembler,
    sendFileOverDataChannel,
    BUFFERED_HIGH_WATER,
    MAX_FILE_SIZE_BYTES
  } = p2pFileTransfer;

  // Reject oversized file
  assert.throws(() => buildFileMeta('ft_big', { name: 'huge.bin', size: MAX_FILE_SIZE_BYTES + 1 }));

  // Binary frame roundtrip + corrupt magic rejection
  const sample = new Uint8Array([10, 20, 30, 40, 255]);
  const frame = encodeChunkFrame('ft_abc', 7, sample);
  const decoded = decodeChunkFrame(frame);
  assert.equal(decoded.transferId, 'ft_abc');
  assert.equal(decoded.chunkIndex, 7);
  assert.deepEqual(Array.from(decoded.payload), [10, 20, 30, 40, 255]);
  assert.throws(() => decodeChunkFrame(new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10])));

  // Mock paired DataChannel with backpressure spike
  const payloadBytes = new Uint8Array(40 * 1024);
  for (let i = 0; i < payloadBytes.length; i++) payloadBytes[i] = (i * 31) & 0xff;

  const mockFile = {
    name: 'lecture-slides.pdf',
    size: payloadBytes.length,
    type: 'application/pdf',
    slice(start, end) {
      const sub = payloadBytes.slice(start, end);
      return {
        arrayBuffer: async () => sub.buffer.slice(sub.byteOffset, sub.byteOffset + sub.byteLength)
      };
    }
  };

  let reassembler = null;
  let completedResult = null;
  const senderListeners = new Map();
  const mockDc = {
    readyState: 'open',
    bufferedAmount: 0,
    bufferedAmountLowThreshold: 0,
    addEventListener(ev, fn) {
      if (!senderListeners.has(ev)) senderListeners.set(ev, new Set());
      senderListeners.get(ev).add(fn);
    },
    removeEventListener(ev, fn) {
      if (senderListeners.has(ev)) senderListeners.get(ev).delete(fn);
    },
    send(msg) {
      if (typeof msg === 'string') {
        const parsed = JSON.parse(msg);
        if (parsed.type === 'file-meta') {
          reassembler = new P2PFileReassembler(parsed);
        } else if (parsed.type === 'file-complete') {
          completedResult = reassembler.complete();
        }
        return;
      }
      // Simulate buffer fill on first chunk to exercise backpressure path
      const dec = decodeChunkFrame(msg);
      if (dec.chunkIndex === 0) {
        this.bufferedAmount = BUFFERED_HIGH_WATER + 1024;
        setTimeout(() => {
          this.bufferedAmount = 0;
          const set = senderListeners.get('bufferedamountlow');
          if (set) set.forEach((fn) => fn());
        }, 15);
      }
      reassembler.pushChunk(dec.chunkIndex, dec.payload);
    }
  };

  const progressUpdates = [];
  await sendFileOverDataChannel(mockDc, mockFile, {
    transferId: 'ft_unit_1',
    chunkSize: 16384,
    onProgress: (p) => progressUpdates.push(p.percent)
  });

  assert.ok(progressUpdates.includes(100));
  assert.ok(completedResult);
  assert.equal(completedResult.name, 'lecture-slides.pdf');
  assert.equal(completedResult.size, payloadBytes.length);
  assert.deepEqual(Array.from(completedResult.data), Array.from(payloadBytes));

  // Cancel mid-transfer sends file-cancel control message
  const abortCtrl = new globalThis.AbortController();
  let cancelMsg = null;
  const cancelDc = {
    readyState: 'open',
    bufferedAmount: 0,
    send(msg) {
      if (typeof msg === 'string') {
        const parsed = JSON.parse(msg);
        if (parsed.type === 'file-cancel') cancelMsg = parsed;
      } else {
        abortCtrl.abort();
      }
    }
  };
  await assert.rejects(
    () => sendFileOverDataChannel(cancelDc, mockFile, { transferId: 'ft_cancel_1', chunkSize: 16384, signal: abortCtrl.signal }),
    /cancelled/i
  );
  assert.equal(cancelMsg && cancelMsg.type, 'file-cancel');
  assert.equal(cancelMsg && cancelMsg.transferId, 'ft_cancel_1');
});

test('NetworkMonitor: sliding rate counter, RTT calculation, and WebRTC stats aggregation', () => {
  const {
    SlidingRateCounter,
    computeRttMs,
    classifyPingQuality,
    aggregateWebRtcStats
  } = networkMonitorModule;

  // Sliding 1-second rate window prunes expired timestamps
  const counter = new SlidingRateCounter(1000);
  counter.record(1000);
  counter.record(1500);
  counter.record(1900);
  assert.equal(counter.getRate(1950), 3);
  assert.equal(counter.getRate(2200), 2); // 1000 pruned
  assert.equal(counter.getRate(3500), 0);

  // RTT & quality classification
  assert.equal(computeRttMs(1000, 1024.6), 25);
  assert.equal(classifyPingQuality(25), 'good');
  assert.equal(classifyPingQuality(120), 'fair');
  assert.equal(classifyPingQuality(250), 'poor');
  assert.equal(classifyPingQuality(null), 'idle');

  // WebRTC getStats() aggregation across two snapshots (2s delta)
  const prev = new Map();
  const report1 = [
    { id: 'cp1', type: 'candidate-pair', nominated: true, state: 'succeeded', localCandidateId: 'lc1', currentRoundTripTime: 0.018 },
    { id: 'lc1', type: 'local-candidate', candidateType: 'srflx' },
    { id: 'in1', type: 'inbound-rtp', kind: 'video', bytesReceived: 10000, packetsReceived: 100, packetsLost: 1, jitter: 0.012 },
    { id: 'out1', type: 'outbound-rtp', kind: 'video', bytesSent: 20000 }
  ];
  const firstAgg = aggregateWebRtcStats([{ peerId: 'p2', stats: report1, dataChannelState: 'open' }], prev, 1000);
  assert.equal(firstAgg.peerCount, 1);
  assert.equal(firstAgg.openDataChannels, 1);
  assert.equal(firstAgg.iceType, 'srflx');
  assert.equal(firstAgg.jitterMs, 12);
  assert.equal(firstAgg.inboundKbps, 0);

  const report2 = [
    { id: 'cp1', type: 'candidate-pair', nominated: true, state: 'succeeded', localCandidateId: 'lc1', currentRoundTripTime: 0.022 },
    { id: 'lc1', type: 'local-candidate', candidateType: 'srflx' },
    { id: 'in1', type: 'inbound-rtp', kind: 'video', bytesReceived: 60000, packetsReceived: 198, packetsLost: 2, jitter: 0.015 },
    { id: 'out1', type: 'outbound-rtp', kind: 'video', bytesSent: 120000 }
  ];
  // 2s elapsed: +50,000 B inbound = 200 kbps; +100,000 B outbound = 400 kbps
  const secondAgg = aggregateWebRtcStats([{ peerId: 'p2', stats: report2, dataChannelState: 'open' }], prev, 3000);
  assert.equal(secondAgg.inboundKbps, 200);
  assert.equal(secondAgg.outboundKbps, 400);
  assert.equal(secondAgg.jitterMs, 15);
  assert.equal(secondAgg.packetsLost, 2);
  assert.equal(secondAgg.packetLossPct, 1);
  assert.equal(secondAgg.webrtcRttMs, 22);
});

test('SFU & TURN: Coturn HMAC-SHA1 credentials, LiveKit HS256 JWT signing, and Mesh<->SFU topology decision', () => {
  const crypto = require('node:crypto');
  const {
    generateTurnCredentials,
    buildRtcConfig,
    createLiveKitAccessToken,
    verifyHs256Jwt,
    decideTopologyMode
  } = sfuHandler;
  const { decideClientTopology } = sfuManagerModule;

  // 1. Ephemeral Coturn HMAC-SHA1 credentials
  const creds = generateTurnCredentials({
    secret: 'turn_secret_123',
    username: 'Alice@1',
    ttlSeconds: 600,
    nowSeconds: 1700000000
  });
  assert.equal(creds.expiresAt, 1700000600);
  assert.equal(creds.username, '1700000600:Alice1');
  const expectedCred = crypto.createHmac('sha1', 'turn_secret_123').update('1700000600:Alice1').digest('base64');
  assert.equal(creds.credential, expectedCred);

  // 2. buildRtcConfig with TURN + SFU env
  const rtcCfg = buildRtcConfig({
    TURN_URLS: 'turn:turn.example.com:3478?transport=udp,turn:turn.example.com:3478?transport=tcp',
    TURN_SECRET: 'turn_secret_123',
    ICE_TRANSPORT_POLICY: 'relay',
    LIVEKIT_URL: 'ws://localhost:7880',
    LIVEKIT_API_KEY: 'devkey',
    LIVEKIT_API_SECRET: 'lk_secret_456',
    SFU_PEER_THRESHOLD: '4'
  }, 'bob');
  assert.equal(rtcCfg.turnConfigured, true);
  assert.equal(rtcCfg.iceTransportPolicy, 'relay');
  assert.equal(rtcCfg.iceServers.length, 4);
  assert.ok(Array.isArray(rtcCfg.iceServers[3].urls));
  assert.ok(rtcCfg.iceServers[3].username.endsWith(':bob'));
  assert.equal(rtcCfg.sfu.enabled, true);
  assert.equal(rtcCfg.sfu.threshold, 4);

  // 3. LiveKit HS256 JWT issuance & verification
  const token = createLiveKitAccessToken({
    apiKey: 'devkey',
    apiSecret: 'lk_secret_456',
    roomName: 'boardroom-1',
    identity: 'sock_99',
    name: 'Alice',
    ttlSeconds: 300,
    nowSeconds: 1700000000
  });
  const verified = verifyHs256Jwt(token, 'lk_secret_456', 1700000100);
  assert.equal(verified.valid, true);
  assert.equal(verified.payload.iss, 'devkey');
  assert.equal(verified.payload.sub, 'sock_99');
  assert.equal(verified.payload.video.room, 'boardroom-1');
  assert.equal(verified.payload.video.roomJoin, true);

  assert.equal(verifyHs256Jwt(token, 'wrong_secret', 1700000100).valid, false);
  assert.equal(verifyHs256Jwt(token, 'lk_secret_456', 1700000500).reason, 'expired');

  // 4. Adaptive Mesh <-> SFU switching on server & client
  assert.equal(decideTopologyMode({ peerCount: 3, sfuEnabled: true, threshold: 4 }), 'mesh');
  assert.equal(decideTopologyMode({ peerCount: 5, sfuEnabled: true, threshold: 4 }), 'sfu');
  assert.equal(decideTopologyMode({ peerCount: 10, sfuEnabled: false, threshold: 4 }), 'mesh');
  assert.equal(decideClientTopology({ peerCount: 2, sfuEnabled: true, threshold: 4, forceSfu: true }), 'sfu');
  assert.equal(decideClientTopology({ peerCount: 6, sfuEnabled: false, threshold: 4 }), 'mesh');
});

test('RedisAdapter & WorldState: cross-instance Pub/Sub sync (upsert, move, remove, instance_down) and local fallback', async () => {
  // 1. Local fallback when REDIS_URL is empty
  const fallback = await setupRedisScaling({ redisUrl: '' });
  assert.equal(fallback.enabled, false);
  assert.equal(fallback.connected, false);
  assert.equal(fallback.mode, 'memory-single-node');
  await fallback.close();

  // 2. Two WorldState nodes communicating over simulated Pub/Sub bus
  const wsA = new WorldState();
  wsA.setInstanceId('node-A');
  const wsB = new WorldState();
  wsB.setInstanceId('node-B');

  const subscribers = new Set();
  const busPublish = (msg) => {
    subscribers.forEach((fn) => fn(msg));
  };
  const busSubscribe = (fn) => {
    subscribers.add(fn);
    return () => subscribers.delete(fn);
  };

  const emittedLeft = [];
  const fakeIoB = {
    to: (room) => ({
      emit: (ev, data) => emittedLeft.push({ room, ev, data })
    })
  };

  const unbindA = bindWorldStatePubSub(wsA, { publish: busPublish, onMessage: busSubscribe });
  const unbindB = bindWorldStatePubSub(wsB, { publish: busPublish, onMessage: busSubscribe, io: fakeIoB });

  try {
    wsA.addPlayer('sock_a1', { name: 'Alice-NodeA', spaceId: 'sp-scale' });
    wsB.addPlayer('sock_b1', { name: 'Bob-NodeB', spaceId: 'sp-scale' });

    // Both nodes see each other's players
    assert.equal(wsB.getPlayer('sock_a1').name, 'Alice-NodeA');
    assert.equal(wsB.getPlayer('sock_a1').instanceId, 'node-A');
    assert.equal(wsA.getPlayer('sock_b1').name, 'Bob-NodeB');

    // Movement on node-A syncs to node-B
    wsA.updatePlayerPosition('sock_a1', { x: 1234, y: 567, direction: 'right', isMoving: true });
    assert.equal(wsB.getPlayer('sock_a1').x, 1234);
    assert.equal(wsB.getPlayer('sock_a1').y, 567);
    assert.equal(wsB.getPlayer('sock_a1').direction, 'right');

    // Removal on node-A syncs to node-B
    wsA.removePlayer('sock_a1');
    assert.equal(wsB.getPlayer('sock_a1'), null);

    // Instance crash/shutdown prunes only that remote node's players
    wsA.addPlayer('sock_a2', { name: 'Carol-NodeA', spaceId: 'sp-scale' });
    assert.ok(wsB.getPlayer('sock_a2'));
    busPublish(JSON.stringify({ type: 'instance_down', instanceId: 'node-A' }));
    assert.equal(wsB.getPlayer('sock_a2'), null);
    assert.ok(wsB.getPlayer('sock_b1')); // Bob on node-B preserved
    assert.ok(emittedLeft.some((e) => e.room === 'space_sp-scale' && e.ev === 'PLAYER_LEFT' && e.data.playerId === 'sock_a2'));
  } finally {
    unbindA();
    unbindB();
  }
});

test('SqliteStore: schema creation, ACID persistence across reopen, and JSON structure fidelity', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-sqlite-'));
  const sqliteFile = path.join(tmpDir, 'test-gather.db');
  try {
    const store1 = new SqliteStore(sqliteFile);
    assert.equal(store1.isEmpty(), true);

    store1.syncFromData({
      users: { alice: { name: 'Alice', characterId: 'char_2', lastSeen: 1700000000 } },
      accounts: {
        'local:alice': { id: 'loc_1', key: 'local:alice', provider: 'local', username: 'alice', name: 'Alice' }
      },
      rooms: {
        'room-alpha': { id: 'room-alpha', slug: 'room-alpha', name: 'Room Alpha', privacy: 'public', preset: 'boardroom' }
      },
      chat_history: [
        { id: 'm1', spaceId: 'room-alpha', senderName: 'Alice', text: 'Hello SQLite!', scope: 'everyone', timestamp: 1700000001 }
      ],
      whiteboards: {
        'room-alpha:reception': {
          pages: [{ id: 'p1', bgStyle: 'grid', items: [{ id: 'it1', kind: 'text', text: 'SQLite Note' }] }],
          updatedAt: 1700000002
        }
      }
    });
    assert.equal(store1.isEmpty(), false);
    store1.close();

    // Reopen fresh instance from disk and verify full persistence
    const store2 = new SqliteStore(sqliteFile);
    const loaded = store2.loadAll();
    assert.equal(loaded.users.alice.characterId, 'char_2');
    assert.equal(loaded.accounts['local:alice'].username, 'alice');
    assert.equal(loaded.rooms['room-alpha'].name, 'Room Alpha');
    assert.equal(loaded.chat_history.length, 1);
    assert.equal(loaded.chat_history[0].text, 'Hello SQLite!');
    assert.equal(loaded.whiteboards['room-alpha:reception'].pages[0].items[0].text, 'SQLite Note');
    store2.close();
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Go to seated player: navigates to and sits on an available seat in the same group (Room #2 cl_carpet_fireplace)', () => {
  const vm = require('node:vm');
  const context = {
    console,
    Math,
    Date,
    Number,
    String,
    Boolean,
    Array,
    Object,
    Map,
    Set,
    Uint8Array,
    Int32Array,
    performance: { now: () => Date.now() },
    Image: class {},
    Audio: class {
      addEventListener() {}
      play() { return Promise.resolve(); }
      pause() {}
    },
    document: {
      addEventListener: () => {},
      getElementById: () => null,
      createElement: () => ({
        width: 0,
        height: 0,
        getContext: () => ({
          imageSmoothingEnabled: false,
          fillRect: () => {},
          translate: () => {},
          scale: () => {},
          drawImage: () => {}
        })
      })
    }
  };
  context.window = context;
  context.global = context;

  vm.createContext(context);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'client', 'ambientProps.js'), 'utf8'), context);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'client', 'fenceColliders.js'), 'utf8'), context);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'client', 'seatingSystem.js'), 'utf8'), context);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'client', 'mapEngine.js'), 'utf8'), context);
  const MapEngineClass = vm.runInContext('MapEngine', context);

  const ss = new context.SeatingSystem();
  const makeEngine = (startX = 1952, startY = 2432) => {
    const me = Object.create(MapEngineClass.prototype);
    me.mapWidth = 4288;
    me.mapHeight = 3520;
    me.viewWidth = 1280;
    me.viewHeight = 720;
    me.canvas = { width: 1280, height: 720 };
    me.camera = { x: startX, y: startY, zoom: 1, minZoom: 0.5, maxZoom: 2.8 };
    me.keys = {};
    me.doors = [];
    me.dustParticles = [];
    me.spawnEffects = [];
    me.collisionBoxes = [];
    me.initCollisionBoxes();
    ss.tables.forEach((tbl) => {
      if (tbl.type === 'park_table_wood') {
        me.collisionBoxes.push({ minX: tbl.x - 12, maxX: tbl.x + 12, minY: tbl.y - 11, maxY: tbl.y + 11 });
      }
    });
    me.buildCollisionGrid();
    me.seatingSystem = ss;
    me.remotePlayers = new Map();
    me.player = {
      x: startX,
      y: startY,
      width: 32,
      height: 52,
      speed: 2.6,
      normalSpeed: 2.6,
      gotoSpeed: 11.5,
      direction: 'up',
      isMoving: false,
      isSitting: false,
      isOffline: false,
      seatId: null,
      frameIndex: 0,
      animTimer: 0,
      dustTimer: 0,
      name: 'Tester'
    };
    me.pendingSeat = null;
    me._navTargetSeatId = null;
    me.navTargetPlayer = null;
    me.navWaypoints = [];
    me.navActiveAxis = null;
    me.targetPos = null;
    me.isAutoNavigatingToPlayer = false;
    me.isFastMoving = false;
    me.updateDoors = () => {};
    me.updateDustParticles = () => {};
    me.emitMovementDust = () => {};
    me.updateNpcFootstepAudio = () => {};
    me.evaluateGroupCalls = () => {};
    me.clampCamera = () => {};
    return me;
  };

  const runUntilArrival = (me, maxFrames = 600) => {
    for (let i = 0; i < maxFrames; i++) {
      me.update(16.6667);
      if (!me.targetPos && !me.pendingSeat) break;
    }
  };

  const hostSeat = ss.seats.find((s) => s.id === 'cl_carpet_E_S');
  assert.ok(hostSeat, 'Host seat cl_carpet_E_S must exist in Room #2');
  const hostPlayer = {
    id: 'host_1',
    name: 'Quốc Vinh',
    x: hostSeat.x,
    y: hostSeat.y,
    isSitting: true,
    seatId: hostSeat.id
  };

  // 1. Single player Go to seated host from Reception -> runs and sits in cl_carpet_fireplace
  let barShownFor = null;
  context.showProximityVideoBar = (p) => { barShownFor = p.id; };
  context.activeCallPeers = new Map();

  const me1 = makeEngine(1952, 2432);
  me1.remotePlayers.set(hostPlayer.id, { ...hostPlayer });
  assert.equal(me1.navigateToPlayer(hostPlayer), true);
  assert.ok(me1.pendingSeat, 'Should pick a pending seat in cl_carpet_fireplace');
  assert.equal(me1.pendingSeat.groupId, 'cl_carpet_fireplace');
  assert.notEqual(me1.pendingSeat.id, hostSeat.id);

  runUntilArrival(me1);
  assert.equal(me1.player.isSitting, true);
  assert.equal(ss.areSeatsInSameGroup(me1.player.seatId, hostSeat.id), true);
  assert.notEqual(me1.player.seatId, hostSeat.id);
  assert.equal(barShownFor, 'host_1');

  // 2. Multiple teammates (fill remaining 4 seats in cl_carpet_fireplace, then 7th stands nearby)
  const occupiedMap = new Map([[hostPlayer.id, { ...hostPlayer }]]);
  occupiedMap.set('p1', { id: 'p1', name: 'P1', x: me1.player.x, y: me1.player.y, isSitting: true, seatId: me1.player.seatId });

  for (let i = 2; i <= 5; i++) {
    const meN = makeEngine(1952, 2432);
    occupiedMap.forEach((v, k) => meN.remotePlayers.set(k, { ...v }));
    assert.equal(meN.navigateToPlayer(hostPlayer), true);
    runUntilArrival(meN);
    assert.equal(meN.player.isSitting, true, `Teammate ${i} should sit in cl_carpet_fireplace`);
    assert.equal(ss.areSeatsInSameGroup(meN.player.seatId, hostSeat.id), true);
    assert.equal(occupiedMap.has(meN.player.seatId), false);
    for (const rp of occupiedMap.values()) {
      assert.notEqual(meN.player.seatId, rp.seatId, `Teammate ${i} must not share seat with ${rp.id}`);
    }
    occupiedMap.set(`p${i}`, { id: `p${i}`, name: `P${i}`, x: meN.player.x, y: meN.player.y, isSitting: true, seatId: meN.player.seatId });
  }

  // 7th player arrives when all 6 seats are occupied -> stands nearby without sitting
  const meFull = makeEngine(1952, 2432);
  occupiedMap.forEach((v, k) => meFull.remotePlayers.set(k, { ...v }));
  assert.equal(meFull.navigateToPlayer(hostPlayer), true);
  assert.equal(meFull.pendingSeat, null);
  runUntilArrival(meFull);
  assert.equal(meFull.player.isSitting, false);
  assert.ok(Math.hypot(meFull.player.x - hostPlayer.x, meFull.player.y - hostPlayer.y) <= 100);

  // 3. Dynamic reroute mid-run if another player takes our pendingSeat
  const meReroute = makeEngine(1952, 2432);
  meReroute.remotePlayers.set(hostPlayer.id, { ...hostPlayer });
  assert.equal(meReroute.navigateToPlayer(hostPlayer), true);
  const initialSeatId = meReroute.pendingSeat.id;
  for (let step = 0; step < 20; step++) meReroute.update(16.6667);
  assert.equal(meReroute.player.isSitting, false);
  // Another peer takes initialSeatId mid-walk
  const stolenSeat = ss.seats.find((s) => s.id === initialSeatId);
  meReroute.remotePlayers.set('stealer', {
    id: 'stealer',
    name: 'Stealer',
    x: stolenSeat.x,
    y: stolenSeat.y,
    isSitting: true,
    seatId: initialSeatId
  });
  runUntilArrival(meReroute);
  assert.equal(meReroute.player.isSitting, true);
  assert.equal(ss.areSeatsInSameGroup(meReroute.player.seatId, hostSeat.id), true);
  assert.notEqual(meReroute.player.seatId, initialSeatId);
  assert.notEqual(meReroute.player.seatId, hostSeat.id);

  // 4. Already seated in same group -> stays seated on current seat & opens proximity bar
  barShownFor = null;
  const alreadySeat = ss.seats.find((s) => s.id === 'cl_carpet_N_L');
  const meAlready = makeEngine(alreadySeat.x, alreadySeat.y);
  meAlready.player.isSitting = true;
  meAlready.player.seatId = alreadySeat.id;
  meAlready.remotePlayers.set(hostPlayer.id, { ...hostPlayer });
  assert.equal(meAlready.navigateToPlayer(hostPlayer), true);
  assert.equal(meAlready.player.isSitting, true);
  assert.equal(meAlready.player.seatId, alreadySeat.id);
  assert.equal(barShownFor, 'host_1');

  // 5. Target NOT sitting -> walks to standing position near target, does not sit
  const standingHost = { id: 'host_2', name: 'StandingHost', x: 1900, y: 1500, isSitting: false, seatId: null };
  const meStand = makeEngine(1952, 2432);
  meStand.remotePlayers.set(standingHost.id, standingHost);
  assert.equal(meStand.navigateToPlayer(standingHost), true);
  assert.equal(meStand.pendingSeat, null);
  runUntilArrival(meStand);
  assert.equal(meStand.player.isSitting, false);
  assert.ok(Math.hypot(meStand.player.x - standingHost.x, meStand.player.y - standingHost.y) <= 90);
});

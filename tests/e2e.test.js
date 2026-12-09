const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const puppeteer = require('puppeteer-core');

const DATA_FILE = path.join(__dirname, '..', 'server', 'database', 'data.json');

function resolveBrowserPath() {
  const candidates = [
    process.env.PUPPETEER_EXECUTABLE_PATH,
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
  ].filter(Boolean);
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  throw new Error('No headless Chromium/Edge binary found for E2E test.');
}

async function main() {
  const originalData = fs.existsSync(DATA_FILE) ? fs.readFileSync(DATA_FILE, 'utf8') : null;
  const tmpSqliteDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gs-e2e-db-'));
  const tmpSqlitePath = path.join(tmpSqliteDir, 'e2e.db');
  const port = 3465;
  const baseUrl = `http://localhost:${port}`;

  const serverProc = spawn('node', ['server/server.js'], {
    cwd: path.join(__dirname, '..'),
    env: {
      ...process.env,
      PORT: String(port),
      INSTANCE_ID: 'e2e-node-1',
      DB_DRIVER: 'sqlite',
      SQLITE_PATH: tmpSqlitePath
    },
    stdio: ['ignore', 'pipe', 'pipe']
  });

  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Server startup timeout')), 10000);
    serverProc.stdout.on('data', (chunk) => {
      if (chunk.toString().includes(String(port))) {
        clearTimeout(timer);
        resolve();
      }
    });
    serverProc.on('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`Server exited early with code ${code}`));
    });
  });

  const browser = await puppeteer.launch({
    executablePath: resolveBrowserPath(),
    headless: true,
    args: ['--no-sandbox']
  });

  const errors = [];
  try {
    const ctx1 = await browser.createBrowserContext();
    const ctx2 = await browser.createBrowserContext();
    const page1 = await ctx1.newPage();
    const page2 = await ctx2.newPage();

    [page1, page2].forEach((p, idx) => {
      p.on('pageerror', (err) => errors.push(`page${idx + 1} pageerror: ${err.message}`));
      p.on('console', (msg) => {
        if (msg.type() === 'error') errors.push(`page${idx + 1} console.error: ${msg.text()}`);
      });
    });

    // 1. Register local user on page1 to get gs_session cookie & verify /api/health metadata
    const healthRes = await fetch(`${baseUrl}/api/health`);
    const healthJson = await healthRes.json();
    assert.equal(healthJson.instanceId, 'e2e-node-1');
    assert.equal(healthJson.dbDriver, 'sqlite');
    assert.equal(healthJson.redisConnected, false);

    await page1.goto(`${baseUrl}/create-room`, { waitUntil: 'networkidle2' });
    const regStatus = await page1.evaluate(async () => {
      const r = await fetch('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'e2e_creator', password: 'Password123!' })
      });
      return r.status;
    });
    assert.equal(regStatus, 201);

    // 2. Create a room -> loading screen -> prejoinView
    await page1.waitForSelector('#crRoomNameInput');
    await page1.$eval('#crRoomNameInput', (el) => {
      el.value = 'E2E Collaboration Room';
      el.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await page1.click('#crSubmitBtn');

    await page1.waitForFunction(() => {
      const s = document.getElementById('roomTransitionScreen');
      return s && !s.classList.contains('hidden');
    }, { timeout: 3000 });

    await page1.waitForFunction(() => {
      const s = document.getElementById('roomTransitionScreen');
      const prejoin = document.getElementById('prejoinView');
      return s && s.classList.contains('hidden') && prejoin && !prejoin.classList.contains('hidden');
    }, { timeout: 5000 });

    const roomUrl = page1.url();
    assert.ok(roomUrl.includes('room='), `Expected room query param in URL, got ${roomUrl}`);
    const slug = new URL(roomUrl).searchParams.get('room');
    console.log('E2E PASS: Created room & transitioned through loading screen to prejoin:', slug);

    // 3. Join office on page1 -> loading screen -> officeView
    await page1.$eval('#userNameInput', (el) => {
      el.value = 'Alice';
      el.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await page1.click('#joinBtn');

    await page1.waitForFunction(() => {
      const s = document.getElementById('roomTransitionScreen');
      const office = document.getElementById('officeView');
      return s && s.classList.contains('hidden') && office && !office.classList.contains('hidden');
    }, { timeout: 6000 });

    // Verify Reception south wall corner blocks walking while actual glass entrance door is open
    const receptionCollision = await page1.evaluate(() => ({
      cornerWallBlocked: window.mapEngineInstance.checkCollision(54 * 32, 83 * 32),
      southDoorWalkable: !window.mapEngineInstance.checkCollision(61 * 32, 83 * 32)
    }));
    assert.equal(receptionCollision.cornerWallBlocked, true, 'Reception bottom-left corner wall must block players');
    assert.equal(receptionCollision.southDoorWalkable, true, 'Reception south glass sliding door must be walkable');

    // Verify remote player video bubble NEVER falls back to local webcam stream when remote stream is unavailable
    const remoteLeakCheck = await page1.evaluate(async () => {
      const me = window.mapEngineInstance;
      const srcCanvas = document.createElement('canvas');
      srcCanvas.width = 64;
      srcCanvas.height = 64;
      const sctx = srcCanvas.getContext('2d');
      sctx.fillStyle = '#00ff00';
      sctx.fillRect(0, 0, 64, 64);

      const officeVideo = document.getElementById('officeWebcamStream');
      const prevSrc = officeVideo ? officeVideo.srcObject : null;
      const mockStream = srcCanvas.captureStream(10);
      if (officeVideo) {
        officeVideo.srcObject = mockStream;
        await officeVideo.play().catch(() => {});
      }

      const testCanvas = document.createElement('canvas');
      testCanvas.width = 160;
      testCanvas.height = 160;
      const tctx = testCanvas.getContext('2d');
      const fakeRemote = { x: 80, y: 120, height: 52, name: 'RemotePeer' };
      me.renderVideoBubble(tctx, fakeRemote, null, 'RemotePeer');
      // Sample top-left area inside bubble (x=48..112, y=4..62): must NOT be green (#00ff00) from officeWebcamStream
      const px = tctx.getImageData(60, 20, 1, 1).data;

      mockStream.getTracks().forEach((t) => t.stop());
      if (officeVideo) officeVideo.srcObject = prevSrc;
      return { r: px[0], g: px[1], b: px[2] };
    });
    assert.ok(!(remoteLeakCheck.g > 200 && remoteLeakCheck.r < 40 && remoteLeakCheck.b < 40), 'Remote bubble must never draw local officeWebcamStream');

    // 4. Join same room on page2
    await page2.goto(`${baseUrl}/character?room=${encodeURIComponent(slug)}`, { waitUntil: 'networkidle2' });
    await page2.$eval('#userNameInput', (el) => {
      el.value = 'Bob';
      el.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await page2.click('#joinBtn');

    await page2.waitForFunction(() => {
      const s = document.getElementById('roomTransitionScreen');
      const office = document.getElementById('officeView');
      return s && s.classList.contains('hidden') && office && !office.classList.contains('hidden');
    }, { timeout: 6000 });

    // Move both Alice and Bob into Central Lounge (Room #2) where standing proximity starts calls
    await Promise.all([page1, page2].map(async (p) => {
      await p.evaluate(() => {
        if (window.mapEngineInstance && window.mapEngineInstance.player) {
          window.mapEngineInstance.player.x = 1728;
          window.mapEngineInstance.player.y = 1472;
          window.mapEngineInstance.evaluateGroupCalls();
        }
      });
      await p.keyboard.down('ArrowUp');
      await new Promise((r) => setTimeout(r, 120));
      await p.keyboard.up('ArrowUp');
    }));

    // Wait for proximity call dock whiteboard button to appear on both pages
    await page1.waitForFunction(() => {
      const btn = document.getElementById('dockWhiteboardBtn');
      return btn && !btn.classList.contains('hidden');
    }, { timeout: 6000 });
    await page2.waitForFunction(() => {
      const btn = document.getElementById('dockWhiteboardBtn');
      return btn && !btn.classList.contains('hidden');
    }, { timeout: 6000 });
    console.log('E2E PASS: Both users entered office and connected in call');

    // 5. Open Whiteboard on both pages and verify title is not "Untitled"
    await page1.click('#dockWhiteboardBtn');
    await page2.click('#dockWhiteboardBtn');
    await page1.waitForFunction(() => {
      const m = document.getElementById('whiteboardModal');
      return m && !m.classList.contains('hidden');
    });
    await page2.waitForFunction(() => {
      const m = document.getElementById('whiteboardModal');
      return m && !m.classList.contains('hidden');
    });

    const titleText = await page1.$eval('#whiteboardRoomTitle', (el) => el.textContent);
    assert.ok(!titleText.startsWith('Untitled'), `Expected room name in title, got ${titleText}`);

    // Draw on page1 and draw on page2, then undo on page1 -> page2's item must remain!
    await page1.evaluate(() => {
      window.whiteboardManager.pushUndoSnapshot(0);
      window.whiteboardManager.commitNewItem(0, {
        id: 'p1_stroke',
        kind: 'text',
        x: 40,
        y: 40,
        text: 'Alice Note',
        fontSize: 18,
        color: '#111827',
        alpha: 1
      });
    });
    await page2.waitForFunction(() => {
      const items = window.whiteboardManager?.pages?.[0]?.items || [];
      return items.some((it) => it.id === 'p1_stroke');
    }, { timeout: 4000 });

    await page2.evaluate(() => {
      window.whiteboardManager.pushUndoSnapshot(0);
      window.whiteboardManager.commitNewItem(0, {
        id: 'p2_stroke',
        kind: 'text',
        x: 120,
        y: 120,
        text: 'Bob Note',
        fontSize: 18,
        color: '#2563eb',
        alpha: 1
      });
    });
    await page1.waitForFunction(() => {
      const items = window.whiteboardManager?.pages?.[0]?.items || [];
      return items.some((it) => it.id === 'p2_stroke');
    }, { timeout: 4000 });

    // Undo on page1 -> removes p1_stroke while preserving p2_stroke on both pages
    await page1.evaluate(() => window.whiteboardManager.undo());
    await page2.waitForFunction(() => {
      const items = window.whiteboardManager?.pages?.[0]?.items || [];
      return !items.some((it) => it.id === 'p1_stroke') && items.some((it) => it.id === 'p2_stroke');
    }, { timeout: 4000 });
    console.log('E2E PASS: Whiteboard real-time sync & non-destructive collaborative undo verified');

    // 6. Real WebRTC DataChannel P2P File Transfer (page1 -> page2 without touching Socket.io)
    await page1.click('#whiteboardCloseBtn');
    await page2.click('#whiteboardCloseBtn');

    // Wait for WebRTC P2P file DataChannel between page1 and page2 to reach 'open'
    await page1.waitForFunction(() => {
      const wm = window.webrtcManager;
      if (!wm || !wm.dataChannels) return false;
      for (const dc of wm.dataChannels.values()) {
        if (dc && dc.readyState === 'open') return true;
      }
      return false;
    }, { timeout: 8000 });

    await page1.evaluate(async () => {
      const peerIds = Array.from(window.activeCallPeers.keys());
      const content = 'Gather Space P2P DataChannel Payload Verification!';
      const file = new window.File([content], 'p2p-demo.txt', { type: 'text/plain' });
      await window.webrtcManager.sendFileToPeers(peerIds, file);
    });

    await page2.waitForFunction(() => {
      const dl = document.querySelector('#p2pTransferList a.p2p-card-btn.download');
      return dl && dl.getAttribute('download') === 'p2p-demo.txt' && dl.href.startsWith('blob:');
    }, { timeout: 8000 });

    const receivedText = await page2.evaluate(async () => {
      const dl = document.querySelector('#p2pTransferList a.p2p-card-btn.download');
      const res = await fetch(dl.href);
      return res.text();
    });
    assert.equal(receivedText, 'Gather Space P2P DataChannel Payload Verification!');
    console.log('E2E PASS: P2P WebRTC DataChannel file transfer verified end-to-end');

    // 7. Toggle Network Monitor HUD on page1 and verify live TCP RTT, WebRTC stats, Topology & Force TURN toggle
    await page1.click('#networkHudToggleBtn');
    await page1.waitForFunction(() => {
      const hud = document.getElementById('networkMonitorHud');
      const rtt = document.getElementById('netHudRtt')?.textContent || '';
      const peers = document.getElementById('netHudPeers')?.textContent || '';
      const topo = document.getElementById('netHudTopology')?.textContent || '';
      return hud && !hud.classList.contains('hidden') && /^\d+\s+ms$/.test(rtt.trim()) && peers.includes('1 peer') && topo.includes('P2P Mesh');
    }, { timeout: 6000 });
    const hudPos = await page1.evaluate(() => {
      const pill = document.getElementById('networkHudToggleBtn').getBoundingClientRect();
      const hud = document.getElementById('networkMonitorHud').getBoundingClientRect();
      return {
        pillTop: pill.top,
        pillRight: pill.right,
        hudTop: hud.top,
        hudRight: hud.right,
        vw: window.innerWidth
      };
    });
    assert.ok(hudPos.pillTop < 80 && hudPos.pillRight > hudPos.vw - 220, 'Net HUD pill should be in top-right');
    assert.ok(hudPos.hudTop < 100 && hudPos.hudRight > hudPos.vw - 100, 'Net HUD panel should be in top-right');
    await page1.click('#netHudForceTurnBtn');
    const relayText = await page1.$eval('#netHudForceTurnBtn', (el) => el.textContent.trim());
    assert.equal(relayText, 'Force TURN Relay: ON');
    await page1.click('#netHudForceTurnBtn');
    await page1.click('#networkHudCloseBtn');
    const hudClosed = await page1.$eval('#networkMonitorHud', (el) => el.classList.contains('hidden'));
    assert.equal(hudClosed, true);
    console.log('E2E PASS: Network Monitor HUD live RTT, topology & TURN toggle verified');

    // 8. Wave shows waving hand badge on caller's video card + Direct DM auto-expands tall chat card on receiver
    await page1.evaluate(() => {
      const peer = window.activeCallPeers && window.activeCallPeers.values().next().value;
      if (peer && typeof window.openUserProfileCard === 'function') {
        window.openUserProfileCard(peer);
      }
    });
    await page1.click('#profileCardWaveBtn');
    await page1.waitForFunction(() => {
      const b = document.querySelector('#localCallCard .call-wave-badge');
      return b && !b.classList.contains('hidden');
    }, { timeout: 4000 });
    await page2.waitForFunction(() => {
      const b = document.querySelector('#remoteCallCard .call-wave-badge');
      return b && !b.classList.contains('hidden');
    }, { timeout: 4000 });

    await page1.evaluate(() => {
      const input = document.getElementById('profileCardMsgInput');
      const form = document.getElementById('profileCardMsgForm');
      input.value = 'Hello auto-expand DM!';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    await page2.waitForFunction(() => {
      const card = document.getElementById('userProfileCard');
      const msgs = document.getElementById('profileChatMessages');
      return card && !card.classList.contains('hidden') && card.classList.contains('chat-expanded') && msgs && msgs.textContent.includes('Hello auto-expand DM!');
    }, { timeout: 5000 });
    console.log('E2E PASS: Wave hand badge on caller video card & auto-expanded DM card on receiver verified');

    // 8.5 Go to seated user in Room #2 central fireplace group (cl_carpet_fireplace)
    await page1.evaluate(() => {
      const me = window.mapEngineInstance;
      const seat = me.seatingSystem.seats.find((s) => s.id === 'cl_carpet_E_S');
      me.sitOnSeat(seat);
    });
    await page2.bringToFront();
    await page2.evaluate(() => {
      const me = window.mapEngineInstance;
      me.standUp(false);
      me.player.x = 1952;
      me.player.y = 2432;
    });
    await page2.waitForFunction(() => {
      const me = window.mapEngineInstance;
      const alice = Array.from(me.remotePlayers.values()).find((rp) => rp.name === 'Alice');
      return alice && alice.isSitting && alice.seatId === 'cl_carpet_E_S';
    }, { timeout: 5000 });
    await page2.evaluate(() => {
      const me = window.mapEngineInstance;
      const alice = Array.from(me.remotePlayers.values()).find((rp) => rp.name === 'Alice');
      window.openUserProfileCard(alice);
    });
    await page2.click('#profileCardGotoBtn');
    await page2.waitForFunction(() => {
      const me = window.mapEngineInstance;
      return me.player.isSitting && me.seatingSystem.areSeatsInSameGroup(me.player.seatId, 'cl_carpet_E_S');
    }, { timeout: 10000 });
    const bobSeatedState = await page2.evaluate(() => ({
      isSitting: window.mapEngineInstance.player.isSitting,
      seatId: window.mapEngineInstance.player.seatId
    }));
    assert.equal(bobSeatedState.isSitting, true);
    assert.notEqual(bobSeatedState.seatId, 'cl_carpet_E_S');
    console.log('E2E PASS: Go to seated user in Room #2 central fireplace group seated Bob on:', bobSeatedState.seatId);

    // 9. Leave room cleanly on page1
    await page1.evaluate(() => window.leaveWorkspaceToRoomSelector());
    await page1.waitForFunction(() => {
      const cv = document.getElementById('createRoomView');
      return cv && !cv.classList.contains('hidden');
    }, { timeout: 5000 });
    console.log('E2E PASS: Left room cleanly back to room selector');

    assert.deepEqual(errors, [], `Unexpected browser errors: ${errors.join(' | ')}`);
  } finally {
    await browser.close();
    if (serverProc && serverProc.exitCode === null) {
      await new Promise((resolve) => {
        const done = () => resolve();
        serverProc.once('exit', done);
        serverProc.kill();
        setTimeout(done, 2000);
      });
    }
    if (originalData !== null) {
      fs.writeFileSync(DATA_FILE, originalData, 'utf8');
    }
    fs.rmSync(tmpSqliteDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error('E2E TEST FAILED:', err);
  process.exit(1);
});

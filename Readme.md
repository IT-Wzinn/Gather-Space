<div align="center">

<img src="client/assets/logo.png" alt="Gather Space" width="210" />

<h3>A real-time 2D/3D spatial collaboration workspace where teams connect naturally.</h3>

<p>
  Walk across an interactive pixel-art campus, drop into link-free WebRTC calls by proximity,<br />
  sketch on room-isolated whiteboards, and transfer files directly peer-to-peer.
</p>

<p>
  <a href="https://nodejs.org/"><img src="https://img.shields.io/badge/Node.js-18%2B-339933?style=flat-square&logo=node.js&logoColor=white" alt="Node.js 18+" /></a>
  <a href="https://socket.io/"><img src="https://img.shields.io/badge/Socket.io-4.7.5-010101?style=flat-square&logo=socket.io&logoColor=white" alt="Socket.io 4.7.5" /></a>
  <a href="https://webrtc.org/"><img src="https://img.shields.io/badge/WebRTC-Mesh%20%2F%20SFU-2563EB?style=flat-square&logo=webrtc&logoColor=white" alt="WebRTC Mesh / SFU" /></a>
  <a href="https://threejs.org/"><img src="https://img.shields.io/badge/Three.js-0.187-111827?style=flat-square&logo=threedotjs&logoColor=white" alt="Three.js 0.187" /></a>
  <a href="https://livekit.io/"><img src="https://img.shields.io/badge/LiveKit-SFU-7C3AED?style=flat-square" alt="LiveKit SFU" /></a>
  <a href="package.json"><img src="https://img.shields.io/badge/License-ISC-64748B?style=flat-square" alt="ISC License" /></a>
</p>

<p>
  <a href="#overview">Overview</a> ·
  <a href="#visual-tour">Visual Tour</a> ·
  <a href="#features">Features</a> ·
  <a href="#architecture">Architecture</a> ·
  <a href="#quick-start">Quick Start</a> ·
  <a href="#configuration">Configuration</a>
</p>

<br />

<img src="docs/media/landing-hero.png" alt="Gather Space — 2D/3D Spatial Collaboration Platform" width="100%" />

</div>

---

## Overview

**Gather Space** bridges lightweight 2D pixel-art workspaces with an interactive `Three.js` 3D campus preview. Instead of scheduling meeting links, teammates move freely across rooms and lounges—automatically initiating peer-to-peer audio, video, screen sharing, and file transfers when they cross paths.

<div align="center">

| **14 Zones** | **250 px Radius** | **100 MB P2P** | **Mesh ↔ SFU** |
| :---: | :---: | :---: | :---: |
| Offices, boardrooms, café & Zen garden | Spatial proximity calls & nearby chat | Direct `DataChannel` file sharing | Automatic `LiveKit` scaling for larger groups |

</div>

---

## Visual Tour

<table width="100%">
  <tr>
    <td width="50%" align="center" valign="top">
      <strong>3D Campus Diorama (<code>Three.js</code>)</strong><br /><br />
      <img src="docs/media/showcase-3d-space.gif" alt="3D Campus Diorama Showcase" width="100%" /><br /><br />
      <sub>Interactive WebGL floorplan with zone camera switching and animated actors.</sub>
    </td>
    <td width="50%" align="center" valign="top">
      <strong>Link-Free Video & Screen Share (<code>WebRTC</code>)</strong><br /><br />
      <img src="docs/media/showcase-video-call.gif" alt="Proximity Video Call Showcase" width="100%" /><br /><br />
      <sub>Instant audio, webcam, and HD screen sharing triggered by proximity or room entry.</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center" valign="top">
      <strong>GLSL Acoustic Waves (<code>WebGL Shader</code>)</strong><br /><br />
      <img src="docs/media/showcase-proximity-glsl.gif" alt="GLSL Proximity Waves Showcase" width="100%" /><br /><br />
      <sub>Custom GLSL shader visualizing real-time proximity communication range.</sub>
    </td>
    <td width="50%" align="center" valign="top">
      <strong>Room-Isolated Whiteboard (<code>Canvas</code>)</strong><br /><br />
      <img src="docs/media/showcase-whiteboard.gif" alt="Collaborative Whiteboard Showcase" width="100%" /><br /><br />
      <sub>Multi-page collaborative canvas with live remote cursors synced per room.</sub>
    </td>
  </tr>
</table>

<details>
<summary><b>Preview: Full 2D Virtual Office Workspace (<code>/office</code>)</b></summary>
<br />
<img src="docs/media/virtual-office.png" alt="Gather Space 2D Virtual Office" width="100%" />
</details>

---

## Features

<table width="100%">
  <tr>
    <td width="50%" valign="top">
      <h4>🗺️ 2D / 3D Spatial Campus</h4>
      <ul>
        <li>Interactive <code>Three.js</code> 3D landing diorama paired with a <code>4288 × 3520</code> px HTML5 Canvas 2D campus across <code>14</code> distinct zones.</li>
        <li>Click-to-move pathfinding, 4-directional group seating, Day / Sunset / Night lighting, avatar &amp; pet selection, and <code>90</code> synchronized NPCs.</li>
      </ul>
    </td>
    <td width="50%" valign="top">
      <h4>🎥 Link-Free Proximity &amp; Room Calls</h4>
      <ul>
        <li>Automatic <code>WebRTC</code> webcam, microphone, and screen sharing when approaching peers (<code>250 px</code>) or stepping into meeting rooms.</li>
        <li>Map &amp; Grid call layouts, conversation privacy locking, wave alerts, and passcode-protected rooms.</li>
      </ul>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h4>🔀 Adaptive Mesh → LiveKit SFU</h4>
      <ul>
        <li>Uses low-latency P2P Full Mesh for small calls and switches to a <code>LiveKit</code> SFU when peers exceed <code>SFU_PEER_THRESHOLD</code> (default <code>4</code>).</li>
        <li>Built-in Google STUN with optional <code>Coturn</code> ephemeral HMAC-SHA1 TURN relay for strict NAT environments.</li>
      </ul>
    </td>
    <td width="50%" valign="top">
      <h4>📦 Direct P2P File Transfer</h4>
      <ul>
        <li>Transfers files up to <code>100 MB</code> directly browser-to-browser over <code>WebRTC</code> <code>SCTP</code> DataChannels.</li>
        <li><code>16 KB</code> binary framing with buffered backpressure flow control—zero file payload relayed through the server.</li>
      </ul>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h4>🎨 Collaborative Whiteboard</h4>
      <ul>
        <li>Multi-page, room-isolated drawing board supporting pen, eraser, vector shapes, text, laser pointer, and image paste.</li>
        <li>Real-time remote cursors, per-page undo/redo stacks, and persistent room board snapshots.</li>
      </ul>
    </td>
    <td width="50%" valign="top">
      <h4>📊 Spatial Chat, Telemetry &amp; Scaling</h4>
      <ul>
        <li><code>Everyone</code>, <code>Nearby</code> (<code>250 px</code>), and <code>Direct Message</code> channels with persistent history.</li>
        <li>Live <strong>Network HUD</strong> (RTT, packet rate, WebRTC bitrate, jitter, loss), <code>SQLite</code>/<code>JSON</code> persistence, Google OAuth 2.0, and optional <code>Redis</code> scaling.</li>
      </ul>
    </td>
  </tr>
</table>

---

## Architecture

Gather Space decouples **authoritative state & signaling** (`Express` + `Socket.io`) from **real-time media & file streams** (`WebRTC` P2P / `LiveKit` SFU):

```mermaid
flowchart LR
    Clients["Browser Clients<br/>(2D Canvas · Three.js · WebRTC)"]
    Server["App Server<br/>(Express · Socket.io · WorldState)"]
    Store[("SQLite / JSON<br/>+ Optional Redis")]
    Media["STUN / Coturn TURN<br/>+ Optional LiveKit SFU"]

    Clients <== "WebSocket (Movement, Chat, Whiteboard, Signaling)" ==> Server
    Server --- Store
    Clients <-. "WebRTC (Audio, Video, Screen, DataChannel Files)" .-> Clients
    Clients <-. "ICE / Relay / SFU Fallback" .-> Media
```

<details>
<summary><b>Project Structure</b></summary>

```text
Gather-Space/
├── client/
│   ├── index.html             # Multi-view SPA (Landing 3D, Prejoin, 2D Office, Chat)
│   ├── app.js                 # Socket.io client, input handling & UI state
│   ├── mapEngine.js           # 2D Canvas engine, pathfinding & proximity triggers
│   ├── landing3d.js           # Three.js 3D diorama & GLSL acoustic wave shader
│   ├── webrtcManager.js       # WebRTC mesh, DataChannel & ICE/TURN lifecycle
│   ├── sfuManager.js          # Adaptive Mesh <-> LiveKit SFU switcher
│   ├── p2pFileTransfer.js     # Chunked P2P file transfer with flow control
│   ├── whiteboard.js          # Multi-page collaborative whiteboard
│   ├── networkMonitor.js      # Real-time TCP & WebRTC metrics collector
│   ├── ambientEffects.js      # Day / Sunset / Night lighting & ambient particles
│   └── seatingSystem.js       # 4-directional seats, tables & group seating
├── server/
│   ├── server.js              # Express + Socket.io entrypoint & rate limiters
│   ├── npcManager.js          # Autonomous campus NPCs
│   ├── core/
│   │   ├── worldState.js      # In-memory space & player state
│   │   ├── geocastRouter.js   # Euclidean proximity router (250 px)
│   │   ├── redisAdapter.js    # Optional multi-node Redis Pub/Sub sync
│   │   └── rateLimiter.js     # HTTP & socket rate limiting
│   ├── handlers/              # Movement, room, chat, auth, WebRTC, SFU & whiteboard
│   └── database/              # SQLite (node:sqlite) & JSON persistence
├── docker/                    # Coturn & LiveKit configuration
├── docker-compose.yml         # Optional Redis + Coturn + LiveKit stack
├── tests/                     # Unit & Puppeteer E2E test suites
└── docs/media/                # Showcase screenshots & GIFs
```

</details>

---

## Quick Start

### 1. Run Locally

Requires **Node.js 18+** (Node 24+ enables built-in `node:sqlite`; earlier versions automatically fall back to JSON storage).

```bash
git clone https://github.com/IT-Wzinn/Gather-Space.git
cd Gather-Space
npm install
npm start
```

Open **`http://localhost:3000`** in your browser.

### 2. Optional: TURN, SFU & Redis via Docker

Enable NAT relay (`Coturn`), large-room SFU (`LiveKit`), and multi-node `Redis` synchronization:

```bash
cp .env.example .env
docker compose up -d
npm start
```

### Scripts

| Command | Purpose |
| :--- | :--- |
| `npm start` | Start production server (`port 3000`) |
| `npm run dev` | Start development server with `nodemon` |
| `npm test` | Run unit tests (`node --test`) |
| `npm run test:e2e` | Run Puppeteer end-to-end tests |
| `npm run lint` | Lint `server`, `client`, and `tests` with ESLint |
| `npm run build:map` | Rebuild map metadata and blueprint assets |

---

## Controls

| Shortcut | Action |
| :--- | :--- |
| `W A S D` / `Arrow Keys` | Move avatar across the campus |
| `E` | Sit on or stand up from the nearest chair or bench |
| `Click` / `Drag` | Click-to-move or pan the camera |
| `Ctrl + K` / `Ctrl + F` | Search online people and rooms |
| `Esc` | Close active modals or menus |

---

## Configuration

All environment variables are optional for single-node local runs (see [`.env.example`](.env.example)):

| Variable | Default | Description |
| :--- | :--- | :--- |
| `PORT` | `3000` | HTTP and WebSocket server port |
| `DB_DRIVER` | `sqlite` | Persistence backend (`sqlite` or `json`) |
| `REDIS_URL` | — | Enables cross-instance Socket.io & `WorldState` sync |
| `TURN_URLS` / `TURN_SECRET` | — | Coturn relay configuration for restricted networks |
| `LIVEKIT_URL` / `SFU_PEER_THRESHOLD` | `4` | Switches calls from P2P Mesh to LiveKit SFU above threshold |
| `GOOGLE_CLIENT_ID` / `SESSION_SECRET` | — | Enables Google OAuth 2.0 sign-in and signed cookies |

> Runtime health, active user count, storage driver, and scaling mode are exposed at `GET /api/health`.

---

## Tech Stack

| Layer | Technologies |
| :--- | :--- |
| **Frontend** | Vanilla ES6+, HTML5 Canvas 2D, Three.js `0.187` (WebGL / GLSL), WebRTC API |
| **Backend** | Node.js, Express `4.19`, Socket.io `4.7.5` |
| **Storage & Scaling** | SQLite (`node:sqlite`) / JSON, Redis (`@socket.io/redis-adapter`) |
| **Media & DevOps** | Google STUN, Coturn (`TURN`), LiveKit (`SFU`), Docker Compose, ESLint |

---

## Contributing

1. Fork the repository and create your branch (`git checkout -b feat/your-feature`).
2. Run checks locally before opening a pull request:
   ```bash
   npm run lint && npm test
   ```
3. Submit a pull request with a clear summary of your changes.

## License

Licensed under the [ISC License](package.json).

---

<div align="center">

<sub>Built with Node.js, Socket.io, WebRTC, and Three.js · <a href="#top">Back to top ↑</a></sub>

</div>

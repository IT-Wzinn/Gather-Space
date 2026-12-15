<div align="center">

# 🌐 Gather Space

**A real-time 2D/3D spatial collaboration platform with proximity video calls, shared whiteboards, and P2P file sharing.**

[![Node.js](https://img.shields.io/badge/Node.js-18%2B-339933?style=flat-square&logo=node.js&logoColor=white)](https://nodejs.org/)
[![Socket.io](https://img.shields.io/badge/Socket.io-4.7.5-010101?style=flat-square&logo=socket.io&logoColor=white)](https://socket.io/)
[![WebRTC](https://img.shields.io/badge/WebRTC-Mesh%20%2F%20SFU-2563EB?style=flat-square&logo=webrtc&logoColor=white)](https://webrtc.org/)
[![Three.js](https://img.shields.io/badge/Three.js-0.187-000000?style=flat-square&logo=threedotjs&logoColor=white)](https://threejs.org/)
[![LiveKit](https://img.shields.io/badge/LiveKit-SFU-7C3AED?style=flat-square)](https://livekit.io/)

[Demo](#-demo) · [Features](#-features) · [Architecture](#-architecture) · [Getting Started](#-getting-started) · [Configuration](#-configuration)

<br />

<img src="docs/media/landing-hero.png" alt="Gather Space Landing Hero" width="100%" />

</div>

---

## ✨ Demo

| 3D Campus Diorama | Link-Free Proximity Video |
| :---: | :---: |
| <img src="docs/media/showcase-3d-space.gif" alt="3D Space Showcase" width="100%" /> | <img src="docs/media/showcase-video-call.gif" alt="Video Call Showcase" width="100%" /> |
| Interactive `Three.js` 3D floorplan with zone switching and animated actors. | Automatic WebRTC audio, video, and HD screen sharing without meeting links. |

| GLSL Proximity Waves | Room-Isolated Whiteboard |
| :---: | :---: |
| <img src="docs/media/showcase-proximity-glsl.gif" alt="3D Proximity Acoustic Waves GLSL" width="100%" /> | <img src="docs/media/showcase-whiteboard.gif" alt="Room-by-Room Shared Whiteboard" width="100%" /> |
| Real-time `GLSL` shader visualizing proximity communication range. | Multi-page collaborative canvas with live cursors synced per room. |

<details>
<summary><b>📸 Preview: 2D Virtual Office Workspace (<code>/office</code>)</b></summary>
<br />
<img src="docs/media/virtual-office.png" alt="Gather Space 2D Virtual Office" width="100%" />
</details>

---

## 🚀 Features

- **2D & 3D Spatial Office** — Explore an interactive `Three.js` landing diorama before stepping into a `60 FPS` HTML5 Canvas campus with click-to-move pathfinding, seating groups, ambient props, and autonomous NPCs.
- **Proximity & Room Video Calls** — Walk near teammates (`250 px` radius) or enter a meeting room to trigger WebRTC webcam, mic, and screen-share sessions automatically—with conversation locking and wave alerts.
- **Adaptive Mesh → SFU** — Connects peers via WebRTC Full Mesh for small groups and switches seamlessly to a `LiveKit` SFU when calls exceed `SFU_PEER_THRESHOLD` (default `4`), backed by Google STUN and optional `Coturn` TURN relay.
- **Direct P2P File Transfer** — Share files up to `100 MB` directly between browsers over WebRTC `DataChannel` with chunked backpressure control and zero server media relay.
- **Collaborative Whiteboard** — Multi-page, room-isolated drawing board supporting freehand ink, vector shapes, text, laser pointer, image paste, undo/redo, and live remote cursors.
- **Spatial Chat & Network HUD** — Switch between `Everyone`, `Nearby`, and `Direct Message` channels, and monitor live RTT, packet rate, WebRTC bitrate, jitter, and packet loss from the built-in HUD.
- **Flexible Persistence & Scaling** — Runs out of the box with `SQLite` (automatic `JSON` fallback) and supports optional `Redis` Pub/Sub synchronization across multiple server instances, plus Google OAuth 2.0 or guest access.

---

## 🏗️ Architecture

Gather Space decouples **real-time state & signaling** (`Express` + `Socket.io`) from **media & file streams** (`WebRTC` P2P / `LiveKit` SFU):

```mermaid
flowchart LR
    Clients["Browser Clients\n(2D Canvas · Three.js · WebRTC)"]
    Server["App Server\n(Express · Socket.io · WorldState)"]
    Store[("SQLite / JSON\n+ Optional Redis")]
    Media["STUN / Coturn TURN\n+ Optional LiveKit SFU"]

    Clients <== "WebSocket (Movement, Chat, Whiteboard, Signaling)" ==> Server
    Server --- Store
    Clients <-. "WebRTC (Audio, Video, Screen, DataChannel Files)" .-> Clients
    Clients <-. "ICE / Relay / SFU Fallback" .-> Media
```

<details>
<summary><b>📁 Project Structure</b></summary>

```text
Gather-Space/
├── client/
│   ├── index.html             # Multi-view SPA (Landing 3D, Prejoin, 2D Office, Chat)
│   ├── app.js                 # Socket.io client, input loop & UI state
│   ├── mapEngine.js           # 2D Canvas tile engine, collisions & proximity detection
│   ├── landing3d.js           # Three.js 3D diorama & GLSL acoustic wave shader
│   ├── webrtcManager.js       # WebRTC mesh, DataChannel & ICE/TURN lifecycle
│   ├── sfuManager.js          # Adaptive Mesh <-> LiveKit SFU switcher
│   ├── p2pFileTransfer.js     # Chunked P2P file transfer with flow control
│   ├── whiteboard.js          # Multi-page collaborative whiteboard
│   ├── networkMonitor.js      # Real-time TCP/WebRTC metrics collector
│   └── seatingSystem.js       # 4-directional seats, tables & group interactions
├── server/
│   ├── server.js              # Express + Socket.io entrypoint & rate limiters
│   ├── npcManager.js          # Autonomous campus NPCs
│   ├── core/
│   │   ├── worldState.js      # In-memory space & player state
│   │   ├── geocastRouter.js   # Spatial proximity radius filter
│   │   ├── redisAdapter.js    # Optional multi-node Redis Pub/Sub sync
│   │   └── rateLimiter.js     # HTTP endpoint rate limiting
│   ├── handlers/              # Movement, room, chat, auth, WebRTC, SFU & whiteboard
│   └── database/              # SQLite (node:sqlite) & JSON persistence
├── docker/                    # Coturn & LiveKit configuration
├── docker-compose.yml         # Optional Redis + Coturn + LiveKit stack
├── tests/                     # Unit & Puppeteer E2E test suites
└── docs/media/                # Showcase screenshots & GIFs
```

</details>

---

## ⚡ Getting Started

### 1. Run Locally

Requires **Node.js 18+** (Node 24+ recommended for built-in `node:sqlite`; older versions fall back to JSON storage).

```bash
npm install
npm start
```

Open **`http://localhost:3000`** in your browser.

### 2. Optional: TURN, SFU & Redis (Docker)

To enable NAT relay (`Coturn`), large-room SFU (`LiveKit`), or horizontal scaling (`Redis`):

```bash
cp .env.example .env
docker compose up -d
npm start
```

### Scripts

| Command | Description |
| :--- | :--- |
| `npm start` | Start production server on port `3000` |
| `npm run dev` | Start development server with `nodemon` |
| `npm test` | Run unit tests (`node --test`) |
| `npm run test:e2e` | Run Puppeteer end-to-end tests |
| `npm run lint` | Lint `server`, `client`, and `tests` with ESLint |
| `npm run build:map` | Rebuild map metadata and blueprint assets |

---

## 🛠️ Tech Stack

| Layer | Technologies |
| :--- | :--- |
| **Frontend** | Vanilla ES6+, HTML5 Canvas 2D, Three.js `0.187` (WebGL / GLSL), WebRTC API |
| **Backend** | Node.js, Express `4.19`, Socket.io `4.7.5` |
| **Data & Scaling** | SQLite (`node:sqlite`) / JSON, Redis (`@socket.io/redis-adapter`) |
| **Media Infrastructure** | Google STUN, Coturn (`TURN`), LiveKit (`SFU`) |

---

## 🎮 Controls

| Input | Action |
| :--- | :--- |
| `W A S D` / `Arrow Keys` | Move avatar across the campus |
| `E` | Sit on or stand up from the nearest seat |
| `Click` / `Drag` | Pan camera or click-to-move on the map |
| `Ctrl + K` / `Ctrl + F` | Search active people and rooms |
| `Esc` | Close open modals or menus |

---

## ⚙️ Configuration

All environment variables are optional for local single-node usage (see [`.env.example`](.env.example)):

| Variable | Default | Purpose |
| :--- | :--- | :--- |
| `PORT` | `3000` | HTTP & WebSocket server port |
| `DB_DRIVER` | `sqlite` | Persistence driver (`sqlite` or `json`) |
| `REDIS_URL` | — | Enables multi-instance Socket.io & `WorldState` sync |
| `TURN_URLS` / `TURN_SECRET` | — | Coturn relay configuration for strict NATs |
| `LIVEKIT_URL` / `SFU_PEER_THRESHOLD` | `4` | Switches calls from P2P Mesh to LiveKit SFU above threshold |
| `GOOGLE_CLIENT_ID` / `SESSION_SECRET` | — | Enables Google OAuth 2.0 sign-in and signed sessions |

> Health & runtime status (active users, DB driver, Redis scaling mode) are exposed at `GET /api/health`.

---

## 🤝 Contributing

Contributions are welcome:

1. Fork the repository and create a feature branch (`git checkout -b feat/your-feature`).
2. Verify code style and tests before opening a PR:
   ```bash
   npm run lint && npm test
   ```
3. Open a pull request describing the change.

## 📄 License

Distributed under the [ISC License](package.json).

---

<div align="center">

[↑ Back to top](#-gather-space)

</div>

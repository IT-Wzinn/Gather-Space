<div align="center">

# 🌐 Gather Space

**A Real-Time 2D/3D Spatial Collaboration Platform Built as a Network Programming Lab**

[![Node.js](https://img.shields.io/badge/Node.js-18%2B-339933?style=flat-square&logo=node.js&logoColor=white)](https://nodejs.org/)
[![Socket.io](https://img.shields.io/badge/Socket.io-4.7.5-010101?style=flat-square&logo=socket.io&logoColor=white)](https://socket.io/)
[![WebRTC](https://img.shields.io/badge/WebRTC-P2P%20Mesh-2563EB?style=flat-square&logo=webrtc&logoColor=white)](https://webrtc.org/)
[![Three.js](https://img.shields.io/badge/Three.js-WebGL%20%2F%20GLSL-000000?style=flat-square&logo=threedotjs&logoColor=white)](https://threejs.org/)
[![Transport](https://img.shields.io/badge/Transport-TCP%20%2B%20UDP-7C3AED?style=flat-square)](#2-transport-layer-design-tcp-vs-udp)

*Hybrid Client-Server Signaling (`TCP / WebSocket`) + Peer-to-Peer Media Mesh (`UDP / WebRTC SRTP`)*

<br />

<img src="docs/media/landing-hero.png" alt="Gather Space Landing Hero" width="100%" />

</div>

---

## ✨ Live Platform Showcases

| 3D Space Diorama (`Three.js`) | Link-Free Video Call (`WebRTC Mesh`) |
| :---: | :---: |
| <img src="docs/media/showcase-3d-space.gif" alt="3D Space Showcase" width="100%" /> | <img src="docs/media/showcase-video-call.gif" alt="Video Call Showcase" width="100%" /> |
| Interactive 3D campus floorplan with zone camera switching and proximity webcam overlays. | Automatic peer-to-peer webcam & HD screen-share rooms without meeting links. |

| 3D Proximity Acoustic Waves (`GLSL`) | Room-by-Room Shared Whiteboard (`TCP Sync`) |
| :---: | :---: |
| <img src="docs/media/showcase-proximity-glsl.gif" alt="3D Proximity Acoustic Waves GLSL" width="100%" /> | <img src="docs/media/showcase-whiteboard.gif" alt="Room-by-Room Shared Whiteboard" width="100%" /> |
| Real-time GLSL shader visualizing proximity communication range between avatars. | Multi-cursor collaborative canvas isolated per room over ordered WebSocket streams. |

<details>
<summary><b>📸 Preview: In-App 2D Virtual Office Workspace (<code>/office</code>)</b></summary>
<br />
<img src="docs/media/virtual-office.png" alt="Gather Space 2D Virtual Office" width="100%" />
</details>

---

## 🏗️ 1. Hybrid Network Architecture

Gather Space separates **control/state synchronization** from **real-time media streams** using a **Hybrid Architecture**:

- **Client–Server Backbone (`Node.js` + `Express` + `Socket.io` over TCP):** Maintains authoritative RAM `WorldState`, executes spatial/room routing, persists room & chat history (`server/database/db.js`), and acts as the WebRTC **Signaling Broker**.
- **Peer-to-Peer Full Mesh (`RTCPeerConnection` over UDP/SRTP):** Once peers share a room or enter proximity range, audio, video, and screen-share tracks flow directly peer-to-peer—offloading media bandwidth from the central server (`0 MB/s` media relay).

```mermaid
flowchart TD
    subgraph Server["Central Server (Node.js + Express + Socket.io)"]
        WS["WorldState (RAM Map&lt;socketId, Player&gt;)"]
        Sig["Signaling Broker (SDP / ICE Relay)"]
        Router["App-Layer Router (Broadcast / Multicast / Geocast)"]
    end

    subgraph Peers["Browser Clients (Peers)"]
        A["Peer A"]
        B["Peer B"]
        C["Peer C"]
    end

    STUN[("Google STUN\nstun.l.google.com:19302")]

    A <== "TCP / WebSocket (State, Chat, Whiteboard, Signaling)" ==> Server
    B <== "TCP / WebSocket (State, Chat, Whiteboard, Signaling)" ==> Server
    C <== "TCP / WebSocket (State, Chat, Whiteboard, Signaling)" ==> Server

    A <-. "UDP / WebRTC SRTP (Audio, Video, Screen)" .-> B
    B <-. "UDP / WebRTC SRTP (Audio, Video, Screen)" .-> C
    A <-. "UDP / WebRTC SRTP (Audio, Video, Screen)" .-> C

    STUN -. "Public IP:Port Discovery" .-> A
    STUN -. "Public IP:Port Discovery" .-> B
    STUN -. "Public IP:Port Discovery" .-> C
```

---

## ⚡ 2. Transport Layer Design (TCP vs. UDP)

| Criterion | TCP (`WebSocket` / `Socket.io`) | UDP (`WebRTC` / `SRTP`) |
| :--- | :--- | :--- |
| **Delivery Semantics** | Reliable, ordered, congestion-controlled | Low-latency, loss-tolerant, unordered media frames |
| **Assigned Traffic** | Avatar coordinates (`PLAYER_MOVE`), chat, whiteboard strokes, room membership, WebRTC signaling (`SDP`/`ICE`) | Live webcam video, microphone audio, HD screen sharing |
| **Engineering Rationale** | Prevents dropped whiteboard paths, missing chat packets, and corrupted state machines. | Avoids TCP Head-of-Line (HoL) blocking and retransmission jitter on real-time AV streams. |
| **Implementation** | [server/server.js](server/server.js), [server/handlers/](server/handlers/) | [client/webrtcManager.js](client/webrtcManager.js) |

---

## 🧭 3. Application-Layer Packet Routing

Rather than broadcasting every packet globally, the server dispatches messages through **four distinct routing modes**:

```
[Application-Layer Packet Router]
 ├── 1. Space-Scoped Broadcast     ──▶ io.to("space_${spaceId}")
 ├── 2. Application Multicast      ──▶ io.to("space_${spaceId}_room_${roomId}") / "wb_${boardKey}"
 ├── 3. Spatial Geocasting         ──▶ Euclidean filter: d(A, B) <= 250 px
 └── 4. Unicast Signaling Relay    ──▶ io.to(targetPeerId)
```

| Routing Mode | Channel / Algorithm | Use Cases | Source Module |
| :--- | :--- | :--- | :--- |
| **Space-Scoped Broadcast** | `socket.to("space_${spaceId}")` / `io.to(...)` | Avatar movement (`PLAYER_MOVED`), join/leave notices, global `everyone` chat, camera state | [movementHandler.js](server/handlers/movementHandler.js), [chatHandler.js](server/handlers/chatHandler.js) |
| **Application Multicast** | Logical Socket.io room groups (`space_${spaceId}_room_${roomId}`, `wb_${spaceId}:${roomId}`) | Room-isolated meeting membership (`ROOM_MEMBERS`), room-by-room whiteboard strokes & live cursors | [roomHandler.js](server/handlers/roomHandler.js), [whiteboardHandler.js](server/handlers/whiteboardHandler.js) |
| **Spatial Geocasting** | Euclidean radius filter (`R = 250 px` within same `spaceId`) | `Nearby` proximity chat (`CHAT_RECEIVE` with computed `distance`) | [geocastRouter.js](server/core/geocastRouter.js), [chatHandler.js](server/handlers/chatHandler.js) |
| **Unicast Relay** | Direct socket ID addressing (`io.to(targetPeerId)`) | `SIGNAL_OFFER`, `SIGNAL_ANSWER`, `SIGNAL_ICE`, `PROXIMITY_START`, `PROXIMITY_END`, `USER_WAVE`, `DIRECT_DM_SEND` | [signalHandler.js](server/handlers/signalHandler.js), [chatHandler.js](server/handlers/chatHandler.js) |

**Spatial Geocasting Condition** ([server/core/geocastRouter.js](server/core/geocastRouter.js)):

$$d(A, B) = \sqrt{(x_B - x_A)^2 + (y_B - y_A)^2} \le 250\text{ px}$$

---

## 🛡️ 4. Network Control & NAT Traversal

### Traffic Control & Connection Lifecycle
- **Client Movement Throttling (`30 Hz`):** Although the 2D canvas renders at `60 FPS`, [client/app.js](client/app.js) caps `PLAYER_MOVE` emissions at `MOVE_THROTTLE_MS = 33` ms (or immediate emit on direction/sit state change) to prevent packet flooding.
- **Heartbeat Keep-Alive (`5 s`):** [server/server.js](server/server.js) configures Socket.io with `pingInterval: 5000` and `pingTimeout: 5000` to detect silent disconnects (LAN drop, tab crash) and purge stale avatars from `WorldState` and locked call groups.
- **Large Payload Buffer:** `maxHttpBufferSize: 10e6` (10 MB) on Socket.io supports high-resolution pasted whiteboard imagery over WebSocket.

### NAT Hole Punching & WebRTC Signaling
Most peers reside behind symmetric or cone NAT routers. [client/webrtcManager.js](client/webrtcManager.js) queries public Google STUN servers (`stun:stun.l.google.com:19302`, `stun1`, `stun2`) to discover public IP:port mappings while [server/handlers/signalHandler.js](server/handlers/signalHandler.js) relays session descriptors and ICE candidates:

```mermaid
sequenceDiagram
    autonumber
    participant A as Peer A (Client)
    participant S as Signaling Server (TCP/WS)
    participant STUN as Google STUN (UDP)
    participant B as Peer B (Client)

    A->>STUN: Binding Request (Discover Public IP:Port)
    STUN-->>A: Reflexive ICE Candidate
    A->>S: PROXIMITY_START / ROOM_JOIN
    S-->>B: Peer Presence Notification
    A->>S: SIGNAL_OFFER (SDP Offer)
    S->>B: SIGNAL_OFFER
    B->>S: SIGNAL_ANSWER (SDP Answer)
    S->>A: SIGNAL_ANSWER
    A<-->S: SIGNAL_ICE (Exchange ICE Candidates)
    S<-->B: SIGNAL_ICE (Exchange ICE Candidates)
    A<===>B: Direct WebRTC P2P Media Stream (UDP / SRTP)
```

<details>
<summary><b>📡 Socket.io Event Protocol Reference</b></summary>

| Direction | Event | Payload Highlights | Handler |
| :--- | :--- | :--- | :--- |
| `C → S` | `PLAYER_JOIN` | `spaceId`, `roomPreset`, `name`, `characterId` | [server.js](server/server.js) |
| `S → C` | `SPAWN_POSITION`, `CURRENT_PLAYERS` | Spawn `(x, y)` + active peer list in space | [server.js](server/server.js) |
| `C → S → Space` | `PLAYER_MOVE` → `PLAYER_MOVED` | `x`, `y`, `direction`, `isMoving`, `isSitting`, `seatId` | [movementHandler.js](server/handlers/movementHandler.js) |
| `C → S → Route` | `CHAT_SEND` → `CHAT_RECEIVE` | `text`, `scope` (`everyone` \| `nearby`), `channel`, `distance` | [chatHandler.js](server/handlers/chatHandler.js) |
| `C → S → Room` | `ROOM_JOIN` / `ROOM_LEAVE` | `roomId`, `roomName` → `ROOM_MEMBERS` / `ROOM_PEER_JOINED` | [roomHandler.js](server/handlers/roomHandler.js) |
| `C ↔ S ↔ Peer` | `SIGNAL_OFFER` / `SIGNAL_ANSWER` / `SIGNAL_ICE` | `targetPeerId`, `sdp` / `candidate` | [signalHandler.js](server/handlers/signalHandler.js) |
| `C ↔ S ↔ Peer` | `CONVERSATION_LOCK_TOGGLE` | `isLocked`, `peerIds` (private call lock enforcement) | [signalHandler.js](server/handlers/signalHandler.js) |
| `C → S → WB` | `WHITEBOARD_ADD_ITEM`, `WHITEBOARD_LIVE_STROKE`, `WHITEBOARD_CURSOR` | `roomId`, `pageId`, stroke/item geometry, cursor `(x, y)` | [whiteboardHandler.js](server/handlers/whiteboardHandler.js) |

</details>

---

## 💻 5. Tech Stack & Project Structure

| Layer | Technologies |
| :--- | :--- |
| **Backend & Signaling** | Node.js `18+`, Express `4.19`, Socket.io `4.7.5`, JSON File Persistence (`server/database/db.js`) |
| **Frontend & Rendering** | Vanilla ES6+, HTML5 Canvas 2D (`mapEngine.js`), Three.js `0.187` & GLSL (`landing3d.js`), WebRTC W3C API |
| **Network Services** | Google STUN (`stun.l.google.com:19302`, `stun1`, `stun2`) |

```text
Gather-Space/
├── client/
│   ├── index.html                 # Multi-view SPA (Landing 3D, Prejoin, 2D Office, Chat, Calendar)
│   ├── app.js                     # Socket.io client, 30 Hz movement throttle & UI state
│   ├── mapEngine.js               # 2D Canvas tile engine, pathfinding & proximity triggers
│   ├── landing3d.js               # Three.js 3D diorama & GLSL acoustic wave shader
│   ├── webrtcManager.js           # WebRTC P2P Full-Mesh manager & Google STUN ICE config
│   └── whiteboard.js              # Multi-page collaborative whiteboard client
├── server/
│   ├── server.js                  # HTTP/REST server, Socket.io engine & 5 s Heartbeat config
│   ├── core/
│   │   ├── worldState.js          # In-memory Map<socketId, Player> state store
│   │   └── geocastRouter.js       # Euclidean spatial router (R = 250 px)
│   ├── handlers/
│   │   ├── movementHandler.js     # Throttled movement sync (space-scoped broadcast)
│   │   ├── roomHandler.js         # Room multicast groups & privacy lock checks
│   │   ├── signalHandler.js       # WebRTC SDP/ICE relay & proximity call lifecycle
│   │   ├── chatHandler.js         # Space broadcast, 250 px geocast & direct messages
│   │   └── whiteboardHandler.js   # Room-isolated whiteboard sync (wb_${spaceId}:${roomId})
│   └── database/
│       └── db.js                  # Persistence for rooms, users & chat history
└── docs/media/                    # Screenshots & animated GIF demos for README
```

---

## 🚀 6. Quick Start & Network Verification

### Prerequisites & Launch
- **Node.js** `18.x+` and a modern WebRTC-capable browser (Chrome, Edge, or Firefox).

```bash
npm install
npm start
# Server binds to 0.0.0.0:3000 -> http://localhost:3000 (and LAN IPv4 interfaces)
```

### Multi-Tab Network Lab Checks

| Test Scenario | Steps | Expected Network Behavior |
| :--- | :--- | :--- |
| **TCP State Sync & 30 Hz Throttle** | Open `http://localhost:3000/character` in 2 tabs, join as two users, move with `WASD`. | `PLAYER_MOVE` events sync smoothly over WebSocket (`<= 30 packets/sec` during steady motion). |
| **WebRTC P2P Mesh (UDP)** | Walk both avatars into the same meeting room or within proximity range. | `SIGNAL_OFFER`/`ANSWER`/`ICE` complete via Socket.io; live audio/video streams directly peer-to-peer. |
| **Spatial Geocasting (`250 px`)** | Send a `Nearby` chat message when far apart (`> 250 px`), then walk close and resend. | Server only emits `CHAT_RECEIVE` when `calculateDistance(...) <= 250`. |
| **5 s Heartbeat Cleanup** | Force-close Tab 1 and watch Tab 2 & server console. | Within `~5–10 s`, `pingTimeout` triggers `disconnect`, removing the ghost avatar from `WorldState`. |

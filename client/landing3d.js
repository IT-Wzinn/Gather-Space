/* ==========================================================================
   GATHER SPACE - THREE.JS WEBGL SPATIAL ENGINE
   1. OfficeStage3D: 3D Diorama of office_master_blueprint.png, standing
      4x4 UV-animated characters, GLSL proximity acoustic rings, 3D live
      VideoTexture colleague screen, Koi Pond water shimmer, Raycaster pins
   2. CapabilitiesProximity3D: Interactive GLSL acoustic wave & Raycaster demo
   ========================================================================== */
let THREE = null;

async function loadThree() {
  try {
    return await import('/vendor/three/build/three.module.js');
  } catch {
    return await import('https://cdn.jsdelivr.net/npm/three@0.187.0/build/three.module.js');
  }
}

const MAP_W = 4288;
const MAP_H = 3520;
const WORLD_SCALE = 100;

function pxToWorld(px, py) {
  return {
    x: (px - MAP_W * 0.5) / WORLD_SCALE,
    z: (py - MAP_H * 0.5) / WORLD_SCALE
  };
}

const ZONES = [
  { name: 'Co-working Hub', px: 960, py: 2340, color: 0x2f4de0 },
  { name: 'Central Lounge', px: 1968, py: 1560, color: 0x0284c7 },
  { name: 'Pantry & Café Bar', px: 1920, py: 740, color: 0xd97706 },
  { name: 'Zen & Koi Garden', px: 1120, py: 1520, color: 0x15803d },
  { name: 'Grand Meeting Hall', px: 900, py: 740, color: 0x4338ca },
  { name: 'Main Reception', px: 1968, py: 2360, color: 0x2563eb }
];

const ACTORS_CONFIG = [
  {
    name: 'Minh Anh',
    sprite: 'assets/characters/char_2_pm.png',
    waypoints: [
      { x: 1860, y: 1520, pause: 2.6 },
      { x: 1970, y: 1540, pause: 3.4 },
      { x: 1760, y: 860, pause: 2.2 },
      { x: 960, y: 800, pause: 3.0 }
    ]
  },
  {
    name: 'Quốc Vinh',
    sprite: 'assets/characters/char_1_dev.png',
    waypoints: [
      { x: 940, y: 2290, pause: 3.0 },
      { x: 1090, y: 2290, pause: 2.4 },
      { x: 1910, y: 1560, pause: 3.4 },
      { x: 1968, y: 2320, pause: 2.2 }
    ]
  },
  {
    name: 'Hải Đăng',
    sprite: 'assets/characters/char_3_lead.png',
    waypoints: [
      { x: 1960, y: 2340, pause: 2.5 },
      { x: 1980, y: 1590, pause: 3.5 },
      { x: 2150, y: 780, pause: 2.6 },
      { x: 910, y: 760, pause: 3.0 }
    ]
  },
  {
    name: 'Khánh Linh',
    sprite: 'assets/characters/char_4_designer.png',
    waypoints: [
      { x: 840, y: 2380, pause: 3.2 },
      { x: 1120, y: 1540, pause: 2.8 },
      { x: 1890, y: 1490, pause: 2.8 },
      { x: 860, y: 2240, pause: 2.4 }
    ]
  },
  {
    name: 'Tuấn Kiệt',
    sprite: 'assets/characters/char_5_barista_m.png',
    waypoints: [
      { x: 1740, y: 700, pause: 3.2 },
      { x: 1840, y: 760, pause: 2.4 },
      { x: 2100, y: 740, pause: 2.8 },
      { x: 1760, y: 820, pause: 2.6 }
    ]
  },
  {
    name: 'Thảo Vy',
    sprite: 'assets/characters/char_7_hr.png',
    waypoints: [
      { x: 1900, y: 2420, pause: 3.0 },
      { x: 2040, y: 2360, pause: 2.6 },
      { x: 1968, y: 1620, pause: 2.4 },
      { x: 1160, y: 1560, pause: 2.5 }
    ]
  },
  {
    name: 'Gia Bảo',
    sprite: 'assets/characters/char_8_sales.png',
    waypoints: [
      { x: 2020, y: 1510, pause: 2.5 },
      { x: 3020, y: 1890, pause: 3.0 },
      { x: 2980, y: 2400, pause: 2.4 },
      { x: 1968, y: 2280, pause: 2.4 }
    ]
  },
  {
    name: 'Hoàng Nam',
    sprite: 'assets/characters/char_9_creator.png',
    waypoints: [
      { x: 1030, y: 2420, pause: 2.6 },
      { x: 640, y: 1520, pause: 2.8 },
      { x: 1930, y: 1470, pause: 2.5 },
      { x: 2180, y: 790, pause: 2.5 }
    ]
  },
  {
    name: 'Mèo Mướp',
    isPet: true,
    sprite: 'assets/cats/cat_01_tabby_orange.png',
    waypoints: [
      { x: 1930, y: 1570, pause: 2.0 },
      { x: 2010, y: 1600, pause: 2.2 },
      { x: 1140, y: 1530, pause: 2.6 },
      { x: 1890, y: 1510, pause: 2.0 }
    ]
  },
  {
    name: 'Corgi Bơ',
    isPet: true,
    sprite: 'assets/dogs/dog_01_corgi.png',
    waypoints: [
      { x: 1960, y: 2380, pause: 2.0 },
      { x: 2020, y: 2320, pause: 2.4 },
      { x: 1000, y: 2350, pause: 2.6 },
      { x: 1860, y: 2390, pause: 2.2 }
    ]
  }
];

function createLabelSprite(text) {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  const font = '600 24px "Be Vietnam Pro", sans-serif';
  ctx.font = font;
  const textW = Math.ceil(ctx.measureText(text).width);
  const w = textW + 38;
  const h = 44;
  canvas.width = w;
  canvas.height = h;

  ctx.font = font;
  ctx.fillStyle = 'rgba(20, 24, 36, 0.88)';
  ctx.beginPath();
  ctx.roundRect(0, 0, w, h, 10);
  ctx.fill();

  ctx.fillStyle = '#22c55e';
  ctx.beginPath();
  ctx.arc(16, h / 2, 5, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#ffffff';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 28, h / 2 + 1);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set((w / 100) * 1.12, (h / 100) * 1.12, 1);
  sprite.renderOrder = 20;
  return sprite;
}

function createShadowDiscTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(32, 32, 4, 32, 32, 30);
  g.addColorStop(0, 'rgba(15, 23, 42, 0.42)');
  g.addColorStop(1, 'rgba(15, 23, 42, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(canvas);
}

/* ==========================================================================
   1. 3D INTERACTIVE OFFICE DIORAMA
   ========================================================================== */
class OfficeStage3D {
  constructor(canvas, zoneLabelEl, fallback2dCanvas) {
    this.canvas = canvas;
    this.zoneLabelEl = zoneLabelEl;
    this.fallback2dCanvas = fallback2dCanvas;
    this.active = true;
    this.reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    this.mapLoaded = false;

    if (!this.canvas) return;
    try {
      this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, powerPreference: 'high-performance' });
    } catch {
      this.enableFallback2D();
      return;
    }

    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0xe9edf2);
    this.scene.fog = new THREE.Fog(0xe9edf2, 28, 60);

    this.camera = new THREE.PerspectiveCamera(45, 16 / 10, 0.2, 120);
    this.zoneIdx = 1;
    const initCenter = pxToWorld(ZONES[1].px, ZONES[1].py);
    this.camTarget = new THREE.Vector3(initCenter.x, 0.2, initCenter.z);
    this.camCurrentTarget = this.camTarget.clone();
    this.orbit = { yaw: 0.22, pitch: 0.68, dist: 12.6, targetYaw: 0.22, targetPitch: 0.68, targetDist: 12.6 };
    this.manualHoldUntil = 0;

    // Lighting
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0xcbd5e1, 1.35));
    const sun = new THREE.DirectionalLight(0xfffaf0, 1.55);
    sun.position.set(14, 24, 16);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    sun.shadow.radius = 2;
    sun.shadow.camera.near = 2;
    sun.shadow.camera.far = 65;
    sun.shadow.camera.left = -24;
    sun.shadow.camera.right = 24;
    sun.shadow.camera.top = 24;
    sun.shadow.camera.bottom = -24;
    this.scene.add(sun);

    this.buildBoard();
    this.buildKoiWaterShader();
    this.buildZoneBeacons();
    this.buildActors();
    this.buildProximityShaderPool();
    this.buildLiveVideoBillboard();
    this.bindPointerInteraction();

    this.timer = new THREE.Timer();
    this.timer.connect(document);

    this.resize();
    window.addEventListener('resize', () => this.resize());
    this.renderer.setAnimationLoop(() => this.animate());
  }

  enableFallback2D() {
    if (this.canvas) this.canvas.style.display = 'none';
    if (this.fallback2dCanvas) this.fallback2dCanvas.classList.remove('hidden');
  }

  buildBoard() {
    const bw = MAP_W / WORLD_SCALE;
    const bh = MAP_H / WORLD_SCALE;

    const plinth = new THREE.Mesh(
      new THREE.BoxGeometry(bw + 0.5, 0.7, bh + 0.5),
      new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.7, metalness: 0.1 })
    );
    plinth.position.set(0, -0.36, 0);
    plinth.receiveShadow = true;
    this.scene.add(plinth);

    const texLoader = new THREE.TextureLoader();
    const mapTex = texLoader.load('assets/office_master_blueprint.png', () => {
      this.mapLoaded = true;
      this.isReady = true;
      if (this.canvas) this.canvas.classList.add('is-ready');
      if (window.landingOfficeSim) window.landingOfficeSim.setVisible(false);
    });
    mapTex.colorSpace = THREE.SRGBColorSpace;
    mapTex.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());

    const floorGeo = new THREE.PlaneGeometry(bw, bh);
    floorGeo.rotateX(-Math.PI / 2);
    const floorMat = new THREE.MeshStandardMaterial({
      map: mapTex,
      roughness: 0.85,
      metalness: 0.02
    });
    this.floorMesh = new THREE.Mesh(floorGeo, floorMat);
    this.floorMesh.receiveShadow = true;
    this.scene.add(this.floorMesh);
  }

  buildKoiWaterShader() {
    const pondPos = pxToWorld(1120, 1520);
    const pondGeo = new THREE.PlaneGeometry(3.2, 3.6);
    pondGeo.rotateX(-Math.PI / 2);
    this.pondMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { uTime: { value: 0 } },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        varying vec2 vUv;
        void main() {
          vec2 p = vUv - 0.5;
          float d = length(p);
          float ripple = sin(d * 24.0 - uTime * 2.2) * 0.5 + 0.5;
          float mask = smoothstep(0.5, 0.18, d);
          vec3 water = vec3(0.22, 0.68, 0.86);
          gl_FragColor = vec4(water, ripple * mask * 0.22);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `
    });
    const pondMesh = new THREE.Mesh(pondGeo, this.pondMat);
    pondMesh.position.set(pondPos.x, 0.018, pondPos.z);
    this.scene.add(pondMesh);
  }

  buildZoneBeacons() {
    this.beaconTargets = [];
    this.beaconMeshes = [];
    const pinGeo = new THREE.OctahedronGeometry(0.26, 0);
    const ringGeo = new THREE.RingGeometry(0.42, 0.54, 24);
    ringGeo.rotateX(-Math.PI / 2);

    ZONES.forEach((z, idx) => {
      const pos = pxToWorld(z.px, z.py);
      const group = new THREE.Group();
      group.position.set(pos.x, 0.04, pos.z);

      const mat = new THREE.MeshStandardMaterial({
        color: z.color,
        emissive: z.color,
        emissiveIntensity: 0.35,
        roughness: 0.25,
        metalness: 0.2,
        transparent: true,
        opacity: 0.88
      });
      const pin = new THREE.Mesh(pinGeo, mat);
      pin.position.y = 1.45;
      pin.userData.zoneIndex = idx;
      group.add(pin);

      const ringMat = new THREE.MeshBasicMaterial({
        color: z.color,
        transparent: true,
        opacity: 0.5,
        side: THREE.DoubleSide
      });
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.userData.zoneIndex = idx;
      group.add(ring);

      this.scene.add(group);
      this.beaconTargets.push(pin, ring);
      this.beaconMeshes.push({ group, pin, ring, idx });
    });
  }

  buildActors() {
    const loader = new THREE.TextureLoader();
    const shadowTex = createShadowDiscTexture();
    const shadowGeo = new THREE.PlaneGeometry(0.66, 0.66);
    shadowGeo.rotateX(-Math.PI / 2);
    const shadowMat = new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false });

    this.actors = ACTORS_CONFIG.map((cfg, idx) => {
      const tex = loader.load(cfg.sprite);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.magFilter = THREE.NearestFilter;
      tex.minFilter = THREE.NearestFilter;
      tex.repeat.set(0.25, 0.25);
      tex.offset.set(0, 0.75);

      const h = cfg.isPet ? 0.58 : 0.92;
      const w = cfg.isPet ? 0.58 : 0.56;
      const geo = new THREE.PlaneGeometry(w, h);
      const mat = new THREE.MeshBasicMaterial({
        map: tex,
        transparent: true,
        alphaTest: 0.15,
        side: THREE.DoubleSide
      });

      const group = new THREE.Group();
      const start = pxToWorld(cfg.waypoints[0].x, cfg.waypoints[0].y);
      group.position.set(start.x, 0, start.z);

      const spriteMesh = new THREE.Mesh(geo, mat);
      spriteMesh.position.y = h * 0.5 + 0.02;
      group.add(spriteMesh);

      const shadow = new THREE.Mesh(shadowGeo, shadowMat);
      shadow.position.y = 0.015;
      group.add(shadow);

      const label = createLabelSprite(cfg.name);
      label.position.set(0, h + 0.34, 0);
      group.add(label);

      this.scene.add(group);

      return {
        ...cfg,
        group,
        spriteMesh,
        tex,
        px: cfg.waypoints[0].x,
        py: cfg.waypoints[0].y,
        wpIndex: 1 % cfg.waypoints.length,
        pauseTimer: (idx % 3) * 0.65,
        direction: 'down',
        frameIndex: 0,
        frameTimer: 0,
        speed: cfg.isPet ? 64 : 84 + (idx % 3) * 8
      };
    });
  }

  buildProximityShaderPool() {
    this.proxRings = [];
    const ringGeo = new THREE.PlaneGeometry(3.8, 3.8);
    ringGeo.rotateX(-Math.PI / 2);

    const makeMat = () => new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: {
        uTime: { value: 0 },
        uColor: { value: new THREE.Color(0x2f4de0) },
        uStrength: { value: 0 }
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform vec3 uColor;
        uniform float uStrength;
        varying vec2 vUv;

        void main() {
          vec2 p = vUv - 0.5;
          float r = length(p) * 2.0;
          if (r > 1.0) discard;

          float wave1 = smoothstep(0.08, 0.0, abs(fract(r * 2.2 - uTime * 0.85) - 0.5));
          float ringEdge = smoothstep(0.06, 0.0, abs(r - 0.86));
          float fade = (1.0 - r) * (1.0 - r);
          float alpha = (wave1 * 0.42 + ringEdge * 0.55 + 0.08 * fade) * uStrength;

          gl_FragColor = vec4(uColor, clamp(alpha, 0.0, 0.85));
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `
    });

    for (let i = 0; i < 4; i++) {
      const mesh = new THREE.Mesh(ringGeo, makeMat());
      mesh.position.y = 0.022;
      mesh.visible = false;
      this.scene.add(mesh);
      this.proxRings.push(mesh);
    }
  }

  // Live 3D floating VideoTexture call screen right inside the 3D scene above Minh Anh
  buildLiveVideoBillboard() {
    const videoEl = document.getElementById('gsHeroFloatingVideo');
    if (!videoEl) return;

    this.videoEl = videoEl;
    this.videoTex = new THREE.VideoTexture(videoEl);
    this.videoTex.colorSpace = THREE.SRGBColorSpace;
    this.videoTex.minFilter = THREE.LinearFilter;
    this.videoTex.magFilter = THREE.LinearFilter;

    this.videoBillboardGroup = new THREE.Group();
    const frameMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(1.76, 1.04),
      new THREE.MeshBasicMaterial({ color: 0x141824, side: THREE.DoubleSide })
    );
    const screenMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(1.66, 0.94),
      new THREE.MeshBasicMaterial({ map: this.videoTex, side: THREE.DoubleSide })
    );
    screenMesh.position.z = 0.015;
    this.videoBillboardGroup.add(frameMesh, screenMesh);
    this.videoBillboardGroup.position.set(0, 2.05, 0);
    this.scene.add(this.videoBillboardGroup);
  }

  bindPointerInteraction() {
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let dragging = false;
    let moved = false;
    let lastX = 0;
    let lastY = 0;
    let hoveredBeacon = false;

    const updateNdc = (e) => {
      const rect = this.canvas.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    };

    this.canvas.addEventListener('pointerdown', (e) => {
      dragging = true;
      moved = false;
      lastX = e.clientX;
      lastY = e.clientY;
      this.canvas.style.cursor = 'grabbing';
    });

    window.addEventListener('pointermove', (e) => {
      if (dragging) {
        const dx = e.clientX - lastX;
        const dy = e.clientY - lastY;
        if (Math.abs(dx) + Math.abs(dy) > 3) moved = true;
        lastX = e.clientX;
        lastY = e.clientY;
        this.orbit.targetYaw -= dx * 0.006;
        this.orbit.targetPitch = Math.max(0.36, Math.min(1.18, this.orbit.targetPitch + dy * 0.004));
        this.manualHoldUntil = (this.timer ? this.timer.getElapsed() : 0) + 10;
      }
    });

    window.addEventListener('pointerup', () => {
      if (dragging) {
        dragging = false;
        this.canvas.style.cursor = hoveredBeacon ? 'pointer' : 'grab';
      }
    });

    this.canvas.addEventListener('pointermove', (e) => {
      if (dragging) return;
      updateNdc(e);
      raycaster.setFromCamera(pointer, this.camera);
      const hits = raycaster.intersectObjects(this.beaconTargets, false);
      hoveredBeacon = hits.length > 0;
      this.canvas.style.cursor = hoveredBeacon ? 'pointer' : 'grab';
    });

    this.canvas.addEventListener('click', (e) => {
      if (moved) return;
      updateNdc(e);
      raycaster.setFromCamera(pointer, this.camera);
      const hits = raycaster.intersectObjects(this.beaconTargets, false);
      if (hits.length > 0) {
        const idx = hits[0].object.userData.zoneIndex;
        if (typeof idx === 'number') this.focusZone(idx);
      }
    });

    this.canvas.style.cursor = 'grab';
  }

  zoomBy(delta) {
    this.orbit.targetDist = Math.max(7.5, Math.min(20, this.orbit.targetDist + delta));
    this.manualHoldUntil = (this.timer ? this.timer.getElapsed() : 0) + 10;
  }

  resetView() {
    this.orbit.targetYaw = 0.22;
    this.orbit.targetPitch = 0.68;
    this.orbit.targetDist = 12.6;
    this.focusZone(1);
  }

  focusZone(idx) {
    if (idx < 0 || idx >= ZONES.length) return;
    this.zoneIdx = idx;
    this.manualHoldUntil = (this.timer ? this.timer.getElapsed() : 0) + 11;
    const w = pxToWorld(ZONES[idx].px, ZONES[idx].py);
    this.camTarget.set(w.x, 0.2, w.z);
    this.syncZoneUI();
  }

  syncZoneUI() {
    if (this.zoneLabelEl) {
      this.zoneLabelEl.textContent = ZONES[this.zoneIdx].name;
    }
    document.querySelectorAll('.gs-zone-chip').forEach((chip) => {
      chip.classList.toggle('active', Number(chip.dataset.zone) === this.zoneIdx);
    });
  }

  resize() {
    if (!this.renderer || !this.canvas.parentElement) return;
    const rect = this.canvas.parentElement.getBoundingClientRect();
    const w = Math.max(320, Math.round(rect.width));
    const h = Math.max(200, Math.round(rect.height));
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
  }

  setVisible(v) {
    this.active = !!v;
  }

  animate() {
    if (!this.active || document.hidden) return;
    this.timer.update();
    const elapsed = this.timer.getElapsed();
    const dt = Math.min(0.05, this.timer.getDelta());

    if (this.pondMat) {
      this.pondMat.uniforms.uTime.value = elapsed;
    }

    if (!this.reducedMotion && elapsed >= this.manualHoldUntil) {
      const nextIdx = Math.floor(elapsed / 8.5) % ZONES.length;
      if (nextIdx !== this.zoneIdx) {
        this.zoneIdx = nextIdx;
        const w = pxToWorld(ZONES[nextIdx].px, ZONES[nextIdx].py);
        this.camTarget.set(w.x, 0.2, w.z);
        this.syncZoneUI();
      }
      this.orbit.targetYaw = 0.22 + Math.sin(elapsed * 0.22) * 0.34;
      this.orbit.targetPitch = 0.66 + Math.cos(elapsed * 0.18) * 0.06;
    }

    const damp = 1 - Math.exp(-dt * 3.4);
    this.camCurrentTarget.lerp(this.camTarget, damp);
    this.orbit.yaw += (this.orbit.targetYaw - this.orbit.yaw) * damp;
    this.orbit.pitch += (this.orbit.targetPitch - this.orbit.pitch) * damp;
    this.orbit.dist += (this.orbit.targetDist - this.orbit.dist) * damp;

    const r = this.orbit.dist;
    const horiz = Math.cos(this.orbit.pitch) * r;
    this.camera.position.set(
      this.camCurrentTarget.x + Math.sin(this.orbit.yaw) * horiz,
      this.camCurrentTarget.y + Math.sin(this.orbit.pitch) * r,
      this.camCurrentTarget.z + Math.cos(this.orbit.yaw) * horiz
    );
    this.camera.lookAt(this.camCurrentTarget);

    this.beaconMeshes.forEach((b) => {
      const selected = b.idx === this.zoneIdx;
      b.pin.rotation.y = elapsed * (selected ? 1.8 : 0.7);
      b.pin.position.y = 1.45 + Math.sin(elapsed * 2.2 + b.idx) * 0.14;
      b.pin.scale.setScalar(selected ? 1.28 : 0.85);
      b.ring.material.opacity = selected ? 0.82 : 0.3;
    });

    if (!this.reducedMotion) {
      this.actors.forEach((actor) => {
        if (actor.pauseTimer > 0) {
          actor.pauseTimer -= dt;
          actor.frameIndex = 0;
        } else {
          const wp = actor.waypoints[actor.wpIndex];
          const dx = wp.x - actor.px;
          const dy = wp.y - actor.py;
          const dist = Math.hypot(dx, dy);

          if (dist < 6) {
            actor.px = wp.x;
            actor.py = wp.y;
            actor.pauseTimer = wp.pause || 2.0;
            actor.wpIndex = (actor.wpIndex + 1) % actor.waypoints.length;
            actor.direction = 'down';
            actor.frameIndex = 0;
          } else {
            const step = Math.min(dist, actor.speed * dt);
            actor.px += (dx / dist) * step;
            actor.py += (dy / dist) * step;

            if (Math.abs(dx) > Math.abs(dy)) {
              actor.direction = dx > 0 ? 'right' : 'left';
            } else {
              actor.direction = dy > 0 ? 'down' : 'up';
            }
            actor.frameTimer += dt;
            if (actor.frameTimer >= 0.14) {
              actor.frameTimer = 0;
              actor.frameIndex = (actor.frameIndex + 1) % 4;
            }
          }
        }

        let row = 0;
        if (actor.direction === 'left') row = 1;
        else if (actor.direction === 'right') row = 2;
        else if (actor.direction === 'up') row = 3;

        actor.tex.offset.set(actor.frameIndex * 0.25, 1 - (row + 1) * 0.25);
        const wpos = pxToWorld(actor.px, actor.py);
        actor.group.position.set(wpos.x, 0, wpos.z);
        actor.spriteMesh.quaternion.copy(this.camera.quaternion);
      });
    } else {
      this.actors.forEach((actor) => actor.spriteMesh.quaternion.copy(this.camera.quaternion));
    }

    // Keep 3D VideoTexture billboard tracking Minh Anh in 3D space
    if (this.videoBillboardGroup && this.actors[0]) {
      const leadPos = this.actors[0].group.position;
      this.videoBillboardGroup.position.set(
        leadPos.x,
        1.85 + Math.sin(elapsed * 1.8) * 0.06,
        leadPos.z
      );
      this.videoBillboardGroup.quaternion.copy(this.camera.quaternion);
      const hasVideo = this.videoEl && this.videoEl.readyState >= 2;
      this.videoBillboardGroup.visible = !!hasVideo;
      if (hasVideo && this.videoTex) {
        this.videoTex.needsUpdate = true;
      }
    }

    const humans = this.actors.filter((a) => !a.isPet);
    let ringCursor = 0;
    for (let i = 0; i < humans.length && ringCursor < this.proxRings.length; i++) {
      for (let j = i + 1; j < humans.length && ringCursor < this.proxRings.length; j++) {
        const a = humans[i];
        const b = humans[j];
        const dist = Math.hypot(a.group.position.x - b.group.position.x, a.group.position.z - b.group.position.z);
        if (dist < 1.95) {
          const ring = this.proxRings[ringCursor++];
          ring.visible = true;
          ring.position.set(
            (a.group.position.x + b.group.position.x) * 0.5,
            0.025,
            (a.group.position.z + b.group.position.z) * 0.5
          );
          ring.material.uniforms.uTime.value = elapsed;
          ring.material.uniforms.uStrength.value = 1 - dist / 2.2;
        }
      }
    }
    for (let k = ringCursor; k < this.proxRings.length; k++) {
      this.proxRings[k].visible = false;
    }

    this.renderer.render(this.scene, this.camera);
  }
}

/* ==========================================================================
   2. CAPABILITIES 3D PROXIMITY ACOUSTIC RADAR (GLSL + Raycaster)
   ========================================================================== */
class CapabilitiesProximity3D {
  constructor(canvas) {
    this.canvas = canvas;
    this.pointerActive = false;
    this.reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (!this.canvas) return;

    try {
      this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, powerPreference: 'high-performance' });
    } catch {
      return;
    }
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0xf7f6f2);

    this.camera = new THREE.PerspectiveCamera(45, 1.6, 0.1, 50);
    this.camera.position.set(0, 4.8, 5.8);
    this.camera.lookAt(0, 0, 0);

    this.scene.add(new THREE.HemisphereLight(0xffffff, 0xe2e8f0, 1.3));
    const dir = new THREE.DirectionalLight(0xffffff, 1.2);
    dir.position.set(4, 8, 5);
    this.scene.add(dir);

    const grid = new THREE.GridHelper(12, 18, 0xcbd5e1, 0xe2e8f0);
    grid.position.y = 0.005;
    this.scene.add(grid);

    const waveGeo = new THREE.PlaneGeometry(12, 12);
    waveGeo.rotateX(-Math.PI / 2);
    this.waveMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: {
        uTime: { value: 0 },
        uPosA: { value: new THREE.Vector2(-1.2, 0) },
        uPosB: { value: new THREE.Vector2(1.2, 0) },
        uConnected: { value: 1.0 }
      },
      vertexShader: /* glsl */ `
        varying vec3 vWorldPos;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform vec2 uPosA;
        uniform vec2 uPosB;
        uniform float uConnected;
        varying vec3 vWorldPos;

        void main() {
          vec2 p = vWorldPos.xz;
          float dA = length(p - uPosA);
          float dB = length(p - uPosB);
          float rA = smoothstep(0.09, 0.0, abs(fract(dA * 0.7 - uTime * 0.7) - 0.5)) * exp(-dA * 0.65);
          float rB = smoothstep(0.09, 0.0, abs(fract(dB * 0.7 - uTime * 0.7 + 0.35) - 0.5)) * exp(-dB * 0.65);

          vec3 colA = vec3(0.184, 0.302, 0.878);
          vec3 colB = mix(vec3(0.082, 0.502, 0.239), colA, uConnected * 0.5);
          float alpha = clamp((rA + rB) * (0.45 + uConnected * 0.55), 0.0, 0.85);
          vec3 col = mix(colA, colB, rB / max(rA + rB, 0.001));

          gl_FragColor = vec4(col, alpha);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `
    });
    const wavePlane = new THREE.Mesh(waveGeo, this.waveMat);
    wavePlane.position.y = 0.015;
    this.scene.add(wavePlane);

    const makeBeacon = (color) => {
      const g = new THREE.Group();
      const capsule = new THREE.Mesh(
        new THREE.CapsuleGeometry(0.24, 0.42, 6, 14),
        new THREE.MeshStandardMaterial({ color, roughness: 0.3, metalness: 0.15 })
      );
      capsule.position.y = 0.45;
      const head = new THREE.Mesh(
        new THREE.SphereGeometry(0.21, 16, 12),
        new THREE.MeshStandardMaterial({ color, roughness: 0.25, metalness: 0.15 })
      );
      head.position.y = 1.02;
      g.add(capsule, head);
      this.scene.add(g);
      return g;
    };

    this.beaconA = makeBeacon(0x2f4de0);
    this.beaconB = makeBeacon(0x15803d);
    this.targetA = new THREE.Vector3(-0.9, 0, 0.2);

    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    const hit = new THREE.Vector3();

    this.canvas.addEventListener('pointermove', (e) => {
      const rect = this.canvas.getBoundingClientRect();
      pointer.set(
        ((e.clientX - rect.left) / rect.width) * 2 - 1,
        -((e.clientY - rect.top) / rect.height) * 2 + 1
      );
      raycaster.setFromCamera(pointer, this.camera);
      if (raycaster.ray.intersectPlane(groundPlane, hit) !== null) {
        this.pointerActive = true;
        this.targetA.set(
          Math.max(-3.6, Math.min(3.6, hit.x)),
          0,
          Math.max(-2.4, Math.min(2.4, hit.z))
        );
      }
    });

    this.canvas.addEventListener('pointerleave', () => {
      this.pointerActive = false;
    });

    this.timer = new THREE.Timer();
    this.timer.connect(document);

    this.resize();
    window.addEventListener('resize', () => this.resize());
    this.renderer.setAnimationLoop(() => this.animate());
  }

  resize() {
    if (!this.renderer || !this.canvas.parentElement) return;
    const rect = this.canvas.parentElement.getBoundingClientRect();
    const w = Math.max(240, Math.round(rect.width));
    const h = Math.max(180, Math.round(rect.height));
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
  }

  animate() {
    const landing = document.getElementById('landingView');
    if ((landing && landing.classList.contains('hidden')) || document.hidden) return;
    this.timer.update();
    const t = this.timer.getElapsed();
    const dt = Math.min(0.05, this.timer.getDelta());

    if (!this.pointerActive && !this.reducedMotion) {
      this.targetA.set(Math.sin(t * 0.85) * 1.85, 0, Math.cos(t * 0.65) * 0.7);
    }
    this.beaconA.position.lerp(this.targetA, 1 - Math.exp(-dt * 6));
    this.beaconB.position.set(Math.cos(t * 0.55) * 0.65 + 0.9, 0, Math.sin(t * 0.55) * 0.5);

    const dist = this.beaconA.position.distanceTo(this.beaconB.position);
    const connected = Math.max(0, Math.min(1, 1 - (dist - 1.2) / 2.2));

    this.waveMat.uniforms.uTime.value = t;
    this.waveMat.uniforms.uPosA.value.set(this.beaconA.position.x, this.beaconA.position.z);
    this.waveMat.uniforms.uPosB.value.set(this.beaconB.position.x, this.beaconB.position.z);
    this.waveMat.uniforms.uConnected.value = connected;

    this.renderer.render(this.scene, this.camera);
  }
}

async function bootThreeLanding() {
  try {
    THREE = await loadThree();
  } catch (err) {
    console.warn('[GatherSpace] Three.js unavailable, keeping 2D live map active:', err?.message || err);
    return;
  }

  const stage3d = new OfficeStage3D(
    document.getElementById('landingMapCanvas3d'),
    document.getElementById('gsMapZoneLabel'),
    document.getElementById('landingMapCanvas')
  );
  const cap3d = new CapabilitiesProximity3D(document.getElementById('gsCapProximity3d'));

  window.landingOfficeSim3D = stage3d;
  window.capProximity3D = cap3d;

  document.querySelectorAll('.gs-zone-chip').forEach((chip) => {
    chip.addEventListener('click', () => stage3d.focusZone(Number(chip.dataset.zone)));
  });

  const zoomIn = document.getElementById('gs3dZoomIn');
  const zoomOut = document.getElementById('gs3dZoomOut');
  const resetBtn = document.getElementById('gs3dReset');
  if (zoomIn) zoomIn.addEventListener('click', () => stage3d.zoomBy(-2.0));
  if (zoomOut) zoomOut.addEventListener('click', () => stage3d.zoomBy(2.0));
  if (resetBtn) resetBtn.addEventListener('click', () => stage3d.resetView());
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', bootThreeLanding);
} else {
  bootThreeLanding();
}

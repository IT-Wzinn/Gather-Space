/* ==========================================================================
   GATHER SPACE - INTERACTIVE STUDIO LANDING LOGIC
   Live office simulation canvas, interactive zone camera, and state transitions.
   ========================================================================== */
(function () {
  'use strict';

  const MAP_W = 4288;
  const MAP_H = 3520;

  const ZONES = [
    { name: 'Co-working Hub', x: 960, y: 2340, color: '#2f4de0' },
    { name: 'Central Lounge', x: 1968, y: 1560, color: '#0284c7' },
    { name: 'Pantry & Café Bar', x: 1920, y: 740, color: '#b45309' },
    { name: 'Zen & Koi Garden', x: 1120, y: 1520, color: '#15803d' },
    { name: 'Grand Meeting Hall', x: 900, y: 740, color: '#4338ca' },
    { name: 'Main Reception', x: 1968, y: 2360, color: '#2563eb' }
  ];

  const ACTORS_CONFIG = [
    {
      name: 'Minh Anh',
      role: 'Product Lead',
      sprite: 'assets/characters/char_2_pm.png',
      color: '#ec4899',
      bubbles: ['Quick 5m standup?', 'Reviewing Q4 roadmap', 'In a sync with Design'],
      waypoints: [
        { x: 1860, y: 1520, pause: 2.8 },
        { x: 1970, y: 1540, pause: 3.5 },
        { x: 1760, y: 860, pause: 2.2 },
        { x: 960, y: 800, pause: 3.2 }
      ]
    },
    {
      name: 'Quốc Vinh',
      role: 'Tech Lead',
      sprite: 'assets/characters/char_1_dev.png',
      color: '#2f4de0',
      bubbles: ['Merged WebRTC branch', 'Spatial audio feels crisp', 'Syncing in Room 2'],
      waypoints: [
        { x: 940, y: 2290, pause: 3.2 },
        { x: 1090, y: 2290, pause: 2.5 },
        { x: 1910, y: 1560, pause: 3.4 },
        { x: 1968, y: 2320, pause: 2.4 }
      ]
    },
    {
      name: 'Hải Đăng',
      role: 'Founder',
      sprite: 'assets/characters/char_3_lead.png',
      color: '#4338ca',
      bubbles: ['Welcome to the team!', 'Whiteboard flow looks sharp', 'Grabbing coffee at Pantry'],
      waypoints: [
        { x: 1960, y: 2340, pause: 2.6 },
        { x: 1980, y: 1590, pause: 3.6 },
        { x: 2150, y: 780, pause: 2.8 },
        { x: 910, y: 760, pause: 3.0 }
      ]
    },
    {
      name: 'Khánh Linh',
      role: 'UI/UX Designer',
      sprite: 'assets/characters/char_4_designer.png',
      color: '#15803d',
      bubbles: ['Updated wireframe flows', 'Jump onto the Whiteboard', 'Chilling by the Koi pond'],
      waypoints: [
        { x: 840, y: 2380, pause: 3.5 },
        { x: 1120, y: 1540, pause: 3.0 },
        { x: 1890, y: 1490, pause: 2.8 },
        { x: 860, y: 2240, pause: 2.4 }
      ]
    },
    {
      name: 'Tuấn Kiệt',
      role: 'Barista',
      sprite: 'assets/characters/char_5_barista_m.png',
      color: '#b45309',
      bubbles: ['Fresh espresso ready!', 'Pantry Café is open'],
      waypoints: [
        { x: 1740, y: 700, pause: 3.4 },
        { x: 1840, y: 760, pause: 2.5 },
        { x: 2100, y: 740, pause: 3.0 },
        { x: 1760, y: 820, pause: 2.8 }
      ]
    },
    {
      name: 'Thảo Vy',
      role: 'People & HR',
      sprite: 'assets/characters/char_7_hr.png',
      color: '#0284c7',
      bubbles: ['Good morning everyone!', 'Onboarding at 10 AM in Lobby'],
      waypoints: [
        { x: 1900, y: 2420, pause: 3.2 },
        { x: 2040, y: 2360, pause: 2.8 },
        { x: 1968, y: 1620, pause: 2.4 },
        { x: 1160, y: 1560, pause: 2.6 }
      ]
    },
    {
      name: 'Gia Bảo',
      role: 'Sales Lead',
      sprite: 'assets/characters/char_8_sales.png',
      color: '#1d4ed8',
      bubbles: ['Partner demo at 2 PM', 'Finalizing deck with PM'],
      waypoints: [
        { x: 2020, y: 1510, pause: 2.6 },
        { x: 3020, y: 1890, pause: 3.2 },
        { x: 2980, y: 2400, pause: 2.6 },
        { x: 1968, y: 2280, pause: 2.4 }
      ]
    },
    {
      name: 'Hoàng Nam',
      role: 'Creator',
      sprite: 'assets/characters/char_9_creator.png',
      color: '#dc2626',
      bubbles: ['Preparing weekly deck', 'Syncing latest design assets'],
      waypoints: [
        { x: 1030, y: 2420, pause: 2.8 },
        { x: 640, y: 1520, pause: 3.0 },
        { x: 1930, y: 1470, pause: 2.5 },
        { x: 2180, y: 790, pause: 2.6 }
      ]
    },
    {
      name: 'Tabby Miu',
      role: 'Office Pet',
      isPet: true,
      sprite: 'assets/cats/cat_01_tabby_orange.png',
      color: '#d97706',
      bubbles: ['Meow'],
      waypoints: [
        { x: 1930, y: 1570, pause: 2.2 },
        { x: 2010, y: 1600, pause: 2.4 },
        { x: 1140, y: 1530, pause: 2.8 },
        { x: 1890, y: 1510, pause: 2.0 }
      ]
    },
    {
      name: 'Sunny Corgi',
      role: 'Office Pet',
      isPet: true,
      sprite: 'assets/dogs/dog_01_corgi.png',
      color: '#ea580c',
      bubbles: ['Woof!'],
      waypoints: [
        { x: 1960, y: 2380, pause: 2.0 },
        { x: 2020, y: 2320, pause: 2.5 },
        { x: 1000, y: 2350, pause: 2.8 },
        { x: 1860, y: 2390, pause: 2.2 }
      ]
    }
  ];

  const SIM_CHAT_SCRIPT = [
    {
      initials: 'MA',
      color: '#db2777',
      author: 'Minh Anh · Product Lead',
      text: 'I am in the Central Lounge—drop by for a quick Sprint kickoff!'
    },
    {
      initials: 'QV',
      color: '#2f4de0',
      author: 'Quốc Vinh · Tech Lead',
      text: 'Walking over from the Dev bay, just tuned spatial Proximity Audio for Meeting Hall.'
    },
    {
      initials: 'KL',
      color: '#15803d',
      author: 'Khánh Linh · UI/UX',
      text: 'Pinned the updated wireframes on the shared Whiteboard—4 cursors are editing live.'
    },
    {
      initials: 'HD',
      color: '#334155',
      author: 'Hải Đăng · Founder',
      text: 'Looking great! Grab an espresso at Pantry Bar before the 9:30 AM standup.'
    }
  ];

  class LandingOfficeSim {
    constructor(canvas, zoneLabelEl) {
      this.canvas = canvas;
      this.ctx = canvas ? canvas.getContext('2d') : null;
      this.zoneLabelEl = zoneLabelEl;
      this.mapImg = new Image();
      this.mapLoaded = false;
      this.sprites = new Map();
      this.rafId = null;
      this.lastTime = 0;
      this.elapsed = 0;
      this.isVisible = true;
      this.manualHoldUntil = 0;
      this.reducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

      this.zoneIdx = 1;
      this.cam = { x: ZONES[1].x, y: ZONES[1].y, zoom: 0.72 };
      this.actors = ACTORS_CONFIG.map((cfg, idx) => ({
        ...cfg,
        x: cfg.waypoints[0].x,
        y: cfg.waypoints[0].y,
        wpIndex: 1 % cfg.waypoints.length,
        pauseTimer: (idx % 3) * 0.7,
        direction: 'down',
        frameIndex: 0,
        frameTimer: 0,
        speed: cfg.isPet ? 64 : 84 + (idx % 3) * 8,
        bubbleIdx: idx % cfg.bubbles.length,
        bubbleTimer: 2 + idx * 0.9
      }));

      this._assetsLoaded = false;
      if (this.canvas && this.ctx) {
        const bootView = document.documentElement.getAttribute('data-boot-view') || 'landing';
        const landingEl = document.getElementById('landingView');
        const initiallyVisible = bootView === 'landing' && landingEl && !landingEl.classList.contains('hidden');
        if (initiallyVisible) {
          this.loadAssets();
        }
        this.resize();
        window.addEventListener('resize', () => this.resize());
      }
    }

    loadAssets() {
      if (this._assetsLoaded) return;
      this._assetsLoaded = true;
      this.mapImg.onload = () => {
        this.mapLoaded = true;
      };
      this.mapImg.src = 'assets/office_master_blueprint.png';

      ACTORS_CONFIG.forEach((cfg) => {
        if (!this.sprites.has(cfg.sprite)) {
          const img = new Image();
          img.src = cfg.sprite;
          this.sprites.set(cfg.sprite, img);
        }
      });
    }

    resize() {
      if (!this.canvas || !this.canvas.parentElement) return;
      const rect = this.canvas.parentElement.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.max(320, Math.round(rect.width));
      const h = Math.max(200, Math.round(rect.height));
      if (this.canvas.width !== w * dpr || this.canvas.height !== h * dpr) {
        this.canvas.width = w * dpr;
        this.canvas.height = h * dpr;
      }
      this.viewW = w;
      this.viewH = h;
      this.dpr = dpr;
    }

    focusZone(zoneIndex) {
      if (zoneIndex < 0 || zoneIndex >= ZONES.length) return;
      this.zoneIdx = zoneIndex;
      this.manualHoldUntil = this.elapsed + 10;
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

    start() {
      if (!this.ctx || this.rafId || !this.isVisible) return;
      this.loadAssets();
      this.lastTime = performance.now();
      const tick = (now) => {
        if (!this.isVisible) {
          this.rafId = null;
          return;
        }
        const dt = Math.min(0.05, (now - this.lastTime) / 1000);
        this.lastTime = now;
        if (!document.hidden) {
          this.update(dt);
          this.draw();
        }
        this.rafId = requestAnimationFrame(tick);
      };
      this.rafId = requestAnimationFrame(tick);
    }

    setVisible(visible) {
      this.isVisible = !!visible;
      if (this.isVisible) {
        this.start();
      } else if (this.rafId) {
        cancelAnimationFrame(this.rafId);
        this.rafId = null;
      }
    }

    update(dt) {
      this.elapsed += dt;

      if (!this.reducedMotion && this.elapsed >= this.manualHoldUntil) {
        const cycleDuration = 8.0;
        const autoIdx = Math.floor(this.elapsed / cycleDuration) % ZONES.length;
        if (autoIdx !== this.zoneIdx) {
          this.zoneIdx = autoIdx;
          this.syncZoneUI();
        }
      }

      const targetZone = ZONES[this.zoneIdx];
      const driftX = this.reducedMotion ? 0 : Math.sin(this.elapsed * 0.42) * 42;
      const driftY = this.reducedMotion ? 0 : Math.cos(this.elapsed * 0.34) * 28;
      const lerp = 1 - Math.exp(-dt * 1.4);
      this.cam.x += (targetZone.x + driftX - this.cam.x) * lerp;
      this.cam.y += (targetZone.y + driftY - this.cam.y) * lerp;
      this.cam.zoom = 0.7 + (this.reducedMotion ? 0 : Math.sin(this.elapsed * 0.32) * 0.03);

      if (this.reducedMotion) return;

      this.actors.forEach((actor) => {
        actor.bubbleTimer -= dt;
        if (actor.bubbleTimer <= 0) {
          actor.bubbleIdx = (actor.bubbleIdx + 1) % actor.bubbles.length;
          actor.bubbleTimer = 4.5 + Math.random() * 3.5;
        }

        if (actor.pauseTimer > 0) {
          actor.pauseTimer -= dt;
          actor.frameIndex = 0;
          return;
        }

        const target = actor.waypoints[actor.wpIndex];
        const dx = target.x - actor.x;
        const dy = target.y - actor.y;
        const dist = Math.hypot(dx, dy);

        if (dist < 6) {
          actor.x = target.x;
          actor.y = target.y;
          actor.pauseTimer = target.pause || 2.0;
          actor.wpIndex = (actor.wpIndex + 1) % actor.waypoints.length;
          actor.direction = 'down';
          actor.frameIndex = 0;
          return;
        }

        const step = Math.min(dist, actor.speed * dt);
        actor.x += (dx / dist) * step;
        actor.y += (dy / dist) * step;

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
      });
    }

    draw() {
      const ctx = this.ctx;
      const w = this.viewW || 640;
      const h = this.viewH || 400;
      const dpr = this.dpr || 1;

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.fillStyle = '#dce8d5';
      ctx.fillRect(0, 0, w, h);

      ctx.save();
      ctx.translate(w / 2, h / 2);
      ctx.scale(this.cam.zoom, this.cam.zoom);
      ctx.translate(-this.cam.x, -this.cam.y);

      if (this.mapLoaded) {
        ctx.drawImage(this.mapImg, 0, 0, MAP_W, MAP_H);
      } else {
        ctx.fillStyle = '#e2f0d9';
        ctx.fillRect(0, 0, MAP_W, MAP_H);
      }

      // Draw proximity connection rings between nearby human actors
      const humans = this.actors.filter((a) => !a.isPet);
      for (let i = 0; i < humans.length; i++) {
        for (let j = i + 1; j < humans.length; j++) {
          const a = humans[i];
          const b = humans[j];
          const d = Math.hypot(a.x - b.x, a.y - b.y);
          if (d < 170) {
            const pulse = 0.5 + 0.5 * Math.sin(this.elapsed * 4.0 + i);
            ctx.save();
            ctx.strokeStyle = `rgba(47, 77, 224, ${0.32 + pulse * 0.28})`;
            ctx.lineWidth = 2.5;
            ctx.setLineDash([6, 6]);
            ctx.beginPath();
            ctx.moveTo(a.x, a.y - 16);
            ctx.lineTo(b.x, b.y - 16);
            ctx.stroke();

            const midX = (a.x + b.x) / 2;
            const midY = (a.y + b.y) / 2 - 16;
            const rad = Math.max(46, d * 0.62) + pulse * 7;
            ctx.setLineDash([]);
            ctx.fillStyle = 'rgba(47, 77, 224, 0.09)';
            ctx.strokeStyle = 'rgba(47, 77, 224, 0.38)';
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.arc(midX, midY, rad, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
            ctx.restore();
          }
        }
      }

      const sorted = [...this.actors].sort((a, b) => a.y - b.y);
      sorted.forEach((actor) => this.drawActor(ctx, actor));

      ctx.restore();
      ctx.restore();
    }

    drawActor(ctx, actor) {
      const img = this.sprites.get(actor.sprite);
      const ready = img && img.complete && img.naturalWidth > 0;

      ctx.save();
      ctx.fillStyle = 'rgba(20, 24, 36, 0.24)';
      ctx.beginPath();
      ctx.ellipse(actor.x, actor.y + 4, actor.isPet ? 14 : 16, 6, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      if (ready) {
        let row = 0;
        if (actor.direction === 'left') row = 1;
        else if (actor.direction === 'right') row = 2;
        else if (actor.direction === 'up') row = 3;

        const frameW = Math.floor(img.naturalWidth / 4);
        const frameH = Math.floor(img.naturalHeight / 4);
        const rw = 40;
        const rh = actor.isPet ? 40 : 66;

        ctx.save();
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(
          img,
          actor.frameIndex * frameW,
          row * frameH,
          frameW,
          frameH,
          actor.x - rw / 2,
          actor.y - rh + 8,
          rw,
          rh
        );
        ctx.restore();
      } else {
        ctx.fillStyle = actor.color;
        ctx.beginPath();
        ctx.arc(actor.x, actor.y - 20, 14, 0, Math.PI * 2);
        ctx.fill();
      }

      const topY = actor.y - (actor.isPet ? 38 : 66);
      ctx.save();
      ctx.font = '600 12px "Be Vietnam Pro", sans-serif';
      const nameW = ctx.measureText(actor.name).width;
      const pillW = nameW + 18;
      const pillH = 22;
      const pillX = actor.x - pillW / 2;
      const pillY = topY - 16;

      ctx.fillStyle = 'rgba(20, 24, 36, 0.85)';
      this.roundRect(ctx, pillX, pillY, pillW, pillH, 6);
      ctx.fill();

      ctx.fillStyle = '#22c55e';
      ctx.beginPath();
      ctx.arc(pillX + 9, pillY + pillH / 2, 3, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#ffffff';
      ctx.textBaseline = 'middle';
      ctx.fillText(actor.name, pillX + 15, pillY + pillH / 2 + 0.5);

      if (!actor.isPet && actor.pauseTimer > 0.35) {
        const msg = actor.bubbles[actor.bubbleIdx];
        ctx.font = '600 11.5px "Be Vietnam Pro", sans-serif';
        const mw = ctx.measureText(msg).width;
        const bw = mw + 18;
        const bh = 25;
        const bx = actor.x - bw / 2;
        const by = pillY - bh - 7;

        ctx.fillStyle = '#ffffff';
        ctx.shadowColor = 'rgba(20, 24, 36, 0.14)';
        ctx.shadowBlur = 8;
        this.roundRect(ctx, bx, by, bw, bh, 7);
        ctx.fill();
        ctx.shadowBlur = 0;

        ctx.strokeStyle = 'rgba(20, 24, 36, 0.14)';
        ctx.lineWidth = 1;
        ctx.stroke();

        ctx.fillStyle = '#141824';
        ctx.fillText(msg, bx + 9, by + bh / 2 + 0.5);
      }

      ctx.restore();
    }

    roundRect(ctx, x, y, w, h, r) {
      ctx.beginPath();
      ctx.moveTo(x + r, y);
      ctx.arcTo(x + w, y, x + w, y + h, r);
      ctx.arcTo(x + w, y + h, x, y + h, r);
      ctx.arcTo(x, y + h, x, y, r);
      ctx.arcTo(x, y, x + w, y, r);
      ctx.closePath();
    }
  }

  function ensureAllVideosPlaying() {
    document.querySelectorAll('#landingView video').forEach((vid) => {
      vid.muted = true;
      vid.defaultMuted = true;
      vid.playsInline = true;
      if (!vid.dataset.boundAutoplay) {
        vid.dataset.boundAutoplay = '1';
        const tryPlay = () => {
          vid.muted = true;
          const p = vid.play();
          if (p && typeof p.catch === 'function') p.catch(() => {});
        };
        vid.addEventListener('loadedmetadata', tryPlay);
        vid.addEventListener('canplay', tryPlay);
        if (vid.readyState >= 2) tryPlay();
      } else if (vid.paused) {
        vid.play().catch(() => {});
      }
    });
  }

  function initLandingShowcaseTabs(officeSim) {
    const tabBtns = Array.from(document.querySelectorAll('.gs-tab-btn'));
    const panels = Array.from(document.querySelectorAll('.gs-tab-panel'));
    const floatingWebcam = document.getElementById('gsFloatingWebcam');
    if (!tabBtns.length || !panels.length) return;

    const TAB_ORDER = ['office', 'meetings', 'chatcal'];
    let currentIdx = 0;
    let autoTimer = null;
    let isHovered = false;

    const activateTab = (tabKey, restartTimer = true) => {
      currentIdx = Math.max(0, TAB_ORDER.indexOf(tabKey));
      tabBtns.forEach((btn) => {
        const active = btn.dataset.tab === tabKey;
        btn.classList.toggle('active', active);
        btn.setAttribute('aria-selected', active ? 'true' : 'false');
        const prog = btn.querySelector('.gs-tab-progress');
        if (prog) {
          prog.style.animation = 'none';
          void prog.offsetWidth;
          prog.style.animation = '';
        }
      });

      panels.forEach((panel) => {
        panel.classList.toggle('active', panel.dataset.panel === tabKey);
      });

      if (officeSim) {
        const hasReady3d = !!(window.landingOfficeSim3D && window.landingOfficeSim3D.isReady);
        officeSim.setVisible(tabKey === 'office' && !hasReady3d);
      }
      if (window.landingOfficeSim3D) {
        window.landingOfficeSim3D.setVisible(tabKey === 'office');
      }

      if (floatingWebcam) {
        floatingWebcam.classList.toggle('hidden', tabKey !== 'office');
      }

      ensureAllVideosPlaying();

      if (restartTimer) scheduleAutoCycle();
    };

    const scheduleAutoCycle = () => {
      if (autoTimer) clearInterval(autoTimer);
      autoTimer = setInterval(() => {
        if (isHovered || document.hidden) return;
        const landingEl = document.getElementById('landingView');
        if (!landingEl || landingEl.classList.contains('hidden')) return;
        currentIdx = (currentIdx + 1) % TAB_ORDER.length;
        activateTab(TAB_ORDER[currentIdx], false);
      }, 8000);
    };

    tabBtns.forEach((btn) => {
      btn.addEventListener('click', () => activateTab(btn.dataset.tab, true));
    });

    const expandBtn = document.getElementById('gsExpandMeetingBtn');
    if (expandBtn) {
      expandBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        activateTab('meetings', true);
      });
    }

    // Zone camera selector inside map viewport
    document.querySelectorAll('.gs-zone-chip').forEach((chip) => {
      chip.addEventListener('click', () => {
        if (officeSim) {
          officeSim.focusZone(Number(chip.dataset.zone));
        }
      });
    });

    const showcaseFrame = document.getElementById('gsShowcaseFrame');
    if (showcaseFrame) {
      showcaseFrame.addEventListener('mouseenter', () => { isHovered = true; });
      showcaseFrame.addEventListener('mouseleave', () => { isHovered = false; });
    }

    activateTab('office', true);
  }

  function initCapabilitiesMatrix() {
    const rows = Array.from(document.querySelectorAll('.gs-cap-row'));
    const panels = Array.from(document.querySelectorAll('.gs-cap-panel'));
    const toggleBtn = document.getElementById('gsCapAutoToggle');
    const toggleLabel = document.getElementById('gsCapAutoLabel');
    if (!rows.length || !panels.length) return;

    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const KEYS = rows.map((r) => r.dataset.cap);
    let idx = 0;
    let isAuto = !reducedMotion;

    const syncToggleUI = () => {
      if (toggleBtn) toggleBtn.setAttribute('aria-pressed', isAuto ? 'true' : 'false');
      if (toggleLabel) toggleLabel.textContent = isAuto ? 'Pause showcase' : 'Resume showcase';
      rows.forEach((r) => r.classList.toggle('is-auto', isAuto && r.classList.contains('active')));
    };

    const selectCap = (key, manual = false) => {
      if (manual) isAuto = false;
      idx = Math.max(0, KEYS.indexOf(key));
      rows.forEach((r) => {
        const active = r.dataset.cap === key;
        r.classList.toggle('active', active);
        r.classList.toggle('is-auto', active && isAuto);
        r.setAttribute('aria-selected', active ? 'true' : 'false');
        const bar = r.querySelector('.gs-cap-row-bar span');
        if (bar) {
          bar.style.animation = 'none';
          void bar.offsetWidth;
          bar.style.animation = '';
        }
      });
      panels.forEach((p) => {
        p.classList.toggle('active', p.dataset.capPanel === key);
      });
      ensureAllVideosPlaying();
      syncToggleUI();
    };

    rows.forEach((row) => {
      row.addEventListener('click', () => selectCap(row.dataset.cap, true));
    });

    if (toggleBtn) {
      toggleBtn.addEventListener('click', () => {
        isAuto = !isAuto;
        syncToggleUI();
      });
    }

    selectCap(KEYS[0], false);

    setInterval(() => {
      if (!isAuto || document.hidden) return;
      const landingEl = document.getElementById('landingView');
      if (!landingEl || landingEl.classList.contains('hidden')) return;
      idx = (idx + 1) % KEYS.length;
      selectCap(KEYS[idx], false);
    }, 5500);
  }

  function initSimulatedChatFeed() {
    const msgContainer = document.getElementById('gsSimMessages');
    const calEvents = Array.from(document.querySelectorAll('.gs-cal-event'));
    if (!msgContainer) return;

    let msgCursor = 0;
    const appendMsg = (item) => {
      const row = document.createElement('div');
      row.className = 'gs-sim-msg';
      row.innerHTML = `
        <div class="gs-sim-msg-avatar" style="background:${item.color}">${item.initials}</div>
        <div class="gs-sim-msg-body">
          <div class="gs-sim-msg-author">${item.author}</div>
          <div>${item.text}</div>
        </div>
      `;
      msgContainer.appendChild(row);
      while (msgContainer.children.length > 3) {
        msgContainer.removeChild(msgContainer.firstElementChild);
      }
    };

    appendMsg(SIM_CHAT_SCRIPT[0]);
    appendMsg(SIM_CHAT_SCRIPT[1]);
    msgCursor = 2;

    setInterval(() => {
      if (document.hidden) return;
      const landingEl = document.getElementById('landingView');
      if (!landingEl || landingEl.classList.contains('hidden')) return;
      appendMsg(SIM_CHAT_SCRIPT[msgCursor % SIM_CHAT_SCRIPT.length]);
      msgCursor++;
      if (calEvents.length) {
        const activeCal = msgCursor % calEvents.length;
        calEvents.forEach((el, idx) => el.classList.toggle('highlight', idx === activeCal));
      }
    }, 3600);
  }

  function initScrollAndNav() {
    const landingView = document.getElementById('landingView');
    const navbar = document.getElementById('gsNavbar');
    if (landingView && navbar) {
      landingView.addEventListener('scroll', () => {
        navbar.classList.toggle('scrolled', landingView.scrollTop > 12);
      }, { passive: true });
    }

    document.querySelectorAll('#landingView a[href^="#"]').forEach((anchor) => {
      anchor.addEventListener('click', (e) => {
        const targetId = anchor.getAttribute('href').slice(1);
        const targetEl = document.getElementById(targetId);
        if (targetEl && landingView) {
          e.preventDefault();
          landingView.scrollTo({ top: Math.max(0, targetEl.offsetTop - 72), behavior: 'smooth' });
        }
      });
    });
  }

  function syncLandingAuthState(user) {
    const navLoggedOut = document.getElementById('gsNavAuthOut');
    const navLoggedIn = document.getElementById('gsNavAuthIn');
    const navAvatar = document.getElementById('gsNavAvatar');
    const navUserName = document.getElementById('gsNavUserName');

    if (!user) {
      if (navLoggedOut) navLoggedOut.classList.remove('hidden');
      if (navLoggedIn) navLoggedIn.classList.add('hidden');
      return;
    }

    if (navLoggedOut) navLoggedOut.classList.add('hidden');
    if (navLoggedIn) navLoggedIn.classList.remove('hidden');

    const name = (user.name || user.email || 'Member').trim();
    if (navUserName) navUserName.textContent = name;
    if (navAvatar) {
      const safeAvatar = typeof user.avatarUrl === 'string' && /^https?:\/\//i.test(user.avatarUrl.trim())
        ? user.avatarUrl.trim()
        : '';
      if (safeAvatar) {
        const img = document.createElement('img');
        img.src = safeAvatar;
        img.alt = 'Avatar';
        img.referrerPolicy = 'no-referrer';
        navAvatar.replaceChildren(img);
      } else {
        navAvatar.textContent = name.charAt(0).toUpperCase() || 'G';
      }
    }
  }

  function goToWorkspaceFlow(roomOrCode = '') {
    let targetSlug = '';
    if (roomOrCode && typeof roomOrCode === 'object') {
      targetSlug = String(roomOrCode.slug || '').trim();
    } else {
      targetSlug = String(roomOrCode || '').trim();
    }

    if (typeof window.setActiveWorkspaceRoom === 'function') {
      if (roomOrCode && typeof roomOrCode === 'object') {
        window.setActiveWorkspaceRoom(roomOrCode, { skipUrlSync: true });
      } else if (targetSlug) {
        window.setActiveWorkspaceRoom(targetSlug, { skipUrlSync: true });
      }
    } else if (roomOrCode) {
      const nameVal = typeof roomOrCode === 'object' ? (roomOrCode.name || '') : targetSlug;
      if (nameVal) {
        const roomTitleEl = document.querySelector('#prejoinView .room-title');
        const welcomeEl = document.querySelector('#prejoinView .welcome-heading');
        if (roomTitleEl) roomTitleEl.textContent = nameVal;
        if (welcomeEl) welcomeEl.textContent = `Welcome to ${nameVal}`;
      }
    }

    if (typeof window.switchView === 'function') {
      window.switchView('prejoin', targetSlug ? { roomSlug: targetSlug } : {});
    } else {
      const landing = document.getElementById('landingView');
      const prejoin = document.getElementById('prejoinView');
      if (landing) landing.classList.add('hidden');
      if (prejoin) prejoin.classList.remove('hidden');
    }

    const nameInput = document.getElementById('userNameInput');
    if (nameInput && !nameInput.value.trim() && window.currentAuthUser && window.currentAuthUser.name) {
      nameInput.value = window.currentAuthUser.name;
    }
  }

  function goToCreateRoomFlow() {
    if (typeof window.switchView === 'function') {
      window.switchView('createRoom');
    } else {
      const landing = document.getElementById('landingView');
      const createView = document.getElementById('createRoomView');
      if (landing) landing.classList.add('hidden');
      if (createView) createView.classList.remove('hidden');
      if (typeof window.onCreateRoomViewOpened === 'function') window.onCreateRoomViewOpened();
    }
  }

  function goToSignUpFlow() {
    if (typeof window.switchView === 'function') {
      window.switchView('signUp');
    } else {
      const landing = document.getElementById('landingView');
      const signUpView = document.getElementById('signUpView');
      if (landing) landing.classList.add('hidden');
      if (signUpView) signUpView.classList.remove('hidden');
    }
  }

  function wireActions() {
    ['gsNavCreateBtn', 'gsFooterCreateBtn'].forEach((id) => {
      const el = document.getElementById(id);
      if (el) {
        el.addEventListener('click', () => {
          if (window.currentAuthUser) {
            goToCreateRoomFlow();
          } else {
            goToSignUpFlow();
          }
        });
      }
    });

    const enterSpaceBtn = document.getElementById('gsNavEnterSpaceBtn');
    if (enterSpaceBtn) {
      enterSpaceBtn.addEventListener('click', () => goToCreateRoomFlow());
    }

    ['gsNavLoginBtn', 'gsFooterGoogleBtn'].forEach((id) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.addEventListener('click', () => {
        if (window.currentAuthUser) {
          goToCreateRoomFlow();
          return;
        }
        window.__gsPendingEnterAfterAuth = true;
        if (typeof window.startGoogleLogin === 'function') {
          window.startGoogleLogin();
        } else {
          const fallbackBtn = document.getElementById('btnLoginGoogle');
          if (fallbackBtn) fallbackBtn.click();
        }
      });
    });

    const navLogoutBtn = document.getElementById('gsNavLogoutBtn');
    if (navLogoutBtn) {
      navLogoutBtn.addEventListener('click', () => {
        const realLogout = document.getElementById('btnAuthLogout');
        if (realLogout) realLogout.click();
      });
    }

    const backHomeBtn = document.getElementById('btnBackToLanding');
    if (backHomeBtn) {
      backHomeBtn.addEventListener('click', () => {
        if (typeof window.switchView === 'function') {
          window.switchView('landing');
        }
      });
    }

    const prejoinCreateBtn = document.getElementById('btnPrejoinCreateRoom');
    if (prejoinCreateBtn) {
      prejoinCreateBtn.addEventListener('click', () => goToCreateRoomFlow());
    }
  }

  function initLandingThemeToggle(onBurstByView = {}) {
    const landingView = document.getElementById('landingView');
    const createRoomView = document.getElementById('createRoomView');
    const signUpView = document.getElementById('signUpView');
    const views = [landingView, createRoomView, signUpView].filter(Boolean);
    const toggleBtns = [
      document.getElementById('gsThemeToggleBtn'),
      document.getElementById('crThemeToggleBtn'),
      document.getElementById('suThemeToggleBtn')
    ].filter(Boolean);
    if (!views.length || !toggleBtns.length) return;

    const applyTheme = (isDark, animateBtn = null) => {
      views.forEach((v) => v.classList.toggle('gs-dark', isDark));
      toggleBtns.forEach((btn) => {
        btn.setAttribute('aria-pressed', isDark ? 'true' : 'false');
        btn.title = isDark ? 'Switch to Light mode' : 'Switch to Dark mode';
      });
      try {
        localStorage.setItem('gs_landing_theme', isDark ? 'dark' : 'light');
      } catch (_) {}

      if (animateBtn) {
        animateBtn.classList.remove('is-pulsing');
        void animateBtn.offsetWidth;
        animateBtn.classList.add('is-pulsing');
        const rect = animateBtn.getBoundingClientRect();
        const hostView = views.find((v) => !v.classList.contains('hidden'));
        const burstFn = hostView && onBurstByView[hostView.id];
        if (typeof burstFn === 'function') {
          burstFn(rect.left + rect.width / 2, rect.top + rect.height / 2, 22);
        }
      }
    };

    let savedDark = false;
    try {
      savedDark = localStorage.getItem('gs_landing_theme') === 'dark';
    } catch (_) {}
    applyTheme(savedDark, null);

    toggleBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        const currentlyDark = views[0].classList.contains('gs-dark');
        applyTheme(!currentlyDark, btn);
      });
    });
  }

  function initInteractiveMotion() {
    const landingView = document.getElementById('landingView');
    if (!landingView) return;

    // Interactive cursor glow spotlight on cards & facts
    const interactiveCards = landingView.querySelectorAll('.gs-fact-item, .gs-step-card');
    interactiveCards.forEach((card) => {
      card.addEventListener('pointermove', (e) => {
        const rect = card.getBoundingClientRect();
        card.style.setProperty('--mx', `${e.clientX - rect.left}px`);
        card.style.setProperty('--my', `${e.clientY - rect.top}px`);
      }, { passive: true });
    });

    // Staggered scroll-reveal entrance for lower sections & step cards
    const revealTargets = Array.from(
      landingView.querySelectorAll('.gs-capabilities, .gs-workflow, .gs-cta-section, .gs-step-card')
    );
    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reducedMotion || typeof IntersectionObserver !== 'function') {
      revealTargets.forEach((el) => el.classList.add('is-visible'));
      return;
    }

    revealTargets.forEach((el, idx) => {
      el.classList.add('gs-reveal');
      if (el.classList.contains('gs-step-card')) {
        el.style.transitionDelay = `${(idx % 3) * 85}ms`;
      }
    });

    const io = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-visible');
          io.unobserve(entry.target);
        }
      });
    }, { root: landingView, threshold: 0.08 });

    revealTargets.forEach((el) => io.observe(el));
  }

  function initTextWaveEffects() {
    const landingView = document.getElementById('landingView');
    if (!landingView) return;
    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reducedMotion) return;

    const splitTextNodesToWave = (el) => {
      if (!el || el.dataset.waveSplit === '1') return;
      el.dataset.waveSplit = '1';
      if (!el.getAttribute('aria-label')) {
        const fullText = (el.textContent || '').replace(/\s+/g, ' ').trim();
        if (fullText) el.setAttribute('aria-label', fullText);
      }
      let charCounter = 0;

      const wrapTextNode = (textNode) => {
        const raw = textNode.nodeValue;
        if (!raw || !raw.trim()) return;
        const frag = document.createDocumentFragment();
        const tokens = raw.split(/(\s+)/);
        tokens.forEach((tok) => {
          if (!tok) return;
          if (/^\s+$/.test(tok)) {
            frag.appendChild(document.createTextNode(tok));
            return;
          }
          const wordSpan = document.createElement('span');
          wordSpan.className = 'gs-wave-word';
          wordSpan.setAttribute('aria-hidden', 'true');
          for (const ch of tok) {
            const chSpan = document.createElement('span');
            chSpan.className = 'gs-wave-char';
            chSpan.style.setProperty('--char-i', String(charCounter % 32));
            chSpan.textContent = ch;
            wordSpan.appendChild(chSpan);
            charCounter++;
          }
          frag.appendChild(wordSpan);
        });
        textNode.parentNode.replaceChild(frag, textNode);
      };

      const walk = (node) => {
        const children = Array.from(node.childNodes);
        children.forEach((child) => {
          if (child.nodeType === Node.TEXT_NODE) {
            wrapTextNode(child);
          } else if (
            child.nodeType === Node.ELEMENT_NODE &&
            !child.classList.contains('gs-title-accent') &&
            !child.classList.contains('gs-wave-word')
          ) {
            walk(child);
          }
        });
      };

      walk(el);
    };

    const headingSelectors = [
      '.gs-brand-name',
      '.gs-hero-title',
      '.gs-fact-item dt',
      '.gs-section-title',
      '.gs-cap-copy strong',
      '.gs-step-inner h3',
      '.gs-cta-copy h2'
    ];
    landingView.querySelectorAll(headingSelectors.join(', ')).forEach(splitTextNodesToWave);

    const sweepSelectors = [
      '.gs-nav-link',
      '.gs-hero-subtitle',
      '.gs-fact-item dd',
      '.gs-section-desc',
      '.gs-cap-copy span',
      '.gs-step-inner p',
      '.gs-cta-copy p'
    ];
    landingView.querySelectorAll(sweepSelectors.join(', ')).forEach((el) => {
      el.classList.add('gs-text-wave-sweep');
    });
  }

  function initCursorEffects(viewEl, bgCanvas, fgCanvas) {
    if (!viewEl || !bgCanvas || !fgCanvas) return null;

    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reducedMotion) return null;

    const bgCtx = bgCanvas.getContext('2d');
    const fgCtx = fgCanvas.getContext('2d');
    if (!bgCtx || !fgCtx) return null;

    const GRID_SIZE = 64;
    let width = 0;
    let height = 0;
    let dpr = 1;
    let hue = 220;

    const pointer = { x: window.innerWidth * 0.62, y: window.innerHeight * 0.36, active: false };
    const smooth = { x: pointer.x, y: pointer.y };
    const trail = [];
    const particles = [];
    const bursts = [];
    const cellGlows = new Map();
    const gridBeams = [];
    const floaters = [];
    const SHAPE_TYPES = ['circle', 'ring', 'diamond', 'plus'];

    const initFloaters = () => {
      floaters.length = 0;
      const count = 24;
      for (let i = 0; i < count; i++) {
        floaters.push({
          x: Math.random() * (width || window.innerWidth),
          y: Math.random() * (height || window.innerHeight),
          vx: (Math.random() - 0.5) * 26,
          vy: -14 - Math.random() * 24,
          size: 5 + Math.random() * 11,
          rot: Math.random() * Math.PI * 2,
          vRot: (Math.random() - 0.5) * 1.1,
          phase: Math.random() * Math.PI * 2,
          hueOffset: (i * 31) % 360,
          alpha: 0.22 + Math.random() * 0.26,
          shape: SHAPE_TYPES[i % SHAPE_TYPES.length]
        });
      }
    };

    const spawnGridBeam = () => {
      const w = width || window.innerWidth;
      const h = height || window.innerHeight;
      const horizontal = Math.random() > 0.45;
      const dir = Math.random() > 0.5 ? 1 : -1;
      const speed = 150 + Math.random() * 190;
      if (horizontal) {
        const maxRow = Math.max(2, Math.floor(h / GRID_SIZE));
        const row = Math.floor(Math.random() * maxRow);
        gridBeams.push({
          horizontal: true,
          x: dir > 0 ? -90 : w + 90,
          y: row * GRID_SIZE,
          dir,
          speed,
          len: 70 + Math.random() * 85,
          hue: (hue + Math.random() * 140) % 360
        });
      } else {
        const maxCol = Math.max(2, Math.floor(w / GRID_SIZE));
        const col = Math.floor(Math.random() * maxCol);
        gridBeams.push({
          horizontal: false,
          x: col * GRID_SIZE,
          y: dir > 0 ? -90 : h + 90,
          dir,
          speed,
          len: 70 + Math.random() * 85,
          hue: (hue + Math.random() * 140) % 360
        });
      }
      if (gridBeams.length > 14) gridBeams.shift();
    };

    const resize = () => {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = viewEl.clientWidth || window.innerWidth;
      height = viewEl.clientHeight || window.innerHeight;
      [bgCanvas, fgCanvas].forEach((cv) => {
        cv.width = Math.floor(width * dpr);
        cv.height = Math.floor(height * dpr);
      });
      bgCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
      fgCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const touchCell = (col, row, alpha, colorHue) => {
      const key = `${col},${row}`;
      const prev = cellGlows.get(key);
      cellGlows.set(key, {
        col,
        row,
        alpha: prev ? Math.max(prev.alpha, alpha) : alpha,
        hue: colorHue
      });
    };

    const spawnParticles = (x, y, count = 2, speedScale = 1, baseHue = hue) => {
      for (let i = 0; i < count; i++) {
        const ang = Math.random() * Math.PI * 2;
        const spd = (0.6 + Math.random() * 2.4) * speedScale;
        particles.push({
          x,
          y,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd - 0.35,
          size: 2.2 + Math.random() * 4.4,
          hue: (baseHue + i * 24 + Math.random() * 40) % 360,
          life: 0,
          maxLife: 0.55 + Math.random() * 0.45,
          isStar: Math.random() > 0.55
        });
      }
      if (particles.length > 140) {
        particles.splice(0, particles.length - 140);
      }
    };

    const spawnBurst = (x, y, count = 18) => {
      const h = hue;
      bursts.push({ x, y, r: 6, maxR: 86, life: 0, maxLife: 0.55, hue: h });
      spawnParticles(x, y, count, 1.9, h);
    };

    let lastSpawnDistX = pointer.x;
    let lastSpawnDistY = pointer.y;

    viewEl.addEventListener('pointermove', (e) => {
      pointer.x = e.clientX;
      pointer.y = e.clientY;
      pointer.active = true;

      const dx = pointer.x - lastSpawnDistX;
      const dy = pointer.y - lastSpawnDistY;
      const moved = Math.hypot(dx, dy);

      trail.push({ x: pointer.x, y: pointer.y, hue, life: 1 });
      if (trail.length > 22) trail.shift();

      if (moved > 8) {
        const count = Math.min(4, Math.ceil(moved / 16));
        spawnParticles(pointer.x, pointer.y, count, 0.9, hue);
        lastSpawnDistX = pointer.x;
        lastSpawnDistY = pointer.y;
      }

      const scrollY = viewEl.scrollTop || 0;
      const col = Math.floor(pointer.x / GRID_SIZE);
      const row = Math.floor((pointer.y + scrollY) / GRID_SIZE);
      touchCell(col, row, 0.72, hue);
      touchCell(col + 1, row, 0.28, (hue + 35) % 360);
      touchCell(col - 1, row, 0.28, (hue + 325) % 360);
      touchCell(col, row + 1, 0.28, (hue + 70) % 360);
      touchCell(col, row - 1, 0.28, (hue + 290) % 360);
    }, { passive: true });

    viewEl.addEventListener('pointerdown', (e) => {
      spawnBurst(e.clientX, e.clientY, 18);
    }, { passive: true });

    viewEl.addEventListener('pointerleave', () => {
      pointer.active = false;
    }, { passive: true });

    window.addEventListener('resize', resize, { passive: true });
    resize();
    initFloaters();
    for (let i = 0; i < 6; i++) spawnGridBeam();

    let lastTs = performance.now();
    let ambientAcc = 0;
    let beamAcc = 0;
    let orbitAcc = 0;

    const tick = (now) => {
      requestAnimationFrame(tick);
      if (document.hidden || viewEl.classList.contains('hidden')) {
        lastTs = now;
        return;
      }
      if (bgCanvas.width === 0 || bgCanvas.height === 0 || width !== viewEl.clientWidth) {
        resize();
      }

      const dt = Math.min((now - lastTs) / 1000, 0.05);
      lastTs = now;
      hue = (hue + dt * 68) % 360;

      // Gentle idle drift when pointer has not moved yet
      if (!pointer.active) {
        const t = now * 0.001;
        pointer.x = width * 0.52 + Math.cos(t * 0.7) * Math.min(220, width * 0.22);
        pointer.y = height * 0.42 + Math.sin(t * 0.9) * Math.min(130, height * 0.16);
      }
      smooth.x += (pointer.x - smooth.x) * Math.min(1, dt * 12);
      smooth.y += (pointer.y - smooth.y) * Math.min(1, dt * 12);

      // Autonomous dual light beacons orbiting across the architectural grid
      const tSec = now * 0.001;
      const beacon1X = width * (0.28 + 0.22 * Math.sin(tSec * 0.55));
      const beacon1Y = height * (0.34 + 0.24 * Math.cos(tSec * 0.43));
      const beacon2X = width * (0.72 + 0.20 * Math.cos(tSec * 0.48));
      const beacon2Y = height * (0.64 + 0.22 * Math.sin(tSec * 0.61));

      const scrollYNow = viewEl.scrollTop || 0;
      orbitAcc += dt;
      if (orbitAcc >= 0.09) {
        orbitAcc = 0;
        touchCell(Math.floor(beacon1X / GRID_SIZE), Math.floor((beacon1Y + scrollYNow) / GRID_SIZE), 0.36, (hue + 40) % 360);
        touchCell(Math.floor(beacon2X / GRID_SIZE), Math.floor((beacon2Y + scrollYNow) / GRID_SIZE), 0.34, (hue + 190) % 360);
      }

      beamAcc += dt;
      if (beamAcc >= 0.55) {
        beamAcc = 0;
        spawnGridBeam();
      }

      ambientAcc += dt;
      if (ambientAcc >= 0.085) {
        ambientAcc = 0;
        if (particles.length < 32) {
          spawnParticles(smooth.x + (Math.random() - 0.5) * 28, smooth.y + (Math.random() - 0.5) * 28, 1, 0.55, hue);
        }
        if (Math.random() > 0.45 && particles.length < 44) {
          spawnParticles(beacon1X, beacon1Y, 1, 0.45, (hue + 60) % 360);
        }
      }

      const isDark = viewEl.classList.contains('gs-dark');
      const scrollY = viewEl.scrollTop || 0;

      // 1. Background Grid Square Highlighter, Orbiting Aurora Beacons & Grid-Runner Beams
      bgCtx.clearRect(0, 0, width, height);

      [
        { x: smooth.x, y: smooth.y, r: 280, h1: hue, h2: (hue + 75) % 360, a1: isDark ? 0.22 : 0.16 },
        { x: beacon1X, y: beacon1Y, r: 220, h1: (hue + 90) % 360, h2: (hue + 165) % 360, a1: isDark ? 0.16 : 0.12 },
        { x: beacon2X, y: beacon2Y, r: 210, h1: (hue + 210) % 360, h2: (hue + 280) % 360, a1: isDark ? 0.15 : 0.11 }
      ].forEach((spot) => {
        const g = bgCtx.createRadialGradient(spot.x, spot.y, 10, spot.x, spot.y, spot.r);
        g.addColorStop(0, `hsla(${spot.h1}, 92%, ${isDark ? 62 : 58}%, ${spot.a1})`);
        g.addColorStop(0.45, `hsla(${spot.h2}, 90%, ${isDark ? 60 : 56}%, ${spot.a1 * 0.55})`);
        g.addColorStop(1, 'rgba(0, 0, 0, 0)');
        bgCtx.fillStyle = g;
        bgCtx.fillRect(spot.x - spot.r, spot.y - spot.r, spot.r * 2, spot.r * 2);
      });

      // Autonomous glowing geometric floaters drifting smoothly
      for (let i = 0; i < floaters.length; i++) {
        const f = floaters[i];
        f.x += (f.vx + Math.sin(tSec * 0.8 + f.phase) * 14) * dt;
        f.y += f.vy * dt;
        f.rot += f.vRot * dt;
        if (f.y < -30) {
          f.y = height + 30;
          f.x = Math.random() * width;
        }
        if (f.x < -30) f.x = width + 30;
        if (f.x > width + 30) f.x = -30;

        const fh = (hue + f.hueOffset) % 360;
        const pulse = 0.72 + 0.28 * Math.sin(tSec * 1.9 + f.phase);
        const fa = f.alpha * pulse * (isDark ? 1.15 : 0.9);
        bgCtx.save();
        bgCtx.translate(f.x, f.y);
        bgCtx.rotate(f.rot);
        bgCtx.strokeStyle = `hsla(${fh}, 90%, ${isDark ? 68 : 54}%, ${fa})`;
        bgCtx.fillStyle = `hsla(${fh}, 90%, ${isDark ? 66 : 56}%, ${fa * 0.36})`;
        bgCtx.lineWidth = 1.5;
        bgCtx.beginPath();
        if (f.shape === 'circle') {
          bgCtx.arc(0, 0, f.size * 0.52, 0, Math.PI * 2);
          bgCtx.fill();
        } else if (f.shape === 'ring') {
          bgCtx.arc(0, 0, f.size * 0.65, 0, Math.PI * 2);
          bgCtx.stroke();
        } else if (f.shape === 'diamond') {
          const s = f.size * 0.65;
          bgCtx.moveTo(0, -s);
          bgCtx.lineTo(s, 0);
          bgCtx.lineTo(0, s);
          bgCtx.lineTo(-s, 0);
          bgCtx.closePath();
          bgCtx.fill();
          bgCtx.stroke();
        } else {
          const s = f.size * 0.55;
          bgCtx.moveTo(-s, 0);
          bgCtx.lineTo(s, 0);
          bgCtx.moveTo(0, -s);
          bgCtx.lineTo(0, s);
          bgCtx.stroke();
        }
        bgCtx.restore();
      }

      // Autonomous glowing energy beams traveling along architectural grid lines
      for (let i = gridBeams.length - 1; i >= 0; i--) {
        const bm = gridBeams[i];
        if (bm.horizontal) {
          bm.x += bm.dir * bm.speed * dt;
          if ((bm.dir > 0 && bm.x - bm.len > width + 40) || (bm.dir < 0 && bm.x + bm.len < -40)) {
            gridBeams.splice(i, 1);
            continue;
          }
          const gy = bm.y - (scrollY % GRID_SIZE);
          const x0 = bm.x;
          const x1 = bm.x - bm.dir * bm.len;
          const grad = bgCtx.createLinearGradient(x0, gy, x1, gy);
          grad.addColorStop(0, `hsla(${bm.hue}, 96%, ${isDark ? 72 : 55}%, ${isDark ? 0.85 : 0.7})`);
          grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
          bgCtx.save();
          bgCtx.strokeStyle = grad;
          bgCtx.lineWidth = 2.2;
          bgCtx.beginPath();
          bgCtx.moveTo(x0, gy);
          bgCtx.lineTo(x1, gy);
          bgCtx.stroke();
          bgCtx.fillStyle = `hsla(${bm.hue}, 100%, ${isDark ? 78 : 60}%, 0.92)`;
          bgCtx.beginPath();
          bgCtx.arc(x0, gy, 2.8, 0, Math.PI * 2);
          bgCtx.fill();
          bgCtx.restore();
        } else {
          bm.y += bm.dir * bm.speed * dt;
          if ((bm.dir > 0 && bm.y - bm.len > height + 40) || (bm.dir < 0 && bm.y + bm.len < -40)) {
            gridBeams.splice(i, 1);
            continue;
          }
          const y0 = bm.y;
          const y1 = bm.y - bm.dir * bm.len;
          const grad = bgCtx.createLinearGradient(bm.x, y0, bm.x, y1);
          grad.addColorStop(0, `hsla(${bm.hue}, 96%, ${isDark ? 72 : 55}%, ${isDark ? 0.85 : 0.7})`);
          grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
          bgCtx.save();
          bgCtx.strokeStyle = grad;
          bgCtx.lineWidth = 2.2;
          bgCtx.beginPath();
          bgCtx.moveTo(bm.x, y0);
          bgCtx.lineTo(bm.x, y1);
          bgCtx.stroke();
          bgCtx.fillStyle = `hsla(${bm.hue}, 100%, ${isDark ? 78 : 60}%, 0.92)`;
          bgCtx.beginPath();
          bgCtx.arc(bm.x, y0, 2.8, 0, Math.PI * 2);
          bgCtx.fill();
          bgCtx.restore();
        }
      }

      for (const [key, cell] of cellGlows) {
        cell.alpha -= dt * 1.45;
        if (cell.alpha <= 0.01) {
          cellGlows.delete(key);
          continue;
        }
        const gx = cell.col * GRID_SIZE;
        const gy = cell.row * GRID_SIZE - scrollY;
        if (gy + GRID_SIZE < -20 || gy > height + 20) continue;
        bgCtx.fillStyle = `hsla(${cell.hue}, 92%, ${isDark ? 62 : 55}%, ${cell.alpha * (isDark ? 0.16 : 0.11)})`;
        bgCtx.fillRect(gx + 1, gy + 1, GRID_SIZE - 2, GRID_SIZE - 2);
        bgCtx.strokeStyle = `hsla(${cell.hue}, 95%, ${isDark ? 68 : 52}%, ${cell.alpha * (isDark ? 0.65 : 0.52)})`;
        bgCtx.lineWidth = 1.6;
        bgCtx.strokeRect(gx + 1, gy + 1, GRID_SIZE - 2, GRID_SIZE - 2);
      }

      // 2. Foreground Rainbow Ribbon, Bokeh Sparks & Click Ripples
      fgCtx.clearRect(0, 0, width, height);

      for (let i = trail.length - 1; i >= 0; i--) {
        trail[i].life -= dt * 2.8;
        if (trail[i].life <= 0) trail.splice(i, 1);
      }
      if (trail.length > 1) {
        fgCtx.save();
        fgCtx.lineCap = 'round';
        fgCtx.lineJoin = 'round';
        for (let i = 1; i < trail.length; i++) {
          const p0 = trail[i - 1];
          const p1 = trail[i];
          const a = Math.max(0, p1.life * 0.65);
          fgCtx.strokeStyle = `hsla(${p1.hue}, 95%, ${isDark ? 66 : 56}%, ${a})`;
          fgCtx.lineWidth = Math.max(1.2, p1.life * 5.2);
          fgCtx.beginPath();
          fgCtx.moveTo(p0.x, p0.y);
          fgCtx.lineTo(p1.x, p1.y);
          fgCtx.stroke();
        }
        fgCtx.restore();
      }

      for (let i = particles.length - 1; i >= 0; i--) {
        const pt = particles[i];
        pt.life += dt;
        if (pt.life >= pt.maxLife) {
          particles.splice(i, 1);
          continue;
        }
        pt.x += pt.vx * 60 * dt;
        pt.y += pt.vy * 60 * dt;
        pt.vx *= 0.96;
        pt.vy *= 0.96;
        const p = pt.life / pt.maxLife;
        const alpha = (1 - p) * (isDark ? 0.92 : 0.82);
        const rad = Math.max(0.4, pt.size * (1 - p * 0.65));

        fgCtx.save();
        fgCtx.fillStyle = `hsla(${pt.hue}, 96%, ${isDark ? 68 : 56}%, ${alpha})`;
        fgCtx.shadowColor = `hsla(${pt.hue}, 96%, 60%, ${alpha * 0.8})`;
        fgCtx.shadowBlur = 10;
        fgCtx.beginPath();
        if (pt.isStar) {
          fgCtx.translate(pt.x, pt.y);
          fgCtx.rotate(p * Math.PI);
          for (let k = 0; k < 4; k++) {
            fgCtx.lineTo(0, -rad * 1.4);
            fgCtx.lineTo(rad * 0.38, -rad * 0.38);
            fgCtx.rotate(Math.PI / 2);
          }
          fgCtx.closePath();
        } else {
          fgCtx.arc(pt.x, pt.y, rad, 0, Math.PI * 2);
        }
        fgCtx.fill();
        fgCtx.restore();
      }

      for (let i = bursts.length - 1; i >= 0; i--) {
        const b = bursts[i];
        b.life += dt;
        if (b.life >= b.maxLife) {
          bursts.splice(i, 1);
          continue;
        }
        const prog = b.life / b.maxLife;
        const r = b.r + (b.maxR - b.r) * (1 - Math.pow(1 - prog, 3));
        const a = (1 - prog) * 0.72;
        fgCtx.save();
        fgCtx.strokeStyle = `hsla(${(b.hue + prog * 110) % 360}, 95%, ${isDark ? 68 : 56}%, ${a})`;
        fgCtx.lineWidth = Math.max(1, 3 * (1 - prog));
        fgCtx.beginPath();
        fgCtx.arc(b.x, b.y, r, 0, Math.PI * 2);
        fgCtx.stroke();
        fgCtx.restore();
      }
    };

    requestAnimationFrame(tick);
    return { spawnBurst };
  }

  function initPopupInteractions() {
    const landingView = document.getElementById('landingView');
    const stagePopup = document.getElementById('gsStageLivePopup');
    const stagePopupText = document.getElementById('gsStagePopupText');

    const LIVE_EVENTS = [
      'Minh Anh & Quốc Vinh connected in Proximity',
      '4 cursors editing Grand Meeting Hall Whiteboard',
      'Hải Đăng started HD screen share in Room 5',
      'Tuấn Kiệt brewed fresh espresso at Café Bar',
      'Daily Tech Team Standup synced on Calendar'
    ];
    let evtIdx = 0;

    const triggerStagePopup = (text) => {
      if (!stagePopup || !stagePopupText) return;
      stagePopupText.textContent = text;
      stagePopup.classList.remove('is-pop');
      void stagePopup.offsetWidth;
      stagePopup.classList.add('is-pop');
    };

    if (stagePopup && stagePopupText) {
      setInterval(() => {
        if (document.hidden || !landingView || landingView.classList.contains('hidden')) return;
        evtIdx = (evtIdx + 1) % LIVE_EVENTS.length;
        triggerStagePopup(LIVE_EVENTS[evtIdx]);
      }, 4200);

      document.querySelectorAll('.gs-zone-chip').forEach((chip) => {
        chip.addEventListener('click', () => {
          triggerStagePopup(`Camera focused on ${chip.textContent.trim()}`);
        });
      });

      document.querySelectorAll('.gs-tab-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          const label = btn.querySelector('.gs-btn-label')?.textContent?.trim();
          if (label) triggerStagePopup(`Switched preview to ${label}`);
        });
      });
    }

    // Interactive Pop-up Modal on Fact Cards, Zone Tiles & Workflow Step Cards
    const modal = document.getElementById('gsPopupModal');
    const backdrop = document.getElementById('gsPopupBackdrop');
    const closeBtn = document.getElementById('gsPopupCloseBtn');
    const dismissBtn = document.getElementById('gsPopupDismissBtn');
    const enterBtn = document.getElementById('gsPopupEnterBtn');
    const modalTitle = document.getElementById('gsPopupModalTitle');
    const modalDesc = document.getElementById('gsPopupModalDesc');

    if (!modal || !modalTitle || !modalDesc) return;

    const openPopup = (title, desc) => {
      modalTitle.textContent = title || 'Interactive Highlight';
      modalDesc.textContent = desc || '';
      modal.classList.remove('hidden');
    };

    const closePopup = () => {
      modal.classList.add('hidden');
    };

    document.querySelectorAll('.gs-pop-interactive').forEach((el) => {
      if (!el.hasAttribute('role')) el.setAttribute('role', 'button');
      if (!el.hasAttribute('tabindex')) el.setAttribute('tabindex', '0');
      el.addEventListener('click', () => {
        openPopup(el.dataset.popupTitle, el.dataset.popupDesc);
      });
      el.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          openPopup(el.dataset.popupTitle, el.dataset.popupDesc);
        }
      });
    });

    [backdrop, closeBtn, dismissBtn].forEach((el) => {
      if (el) el.addEventListener('click', closePopup);
    });

    if (enterBtn) {
      enterBtn.addEventListener('click', () => {
        closePopup();
        goToCreateRoomFlow();
      });
    }

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !modal.classList.contains('hidden')) {
        closePopup();
      }
    });
  }

  function initCreateRoomView(crCursorFx) {
    const createView = document.getElementById('createRoomView');
    const form = document.getElementById('crRoomForm');
    if (!createView || !form) return;

    const PRESET_META = {
      boardroom: { label: 'Grand Meeting Hall', desc: 'Conference · Whiteboard & HD Screen Share' },
      coworking: { label: 'Co-working Hub', desc: 'Open Floor · Proximity Audio' },
      cafe: { label: 'Pantry & Cafe Lounge', desc: 'Social Lounge · Coffee & Demo' },
      zen: { label: 'Zen Koi Garden', desc: 'Relaxed Outdoor · 1-on-1 Sync' }
    };

    const state = {
      name: 'Q4 Architecture Sync',
      slug: 'q4-architecture-sync',
      createdSlug: null,
      slugManual: false,
      preset: 'boardroom',
      privacy: 'public',
      passcode: '',
      maxParticipants: 15,
      tools: { whiteboard: true, proximity: true, calendar: true }
    };

    const slugify = (raw) => String(raw || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/đ/gi, 'd')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48);

    const nameInput = document.getElementById('crRoomNameInput');
    const slugInput = document.getElementById('crRoomSlugInput');
    const copyBtn = document.getElementById('crCopyLinkBtn');
    const copyToast = document.getElementById('crCopyToast');
    const passcodeWrap = document.getElementById('crPasscodeWrap');
    const passcodeInput = document.getElementById('crPasscodeInput');
    const alertBox = document.getElementById('crFormAlert');
    const submitBtn = document.getElementById('crSubmitBtn');
    const presetHint = document.getElementById('crPresetStatusHint');

    // Preview elements
    const prevStage = document.getElementById('crPreviewStage');
    const prevPopup = document.getElementById('crPreviewPopup');
    const prevPopupText = document.getElementById('crPreviewPopupText');
    const prevSlugLabel = document.getElementById('crPrevSlugLabel');
    const prevPresetTag = document.getElementById('crPrevPresetTag');
    const prevTitle = document.getElementById('crPrevTitle');
    const prevPrivacy = document.getElementById('crPrevPrivacy');
    const prevCapacity = document.getElementById('crPrevCapacity');
    const prevInviteUrl = document.getElementById('crPrevInviteUrl');
    const miniProxRing = document.getElementById('crMiniProximityRing');
    const miniWbCard = document.getElementById('crMiniWbCard');
    const miniCalChip = document.getElementById('crMiniCalChip');
    const savedListEl = document.getElementById('crSavedRoomsList');
    const savedCountEl = document.getElementById('crSavedRoomsCount');

    const popPreviewToast = (msg) => {
      if (!prevPopup || !prevPopupText) return;
      prevPopupText.textContent = msg;
      prevPopup.classList.remove('is-pop');
      void prevPopup.offsetWidth;
      prevPopup.classList.add('is-pop');
    };

    const showAlert = (msg) => {
      if (!alertBox) return;
      if (!msg) {
        alertBox.classList.add('hidden');
        alertBox.textContent = '';
        return;
      }
      alertBox.textContent = msg;
      alertBox.classList.remove('hidden');
    };

    const syncPreview = () => {
      const safeName = state.name.trim() || 'Untitled Meeting Room';
      const safeSlug = state.slug.trim() || slugify(safeName) || 'meeting-room';
      const presetInfo = PRESET_META[state.preset] || PRESET_META.boardroom;

      if (prevTitle) prevTitle.textContent = safeName;
      if (prevSlugLabel) prevSlugLabel.textContent = `/${safeSlug}`;
      if (prevInviteUrl) prevInviteUrl.textContent = `/character?room=${safeSlug}`;
      if (prevPresetTag) prevPresetTag.textContent = presetInfo.label;
      if (presetHint) presetHint.textContent = `${presetInfo.label} selected`;

      if (prevStage) {
        prevStage.classList.remove('cr-theme-boardroom', 'cr-theme-coworking', 'cr-theme-cafe', 'cr-theme-zen');
        prevStage.classList.add(`cr-theme-${state.preset}`);
      }

      if (prevPrivacy) {
        const isLocked = state.privacy === 'locked';
        prevPrivacy.textContent = isLocked ? 'Locked / Passcode' : 'Public Space';
        prevPrivacy.classList.toggle('is-locked', isLocked);
      }

      if (prevCapacity) {
        prevCapacity.textContent = `Up to ${state.maxParticipants} members`;
      }

      if (miniWbCard) miniWbCard.classList.toggle('is-off', !state.tools.whiteboard);
      if (miniProxRing) miniProxRing.classList.toggle('is-off', !state.tools.proximity);
      if (miniCalChip) miniCalChip.classList.toggle('is-off', !state.tools.calendar);

      document.querySelectorAll('#crPrevToolsRow [data-prev-tool]').forEach((tag) => {
        const k = tag.dataset.prevTool;
        tag.classList.toggle('is-off', !state.tools[k]);
      });
    };

    const DEFAULT_ROOM_EN = {
      reception: { name: 'Reception Lobby', topic: 'Welcome plaza for new members' },
      central_lounge: { name: 'Central Lounge', topic: 'Social lounge & casual team chat' },
      open_workspace: { name: 'Co-working Hub', topic: 'Agile team collaboration workspace' },
      large_boardroom: { name: 'Grand Meeting Hall', topic: 'Executive meetings & project demos' },
      small_meeting: { name: 'Quiet Focus Room', topic: 'Focused 1-on-1 technical syncs' },
      library_room: { name: 'Quiet Library', topic: 'Deep work & technical reading' }
    };

    const loadSavedRooms = () => {
      if (!savedListEl) return;
      fetch('/api/rooms')
        .then((r) => r.json())
        .then((data) => {
          const rooms = Array.isArray(data?.rooms) ? data.rooms : [];
          const sorted = [...rooms].sort((a, b) => {
            const ta = Math.max(a.lastVisitedAt || 0, a.createdAt || 0);
            const tb = Math.max(b.lastVisitedAt || 0, b.createdAt || 0);
            if (tb !== ta) return tb - ta;
            return Boolean(b.custom) === Boolean(a.custom) ? 0 : (b.custom ? 1 : -1);
          });
          if (savedCountEl) {
            savedCountEl.textContent = `${sorted.length} ${sorted.length === 1 ? 'room' : 'rooms'}`;
          }
          savedListEl.innerHTML = '';
          if (!sorted.length) {
            const emptyEl = document.createElement('div');
            emptyEl.className = 'cr-saved-empty';
            emptyEl.textContent = 'No rooms created yet. Use the form on the left to create & share a room.';
            savedListEl.appendChild(emptyEl);
            return;
          }
          sorted.forEach((rm) => {
            const row = document.createElement('div');
            row.className = 'cr-saved-item';
            const enFallback = DEFAULT_ROOM_EN[rm.id];
            const displayName = rm.custom ? rm.name : ((enFallback && enFallback.name) || rm.name);
            const presetLabel = (PRESET_META[rm.preset] && PRESET_META[rm.preset].label) || (enFallback && enFallback.topic) || rm.topic || 'Campus Zone';
            const capText = rm.maxParticipants ? ` · Max ${rm.maxParticipants}` : '';
            const lockText = rm.hasPasscode || rm.privacy === 'locked' ? ' · Locked' : '';

            const info = document.createElement('div');
            info.className = 'cr-saved-item-info';
            const strong = document.createElement('strong');
            strong.textContent = displayName;
            if (rm.lastLeftAt) {
              const badge = document.createElement('span');
              badge.className = 'cr-saved-recent-pill';
              badge.textContent = 'Recently left';
              strong.appendChild(badge);
            }
            const span = document.createElement('span');
            span.textContent = `${presetLabel}${capText}${lockText}`;
            info.append(strong, span);

            const actions = document.createElement('div');
            actions.className = 'cr-saved-item-actions';

            const copyBtn = document.createElement('button');
            copyBtn.type = 'button';
            copyBtn.className = 'gs-btn gs-btn-ghost cr-saved-copy-btn';
            copyBtn.title = 'Copy room invite link';
            copyBtn.textContent = 'Copy';
            copyBtn.addEventListener('click', () => {
              const url = `${window.location.origin}/character?room=${encodeURIComponent(rm.slug || rm.id)}`;
              if (typeof window.copyTextSafe === 'function') {
                window.copyTextSafe(url);
              } else if (navigator.clipboard && navigator.clipboard.writeText) {
                navigator.clipboard.writeText(url).catch(() => {});
              }
              copyBtn.textContent = 'Copied!';
              setTimeout(() => { copyBtn.textContent = 'Copy'; }, 1500);
            });

            const joinBtn = document.createElement('button');
            joinBtn.type = 'button';
            joinBtn.className = 'gs-btn gs-btn-ghost cr-saved-join-btn';
            joinBtn.textContent = rm.lastLeftAt ? 'Rejoin ->' : 'Join ->';
            joinBtn.addEventListener('click', () => {
              const targetRoom = { ...rm, name: displayName, unlocked: false };
              if (typeof window.showRoomLoadingScreen === 'function') {
                window.showRoomLoadingScreen({
                  mode: rm.lastLeftAt ? 'rejoin' : 'enter',
                  roomName: displayName,
                  presetLabel: rm.preset || presetLabel,
                  durationMs: 850,
                  onMidpoint: () => goToWorkspaceFlow(targetRoom)
                });
              } else {
                goToWorkspaceFlow(targetRoom);
              }
            });

            actions.append(copyBtn, joinBtn);
            row.append(info, actions);
            savedListEl.appendChild(row);
          });
        })
        .catch(() => {});
    };

    const persistCurrentRoom = async () => {
      const name = state.name.trim();
      if (!name) {
        showAlert('Please enter a room name before creating or copying its link.');
        if (nameInput) nameInput.focus();
        return null;
      }
      if (state.privacy === 'locked' && !state.passcode.trim() && !state.createdSlug) {
        showAlert('Please enter a passcode for your locked room.');
        if (passcodeInput) passcodeInput.focus();
        return null;
      }

      showAlert('');
      const desiredSlug = state.slug.trim() || slugify(name);
      const payload = {
        name,
        slug: desiredSlug,
        existingSlug: state.createdSlug || undefined,
        preset: state.preset,
        privacy: state.privacy,
        passcode: state.passcode,
        tools: state.tools,
        maxParticipants: state.maxParticipants
      };

      const res = await fetch('/api/rooms', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (!res.ok || !data || data.status !== 'ok') {
        showAlert((data && data.message) || 'Failed to save room. Please try again.');
        return null;
      }

      state.createdSlug = data.room.slug;
      state.slug = data.room.slug;
      if (slugInput) slugInput.value = data.room.slug;
      const roomWithUnlock = {
        ...data.room,
        unlocked: true,
        roomAccessToken: data.roomAccessToken || ''
      };
      if (typeof window.setActiveWorkspaceRoom === 'function') {
        window.setActiveWorkspaceRoom(roomWithUnlock);
      } else {
        window.currentCreatedRoom = roomWithUnlock;
      }
      syncPreview();
      loadSavedRooms();
      return roomWithUnlock;
    };

    window.onCreateRoomViewOpened = () => {
      syncPreview();
      loadSavedRooms();
      popPreviewToast(`Ready to launch • ${(PRESET_META[state.preset] || PRESET_META.boardroom).label}`);
    };

    if (nameInput) {
      nameInput.addEventListener('input', () => {
        state.name = nameInput.value;
        if (!state.slugManual) {
          state.slug = slugify(state.name) || 'meeting-room';
          state.createdSlug = null;
          if (slugInput) slugInput.value = state.slug;
        }
        showAlert('');
        syncPreview();
      });
    }

    if (slugInput) {
      slugInput.addEventListener('input', () => {
        const cleaned = slugify(slugInput.value);
        state.slugManual = slugInput.value.trim().length > 0;
        if (state.createdSlug && cleaned !== state.createdSlug) {
          state.createdSlug = null;
        }
        state.slug = cleaned;
        syncPreview();
      });
    }

    if (copyBtn) {
      let toastTimer = null;
      copyBtn.addEventListener('click', async () => {
        try {
          const savedRoom = await persistCurrentRoom();
          if (!savedRoom) return;
          const inviteUrl = `${window.location.origin}/character?room=${encodeURIComponent(savedRoom.slug)}`;
          if (typeof window.copyTextSafe === 'function') {
            await window.copyTextSafe(inviteUrl);
          } else if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
            navigator.clipboard.writeText(inviteUrl).catch(() => {});
          }
          if (copyToast) {
            copyToast.classList.remove('hidden');
            clearTimeout(toastTimer);
            toastTimer = setTimeout(() => copyToast.classList.add('hidden'), 2600);
          }
          popPreviewToast(`Invite link copied! /character?room=${savedRoom.slug}`);
          if (crCursorFx && typeof crCursorFx.spawnBurst === 'function') {
            const r = copyBtn.getBoundingClientRect();
            crCursorFx.spawnBurst(r.left + r.width / 2, r.top + r.height / 2, 16);
          }
        } catch (_) {
          showAlert('Network error while saving room invite link.');
        }
      });
    }

    document.querySelectorAll('.cr-preset-card').forEach((card) => {
      card.addEventListener('click', () => {
        const preset = card.dataset.preset;
        if (!PRESET_META[preset]) return;
        state.preset = preset;
        document.querySelectorAll('.cr-preset-card').forEach((el) => {
          const active = el === card;
          el.classList.toggle('active', active);
          el.setAttribute('aria-checked', active ? 'true' : 'false');
        });
        syncPreview();
        popPreviewToast(`Template: ${PRESET_META[preset].label}`);
      });
    });

    document.querySelectorAll('.cr-seg-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mode = btn.dataset.privacy === 'locked' ? 'locked' : 'public';
        state.privacy = mode;
        document.querySelectorAll('.cr-seg-btn').forEach((el) => {
          const active = el === btn;
          el.classList.toggle('active', active);
          el.setAttribute('aria-checked', active ? 'true' : 'false');
        });
        const isLocked = mode === 'locked';
        if (passcodeWrap) {
          passcodeWrap.classList.toggle('collapsed', !isLocked);
          passcodeWrap.setAttribute('aria-hidden', isLocked ? 'false' : 'true');
        }
        showAlert('');
        syncPreview();
        popPreviewToast(isLocked ? 'Passcode lock enabled' : 'Open public access enabled');
      });
    });

    if (passcodeInput) {
      passcodeInput.addEventListener('input', () => {
        state.passcode = passcodeInput.value;
        showAlert('');
      });
    }

    document.querySelectorAll('.cr-tool-chip').forEach((chip) => {
      chip.addEventListener('click', () => {
        const tool = chip.dataset.tool;
        if (!(tool in state.tools)) return;
        state.tools[tool] = !state.tools[tool];
        chip.classList.toggle('active', state.tools[tool]);
        chip.setAttribute('aria-pressed', state.tools[tool] ? 'true' : 'false');
        syncPreview();
        popPreviewToast(`${chip.textContent.trim()} ${state.tools[tool] ? 'enabled' : 'disabled'}`);
      });
    });

    document.querySelectorAll('.cr-cap-pill').forEach((pill) => {
      pill.addEventListener('click', () => {
        const cap = Number(pill.dataset.cap) || 15;
        state.maxParticipants = cap;
        document.querySelectorAll('.cr-cap-pill').forEach((el) => {
          const active = el === pill;
          el.classList.toggle('active', active);
          el.setAttribute('aria-checked', active ? 'true' : 'false');
        });
        syncPreview();
        popPreviewToast(`Capacity set to ${cap} members`);
      });
    });

    const backButtons = [
      document.getElementById('crBackHomeBtn'),
      document.getElementById('crNavBackBtn'),
      document.getElementById('crBrandBackLink')
    ].filter(Boolean);
    backButtons.forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        if (typeof window.switchView === 'function') {
          window.switchView('landing');
        }
      });
    });

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const submitLabel = submitBtn?.querySelector('.gs-btn-label');
      const prevLbl = submitLabel ? submitLabel.textContent : '';
      if (submitBtn) submitBtn.disabled = true;
      if (submitLabel) submitLabel.textContent = 'Creating Room...';

      try {
        const savedRoom = await persistCurrentRoom();
        if (!savedRoom) return;
        popPreviewToast(`Room "${savedRoom.name}" launched!`);
        if (typeof window.showRoomLoadingScreen === 'function') {
          await window.showRoomLoadingScreen({
            mode: 'create',
            roomName: savedRoom.name,
            presetLabel: savedRoom.preset || state.preset,
            durationMs: 1000,
            onMidpoint: () => goToWorkspaceFlow(savedRoom)
          });
        } else {
          goToWorkspaceFlow(savedRoom);
        }
      } catch (_) {
        showAlert('Network error while saving room. Please check your connection.');
      } finally {
        if (submitBtn) submitBtn.disabled = false;
        if (submitLabel && prevLbl) submitLabel.textContent = prevLbl;
      }
    });

    syncPreview();
    loadSavedRooms();
  }

  function applyInviteParamIfPresent() {
    try {
      const currentView = typeof window.resolveViewFromLocation === 'function'
        ? window.resolveViewFromLocation()
        : 'landing';
      if (currentView !== 'landing') return;
      const slug = new URLSearchParams(window.location.search).get('room');
      if (!slug || !slug.trim()) return;
      const cleanSlug = slug.trim();
      fetch(`/api/rooms/${encodeURIComponent(cleanSlug)}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (data && data.room) {
            goToWorkspaceFlow({ ...data.room, unlocked: false });
          } else {
            goToWorkspaceFlow({ slug: cleanSlug, name: cleanSlug, preset: 'reception', unlocked: true });
          }
        })
        .catch(() => goToWorkspaceFlow({ slug: cleanSlug, name: cleanSlug, preset: 'reception', unlocked: true }));
    } catch (_) {}
  }

  function initSignUpView(suCursorFx) {
    const signUpView = document.getElementById('signUpView');
    const form = document.getElementById('suRegisterForm');
    if (!signUpView || !form) return;

    const usernameInput = document.getElementById('suUsernameInput');
    const passwordInput = document.getElementById('suPasswordInput');
    const alertBox = document.getElementById('suFormAlert');
    const submitBtn = document.getElementById('suSubmitBtn');
    const googleBtn = document.getElementById('suGoogleBtn');

    const showAlert = (msg) => {
      if (!alertBox) return;
      if (!msg) {
        alertBox.classList.add('hidden');
        alertBox.textContent = '';
        return;
      }
      alertBox.textContent = msg;
      alertBox.classList.remove('hidden');
    };

    [
      document.getElementById('suNavBackBtn'),
      document.getElementById('suBrandBackLink')
    ].filter(Boolean).forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        if (typeof window.switchView === 'function') {
          window.switchView('landing');
        }
      });
    });

    if (googleBtn) {
      googleBtn.addEventListener('click', () => {
        window.__gsPendingEnterAfterAuth = true;
        if (typeof window.startGoogleLogin === 'function') {
          window.startGoogleLogin();
        } else {
          const fallbackBtn = document.getElementById('btnLoginGoogle');
          if (fallbackBtn) fallbackBtn.click();
        }
      });
    }

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const username = usernameInput ? usernameInput.value.trim() : '';
      const password = passwordInput ? passwordInput.value : '';

      if (username.length < 3) {
        showAlert('Please enter an account or username (at least 3 characters).');
        if (usernameInput) usernameInput.focus();
        return;
      }
      if (password.length < 6) {
        showAlert('Please enter a password (at least 6 characters).');
        if (passwordInput) passwordInput.focus();
        return;
      }

      showAlert('');
      const lbl = submitBtn?.querySelector('.gs-btn-label');
      const prevTxt = lbl ? lbl.textContent : '';
      if (submitBtn) submitBtn.disabled = true;
      if (lbl) lbl.textContent = 'Creating account...';

      try {
        const res = await fetch('/api/auth/register', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username, password })
        });
        const data = await res.json();
        if (!res.ok || !data || !data.authenticated) {
          showAlert((data && data.error) || 'Could not register account. Please try again.');
          return;
        }
        if (suCursorFx && typeof suCursorFx.spawnBurst === 'function' && submitBtn) {
          const r = submitBtn.getBoundingClientRect();
          suCursorFx.spawnBurst(r.left + r.width / 2, r.top + r.height / 2, 24);
        }
        if (typeof window.applyAuthUser === 'function') {
          window.applyAuthUser(data.user);
        } else {
          window.currentAuthUser = data.user;
          syncLandingAuthState(data.user);
        }
        goToCreateRoomFlow();
      } catch (_) {
        showAlert('Network error during registration. Please try again.');
      } finally {
        if (submitBtn) submitBtn.disabled = false;
        if (lbl && prevTxt) lbl.textContent = prevTxt;
      }
    });
  }

  document.addEventListener('DOMContentLoaded', () => {
    const canvas = document.getElementById('landingMapCanvas');
    const zoneLabelEl = document.getElementById('gsMapZoneLabel');
    const officeSim = canvas ? new LandingOfficeSim(canvas, zoneLabelEl) : null;
    window.landingOfficeSim = officeSim;
    if (officeSim) officeSim.start();

    const landingEl = document.getElementById('landingView');
    const createRoomEl = document.getElementById('createRoomView');
    const signUpEl = document.getElementById('signUpView');
    const prejoinEl = document.getElementById('prejoinView');
    const landingCursorFx = initCursorEffects(
      landingEl,
      document.getElementById('gsCursorFxCanvas'),
      document.getElementById('gsCursorSparksCanvas')
    );
    const crCursorFx = initCursorEffects(
      createRoomEl,
      document.getElementById('crCursorFxCanvas'),
      document.getElementById('crCursorSparksCanvas')
    );
    const suCursorFx = initCursorEffects(
      signUpEl,
      document.getElementById('suCursorFxCanvas'),
      document.getElementById('suCursorSparksCanvas')
    );
    const pjCursorFx = initCursorEffects(
      prejoinEl,
      document.getElementById('pjCursorFxCanvas'),
      document.getElementById('pjCursorSparksCanvas')
    );
    initLandingThemeToggle({
      landingView: landingCursorFx ? landingCursorFx.spawnBurst : null,
      createRoomView: crCursorFx ? crCursorFx.spawnBurst : null,
      signUpView: suCursorFx ? suCursorFx.spawnBurst : null,
      prejoinView: pjCursorFx ? pjCursorFx.spawnBurst : null
    });
    initInteractiveMotion();
    initTextWaveEffects();
    initPopupInteractions();
    initCreateRoomView(crCursorFx);
    initSignUpView(suCursorFx);

    initLandingShowcaseTabs(officeSim);
    initCapabilitiesMatrix();
    initSimulatedChatFeed();
    initScrollAndNav();
    wireActions();
    ensureAllVideosPlaying();
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) ensureAllVideosPlaying();
    });
    window.addEventListener('pointerdown', ensureAllVideosPlaying, { once: true, passive: true });
    syncLandingAuthState(window.currentAuthUser || null);
    applyInviteParamIfPresent();

    window.onLandingAuthChanged = (user) => {
      syncLandingAuthState(user);
      if (user && window.__gsPendingEnterAfterAuth) {
        window.__gsPendingEnterAfterAuth = false;
        const landing = document.getElementById('landingView');
        const suView = document.getElementById('signUpView');
        const fromLanding = landing && !landing.classList.contains('hidden');
        const fromSignUp = suView && !suView.classList.contains('hidden');
        if (fromLanding || fromSignUp) {
          setTimeout(() => goToCreateRoomFlow(), 300);
        }
      }
    };
  });
})();

/**
 * AmbientEffectsSystem
 * Viewport-culled 2D animated environment effects synchronized with baked map anchors
 * (`window.AMBIENT_PROPS`), plus Day / Sunset / Night dynamic lighting.
 */
class AmbientEffectsSystem {
  constructor(props) {
    this.props = props || window.AMBIENT_PROPS || {
      trees: [], flowerbeds: [], fountains: [], pools: [], zenPonds: [],
      lampposts: [], stoneLanterns: [], indoorLamps: [], fireplaces: [],
      aquariums: [], coffee: [], screens: []
    };
    this.time = 0;
    this.timeOfDay = 'day'; // 'day' | 'sunset' | 'night'
    this.lightCanvas = document.createElement('canvas');
    this.lightCtx = this.lightCanvas.getContext('2d');

    this._initParticles();
  }

  setTimeOfDay(mode) {
    if (mode === 'day' || mode === 'sunset' || mode === 'night') {
      this.timeOfDay = mode;
    }
    return this.timeOfDay;
  }

  cycleTimeOfDay() {
    const order = ['day', 'sunset', 'night'];
    const next = order[(order.indexOf(this.timeOfDay) + 1) % order.length];
    this.timeOfDay = next;
    return next;
  }

  _initParticles() {
    // 1. Koi fish inside Zen Garden Pond
    this.koiFish = [];
    (this.props.zenPonds || []).forEach((pond) => {
      const palette = [
        { body: '#ea580c', spot: '#ffffff' },
        { body: '#f59e0b', spot: '#fef3c7' },
        { body: '#ffffff', spot: '#dc2626' },
        { body: '#c2410c', spot: '#0f172a' }
      ];
      for (let i = 0; i < 4; i++) {
        this.koiFish.push({
          pond,
          cx: pond.x + pond.w * (0.28 + i * 0.14),
          cy: pond.y + pond.h * (0.45 + (i % 2) * 0.2),
          rx: pond.w * (0.18 + (i % 2) * 0.08),
          ry: pond.h * (0.18 + ((i + 1) % 2) * 0.07),
          speed: 0.36 + i * 0.09,
          phase: i * 1.7,
          size: 8 + (i % 2) * 2,
          color: palette[i % palette.length]
        });
      }
    });

    // 2. Falling Sakura petals & Tree leaves (pool bound to existing trees)
    this.treeParticles = [];
    const trees = this.props.trees || [];
    trees.forEach((t, idx) => {
      const count = t.kind === 'sakura' ? 4 : 2;
      for (let i = 0; i < count; i++) {
        this.treeParticles.push(this._makeTreeParticle(t, idx * 7 + i, true));
      }
    });

    // 3. Butterflies fluttering around flowerbeds
    this.butterflies = [];
    const bfColors = ['#fb923c', '#38bdf8', '#fde047', '#f472b6'];
    const flowerbeds = this.props.flowerbeds || [];
    flowerbeds.forEach((fb, idx) => {
      if (idx % 2 !== 0) return; // Balanced ~20 butterflies campus-wide
      this.butterflies.push({
        homeX: fb.x + fb.w * 0.5,
        homeY: fb.y + fb.h * 0.45,
        angle: idx * 1.1,
        speed: 1.1 + (idx % 4) * 0.25,
        radiusX: 16 + (idx % 3) * 8,
        radiusY: 10 + (idx % 2) * 6,
        flapSpeed: 10 + (idx % 3) * 2,
        color: bfColors[idx % bfColors.length]
      });
    });

    // 4. Fountain & pool droplet / ripple seeds
    this.fountainSplashSeeds = [0, 0.25, 0.5, 0.75, 0.12, 0.38, 0.62, 0.88];

    // 5. Aquarium bubbles & tetras
    this.aquariumFish = [];
    this.aquariumBubbles = [];
    (this.props.aquariums || []).forEach((aq) => {
      const fishColors = ['#38bdf8', '#fb7185', '#facc15', '#34d399'];
      for (let i = 0; i < 4; i++) {
        this.aquariumFish.push({
          aq,
          phase: i * 1.5,
          speed: 0.9 + i * 0.22,
          yFrac: 0.36 + i * 0.11,
          color: fishColors[i % fishColors.length]
        });
      }
      for (let b = 0; b < 7; b++) {
        this.aquariumBubbles.push({
          aq,
          xFrac: 0.2 + ((b * 0.11) % 0.62),
          phase: b * 0.43,
          speed: 0.45 + (b % 3) * 0.15
        });
      }
    });

    // 6. Outdoor Fireflies around lampposts & stone lanterns (visible mainly in sunset/night)
    this.fireflies = [];
    const lightAnchors = [...(this.props.lampposts || []), ...(this.props.stoneLanterns || [])];
    lightAnchors.forEach((lp, idx) => {
      const n = lp.name === 'japanese_stone_lantern' ? 3 : (idx % 2 === 0 ? 2 : 1);
      for (let i = 0; i < n; i++) {
        this.fireflies.push({
          ax: lp.x + lp.w * 0.55,
          ay: lp.y + lp.h * 0.35,
          phase: idx * 0.9 + i * 2.1,
          rx: 14 + (i % 3) * 8,
          ry: 10 + ((idx + i) % 2) * 7,
          speed: 1.2 + (i % 3) * 0.35
        });
      }
    });

    // 7. Periodic overhead bird flock across campus
    this.birdFlock = {
      x: -180,
      y: 650,
      vx: 118,
      vy: 36,
      cooldown: 4.0,
      active: true
    };
  }

  _makeTreeParticle(tree, seed, randomProgress = false) {
    const isSakura = tree.kind === 'sakura';
    const colors = isSakura
      ? ['#fda4af', '#fbcfe8', '#f472b6']
      : ['#4ade80', '#22c55e', '#86efac'];
    const p = randomProgress ? ((seed * 0.173) % 1) : 0;
    const spanY = tree.h * 0.9 + 52;
    return {
      tree,
      isSakura,
      startX: tree.x + tree.w * (0.15 + ((seed * 0.29) % 0.7)),
      startY: tree.y + tree.h * (0.18 + ((seed * 0.19) % 0.35)),
      x: 0,
      y: 0,
      progress: p,
      life: 3.4 + (seed % 4) * 0.6,
      driftX: 18 + (seed % 5) * 6,
      spanY,
      swayAmp: 6 + (seed % 3) * 4,
      swayFreq: 2.2 + (seed % 3) * 0.7,
      phase: seed * 1.3,
      color: colors[seed % colors.length]
    };
  }

  _inView(x, y, w, h, view, pad = 90) {
    return (
      x + w >= view.left - pad &&
      x <= view.right + pad &&
      y + h >= view.top - pad &&
      y <= view.bottom + pad
    );
  }

  update(dt) {
    const safeDt = Math.min(dt || 0.016, 0.05);
    this.time += safeDt;

    // Update falling tree petals/leaves
    for (let i = 0; i < this.treeParticles.length; i++) {
      const pt = this.treeParticles[i];
      pt.progress += safeDt / pt.life;
      if (pt.progress >= 1) {
        pt.progress -= 1;
        pt.phase += 0.7;
      }
      const p = pt.progress;
      pt.x = pt.startX + p * pt.driftX + Math.sin(this.time * pt.swayFreq + pt.phase) * pt.swayAmp;
      pt.y = pt.startY + p * pt.spanY;
    }

    // Update bird flock crossing map periodically
    const bf = this.birdFlock;
    if (bf.active) {
      bf.x += bf.vx * safeDt;
      bf.y += bf.vy * safeDt;
      if (bf.x > 4050) {
        bf.active = false;
        bf.cooldown = 11.0;
      }
    } else {
      bf.cooldown -= safeDt;
      if (bf.cooldown <= 0) {
        bf.active = true;
        bf.x = -160;
        bf.y = 320 + ((Math.sin(this.time) + 1) * 0.5) * 1400;
      }
    }
  }

  /**
   * Ground/water surface & interior fixture animations rendered beneath walking characters.
   */
  renderGroundLayer(ctx, view) {
    const t = this.time;
    ctx.save();

    this._renderZenPonds(ctx, view, t);
    this._renderPools(ctx, view, t);
    this._renderFountains(ctx, view, t);
    this._renderFireplaces(ctx, view, t);
    this._renderAquariums(ctx, view, t);
    this._renderScreens(ctx, view, t);

    ctx.restore();
  }

  /**
   * Floating particles & atmospheric canopy details rendered above characters.
   */
  renderForegroundLayer(ctx, view) {
    const t = this.time;
    ctx.save();

    this._renderCoffeeSteam(ctx, view, t);
    this._renderTreePetalsAndLeaves(ctx, view, t);
    this._renderButterfliesAndPollen(ctx, view, t);
    this._renderBirdFlock(ctx, view, t);
    this._renderFirefliesAndDayGlow(ctx, view, t);

    ctx.restore();
  }

  _renderZenPonds(ctx, view, t) {
    (this.props.zenPonds || []).forEach((pond) => {
      if (!this._inView(pond.x, pond.y, pond.w, pond.h, view, 60)) return;
      ctx.save();
      ctx.beginPath();
      // Keep north arched wooden bridge crisp while animating lower Koi basin
      ctx.roundRect(pond.x + 8, pond.y + 54, pond.w - 16, pond.h - 62, 18);
      ctx.clip();

      // Gentle caustic water glaze covering static koi silhouettes while keeping deep basin tone
      const grad = ctx.createLinearGradient(pond.x, pond.y, pond.x + pond.w, pond.y + pond.h);
      grad.addColorStop(0, 'rgba(15, 118, 110, 0.42)');
      grad.addColorStop(0.5, 'rgba(2, 132, 199, 0.34)');
      grad.addColorStop(1, 'rgba(3, 105, 161, 0.42)');
      ctx.fillStyle = grad;
      ctx.fillRect(pond.x, pond.y, pond.w, pond.h);

      // Moving water shimmer ribbons
      ctx.strokeStyle = 'rgba(186, 230, 253, 0.26)';
      ctx.lineWidth = 1.6;
      for (let i = 0; i < 5; i++) {
        const wy = pond.y + 30 + i * (pond.h * 0.16);
        const shift = Math.sin(t * 1.4 + i * 1.3) * 14;
        ctx.beginPath();
        ctx.moveTo(pond.x + 22 + shift, wy);
        ctx.quadraticCurveTo(pond.x + pond.w * 0.5 + shift, wy + Math.cos(t * 1.8 + i) * 5, pond.x + pond.w - 28 + shift, wy);
        ctx.stroke();
      }

      // Swimming Koi fish
      for (let i = 0; i < this.koiFish.length; i++) {
        const k = this.koiFish[i];
        if (k.pond !== pond) continue;
        const ang = t * k.speed + k.phase;
        const fx = pond.x + pond.w * 0.5 + Math.cos(ang) * (pond.w * 0.28);
        const fy = pond.y + pond.h * 0.58 + Math.sin(ang * 1.3) * (pond.h * 0.22);
        const dx = -Math.sin(ang) * (pond.w * 0.28) * k.speed;
        const dy = Math.cos(ang * 1.3) * (pond.h * 0.22) * k.speed * 1.3;
        const heading = Math.atan2(dy, dx);
        const wag = Math.sin(t * 7.5 + k.phase) * 0.32;

        // Water ripple behind koi
        const ripProg = ((t * 0.55 + i * 0.25) % 1);
        ctx.strokeStyle = `rgba(224, 242, 254, ${(1 - ripProg) * 0.45})`;
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.arc(fx, fy, 6 + ripProg * 14, 0, Math.PI * 2);
        ctx.stroke();

        // Koi body + wagging tail
        ctx.save();
        ctx.translate(fx, fy);
        ctx.rotate(heading);
        ctx.fillStyle = k.color.body;
        ctx.beginPath();
        ctx.ellipse(0, 0, k.size, k.size * 0.44, 0, 0, Math.PI * 2);
        ctx.fill();
        // Pattern spot
        ctx.fillStyle = k.color.spot;
        ctx.beginPath();
        ctx.ellipse(-k.size * 0.15, 0, k.size * 0.45, k.size * 0.26, 0, 0, Math.PI * 2);
        ctx.fill();
        // Tail fin
        ctx.rotate(wag);
        ctx.fillStyle = k.color.body;
        ctx.beginPath();
        ctx.moveTo(-k.size * 0.85, 0);
        ctx.lineTo(-k.size * 1.45, -k.size * 0.42);
        ctx.lineTo(-k.size * 1.45, k.size * 0.42);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
      ctx.restore();
    });
  }

  _renderPools(ctx, view, t) {
    (this.props.pools || []).forEach((pool) => {
      if (!this._inView(pool.x, pool.y, pool.w, pool.h, view, 40)) return;
      const cx = pool.x + pool.w * 0.5;
      const cy = pool.y + pool.h * 0.52;
      ctx.save();
      // Gently expanding concentric water ripples
      for (let i = 0; i < 3; i++) {
        const p = (t * 0.38 + i * 0.33) % 1;
        ctx.strokeStyle = `rgba(224, 242, 254, ${(1 - p) * 0.5})`;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.ellipse(cx + (i - 1) * 14, cy + (i % 2) * 8, 8 + p * 34, 5 + p * 20, -0.25, 0, Math.PI * 2);
        ctx.stroke();
      }
      // Twinkling sunlight caustic sparkles across water surface
      for (let s = 0; s < 6; s++) {
        const twinkle = Math.max(0, Math.sin(t * 3.4 + s * 1.9));
        if (twinkle <= 0.15) continue;
        const sx = pool.x + pool.w * (0.28 + ((s * 0.19) % 0.46));
        const sy = pool.y + pool.h * (0.26 + ((s * 0.27) % 0.48));
        ctx.fillStyle = `rgba(255, 255, 255, ${twinkle * 0.78})`;
        ctx.fillRect(sx - 2, sy - 0.5, 4, 1);
        ctx.fillRect(sx - 0.5, sy - 2, 1, 4);
      }
      ctx.restore();
    });
  }

  _renderFountains(ctx, view, t) {
    (this.props.fountains || []).forEach((f, idx) => {
      if (!this._inView(f.x, f.y, f.w, f.h, view, 50)) return;
      const cx = f.x + f.w * 0.5;
      const basinY = f.y + f.h * 0.62;
      const nozzleY = f.y + f.h * (f.w > 110 ? 0.24 : 0.30);
      const rxBase = f.w * 0.34;
      const ryBase = f.h * 0.19;

      ctx.save();
      // Expanding basin ripple rings
      for (let r = 0; r < 3; r++) {
        const prog = (t * 0.55 + r * 0.33 + idx * 0.17) % 1;
        ctx.strokeStyle = `rgba(224, 247, 255, ${(1 - prog) * 0.68})`;
        ctx.lineWidth = Math.max(0.8, 2.0 * (1 - prog));
        ctx.beginPath();
        ctx.ellipse(cx, basinY, rxBase * (0.25 + prog * 0.75), ryBase * (0.25 + prog * 0.75), 0, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Curved water arcs spraying from nozzle down into basin
      const jetCount = f.w > 100 ? 6 : 4;
      for (let j = 0; j < jetCount; j++) {
        const dirAng = (j / jetCount) * Math.PI * 2 + 0.35;
        const spreadX = Math.cos(dirAng) * (f.w * 0.24);
        const spreadY = Math.sin(dirAng) * (f.h * 0.11);
        const endX = cx + spreadX;
        const endY = basinY + spreadY;

        // Thin shimmering stream arc
        ctx.strokeStyle = 'rgba(186, 230, 253, 0.55)';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(cx, nozzleY);
        ctx.quadraticCurveTo((cx + endX) * 0.5, nozzleY - 14 - Math.sin(t * 5 + j) * 2.5, endX, endY);
        ctx.stroke();

        // Falling droplets along parabolic path
        for (let d = 0; d < 2; d++) {
          const dp = (t * 1.35 + d * 0.5 + j * 0.19) % 1;
          const omt = 1 - dp;
          const ctrlX = (cx + endX) * 0.5;
          const ctrlY = nozzleY - 14;
          const px = omt * omt * cx + 2 * omt * dp * ctrlX + dp * dp * endX;
          const py = omt * omt * nozzleY + 2 * omt * dp * ctrlY + dp * dp * endY;
          ctx.fillStyle = `rgba(255, 255, 255, ${0.88 - dp * 0.25})`;
          ctx.fillRect(Math.round(px) - 1, Math.round(py) - 1, 2.5, 2.5);
        }
      }

      // Crown mist pulsing right above top nozzle
      const crownPulse = (Math.sin(t * 6.5 + idx) + 1) * 0.5;
      ctx.fillStyle = `rgba(224, 242, 254, ${0.45 + crownPulse * 0.35})`;
      ctx.beginPath();
      ctx.arc(cx, nozzleY - 2 - crownPulse * 3, 3.5 + crownPulse * 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    });
  }

  _renderFireplaces(ctx, view, t) {
    (this.props.fireplaces || []).forEach((fp) => {
      if (!this._inView(fp.x, fp.y, fp.w, fp.h, view, 80)) return;
      const cx = fp.x + fp.w * 0.5;
      const fireY = fp.y + fp.h * 0.72;
      const flicker = 0.88 + Math.sin(t * 13) * 0.08 + Math.cos(t * 21) * 0.05;

      ctx.save();
      // Warm dancing glow on the surrounding carpet
      const glow = ctx.createRadialGradient(cx, fireY + 8, 4, cx, fireY + 10, 74 * flicker);
      glow.addColorStop(0, 'rgba(251, 146, 60, 0.36)');
      glow.addColorStop(0.5, 'rgba(249, 115, 22, 0.14)');
      glow.addColorStop(1, 'rgba(249, 115, 22, 0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(cx, fireY + 8, 74 * flicker, 0, Math.PI * 2);
      ctx.fill();

      // Animated pixel flames inside hearth
      for (let i = -1; i <= 1; i++) {
        const fx = cx + i * 7;
        const h = (11 + Math.sin(t * 15 + i * 2.1) * 3.5) * flicker;
        ctx.fillStyle = '#ea580c';
        ctx.fillRect(fx - 3.5, fireY - h, 7, h);
        ctx.fillStyle = '#fb923c';
        ctx.fillRect(fx - 2.5, fireY - h * 0.82, 5, h * 0.82);
        ctx.fillStyle = '#fde047';
        ctx.fillRect(fx - 1.5, fireY - h * 0.52, 3, h * 0.52);
      }

      // Tiny ascending embers
      for (let e = 0; e < 4; e++) {
        const ep = (t * 0.9 + e * 0.25) % 1;
        const ex = cx + Math.sin(t * 5 + e * 2.2) * 8;
        const ey = fireY - 8 - ep * 20;
        ctx.fillStyle = `rgba(253, 224, 71, ${(1 - ep) * 0.9})`;
        ctx.fillRect(Math.round(ex), Math.round(ey), 2, 2);
      }
      ctx.restore();
    });
  }

  _renderAquariums(ctx, view, t) {
    (this.props.aquariums || []).forEach((aq) => {
      if (!this._inView(aq.x, aq.y, aq.w, aq.h, view, 50)) return;
      const innerX = aq.x + aq.w * 0.12;
      const innerY = aq.y + aq.h * 0.22;
      const innerW = aq.w * 0.76;
      const innerH = aq.h * 0.44;

      ctx.save();
      // Soft aqua shimmer
      ctx.fillStyle = `rgba(56, 189, 248, ${0.08 + Math.sin(t * 2.5) * 0.04})`;
      ctx.fillRect(innerX, innerY, innerW, innerH);

      // Animated tetra fish swimming horizontally inside tank
      for (let i = 0; i < this.aquariumFish.length; i++) {
        const f = this.aquariumFish[i];
        if (f.aq !== aq) continue;
        const wave = Math.sin(t * f.speed + f.phase);
        const fx = innerX + 8 + ((wave + 1) * 0.5) * (innerW - 16);
        const fy = innerY + innerH * f.yFrac + Math.sin(t * 3 + f.phase) * 2;
        const dirRight = Math.cos(t * f.speed + f.phase) >= 0;

        ctx.fillStyle = f.color;
        ctx.fillRect(Math.round(fx - 2.5), Math.round(fy - 1), 5, 2.5);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(Math.round(dirRight ? fx - 4.5 : fx + 2.5), Math.round(fy - 1.5), 2, 3);
      }

      // Rising air bubbles
      for (let i = 0; i < this.aquariumBubbles.length; i++) {
        const b = this.aquariumBubbles[i];
        if (b.aq !== aq) continue;
        const p = (t * b.speed + b.phase) % 1;
        const bx = innerX + innerW * b.xFrac + Math.sin(t * 4 + i) * 1.8;
        const by = innerY + innerH - p * innerH;
        ctx.strokeStyle = `rgba(224, 242, 254, ${0.75 * (1 - p * 0.4)})`;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(bx, by, 1.6, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    });
  }

  _renderScreens(ctx, view, t) {
    (this.props.screens || []).forEach((scr, idx) => {
      if (!this._inView(scr.x, scr.y, scr.w, scr.h, view, 50)) return;
      const sx = scr.x + scr.w * 0.14;
      const sy = scr.y + scr.h * 0.18;
      const sw = scr.w * 0.72;
      const sh = scr.h * 0.52;

      ctx.save();
      // Subtle screen glow + animated live telemetry bars / wave line
      const pulse = (Math.sin(t * 2.8 + idx) + 1) * 0.5;
      ctx.fillStyle = `rgba(56, 189, 248, ${0.12 + pulse * 0.08})`;
      ctx.fillRect(sx, sy, sw, sh);

      // Animated equalizer / dashboard chart bars
      const bars = Math.max(4, Math.min(7, Math.floor(sw / 7)));
      const barW = Math.max(2, (sw - 4) / bars - 1.5);
      for (let b = 0; b < bars; b++) {
        const val = 0.25 + ((Math.sin(t * 3.8 + idx + b * 1.1) + 1) * 0.35);
        const bh = Math.max(2, sh * val * 0.75);
        ctx.fillStyle = b % 2 === 0 ? 'rgba(56, 189, 248, 0.72)' : 'rgba(52, 211, 153, 0.72)';
        ctx.fillRect(sx + 2 + b * (barW + 1.5), sy + sh - bh - 1, barW, bh);
      }

      // Live blinking status dot on corner of bezel
      if (Math.sin(t * 4.5 + idx) > 0) {
        ctx.fillStyle = '#4ade80';
        ctx.fillRect(scr.x + scr.w * 0.84, scr.y + scr.h * 0.68, 2.5, 2.5);
      }
      ctx.restore();
    });
  }

  _renderCoffeeSteam(ctx, view, t) {
    (this.props.coffee || []).forEach((cf, idx) => {
      if (!this._inView(cf.x, cf.y, cf.w, cf.h, view, 40)) return;
      const originX = cf.x + cf.w * 0.5;
      const originY = cf.y + cf.h * 0.25;
      const strands = cf.w > 48 ? 3 : 2;

      ctx.save();
      for (let s = 0; s < strands; s++) {
        const sxBase = originX + (s - (strands - 1) * 0.5) * 9;
        for (let k = 0; k < 2; k++) {
          const p = (t * 0.55 + k * 0.5 + s * 0.28 + idx * 0.13) % 1;
          const px = sxBase + Math.sin(p * Math.PI * 2 + t * 2.2 + s) * 3.5;
          const py = originY - p * 18;
          const alpha = Math.sin(p * Math.PI) * 0.52;
          ctx.fillStyle = `rgba(255, 255, 255, ${alpha})`;
          ctx.beginPath();
          ctx.arc(px, py, 1.8 + p * 2.4, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.restore();
    });
  }

  _renderTreePetalsAndLeaves(ctx, view, t) {
    for (let i = 0; i < this.treeParticles.length; i++) {
      const pt = this.treeParticles[i];
      if (!this._inView(pt.x, pt.y, 8, 8, view, 60)) continue;
      const fade = pt.progress < 0.12
        ? pt.progress / 0.12
        : (pt.progress > 0.82 ? (1 - pt.progress) / 0.18 : 1);
      if (fade <= 0.02) continue;

      ctx.save();
      ctx.globalAlpha = fade * 0.92;
      ctx.translate(pt.x, pt.y);
      ctx.rotate(Math.sin(t * 3.2 + pt.phase) * 0.9);
      ctx.fillStyle = pt.color;
      if (pt.isSakura) {
        // Crisp 2-tone notched pixel sakura petal
        ctx.fillRect(-2.5, -1.5, 5, 3);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(-1, -1, 1.5, 1.5);
      } else {
        // Leaf oval silhouette
        ctx.beginPath();
        ctx.ellipse(0, 0, 3.2, 1.8, 0.3, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  _renderButterfliesAndPollen(ctx, view, t) {
    for (let i = 0; i < this.butterflies.length; i++) {
      const bf = this.butterflies[i];
      const ang = t * bf.speed + bf.angle;
      const x = bf.homeX + Math.sin(ang) * bf.radiusX + Math.cos(ang * 0.5) * 6;
      const y = bf.homeY + Math.cos(ang * 1.4) * bf.radiusY - Math.abs(Math.sin(t * 2.2 + i)) * 8;
      if (!this._inView(x, y, 12, 12, view, 50)) continue;

      const wingOpen = 0.25 + ((Math.sin(t * bf.flapSpeed + i) + 1) * 0.5) * 0.75;
      ctx.save();
      // Subtle soft ground shadow
      ctx.fillStyle = 'rgba(0, 0, 0, 0.16)';
      ctx.beginPath();
      ctx.ellipse(x, y + 11, 3, 1.4, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.translate(x, y);
      ctx.rotate(Math.cos(ang) * 0.35);
      const wingW = 4.2 * wingOpen;
      ctx.fillStyle = bf.color;
      ctx.fillRect(-wingW - 0.5, -3, wingW, 5);
      ctx.fillRect(0.5, -3, wingW, 5);
      // Center body
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(-0.6, -2.5, 1.2, 5);
      ctx.restore();
    }

    // Subtle floating golden pollen specks around visible flowerbeds
    (this.props.flowerbeds || []).forEach((fb, idx) => {
      if (idx % 2 !== 0 || !this._inView(fb.x, fb.y, fb.w, fb.h, view, 30)) return;
      for (let p = 0; p < 2; p++) {
        const prog = (t * 0.45 + p * 0.5 + idx * 0.17) % 1;
        const px = fb.x + fb.w * (0.25 + p * 0.45) + Math.sin(t * 2.5 + idx + p) * 5;
        const py = fb.y + fb.h * 0.4 - prog * 14;
        ctx.fillStyle = `rgba(254, 240, 138, ${Math.sin(prog * Math.PI) * 0.72})`;
        ctx.fillRect(Math.round(px), Math.round(py), 2, 2);
      }
    });
  }

  _renderBirdFlock(ctx, view, t) {
    const bf = this.birdFlock;
    if (!bf.active) return;
    if (!this._inView(bf.x - 40, bf.y - 40, 120, 120, view, 140)) return;

    const offsets = [
      { dx: 0, dy: 0 },
      { dx: -24, dy: -16 },
      { dx: -28, dy: 14 },
      { dx: -48, dy: -28 }
    ];
    ctx.save();
    offsets.forEach((o, i) => {
      const bx = bf.x + o.dx;
      const by = bf.y + o.dy;
      const flap = Math.sin(t * 9.5 + i * 0.9) * 4.5;

      // Ground shadow offset below-right on campus
      ctx.strokeStyle = 'rgba(15, 23, 42, 0.18)';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(bx + 24 - 6, by + 44 + flap * 0.4);
      ctx.quadraticCurveTo(bx + 24, by + 44 - 3, bx + 24 + 6, by + 44 + flap * 0.4);
      ctx.stroke();

      // High bird silhouette
      ctx.strokeStyle = '#1e293b';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(bx - 7, by + flap);
      ctx.quadraticCurveTo(bx - 2, by - 3, bx, by);
      ctx.quadraticCurveTo(bx + 2, by - 3, bx + 7, by + flap);
      ctx.stroke();
    });
    ctx.restore();
  }

  _renderFirefliesAndDayGlow(ctx, view, t) {
    // Gentle daylight lantern warm shimmer + evening/night pulsing fireflies
    const isDark = this.timeOfDay !== 'day';
    const glowStrength = this.timeOfDay === 'night' ? 0.48 : (this.timeOfDay === 'sunset' ? 0.30 : 0.14);

    (this.props.lampposts || []).forEach((lp, idx) => {
      if (!this._inView(lp.x, lp.y, lp.w, lp.h, view, 60)) return;
      const gx = lp.x + lp.w * 0.72;
      const gy = lp.y + lp.h * 0.36;
      const breathe = 0.85 + Math.sin(t * 2.4 + idx * 0.7) * 0.15;
      const r = 24 * breathe;
      const grad = ctx.createRadialGradient(gx, gy, 2, gx, gy, r);
      grad.addColorStop(0, `rgba(254, 240, 138, ${glowStrength * breathe})`);
      grad.addColorStop(1, 'rgba(254, 240, 138, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(gx, gy, r, 0, Math.PI * 2);
      ctx.fill();
    });

    (this.props.stoneLanterns || []).forEach((sl, idx) => {
      if (!this._inView(sl.x, sl.y, sl.w, sl.h, view, 60)) return;
      const gx = sl.x + sl.w * 0.5;
      const gy = sl.y + sl.h * 0.28;
      const breathe = 0.88 + Math.sin(t * 3.1 + idx) * 0.12;
      const r = 20 * breathe;
      const grad = ctx.createRadialGradient(gx, gy, 2, gx, gy, r);
      grad.addColorStop(0, `rgba(253, 186, 116, ${Math.min(0.75, glowStrength * 1.25)})`);
      grad.addColorStop(1, 'rgba(253, 186, 116, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(gx, gy, r, 0, Math.PI * 2);
      ctx.fill();
    });

    if (!isDark) return;
    for (let i = 0; i < this.fireflies.length; i++) {
      const ff = this.fireflies[i];
      const fx = ff.ax + Math.sin(t * ff.speed + ff.phase) * ff.rx;
      const fy = ff.ay + Math.cos(t * ff.speed * 1.3 + ff.phase) * ff.ry;
      if (!this._inView(fx, fy, 8, 8, view, 40)) continue;
      const blink = Math.max(0.1, (Math.sin(t * 4.2 + ff.phase) + 1) * 0.5);
      ctx.fillStyle = `rgba(217, 249, 157, ${blink * (this.timeOfDay === 'night' ? 0.92 : 0.6)})`;
      ctx.beginPath();
      ctx.arc(fx, fy, 1.8 + blink * 0.9, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  /**
   * Fullscreen Sunset / Night atmospheric grading + punched-out warm pools around lamps/hearths/TVs.
   * Called in screen-space right after world rendering completes.
   */
  renderTimeOfDayLighting(ctx, camera, canvas) {
    if (this.timeOfDay === 'day') return;

    const w = canvas.width;
    const h = canvas.height;
    if (!w || !h) return;

    if (this.lightCanvas.width !== w || this.lightCanvas.height !== h) {
      this.lightCanvas.width = w;
      this.lightCanvas.height = h;
    }

    const lctx = this.lightCtx;
    const zoom = camera.zoom || 1;
    const halfW = (w / 2) / zoom + 140;
    const halfH = (h / 2) / zoom + 140;
    const view = {
      left: camera.x - halfW,
      right: camera.x + halfW,
      top: camera.y - halfH,
      bottom: camera.y + halfH
    };

    lctx.save();
    lctx.globalCompositeOperation = 'source-over';
    lctx.clearRect(0, 0, w, h);

    if (this.timeOfDay === 'sunset') {
      lctx.fillStyle = 'rgba(72, 24, 52, 0.24)';
    } else {
      lctx.fillStyle = 'rgba(8, 15, 42, 0.54)';
    }
    lctx.fillRect(0, 0, w, h);

    // Punch warm pools of light through the darkness mask
    lctx.translate(w / 2, h / 2);
    lctx.scale(zoom, zoom);
    lctx.translate(-camera.x, -camera.y);
    lctx.globalCompositeOperation = 'destination-out';

    const punchLight = (lx, ly, radius, strength = 0.88) => {
      const grad = lctx.createRadialGradient(lx, ly, radius * 0.1, lx, ly, radius);
      grad.addColorStop(0, `rgba(0, 0, 0, ${strength})`);
      grad.addColorStop(0.55, `rgba(0, 0, 0, ${strength * 0.45})`);
      grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
      lctx.fillStyle = grad;
      lctx.beginPath();
      lctx.arc(lx, ly, radius, 0, Math.PI * 2);
      lctx.fill();
    };

    const t = this.time;
    const flicker = 0.94 + Math.sin(t * 7.5) * 0.06;

    (this.props.lampposts || []).forEach((lp) => {
      if (!this._inView(lp.x, lp.y, lp.w, lp.h, view, 120)) return;
      punchLight(lp.x + lp.w * 0.72, lp.y + lp.h * 0.45, 92, 0.92);
    });
    (this.props.stoneLanterns || []).forEach((sl) => {
      if (!this._inView(sl.x, sl.y, sl.w, sl.h, view, 100)) return;
      punchLight(sl.x + sl.w * 0.5, sl.y + sl.h * 0.4, 78, 0.9);
    });
    (this.props.indoorLamps || []).forEach((il) => {
      if (!this._inView(il.x, il.y, il.w, il.h, view, 120)) return;
      punchLight(il.x + il.w * 0.5, il.y + il.h * 0.45, 110, 0.85);
    });
    (this.props.fireplaces || []).forEach((fp) => {
      if (!this._inView(fp.x, fp.y, fp.w, fp.h, view, 150)) return;
      punchLight(fp.x + fp.w * 0.5, fp.y + fp.h * 0.65, 145 * flicker, 0.96);
    });
    (this.props.screens || []).forEach((sc) => {
      if (!this._inView(sc.x, sc.y, sc.w, sc.h, view, 100)) return;
      punchLight(sc.x + sc.w * 0.5, sc.y + sc.h * 0.5, 86, 0.82);
    });
    (this.props.aquariums || []).forEach((aq) => {
      if (!this._inView(aq.x, aq.y, aq.w, aq.h, view, 100)) return;
      punchLight(aq.x + aq.w * 0.5, aq.y + aq.h * 0.5, 96, 0.88);
    });

    lctx.restore();

    // Composite tint & punched darkness mask over canvas
    ctx.save();
    ctx.drawImage(this.lightCanvas, 0, 0);
    if (this.timeOfDay === 'sunset') {
      ctx.fillStyle = 'rgba(251, 146, 60, 0.08)';
      ctx.fillRect(0, 0, w, h);
    }
    ctx.restore();
  }
}

window.AmbientEffectsSystem = AmbientEffectsSystem;

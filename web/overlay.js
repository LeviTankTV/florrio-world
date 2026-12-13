// Honey Garden mob overlay — draws custom sprites on top of the frozen client,
// pixel-synced by reading the render camera straight out of wasm memory
// (layout: reference/52618cae, tools/client/runtime-layout.mjs).
(() => {
  'use strict';
  const WORLD_BASE = 5440336;          // globals.world
  const WORLD_RENDERER_OWNER = 1396;   // world.rendererOwner
  const RENDERER_OWNER_OFFSET = 24936; // renderer.ownerOffset
  const R_CAM_X = 4, R_CAM_Y = 8, R_CAM_ZOOM = 12, R_CAM_W = 20, R_CAM_H = 24;
  const TILE = 512;

  const canvas = document.getElementById('canvasOverlay');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  canvas.style.zIndex = '5';

  const params = new URLSearchParams(location.search);
  const RIG_OVERRIDE = parseFloat(params.get('overlayrig')) || 0;

  let rig = null;
  let rigError = '';
  const images = new Map();
  let status = 'booting';
  let statusColor = '#ffee00';
  // Frame/poll telemetry, surfaced in the status line for diagnosis.
  let fpsEma = 0;
  let lastFrameT = 0;
  let cycleMs = 0;
  let lastSnapMsgT = 0;
  let drawnCount = 0;
  let frameDt = 16.7;           // last rAF delta in ms, for smoothing
  let srvSP = null;             // server stepProfile of the observed world
  let curDpr = 1;               // total device-pixel scale (dpr x supersample) for crisp snapping

  function memViews() {
    const M = window.Module;
    if (M && M.HEAPU32 && M.HEAPF32) {
      return { u32: (a) => M.HEAPU32[a >>> 2], f32: (a) => M.HEAPF32[a >>> 2] };
    }
    const m = window.__wasmMemory;
    if (m && m.buffer) {
      const dv = new DataView(m.buffer);
      return { u32: (a) => dv.getUint32(a, true), f32: (a) => dv.getFloat32(a, true) };
    }
    return null;
  }

  function readCamera() {
    const v = memViews();
    if (!v) return null;
    try {
      const renderer = v.u32(WORLD_BASE + WORLD_RENDERER_OWNER) + RENDERER_OWNER_OFFSET;
      const cam = {
        x: v.f32(renderer + R_CAM_X), y: v.f32(renderer + R_CAM_Y),
        zoom: v.f32(renderer + R_CAM_ZOOM),
        // Viewport rect in world units (renderer +32..+44): left, top, width, height.
        // Verified: (left+width/2, top+height/2) === (camX, camY) in-game.
        vx: v.f32(renderer + 32), vy: v.f32(renderer + 36),
        vw: v.f32(renderer + 40), vh: v.f32(renderer + 44),
      };
      if (!isFinite(cam.x) || !isFinite(cam.y)) return null;
      return cam;
    } catch (e) { return null; }
  }

  async function loadRig() {
    try {
      const res = await fetch('/art/honey-garden/rig.json');
      if (!res.ok) throw new Error('rig.json ' + res.status);
      rig = await res.json();
      const files = new Set();
      for (const mob of Object.values(rig)) for (const p of mob.parts) files.add(p.file);
      await Promise.all([...files].map((f) => new Promise((done) => {
        const img = new Image();
        img.onload = img.onerror = () => done();
        img.src = '/art/honey-garden/' + f;
        images.set(f, img);
      })));
      status = 'rig loaded'; statusColor = '#00ff88';
    } catch (e) { rigError = String(e); status = 'rig error: ' + rigError; statusColor = '#ff4444'; }
  }

  function drawPart(part, cx, cy, s, flutter) {
    const img = images.get(part.file);
    if (!img || !img.complete || !img.naturalWidth) return;
    ctx.save();
    ctx.translate(cx + part.x * s, cy + part.y * s);
    if (part.pivot) {
      ctx.translate(part.pivot[0] * s, part.pivot[1] * s);
      ctx.rotate(flutter);
      ctx.translate(-part.pivot[0] * s, -part.pivot[1] * s);
    }
    ctx.drawImage(img, 0, 0, part.w * s, part.h * s);
    ctx.restore();
  }

  const MOB_RADIUS = { worker: 22, baby: 16, soldier: 26, lady: 30, queen: 44, egg: 20 };

  // Rarity tiers: [masculine, feminine, color]. The adjective agrees with the
  // mob's grammatical gender, exactly like the game («Пчела»→«Необычная»,
  // «Муравей-Рабочий»→«Обычный»).
  // Rarity colors taken from the real game (i18n base.txt: Colors/<tier>).
  const RARITY = [
    ['Обычный', 'Обычная', '#7EEF6D'],
    ['Необычный', 'Необычная', '#FFE65D'],
    ['Редкий', 'Редкая', '#4d52e3'],
    ['Эпический', 'Эпическая', '#861FDE'],
    ['Легендарный', 'Легендарная', '#DE1F1F'],
    ['Мифический', 'Мифическая', '#1fdbde'],
    ['Ультра', 'Ультра', '#ff2b75'],
    ['Супер', 'Супер', '#2bffa3'],
  ];
  // Rounded capsule path (pill): radius = h/2 gives fully round ends.
  function capsule(x, y, w, h, r) {
    ctx.beginPath();
    if (ctx.roundRect) { ctx.roundRect(x, y, w, h, r); return; }
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }
  const rarityAt = (r, gender) => {
    const row = RARITY[Math.max(0, Math.min(RARITY.length - 1, r | 0))];
    return [gender === 'f' ? row[1] : row[0], row[2]];
  };

  // Single source of truth for the mob HUD geometry/style. Every value is
  // uniform across mobs (independent of mob size or name length) so all mobs
  // render from the same "engine". Scaled by `scale` at draw time.
  const HUD = {
    W: 88,
    H: 8,
    NAME_SIZE: 13,
    RARITY_SIZE: 12,
    FAMILY: 'Game, sans-serif',
    NAME_STROKE: 2.0,
    RARITY_STROKE: 1.8,
    BAR_STROKE: 1.2,
    GAP_SPRITE_TO_NAME: 6,
    GAP_NAME_TO_HP: 3,
    GAP_HP_TO_RARITY: 2,
    NAME_LINE_H: 13,
    RARITY_LINE_H: 11,
  };

  // ── Offscreen text cache for the HUD name + rarity labels ─────────────────
  // The small outlined glyphs are pre-rendered once into an offscreen canvas at
  // the main canvas's device resolution (curDpr×) and reused via a 1:1 drawImage,
  // so they stay crisp (no resample softening) and aren't re-rasterized every
  // frame. Rebuilt only when the text content, scale, or device scale changes.
  const hudTextCaches = new Map();
  let hudBarGrad = null;          // cached vertical HP-bar gradient (fixed height)
  let hudBarGradH = 0;
  let hudMeasureCtx = null;

  function getHudTextCache(name, rarLabel, rarColor, s) {
    const key = name + '\u0001' + rarLabel + '\u0001' + s.toFixed(4) + '\u0001' + curDpr.toFixed(3);
    const hit = hudTextCaches.get(key);
    if (hit) return hit;

    // Render the cache at the SAME resolution as the main canvas (curDpr =
    // dpr×supersample), so drawImage is 1:1 (no resample). A fixed 3× cache
    // would be downscaled to devScale, softening thin strokes when zoomed out.
    const R = curDpr;
    const bw = HUD.W * s;
    const bh = HUD.H * s;
    const nameH = HUD.NAME_LINE_H * s;
    const gapSprite = HUD.GAP_SPRITE_TO_NAME * s;
    const gapNameHp = HUD.GAP_NAME_TO_HP * s;
    const gapHpRar = HUD.GAP_HP_TO_RARITY * s;
    const rarTop = gapSprite + nameH + gapNameHp + bh + gapHpRar;

    if (!hudMeasureCtx) hudMeasureCtx = document.createElement('canvas').getContext('2d');
    const meas = hudMeasureCtx;
    // Fonts scale with zoom (`s`) so text tracks the mob sprite size — exactly
    // like the original. Otherwise small text stays huge when camera pulls back.
    const nameFont = '700 ' + (HUD.NAME_SIZE * s) + 'px ' + HUD.FAMILY;
    const rarFont = '700 ' + (HUD.RARITY_SIZE * s) + 'px ' + HUD.FAMILY;
    meas.setTransform(1, 0, 0, 1, 0, 0);
    meas.font = nameFont;
    const nameW = meas.measureText(name).width;
    meas.font = rarFont;
    const rarW = meas.measureText(rarLabel).width;

    // Content box in HUD-local space (mob bottom-center = (0,0)).
    const halfW = Math.max(nameW / 2, bw / 2, rarW - bw / 2) + 3;
    const left = -halfW;
    const cssW = halfW * 2;
    const cssH = rarTop + 15 * s + 3;
    const offX = -left;

    const cv = document.createElement('canvas');
    cv.width = Math.max(1, Math.ceil(cssW * R));
    cv.height = Math.max(1, Math.ceil(cssH * R));
    const c = cv.getContext('2d');
    c.scale(R, R);
    c.lineJoin = 'round';
    c.lineCap = 'round';
    c.textBaseline = 'top';

    // Name — centered on local x=0, just under the sprite's bottom edge.
    c.font = nameFont;
    c.lineWidth = HUD.NAME_STROKE * s;
    c.strokeStyle = '#181818';
    c.fillStyle = '#FFFFFF';
    c.textAlign = 'center';
    c.strokeText(name, offX, gapSprite);
    c.fillText(name, offX, gapSprite);

    // Rarity — right edge pinned to the bar's right edge (local x = bw/2).
    c.font = rarFont;
    c.lineWidth = HUD.RARITY_STROKE * s;
    c.strokeStyle = '#1B1B1B';
    c.fillStyle = rarColor;
    c.textAlign = 'right';
    c.strokeText(rarLabel, offX + bw / 2 - 1, rarTop);
    c.fillText(rarLabel, offX + bw / 2 - 1, rarTop);

    const entry = { cv, left, top: 0, cssW, cssH };
    if (hudTextCaches.size > 64) hudTextCaches.clear();
    hudTextCaches.set(key, entry);
    return entry;
  }

  // In-game style mob HUD, anchored BELOW the mob's bottom edge, stacked down:
  //   Name (centered) -> HP capsule (centered) -> Rarity (right edge aligned to
  //   the bar's right edge). Text comes from the crisp offscreen cache; the HP
  //   fill is dynamic. Drawn before the sprite, so the mob renders on top.
  function drawHud(p, rScreen, scale, hud) {
    const s = scale || 1;
    const snap = (v) => Math.round(v * curDpr) / curDpr;
    const px = snap(p.x);
    const baseY = snap(p.y + rScreen);

    const bw = snap(HUD.W * s);
    const bh = snap(HUD.H * s);
    const rad = bh * 0.45;

    // Clean slate: no leftover alpha/shadow/filter from other draws.
    ctx.save();
    ctx.globalAlpha = 1;
    ctx.shadowBlur = 0;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 0;
    if ('filter' in ctx) ctx.filter = 'none';
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    // 1 + 3. Name + Rarity via the crisp high-res offscreen cache.
    const rar = rarityAt(hud.rarity, hud.gender);
    const cache = getHudTextCache(hud.name, rar[0], rar[1], s);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(cache.cv, px + cache.left, baseY + cache.top, cache.cssW, cache.cssH);

    // 2. HP bar — centered; subtle vertical gradient gives it volume.
    const bx = snap(px - bw / 2);
    const by = snap(baseY + (HUD.GAP_SPRITE_TO_NAME + HUD.NAME_LINE_H + HUD.GAP_NAME_TO_HP) * s);
    const frac = Math.max(0, Math.min(1, hud.maxHp > 0 ? hud.hp / hud.maxHp : 0));

    ctx.fillStyle = 'rgba(20, 20, 20, 0.85)';
    capsule(bx, by, bw, bh, rad);
    ctx.fill();

    if (frac > 0) {
      // Bar height is fixed now (s=1), so one cached gradient serves every mob
      // every frame instead of one allocation per mob per frame.
      if (!hudBarGrad || hudBarGradH !== bh) {
        hudBarGrad = ctx.createLinearGradient(0, 0, 0, bh);
        hudBarGrad.addColorStop(0, '#84E04A');
        hudBarGrad.addColorStop(1, '#6AC622');
        hudBarGradH = bh;
      }
      ctx.save();
      ctx.translate(bx, by);
      ctx.fillStyle = hudBarGrad;
      const fillW = Math.max(Math.min(bh, bw), snap(bw * frac));
      capsule(0, 0, fillW, bh, rad);
      ctx.fill();
      ctx.restore();
    }

    ctx.lineWidth = HUD.BAR_STROKE * s;
    ctx.strokeStyle = '#1B1B1B';
    capsule(bx, by, bw, bh, rad);
    ctx.stroke();

    ctx.restore();
  }

  // ---- Vector bee art (canvas 2D), game style: smooth curves + gradients ----
  const BEE_ART = {
    worker:  {},
    baby:    { bigHead: true },
    soldier: { stinger: true, brow: true },
    lady:    { lashes: true, blush: true, slim: true },
    queen:   { crown: true, stinger: true, regal: true },
  };

  function drawWing(cx, cy, len, wid, angle) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(angle);
    const g = ctx.createLinearGradient(0, 0, len, 0);
    g.addColorStop(0, 'rgba(215,238,255,0.65)');
    g.addColorStop(1, 'rgba(255,255,255,0.30)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(len * 0.5, 0, len * 0.5, wid * 0.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(190,220,245,0.6)';
    ctx.lineWidth = Math.max(1, len * 0.03);
    ctx.stroke();
    ctx.restore();
  }

  // Draws a polished game-style bee facing +x (right), origin at body centre.
  function drawBee(x, y, size, angle, art, flap) {
    art = art || {};
    const S = size;
    const slim = art.slim ? 0.85 : 1;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);

    // soft ground shadow
    ctx.save();
    ctx.globalAlpha = 0.16;
    ctx.fillStyle = '#000';
    ctx.beginPath();
    ctx.ellipse(0, S * 0.30, S * 0.40, S * 0.11, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    const bodyTop = art.regal ? '#FFB63C' : '#FFD24A';
    const bodyMid = art.regal ? '#FF9F2E' : '#FFC933';
    const bodyBot = art.regal ? '#E07E18' : '#E8A020';
    const stripe = art.regal ? '#3A2410' : '#241F1A';

    // --- wings (behind body), flapping ---
    const wA = -0.55 + flap * 0.35;
    drawWing(S * 0.02, -S * 0.10, S * 0.52, S * 0.24, wA);
    drawWing(S * 0.02, -S * 0.06, S * 0.44, S * 0.19, wA + 0.28);

    // --- abdomen (rear) ---
    const arx = S * 0.30, ary = S * 0.24 * slim;
    const abx = -S * 0.16;
    const ag = ctx.createLinearGradient(abx, -ary, abx, ary);
    ag.addColorStop(0, bodyTop);
    ag.addColorStop(0.5, bodyMid);
    ag.addColorStop(1, bodyBot);
    ctx.fillStyle = ag;
    ctx.beginPath();
    ctx.ellipse(abx, 0, arx, ary, 0, 0, Math.PI * 2);
    ctx.fill();
    // stripes clipped to abdomen
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(abx, 0, arx, ary, 0, 0, Math.PI * 2);
    ctx.clip();
    ctx.fillStyle = stripe;
    for (let i = 0; i < 3; i++) {
      const sx = abx - arx * 0.55 + i * arx * 0.55;
      ctx.beginPath();
      ctx.ellipse(sx, 0, arx * 0.14, ary * 1.15, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
    ctx.strokeStyle = 'rgba(70,45,10,0.45)';
    ctx.lineWidth = S * 0.02;
    ctx.beginPath();
    ctx.ellipse(abx, 0, arx, ary, 0, 0, Math.PI * 2);
    ctx.stroke();

    // --- stinger ---
    if (art.stinger) {
      ctx.fillStyle = stripe;
      ctx.beginPath();
      ctx.moveTo(abx - arx * 0.95, -S * 0.04);
      ctx.lineTo(abx - arx - S * 0.14, 0);
      ctx.lineTo(abx - arx * 0.95, S * 0.04);
      ctx.closePath();
      ctx.fill();
    }

    // --- thorax (fuzzy middle) ---
    const thx = S * 0.13, thr = S * 0.19;
    const tg = ctx.createRadialGradient(thx - thr * 0.3, -thr * 0.3, thr * 0.2, thx, 0, thr);
    tg.addColorStop(0, '#FFDE7A');
    tg.addColorStop(1, '#D9932B');
    ctx.fillStyle = tg;
    ctx.beginPath();
    ctx.ellipse(thx, 0, thr, thr * slim, 0, 0, Math.PI * 2);
    ctx.fill();

    // --- head ---
    const hr = S * (art.bigHead ? 0.18 : 0.15);
    const hx = S * (art.bigHead ? 0.34 : 0.33);
    const hg = ctx.createRadialGradient(hx - hr * 0.3, -hr * 0.3, hr * 0.2, hx, 0, hr);
    hg.addColorStop(0, '#40403C');
    hg.addColorStop(1, '#1C1B18');
    ctx.fillStyle = hg;
    ctx.beginPath();
    ctx.ellipse(hx, 0, hr, hr * 0.95, 0, 0, Math.PI * 2);
    ctx.fill();

    // antenna
    ctx.strokeStyle = stripe;
    ctx.lineWidth = S * 0.025;
    ctx.beginPath();
    ctx.moveTo(hx + hr * 0.1, -hr * 0.75);
    ctx.quadraticCurveTo(hx + hr * 0.5, -hr * 1.5, hx + hr * 0.85, -hr * 1.35);
    ctx.stroke();
    ctx.fillStyle = stripe;
    ctx.beginPath();
    ctx.arc(hx + hr * 0.85, -hr * 1.35, S * 0.032, 0, Math.PI * 2);
    ctx.fill();

    // eye
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.ellipse(hx + hr * 0.32, -hr * 0.18, hr * 0.30, hr * 0.38, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#101010';
    ctx.beginPath();
    ctx.ellipse(hx + hr * 0.40, -hr * 0.18, hr * 0.15, hr * 0.22, 0, 0, Math.PI * 2);
    ctx.fill();

    if (art.brow) { // angry eyebrow (soldier)
      ctx.strokeStyle = stripe;
      ctx.lineWidth = S * 0.03;
      ctx.beginPath();
      ctx.moveTo(hx + hr * 0.05, -hr * 0.55);
      ctx.lineTo(hx + hr * 0.55, -hr * 0.35);
      ctx.stroke();
    }
    if (art.lashes) { // ladybug-lady lashes
      ctx.strokeStyle = stripe;
      ctx.lineWidth = S * 0.02;
      for (let i = 0; i < 3; i++) {
        ctx.beginPath();
        ctx.moveTo(hx + hr * 0.45 + i * hr * 0.08, -hr * 0.45);
        ctx.lineTo(hx + hr * 0.55 + i * hr * 0.10, -hr * 0.70);
        ctx.stroke();
      }
    }
    if (art.blush) {
      ctx.save();
      ctx.globalAlpha = 0.5;
      ctx.fillStyle = '#FF8FB0'; // pink blush
      ctx.beginPath();
      ctx.ellipse(hx + hr * 0.15, hr * 0.25, hr * 0.18, hr * 0.12, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    if (art.crown) { // queen crown
      const crx = hx, cry = -hr * 1.05, cw = hr * 0.9, ch = hr * 0.6;
      ctx.fillStyle = '#FFD24A';
      ctx.strokeStyle = '#C8901E';
      ctx.lineWidth = S * 0.015;
      ctx.beginPath();
      ctx.moveTo(crx - cw / 2, cry);
      ctx.lineTo(crx - cw / 2, cry - ch * 0.5);
      ctx.lineTo(crx - cw / 4, cry - ch * 0.15);
      ctx.lineTo(crx, cry - ch);
      ctx.lineTo(crx + cw / 4, cry - ch * 0.15);
      ctx.lineTo(crx + cw / 2, cry - ch * 0.5);
      ctx.lineTo(crx + cw / 2, cry);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#E5433D';
      ctx.beginPath();
      ctx.arc(crx, cry - ch * 0.35, S * 0.03, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  function drawMob(name, wx, wy, toScreen, scale, time, hud) {
    const mob = rig && rig[name];
    const p = toScreen(wx, wy);
    const R = RIG_OVERRIDE || MOB_RADIUS[name] || 22;
    // HUD first (behind), then the mob sprite on top — the mob's texture
    // renders over the nameplate, like in the game.
    if (hud) drawHud(p, R, scale, hud);
    if (mob) {
      // rig PNG sprites (the polished look the user wants)
      const rigScale = (2 * R) / (mob.bodyHeight || 438);
      const s = rigScale * scale;
      const flutter = Math.sin(time * 0.04) * 0.35;
      for (const part of mob.parts) drawPart(part, p.x, p.y, s, flutter);
    }
  }

  // ── Server-driven bees (Honey Garden) ────────────────────────────────────
  // The native client excludes honey_garden mobs from its projection (see
  // suppress_overlay_mobs in server/app/session.cpp), so it draws no ant
  // sprites, nameplates, health bars or hit effects for them. This overlay is
  // their full renderer: it polls /world/test/state for mob entities and draws
  // bee sprite + health bar + damage numbers + hit flash from that data.
  // Combat feedback lags by roughly one poll interval (~50ms).
  const BEE_BY_CLIENT_TYPE = { 3: 'lady', 5: 'baby', 6: 'worker', 7: 'soldier', 8: 'queen', 40: 'egg' };
  const BEE_LABEL = {
    baby: 'Baby Bee', worker: 'Worker Bee', soldier: 'Soldier Bee',
    lady: 'Lady Bee', queen: 'Queen Bee', egg: 'Bee Egg',
  };
  const BEE_FEMALE = { lady: true };
  const POLL_MS = 33;
  const RENDER_BUF_MS = 150;    // render this far in the past (smooth interp buffer)
  // Diagnostic: ?ovmobs=0 skips the overlay mob layer entirely, so we can see
  // what the native client renders underneath (the server's honey_garden mobs
  // use existing client mob types, so the client draws them itself).
  const NO_MOBS = new URLSearchParams(location.search).get('ovmobs') === '0';
  const DEATH_MS = 420;
  const FACING_OFFSET = 0;      // tune if a rig's default heading isn't +x
  const HUD_REF_SX = 0.3;       // world->screen scale at which HUD is 1x; shrinks below
  let snapPrev = null;          // { time, list: Map(key -> mob) }
  let snapCurr = null;          // { time, list: Map(key -> mob) }
  let lastPoll = 0;
  let mobStatus = '';
  const prevHp = new Map();
  const flashUntil = new Map();
  const facing = new Map();     // key -> radians, kept while a bee is idle
  const vel = new Map();        // key -> {vx,vy} world units/sec at newest snapshot
  const smoothV = new Map();    // key -> {vx,vy} smoothed velocity for facing
  const hist = [];              // last 3 snapshots {t, list} for Hermite interpolation
  const floaters = [];          // damage numbers
  const deaths = [];            // fading death ghosts

  // Polling runs in a Web Worker when the page allows it: the /world/test/state
  // payload is ~0.5 MB and JSON-parsing it on the main thread every 50 ms was a
  // jank source. The worker sends only the compact mob list; if Worker creation
  // fails (CSP etc.) pollMobs falls back to main-thread polling below.
  const MOB_WORKER_SRC = (url, heavy) => `
    const U = ${JSON.stringify(url)};
    const H = ${JSON.stringify(heavy)};
    let busy = false;
    async function tick() {
      if (!busy) {
        busy = true;
        try {
          let res = await fetch(U, { cache: 'no-store' });
          if (!res.ok) res = await fetch(H, { cache: 'no-store' });
          if (!res.ok) return;
          const data = await res.json();
          let world = null;
          let mobs = [];
          let sp = null;
          if (Array.isArray(data.worlds) && data.worlds.length &&
              Array.isArray(data.worlds[0].mobs)) {
            // Lightweight /world/overlay/mobs shape.
            world = data.worlds.find((w) => w && w.player) || null;
            if (world) {
              mobs = world.mobs;
              sp = { mobsMs: world.mobsMs, simulatedMobs: world.simulatedMobs };
            }
          } else {
            // Legacy heavy /world/test/state fallback.
            const worlds = Array.isArray(data.worlds) ? data.worlds : [];
            const all = data.world ? [data.world].concat(worlds) : worlds;
            for (const w of all) {
              if (!w || w.mapId !== 'honey_garden') continue;
              const ents = Array.isArray(w.entities) ? w.entities : [];
              if (ents.some((e) => e.kind === 'player')) { world = w; break; }
            }
            if (world) {
              sp = world.stepProfile || null;
              for (const e of world.entities) {
                if (e.kind !== 'mob') continue;
                mobs.push({ k: e.slot + ':' + e.generation, t: e.type, x: e.x, y: e.y,
                            r: e.rarity | 0, hp: e.health, mx: e.maxHealth, rad: e.radius || 0 });
              }
            }
          }
          postMessage({ mobs, world: !!world, t: performance.now(), sp });
        } catch (err) { /* keep polling */ }
        busy = false;
      }
      // Recursive setTimeout (not setInterval): a slow 0.5 MB serialize+parse
      // must never stack overlapping polls into a feedback loop.
      setTimeout(tick, ${POLL_MS});
    }
    setTimeout(tick, 0);
  `;
  let mobWorker = null;
  let workerTried = false;
  function ensureMobWorker() {
    if (workerTried) return;
    workerTried = true;
    try {
      const blob = new Blob([MOB_WORKER_SRC(location.origin + '/world/overlay/mobs',
                                            location.origin + '/world/test/state')],
        { type: 'text/javascript' });
      const wk = new Worker(URL.createObjectURL(blob));
      wk.onmessage = (ev) => applySnapshot(ev.data.mobs, ev.data.world, ev.data.t, ev.data.sp);
      wk.onerror = () => { mobWorker = null; };
      mobWorker = wk;
    } catch { mobWorker = null; }
  }

  // mobsRaw: [{ k, t(client type), x, y, r, hp, mx, rad }] from worker or fallback.
  function applySnapshot(mobsRaw, worldPresent, t, sp) {
    if (lastSnapMsgT) cycleMs = t - lastSnapMsgT;
    lastSnapMsgT = t;
    srvSP = sp || null;
    if (!worldPresent) {
      snapPrev = null; snapCurr = null;
      prevHp.clear(); flashUntil.clear(); facing.clear();
      mobStatus = 'not in honey_garden';
      return;
    }
    const nextList = new Map();
    for (const e of mobsRaw) {
      const bee = BEE_BY_CLIENT_TYPE[e.t];
      if (!bee) continue;
      nextList.set(e.k, { bee, x: e.x, y: e.y, rarity: e.r, hp: e.hp, maxHp: e.mx, radius: e.rad });
    }
    // Velocities for dead-reckoning: (newest - previous) / actual dt. Uneven poll
    // cadence is fine — the velocity is a rate, not a per-frame step.
    const prevSnap = snapCurr;
    const dt = prevSnap ? (t - prevSnap.time) / 1000 : 0;
    for (const [key, m] of nextList) {
      const pm = prevSnap && prevSnap.list.get(key);
      if (pm && dt > 0) vel.set(key, { vx: (m.x - pm.x) / dt, vy: (m.y - pm.y) / dt });
      else if (!pm) vel.set(key, { vx: 0, vy: 0 });
    }
    hist.push({ t, list: nextList });
    while (hist.length > 3) hist.shift();
    for (const key of Array.from(vel.keys())) if (!nextList.has(key)) vel.delete(key);
    for (const key of Array.from(smoothV.keys())) if (!nextList.has(key)) smoothV.delete(key);
    // Mobs that vanished since the last snapshot died -> spawn a death ghost.
    if (snapCurr) {
      for (const [key, m] of snapCurr.list) {
        if (!nextList.has(key)) deaths.push({ x: m.x, y: m.y, bee: m.bee, rarity: m.rarity, radius: m.radius, born: t });
      }
    }
    // Damage numbers + hit flash on health loss.
    for (const [key, m] of nextList) {
      const was = prevHp.get(key);
      if (was !== undefined && m.hp < was) {
        floaters.push({ x: m.x, y: m.y, text: String(Math.max(1, Math.round(was - m.hp))), born: t });
        flashUntil.set(key, t + 130);
      }
      prevHp.set(key, m.hp);
    }
    for (const key of Array.from(prevHp.keys())) if (!nextList.has(key)) prevHp.delete(key);
    snapPrev = snapCurr;
    snapCurr = { time: t, list: nextList };
    mobStatus = nextList.size + ' bee(s)';
  }

  let pollBusy = false;
  function pollMobs(now) {
    ensureMobWorker();
    if (mobWorker) return;             // worker self-polls
    // Busy-guard: never stack overlapping 0.5 MB fetch+parse cycles (frame drops).
    if (pollBusy || now - lastPoll < POLL_MS) return;
    pollBusy = true;
    lastPoll = now;
    fetch('/world/test/state', { cache: 'no-store' })
      .then((res) => { if (!res.ok) throw new Error('state ' + res.status); return res.json(); })
      .then((data) => {
        const worlds = Array.isArray(data.worlds) ? data.worlds : [];
        const all = data.world ? [data.world].concat(worlds) : worlds;
        let world = null;
        for (const w of all) {
          if (!w || w.mapId !== 'honey_garden') continue;
          const ents = Array.isArray(w.entities) ? w.entities : [];
          if (ents.some((e) => e.kind === 'player')) { world = w; break; }
        }
        const mobs = [];
        if (world) {
          for (const e of world.entities) {
            if (e.kind !== 'mob') continue;
            mobs.push({ k: e.slot + ':' + e.generation, t: e.type, x: e.x, y: e.y,
                        r: e.rarity | 0, hp: e.health, mx: e.maxHealth, rad: e.radius || 0 });
          }
        }
        applySnapshot(mobs, !!world, now, data.world ? data.world.stepProfile : null);
      })
      .catch(() => { mobStatus = 'poll error'; })
      .finally(() => { pollBusy = false; });
  }

  // Draw one bee rig at a world position, rotated to `ang`, faded by `alpha`.
  function drawBeeRig(bee, rWorld, wx, wy, toScreen, sx, ang, alpha, flash, now) {
    const mobRig = rig && rig[bee];
    if (!mobRig) return;
    const p = toScreen(wx, wy);
    const R = rWorld || MOB_RADIUS[bee] || 22;
    const s = ((2 * R) / (mobRig.bodyHeight || 438)) * sx;
    const flutter = Math.sin(now * 0.006 + wx * 0.01) * 0.3;
    ctx.save();
    ctx.globalAlpha = alpha;
    if (flash) ctx.filter = 'brightness(2.3) saturate(0.25)';
    ctx.translate(p.x, p.y);
    ctx.rotate(ang + FACING_OFFSET);
    for (const part of mobRig.parts) drawPart(part, 0, 0, s, flutter);
    ctx.restore();
    ctx.globalAlpha = 1;
    if ('filter' in ctx) ctx.filter = 'none';
  }

  function drawMobs(now, toScreen, sx) {
    if (NO_MOBS) return;
    // Damage numbers rise and fade.
    for (let i = floaters.length - 1; i >= 0; i--) {
      const f = floaters[i];
      const age = now - f.born;
      if (age > 650) { floaters.splice(i, 1); continue; }
      const p = toScreen(f.x, f.y);
      ctx.globalAlpha = Math.max(0, 1 - age / 650);
      ctx.font = '700 ' + Math.max(13, Math.round(16 * Math.min(sx, 1.5))) + 'px ' + HUD.FAMILY;
      ctx.textAlign = 'center';
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#181818';
      ctx.fillStyle = '#ffffff';
      const rise = age * 0.05 * Math.max(sx, 0.5);
      ctx.strokeText(f.text, p.x, p.y - rise);
      ctx.fillText(f.text, p.x, p.y - rise);
      ctx.globalAlpha = 1;
    }
    ctx.textAlign = 'left';
    // Death ghosts fade + shrink in place.
    for (let i = deaths.length - 1; i >= 0; i--) {
      const d = deaths[i];
      const age = now - d.born;
      if (age > DEATH_MS) { deaths.splice(i, 1); continue; }
      const t = age / DEATH_MS;
      drawBeeRig(d.bee, d.radius, d.x, d.y, toScreen, sx * (1 - 0.35 * t), 0, 1 - t, false, now);
    }
    if (!snapCurr) return;
    const vw = canvas.clientWidth, vh = canvas.clientHeight;
    drawnCount = 0;
    for (const [key, m] of snapCurr.list) {
      // Hermite interpolation rendered RENDER_BUF_MS in the past: interpolating
      // (not extrapolating) between real snapshots is C1-smooth by construction
      // — no overshoot on chase curves, no catch-up lag, no snap-back. A small
      // safety lead past the newest snapshot covers poll-cycle stalls.
      let x = m.x, y = m.y;
      const rt = now - RENDER_BUF_MS;
      const lastSnap = hist[hist.length - 1];
      if (lastSnap && rt >= lastSnap.t) {
        const v = vel.get(key);
        if (v) {
          const lead = Math.min((rt - lastSnap.t) / 1000, 0.08);
          x = m.x + v.vx * lead;
          y = m.y + v.vy * lead;
        }
      } else if (hist.length >= 2) {
        let i = 0;
        while (i + 1 < hist.length - 1 && hist[i + 1].t < rt) i++;
        const a = hist[i], b = hist[i + 1];
        const pa = a.list.get(key), pb = b.list.get(key);
        if (pa && pb) {
          const u = Math.max(0, Math.min(1, (rt - a.t) / (b.t - a.t)));
          x = pa.x + (pb.x - pa.x) * u;
          y = pa.y + (pb.y - pa.y) * u;
        }
      }
      let ang = facing.get(key) || 0;
      const v = vel.get(key);
      // Facing: smooth the velocity vector, then ease the angle along the
      // shortest arc. Kills snapshot-quantized direction snaps and 180° flips;
      // turns become continuous curves instead of sharp steps.
      const tvx = v ? v.vx : 0;
      const tvy = v ? v.vy : 0;
      let sv = smoothV.get(key);
      if (!sv) sv = { vx: tvx, vy: tvy };
      else {
        const sa = Math.min(1, frameDt * 0.012);
        sv.vx += (tvx - sv.vx) * sa;
        sv.vy += (tvy - sv.vy) * sa;
      }
      smoothV.set(key, sv);
      if (sv.vx !== 0 || sv.vy !== 0) {
        const target = Math.atan2(sv.vy, sv.vx);
        let cur = facing.get(key);
        if (cur === undefined) cur = target;
        else {
          let d = target - cur;
          if (d > Math.PI) d -= 2 * Math.PI;
          else if (d < -Math.PI) d += 2 * Math.PI;
          cur += d * Math.min(1, frameDt * 0.012);
        }
        facing.set(key, cur);
        ang = cur;
      }
      const p = toScreen(x, y);
      // Cull off-screen mobs: drawing every mob in the world each frame is the
      // lag source (honey_garden can hold 500+).
      if (p.x < -120 || p.x > vw + 120 || p.y < -120 || p.y > vh + 120) continue;
      drawnCount++;
      // Size from the entity's live radius (rarity-scaled hitbox), not a fixed
      // per-species constant: ultra mobs/eggs are much bigger than their base.
      const R = m.radius || MOB_RADIUS[m.bee] || 22;
      // HUD is always drawn: capped at 1x when zoomed in, and shrinks with the
      // camera below the reference scale (never giant, never hidden).
      const hudScale = Math.min(1, sx / HUD_REF_SX);
      drawHud(p, R * sx, hudScale, {
        name: BEE_LABEL[m.bee] || m.bee,
        rarity: m.rarity,
        gender: BEE_FEMALE[m.bee] ? 'f' : 'm',
        hp: m.hp, maxHp: m.maxHp,
      });
      drawBeeRig(m.bee, R, x, y, toScreen, sx, ang, 1, now < (flashUntil.get(key) || 0), now);
    }
  }

  function frame(time) {
    requestAnimationFrame(frame);
    if (lastFrameT) {
      const dt = time - lastFrameT;
      if (dt > 0) {
        frameDt = dt;
        fpsEma = fpsEma ? fpsEma * 0.9 + (1000 / dt) * 0.1 : 1000 / dt;
      }
    }
    lastFrameT = time;
    try {
      const dpr = window.devicePixelRatio || 1;
      // Render at least 3x and let the browser downscale (supersampling). This
      // makes small text/thin strokes look smooth — closer to the game's SDF
      // font — instead of pixelated/soft. curDpr = total device scale for snap.
      const devScale = Math.max(dpr, 3);
      curDpr = devScale;
      const cw = canvas.clientWidth || window.innerWidth;
      const ch = canvas.clientHeight || window.innerHeight;
      const bw = Math.round(cw * devScale), bh = Math.round(ch * devScale);
      if (canvas.width !== bw || canvas.height !== bh) { canvas.width = bw; canvas.height = bh; }
      ctx.setTransform(devScale, 0, 0, devScale, 0, 0);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.clearRect(0, 0, cw, ch);

      // Always-visible status line (top-left) so we can see what's happening.
      ctx.font = '700 16px monospace';
      ctx.fillStyle = statusColor;
      ctx.fillText('OVERLAY: ' + status, 10, 24);

      const cam = readCamera();
      if (!cam) {
        if (status === 'rig loaded' || status === 'booting') { status = 'waiting for camera/memory'; statusColor = '#ffee00'; }
        return;
      }
      // Pixel-perfect mapping: the world viewport rect -> canvas.
      const sx = cam.vw > 1 ? cw / cam.vw : (cam.zoom || 1);
      const sy = cam.vh > 1 ? ch / cam.vh : sx;
      const toScreen = (wx, wy) => ({
        x: (wx - cam.x) * sx + cw / 2,
        y: (wy - cam.y) * sy + ch / 2,
      });
      status = `cam ${cam.x.toFixed(0)},${cam.y.toFixed(0)} zoom ${cam.zoom.toFixed(2)} vw ${cam.vw.toFixed(0)} vh ${cam.vh.toFixed(0)} sx ${sx.toFixed(3)} rig:${rig ? 'Y' : 'N'} ${mobStatus} | fps ${fpsEma.toFixed(0)} cyc ${cycleMs.toFixed(0)}ms drawn ${drawnCount} age ${snapCurr ? Math.round(performance.now() - snapCurr.time) : -1}ms${srvSP ? ` srv mobs ${srvSP.mobsMs}ms sim ${srvSP.simulatedMobs}` : ''}`;
      statusColor = '#00ff88';

      // Dump raw renderer floats to locate the real viewport/scale fields.
      if (params.has('overlaydump')) {
        const v = memViews();
        const renderer = v.u32(WORLD_BASE + WORLD_RENDERER_OWNER) + RENDERER_OWNER_OFFSET;
        ctx.fillStyle = 'rgba(0,0,0,0.75)';
        ctx.fillRect(0, 40, cw, 130);
        ctx.fillStyle = '#ffffff'; ctx.font = '700 13px monospace';
        for (let row = 0; row < 6; row++) {
          const vals = [];
          for (let k = 0; k < 8; k++) vals.push(v.f32(renderer + row * 32 + k * 4).toFixed(1));
          ctx.fillText(`+${(row * 32).toString().padStart(3)}: ` + vals.join('  '), 10, 60 + row * 18);
        }
      }
      // Alignment grid: world tile lines (512u).
      ctx.strokeStyle = 'rgba(0,255,120,0.4)';
      ctx.lineWidth = 1;
      const halfW = cw / 2 / sx, halfH = ch / 2 / sy;
      for (let wx = Math.floor((cam.x - halfW) / TILE) * TILE; wx <= cam.x + halfW; wx += TILE) {
        const x = toScreen(wx, cam.y).x;
        ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, ch); ctx.stroke();
      }
      for (let wy = Math.floor((cam.y - halfH) / TILE) * TILE; wy <= cam.y + halfH; wy += TILE) {
        const y = toScreen(cam.x, wy).y;
        ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(cw, y); ctx.stroke();
      }

      // Server-driven bees: the native client excludes honey_garden mobs from
      // its projection, so this overlay draws their sprite + health bar +
      // damage numbers + hit flash from /world/test/state data.
      pollMobs(time);
      // UI probe: dump words around the inventory/transition globals so we can
      // identify the "screen open" flag (?overlayui=1). Compare closed vs open
      // and wire suppression: bees must not draw over inventory/shop screens.
      if (params.has('overlayui')) {
        const v = memViews();
        if (v) {
          const hex = (addr, n) => {
            const w = [];
            for (let i = 0; i < n; i++) w.push(v.u32(addr + i * 4).toString(16).padStart(8, '0'));
            return w.join(' ');
          };
          status = 'INV[' + hex(5650824, 8) + '] TR[' + hex(5455692, 4) + '] ' + mobStatus;
          statusColor = '#ff88ff';
        }
      }
      drawMobs(time, toScreen, sx);
    } catch (e) {
      status = 'ERROR: ' + e.message; statusColor = '#ff4444';
    }
  }

  // Make sure the "Game" font (Ubuntu Bold) is ready before the first text render,
  // and log whether it actually loaded (vs. a fallback) — check DevTools console.
  if (document.fonts && document.fonts.load) {
    document.fonts.load('700 13px Game')
      .then(() => console.info('[overlay] Game font loaded:', document.fonts.check('700 13px Game')))
      .catch(() => console.warn('[overlay] Game font failed to load; using fallback'));
  }

  // Kick off: load rig, then start the render loop.
  loadRig().finally(() => requestAnimationFrame(frame));
})();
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
    W: 68,
    H: 5.5,
    NAME_SIZE: 9.5,
    RARITY_SIZE: 8.5,
    FAMILY: 'Game, sans-serif',
    NAME_STROKE: 1.7,
    RARITY_STROKE: 1.5,
    BAR_STROKE: 0.55,
    GAP_SPRITE_TO_NAME: 3,
    GAP_NAME_TO_HP: 2,
    GAP_HP_TO_RARITY: 1.5,
    NAME_LINE_H: 9,
    RARITY_LINE_H: 8,
  };

  // LIVE TUNING via URL — no more code-change ping-pong. Any positive number
  // in the URL overrides the default above. Example:
  //   ?hudH=6&hudname=10&hudrar=8.5&hudg2=3&hudg3=3&hudbs=0.6
  // Dial them live, then tell me the final numbers and they become the defaults.
  const HUD_KNOBS = {
    W: 'hudw', H: 'hudh', NAME_SIZE: 'hudname', RARITY_SIZE: 'hudrar',
    NAME_STROKE: 'hudns', RARITY_STROKE: 'hudrs', BAR_STROKE: 'hudbs',
    GAP_SPRITE_TO_NAME: 'hudg1', GAP_NAME_TO_HP: 'hudg2', GAP_HP_TO_RARITY: 'hudg3',
    NAME_LINE_H: 'hudnl', RARITY_LINE_H: 'hudrl',
  };
  for (const k in HUD_KNOBS) {
    const v = parseFloat(params.get(HUD_KNOBS[k]));
    if (Number.isFinite(v) && v > 0) HUD[k] = v;
  }

  // Filled by drawHud when ?huddebug is on, so the debug panel can show the
  // REAL per-mob numbers (scale s, resulting font px, stroke px) on your frame.
  let hudDbgSample = null;

  // The mob HUD scales with the mob's ON-SCREEN size, exactly like the native
  // client's mob HUD (it grows when zoomed in, shrinks when zoomed out).
  // scale = (R * sx) / HUD_SCALE_REF_PX, where R*sx is the mob's on-screen
  // radius. HUD_SCALE_REF_PX is the on-screen radius at which the HUD renders
  // at its base size (the HUD block's W/H/font values). Bigger HUD block =
  // bigger plates; this constant sets where "base size" kicks in.
  const HUD_SCALE_REF_PX = 17;
  // Anchor the nameplate below the sprite's bottom edge, lifted past the wings
  // (they extend below the body circle), so text never overlaps them.
  // 1.4 (was 1.25): soldier/queen sprites have antennae, stingers and heads
  // that extend BEYOND the body radius; at 1.25 they rotated over the name.
  const HUD_SPRITE_LIFT = 1.5;

  // In-game style mob HUD, anchored BELOW the mob's bottom edge, stacked down:
  //   Name (from the bar's LEFT edge) -> HP capsule -> Rarity (bar's RIGHT edge).
  //   Text is drawn DIRECTLY per-frame at the exact scale (crisp at any zoom,
  //   like the native client); the HP fill is dynamic. Drawn before the sprite,
  //   so the mob renders on top.

  function drawHud(p, rScreen, scale, hud) {
    const s = scale || 1;
    const snap = (v) => Math.round(v * curDpr) / curDpr;
    const px = snap(p.x);
    // Anchor below the sprite's bottom edge, lifted past the wings so the
    // nameplate never overlaps them at any zoom.
    const baseY = snap(p.y + rScreen * HUD_SPRITE_LIFT);

    const rar = rarityAt(hud.rarity, hud.gender);
    // Measure name/rarity so the HP bar SPANS them: the bar is at least as wide
    // as the text, so the left-aligned name and right-aligned rarity sit exactly
    // on the bar's edges (like the native client) instead of overflowing a
    // fixed-width bar and looking desynced.
    const nameFont = '700 ' + (HUD.NAME_SIZE * s) + 'px ' + HUD.FAMILY;
    const rarFont = '700 ' + (HUD.RARITY_SIZE * s) + 'px ' + HUD.FAMILY;
    ctx.font = nameFont;
    const nameW = ctx.measureText(hud.name).width;
    ctx.font = rarFont;
    const rarW = ctx.measureText(rar[0]).width;
    const bw = snap(Math.max(HUD.W * s, nameW, rarW));
    const bh = snap(HUD.H * s);
    const rad = bh * 0.45;
    if (params.has('huddebug')) {
      hudDbgSample = { s, nameFont: HUD.NAME_SIZE * s, nameStroke: HUD.NAME_STROKE * s, rarFont: HUD.RARITY_SIZE * s };
    }

    // Clean slate: no leftover alpha/shadow/filter from other draws.
    ctx.save();
    ctx.globalAlpha = 1;
    ctx.shadowBlur = 0;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 0;
    if ('filter' in ctx) ctx.filter = 'none';
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    // 1 + 3. Name + Rarity drawn DIRECTLY every frame at the exact scale `s`
    // via strokeText/fillText. These rasterize at the current canvas resolution,
    // so glyphs stay crisp at ANY zoom — no baked-cache drawImage resampling that
    // softened them whenever the quantized (1/16) cache scale didn't match the
    // exact scale. Same principle as the native client (draws text per-frame).
    // Native alignment: name runs from the bar's LEFT edge rightward, rarity is
    // pinned to the bar's RIGHT edge.
    const barLeft = px - bw / 2;
    const barRight = px + bw / 2;
    const nameY = baseY + HUD.GAP_SPRITE_TO_NAME * s;
    const rarY = baseY
      + (HUD.GAP_SPRITE_TO_NAME + HUD.NAME_LINE_H + HUD.GAP_NAME_TO_HP) * s
      + bh + HUD.GAP_HP_TO_RARITY * s;

    ctx.textBaseline = 'top';
    // Name — anchored to the bar's left edge, running right.
    ctx.font = nameFont;
    ctx.lineWidth = HUD.NAME_STROKE * s;
    ctx.strokeStyle = '#101010';
    ctx.fillStyle = '#FFFFFF';
    ctx.textAlign = 'left';
    ctx.strokeText(hud.name, barLeft, nameY);
    ctx.fillText(hud.name, barLeft, nameY);
    // Rarity — anchored to the bar's right edge.
    ctx.font = rarFont;
    ctx.lineWidth = HUD.RARITY_STROKE * s;
    ctx.strokeStyle = '#141414';
    ctx.fillStyle = rar[1];
    ctx.textAlign = 'right';
    ctx.strokeText(rar[0], barRight, rarY);
    ctx.fillText(rar[0], barRight, rarY);

    // 2. HP bar — native three-layer style: dark contour (#241c10, near-black
    //    rim for a crisp edge), bright lime core (#75dd34) with a darker top
    //    shade band (#759c30) and bottom shade
    //    band (#79ae31), plus a white "damage trail" that lags behind so hits
    //    drain out instead of snapping.
    const bx = snap(px - bw / 2);
    const by = snap(baseY + (HUD.GAP_SPRITE_TO_NAME + HUD.NAME_LINE_H + HUD.GAP_NAME_TO_HP) * s);
    const frac = Math.max(0, Math.min(1, hud.maxHp > 0 ? hud.hp / hud.maxHp : 0));
    const trailFrac = hud.trail !== undefined
      ? Math.max(0, Math.min(1, hud.trail / hud.maxHp)) : frac;

    ctx.fillStyle = 'rgba(20, 20, 20, 0.85)';
    capsule(bx, by, bw, bh, rad);
    ctx.fill();

    // Damage trail (white ghost): only the part beyond the current fill shows.
    if (trailFrac > frac + 0.002) {
      ctx.fillStyle = 'rgba(255, 244, 240, 0.9)';
      const tw = Math.max(bh, bw * trailFrac);
      capsule(bx, by, tw, bh, rad);
      ctx.fill();
    }

    // Three-layer fill. Clipped to the pill path so the horizontal shade bands
    // follow the rounded shape and cut off cleanly at the current health width
    // (no artifacts at partial HP). One clip + three fillRects — cheap.
    if (frac > 0) {
      const fillW = Math.max(Math.min(bh, bw), bw * frac);
      ctx.save();
      ctx.translate(bx, by);
      capsule(0, 0, fillW, bh, rad);
      ctx.clip();
      ctx.fillStyle = '#759c30';                 // top shade band
      ctx.fillRect(0, 0, fillW, bh * 0.2);
      ctx.fillStyle = '#75dd34';                 // bright core
      ctx.fillRect(0, bh * 0.2, fillW, bh * 0.6);
      ctx.fillStyle = '#79ae31';                 // bottom shade band
      ctx.fillRect(0, bh * 0.8, fillW, bh * 0.2);
      ctx.restore();
    }

    // Olive outer contour. Width snapped to WHOLE device pixels (round to the
    // nearest integer device-pixel width, min 1): a fractional stroke width
    // (e.g. 1.68px) spreads across two pixel rows via antialiasing and reads
    // as a soft edge; a whole-pixel width rasterizes with a crisp border.
    ctx.lineWidth = Math.max(1, Math.round(HUD.BAR_STROKE * s * curDpr)) / curDpr;
    // Dark contour like the native HUD: on the yellow honeycomb the old olive
    // #7f682f read as low-contrast/soft; a near-black rim makes the capsule
    // edge crisp and "sealed" at any zoom.
    ctx.strokeStyle = '#241c10';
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
  // Client type 3 (ladybug) is intentionally absent: real ladybugs are drawn by
  // the native client, not the overlay. The rest are re-skinned ant mobs.
  const BEE_BY_CLIENT_TYPE = { 5: 'baby', 6: 'worker', 7: 'soldier', 8: 'queen', 40: 'egg' };
  const BEE_LABEL = {
    baby: 'Baby Bee', worker: 'Worker Bee', soldier: 'Soldier Bee',
    lady: 'Lady Bee', queen: 'Queen Bee', egg: 'Bee Egg',
  };
  const BEE_FEMALE = { lady: true };
  const POLL_MS = 33;
  const RENDER_BUF_MS = 80;     // render this far in the past (small interp window; the lowpass below does the smoothing)
  // Diagnostic: ?ovmobs=0 skips the overlay mob layer entirely, so we can see
  // what the native client renders underneath (the server's honey_garden mobs
  // use existing client mob types, so the client draws them itself).
  const NO_MOBS = new URLSearchParams(location.search).get('ovmobs') === '0';
  const DEATH_MS = 420;
  const FACING_OFFSET = 0;      // tune if a rig's default heading isn't +x

  let snapPrev = null;          // { time, list: Map(key -> mob) }
  let snapCurr = null;          // { time, list: Map(key -> mob) }
  let overlayMapId = null;      // mapId of the world the overlay is polling
  let lastPoll = 0;
  let mobStatus = '';
  // Server-clock interpolation timebase. The endpoint reports simMs = the world
  // simulation clock at which the positions were captured. Arrival time carries
  // variable serialize+transfer latency, which jittered the interpolation
  // timebase. We track simOffset (the client<->server clock offset) with a fast
  // EMA of (arrival - simMs) so the render point stays ~RENDER_BUF_MS behind the
  // newest snapshot — in the smooth-interpolation zone. A fast EMA (vs. the old
  // window-max) lets a one-off slow poll (GC/parse) decay within a sample or two
  // instead of dragging mobs into the past for the whole window. Capped, and
  // snapped on first sample / big clock jumps so it is correct immediately.
  let simOffset = 0;
  const latBuf = [];
  const SIM_OFFSET_CAP = 300;
  const prevHp = new Map();
  const flashUntil = new Map();
  const dispHp = new Map();    // key -> displayed HP, eases toward the real value
  const trailHp = new Map();   // key -> lagging "damage trail" HP (drains slower)
  const facing = new Map();     // key -> radians, kept while a bee is idle
  const vel = new Map();        // key -> {vx,vy} world units/sec at newest snapshot
  const smoothV = new Map();    // key -> {vx,vy} smoothed velocity for facing
  const filtPos = new Map();    // key -> {x,y} lowpass-filtered world position (SecretProject smoothness port)
  const hist = [];              // last 8 tick-stamped snapshots {t, list, vel} for Hermite interpolation
  const ZERO_V = { vx: 0, vy: 0 }; // shared zero velocity (avoids per-frame allocs)
  const floaters = [];          // damage numbers
  const deaths = [];            // fading death ghosts

  // Polling runs in a Web Worker when the page allows it: the /world/test/state
  // payload is ~0.5 MB and JSON-parsing it on the main thread every 50 ms was a
  // jank source. The worker sends only the compact mob list; if Worker creation
  // fails (CSP etc.) pollMobs falls back to main-thread polling below.
  const MOB_WORKER_SRC = (url, heavy) => `
    const U = ${JSON.stringify(url)};
    const H = ${JSON.stringify(heavy)};
    const FAST_POLL = ${POLL_MS};      // 33ms when player is in honey_garden
    const SLOW_POLL = 1000;            // 1s when player is elsewhere (garden, etc.)
    let busy = false;
    let pollInterval = FAST_POLL;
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
          let sim = null;
          if (Array.isArray(data.worlds) && data.worlds.length &&
              Array.isArray(data.worlds[0].mobs)) {
            // Lightweight /world/overlay/mobs shape.
            world = data.worlds.find((w) => w && w.player) || null;
            if (world) {
              mobs = world.mobs;
              sp = { mobsMs: world.mobsMs, simulatedMobs: world.simulatedMobs };
              // Server simulation clock for these positions (ms). Null on old
              // servers; the overlay then falls back to arrival-time stamps.
              sim = typeof world.simMs === 'number' && isFinite(world.simMs)
                ? world.simMs : null;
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
          // Adaptive polling: fast (33ms) only when player is in honey_garden
          // with actual mobs to draw; slow (1s) everywhere else. This prevents
          // 30 HTTP req/s + JSON parse + postMessage every 33ms when the overlay
          // has nothing to do (e.g. player standing in garden).
          const inHoneyGarden = world && world.mapId === 'honey_garden';
          pollInterval = inHoneyGarden ? FAST_POLL : SLOW_POLL;
          postMessage({ mobs, world: !!world, mapId: world && world.mapId ? world.mapId : null, t: performance.now(), sp, sim });
        } catch (err) { /* keep polling */ }
        busy = false;
      }
      // Recursive setTimeout (not setInterval): a slow 0.5 MB serialize+parse
      // must never stack overlapping polls into a feedback loop.
      setTimeout(tick, pollInterval);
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
      wk.onmessage = (ev) => applySnapshot(ev.data.mobs, ev.data.world, ev.data.t, ev.data.sp, ev.data.sim, ev.data.mapId);
      wk.onerror = () => { mobWorker = null; };
      mobWorker = wk;
    } catch { mobWorker = null; }
  }

  // mobsRaw: [{ k, t(client type), x, y, r, hp, mx, rad }] from worker or fallback.
  // sim: server simulation clock (ms) for these positions, or null on old servers.
  function applySnapshot(mobsRaw, worldPresent, t, sp, sim, mapId) {
    overlayMapId = worldPresent && mapId ? mapId : null;
    if (lastSnapMsgT) cycleMs = t - lastSnapMsgT;
    lastSnapMsgT = t;
    srvSP = sp || null;
    if (!worldPresent) {
      snapPrev = null; snapCurr = null;
      prevHp.clear(); flashUntil.clear(); facing.clear();
      mobStatus = 'not in honey_garden';
      return;
    }
    // Interpolation timebase: server simulation clock when available, arrival
    // time otherwise. `stamp` is what history/velocity/snapCurr all key on, so
    // interpolation runs against the server clock instead of jittery arrival time.
    let stamp = t;
    if (typeof sim === 'number' && isFinite(sim)) {
      stamp = sim;
      latBuf.push(t - sim);
      if (latBuf.length > 12) latBuf.shift();
      const instOffset = t - sim;
      // Follow the client<->server clock offset with a fast EMA instead of the
      // window MAX. The max held one slow poll (GC/parse spike) for ~12 samples,
      // dragging the render point into the past and freezing/stuttering mobs
      // until the spike aged out. The EMA keeps the render point ~RENDER_BUF_MS
      // behind the newest snapshot (smooth-interpolation zone) and lets a spike
      // decay within a sample or two. Snap on the first sample and on large clock
      // jumps (world restart) so the render point is correct immediately.
      if (latBuf.length <= 1 || Math.abs(instOffset - simOffset) > 250) {
        simOffset = instOffset;
      } else {
        simOffset = simOffset * 0.6 + instOffset * 0.4;
      }
      if (simOffset > SIM_OFFSET_CAP) simOffset = SIM_OFFSET_CAP;
      // World restart rewinds the sim clock: drop stale samples so interpolation
      // never mixes old and new epoch.
      if (hist.length && stamp < hist[hist.length - 1].t) {
        hist.length = 0;
        vel.clear();
        smoothV.clear();
      }
    } else {
      simOffset = 0;
    }
    const nextList = new Map();
    for (const e of mobsRaw) {
      const bee = BEE_BY_CLIENT_TYPE[e.t];
      if (!bee) continue;
      nextList.set(e.k, { bee, x: e.x, y: e.y, rarity: e.r, hp: e.hp, maxHp: e.mx, radius: e.rad });
    }
    // Velocities for dead-reckoning AND Hermite tangents: (newest - previous) / dt
    // on the same timebase as the stamps. The server sim clock advances in 50 ms
    // tick steps while the worker polls every ~33 ms, so consecutive samples often
    // carry the SAME stamp (identical positions). Pushing those duplicates creates
    // zero-span segments, and dt=0 zeroes every velocity — the resulting knots get
    // half-speed entry / overshooting exit tangents, which makes fast aggroed mobs
    // visibly lurch back and forth. Fix: carry the previous velocity forward on a
    // same-tick repeat, and only push strictly newer stamps into the history.
    const prevSnap = snapCurr;
    const dt = prevSnap ? (stamp - prevSnap.time) / 1000 : 0;
    const snapVel = new Map();
    for (const [key, m] of nextList) {
      const pm = prevSnap && prevSnap.list.get(key);
      let v;
      if (pm && dt > 0) v = { vx: (m.x - pm.x) / dt, vy: (m.y - pm.y) / dt };
      else if (pm) v = vel.get(key) || { vx: 0, vy: 0 };
      else v = { vx: 0, vy: 0 };
      vel.set(key, v);
      snapVel.set(key, v);
    }
    if (!hist.length || stamp > hist[hist.length - 1].t) {
      hist.push({ t: stamp, list: nextList, vel: snapVel });
      // 8 entries x 50 ms ticks = 350 ms of history: covers the 150 ms render
      // buffer plus tick staleness, so the render point always lands between two
      // real samples instead of clamping at the oldest one.
      while (hist.length > 8) hist.shift();
    }
    for (const key of Array.from(vel.keys())) if (!nextList.has(key)) vel.delete(key);
    for (const key of Array.from(smoothV.keys())) if (!nextList.has(key)) smoothV.delete(key);
    for (const key of Array.from(filtPos.keys())) if (!nextList.has(key)) filtPos.delete(key);
    for (const key of Array.from(dispHp.keys())) {
      if (!nextList.has(key)) { dispHp.delete(key); trailHp.delete(key); }
    }
    // Mobs that vanished since the last snapshot died -> spawn a death ghost that
    // keeps the facing it had at death (it fades out looking where it looked).
    if (snapCurr) {
      for (const [key, m] of snapCurr.list) {
        if (!nextList.has(key)) deaths.push({ x: m.x, y: m.y, bee: m.bee, rarity: m.rarity, radius: m.radius, born: t, ang: facing.get(key) || 0 });
      }
    }
    // Damage numbers + hit flash (the white "мерцание") on health loss.
    for (const [key, m] of nextList) {
      const was = prevHp.get(key);
      if (was !== undefined && m.hp < was) {
        floaters.push({ x: m.x, y: m.y, text: String(Math.max(1, Math.round(was - m.hp))), born: t, drift: Math.random() - 0.5 });
        flashUntil.set(key, t + 140);
      }
      prevHp.set(key, m.hp);
    }
    for (const key of Array.from(prevHp.keys())) if (!nextList.has(key)) prevHp.delete(key);
    snapPrev = snapCurr;
    snapCurr = { time: stamp, list: nextList };
    mobStatus = nextList.size + ' bee(s) fl:' + floaters.length;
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
        applySnapshot(mobs, !!world, now, data.world ? data.world.stepProfile : null, world ? 'honey_garden' : null);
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
    if (flash) ctx.filter = 'sepia(1) saturate(6) hue-rotate(-40deg) brightness(1.5)';
    ctx.translate(p.x, p.y);
    ctx.rotate(ang + FACING_OFFSET);
    for (const part of mobRig.parts) drawPart(part, 0, 0, s, flutter);
    ctx.restore();
    ctx.globalAlpha = 1;
    if ('filter' in ctx) ctx.filter = 'none';
  }

  function drawMobs(now, toScreen, sx) {
    if (NO_MOBS) return;
    // Death ghosts: a soft "poof" — the bee swells, tips over and drifts a
    // little upward while fading out, keeping the facing it had at death.
    for (let i = deaths.length - 1; i >= 0; i--) {
      const d = deaths[i];
      const age = now - d.born;
      if (age > DEATH_MS) { deaths.splice(i, 1); continue; }
      const t = age / DEATH_MS;
      const pop = 1 + 0.3 * (1 - Math.pow(1 - Math.min(1, t / 0.5), 2)); // swell to ~1.3
      const alpha = t < 0.25 ? 1 : Math.max(0, 1 - (t - 0.25) / 0.75);   // hold, then fade
      const spin = (d.ang || 0) + 0.5 * t;                               // gentle tip-over
      const lift = d.radius * 0.6 * (1 - Math.pow(1 - t, 2));            // ease-out float up
      drawBeeRig(d.bee, d.radius, d.x, d.y - lift, toScreen, sx * pop, spin, alpha, false, now);
    }
    if (snapCurr) {
    const vw = canvas.clientWidth, vh = canvas.clientHeight;
    drawnCount = 0;
    for (const [key, m] of snapCurr.list) {
      // Early-cull on the raw (un-interpolated) position: an offscreen mob skips
      // the Hermite interpolation, lowpass filter, facing smoothing and ALL drawing.
      // Honey Garden holds 371+ mobs but only ~30 are on screen, so this removes
      // the bulk of the per-frame math — the main CPU hog. Margin covers the mob's
      // on-screen radius + HUD so nothing pops at the edges.
      const cp = toScreen(m.x, m.y);
      if (cp.x < -150 || cp.x > vw + 150 || cp.y < -150 || cp.y > vh + 150) continue;
      // Hermite interpolation rendered RENDER_BUF_MS in the past: interpolating
      // (not extrapolating) between real snapshots is C1-smooth by construction
      // — no overshoot on chase curves, no catch-up lag, no snap-back. A small
      // safety lead past the newest snapshot covers poll-cycle stalls.
      // History stamps are server sim-clock ms, so the render point is expressed
      // on the same clock: (client now - calibrated offset) - buffer.
      let x = m.x, y = m.y;
      const rt = (now - simOffset) - RENDER_BUF_MS;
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
          const span = b.t - a.t;
          const u = span > 0 ? Math.max(0, Math.min(1, (rt - a.t) / span)) : 0;
          const h = span / 1000; // segment length in seconds
          // Cubic Hermite with velocity-aware tangents. Each stored velocity is
          // the one arriving at its snapshot, so the tangent at a knot is the
          // average of the incoming and outgoing segment velocities:
          //   at a: (va + vb)/2,  at b: (vb + vc)/2.
          // This is C1-continuous across knots and follows the steering curve
          // instead of cutting corners — the chase stutter comes from the old
          // linear lerp's velocity discontinuity at every snapshot boundary.
          const va = (a.vel && a.vel.get(key)) || ZERO_V;
          const vb = (b.vel && b.vel.get(key)) || ZERO_V;
          const cSnap = hist[i + 2];
          const vc = (cSnap && cSnap.vel && cSnap.vel.get(key)) || vb;
          const m0x = (va.vx + vb.vx) * 0.5, m0y = (va.vy + vb.vy) * 0.5;
          const m1x = (vb.vx + vc.vx) * 0.5, m1y = (vb.vy + vc.vy) * 0.5;
          const u2 = u * u, u3 = u2 * u;
          const h00 = 2 * u3 - 3 * u2 + 1, h10 = u3 - 2 * u2 + u;
          const h01 = -2 * u3 + 3 * u2, h11 = u3 - u2;
          x = h00 * pa.x + h10 * h * m0x + h01 * pb.x + h11 * h * m1x;
          y = h00 * pa.y + h10 * h * m0y + h01 * pb.y + h11 * h * m1y;
        }
      }
      // Low-pass filter — ported from SecretProject client/js/game_loop.js. The
      // interpolated world position is smoothed by an exponential filter (τ=0.12s)
      // and the sprite is drawn at the filter output DIRECTLY (no second catch-up
      // stage — that reintroduced micro-ticks). This single smoothing stage absorbs
      // render-point jitter and snapshot irregularity that Hermite alone can't.
      const fpK = 1 - Math.exp(-frameDt * 0.001 / 0.12);
      let fp = filtPos.get(key);
      if (!fp) { fp = { x, y }; filtPos.set(key, fp); }
      else {
        const ddx = x - fp.x, ddy = y - fp.y;
        // Snap (don't glide) when the filter lags far behind — a mob that was
        // culled off-screen and re-entered, or teleported. Otherwise its frozen
        // filter position would slide across the screen on re-entry: a visible
        // stutter. 120u is ~2-3x the normal chase lag (~36-60u), so only real
        // jumps snap, never smooth on-screen movement.
        if (ddx * ddx + ddy * ddy > 14400) { fp.x = x; fp.y = y; }
        else { fp.x += ddx * fpK; fp.y += ddy * fpK; }
      }
      x = fp.x; y = fp.y;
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
      // HUD scales with the mob's ON-SCREEN size (R * sx), exactly like the
      // native client's mob HUD: it grows/shrinks with the sprite, so a far
      // camera never leaves a giant fixed plate over a tiny bee. Base size is
      // tuned so at the reference radius the plate ≈ the mob's diameter.
      const rScreen = R * sx;
      // Reverted to the corridor state the user approved: linear growth from
      // the on-screen radius, clamped to [0.75, 1.0].
      const hudScale = Math.max(0.75, Math.min(1.0, rScreen / HUD_SCALE_REF_PX));
      // Smooth HP: the coloured fill eases toward the real HP; a slower white
      // damage-trail lags behind so damage drains out gracefully (no snap).
      const easeFill = Math.min(1, frameDt * 0.010);
      const easeTrail = Math.min(1, frameDt * 0.004);
      let dh = dispHp.get(key);
      let th = trailHp.get(key);
      if (dh === undefined) { dh = m.hp; th = m.hp; }
      else { dh += (m.hp - dh) * easeFill; th += (m.hp - th) * easeTrail; }
      if (Math.abs(dh - m.hp) < 0.5) dh = m.hp;
      if (th < dh) th = dh;                       // trail never below the fill
      if (Math.abs(th - m.hp) < 0.5) th = m.hp;
      dispHp.set(key, dh);
      trailHp.set(key, th);
      drawHud(p, rScreen, hudScale, {
        name: BEE_LABEL[m.bee] || m.bee,
        rarity: m.rarity,
        gender: BEE_FEMALE[m.bee] ? 'f' : 'm',
        hp: dh, trail: th, maxHp: m.maxHp,
      });
      drawBeeRig(m.bee, R, x, y, toScreen, sx, ang, 1, now < (flashUntil.get(key) || 0), now);
    }
    }
    // Damage numbers drawn LAST so they sit on top of the mob sprites (red).
    ctx.textBaseline = 'middle';
    for (let i = floaters.length - 1; i >= 0; i--) {
      const f = floaters[i];
      const age = now - f.born;
      const LIFE = 700;
      if (age > LIFE) { floaters.splice(i, 1); continue; }
      const p = toScreen(f.x, f.y);
      const k = age / LIFE;
      const ease = 1 - Math.pow(1 - k, 3);
      const rise = ease * 44 * Math.max(sx, 0.5);
      const driftX = (f.drift || 0) * 26 * Math.max(sx, 0.5) * ease;
      const pop = 1 + 0.4 * Math.max(0, 1 - age / 110);
      const alpha = k < 0.6 ? 1 : Math.max(0, 1 - (k - 0.6) / 0.4);
      const size = Math.max(13, 16 * Math.min(sx, 1.5)) * pop;
      ctx.globalAlpha = alpha;
      ctx.font = '700 ' + size.toFixed(1) + 'px ' + HUD.FAMILY;
      ctx.textAlign = 'center';
      ctx.lineJoin = 'round';
      ctx.lineWidth = Math.max(3, size * 0.22);
      ctx.strokeStyle = '#181818';
      ctx.fillStyle = '#ff4633';
      const fx = p.x + driftX, fy = p.y - rise;
      ctx.strokeText(f.text, fx, fy);
      ctx.fillText(f.text, fx, fy);
      ctx.globalAlpha = 1;
    }
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
  }

  // Debug (?ovraw=1): draw the RAW server staircase — each mob's last snapshot
  // positions (no interpolation) as a red polyline + dots. If this path is
  // smooth/monotonic, the server positions and the render are faithful; if it
  // zigzags backward, the jitter is in the server-side positions themselves.
  function drawRawStaircase(toScreen) {
    if (!hist.length || !snapCurr) return;
    const vw = canvas.clientWidth, vh = canvas.clientHeight;
    ctx.save();
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(255,70,70,0.9)';
    ctx.fillStyle = 'rgba(255,70,70,0.95)';
    for (const key of snapCurr.list.keys()) {
      const pts = [];
      for (const h of hist) {
        const m = h.list.get(key);
        if (m) pts.push(toScreen(m.x, m.y));
      }
      if (pts.length < 2) continue;
      let vis = false;
      for (const p of pts) {
        if (p.x > -120 && p.x < vw + 120 && p.y > -120 && p.y < vh + 120) { vis = true; break; }
      }
      if (!vis) continue;
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
      ctx.stroke();
      for (const p of pts) ctx.fillRect(p.x - 1.5, p.y - 1.5, 3, 3);
    }
    ctx.restore();
  }

  // Map name under the minimap. The frozen client only labels its own embedded
  // maps, so the custom honey_garden map gets its label drawn here (top-right,
  // just below the minimap). Placement/scale are tunable constants.
  const MAP_LABEL = {
    text: 'Медовый Сад',
    size: 14,          // font px (smaller so it doesn't stick out over the map)
    rightMargin: 13,   // px from the right edge (aligns under the minimap)
    baselineY: 112,    // px from the top (lowered so it clears the minimap / tutorial popup)
  };
  function drawMapName(cw) {
    const m = MAP_LABEL;
    ctx.save();
    ctx.font = '700 ' + m.size + 'px Game, sans-serif';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'alphabetic';
    ctx.lineJoin = 'round';
    ctx.lineWidth = Math.max(3, m.size * 0.3);
    ctx.strokeStyle = 'rgba(15, 12, 6, 0.9)';
    const x = cw - m.rightMargin;
    ctx.strokeText(m.text, x, m.baselineY);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(m.text, x, m.baselineY);
    ctx.restore();
  }

  // The minimap expands when the pointer hovers over it; while it is expanded
  // it covers the spot where the map-name label sits, so we hide the label
  // whenever the pointer is over the minimap's home corner (top-right). The
  // hover box is an estimate of the minimap footprint — tune if it misfires.
  const MINIMAP_HOVER = { right: 175, top: 175 };
  let mouseOverMinimap = false;
  window.addEventListener('mousemove', (e) => {
    const cw = canvas.clientWidth || window.innerWidth;
    mouseOverMinimap = e.clientX > cw - MINIMAP_HOVER.right && e.clientY < MINIMAP_HOVER.top;
  });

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
      // Supersampling: default 4x for crisp text. Override INSTANTLY via the URL
      // without a code change — e.g. append ?ss=3 or ?ss=2 to roll back if 4x
      // hurts FPS in a crowd. Clamped to 1..5. curDpr = device scale for the HUD
      // text cache + pixel snapping, so it tracks this level automatically.
      const ssRaw = parseFloat(params.get('ss'));
      const ssLevel = Number.isFinite(ssRaw) ? Math.max(1, Math.min(5, ssRaw)) : 3;
      const devScale = Math.max(dpr, ssLevel);
      curDpr = devScale;
      const cw = canvas.clientWidth || window.innerWidth;
      const ch = canvas.clientHeight || window.innerHeight;
      const bw = Math.round(cw * devScale), bh = Math.round(ch * devScale);
      if (canvas.width !== bw || canvas.height !== bh) { canvas.width = bw; canvas.height = bh; }
      ctx.setTransform(devScale, 0, 0, devScale, 0, 0);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.clearRect(0, 0, cw, ch);

      // Map name under the minimap. The frozen client only labels its own
      // embedded maps, so the custom honey_garden map gets its label here.
      // Hidden while the pointer hovers the minimap (it expands and would
      // otherwise sit on top of the label).
      if (overlayMapId === 'honey_garden' && !mouseOverMinimap) drawMapName(cw);

      // Status line: hidden by default for a clean view; add ?dbg to show it.
      if (params.has('dbg')) {
        ctx.font = '700 16px monospace';
        ctx.fillStyle = statusColor;
        ctx.fillText('OVERLAY: ' + status, 10, 24);
      }

      // HUD debug panel (?huddebug): the REAL numbers on YOUR frame — canvas
      // resolution, dpr, and the per-mob scale s / font px / stroke px — so the
      // sharpness question is settled with facts, not guesses.
      if (params.has('huddebug')) {
        const ds = hudDbgSample;
        const lines = [
          'dpr=' + dpr + '   devScale(curDpr)=' + curDpr,
          'canvas buffer=' + canvas.width + 'x' + canvas.height + '   CSS=' +
            canvas.clientWidth + 'x' + canvas.clientHeight,
          'HUD  W=' + HUD.W + '  H=' + HUD.H + '  name=' + HUD.NAME_SIZE +
            '  rar=' + HUD.RARITY_SIZE,
          'gaps s/n/h/r=' + HUD.GAP_SPRITE_TO_NAME + '/' + HUD.GAP_NAME_TO_HP + '/' +
            HUD.GAP_HP_TO_RARITY + '   strokes n/r/bar=' + HUD.NAME_STROKE + '/' +
            HUD.RARITY_STROKE + '/' + HUD.BAR_STROKE,
          ds ? 'sample mob:  s=' + ds.s.toFixed(2) + '   name=' + ds.nameFont.toFixed(1) +
                'px CSS (' + (ds.nameFont * curDpr).toFixed(0) + 'px buffer)   stroke=' +
                ds.nameStroke.toFixed(2) + 'px'
             : 'sample mob:  (none drawn yet)',
        ];
        ctx.save();
        ctx.font = '13px monospace';
        ctx.fillStyle = 'rgba(0,0,0,0.72)';
        ctx.fillRect(8, 34, 600, lines.length * 18 + 12);
        ctx.fillStyle = '#7CFC00';
        for (let i = 0; i < lines.length; i++) ctx.fillText(lines[i], 14, 52 + i * 18);
        ctx.restore();
      }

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
      status = `cam ${cam.x.toFixed(0)},${cam.y.toFixed(0)} zoom ${cam.zoom.toFixed(2)} vw ${cam.vw.toFixed(0)} vh ${cam.vh.toFixed(0)} sx ${sx.toFixed(3)} rig:${rig ? 'Y' : 'N'} ${mobStatus} | fps ${fpsEma.toFixed(0)} cyc ${cycleMs.toFixed(0)}ms drawn ${drawnCount} age ${snapCurr ? Math.round(performance.now() - simOffset - snapCurr.time) : -1}ms off ${simOffset.toFixed(0)}ms${srvSP ? ` srv mobs ${srvSP.mobsMs}ms sim ${srvSP.simulatedMobs}` : ''}`;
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
      // Alignment grid: hidden by default; add ?grid to show world tile lines.
      if (params.has('grid')) {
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
      if (params.has('ovraw')) drawRawStaircase(toScreen);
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
// --- Settings-persistence debug instrumentation (dev) ---
// Shadows localStorage, captures the wasm linear memory and logs WebSocket
// frames for the settings command (43 = 0x2B). Everything is batched to
// /debug/log (served by tools/client/serve.mjs) so a manual click-spam
// session in a real browser can be analysed offline.
(() => {
  'use strict';
  if (window.__debugLogInstalled) return;
  window.__debugLogInstalled = true;
  const entries = [];
  const readLogAt = {};
  window.__debugLog = entries;
  // Per-page marker so multi-tab logs stay attributable.
  const pageId = Math.random().toString(36).slice(2, 8);
  window.__debugPageId = pageId;
  const cap = (value, max = 2000) => {
    const s = typeof value === 'string' ? value : String(value);
    return s.length > max ? s.slice(0, max) + '…(' + s.length + ')' : s;
  };
  function record(op, key, value, extra) {
    const item = { t: Date.now(), p: pageId, op, key: cap(key, 100) };
    if (value !== undefined) item.value = cap(value);
    if (extra) Object.assign(item, extra);
    if (entries.length > 8000) entries.splice(0, 2000);
    entries.push(item);
    // NOTE: no console.debug here — the game touches localStorage often and
    // console spam with DevTools open caused severe frame freezes.
  }
  record('page-load', location.href, String(performance.timeOrigin));
  // Read-only capture of the wasm memory instance (settings-defaults hunting:
  // dump the settings struct at boot vs after toggles to locate hardcoded
  // defaults and any write-on-change path).
  try {
    const wrap = (r) => {
      try {
        const ex0 = (r && r.instance && r.instance.exports) || null;
        for (const k0 in ex0 || {}) {
          if (ex0[k0] instanceof WebAssembly.Memory) {
            window.__wasmMemory = ex0[k0];
            record('wasm-memory', 'captured', String(ex0[k0].buffer.byteLength));
            break;
          }
        }
      } catch {}
      return r;
    };
    const oi = WebAssembly.instantiate;
    WebAssembly.instantiate = function (...a) { return oi.apply(this, a).then(wrap); };
    const os = WebAssembly.instantiateStreaming;
    if (os) WebAssembly.instantiateStreaming = function (...a) { return os.apply(this, a).then(wrap); };
    const OrigInstance = WebAssembly.Instance;
    function WrappedInstance(module, imports) {
      const inst = new OrigInstance(module, imports);
      try {
        const ex1 = (inst && inst.exports) || null;
        for (const k1 in ex1 || {}) {
          if (ex1[k1] instanceof WebAssembly.Memory) {
            window.__wasmMemory = ex1[k1];
            record('wasm-memory', 'captured-instance', String(ex1[k1].buffer.byteLength));
            break;
          }
        }
      } catch {}
      return inst;
    }
    WrappedInstance.prototype = OrigInstance.prototype;
    WebAssembly.Instance = WrappedInstance;
    // Address-writeback: localStorage key "persist_settings" = JSON {addr: value}.
    // After wasm capture, poll-write those addresses for 6s so saved checkbox
    // states (account-struct flags) survive reloads. Admin UI fills the key.
    try {
      // Tracked checkbox flag addresses (client 52618cae), discovered via
      // full-memory stable diff with all 8 checkboxes toggled at once:
      // 6245024, 6245042, 6245044, 6245046, 6245056, 6245070, 6245072,
      // 6245074 (keyboard movement). Persisted as raw bytes.
      const TRACKED = [
        6245024, 6245042, 6245044, 6245046, 6245052, 6245056, 6245062,
        6245064, 6245066, 6245068, 6245070, 6245072, 6245074,
      ];
      const loadCfg = () => {
        try { return JSON.parse(localStorage.getItem('persist_flags') || 'null') || {}; } catch { return {}; }
      };
      const saveCfg = (cfg) => {
        try { localStorage.setItem('persist_flags', JSON.stringify(cfg)); } catch {}
      };
      const writeCfg = (cfg) => {
        if (!window.__wasmMemory) return;
        const buf = new Uint8Array(window.__wasmMemory.buffer);
        for (const k of Object.keys(cfg)) {
          const addr = Number(k);
          if (addr >= 0 && addr < buf.length) buf[addr] = cfg[k] & 0xff;
        }
      };
      // Startup: re-apply saved flags for the first ~6s so the UI sees them.
      let ticks = 0;
      const iv = setInterval(() => {
        ticks++;
        if (ticks > 40) { clearInterval(iv); return; }
        writeCfg(loadCfg());
      }, 150);
      // Session mirror: when the user toggles a tracked flag, remember it.
      let last = null;
      setInterval(() => {
        if (!window.__wasmMemory) return;
        const buf = new Uint8Array(window.__wasmMemory.buffer);
        const cfg = loadCfg();
        let changed = false;
        for (const addr of TRACKED) {
          if (addr < buf.length) {
            const v = buf[addr] & 0xff;
            if (cfg[addr] === undefined) { cfg[addr] = v; changed = true; }
            else if (cfg[addr] !== v) { cfg[addr] = v; changed = true; }
          }
        }
        if (changed) saveCfg(cfg);
      }, 500);
    } catch {}
    const OrigMem = WebAssembly.Memory;
    function WrappedMemory(desc) {
      const mem = new OrigMem(desc);
      try {
        window.__wasmMemory = mem;
        record('wasm-memory', 'captured-memory', String(mem.buffer.byteLength));
      } catch {}
      return mem;
    }
    WrappedMemory.prototype = OrigMem.prototype;
    WebAssembly.Memory = WrappedMemory;
  } catch {}
  // Settings probe (read-only, console): locate the account-struct bytes that
  // hold the 8 checkbox states. With the Settings menu open:
  //   snap('a');  <click ONE checkbox>;  snap('b');  diff('a','b')
  // A real toggle shows up as one 0<->1 byte. Addresses are static for this
  // build; widen a snapshot with snap('wide', 5600000, 5700000).
  try {
    const probes = {};
    window.snap = (name, lo = 5650700, hi = 5662700) => {
      const mem = window.__wasmMemory;
      if (!mem) return console.warn('[probe] wasm memory not captured yet');
      probes[name] = { lo, hi, bytes: new Uint8Array(mem.buffer.slice(lo, hi)) };
      console.log('[probe] snapshot', name, lo + '..' + hi);
    };
    window.diff = (a, b) => {
      const A = probes[a], B = probes[b];
      if (!A || !B) return console.warn('[probe] unknown snapshot');
      const out = [];
      for (let i = 0; i < A.bytes.length; i++) {
        if (A.bytes[i] !== B.bytes[i]) out.push({ addr: A.lo + i, from: A.bytes[i], to: B.bytes[i] });
      }
      console.table(out);
      return out;
    };
    window.cacheInfo = () => {
      const v = localStorage.getItem('cached_account_data');
      if (!v) return console.log('[probe] no cached_account_data');
      let raw = '';
      try { raw = atob(v); } catch { return console.log('[probe] not base64, len', v.length); }
      console.log('[probe] cache length', raw.length, 'first40 =', raw.slice(0, 40));
      return raw;
    };
    window.accountReadyFlag = () => {
      const mem = window.__wasmMemory;
      return mem ? new Uint8Array(mem.buffer)[5662544] : undefined;
    };
  } catch {}
  // Capture the world-local adapter's observe events (http / socket-rejected).
  window.__worldObserve = (item) => {
    try { record('observe', item && item.kind, JSON.stringify(item).slice(0, 400)); } catch {}
  };
  // 1) localStorage proxy: log every read/write/delete on every key.
  try {
    const realLS = window.localStorage;
    const lsProxy = new Proxy(realLS, {
      get(target, prop) {
        if (prop === 'setItem') return (k, v) => { record('ls-set', k, v); return target.setItem(k, v); };
        if (prop === 'getItem') return (k) => { const r = target.getItem(k); record('ls-get', k, r); return r; };
        if (prop === 'removeItem') return (k) => { record('ls-remove', k); return target.removeItem(k); };
        if (prop === 'clear') return () => { record('ls-clear'); return target.clear(); };
        const v = Reflect.get(target, prop, target);
        // The frozen runtime reads its cache via plain property access. Only
        // log settings-related keys (the game reads florrio_lang/admin every
        // frame; logging those would flood the log), deduped per key.
        if (typeof prop === 'string' && /settings|cached_account/.test(prop)) {
          const now = Date.now();
          if (now - (readLogAt[prop] || 0) > 2000) {
            readLogAt[prop] = now;
            record('ls-read', prop, v === null || v === undefined ? '' : v);
          }
        }
        return typeof v === 'function' ? v.bind(target) : v;
      },
      set(target, prop, value) {
        if (typeof prop === 'string') { record('ls-assign', prop, value); }
        target[prop] = value;
        return true;
      },
      deleteProperty(target, prop) {
        if (typeof prop === 'string') record('ls-delete', prop);
        return Reflect.deleteProperty(target, prop);
      },
      ownKeys(target) { return Reflect.ownKeys(target); },
      getOwnPropertyDescriptor(target, prop) { return Reflect.getOwnPropertyDescriptor(target, prop); }
    });
    Object.defineProperty(window, 'localStorage', { get: () => lsProxy, configurable: true });
  } catch (e) { record('ls-proxy-fail', String(e)); }
  // 2) Capture the wasm linear memory so settings bytes can be located.
  try {
    const OrigMem = WebAssembly.Memory;
    function CapMem(desc) {
      const m = new OrigMem(desc);
      window.__wasmMemory = m;
      record('mem-captured', 'Memory', m.buffer.byteLength);
      return m;
    }
    CapMem.prototype = OrigMem.prototype;
    WebAssembly.Memory = CapMem;
    const grab = (r) => {
      try {
        const ex2 = (r && r.instance && r.instance.exports) || null;
        let mem = null;
        for (const k2 in ex2 || {}) {
          if (ex2[k2] instanceof WebAssembly.Memory) { mem = ex2[k2]; break; }
        }
        if (mem) { window.__wasmMemory = mem; record('mem-captured', 'instantiate', mem.buffer.byteLength); }
      } catch {}
      return r;
    };
    const origInst = WebAssembly.instantiate;
    WebAssembly.instantiate = function (...args) { return origInst.apply(this, args).then(grab); };
    const origStream = WebAssembly.instantiateStreaming;
    if (origStream) WebAssembly.instantiateStreaming = function (...args) { return origStream.apply(this, args).then(grab); };
  } catch (e) { record('mem-hook-fail', String(e)); }
  // Search the wasm memory for the decoded bytes of a base64 value.
  function scanMemory(value) {
    try {
      const mem = window.__wasmMemory;
      if (!mem || typeof value !== 'string' || value.length < 4 || value.length > 4096) return;
      const bytes = Uint8Array.from(atob(value), (c) => c.charCodeAt(0));
      if (bytes.length < 2 || bytes.length > 4096) return;
      const buf = new Uint8Array(mem.buffer);
      const offsets = [];
      outer: for (let i = 0; i <= buf.length - bytes.length; i++) {
        for (let j = 0; j < bytes.length; j++) if (buf[i + j] !== bytes[j]) continue outer;
        offsets.push(i);
        if (offsets.length >= 16) break;
      }
      if (offsets.length) record('mem-scan', 'decoded-at', offsets.join(','), { bytes: bytes.length });
    } catch {}
  }
  // 3) WebSocket frame logger: settings command 43 (0x2B) in both directions.
  try {
    const RealWS = window.WebSocket;
    const counts = { out: 0, in: 0 };
    const toHex = (data) => {
      if (data instanceof ArrayBuffer) data = new Uint8Array(data);
      if (ArrayBuffer.isView(data)) {
        const u = data instanceof Uint8Array ? data : new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
        let s = '';
        for (let i = 0; i < Math.min(u.length, 600); i++) s += u[i].toString(16).padStart(2, '0');
        return s + (u.length > 600 ? '…(' + u.length + ')' : '');
      }
      return cap(data, 600);
    };
    window.__joinLog = window.__joinLog || [];
    window.addEventListener('error', (e) => {
      window.__joinLog.push({ t: Date.now(), dir: 'error', msg: String(e.message),
        stack: String((e.error && e.error.stack) || '').slice(0, 600) });
    });
    window.addEventListener('unhandledrejection', (e) => {
      window.__joinLog.push({ t: Date.now(), dir: 'rejection', msg: String(e.reason).slice(0, 300) });
    });
    function LoggingWS(url, protocols) {
      record('ws-construct', 'url', String(url));
      const ws = protocols === undefined ? new RealWS(url) : new RealWS(url, protocols);
      const origSend = ws.send.bind(ws);
      ws.send = (data) => {
        try {
          counts.out++;
          const hex = toHex(data);
          if (hex.startsWith('2b')) record('ws-out', 'cmd43', hex);
          if (window.__joinLog) window.__joinLog.push({ t: Date.now(), dir: 'out',
            len: (data instanceof ArrayBuffer ? data.byteLength : (data && data.length) || 0),
            hex: hex.slice(0, 500) });
        } catch {}
        return origSend(data);
      };
      // Receive-side counting via a plain listener. NEVER override onmessage
      // with an accessor: Chrome dispatches events through the internal slot,
      // so shadowing the property silently breaks the game's own handler.
      ws.addEventListener('message', (ev) => {
        try {
          counts.in++;
          const hex = toHex(ev.data);
          if (hex.startsWith('2b')) record('ws-in', 'cmd43', hex);
          if (window.__joinLog) window.__joinLog.push({ t: Date.now(), dir: 'in',
            len: (ev.data instanceof ArrayBuffer ? ev.data.byteLength : (ev.data && ev.data.length) || 0),
            hex: hex.slice(0, 500) });
        } catch {}
      });
      ws.addEventListener('close', () => { if (window.__joinLog) window.__joinLog.push({ t: Date.now(), dir: 'close' }); });
      ws.addEventListener('error', () => { if (window.__joinLog) window.__joinLog.push({ t: Date.now(), dir: 'wserr' }); });
      return ws;
    }
    LoggingWS.prototype = RealWS.prototype;
    for (const k of ['CONNECTING', 'OPEN', 'CLOSING', 'CLOSED']) LoggingWS[k] = RealWS[k];
    window.WebSocket = LoggingWS;
    setInterval(() => record('ws-counts', 'frames', JSON.stringify(counts)), 5000);
  } catch (e) { record('ws-hook-fail', String(e)); }
  // 4) Batched exfiltration to the debug log endpoint.
  function flush() {
    if (!entries.length) return;
    const batch = entries.splice(0, 300);
    try {
      fetch('/debug/log', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(batch)
      }).catch(() => {});
    } catch {}
  }
  setInterval(flush, 700);
  window.addEventListener('pagehide', flush);
  window.addEventListener('beforeunload', flush);
})();

// The derived JS calls these two functions at its existing network bridges.
// These functions never fabricate a response or change a message payload.
(() => {
  'use strict';
  if (window.__worldLocal) throw new Error('World local adapter already installed');
  const local = new URL(window.location.href);
  if (!['http:', 'https:'].includes(local.protocol)) {
    throw new Error('World local adapter requires HTTP or HTTPS');
  }
  // Apply before the frozen runtime reads its tutorial state.
  window.localStorage?.setItem('florrio_tutorial', 'complete');
  // Settings cache seed: the runtime only treats its settings as "full" when
  // a florrio_settings cache exists, and only persists menu changes when the
  // settings are full. Seed the cache (original-site value) on first run so
  // the read path activates and later toggles can be persisted.
  try {
    if (!window.localStorage.getItem('florrio_settings')) {
      window.localStorage.setItem('florrio_settings', 'AgAAAAABA==');
    }
  } catch {}
  const log = [];
  let pendingDiscovery,
    attempts = 0;
  function discoveryStatus(value) {
    const status = window.document?.getElementById('local-network-status');
    if (!status) return;
    status.textContent = value;
    status.hidden = !value;
  }
  function observe(event) {
    const item = Object.freeze({ time: performance.now(), ...event });
    if (log.length < 2048) log.push(item);
    window.__worldObserve?.(item);
  }
  function http(value) {
    const url = new URL(value, local);
    let route;
    if (url.origin === 'https://api.n.m28.io') {
      if (
        /^\/endpoint\/(?:florrio-map-[0-9]-green|latency)\/findEach\/$/.test(url.pathname) ||
        /^\/server\/[a-zA-Z0-9_-]{1,64}\/?$/.test(url.pathname)
      ) {
        route = '/world/discovery' + url.pathname + url.search;
      }
    }
    const result = route ? new URL(route, local).href : value;
    if (route && !route.includes('/endpoint/latency/')) {
      attempts = pendingDiscovery === route ? attempts + 1 : 1;
      pendingDiscovery = route;
      if (attempts >= 2) discoveryStatus('Local world connection unavailable. Retrying discovery…');
    }
    observe({ kind: 'http', original: value, mapped: result });
    return result;
  }
  function socket(value) {
    const url = new URL(value);
    let id;
    if (
      ['ws:', 'wss:'].includes(url.protocol) &&
      url.pathname === '/' &&
      !url.search &&
      !url.hash &&
      !url.username &&
      !url.password &&
      (!url.port || url.port === '443')
    ) {
      const match = /^([a-zA-Z0-9_-]{1,64})\.s\.m28n\.net$/.exec(url.hostname);
      if (match) id = match[1];
      if (url.protocol === 'ws:' && url.hostname === '127.0.0.1' && url.port === '443')
        id = 'world-map-0';
    }
    if (!id) {
      observe({ kind: 'socket-rejected', original: value });
      throw new Error(`Unsupported World socket URL: ${url.hostname}`);
    }
    const mapped = new URL('/world/socket/' + encodeURIComponent(id), local);
    if (id !== 'world-latency') {
      pendingDiscovery = undefined;
      attempts = 0;
      discoveryStatus('');
    }
    mapped.protocol = local.protocol === 'https:' ? 'wss:' : 'ws:';
    observe({ kind: 'socket', original: value, mapped: mapped.href });
    return mapped.href;
  }
  Object.defineProperty(window, '__worldNetworkLog', { value: log });
  Object.defineProperty(window, '__worldLocal', { value: Object.freeze({ http, socket }) });
})();

// --- In-game admin panel (florr.io-styled overlay on the frozen client) ---
// Floating ADMIN button + panel; talks to /world/admin/* (IP-gated server-side).
// Custom searchable dropdowns; clickable accounts; no coordinate fields.
(() => {
  'use strict';
  if (window.__adminPanel) return;
  window.__adminPanel = true;
  // The game's client.js installs a capture-phase window keydown handler that
  // calls preventDefault() on every key unless the target is its own .textInput
  // element. That blocks typing in every admin field (search, nickname, count).
  // local.js loads before client.js, so this capture listener runs first;
  // stopping it here keeps the game's handler from preventing the default
  // action, so characters actually reach the focused admin input.
  window.addEventListener('keydown', (e) => {
    const t = e.target;
    if (t && t.closest && (t.closest('#adminPanel') || t.closest('.dd-pop'))) {
      e.stopImmediatePropagation();
    }
  }, true);
  const MOB_STR = 'rock:Rock|cactus:Cactus|ladybug:Ladybug|bee:Bee|ant_baby:Baby Ant|ant_worker:Worker Ant|ant_soldier:Soldier Ant|ant_queen:Queen Ant|ant_hole:Ant Hole|beetle:Beetle|hornet:Hornet|centipede:Centipede|centipede_evil:Evil Centipede|centipede_desert:Desert Centipede|square:Square|ladybug_dark:Dark Ladybug|ladybug_shiny:Shiny Ladybug|spider:Spider|scorpion:Scorpion|fire_ant_soldier:Soldier Fire Ant|fire_ant_burrow:Fire Ant Burrow|sandstorm:Sandstorm|bubble:Bubble|bumble_bee:Bumble Bee|shell:Shell|starfish:Starfish|crab:Crab|jellyfish:Jellyfish|digger:Digger|sponge:Sponge|leech:Leech|dandelion:Dandelion|fire_ant_baby:Baby Fire Ant|fire_ant_worker:Worker Fire Ant|fire_ant_queen:Queen Fire Ant|ant_egg:Ant Egg|fire_ant_egg:Fire Ant Egg|fly:Fly|leafbug:Leafbug|mantis:Mantis|termite_baby:Baby Termite|termite_worker:Worker Termite|termite_soldier:Soldier Termite|termite_overmind:Termite Overmind|termite_mound:Termite Mound|termite_egg:Termite Egg|bush:Bush|roach:Roach|moth:Moth|firefly:Firefly|beetle_hel:Hel Beetle|wasp:Wasp|spider_hel:Hel Spider|centipede_hel:Hel Centipede|wasp_hel:Hel Wasp|trader:Trader (NPC)|gambler:Gambler|oracle:Oracle (NPC)|firefly_magic:Magic Firefly|titan:Titan (BOSS)|beetle_nazar:Nazar Beetle|worm:Worm|mecha_flower:Mecha Flower|wasp_mecha:Mecha Wasp|spider_mecha:Mecha Spider|crab_mecha:Mecha Crab|assembler:Assembler|barrel:Barrel|beetle_mummy:Mummy Beetle|beetle_pharaoh:Pharaoh Beetle|tomb:Tomb|silverfish:Silverfish|garbage:Garbage|ant_soldier_diver:Diver Ant|ghost:Ghost';
  const PETAL_STR = '1:Basic|2:Light|3:Rock|4:Square|5:Rose|6:Stinger|7:Iris|8:Wing|9:Missile|10:Grapes|11:Cactus|12:Faster|13:Bubble|14:Pollen|15:Dandelion|16:Egg (beetle)|17:Antennae|18:Heavy|19:Yin Yang|20:Web|21:Honey|22:Leaf|23:Salt|24:Rice|25:Corn|26:Sand|27:Pincer|28:Yucca|29:Magnet|30:Yggdrasil|31:Starfish|32:Pearl|33:Lightning|34:Jelly|35:Claw|36:Shell|37:Cutter|38:Dahlia|39:Uranium|40:Sponge|41:Soil|42:Fang|43:Third Eye|44:Peas|45:Stick|46:Clover|47:Powder|48:Air|49:Basil|50:Orange|51:Egg (ant)|52:Poo|53:Relic|54:Lotus|55:Bulb|56:Cotton|57:Carrot|58:Bone|59:Plank|60:Tomato|61:Mark|62:Rubber|63:Blood Stinger|64:Bur|65:Root|66:Ankh|67:Dice|68:Talisman|69:Battery|70:Amulet|71:Compass|72:Disc|73:Shovel|74:Coin|75:Chip|76:Card|77:Moon|78:Privet|79:Glass|80:Corruption|81:Orb|82:Blueberries|83:Magic Cotton|84:Magic Stinger|85:Magic Leaf|86:Magic Cactus|87:Magic Eye|88:Magic Missile|89:Magic Stick|90:Coral|91:Magic Bubble|92:Nazar|93:Mimic|94:Mjolnir|95:Mecha Missile|96:Wax|97:Golden Leaf|98:Cog|99:Monstera|100:Mecha Antennae|101:Laser|102:Domino|103:Bandage|104:Pharaoh Crown|105:Totem|106:Triangle|107:Electric Web|108:Sacrifice|109:Sawblade|110:Clay|111:Dust|112:Broccoli|113:Lentil|114:Dead Leaf|115:Splitter|116:Goggles|117:Bean|118:Champion Crown';
  const RAR_OPTS = [['0','Обычный'],['1','Необычный'],['2','Редкий'],['3','Эпический'],['4','Легендарный'],['5','Мифический'],['6','Ультра'],['7','Супер'],['8','Вечный'],['9','Уникальный']];
  const parse = (s) => s.split('|').map((x) => { const i = x.indexOf(':'); return [x.slice(0, i), x.slice(i + 1)]; });
  const MOBS = parse(MOB_STR);
  const PETALS = parse(PETAL_STR);

  const css = `
  #adminBtn{position:fixed;right:18px;bottom:18px;z-index:2147483000;display:flex;align-items:center;gap:9px;
    background:linear-gradient(180deg,#2b3a2e,#1a241c);color:#d7ffd7;border:2px solid #4caf50;border-radius:16px;
    padding:10px 18px;font:800 13px 'Segoe UI',system-ui;cursor:pointer;letter-spacing:.6px;
    box-shadow:0 4px 18px rgba(0,0,0,.5),0 0 12px rgba(76,175,80,.25),inset 0 1px 0 rgba(255,255,255,.1)}
  #adminBtn:hover{background:linear-gradient(180deg,#35492f,#212d23);transform:translateY(-1px)}
  #adminBtn .dot{width:10px;height:10px;border-radius:50%;background:#4caf50;box-shadow:0 0 10px #4caf50}
  #adminPanel{position:fixed;right:18px;bottom:66px;z-index:2147483001;width:340px;max-height:82vh;overflow-y:auto;
    background:linear-gradient(180deg,#1c242b,#151b21);color:#e6f5e6;border:2px solid #35493a;border-radius:18px;
    padding:16px;font:13px 'Segoe UI',system-ui;box-shadow:0 12px 44px rgba(0,0,0,.6);display:none}
  #adminPanel.open{display:block}
  #adminPanel h3{margin:0 0 12px;font-size:15px;color:#7cfc7c;display:flex;justify-content:space-between;align-items:center}
  #adminPanel h3 span{cursor:pointer;color:#8a9a8a;font-size:16px}
  #adminPanel .sec{border-top:1px solid #2a3a2e;margin-top:12px;padding-top:10px}
  #adminPanel .sec b{font-size:12px;color:#7cfc7c;text-transform:uppercase;letter-spacing:.5px}
  #adminPanel label{display:block;font-size:11px;color:#8fa58f;margin:8px 0 3px}
  #adminPanel input,#adminPanel button{font:inherit;padding:8px 10px;border-radius:10px;border:1px solid #35493a;
    background:#10161b;color:#e6f5e6;width:100%;box-sizing:border-box}
  #adminPanel input:focus{outline:none;border-color:#4caf50}
  #adminPanel button{background:linear-gradient(180deg,#4caf50,#3a8a3e);border:none;cursor:pointer;margin-top:10px;
    font-weight:700;color:#08130a;box-shadow:0 2px 8px rgba(76,175,80,.3)}
  #adminPanel button:hover{background:linear-gradient(180deg,#5bbf60,#459a49)}
  #adminPanel table{width:100%;border-collapse:collapse;font-size:12px;margin-top:6px}
  #adminPanel td,#adminPanel th{text-align:left;padding:4px 5px;border-bottom:1px solid #2a3a2e}
  #adminPanel th{color:#8fa58f}
  #adminPanel td.acc{cursor:pointer;color:#7cfc7c}
  #adminPanel .msg{font-size:11px;margin-top:8px;min-height:15px}
  #adminPanel .ok{color:#4caf50}#adminPanel .err{color:#ff8a80}
  .dd-face{display:flex;justify-content:space-between;align-items:center;padding:8px 10px;border-radius:10px;
    border:1px solid #35493a;background:#10161b;color:#e6f5e6;cursor:pointer;font-size:13px}
  .dd-face:hover{border-color:#4caf50}
  .dd-face .ph{color:#6a7a6a}
  .dd-face i{font-style:normal;color:#7cfc7c;font-size:10px}
  .dd-pop{position:fixed;z-index:2147483002;background:#121a20;border:1px solid #35493a;border-radius:12px;
    box-shadow:0 8px 30px rgba(0,0,0,.6);overflow:hidden;max-height:280px;display:flex;flex-direction:column}
  .dd-search{border:none;border-bottom:1px solid #2a3a2e;background:#0d1318;color:#e6f5e6;padding:8px 10px;font:inherit;outline:none}
  .dd-list{overflow-y:auto;max-height:240px}
  .dd-opt{padding:8px 12px;cursor:pointer;color:#cdeccd;font-size:13px}
  .dd-opt:hover{background:#1e2a22}
  .dd-opt.sel{background:#2a3f2e;color:#7cfc7c}
  .dd-opt.magic{color:#42e3f5}
  `;

  function closeAll() { document.querySelectorAll('.dd-pop').forEach((p) => (p.style.display = 'none')); }
  document.addEventListener('click', () => closeAll());

  function dd(host, initialOpts, searchable) {
    let opts = initialOpts;
    let value = null;
    const face = document.createElement('div');
    face.className = 'dd-face';
    const pop = document.createElement('div');
    pop.className = 'dd-pop';
    pop.style.display = 'none';
    let searchEl = null;
    const listEl = document.createElement('div');
    listEl.className = 'dd-list';
    if (searchable) {
      searchEl = document.createElement('input');
      searchEl.className = 'dd-search';
      searchEl.placeholder = 'поиск…';
      pop.appendChild(searchEl);
    }
    pop.appendChild(listEl);
    document.body.appendChild(pop);
    const labelOf = (v) => { const o = opts.find((x) => String(x[0]) === String(v)); return o ? o[1] : null; };
    function render() {
      const l = value != null ? labelOf(value) : null;
      face.innerHTML = l != null ? '<span>' + l + '</span><i>▼</i>' : '<span class="ph">— выбрать —</span><i>▼</i>';
    }
    function build(filter) {
      const f = (filter || '').toLowerCase();
      listEl.innerHTML = '';
      opts.filter((o) => !f || String(o[1]).toLowerCase().includes(f) || String(o[0]).toLowerCase().includes(f))
        .forEach((o) => {
          const it = document.createElement('div');
          it.className = 'dd-opt' + (String(o[0]) === String(value) ? ' sel' : '') + (/^Magic /.test(o[1]) ? ' magic' : '');
          it.textContent = o[1];
          it.addEventListener('click', (e) => { e.stopPropagation(); value = o[0]; render(); close(); });
          listEl.appendChild(it);
        });
    }
    function place() { const r = face.getBoundingClientRect(); pop.style.left = r.left + 'px'; pop.style.top = r.bottom + 4 + 'px'; pop.style.minWidth = r.width + 'px'; }
    function open() { closeAll(); build(searchEl ? searchEl.value : ''); place(); pop.style.display = 'block'; if (searchEl) setTimeout(() => searchEl.focus(), 0); }
    function close() { pop.style.display = 'none'; }
    face.addEventListener('click', (e) => { e.stopPropagation(); pop.style.display === 'block' ? close() : open(); });
    if (searchEl) { searchEl.addEventListener('click', (e) => e.stopPropagation()); searchEl.addEventListener('input', () => build(searchEl.value)); }
    pop.addEventListener('click', (e) => e.stopPropagation());
    host.appendChild(face);
    render();
    return {
      get: () => value,
      setOptions: (no) => { opts = no; if (value != null && !opts.find((o) => String(o[0]) === String(value))) value = opts.length ? opts[0][0] : null; render(); },
    };
  }

  function boot() {
    const style = document.createElement('style');
    style.textContent = css;
    (document.head || document.documentElement).appendChild(style);

    const btn = document.createElement('div');
    btn.id = 'adminBtn';
    btn.innerHTML = '<span class="dot"></span>ADMIN';
    const panel = document.createElement('div');
    panel.id = 'adminPanel';
    panel.innerHTML = `
      <h3>🌿 Admin <span id="adminClose" title="закрыть">✕</span></h3>
      <div style="margin:6px 0"><button id="resetMe" style="width:100%;background:#c0392b;color:#fff;font-weight:700;padding:8px">🔄 RESET ME (инв + lvl + таланты)</button></div>
      <div class="sec"><b>Никнейм</b> <span style="font-weight:400;font-size:11px">(с 1 уровня, без гринда)</span>
        <label>новый ник — 3-13 символов: A-Z a-z 0-9 _ -</label>
        <input id="nkName" type="text" maxlength="13" placeholder="напр. Petal_1" autocomplete="off" style="width:100%;box-sizing:border-box">
        <button id="nkGo" style="width:100%;margin-top:4px">Поставить ник</button>
        <div id="nkState" style="font-size:11px;opacity:0.85;margin-top:4px"></div></div>
      <div class="sec"><b>Игроки</b> <span id="adminRefresh" style="cursor:pointer;color:#8fa58f;font-size:11px">↻ обновить</span>
        <table id="adminPlayers"><thead><tr><th>ник</th><th>id</th><th>жив</th></tr></thead><tbody></tbody></table></div>
      <div class="sec"><b>Выдать петалы</b>
        <label>кому</label><div id="ddGiveWho"></div>
        <label>петал</label><div id="ddGivePetal"></div>
        <label>редкость</label><div id="ddGiveRar"></div>
        <label>количество</label><input id="agCnt" type="number" value="1">
        <button id="agGo">Выдать</button></div>
      <div class="sec"><b>Забрать петалы</b>
        <label>у кого</label><div id="ddTakeWho"></div>
        <label>петал</label><div id="ddTakePetal"></div>
        <label>редкость</label><div id="ddTakeRar"></div>
        <label>количество</label><input id="tkCnt" type="number" value="1">
        <button id="tkGo">Забрать</button></div>
      <div class="sec"><b>Спавн моба</b>
        <label>моб</label><div id="ddSpMob"></div>
        <label>редкость</label><div id="ddSpRar"></div>
        <label>рядом с игроком</label><div id="ddSpNear"></div>
        <button id="spGo">Заспавнить</button></div>
      <div class="sec"><b>Телепорт</b>
        <label>кого телепортировать</label><div id="ddTpWho"></div>
        <label>к игроку</label><div id="ddTpTo"></div>
        <button id="tpGo">Телепортировать</button></div>
      <div class="sec"><b>Телепорт в биом</b>
        <label>игрок</label><div id="ddBtWho"></div>
        <label>биом</label>
        <select id="btBiome">
          <option value="garden">Garden</option>
          <option value="honey_garden">Honey Garden</option>
          <option value="ocean">Ocean</option>
          <option value="desert">Desert</option>
          <option value="jungle">Jungle</option>
          <option value="sewers">Sewers</option>
          <option value="ant_hell">Ant Hell</option>
          <option value="hel">Hel</option>
          <option value="factory">Factory</option>
          <option value="crystal_room">Crystal Room</option>
          <option value="training_grounds">Training Grounds</option>
        </select>
        <button id="btGo">Телепортировать в биом</button></div>
      <div class="sec"><b>Читы</b>
        <label>на игрока</label><div id="ddCheatWho"></div>
        <label>скорость передвижения</label>
        <select id="chSpeed"><option value="1">1x</option><option value="1.5">1.5x</option><option value="2">2x</option><option value="3">3x</option><option value="5">5x</option><option value="10">10x</option><option value="25">25x</option></select>
        <button id="chSpeedGo">Применить скорость</button>
        <button id="chGod">God: выкл</button>
        <button id="chOne">One-shot body (без лута и опыта): выкл</button>
        <button id="chOneLoot">One-shot + loot: выкл</button>
        <button id="chReset" style="background:#a33">Сбросить аккаунт</button>
      </div>
      <div class="sec"><b>Лут-множитель</b> <span style="font-weight:400;font-size:11px">(для всех игроков)</span>
        <div id="lmBtns" style="display:flex;flex-wrap:wrap;gap:4px;margin-top:4px"></div>
        <div id="lmState" style="font-size:11px;opacity:0.85;margin-top:4px"></div>
      </div>
      <div class="sec"><b>Режим дропа</b> <span style="font-weight:400;font-size:11px">(для всех игроков)</span>
        <div id="dmBtns" style="display:flex;flex-wrap:wrap;gap:4px;margin-top:4px"></div>
        <div id="dmState" style="font-size:11px;opacity:0.85;margin-top:4px"></div>
      </div>
      <div class="msg" id="adminMsg"></div>`;
    document.body.appendChild(btn);
    document.body.appendChild(panel);

    const $ = (id) => panel.querySelector('#' + id);
    const msg = (t, ok) => { const m = $('adminMsg'); m.className = 'msg ' + (ok ? 'ok' : 'err'); m.textContent = t; };
    ['pointerdown','mousedown','click','keydown','keyup','wheel','touchstart']
      .forEach((ev) => panel.addEventListener(ev, (e) => e.stopPropagation()));

    const ddGiveWho = dd($('ddGiveWho'), [], false);
    const ddGivePetal = dd($('ddGivePetal'), PETALS, true);
    const ddGiveRar = dd($('ddGiveRar'), RAR_OPTS, false);
    const ddTakeWho = dd($('ddTakeWho'), [], false);
    const ddTakePetal = dd($('ddTakePetal'), PETALS, true);
    const ddTakeRar = dd($('ddTakeRar'), RAR_OPTS, false);
    const ddSpMob = dd($('ddSpMob'), MOBS, true);
    const ddSpRar = dd($('ddSpRar'), RAR_OPTS, false);
    const ddSpNear = dd($('ddSpNear'), [], false);
    const ddTpWho = dd($('ddTpWho'), [], false);
    const ddTpTo = dd($('ddTpTo'), [], false);
    const ddCheatWho = dd($('ddCheatWho'), [], false);
    const ddBtWho = dd($('ddBtWho'), [], false);

    async function api(path, opts) {
      const r = await fetch(path, opts);
      const t = await r.text();
      let j = {}; try { j = JSON.parse(t); } catch {}
      if (!r.ok) throw new Error(j.error || t || ('HTTP ' + r.status));
      return j;
    }
    function playerLabel(p) { return p.name && p.name.trim() ? p.name.trim() : ('acc …' + String(p.account).slice(-6)); }
    async function loadPlayers() {
      try {
        const j = await api('/world/admin/players');
        const players = j.players || [];
        $('adminPlayers').querySelector('tbody').innerHTML =
          players.map((p) => '<tr><td>' + playerLabel(p) + '</td><td class="acc" data-acc="' + p.account + '" title="тап = копировать">' + String(p.account).slice(-8) + '</td><td>' + (p.alive ? '✓' : '✗') + '</td></tr>').join('')
          || '<tr><td colspan="3">нет игроков</td></tr>';
        const popts = players.map((p) => [String(p.account), playerLabel(p)]);
        ddGiveWho.setOptions(popts); ddTakeWho.setOptions(popts); ddSpNear.setOptions(popts); ddTpWho.setOptions(popts); ddTpTo.setOptions(popts); ddCheatWho.setOptions(popts); ddBtWho.setOptions(popts);
        panel.querySelectorAll('td.acc').forEach((td) => td.addEventListener('click', () => {
          navigator.clipboard?.writeText(td.dataset.acc || '');
          msg('скопировал id …' + (td.dataset.acc || '').slice(-8), true);
        }));
      } catch (e) { msg('игроки: ' + e.message, false); }
    }
    btn.addEventListener('click', (e) => { e.stopPropagation(); panel.classList.toggle('open'); if (panel.classList.contains('open')) loadPlayers(); });
    $('adminClose').addEventListener('click', () => panel.classList.remove('open'));
    $('adminRefresh').addEventListener('click', loadPlayers);

    $('agGo').addEventListener('click', async () => {
      if (!ddGiveWho.get()) return msg('выбери игрока', false);
      try {
        await api('/world/admin/give?account=' + ddGiveWho.get() + '&type=' + ddGivePetal.get() + '&rarity=' + ddGiveRar.get() + '&count=' + $('agCnt').value, { method: 'POST' });
        msg('выдал ✔', true);
      } catch (e) { msg('выдать: ' + e.message, false); }
    });
    $('tkGo').addEventListener('click', async () => {
      if (!ddTakeWho.get()) return msg('выбери игрока', false);
      if (!ddTakePetal.get()) return msg('выбери петал', false);
      try {
        const j = await api('/world/admin/take?account=' + ddTakeWho.get() + '&type=' + ddTakePetal.get() + '&rarity=' + ddTakeRar.get() + '&count=' + $('tkCnt').value, { method: 'POST' });
        const n = j.removed || 0;
        msg(n > 0 ? ('забрал ' + n + ' ✔') : 'нет таких петалов в инвентаре', n > 0);
      } catch (e) { msg('забрать: ' + e.message, false); }
    });
    $('spGo').addEventListener('click', async () => {
      if (!ddSpMob.get()) return msg('выбери моба', false);
      if (!ddSpNear.get()) return msg('выбери игрока (рядом с кем спавнить)', false);
      try {
        await api('/world/admin/spawn?mob=' + encodeURIComponent(ddSpMob.get()) + '&rarity=' + ddSpRar.get() + '&near=' + ddSpNear.get(), { method: 'POST' });
        msg('заспавнил ✔', true);
      } catch (e) { msg('спавн: ' + e.message, false); }
    });
    $('tpGo').addEventListener('click', async () => {
      if (!ddTpWho.get() || !ddTpTo.get()) return msg('выбери кого и к кому', false);
      try {
        await api('/world/admin/teleport?account=' + ddTpWho.get() + '&to=' + ddTpTo.get(), { method: 'POST' });
        msg('телепортировал ✔', true);
      } catch (e) { msg('телепорт: ' + e.message, false); }
    });
    $('btGo').addEventListener('click', async () => {
      if (!ddBtWho.get()) return msg('выбери игрока', false);
      const biome = $('btBiome').value;
      try {
        const j = await api('/world/admin/teleport-biome?account=' + ddBtWho.get() + '&map=' + biome, { method: 'POST' });
        const st = j.status || (j.error ? 'ошибка' : '?');
        msg('телепорт в ' + biome + ': ' + st, st === 'active' || st === 'reserved');
      } catch (e) { msg('телепорт в биом: ' + e.message, false); }
    });
    let cheatGod = false, cheatOne = false, cheatOneLoot = false;
    $('chSpeedGo').addEventListener('click', async () => {
      if (!ddCheatWho.get()) return msg('выбери игрока', false);
      try {
        await api('/world/admin/cheat?account=' + ddCheatWho.get() + '&speed=' + $('chSpeed').value, { method: 'POST' });
        msg('скорость применена ✔', true);
      } catch (e) { msg('скорость: ' + e.message, false); }
    });
    $('chGod').addEventListener('click', async () => {
      if (!ddCheatWho.get()) return msg('выбери игрока', false);
      cheatGod = !cheatGod;
      try {
        await api('/world/admin/cheat?account=' + ddCheatWho.get() + '&god=' + (cheatGod ? '1' : '0'), { method: 'POST' });
        $('chGod').textContent = 'God: ' + (cheatGod ? 'вкл' : 'выкл');
        msg('god ' + (cheatGod ? 'вкл' : 'выкл'), true);
      } catch (e) { msg('god: ' + e.message, false); }
    });
    $('chOne').addEventListener('click', async () => {
      if (!ddCheatWho.get()) return msg('выбери игрока', false);
      cheatOne = !cheatOne;
      try {
        await api('/world/admin/cheat?account=' + ddCheatWho.get() + '&oneshot=' + (cheatOne ? '1' : '0'), { method: 'POST' });
        $('chOne').textContent = 'One-shot body (без лута и опыта): ' + (cheatOne ? 'вкл' : 'выкл');
        msg('one-shot ' + (cheatOne ? 'вкл' : 'выкл'), true);
      } catch (e) { msg('one-shot: ' + e.message, false); }
    });
    $('chOneLoot').addEventListener('click', async () => {
      if (!ddCheatWho.get()) return msg('выбери игрока', false);
      cheatOneLoot = !cheatOneLoot;
      try {
        await api('/world/admin/cheat?account=' + ddCheatWho.get() + '&oneshotloot=' + (cheatOneLoot ? '1' : '0'), { method: 'POST' });
        $('chOneLoot').textContent = 'One-shot + loot: ' + (cheatOneLoot ? 'вкл' : 'выкл');
        msg('one-shot+loot ' + (cheatOneLoot ? 'вкл' : 'выкл'), true);
      } catch (e) { msg('one-shot+loot: ' + e.message, false); }
    });
    $('chReset').addEventListener('click', async () => {
      if (!ddCheatWho.get()) return msg('выбери игрока', false);
      if (!confirm('Сбросить инвентарь, экипировку, уровень и таланты? Это необратимо.')) return;
      try {
        await api('/world/admin/reset?account=' + ddCheatWho.get(), { method: 'POST' });
        msg('аккаунт сброшен ✔', true);
      } catch (e) { msg('сброс: ' + e.message, false); }
    });
    // RESET ME: on a private server you are usually the only player, so reset
    // the single online player; with several online, fall back to the selection.
    $('resetMe').addEventListener('click', async () => {
      try {
        const j = await api('/world/admin/players');
        const ps = j.players || [];
        if (ps.length === 0) return msg('никто не онлайн', false);
        const target = ps.length === 1 ? ps[0].account : ddCheatWho.get();
        if (!target) return msg('онлайн несколько игроков — выбери в разделе "Читы"', false);
        if (!confirm('Сбросить аккаунт ' + target + '?\n(инвентарь, уровень, таланты)')) return;
        await api('/world/admin/reset?account=' + target, { method: 'POST' });
        msg('аккаунт сброшен ✔', true);
      } catch (e) { msg('сброс: ' + e.message, false); }
    });

    // Global loot multiplier (applies to ALL players, all worlds). X5 is the
    // highlighted base; the active value gets a gold outline.
    let lootMult = 1;
    const lmBtns = $('lmBtns');
    const lmState = $('lmState');
    function lmRender() {
      lmState.textContent = lootMult === 1
        ? 'Сейчас: выкл (X1)'
        : 'Сейчас: X' + lootMult + ' — с мобов выпадает в ' + lootMult + ' раз больше';
      lmBtns.querySelectorAll('button').forEach((b) => {
        b.style.outline = Number(b.dataset.m) === lootMult ? '3px solid #FFD700' : 'none';
      });
    }
    for (let m = 1; m <= 10; ++m) {
      const b = document.createElement('button');
      b.dataset.m = String(m);
      b.textContent = m === 1 ? 'Выкл' : 'X' + m;
      if (m === 5) {
        b.style.background = '#2BFFA3';
        b.style.color = '#08331f';
        b.style.fontWeight = '800';
        b.style.fontSize = '14px';
      }
      b.addEventListener('click', async () => {
        try {
          const j = await api('/world/admin/loot-multiplier?value=' + m, { method: 'POST' });
          lootMult = j.loot_multiplier || m;
          lmRender();
          msg('лут-множитель: X' + lootMult + ' (для всех)', true);
        } catch (e) { msg('лут: ' + e.message, false); }
      });
      lmBtns.appendChild(b);
    }
    // Sync with the server on open so a restart/persisted value is shown.
    api('/world/admin/loot-multiplier').then((j) => {
      lootMult = j.loot_multiplier || 1;
      lmRender();
    }).catch(() => {});
    lmRender();

    // Drop mode: 1 = shared (everyone sees/picks up any drop), 2 = private
    // (each player only sees and picks up their own loot). Persisted server-side.
    let dropMode = 2;
    const dmBtns = $('dmBtns');
    const dmState = $('dmState');
    function dmRender() {
      dmState.textContent = dropMode === 2
        ? 'Сейчас: приватный — каждый видит и подбирает только свой лут'
        : 'Сейчас: общий — все видят и могут подбирать любой дроп';
      dmBtns.querySelectorAll('button').forEach((b) => {
        b.style.outline = Number(b.dataset.m) === dropMode ? '3px solid #FFD700' : 'none';
      });
    }
    [['2', 'Приватный'], ['1', 'Общий']].forEach(([m, label]) => {
      const b = document.createElement('button');
      b.dataset.m = m;
      b.textContent = label;
      if (m === '2') {
        b.style.background = '#2BFFA3';
        b.style.color = '#08331f';
        b.style.fontWeight = '800';
      }
      b.addEventListener('click', async () => {
        try {
          const j = await api('/world/admin/drop-mode?value=' + m, { method: 'POST' });
          dropMode = j.drop_mode || Number(m);
          dmRender();
          msg('режим дропа: ' + (dropMode === 2 ? 'приватный' : 'общий') + ' (для всех)', true);
        } catch (e) { msg('drop-mode: ' + e.message, false); }
      });
      dmBtns.appendChild(b);
    });
    api('/world/admin/drop-mode').then((j) => {
      dropMode = j.drop_mode || 2;
      dmRender();
    }).catch(() => {});
    dmRender();

    // Nickname at any level. The frozen client only shows its own name dialog
    // from level 10, so this sets the name directly through the server using
    // the caller's cp6_player_id as the guest identity. The server enforces the
    // name rules and the once-per-account limit.
    const nkName = $('nkName');
    const nkState = $('nkState');
    const nkGo = $('nkGo');
    const nkRefresh = () => {
      const token = localStorage.getItem('cp6_player_id');
      nkState.textContent = token ? '' : 'Войди в игру, чтобы поставить ник.';
    };
    nkGo.addEventListener('click', async () => {
      const name = (nkName.value || '').trim();
      const token = localStorage.getItem('cp6_player_id');
      if (!token) { msg('сначала зайди в игру (нет токена)', false); return; }
      if (!/^[A-Za-z0-9_-]{3,13}$/.test(name)) {
        msg('ник: 3-13 символов [A-Za-z0-9_-]', false); return;
      }
      try {
        const j = await api('/world/admin/set-name?token=' + encodeURIComponent(token) +
          '&name=' + encodeURIComponent(name), { method: 'POST' });
        msg('ник установлен: ' + (j.name || name), true);
        nkName.value = '';
      } catch (e) { msg('ник: ' + e.message, false); }
    });
    nkRefresh();
  }
  // Only clients that the server accepts as admin get the button and panel.
  // Everyone else sees the plain game, with no admin controls.
  function start() {
    fetch('/world/admin/players', { cache: 'no-store' })
      .then((r) => {
        if (r.ok) boot();
      })
      .catch(() => {});
  }
  if (document.body) start(); else document.addEventListener('DOMContentLoaded', start);
})();

// --- Map-join overlay: quick spawn into Sewers / Ant Hell ---
// For every player. The frozen client's map menu cannot grow new native
// buttons, so these DOM buttons ride on top of the menu. A click stores the
// choice server-side (per guest token); the next "Играть" spawns the player at
// the chosen map's entrance portal instead of the usual start point.
(() => {
  'use strict';
  if (window.__mapOverlay) return;
  window.__mapOverlay = true;
  const MAPS = [['sewers', 'Канализация'], ['ant_hell', 'Муравьиный ад']];
  const getToken = () => {
    try { return localStorage.getItem('cp6_player_id') || ''; } catch { return ''; }
  };
  const css = `
    #mapJump{position:fixed;left:50%;transform:translateX(-50%);top:77vh;z-index:2147483000;
      display:none;align-items:center;gap:10px;background:rgba(13,38,17,.55);
      border:2px solid rgba(120,200,130,.45);border-radius:16px;padding:8px 12px;
      box-shadow:0 4px 18px rgba(0,0,0,.35)}
    #mapJump button{font:800 13px 'Segoe UI',system-ui;color:#fff;cursor:pointer;border:none;
      border-radius:10px;padding:8px 16px;letter-spacing:.3px;
      background:linear-gradient(180deg,#2f7d33,#266429);
      box-shadow:0 2px 8px rgba(0,0,0,.35),inset 0 1px 0 rgba(255,255,255,.15)}
    #mapJump button:hover{filter:brightness(1.15)}
    #mapJump button.sel{background:linear-gradient(180deg,#ecd9a3,#d9c583);color:#3b3113;
      box-shadow:0 0 10px rgba(236,217,163,.55),inset 0 1px 0 rgba(255,255,255,.4)}
    #mapJump .hint{font:600 10px 'Segoe UI',system-ui;color:#cdeccd;opacity:.9;max-width:130px;line-height:1.25}
  `;
  let selected = '';
  let inWorld = false;
  function paint() {
    const box = document.getElementById('mapJump');
    if (!box) return;
    // In the world the overlay gets out of the way; it lives on the menu only.
    box.style.display = getToken() && !inWorld ? 'flex' : 'none';
    box.querySelectorAll('button').forEach((b) =>
      b.classList.toggle('sel', b.dataset.map === selected));
  }
  function refresh() {
    const t = getToken();
    if (!t) { paint(); return; }
    fetch('/world/overlay/state?token=' + encodeURIComponent(t), { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : { map: '' }))
      .then((j) => { selected = j.map || ''; inWorld = !!j.inWorld; paint(); })
      .catch(() => {});
  }
  function choose(map) {
    const t = getToken();
    if (!t) return;
    const next = selected === map ? '' : map;
    fetch('/world/overlay/select?map=' + encodeURIComponent(next) + '&token=' + encodeURIComponent(t),
      { method: 'POST', cache: 'no-store' })
      .then((r) => r.json())
      .then((j) => { selected = j.ok ? (j.map || '') : selected; paint(); })
      .catch(() => {});
  }
  function build() {
    if (document.getElementById('mapJump')) return;
    const style = document.createElement('style');
    style.textContent = css;
    document.head.appendChild(style);
    const box = document.createElement('div');
    box.id = 'mapJump';
    box.title = 'Быстрый вход: выбери карту и нажми Играть';
    for (const [map, label] of MAPS) {
      const b = document.createElement('button');
      b.dataset.map = map;
      b.textContent = label;
      b.addEventListener('click', (e) => { e.stopPropagation(); choose(map); });
      box.appendChild(b);
    }
    const hint = document.createElement('div');
    hint.className = 'hint';
    hint.textContent = 'выбери карту → Играть';
    box.appendChild(hint);
    document.body.appendChild(box);
    paint();
    refresh();
    setInterval(refresh, 2000);
  }
  if (document.body) build(); else document.addEventListener('DOMContentLoaded', build);
})();
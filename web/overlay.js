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

  const MOB_RADIUS = { worker: 22, baby: 16, soldier: 26, lady: 30, queen: 44 };

// Rarity tiers: [masculine, feminine, color]. The adjective agrees with the
// mob's grammatical gender, exactly like the game («Пчела»→«Необычная»,
// «Муравей-Рабочий»→«Обычный»).
const RARITY = [
  ['Обычный', 'Обычная', '#7EEF6D'],
  ['Необычный', 'Необычная', '#FFD129'],
  ['Редкий', 'Редкая', '#FFA726'],
  ['Эпический', 'Эпическая', '#FF7043'],
  ['Легендарный', 'Легендарная', '#EF5350'],
  ['Мифический', 'Мифическая', '#EC407A'],
  ['Ультра', 'Ультра', '#AB47BC'],
  ['Супер', 'Супер', '#7E57C2'],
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

// Размеры под масштаб 1.0, включая наружный край бара. Для иных масштабов
// умножаются и метрики шрифта, и расстояния. Маленькие подписи растрируются
// один раз на строку/кегль, не на каждом кадре. Текст может быть длиннее HP.
const HUD = {
  W: 90, H: 10, BAR_STROKE: 1.5,
  NAME_SIZE: 16, RARITY_SIZE: 14,
  NAME_STROKE: 2, RARITY_STROKE: 1.75,
  BAR_EDGE: '#222222', BAR_FILL: '#75DD34', BAR_EMPTY: '#343434',
  NAME_FILL: '#FFFFFF', TEXT_EDGE: '#000000',
  FAMILY: 'Game, Ubuntu, sans-serif',
  // От края R, а не от крыла. На твоих кадрах оно выступает ещё на 6–8 px.
  GAP_SPRITE_TO_NAME: 13, GAP_NAME_TO_HP: 3, GAP_HP_TO_RARITY: 0.5,
  RIGHT_INSET: 0, MIN_LEFT_PAD: 4, CACHE_LIMIT: 192,
  // 0 = авто по curDpr / devicePixelRatio; 1 = уже рисуем в финальный буфер.
  // Менять только при нестандартной схеме масштабирования в frame().
  SS: 0, USE_BITMAP: true, RGB: true,
};

const beeHudLabels = (() => {
  const cache = new Map();
  let atlas;
  function surface(w,h) {
    if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w,h);
    const c = document.createElement('canvas'); c.width=w; c.height=h; return c;
  }
  function crop(d) {
    const {data,width:w,height:h} = d;
    let l=w, r=-1, t=h, b=-1;
    for (let y=0;y<h;y++) for (let x=0;x<w;x++) {
      if (data[4*(y*w+x)+3] < 18) continue;
      if (x<l) l=x; if (x>r) r=x; if (y<t) t=y; if (y>b) b=y;
    }
    if (r<0) return surface(1,1);
    const out=surface(r-l+1,b-t+1);
    out.getContext('2d').putImageData(d,-l,-t);
    return out;
  }
  // Резерв для высоких плотностей, нестандартных символов и крупного зума.
  // Измеряется уже нарисованная строка ВМЕСТЕ с внешней обводкой.
  function nativeLabel(text,size,stroke,color) {
    const font=`700 ${size}px ${HUD.FAMILY}`;
    const c=surface(1,1), g=c.getContext('2d',{willReadFrequently:true});
    g.font=font; g.textAlign='left'; g.textBaseline='alphabetic';
    const m=g.measureText(text), pad=Math.ceil(stroke)+3;
    const x=pad+Math.ceil(Math.max(0,m.actualBoundingBoxLeft || 0));
    const y=pad+Math.ceil(Math.max(size,m.actualBoundingBoxAscent || 0));
    c.width=x+pad+Math.ceil(Math.max(m.width,m.actualBoundingBoxRight || 0));
    c.height=y+pad+Math.ceil(Math.max(size/3,m.actualBoundingBoxDescent || 0));
    g.font=font; g.textAlign='left'; g.textBaseline='alphabetic';
    g.lineJoin=g.lineCap='round'; g.strokeStyle=HUD.TEXT_EDGE;
    g.lineWidth=stroke; g.fillStyle=color;
    g.strokeText(text,x,y); g.fillText(text,x,y);
    return crop(g.getImageData(0,0,c.width,c.height));
  }
  // Один набор подсказок по вертикали для каждого физического размера.
  // Горизонтальные границы — точки в девятых долях пикселя, не готовые слова.
  function unpack() {
    const {chars,units,kern,encoded,min,max}=beeHudFontData();
    const bin=atob(encoded), sizes=[];
    let i=0;
    const byte=()=>bin.charCodeAt(i++);
    for (let z=min;z<=max;z++) {
      const glyphs=sizes[z]=Object.create(null);
      for (let k=0;k<chars.length;k++) {
        const top=byte()-6, count=byte(), rows=[];
        for (let j=0;j<count;j++) {
          const n=byte();
          if (n===255) { rows.push(rows[j-1]); continue; }
          const row=[];
          for (let a=0;a<n;a++) row.push((byte()-9)/9);
          rows.push(row);
        }
        glyphs[chars[k]]={top,rows,advance:units[k]};
      }
    }
    return {sizes,kern};
  }
  function bitmapLabel(text,size,stroke,color,rgb) {
    const z=Math.round(size);
    if (z<11 || z>24 || typeof atob!=='function') return null;
    if (!atlas) atlas=unpack();
    const glyphs=atlas.sizes[z], shapes=[];
    let advance=0, prev='';
    for (const ch of text) {
      const g=glyphs[ch]; if (!g) return null;
      advance+=atlas.kern[prev+ch] || 0;
      shapes.push({g, x:advance*size/1000});
      advance+=g.advance; prev=ch;
    }
    const pad=Math.ceil(stroke)+3, w=2*pad+Math.ceil(advance*size/1000+2);
    const base=pad+z, h=base+pad+Math.ceil(z*.5), pitch=w*6;
    const ink=new Uint8Array(pitch*h), outline=new Uint8Array(pitch*h);
    const r=stroke/2, steps=Math.ceil(r+1), expand=Math.ceil((r+.55)*6);
    const phase=pad+0.32;
    // Для обводки берём внешнюю огибающую, для заливки — чёткие строки без
    // вертикальной интерполяции. Полупрозрачная граница работает на любом фоне.
    for (const {g,x} of shapes) {
      for (let j=0;j<g.rows.length;j++) {
        const row=g.rows[j], y=base-g.top+j;
        for (let k=0;k<row.length;k+=2) {
          const a=Math.round((phase+x+row[k]*size/z)*6);
          const b=Math.round((phase+x+row[k+1]*size/z)*6);
          if (a>=b) continue;
          ink.fill(1,y*pitch+a,y*pitch+b);
          for (let dy=-steps;dy<=steps;dy++) {
            const off=(y+dy)*pitch, v=Math.max(0,Math.abs(dy)-.5);
            if (v>=r+.5) continue;
            for (let u=a-expand;u<b+expand;u++) {
              const dx=Math.max(0,a-u-.5,u+.5-b)/6;
              // Добавка только над верхним краем 14 px: иначе теряется 1 px чёрного.
              const bias=z===14 && dy===-1 ? .14 : 0;
              const val=Math.min(255, Math.round(255*(r+.5+bias-Math.sqrt(dx*dx+v*v))));
              if (val>outline[off+u]) outline[off+u]=val;
            }
          }
        }
      }
    }
    const data=new ImageData(w,h), out=data.data;
    const val=parseInt(color.slice(1),16), fill=[val>>16,(val>>8)&255,val&255];
    // Только для малых размеров: имитация видимых на PNG цветных краёв.
    // RGB=false — соседние каналы усредняются (серое сглаживание).
    const bright=[0,.45,.615,.744,.84,.938,1], mid=[0,.175,.35,.515,.705,.873,1];
    const lut=fill.map(v=>(v>175?bright:mid).map(a=>Math.round(v*a)));
    for (let y=0;y<h;y++) for (let x=1;x<w-1;x++) {
      const i=y*w+x, j=i*6;
      let a=0; for (let k=0;k<6;k++) a+=outline[j+k];
      if (a===0) continue;
      const l=ink[j-2]+ink[j-1]+ink[j]+ink[j+1]+ink[j+2]+ink[j+3];
      const m=l-ink[j-2]-ink[j-1]+ink[j+4]+ink[j+5];
      const n=m-ink[j]-ink[j+1]+ink[j+6]+ink[j+7];
      const q=Math.round((l+m+n)/3);
      out[4*i]=lut[0][rgb?l:q]; out[4*i+1]=lut[1][rgb?m:q]; out[4*i+2]=lut[2][rgb?n:q];
      out[4*i+3]=Math.max(l,m,n)>0 ? 255 : Math.round(a/6);
    }
    return crop(data);
  }
  function label(text,px,stroke,color) {
    if (!text) return surface(1,1);
    // Квантование на 1/16 px ограничивает число вариантов при плавном зуме.
    const size=Math.max(1,Math.round(px*16)/16), sw=Math.max(1,Math.round(stroke*64)/64);
    const rgb=HUD.RGB && size<=20;
    const key=[text,size,sw,color,HUD.USE_BITMAP,rgb,HUD.TEXT_EDGE,HUD.FAMILY].join('|');
    let item=cache.get(key); if (item) return item;
    if (HUD.USE_BITMAP && HUD.TEXT_EDGE==='#000000') item=bitmapLabel(text,size,sw,color,rgb);
    if (!item) item=nativeLabel(text,size,sw,color);
    if (cache.size>=HUD.CACHE_LIMIT) cache.delete(cache.keys().next().value);
    cache.set(key,item); return item;
  }
  if (typeof document!=='undefined' && document.fonts) {
    document.fonts.addEventListener?.('loadingdone',()=>cache.clear());
  }
  return {label, clear:()=>cache.clear()};
})();
// Геометрия ниже в ФИЗИЧЕСКИХ пикселях экрана, не в пикселях SS-буфера.
// R ещё не масштабирован, p уже в экранных координатах, как в исходном коде.
function drawHud(p, R, scale, hud) {
  const s=Number.isFinite(scale) && scale>0 ? scale : 1;
  const dpr=typeof devicePixelRatio==='number' && devicePixelRatio>0 ? devicePixelRatio : 1;
  const buf=typeof curDpr==='number' && curDpr>0 ? curDpr : dpr;
  const ss=HUD.SS>0 ? HUD.SS : Math.max(1,buf/dpr);
  const t=ctx.getTransform();
  const kx=Math.hypot(t.a,t.b)/ss, ky=Math.hypot(t.c,t.d)/ss;
  if (!(kx>0 && ky>0)) return;
  const k=s*ky, px=Math.round((t.a*p.x+t.c*p.y+t.e)/ss);
  const bottom=Math.round((t.b*p.x+t.d*p.y+t.f)/ss + R*k);
  const [rarity,color]=rarityAt(hud.rarity,hud.gender);
  const name=beeHudLabels.label(String(hud.name||''),HUD.NAME_SIZE*k,HUD.NAME_STROKE*k,HUD.NAME_FILL);
  const rar=beeHudLabels.label(rarity,HUD.RARITY_SIZE*k,HUD.RARITY_STROKE*k,color);
  const rightInset=Math.round(HUD.RIGHT_INSET*k), margin=Math.ceil(HUD.MIN_LEFT_PAD*k);
  const bh=Math.max(4,Math.round(HUD.H*k));
  const bw=Math.max(bh+2,Math.round(HUD.W*k),rar.width+margin+rightInset);
  const edge=Math.min((bh-2)/2,Math.max(1,Math.round(HUD.BAR_STROKE*k*4)/4));
  const bx=Math.round(px-bw/2), nx=Math.round(px-name.width/2);
  const gap=Number.isFinite(hud.nameGap) ? hud.nameGap : HUD.GAP_SPRITE_TO_NAME;
  const ny=bottom+Math.max(1,Math.round(gap*k));
  const by=ny+name.height+Math.max(1,Math.round(HUD.GAP_NAME_TO_HP*k));
  const rx=bx+bw-rightInset-rar.width;
  const ry=by+bh+Math.max(1,Math.round(HUD.GAP_HP_TO_RARITY*k));
  const ratio=hud.maxHp>0 ? hud.hp/hud.maxHp : 0;
  const hp=Number.isFinite(ratio)? Math.max(0,Math.min(1,ratio)) : 0;
  ctx.save();
  try {
    ctx.setTransform(ss,0,0,ss,0,0);
    // Рисуем маски строго 1:1 с выводом; у целого SS один пиксель дублируется
    // во все его подсемплы. Это не переключатель сглаживания fillText.
    ctx.imageSmoothingEnabled=false;
    ctx.shadowColor='transparent'; ctx.shadowBlur=0; ctx.shadowOffsetX=ctx.shadowOffsetY=0;
    if ('filter' in ctx) ctx.filter='none';
    ctx.drawImage(name,nx,ny);
    ctx.fillStyle=HUD.BAR_EDGE;
    capsule(bx,by,bw,bh,bh/2); ctx.fill();
    const x=bx+edge,y=by+edge,w=bw-2*edge,h=bh-2*edge;
    capsule(x,y,w,h,h/2);
    ctx.fillStyle=hp===1?HUD.BAR_FILL:HUD.BAR_EMPTY; ctx.fill();
    if (hp>0 && hp<1) {
      ctx.save(); ctx.clip(); ctx.fillStyle=HUD.BAR_FILL;
      ctx.fillRect(x,y,w*hp,h); ctx.restore();
    }
    ctx.drawImage(rar,rx,ry);
  } finally { ctx.restore(); }
}
/*
 * Bitmap scan lines: Ubuntu Bold derivative Bee HUD (bold, Cyrillic, 11–24 ppem).
 * Source: Ubuntu Bold 0.83, https://github.com/google/fonts/tree/main/ufl/ubuntu
 * Copyright 2011 Canonical Ltd. Licensed under the Ubuntu Font Licence 1.0.
 * The following license applies to the font data only.

-------------------------------
UBUNTU FONT LICENCE Version 1.0
-------------------------------

PREAMBLE
This licence allows the licensed fonts to be used, studied, modified and
redistributed freely. The fonts, including any derivative works, can be
bundled, embedded, and redistributed provided the terms of this licence
are met. The fonts and derivatives, however, cannot be released under
any other licence. The requirement for fonts to remain under this
licence does not require any document created using the fonts or their
derivatives to be published under this licence, as long as the primary
purpose of the document is not to be a vehicle for the distribution of
the fonts.

DEFINITIONS
"Font Software" refers to the set of files released by the Copyright
Holder(s) under this licence and clearly marked as such. This may
include source files, build scripts and documentation.

"Original Version" refers to the collection of Font Software components
as received under this licence.

"Modified Version" refers to any derivative made by adding to, deleting,
or substituting -- in part or in whole -- any of the components of the
Original Version, by changing formats or by porting the Font Software to
a new environment.

"Copyright Holder(s)" refers to all individuals and companies who have a
copyright ownership of the Font Software.

"Substantially Changed" refers to Modified Versions which can be easily
identified as dissimilar to the Font Software by users of the Font
Software comparing the Original Version with the Modified Version.

To "Propagate" a work means to do anything with it that, without
permission, would make you directly or secondarily liable for
infringement under applicable copyright law, except executing it on a
computer or modifying a private copy. Propagation includes copying,
distribution (with or without modification and with or without charging
a redistribution fee), making available to the public, and in some
countries other activities as well.

PERMISSION & CONDITIONS
This licence does not grant any rights under trademark law and all such
rights are reserved.

Permission is hereby granted, free of charge, to any person obtaining a
copy of the Font Software, to propagate the Font Software, subject to
the below conditions:

1) Each copy of the Font Software must contain the above copyright
notice and this licence. These can be included either as stand-alone
text files, human-readable headers or in the appropriate machine-
readable metadata fields within text or binary files as long as those
fields can be easily viewed by the user.

2) The font name complies with the following:
(a) The Original Version must retain its name, unmodified.
(b) Modified Versions which are Substantially Changed must be renamed to
avoid use of the name of the Original Version or similar names entirely.
(c) Modified Versions which are not Substantially Changed must be
renamed to both (i) retain the name of the Original Version and (ii) add
additional naming elements to distinguish the Modified Version from the
Original Version. The name of such Modified Versions must be the name of
the Original Version, with "derivative X" where X represents the name of
the new work, appended to that name.

3) The name(s) of the Copyright Holder(s) and any contributor to the
Font Software shall not be used to promote, endorse or advertise any
Modified Version, except (i) as required by this licence, (ii) to
acknowledge the contribution(s) of the Copyright Holder(s) or (iii) with
their explicit written permission.

4) The Font Software, modified or unmodified, in part or in whole, must
be distributed entirely under this licence, and must not be distributed
under any other licence. The requirement for fonts to remain under this
licence does not affect any document created using the Font Software,
except any version of the Font Software extracted from a document
created using the Font Software may only be distributed under this
licence.

TERMINATION
This licence becomes null and void if any of the above conditions are
not met.

DISCLAIMER
THE FONT SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,
EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO ANY WARRANTIES OF
MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT OF
COPYRIGHT, PATENT, TRADEMARK, OR OTHER RIGHT. IN NO EVENT SHALL THE
COPYRIGHT HOLDER BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY,
INCLUDING ANY GENERAL, SPECIAL, INDIRECT, INCIDENTAL, OR CONSEQUENTIAL
DAMAGES, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING
FROM, OUT OF THE USE OR INABILITY TO USE THE FONT SOFTWARE OR FROM OTHER
DEALINGS IN THE FONT SOFTWARE.

*/
function beeHudFontData() {
  return {
    chars: ' АБВГДЕЁЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯабвгдеёжзийклмнопрстуфхцчшщъыьэюя-–—0123456789.,!?:+()/%',
    min: 11, max: 24, units: [240,721,650,672,593,822,606,606,983,610,756,756,684,789,897,734,790,730,644,648,614,652,870,675,790,680,1020,1080,773,927,659,681,1081,689,553,601,598,453,678,584,584,849,495,619,619,586,627,761,593,607,593,604,500,525,547,794,554,632,568,860,899,639,824,564,521,872,584,340,500,1000,568,568,568,568,568,568,568,568,568,568,246,246,286,455,246,568,356,356,437,918],
    kern: {"Аж":24,"Ат":-27,"Ау":-21,"Ах":25,"Ач":-24,"Аъ":-20,"Б-":22,"Га":-75,"Гв":-50,"Гд":-63,"Ге":-61,"Ги":-50,"Гк":-50,"Гл":-64,"Гм":-65,"Гн":-50,"Го":-75,"Гп":-50,"Гр":-50,"Гс":-63,"Гф":-71,"Гх":-75,"Гч":-50,"Гш":-50,"Гщ":-50,"Гэ":-65,"Гю":-50,"Гя":-52,"Г-":-55,"Ду":22,"Дч":-21,"Ех":21,"Жж":25,"Жо":-40,"Жт":-27,"Жу":-22,"Жф":-24,"Жх":34,"Жч":-37,"Жъ":-25,"Ж-":-50,"Ка":-10,"Кб":-20,"Ке":-20,"Кж":24,"Ко":-40,"Кс":-20,"Кт":-40,"Ку":-36,"Кф":-27,"Кх":34,"Кч":-51,"Къ":-25,"К-":-50,"О-":20,"Ра":-20,"Рд":-42,"Рл":-43,"Сх":24,"Та":-75,"Тд":-46,"Те":-47,"Тл":-48,"Тм":-20,"То":-75,"Тс":-49,"Тф":-56,"Тх":-75,"Тя":-36,"Т-":-55,"Уа":-41,"Уд":-56,"Уе":-37,"Ул":-57,"Ум":-30,"Уо":-55,"Ус":-38,"Уф":-40,"Уя":-31,"У-":-30,"Фд":-24,"Фл":-27,"Хж":24,"Хо":-30,"Хт":-21,"Хф":-22,"Хх":24,"Хч":-32,"Хъ":-21,"Х-":-32,"Цу":22,"Цч":-21,"Ь-":22,"Э-":20,"а-":16,"б-":24,"гд":-29,"гл":-32,"гу":25,"гх":22,"ду":22,"жж":25,"жо":-36,"жх":20,"ж-":-44,"кж":25,"ко":-36,"ку":24,"кф":-21,"кх":20,"к-":-44,"р-":25,"со":-25,"тд":-29,"тл":-28,"уд":-25,"ул":-20,"уу":24,"ух":22,"фж":-21,"ф-":24,"хж":24,"хо":-24,"ху":20,"хх":32,"х-":-20,"цу":22,"ът":-36,"ъу":-22,"ъъ":-28,"-Ж":-29,"-О":20,"-С":22,"-Т":-55,"-У":-24,"-Х":-32,"-б":25,"-е":25,"-ж":-23,"-р":13,"-с":25,"-ф":25,"-х":-20,"-ч":20},
    encoded: `BgAOCAIjNgIfOgQcKy4+BBgoMUEEFSQ1RAISSAQOHjtLBAsbPU4OCAIRPgIRIP8CETsEESAzQwQRIDVFBBEgM0MCETsOCAIRPAQRIDRD/wIRPgQRIDVGBBEg
N0cEESA1RQIRPQ4IAhFAAhEg////////DgoCH00EHy4+TQQfLT5NBB4sPk0EHSs+TQQaKT5NBBcnPk0CC1gECxpKWP8OCAIRPwIRIP8CETwCESD//wIRQhEL
BBYkLDr/AAIRPwIRIP8CETwCESD//wIRQg4IBg4gMkFTZQYVKDJBTF4GHTAyQURWAiVOBh0wMkFEVgYXKTJBSlwGESMyQVBiBgweMkFVZw4IAhA3BBMTLj0C
LT0CFzcCLj8CMUECLz8CDjgOCAQRIDtMBBEgNEwEESAuTAYRICg3PUwGESAiMD1MBBErPUwEESU9TAQRID1MEgwABB8qNUACJDsABBEgO0wEESA0TAQRIC5M
BhEgKDc9TAYRICIwPUwEESs9TAQRJT1MBBEgPUwOCAQRIDVHBBEgLT8EESAkNwIRLQQRICI0BBEgKDsEESAvQgQRIDZJDggCIE8EIC9ATwQgLkBPBB8uQE8E
HixATwQcKkBPBBcmQE8EDB1ATw4IBBQlRlcEEylCWAQSLT9ZCBEgJDE7R0taCBEfJzQ3RExaBhAfK0BMWwYQHi49TFsEDx5NXA4IBBEgOkr//wIRSgQRIDpK
////DggCHkIEFCU7TAQQIEBQBA4eQlL/BBAgQFAEFCU7TAIeQg4IAhFJBBEgOkn///////8OCAIRPAQRIDNEBBEgNUUEESAzRAIRPAIRIP//DggCHkUCFCUC
ECACDh7/AhAgAhMlAh1GDggCC0QCIC////////8OCAQNHjdHBBEhNEQEFSUyQQQaKDA9BB8sLTkCJDYCIjECDikOCAItPAIcTAYSIi08RlYGDh0tPEta/wYR
Ii08RlcCG00CLTwOCAQOIDVHBBMmL0ECGTsCHzYCHjcEGCoqPQQSJDFDBA0eNkgOCgQRIDpJ////////AhFVAkZV/w4IBA0cNUT//wQPHzVEAhVEAjVE//8O
CAYRIDRDV2b///////8CEWYOCgYRIDRDV2b///////8CEXICY3L/DggCCywCHCz/AhxHBBwsPlAEHCxBUQQcLD5PAhxHDggEESBNXf//BBE7TV0GESAyQ01d
BhEgNUVNXQYRIDJDTV0EETpNXQ4IAhEg//8CETwEESAzRAQRIDZGBBEgM0QCETsOCAIQOAIxQQI2RgIaRwI3RwI1RgQSEy9BAhA4DggEESA8XwYRIDNDWGkG
ESAuPl1tBBE9X28GESAuPV9vBhEgMD5dbQYRIDRDWWkEESA+Xw4IAhxFBBMjNkUEESE2RQQSIzZFAhlFBBgpNkUEEyQ2RQQPHzZFDAYCEjMCKjkCEjkEDRwr
Of8CEjkPCQImPAIXKQIRIAIPNwQOHS4+BA4dMUD/BBEgLj0CFzYMBgIQOQQQHy8+AhA6BBAfMT8EEB8wPwIQOQwGAhA1AhAf/////wwIAhlBBBkmM0EEGCYz
QQQXJTNBBBQiM0ECC0oECxc+Sv8MBgIYNgQQHi89Ag4+Ag4dAhAhAhg7DwkEFSIrOP8AAhg2BBAeLz0CDj4CDh0CECECGDsMBgYPICw6RlgGFigsOj5QAh9H
BhgqLDo9TgYSIyw6Q1QGDB0sOklaDAYCDjECJjUCFDACJzb/AgwwDAYEEB8vPwQQHic/BBAeIT8EEC0xPwQQJjE/BBAgMT8QCgAEGCMtOAIdMwAEEB8vPwQQ
Hic/BBAeIT8EEC0xPwQQJjE/BBAgMT8MBgQQHyw+BBAfIzUCECoCEDEEEB8mOAQQHy4/DAYCGUAEGScxQAQZJjFABBclMUAEEyIxQAQLGjFADAYEEyI7SwQS
JzdMBBErM00IEB4jLy86P00GEB4nNj9OBA8dQE4MBgQQHy49/wIQPQQQHy49//8MBgIYNgQQHy8+BA4dMUD/BBAfLz4CGDYMBgIQPQQQHy49/////wwIAhA2
BBAfLj4EEB8xQP8EEB8vPgIQOAIQH/8MBgIZNgIRIAIOHf8CECACGDcMBgILOwIcKv////8MCAQLGy49BA4dKzoEESApNwQVIyY0AhkwAh0tAhspAgoiDwsC
KTf//wIaRwYRICk3QFAGDh0pN0RT/wYRICk3QVACGkcCKTf/DAYEDR0sOwQTIyY1AhkvAhkwBBMiJjYEDRwsPAwIBBAfLj3/////AhBGAjlG/wwGBA0cLDr/
BA4dLDoCEzoCLDr/DAYGEB8sO0hX/////wIQVwwIBhAfLDtIV/////8CEGACU2D/DAYCCyYCFyYCFz4EFyY1RP8CFz8MBgQQH0VU/wQQN0VUBhAfLj1FVP8E
EDdFVAwGAhAf/wIQNwQQHy49/wIQNwwGAg4uAik2Ahc5Aio5AiY2AgwuDAYEEB8zUAYQHys7SVgEEDhMWwYQHyo4TFsGEB8tO0lYBBAfNVAMBgIVPAQPHi08
/wIUPAQTIy08BA4dLTwLAgIMKP8LAgIJO/8LAgIJbP8OCAIYMwQRHys6BA4cLj0EDBsvPgQNGy8+BA4cLj0EER8sOgIXMw4IAh8xAhExBBMcIjECIjH/////
DggCEzMEERcqOQIqOgIjOAIbMgITKQIPIgIOPA4IAg0xAik4Aig4AhgwAik5Aiw7Aio5AgwyDggCJTcCHjcEGCYpNwQTICk3BA4bKTcCCz4CKTf/DggCFDkC
EyACEiACETECKDoCLDsCKjoCDTIOCAIiOQIWKAIQIAIONgQNHC09BA0cLz4EEB8tPAIXNA4IAg09Aig7AiQ2AiAxAh0tAhsqAhkoAhcmDggCFjUEDx0tOwQP
Hyw7AhUzBBAfJzsEDRsvPQQOHS08AhU1DggCFTMEDh0rOgQMGi08BA0cLj0CEzwCKzoCIzUCESoIAgINHf8IBAIPHgIOHgINHAILGA4IAg8f//8CEB8CER4A
Ag8f/w8JAgwtAiQzAiIzAhwwAhcoAhYjAAIVJf8MBgINHf8A/wINHf8NBgIeLP8CDjz/Ah4s/w8LAh4oAhgoAhQkAhIhAhAf//8CEiECFCQCGCgCHigPCwIN
FwIOHQISIQIVIwIWJQIXJQIWJQIVIwISIQIOHQINFw8LAiY1AiMyAiAvAh0sAhopAhcmAhQjAhEgAg4dAgsaAggXDggEEStATgYNGCQvPEkGDRgkLzdEBBEr
MkAELTtCXAYoNj5JVWAGIzE+SVVgBB8sQlwGAA4IAiY6AiE+BB0tM0IEGig4RgIWSgITTQQPID9RBAwdQlQOCAISQ/8CEiICEkACEkkEEiI5SgISSAISPw4I
AhJAAhJIBBIiOUkCEkQCEkoEEiI8TQISSwISQg4IAhJF/wISIv//////DgoCIVP/BCExQlMEHzBCUwQdLkJTBBkqQlMCC2D/BAsbT2D/DggCEkT/AhIiAhJA
/wISIgISR/8RCwQXJi8+/wACEkT/AhIiAhJA/wISIgISR/8OCAYOIjZGWm4GFis2RlJmBh4zNkZJXgIoVQYfMzZGSV0GGCw2RlBkBhImNkZWagYNIDZGXHAO
CAIROgIRQgQUFTJDAhg+AhhCBBASNUYCDkUCDz0OCAQSIkBSBBIiOFIEEiIwUgYSIik8QVIGEiIjNUFSBBIuQVIEEihBUgQSI0FSEgwABCEtOUUCJ0AABBIi
QFIEEiI4UgQSIjBSBhIiKTxBUgYSIiM1QVIEEi5BUgQSKEFSBBIjQVIOCAQSIjdLBBIiLkIEEiIlOQISMAQSIiY5BBIiLUEEEiI0SAQSIjtPDggCIlb/BCIy
RVYEIDFFVgQeMEVWBBkuRVYEDCpFVgQMIEVWDggEFShMXgQULEhfBBMwQ2AIEiIlND9OUWEIESEpODxJUmIGESEtRVJiBhAgMkFTYwQQIFNjDggEEiI/UP//
AhJQ/wQSIj9Q//8OCAIgRwIWUgQRJkJXBA8gR1n/BBAlQlcCFVICIEgOCAIST/8EEiI+T///////DggCEkACEkkEEiI5SwISSQISQAISIv//DggCIEoCFkoE
ESZHRwIPIP8CECYCFEsCH0sOCAILSf8CIjP//////w4IBA0gO00EEiQ4SQQWKTVGBBstMkICIT4CJjoCEDUCDiwOCAIwQAIeUgISXQYOITBAT2EGDiEwQE9i
AhJeAh1TAjBADggEDiM5TAQUKTNGAhtAAiE6AiA8BBktLUMEEyY1SQQNIDpODgoEEiI+T///////AhJc/wJMXP8OCAQNHjlK/wQNIDlKAg9KAhZKAjlK//8O
CAYSIjhJXm///////wISb/8OCgYSIjhJXm///////wISe/8Ca3v/DggCCy//Ah4vAh5NAh5WBB4vRlgCHlYCHkwOCAQSIlRl//8EEkBUZQQSSVRlBhIiOUpU
ZQQSSFRlBBI/VGUOCAISIv//AhJBAhJKBBIiOksCEkkCEkAOCAIRPAIQRwQTEzhLAhxN/wQSFDlLAhBHAhE8DggEEiJBZwQSIjZxBhIiMkZidgQSQmd4/wYS
IjFGYnYEEiI1cgQSIkBnDggCHUsCFEsEESM6SwITSwIbSwQZLDpLBBQmOksEDyE6SwwGAhI3AhM9Ai0+AhE+BA0dLj4CET4PCQIpQQIZQgISJwIPOwIOQwQO
HjRFBA8gNEUCEkICGToMBgIRPgQRITNCAhE+BBEhNET/AhE9DAYCETn/AhEh////DAgCGkb/BBkpNkYEFSY2RgILUP8ECxlCUP8MBgIaOgQRIDJCAg5DAg4g
AhE/AhlADwkEFiQuPP8AAho6BBEgMkICDkMCDiACET8CGUAMBgYPIi8/TF8GGCsvP0NWAiFMBhotLz9BVAYTJi8/SFsGDR8vP09hDAYCDjUCKTkCFTMCKjoC
DjoCDDQMBgQRITJEBBEgKUQEESAhRAQRMTVEBBEqNEQEESI0RBAKAAQZJTE9Ah83AAQRITJEBBEgKUQEESAhRAQRMTVEBBEqNEQEESI0RAwGBBEhLkEEESEk
NwIRLQQRISI1BBEhKj0EESExRAwGAhpF/wQZKjVFBBUpNUUECyY1RQQMHTVFDAYEEyRAUQQSKTtSBBIuNlMIESAlMjI/RFMGECAqOkRUBBAfRVQMBgQRITFC
/wIRQv8EESExQv8MBgIaOgIRQwQOHzRF/wIRQwIZOgwGAhFC/wQRITFC////DAgCEToCEUIEESE0Rf8CEUMCETwCESH/DAYCGjsCETkCDiACDh8CEToCGTwM
BgILQP8CHS3///8MCAQMHDFCBA8fLj8EEiMrOwQWJig4Aho0Ah8wAgssAgokDwsCLDz//wIcTAISVgYOHyw8SFr/AhJWAhtNAiw8/wwGBA8fL0AEFSYoOQIc
MgIaNAQTJCk7BA0dMEEMCAQRITFC////AhFL/wI9S/8MBgQOHi8//wIOPwIUPwIvP/8MBgYRIS9ATl7///8CEV7/DAgGESEvQE5e////AhFo/wJaaP8MBgIL
KQILQgIZSQQZKTpKAhlJAhlCDAYEESFKWgQROkpaBBFASloGESEyQkpaBBFBSloEETpKWgwGAhEhAhE6AhFBBBEhMkICEUECEToMBgIOMgIrOgIYPQIrPQIO
OgIMMgwGBBEhN1cEESEuXwQRPVFiBBE+UWIEESEuXwQRITZXDAYCFkECEEEEDx8wQQIWQQQUJTBBBA8fMEEKAgIMK/8KAgIJP/8KAgIJdf8OCAIZNwIRPgQO
IDBBBA0dMkP/BA4gMEECET4CGTcOCAIgNQISNQQUHiQ1AiQ1/////w4IAhU4Ag4+BBMZLj4CLDkCIi8CFyQCEUECD0EOCAITNQIPPAQTFCw8AhkzAi4+Ai5A
Ag0+Ag42DggCJzsCHjsEFigrOwQPHis7AgtD/wIrO/8OCAIVPQIUPQIUIgITNQISPgIwQAIPPgINNg4IAiU9Ahc9AhElAg46Ag1BBA4eM0ICEEACGDgOCAIO
QgIOQAIrOgIlNQIhMQIeLQIbKwIZKQ4IAhc5AhBABA8fMT8CFjcEECAsQAQNHTJCAg9BAhY5DggCFjcCDj4EDBwxQQINQgIUQQIrPwISOQISLAgCAg0f/wgE
Ag8gAg8fAg4dAgsaDggCECH//wIRIAISHwACDyH/DwkCDTACDTYCJjcCIjMCGisCFyYAAhYo/wwGAg0f/wD/Ag0f/w0GAiAv/wIOQf8CIC//DwsCICsCGisC
FiYCEyMCESECESACESECEyMCFiYCGisCICsPCwIOGQIOHwISIwIWJgIXJwIYKAIXJwIWJgISIwIOHwIOGQ8LAik5AiY2AiIzAh8vAhwsAhgpAhUmAhIiAg8f
AgscAggYDggEEi5FVAYNGiYzQE8GDRomMztKBBIuNkUEMD9HYwYrOkJPW2gGJjVCT1toBCAvR2MGAA8JAig+AiRCBCAxNEYEHS44SgQZKjxNAhZRAhJUBA8i
RFcEDB9HWw8JAhJI/wISJAISQwISTQQSJDxP/wISTAISQg8JAhJFAhJNBBIkPU4CEkkCEk4EEiQ/UgQSJD5SAhJPAhJFDwkCEkr/AhIl////////DwsCI1n/
BCM0R1kEIjRHWQQgMkdZBB4wR1kEGixHWQILZ/8ECx1VZ/8PCQISSf8CEiUCEkX/AhIl/wISTP8SDAQZKDNC/wACEkn/AhIlAhJF/wISJf8CEkz/DwkGDSQ6
S2F3BhQqOktbcQYbMjpLU2oGIjk6S0xiAipbBiE3OktOZAYZLzpLVmwGEyg6S11yBg0iOktjeA8JAhM+AhFGBBQWNUcCGkICGkYCN0oEERM3SwIOSAIRPw8J
BBIlRVgEEiU9WAQSJTZYBhIlMENGWAYSJSo8RlgEEjVGWAQSL0ZYBBIqRlgEEiRGWBMNAAQjMD1KAilEAAQSJUVYBBIlPVgEEiU2WAYSJTBDRlgGEiUqPEZY
BBI1RlgEEi9GWAQSKkZYBBIkRlgPCQQSJTxSBBIlNUsEEiUtQwQSJSY8AhI0BBIlKj4EEiUxRgQSJThOBBIlP1UPCQIlXAIkXAQkNkpcBCM1SlwEIjRKXAQf
M0pcBBkwSlwEDCtKXAQNIUpcDwkEFipRZQQVL01mBBQ0SGcIEyQmOERVV2gIEiQqPEBRV2gGEiMuTVhpBhEjMUlYagYRIjVGWWoEECJZaw8JBBIlQ1X//wIS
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
AjZKAhdLAg9LBA4iOEsCD0sCF0sSDAI2TwIhUAIZNgIUKAIRRgIQTwQPJDxTBA8kQFQEECU/VAQSKDxSAhZOAh9EDggCEkcCElAEEic9UAISSwISUQQSJ0BU
AhJSAhJJDggCEkX/AhIn//////8OCgIeVv8EHjFCVgQdMEJWBBsvQlYEGCxCVgIMYv8EDB1RYv8OCAIgQwIWTAQRJj1QAg9RAg9SAhEmAhVMAiBOEQsEGSs3
Sf8AAiBDAhZMBBEmPVACD1ECD1ICESYCFUwCIE4OCAYPJzlMXnYGFi85TFZuBh83OUxOZgIoXQYgNzlMTWUGGTE5TFRsBhMqOUxbcgYNJDlMYXgOCAIPPAIR
RAIxRQIYPwIYRAIzRwIPRgIOPQ4IBBInPlMEEiY4UwQSJjFTBhImKz5AUwQSOD9TBBIyP1MEEiw/UwQSJz9TEw0ABBwsOkoCH0cCJ0AABBInPlMEEiY4UwQS
JjFTBhImKz5AUwQSOD9TBBIyP1MEEiw/UwQSJz9TDggEEic6UwQSJzFKBBInJ0ACEjYEEicoPgQSJy9GBBInNk0EEic9VA4IAh9U/wQfMkBUBB4yQFQEHDBA
VAQWLkBUBAspQFQEDB9AVA4IBBYqTmMEFS9JZAQUNEVkBBQ4QGUIEyYrPDxOUmYGEiYvSlNmBhIlM0VTZwQRJVRnDggEEic7UP//AhJQ/wQSJztQ//8OCAIg
RAIWTgQRKDxTBA8kQFX/BBEoPFMCFk4CIEQOCAISUP8EEic7UP//////DgsCEkQCEk4EEic7UgQSJ0BU/wQSJzxTAhJPAhJGAhIn//8OCAIhRwIWRQIRKAIP
JP8CESgCFUcCIEgOCAIMTf8CIjf//////w4LBAwhPFAEDiM5TgQRJjdLBBUpNEgEGCwyRQIcQQIgPgIkOgIiNgIMMQIKKRIPAjVI////AiNaAhdmBhEoNUhV
bAYPJDVIWW7/BhEoNUhVbAIXZgIiWgI1SP//DggEDiQ6TgQUKjNIAhpCAiE8AiA9AhlEBBMnNUoEDSI6UA4KBBInO1D//////wISXP8CS1z/DggEDyM4TP8E
DyQ4TAIRTAIYTAI4TP//DggGEic5TV90//////8CEnT/DgoGEic5TV90//////8CEoD/Am+A/w4IAgwx/wIdMQIdUAIdWQQdMUdbAh1ZAh1RDggEEidbb///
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
JEMCKT8CJDsCDDYCCi0TEAI7Uf///wIoYwIacQYULjtRXXgGESg7UWN7BhAnO1FlfAYRKDtRY3sGFC47UV54AhpxAidkAjtR//8PCQQOJ0BYBBQtOlIEGzM0
SwIhRQInQAIgRwQZMTVOBBMqPFQEDSRBWg8MBBQqQln///////8CFGf/AlNn//8PCQQQJz5V//8EECg+VQITVQIcVQI+Vf//DwkGFCo/VmuC////////AhSC
/w8MBhQqP1Zrgv///////wIUj/8CfI///w8JAgw2/wIfNgIfWAIfYgQfNk1lBB82TmUCH2ICH1kPCQQUKmZ8//8EFExmfAQUVmZ8BhQqQlpmfP8EFFdmfAQU
TWZ8DwkCFCr//wIUTQIUVgQUKkJa/wIUVwIUTQ8JAhA/AhJKAjpQAh5T/wI8UwI2UAIQSgIPPw8JBBQqTXQEFCpCfwYUKj1Xa4QEFFNvhwQUUnCIBhQqPFNv
hwYUKj9Xa4QEFCpEfwQUKk90DwkCIFgCFVgEEilBWP8CFVgCHlgEGjJBWAQULEFYBBAnQVgMAgINOf8MAgIJVf8MAgIJov8SDAIjRgIZUAQULD1VBBEoQVgE
DyZDWgQOJUNb/wQPJkNaBBEoQVgEFCw9VQIZUAIjRhIMAjFHAiBHAhVHBBknMEcCMEf/////////EgwCHUcCD1EEFSI7VAI+VQI6UwIyTgIpSAIgPwIYNQIU
LQIRWP8SDAIXRAIRTgQWGzhRAjtSAjhPAiBFAiBRAjtVAj9WBBEUO1UCD1ACEEQSDAI2UAIuUAInUAQhNzpQBBowOlAEFSo6UAQQJDpQAgxb/wI6UP//EgwC
GlMCGVMCGC0CGCwCF0ICFk8CNlQCP1cCQFcEExQ7VQIRUAIRRBIMAjZTAiRTAhs6AhUsAhJLAhBVBA8mQFkEDyZEWgQQJ0NaBBIrP1gCF1MCIkgSDAIQWv8C
O1UCNk8CMUoCLUYCKkICJz8CJDwCIjkCIDcCHzYSDAIhSQIWUwQSKj9XBBEoQVcEFDE7UwIbSgIXVAQRJ0BZBA8lRFoEEClBWQIUVQIfShIMAiBGAhVQBBAo
PFUEDiRBWAQNJEJZBA8oQlkCE1kCHVcCPVQCMU8CFkcCFjYJAwIRJwIOKgIRJwkGAhIq/wIRKAIQJgIOJAIMIBIMAhMr/////wIUKgIVKQIWKAACFCoCES0C
FCoTDQITPgIORwQSFTFKAjNLAi1IAiZDAiA7Ah00Ah0xAAIdMwIaNgIdMw8JAhEnAg4qAhEnAP//AhEnAg4qAhEnDwgCKj///wIQWP8CKj///xMQAis2AiU8
Ah83AhszAhgvAhYtAhQrAhQq/wIUKwIWLQIYLwIbMwIfNwIlPAIrNhMQAhMdAgwkAhEpAhYtAhkwAhwyAh00Ah41/wIdNAIcMgIZMAIWLQIRKQIMJAITHRMQ
AjdOAjRLAjFIAi1FAipBAic+AiQ7AiA4Ah01AhoxAhcuAhQrAhAoAg0lAgohAgceEgwEGjlgdQQSQVtwBg8hMURWawYOIDNEUWYGDyExRExhBhJBR1xlhQYa
OUJXXowGPVJbbX2PBjhNWmt/kAYzSFttfY8ELkNejQQpPmWFBgASDAI1UgIxVgItWgQpP0deBCU8SmIEIThOZgQdNVFpAhptAhZwBBMsWnQEEClddwQMJmB7
EgwCFmD/AhYu/wIWVgIWYwQWLktpBBYuUWv/BBYuS2kCFmMCFlUSDAIWVwIWYwQWL01oBBYvUWkEFi9NZwIWYAIWaAQWL1FtBBYvVW8EFi9RbQIWaAIWWhIM
AhZj/wIWL////////////xIPAi14/wQtRV94BC1EX3gELERfeAQrQ194BClBX3gEJz9feAQjPV94BB85X3gCDIv/BAwlc4v//xIMAhZi/wIWL///AhZc/wIW
L///AhZm/xcRBCAzRFcEHTZBWgQgM0RXAP8CFmL/AhYv//8CFlz/AhYv//8CFmb/EgwGDi1MZYSiBhY1TGV9mwYdPUxldZMGJUVMZWyLAi6DAjd6Ai6DBiZF
TGVtiwYfPUxldJIGGTZMZXuZBhMwTGWBngYNKkxlh6QSDAIaTgITWgQYH0NfAkZgAkJdAiBWAiBcAkZjAkplBBMcR2QCD18CGFISDAQWL113BBYvVXcEFi9N
dwQWL0Z3BhYvP1xedwYWLzhUXncGFi8yTV53BBZGXncEFkBedwQWOV53BBY0XncEFi5edxgSAjw9BC1AUWQCMGACOVgA/wQWL113BBYvVXcEFi9NdwQWL0Z3
BhYvP1xedwYWLzhUXncGFi8yTV53BBZGXncEFkBedwQWOV53BBY0XncEFi5edxIMBBYvUG8EFi9HZgQWLz9dBBYvN1UCFk0CFkQEFi8xTgQWLzlWBBYvQF4E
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
YgQQKUtkBBEsR2ICFl0CIlETDQIiTAIXWAQRLEJdBA4oR2EEDidJYgQPK0ljAhRiAh9hAkRfAj5cAjJWAhdMAhg6CgQCEykCDi7/AhMpCQYCEy3/AhIsAhEq
Ag8nAg4iEw0CFC//////AhUuAhYtAhcsAAIXLAISMf8CFywVDwIVQwIPTQQTGDZRAjhTAjRRAi1OAiZHAiI/Ah84Ah82AAIhNgIcO/8CITYRCwITKQIOLv8C
EykA//8CEykCDi7/AhMpDwgCLkX//wIRYv8CLkX//xUTAjA6AilEAiQ+AiA6Ahw2AhozAhgxAhYvAhUu//8CFi8CFzECGjMCHDYCIDoCJD4CKUQCMDoVEwIV
HwILJgIRKwIVLwIZMwIcNQIeNwIgOQIgOgIhOgIgOgIgOQIeNwIcNQIZMwIVLwIRKwILJgIVHxUTAj1XAjpUAjdRAjROAjFLAi5IAitEAihBAiQ+AiE7Ah44
Ahs1AhgyAhUvAhIsAg8pAgwmAgkjAgYgEw0EHT5qggQURmV9BhElNUpgeAYPIjhLW3MGDyM4S1ZtCBElNUpRaHGSBhRGS2NpmwgdPkZeZXqKngZBWWR3jKAG
PFRkd4ygBjdPZXqKngQySmmbBC1EcZIGABQOAjpZAjZdAjJhBC5ISmUEK0VOaQQnQlJtBCM+VXAEIDpZdAIcdwIZewIWfgQTMGOBBBAsZoQEDClphxQOAhdq
//8CFzL/AhddAhdsAhdyBBcyVXUEFzJZdgQXMlV1AhdyAhdrAhdcFA4CF14CF20CF3IEFzNXdAQXM1dzAhdtAhdsAhd1BBczWXkEFzNdegQXM1l5Ahd2Ahdw
AhdgFA4CF23//wIXM/////////////8UEgIxhP//BDFMaYQEMEtphAQvSmmEBC5JaYQELEdphAQpRWmEBCZCaYQEIT5phAINmf//BA0ofpn///8UDgIXbP//
Ahcz/wIXZf//Ahcz//8CF3D//xgSBCI3S2AEHztHYwQiN0tgAAIXbP//Ahcz/wIXZf//Ahcz//8CF3D//xQOBg4wVG+TtAYVOFRvi60GHD9Ub4SmBiRHVG98
nwYrT1RvdJcCM48CPIcCM5AGLE5Ub3aYBiVGVG99nwYeQFRvhKUGGDlUb4qrBhMzVG+QsAYNLVRvlrYUDgIeVQITYgIWaAQaI0tpAkpoAiNjAiNeAiNoAk1t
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
//8EGDZnhf//////FQ8COm0CKn4CIYcEG0JljQQXOG+RBBQ0dJMEEzJ2lAQSMXaVBBMydpUEFDR0kwQXOG+RBBtCZY0CIYcCKn4COm4VDwIYhP//BBg2ZoT/
/////////////xUPAhhgAhhwAhh3BBg2V3sEGDZdfP8EGDZXegIYdwIYcAIYXwIYNv////8VDwI7cgIqfQIhegQbQm52Ahc4AhQ0AhMyAhIxAhMyAhQ0AhY4
BBpCcXgCH3sCKH4CN3MVDwINef//AjRS//////////////8VDwQPL2GBBBMzX34EFzdcegQbO1l3BCA/VnQEJENUcAQpSFBtBC5MTWkCM2UCOGECPl0COFkC
FVQCE0wCEkAWEAJNav8CN4ACJpACHZkGFz1NanqfBhQzTWqEowYSL01qh6QGEi9NaoelBhMyTWqEowYWPE1qe6ACHJsCJZICNYICTWr/FQ8EEDNgggQVOVp8
BBs/VHYEIUVOcAInagItZAIyXgI3XAIxYgIqaAQkR0puBB5AUXQEGTpXeQQTNFx/BA0vYYQVEwQYNmaE//////////////8CGJv//wJ+m////xUPBBEuXXr/
////BBEvXXoEEjZdegIVegIbegIoegJdev////8VDwYYNlt4nbv//////////////wIYu///FRMGGDZbeJ27//////////////8CGNH//wK10f///xUPAg1L
//8CLUv/Ai11Ai2GAi2NBC1LbJEELUt0kv8ELUtskQItjQIthQIvdBUPBBg2jKn/////BBhejKkEGG+MqQQYdoypBhg2VnqMqQYYNlx7jKn/Bhg2VnmMqQQY
dYypBBhujKkEGV2MqRUPAhg2/////wIYYAIYcQIYeAQYNld7BBg2Xn3/BBg2V3sCGHcCGG8CGV8VDwIhWQITagIWcwQZI1J4Alx8AmB/AiqA//8CYH8CXHwE
GCVSeQIVcwIRagIgWhUPBBg2dKUEGDZltQQYNly+Bhg2VnuexAYYNlJyp8gGGDZPbqvKBBhsrcsEGGutzAQYbK3MBhg2Tm6rygYYNlByp8gGGDZUe57EBBg2
Wr4EGDZjtQQYNnOmFQ8CNnwCJnwCHnwEGj5ffAQYN198/wQZPF98Ahx8AiN8Ai58BChIX3wEIkJffAQcPF98BBc3X3wEEzJffBELAhpTAhpfAhtjAkhlAiFl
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
GjpvkP///////////////wIaqP//Aomo////FhAEETJlhf//////BBI0ZYUEFDtlhQIYhQIehQIshQJlhf////8WEAYaOmKDq8z///////////////8CGsz/
/xYUBho6YoOrzP///////////////wIa5P//AsXk////FhACDVH//wIxUf8CMX4CMZACMZkEMVFznQQxUX2fBDFRfqAEMVF9nwQxUXSdAjGYAjGPAjR9FhAE
GjqYuP////8EGmWYuAQad5i4BBp/mLgGGjpbg5i4Bho6Y4WYuAYaOmWGmLgGGjpjhZi4Bho6XIOYuAQafpi4BBp1mLgEHGSYuBYQAho6/////wIaZwIaeQIa
gQQaOlyFBBo6ZYcEGjpniAQaOmWHBBo6XYUCGoACGngCHGYWEAIlYAITcgIXewQbJ1mCAmSGAmiJAi2LAi2M/wJpiwJmiQJhhgQZKFaCAhZ8AhJyAiRhFhAE
Gjp+swQaOm3EBBo6ZM4GGjpdh6vUBho6WX212QYaOlZ4udwEGna83gQadb3e/wYaOlV2vN4GGjpXeLrcBho6Wn212QYaOl6Hq9QEGjpkzgQaOm7EBBo6f7QW
EAI6hwIphwIghwQbQ2eHBBk7Z4f/BBtBZ4cCHocCJocCMYcEK09nhwQmSWeHBCFEZ4cEHD9nhwQXOmeHBBM2Z4cSDAIdWQIcZgIdawJLbQJQbgIjbgIWbgQR
MVBuBBAwUG4CEW4CFm4CImoYEgJXdAI6dQIsdgIjVwIdQAIZOAQWNDhiAhRvAhN1BBI0VXkEEjJbewQTMl18BBMzXXwEFTVbewQYO1V4Aht0AiJsAi9fEgwC
F2MCF3ECF3YEFzZXdwQXNlh1AhdtAhd1BBc2XHoEFzZbewIXegIXdAIaZhIMAhdl//8CFzb//////////xIPAip///8EKUZgfwQoRmB/BCdFYH8EJUNgfwQi
QWB/BB49YH8CDZH//wQNJ3eR//8SDAIxXgIjawIbcgQWOVR2BBQzWngCEnj/AhMzBBY7bG4CGnACInECMWwYEgQlOlNoBCA/Tm3/BCU6U2gA/wIxXgIjawIb
cgQWOVR2BBQzWngCEnj/AhMzBBY7bG4CGnACInECMWwSDAYQNVJwjbEGGDxScIarBh9EUnB+pAYnTFJwd5wCL5MCOIoCMJIGKExScHaaBiFFUnB9oQYaPlJw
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
V4AEH0VehgQZP2SLBBM5aZEEDjRulhcVBBo8dJX/////////////////Ahqv//8Cj6////8XEQQSM2mL/////wQSNGmLBBM2aYsEFD1piwIYiwIfiwIuiwJp
i///////FxEGGjxmiLLU/////////////////wIa1P//FxUGGjxmiLLU/////////////////wIa7v//As7u////FxECDVT//wIzVP//AjODAjOWAjOfBDNU
eKMEM1SCpgQzVIOmBDNUgqYEM1R5owIzngIzlQI3gxcRBBo8nsD//////wQaaZ7ABBp7nsAEGoSewAYaPF6JnsAGGjxni57ABho8aYuewAYaPGeLnsAGGjxf
iJ7ABBqDnsAEGnqewAQfaJ7AFxECGjz//////wIaawIafgIahgQaPF+LBBo8aY0EGjxrjgQaPGmNBBo8YIoCGoYCGnwCH2oXEQInYwIUdQIXfwQbKlqGAmWK
AmqOAmyQAi+R//8CbZACao4CZYsEGitahgIWfwISdgImYxcRBBo8hboEGjx0ywQaPGvVBho8ZI2x3AYaPF+Du+EGGjxbfsDkBho8WXvD5gQaesTnBBp5xegE
GnrE5wYaPFh7w+YGGjxafsDkBho8XYO74QYaPGKNstwEGjxp1QQaPHPLBBo8hLsXEQI+iwIsjAIjjAQdR2uMBBs+a4wEGj1rjAQaPmuMBBxFa4wCIIwCKIwC
M4wELVJrjAQnTGuMBCJGa4wEHUFrjAQYPGuMBBQ3a4wTDQIeXAIcaQIebwQfH05xAlNyAiZyAhhyBBM0VHIEETFUcgQRNFRyAhNyAhhyAiVtGRMCXHgCPnkC
L3sCJVoCH0MCGzoEFzY6ZQIVcgIUeQQTN1d9BBM0XoAEEzRggQQTNGGBBBQ1YIEEFjhefwQZPld8Ah13AiRwAjFiEw0CGGUCGHMCGHkEGDhZfAQYOFx7BBg4
WngCGHECGHoEGDhffwQYOF+AAhh/Ahh5AhxqEw0CGGn//wIYOP///////////xMRAiuE//8EK0lkhAQqSWSEBClIZIQEKEdkhAQmRWSEBCNCZIQEHz9khAIN
l///BA0pfJf///8TDQIzYAIlbgIddQQYPVZ5BBU3XHwEEzVefQITff8CFTUEGD5wcwIcdAIldgI0cBgSBCY8Vm0EIUFRcf8EJjxWbQACM2ACJW4CHXUEGD1W
eQQVN1x8BBM1Xn0CE33/AhU1BBg+cHMCHHQCJXYCNHATDQYQNlV0lLkGFz1VdI2zBh1DVXSGrQYkSlV0gKYGK1JVdHifAjKYAjqQAjGYBilPVXR7oAYiSFV0
gqgGG0BVdImvBhQ5VXSQtQYOMlV0l7sTDQIYVQIUYgIWZwQYGkdpAkdnAiFiAiFfAiFpAkpsBBUbSmwCE2sCEWUCGVcTDQQYOGGABBg4WoAEGDhUgAQYOE2A
BBg4R4AGGDhBX2GABhg3O1lggAQYU2CABBhNYIAEGEdggAQYQl+ABBg8X4AEGDdfgBgSBDc+XGEEKEJYcQItbAI4YQAEGDhhgAQYOFqABBg4VIAEGDhNgAQY
OEeABhg4QV9hgAYYNztZYIAEGFNggAQYTWCABBhHYIAEGEJfgAQYPF+ABBg3X4ATDQQYOFuCBBg4UnkEGDhJcAQYOEBnAhheAhhRAhhZAhhgBBg4PGcEGDhF
bgQYOE51BBg4VnwEGDhdgxMNAiyB//8ELEthgQQrS2GBBCtKYYEEKUlhgQQnR2GBBCRFYYEEGUJhgQQMPWGBBA00YYEEDyVhgRMNBB48epgEHUF1mQQdRnCa
BBxLa5sEG09nnAQaU2OcCBk4PFdfen6dCBk3QVtbdX+eBhg3RXF/ngYYNkltf58GFzZOaICfBBc2gKAEFjWAoBMNBBg4Wnr/////Ahh6//8EGDhaev////8T
DQI0YgIlcAIdeAQYPVh9BBU3XoAEEzRhggQTNGKCBBM0YYIEFTdegAQYPVh9Ah14AiVwAjNiEw0CGHr//wQYOFp6////////////ExECIGACGHACGHgEGDhW
fQQYOF2ABBg4YIEEGDhhggQYOGCBBBg4XoAEGDhYfgIYeQIYcwQYODlmAhg4////Ew0CNWgCJmsCHmgCGT8CFTcCEzT//wIVNwIXPgIcbAIkbQIzaxMNAg12
//8CMlL///////////8TEQQMLlt8BA8xWHkEEjNWdgQVNlRzBBg5UXAEHDtPbQQfPkxqBCNBSWYEJ0VGYwIrXwIvXAIzWAI0VAIuTwIOSgIMRAIKOBkXAlRu
Ak9u/////wI6gwIolQIfnwYZQE9ufqUGFTdPboaoBhM0T26JqgYTM09uiqsGEzRPbomqBhU3T26GqAYZQE9ufqUCHp8CKJYCOYQCT27///8TDQQPMll6BBQ4
UnQEGj5MbQQgREZnAidhAi1bAjNXAixdAiZkBB9BR2oEGTpOcAQTNFR2BA4vWXwTEQQYOFp6////////////AhiN//8Cco3///8TDQQTM1R1/////wQUN1R1
AhZ1Aht1Aih1AlR1////Ew0GGDhWdpS0////////////Ahi0//8TEQYYOFZ2lLT///////////8CGMf//wKrx////xMNAg1J//8CKEkCKHQCKIICKIgEKElo
iwQoSWuLBChJaIsCKIgCKIICLnUTDQQYOIys////BBhkjKwEGHGMrAQYd4ysBhg4V3qMrAYYOFt7jKwGGDhYe4ysBBh4jKwEGHKMrAQeZYysEw0CGDj///8C
GGQCGHECGHcEGDhXegQYOFt7BBg4WHsCGHgCGHICHmUTDQIZUAIUXwIXaAQZGkltAlBwAiZxAiZyAiZxAlBwBBUZSG0CE2gCEWACF1ETDQQYOG+bBBg4YaoE
GDhZsQYYOFR5kbYGGDhRc5i5BBhwmrsEGHCbvAQYcJq7Bhg4UHOYuQYYOFN5kbYEGDhYsQQYOGCqBBg4bpwTDQIscwIeeAIYeAQVN1h4/wIXeAIdeAIoeAQj
RFh4BB4/WHgEGTtYeAQVN1h4BBEzWHgPAwIOTf//DwMCCXX//w8DAgnh//8XEQIxXAIkaQIdcAQYO1F1BBU2V3gEEzNZegQRMlt7BBExW3wEEDFcfAQRMVt8
BBEyW3sEEzNZegQVNld4BBg7UnUCHXACJGkCMVwXEQJEYAI2YAIkYAIaYAQdOkBgBCArQGACQGD/////////////FxECKlwCGWoCEnAEGS9OcwQfIlN0AlN0
Ak5xAkdsAj1mAjReAitVAiNLAh1CAhg7AhV5AhR5/xcRAiRYAhFmAhZsBBonTG8CUHACS24CKWkCKV4CKWsCTHICVHUCVnYCVHYEFB1NdAISbwIQaAIaWBcR
AkttAkNtAjttAjRtBC1NTm0EJ0ZObQQhQE5tBBs5Tm0EFjNObQQRLk5tAg19//8CTm3///8XEQIgcf8CH3ECHzsCHjsCHToCHVQCHGYCG28CRXQCU3YCV3cC
VnYEFx1OdAIUcAISaAIbWBcRAk5xAjhxAixyAiNTAh1CAhg6AhViAhNwAhJ2BBEyVXoEETFbfAQSMlx8BBQ1WnsEFztUeAIbdAIibAIwXxcRAhJ7//8CUHUC
S28CRmkCQmQCPmACOlwCN1gCNFUCMVICL08CLE0CK0sCKUoCKEkXEQIwXgIibAIbcwQXOlN2BBU0WHgEFTVYdwQXO1R0BBtKS28CI2UCH3EEFzlNeAQTMlp7
BBExXHsEEjZXegIWdwIdcAIrYRcRAixbAh9pAhdwBBM3UHUEEDFWdwQPL1l5BA8wWnoEETZaegIUegIbeQIpdwJTdQJMcQI8bAIbZAIbWAIcQQoEAhYxAhA3
/wIWMQoIAhU3//8CFDUCEzMCETACDy0CFCgXEQIXOf///////wIYOP8CGTcCGjYCGzUAAho1AhQ7/wIaNhkTAhxPAg5bAhJhBBUeQGQCRGYCQ2YCP2QCOWEC
MlsCLFQCKE0CJkcCJUMCJUIAAidCAiFI/wInQhMNAhYxAhA3/wIWMQD/////AhYxAhA3/wIWMRMLAjhV////AhR5//8COFX///8ZFwI7RQI0UwIuTwIpSgIl
RgIhQgIePwIcPAIaOgIZOQIYOP//Ahk5Aho6Ahw8Ah4/AiFCAiVGAilKAi5PAjRTAjtFGRcCGiQCDCsCDzECFTYCGToCHT0CIEACI0MCJUUCJkYCJ0YCJ0cC
J0YCJkYCJUUCI0MCIEACHT0CGToCFTYCDzECDCsCGiQZFwJLawJHaAJEZQJBYgI+XwI7XAI4WAI1VQIxUgIuTwIrTAIoSQIlRgIiQwIePwIbPAIYOQIVNgIS
MwIPMAIMLQIIKQIFJhcRBCNLhaMEGFWAngYTLUBae5kGESpEXHaUBhEpRV1xjwYRKkRcbIoGEy1AWmeFBBhVYoAGI0tde461BFh2g8AGU3F+mKvFBk5sfJSv
xwZJZ3uUr8gGRGJ8lK/HBj9dfpirxQQ6WIPABDVTjrU=`
  };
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

  function frame(time) {
    requestAnimationFrame(frame);
    try {
      const dpr = window.devicePixelRatio || 1;
      // Render at least 2x and let the browser downscale (supersampling). This
      // makes small text/thin strokes look smooth — like the game's SDF font —
      // instead of pixelated. curDpr = total device scale, used for snapping.
      const devScale = Math.max(dpr, 2);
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
      status = `cam ${cam.x.toFixed(0)},${cam.y.toFixed(0)} zoom ${cam.zoom.toFixed(2)} vw ${cam.vw.toFixed(0)} vh ${cam.vh.toFixed(0)} sx ${sx.toFixed(3)} rig:${rig ? 'Y' : 'N'}`;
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

      // Demo: all 5 custom bee types with in-game HUD, arranged right of player.
      const demo = [
        ['worker', 240, -130, { name: 'Пчела-работник', hp: 40, maxHp: 40, rarity: 0, gender: 'm' }],
        ['baby', 240, 130, { name: 'Пчелёнок', hp: 20, maxHp: 20, rarity: 0, gender: 'm' }],
        ['soldier', 420, -130, { name: 'Пчела-солдат', hp: 90, maxHp: 90, rarity: 2, gender: 'm' }],
        ['lady', 420, 130, { name: 'Пчела-леди', hp: 60, maxHp: 60, rarity: 3, gender: 'f' }],
        ['queen', 610, 0, { name: 'Королева пчёл', hp: 1500, maxHp: 1500, rarity: 6, gender: 'f' }],
      ];
      for (const [name, dx, dy, hud] of demo) drawMob(name, cam.x + dx, cam.y + dy, toScreen, sx, time, hud);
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
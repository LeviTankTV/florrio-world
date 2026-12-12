import { mkdirSync, writeFileSync } from 'node:fs';
mkdirSync('data/art/honey-garden/tiles', { recursive: true });

// Budget = original slot byte size (in-place overwrite must not exceed it).
const BUDGET = {
  wax_floor_c_0: 1912, wax_floor_c_1: 1889, wax_floor_c_2: 1882, wax_floor_c_3: 1909,
  comb_wall_c_0: 1128, comb_wall_l_0: 1030, comb_wall_tl_0: 1133, comb_wall_bri_0: 1438,
  honey_c_0: 1158, honey_c_1: 1168, honey_c_2: 1148, honey_c_3: 1167,
};

const head = '<svg viewBox="0 0 256 256">\n';
const tail = '</svg>\n';

// hex(cx, cy, r) pointy-top hexagon path subpath
function hex(cx, cy, r) {
  const w = Math.round(r * 0.866);
  const h = Math.round(r / 2);
  return `M${cx} ${cy - r} ${cx + w} ${cy - h} ${cx + w} ${cy + h} ${cx} ${cy + r} ${cx - w} ${cy + h} ${cx - w} ${cy - h}Z`;
}

const files = {};

// --- wax floor: base + lighter wax patches + darker patches + cracks
function floor(name, p1, p2, p3) {
  files[name] = head +
    '<path fill="#f2c243" d="M0 0h256v256H0Z"/>\n' +
    `<path fill="#e9b83e" d="${p1}"/>\n` +
    `<path fill="#d9a52e" d="${p2}"/>\n` +
    `<path fill="#c9992b" d="${p3}"/>\n` + tail;
}
floor('wax_floor_c_0',
  'M24 40h64v28H24Zm120 96h72v32h-72ZM96 196h56v24H96Z',
  'M180 36h48v20h-48ZM40 132h40v24H40Zm124 88h64v20h-64Z',
  'M120 84h8v44h-8Zm84 60h40v6h-40ZM60 232h48v6H60Z');
floor('wax_floor_c_1',
  'M40 24h56v24H40Zm140 60h60v28h-60ZM64 168h68v28H64Z',
  'M20 108h44v20H20Zm160 96h56v20h-56ZM120 8h48v16h-48Z',
  'M200 40h6v48h-6ZM48 220h44v6H48Zm120-96h40v6h-40Z');
floor('wax_floor_c_2',
  'M16 72h72v28H16Zm104 112h64v28h-64ZM132 20h52v24h-52Z',
  'M96 140h48v20H96Zm124-84h36v24h-36ZM24 208h56v20H24Z',
  'M60 120h8v40h-8Zm140 96h44v6h-44ZM164 60h36v6h-36Z');
floor('wax_floor_c_3',
  'M56 16h60v26H56Zm84 140h72v30h-72ZM24 132h52v26H24Z',
  'M160 60h60v22h-60ZM40 216h60v22H40Zm160-120h36v20h-36Z',
  'M100 92h8v46h-8Zm96 116h44v6h-44ZM32 64h40v6H32Z');

// --- comb wall: base + stroked hex lattice + filled inner hexes; variants shade edges
function wallStroke(extra) {
  return '<path fill="none" stroke="#9a6a15" stroke-width="5" stroke-linejoin="round" d="' +
    hex(128, 64, 52) + hex(128, 192, 52) + hex(8, 128, 52) + hex(248, 128, 52) + extra + '"/>\n';
}
files['comb_wall_c_0'] = head +
  '<path fill="#d99b26" d="M0 0h256v256H0Z"/>\n' +
  `<path fill="#c88a1d" d="${hex(128, 64, 34)}${hex(128, 192, 34)}"/>\n` +
  wallStroke('') + tail;
files['comb_wall_l_0'] = head +
  '<path fill="#d99b26" d="M0 0h256v256H0Z"/>\n' +
  '<path fill="#b87f1a" d="M0 0h40v256H0Z"/>\n' +
  `<path fill="#c88a1d" d="${hex(168, 64, 34)}${hex(168, 192, 34)}"/>\n` +
  wallStroke(hex(64, 128, 52)) + tail;
files['comb_wall_tl_0'] = head +
  '<path fill="#d99b26" d="M0 0h256v256H0Z"/>\n' +
  '<path fill="#e8b23c" d="M0 0h256v24H0Zm0 0h24v256H0Z"/>\n' +
  `<path fill="#c88a1d" d="${hex(128, 96, 34)}"/>\n` +
  wallStroke(hex(128, 224, 52)) + tail;
files['comb_wall_bri_0'] = head +
  '<path fill="#d99b26" d="M0 0h256v256H0Z"/>\n' +
  '<path fill="#a8720f" d="M256 0v256h-40V0Zm0 256H0v-24h256Z"/>\n' +
  `<path fill="#c88a1d" d="${hex(96, 64, 34)}${hex(96, 176, 34)}"/>\n` +
  wallStroke(hex(200, 128, 52)) + tail;

// --- honey puddles: base + lighter blob + darker rim; variants place blob/edges
function honey(name, blob, rim, extra) {
  files[name] = head +
    '<path fill="#e0921f" d="M0 0h256v256H0Z"/>\n' +
    `<path fill="#f6b83d" d="${blob}"/>\n` +
    `<path fill="#a5661a" d="${rim}"/>\n` +
    (extra || '') + tail;
}
honey('honey_c_0',
  'M72 96l24-24h64l24 24v64l-24 24H96l-24-24Z',
  'M0 232h256v24H0Z',
  '<path fill="#fbc96a" d="M104 112l16-16h32l8 8-24 24h-24Z"/>\n');
honey('honey_c_1',
  'M0 64l32-32h96l32 32v64l-32 32H32L0 128Z',
  'M0 216h256v40H0Zm216-216h40v256h-40Z',
  '<path fill="#fbc96a" d="M48 72l24-24h40l8 8-32 32H48Z"/>\n');
honey('honey_c_2',
  'M96 0h96l32 32v96l-32 32H96l-32-32V32Z',
  'M64 224h192v32H64Z',
  '<path fill="#fbc96a" d="M128 24l24-24h32l8 8-40 40h-24Z"/>\n');
honey('honey_c_3',
  'M32 128l32-32h128l32 32v96l-32 32H64l-32-32Z',
  'M0 0h40v256H0Zm0 0h256v32H0Z',
  '<path fill="#fbc96a" d="M80 136l24-24h48l8 8-40 40H80Z"/>\n');

let fail = 0;
for (const [name, body] of Object.entries(files)) {
  const len = Buffer.byteLength(body);
  const budget = BUDGET[name];
  const ok = len <= budget;
  if (!ok) fail++;
  writeFileSync(`data/art/honey-garden/tiles/${name}.svg`, body);
  console.log(name, len, '/', budget, ok ? 'OK' : 'TOO BIG');
}
console.log(fail ? 'FAILURES: ' + fail : 'all fit');
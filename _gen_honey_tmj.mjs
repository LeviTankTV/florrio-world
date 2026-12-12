import { readFileSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';

const tsj = JSON.parse(readFileSync('_recon/tileset.tsj', 'utf8'));
const imgToGid = {};
for (const t of tsj.tiles) imgToGid[t.image] = t.id + 1;
const G = {
  floor: [imgToGid['pyramid_floor_c_0.svg'], imgToGid['pyramid_floor_c_1.svg'],
    imgToGid['pyramid_floor_c_2.svg'], imgToGid['pyramid_floor_c_3.svg']],
  wall: [imgToGid['pyramid_wall_c_0.svg'], imgToGid['pyramid_wall_l_0.svg'],
    imgToGid['pyramid_wall_tl_0.svg'], imgToGid['pyramid_wall_bri_0.svg']],
  honey: [imgToGid['pvp_c_0.svg'], imgToGid['pvp_c_1.svg'],
    imgToGid['pvp_c_2.svg'], imgToGid['pvp_c_3.svg']],
};
console.log('gids:', JSON.stringify(G));

const W = 48, H = 48;
// deterministic pseudo-noise
function rnd(x, y, s) {
  let h = (x * 374761393 + y * 668265263 + s * 987642113) >>> 0;
  h = (h ^ (h >> 13)) >>> 0;
  h = (h * 1274126177) >>> 0;
  return ((h ^ (h >> 16)) >>> 0) / 4294967296;
}
const ground = new Array(W * H).fill(0);
const wall = new Array(W * H).fill(0);

// perimeter walls
for (let x = 0; x < W; x++) {
  wall[x] = 1; wall[(H - 1) * W + x] = 1;
}
for (let y = 0; y < H; y++) {
  wall[y * W] = 1; wall[y * W + W - 1] = 1;
}
// hive: ring of walls around center (10x10) with a south door gap
const hx0 = 19, hy0 = 17, hx1 = 28, hy1 = 26;
for (let x = hx0; x <= hx1; x++) { wall[hy0 * W + x] = 1; wall[hy1 * W + x] = 1; }
for (let y = hy0; y <= hy1; y++) { wall[y * W + hx0] = 1; wall[y * W + hx1] = 1; }
wall[hy1 * W + 23] = 0; wall[hy1 * W + 24] = 0; // south door
// a few interior wall segments
for (let x = 8; x <= 14; x++) wall[36 * W + x] = 1;
for (let y = 8; y <= 14; y++) wall[y * W + 38] = 1;

// ground: wax variants + honey puddles
const puddles = [
  { x: 10, y: 10, r: 3 }, { x: 36, y: 12, r: 2 }, { x: 12, y: 38, r: 3 }, { x: 38, y: 36, r: 2 },
];
for (let y = 1; y < H - 1; y++) {
  for (let x = 1; x < W - 1; x++) {
    const i = y * W + x;
    if (wall[i]) continue;
    let inPuddle = false;
    for (const p of puddles) {
      const d = Math.hypot(x - p.x, y - p.y);
      if (d <= p.r) { inPuddle = true; break; }
    }
    if (inPuddle) ground[i] = G.honey[Math.floor(rnd(x, y, 7) * 4) % 4];
    else ground[i] = G.floor[Math.floor(rnd(x, y, 1) * 4) % 4];
  }
}
// wall variants: corners tl/bri, left column l, rest c
for (let y = 0; y < H; y++) {
  for (let x = 0; x < W; x++) {
    const i = y * W + x;
    if (!wall[i]) continue;
    if (x === 0 && y === 0) wall[i] = G.wall[2];
    else if (x === W - 1 && y === H - 1) wall[i] = G.wall[3];
    else if (x === 0) wall[i] = G.wall[1];
    else if (x === hx1 && y === hy1) wall[i] = G.wall[3];
    else wall[i] = G.wall[0];
  }
}

function layer(name, cells, id) {
  const raw = Buffer.alloc(W * H * 4);
  for (let i = 0; i < W * H; i++) raw.writeUIntLE(cells[i], i * 4, 4);
  const gz = gzipSync(raw);
  return {
    compression: 'gzip', encoding: 'base64', data: gz.toString('base64'),
    height: H, id, name, opacity: 1, type: 'tilelayer', visible: true, width: W, x: 0, y: 0,
  };
}

const objs = [
  { height: 0, id: 100, name: 'to_garden', point: true, properties: [
    { name: 'map', type: 'string', value: 'garden' },
    { name: 'warp_point', type: 'string', value: 'from_honey_garden' }],
    rotation: 0, type: 'warp', visible: true, width: 0, x: 24 * 512 + 256, y: (H - 3) * 512 },
  { height: 0, id: 101, name: 'from_garden', point: true, rotation: 0,
    type: 'warp_destination', visible: true, width: 0, x: 24 * 512 + 256, y: (H - 3) * 512 + 64 },
  { height: 2048, id: 102, name: '', rotation: 0, type: 'respawn_area', visible: true,
    width: 2048, x: 20 * 512, y: (H - 6) * 512 },
  { height: 0, id: 110, name: '', rotation: 0, type: 'spawn_mobs', visible: true, width: 0,
    x: 6 * 512, y: 6 * 512,
    polygon: [{ x: 0, y: 0 }, { x: 14 * 512, y: 0 }, { x: 14 * 512, y: 10 * 512 }, { x: 0, y: 10 * 512 }],
    properties: [
      { name: 'density', type: 'string', value: '1.2' },
      { name: 'difficulty', type: 'string', value: '-2' },
      { name: 'mobs', type: 'string', value: 'bee:59;ladybug:54;bumble_bee:8;ant_baby:20' } ] },
  { height: 0, id: 111, name: '', rotation: 0, type: 'spawn_mobs', visible: true, width: 0,
    x: 28 * 512, y: 6 * 512,
    polygon: [{ x: 0, y: 0 }, { x: 18 * 512, y: 0 }, { x: 18 * 512, y: 14 * 512 }, { x: 0, y: 14 * 512 }],
    properties: [
      { name: 'density', type: 'string', value: '1.4' },
      { name: 'difficulty', type: 'string', value: '0' },
      { name: 'mobs', type: 'string', value: 'bee:59;hornet:43;bumble_bee:8;spider:30' } ] },
  { height: 0, id: 112, name: '', rotation: 0, type: 'spawn_mobs', visible: true, width: 0,
    x: 6 * 512, y: 26 * 512,
    polygon: [{ x: 0, y: 0 }, { x: 16 * 512, y: 0 }, { x: 16 * 512, y: 16 * 512 }, { x: 0, y: 16 * 512 }],
    properties: [
      { name: 'density', type: 'string', value: '1.0' },
      { name: 'difficulty', type: 'string', value: '-4' },
      { name: 'mobs', type: 'string', value: 'ladybug:54;bee:59;ant_worker:25;rock:23' } ] },
];
const tmj = {
  class: 'map', compressionlevel: -1, height: H, infinite: false,
  layers: [
    layer('ground', ground, 1), layer('wall', wall, 2),
    { draworder: 'topdown', height: H * 512, id: 50, name: 'objects', opacity: 1, type: 'objectgroup',
      visible: true, width: W * 512, x: 0, y: 0, objects: objs },
  ],
  nextlayerid: 60, nextobjectid: 120, orientation: 'orthogonal', properties: [],
  renderorder: 'right-down', tileheight: 512, tilewidth: 512, tiledversion: '1.11.2',
  type: 'map', version: '1.10', width: W,
  tilesets: [{ firstgid: 1, source: '../tiles/tileset.tsj' }],
};
const out = JSON.stringify(tmj);
writeFileSync('data/maps/honey_garden.tmj', out);
console.log('tmj bytes:', Buffer.byteLength(out), '(slot br/ocean budget 16765)');
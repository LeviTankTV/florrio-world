import { readFileSync, writeFileSync } from 'node:fs';

const tsj = JSON.parse(readFileSync('_recon/tileset.tsj', 'utf8'));
const imgToGid = {};
for (const t of tsj.tiles) imgToGid[t.image] = t.id + 1;
const G = {
  floor: [imgToGid['pyramid_floor_c_0.svg'], imgToGid['pyramid_floor_c_1.svg'],
    imgToGid['pyramid_floor_c_2.svg'], imgToGid['pyramid_floor_c_3.svg']],
  wall: imgToGid['pyramid_wall_c_0.svg'],
  honey: [imgToGid['pvp_c_0.svg'], imgToGid['pvp_c_1.svg'],
    imgToGid['pvp_c_2.svg'], imgToGid['pvp_c_3.svg']],
};

// 48x48 tile map: maze of 23x23 cells (recursive backtracker) + plazas.
const W = 46, H = 46;
const open = new Uint8Array(W * H);      // 1 = walkable
const honeyMask = new Uint8Array(W * H); // 1 = honey puddle floor
const CW = 22, CH = 22; // cells
const visited = new Uint8Array(CW * CH);
const stack = [[0, 0]];
visited[0] = 1;
open[1 * W + 1] = 1;
let seed = 12345;
const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
while (stack.length) {
  const [cx, cy] = stack[stack.length - 1];
  const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]].sort(() => rnd() - 0.5);
  let moved = false;
  for (const [dx, dy] of dirs) {
    const nx = cx + dx, ny = cy + dy;
    if (nx < 0 || ny < 0 || nx >= CW || ny >= CH || visited[ny * CW + nx]) continue;
    visited[ny * CW + nx] = 1;
    // open the wall between cells and the target cell
    open[(1 + 2 * cy + dy) * W + (1 + 2 * cx + dx)] = 1;
    open[(1 + 2 * ny) * W + (1 + 2 * nx)] = 1;
    stack.push([nx, ny]);
    moved = true;
    break;
  }
  if (!moved) stack.pop();
}
// plazas: open rectangles, some honey
function plaza(x0, y0, x1, y1, honey) {
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const i = y * W + x;
      open[i] = 1;
      if (honey) honeyMask[i] = 1;
    }
  }
}
plaza(19, 40, 27, 44, false); // spawn plaza (south)
plaza(19, 19, 27, 27, false); // hive plaza (center)
plaza(5, 5, 11, 9, true);    // honey puddle NW
plaza(34, 5, 40, 9, true);   // honey puddle NE
plaza(7, 33, 13, 39, true);   // honey puddle SW
plaza(32, 32, 40, 40, true);  // honey puddle SE
// connect plazas to maze corridors
for (let x = 19; x <= 27; x++) { open[39 * W + x] = 1; open[28 * W + x] = 1; }
for (let y = 19; y <= 27; y++) { open[y * W + 18] = 1; open[y * W + 28] = 1; }
// final tiles: checker floor / honey on open tiles, comb wall elsewhere
const ground = new Array(W * H).fill(0);
const wall = new Array(W * H).fill(0);
for (let y = 0; y < H; y++) {
  for (let x = 0; x < W; x++) {
    const i = y * W + x;
    const v = ((x % 2) * 2 + (y % 2)) % 4;
    if (open[i]) ground[i] = honeyMask[i] ? G.honey[v] : G.floor[v];
    else wall[i] = G.wall;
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
import { gzipSync } from 'node:zlib';

const objs = [
  { height: 0, id: 100, name: 'to_garden', point: true,
    properties: [{ name: 'map', type: 'string', value: 'garden' },
      { name: 'warp_point', type: 'string', value: 'from_honey_garden' }],
    rotation: 0, type: 'warp', visible: true, width: 0, x: 23 * 512, y: 42 * 512 },
  { height: 0, id: 101, name: 'from_garden', point: true, rotation: 0,
    type: 'warp_destination', visible: true, width: 0, x: 23 * 512, y: 42 * 512 + 64 },
  { height: 2048, id: 102, name: '', rotation: 0, type: 'respawn_area', visible: true,
    width: 2048, x: 19 * 512, y: 40 * 512 },
  { height: 0, id: 110, name: '', rotation: 0, type: 'spawn_mobs', visible: true, width: 0,
    x: 4 * 512, y: 4 * 512,
    polygon: [{ x: 0, y: 0 }, { x: 14 * 512, y: 0 }, { x: 14 * 512, y: 14 * 512 }, { x: 0, y: 14 * 512 }],
    properties: [
      { name: 'density', type: 'string', value: '1.2' },
      { name: 'difficulty', type: 'string', value: '-2' },
      { name: 'mobs', type: 'string', value: 'bee:59;ladybug:54;bumble_bee:8;ant_baby:20' } ] },
  { height: 0, id: 111, name: '', rotation: 0, type: 'spawn_mobs', visible: true, width: 0,
    x: 30 * 512, y: 4 * 512,
    polygon: [{ x: 0, y: 0 }, { x: 14 * 512, y: 0 }, { x: 14 * 512, y: 14 * 512 }, { x: 0, y: 14 * 512 }],
    properties: [
      { name: 'density', type: 'string', value: '1.4' },
      { name: 'difficulty', type: 'string', value: '0' },
      { name: 'mobs', type: 'string', value: 'bee:59;hornet:43;bumble_bee:8;spider:30' } ] },
  { height: 0, id: 112, name: '', rotation: 0, type: 'spawn_mobs', visible: true, width: 0,
    x: 4 * 512, y: 30 * 512,
    polygon: [{ x: 0, y: 0 }, { x: 14 * 512, y: 0 }, { x: 14 * 512, y: 14 * 512 }, { x: 0, y: 14 * 512 }],
    properties: [
      { name: 'density', type: 'string', value: '1.0' },
      { name: 'difficulty', type: 'string', value: '-4' },
      { name: 'mobs', type: 'string', value: 'ladybug:54;bee:59;ant_worker:25;rock:20' } ] },
];

const tmj = {
  class: 'map', compressionlevel: -1, height: H, width: W, infinite: false,
  layers: [
    layer('ground', ground, 1), layer('wall', wall, 2),
    { draworder: 'topdown', height: H * 512, id: 50, name: 'objects', opacity: 1,
      type: 'objectgroup', visible: true, width: W * 512, x: 0, y: 0, objects: objs },
  ],
  nextlayerid: 60, nextobjectid: 120, orientation: 'orthogonal', properties: [],
  renderorder: 'right-down', tileheight: 512, tilewidth: 512, tiledversion: '1.11.2',
  type: 'map', version: '1.10',
  tilesets: [{ firstgid: 1, source: '../tiles/tileset.tsj' }],
};
const out = JSON.stringify(tmj);
writeFileSync('data/maps/honey_garden.tmj', out);
console.log('tmj bytes:', Buffer.byteLength(out), '(min slot pvp1 = 3803)');
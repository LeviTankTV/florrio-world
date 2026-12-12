import { readFileSync, writeFileSync } from 'node:fs';

const tsj = JSON.parse(readFileSync('_recon/tileset.tsj', 'utf8'));
const imgToGid = {};
for (const t of tsj.tiles) imgToGid[t.image] = t.id + 1;
const G = {
  floor: [imgToGid['pyramid_floor_c_0.svg'], imgToGid['pyramid_floor_c_1.svg'],
    imgToGid['pyramid_floor_c_2.svg'], imgToGid['pyramid_floor_c_3.svg']],
  // Wall edge variants (comb walls): c = interior, tl = top/left lit edge,
  // l = left shadow edge, bri = right/bottom shadow edge. Chosen per-cell by
  // which sides face open space so maze walls get a visible outline.
  wallC: imgToGid['pyramid_wall_c_0.svg'],
  wallTL: imgToGid['pyramid_wall_tl_0.svg'],
  wallL: imgToGid['pyramid_wall_l_0.svg'],
  wallBRI: imgToGid['pyramid_wall_bri_0.svg'],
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
// Carve open farming halls throughout the maze: wide rooms beat endless
// 1-tile corridors. Rooms overlap corridors so everything stays connected.
const ROOMS = 20;
for (let r = 0; r < ROOMS; r++) {
  const rw = 4 + Math.floor(rnd() * 6); // 4-9 wide
  const rh = 4 + Math.floor(rnd() * 6); // 4-9 tall
  const rx = 1 + Math.floor(rnd() * (W - rw - 2));
  const ry = 1 + Math.floor(rnd() * (H - rh - 2));
  const honey = rnd() < 0.3;
  for (let y = ry; y < ry + rh; y++) {
    for (let x = rx; x < rx + rw; x++) {
      const i = y * W + x;
      open[i] = 1;
      if (honey) honeyMask[i] = 1;
    }
  }
}
// final tiles: checker floor / honey on open tiles, comb wall elsewhere
const ground = new Array(W * H).fill(0);
const wall = new Array(W * H).fill(0);
for (let y = 0; y < H; y++) {
  for (let x = 0; x < W; x++) {
    const i = y * W + x;
    const v = ((x % 2) * 2 + (y % 2)) % 4;
    if (open[i]) {
      ground[i] = honeyMask[i] ? G.honey[v] : G.floor[v];
    } else {
      // Single solid wall tile. The edge variants (l/tl/bri) have transparent
      // bevels in the source tileset, which synthesize gapped collision the
      // player falls through — only the center variant is a full solid square.
      wall[i] = G.wallC;
    }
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

// Difficulty bands spanning the whole map (Alt rarity overlay + spawn logic).
// Depth grows northward from the south spawn: Common -> Ultra/Super.
// Rectangles (x/y/width/height, no polygon) + short mobs keep the tmj within the
// smallest free map slot; density defaults to 1 in the compiler, mobs is required.
const bandObjs = [
  // Honey Garden roster (client-side only for now: Bee, Ladybug, Bumble Bee).
  // Lady/Soldier/Worker/Baby/Queen Bee are custom overlay mobs (phase 2/3).
  { y: 38, h: 8, difficulty: '-2', mobs: 'bee:3;ladybug:2;bumble_bee:1' }, // south / spawn
  { y: 30, h: 8, difficulty: '8', mobs: 'bee:3;ladybug:1;bumble_bee:1' },
  { y: 20, h: 10, difficulty: '25', mobs: 'bee:2;ladybug:1;bumble_bee:2' },
  { y: 10, h: 10, difficulty: '45', mobs: 'bee:1;ladybug:1;bumble_bee:2' },
  { y: 0, h: 10, difficulty: '68', mobs: 'bee:1;ladybug:1;bumble_bee:3' }, // north deep
].map((b, i) => ({
  height: b.h * 512, id: 110 + i, type: 'spawn_mobs',
  visible: true, width: 46 * 512, x: 0, y: b.y * 512,
  properties: [
    { name: 'difficulty', type: 'string', value: b.difficulty },
    { name: 'mobs', type: 'string', value: b.mobs },
  ],
}));

const objs = [
  { height: 0, id: 100, name: 'to_garden', point: true,
    properties: [{ name: 'map', type: 'string', value: 'garden' },
      { name: 'warp_point', type: 'string', value: 'from_honey_garden' }],
    rotation: 0, type: 'warp', visible: true, width: 0, x: 23 * 512, y: 42 * 512 },
  { height: 0, id: 101, name: 'from_garden', point: true, rotation: 0,
    type: 'warp_destination', visible: true, width: 0, x: 23 * 512, y: 42 * 512 + 64 },
  { height: 2048, id: 102, name: '', rotation: 0, type: 'respawn_area', visible: true,
    width: 2048, x: 19 * 512, y: 40 * 512 },
  ...bandObjs,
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
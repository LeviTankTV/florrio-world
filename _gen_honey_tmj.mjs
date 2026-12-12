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

// 46x46 tile map: a clean 4x4 grid of open farming fields joined by wide
// doors, plus a central hive plaza and a south spawn plaza. Every wall is a
// clean rectangle — no random rooms — so the layout reads as intentional.
const W = 46, H = 46;
const open = new Uint8Array(W * H);      // 1 = walkable
const honeyMask = new Uint8Array(W * H); // 1 = honey puddle floor
let seed = 12345;
const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;

function carve(x0, y0, w, h, honey) {
  for (let y = y0; y < y0 + h; y++)
    for (let x = x0; x < x0 + w; x++) {
      if (x < 1 || y < 1 || x >= W - 1 || y >= H - 1) continue;
      const i = y * W + x;
      open[i] = 1;
      if (honey) honeyMask[i] = 1;
    }
}

const GRID = 4, SEC = 11, ROOM = 9;
for (let cy = 0; cy < GRID; cy++) {
  for (let cx = 0; cx < GRID; cx++) {
    const x0 = cx * SEC + 2;
    const y0 = cy * SEC + 2;
    carve(x0, y0, ROOM, ROOM, false); // all wax floor — no honey tiles
    if (cx < GRID - 1) { // door to the field on the right (2 wall cols, 3 tall)
      const dx = x0 + ROOM;
      for (let y = y0 + 3; y <= y0 + 5; y++) { open[y * W + dx] = 1; open[y * W + dx + 1] = 1; }
    }
    if (cy < GRID - 1) { // door to the field below (2 wall rows, 3 wide)
      const dy = y0 + ROOM;
      for (let x = x0 + 3; x <= x0 + 5; x++) { open[dy * W + x] = 1; open[(dy + 1) * W + x] = 1; }
    }
  }
}
carve(19, 19, 9, 9, false); // hive plaza (centre)
carve(19, 40, 9, 5, false); // spawn plaza (south: warp + respawn)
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
  // Bumble Bee is the rarest (weight 1), then Ladybug (2), then Bee (3).
  { y: 38, h: 8, difficulty: '-2', mobs: 'bee:3;ladybug:2;bumble_bee:1' }, // south / spawn
  { y: 30, h: 8, difficulty: '8', mobs: 'bee:3;ladybug:2;bumble_bee:1' },
  { y: 20, h: 10, difficulty: '25', mobs: 'bee:3;ladybug:2;bumble_bee:1' },
  { y: 10, h: 10, difficulty: '45', mobs: 'bee:3;ladybug:2;bumble_bee:1' },
  { y: 0, h: 10, difficulty: '68', mobs: 'bee:3;ladybug:2;bumble_bee:1' }, // north deep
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
// In-place patch of data/local/client.unlocked.wasm for the Honey Garden biome:
//  - 12 tile SVGs (wax floor / comb wall / honey puddle) replace pyramid_floor_*,
//    pyramid_wall_*, pvp_c_* (only referenced by unused pvp maps);
//  - every free embedded map slot >= 3666 bytes is replaced by honey_garden.tmj so
//    that whichever unused kind the server picks, the client renders the biome;
//  - garden.tmj gains the portal warp + warp_destination (minified to make room).
// Every replacement is padded with spaces to the EXACT original byte length so the
// wasm data-section layout (and all offsets) stays untouched.
import { readFileSync, writeFileSync, copyFileSync, existsSync } from 'node:fs';

const WASM = 'data/local/client.unlocked.wasm';
const reg = JSON.parse(readFileSync('reference/52618cae/analysis/embedded-files.json', 'utf8'));
const entries = reg.files || reg;
const byPath = {};
for (const e of entries) byPath[e.path] = e;

let b = readFileSync(WASM);
if (!existsSync(WASM + '.bak-pre-honey')) copyFileSync(WASM, WASM + '.bak-pre-honey');

function patch(path, content) {
  const e = byPath[path];
  if (!e) throw new Error('no registry entry ' + path);
  if (e.wasmFragments.length !== 1) throw new Error(path + ': multiple fragments');
  const off = e.wasmFragments[0].fileOffset;
  const len = e.bytes;
  if (Buffer.byteLength(content) > len) throw new Error(`${path}: ${Buffer.byteLength(content)} > ${len}`);
  const padded = Buffer.alloc(len, 0x20);
  Buffer.from(content).copy(padded, 0);
  padded.copy(b, off);
  console.log('patched', path, '->', Buffer.byteLength(content), '/', len);
}

// 1. tile SVGs
const tiles = {
  'tiles/pyramid_floor_c_0.svg': 'wax_floor_c_0', 'tiles/pyramid_floor_c_1.svg': 'wax_floor_c_1',
  'tiles/pyramid_floor_c_2.svg': 'wax_floor_c_2', 'tiles/pyramid_floor_c_3.svg': 'wax_floor_c_3',
  'tiles/pyramid_wall_c_0.svg': 'comb_wall_c_0', 'tiles/pyramid_wall_l_0.svg': 'comb_wall_l_0',
  'tiles/pyramid_wall_tl_0.svg': 'comb_wall_tl_0', 'tiles/pyramid_wall_bri_0.svg': 'comb_wall_bri_0',
  'tiles/pvp_c_0.svg': 'honey_c_0', 'tiles/pvp_c_1.svg': 'honey_c_1',
  'tiles/pvp_c_2.svg': 'honey_c_2', 'tiles/pvp_c_3.svg': 'honey_c_3',
};
for (const [slot, name] of Object.entries(tiles)) {
  patch(slot, readFileSync(`data/art/honey-garden/tiles/${name}.svg`, 'utf8'));
}

// 2. free map slots -> honey tmj
const honeyTmj = readFileSync('data/maps/honey_garden.tmj', 'utf8');
const freeSlots = ['maps/a.tmj', 'maps/b.tmj', 'maps/crystal_room.tmj', 'maps/hel.tmj',
  'maps/pvp1.tmj', 'maps/pvp2.tmj', 'maps/pvp3.tmj', 'maps/br/ant_hell.tmj',
  'maps/br/factory.tmj', 'maps/br/hel.tmj', 'maps/br/main.tmj', 'maps/br/ocean.tmj',
  'maps/br/sewers.tmj', 'maps/br/victory.tmj'];
for (const slot of freeSlots) patch(slot, honeyTmj);

// 3. garden.tmj: add portal objects, minify
{
  const e = byPath['maps/garden.tmj'];
  const g = JSON.parse(readFileSync('reference/52618cae/embedded/maps/garden.tmj', 'utf8'));
  const warpsLayer = g.layers.find(l => l.name === 'warps');
  const PX = 20736, PY = 3000;
  warpsLayer.objects.push({
    height: 0, id: 900, name: 'to_honey_garden', point: true,
    properties: [{ name: 'map', type: 'string', value: 'honey_garden' },
      { name: 'warp_point', type: 'string', value: 'from_honey_garden' }],
    rotation: 0, type: 'warp', visible: true, width: 0, x: PX, y: PY,
  });
  warpsLayer.objects.push({
    height: 0, id: 901, name: 'from_honey_garden', point: true, rotation: 0,
    type: 'warp_destination', visible: true, width: 0, x: PX, y: PY + 64,
  });
  const min = JSON.stringify(g);
  if (Buffer.byteLength(min) > e.bytes) throw new Error('garden.tmj minified too big');
  const padded = Buffer.alloc(e.bytes, 0x20);
  Buffer.from(min).copy(padded, 0);
  padded.copy(b, e.wasmFragments[0].fileOffset);
  console.log('patched maps/garden.tmj ->', Buffer.byteLength(min), '/', e.bytes);
}

writeFileSync(WASM, b);
console.log('wrote', WASM, b.length, 'bytes');
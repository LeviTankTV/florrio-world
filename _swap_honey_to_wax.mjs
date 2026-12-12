import { readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync, gzipSync } from 'node:zlib';

// Replace honey tiles (gid 14-17 = pvp_c_0..3) with wax floor (gid 117) wherever
// they appear, preserving flip flags. Applied to the garden (in wasm) so the
// painted portal area becomes all-yellow wax instead of orange honey.
const WAX_GID = 117; // pyramid_floor_c_0 (wax), matches the garden's existing wax
const HONEY_IDS = new Set([13, 14, 15, 16]); // tile ids -> gid 14-17

const reg = JSON.parse(readFileSync('reference/52618cae/analysis/embedded-files.json', 'utf8'));
const byPath = {};
for (const e of (reg.files || reg)) byPath[e.path] = e;
const b = readFileSync('data/local/client.unlocked.wasm');

function swapHoneyInLayer(layer) {
  if (layer.type !== 'tilelayer' || !layer.data) return 0;
  const raw = gunzipSync(Buffer.from(layer.data, 'base64'));
  let swapped = 0;
  for (let i = 0; i < raw.length / 4; i++) {
    const g = raw.readUIntLE(i * 4, 4);
    const base = g & 0x0fffffff; // low 28 bits = gid
    const id = base - 1;
    if (HONEY_IDS.has(id)) {
      raw.writeUIntLE((g & 0xf0000000) | WAX_GID, i * 4, 4); // keep flags, set wax gid
      swapped++;
    }
  }
  if (swapped) layer.data = gzipSync(raw).toString('base64');
  return swapped;
}

// --- Garden: swap honey -> wax, keep everything else (warps, wax cells) ---
{
  const e = byPath['maps/garden.tmj'];
  const tmj = JSON.parse(b.subarray(e.wasmFragments[0].fileOffset,
    e.wasmFragments[0].fileOffset + e.bytes).toString('utf8').trim());
  let total = 0;
  for (const l of tmj.layers) total += swapHoneyInLayer(l);
  const min = JSON.stringify(tmj);
  if (Buffer.byteLength(min) > e.bytes) throw new Error('garden grew');
  const padded = Buffer.alloc(e.bytes, 0x20);
  Buffer.from(min).copy(padded, 0);
  padded.copy(b, e.wasmFragments[0].fileOffset);
  console.log('garden: swapped', total, 'honey cells -> wax');
}

// --- Honey garden tmj: patch the regenerated (all-wax) tmj into free slots ---
{
  const honeyTmj = readFileSync('data/maps/honey_garden.tmj', 'utf8');
  const freeSlots = ['maps/a.tmj', 'maps/b.tmj', 'maps/crystal_room.tmj', 'maps/hel.tmj',
    'maps/pvp1.tmj', 'maps/pvp2.tmj', 'maps/pvp3.tmj', 'maps/br/ant_hell.tmj',
    'maps/br/factory.tmj', 'maps/br/hel.tmj', 'maps/br/main.tmj', 'maps/br/ocean.tmj',
    'maps/br/sewers.tmj', 'maps/br/victory.tmj'];
  let n = 0;
  for (const slot of freeSlots) {
    const e = byPath[slot];
    if (!e || Buffer.byteLength(honeyTmj) > e.bytes) continue;
    const padded = Buffer.alloc(e.bytes, 0x20);
    Buffer.from(honeyTmj).copy(padded, 0);
    padded.copy(b, e.wasmFragments[0].fileOffset);
    n++;
  }
  console.log('honey garden: patched', n, 'free slots with all-wax tmj');
}

writeFileSync('data/local/client.unlocked.wasm', b);
console.log('wasm written');
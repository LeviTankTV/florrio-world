import { readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync, gzipSync } from 'node:zlib';

const wasmPath = 'data/local/client.unlocked.wasm';
const reg = JSON.parse(readFileSync('reference/52618cae/analysis/embedded-files.json', 'utf8'));
const entries = reg.files || reg;
const ge = entries.find(x => x.path === 'maps/garden.tmj');
const b = readFileSync(wasmPath);
const slot = b.subarray(ge.wasmFragments[0].fileOffset, ge.wasmFragments[0].fileOffset + ge.bytes).toString('utf8');
const tmj = JSON.parse(slot.trim());

// portal moved slightly down: (32749, 1931) -> tile cell (63, 3)
const CX = 63, CY = 3, R = 7;
const WAX = [117, 118, 119, 120];   // wax floor variants
const HONEY = [14, 15, 16, 17];     // honey puddle variants

function decode(layer) {
  const raw = gunzipSync(Buffer.from(layer.data, 'base64'));
  const cells = new Uint32Array(raw.length / 4);
  for (let i = 0; i < cells.length; i++) cells[i] = raw.readUIntLE(i * 4, 4);
  return cells;
}
function encode(layer, cells) {
  const raw = Buffer.alloc(cells.length * 4);
  for (let i = 0; i < cells.length; i++) raw.writeUIntLE(cells[i], i * 4, 4);
  layer.data = gzipSync(raw).toString('base64');
}

let painted = 0;
for (const lname of ['grass', 'dirt']) {
  const layer = tmj.layers.find(l => l.name === lname && l.type === 'tilelayer');
  if (!layer) continue;
  const cells = decode(layer);
  for (let y = CY - R; y <= CY + R; y++) {
    for (let x = CX - R; x <= CX + R; x++) {
      if (x < 0 || y < 0 || x >= layer.width || y >= layer.height) continue;
      if (Math.hypot(x - CX, y - CY) > R) continue;
      const i = y * layer.width + x;
      if (cells[i] === 0) continue;
      cells[i] = ((x * 7 + y * 13) % 11 === 0) ? HONEY[(x + y) % 4] : WAX[(x + y) % 2];
      painted++;
    }
  }
  encode(layer, cells);
}
console.log('painted cells:', painted);

const min = JSON.stringify(tmj);
if (Buffer.byteLength(min) > ge.bytes) throw new Error('minified garden.tmj too big');
const padded = Buffer.alloc(ge.bytes, 0x20);
Buffer.from(min).copy(padded, 0);
padded.copy(b, ge.wasmFragments[0].fileOffset);
writeFileSync(wasmPath, b);
console.log('garden.tmj repainted, bytes:', Buffer.byteLength(min), '/', ge.bytes);
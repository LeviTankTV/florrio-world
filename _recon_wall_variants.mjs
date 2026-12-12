import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';

const reg = JSON.parse(readFileSync('reference/52618cae/analysis/embedded-files.json', 'utf8'));
const byPath = {};
for (const e of (reg.files || reg)) byPath[e.path] = e;
const tsj = JSON.parse(readFileSync('_recon/tileset.tsj', 'utf8'));
const nameById = {};
for (const t of tsj.tiles) nameById[t.id] = t.image;
const b = readFileSync('reference/52618cae/client.wasm');
const ge = byPath['maps/desert.tmj'];
const slot = b.subarray(ge.wasmFragments[0].fileOffset, ge.wasmFragments[0].fileOffset + ge.bytes).toString('utf8');
const tmj = JSON.parse(slot.trim());
const dirt = tmj.layers.find((l) => l.name === 'dirt');
const raw = gunzipSync(Buffer.from(dirt.data, 'base64'));
const W = dirt.width;
const H = dirt.height;
const cells = new Uint32Array(raw.length / 4);
for (let i = 0; i < cells.length; i++) cells[i] = raw.readUIntLE(i * 4, 4);

function variantOf(g) {
  if (!g) return null;
  const id = (g & 0x7fffffff) - 1;
  const m = nameById[id];
  if (!m) return '?';
  const mm = m.match(/_(c|l|tl|tli|tri|bri|t|r)_?\d*\.svg$/);
  return mm ? mm[1] : m;
}

const stats = {};
for (let y = 0; y < H; y++) {
  for (let x = 0; x < W; x++) {
    const g = cells[y * W + x];
    if (!g) continue;
    const v = variantOf(g);
    const openUp = y > 0 && !cells[(y - 1) * W + x];
    const openD = y < H - 1 && !cells[(y + 1) * W + x];
    const openL = x > 0 && !cells[y * W + x - 1];
    const openR = x < W - 1 && !cells[y * W + x + 1];
    const pattern = `${openD ? 'D' : '-'}${openL ? 'L' : '-'}${openR ? 'R' : '-'}${openUp ? 'U' : '-'}`;
    if (!stats[v]) stats[v] = {};
    stats[v][pattern] = (stats[v][pattern] || 0) + 1;
  }
}
for (const [v, m] of Object.entries(stats)) {
  const top = Object.entries(m).sort((a, b2) => b2[1] - a[1]).slice(0, 6);
  console.log(v, JSON.stringify(Object.fromEntries(top)));
}
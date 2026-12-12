import { readFileSync } from 'node:fs';
const b = readFileSync('reference/52618cae/client.wasm');
const reg = JSON.parse(readFileSync('reference/52618cae/analysis/embedded-files.json', 'utf8'));
const entries = reg.files || reg;
const byPath = {};
for (const e of entries) byPath[e.path] = e;
const pair = (p) => {
  const e = byPath[p];
  return [e.contentMemoryOffset, e.bytes];
};
const chain = ['maps/training_grounds.tmj', 'maps/garden.tmj', 'maps/desert.tmj', 'maps/ocean.tmj',
  'maps/jungle.tmj', null, null, 'maps/ant_hell.tmj',
  'maps/ant_hole1.tmj', 'maps/ant_hole2.tmj', 'maps/ant_hole3.tmj', 'maps/ant_hole4.tmj',
  'maps/ant_hole5.tmj', null, null, null, null, 'maps/sewers.tmj', null, 'maps/factory.tmj'];
const tg = pair(chain[0]);
const hits = [];
const buf = Buffer.alloc(4);
buf.writeUInt32LE(tg[0]);
let i = b.indexOf(buf);
while (i >= 0) { hits.push(i); i = b.indexOf(buf, i + 1); }
console.log('tg mem hits:', hits.length);
for (const h of hits) {
  if (b.readUInt32LE(h + 4) !== tg[1]) continue;
  // check chain forward with stride 8
  let ok = true;
  for (let k = 1; k < chain.length; k++) {
    if (!chain[k]) continue;
    const p = pair(chain[k]);
    const o = h + k * 8;
    if (o + 8 > b.length || b.readUInt32LE(o) !== p[0] || b.readUInt32LE(o + 4) !== p[1]) { ok = false; break; }
  }
  if (ok) {
    console.log('KIND TABLE at', h.toString(16));
    const pathByMem = {};
    for (const e of entries) if (e.path.endsWith('.tmj')) pathByMem[e.contentMemoryOffset] = e.path;
    for (let k = 0; k < 30; k++) {
      const o = h + k * 8;
      if (o + 8 > b.length) break;
      console.log(k, pathByMem[b.readUInt32LE(o)] || `?mem${b.readUInt32LE(o)}`, b.readUInt32LE(o + 4));
    }
    process.exit(0);
  }
}
console.log('chain not found');
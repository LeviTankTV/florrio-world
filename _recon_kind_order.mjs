import { readFileSync } from 'node:fs';
const b = readFileSync('data/local/client.unlocked.wasm');
// Find NUL-terminated "maps/*.tmj" strings, in file-offset order.
const hits = [];
const re = /maps\/[a-z0-9_\/]+\.tmj/g;
let m;
const seen = new Set();
while ((m = re.exec(b.toString('latin1'))) !== null) {
  // ensure NUL after
  const end = m.index + m[0].length;
  if (b[end] !== 0) continue;
  if (seen.has(m[0])) continue;
  seen.add(m[0]);
  hits.push([m.index, m[0]]);
}
hits.sort((a, b2) => a[0] - b2[0]);
hits.forEach(([off, name], i) => console.log(i, off.toString(16), name));
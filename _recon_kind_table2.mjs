import { readFileSync } from 'node:fs';
const b = readFileSync('data/local/client.unlocked.wasm');
const order = ['br/victory','factory','br/factory','desert','sewers','br/sewers','training_grounds','br/main','garden','ocean','br/ocean','worm','crystal_room','ant_hell','br/ant_hell','hel','br/hel','jungle','battle_royale','b','a','ant_hole5','ant_hole4','pvp3','ant_hole3','pvp2','ant_hole2','pvp1','ant_hole1'];
const known = { 0: 'training_grounds', 1: 'garden', 2: 'desert', 3: 'ocean', 4: 'jungle', 7: 'ant_hell', 8: 'ant_hole1', 9: 'ant_hole2', 10: 'ant_hole3', 11: 'ant_hole4', 12: 'ant_hole5', 17: 'sewers', 19: 'factory' };
const wantIdx = {};
for (const [k, name] of Object.entries(known)) wantIdx[Number(k)] = order.indexOf(name);
console.log('manifest idx of known kinds:', JSON.stringify(wantIdx));

function scan(width) {
  const out = [];
  for (let off = 0; off + width * 24 <= b.length; off += width === 2 ? 2 : 4) {
    let ok = true;
    for (const [k, idx] of Object.entries(wantIdx)) {
      const v = width === 2 ? b.readUInt16LE(off + Number(k) * 2) : b.readUInt32LE(off + Number(k) * 4);
      if (v !== idx) { ok = false; break; }
    }
    if (ok) out.push(off);
  }
  return out;
}
for (const width of [2, 4]) {
  const hits = scan(width);
  console.log('width', width, 'hits:', hits.map(h => h.toString(16)));
  for (const off of hits.slice(0, 2)) {
    const row = [];
    for (let k = 0; k < 29; k++) {
      const v = width === 2 ? b.readUInt16LE(off + k * 2) : b.readUInt32LE(off + k * 4);
      row.push(k + ':' + (order[v] || '?' + v));
    }
    console.log(row.join(' '));
  }
}
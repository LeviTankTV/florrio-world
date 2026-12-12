import { readFileSync, readdirSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
const tsj = JSON.parse(readFileSync('_recon/tileset.tsj', 'utf8'));
const idToImage = {};
for (const t of tsj.tiles) idToImage[t.id + 1] = t.image; // gid = id+1 (firstgid=1)

function cellsOf(layer) {
  if (layer.encoding === 'base64') {
    let raw = Buffer.from(layer.data, 'base64');
    if (layer.compression === 'gzip') raw = gunzipSync(raw);
    else if (layer.compression === 'zlib' || layer.compression === 'zstd') raw = gunzipSync(raw);
    const out = [];
    for (let i = 0; i + 4 <= raw.length; i += 4) out.push(raw.readUIntLE(i, 4));
    return out;
  }
  return layer.data || [];
}

const serverRouted = ['garden', 'desert', 'ocean', 'jungle', 'ant_hell', 'ant_hole1', 'ant_hole2', 'ant_hole3', 'ant_hole4', 'ant_hole5', 'sewers', 'factory', 'training_grounds'];
const usedImages = new Set();
for (const name of serverRouted) {
  const tmj = JSON.parse(readFileSync(`reference/52618cae/embedded/maps/${name}.tmj`, 'utf8'));
  for (const layer of tmj.layers || []) {
    if (layer.type !== 'tilelayer') continue;
    for (const gid of cellsOf(layer)) {
      if (gid > 0) usedImages.add(idToImage[gid] || `?gid${gid}`);
    }
  }
}
console.log('used images:', usedImages.size, 'unknown:', [...usedImages].filter(x => x.startsWith('?')).join(','));
const reg = JSON.parse(readFileSync('reference/52618cae/analysis/embedded-files.json', 'utf8'));
const entries = reg.files || reg;
const svgs = entries.filter(e => e.path.startsWith('tiles/') && e.path.endsWith('.svg'));
const free = svgs.filter(e => !usedImages.has(e.path.slice(6)));
console.log('FREE svgs:', free.length);
for (const f of free) console.log('  ', f.path, f.bytes);
console.log('--- embedded tmj sizes:');
for (const f of readdirSync('reference/52618cae/embedded/maps', { recursive: true })) {
  const p = String(f);
  if (!p.endsWith('.tmj')) continue;
  const sz = readFileSync(`reference/52618cae/embedded/maps/${p}`).length;
  console.log('  ', p, sz, serverRouted.some(r => p === `${r}.tmj`) ? '(server-routed)' : '');
}
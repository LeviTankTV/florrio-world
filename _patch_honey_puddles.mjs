import { readFileSync, writeFileSync } from 'node:fs';

// Honey puddle tiles replacing the pvp_c_* spiderwebs (same gids 14-17).
const variants = [
  // 0: round middle puddle
  `<svg viewBox="0 0 256 256">
<path fill="#e8a832" stroke="#b8821e" stroke-width="6" stroke-linejoin="round" d="M128 44l60 24 24 60-24 60-60 24-60-24-24-60 24-60z"/>
<path fill="#f6c445" d="M128 68l42 16 16 42-16 42-42 16-42-16-16-42 16-42z"/>
<path fill="#ffe08a" d="M104 96l32-12 24 20-8 28-32 8-20-16z"/>
</svg>
`,
  // 1: wide horizontal puddle
  `<svg viewBox="0 0 256 256">
<path fill="#e8a832" stroke="#b8821e" stroke-width="6" stroke-linejoin="round" d="M44 108l40-32h92l40 32v40l-40 32H84l-40-32z"/>
<path fill="#f6c445" d="M68 116l32-24h60l28 24v24l-28 24H100l-32-24z"/>
<path fill="#ffe08a" d="M96 120l36-12 28 16-12 24h-40z"/>
</svg>
`,
  // 2: corner puddle with drip
  `<svg viewBox="0 0 256 256">
<path fill="#e8a832" stroke="#b8821e" stroke-width="6" stroke-linejoin="round" d="M0 0h168l48 48v96l-48 48H0z"/>
<path fill="#f6c445" d="M0 24h136l40 40v72l-40 40H0z"/>
<path fill="#ffe08a" d="M24 48l48-16 32 24-16 32H40z"/>
<path fill="#e8a832" stroke="#b8821e" stroke-width="5" d="M196 168l16 40-16 24-16-24z"/>
</svg>
`,
  // 3: double blob
  `<svg viewBox="0 0 256 256">
<path fill="#e8a832" stroke="#b8821e" stroke-width="6" stroke-linejoin="round" d="M64 64l48-20 48 20 20 48-20 48-48 20-48-20-20-48z"/>
<path fill="#e8a832" stroke="#b8821e" stroke-width="6" stroke-linejoin="round" d="M168 148l36-16 36 16 16 36-16 36-36 16-36-16-16-36z"/>
<path fill="#f6c445" d="M76 76l36-14 36 14 14 36-14 36-36 14-36-14-14-36z"/>
<path fill="#ffe08a" d="M88 92l28-10 20 16-10 24H100z"/>
</svg>
`,
];

const reg = JSON.parse(readFileSync('reference/52618cae/analysis/embedded-files.json', 'utf8'));
const byPath = {};
for (const e of (reg.files || reg)) byPath[e.path] = e;
const b = readFileSync('data/local/client.unlocked.wasm');
variants.forEach((svg, i) => {
  const e = byPath[`tiles/pvp_c_${i}.svg`];
  if (Buffer.byteLength(svg) > e.bytes) throw new Error(`pvp_c_${i} too big`);
  const padded = Buffer.alloc(e.bytes, 0x20);
  Buffer.from(svg).copy(padded, 0);
  padded.copy(b, e.wasmFragments[0].fileOffset);
  console.log(`patched tiles/pvp_c_${i}.svg`, Buffer.byteLength(svg), '/', e.bytes);
});
writeFileSync('data/local/client.unlocked.wasm', b);
console.log('honey puddles patched');
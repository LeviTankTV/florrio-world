// Locate wasm code that references a given data string via i32.const <VA>.
// Usage: node wasm-scan.mjs <wasmPath> <needle> [contextBytes]
import { readFileSync } from 'node:fs';

const [wasmPath, needle, ctxArg] = process.argv.slice(2);
const ctx = Number(ctxArg || 600);
const buf = readFileSync(wasmPath);

function readUleb(b, o) {
  let v = 0, s = 0;
  for (;;) {
    const x = b[o++];
    v |= (x & 0x7f) << s;
    s += 7;
    if (!(x & 0x80)) break;
  }
  return v;
}
function sizeOfUleb(b, o) {
  let n = 0;
  for (;;) { if (!(b[o + n] & 0x80)) return n + 1; n++; }
}
function readSleb(b, o) {
  let v = 0, s = 0;
  for (;;) {
    const x = b[o++];
    v |= (x & 0x7f) << s;
    s += 7;
    if (!(x & 0x80)) {
      if (x & 0x40) v |= -1 << s;
      break;
    }
  }
  return v;
}
function sizeOfSleb(b, o) {
  let n = 0;
  for (;;) { if (!(b[o + n] & 0x80)) return n + 1; n++; }
}
function minimalSleb(v) {
  const out = [];
  for (;;) {
    let b = v & 0x7f;
    v >>= 7;
    const signBitSet = b & 0x40;
    if ((v === 0 && !signBitSet) || (v === -1 && signBitSet)) { out.push(b); return out; }
    out.push(b | 0x80);
  }
}

// --- sections ---
let off = 8;
const sections = [];
while (off < buf.length) {
  const id = buf[off]; off++;
  const size = readUleb(buf, off); off += sizeOfUleb(buf, off);
  sections.push({ id, payload: off, bytes: size });
  off += size;
}
const code = sections.find((s) => s.id === 10);
const data = sections.find((s) => s.id === 11);

// --- data segments -> VA of needle ---
const needleOff = buf.indexOf(needle);
let d = data.payload;
const segCount = readUleb(buf, d); d += sizeOfUleb(buf, d);
let needleVa = -1, segInfo = null;
for (let i = 0; i < segCount; i++) {
  const flag = buf[d]; d++;
  if (flag === 2) d += sizeOfUleb(buf, d); // memory index
  let va = 0;
  if (buf[d] === 0x41) { d++; va = readSleb(buf, d); d += 1 + 0; // size computed below
    // recompute size properly:
    d -= 1; // rewind to start of sleb
    va = readSleb(buf, d);
    d += sizeOfSleb(buf, d);
  }
  if (buf[d] === 0x0b) d++;
  const segSize = readUleb(buf, d); d += sizeOfUleb(buf, d);
  const segStart = d;
  if (needleOff >= segStart && needleOff < segStart + segSize) {
    needleVa = va + (needleOff - segStart);
    segInfo = { seg: i, flag, va, segStart, segSize };
  }
  d = segStart + segSize;
}
console.log('needle fileOffset:', needleOff, '=> VA:', needleVa, segInfo ? JSON.stringify(segInfo) : '');
if (needleVa < 0) process.exit(1);
const want = Buffer.from(minimalSleb(needleVa));

// --- scan code bodies for 0x41 + minimalSleb(VA) ---
const hits = [];
let p = code.payload;
const fcount = readUleb(buf, p); p += sizeOfUleb(buf, p);
for (let f = 0; f < fcount; f++) {
  const bodySize = readUleb(buf, p); p += sizeOfUleb(buf, p);
  const bodyStart = p;
  for (let i = 0; i + want.length < bodySize; i++) {
    if (buf[bodyStart + i] !== 0x41) continue;
    let ok = true;
    for (let j = 0; j < want.length; j++) if (buf[bodyStart + i + 1 + j] !== want[j]) { ok = false; break; }
    if (ok) hits.push({ f, off: bodyStart + i });
  }
  p = bodyStart + bodySize;
}
console.log('hits:', hits.length, JSON.stringify(hits.map((h) => h.f)));
for (const h of hits.slice(0, 12)) {
  const start = Math.max(0, h.off - ctx);
  const end = Math.min(buf.length, h.off + ctx);
  let s = '';
  for (let i = start; i < end; i++) s += buf[i].toString(16).padStart(2, '0');
  console.log(`--- func ${h.f} hit@${h.off} ---`);
  console.log(s);
}
// Tolerance probe: feed the frozen client's ORIGINAL mobDefinition(type) and
// drawEntity renderer mob types the client does not know, and record whether the
// native code traps/crashes or skips gracefully. Headless Node, stubbed imports,
// no server / no user game. Based on fly-render-audit.mjs.
// Usage: node tools/client/mob-tolerance-test.mjs [output.json]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { runtimeLayout } from './runtime-layout.mjs';

const rootPath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const source = runtimeLayout.source;
const wasm = fs.readFileSync(path.join(rootPath, source));
const sha256 = createHash('sha256').update(wasm).digest('hex');
assert.equal(sha256, runtimeLayout.wasmSha256);

function readLeb(bytes, cursor) {
  let value = 0, shift = 0;
  for (;;) {
    const byte = bytes[cursor++];
    value += (byte & 127) * 2 ** shift;
    if (!(byte & 128)) return [value, cursor];
    shift += 7;
  }
}
function leb(value) {
  const bytes = [];
  do {
    let byte = value & 127;
    value = Math.floor(value / 128);
    if (value) byte |= 128;
    bytes.push(byte);
  } while (value);
  return Buffer.from(bytes);
}
function addExports(binary, exports) {
  for (let cursor = 8; cursor < binary.length;) {
    const start = cursor, id = binary[cursor++];
    const [size, payload] = readLeb(binary, cursor), end = payload + size;
    if (id === 7) {
      const [count, entries] = readLeb(binary, payload);
      const additions = Object.entries(exports).map(([name, index]) => {
        const bytes = Buffer.from(name);
        return Buffer.concat([leb(bytes.length), bytes, Buffer.from([0]), leb(index)]);
      });
      const updated = Buffer.concat([leb(count + additions.length), binary.subarray(entries, end), ...additions]);
      return Buffer.concat([binary.subarray(0, start), Buffer.from([7]), leb(updated.length), updated, binary.subarray(end)]);
    }
    cursor = end;
  }
  throw new Error('Frozen module has no export section');
}

const module = await WebAssembly.compile(addExports(wasm, {
  auditMobDef: runtimeLayout.functions.mobDefinition, auditDrawEntity: runtimeLayout.functions.drawEntity,
}));
assert.equal(WebAssembly.Module.imports(module).length, runtimeLayout.importFunctionCount);
let instance;
const imports = {};
for (const entry of WebAssembly.Module.imports(module)) {
  assert.equal(entry.kind, 'function');
  imports[entry.module] ??= {};
  imports[entry.module][entry.name] = (...args) => {
    const memory = instance && new DataView(instance.exports[runtimeLayout.exports.memory].buffer);
    if (entry.name === 'Ia') {
      memory.setUint32(args[0], 0, true); memory.setUint32(args[1], 0, true); return 0;
    }
    if (entry.name === 'Ha') { memory.setUint32(args[0], 0, true); return 0; }
    if (entry.name === 'Pa') {
      new Uint8Array(memory.buffer).copyWithin(args[0], args[1], args[1] + args[2]); return;
    }
    if (entry.name === 'Fa') {
      new Uint8Array(memory.buffer).fill(7, args[0], args[0] + args[1]); return 0;
    }
    if (entry.name === 'c' && args[0] === 4576965) return 1796515200000;
    if (entry.name === 'a') {
      if ([4582718, 4564725, 4583137, 4583210, 4576871].includes(args[0])) return 0;
      if (args[0] === 4583071) {
        const bytes = Buffer.from('en-US\0');
        const pointer = instance.exports[runtimeLayout.exports.allocate](bytes.length);
        new Uint8Array(memory.buffer).set(bytes, pointer);
        return pointer;
      }
    }
    throw new Error(`Unstubbed import ${entry.module}.${entry.name}`);
  };
}
const moduleInstance = await WebAssembly.instantiate(module, imports);
instance = moduleInstance;
instance.exports[runtimeLayout.exports.constructors]();
const memory = new DataView(instance.exports[runtimeLayout.exports.memory].buffer);
const u32 = address => memory.getUint32(address, true);
const put = (address, value) => memory.setUint32(address, value, true);
const f32 = (address, value) => memory.setFloat32(address, value, true);

const world = (() => {
  const pointer = instance.exports[runtimeLayout.exports.allocate](runtimeLayout.renderer.ownerOffset + 1024);
  return pointer;
})();
const system = world + runtimeLayout.renderer.ownerOffset, context = (() => {
  const pointer = instance.exports[runtimeLayout.exports.allocate](272);
  new Uint8Array(memory.buffer).fill(0, pointer, pointer + 272);
  return pointer;
})();
const entity = (() => { const p = instance.exports[runtimeLayout.exports.allocate](runtimeLayout.entity.bytes); new Uint8Array(memory.buffer).fill(0, p, p + runtimeLayout.entity.bytes); return p; })();
const style = (() => { const p = instance.exports[runtimeLayout.exports.allocate](96); new Uint8Array(memory.buffer).fill(0, p, p + 96); return p; })();
const transform = (() => { const p = instance.exports[runtimeLayout.exports.allocate](400); new Uint8Array(memory.buffer).fill(0, p, p + 400); return p; })();
const radiusComponent = (() => { const p = instance.exports[runtimeLayout.exports.allocate](96); new Uint8Array(memory.buffer).fill(0, p, p + 96); return p; })();
const mob = (() => { const p = instance.exports[runtimeLayout.exports.allocate](48); new Uint8Array(memory.buffer).fill(0, p, p + 48); return p; })();
const control = (() => { const p = instance.exports[runtimeLayout.exports.allocate](16); new Uint8Array(memory.buffer).fill(0, p, p + 16); return p; })();
const animationEntries = (() => { const p = instance.exports[runtimeLayout.exports.allocate](16); new Uint8Array(memory.buffer).fill(0, p, p + 16); return p; })();
const animation = (() => { const p = instance.exports[runtimeLayout.exports.allocate](24); new Uint8Array(memory.buffer).fill(0, p, p + 24); return p; })();
const handle = 45135868;
put(entity, world);
put(entity + runtimeLayout.entity.handle, handle);
put(entity + runtimeLayout.entity.radius, radiusComponent);
put(entity + runtimeLayout.entity.style, style);
put(entity + runtimeLayout.entity.transform, transform);
put(entity + runtimeLayout.entity.mob, mob);
for (const component of [radiusComponent, style, transform, mob]) put(component, entity);
memory.setUint8(transform + runtimeLayout.transform.worldValid, 1);
put(world + runtimeLayout.ecs.animationControl, control);
put(world + runtimeLayout.ecs.animationEntries, animationEntries);
put(world + runtimeLayout.ecs.animationMask, 0);
put(animationEntries, handle); put(animationEntries + 4, animation);
const product = BigInt((handle & 32767) ^ (handle >>> 15)) * 3432918353n;
const fingerprint = Number((product ^ (product >> 32n)) & 127n);
new Uint8Array(memory.buffer).fill(fingerprint, control, control + 16);
f32(system + 32, -10000); f32(system + 36, -10000);
f32(system + 40, 20000); f32(system + 44, 20000);
f32(context, 1); f32(context + 12, 1); f32(context + 24, 1); f32(context + 36, 1);
memory.setFloat64(context + 168, 1, true);
f32(radiusComponent + runtimeLayout.radius.value, 28); f32(radiusComponent + 20, 28);
memory.setUint8(radiusComponent + 48, 0);
memory.setUint8(mob + runtimeLayout.mob.rarity, 0);

// mob.type is a uint8, so the client's mob id space is 0..255. Probe known ids,
// the catalog gap, and a spread of ids the frozen client has no sprite for.
const KNOWN = [3, 4, 5, 6, 7, 8, 27, 40, 42, 84];
const PROBES = [0, 2, 57, 85, 86, 90, 100, 120, 128, 150, 200, 200, 250, 254, 255];
const results = [];
function probe(type) {
  const row = { type, known: KNOWN.includes(type) };
  // 1) definition lookup
  try {
    const definition = instance.exports.auditMobDef(type);
    row.defReturn = definition >>> 0;
    row.defFactorySlot = definition ? u32(definition + 144) : null;
    row.defStatus = 'ok';
  } catch (error) {
    row.defStatus = 'throw';
    row.defError = String(error && error.message ? error.message : error).slice(0, 160);
  }
  // 2) render through the original outer entity renderer
  try {
    memory.setUint8(mob + runtimeLayout.mob.type, type);
    put(mob + runtimeLayout.mob.renderer, 0);
    put(runtimeLayout.globals.canvasCommandBytes, 0);
    instance.exports.auditDrawEntity(system, context, entity, 0);
    row.drawStatus = 'ok';
    row.drawBytes = u32(runtimeLayout.globals.canvasCommandBytes);
  } catch (error) {
    row.drawStatus = 'throw';
    row.drawError = String(error && error.message ? error.message : error).slice(0, 160);
  }
  return row;
}
for (const type of [...new Set([...KNOWN, ...PROBES])].sort((a, b) => a - b)) {
  results.push(probe(type));
}
const summary = {
  schema: 'world.mob-tolerance/1',
  source,
  sha256,
  note: 'mob.type is uint8 (0..255). defStatus/drawStatus: ok | throw. A throw on an unknown id that does not occur on known ids indicates the renderer is not tolerant.',
  knownBaseline: results.filter((r) => r.known).map((r) => ({ type: r.type, def: r.defStatus, draw: r.drawStatus })),
  probes: results.filter((r) => !r.known).map((r) => ({ type: r.type, def: r.defStatus, defError: r.defError, draw: r.drawStatus, drawError: r.drawError, drawBytes: r.drawBytes })),
  results,
};
const encoded = JSON.stringify(summary, null, 2);
if (process.argv[2]) fs.writeFileSync(process.argv[2], encoded + '\n');
console.log(encoded);
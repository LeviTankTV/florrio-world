import re, struct

BIN = r'D:\florrio-world\reference\52618cae\client.wasm'
WAT = r'D:\florrio-world\reference\52618cae\analysis\client.wat'
d = open(BIN, 'rb').read()

def uleb(b, o):
    r = 0; s = 0
    while True:
        x = b[o]; o += 1
        r |= (x & 0x7f) << s
        if not (x & 0x80): break
        s += 7
    return r, o

# find data section (id 11): payloadOffset 5510906 per wasm-layout.json
o = 5510906
count, o = uleb(d, o)
print('data segments:', count)
targets = {5858826: 'UI/Dummy/Last', 5874686: 'UI/Dummy/Total', 5903909: 'UI/Dummy/DPS', 6009237: 'Mobs/dummy'}
found = {}
for i in range(count):
    flag, o = uleb(d, o)
    memoff = 0
    if flag == 2:
        _, o = uleb(d, o)  # memidx
    # offset expr: 0x41 sleb 0x0b
    assert d[o] == 0x41, (i, flag, d[o])
    o += 1
    # sleb
    shift = 0; val = 0
    while True:
        x = d[o]; o += 1
        val |= (x & 0x7f) << shift
        shift += 7
        if not (x & 0x80):
            if x & 0x40: val -= (1 << shift)
            break
    memoff = val
    assert d[o] == 0x0b
    o += 1
    size, o = uleb(d, o)
    seg_start = o
    for t in targets:
        if seg_start <= t < seg_start + size:
            found[t] = (memoff + (t - seg_start), i, memoff, size)
    o += size

for t, name in targets.items():
    if t in found:
        addr, seg, base, size = found[t]
        print(f'{name}: file {t} -> memory {addr} (segment {seg}, base {base}, size {size})')

# now search WAT for packed i64 refs to these addresses
addrs = {v[0]: k for k, v in found.items()}
names = {v[0]: targets[k] for k, v in found.items()}
want = {}
for a, nm in addrs.items():
    ln = len(targets[nm])
    want[(ln << 32) | a] = nm
    want[a] = nm + ' (plain)'

L = open(WAT, encoding='utf-8').read().split('\n')
idx = {}
order = []
for i, l in enumerate(L):
    m = re.match(r'  \(func \(;(\d+);\)', l)
    if m:
        order.append((i, int(m.group(1))))

def fn_at(line):
    cur = None
    for s, f in order:
        if s < line: cur = f
        else: break
    return cur

print('\n--- code references ---')
for i, l in enumerate(L):
    m = re.search(r'(?:i64\.const (-?\d+)|i32\.const (\d+))\s*$', l.strip())
    if not m: continue
    v = int(m.group(1)) if m.group(1) else int(m.group(2))
    v64 = v + (1 << 64) if v < 0 else v
    if v64 in want or v in want:
        nm = want.get(v64) or want.get(v)
        print(f'  line {i+1} f{fn_at(i+1)}: {l.strip()[:60]} -> {nm}')

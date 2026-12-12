import re

OLD_BIN = r'C:\Users\Tima\Desktop\florrioclone\site\client.wasm'
OLD_WAT = r'C:\Users\Tima\AppData\Local\Temp\client-old-52618check.wat'

d = open(OLD_BIN, 'rb').read()
print('old bin size:', len(d))

def uleb(b, o):
    r = 0; s = 0
    while True:
        x = b[o]; o += 1
        r |= (x & 0x7f) << s
        if not (x & 0x80): break
        s += 7
    return r, o

# parse sections
o = 8
data_payload = None
while o < len(d):
    sid = d[o]; o += 1
    size, o = uleb(d, o)
    if sid == 11:
        data_payload = (o, size)
        break
    o += size

print('data section payload at', data_payload)
o, size = data_payload
count, o = uleb(d, o)
print('segments:', count)

targets = {}
for m in re.finditer(rb'UI/Dummy/Last|UI/Dummy/Total|UI/Dummy/DPS|Mobs/dummy', d):
    targets.setdefault(m.group(), []).append(m.start())
print('file offsets:', {k: v[:3] for k, v in targets.items()})

found = {}
for i in range(count):
    flag, o = uleb(d, o)
    if flag == 2:
        _, o = uleb(d, o)
    assert d[o] == 0x41
    o += 1
    shift = 0; val = 0
    while True:
        x = d[o]; o += 1
        val |= (x & 0x7f) << shift
        shift += 7
        if not (x & 0x80):
            if x & 0x40: val -= (1 << shift)
            break
    assert d[o] == 0x0b
    o += 1
    sz, o = uleb(d, o)
    seg_start = o
    for name, offs in targets.items():
        for t in offs:
            if seg_start <= t < seg_start + sz:
                found[(name, t)] = val + (t - seg_start)
    o += sz

mem = {}
for (name, t), a in found.items():
    nm = name.decode()
    mem.setdefault(nm, []).append((t, a))
    print(f'{nm}: file {t} -> memory {a}')

# search old wat for markers
L = open(OLD_WAT, encoding='utf-8').read().split('\n')
print('old wat lines:', len(L))

markers = {
    'golden 72340172838076673': 0,
    'murmur 3432918353': 0,
    'mask -918721950435737472': 0,
}
packed = {}
for nm, lst in mem.items():
    ln = len(nm)
    for t, a in lst:
        packed[(ln << 32) | a] = nm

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

hits = []
for i, l in enumerate(L):
    s = l.strip()
    if '72340172838076673' in s: markers['golden 72340172838076673'] += 1
    if '3432918353' in s: markers['murmur 3432918353'] += 1
    if '-918721950435737472' in s: markers['mask -918721950435737472'] += 1
    m = re.search(r'i64\.const (-?\d+)\s*$', s)
    if m:
        v = int(m.group(1))
        v64 = v + (1 << 64) if v < 0 else v
        if v64 in packed:
            hits.append((i + 1, fn_at(i + 1), packed[v64], v))

print('\nmarker counts:', markers)
print('\npacked key hits in old build:')
for h in hits[:20]:
    print('  line', h[0], 'f'+str(h[1]), h[2], h[3])

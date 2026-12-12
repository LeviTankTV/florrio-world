import re, sys

WAT = r'D:\florrio-world\reference\52618cae\analysis\client.wat'
L = open(WAT, encoding='utf-8').read().split('\n')
print('total lines:', len(L))

# 1) function boundaries for f1281, f2242, f2418, f2420, f2421, f1568
idx = {}
for i, l in enumerate(L):
    m = re.match(r'  \(func \(;(\d+);\)', l)
    if m:
        idx[int(m.group(1))] = i
print('num funcs:', len(idx))
for f in (1281, 1568, 2242, 2418, 2420, 2421):
    if f in idx:
        s = idx[f]
        # end = next func start
        nxt = min((v for v in idx.values() if v > s), default=len(L))
        print(f'f{f}: lines {s+1}..{nxt} (span {nxt-s})')
    else:
        print(f'f{f}: NOT FOUND')

# 2) string memory addresses: find data segments containing UI/Dummy/Last etc.
targets = [b'UI/Dummy/Last', b'UI/Dummy/Total', b'UI/Dummy/DPS', b'Mobs/dummy']
for i, l in enumerate(L):
    if l.strip().startswith('(data '):
        for t in targets:
            if t.decode() in l:
                m = re.match(r'\s*\(data \(;\d+;\) \(i32\.const (\d+)\)', l)
                off = int(m.group(1)) if m else -1
                pos = l.find(t.decode())
                print(f'data seg line {i+1}: membase={off} contains {t.decode()!r} at segment pos {pos-off if off>=0 else "?"} -> memaddr={off + (pos - l.find(chr(34), 0)) if False else "?"}')
                # more precise: find the quoted string start
                q = l.find('"')
                print('   precise memaddr =', off + (pos - q - 1) if q >= 0 else '??')

# 3) packed i64 constants for the three keys
def packed(s, addr):
    return (len(s) << 32) | addr

addrs = {'UI/Dummy/Last': 369986, 'UI/Dummy/Total': 385846, 'UI/Dummy/DPS': 415069}
want = {}
for k, a in addrs.items():
    want[packed(k, a)] = k
for i, l in enumerate(L):
    m = re.search(r'i64\.const (-?\d+)', l)
    if m:
        v = int(m.group(1))
        # also check unsigned representation
        if v in want or (v + (1 << 64)) in want:
            key = v if v in want else v + (1 << 64)
            print(f'line {i+1}: i64.const {v} -> packed key {want[key]!r}')

# 4) raw i32.const with the claimed addresses
for i, l in enumerate(L):
    for a in addrs.values():
        if re.search(rf'i32\.const {a}\b', l):
            print(f'line {i+1}: i32.const {a} ({[k for k,v in addrs.items() if v==a][0]})')

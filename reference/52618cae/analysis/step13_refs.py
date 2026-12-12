import re

WAT = r'D:\florrio-world\reference\52618cae\analysis\client.wat'
L = open(WAT, encoding='utf-8').read().split('\n')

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

def dump(a, b, label):
    print(f'===== {label} =====')
    for i in range(a-1, min(b, len(L))):
        print(f'{i+1}: {L[i].strip()[:115]}')
    print()

# 1) code refs to Mobs/dummy: packed i64 (11<<32)|520714 = 47245160970, or plain 520714
packed = (11 << 32) | 520714
want = {packed: 'Mobs/dummy packed', 520714: 'Mobs/dummy plain'}
print('--- refs to Mobs/dummy (520714 / packed', packed, ') ---')
for i, l in enumerate(L):
    m = re.search(r'(?:i64\.const (-?\d+)|i32\.const (\d+))\s*$', l.strip())
    if not m: continue
    v = int(m.group(1)) if m.group(1) else int(m.group(2))
    v64 = v + (1 << 64) if v < 0 else v
    if v64 in want or v in want:
        print(f'  line {i+1} f{fn_at(i+1)}: {l.strip()[:60]} -> {want.get(v64) or want.get(v)}')

# 2) f2421 refs to offset=156 / +156
print('\n--- f2421 offset=156 ---')
for i in range(1155237, 1179030):
    s = L[i].strip()
    if 'offset=156' in s or re.search(r'i32\.const 156\s*$', s):
        print(f'  {i+1}: {s[:100]}')

# 3) f2372 middle dispatch 1068800..1069125
dump(1068800, 1069000, 'f2372 middle dispatch part 1')

# 4) f1281 config 928..938 parse region
dump(418190, 418380, 'f1281 config fields 928-938')

import re

WAT = r'D:\florrio-world\reference\52618cae\analysis\client.wat'
L = open(WAT, encoding='utf-8').read().split('\n')

idx = {}
order = []
for i, l in enumerate(L):
    m = re.match(r'  \(func \(;(\d+);\)', l)
    if m:
        idx[int(m.group(1))] = i
        order.append((i, int(m.group(1))))

def fn_at(line):
    cur = None
    for s, f in order:
        if s < line:
            cur = f
        else:
            break
    return cur

def dump(a, b, label):
    print(f'===== {label} (lines {a}..{b}) =====')
    for i in range(a-1, min(b, len(L))):
        print(f'{i+1}: {L[i].strip()[:115]}')
    print()

# f2288 middle: allocation path + local11 use
dump(1028460, 1028700, 'f2288 middle (alloc path)')

# f2372 header/range/callers
s = idx.get(2372)
nxt = min((v for v in idx.values() if v > s), default=len(L))
print(f'f2372: lines {s+1}..{nxt} span {nxt-s}')
print('HEADER:', L[s].strip()[:300])
pat = re.compile(r'^call 2372\b')
hits = [(i+1, fn_at(i+1)) for i, l in enumerate(L) if pat.match(l.strip())]
print('call 2372 callers:', hits)
dump(1069100, 1069260, 'f2372 around call 2288 #1 (1069149)')
dump(1070620, 1070760, 'f2372 around call 2288 #2 (1070680)')

# f779 header + start
s = idx.get(779)
nxt = min((v for v in idx.values() if v > s), default=len(L))
print(f'\nf779: lines {s+1}..{nxt} span {nxt-s}')
print('HEADER:', L[s].strip()[:300])
dump(s+1, s+80, 'f779 head')

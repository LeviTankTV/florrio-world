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

# f2288 range
s = idx.get(2288)
if s is not None:
    nxt = min((v for v in idx.values() if v > s), default=len(L))
    print(f'f2288: lines {s+1}..{nxt} span {nxt-s}')
    print('HEADER:', L[s].strip()[:300])
    dump(s+1, s+40, 'f2288 head')
    dump(1028330, 1028460, 'f2288 around const 856 (1028392)')
    dump(1028700, 1028860, 'f2288 around byte59|4 (1028788)')

# callers of 2288
pat = re.compile(r'^call 2288\b')
hits = [(i+1, fn_at(i+1)) for i, l in enumerate(L) if pat.match(l.strip())]
print('call 2288 callers:', hits)

# window scan for global stores 6245044 / 6245084
for g in ('6245044', '6245084'):
    print(f'===== window scan: {g} =====')
    for i, l in enumerate(L):
        if l.strip() == f'i32.const {g}':
            nxt2 = ' | '.join(x.strip()[:45] for x in L[i+1:i+4])
            print(f'  {i+1} f{fn_at(i+1)}: next: {nxt2[:130]}')

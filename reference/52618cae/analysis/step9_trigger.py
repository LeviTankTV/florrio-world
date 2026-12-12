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

# exact context before the two call 2288 sites
dump(1069112, 1069215, 'before call 2288 #1 (1069149)')
dump(1070640, 1070745, 'before call 2288 #2 (1070680)')

# f779 head
s = idx[779]
nxt = min((v for v in idx.values() if v > s), default=len(L))
print(f'f779: lines {s+1}..{nxt} span {nxt-s}')
dump(s+1, s+60, 'f779 head')

# callers context in f1568
dump(544540, 544640, 'f1568 calls f2372 @544595')
dump(569080, 569180, 'f1568 calls f2372 @569130')

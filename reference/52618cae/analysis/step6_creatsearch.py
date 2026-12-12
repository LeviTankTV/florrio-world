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

def scan(name, pred, window=3, limit=60):
    print(f'===== {name} =====')
    n = 0
    for i, l in enumerate(L):
        if pred(l.strip()):
            f = fn_at(i + 1)
            ctxw = ' | '.join(x.strip()[:40] for x in L[max(0,i-window):i+window+1])
            print(f'  {i+1} f{f}: {ctxw[:150]}')
            n += 1
            if n >= limit:
                print('  ... (limit)')
                break
    if n == 0:
        print('  (none)')
    print()

# 1. writers to global 6245044 / 6245084
scan('store to 6245044', lambda s: '6245044' in s and 'store' in s)
scan('store to 6245084', lambda s: '6245084' in s and 'store' in s)

# 2. byte59 flag set (or with 4) / clear (251)
scan('offset=59 with or/and/store', lambda s: re.search(r'offset=59\b', s) and re.search(r'i32\.(store8|or|and)|i32\.const (4|251)\b', s), window=2, limit=80)

# 3. callers of key funcs
for callee in (2418, 2420, 2421, 2242, 1568):
    pat = re.compile(rf'^call {callee}\b')
    hits = [(i+1, fn_at(i+1)) for i, l in enumerate(L) if pat.match(l.strip())]
    print(f'call {callee}: {len(hits)} callers -> {[(f, ln) for ln, f in hits][:30]}')

# 4. readers of owner[1388]
scan('load offset=1388', lambda s: 'offset=1388' in s and 'load' in s, limit=40)

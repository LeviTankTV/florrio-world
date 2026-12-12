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

consts = ['72340172838076673', '3432918353', '-9187201950435737472', '3432918277']
hits = {c: [] for c in consts}
for i, l in enumerate(L):
    for c in consts:
        if f'i64.const {c}' in l:
            hits[c].append((i + 1, fn_at(i + 1)))

for c, v in hits.items():
    funcs = {}
    for line, f in v:
        funcs.setdefault(f, []).append(line)
    print(f'== i64.const {c}: {len(v)} hits')
    for f in sorted(funcs):
        lines = funcs[f]
        print(f'   f{f}: {len(lines)} hits, first={lines[0]} last={lines[-1]}')

# also f64 murmur-ish and the store8 control pattern near 860
print()
print('== functions touching offset=860 with store (insert candidates):')
cur = None
ins = []
for i, l in enumerate(L):
    m = re.match(r'  \(func \(;(\d+);\)', l)
    if m:
        cur = int(m.group(1))
    if re.search(r'(i32|i64|i8|store8)\.store(8|16)? offset=860\b', l) or re.search(r'i32\.store offset=868\b', l):
        ins.append((i + 1, cur, l.strip()[:90]))
for line, f, t in ins:
    print(f'  {line} f{f}: {t}')

import re, os

WAT = r'D:\florrio-world\reference\52618cae\analysis\client.wat'
OUT = r'D:\florrio-world\reference\52618cae\analysis\funcs'
os.makedirs(OUT, exist_ok=True)
L = open(WAT, encoding='utf-8').read().split('\n')

idx = {}
for i, l in enumerate(L):
    m = re.match(r'  \(func \(;(\d+);\)', l)
    if m:
        idx[int(m.group(1))] = i

def extract(f):
    s = idx[f]
    nxt = min((v for v in idx.values() if v > s), default=len(L))
    with open(os.path.join(OUT, f'f{f}.wat'), 'w', encoding='utf-8') as fh:
        fh.write('\n'.join(L[s:nxt]))
    print(f'f{f}: {nxt-s} lines -> {OUT}\\f{f}.wat')

for f in (2418, 2242, 2420, 2421, 1568):
    extract(f)

# hash-table offset patterns across whole wat
pats = {
    'offset=856': re.compile(r'offset=856\b'),
    'offset=860': re.compile(r'offset=860\b'),
    'offset=868': re.compile(r'offset=868\b'),
    'const856add': re.compile(r'i32\.const 856\s*$'),
    'const860add': re.compile(r'i32\.const 860\s*$'),
    'const868add': re.compile(r'i32\.const 868\s*$'),
}
hits = {k: [] for k in pats}
cur = None
for i, l in enumerate(L):
    m = re.match(r'  \(func \(;(\d+);\)', l)
    if m:
        cur = int(m.group(1))
    for k, p in pats.items():
        if p.search(l):
            hits[k].append((i + 1, cur, l.strip()[:90]))

for k, v in hits.items():
    funcs = sorted(set(x[1] for x in v))
    print(f'\n== {k}: {len(v)} hits in funcs {funcs}')
    for line, f, txt in v[:40]:
        print(f'  {line} f{f}: {txt}')

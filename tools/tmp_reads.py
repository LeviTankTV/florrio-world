import re, bisect

src = open(r'D:\florrio-world\reference\52618cae\analysis\client.wat', encoding='utf-8', errors='replace').read().splitlines()
addrs = [6245052, 6245062, 6245064, 6245066, 6245068]

funcs = [i + 1 for i, l in enumerate(src) if l.lstrip().startswith('(func ')]
funcnames = {}
for i, l in enumerate(src):
    if l.lstrip().startswith('(func '):
        m = re.search(r'\(func \((;\d+;)\)', l)
        funcnames[i + 1] = m.group(1) if m else '?'

def func_of(line):
    idx = bisect.bisect_right(funcs, line) - 1
    return funcs[idx] if idx >= 0 else None

for addr in addrs:
    pat = re.compile(rf'i32\.const {addr}\b')
    print(f'\n########## {addr} ##########')
    for i, l in enumerate(src):
        if not pat.search(l):
            continue
        ln = i + 1
        nxt = ''
        for j in range(i + 1, min(i + 4, len(src))):
            s = src[j].strip()
            if s:
                nxt = s
                break
        kind = 'READ' if 'i32.load8_u' in nxt else 'write/other'
        fs = func_of(ln)
        print(f'  line {ln} [{kind}] next="{nxt[:40]}" func@{fs} {funcnames.get(fs,"")}')
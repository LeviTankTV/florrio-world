import re

src = open(r'D:\florrio-world\reference\52618cae\analysis\client.wat', encoding='utf-8', errors='replace').read().splitlines()
addrs = [6245052, 6245062, 6245064, 6245066, 6245068]
pat = re.compile(r'i32\.const (' + '|'.join(map(str, addrs)) + r')\b')

# collect func boundaries
funcs = []
for i, l in enumerate(src):
    if l.lstrip().startswith('(func '):
        funcs.append(i + 1)

def func_of(line):
    import bisect
    idx = bisect.bisect_right(funcs, line) - 1
    return funcs[idx] if idx >= 0 else None

out = open(r'C:\Users\Tima\AppData\Local\Temp\five_flags.txt', 'w', encoding='utf-8')
for i, l in enumerate(src):
    m = pat.search(l)
    if not m:
        continue
    ln = i + 1
    out.write(f'===== line {ln} addr {m.group(1)} (func starts {func_of(ln)}) =====\n')
    for j in range(max(0, i - 70), min(len(src), i + 50)):
        out.write(f'{j+1}: {src[j].strip()[:115]}\n')
    out.write('\n')
out.close()
print('done')
# quick summary of hits per addr
from collections import Counter
c = Counter()
for i, l in enumerate(src):
    m = pat.search(l)
    if m:
        c[m.group(1)] += 1
print(dict(c))
import re

WAT = r'D:\florrio-world\reference\52618cae\analysis\client.wat'
L = open(WAT, encoding='utf-8').read().split('\n')

idx = {}
for i, l in enumerate(L):
    m = re.match(r'  \(func \(;(\d+);\)', l)
    if m:
        idx[int(m.group(1))] = i

def fn_at(line):
    prev = None
    for f, s in sorted(idx.items()):
        if s < line:
            prev = f
        else:
            break
    return prev

def ctx(line, before=6, after=10, label=''):
    f = fn_at(line)
    print(f'--- {label} line {line} (in f{f}) ---')
    for i in range(max(0, line-1-before), min(len(L), line+after)):
        mark = '>>' if i == line-1 else '  '
        print(f'{mark}{i+1}: {L[i].strip()[:110]}')
    print()

# f561 header
s = idx[561]
nxt = min((v for v in idx.values() if v > s), default=len(L))
print(f'f561: lines {s+1}..{nxt} span {nxt-s}')
print('HEADER:', L[s].strip()[:400])
print()
ctx(122412, 8, 14, 'f561 const856')
ctx(122514, 8, 14, 'f561 const860 #1')
ctx(122748, 8, 14, 'f561 const868')

# f2421 first const856
ctx(1166140, 10, 16, 'f2421 const856')
# f2420 const856
ctx(1152208, 10, 16, 'f2420 const856')

import re

OLD_WAT = r'C:\Users\Tima\AppData\Local\Temp\client-old-52618check.wat'
L = open(OLD_WAT, encoding='utf-8').read().split('\n')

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

# 1) sentinel fingerprint of record init
print('--- sentinel 4710765211269055119 ---')
for i, l in enumerate(L):
    if '4710765211269055119' in l:
        print(f'  {i+1} f{fn_at(i+1)}: {l.strip()[:80]}')

# 2) f1969 range + header
for s, f in order:
    if f == 1969:
        print(f'\nf1969 starts at line {s+1}')
        print('HEADER:', L[s].strip()[:200])
        nxt = min((v for v, ff in order if v > s), default=len(L))
        print(f'range: {s+1}..{nxt}')
        break

# 3) inside f1969: table offsets 856/860/868, byte59 gate, clock 560
s1969 = [s for s, f in order if f == 1969][0]
nxt = min((v for v, ff in order if v > s1969), default=len(L))
print('\n--- f1969 markers ---')
for i in range(s1969, nxt):
    t = L[i].strip()
    if re.search(r'offset=(856|860|868)\b', t) or (re.search(r'offset=59\b', t) and 'load8_u' in t) or re.search(r'offset=560\b', t) or re.search(r'offset=1388\b', t):
        print(f'  {i+1}: {t[:100]}')

# 4) creator fingerprint: byte59 |= 4 (i32.const 4, i32.or, store8 offset=59)
print('\n--- byte59 |= 4 candidates (old build) ---')
for i, l in enumerate(L):
    if l.strip() == 'i32.const 4' and i + 2 < len(L):
        if L[i+1].strip() == 'i32.or' and 'offset=59' in L[i+2]:
            print(f'  {i+1} f{fn_at(i+1)}: {l.strip()} | {L[i+1].strip()} | {L[i+2].strip()}')

# 5) 10000 ms reset fingerprint near f64 (old build)
print('\n--- f64.const 10000 hits ---')
n = 0
for i, l in enumerate(L):
    if 'f64.const 0x1.388p+13' in l or re.search(r'f64\.const .*;=10000;\)', l):
        n += 1
        if n <= 12:
            print(f'  {i+1} f{fn_at(i+1)}: {l.strip()[:90]}')
print('total:', n)

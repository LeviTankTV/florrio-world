import re

OLD_WAT = r'C:\Users\Tima\AppData\Local\Temp\client-old-52618check.wat'
L = open(OLD_WAT, encoding='utf-8').read().split('\n')

order = []
for i, l in enumerate(L):
    m = re.match(r'  \(func \(;(\d+);\)', l)
    if m:
        order.append((i, int(m.group(1))))

def dump(a, b, label):
    print(f'===== {label} =====')
    for i in range(a-1, min(b, len(L))):
        print(f'{i+1}: {L[i].strip()[:110]}')
    print()

# gate before first probe in old f1969 (probe constants at 776851)
dump(776700, 776870, 'old f1969: before first probe (776851)')

# f901 range
s901 = [s for s, f in order if f == 901][0]
nxt = min((v for v, ff in order if v > s901), default=len(L))
print(f'f901: {s901+1}..{nxt} span {nxt-s901}')
print('HEADER:', L[s901].strip()[:200])

# record-init markers inside f901: i64.const 0 stores at 16/24/32, stride 184 (0xB8), arena 23552 (0x5C00), sentinel
print('--- f901 markers ---')
for i in range(s901, nxt):
    s = L[i].strip()
    if re.search(r'i64\.store offset=(16|24|32)\b', s) or '23552' in s or re.search(r'i32\.const 184\b', s) or '4710765211269055119' in s or re.search(r'offset=(856|860|868|824|828|832|836|840|844|848|880|884|888)\b', s):
        print(f'  {i+1}: {s[:100]}')

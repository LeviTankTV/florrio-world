import re

WAT = r'D:\florrio-world\reference\52618cae\analysis\client.wat'
L = open(WAT, encoding='utf-8').read().split('\n')

def dump(a, b, label):
    print(f'===== {label} (lines {a}..{b}) =====')
    for i in range(a-1, min(b, len(L))):
        print(f'{i+1}: {L[i].strip()[:115]}')
    print()

idx = {}
for i, l in enumerate(L):
    m = re.match(r'  \(func \(;(\d+);\)', l)
    if m:
        idx[int(m.group(1))] = i

# f2420 header and probe region
s = idx[2420]
print('f2420 HEADER:', L[s].strip()[:300])
dump(1152100, 1152320, 'f2420 probe region')

# f2242 reset region (Claude: 970377-970398)
s2 = idx[2242]
print('f2242 HEADER:', L[s2].strip()[:300])
dump(970280, 970460, 'f2242 reset region')

# f2418 packed key regions
s3 = idx[2418]
print('f2418 HEADER:', L[s3].strip()[:300])
dump(1102800, 1102900, 'f2418 around Last key (1102864)')
dump(1102940, 1103010, 'f2418 around Total key (1102972)')
dump(1103060, 1103130, 'f2418 around DPS key (1103094)')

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

def dump(a, b, label):
    print(f'===== {label} =====')
    for i in range(a-1, min(b, len(L))):
        print(f'{i+1}: {L[i].strip()[:110]}')
    print()

# murmur/golden inside f1969 range 740443..785690
print('--- hash constants inside f1969 ---')
for i in range(740442, 785690):
    s = L[i].strip()
    if '3432918353' in s or '72340172838076673' in s:
        print(f'  {i+1}: {s[:80]}')

dump(776900, 777120, 'old f1969 around Last/Total keys (776988/777096)')
dump(782180, 782320, 'old f1969 first sentinel (782249)')
dump(784080, 784220, 'old f1969 around i32.store 560 (784143)')

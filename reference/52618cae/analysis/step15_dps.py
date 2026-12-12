import re

WAT = r'D:\florrio-world\reference\52618cae\analysis\client.wat'
L = open(WAT, encoding='utf-8').read().split('\n')

# DPS formula: find f64.div / f64.sub / f64.const 1000 in f2418 region 1102980..1103110
print('--- f2418 DPS region: f64 ops 1102980..1103110 ---')
for i in range(1102979, 1103110):
    s = L[i].strip()
    if re.search(r'f64\.(div|sub|mul|add|store|load|const|lt|gt|convert)', s) or 'local.set 40' in s or 'local.get 40' in s:
        print(f'{i+1}: {s[:110]}')

print('\n--- f2418: all f64.div in 1102500..1103500 ---')
for i in range(1102499, 1103500):
    if 'f64.div' in L[i]:
        print(f'{i+1}: {L[i].strip()[:110]}')
        for j in range(i-14, i+3):
            print(f'   {j+1}: {L[j].strip()[:100]}')

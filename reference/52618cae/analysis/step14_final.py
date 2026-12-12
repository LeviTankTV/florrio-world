import re, subprocess

WAT = r'D:\florrio-world\reference\52618cae\analysis\client.wat'
L = open(WAT, encoding='utf-8').read().split('\n')

def dump(a, b, label):
    print(f'===== {label} =====')
    for i in range(a-1, min(b, len(L))):
        print(f'{i+1}: {L[i].strip()[:115]}')
    print()

# 1) packed key -> string mechanism in f2418
dump(1102850, 1102905, 'f2418: Last key lookup')
dump(1102960, 1102990, 'f2418: Total key lookup')
dump(1103085, 1103115, 'f2418: DPS key lookup')

# 2) f2421 +156 regions
dump(1169150, 1169265, 'f2421: offset=156 load/store')
dump(1163980, 1164030, 'f2421: const156 #1')
dump(1164410, 1164445, 'f2421: const156 #2')
dump(1164735, 1164770, 'f2421: const156 #3')

# 3) 6245044 uses in f2418
dump(1115355, 1115395, 'f2418: 6245044 @1115369')
dump(1141800, 1141840, 'f2418: 6245044 @1141816')
dump(1142695, 1142735, 'f2418: 6245044 @1142709')

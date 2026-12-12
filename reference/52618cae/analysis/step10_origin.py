import re

WAT = r'D:\florrio-world\reference\52618cae\analysis\client.wat'
L = open(WAT, encoding='utf-8').read().split('\n')

def dump(a, b, label):
    print(f'===== {label} (lines {a}..{b}) =====')
    for i in range(a-1, min(b, len(L))):
        print(f'{i+1}: {L[i].strip()[:115]}')
    print()

dump(1068632, 1068800, 'f2372 head (param handling)')
dump(544380, 544570, 'f1568: origin of local4/local12 before f2372 call')
dump(541761, 541860, 'f1568 head (params)')

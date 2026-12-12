import re

WAT = r'D:\florrio-world\reference\52618cae\analysis\client.wat'
L = open(WAT, encoding='utf-8').read().split('\n')

def dump(a, b, label):
    print(f'===== {label} (lines {a}..{b}) =====')
    for i in range(a-1, min(b, len(L))):
        print(f'{i+1}: {L[i].strip()[:115]}')
    print()

dump(1102700, 1102870, 'f2418 probe -> Last key')
dump(969850, 970120, 'f2242 start/probe')
dump(1152320, 1152470, 'f2420 after match')

import re

WAT = r'D:\florrio-world\reference\52618cae\analysis\client.wat'
L = open(WAT, encoding='utf-8').read().split('\n')

# find 'local.set 4' inside f1568 range 541761..605173, plus context
cands = []
for i in range(541760, 605173):
    if L[i].strip() == 'local.set 4':
        cands.append(i + 1)
print('local.set 4 candidates in f1568:', cands)

# show context around candidates that are before 544563 (the first use) and near 569130
def dump(a, b, label):
    print(f'===== {label} =====')
    for i in range(a-1, min(b, len(L))):
        print(f'{i+1}: {L[i].strip()[:115]}')
    print()

for c in cands:
    if 543000 < c < 544570:
        dump(c - 25, c + 5, f'local.set 4 @ {c}')
    if 567000 < c < 569135:
        dump(c - 25, c + 5, f'local.set 4 @ {c}')

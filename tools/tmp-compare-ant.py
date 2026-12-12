import json
import hashlib

maps = {}
for n in ['ant_hole1', 'ant_hole2', 'ant_hole3', 'ant_hole4', 'ant_hole5']:
    m = json.load(open(rf'data/maps/world/{n}.compiled.json', encoding='utf-8'))
    b = m['bounds']
    w = b['maxX'] - b['minX']
    h = b['maxY'] - b['minY']
    coll = m.get('collision', [])
    ch = hashlib.sha256(json.dumps(coll).encode()).hexdigest()[:16]
    maps[n] = (w, h, len(coll), ch)
    print(f'{n}: {w}x{h} collisions={len(coll)} hash={ch}')

print('\n--- identical collision sets? ---')
names = list(maps)
for i in range(len(names)):
    for j in range(i + 1, len(names)):
        a, b = names[i], names[j]
        same = maps[a][3] == maps[b][3]
        if same:
            print(f'{a} == {b}  (IDENTICAL collision)')
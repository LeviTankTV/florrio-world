import json

m = json.load(open(r'data/maps/world/ant_hole1.compiled.json', encoding='utf-8'))
b = m['bounds']
minx, miny, maxx, maxy = b['minX'], b['minY'], b['maxX'], b['maxY']
coll = m.get('collision', [])
print('bounds', b, 'collision polys', len(coll))
print('playableRegion' in m, m.get('playableRegion'))

def pip(x, y, poly):
    inside = False
    n = len(poly)
    j = n - 1
    for i in range(n):
        xi, yi = poly[i]
        xj, yj = poly[j]
        if ((yi > y) != (yj > y)) and (x < (xj - xi) * (y - yi) / (yj - yi) + xi):
            inside = not inside
        j = i
    return inside

W, H = 56, 28
sx = (maxx - minx) / W
sy = (maxy - miny) / H
rows = []
for gy in range(H):
    y = maxy - (gy + 0.5) * sy
    row = ''
    for gx in range(W):
        x = minx + (gx + 0.5) * sx
        solid = False
        for poly in coll:
            if pip(x, y, poly):
                solid = True
                break
        row += '#' if solid else '.'
    rows.append(row)
print('\n'.join(rows))
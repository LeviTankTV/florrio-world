import json
import sys

name = sys.argv[1] if len(sys.argv) > 1 else 'ant_hole1'
m = json.load(open(rf'data/maps/world/{name}.compiled.json', encoding='utf-8'))
b = m['bounds']
minx, miny, maxx, maxy = b['minX'], b['minY'], b['maxX'], b['maxY']
coll = m.get('collision', [])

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

W, H = 96, 48
sx = (maxx - minx) / W
sy = (maxy - miny) / H
print(f'{name} bounds={maxx-minx}x{maxy-miny} polys={len(coll)}  (#=walkable, .=solid)')
for gy in range(H):
    y = maxy - (gy + 0.5) * sy
    row = ''
    for gx in range(W):
        x = minx + (gx + 0.5) * sx
        solid = False
        for p in coll:
            if pip(x, y, p):
                solid = True
                break
        row += '.' if solid else '#'
    print(row)
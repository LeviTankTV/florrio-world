import re
import sys

path = r'reference/52618cae/client.wasm'
data = open(path, 'rb').read()
print('wasm size:', len(data))

names = [b'training_grounds', b'garden', b'desert', b'ocean', b'jungle', b'ant_hell',
         b'sewers', b'factory', b'ant_hole1', b'ant_hole2', b'ant_hole3', b'ant_hole4',
         b'ant_hole5', b'crystal_room', b'battle_royale', b'worm', b'hel', b'pyramid']

for n in names:
    offs = [m.start() for m in re.finditer(re.escape(n), data)]
    print(f'{n.decode():20s} count={len(offs)} offsets={offs[:6]}')

# Look at context around the first 'ant_hole1' occurrence
print('\n--- context around ant_hole1 ---')
i = data.find(b'ant_hole1')
if i >= 0:
    chunk = data[max(0, i - 64):i + 96]
    printable = ''.join(chr(b) if 32 <= b < 127 else '.' for b in chunk)
    print('offset', i)
    print(printable)

# Look for a contiguous run of map names (name table). Find offsets of all names, sort.
print('\n--- all map-name offsets sorted (looking for a contiguous table) ---')
all_offs = []
for n in names:
    for m in re.finditer(re.escape(n), data):
        all_offs.append((m.start(), n.decode()))
all_offs.sort()
for off, n in all_offs:
    print(f'{off:9d}  {n}')
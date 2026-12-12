import io
lines = io.open('data/behaviors/raw/mobs-g3.json', encoding='utf-8').read().split('\n')
for i in (750, 751, 766, 769, 771, 772):
    print(i + 1, repr(lines[i]))
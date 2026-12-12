import json

d = json.load(open(r'reference/52618cae/analysis/embedded-files.json', encoding='utf-8'))
files = d if isinstance(d, list) else []
if isinstance(d, dict):
    for k, v in d.items():
        if isinstance(v, list) and v and isinstance(v[0], dict) and 'path' in v[0]:
            files = v
            break
maps = [f for f in files if isinstance(f, dict) and str(f.get('path', '')).startswith('maps/')]
print('map count:', len(maps))
maps.sort(key=lambda f: f.get('registryMemoryOffset', 0))
known = {'training_grounds': 0, 'garden': 1, 'desert': 2, 'ocean': 3, 'jungle': 4,
         'ant_hell': 7, 'sewers': 17, 'factory': 19}
for i, m in enumerate(maps):
    p = m['path'].replace('maps/', '').replace('.tmj', '')
    k = known.get(p, '')
    mark = f'  <-- known kind {k}' if k != '' else ''
    print(f'{i:2d}  {p:20s} regOff={m.get("registryMemoryOffset")}{mark}')
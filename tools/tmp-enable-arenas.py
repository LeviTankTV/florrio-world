import json

PATH = r'D:\florrio-world\data\maps\index.json'
idx = json.load(open(PATH, encoding='utf-8'))

ARENAS = {'ant_hole1', 'ant_hole2', 'ant_hole3', 'ant_hole4', 'ant_hole5'}
changed = []
for entry in idx['maps']:
    if entry.get('mapId') in ARENAS:
        entry['enabled'] = True
        entry.setdefault('status', {})['implemented'] = True
        changed.append(entry['mapId'])

# keep the informational enabledMaps list consistent
for a in sorted(ARENAS):
    if a not in idx['enabledMaps']:
        idx['enabledMaps'].append(a)
idx['enabledMaps'].sort()

# compact dump to match the original single-line style
with open(PATH, 'w', encoding='utf-8') as f:
    json.dump(idx, f, separators=(',', ':'), ensure_ascii=False)

print('enabled arenas:', changed)
print('enabledMaps now:', idx['enabledMaps'])

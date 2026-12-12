import json

idx = json.load(open(r'D:\florrio-world\data\maps\index.json', encoding='utf-8'))
print('top-level keys:', list(idx.keys()))
print('enabledMaps:', idx.get('enabledMaps'))
print('routes:', [(r.get('id'), r.get('tags')) for r in idx.get('routes', [])])
print()
maps = idx.get('maps', [])
print('maps array count:', len(maps))
for m in maps:
    mid = m.get('mapId')
    if mid and ('ant_hole' in mid or mid in ('worm', 'crystal_room', 'a', 'b')):
        print(f"  mapId={mid} enabled={m.get('enabled')} implemented={m.get('status',{}).get('implemented') if isinstance(m.get('status'),dict) else m.get('implemented')} present={m.get('present')} routeGroup={m.get('routeGroup')} compiled={m.get('compiled')}")
print()
# show full entry for ant_hole1 if present
for m in maps:
    if m.get('mapId') == 'ant_hole1':
        print('ant_hole1 FULL ENTRY:')
        print(json.dumps({k: v for k, v in m.items() if k != 'dependencies'}, indent=1)[:1500])
        break
else:
    print('ant_hole1 NOT in maps array')

import json

d = json.load(open(r'D:\florrio-world\data\maps\index.json', encoding='utf-8'))
maps = d.get('maps', [])
print('total maps:', len(maps))
for m in maps:
    mid = m.get('mapId')
    st = m.get('status', {})
    print(f"{mid}: enabled={m.get('enabled')} route={m.get('routeGroup')} "
          f"implemented={st.get('implemented')} routeConfigured={st.get('routeConfigured')} "
          f"liveObserved={st.get('liveObserved')} compiled={m.get('compiled', '-')}")
print('routes:', [(r['id'], r['tags'].get('dungeon')) for r in d.get('routes', [])])

import json, re, sys

# 1) projection-fields.json: find component 19 naming
p = r'D:\florrio-world\docs\protocol\projection-fields.json'
d = json.load(open(p, encoding='utf-8'))

def walk(o, path=''):
    if isinstance(o, dict):
        for k, v in o.items():
            walk(v, path + '/' + str(k))
    elif isinstance(o, list):
        for i, v in enumerate(o):
            walk(v, path + f'[{i}]')
    else:
        s = str(o).lower()
        if 'marker' in s or 'dummy' in s or 'stats' in s:
            print(path, '=', str(o)[:100])

print('=== projection-fields: marker/dummy/stats mentions ===')
walk(d)

# top-level keys
print('\ntop keys:', list(d.keys())[:20] if isinstance(d, dict) else type(d))

# components section?
if isinstance(d, dict):
    for k in d:
        if 'component' in k.lower():
            print(f'\n{k}:', json.dumps(d[k], ensure_ascii=False)[:1500])

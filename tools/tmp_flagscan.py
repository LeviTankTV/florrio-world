import json, collections, base64

path = r'D:\florrio-world\debug\client-log.jsonl'
TARGETS = {'persist_flags', 'florrio_settings', 'persist_settings', 'florr-utils-settings'}
values = collections.defaultdict(collections.Counter)

with open(path, encoding='utf-8', errors='replace') as f:
    for line in f:
        line = line.strip()
        if not line:
            continue
        try:
            entries = json.loads(line)
        except Exception:
            continue
        if not isinstance(entries, list):
            entries = [entries]
        for e in entries:
            if not isinstance(e, dict):
                continue
            k = e.get('key')
            if k in TARGETS:
                v = e.get('value')
                values[k][str(v)[:400]] += 1

for k in TARGETS:
    print(f'===== {k}: {sum(values[k].values())} ops, {len(values[k])} unique values =====')
    for v, c in values[k].most_common(25):
        print(f'  [{c}x] {v}')
    print()

# decode base64 samples
print('===== decoded =====')
for k in TARGETS:
    for v, c in values[k].most_common(8):
        try:
            raw = base64.b64decode(v + '=' * (-len(v) % 4))
            print(f'{k} [{c}x]: {raw.hex()} ({len(raw)} bytes)')
        except Exception as ex:
            pass

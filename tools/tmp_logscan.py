import json, collections

path = r'D:\florrio-world\debug\client-log.jsonl'
ops = collections.Counter()
keys = collections.Counter()
samples = {}
n = 0
with open(path, encoding='utf-8', errors='replace') as f:
    for line in f:
        line = line.strip()
        if not line:
            continue
        n += 1
        try:
            entries = json.loads(line)
        except Exception:
            continue
        if not isinstance(entries, list):
            entries = [entries]
        for e in entries:
            if not isinstance(e, dict):
                continue
            op = e.get('op', '?')
            ops[op] += 1
            if op not in samples:
                samples[op] = e
            k = e.get('key')
            if k is not None:
                keys[str(k)] += 1

print('lines:', n)
print('\n=== op types ===')
for op, c in ops.most_common(30):
    print(f'  {op}: {c}')
print('\n=== unique keys ===')
for k, c in keys.most_common(80):
    print(f'  {k}: {c}')
print('\n=== samples per op ===')
for op, s in samples.items():
    print(f'--- {op}:', json.dumps(s, ensure_ascii=False)[:300])

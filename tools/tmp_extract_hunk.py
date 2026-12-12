import subprocess, re, sys, os

os.chdir(r'D:\florrio-world')
diff = subprocess.run(['git', 'diff', 'server/app/session.cpp'], capture_output=True, text=True, encoding='utf-8').stdout

# split into header + hunks
lines = diff.split('\n')
header = []
hunks = []
cur = None
for l in lines:
    if l.startswith('@@'):
        if cur: hunks.append(cur)
        cur = [l]
    elif cur is not None:
        cur.append(l)
    else:
        header.append(l)
if cur: hunks.append(cur)

mine = [h for h in hunks if any('dummy_marker' in x for x in h)]
print('total hunks:', len(hunks), '| mine:', len(mine))
if len(mine) != 1:
    print('ERROR: expected exactly 1 hunk'); sys.exit(1)

h = mine[0]
# fix the new-side start line to equal old-side start (no preceding hunks in this patch)
m = re.match(r'@@ -(\d+),(\d+) \+(\d+),(\d+) @@(.*)', h[0])
old_start, old_cnt, new_cnt = m.group(1), m.group(2), m.group(4)
h[0] = f'@@ -{old_start},{old_cnt} +{old_start},{new_cnt} @@{m.group(5)}'

patch = '\n'.join(header + h) + '\n'
open('session_dummy_hunk.patch', 'w', encoding='utf-8').write(patch)
print('patch written; hunk header:', h[0])
print(patch[:400])

import sqlite3, sys

path = sys.argv[1] if len(sys.argv) > 1 else r'D:\florrio-world\data\local\guests.sqlite'
db = sqlite3.connect(path)
db.row_factory = sqlite3.Row
cur = db.cursor()
cur.execute("SELECT name FROM sqlite_master WHERE type='table'")
tables = [r[0] for r in cur.fetchall()]
print('TABLES:', tables)
print()
for t in tables:
    cur.execute(f'PRAGMA table_info({t})')
    cols = [r[1] for r in cur.fetchall()]
    cur.execute(f'SELECT COUNT(*) FROM {t}')
    n = cur.fetchone()[0]
    print(f'== {t} ({n} rows): {cols}')
print()
# Try to find nicknames / accounts
for t in tables:
    cur.execute(f'PRAGMA table_info({t})')
    cols = [r[1] for r in cur.fetchall()]
    if any('name' in c.lower() for c in cols) or any('token' in c.lower() or 'account' in c.lower() for c in cols):
        print(f'--- sample from {t} ---')
        cur.execute(f'SELECT * FROM {t} LIMIT 20')
        for r in cur.fetchall():
            print('  ', dict(r))
        print()
import sqlite3
import glob

for p in glob.glob(r'data/local/*.sqlite'):
    print('DB:', p)
    con = sqlite3.connect(p)
    cur = con.cursor()
    tables = [r[0] for r in cur.execute("SELECT name FROM sqlite_master WHERE type='table'")]
    print('  tables:', tables)
    for t in tables:
        cols = [c[1] for c in cur.execute(f'PRAGMA table_info("{t}")')]
        n = cur.execute(f'SELECT COUNT(*) FROM "{t}"').fetchone()[0]
        print(f'  {t} ({n} rows): {cols}')
    con.close()
import sqlite3, sys

con = sqlite3.connect('file:data/local/guests-8083.sqlite?mode=ro', uri=True)
cur = con.cursor()

print("=== TABLES ===")
cur.execute("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name")
tables = [r[0] for r in cur.fetchall()]
print(tables)

print("\n=== SCHEMA (guests / achievements / visited_maps / profiles / world_progress) ===")
for t in ['guests','achievements','visited_maps','profiles','world_progress','guest_profiles']:
    if t in tables:
        cur.execute("SELECT sql FROM sqlite_master WHERE name=?", (t,))
        row = cur.fetchone()
        print(f"\n--- {t} ---")
        print(row[0] if row and row[0] else '(none)')

print("\n=== guest count ===")
for t in ['guests','achievements','visited_maps']:
    if t in tables:
        cur.execute(f"SELECT COUNT(*) FROM {t}")
        print(t, "=", cur.fetchone()[0])

con.close()
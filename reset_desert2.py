import sqlite3
con = sqlite3.connect('data/local/guests-8083.sqlite', timeout=20)
con.isolation_level = None
cur = con.cursor()
cur.execute("PRAGMA busy_timeout=15000")
cur.execute("SELECT account FROM profiles WHERE name='testadmin'")
row = cur.fetchone()
if not row:
    print("ERROR: no testadmin")
    raise SystemExit(1)
A = row[0]
cur.execute("BEGIN IMMEDIATE")
cur.execute("SELECT progress FROM achievements WHERE account=?", (A,))
r = cur.fetchone()
blob = bytearray(r[0]) if r and r[0] else bytearray(142)
if len(blob) < 142:
    blob += bytearray(142 - len(blob))
print("before completed:", [i for i, b in enumerate(blob) if b == 255])
# Clear only Desert (30). Do NOT touch death_count or other achievements.
blob[30] = 0
cur.execute("INSERT OR REPLACE INTO achievements(account,progress) VALUES(?,?)",
            (A, sqlite3.Binary(bytes(blob))))
cur.execute("DELETE FROM visited_maps WHERE account=? AND map_id='desert'", (A,))
print("removed desert from visited_maps:", cur.rowcount)
cur.execute("UPDATE profiles SET version=version+1 WHERE account=?", (A,))
cur.execute("COMMIT")
cur.execute("SELECT progress FROM achievements WHERE account=?", (A,))
blob = cur.fetchone()[0]
print("after completed:", [i for i, b in enumerate(blob) if b == 255])
cur.execute("SELECT map_id FROM visited_maps WHERE account=? ORDER BY map_id", (A,))
print("visited:", [r[0] for r in cur.fetchall()])
cur.execute("SELECT death_count FROM world_progress WHERE account=?", (A,))
print("death_count:", cur.fetchone()[0])
con.close()
print("OK")
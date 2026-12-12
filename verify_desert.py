import sqlite3
con = sqlite3.connect('file:data/local/guests-8083.sqlite?mode=ro', uri=True, timeout=15)
cur = con.cursor()
cur.execute("SELECT account FROM profiles WHERE name='testadmin'")
A = cur.fetchone()[0]
cur.execute("SELECT progress FROM achievements WHERE account=?", (A,))
blob = cur.fetchone()[0]
print("completed indices =", [i for i, b in enumerate(blob) if b == 255])
print("byte[30] (Desert) =", blob[30])
cur.execute("SELECT map_id FROM visited_maps WHERE account=? ORDER BY map_id", (A,))
print("visited_maps =", [r[0] for r in cur.fetchall()])
cur.execute("SELECT death_count FROM world_progress WHERE account=?", (A,))
print("death_count =", cur.fetchone()[0])
con.close()
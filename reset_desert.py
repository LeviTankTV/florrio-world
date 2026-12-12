import sqlite3

con = sqlite3.connect('data/local/guests-8083.sqlite', timeout=20)
con.isolation_level = None  # manual BEGIN/COMMIT
cur = con.cursor()
cur.execute("PRAGMA busy_timeout=20000")

cur.execute("SELECT account FROM profiles WHERE name='testadmin'")
row = cur.fetchone()
if not row:
    print("ERROR: testadmin account not found")
    raise SystemExit(1)
ACCOUNT = row[0]
print("testadmin account =", ACCOUNT)

cur.execute("BEGIN IMMEDIATE")

# 1) Show current state
cur.execute("SELECT progress FROM achievements WHERE account=?", (ACCOUNT,))
r = cur.fetchone()
blob = bytearray(r[0]) if r and r[0] else bytearray(142)
if len(blob) < 142:
    blob += bytearray(142 - len(blob))
print("before: completed =", [i for i, b in enumerate(blob) if b == 255])

# 2) Clear the Desert achievement byte (index 30)
blob[30] = 0
cur.execute("INSERT OR REPLACE INTO achievements(account,progress) VALUES(?,?)",
            (ACCOUNT, sqlite3.Binary(bytes(blob))))
print("cleared achievements byte[30] (Desert)")

# 3) Remove 'desert' from visited_maps so the engine does not instantly re-grant it
cur.execute("DELETE FROM visited_maps WHERE account=? AND map_id='desert'", (ACCOUNT,))
print("removed 'desert' from visited_maps, rows changed =", cur.rowcount)

# 3b) Bump the profile version so the server re-sends the profile with the
# "Desert not completed" baseline. The client must observe not-completed before
# it re-completes, otherwise the unlock popup may be suppressed.
cur.execute("UPDATE profiles SET version=version+1 WHERE account=?", (ACCOUNT,))
print("bumped profile version")

# 4) Keep 'Bad' (die, idx 81) completed. The engine currently re-saves the whole
# blob from stats; with death_count=0 it would wipe 81 when Desert is granted.
# death_count=1 keeps 81 done and is inert for respawn tiering (1/2 = 0 drops).
cur.execute("SELECT death_count FROM world_progress WHERE account=?", (ACCOUNT,))
wr = cur.fetchone()
print("world_progress.death_count before =", wr[0] if wr else None)
cur.execute("UPDATE world_progress SET death_count=MAX(death_count,1) WHERE account=?", (ACCOUNT,))

cur.execute("COMMIT")

# 5) Verify
cur.execute("SELECT progress FROM achievements WHERE account=?", (ACCOUNT,))
blob = cur.fetchone()[0]
print("after: completed =", [i for i, b in enumerate(blob) if b == 255])
cur.execute("SELECT map_id FROM visited_maps WHERE account=? ORDER BY map_id", (ACCOUNT,))
print("visited_maps =", [r[0] for r in cur.fetchall()])
cur.execute("SELECT death_count FROM world_progress WHERE account=?", (ACCOUNT,))
print("death_count =", cur.fetchone()[0])
cur.execute("SELECT version FROM profiles WHERE account=?", (ACCOUNT,))
print("profile version =", cur.fetchone()[0])

con.close()
print("DONE")
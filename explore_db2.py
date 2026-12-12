import sqlite3

con = sqlite3.connect('file:data/local/guests-8083.sqlite?mode=ro', uri=True)
cur = con.cursor()

print("=== profiles (account, name, experience) ===")
cur.execute("SELECT account, name, experience FROM profiles ORDER BY account")
accounts = cur.fetchall()
for a in accounts:
    print(a)

print("\n=== guests tokens ===")
cur.execute("SELECT token FROM guests")
for r in cur.fetchall():
    print(r[0])

# Map account<->token. profiles.account references guests(token)? Let's see overlap.
print("\n=== world_progress per account ===")
cur.execute("SELECT account, map_id, death_count FROM world_progress")
for r in cur.fetchall():
    print(r)

print("\n=== visited_maps per account ===")
cur.execute("SELECT account, map_id FROM visited_maps ORDER BY account, map_id")
for r in cur.fetchall():
    print(r)

print("\n=== achievements blob summary per account ===")
cur.execute("SELECT account, progress FROM achievements")
for acct, blob in cur.fetchall():
    n = len(blob)
    completed = [i for i, b in enumerate(blob) if b == 255]
    print(f"account={acct!r} blob_len={n} completed_indices={completed}")
    # show desert byte (30)
    if n > 30:
        print(f"   byte[30] (Desert) = {blob[30]}")

con.close()
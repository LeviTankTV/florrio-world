import sqlite3, time, datetime

DB = "data/local/guests.sqlite"
ACCOUNT = "770e5bbace8ab9fadb04fb2eab538d389706ecc77ac2e3cfbf88cc26af80fbe3"
ACTIVE_S = 7200
CYCLE_S = 86400

con = sqlite3.connect(DB, timeout=20)
con.isolation_level = None
cur = con.cursor()
cur.execute("PRAGMA busy_timeout=15000")

now = int(time.time())
print("now (unix):", now, "=", datetime.datetime.utcfromtimestamp(now).strftime("%Y-%d-%m %H:%M UTC"))

# Current bonus row.
cur.execute("SELECT activated_at,multiplier,streak,auto_activate FROM bonus WHERE account=?", (ACCOUNT,))
row = cur.fetchone()
if not row:
    print("No bonus row for LeviTank — nothing to reset.")
    con.close()
    raise SystemExit(0)
activated_at, multiplier, streak, auto = row
print("BEFORE: activated_at=%d (=%s), multiplier=%d, streak=%d, auto_activate=%d"
      % (activated_at,
         datetime.datetime.utcfromtimestamp(activated_at).strftime("%Y-%m-%d %H:%M UTC") if activated_at else "never",
         multiplier, streak, auto))
if activated_at:
    print("  active window ended:", datetime.datetime.utcfromtimestamp(activated_at + ACTIVE_S).strftime("%Y-%m-%d %H:%M UTC"))
    print("  cycle (re-activate after):", datetime.datetime.utcfromtimestamp(activated_at + CYCLE_S).strftime("%Y-%m-%d %H:%M UTC"))
    print("  now inside cycle cooldown?", now < activated_at + CYCLE_S)

# Backup the exact row for rollback.
print("\nROLLBACK STATE (if needed): UPDATE bonus SET activated_at=%d,multiplier=%d,streak=%d,auto_activate=%d WHERE account='%s';"
      % (activated_at, multiplier, streak, auto, ACCOUNT))

# Reset: as if the first bonus was never applied. Keep auto_activate as-is.
cur.execute("BEGIN IMMEDIATE")
cur.execute("UPDATE bonus SET activated_at=0, multiplier=0, streak=0 WHERE account=?", (ACCOUNT,))
print("\nbonus rows updated:", cur.rowcount)
cur.execute("UPDATE profiles SET version=version+1 WHERE account=?", (ACCOUNT,))
print("profile version bumped:", cur.rowcount)
cur.execute("COMMIT")

# Verify.
cur.execute("SELECT activated_at,multiplier,streak,auto_activate FROM bonus WHERE account=?", (ACCOUNT,))
print("AFTER: activated_at=%d, multiplier=%d, streak=%d, auto_activate=%d" % cur.fetchone())

con.close()
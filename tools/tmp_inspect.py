import sqlite3, hashlib

def account_from_token(token: str) -> int:
    digest = hashlib.sha256(token.encode()).hexdigest()
    value = 0
    for i in range(16):
        d = digest[i]
        value = (value << 4) | (int(d, 16))
    return value if value != 0 else 1

db = sqlite3.connect(r'D:\florrio-world\data\local\guests.sqlite')
db.row_factory = sqlite3.Row
cur = db.cursor()

cur.execute("SELECT token, created_at FROM guests ORDER BY created_at")
guests = cur.fetchall()
cur.execute("SELECT account, experience, name FROM profiles")
prof = {r['account']: (r['experience'], r['name']) for r in cur.fetchall()}

print('=== token -> AccountId ===')
for g in guests:
    tok = g['token']
    acct = account_from_token(tok)
    xp, name = prof.get(tok, (None, None))
    print(f"  {tok[:20]}... created={g['created_at']} AccountId={acct} xp={xp} name={name!r}")

print('\n=== online AccountIds to match ===')
for aid in [11390219268575389338, 6948284311274373149, 155592431318724993]:
    print(f'  {aid}')
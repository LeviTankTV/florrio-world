import sqlite3, sys

DB = r'D:\florrio-world\data\local\guests.sqlite'
RUMERU = 'd23a4f12041961e396f48f4377fc65c7ac8a02551e7b75aba7c3c06ec1230e56'
PHONE  = '555e131ce6415f8a3328ccbd92d59858a96e5d9052bdf9a564b7f956f6fb9c11'
NAME = 'rumeru'

# Player-state tables (NOT the operation/idempotency ledgers, NOT guests/profiles).
STATE_TABLES = [
    'inventory', 'talents', 'equipment', 'saved_loadouts',
    'saved_loadout_equipment', 'player_settings', 'achievements', 'adv_stats',
    'mob_defeats', 'world_progress', 'visited_maps',
]

DRY = '--dry' in sys.argv

db = sqlite3.connect(DB, timeout=15)
db.execute('PRAGMA busy_timeout=10000')
db.execute('PRAGMA foreign_keys=OFF')
cur = db.cursor()

def cols(t):
    cur.execute(f'PRAGMA table_info({t})')
    return [r[1] for r in cur.fetchall()]

# Pre-state
cur.execute('SELECT experience, name FROM profiles WHERE account=?', (PHONE,))
ph = cur.fetchone()
cur.execute('SELECT experience, name FROM profiles WHERE account=?', (RUMERU,))
ru = cur.fetchone()
print(f'PHONE before: xp={ph[0]} name={ph[1]!r}')
print(f'RUMERU before: xp={ru[0]} name={ru[1]!r}')

if DRY:
    print('DRY RUN — no changes.')
    # show what would be copied
    for t in STATE_TABLES:
        cur.execute(f'SELECT COUNT(*) FROM {t} WHERE account=?', (RUMERU,))
        print(f'  {t}: rumeru rows={cur.fetchone()[0]}')
    sys.exit(0)

try:
    cur.execute('BEGIN')
    # 1) copy player-state rumeru -> phone, then remove rumeru's copies (no duplication)
    for t in STATE_TABLES:
        c = cols(t)
        if 'account' not in c:
            continue
        other = ', '.join(x for x in c if x != 'account')
        cur.execute(f'DELETE FROM {t} WHERE account=?', (PHONE,))
        cur.execute(f'INSERT INTO {t} (account, {other}) SELECT ?, {other} FROM {t} WHERE account=?',
                    (PHONE, RUMERU))
        copied = cur.rowcount
        cur.execute(f'DELETE FROM {t} WHERE account=?', (RUMERU,))
        print(f'  {t}: copied={copied}')
    # 2) profiles: capture rumeru xp/starter, drop rumeru profile (frees the unique name),
    #    then make the phone profile the one and only rumeru.
    cur.execute('SELECT experience, starter_granted FROM profiles WHERE account=?', (RUMERU,))
    row = cur.fetchone()
    xp, starter = (row[0], row[1]) if row else (0, 1)
    cur.execute('DELETE FROM profiles WHERE account=?', (RUMERU,))
    cur.execute('UPDATE profiles SET name=?, experience=?, starter_granted=1, version=version+1 WHERE account=?',
                (NAME, xp, PHONE))
    print(f'  profiles: phone set to name={NAME!r} xp={xp}')
    # 3) remove the old rumeru guest token entirely
    cur.execute('DELETE FROM guests WHERE token=?', (RUMERU,))
    print('  guests: removed old rumeru token')
    cur.execute('COMMIT')
except Exception as e:
    cur.execute('ROLLBACK')
    print(f'ROLLBACK: {e}')
    sys.exit(1)

# Verify
cur.execute('SELECT experience, name FROM profiles WHERE account=?', (PHONE,))
ph = cur.fetchone()
cur.execute("SELECT COUNT(*) FROM profiles WHERE name='rumeru'")
n_rumeru = cur.fetchone()[0]
cur.execute('SELECT COUNT(*) FROM inventory WHERE account=?', (PHONE,))
inv = cur.fetchone()[0]
cur.execute('SELECT COUNT(*) FROM talents WHERE account=?', (PHONE,))
tal = cur.fetchone()[0]
cur.execute('SELECT COUNT(*) FROM guests WHERE token=?', (RUMERU,))
old = cur.fetchone()[0]
print(f'\nVERIFY: PHONE now xp={ph[0]} name={ph[1]!r} | accounts_named_rumeru={n_rumeru} | phone_inv={inv} phone_talents={tal} | old_rumeru_token_exists={old}')
db.close()
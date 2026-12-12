import sqlite3
cur_db = sqlite3.connect(r'D:\florrio-world\data\local\guests.sqlite')
bak_db = sqlite3.connect(r'D:\florrio-world\data\local\guests.sqlite.pre-rumeru-merge.bak')
PHONE = '555e131ce6415f8a3328ccbd92d59858a96e5d9052bdf9a564b7f956f6fb9c11'
RUMERU = 'd23a4f12041961e396f48f4377fc65c7ac8a02551e7b75aba7c3c06ec1230e56'

def eq(db, acct):
    cur = db.cursor()
    cur.execute('SELECT slot, type, rarity FROM equipment WHERE account=? ORDER BY slot', (acct,))
    return cur.fetchall()

bak_eq = eq(bak_db, RUMERU)
cur_eq = eq(cur_db, PHONE)
print(f'backup rumeru equipment: {len(bak_eq)} rows')
print(f'current phone equipment: {len(cur_eq)} rows')
print('backup rumeru:', bak_eq)
print('current phone:', cur_eq)
# diff
bs = set(bak_eq); cs = set(cur_eq)
print('in backup not in phone:', bs - cs)
print('in phone not in backup:', cs - bs)
cur_db.close(); bak_db.close()
import sqlite3
db = sqlite3.connect(r'D:\florrio-world\data\local\guests.sqlite')
cur = db.cursor()
PHONE = '555e131ce6415f8a3328ccbd92d59858a96e5d9052bdf9a564b7f956f6fb9c11'
RUMERU_OLD = 'd23a4f12041961e396f48f4377fc65c7ac8a02551e7b75aba7c3c06ec1230e56'

cur.execute('SELECT token FROM guests WHERE token=?', (PHONE,))
print('phone guest row exists:', cur.fetchone() is not None)
cur.execute('SELECT token FROM guests WHERE token=?', (RUMERU_OLD,))
print('old rumeru token exists:', cur.fetchone() is not None)
cur.execute('SELECT name, experience, starter_granted, version FROM profiles WHERE account=?', (PHONE,))
print('phone profile (name, xp, starter, version):', cur.fetchone())
cur.execute("SELECT COUNT(*) FROM profiles WHERE name='rumeru'")
print('accounts named rumeru:', cur.fetchone()[0])
for t in ['inventory', 'talents', 'equipment', 'mob_defeats', 'world_progress', 'visited_maps', 'achievements']:
    cur.execute(f'SELECT COUNT(*) FROM {t} WHERE account=?', (PHONE,))
    print(f'  phone {t}: {cur.fetchone()[0]}')
db.close()
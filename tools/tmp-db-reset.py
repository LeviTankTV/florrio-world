import shutil
import sqlite3
import os
import time

DB = r'data/local/guests.sqlite'
ACCT = '770e5bbace8ab9fadb04fb2eab538d389706ecc77ac2e3cfbf88cc26af80fbe3'  # LeviTank_TV

# 1) Backup the db files (servers are stopped, files are stable).
stamp = time.strftime('%Y%m%d-%H%M%S')
os.makedirs('backups', exist_ok=True)
for suffix in ['', '-wal', '-shm']:
    src = DB + suffix
    if os.path.exists(src):
        shutil.copy2(src, f'backups/guests.sqlite{suffix}.{stamp}.bak')
print('backup done ->', stamp)

# 2) Reset the softlocked account back to Garden.
con = sqlite3.connect(DB)
cur = con.cursor()
before = cur.execute('SELECT map_id, checkpoint_map, checkpoint_id FROM world_progress WHERE account=?', (ACCT,)).fetchone()
print('before:', before)
cur.execute("UPDATE world_progress SET map_id='garden' WHERE account=?", (ACCT,))
cur.execute("DELETE FROM visited_maps WHERE account=? AND map_id='ant_hole4'", (ACCT,))
con.commit()
after = cur.execute('SELECT map_id, checkpoint_map, checkpoint_id FROM world_progress WHERE account=?', (ACCT,)).fetchone()
visited = [r[0] for r in cur.execute('SELECT map_id FROM visited_maps WHERE account=?', (ACCT,))]
print('after world_progress:', after)
print('after visited_maps:', visited)
con.close()
print('OK')
import sqlite3

con = sqlite3.connect(r'data/local/guests.sqlite')
cur = con.cursor()
print('=== profiles ===')
for row in cur.execute('SELECT account, name, experience FROM profiles'):
    print(' ', row)
print('=== world_progress ===')
for row in cur.execute('SELECT account, map_id, checkpoint_map, checkpoint_id, eligible FROM world_progress'):
    print(' ', row)
print('=== visited_maps ===')
for row in cur.execute('SELECT account, map_id FROM visited_maps'):
    print(' ', row)
con.close()
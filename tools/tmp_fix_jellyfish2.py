import io

path = r'D:\florrio-world\server\world\combat.cpp'
with io.open(path, 'r', encoding='utf-8', newline='') as f:
    content = f.read()
nl = '\r\n' if '\r\n' in content else '\n'
lines = content.split(nl)
out = []
changes = 0
comment_changes = 0
for line in lines:
    s = line.strip()
    indent = line[:len(line) - len(line.lstrip())]
    if s == '// may only strike flower bodies. The previous is_friendly_target_body':
        out.append(indent + '// must skip flower petals. The previous is_friendly_target_body')
        comment_changes += 1
        continue
    if s == '// branch also caught orbiting petals and owner-valid summons, so':
        out.append(indent + '// branch let Jellyfish arcs land on orbiting petals first (they ring')
        comment_changes += 1
        continue
    if s == '// Jellyfish arcs landed on the player petals first.':
        out.append(indent + '// the flower inside the mob stand-off), so Rubber looked useless.')
        comment_changes += 1
        continue
    if s == ': target->kind == EntityKind::player;':
        out.append(indent + ': is_wild_lightning_target(*target);')
        changes += 1
        continue
    if s == ': target->kind == EntityKind::player)) {':
        out.append(indent + ': is_wild_lightning_target(*target))) {')
        changes += 1
        continue
    out.append(line)

assert changes == 2, f'expected 2 code changes, got {changes}'
assert comment_changes == 3, f'expected 3 comment changes, got {comment_changes}'
with io.open(path, 'w', encoding='utf-8', newline='') as f:
    f.write(nl.join(out))
print('OK code changes =', changes, '| comment changes =', comment_changes)
import io

path = r'D:\florrio-world\server\world\combat.cpp'
with io.open(path, 'r', encoding='utf-8', newline='') as f:
    content = f.read()
newline = '\r\n' if '\r\n' in content else '\n'
lines = content.split(newline)
out = []
i = 0
n = len(lines)
edits = 0
while i < n:
    line = lines[i]
    stripped = line.strip()
    indent = line[:len(line) - len(line.lstrip())]
    # Edit 1: wild-mob lightning target branch (the Jellyfish/Firefly bug).
    if stripped == 'const bool candidate = owner.valid()':
        out.append(indent + '// Wild-mob lightning (invalid owner: Jellyfish chain, Firefly contact)')
        out.append(indent + '// may only strike flower bodies. The previous is_friendly_target_body')
        out.append(indent + '// branch also caught orbiting petals and owner-valid summons, so')
        out.append(indent + '// Jellyfish arcs landed on the player petals first.')
        out.append(line)
        i += 1
        qline = lines[i]
        out.append(qline)
        q_indent = qline[:len(qline) - len(qline.lstrip())]
        i += 1
        assert lines[i].strip().startswith(': (is_friendly_target_body'), lines[i]
        assert lines[i + 1].strip() == '(missile && target->owner.valid()));', lines[i + 1]
        out.append(q_indent + ': target->kind == EntityKind::player;')
        i += 2
        edits += 1
        continue
    # Edit 2: first_target override must stay player-only for wild mobs too.
    if stripped == '(owner.valid() ? is_hostile_mob_body(*target) : is_friendly_target_body(*target))) {':
        out.append(indent + '(owner.valid() ? is_hostile_mob_body(*target)')
        out.append(indent + '                         : target->kind == EntityKind::player)) {')
        i += 1
        edits += 1
        continue
    out.append(line)
    i += 1

assert edits == 2, f'expected 2 edits, got {edits}'
with io.open(path, 'w', encoding='utf-8', newline='') as f:
    f.write(newline.join(out))
print('OK, edits =', edits, '| newline =', repr(newline))
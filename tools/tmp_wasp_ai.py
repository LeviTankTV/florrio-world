import io

path = 'server/world/mob_ai.cpp'
with io.open(path, encoding='utf-8') as f:
    content = f.read()
nl = '\r\n' if '\r\n' in content else '\n'
lines = content.split(nl)

def indent_of(line):
    return line[:len(line) - len(line.lstrip())]

edits = 0
inserted = 0

# Pass 1: single-line replacements (match on stripped content).
repl = [
    # E1: stand-off radius includes mob+target radii (was hornet-only).
    ('if (mob.mob == Mob::hornet && value.mechanic("missileRangeIncludesRadii", 0) != 0) {',
     'if ((mob.mob == Mob::hornet || mob.mob == Mob::wasp) && value.mechanic("missileRangeIncludesRadii", 0) != 0) {'),
    # E2: windup gate (was hornet-only).
    ('const bool winding_up = mob.mob == Mob::hornet && brain.shot_release_at > 0;',
     'const bool winding_up = (mob.mob == Mob::hornet || mob.mob == Mob::wasp) && brain.shot_release_at > 0;'),
    # E3: windup duration (was hornet-only). The statement spans two lines; the
    # second line holds the ternary condition.
    ('mob.mob == Mob::hornet ? value.mechanic("missileWindupSeconds", 0.3) : 0;',
     '(mob.mob == Mob::hornet || mob.mob == Mob::wasp) ? value.mechanic("missileWindupSeconds", 0.3) : 0;'),
    # E4: windup trigger (was hornet-only).
    ('if (mob.mob == Mob::hornet && !winding_up && windup > 0) {',
     'if ((mob.mob == Mob::hornet || mob.mob == Mob::wasp) && !winding_up && windup > 0) {'),
    # E7: recoil facing tracking (was hornet-only).
    ('} else if (mob.mob == Mob::hornet && target_body) {',
     '} else if ((mob.mob == Mob::hornet || mob.mob == Mob::wasp) && target_body) {'),
]

out = []
i = 0
n = len(lines)
while i < n:
    line = lines[i]
    s = line.strip()
    done = False
    for old, new in repl:
        if s == old:
            ind = indent_of(line)
            # Support multi-line replacements (E3 wraps).
            new_lines = new.split('\n')
            out.append(ind + new_lines[0])
            for extra in new_lines[1:]:
                out.append(extra)
            edits += 1
            done = True
            break
    if done:
        i += 1
        continue

    # E5: recoil integration branch — disambiguate by the next-line Garden-3 comment.
    if s == 'if (mob.mob == Mob::hornet) {' and i + 1 < n and \
       lines[i + 1].strip().startswith("// Garden-3's attachment-clear"):
        out.append(indent_of(line) + 'if (mob.mob == Mob::hornet || mob.mob == Mob::wasp) {')
        edits += 1
        i += 1
        continue

    # E8: windup brake + rear-facing — disambiguate by next line.
    if s == 'if (mob.mob == Mob::hornet &&' and i + 1 < n and \
       lines[i + 1].strip().startswith('(brain.shot_release_at > 0 || elapsed_ + 1e-9 < brain.shot_recovery_until))'):
        out.append(indent_of(line) + 'if ((mob.mob == Mob::hornet || mob.mob == Mob::wasp) &&')
        edits += 1
        i += 1
        continue

    # E6: insert missileIntervalScale right after the missileIntervalRarity lookup.
    # The lookup spans two lines; the new statement aligns with its first line
    # (`interval = value.mechanic(`), which is the previous emitted line.
    if 'client_rarity(mob.rarity)), interval);' in s:
        ind = indent_of(out[-1]) if out and 'interval = value.mechanic(' in out[-1] else indent_of(line)
        out.append(line)
        out.append(ind + 'interval *= value.mechanic("missileIntervalScale", 1.0);')
        inserted += 1
        i += 1
        continue

    out.append(line)
    i += 1

assert edits == 7, f'expected 7 replacements, got {edits}'
assert inserted == 1, f'expected 1 insertion, got {inserted}'

with io.open(path, 'w', encoding='utf-8', newline='') as f:
    f.write(nl.join(out))
print(f'OK: {edits} replacements + {inserted} insertion | newline={nl!r}')
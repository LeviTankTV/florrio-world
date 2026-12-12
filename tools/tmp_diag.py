import io
c = io.open('server/world/mob_ai.cpp', encoding='utf-8').read()
pats = [
    'if (mob.mob == Mob::hornet && value.mechanic("missileRangeIncludesRadii", 0) != 0) {',
    'const bool winding_up = mob.mob == Mob::hornet && brain.shot_release_at > 0;',
    'const double windup = mob.mob == Mob::hornet ? value.mechanic("missileWindupSeconds", 0.3) : 0;',
    'if (mob.mob == Mob::hornet && !winding_up && windup > 0) {',
    'if (mob.mob == Mob::hornet) {',
    "} else if (mob.mob == Mob::hornet && target_body) {",
    'if (mob.mob == Mob::hornet &&',
]
for p in pats:
    print(c.count(p), repr(p[:60]))
# Also show the Garden-3 recoil context and the windup-brake context.
lines = c.split('\n')
for idx, ln in enumerate(lines):
    if "Garden-3's attachment-clear" in ln:
        print('--- Garden-3 recoil context ---')
        for k in range(idx - 2, idx + 2):
            print(repr(lines[k]))
    if ln.strip().startswith('if (mob.mob == Mob::hornet &&') and 'shot_release_at > 0 ||' in lines[k + 1] if k + 1 < len(lines) else False:
        pass
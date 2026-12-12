import re

data = open(r'D:\florrio-world\reference\52618cae\client.wasm', 'rb').read()
seg_first = data.find(b'UI/Language/Name=English (US)')
seg_mem = 558256
def memaddr(key: bytes) -> int:
    return seg_mem + (data.find(key) - seg_first)

keys = [b'UI/Settings/AutoSaveLoadout', b'UI/Settings/AutoSaveLoadout/Help',
        b'UI/Settings/KeyboardMovement', b'UI/Settings/ShowDamageNumbers',
        b'UI/Settings/ScreenShake', b'UI/Settings/LiveIcons',
        b'UI/Settings/TouchControls', b'UI/Settings/MovementHelper',
        b'UI/Settings/AutoSearchPetals', b'UI/Settings/FixedJoystick',
        b'UI/Settings/InvertAttack', b'UI/Settings/InvertDefend',
        b'UI/Settings/ChatWhispers', b'UI/Settings/AutoJoinSquads',
        b'UI/Settings/ReceiveSquadInvites', b'UI/Settings/HideOtherPetals',
        b'UI/Settings/EquipDrops', b'UI/Settings/Fullscreen', b'UI/Settings/Quality']
print('memory addresses of i18n keys:')
for k in keys:
    print(f'  {k.decode():45s} -> {memaddr(k)}')

src = open(r'D:\florrio-world\reference\52618cae\analysis\client.wat', encoding='utf-8', errors='replace').read().splitlines()
# code section ends before data section; data starts around line 2381000. Only scan code.
CODE_END = 2380000

target = memaddr(b'UI/Settings/AutoSaveLoadout')
# Build a set of all i18n key addresses to detect which one a code ref points to
keyset = {memaddr(k): k.decode() for k in keys}
print(f'\nscanning code lines 1..{CODE_END} for i32.const refs to any settings i18n key ...')
count = 0
for i in range(CODE_END):
    l = src[i]
    if 'i32.const' not in l:
        continue
    m = re.search(r'i32\.const (\d+)', l)
    if not m:
        continue
    val = int(m.group(1))
    if val in keyset:
        count += 1
        print(f'  line {i+1} -> {val} = {keyset[val]}')
print(f'total refs to settings i18n keys in code: {count}')
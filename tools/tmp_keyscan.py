import re, subprocess, os

root = r'D:\florrio-world\reference\52618cae'
# 1) find string offsets of settings keys inside the wasm binary's data segments
# We need wat's data section. Search client.wat for the key text with data offset info.
wat_path = root = os.path.join if False else r'D:\florrio-world\reference\52618cae\analysis\client.wat'
keys = ['UI/Settings/ShowDamageNumbers','UI/Settings/ScreenShake','UI/Settings/LiveIcons',
        'UI/Settings/TouchControls','UI/Settings/KeyboardMovement','UI/Settings/MovementHelper',
        'UI/Settings/AutoSearchPetals','UI/Settings/FixedJoystick','UI/Settings/InvertAttack',
        'UI/Settings/InvertDefend','UI/Settings/AutoSaveLoadout','UI/Settings/ChatWhispers',
        'UI/Settings/AutoJoinSquads','UI/Settings/ReceiveSquadInvites','UI/Settings/HideOtherPetals',
        'UI/Settings/EquipDrops','UI/Settings/Fullscreen','UI/Settings/Quality','UI/Settings/Language',
        'UI/Settings/Realms']
src = open(wat_path, encoding='utf-8', errors='replace').read().splitlines()
# find lines containing the keys (they may appear as escaped bytes in data segments)
found = {}
for k in keys:
    esc = ''.join(f'\\{b:02X}' if b > 126 else chr(b) for b in k.encode())
    for i, l in enumerate(src):
        if k in l or esc in l:
            found.setdefault(k, []).append(i+1)
print('key string locations in wat:')
for k, v in found.items():
    print(' ', k, '->', v[:5])
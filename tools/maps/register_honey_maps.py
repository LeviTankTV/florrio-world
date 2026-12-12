"""Register honey_garden in data/maps/index.json + add the garden-side portal to
data/maps/world/garden.compiled.json. Idempotent-ish: refuses if already present."""
import hashlib
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
idx_path = ROOT / 'data/maps/index.json'
garden_path = ROOT / 'data/maps/world/garden.compiled.json'
honey_path = ROOT / 'data/maps/world/honey_garden.compiled.json'

idx = json.loads(idx_path.read_text(encoding='utf-8'))
garden = json.loads(garden_path.read_text(encoding='utf-8'))
honey = json.loads(honey_path.read_text(encoding='utf-8'))

if any(m['mapId'] == 'honey_garden' for m in idx['maps']):
    print('already registered')
else:
    honey_bytes = honey_path.read_bytes()
    sha = hashlib.sha256(honey_bytes).hexdigest()
    template = next(m for m in idx['maps'] if m['mapId'] == 'garden')
    entry = {
        'bytes': len(honey_bytes),
        'compiled': 'world/honey_garden.compiled.json',
        'counts': honey['stats'],
        'sha256': sha,
        'mapId': 'honey_garden',
        'source': None,
        'sourceSha256': sha,
        'status': {'present': True, 'routeConfigured': False, 'clientNamePresent': False,
                   'liveObserved': False, 'implemented': True},
        'enabled': True,
        'routeGroup': None,
        'dependencies': honey.get('dependencies', {}),
        'unknowns': [],
    }
    idx['maps'].append(entry)
    if 'honey_garden' not in idx['enabledMaps']:
        idx['enabledMaps'].append('honey_garden')
    idx['enabledMaps'].sort()

    # static warp edges both ways
    def edge(src, src_name, tgt, tgt_name, src_id, tgt_id):
        return {'sourceMap': src, 'sourceId': src_id, 'sourceObjectId': src_id,
                'sourceName': src_name, 'targetMap': tgt, 'targetName': tgt_name,
                'targetId': tgt_id, 'enabled': True}
    honey_warp = next(w for w in honey['warps'] if w['name'] == 'to_garden')
    garden_dest_id = 901
    idx['staticWarps'].append(edge('honey_garden', 'to_garden', 'garden', 'from_honey_garden',
                                   honey_warp['objectId'], garden_dest_id))
    idx['staticWarps'].append(edge('garden', 'to_honey_garden', 'honey_garden', 'from_garden',
                                   900, next(w for w in honey['warps'] if w['name'] == 'from_garden')['objectId']))

# garden-side portal objects
if not any(w.get('name') == 'to_honey_garden' for w in garden['warps']):
    PX, PY = 20736, 3000
    garden['warps'].append({
        'bounds': {'maxX': PX, 'maxY': PY, 'minX': PX, 'minY': PY},
        'center': [float(PX), float(PY)], 'height': 0, 'id': 'garden/4/900', 'kind': 'warp',
        'layerId': 4, 'map': 'honey_garden', 'name': 'to_honey_garden', 'objectId': 900,
        'points': [[PX, PY]],
        'properties': [{'name': 'map', 'type': 'string', 'value': 'honey_garden'},
                       {'name': 'warp_point', 'type': 'string', 'value': 'from_honey_garden'}],
        'raw': {'height': 0, 'id': 900, 'name': 'to_honey_garden', 'objectType': 'warp',
                'point': True, 'properties': [], 'rotation': 0, 'type': 'warp',
                'visible': True, 'width': 0, 'x': PX, 'y': PY},
    })
    garden['warps'].append({
        'bounds': {'maxX': PX, 'maxY': PY + 64, 'minX': PX, 'minY': PY + 64},
        'center': [float(PX), float(PY + 64)], 'height': 0, 'id': 'garden/4/901',
        'kind': 'warp_destination', 'layerId': 4, 'map': None, 'name': 'from_honey_garden',
        'objectId': 901, 'points': [[PX, PY + 64]], 'properties': [],
        'raw': {'height': 0, 'id': 901, 'name': 'from_honey_garden',
                'objectType': 'warp_destination', 'point': True, 'properties': [],
                'rotation': 0, 'type': 'warp_destination', 'visible': True, 'width': 0,
                'x': PX, 'y': PY + 64},
    })

idx_path.write_text(json.dumps(idx, indent=1), encoding='utf-8')
garden_path.write_text(json.dumps(garden, indent=1), encoding='utf-8')
print('registered honey_garden; garden warps:', len(garden['warps']),
      '; index maps:', len(idx['maps']), '; enabled:', len(idx['enabledMaps']))
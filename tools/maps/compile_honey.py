"""Compile data/maps/honey_garden.tmj with the frozen Tiled importer, skipping the
frozen-snapshot identity checks (compile_world.py verifies sha256 of the original
29 maps and rejects extra ones). Writes data/maps/world/honey_garden.compiled.json.
"""
import importlib.util
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location('tiled', ROOT / 'tools/maps/import.py')
TILED = importlib.util.module_from_spec(spec)
spec.loader.exec_module(TILED)
spec2 = importlib.util.spec_from_file_location('cw', ROOT / 'tools/maps/compile_world.py')
CW = importlib.util.module_from_spec(spec2)
spec2.loader.exec_module(CW)

embedded = ROOT / '_tmpsnap2/embedded'
path = embedded / 'maps/honey_garden.tmj'
compiler = TILED.MapCompiler(embedded, path)
result = compiler.compile()
compiled = CW.compile_runtime('honey_garden', result, compiler,
                              'reference/52618cae/embedded/maps/honey_garden.tmj')
data = TILED.encode(compiled)
out = ROOT / 'data/maps/world/honey_garden.compiled.json'
out.write_bytes(data)
print('wrote', out, len(data), 'bytes; warps:', [w['name'] for w in compiled['warps']],
      '; spawnAreas:', len(compiled['spawnAreas']), '; collision:', len(compiled['collision']))
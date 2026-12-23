#!/usr/bin/env python3
"""Lists interface text that has no Traditional Chinese yet. Exit code 1 when any is missing."""
import glob, json, re, sys
from pathlib import Path

root = Path(__file__).resolve().parents[2]

def flat(value, out):
    for key, item in value.items():
        if isinstance(item, dict):
            flat(item, out)
        else:
            out[key] = item
    return out

known = {}
for name in ('zh-Hant.json', 'zh-TW.json', 'lab-zh-Hant.json'):
    for path in root.glob(f'translations/**/{name}'):
        flat(json.loads(path.read_text()), known)
    for path in root.glob(f'src/**/{name}'):
        flat(json.loads(path.read_text()), known)

missing = {}
for pattern in ('src/**/*.ts*', 'extras/**/*.ts*'):
    for file in glob.glob(str(root / pattern), recursive=True):
        if '/src/plugins/' in file or not Path(file).is_file():
            continue
        text = Path(file).read_text()
        for match in re.finditer(r"\bt\(\s*('(?:[^'\\\n]|\\.)*'|\"(?:[^\"\\\n]|\\.)*\")", text):
            key = json.loads('"' + re.sub(r"\\'", "'", match[1][1:-1]).replace('\\"', '"').replace('"', '\\"') + '"')
            if key not in known:
                missing.setdefault(key, Path(file).name)
for key, file in sorted(missing.items()):
    print(f'{file}: {key!r}')
print(f'{len(missing)} missing, {len(known)} translated')
sys.exit(1 if missing else 0)

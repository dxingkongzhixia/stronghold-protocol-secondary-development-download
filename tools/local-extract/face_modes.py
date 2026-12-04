"""Generate public/js/render/faceModes.js from the local client's charpack ability face fields.

Row = [animKey, mode, upAnimKey, downAnimKey, escapeTime, kind]:
  animKey   the animation the ability plays ('' = the operator's default rows)
  mode      '+'-joined official flags: Target | Default | Front | FirstCastTarget | ForceToDirection | CheckDownAttack
            (no flag at all = 'none': the clip plays in the facing the model has)
  up / down the direction-specific clips the flags name (not played: render/facing.js)
  escapeTime the official row time (not read: the facing is held until the next attack starts)
  kind      attack | skill | other | unspecified — the prefab's `Modes/<Default|S*|…>` root the ability hangs under

Operators whose rows are all `Target` are left out: `Target` is the default of every clip and every operator without a
row (render/facing.js faceModeFor).

Needs UnityPy + lz4 (tools/local-extract/requirements.txt). Read-only over the client.

  python tools/local-extract/face_modes.py
  python tools/local-extract/face_modes.py --client "D:/.../StreamingAssets/AB/Windows" --out public/js/render/faceModes.js
"""
import argparse
import json
import re
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
DEFAULT_CLIENT = Path(r'D:\明日方舟\Arknights bilibili\games\Arknights\Arknights_Data\StreamingAssets\AB\Windows')
ORDER = ['Target', 'Default', 'Front', 'FirstCastTarget', 'ForceToDirection', 'CheckDownAttack']
FLAGS = {
    'Target': '_faceToTarget',
    'Default': '_faceToDefault',
    'Front': '_faceToFront',
    'FirstCastTarget': '_faceToFirstCastTarget',
    'ForceToDirection': '_forceFaceToDirection',
    'CheckDownAttack': '_checkFaceToFirstCastTargetDownAttack',
}


def kind_of(chain):
    """The `Modes/<mode>` root an ability hangs under: Default = the normal attack, S1/S2/S3 = a skill."""
    for i, name in enumerate(chain):
        if name == 'Modes' and i + 1 < len(chain):
            mode = chain[i + 1]
            if mode == 'Default':
                return 'attack'
            if mode and mode[0] == 'S' and mode[1:2].isdigit():
                return 'skill'
            return 'other'
    return 'unspecified'


def read_bundle(path):
    import aklz4  # noqa: F401  (registers the LZ4AK decoder)
    import UnityPy
    env = UnityPy.load(str(path))
    go_name, tr_go, tr_father = {}, {}, {}
    for obj in env.objects:
        if obj.type.name == 'GameObject':
            go_name[obj.path_id] = obj.read().m_Name
        elif obj.type.name in ('Transform', 'RectTransform'):
            t = obj.read_typetree()
            tr_go[obj.path_id] = (t.get('m_GameObject') or {}).get('m_PathID')
            tr_father[obj.path_id] = (t.get('m_Father') or {}).get('m_PathID')
    chain_of = {}
    for tid, gid in tr_go.items():
        chain, cur, guard = [], tid, 0
        while cur and guard < 16:
            g = tr_go.get(cur)
            if g is not None:
                chain.append(go_name.get(g, ''))
            cur = tr_father.get(cur)
            guard += 1
        if gid is not None:
            chain_of[gid] = list(reversed(chain))
    rows = []
    for obj in env.objects:
        if obj.type.name != 'MonoBehaviour':
            continue
        try:
            t = obj.read_typetree()
        except Exception:
            continue
        if '_faceToTarget' not in t or t.get('_escapeTime') is None or t.get('_animKey') is None:
            continue
        flags = [k for k in ORDER if t.get(FLAGS[k])]
        gid = (t.get('m_GameObject') or {}).get('m_PathID')
        rows.append([
            str(t.get('_animKey') or ''),
            '+'.join(flags) if flags else 'none',
            str(t.get('_upAnimKey') or ''),
            str(t.get('_downAnimKey') or ''),
            round(float(t.get('_escapeTime') or 0), 4),
            kind_of(chain_of.get(gid, [])),
        ])
    return rows


def main(argv=None):
    ap = argparse.ArgumentParser(description='Generate render/faceModes.js from the local client.')
    ap.add_argument('--client', default=str(DEFAULT_CLIENT), help='…/StreamingAssets/AB/Windows')
    ap.add_argument('--out', default=str(ROOT / 'public/js/render/faceModes.js'))
    ap.add_argument('--all', action='store_true', help='keep all-Target operators too (the renderer never needs them)')
    args = ap.parse_args(argv)
    sys.path.insert(0, str(HERE))

    packs = sorted((Path(args.client) / 'charpack').glob('char_*.ab'))
    if not packs:
        raise SystemExit(f'no character bundles under {args.client}')
    table, probed = {}, 0
    for path in packs:
        rows = read_bundle(path)
        probed += 1
        if not rows or (not args.all and all(r[1] == 'Target' for r in rows)):
            continue
        # 2.8's hot update names bundles `char_x.<6 hex>.ab`; the table key is the plain character id
        char_id = re.sub(r'\.[0-9a-f]{6}$', '', path.stem)
        table[char_id] = rows
        if probed % 50 == 0:
            print(f'  {probed}/{len(packs)} bundles, {len(table)} operators', flush=True)

    header = [
        '// Generated from tools/local-extract/face_modes.py (the official client\'s charpack ability face fields:',
        '// _faceToTarget / _faceToDefault / _faceToFront / _faceToFirstCastTarget / _forceFaceToDirection /',
        '// _checkFaceToFirstCastTargetDownAttack, with _animKey / _upAnimKey / _downAnimKey / _escapeTime).',
        '// Do not hand-edit: regenerate from the AB extraction. Operators whose rows are all `Target` are left out —',
        '// that is the default of every clip and of every operator without a row (render/facing.js faceModeFor).',
        '//',
        '// One operator per line: "charId": [[animKey, mode, up, down, escapeTime, kind], ...]',
        '//   mode: \'+\'-joined Target | Default | Front | FirstCastTarget | ForceToDirection | CheckDownAttack, or \'none\'.',
        '//   kind: attack | skill | other | unspecified — the prefab\'s `Modes/<Default|S*|…>` root the ability hangs under.',
    ]
    body = ',\n'.join(
        f'  {json.dumps(k, ensure_ascii=False)}: {json.dumps(v, ensure_ascii=False, separators=(",", ":"))}'
        for k, v in sorted(table.items()))
    text = '\n'.join(header) + '\nexport const FACE_MODES = {\n' + body + '\n};\n'
    out = Path(args.out)
    out.write_text(text, encoding='utf-8', newline='\n')
    print(f'wrote {out} ({len(table)} operators, {sum(len(v) for v in table.values())} rows)')


if __name__ == '__main__':
    main()

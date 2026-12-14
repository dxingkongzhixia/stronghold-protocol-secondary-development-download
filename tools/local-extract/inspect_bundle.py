#!/usr/bin/env python3
"""Inspect a locally installed Arknights client's AssetBundle layout (reverse-engineering helper).

Three read-only queries, no extraction:
  --find REGEX          Search the packaged and hot-update `hot_update_list.json` indexes for logical bundle
                        names (e.g. `--find autochess`, `--find 'prefabs/.*/tiles'`).
  --bundle REL          Load one logical bundle through the client's active hot-update overlay and list its objects
                        (type / name / path id / container), optionally filtered by `--type` and `--name`.
  --dump                With --bundle, include each matching object's typetree fields (e.g. a tile prefab's
                        `_tileKey` / `_effect`, or a material's textures and floats). Use --type / --name to narrow.

Everything is read-only and host-side. `--find` needs only the Python standard library; `--bundle` imports
`UnityPy` and registers `aklz4` (the client's LZ4AK decoder) lazily. `--game` accepts the install folder, an
`Arknights_Data` folder or the `StreamingAssets/AB/Windows` root itself; when omitted the usual install locations
are probed (the toolkit passes `--game {client.ab}` automatically).

Usage:
  python tools/local-extract/inspect_bundle.py --game <AB root> --find autochess --json
  python tools/local-extract/inspect_bundle.py --game <AB root> --bundle battle/prefabs/[uc]tiles.ab
  python tools/local-extract/inspect_bundle.py --game <AB root> --bundle battle/prefabs/[uc]tiles.ab --type MonoBehaviour --dump
  node tools/toolkit.mjs run inspect-bundle -- --find autochess
"""
import argparse
import json
import os
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import bundles  # noqa: E402

CANDIDATES = [
    Path.home() / 'Library/Application Support/CrossOver/Bottles/Arknights/drive_c/Program Files/Hypergryph Launcher/games/Arknights/Arknights_Data/StreamingAssets/AB/Windows',
    Path.home() / 'Library/Containers/com.hypergryph.arknights/Data/Documents/Bundles',
    Path('C:/Program Files/Hypergryph Launcher/games/Arknights/Arknights_Data/StreamingAssets/AB/Windows'),
    Path('C:/Program Files (x86)/Hypergryph Launcher/games/Arknights/Arknights_Data/StreamingAssets/AB/Windows'),
]


def resolve_ab_root(raw=None):
    """Return the `Arknights_Data/StreamingAssets/AB/Windows` folder for an install / data / AB path, or None."""
    if raw:
        p = Path(os.path.abspath(os.path.expanduser(str(raw))))
        if not p.exists():
            return None
        # Already an AB root (Windows layout, test fixture or macOS bundles).
        if (p / 'hot_update_list.json').is_file() or (p / 'ui' / 'autochess').is_dir() or (p / 'arts' / 'maps' / 'map_autochess').is_dir():
            return p
        rels = [
            Path('Arknights_Data') / 'StreamingAssets' / 'AB' / 'Windows',
            Path('StreamingAssets') / 'AB' / 'Windows',
            Path('games') / 'Arknights' / 'Arknights_Data' / 'StreamingAssets' / 'AB' / 'Windows',
            Path('Arknights_Data/StreamingAssets/AB/Android'),
        ]
        for rel in rels:
            q = p / rel
            if q.is_dir():
                return q
        for parent in list(p.parents)[:5]:
            q = parent / 'Arknights_Data' / 'StreamingAssets' / 'AB' / 'Windows'
            if q.is_dir():
                return q
        return None
    for p in CANDIDATES:
        if p.is_dir():
            return p
    return None


def _read_items(path):
    try:
        doc = json.loads(Path(path).read_text(encoding='utf-8'))
    except (OSError, ValueError):
        return {}
    return bundles.resource_index(path)[1] if path and Path(path).is_file() else {}


def find_bundles(ab_root, pattern):
    """Search packaged + hot-update bundle indexes. Pure stdlib (no UnityPy)."""
    ab_root = Path(ab_root)
    packaged_path = ab_root / 'hot_update_list.json'
    hot = None
    if ab_root.parts[-3:] == ('StreamingAssets', 'AB', 'Windows'):
        hot = ab_root.parents[2] / 'PersistentData' / 'Bundles'
    hot_path = hot / 'hot_update_list.json' if hot else None
    try:
        packaged = _read_items(packaged_path)
    except Exception:
        packaged = {}
    try:
        current = _read_items(hot_path) if hot_path and hot_path.is_file() else {}
    except Exception:
        current = {}
    names = sorted(set(packaged) | set(current))
    rx = re.compile(pattern, re.I)
    matches = []
    for name in names:
        if not rx.search(name):
            continue
        src = []
        if name in current:
            src.append('hot')
        if name in packaged:
            src.append('packaged')
        in_base = bundles.find_bundle(ab_root, name) is not None
        in_hot = bool(hot and (hot / name).is_file())
        matches.append({'name': name, 'source': '+'.join(src) or 'unknown', 'hot': name in current,
                        'packaged': name in packaged, 'presentBase': in_base, 'presentHot': in_hot})
    return {'root': str(ab_root), 'pattern': pattern, 'count': len(matches), 'matches': matches}


def _plain(v, depth=0):
    """Make UnityPy typetree values JSON-friendly without losing useful field names/values."""
    if depth > 8:
        return str(v)
    if v is None or isinstance(v, (bool, int, float, str)):
        return v
    if isinstance(v, bytes):
        return f'<{len(v)} bytes>'
    if isinstance(v, dict):
        return {str(k): _plain(x, depth + 1) for k, x in v.items()}
    if isinstance(v, (list, tuple)):
        return [_plain(x, depth + 1) for x in v[:200]]
    return str(v)


def _object_name(obj, data):
    name = None
    try:
        name = getattr(data, 'm_Name', None)
    except Exception:
        pass
    if isinstance(name, str) and name:
        return name
    try:
        tree = obj.read_typetree()
        if isinstance(tree, dict):
            n = tree.get('m_Name')
            if isinstance(n, str) and n:
                return n
    except Exception:
        pass
    return None


def inspect_bundle(ab_root, rel, type_filter=None, name_pattern=None, dump=False, limit=200, verbose=False):
    """Load one active bundle and list its objects (optionally with typetree dumps). Needs UnityPy."""
    import aklz4  # noqa: F401  (registers the LZ4AK decoder)
    import UnityPy

    ab_root = Path(ab_root)
    log = print if verbose else (lambda *a, **k: None)
    out = {'root': str(ab_root), 'bundle': rel, 'file': None, 'count': 0, 'objects': []}
    with bundles.client_bundles(ab_root, log=log) as active_root:
        src = bundles.find_bundle(active_root, rel)
        if src is None:
            out['error'] = f'bundle not found in the active client: {rel}'
            return out
        out['file'] = str(src)
        env = UnityPy.load(str(src))
        objects = list(env.objects)
        self_containers = {}
        try:
            for cpath, pptr in env.container.items():
                self_containers.setdefault(getattr(pptr, 'path_id', None), cpath)
        except Exception:
            pass
        want_types = {t.lower() for t in (type_filter or [])}
        rx = re.compile(name_pattern, re.I) if name_pattern else None
        for obj in objects:
            t = obj.type.name
            if want_types and t.lower() not in want_types:
                continue
            try:
                data = obj.read()
                name = _object_name(obj, data)
            except Exception as e:
                data, name = None, None
                out.setdefault('warnings', []).append(f'{t} #{obj.path_id}: {e}')
            cpath = self_containers.get(obj.path_id)
            label = name or cpath
            if rx and not (rx.search(name or '') or rx.search(cpath or '')):
                continue
            rec = {'path_id': obj.path_id, 'type': t, 'name': name, 'container': cpath}
            if dump:
                try:
                    rec['fields'] = _plain(obj.read_typetree())
                except Exception as e:
                    rec['fieldsError'] = str(e)
            out['objects'].append(rec)
            if len(out['objects']) >= max(1, limit):
                break
        out['count'] = len(out['objects'])
    return out


def _print_find(result, as_json):
    if as_json:
        print(json.dumps(result, ensure_ascii=False, indent=2))
        return
    print(f"client: {result['root']}  pattern: {result['pattern']}  matches: {result['count']}")
    for m in result['matches']:
        flags = []
        if m['hot']:
            flags.append('hot')
        if m['packaged']:
            flags.append('packaged')
        present = 'base' if m['presentBase'] else ('hot' if m['presentHot'] else 'missing')
        print(f"  {m['name']}  [{'+'.join(flags) or '?'}; {present}]")


def _print_bundle(result, as_json, dump):
    if as_json:
        print(json.dumps(result, ensure_ascii=False, indent=2))
        return
    if result.get('error'):
        print(result['error'], file=sys.stderr)
        return
    print(f"bundle: {result['bundle']}  file: {result['file']}  objects: {result['count']}")
    for o in result['objects']:
        line = f"  {o['type']:<16} {o['name'] or '-'}  (#{o['path_id']})"
        if o.get('container'):
            line += f"  container={o['container']}"
        print(line)
        if dump:
            if 'fieldsError' in o:
                print(f"    fields error: {o['fieldsError']}")
            elif 'fields' in o:
                fields = o['fields']
                if isinstance(fields, dict):
                    small = {k: v for k, v in fields.items()
                             if not k.startswith(('m_ObjectHideFlags', 'm_CorrespondingSourceObject', 'm_PrefabInstance',
                                                  'm_PrefabAsset', 'm_GameObject', 'm_Enabled', 'm_EditorHideFlags',
                                                  'm_Script', 'm_Name', 'm_EditorClassIdentifier'))}
                    print('    ' + json.dumps(small, ensure_ascii=False)[:1200])
                else:
                    print('    ' + str(fields)[:1200])


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--game', help='Client install folder, Arknights_Data or StreamingAssets/AB/Windows root')
    ap.add_argument('--find', metavar='REGEX', help='Search packaged/hot-update bundle logical names')
    ap.add_argument('--bundle', metavar='REL', help='Logical bundle path, e.g. battle/prefabs/[uc]tiles.ab')
    ap.add_argument('--type', action='append', default=[], metavar='TYPE', help='With --bundle: object type filter (repeatable)')
    ap.add_argument('--name', metavar='REGEX', help='With --bundle: object name / container filter')
    ap.add_argument('--dump', action='store_true', help='With --bundle: include typetree fields of matching objects')
    ap.add_argument('--limit', type=int, default=200, metavar='N', help='Max objects to list (default 200)')
    ap.add_argument('--json', action='store_true', help='Machine-readable JSON output')
    ap.add_argument('-v', '--verbose', action='store_true', help='Print client hot-update overlay log')
    args = ap.parse_args(argv)
    if not args.find and not args.bundle:
        ap.print_usage(sys.stderr)
        print('error: pass --find REGEX or --bundle REL', file=sys.stderr)
        return 2
    ab_root = resolve_ab_root(args.game)
    if ab_root is None:
        print('No Arknights install found. Pass --game <install directory or AssetBundle root>.', file=sys.stderr)
        return 2
    if args.find:
        try:
            rx = re.compile(args.find, re.I)
        except re.error as e:
            print(f'invalid --find regex: {e}', file=sys.stderr)
            return 2
        res = find_bundles(ab_root, args.find)
        _print_find(res, args.json)
    if args.bundle:
        res = inspect_bundle(ab_root, args.bundle, args.type, args.name, args.dump, args.limit, args.verbose)
        _print_bundle(res, args.json, args.dump)
        if res.get('error'):
            return 1
    return 0


if __name__ == '__main__':
    sys.exit(main())

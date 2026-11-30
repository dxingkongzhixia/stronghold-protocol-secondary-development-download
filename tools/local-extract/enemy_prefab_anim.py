#!/usr/bin/env python3
"""Dump every enemy battle prefab's official animation table and ability keys (host-side, optional).

The client's battle prefabs (`dyn/battle/prefabs/enemies/<id>.prefab`, bundles `battle/enm_pfb_*.ab`) carry the
authoritative anim key -> clip table the game uses, which the skeleton's clip names alone do not always match
(大鲍勃 attacks on `Attack2`, 猎狗pro moves on `Run_Loop`, ...). This script reads, for every prefab named by
`data/enemies.json`:

  * the `Graphic` component's `_animations` (animKey -> clip, loop, speed, ignoreMissing) and `_mixSettings`;
  * the clip the `Spine` object starts on (`_animationName`);
  * every ability component (`_animKey` / `_endAnimKey` / `_timeMode` / `_maxAnimScale` / `_beginAnim` ...) with its
    prefab-relative path, so the normal attack (`…/Body/Attack` or `…/Body/Combat`) and the skill slots
    (`…/Skills/<prefabKey>`, including the children of a selectable group) can be found;
  * the prefab's mode list (`_modes` -> the mode GameObjects).

It writes `tools/assets/spine-enemy-prefabs.json`, the source of `tools/assets/spine-enemy-tables.mjs`
(the generated `spineEnemySkillsAuto.js` / `spineEnemyRoleFixes.js`). See docs/research/15-spine-animation-ab.md.

Usage:
  .venv/bin/python tools/local-extract/enemy_prefab_anim.py [--game <AB root>] [--out <json>] [--only id1,id2]
Needs UnityPy + lz4 (tools/local-extract/requirements.txt).
"""
import argparse
import json
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from extract import CANDIDATES, ROOT  # noqa: E402

ABILITY_FIELDS = ('_timeMode', '_animKey', '_endAnimKey', '_downAnimKey', '_downEndAnimKey',
                  '_upAnimKey', '_upEndAnimKey', '_maxAnimScale', '_minAnimScale', '_preDelay',
                  '_waitForAttackEvent', '_beginAnim', '_endAnim',
                  '_onlyPlayBeginAnimWhenFirstAttack', '_onlyPlayEndAnimWhenIsLastAbility')


def go_name(env, by_id, pptr):
    """The GameObject name a PPtr names directly, or through a component's m_GameObject."""
    o = by_id.get(pptr.get('m_PathID'))
    if o is None:
        return None
    if o.type.name == 'GameObject':
        return o.read_typetree().get('m_Name')
    if o.type.name == 'MonoBehaviour':
        tt = o.read_typetree()
        inner = by_id.get((tt.get('m_GameObject') or {}).get('m_PathID'))
        if inner is not None:
            return inner.read_typetree().get('m_Name')
    return None


def walk_nodes(root, by_id, depth=0, path=''):
    """Yield (relative path, GameObject tree, [component objects]) depth-first."""
    comps = [by_id[c['component']['m_PathID']] for c in root['m_Component'] if c['component']['m_PathID'] in by_id]
    yield path or '/', root, comps
    if depth > 12:
        return
    tr = None
    for o in comps:
        if o.type.name == 'Transform':
            tr = o.read_typetree()
    if tr is None:
        return
    for ch in tr['m_Children']:
        co = by_id.get(ch['m_PathID'])
        if co is None:
            continue
        go = by_id.get(co.read_typetree()['m_GameObject']['m_PathID'])
        if go is None:
            continue
        g = go.read_typetree()
        yield from walk_nodes(g, by_id, depth + 1, (path + '/' if path else '') + g.get('m_Name', '?'))


def prefab_anim(env, obj):
    by_id = {o.path_id: o for o in env.objects}
    root = obj.read_typetree()
    out = {'animations': [], 'start': None, 'mix': [], 'abilities': {}, 'modes': []}
    for path, go, comps in walk_nodes(root, by_id):
        for o in comps:
            if o.type.name != 'MonoBehaviour':
                continue
            tt = o.read_typetree()
            if not out['animations'] and '_animations' in tt:
                out['animations'] = [
                    {k: a.get(k) for k in ('animKey', 'animName', 'loop', 'speed', 'ignoreMissing')}
                    for a in tt.get('_animations') or []
                ]
                out['mix'] = [
                    {k: m.get(k) for k in ('fromAnimation', 'toAnimation', 'mixAnimation')}
                    for m in tt.get('_mixSettings') or []
                ]
            if out['start'] is None and '_animationName' in tt:
                out['start'] = tt.get('_animationName')
            if any(k in tt for k in ABILITY_FIELDS):
                entry = out['abilities'].setdefault(path, {})
                entry.update({k: tt.get(k) for k in ABILITY_FIELDS if k in tt})
            # Ability animation overrides: a skill node's `_default` / `_down` / `_up` carry the
            # beginAnim / loopAnim / endAnim triple the ability itself does not name (`_animKey` is empty).
            frames = {}
            for side in ('_default', '_down', '_up'):
                d = tt.get(side)
                if not isinstance(d, dict):
                    continue
                f = {k: d.get(k) for k in ('beginAnim', 'loopAnim', 'endAnim') if isinstance(d.get(k), str) and d.get(k)}
                if f:
                    frames[side] = f
            if frames:
                entry = out['abilities'].setdefault(path, {})
                entry['anim'] = frames
                if tt.get('_overrideDownAnimation'):
                    entry['animDown'] = 1
                if tt.get('_overrideUpAnimation'):
                    entry['animUp'] = 1
            if not out['modes'] and path == '/' and '_modes' in tt:
                out['modes'] = [n for n in (go_name(env, by_id, p) for p in tt.get('_modes') or []) if n]
    return out


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--game', help='AB root of the local client (default: the known install locations)')
    ap.add_argument('--out', default=str(ROOT / 'tools' / 'assets' / 'spine-enemy-prefabs.json'))
    ap.add_argument('--only', help='comma-separated prefab ids (default: every prefab data/enemies.json names)')
    args = ap.parse_args()
    ab_root = Path(args.game) if args.game else next((p for p in CANDIDATES if p.exists()), None)
    if not ab_root or not (ab_root / 'battle').exists():
        sys.exit('enemy_prefab_anim: no local client found (pass --game <AB root>)')

    import aklz4  # noqa: F401  (registers the LZ4AK decoder)
    import UnityPy

    desired = None
    if args.only:
        desired = {s.strip() for s in args.only.split(',') if s.strip()}
    else:
        enemies_path = ROOT / 'data' / 'enemies.json'
        if enemies_path.exists():
            desired = {e.get('spine') or k for k, e in json.loads(enemies_path.read_text('utf8')).items()}

    models = {}
    for f in sorted((ab_root / 'battle').glob('enm_pfb*.ab')):
        env = UnityPy.load(str(f))
        for name, obj in env.container.items():
            m = re.search(r'/enemies/(.+)\.prefab$', name)
            if not m:
                continue
            pid = m.group(1)
            if desired is not None and pid not in desired:
                continue
            data = prefab_anim(env, obj)
            data['bundle'] = f.name
            models[pid] = data

    hot = ab_root.parents[2] / 'PersistentData' / 'Bundles' / 'hot_update_list.json'
    try:
        client = json.loads(hot.read_text('utf8')).get('versionId')
    except Exception:
        client = None

    doc = {
        'about': ("Official enemy battle-prefab animation tables: the Graphic component's animKey -> clip table "
                  "(loop / speed / ignoreMissing), the clip the Spine starts on, the prefab's mode list, and every "
                  "ability's _animKey with its prefab path (…/Body/Attack or Combat, …/Skills/<key>, including a "
                  "selectable group's children). Read from the local client with UnityPy; see "
                  "docs/research/15-spine-animation-ab.md."),
        'source': {'root': 'Windows', 'client': client, 'bundles': 'battle/enm_pfb_*.ab'},
        'models': models,
    }
    out = Path(args.out)
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(doc, ensure_ascii=False, indent=1, sort_keys=True) + '\n', encoding='utf8', newline='\n')
    print(f'wrote {out} ({len(models)} prefabs)', file=sys.stderr)


if __name__ == '__main__':
    main()

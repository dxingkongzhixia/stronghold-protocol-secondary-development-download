"""Extract the embedded default-reflection cubemap for the act3 native sub-prefab scene packs.

The act3 sub-prefab scene packs were exported without `env`, so the official scene material falls back to its
no-cubemap formula and the boards render darker/more saturated than the client. Each sub-prefab bundle keeps a
128 px DXT5 cubemap (normally named ReflectionProbe-0) and its root renderer info points at it through
`m_DefaultReflection`. The streamed faces live in the bundle's .resS; decode them through scenes.env_atlas (the same
RGBM atlas format as act1/act2) at the main scene's RenderSettings reflection intensity, write env.png beside
scene.json and record the matching `env` document. Then run tools/local-extract/committed-manifest.mjs to refresh the
committed manifest.

Usage:
  python tools/local-extract/act3_env.py [--root .cache/ak-bili] [--local public/assets/local] [--only act3autochess_m03]
"""
import argparse
import glob
import json
import os
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import aklz4  # noqa: E402,F401 (registers LZHAM for UnityPy)
import UnityPy  # noqa: E402
import bundles  # noqa: E402
import scenes  # noqa: E402

ROOT = HERE.parent.parent


def main_scene_intensity(root, stage, cache):
    """RenderSettings.m_ReflectionIntensity of the stage's main logic scene (default 0.79)."""
    if stage in cache:
        return cache[stage]
    value = 0.79
    rel = f'scenes/activities/act3autochess/{stage}/{stage}.ab'
    p = bundles.find_bundle(root, rel)
    if p is not None:
        try:
            env = UnityPy.load(str(p))
            for o in env.objects:
                if o.type.name == 'RenderSettings':
                    value = float(o.read_typetree().get('m_ReflectionIntensity', value))
                    break
        except Exception as e:  # noqa: BLE001
            print(f'  warn {stage}: RenderSettings: {e}')
    cache[stage] = value
    return value


def default_reflection_path_id(env):
    for o in env.objects:
        if o.type.name != 'MonoBehaviour':
            continue
        try:
            d = o.read_typetree()
        except Exception:  # noqa: BLE001
            continue
        pptr = d.get('m_DefaultReflection')
        if isinstance(pptr, dict) and pptr.get('m_PathID'):
            return int(pptr['m_PathID'])
    return None


def cubemap_bytes(env, cube, d):
    sd = d.get('m_StreamData') or {}
    size = int(sd.get('size') or 0)
    path = sd.get('path') or ''
    if size > 0 and path:
        name = path.replace('\\', '/').split('/')[-1]
        bundle = next(iter(env.files.values()))
        inner = bundle.files.get(name)
        if inner is None:
            raise ValueError(f'stream {name} not in bundle')
        raw = getattr(inner, 'bytes', None)
        if raw is None:
            raw = inner.read_bytes()
        off = int(sd.get('offset') or 0)
        data = bytes(raw[off:off + size])
        if len(data) == size:
            return data
    return bytes(cube.read().get_image_data())


def process(root, local, only=None):
    scene_root = local / 'scene'
    changed = 0
    intensity_cache = {}
    dirs = sorted(scene_root.glob('act3autochess_*_sub_0[123]'))
    for sub_dir in dirs:
        name = sub_dir.name
        if only and not any(name.startswith(o) for o in only):
            continue
        sj = sub_dir / 'scene.json'
        if not sj.is_file():
            continue
        doc = json.loads(sj.read_text(encoding='utf-8'))
        stage = doc.get('stage', '').rsplit('_sub_', 1)[0]
        rel = doc.get('bundle')
        p = bundles.find_bundle(root, rel) if rel else None
        if p is None:
            print(f'{name}: bundle not found ({rel})')
            continue
        env = UnityPy.load(str(p))
        want = default_reflection_path_id(env)
        cubes = [o for o in env.objects if o.type.name == 'Cubemap']
        cube = next((o for o in cubes if o.path_id == want), None)
        if cube is None and cubes:
            cube = next((o for o in cubes if 'Probe-0' in o.read().m_Name), None) or cubes[0]
        if cube is None:
            print(f'{name}: no cubemap')
            continue
        d = cube.read_typetree()
        intensity = main_scene_intensity(root, stage, intensity_cache)
        data = cubemap_bytes(env, cube, d)
        atlas, rng = scenes.env_atlas(data, d['m_Width'], d['m_MipCount'], d['m_TextureFormat'],
                                       cube.assets_file.version, cube.assets_file.target_platform, intensity)
        atlas.save(sub_dir / 'env.png')
        doc['env'] = {'size': int(d['m_Width']), 'mips': int(d['m_MipCount']), 'range': rng, 'source': 'default'}
        sj.write_text(json.dumps(doc, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
        nm = cube.read().m_Name
        print(f'{name}: {nm} {d["m_Width"]}px fmt={d["m_TextureFormat"]} intensity={intensity} range={rng} -> env.png')
        changed += 1
    print(f'{changed} scene pack(s) updated')


if __name__ == '__main__':
    ap = argparse.ArgumentParser()
    ap.add_argument('--root', default=str(ROOT / '.cache' / 'ak-bili'))
    ap.add_argument('--local', default=str(ROOT / 'public' / 'assets' / 'local'))
    ap.add_argument('--only', action='append', help='sub-pack name prefix (repeatable)')
    a = ap.parse_args()
    process(Path(a.root), Path(a.local), a.only)

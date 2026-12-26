// test/render/board3d-scene.test.js — the official battlefield scenes (DESIGN §15): tools/local-extract/scenes.py
// (the scene table, the board-space conversion, the chunk records, the sub-graphic groups, the RGBM lightmap decode;
// run without UnityPy), fetch_scenes.py's bundle selection, the browser side (render/board3d/load.js chunk reader and
// loader with a fake store; scene.js BoardScene with a stub renderer: the scene replaces the procedural tiles and
// background, its parts follow the built areas, a missing scene keeps the procedural board), and — when scenes were
// extracted here — the files the manifest lists.

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { decodePng } from '../../tools/crop-board-atlas.mjs';
import { BoardScene, sceneGroupVisible } from '../../public/js/render/board3d/scene.js';
import { AREAS } from '../../public/js/render/board3d/layout.js';
import { resolveUvTable } from '../../public/js/render/board3d/atlas.js';
import { presetCamera } from '../../public/js/render/projection.js';
import { sceneMaterial, sceneWaterMaterial, waterMaterial, applyWaterParams, sceneBlend, sceneEnvTexture, focusUniforms, SCENE_LIGHT } from '../../public/js/render/board3d/materials.js';
import { SCENE_THEMES, sceneTheme } from '../../public/js/render/board3d/theme.js';
import {
  sceneCacheKey, urlHashOf, parseSceneChunks, sceneGroupRects, loadScenePack, sceneListed, resetBoardPack, sceneGroup, sceneMaterialKey, mergeSceneChunks, splitSceneProps, isSceneWater,
  SCENE_TEX_GROUP, SCENE_VERSION, SCENE_VERTEX_BYTES,
} from '../../public/js/render/board3d/load.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const TOOL = path.join(ROOT, 'tools/local-extract');
const ENV = { ...process.env, PYTHONDONTWRITEBYTECODE: '1' };
const PY = [
  path.join(ROOT, '.venv', 'Scripts', 'python.exe'),   // the repo's own venv (tools/local-extract/requirements.txt: fx.py needs Python 3.12)
  path.join(ROOT, '.venv', 'bin', 'python'),
  'python3', 'python',
].find((bin) => spawnSync(bin, ['--version']).status === 0);
const HAS_PIL = !!PY && spawnSync(PY, ['-c', 'import PIL'], { env: ENV }).status === 0;
const stages = JSON.parse(readFileSync(path.join(ROOT, 'data/stages.json'), 'utf8'));
// The official versions' battlefields are extracted too, but their stage records live in their own data directory
// (data/versions/<slug>/stages.json): the default table has none of the 规程 maps.
const versionStages = (() => {
  const out = {};
  const dir = path.join(ROOT, 'data/versions');
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir)) {
    const f = path.join(dir, name, 'stages.json');
    if (existsSync(f)) Object.assign(out, JSON.parse(readFileSync(f, 'utf8')));
  }
  return out;
})();
const stageOf = (id) => stages[id] || versionStages[id];
const manifest = (() => { try { return JSON.parse(readFileSync(path.join(ROOT, 'data/local-assets.json'), 'utf8')); } catch { return null; } })();
/** True when every extracted scene record is the current version and every material map it names is in the manifest. */
const extractedScenesCurrent = (() => {
  const groups = manifest?.groups || {};
  const stages = Object.keys(groups).filter((g) => g.startsWith('scene/act'));
  if (!stages.length) return false;
  const tex = groups[SCENE_TEX_GROUP] || {};
  for (const g of stages) {
    try {
      const doc = JSON.parse(readFileSync(path.join(ROOT, 'public', String(groups[g].scene.path).replace(/^\//, '')), 'utf8'));
      if (doc.version !== SCENE_VERSION) return false;
      for (const m of Object.values(doc.materials || {})) {
        for (const k of ['map', 'normalMap', 'metalGlossMap', 'emissionMap']) if (m[k] && !tex[m[k]]) return false;
      }
    } catch { return false; }
  }
  return true;
})();

function py(code) {
  const src = `import sys, json, struct\nsys.path.insert(0, ${JSON.stringify(TOOL)})\nimport scenes as s\n${code}`;
  const r = spawnSync(PY, ['-c', src], { encoding: 'utf8', env: ENV });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout);
}

/** One quad as a scene chunk record + its bytes (the layout of scenes.py pack_chunk). */
function quadChunk({ x0 = 0, y0 = 0, z = 0, top = z, material = 'M', lightmap = 0, group = '' } = {}) {
  const n = 4, idx = [0, 1, 2, 0, 2, 3];
  const buf = new ArrayBuffer(n * SCENE_VERTEX_BYTES + idx.length * 2);
  new Float32Array(buf, 0, 12).set([x0, y0, z, x0 + 1, y0, z, x0 + 1, y0 + 1, top, x0, y0 + 1, top]);
  new Float32Array(buf, 48, 8).set([0, 0, 1, 0, 1, 1, 0, 1]);
  new Float32Array(buf, 80, 8).set([0, 0, 0.5, 0, 0.5, 0.5, 0, 0.5]);
  new Int8Array(buf, 112, 16).set([0, 0, 127, 0, 0, 0, 127, 0, 0, 0, 127, 0, 0, 0, 127, 0]);
  new Uint8Array(buf, 128, 16).fill(255);
  new Uint16Array(buf, 144, 6).set(idx);
  return { rec: { material, lightmap, group, verts: n, tris: 2, index32: false, bounds: [x0, y0, z, x0 + 1, y0 + 1, z] }, bytes: new Uint8Array(buf) };
}

/** scene.json + scene.bin of a few quads. */
function fakeScene(parts) {
  const chunks = parts.map(quadChunk);
  const total = chunks.reduce((a, c) => a + c.bytes.length, 0);
  const bin = new Uint8Array(total);
  let off = 0;
  const recs = chunks.map((c) => { bin.set(c.bytes, off); const r = { ...c.rec, offset: off }; off += c.bytes.length; return r; });
  const doc = {
    version: SCENE_VERSION, stage: 'act2autochess_m02', lightmaps: 1, lightRange: 8, binBytes: total,
    light: { dir: [0.36, 0.45, 0.82], color: [1, 0.93, 0.87], intensity: 1.1 },
    materials: {
      M: { shader: 'Torappu/Scene/StandardRealtimeShadow', keywords: [], colors: { _Color: [1, 1, 1, 1] }, floats: { _ShadowStrength: 0.9 }, textures: {}, kind: 'lit', map: 'TX_A' },
      Cut: { shader: 'Torappu/Scene/StandardRealtimeShadow', keywords: ['_ALPHATEST_ON'], colors: {}, floats: { _Cutoff: 0.4 }, textures: {}, kind: 'lit', map: 'TX_A' },
      W: { shader: 'Torappu/Scene/StylizedWater', keywords: [], colors: { _DeepWaterColor: [0, 0.27, 0.4, 0.67] }, floats: {}, textures: {}, kind: 'water' },
    },
    chunks: recs,
  };
  return { doc, bin: bin.buffer };
}

const PARTS = [
  { material: 'M', x0: 9, y0: 15 },                               // the base (pen side)
  { material: 'W', x0: 20, y0: 12, lightmap: -1 },                 // water of the base
  { material: 'M', x0: 4, y0: 9, group: 'HIDDEN@1' },              // left normal field
  { material: 'Cut', x0: 5, y0: 9, group: 'HIDDEN@1' },
  { material: 'M', x0: 16, y0: 9, group: 'HIDDEN@2' },             // right normal field
  { material: 'M', x0: 10, y0: 3, group: 'HIDDEN@3' },             // boss field
];

function fakeScenePack() {
  const { doc, bin } = fakeScene(PARTS);
  const chunks = parseSceneChunks(doc, bin);
  const img = { width: 4, height: 4 };
  return { key: 'scene-test', stage: doc.stage, doc, chunks, groups: sceneGroupRects(chunks), images: { tex: { TX_A: img }, lm: [img] } };
}

function stubRenderer() {
  const calls = [];
  return {
    calls,
    domElement: { addEventListener() {}, removeEventListener() {} },
    shadowMap: { enabled: true, needsUpdate: false },
    capabilities: { getMaxAnisotropy: () => 8 },
    info: { render: { calls: 7, triangles: 1234 }, memory: { textures: 3, geometries: 5 } },
    setClearColor() {}, setPixelRatio() {}, setSize() {}, render() {}, dispose() { calls.push(['dispose']); },
  };
}

function fakePack() {
  const img = { width: 4, height: 4 };
  return { key: 'test', images: { D: img, common: img, gate: img, BG: img }, meshes: { gate: {} }, tiles: null, uv: resolveUvTable(null), materials: {} };
}

const sceneMeshes = (board) => Object.entries(board.meshes).filter(([k, m]) => k.startsWith('scene') && m).map(([, m]) => m);

test('opaque albedo keeps hidden RGB, native cutouts and shared texture identity', { skip: !HAS_PIL && 'no Pillow' }, () => {
  const result = spawnSync(PY, ['-B', path.join(ROOT, 'test/local-extract/opaque-albedo.py')], { encoding: 'utf8', env: ENV });
  assert.equal(result.status, 0, result.stderr);
});

describe('scenes.py (no UnityPy needed)', { skip: !PY && 'no python3' }, () => {
  test('scene table: one prebuilt scene per battlefield of data/stages.json, with the theme bundles of its materials', () => {
    const r = spawnSync(PY, [path.join(TOOL, 'extract.py'), '--print-jobs'], { encoding: 'utf8', env: ENV });
    assert.equal(r.status, 0, r.stderr);
    const { scenes } = JSON.parse(r.stdout);
    assert.equal(scenes.sub, 'scene');
    assert.equal(scenes.tex, SCENE_TEX_GROUP);
    assert.equal(scenes.version, 6, 'manifest scene-record version; scene.json stays SCENE_VERSION');
    const ids = scenes.stages.map((x) => x.id);
    const battlefields = Object.keys(stages).filter((id) => /^act\dautochess_m\d+$/.test(id)).sort();
    assert.deepEqual([...ids].sort(), battlefields, 'every battlefield has a scene');
    for (const st of scenes.stages) {
      const season = st.id.replace(/_m\d+$/, '');
      assert.equal(st.bundle, `scenes/activities/${season}/level_${st.id}/level_${st.id}.ab`);
      assert.ok(st.deps.length > 0 && st.deps.every((d) => d.startsWith('arts/maps/') && d.endsWith('.ab')), st.id);
    }
    const sand = scenes.stages.filter((x) => x.deps.includes('arts/maps/map_autochesssand/res.ab')).map((x) => x.id);
    assert.deepEqual(sand, ['act1autochess_m01', 'act1autochess_m02', 'act1autochess_m03', 'act1autochess_m04', 'act1autochess_m05',
      'act1autochess_m06', 'act1autochess_m07', 'act2autochess_m02', 'act2autochess_m04'], 'the sand-theme battlefields (official asset index)');
    assert.ok(!scenes.stages.some((x) => x.deps.includes('arts/maps/map_autochess/res.ab')), 'no battlefield uses the metal theme');
  });

  test('--only scene / scene/<id> selects scenes; a client without scene bundles skips them', () => {
    const out = py(`import extract as e
print(json.dumps({'all': len(e.scene_ids([])), 'scene': len(e.scene_ids(['scene'])), 'one': e.scene_ids(['scene/act2autochess_m02']),
  'other': e.scene_ids(['emoticon']), 'missing': s.find_scene('act2autochess_m02', ['/no/such/root']) is None}))`);
    assert.deepEqual(out, { all: 11, scene: 11, one: ['act2autochess_m02'], other: [], missing: true });
  });

  test('board space: Unity anchor-local (x, y, −z); transforms compose; a mirrored transform has a negative determinant', () => {
    const out = py(`m = s.mul(s.trs((1, 2, 3), (0, 0, 0, 1), (2, 2, 2)), s.trs((1, 0, 0), (0, 0, 0, 1), (1, 1, 1)))
rot = s.trs((0, 0, 0), (0, 0, 0.7071068, 0.7071068), (1, 1, 1))
print(json.dumps({'board': s.to_board((-6.0, -4.0, -0.4), (-10.0, -9.0, 0.0)), 'm': [m[0][3], m[1][3], m[2][3], m[0][0]],
  'rot': [round(rot[0][1], 4), round(rot[1][0], 4)], 'det': [s.det3(s.IDENTITY), s.det3(s.trs((0, 0, 0), (0, 0, 0, 1), (1, 1, -1)))]}))`);
    assert.deepEqual(out.board, [4, 5, 0.4], 'tile (row 5, col 4) on high ground');
    assert.deepEqual(out.m, [3, 2, 3, 2]);
    assert.deepEqual(out.rot, [-1, 1], 'a quarter turn about z');
    assert.deepEqual(out.det, [1, -1]);
  });

  test('pack_chunk: 36 bytes per vertex + 16-bit indices padded to 4 bytes (what load.js parseSceneChunks reads)', () => {
    const out = py(`ch = {'pos': [(0, 0, 0), (1, 0, 0), (0, 1, 0.5)], 'uv': [(0, 0), (1, 0), (0, 1)], 'uv1': [(0.1, 0.2), (0.3, 0.2), (0.1, 0.4)],
  'nrm': [(0, 0, 1)] * 3, 'col': [(1, 0.5, 0, 1)] * 3, 'idx': [0, 1, 2]}
data, idx32 = s.pack_chunk(ch)
print(json.dumps({'len': len(data), 'idx32': idx32, 'hex': data.hex()}))`);
    assert.equal(out.idx32, false);
    assert.equal(out.len, 3 * SCENE_VERTEX_BYTES + 8, '3 vertices, 3 indices (6 bytes) padded to 8');
    const bin = Uint8Array.from(Buffer.from(out.hex, 'hex')).buffer;
    const [c] = parseSceneChunks({ chunks: [{ material: 'M', lightmap: 0, group: '', verts: 3, tris: 1, offset: 0, index32: false, bounds: [0, 0, 0, 1, 1, 0.5] }] }, bin);
    assert.deepEqual([...c.position], [0, 0, 0, 1, 0, 0, 0, 1, 0.5]);
    assert.deepEqual([...c.uv1].map((v) => Math.round(v * 10) / 10), [0.1, 0.2, 0.3, 0.2, 0.1, 0.4]);
    assert.deepEqual([...c.normal.slice(0, 4)], [0, 0, 127, 0]);
    assert.deepEqual([...c.color.slice(0, 4)], [255, 128, 0, 255]);
    assert.deepEqual([...c.index], [0, 1, 2]);
  });

  test('hidden_groups: the objects listed after each sub-graphic name of a MapSubGraphicHolder', () => {
    const out = py(`def name(t):
    b = t.encode(); return struct.pack('<i', len(b)) + b + b'\\0' * (-len(b) % 4)
ptr = lambda pid: struct.pack('<iq', 0, pid)
raw = struct.pack('<i', 2) + name('HIDDEN@1') + struct.pack('<ii', 1, 2) + ptr(11) + ptr(12) + struct.pack('<i', 1) + ptr(21) + struct.pack('<i', 0) \\
    + name('HIDDEN@2') + struct.pack('<ii', 1, 1) + ptr(13) + struct.pack('<i', 0) + ptr(99)
objs = {11: 1, 12: 1, 13: 1, 21: 1}
print(json.dumps({str(k): v for k, v in s.hidden_groups(raw, objs).items()}))`);
    assert.deepEqual(out, { 11: 'HIDDEN@1', 12: 'HIDDEN@1', 21: 'HIDDEN@1', 13: 'HIDDEN@2' }, 'pointers to objects of the file; an unknown id is no pointer');
  });

  test('decode_rgbm: the RGBM light as (L / LIGHT_RANGE)^(1/2.2); a page without alpha is kept', { skip: !HAS_PIL && 'no Pillow' }, () => {
    const out = py(`from PIL import Image
img = Image.new('RGBA', (2, 1)); img.putdata([(255, 128, 0, 51), (255, 255, 255, 255)])
d = s.decode_rgbm(img)
print(json.dumps({'mode': d.mode, 'px': list(d.getdata()), 'range': s.LIGHT_RANGE, 'plain': s.decode_rgbm(Image.new('RGB', (1, 1), (9, 8, 7))).getpixel((0, 0))}))`);
    assert.equal(out.mode, 'RGB');
    // texel (1, 0.5, 0, A = 0.2): L = 5^2.2 · 0.2^2.2 · rgb → stored (L / range)^(1/2.2) = (5^2.2 / range)^(1/2.2) · 0.2 · rgb^(1/2.2)
    const k = (5 / out.range) * 0.2;
    const want = [1, 128 / 255, 0].map((c) => Math.round(255 * Math.min(1, k) * c));
    for (let i = 0; i < 3; i++) assert.ok(Math.abs(out.px[0][i] - want[i]) <= 2, `channel ${i}: ${out.px[0][i]} vs ${want[i]}`);
    assert.deepEqual(out.px[1], [255, 255, 255], 'clamped at the range');
    assert.deepEqual(out.plain, [9, 8, 7]);
  });

  test('fetch_scenes.py: CDN file names and the bundles of the scene table', () => {
    const src = `import sys, json\nsys.path.insert(0, ${JSON.stringify(TOOL)})\nimport fetch_scenes as f\nnames = ['arts/maps/map_autochess/res.ab', 'scenes/activities/act2autochess/level_act2autochess_m02/level_act2autochess_m02.ab', 'scenes/activities/act2autochess/level_act2autochess_m02/level_act2autochess_m02/lightingdata.ab', 'scenes/activities/act44side/level_act44side_01/level_act44side_01.ab']\nprint(json.dumps({'dat': f.dat_name('scenes/a/level_x/level_x.ab'), 'hash': f.dat_name('avg/a#1.ab'), 'wanted': f.wanted(names, ['act2autochess_m02'])}))`;
    const r = spawnSync(PY, ['-c', src], { encoding: 'utf8', env: ENV });
    assert.equal(r.status, 0, r.stderr);
    const out = JSON.parse(r.stdout);
    assert.equal(out.dat, 'scenes_a_level_x_level_x.dat');
    assert.equal(out.hash, 'avg_a__1.dat');
    assert.equal(out.wanted.length, 2, 'the scene and its lighting data, nothing else');
  });

  test('scene map slots: albedo plus the normal / metallic-gloss / emission the material keywords turn on', () => {
    const out = py(`import extract as e
print(json.dumps({'slots': [k for _, k in s.TEX_SLOTS], 'lossless': sorted(s.LOSSLESS_MAPS), 'version': s.SCENE_EXTRACT_VERSION,
  'derivers': sorted(e.DERIVERS)}))`);
    assert.deepEqual(out.slots, ['map', 'normalMap', 'glossMap', 'emissionMap']);
    assert.deepEqual(out.lossless, ['emissionMap', 'glossMap', 'normalMap'], 'data maps and emission are lossless');
    assert.equal(out.version, 6, 'the scene-record version the freshness check expects');
    assert.deepEqual(out.derivers, ['normal_rg', 'rough_from_gloss'], 'extract.py still derives both data maps');
  });

  test('data maps are lossless WebP; emission is exported only with _EMISSION', { skip: !HAS_PIL && 'no Pillow' }, () => {
    const out = py(`import tempfile, os
from PIL import Image
try:
    from PIL import features
    webp = bool(features.check('webp'))
except Exception:
    webp = False
def keys(kind, kw):
    return [k for _s, k in s.map_exports(kind, kw)]
img = Image.new('RGBA', (2, 2))
img.putdata([(10, 20, 30, 255), (40, 50, 60, 255), (70, 80, 90, 128), (200, 10, 240, 0)])
with tempfile.TemporaryDirectory() as d:
    lossless = s.save_image(img, d, 'n', 'scene/tex', True)
    lossy = s.save_image(img, d, 'a', 'scene/tex', False)
    match = None
    if webp and lossless.get('webp') == 'lossless':
        match = list(Image.open(os.path.join(d, 'n.webp')).convert('RGBA').getdata()) == list(img.getdata())
print(json.dumps({
  'ver': s.SCENE_EXTRACT_VERSION, 'mesh': s.SCENE_VERSION, 'webp': webp,
  'metro': keys('lit', ['HG_LIGHTMAP', '_EMISSION', '_METALLICGLOSSMAP', '_NORMALMAP']),
  'floor': keys('lit', ['HG_LIGHTMAP', '_METALLICGLOSSMAP', '_NORMALMAP']),
  'cut': keys('lit', ['HG_LIGHTMAP', '_ALPHATEST_ON', '_EMISSION', '_METALLICGLOSSMAP']),
  'water': keys('water', ['HG_LIGHTMAP', '_EMISSION', '_METALLICGLOSSMAP', '_NORMALMAP']),
  'lossless': lossless.get('webp'), 'lossy': lossy.get('webp'), 'match': match,
}))`);
    assert.equal(out.mesh, SCENE_VERSION);
    assert.equal(out.ver, 6, 'the scene extract version (lossless maps, emission, deduplicated renderers, opaque RGB)');
    assert.deepEqual(out.metro, ['map', 'normalMap', 'glossMap', 'emissionMap']);
    assert.deepEqual(out.floor, ['map', 'normalMap', 'glossMap']);
    assert.deepEqual(out.cut, ['map', 'normalMap', 'glossMap', 'emissionMap']);
    assert.deepEqual(out.water, ['map']);
    if (out.webp) {
      assert.equal(out.lossless, 'lossless');
      assert.equal(out.lossy, 'lossy');
      assert.equal(out.match, true, 'lossless WebP keeps each texel, including chroma');
    } else {
      assert.equal(out.lossless, null);
      assert.equal(out.lossy, null);
    }
  });

  test('save_image: the data maps (derived normal / roughness) get a lossless WebP copy', { skip: !HAS_PIL && 'no Pillow' }, () => {
    const out = py(`from PIL import Image
import tempfile, os, json
d = tempfile.mkdtemp()
img = Image.new('RGBA', (4, 2))
img.putdata([(255, 118, 118, 0), (10, 200, 30, 255), (255, 255, 255, 128), (0, 0, 0, 255)] * 2)
lossy = s.save_image(img, d, 'TX_A', 'scene/tex')
lossless = s.save_image(img, d, 'TX_N', 'scene/tex', True)
back = Image.open(os.path.join(d, 'TX_N.webp')).convert('RGBA')
print(json.dumps({'lw': lossy.get('webp'), 'sw': lossless.get('webp'), 'path': lossless['path'],
  'same': list(back.getdata()) == list(img.getdata()), 'png': os.path.exists(os.path.join(d, 'TX_N.png'))}))`);
    assert.equal(out.lw, 'lossy', 'albedo / emission stay lossy');
    assert.equal(out.sw, 'lossless', 'a normal / roughness map must not be chroma-subsampled');
    assert.match(out.path, /\.webp$/);
    assert.ok(out.same && out.png, 'lossless WebP keeps every texel; the PNG stays beside it');
  });
});

describe('scene themes (theme.js)', () => {
  test('every theme row carries the grade knobs; a scene doc maps to its theme', () => {
    for (const [name, t] of Object.entries(SCENE_THEMES)) {
      assert.ok(t.exposure > 0, `${name}.exposure`);
      assert.ok(t.ambient >= 0, `${name}.ambient`);
      assert.ok(Array.isArray(t.tint) && t.tint.length === 3, `${name}.tint`);
      assert.ok(t.saturate > 0, `${name}.saturate`); // a mix factor (c = mix(grey, c, saturate)); only a theme that measured needs a boost above 1
      assert.ok(t.gain === undefined || t.gain > 0, `${name}.gain`);
    }
    // `gain` (the local water / DynamicWaterTile material's uGain) is the per-theme linear brightening for a
    // battlefield that measured darker than its own official screenshot. It exists so such a fix cannot leak into the
    // other battlefields: exactly one theme family carries it, and that family is the theme of exactly one stage
    // (act2autochess_m03's TX_KXMR / TX_LMZ).
    assert.equal(SCENE_THEMES.default.gain, undefined, 'no gain by default');
    assert.equal(SCENE_THEMES.sand.gain, undefined, 'the sand theme needs none');
    assert.equal(SCENE_THEMES.city.gain, undefined, 'the city theme needs none');
    assert.ok(SCENE_THEMES.kxmr.gain > 1 && SCENE_THEMES.lmz.gain === SCENE_THEMES.kxmr.gain, 'only the KXMR/LMZ family carries a gain');
    assert.equal(sceneTheme('act1autochess_m01', { materials: { a: { map: 'TX_AutochessSand_A' } } }), SCENE_THEMES.sand);
    assert.equal(sceneTheme('act2autochess_m01', { materials: { a: { map: 'TX_Syracuse_metro_D' } } }), SCENE_THEMES.city);
    assert.equal(sceneTheme('act2autochess_m03', { materials: { a: { map: 'TX_KXMR_A' } } }), SCENE_THEMES.kxmr);
    assert.equal(sceneTheme('act2autochess_m03', { materials: { a: { map: 'TX_LMZ_A' } } }), SCENE_THEMES.lmz);
    assert.equal(sceneTheme('mystery', null), SCENE_THEMES.default);
    assert.equal(sceneTheme('act1autochess_m01', null), SCENE_THEMES.sand, 'the act falls back when the doc is absent');
  });

  test('sceneMaterial uses the official display-space grade; sceneWaterMaterial keeps the theme gain', () => {
    const focus = focusUniforms(THREE);
    const plain = sceneMaterial(THREE, { info: { colors: { _Color: [1, 1, 1, 1] } } }, focus);
    assert.equal(plain.uniforms.uAmbient.value, SCENE_LIGHT.ambient);
    assert.equal(plain.uniforms.uSaturate, undefined, 'the old theme grade is retired');
    assert.equal(plain.uniforms.uGain, undefined, 'the official shader clamps to display range itself');
    const m = sceneMaterial(THREE, { info: { colors: { _Color: [0.5, 1, 1, 1] } }, theme: { exposure: 2, ambient: 0.4, tint: [0.5, 1, 2], saturate: 0.8, sun: 2 } }, focus);
    assert.equal(m.uniforms.uAmbient.value, SCENE_LIGHT.ambient, 'the old theme ambient no longer changes the shader');
    assert.equal(m.uniforms.uColor.value.x, 0.5, 'the tint multiplies display values, as in the gamma-space client');
    const s = sceneMaterial(THREE, { info: { colors: {} }, light: { dir: [0, 0, 1], color: [1, 1, 1], intensity: 1 }, theme: { ambient: 0.1, sun: 2 } }, focus);
    assert.equal(s.uniforms.uLightColor.value.x, SCENE_LIGHT.direct, 'the old theme sun no longer scales the key light');
    const w = sceneWaterMaterial(THREE, {}, focus, { colors: {} }, { ambient: 0.1, gain: 1.9 });
    assert.equal(w.uniforms.uGain.value, 1.9, 'the water keeps the per-theme gain');
    const w0 = sceneWaterMaterial(THREE, {}, focus, { colors: {} });
    assert.equal(w0.uniforms.uGain.value, 1, 'no theme: the water is unscaled');
  });

  test('the sand theme carries the sand apron; the default / metal themes carry none', () => {
    const p = SCENE_THEMES.sand.apron;
    assert.ok(p && Number.isFinite(p.uv) && p.uv > 0, 'a natural UV scale');
    assert.ok(Number.isFinite(p.width) && p.width > 0, 'a blend width');
    assert.ok(Number.isFinite(p.alpha) && p.alpha > 0 && p.alpha <= 1, 'a starting alpha');
    assert.ok(Number.isFinite(p.z) && p.z > 0, 'a low z above the scene ground');
    assert.ok(Number.isFinite(p.gap) && p.gap > 0, 'the band starts clear of the field edge (never tints the last tile row)');
    assert.ok(SCENE_THEMES.sand.sun > 1, 'the sand theme pushes the sun term up (the official sunlit/shaded range)');
    assert.equal(SCENE_THEMES.default.apron, undefined, 'no apron by default');
    assert.equal(SCENE_THEMES.city.apron, undefined, 'the city keeps none (its official edge is pavement, not sand)');
    assert.equal(SCENE_THEMES.default.sun, undefined, 'no sun gain by default');
    assert.ok(SCENE_THEMES.city.sun > 1 && SCENE_THEMES.kxmr.sun > 1, 'every listed theme reads the official sun');
  });

  test('no theme ships 高台 platform blocks or a slab material (the owner turned both off)', () => {
    // `theme.platforms` built flat pale blocks over the official 高台 (the owner's 错误模型), and `theme.slab` painted the
    // device slabs flat sand — act1autochess_m03's 高台 成沙地. Both are gone: the device slabs use the procedural
    // board's material, the look the owner pointed at as correct (act2autochess_m02).
    for (const name of ['default', 'sand', 'city', 'kxmr', 'lmz']) {
      assert.equal(SCENE_THEMES[name].platforms, undefined, `${name} carries no platform blocks`);
      assert.equal(SCENE_THEMES[name].slab, undefined, `${name} carries no slab material`);
    }
  });

  test('an emission map round-trips a saturated texel exactly', { skip: !HAS_PIL && 'no Pillow' }, () => {
    const out = py(`import tempfile, os
from PIL import Image
try:
    from PIL import features
    webp = bool(features.check('webp'))
except Exception:
    webp = False
# The three measured lights, plus a neighbour so 4:2:0 has something to average.
px = [(173, 165, 12, 255), (231, 49, 49, 255), (255, 135, 2, 255), (12, 40, 220, 255)]
img = Image.new('RGBA', (2, 2))
img.putdata(px)
lossless = 'emissionMap' in s.LOSSLESS_MAPS
with tempfile.TemporaryDirectory() as d:
    entry = s.save_image(img, d, 'E', 'scene/tex', lossless)
    got = None
    lossy = None
    if webp and entry.get('webp'):
        got = list(Image.open(os.path.join(d, 'E.webp')).convert('RGBA').getdata())
        bad = s.save_image(img, d, 'L', 'scene/tex', False)
        if bad.get('webp') == 'lossy':
            lossy = list(Image.open(os.path.join(d, 'L.webp')).convert('RGBA').getdata())
print(json.dumps({
  'webp': webp,
  'inSet': 'emissionMap' in s.LOSSLESS_MAPS and 'normalMap' in s.LOSSLESS_MAPS and 'glossMap' in s.LOSSLESS_MAPS,
  'mapLossy': 'map' not in s.LOSSLESS_MAPS,
  'mode': entry.get('webp'),
  'match': got == px if got is not None else None,
  'got0': got[0] if got else None,
  'lossyDiffers': (lossy != px) if lossy is not None else None,
}))`);
    assert.equal(out.inSet, true);
    assert.equal(out.mapLossy, true);
    if (out.webp) {
      assert.equal(out.mode, 'lossless');
      assert.equal(out.match, true, 'lossless emission keeps each saturated texel');
      assert.deepEqual(out.got0, [173, 165, 12, 255]);
      assert.equal(out.lossyDiffers, true, 'quality 95 would have moved the same texels');
    } else {
      assert.equal(out.mode, null);
    }
  });
});

describe('scene chunks (load.js)', () => {
  test('parseSceneChunks: typed-array views per chunk; a record that does not fit the buffer rejects the scene', () => {
    const { doc, bin } = fakeScene(PARTS);
    const chunks = parseSceneChunks(doc, bin);
    assert.equal(chunks.length, PARTS.length);
    assert.equal(chunks[0].position.length, 12);
    assert.deepEqual([...chunks[2].position.slice(0, 3)], [4, 9, 0]);
    assert.deepEqual([...chunks[0].index], [0, 1, 2, 0, 2, 3]);
    assert.equal(chunks[1].lightmap, -1);
    assert.equal(parseSceneChunks(doc, bin.slice(0, bin.byteLength - 4)), null, 'truncated bin');
    assert.equal(parseSceneChunks({ chunks: [{ ...doc.chunks[0], offset: 2 }] }, bin), null, 'unaligned offset');
    assert.equal(parseSceneChunks({ chunks: [{ ...doc.chunks[0], verts: 0 }] }, bin), null);
    assert.equal(parseSceneChunks(null, bin), null);
    assert.equal(parseSceneChunks(doc, null), null);
  });

  test('sceneMaterialKey / mergeSceneChunks: one mesh per material and lightmap page; indices keep each quad', () => {
    assert.equal(sceneMaterialKey({ material: 'M', lightmap: 3 }, { kind: 'lit' }), 'M|3');
    assert.equal(sceneMaterialKey({ material: 'M', lightmap: 0 }, null), 'M|0');
    assert.equal(sceneMaterialKey({ material: 'W', lightmap: -1 }, { kind: 'water' }), 'W|');
    assert.equal(sceneMaterialKey({ material: 'W', lightmap: 2 }, { kind: 'water' }), 'W|', 'water has no lightmap page');
    const { doc, bin } = fakeScene([{ material: 'M', x0: 0, y0: 0 }, { material: 'M', x0: 3, y0: 1, group: 'HIDDEN@1' }]);
    const chunks = parseSceneChunks(doc, bin);
    assert.equal(mergeSceneChunks([chunks[0]]), chunks[0], 'a single chunk stays the scene.bin view');
    assert.equal(mergeSceneChunks([]), null);
    assert.equal(mergeSceneChunks(null), null);
    const merged = mergeSceneChunks(chunks);
    assert.equal(merged.position.length / 3, 8);
    assert.ok(merged.index instanceof Uint16Array);
    assert.deepEqual([...merged.index], [0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7]);
    assert.equal(merged.position[12], 3, 'the second quad keeps its board position');
    assert.equal(merged.normal[18], 127);
    assert.deepEqual([...merged.color.slice(16, 20)], [255, 255, 255, 255]);
    assert.deepEqual([...merged.uv1.slice(8, 12)], [0, 0, 0.5, 0]);
    assert.deepEqual([...chunks[1].index], [0, 1, 2, 0, 2, 3], 'the source chunk is not rewritten');
    assert.deepEqual(merged.bounds, [0, 0, 0, 4, 2, 0]);
    const big = new Float32Array(65535 * 3);
    const one = {
      material: 'M', lightmap: 0, group: '', bounds: null,
      position: big, uv: new Float32Array(65535 * 2), uv1: new Float32Array(65535 * 2),
      normal: new Int8Array(65535 * 4), color: new Uint8Array(65535 * 4), index: new Uint16Array([0, 0, 0]),
    };
    const extra = {
      material: 'M', lightmap: 0, group: 'HIDDEN@1', bounds: null,
      position: new Float32Array([9, 8, 7]), uv: new Float32Array(2), uv1: new Float32Array(2),
      normal: new Int8Array(4), color: new Uint8Array(4), index: new Uint16Array([0, 0, 0]),
    };
    const wide = mergeSceneChunks([one, extra]);
    assert.ok(wide.index instanceof Uint32Array, 'past 65535 vertices the index is 32-bit');
    assert.equal(wide.position.length / 3, 65536);
    assert.equal(wide.index[3], 65535);
    assert.equal(wide.position[65535 * 3], 9);
    assert.throws(() => mergeSceneChunks([{ ...chunks[0], material: 'Other' }, chunks[1]]), /mixes/);
  });

  test('splitSceneProps: a flat tile stays terrain, a standing island becomes its own props mesh', () => {
    // a merged chunk: quad A flat on the ground (z 0), quad B standing up (z 0..0.6)
    const quad = (z0, z1, x, y) => ({
      position: [x, y, z0, x + 1, y, z0, x + 1, y + 1, z0, x, y + 1, z1],
      uv: [0, 0, 1, 0, 1, 1, 0, 1], uv1: [0, 0, 1, 0, 1, 1, 0, 1],
      normal: [0, 0, 127, 0, 0, 0, 127, 0, 0, 0, 127, 0, 0, 0, 127, 0],
      color: [255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255],
      index: [0, 1, 2, 0, 2, 3],
    });
    const merge = (a, b) => {
      const nv = a.position.length / 3, off = (arr) => [...a[arr], ...b[arr]];
      return { material: 'M', lightmap: 0, group: '', bounds: null, position: off('position'), uv: off('uv'), uv1: off('uv1'), normal: off('normal'), color: off('color'), index: [...a.index, ...b.index.map((i) => i + nv)] };
    };
    const flat = quad(0, 0, 0, 0), tall = quad(0, 0.6, 3, 0);
    const r = splitSceneProps(merge(flat, tall), { minProps: 1 });
    assert.equal(r.propsCount, 2);
    assert.deepEqual([...r.ground.index], [0, 1, 2, 0, 2, 3], 'the flat tile is terrain');
    assert.deepEqual([...r.props.index], [0, 1, 2, 0, 2, 3]);
    assert.deepEqual([...r.props.position].map((v) => Math.round(v * 1000) / 1000), tall.position, 'the props part is compact: only its own vertices');
    assert.equal(r.props.position.length / 3, 4);
    // two flat quads (no standing island) stay one chunk — the merged mesh is returned as-is
    const same = merge(flat, quad(0, 0.05, 3, 0));
    assert.equal(splitSceneProps(same).ground, same);
    assert.equal(splitSceneProps(same).props, null);
    // a 2-triangle speck is not worth its own mesh (`minProps`)
    assert.ok(splitSceneProps(merge(flat, tall), { minProps: 1 }).props, 'a 2-tri prop splits when minProps allows it');
    assert.equal(splitSceneProps(merge(flat, tall)).props, null, 'but not by default: a 2-triangle speck is not a draw call');
    assert.equal(splitSceneProps(merge(flat, tall), { minProps: 3 }).props, null);
    assert.equal(splitSceneProps(null).ground, null);
  });

  test('sceneGroupRects / sceneGroupVisible: the official sub-graphics are the fields of the built areas', () => {
    const { doc, bin } = fakeScene(PARTS);
    const rects = sceneGroupRects(parseSceneChunks(doc, bin));
    assert.deepEqual(Object.keys(rects).sort(), ['HIDDEN@1', 'HIDDEN@2', 'HIDDEN@3']);
    assert.deepEqual(rects['HIDDEN@1'], [4, 9, 6, 10], 'union of the group\'s chunks');
    const shown = (areas) => Object.keys(rects).filter((g) => sceneGroupVisible(rects[g], areas)).sort();
    assert.deepEqual(shown(AREAS.normal), ['HIDDEN@1'], 'own field');
    assert.deepEqual(shown(AREAS.unite), ['HIDDEN@1', 'HIDDEN@2'], 'both normal fields');
    assert.deepEqual(shown(AREAS.boss), ['HIDDEN@3'], 'the boss field');
    assert.deepEqual(shown(AREAS.all), ['HIDDEN@1', 'HIDDEN@2', 'HIDDEN@3']);
    assert.equal(sceneGroupVisible(null, AREAS.normal), true, 'a part without bounds is shown');
  });

  test('scene IDB cache keys follow the manifest content hash (a re-extracted scene never reuses old bytes)', () => {
  const h = '0123456789abcdef';
  assert.equal(urlHashOf(`/assets/~${h}/local/scene/act2autochess_m04/scene.json`), h);
  assert.equal(urlHashOf('/assets/local/scene/act2autochess_m04/scene.json'), null);
  assert.equal(sceneCacheKey('/scene/act2autochess_m04/meta', `/assets/~${h}/local/scene/act2autochess_m04/scene.json`), `/scene/act2autochess_m04/meta?h=${h}`);
  assert.equal(sceneCacheKey('/scene/act2autochess_m04/meta', '/assets/local/scene/act2autochess_m04/scene.json'), '/scene/act2autochess_m04/meta');
});

test('loadScenePack: scene.json + scene.bin + lightmap pages + textures through the store; null when not listed or malformed', async () => {
    resetBoardPack();
    const { doc, bin } = fakeScene(PARTS);
    const group = sceneGroup('act2autochess_m02');
    const urls = { [`${group}|scene`]: '/s/scene.json', [`${group}|bin`]: '/s/scene.bin', [`${group}|lm0`]: '/s/lm0.webp', [`${SCENE_TEX_GROUP}|TX_A`]: '/t/TX_A.webp' };
    const seen = [];
    const store = { local: async () => ({ groups: {} }), localUrl: (g, n) => urls[`${g}|${n}`] || null, image: async (u) => { seen.push(u); return { width: 8, height: 8 }; } };
    const original = globalThis.fetch;
    let json = doc;
    globalThis.fetch = async (u) => (u === '/s/scene.json' ? { ok: true, json: async () => json } : u === '/s/scene.bin' ? { ok: true, arrayBuffer: async () => bin } : { ok: false });
    try {
      assert.equal(await sceneListed(store, 'act2autochess_m02'), true);
      assert.equal(await sceneListed(store, 'act2autochess_m01'), false);
      assert.equal(await loadScenePack(store, 'act2autochess_m01'), null, 'not extracted');
      const pack = await loadScenePack(store, 'act2autochess_m02');
      assert.equal(pack.chunks.length, PARTS.length);
      assert.deepEqual(seen.sort(), ['/s/lm0.webp', '/t/TX_A.webp']);
      assert.ok(pack.images.tex.TX_A && pack.images.lm[0]);
      assert.deepEqual(Object.keys(pack.groups).sort(), ['HIDDEN@1', 'HIDDEN@2', 'HIDDEN@3']);
      assert.equal(await loadScenePack(store, 'act2autochess_m02'), pack, 'cached');
      resetBoardPack();
      json = { ...doc, version: SCENE_VERSION + 1 };
      assert.equal(await loadScenePack(store, 'act2autochess_m02'), null, 'unknown version → the procedural board');
      json = doc;
      assert.ok(await loadScenePack(store, 'act2autochess_m02'), 'a failed load is not cached');
      assert.equal(await loadScenePack(null, 'act2autochess_m02').catch(() => 'threw'), await loadScenePack(store, 'act2autochess_m02'), 'cached per stage');
    } finally { globalThis.fetch = original; resetBoardPack(); }
  });

  test('loadScenePack: a native ACT3 stage composes its three sub-prefabs at the region origins', async () => {
    resetBoardPack();
    const stage = {
      id: 'act3autochess_m01', layout: 'multiRegion',
      regions: [
        { id: 'solo.bottom-left', source: { crop: 'sub_01', origin: { row: 0, col: 0 } }, battleRect: { r0: 2, r1: 5, c0: 0, c1: 10 } },
        { id: 'solo.bottom-right', source: { crop: 'sub_01', origin: { row: 0, col: 35 } }, battleRect: { r0: 2, r1: 5, c0: 35, c1: 45 } },
        { id: 'solo.top-left', source: { crop: 'sub_01', origin: { row: 29, col: 0 } }, battleRect: { r0: 31, r1: 34, c0: 0, c1: 10 } },
        { id: 'solo.top-right', source: { crop: 'sub_01', origin: { row: 29, col: 35 } }, battleRect: { r0: 31, r1: 34, c0: 35, c1: 45 } },
        { id: 'duo.mid-left.L', source: { crop: 'sub_03', origin: { row: 15, col: 0 } }, battleRect: { r0: 17, r1: 20, c0: 0, c1: 10 } },
        { id: 'duo.mid-right.L', source: { crop: 'sub_03', origin: { row: 15, col: 34 } }, battleRect: { r0: 17, r1: 20, c0: 34, c1: 44 } },
        { id: 'boss.center.L', source: { crop: 'sub_02', origin: { row: 8, col: 17 } }, battleRect: { r0: 9, r1: 12, c0: 17, c1: 27 } },
      ],
    };
    const base = fakeScene(PARTS);
    const ids = ['sub_01', 'sub_02', 'sub_03'].map((slot) => `act3autochess_m01_${slot}`);
    const docs = new Map(ids.map((id) => [id, { ...base.doc, stage: id, origin: { source: 'prefab root Transform', board: [0, 0, 0] } }]));
    const urls = {};
    for (const id of ids) {
      urls[`${sceneGroup(id)}|scene`] = `/s/${id}.json`;
      urls[`${sceneGroup(id)}|bin`] = `/b/${id}.bin`;
      urls[`${sceneGroup(id)}|lm0`] = `/lm/${id}.webp`;
    }
    urls[`${SCENE_TEX_GROUP}|TX_A`] = '/t/TX_A.webp';
    const fetched = [];
    const store = { local: async () => ({ groups: {} }), localUrl: (g, n) => urls[`${g}|${n}`] || null, image: async () => ({ width: 8, height: 8 }) };
    const original = globalThis.fetch;
    globalThis.fetch = async (u) => {
      fetched.push(u);
      const id = ids.find((x) => u === `/s/${x}.json`);
      if (id) return { ok: true, json: async () => docs.get(id) };
      const b = ids.find((x) => u === `/b/${x}.bin`);
      if (b) return { ok: true, arrayBuffer: async () => base.bin };
      return { ok: false };
    };
    try {
      assert.equal(await loadScenePack(store, 'act3autochess_m01'), null, 'the old single scene is never loaded without a native stage');
      const pack = await loadScenePack(store, 'act3autochess_m01', stage);
      assert.ok(pack, 'composed from the three prefabs');
      assert.equal(pack.instances.length, 7, 'four solo corners, two duo fields and the boss field');
      assert.equal(Object.keys(pack.instanceRects).length, 7);
      assert.equal(pack.chunks.length, 7 * PARTS.length, 'every instance contributes its prefab chunks');
      assert.equal(pack.doc.lightmaps, 3, 'one lightmap page per prefab');
      assert.ok(pack.doc.materials['sub_01:M'] && pack.doc.materials['sub_03:W'], 'materials are namespaced by prefab');
      const bottomRight = pack.chunks.find((c) => c.group === 'sub_01:0:35');
      assert.equal(bottomRight.material, 'sub_01:M');
      assert.equal(bottomRight.position[0], PARTS[0].x0 + 35, 'placed at the region origin column');
      assert.equal(bottomRight.position[1], PARTS[0].y0 + 0, 'placed at the region origin row');
      const topLeft = pack.chunks.find((c) => c.group === 'sub_01:29:0');
      assert.equal(topLeft.position[1], PARTS[0].y0 + 29, 'placed at the region origin row');
      assert.equal([...pack.chunks].find((c) => c.group === 'sub_02:8:17').lightmap, 1, 'its lightmap page follows the prefab');
      assert.ok(!fetched.some((u) => u.includes('/s/act3autochess_m01.json')), 'the pre-native 19×21 scene is not fetched');
    } finally { globalThis.fetch = original; resetBoardPack(); }
  });
});

describe('scene materials', () => {
  test('sceneBlend: alpha test / blend by the Unity keywords', () => {
    assert.equal(sceneBlend({ keywords: ['_NORMALMAP'] }), 'opaque');
    assert.equal(sceneBlend({ keywords: ['_ALPHATEST_ON'] }), 'cutout');
    assert.equal(sceneBlend({ keywords: ['_ALPHABLEND_ON', '_EMISSION'] }), 'blend');
    assert.equal(sceneBlend(null), 'opaque');
  });

  test('opaque and cutout scene materials write alpha 1; only blend keeps the albedo alpha', () => {
    const focus = focusUniforms(THREE);
    const map = new THREE.Texture();
    const ice = sceneMaterial(THREE, {
      map,
      info: { shader: 'Torappu/Scene/Standard-Ice', keywords: ['_EMISSION', '_METALLICGLOSSMAP', '_NORMALMAP'] },
    }, focus);
    const cutout = sceneMaterial(THREE, {
      map,
      info: { keywords: ['_ALPHATEST_ON'], floats: { _Cutoff: 0.5 } },
    }, focus);
    const blend = sceneMaterial(THREE, { map, info: { keywords: ['_ALPHABLEND_ON'] } }, focus);
    const premul = sceneMaterial(THREE, { map, info: { keywords: ['_ALPHAPREMULTIPLY_ON'] } }, focus);
    assert.equal(ice.defines.SCENE_BLEND, undefined);
    assert.equal(cutout.defines.SCENE_BLEND, undefined);
    assert.equal(ice.transparent, false);
    assert.equal(cutout.transparent, false);
    assert.equal(ice.uniforms.uCutoff.value, 0, 'opaque does not discard a zero albedo alpha');
    assert.equal(cutout.uniforms.uCutoff.value, 0.5);
    assert.equal(blend.defines.SCENE_BLEND, 1);
    assert.equal(premul.defines.SCENE_BLEND, 1);
    assert.equal(blend.transparent, true);
    assert.equal(premul.transparent, true);
    const src = ice.fragmentShader;
    assert.equal(src, cutout.fragmentShader);
    assert.equal(src, blend.fragmentShader);
    assert.ok(src.includes('float outAlpha = 1.0;'));
    assert.ok(src.includes('#ifdef SCENE_BLEND'));
    assert.ok(src.includes('outAlpha = a.a;'));
    assert.ok(src.includes('gl_FragColor = vec4(c * focusMask(vWorld.xy), outAlpha);'));
    assert.ok(!src.includes('gl_FragColor = vec4(c * focusMask(vWorld.xy), a.a);'));
    const discardAt = src.indexOf('if (a.a < uCutoff) discard;');
    const writeAt = src.indexOf('float outAlpha = 1.0;');
    assert.ok(discardAt >= 0 && discardAt < writeAt, 'cutout still discards before the opaque write');
  });

  test('sceneMaterial: display-space tint, lightmap range by encoding, key light, cutoff; reflection/PBS/env', () => {
    const focus = focusUniforms(THREE);
    const map = new THREE.Texture(), lm = new THREE.Texture();
    const info = { keywords: ['_ALPHATEST_ON'], colors: { _Color: [0.5, 1, 1, 1] }, floats: { _Cutoff: 0.4, _ShadowStrength: 0.9 } };
    const light = { dir: [0, 0, 2], color: [1, 0.5, 1], intensity: 1.1 };
    const m = sceneMaterial(THREE, { map, lightMap: lm, info, lightRange: 3, lightEncoding: 'gamma', light }, focus);
    assert.equal(m.uniforms.uMap.value, map);
    assert.equal(m.uniforms.uLm.value, lm);
    assert.equal(m.uniforms.uColor.value.x, 0.5, 'the tint multiplies display values, as in the gamma-space client');
    assert.equal(m.uniforms.uCutoff.value, 0.4);
    assert.equal(m.uniforms.uShadow, undefined, '_ShadowStrength scales the realtime shadow map only: the baked shadow is used whole');
    assert.ok(/shade = lm\.a;/.test(m.fragmentShader));
    assert.equal(m.uniforms.uLmScale.value, 3 * SCENE_LIGHT.indirect);
    assert.deepEqual(m.uniforms.uLightDir.value.toArray(), [0, 0, 1], 'normalised');
    assert.ok(Math.abs(m.uniforms.uLightColor.value.x - 1.1 * SCENE_LIGHT.direct) < 1e-6);
    assert.ok(Math.abs(m.uniforms.uLightColor.value.y - 0.55 * SCENE_LIGHT.direct) < 1e-6, 'the light colour is not linearised');
    assert.equal(m.uniforms.uFocus, focus.uFocus, 'the shared focus falloff');
    assert.equal(m.transparent, false);
    assert.ok(m.defines.SCENE_MAP && m.defines.SCENE_LM && !m.defines.SCENE_LM_V1);
    assert.ok(!m.defines.SCENE_PBS && !m.defines.SCENE_NORMAL && !m.defines.SCENE_GLOSS && !m.defines.SCENE_EMIS, 'no reflection atlas → the plain sum, and no emission without the keyword');
    assert.equal(m.uniforms.uEnvScale.value, 0);
    // with the scene's reflection: the client's BRDF, its maps and the material's surface values
    const env = new THREE.CubeTexture(), nrm = new THREE.Texture(), gloss = new THREE.Texture();
    const surf = { ...info, floats: { ...info.floats, _BumpScale: 0.5, _Metallic: 0.25, _Glossiness: 0.3, _GlossMapScale: 0.8 } };
    const full = sceneMaterial(THREE, { map, lightMap: lm, info: surf, lightRange: 3, lightEncoding: 'gamma', light, env, envRange: 1.5, normalMap: nrm, glossMap: gloss }, focus);
    assert.ok(full.defines.SCENE_PBS && full.defines.SCENE_NORMAL && full.defines.SCENE_GLOSS);
    assert.equal(full.uniforms.uEnv.value, env);
    assert.equal(full.uniforms.uEnvScale.value, 1.5);
    assert.equal(full.uniforms.uNormal.value, nrm);
    assert.equal(full.uniforms.uGlossMap.value, gloss);
    assert.deepEqual(full.uniforms.uSurface.value.toArray(), [0.5, 0.25, 0.8], "bump scale, metallic, the gloss map's scale");
    const flat = sceneMaterial(THREE, { map, info: surf, env, light }, focus);
    assert.ok(flat.defines.SCENE_PBS && !flat.defines.SCENE_NORMAL && !flat.defines.SCENE_GLOSS);
    assert.deepEqual(flat.uniforms.uSurface.value.toArray(), [0.5, 0.25, 0.3], 'without a gloss map: _Metallic / _Glossiness');
    for (const term of ['0.779083729', '0.220916301', 'textureLod(uEnv', '0.28 * r2 * rough']) assert.ok(full.fragmentShader.includes(term), term);
    assert.equal(sceneEnvTexture(THREE, {}, { size: 128, mips: 8 }), null, 'no DOM canvas (Node) → no reflection');
    // a scene extracted before lightEncoding: the page holds (L / 8)^(1/2.2), read back in the shader
    const old = sceneMaterial(THREE, { map, lightMap: lm, info, lightRange: 8, light }, focus);
    assert.ok(old.defines.SCENE_LM_V1);
    assert.ok(Math.abs(old.uniforms.uLmScale.value - 8 ** (1 / 2.2) * SCENE_LIGHT.indirect) < 1e-9);
    const bare = sceneMaterial(THREE, { info: { keywords: ['_ALPHABLEND_ON'] } }, focus);
    assert.equal(bare.uniforms.uLmScale.value, 0);
    assert.equal(bare.uniforms.uAmbient.value, SCENE_LIGHT.ambient);
    assert.equal(bare.uniforms.uCutoff.value, 0);
    assert.equal(bare.transparent, true);
    assert.equal(bare.depthWrite, false);
    assert.ok(!bare.defines.SCENE_MAP && !bare.defines.SCENE_LM && !bare.defines.SCENE_EMIS);
    assert.ok(!full.defines.SCENE_EMIS && !flat.defines.SCENE_EMIS && !old.defines.SCENE_EMIS);
    const w = sceneWaterMaterial(THREE, {}, focus, { colors: { _DeepWaterColor: [0, 0.27, 0.4, 0.67] } });
    assert.deepEqual(w.uniforms.uDeep.value.toArray(), [0, 0.27, 0.4, 0.67]);
    assert.equal(w.transparent, true);
    assert.ok(!w.defines.WATER_MAPS, 'no water maps: a flat tint');
  });

  test('emission is the client add after the BRDF, and only when the keyword and the map are both present', () => {
    const focus = focusUniforms(THREE);
    const map = new THREE.Texture();
    const emis = new THREE.Texture();
    const env = new THREE.CubeTexture();
    const info = { keywords: ['_EMISSION'], colors: { _Color: [1, 1, 1, 1], _EmissionColor: [1, 0.6, 0.2, 1] } };
    const on = sceneMaterial(THREE, { map, emissionMap: emis, info, env }, focus);
    assert.equal(on.defines.SCENE_EMIS, 1);
    assert.equal(on.defines.SCENE_PBS, 1);
    assert.equal(on.uniforms.uEmissionMap.value, emis);
    assert.deepEqual(on.uniforms.uEmissionColor.value.toArray(), [1, 0.6, 0.2]);
    const src = on.fragmentShader;
    const add = src.indexOf('lit += toDisplay(texture2D(uEmissionMap, vUv).rgb) * uEmissionColor;');
    const clampAt = src.indexOf('clamp(lit, 0.0, 1.0)');
    const brdf = src.indexOf('0.779083729');
    assert.ok(brdf >= 0 && add > brdf && clampAt > add, 'added in display space after the BRDF and before the clamp');
    assert.ok(src.includes('vec3 lit = a.rgb * (light + uLightColor * max(dot(n, uLightDir), 0.0) * shade);'));
    assert.ok(!src.includes('uEmissionMap, vUv).rgb) * a.rgb'), 'not multiplied by albedo');
    const floor = sceneMaterial(THREE, {
      map, emissionMap: emis, env,
      info: { keywords: ['_NORMALMAP', '_METALLICGLOSSMAP'], colors: { _EmissionColor: [1, 1, 1, 1] } },
    }, focus);
    assert.ok(!floor.defines.SCENE_EMIS, 'a map without _EMISSION stays unlit');
    assert.equal(floor.uniforms.uEmissionMap.value, null);
    const missing = sceneMaterial(THREE, { map, info, env }, focus);
    assert.ok(!missing.defines.SCENE_EMIS, 'keyword on, map missing');
    const black = sceneMaterial(THREE, { map, emissionMap: emis, info: { keywords: ['_EMISSION'] } }, focus);
    assert.equal(black.defines.SCENE_EMIS, 1);
    assert.deepEqual(black.uniforms.uEmissionColor.value.toArray(), [0, 0, 0], 'Unity default _EmissionColor is black');
    const plain = sceneMaterial(THREE, { map, info: { keywords: [] } }, focus);
    assert.ok(!plain.defines.SCENE_EMIS);
    assert.ok(plain.fragmentShader.includes('0.779083729'));
    assert.ok(plain.fragmentShader.includes('0.220916301'));
  });

  test('DynamicWaterTile helper chunks are excluded from surface water and never drawn over an official scene', () => {
    const info = { shader: 'Torappu/Scene/DynamicWaterTile', kind: 'water', colors: {}, floats: {}, textures: {} };
    assert.equal(isSceneWater(info, 'MT_Dosshore_UI'), false, 'the helper tile mesh is not a water surface');
    assert.equal(isSceneWater({ shader: 'Torappu/Scene/StylizedWater' }, 'MT_AutochessSand_water'), true);
    const board = new BoardScene(THREE, fakePack(), { renderer: stubRenderer() });
    const { doc, bin } = fakeScene([
      { material: 'M', x0: 4, y0: 9, group: 'HIDDEN@1' },
      { material: 'D', x0: 5, y0: 9, group: 'HIDDEN@1', lightmap: -1 },
    ]);
    doc.materials.D = info;
    const chunks = parseSceneChunks(doc, bin);
    board.setScenePack(stages.act2autochess_m02.id, { key: 'decal', stage: stages.act2autochess_m02.id, doc, chunks, groups: sceneGroupRects(chunks), images: { tex: {}, lm: [] } });
    board.setStage(stages.act2autochess_m02);
    assert.equal(sceneMeshes(board).length, 1, 'only the normal terrain chunk is drawn');
    assert.equal(board.sceneWater.length, 0, 'no DynamicWaterTile material is created');
    board.destroy();
  });
});

describe('BoardScene with an official scene (stub renderer)', () => {
  const stage = stages.act2autochess_m02;

  test('the scene replaces the procedural tiles and background; devices, gates, edges and terrain stay', () => {
    const board = new BoardScene(THREE, fakePack(), { renderer: stubRenderer() });
    board.setStage(stage);
    assert.ok(board.meshes.board && board.meshes.bg, 'procedural board first');
    assert.equal(board.official, null);
    assert.equal(board.setScenePack(stage.id, fakeScenePack()), true);
    assert.ok(board.official, 'official scene on');
    assert.ok(!board.meshes.board && !board.meshes.glass && !board.meshes.decal && !board.meshes.pipe && !board.meshes.bg && !board.meshes.bgShadow);
    // the official scene gets no cyan field-edge strips (their additive colour saturates to white over the bright
    // official scenes - the owner's 白线); the procedural board still does
    assert.ok(!board.meshes.edges, 'no field-edge strips on an official scene');
    assert.ok(board.meshes.crates && board.meshes.mire, Object.keys(board.meshes).join());
    const meshes = sceneMeshes(board);
    assert.equal(meshes.length, 3, 'base + the left field: the two M quads share one mesh');
    assert.deepEqual(meshes.map((m) => m.geometry.getAttribute('position').count).sort((a, b) => a - b), [4, 4, 8]);
    const xs = meshes.flatMap((m) => {
      const a = m.geometry.getAttribute('position').array;
      const out = [];
      for (let i = 0; i < a.length; i += 3) out.push(a[i]);
      return out;
    });
    assert.ok(xs.includes(9) && xs.includes(4), 'base and the left field');
    assert.ok(!xs.includes(16) && !xs.includes(11), 'the right field and the boss field stay out');
    for (const m of meshes) {
      assert.ok(m.geometry.getAttribute('aLm') && m.geometry.getAttribute('aColor').normalized && m.geometry.getAttribute('normal').normalized);
      assert.equal(m.castShadow, false, 'the terrain does not re-cast its baked shadow (only props cast)');
      assert.equal(m.receiveShadow, true, 'and receives them (official AO / cast shadows)');
    }
    const water = meshes.find((m) => m.material.uniforms.uDeep);
    assert.ok(water && water.material.transparent);
    board.resize(1280, 720, 1);
    board.render(presetCamera('normal', { width: 1280, height: 720 }), 2.5);
    assert.equal(water.material.uniforms.uTime.value, 2.5, 'water animates');
    board.destroy();
  });

  test('the scene\'s fields follow the built areas; materials and textures are reused across rebuilds', () => {
    const board = new BoardScene(THREE, fakePack(), { renderer: stubRenderer() });
    const pack = fakeScenePack();
    board.setScenePack(stage.id, pack);
    board.setStage(stage);
    const lit = sceneMeshes(board).find((m) => m.material.uniforms.uMap).material;
    assert.equal(lit.uniforms.uMap.value.colorSpace, THREE.SRGBColorSpace);
    assert.equal(lit.uniforms.uLm.value.colorSpace, THREE.NoColorSpace);
    board.setArea(AREAS.boss);
    assert.equal(sceneMeshes(board).length, 2, 'base + the boss field, the two M quads merged');
    board.setArea(AREAS.unite);
    assert.equal(sceneMeshes(board).length, 3, 'base + both normal fields: M merged, water, cutout');
    assert.equal(sceneMeshes(board).find((m) => m.material.uniforms.uMap).material, lit, 'same material object');
    assert.equal(board.sceneRes.size, 1);
    board.destroy();
    assert.equal(board.sceneRes.size, 0, 'scene resources disposed');
  });

  test('#569: the device slabs stay drawn on an official scene (the procedural board is gone); a stage without slabs adds nothing', () => {
    const board = new BoardScene(THREE, fakePack(), { renderer: stubRenderer() });
    const m03 = stages.act1autochess_m03;
    board.setScenePack(m03.id, fakeScenePack());
    board.setStage(m03);
    assert.ok(board.official && !board.meshes.board, 'the scene replaces the board');
    assert.ok(board.meshes.raised, 'the 射击台 slabs beside the blue gate stay');
    assert.equal(board.meshes.raised.geometry.getAttribute('position').count, board.board.buckets.raised.vertexCount);
    assert.equal(board.meshes.raised.material, board.mat.board, 'drawn like the procedural board');
    assert.equal(board.setScenePack(m03.id, null), true);
    assert.ok(board.meshes.board && !board.meshes.raised, 'without the scene the board draws them itself');
    board.setScenePack(stage.id, fakeScenePack());
    board.setStage(stage);
    assert.ok(board.official && !board.meshes.raised && !board.meshes.raisedDecal, `${stage.id}: no slab devices`);
    board.destroy();
  });

  test('another stage, or dropping the scene, shows the procedural board again', () => {
    const board = new BoardScene(THREE, fakePack(), { renderer: stubRenderer() });
    board.setScenePack(stage.id, fakeScenePack());
    board.setStage(stages.act2autochess_m01);
    assert.equal(board.official, null);
    assert.ok(board.meshes.board && board.meshes.bg && !sceneMeshes(board).length, 'a stage without a scene');
    board.setStage(stage);
    assert.ok(board.official && !board.meshes.board);
    assert.equal(board.setScenePack(stage.id, null), true);
    assert.equal(board.official, null);
    assert.ok(board.meshes.board && board.meshes.bg && !sceneMeshes(board).length);
    assert.equal(board.setScenePack(stage.id, null), false, 'nothing to drop');
    assert.equal(board.setScenePack('', fakeScenePack()), false);
    board.destroy();
  });

  test('_buildApron: the sand theme lays a sand blend band outside the play area; the metal theme has none', () => {
    const board = new BoardScene(THREE, fakePack(), { renderer: stubRenderer() });
    const { doc, bin } = fakeScene([{ material: 'M', x0: 4, y0: 9, group: 'HIDDEN@1' }]);
    doc.materials.M.map = 'TX_AutochessSand_A';
    const chunks = parseSceneChunks(doc, bin);
    const img = { width: 4, height: 4 };
    board.setScenePack(stage.id, { key: 'apron', stage: stage.id, doc, chunks, groups: sceneGroupRects(chunks), images: { tex: { TX_AutochessSand_A: img }, lm: [img] } });
    board.setStage(stage);
    assert.equal(board.theme, SCENE_THEMES.sand, 'the sand theme is picked from the doc albedo');
    const apron = board.meshes.apron;
    assert.ok(apron && apron.geometry.getAttribute('position').count > 0, 'the blend band is built');
    assert.ok(apron.material.transparent && apron.material.vertexColors, 'a soft, vertex-alpha blend');
    assert.equal(apron.geometry.getAttribute('color').itemSize, 4, 'per-vertex alpha');
    assert.equal(apron.geometry.getAttribute('normal').getZ(0), 1, 'flat, facing up');
    const pos = apron.geometry.getAttribute('position');
    const col = apron.geometry.getAttribute('color');
    const area = board.area;
    let maxA = 0, minA = 1;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i);
      for (const a of area) {
        const inside = x > a.c0 - 0.5 && x < a.c1 + 0.5 && y > a.r0 - 0.5 && y < a.r1 + 0.5;
        assert.ok(!inside, `apron vertex ${x},${y} inside the play rect ${JSON.stringify(a)}`);
      }
      maxA = Math.max(maxA, col.getW(i)); minA = Math.min(minA, col.getW(i));
    }
    assert.ok(maxA > 0.1 && maxA <= 1 && minA < 0.05, `alpha fades from the field edge (${maxA}) outward to 0 (${minA})`);
    // a theme without an apron builds none (the metal / procedural regression baseline)
    const b2 = new BoardScene(THREE, fakePack(), { renderer: stubRenderer() });
    b2.setScenePack(stage.id, { key: 'noapron', stage: stage.id, doc: { ...doc, materials: { M: { ...doc.materials.M, map: 'TX_Syracuse_metro_D' } } }, chunks, groups: sceneGroupRects(chunks), images: { tex: { TX_Syracuse_metro_D: img }, lm: [img] } });
    b2.setStage(stage);
    assert.equal(b2.theme, SCENE_THEMES.city);
    assert.equal(b2.meshes.apron, undefined, 'no apron for a theme without the layout');
    board.destroy(); b2.destroy();
  });

  test('no theme raises 高台 blocks; the device slabs keep the procedural board material', () => {
    const board = new BoardScene(THREE, fakePack(), { renderer: stubRenderer() });
    const { doc, bin } = fakeScene([{ material: 'M', x0: 4, y0: 9, group: 'HIDDEN@1' }]);
    doc.materials.M.map = 'TX_AutochessSand_A';
    const chunks = parseSceneChunks(doc, bin);
    const img = { width: 4, height: 4 };
    board.setScenePack(stage.id, { key: 'plat', stage: stage.id, doc, chunks, groups: sceneGroupRects(chunks), images: { tex: { TX_AutochessSand_A: img, TX_AutochessSand_sand_A: img }, lm: [img] } });
    board.setStage(stage);
    assert.equal(board.theme, SCENE_THEMES.sand, 'the sand theme is picked from the doc albedo');
    assert.equal(board.meshes.platforms, undefined, 'no platform blocks are built');
    board.destroy();
  });

  test('a scene\'s standing props split out of its terrain: the terrain does not cast, the props do', () => {
    const board = new BoardScene(THREE, fakePack(), { renderer: stubRenderer(), propSplit: { minProps: 1 } });
    const { doc, bin } = fakeScene([{ material: 'M', x0: 4, y0: 9, group: 'HIDDEN@1' }, { material: 'M', x0: 6, y0: 9, top: 0.6, group: 'HIDDEN@1' }]);
    const chunks = parseSceneChunks(doc, bin);
    board.setScenePack(stage.id, { key: 'props', stage: stage.id, doc, chunks, groups: sceneGroupRects(chunks), images: { tex: {}, lm: [] } });
    board.setStage(stage);
    const meshes = sceneMeshes(board);
    assert.equal(meshes.length, 2, 'the flat tile stays terrain, the standing quad splits out');
    assert.deepEqual(meshes.map((m) => m.castShadow).sort(), [false, true], 'terrain does not cast, props do');
    assert.ok(meshes.every((m) => m.receiveShadow), 'everything receives');
    let verts = 0; for (const m of meshes) verts += m.geometry.getAttribute('position').count;
    assert.equal(verts, 8, 'each shown vertex lives in exactly one mesh');
    board.destroy();
  });

  test('a different lightmap page stays its own mesh; water pages share one', () => {
    const board = new BoardScene(THREE, fakePack(), { renderer: stubRenderer() });
    const parts = [
      { material: 'M', x0: 4, y0: 9, lightmap: 0, group: 'HIDDEN@1' },
      { material: 'M', x0: 9, y0: 15, lightmap: 1 },
      { material: 'W', x0: 5, y0: 9, lightmap: 0, group: 'HIDDEN@1' },
      { material: 'W', x0: 6, y0: 9, lightmap: 1, group: 'HIDDEN@1' },
    ];
    const { doc, bin } = fakeScene(parts);
    const chunks = parseSceneChunks(doc, bin);
    board.setScenePack(stage.id, { key: 'split', stage: stage.id, doc, chunks, groups: sceneGroupRects(chunks), images: { tex: {}, lm: [] } });
    board.setStage(stage);
    const meshes = sceneMeshes(board);
    assert.equal(meshes.length, 3, 'M|0, M|1, and one water mesh');
    const water = meshes.filter((m) => m.material.uniforms.uDeep);
    assert.equal(water.length, 1);
    assert.equal(water[0].geometry.getAttribute('position').count, 8, 'both water quads');
    assert.equal(board.sceneWater.length, 1);
    board.destroy();
  });

  test('a scene material loads normal / gloss maps into the linear data set; reflection drives the PBS path', () => {
    const board = new BoardScene(THREE, fakePack(), { renderer: stubRenderer() });
    const { doc, bin } = fakeScene([{ material: 'N', x0: 4, y0: 9, group: 'HIDDEN@1' }]);
    doc.materials.N = {
      shader: 'Torappu/Scene/StandardRealtimeShadow', keywords: ['_NORMALMAP', '_METALLICGLOSSMAP'],
      colors: { _Color: [1, 1, 1, 1] }, floats: { _ShadowStrength: 0.9 }, textures: {},
      kind: 'lit', map: 'TX_A', normalMap: 'TX_N', glossMap: 'TX_M',
    };
    const chunks = parseSceneChunks(doc, bin);
    const img = { width: 4, height: 4 };
    const pack = { key: 'maps', stage: stage.id, doc, chunks, groups: sceneGroupRects(chunks), images: { tex: { TX_A: img }, data: { TX_N: img, TX_M: img }, lm: [img] } };
    board.setScenePack(stage.id, pack);
    board.setStage(stage);
    const mesh = sceneMeshes(board)[0];
    assert.equal(mesh.material.uniforms.uMap.value.colorSpace, THREE.SRGBColorSpace, 'albedo stays sRGB');
    const res = board.sceneRes.get(pack.key);
    assert.equal(res.data.TX_N.colorSpace, THREE.NoColorSpace, 'a normal map is a linear data map');
    assert.equal(res.data.TX_M.colorSpace, THREE.NoColorSpace, 'so is the gloss map');
    assert.equal(res.env, null, 'no reflection atlas on this pack');
    assert.ok(!mesh.material.defines.SCENE_PBS && !mesh.material.defines.SCENE_NORMAL && !mesh.material.defines.SCENE_GLOSS, 'no env → plain sum');
    assert.equal(mesh.material.uniforms.uNormal.value, null, 'the PBS maps are attached only with reflection');
    assert.equal(mesh.geometry.getAttribute('tangent'), undefined, 'tangents are derived in the fragment shader');
    board.destroy();
  });

  test('a scene whose chunks are all hidden parts of other areas keeps the procedural board', () => {
    const board = new BoardScene(THREE, fakePack(), { renderer: stubRenderer() });
    const { doc, bin } = fakeScene([{ material: 'M', x0: 10, y0: 3, group: 'HIDDEN@3' }]);
    const chunks = parseSceneChunks(doc, bin);
    board.setScenePack(stage.id, { key: 'k2', stage: stage.id, doc, chunks, groups: sceneGroupRects(chunks), images: { tex: {}, lm: [] } });
    board.setStage(stage);
    assert.equal(board.official, null);
    assert.ok(board.meshes.board && board.meshes.bg);
    board.destroy();
  });
});

describe('extracted scenes (when scene bundles were extracted here)', { skip: !extractedScenesCurrent && 'no current scene extraction on this machine (re-run node tools/setup.mjs --scenes)' }, () => {
  const groups = manifest?.groups || {};
  const file = (p) => path.join(ROOT, 'public', p.replace(/^\//, ''));

  for (const g of Object.keys(groups).filter((k) => k.startsWith('scene/act'))) {
    test(`${g}: scene.json records fit scene.bin; lightmap pages and textures are listed and on disk`, { skip: !existsSync(file(groups[g].scene?.path || '/x')) && 'files not on this machine' }, () => {
      const doc = JSON.parse(readFileSync(file(groups[g].scene.path), 'utf8'));
      const bin = readFileSync(file(groups[g].bin.path));
      assert.equal(doc.version, SCENE_VERSION);
      assert.equal(`scene/${doc.stage}`, g);
      assert.equal(doc.binBytes, bin.length);
      const chunks = parseSceneChunks(doc, bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.length));
      assert.ok(chunks && chunks.length === doc.chunks.length && chunks.length > 0);
      assert.ok(chunks.some((c) => !c.group), 'a base part');
      for (const c of chunks) {
        let max = 0;
        for (const i of c.index) if (i > max) max = i;
        assert.ok(max < c.position.length / 3, 'indices in range');
        assert.ok(doc.materials[c.material], `material ${c.material}`);
        if (c.lightmap >= 0) assert.ok(c.lightmap < doc.lightmaps && groups[g][`lm${c.lightmap}`], `lightmap page ${c.lightmap}`);
      }
      for (const m of Object.values(doc.materials)) {
        for (const k of ['map', 'normalMap', 'metalGlossMap', 'emissionMap']) if (m[k]) assert.ok(groups[SCENE_TEX_GROUP]?.[m[k]], `${k} ${m[k]}`);
      }
      const L = doc.light;
      assert.ok(L && Math.abs(Math.hypot(...L.dir) - 1) < 1e-3 && L.dir[2] > 0, 'the key light shines down on the board');
    });
  }

  test('the derived normal / roughness maps are on disk and well formed', { skip: !groups[SCENE_TEX_GROUP]?.TX_AutochessSand_N_rgb && 'no derived scene maps' }, () => {
    const g = groups[SCENE_TEX_GROUP];
    const nPath = file(g.TX_AutochessSand_N_rgb.path.replace(/\.webp$/, '.png'));
    if (!existsSync(nPath)) return;   // listed but the files were cleaned off this machine
    const n = decodePng(readFileSync(nPath));
    let z = 0, count = 0;
    for (let i = 2; i < n.rgba.length; i += 4 * 97) { z += n.rgba[i]; count++; }
    assert.ok(z / count > 200, `mean normal Z ${z / count} (a DXT5nm map decoded as BC5 stays near 128: re-extract the scene)`);
    const r = decodePng(readFileSync(file(g.TX_AutochessSand_M_rough.path.replace(/\.webp$/, '.png'))));
    assert.equal(r.rgba[0], 255, 'R = 1');
    assert.equal(r.rgba[2], 0, 'B = 0 (metalness)');
  });

  test('each built area is one mesh per material and lightmap, with every shown vertex and no switched-off part', () => {
    const views = [['normal', AREAS.normal], ['boss', AREAS.boss], ['unite', AREAS.unite]];
    for (const g of Object.keys(groups).filter((k) => k.startsWith('scene/act'))) {
      // a 规程 stage's `_sub_0n` groups are pieces of the composed scene, not standalone stage scenes
      if (/_sub_\d+$/.test(g)) continue;
      if (!existsSync(file(groups[g].scene?.path || '/x'))) continue;
      const doc = JSON.parse(readFileSync(file(groups[g].scene.path), 'utf8'));
      const bin = readFileSync(file(groups[g].bin.path));
      const chunks = parseSceneChunks(doc, bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.length));
      const rects = sceneGroupRects(chunks);
      const stage = stageOf(doc.stage);
      const board = new BoardScene(THREE, fakePack(), { renderer: stubRenderer() });
      board.setScenePack(doc.stage, { key: g, stage: doc.stage, doc, chunks, groups: rects, images: { tex: {}, lm: [] } });
      board.setStage(stage);
      for (const [name, area] of views) {
        board.setArea(area);
        const shown = chunks.filter((c) => !c.group || sceneGroupVisible(rects[c.group], area));
        const keys = new Set(shown.map((c) => sceneMaterialKey(c, doc.materials[c.material])));
        // one mesh per material/lightmap bucket, plus one more where a bucket's standing props split out of its terrain
        const buckets = new Map();
        for (const c of shown) { const k = sceneMaterialKey(c, doc.materials[c.material]); const b = buckets.get(k); if (b) b.push(c); else buckets.set(k, [c]); }
        let expect = 0;
        for (const list of buckets.values()) {
          const info = doc.materials[list[0].material];
          const flat = info?.kind === 'water' || (typeof info?.shader === 'string' && info.shader.endsWith('/DynamicWaterTile'))
            || !splitSceneProps(mergeSceneChunks(list)).props;
          expect += flat ? 1 : 2;
        }
        const meshes = sceneMeshes(board);
        assert.equal(meshes.length, expect, `${doc.stage} ${name}: ${shown.length} chunks / ${keys.size} buckets → ${expect} meshes`);
        assert.ok(meshes.length > 0 && meshes.length <= 24, `${doc.stage} ${name}: ${meshes.length} scene draw calls`);
        let verts = 0;
        for (const m of meshes) verts += m.geometry.getAttribute('position').count;
        assert.equal(verts, shown.reduce((a, c) => a + c.position.length / 3, 0), `${doc.stage} ${name} vertices`);
        if (name !== 'unite') assert.ok(board.root.children.length <= 24, `${doc.stage} ${name}: ${board.root.children.length} meshes beside one battle device still fit 24 draws`);
      }
      assert.equal(board.meshes.board, undefined, `${doc.stage}: the scene replaces the metal tiles`);
      board.setScenePack(doc.stage, null);
      assert.ok(board.meshes.board && board.meshes.bg, `${doc.stage}: dropping the scene restores the metal board`);
      board.destroy();
    }
  });
});

test('every act3 native sub scene carries its extracted reflection env in the committed manifest', () => {
  const committed = JSON.parse(readFileSync(path.join(ROOT, 'data/local-assets.committed.json'), 'utf8'));
  const groups = Object.entries(committed.groups || {}).filter(([k]) => /^scene\/act3autochess_.*_sub_0[123]$/.test(k));
  assert.equal(groups.length, 30, 'ten act3 stages x three native sub scenes');
  for (const [g, entry] of groups) {
    const doc = JSON.parse(readFileSync(path.join(ROOT, 'public', entry.scene.path.replace(/^\//, '')), 'utf8'));
    assert.equal(doc.env?.size, 128, `${g}: reflection cubemap size`);
    assert.equal(doc.env?.mips, 8, `${g}: mip count`);
    assert.ok(doc.env?.range > 0, `${g}: RGBM range`);
    assert.equal(entry.env?.kind, 'Texture2D', `${g}: env listed in the committed manifest`);
    assert.equal(entry.env?.w, 768, `${g}: env atlas width`);
    assert.equal(entry.env?.h, 255, `${g}: env atlas height`);
    assert.ok(existsSync(path.join(ROOT, 'public', entry.env.path.replace(/^\//, ''))), `${g}: env.png on disk`);
  }
});

test("the board water tiles take the official scene's own water parameters (applyWaterParams, upstream 0.3.0)", () => {
  const focus = focusUniforms(THREE);
  const m = waterMaterial(THREE, {}, focus);
  assert.deepEqual([m.uniforms.uWaterSpeed.value.x, m.uniforms.uWaterSpeed.value.y], [0.03, 0.021], 'our own flow without a record');
  assert.deepEqual([m.uniforms.uDeep.value.x, m.uniforms.uDeep.value.y], [0.03, 0.2], 'our own colours without a record');
  applyWaterParams(m, {
    colors: { _WaterSpeed: [0.73, 0.59, 0, 0], _DeepWaterColor: [0, 0.27, 0.4, 0.7], _ShallowWaterColor: [0.39, 1, 0.7, 0.5] },
    floats: { _CausticsTiling: 0.47, _CausticsSpeed: 0.277, _CausticsBrightness: 0.377, _WaterColorIntensity: 1.15 },
  });
  assert.ok(Math.abs(m.uniforms.uWaterSpeed.value.x - 0.73) < 1e-9, 'the map flow');
  assert.ok(Math.abs(m.uniforms.uFlowSpeed.value.y - 0.59 * 0.81) < 1e-9, 'layer 2 drifts the other way');
  assert.ok(Math.abs(m.uniforms.uCausticsTiling.value - 0.47) < 1e-9);
  assert.ok(Math.abs(m.uniforms.uCausticsGain.value - 0.377 * 0.35) < 1e-9, 'their caustics tuning factor');
  assert.ok(Math.abs(m.uniforms.uColorIntensity.value - 1.15) < 1e-9);
  assert.ok(Math.abs(m.uniforms.uDeep.value.y - 0.27) < 1e-9, 'the map colours');
  // no record afterwards leaves it exactly as built
  applyWaterParams(m, null);
  assert.ok(Math.abs(m.uniforms.uWaterSpeed.value.x - 0.03) < 1e-9, 'back to our own defaults');
});

// board3d-audit: the reusable 3D-map asset audit (official crate model, extracted scene overlays, official tile FX).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { auditBoard3d, isSurfaceWater } from '../../tools/board3d-audit.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SCRIPT = path.join(ROOT, 'tools', 'board3d-audit.mjs');
const TOOLKIT = path.join(ROOT, 'tools', 'toolkit.mjs');

/** A tiny committed-assets tree with one crate group, one scene (surface + deep-water overlay) and two tile FX. */
function fixture() {
  const root = mkdtempSync(path.join(os.tmpdir(), 'sp-board3d-audit-'));
  const put = (rel, data = '') => {
    const file = path.join(root, rel);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, data);
    return file;
  };

  const crate = 'public/assets/local/mesh/trap_110/';
  const asset = (group, rel, kind = 'Texture2D') => [group, { path: `/assets/local/${rel}`, kind }];
  put(`${crate}trap_1105_accrate.obj`, 'o crate\nv 0 0 0\n');
  put(`${crate}trap_1106_achplat.obj`, 'o platform\nv 0 0 0\n');
  put(`${crate}TX_trap_1105_accrate.webp`, 'webp');
  put(`${crate}TX_trap_1106_achplat.webp`, 'webp');
  put(`${crate}materials.json`, '{}');
  put(`${crate}prefab.json`, '[]');

  const sceneDir = 'public/assets/local/scene/stage1/';
  put(`${sceneDir}scene.json`, JSON.stringify({
    version: 1, stage: 'stage1', lightmaps: 1,
    materials: {
      MT_deep: { kind: 'water', shader: 'Torappu/Scene/DynamicWaterTile', map: 'fangkuai_06' },
      MT_surface: { kind: 'water', shader: 'Torappu/Scene/StylizedWater' },
      MT_shuidi: { kind: 'lit', shader: 'Torappu/Scene/StandardRealtimeShadow', map: 'sand_albedo', normalMap: 'sand_normal' },
    },
    chunks: [
      { material: 'MT_deep', lightmap: -1, tris: 8, group: '' },
      { material: 'MT_surface', lightmap: -1, tris: 4, group: '' },
      { material: 'MT_shuidi', lightmap: 0, tris: 6, group: 'HIDDEN@1' },
    ],
  }));
  put(`${sceneDir}scene.bin`, Buffer.alloc(4));
  put(`${sceneDir}lm0.webp`, 'lm');
  for (const t of ['fangkuai_06', 'sand_albedo', 'sand_normal']) put(`public/assets/local/scene/tex/${t}.webp`, 'tex');

  const fxDir = 'public/assets/local/fx/';
  put(`${fxDir}index.json`, JSON.stringify({
    format: 'fx-index', version: 3, set: 'used',
    generic: { tile: { duelGrass: 'fx_grass', infection: 'map_promote_01' } },
    prefabs: {
      fx_grass: { file: 'prefabs/fx_grass.json' },
      map_promote_01: { file: 'prefabs/map_promote_01.json' },
    },
  }));
  put(`${fxDir}textures.json`, JSON.stringify({
    format: 'fx-textures', version: 1,
    textures: { tex_a: { file: 'tex/tex_a.webp', half: 'tex/half/tex_a.webp' } },
  }));
  for (const key of ['fx_grass', 'map_promote_01']) put(`${fxDir}prefabs/${key}.json`, JSON.stringify({ textures: ['tex_a'] }));
  put(`${fxDir}tex/tex_a.webp`, 'tex');
  put(`${fxDir}tex/half/tex_a.webp`, 'tex');

  const manifest = {
    version: 1, source: 'committed', count: 12,
    groups: {
      'mesh/trap_110': {
        trap_1105_accrate: { path: `/assets/local/mesh/trap_110/trap_1105_accrate.obj`, kind: 'Mesh' },
        trap_1106_achplat: { path: `/assets/local/mesh/trap_110/trap_1106_achplat.obj`, kind: 'Mesh' },
        TX_trap_1105_accrate: { path: `/assets/local/mesh/trap_110/TX_trap_1105_accrate.webp`, kind: 'webp' },
        TX_trap_1106_achplat: { path: `/assets/local/mesh/trap_110/TX_trap_1106_achplat.webp`, kind: 'webp' },
        materials: { path: `/assets/local/mesh/trap_110/materials.json`, kind: 'Materials' },
        prefab: { path: `/assets/local/mesh/trap_110/prefab.json`, kind: 'Prefab' },
      },
      'scene/stage1': {
        scene: { path: `/assets/local/scene/stage1/scene.json`, kind: 'Scene' },
        bin: { path: `/assets/local/scene/stage1/scene.bin`, kind: 'SceneData' },
        lm0: { path: `/assets/local/scene/stage1/lm0.webp`, kind: 'Lightmap' },
      },
      'scene/tex': {
        fangkuai_06: { path: `/assets/local/scene/tex/fangkuai_06.webp`, kind: 'webp' },
        sand_albedo: { path: `/assets/local/scene/tex/sand_albedo.webp`, kind: 'webp' },
        sand_normal: { path: `/assets/local/scene/tex/sand_normal.webp`, kind: 'webp' },
      },
    },
  };
  put('data/local-assets.committed.json', JSON.stringify(manifest));
  return root;
}

test('board3d audit: surface water vs DynamicWaterTile deep-water cell overlay', () => {
  assert.equal(isSurfaceWater({ shader: 'Torappu/Scene/DynamicWaterTile' }, 'MT_Dosshore_UI'), false);
  assert.equal(isSurfaceWater({ shader: 'Torappu/Scene/StylizedWater' }, 'MT_AutochessSand_water'), true);
  assert.equal(isSurfaceWater({ shader: 'Torappu/Scene/StandardRealtimeShadow' }, 'MT_AutochessSand_water2'), true);
  assert.equal(isSurfaceWater({ kind: 'water' }, 'MT_Dosshore_UI'), false);
});

test('board3d audit: crate, scene overlays and tile FX pass on a complete fixture', () => {
  const root = fixture();
  try {
    const r = auditBoard3d({ root });
    assert.equal(r.ok, true, r.issues.join('; '));
    assert.deepEqual(r.issues, []);
    assert.equal(r.crate.ok, true);
    assert.equal(r.crate.models.trap_1105_accrate.exists, true);
    assert.equal(r.scenes.stage1.surfaceWater.length, 1);
    assert.equal(r.scenes.stage1.surfaceWater[0].material, 'MT_surface');
    assert.equal(r.scenes.stage1.deepWaterOverlays.length, 1);
    assert.deepEqual(
      { material: r.scenes.stage1.deepWaterOverlays[0].material, quads: r.scenes.stage1.deepWaterOverlays[0].quads, map: r.scenes.stage1.deepWaterOverlays[0].map },
      { material: 'MT_deep', quads: 4, map: 'fangkuai_06' },
    );
    assert.equal(r.scenes.stage1.hasShuidi, true);
    assert.equal(r.deepWater.length, 1);
    assert.equal(r.deepWater[0].stage, 'stage1');
    assert.equal(r.tileFx.keys.infection, 'map_promote_01');
    assert.equal(r.tileFx.entries.infection.prefabFile.endsWith('prefabs/map_promote_01.json'), true);
    assert.equal(r.tileFx.entries.duelGrass.textures[0].exists, true);
    assert.deepEqual(r.tileFx.missing, []);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('board3d audit: missing crate file, scene texture and tile FX prefab become issues', () => {
  const root = fixture();
  try {
    unlinkSync(path.join(root, 'public/assets/local/mesh/trap_110/trap_1105_accrate.obj'));
    unlinkSync(path.join(root, 'public/assets/local/scene/tex/fangkuai_06.webp'));
    unlinkSync(path.join(root, 'public/assets/local/fx/prefabs/map_promote_01.json'));
    const r = auditBoard3d({ root });
    assert.equal(r.ok, false);
    const text = r.issues.join('\n');
    assert.match(text, /trap_1105_accrate/);
    assert.match(text, /fangkuai_06|scene\/tex/);
    assert.match(text, /map_promote_01/);
    assert.equal(r.crate.ok, false);
    assert.equal(r.tileFx.entries.infection.missing.length > 0 || r.tileFx.missing.length > 0, true);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('board3d audit CLI: --json, exiting 1 on issues, --help exits 0; toolkit registers both new reverse tools', () => {
  const root = fixture();
  try {
    const ok = spawnSync(process.execPath, [SCRIPT, '--root', root, '--json'], { encoding: 'utf8' });
    assert.equal(ok.status, 0, ok.stderr);
    assert.equal(JSON.parse(ok.stdout).ok, true);

    unlinkSync(path.join(root, 'public/assets/local/fx/prefabs/fx_grass.json'));
    const bad = spawnSync(process.execPath, [SCRIPT, '--root', root, '--json'], { encoding: 'utf8' });
    assert.equal(bad.status, 1, bad.stderr);
    assert.equal(JSON.parse(bad.stdout).ok, false);

    const help = spawnSync(process.execPath, [SCRIPT, '--help'], { encoding: 'utf8' });
    assert.equal(help.status, 0);
    assert.match(help.stdout, /board3d-audit/);

    const list = spawnSync(process.execPath, [TOOLKIT, 'list', '--category', 'reverse', '--json'], { encoding: 'utf8' });
    assert.equal(list.status, 0, list.stderr);
    const ids = JSON.parse(list.stdout).tools.map((t) => t.id);
    assert.ok(ids.includes('board3d-audit'), 'board3d-audit registered');
    assert.ok(ids.includes('inspect-bundle'), 'inspect-bundle registered');
  } finally { rmSync(root, { recursive: true, force: true }); }
});

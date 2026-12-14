import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { auditSkill, prefabManifest } from '../../tools/vfx-missing-fx.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const TOOL = path.join(ROOT, 'tools/vfx-missing-fx.mjs');

test('vfx-missing-fx: a unit the used-set index does not hold is not-extracted', () => {
  const rows = auditSkill({ units: {} }, { group: 'operators', id: 'char_x_missing', skill: { skillId: 'skchr_x_1', index: 0 } },
    'act3autochess@V3_1', new Map(), () => 'ok');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].bucket, 'not-extracted');
  assert.equal(rows[0].reason, 'unit-not-in-extracted-index');
  assert.equal(rows[0].key, 'skchr_x_1');
});

test('vfx-missing-fx: the prefab manifest falls back to index.json when local-fx.json is absent', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'vfx-missing-fx-'));
  try {
    const idx = { prefabs: { Foo: { file: 'prefabs/Foo.json' } } };
    const { manifest, source } = prefabManifest(idx, root);
    assert.equal(manifest.get('foo'), '/assets/local/fx/prefabs/Foo.json');
    assert.match(source, /index\.json/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('vfx-missing-fx: --summary prints the three buckets and exits 0', () => {
  const r = spawnSync(process.execPath, [TOOL, '--summary'], { cwd: ROOT, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /# official-unmapped\t\d+/);
  assert.match(r.stdout, /# missing-asset\t\d+/);
  assert.match(r.stdout, /# not-extracted\t\d+/);
  assert.match(r.stdout, /# sim cast-flash fx with a skill tag/);
});

test('vfx-missing-fx: a key an FX_BINDINGS entry plays is not reported as official-unmapped', () => {
  const r = spawnSync(process.execPath, [TOOL, '--version', 'act3autochess-v3_1'], { cwd: ROOT, encoding: 'utf8', timeout: 120000 });
  assert.equal(r.status, 0, r.stderr);
  assert.doesNotMatch(r.stdout, /hbound_skill1_hit_01/, '旅骨 S1 tick is bound to strike now');
  assert.match(r.stdout, /# official-unmapped\t0/, 'V3_1 has no official-unmapped effects');
});

test('vfx-missing-fx: a POST_FX loop is not reported as official-unmapped', () => {
  const r = spawnSync(process.execPath, [TOOL, '--version', 'act3autochess-v3_1'], { cwd: ROOT, encoding: 'utf8', timeout: 120000 });
  assert.equal(r.status, 0, r.stderr);
  assert.doesNotMatch(r.stdout, /sbell2_idle/, '圣约送葬人 idle is held after the skill by POST_FX');
  assert.doesNotMatch(r.stdout, /nasti_skill_01_common_buff_01/, '纳斯提 S1 loop is held by POST_FX');
});

test('vfx-missing-fx: a kit fx with an officialKey literal is not reported as official-unmapped', () => {
  const r = spawnSync(process.execPath, [TOOL, '--version', 'act3autochess-v3_1'], { cwd: ROOT, encoding: 'utf8', timeout: 120000 });
  assert.equal(r.status, 0, r.stderr);
  assert.doesNotMatch(r.stdout, /token_10030_mlyss_wtrman_c3_to_c0/, '流形 split death plays its officialKey fx');
  assert.doesNotMatch(r.stdout, /token_10030_mlyss_wtrman_refresh_01/, '流形 refresh plays its officialKey fx');
  assert.doesNotMatch(r.stdout, /token_10030_mlyss_wtrman_split_start_01/, '流形 split start plays its officialKey fx');
  assert.match(r.stdout, /# official-unmapped\t0/, 'V3_1 has no official-unmapped effects');
});

test('vfx-missing-fx: status loops the client already plays are not reported as official-unmapped', () => {
  const r = spawnSync(process.execPath, [TOOL, '--version', 'act3autochess-v3_1'], {
    cwd: ROOT, encoding: 'utf8', timeout: 120000,
  });
  assert.equal(r.status, 0, r.stderr);
  for (const key of ['gnosis_skill_02_buff_01', 'lumen_skill_02_buff', 'monstr_skill_01_buff']) {
    assert.doesNotMatch(r.stdout, new RegExp(key), `${key} is played by EXTRA_STATUS_LOOPS`);
  }
  assert.match(r.stdout, /# official-unmapped\t0/, 'V3_1 has no official-unmapped effects');
});

test('vfx-missing-fx: a projectile with no effect key is not reported as official-unmapped', () => {
  const r = spawnSync(process.execPath, [TOOL, '--version', 'act3autochess-v3_1'], {
    cwd: ROOT, encoding: 'utf8', timeout: 120000,
  });
  assert.equal(r.status, 0, r.stderr);
  assert.doesNotMatch(r.stdout, /projectile_chr_aglna2_s3_fly/, 'an effect-less projectile has no official visual');
  assert.match(r.stdout, /# official-unmapped\t0/, 'nothing is left unmapped');
});

test('vfx-missing-fx: an unknown option or version is a usage error', () => {
  for (const args of [['--nope'], ['--version', 'no-such-version']]) {
    const r = spawnSync(process.execPath, [TOOL, ...args], { cwd: ROOT, encoding: 'utf8' });
    assert.equal(r.status, 2, `${args.join(' ')}: ${r.stderr}`);
  }
});

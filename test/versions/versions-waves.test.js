// test/versions/versions-waves.test.js — each regulation sub-version's own native waves/stages: every spawn and every
// override names an enemy of the same build, and V3_1_1 carries the 2026-12-02 deltas (the h07_08/h08_04
// enemy_1111_ucommd_2 spawns with their maxHp override, m09/m12's weight) while V3_1 keeps its own input.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (slug, name) => JSON.parse(readFileSync(path.join(ROOT, 'data', 'versions', slug, `${name}.json`), 'utf8'));

for (const slug of ['act3autochess-v3_1', 'act3autochess-v3_1_1']) {
  test(`${slug}: every wave spawn and override names an enemy of this build`, () => {
    const enemies = read(slug, 'enemies');
    const waves = read(slug, 'waves');
    const missing = [];
    for (const [id, w] of Object.entries(waves)) {
      const spawns = [w.spawns || [], ...Object.values(w.branches || {}).flat()].flat();
      for (const sp of spawns) if (!sp.action && !enemies[sp.key]) missing.push(`${id}: ${sp.key}`);
      for (const key of Object.keys(w.overrides || {})) if (!enemies[key]) missing.push(`${id}: override ${key}`);
    }
    assert.deepEqual(missing, []);
  });
}

test('V3_1_1 carries the 2026-12-02 wave/stage deltas, V3_1 does not', () => {
  const waves = read('act3autochess-v3_1_1', 'waves');
  for (const id of ['act3autochess_h07_08', 'act3autochess_h07_08_s', 'act3autochess_h08_04', 'act3autochess_h08_04_s']) {
    const keys = waves[id].spawns.map((s) => s.key);
    assert.ok(keys.includes('enemy_1111_ucommd_2'), `${id}: the 12-02 enemy spawns`);
    assert.ok(!keys.includes('enemy_10196_ubba_2'), `${id}: the replaced enemy is gone`);
    assert.deepEqual(waves[id].overrides.enemy_1111_ucommd_2, { stats: { maxHp: 24000 } }, id);
  }
  const stages = read('act3autochess-v3_1_1', 'stages');
  assert.equal(stages.act3autochess_m09.weight, 10);
  assert.equal(stages.act3autochess_m12.weight, 10);

  // the shared V3_1 input (and its build) must not move: no 1111 spawn, old stage weights.
  const oldWaves = read('act3autochess-v3_1', 'waves');
  const oldStages = read('act3autochess-v3_1', 'stages');
  for (const id of ['act3autochess_h07_08', 'act3autochess_h08_04']) {
    assert.ok(!oldWaves[id].spawns.some((s) => s.key === 'enemy_1111_ucommd_2'), `${id}: V3_1 keeps its own waves`);
  }
  assert.equal(oldStages.act3autochess_m09.weight, 50);
  assert.equal(oldStages.act3autochess_m12.weight, 50);
});

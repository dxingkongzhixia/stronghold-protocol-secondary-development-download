// Official prefab alignment for the 2026-11-01 additions: every skill of the new operators must have an index entry,
// fx keys that resolve to extracted prefabs, and (when the local fx manifest is present) files on disk. Also the kit fx
// bindings (FX_BINDINGS: a kit moment standing for an official effect no plan row places) must resolve the same way.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { bindingKeys, skillPlan, EXTRA_STATUS_LOOPS, STATUS_CARRIED, FX_BINDINGS } from '../../public/js/render/vfx/skills.js';
import { TALENT_LOOP_OVERRIDES } from '../../public/js/render/vfx/talents.js';

const ROOT = path.resolve('.');
const IDX = path.join(ROOT, 'public', 'assets', 'local', 'fx', 'index.json');
const skip = fs.existsSync(IDX) ? false : 'local fx index not extracted';

const OPS = {
  char_4182_oblvns: ['skchr_oblvns_1', 'skchr_oblvns_2', 'skchr_oblvns_3'],
  char_4244_tocka: ['skchr_tocka_1', 'skchr_tocka_2', 'skchr_tocka_3'],
  char_4247_oxi: ['skchr_oxi_1', 'skchr_oxi_2', 'skchr_oxi_3'],
};

test('official prefab alignment: new operators have units, skills, effect keys and prefab files', { skip }, () => {
  const idx = JSON.parse(fs.readFileSync(IDX, 'utf8'));
  for (const [charId, skills] of Object.entries(OPS)) {
    assert.ok(idx.units[charId], `${charId}: unit`);
    for (const sk of skills) {
      const rec = idx.skills[sk];
      assert.ok(rec, `${sk}: index entry`);
      const keys = new Set([...(rec.effects || [])]);
      for (const u of rec.uses || []) for (const k of u.keys || []) keys.add(k);
      for (const k of keys) {
        const entry = idx.prefabs?.[k];
        assert.ok(entry?.file, `${sk}: prefab index entry ${k}`);
        assert.ok(fs.existsSync(path.join(ROOT, 'public', 'assets', 'local', 'fx', entry.file)), `${sk}: prefab ${entry.file}`);
      }
    }
  }
});

test('kit fx bindings of the new operators resolve to their extracted prefabs', { skip }, () => {
  const idx = JSON.parse(fs.readFileSync(IDX, 'utf8'));
  for (const sk of ['skchr_tocka_1', 'skchr_oxi_2', 'skchr_oxi_3']) {
    const keys = bindingKeys(idx, sk);
    assert.ok(keys.length > 0, `${sk}: bound keys`);
    for (const k of keys) {
      const entry = idx.prefabs?.[k];
      assert.ok(entry?.file, `${sk}: bound prefab ${k}`);
      assert.ok(fs.existsSync(path.join(ROOT, 'public', 'assets', 'local', 'fx', entry.file)), `${sk}: file ${entry.file}`);
    }
  }
});

test('every prefab key the client tables name is in the extracted set', { skip }, () => {
  // The client's own binding tables (kit fx, status loops, the enemy / talent overrides) are the authority for what is
  // drawn: a full --fx-set used run only exports what the units' plans reference, so a key that only a table names
  // (e.g. 黍's S3 wave/blast) must be added with --fx-keys — this guard is what catches a refresh that dropped it.
  const idx = JSON.parse(fs.readFileSync(IDX, 'utf8'));
  const have = (k) => !!(idx.prefabs?.[k] || idx.projectiles?.[k]);
  const wanted = new Map();
  const add = (k, where) => { if (typeof k === 'string' && k && !wanted.has(k)) wanted.set(k, where); };
  for (const [sk, rows] of Object.entries(FX_BINDINGS)) {
    for (const [kind, row] of Object.entries(rows || {})) for (const k of row?.keys || []) add(k, `${sk}.${kind}`);
  }
  for (const [name, keys] of Object.entries(EXTRA_STATUS_LOOPS)) for (const k of keys) add(k, `status ${name}`);
  for (const [id, keys] of Object.entries(TALENT_LOOP_OVERRIDES)) for (const k of keys) add(k, `loop ${id}`);
  const missing = [...wanted].filter(([k]) => !have(k));
  assert.deepEqual(missing, [], 'add these with --fx-keys (or drop the stale table entry)');
});

test('mark statuses drive the auras index.json carries on an ability target', { skip }, () => {
  const idx = JSON.parse(fs.readFileSync(IDX, 'utf8'));
  assert.deepEqual(EXTRA_STATUS_LOOPS.tocka_s1_mark, ['tocka_skill_01_buff_01', 'tocka_skill_01_buff_02']);
  assert.deepEqual(EXTRA_STATUS_LOOPS.tocka_s2_mark, ['tocka_skill_02_buff_02']);
  assert.deepEqual(EXTRA_STATUS_LOOPS.pedro_s2_mark, ['pedro_skill_02_buff_01']);
  // 冻河 S2's buff aura is created on the ally: the plan must not draw it on the caster as well. The kit's allyMark
  // binding claims the key first (`at: 'target'` → the 'bound' row), so the caster never plays it.
  const plan = skillPlan(idx, 'char_4244_tocka', 'skchr_tocka_2');
  assert.ok(!plan.loop.some((e) => e.key === 'tocka_skill_02_buff_02'), 'not a loop on 冻河');
  assert.ok(plan.unmapped.some((e) => e.key === 'tocka_skill_02_buff_02' && e.reason === 'bound'), 'carried by the mark status');
  assert.deepEqual(STATUS_CARRIED.skchr_tocka_2, ['tocka_skill_02_buff_02']);
});

test('予愿 S3 officially plays its start, weapon loop and range field (SKILL_PLAN_EXTRA)', { skip }, () => {
  const idx = JSON.parse(fs.readFileSync(IDX, 'utf8'));
  const plan = skillPlan(idx, 'char_1015_aglna2', 'skchr_aglna2_3');
  assert.deepEqual(plan.start.map((e) => e.key), ['aglna2_skill_03_start_01', 'aglna2_skill_03_start_02', 'aglna2_skill_03_combat_start_01']);
  assert.deepEqual(plan.loop.map((e) => e.key), ['aglna2_skill_03_buff_weapon_01']);
  assert.deepEqual(plan.range.map((e) => e.key), ['aglna2_skill_03_range_01', 'aglna2_skill_03_range_line_01']);
  assert.ok(!plan.unmapped.some((e) => e.key === 'aglna2_skill_03_range_line_01'), 'the extra plan covers the edge line: not an unmapped path');
  assert.deepEqual(plan.each.cast.map((e) => e.key), ['aglna2_skill_03_trail_01']);
  assert.deepEqual(plan.each.hit[0].map((e) => e.key), ['aglna2_skill_03_hit_01']);
  for (const e of [...plan.start, ...plan.loop, ...plan.range]) {
    const entry = idx.prefabs?.[e.key];
    assert.ok(entry?.file, e.key);
    assert.ok(fs.existsSync(path.join(ROOT, 'public', 'assets', 'local', 'fx', entry.file)), e.key);
  }
});

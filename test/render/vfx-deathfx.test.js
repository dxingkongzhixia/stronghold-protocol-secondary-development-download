// test/render/vfx-deathfx.test.js — enemy talents' own death bursts (wiring.js ENEMY_DEATH_FX): the index records the
// row as an unmapped conditional effect, so the client plays it beside the generic / mode death effect at the unit.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FxWiring, ENEMY_DEATH_FX } from '../../public/js/render/vfx/wiring.js';

function wiring(unitKey) {
  const calls = [];
  const w = Object.create(FxWiring.prototype);
  w.ofx = { active: true };
  w.idx = { generic: { die: { enemy: 'common_enemy_die_01', char: 'common_char_die_01' } } };
  w.release = () => {};
  w.unitOf = () => ({});
  w.mode = () => null;
  w.unitKeyOf = () => unitKey;
  w.playOn = (key, v) => { calls.push({ key, v }); return { key }; };
  return { w, calls };
}

test('a unit with an official death burst plays it beside the generic death effect', () => {
  const v = { id: 4, isEnemy: true };
  const { w, calls } = wiring('enemy_1251_lysyta');
  assert.equal(w.death(v), true);
  assert.deepEqual(calls.map((c) => c.key), ['common_enemy_die_01', 'enemy_lysyta_die']);
  assert.ok(calls.every((c) => c.v === v), 'both sit on the unit');
});

test('every ENEMY_DEATH_FX key is a one-shot and a unit outside the table gets only the generic effect', () => {
  for (const [unit, keys] of Object.entries(ENEMY_DEATH_FX)) {
    assert.ok(Array.isArray(keys) && keys.length, unit);
    for (const k of keys) assert.match(k, /_die/);
  }
  const { w, calls } = wiring('enemy_1007_slime');
  assert.equal(w.death({ id: 5, isEnemy: true }), true);
  assert.deepEqual(calls.map((c) => c.key), ['common_enemy_die_01']);
});

// test/content/skgoat-s2.test.js — 地灵 (char_183_skgoat) S2 流沙化: a 25 s duration skill that stops her attacks and
// pulses sluggish on every selectable enemy in range at the skill's own interval. The pulse duration is the base slow
// (DEC-Y's 1.2 s when that module is on, else the skill's 0.8 s) plus 地质勘探's +sluggish.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeBattle, enemyRec } from '../helpers/battleHarness.js';

const S2 = 'skchr_skgoat_2';

function field(id, moduleId) {
  return makeBattle({
    defs: { enemies: {
      ground: enemyRec({ key: 'ground', hp: 1e6, speed: 0, atk: 0 }),
      air: enemyRec({ key: 'air', hp: 1e6, speed: 0, atk: 0, motion: 'FLY' }),
    } },
    timeLimit: 60, autoFinish: false, seed: 5,
    units: [{ chessId: id, row: 9, col: 4, skillIndex: 1, moduleId, potential: 6 }],
  });
}

const pulses = (h, u, enemy) => h.hooksOf('statusApplied')
  .filter((c) => c.status === 'sluggish' && c.source === u && c.target === enemy);

for (const [form, id, moduleId, interval, duration] of [
  ['normal', 'chess_char_1_11_a', 'none', 1.7, 0.8],
  ['elite without DEC-Y', 'chess_char_1_11_b', 'none', 1.6, 0.8 + 0.13],
  ['elite with DEC-Y', 'chess_char_1_11_b', 'uniequip_002_skgoat', 1.6, 1.2 + 0.13],
]) {
  test(`流沙化 (${form}) casts on a target, disarms her and pulses without attacking`, () => {
    const h = field(id, moduleId);
    h.b.start();
    const u = h.unit(id);
    assert.equal(u.skill.id, S2);
    assert.equal(u.skill.duration, 25);
    const ground = h.spawn('ground', { pos: [9, 5] });
    const air = h.spawn('air', { pos: [10, 5] });
    const outside = h.spawn('ground', { pos: [9, 7] });
    const hidden = h.spawn('ground', { pos: [10, 4] });
    h.b.applyStatus(hidden, 'stealth');
    u.skill.setSpTotal(u.skill.spCost);
    h.step();
    assert.equal(u.skill.active, true, 'the skill runs');
    assert.equal(u.s.flags.disarm, true, 'no normal attacks while it runs');
    assert.equal(pulses(h, u, ground).length, 1, 'ground target pulsed at the cast');
    assert.equal(pulses(h, u, air).length, 1, 'air target pulsed at the cast');
    h.run(interval + 0.2);
    assert.equal(pulses(h, u, ground).length, 2, 'a second pulse after one interval');
    assert.ok(pulses(h, u, ground).every((c) => Math.abs(c.duration - duration) <= 1e-9), `duration ${duration}`);
    assert.equal(pulses(h, u, outside).length, 0, 'outside the range');
    assert.equal(pulses(h, u, hidden).length, 0, 'stealth is not selectable');
    assert.equal(u.stats.attacks, 0);
    assert.equal(ground.hp, ground.s.maxHp);
    assert.equal(air.hp, air.s.maxHp);
    h.b.applyStatus(u, 'disarm', { duration: 30 }); // keep the trait's on-hit slow out of the post-skill count
    h.run(26);
    assert.equal(u.skill.active, false, 'the skill ends after 25 s');
    const n = pulses(h, u, ground).length;
    h.run(3);
    assert.equal(pulses(h, u, ground).length, n, 'no pulse after the skill ends');
    assert.equal(h.b.errorCount, 0);
    assert.deepEqual(h.b.errors, []);
  });
}

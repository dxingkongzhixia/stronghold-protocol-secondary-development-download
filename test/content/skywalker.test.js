// test/content/skywalker.test.js — 巡空者 (PRTS 分支特性信息 8.10): "起飞后能够阻挡N个飞行敌人". The air block belongs
// to 起飞, never to the grounded branch; a grounded skywalker blocks the ground like any other operator.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeBattle, enemyRec } from '../helpers/battleHarness.js';
import { absoluteRangeKeys } from '../../server/sim/targeting.js';
import { getDefaultSource } from '../../server/sim/simdata.js';

test('云迹 is a ground blocker until its own skill takes off', () => {
  const h = makeBattle({ units: [{ chessId: 'chess_char_4165_ctrail_a', row: 10, col: 5 }] });
  const u = h.unit('chess_char_4165_ctrail_a');
  assert.equal(!!u.s.flags.liftoff, false, 'grounded before the first tick');
  assert.equal(!!u.s.flags.blockFly, false, 'a grounded 巡空者 does not block flyers');
  h.step();
  u.skill.activate('test', { free: true });
  assert.equal(!!u.s.flags.liftoff, true, 'the skill takes off');
  assert.equal(!!u.s.flags.blockFly, true, 'airborne: the air block is on');
  h.runUntil(() => !u.skill.active, 40);
  h.step();
  assert.equal(!!u.s.flags.liftoff, false, 'landed when the skill ends');
  assert.equal(!!u.s.flags.blockFly, false, 'landed: the air block is gone again');
});

test('the branch no longer grants a permanent air block to a skywalker that never takes off', () => {
  const h = makeBattle({ units: [{ chessId: 'chess_char_2_13_a', row: 10, col: 5 }] });
  const u = h.unit('chess_char_2_13_a');
  // 蒂比's default is the reactive skill; before it triggers she is a normal ground blocker (no permanent blockFly).
  assert.equal(!!u.s.flags.blockFly, false, 'grounded 蒂比 does not block flyers');
});

/** The applied range must be the skill's OWN grid, not the selected skill's (2-3 vs y-1 / 3-1). */
function assertOwnRange(h, chessId, skillId) {
  const rec = getDefaultSource().raw.chess[chessId].skills.find((s) => s.skillId === skillId);
  const u = h.unit(chessId);
  const want = new Set(absoluteRangeKeys(rec.rangeGrid, u.tileR, u.tileC, u.dir, 0));
  assert.deepEqual([...u.rangeKeys].sort((a, b) => a - b), [...want].sort((a, b) => a - b), `${skillId} range`);
}

test('蒂比 S1 uses its own 2-3 range and +45 % ATK, not the selected S2 y-1 / +20 %', () => {
  const h = makeBattle({ units: [{ chessId: 'chess_char_2_13_a', skillIndex: 0, row: 10, col: 5, dir: 'RIGHT' }] });
  h.step();
  const u = h.unit('chess_char_2_13_a');
  const base = u.base.atk;
  assert.ok(u.skill.activate('test', { free: true }));
  h.step();
  assert.ok(Math.abs(u.s.atk - base * 1.45) < 1e-6, `ATK ${u.s.atk} != ${base * 1.45}`);
  assertOwnRange(h, 'chess_char_2_13_a', 'skchr_tippi_1');
});

test('云迹 S1 uses its own 2-3 range, not the selected S2 3-1', () => {
  const h = makeBattle({ units: [{ chessId: 'chess_char_4165_ctrail_a', skillIndex: 0, row: 10, col: 5, dir: 'RIGHT' }] });
  h.step();
  const u = h.unit('chess_char_4165_ctrail_a');
  assert.ok(u.skill.active, 'S1 is deploy-active');
  assertOwnRange(h, 'chess_char_4165_ctrail_a', 'skchr_ctrail_1');
});

test('云迹 S2 attacks 2 ground enemies plus 1 additional flying enemy', () => {
  const h = makeBattle({
    autoFinish: false, timeLimit: 30, hooks: ['attack'], captureNoisy: true,
    defs: { enemies: { g: enemyRec({ key: 'g', hp: 1e9, atk: 0, speed: 0 }), f: enemyRec({ key: 'f', hp: 1e9, atk: 0, speed: 0, motion: 'FLY' }) } },
    units: [{ uid: 1, chessId: 'chess_char_4165_ctrail_a', skillIndex: 1, row: 10, col: 5 }],
  });
  h.step();
  const u = h.unit(1);
  for (const pos of [[10, 6], [10, 7], [10, 8], [9, 5], [11, 5]]) h.spawn('g', { pos });
  h.spawn('f', { pos: [9, 7] });
  u.skill.gainSp(999, 'init');
  assert.ok(h.runUntil(() => u.skill.active, 3), 'S2 opens');
  assert.ok(h.runUntil(() => h.hooksOf('attack').some((c) => c.attacker === u), 3), 'attacks');
  const first = h.hooksOf('attack').find((c) => c.attacker === u);
  assert.equal(first.targets.length, 3);
  assert.equal(first.targets.filter((t) => !t.isFlying).length, 2, '2 ground');
  assert.equal(first.targets.filter((t) => t.isFlying).length, 1, '1 extra flying');
});

test('蒂比 talent timer starts at deployment; the first dodge needs its stack_time undamaged', () => {
  const h = makeBattle({
    autoFinish: false, timeLimit: 60,
    defs: { enemies: { src: enemyRec({ key: 'src', hp: 1e9, atk: 0, speed: 0 }) } },
    units: [{ uid: 1, chessId: 'chess_char_2_13_a', skillIndex: 0, row: 10, col: 5 }],
  });
  h.step();
  const u = h.unit(1);
  const src = h.spawn('src', { pos: [10, 8] });
  h.run(1);
  const hp0 = u.hp;
  h.b.dealDamage(src, u, { amount: 1000, type: 'phys' });
  assert.ok(hp0 - u.hp > 0, '1 s after deployment there is no dodge yet');
  h.run(20);   // the hit reset the timer; the talent's stack_time (13 s here) must pass
  const hp1 = u.hp;
  h.b.dealDamage(src, u, { amount: 1000, type: 'phys' });
  assert.equal(u.hp, hp1, 'after the stack_time undamaged the next physical hit is dodged');
});

test('蒂比 S2 opens before the hit and dodges that physical damage', () => {
  const h = makeBattle({
    autoFinish: false, timeLimit: 60,
    defs: { enemies: { src: enemyRec({ key: 'src', hp: 1e9, atk: 0, speed: 0 }) } },
    units: [{ uid: 1, chessId: 'chess_char_2_13_a', skillIndex: 1, row: 10, col: 5 }],
  });
  h.step();
  const u = h.unit(1);
  const src = h.spawn('src', { pos: [10, 8] });
  u.skill.gainSp(999, 'init');
  const hp0 = u.hp;
  h.b.dealDamage(src, u, { amount: 1000, type: 'phys' });
  assert.ok(u.skill.active, 'the incoming hit triggers S2');
  assert.equal(u.hp, hp0, 'and the same physical hit is dodged');
});

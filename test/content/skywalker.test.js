// test/content/skywalker.test.js — 巡空者 (PRTS 分支特性信息 8.10): "起飞后能够阻挡N个飞行敌人". The air block belongs
// to 起飞, never to the grounded branch; a grounded skywalker blocks the ground like any other operator.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeBattle } from '../helpers/battleHarness.js';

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

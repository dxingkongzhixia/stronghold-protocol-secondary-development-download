// test/content/op_clemnt.test.js — 克莱门莎's official 自选 kit (op-clemnt.js), S2 风暴潮's 放逐舱 per the PRTS notes:
// 放逐 = 无法行动 + 无敌 + 不可阻挡 (no 晕眩 icon), no 巨型单位, only a rider behind the cabin is carried, and a released
// rider gives back the load it took at boarding. The store kit's own capture (banishGroup) is in clemnt.test.js.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeBattle, enemyRec, checkInvariants } from '../helpers/battleHarness.js';
import { canTargetEnemy } from '../../server/sim/targeting.js';
import { effectiveProfile } from '../../server/sim/ai.js';
import { flagsOf } from '../../server/sim/snapshot.js';
import { UF } from '../../shared/constants.js';

const C = 'char_4231_clemnt';
const approx = (a, b, label = '') => assert.ok(Math.abs(a - b) < 1e-5 * Math.max(1, Math.abs(b)), `${label}: ${a} != ${b}`);
const enemy = (key, opts = {}) => enemyRec({ key, hp: 1e8, atk: 0, speed: 0, ...opts });
const defs = { enemies: {
  light: enemy('light', { mass: 3 }), mid: enemy('mid', { mass: 4 }), heavy: enemy('heavy', { mass: 9 }),
  zero: enemy('zero', { mass: 0 }), fly: enemy('fly', { motion: 'FLY' }),
} };
const weightless = (h, e) => h.b.addBuff(e, { key: 'test:weightless', status: 'weightless', mods: { massFlat: -1 } });

function field({ skill = 1, tier = 6, elite = true, potential = 6, dir = 'RIGHT', row = 10, col = 3 } = {}) {
  const h = makeBattle({
    seed: 23, autoFinish: false, timeLimit: 180, defs,
    hooks: ['damaged', 'statusApplied'], captureNoisy: true,
    units: [{ uid: 1, diy: { slot: tier, charId: C, skillIndex: skill }, elite, potential, row, col, dir }],
  });
  h.step();
  return { h, u: h.unit(1) };
}
function start(u) {
  u.skill.gainSp(999, 'init');
  assert.equal(u.skill.activate('test'), true);
}
function done(h) {
  checkInvariants(h.b);
  assert.deepEqual(h.b.errors, []);
}

test('风暴潮: 放逐 stops action, damage and selection, but draws no 晕眩 icon; the stop lifts it', () => {
  const { h, u } = field();
  const rider = h.spawn('light', { pos: [10, 4] });
  start(u);
  h.run(0.4);
  assert.ok(u.mem.clemntCabin.passengers.includes(rider));
  const f = rider.s.flags;
  assert.ok(f.exile && f.stun && f.noMove && f.invulnerable && f.untargetable && f.unblockable, '全 set');
  assert.equal(rider.canAct, false, '无法行动: no normal attack or skill');
  assert.equal(canTargetEnemy(u, rider, effectiveProfile(u)), false, '无敌: not selectable');
  const hp = rider.hp;
  h.b.dealDamage(u, rider, { amount: 1e6, type: 'true' });
  assert.equal(rider.hp, hp, '无敌: no damage');
  const bits = flagsOf(rider);
  assert.equal(bits & UF.STUNNED, 0, 'PRTS 无法行动 has no 晕眩 icon');
  assert.ok(bits & UF.INVULN, 'the snapshot still marks 无敌');
  h.run(1.2);
  assert.ok(u.mem.clemntCabin.stopped);
  assert.ok(!rider.s.flags.exile && !rider.s.flags.invulnerable && !rider.s.flags.untargetable && rider.canAct, 'lifted at the stop');
  done(h);
});

test('风暴潮: a 巨型单位 never boards, even at weight 0 with the whole load free', () => {
  const { h, u } = field();
  const huge = h.spawn('zero', { pos: [10, 4] });
  huge.hitArea = { w: 2.95, h: 2.95, dx: 0, dy: 0 };
  const small = h.spawn('zero', { pos: [10, 4] });
  start(u); h.run(0.7);
  const c = u.mem.clemntCabin;
  assert.deepEqual(c.passengers, [small]);
  assert.ok(!huge.findBuff(`clemnt:carry:${u.id}`));
  approx(huge.x, 4, 'it stays where it stood');
  done(h);
});

test('风暴潮: a rider is moved onto the cabin only once it is behind it', () => {
  const { h, u } = field();
  const rider = h.spawn('light', { pos: [10.4, 4.5] });
  start(u); h.run(0.6);
  const c = u.mem.clemntCabin;
  assert.ok(c.passengers.includes(rider), 'boarded: within the 1.1 square');
  assert.ok(c.x < 4.5);
  approx(rider.x, 4.5, 'ahead of the cabin: not moved');
  approx(rider.y, 10.4);
  h.run(0.4);
  assert.ok(c.x > 4.5);
  approx(rider.x, c.x, 'behind it now: carried');
  approx(rider.y, c.y);
  done(h);
});

test('风暴潮: a released rider gives back the load it took at boarding, never its current weight', () => {
  const { h, u } = field();
  const rider = h.spawn('light', { pos: [10, 4] });
  weightless(h, rider);
  start(u); h.run(0.7);
  const c = u.mem.clemntCabin;
  assert.equal(c.mass, 6, 'boarded at weight 2');
  h.b.removeBuff(rider, 'test:weightless');
  assert.equal(rider.weight, 3);
  h.b.kill(rider, null); h.step();
  assert.equal(c.mass, 8, 'gives back the 2 it took, not its current 3');
  done(h);
});

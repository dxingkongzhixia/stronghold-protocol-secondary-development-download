// 遥 S2 splashes around every heal of hers, but the 汲取者 lifesteal is not one of her heals (§37.427): `heal` carries
// opts.lifesteal and the S2 handler skips it. A normal self-heal still splashes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeBattle, enemyRec } from '../helpers/battleHarness.js';

function field() {
  const h = makeBattle({
    units: [
      { uid: 1, row: 10, col: 4, diy: { slot: 6, charId: 'char_4202_haruka', skillIndex: 1 } },
      { uid: 2, row: 9, col: 5, chessId: 'chess_char_1_02_a' },
    ],
    enemies: [{ key: 'dummy', pos: [10, 5] }], autoFinish: false, seed: 1,
    hooks: ['damaged', 'heal'], captureNoisy: true,
    defs: { enemies: { dummy: enemyRec({ key: 'dummy', hp: 1e7, speed: 0, atk: 0 }) } },
  });
  h.step(1);
  return h;
}

test('遥 S2: a lifesteal heal does not splash, a normal self-heal does', () => {
  const h = field();
  const u = h.unit(1), ally = h.unit(2);
  assert.equal(u.def.charId, 'char_4202_haruka');
  assert.equal(u.skill.id, 'skchr_haruka_2');
  u.hp = u.s.maxHp / 2;
  u.skill.gainSp(999);
  assert.ok(h.runUntil(() => u.skill.active, 4));
  const splashes = () => h.hooksOf('damaged').filter((c) => c.source === u && c.dmg.tags.includes('haruka:s2')).length;

  const start = splashes();
  h.b.heal(u, ally, 400);
  assert.equal(splashes() - start, 1, 'an ordinary heal splashes');

  const beforeLifesteal = splashes();
  h.b.heal(u, u, 200, { self: true, lifesteal: true });
  assert.equal(splashes() - beforeLifesteal, 0, 'lifesteal does not splash');

  const beforeSelf = splashes();
  h.b.heal(u, u, 200, { self: true });
  assert.equal(splashes() - beforeSelf, 1, 'a non-lifesteal self-heal still splashes');
  assert.equal(h.b.errorCount, 0);
});

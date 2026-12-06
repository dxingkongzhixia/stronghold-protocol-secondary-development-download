// 规程 (act3autochess) equipment: 伊比利亚骨刺刀 and the 汲取者 line. The act3 records reuse default item ids with their
// own effect blackboards, so their battle behaviours are keyed by the act3 buff key in items/battle.js.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { getVersionData } from '../../server/data.js';
import { setGameData } from '../../server/sim/content/support/index.js';
import { DataSource } from '../../server/sim/simdata.js';
import { makeBattle, enemyRec } from '../helpers/battleHarness.js';

const V3 = getVersionData('act3autochess@V3_1');
after(() => setGameData(null));

const BONE = 'chess_item_3_14_e_a';
const BONE_GOLD = 'chess_item_3_14_e_b';
const BEAK = 'chess_item_4_14_e_a';
const HEART = 'chess_item_6_09_e_a';
const SCYTHE = 'chess_item_6_10_e_a';

function field(item, skillIndex = 0) {
  setGameData(V3);
  const data = new DataSource({ ...V3, enemies: { dummy: enemyRec({ key: 'dummy', hp: 1e7, speed: 0, atk: 0 }) } });
  const h = makeBattle({
    data, content: 'full', units: [{ uid: 1, row: 10, col: 4, chessId: 'chess_char_1_02_a', skillIndex, items: [item] }],
    enemies: [{ key: 'dummy', pos: [10, 5] }], autoFinish: false, seed: 1,
    hooks: ['damaged', 'heal'], captureNoisy: true,
  });
  h.step(1);
  return h;
}

const knife = (h) => h.hooksOf('damaged').filter((c) => c.dmg?.tags?.includes('item:bone'));

for (const [item, hits] of [[BONE, 1], [BONE_GOLD, 2]]) {
  test(`伊比利亚骨刺刀 (${hits === 1 ? 'normal' : 'golden'}): ${hits} 25 % arts hit(s) on each non-ADDITION damage`, () => {
    const h = field(item);
    const u = h.unit(1), e = h.enemies()[0];
    const start = h.hooksOf('damaged').length;
    h.b.dealDamage(u, e, { amount: 500, type: 'phys', isAttack: true });
    const own = h.hooksOf('damaged').slice(start).filter((c) => c.dmg.tags.includes('item:bone'));
    assert.equal(own.length, hits);
    for (const c of own) {
      assert.equal(c.type, 'arts');
      assert.ok(Math.abs(c.amount - u.s.atk * 0.25) < 1e-6);
      assert.ok(c.dmg.tags.includes('addition'), 'the knife hit itself is 附加伤害');
    }
    assert.equal(h.b.errorCount, 0);
  });
}

test('伊比利亚骨刺刀 does not follow an ADDITION hit (no rider chain)', () => {
  const h = field(BONE);
  const u = h.unit(1), e = h.enemies()[0];
  const before = knife(h).length;
  h.b.dealDamage(u, e, { amount: 500, type: 'arts', tags: ['addition'] });
  assert.equal(knife(h).length, before);
});

test('伊比利亚骨刺刀 + 予愿安洁莉娜: one addition each, no chain', () => {
  setGameData(V3);
  // Aglna2 is a 自选 6★ in the default DIY pool; the act3 item record supplies the knife.
  const h = makeBattle({
    units: [{ uid: 1, row: 10, col: 4, diy: { slot: 6, charId: 'char_1015_aglna2', skillIndex: 2 }, items: [BONE] }],
    enemies: [{ key: 'dummy', pos: [10, 5] }], autoFinish: false, seed: 1,
    hooks: ['damaged'], captureNoisy: true,
    defs: { enemies: { dummy: enemyRec({ key: 'dummy', hp: 1e7, speed: 0, atk: 0 }) } },
  });
  h.step(1);
  const u = h.unit(1), e = h.enemies()[0];
  const start = h.hooksOf('damaged').length;
  h.b.dealDamage(u, e, { amount: 500, type: 'phys', isAttack: true });
  const hits = h.hooksOf('damaged').slice(start);
  const extra = hits.filter((c) => c.dmg.tags.includes('aglna2:extra'));
  const bone = hits.filter((c) => c.dmg.tags.includes('item:bone'));
  assert.equal(extra.length, 1, 'Aglna2 follows the base hit once');
  assert.equal(bone.length, 1, 'the knife follows the base hit once');
  assert.equal(hits.length, 3, 'base + one addition each, no recursion');
  assert.equal(h.b.errorCount, 0);
});

test('汲取者之喙: heals 5 % of the damage dealt, flagged lifesteal', () => {
  const h = field(BEAK);
  const u = h.unit(1), e = h.enemies()[0];
  u.hp = u.s.maxHp * 0.5;
  const hp = u.hp;
  const heals = h.hooksOf('heal').length;
  h.b.dealDamage(u, e, { amount: 1000, type: 'true' });
  assert.ok(Math.abs((u.hp - hp) - 50) < 1e-6);
  const event = h.hooksOf('heal').filter((c) => c.source === u).at(-1);
  assert.equal(event.opts?.lifesteal, true);
});

test('汲取者之心: +30 % ATK / +30 ASPD and a 1 %/s drain that never reaches 1 HP', () => {
  const h = field(HEART);
  const u = h.unit(1);
  assert.ok(Math.abs(u.s.atk - u.base.atk * 1.3) < 1e-6);
  assert.equal(u.s.aspd, u.base.aspd + 30);
  u.hp = 10;
  h.run(1.2);
  assert.ok(u.hp >= 1 && u.hp < 10, `drain stops at 1 HP (hp ${u.hp})`);
});

test('汲取者之镰: doubles lifesteal, stats and drain during a skill, and sets 无法被治疗', () => {
  const h = field(SCYTHE);
  const u = h.unit(1), e = h.enemies()[0];
  u.hp = u.s.maxHp * 0.5;
  const hp = u.hp;
  h.b.dealDamage(u, e, { amount: 1000, type: 'true' });
  assert.ok(Math.abs((u.hp - hp) - 50) < 1e-6, '5 % without a skill');
  u.skill.active = true;
  u.skill.timeLeft = 999;
  const hp2 = u.hp;
  h.b.dealDamage(u, e, { amount: 1000, type: 'true' });
  assert.ok(Math.abs((u.hp - hp2) - 100) < 1e-6, '10 % during a skill');
  h.run(0.6);
  assert.ok(u.s.atk > u.base.atk * 1.3, 'ATK bonus doubles');
  assert.ok(u.buffs.some((b) => b.flags?.noHeal), '无法被治疗 while doubled');
  assert.equal(h.b.errorCount, 0);
});

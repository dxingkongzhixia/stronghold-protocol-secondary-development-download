// 瑰盐 S1 上佳的应急药呀 is a one-heal scale skill. S2 绝妙的长效药呀's deferred-damage hooks must exist only while S2 is
// selected; otherwise an ally hit under S1 is cut by 20 % and starts a 5 s HP-loss that S1 never asked for.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chessRec, makeBattle } from '../helpers/battleHarness.js';

const patient = chessRec({ id: 'test_patient', skill: null, stats: { maxHp: 10000, def: 0, res: 0 } });

function field(skillIndex) {
  const h = makeBattle({
    defs: { chess: { test_patient: patient } },
    units: [
      { chessId: 'chess_char_4_08_a', skillIndex, row: 10, col: 3 },
      { chessId: 'test_patient', row: 10, col: 4 },
    ],
    autoFinish: false, hooks: ['damaged'], captureNoisy: true,
  });
  h.step();
  return h;
}

function close(actual, expected) {
  assert.ok(Math.abs(actual - expected) < 1e-6, `expected ${expected}, got ${actual}`);
}

for (const type of ['phys', 'arts']) {
  test(`瑰盐 S1: an ally takes the full ${type} hit and gets no S2 长效药`, () => {
    const h = field(0);
    const u = h.unit('chess_char_4_08_a'), p = h.unit('test_patient');
    assert.equal(u.skill.id, 'skchr_rosesa_1');
    p.hp = p.s.maxHp * 0.5;
    assert.ok(u.skill.activate('test', { free: true }));
    assert.ok(u.skill.active && u.skill.pending, 'S1 is armed while the hit lands');
    const before = p.hp;
    h.b.dealDamage(null, p, { amount: 1000, type });
    close(before - p.hp, 1000);
    assert.equal(p.findBuff('rosesa:dot'), null);
    h.step();
    assert.equal(h.hooksOf('damaged').filter((c) => c.target === p && c.dmg.tags.includes('hpLoss')).length, 0);
  });

  test(`瑰盐 S2: an ally's ${type} hit is deferred 20 % in five HP-loss ticks`, () => {
    const h = field(1);
    const u = h.unit('chess_char_4_08_a'), p = h.unit('test_patient');
    assert.equal(u.skill.id, 'skchr_rosesa_2');
    p.hp = p.s.maxHp * 0.5;
    assert.ok(u.skill.activate('test', { free: true }));
    assert.ok(u.skill.active);
    const before = p.hp;
    h.b.dealDamage(null, p, { amount: 1000, type });
    close(before - p.hp, 800);
    assert.ok(p.findBuff('rosesa:dot'));
    h.run(6.1);
    const ticks = h.hooksOf('damaged').filter((c) => c.target === p && c.dmg.tags.includes('hpLoss'));
    assert.equal(ticks.length, 5);
    for (const tick of ticks) close(tick.amount, 40);
    assert.equal(p.findBuff('rosesa:dot'), null);
  });
}

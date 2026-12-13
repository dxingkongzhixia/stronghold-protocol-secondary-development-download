import test from 'node:test';
import assert from 'node:assert/strict';
import { makeBattle, chessRec, enemyRec } from '../helpers/battleHarness.js';

const TOCKA = 'char_4244_tocka';
const DIY = (charId, skillIndex = 0) => ({
  uid: 1, diy: { slot: 'chess_char_6_diy1_a', charId, skillIndex, uniEquipId: null }, row: 10, col: 6,
});
const inert = (id) => chessRec({ id, skill: null, stats: { maxHp: 1e7, atk: 0, def: 0, blockCnt: 0 } });
const manual = (id) => chessRec({
  id,
  skill: {
    skillId: 'sk_test_manual', skillType: 'MANUAL', durationType: 'NONE', duration: 0,
    spType: 'INCREASE_WITH_TIME', spCost: 10, initSp: 0, trigger: { rule: 'DEFAULT' }, bb: {},
  },
  stats: { maxHp: 1e7, atk: 0, def: 0, blockCnt: 0 },
  rangeGrid: [[0, 0], [0, 1], [0, -1]],
});

function battle({ skillIndex, units, defs = {} }) {
  const h = makeBattle({
    units: [DIY(TOCKA, skillIndex), ...units],
    defs: { chess: { ...defs }, enemies: {} },
    enemies: [], timeLimit: 40, autoFinish: false, seed: 3,
  });
  h.step();
  return h;
}

test('冻河 S2: the mark fires when the holder opens its skill, not only on the 0.2 s poll', () => {
  const h = battle({ skillIndex: 1, units: [{ chessId: 'mate', row: 10, col: 8 }], defs: { mate: manual('mate') } });
  const u = h.b.units.find((x) => x.kind === 'op' && x.def?.charId === TOCKA);
  const mate = h.unit('mate');
  assert.equal(u.skill.activate('test', { free: true }), true, 'S2 casts');
  assert.ok(mate.findBuff('trigger:effect'), 'the ally holds the S2 mark');
  assert.equal(u.mem.tockaEmpower, true, 'applying the mark arms T2');
  u.mem.tockaEmpower = false;
  h.run(0.2);
  assert.equal(mate.skill.activate('test', { free: true }), true, 'the holder opens its skill');
  assert.equal(mate.findBuff('trigger:effect'), null, 'the mark is consumed');
  assert.ok(mate.findBuff('tocka:s2aspd'), 'the holder gains the ASPD buff');
  assert.equal(u.mem.tockaEmpower, false, 'triggering the mark does not arm T2');
});

test('冻河 T2: an 印痕 is not spent by S3 attacks, only by the next normal attack after S3', () => {
  const h = makeBattle({
    units: [DIY(TOCKA, 2)],
    defs: { enemies: { e: enemyRec({ key: 'e', hp: 1e7, atk: 0, speed: 0, bat: 1 }) } },
    enemies: [{ key: 'e', pos: [10, 7] }], timeLimit: 40, autoFinish: false, seed: 3,
  });
  h.step();
  const u = h.b.units.find((x) => x.kind === 'op' && x.def?.charId === TOCKA);
  const e = h.enemies()[0];
  assert.equal(u.skill.activate('test', { free: true }), true, 'S3 casts');
  u.mem.tockaEmpower = true;
  h.run(1.5);
  assert.equal(u.mem.tockaEmpower, true, 'S3 attacks leave the 印痕 armed');
  assert.equal(e.findBuff('tocka:weak'), null, 'and do not apply the T2 burst');
  u.skill.end('test');
  assert.ok(h.runUntil(() => e.findBuff('tocka:weak'), 4), 'the next normal attack spends it');
  assert.equal(u.mem.tockaEmpower, false, 'the normal attack consumes the 印痕');
});

test('冻河 S3: when the marked ally opens its skill the mark moves to another ally', () => {
  const h = battle({
    skillIndex: 2,
    units: [{ chessId: 'm1', row: 10, col: 7 }, { chessId: 'm2', row: 10, col: 8 }],
    defs: { m1: manual('m1'), m2: manual('m2') },
  });
  const u = h.b.units.find((x) => x.kind === 'op' && x.def?.charId === TOCKA);
  const m1 = h.unit('m1'), m2 = h.unit('m2');
  assert.equal(u.skill.activate('test', { free: true }), true, 'S3 casts');
  const holder = m1.findBuff('trigger:effect') ? m1 : m2;
  const other = holder === m1 ? m2 : m1;
  assert.ok(holder.findBuff('trigger:effect'), 'one ally holds the S3 mark');
  h.run(0.2);
  assert.equal(holder.skill.activate('test', { free: true }), true, 'the holder opens its skill');
  assert.equal(holder.findBuff('trigger:effect'), null, 'the old mark is gone');
  assert.ok(other.findBuff('trigger:effect'), 'the mark moved to the other ally');
});

test('冻河 S1: a re-trigger keeps the larger of the old remaining shield and the new shield', () => {
  const h = battle({ skillIndex: 0, units: [{ chessId: 'mate', row: 10, col: 8 }], defs: { mate: inert('mate') } });
  const u = h.b.units.find((x) => x.kind === 'op' && x.def?.charId === TOCKA);
  const mate = h.unit('mate');
  assert.equal(u.skill.activate('test', { free: true }), true, 'first S1 cast');
  assert.ok(mate.findBuff('trigger:effect'), 'the ally is marked');
  h.b.dealDamage(mate, mate, { amount: 10, type: 'phys' });
  const first = mate.findBuff('tocka:shield');
  assert.ok(first?.shield > 0, 'the first shield is up');
  first.shield = 1e9;
  assert.equal(u.skill.activate('test', { free: true }), true, 'second S1 cast');
  h.b.dealDamage(mate, mate, { amount: 10, type: 'phys' });
  assert.ok(mate.findBuff('tocka:shield').shield >= 1e9 - 10, 'the larger old shield is kept');
});

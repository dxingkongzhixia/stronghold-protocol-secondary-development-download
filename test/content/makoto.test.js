// test/content/makoto.test.js — 结城理 (char_4217_makoto), the custom tier-3 <傀儡师> chess:
// S3's persona attack is 弱点伤害, S1's heal-instead uses 俄耳甫斯's attack range, and the S3 俄耳甫斯 aura (dodge / heal)
// covers the persona's range and 结城理 himself. Run: node --test test/content/makoto.test.js

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeBattle, enemyRec } from '../helpers/battleHarness.js';
import { getDefaultSource } from '../../server/sim/simdata.js';
import { FX_BINDINGS, bindingEffects } from '../../public/js/render/vfx/skills.js';

const ds = getDefaultSource();
const MAK = 'chess_char_4217_makoto_a';
const IDX = (id, skillId) => ds.rawChess(id).skills.find((s) => s.skillId === skillId).index;
const dummy = (key, o = {}) => enemyRec({ key, hp: 1e6, speed: 0, atk: 0, ...o });
const done = (h) => assert.deepEqual(h.b.errors.map((e) => `${e.label} ${e.message}`), []);

test('结城理 S3: the persona attack is 弱点伤害 (the type the target resists less)', () => {
  const h = makeBattle({
    timeLimit: 30, autoFinish: false, seed: 3, captureNoisy: true, hooks: ['hit'],
    units: [{ chessId: MAK, row: 10, col: 4, skillIndex: IDX(MAK, 'skchr_makoto_3') }],
  });
  h.step();
  const u = h.unit(MAK);
  // high DEF / low RES => arts; low DEF / high RES => physical (the base type is arts)
  const tank = h.spawn('tank', { pos: [10, 5], def: dummy('tank', { def: 2000, res: 0 }) });
  const mage = h.spawn('mage', { pos: [10, 6], def: dummy('mage', { def: 0, res: 200 }) });
  u.skill.gainSp(999);
  assert.equal(u.skill.activate('test'), true);
  assert.ok(h.runUntil(() => h.hooksOf('hit').some((c) => c.source === u && c.target === tank && c.dmg?.type === 'arts')
    && h.hooksOf('hit').some((c) => c.source === u && c.target === mage && c.dmg?.type === 'phys'), 10),
  'the S3 hits pick the favorable type');
  done(h);
});

test('结城理 S1: 俄耳甫斯 heals a <50 % ally inside the persona range, never one outside it', () => {
  const h = makeBattle({
    timeLimit: 30, autoFinish: false, seed: 3, captureNoisy: true, hooks: ['heal', 'hit', 'attack'],
    units: [
      { chessId: MAK, row: 10, col: 4, skillIndex: IDX(MAK, 'skchr_makoto_1') },
      { chessId: 'chess_char_1_02_a', row: 10, col: 7 },   // 3 tiles away: old radius 3, outside the x-1 range
      { chessId: 'chess_char_1_08_a', row: 10, col: 5 },   // inside the x-1 range
    ],
  });
  h.step();
  const u = h.unit(MAK);
  const outside = h.unit(2), inside = h.unit(3);
  outside.hp = outside.s.maxHp * 0.10;
  inside.hp = inside.s.maxHp * 0.30;
  h.spawn('e', { pos: [10, 6], def: dummy('e') });       // an attack target for the persona
  u.skill.gainSp(999);
  assert.equal(u.skill.activate('test'), true);
  h.run(3);
  const heals = h.hooksOf('heal').filter((c) => c.source === u);
  assert.ok(heals.some((c) => c.target === inside), 'the in-range 30 % ally is healed');
  assert.ok(heals.every((c) => c.target !== outside), 'the out-of-range 10 % ally is not');
  // the heal keeps the swing: performAttack emits the attack (and the client plays Doll_Skill_1_Attack) at the ally
  assert.ok(h.hooksOf('attack').some((c) => c.attacker === u && (c.targets || []).includes(inside)),
    'the heal is an attack on the ally, so the persona animation still plays');
  assert.ok(h.eventsOf('fx').some((e) => e[1] === 'makotoSluggish'), 'the T1 official cue is emitted');
  done(h);
});

test('结城理 S3: the 俄耳甫斯 dodge / heal aura covers the persona range and 结城理 himself', () => {
  const h = makeBattle({
    timeLimit: 30, autoFinish: false, seed: 3, captureNoisy: true,
    units: [
      { chessId: MAK, row: 10, col: 4, skillIndex: IDX(MAK, 'skchr_makoto_3') },
      { chessId: 'chess_char_1_02_a', row: 10, col: 5 },   // inside x-1
      { chessId: 'chess_char_1_08_a', row: 10, col: 7 },   // 3 tiles away: outside x-1
    ],
  });
  h.step();
  const u = h.unit(MAK);
  const inside = h.unit(2), outside = h.unit(3);
  u.skill.gainSp(999);
  assert.equal(u.skill.activate('test'), true);
  h.run(1);
  u.trait.dollNo = 2;                                      // 俄耳甫斯 (the S3 second persona)
  h.run(1);
  assert.ok(u.findBuff('makoto:orpheus'), '俄耳甫斯 out');
  assert.ok(u.findBuff('makoto:orpheusDodge'), '结城理 himself dodges');
  assert.ok(inside.findBuff('makoto:orpheusDodge'), 'an ally in the range dodges');
  assert.ok(!outside.findBuff('makoto:orpheusDodge'), 'an ally outside the range does not');
  h.b.emit('dollSwap', { unit: u, form: null });             // the persona ends: S.E.E.S.队长
  assert.ok(h.eventsOf('fx').some((e) => e[1] === 'makotoAllout'), 'the T2 official cue is emitted');
  done(h);
});

test('FX_BINDINGS: the switch cue plays makoto_change_01 and the all-out cue makoto_talent_chance_01', () => {
  for (const sid of ['skchr_makoto_1', 'skchr_makoto_2', 'skchr_makoto_3']) {
    assert.equal(FX_BINDINGS[sid]?.makotoSluggish?.owner, 'id');
    assert.equal(FX_BINDINGS[sid]?.makotoAllout?.owner, 'id');
    assert.deepEqual(bindingEffects(null, FX_BINDINGS[sid].makotoSluggish), ['makoto_change_01']);
    assert.deepEqual(bindingEffects(null, FX_BINDINGS[sid].makotoAllout), ['makoto_talent_chance_01']);
  }
});

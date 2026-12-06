// 蕾缪安's DEA-X 「胜算」: damage after DEF scales with her distance to the target (min_dist … max_dist), and the
// module's 跨境追缉许可 detects Laterano-nation allies without the bond; the personal addend applies only to Lemuen.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { getVersionData } from '../../server/data.js';
import { DataSource } from '../../server/sim/simdata.js';
import { setGameData } from '../../server/sim/content/support/index.js';
import { TIER_KITS } from '../../server/sim/content/kits/index.js';
import { makeBattle, enemyRec } from '../helpers/battleHarness.js';

const data = getVersionData('act3autochess@V3_1_1', { log: { info() {}, warn() {}, error() {} } });
const DEA_X = 'uniequip_003_lemuen';
const DEA_Y = 'uniequip_002_lemuen';
const LEMUEN_KIT = TIER_KITS[5]['chess_char_6_01_a'];

before(() => setGameData(data));
after(() => setGameData(null));

function battle(units) {
  // The injected kit keeps the act3 id but the hand-authored Lemuen kit; 'generic' leaves the training dummies kit-free.
  return makeBattle({
    units, data: new DataSource(data), content: 'generic', kits: { chess_char_6_18_a: LEMUEN_KIT }, autoFinish: false, seed: 1,
  });
}

function lemuen(uid, col, skillIndex, moduleId, potential = 6) {
  return { uid, row: 9, col, chessId: 'chess_char_6_18_b', skillIndex, moduleId, potential };
}

function foe(h, row, col, { rank = 'NORMAL', hp = 100000 } = {}) {
  return h.b.spawnEnemy('target', {
    pos: [row, col],
    def: enemyRec({ key: 'target', speed: 0, rank, hp, def: 0, res: 0 }),
  });
}

function open(u) {
  u.skill.gainSp(9999, 'test');
  return u.skill.activate('test');
}

function approx(actual, expected, message = 'damage') {
  assert.ok(Math.abs(actual - expected) < 1e-4, `${message}: expected ${expected}, got ${actual}`);
}

for (const moduleId of [DEA_X, DEA_Y]) {
  test(`lemuen ${moduleId}: distance on normal shots and S1, SP on surviving hits`, () => {
    const h = battle([lemuen(1, 3, 0, moduleId)]);
    h.step();
    const u = h.unit(1);
    u.atkCd = 999;
    // Distances 1 … 4 (the DEA-X ramp is min_dist 1 … max_dist 4.5): 1, 1 + 0.15/3.5, 1 + 0.3/3.5, 1 + 0.45/3.5.
    const targets = [1, 2, 3, 4].map((dx) => ({
      e: foe(h, 9, 3 + dx), scale: moduleId === DEA_X ? 1 + 0.15 * Math.min(1, (dx - 1) / 3.5) : 1,
    }));
    for (const { e, scale } of targets) {
      const hp = e.hp;
      u.skill.sp = 0;
      assert.ok(h.b.forceAttack(u, [e]));
      assert.ok(h.runUntil(() => e.hp < hp, 2));
      approx(hp - e.hp, (u.s.atk - e.s.def) * scale);
      assert.equal(u.skill.sp, moduleId === DEA_Y ? 2 : 1, 'attack SP plus the selected trait');
    }
    const lethal = foe(h, 9, 4, { hp: 1 });
    u.skill.sp = 0;
    assert.ok(h.b.forceAttack(u, [lethal]));
    assert.ok(h.runUntil(() => !lethal.alive, 2));
    assert.equal(u.skill.sp, 1, 'only attack SP on a kill');

    assert.ok(open(u));
    const pair = [targets[1], targets[3]];
    const hp = pair.map(({ e }) => e.hp);
    assert.ok(h.b.forceAttack(u, pair.map(({ e }) => e)));
    assert.ok(h.runUntil(() => pair.every(({ e }, i) => e.hp < hp[i]), 2));
    pair.forEach(({ e, scale }, i) => approx(hp[i] - e.hp, (u.s.atk * u.skill.bb['attack@atk_scale'] - e.s.def) * scale));
    h.invariants();
  });
}

for (const [skillIndex, tag] of [[1, 'snipe'], [2, 'bombard']]) {
  test(`lemuen DEA-X scales the S${skillIndex + 1} ${tag} hit`, () => {
    const h = battle([lemuen(1, 3, skillIndex, DEA_X)]);
    h.step();
    const u = h.unit(1);
    u.atkCd = 999;
    const snipe = tag === 'snipe';
    const e = foe(h, 9, 6, { rank: snipe ? 'BOSS' : 'NORMAL' });
    if (snipe) h.b.addBuff(e, { key: 'lemuen:wanted', visible: true }); // S2 only aims at a wanted target
    let damage;
    h.b.on('damaged', (c) => {
      if (c.source === u && c.target === e && c.dmg.tags.includes(tag)) damage = c.amount;
    });
    assert.ok(open(u));
    assert.ok(h.runUntil(() => damage != null, 12), tag);
    const atkScale = u.skill.bb[snipe ? 'attack@fin_atk_scale' : 'attack@proj_atk_scale_1'];
    const distanceScale = 1 + 0.15 * (3 - 1) / 3.5;
    approx(damage, (u.s.atk * atkScale - e.s.def) * distanceScale * (snipe ? 1.35 : 1));
    h.invariants();
  });
}

test('lemuen DEA-X uses each active talent at its own potential for Laterano and personal Wanted damage', () => {
  const h = battle([lemuen(1, 2, 0, DEA_X), lemuen(2, 3, 0, DEA_X, 4), lemuen(3, 4, 0, DEA_Y),
    { uid: 4, chessId: 'chess_char_3_16_a', row: 9, col: 8 }, // Archetto (Laterano)
    { uid: 5, chessId: 'chess_char_3_27_a', row: 9, col: 7 }]);
  const e = foe(h, 9, 9, { rank: 'ELITE' });
  h.step();
  for (const u of h.allies()) u.atkCd = 999;
  // Only Archetto can detect the target. All three Lemuens are beyond the DEA-X distance cap.
  const hit = (uid) => h.b.dealDamage(h.unit(uid), e, { amount: 100, type: 'phys', isAttack: true });
  h.run(3.9);
  assert.equal(e.findBuff('lemuen:wanted'), null);
  h.run(0.1);
  assert.ok(e.findBuff('lemuen:wanted'));
  approx(hit(4), 125);
  approx(hit(1), 135 * 1.15);
  approx(hit(2), 132 * 1.15, 'her own 1.22 + 0.10 exceeds the shared 1.25');
  approx(hit(3), 125, 'DEA-Y receives the ally bonus');
  approx(hit(5), 100, 'another nation');
  h.b.retreat(h.unit(1));
  assert.equal(e.findBuff('lemuen:wanted'), null, 'the lower-potential source still needs six seconds');
  h.run(1.9);
  assert.equal(e.findBuff('lemuen:wanted'), null);
  h.run(0.1);
  assert.ok(e.findBuff('lemuen:wanted'));
  approx(hit(4), 122);
  approx(hit(2), 132 * 1.15);
  h.invariants();
});

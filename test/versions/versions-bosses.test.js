// test/versions/versions-bosses.test.js — the act3 bosses (boss_11–17, server/sim/content/bosses.js kitFnC / kitSpider / kitEel /
// kitDyjsfg): the enemy keys are in BOSS_KITS and their core mechanics act on a version battle — 械 summons its units,
// 蛛 dodges as its HP drops, 电 adds neural damage, 矩兽 reduces damage, tramples, overloads and empties the field on death.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DataSource } from '../../server/sim/simdata.js';
import { setGameData } from '../../server/sim/content/support/index.js';
import { BOSS_KEYS } from '../../server/sim/content/bosses.js';
import { TRAP_KEY, HORN_KEY, HORN_DEF, spawnTrap, activateTrap } from '../../server/sim/content/traps.js';
import { makeBattle } from '../helpers/battleHarness.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const DIR = path.join(ROOT, 'data', 'versions', 'act3autochess-v3_1');
const ACT3 = Object.fromEntries(fs.readdirSync(DIR).filter((f) => f.endsWith('.json')).map((f) => [path.basename(f, '.json'), JSON.parse(fs.readFileSync(path.join(DIR, f), 'utf8'))]));
const ds = new DataSource(ACT3);
const buffs = (u, key) => u.buffs.filter((b) => b.key === key);

after(() => setGameData(null));

function field(bossKey, extra = {}) {
  setGameData(ACT3);
  return makeBattle({
    data: ds, seed: 11, autoFinish: false,
    units: [{ chessId: 'chess_char_1_02_a', row: 9, col: 6 }],
    enemies: [{ key: bossKey, time: 0, pos: [6, 6] }],
    ...extra,
  });
}

test('the act3 boss keys are registered', () => {
  for (const k of ['enemy_9029_acfnc', 'enemy_9029_acfnc_2', 'enemy_9035_acspider', 'enemy_9035_acspider_2', 'enemy_9037_aceel', 'enemy_9037_aceel_2', 'enemy_2124_dyjsfg']) {
    assert.ok(BOSS_KEYS.includes(k), k);
  }
});

test('假想敌：械 attacks summon 量变之械 and a low HP 冲击之械', () => {
  const h = field('enemy_9029_acfnc');
  h.step(1);
  const boss = h.enemies()[0];
  const ally = h.allies()[0];
  h.b.dealDamage(boss, ally, { amount: 50, type: 'phys', isAttack: true });
  h.step(1);
  assert.ok(h.b.enemies.some((e) => e.defId === 'enemy_9028_acfncb'), '量变之械');
  h.b.dealDamage(ally, boss, { amount: boss.s.maxHp * 0.85, type: 'true' });
  h.step(2);
  assert.ok(h.b.enemies.some((e) => e.defId === 'enemy_9027_acfnca'), '冲击之械');
});

test('假想敌：蛛 dodges after losing a quarter of its HP', () => {
  const h = field('enemy_9035_acspider');
  h.step(1);
  const boss = h.enemies()[0];
  const ally = h.allies()[0];
  h.b.dealDamage(ally, boss, { amount: boss.s.maxHp * 0.3, type: 'true' });
  h.step(2);
  assert.ok(buffs(boss, 'reg:evade').length > 0, 'dodge buff');
});

test('假想敌：电 adds neural damage on its attacks', () => {
  const h = field('enemy_9037_aceel');
  h.step(1);
  const boss = h.enemies()[0];
  const ally = h.allies()[0];
  ally.elem.neural = 0;
  h.b.dealDamage(boss, ally, { amount: 50, type: 'arts', isAttack: true });
  h.step(1);
  assert.ok(ally.elem.neural > 0, `neural ${ally.elem.neural}`);
});

test('矩兽: overload below half HP, and it brings its 后兽 (PRTS)', () => {
  const h = field('enemy_2124_dyjsfg');
  h.step(1);
  const boss = h.enemies()[0];
  // The handbook / base record is one slot; the 最终攻势 level override raises it to 2 (test/sim/r100-beast-block.test.js).
  assert.equal(boss.blockWeight, 1, 'base record: one slot');
  assert.ok(h.b.enemies.some((e) => e.alive && e.defId === 'enemy_2123_dyjsww'), '后兽 spawns with 矩兽');
  h.b.dealDamage(null, boss, { amount: boss.s.maxHp * 0.6, type: 'true' });
  h.step(2);
  assert.ok(buffs(boss, 'reg:overload').length > 0, 'overload');
  assert.equal(boss.blockWeight, 1, 'Overload.block_volume 1');
});

test('假想敌：械 enters its armour form below half HP (PRTS) and summons two 冲击之械', () => {
  const h = field('enemy_9029_acfnc');
  h.step(1);
  const boss = h.enemies()[0];
  const ally = h.allies()[0];
  h.b.dealDamage(ally, boss, { amount: boss.s.maxHp * 0.55, type: 'true' });
  h.step(2);
  assert.ok(boss.hpRatio < 0.5);
  const armors = h.b.enemies.filter((e) => e.defId === 'enemy_9027_acfnca' && e.alive);
  assert.equal(armors.length, 2, 'two 冲击之械');
  const xs = armors.map((a) => a.spawnX).sort((a, c) => a - c);
  assert.equal(xs[1] - xs[0], 4, '2 tiles to each side (4 apart)');
  assert.equal(armors[0].spawnY, armors[1].spawnY, 'one row, 1 tile up from the mech');
});

test('械护甲形态: an off-side hit is still cut while one 冲击之械 lives (PRTS)', () => {
  const h = field('enemy_9029_acfnc', { units: [{ chessId: 'chess_char_1_02_a', row: 9, col: 4 }] });
  h.step(1);
  const boss = h.enemies()[0];
  const ally = h.allies()[0];
  h.b.dealDamage(ally, boss, { amount: boss.s.maxHp * 0.55, type: 'true' });
  h.step(2);
  const armors = h.b.enemies.filter((e) => e.defId === 'enemy_9027_acfnca' && e.alive);
  assert.equal(armors.length, 2);
  const left = armors.find((a) => a.x < boss.x);
  assert.ok(left, 'a left 冲击之械');
  h.b.kill(left, null);                       // the source's side no longer has an armour
  const dealt = h.b.dealDamage(ally, boss, { amount: 4000, type: 'phys', canDodge: false });
  // 4000 × 0.5 - 600 DEF ≈ 1400; without the cut it would be ≈ 3400.
  assert.ok(dealt < 2500, `off-side hit cut (${dealt})`);
});

test('假想敌：影役 lowers the block count of operators around it (not other enemies)', () => {
  const h = makeBattle({
    data: ds, seed: 11, autoFinish: false,
    units: [{ chessId: 'chess_char_1_02_a', row: 9, col: 6 }],
    enemies: [{ key: 'enemy_9034_acblk', time: 0, pos: [9, 5] }],
  });
  setGameData(ACT3);
  h.run(1.5);
  const a = h.allies()[0];
  assert.ok(buffs(a, 'reg:blockdown').length > 0, 'reg:blockdown on the operator');
  assert.equal(a.s.blockCnt, Math.max(0, a.base.blockCnt - 1), 'the operator loses one block');
});

test('假想敌：镜波 gives the lowest-RES enemy +10 RES on death; 镜眼 slows the caster of arts damage', () => {
  const h = makeBattle({
    data: ds, seed: 11, autoFinish: false,
    units: [{ chessId: 'chess_char_1_02_a', row: 9, col: 6 }],
    enemies: [
      { key: 'enemy_9031_acrefd', time: 0, pos: [9, 7] },
      { key: 'enemy_1067_snslime_2', time: 0, pos: [9, 8] },
      { key: 'enemy_9039_acrefm', time: 0, pos: [10, 5] },
    ],
  });
  setGameData(ACT3);
  h.step(1);
  const [refd, low, refm] = h.enemies();
  const ally = h.allies()[0];
  const res0 = low.s.res;
  h.b.kill(refd, ally);
  h.step(1);
  assert.ok(low.s.res > res0, `RES ${res0} → ${low.s.res} (镜波 +10 on a nearby enemy)`);
  const aspd0 = ally.s.aspd;
  h.b.dealDamage(ally, refm, { amount: 20, type: 'arts', isAttack: true });
  h.step(1);
  assert.ok(ally.s.aspd < aspd0, `ASPD ${aspd0} → ${ally.s.aspd} (镜眼 -50)`);
});

test('假想敌：械 attacks the whole field (PRTS)', () => {
  const h = makeBattle({
    data: ds, seed: 11, autoFinish: false,
    units: [{ chessId: 'chess_char_1_02_a', row: 10, col: 3 }],
    enemies: [{ key: 'enemy_9029_acfnc', time: 0, pos: [12, 20] }],
  });
  setGameData(ACT3);
  h.step(1);
  const ally = h.allies()[0];
  const hp0 = ally.hp;
  h.run(11);
  assert.ok(ally.hp < hp0, 'a far operator is hit (rangeRadius 0 in data, the field-wide attack is scripted)');
});

test('假想敌：械 洪流攻势 summons 量变之械 on the four tiles around the highest-block operator of each side (PRTS)', () => {
  const units = [
    { chessId: 'chess_char_1_02_a', row: 9, col: 6 },
    { chessId: 'chess_char_1_02_a', row: 9, col: 14 },
  ];
  const h = makeBattle({ data: ds, seed: 11, autoFinish: false, units, enemies: [{ key: 'enemy_9029_acfnc', time: 0, pos: [6, 10] }] });
  setGameData(ACT3);
  h.step(1);
  h.run(26);
  const gears = h.b.enemies.filter((e) => e.alive && e.defId === 'enemy_9028_acfncb');
  const around = (a) => gears.filter((g) => Math.abs(g.spawnY - a.tileR) + Math.abs(g.spawnX - a.tileC) === 1);
  assert.ok(h.allies().some((a) => around(a).length >= 3),
    `four tiles around a high-block operator (${JSON.stringify(h.allies().map((a) => [a.y, a.x, around(a).length]))} / ${JSON.stringify(gears.map((g) => [g.spawnY, g.spawnX]))})`);
  const locks = h.eventsOf('fx').filter((c) => c[1] === 'lock' && c[4]?.skill === 'acfnc:squad');
  assert.ok(locks.length >= 1, 'the chosen operator gets the official lock effect');
});

test('假想敌：铳 dies → every other 铳 / 碎铳之簧 is killed (PRTS 天赋)', () => {
  const h = makeBattle({
    data: ds, seed: 11, autoFinish: false,
    units: [{ chessId: 'chess_char_1_02_a', row: 9, col: 6 }],
    enemies: [
      { key: 'enemy_9017_achunt_2', time: 0, pos: [6, 6] },
      { key: 'enemy_9018_actrpa', time: 0, pos: [6, 8] },
    ],
  });
  setGameData(ACT3);
  h.step(1);
  const gun = h.enemies().find((e) => e.defId === 'enemy_9017_achunt_2');
  const spring = h.enemies().find((e) => e.defId === 'enemy_9018_actrpa');
  assert.ok(gun && spring);
  h.b.kill(gun, null);
  h.step(1);
  assert.ok(!spring.alive, 'the spring leaves with the 铳');
});

test('假想敌：茧 hits up to three operators per side in one attack (PRTS)', () => {

  const units = [
    { chessId: 'chess_char_1_02_a', row: 9, col: 0 },
    { chessId: 'chess_char_1_02_a', row: 10, col: 1 },
    { chessId: 'chess_char_1_02_a', row: 11, col: 2 },
    { chessId: 'chess_char_1_02_a', row: 12, col: 3 },
    { chessId: 'chess_char_1_02_a', row: 9, col: 6 },
  ];
  const h = makeBattle({ data: ds, seed: 11, autoFinish: false, units, enemies: [{ key: 'enemy_9035_acspider', time: 0, pos: [12, 13] }] });
  setGameData(ACT3);
  h.step(1);
  const before = new Map(h.allies().map((a) => [a.id, a.hp]));
  h.run(2.6);
  const hit = h.allies().filter((a) => a.hp < (before.get(a.id) ?? a.hp));
  assert.ok(hit.length >= 3, `several operators struck by one attack (hit ${hit.length})`);
});

// ---------------------------------------------------------------------------------------------------------------
// 后兽's 古雕伥 (trap_258_rgcssm) and the 亢角兽 it spits — server/sim/content/traps.js

test('后兽【并济】deploys a 古雕伥 in the target 8-neighbourhood (PRTS)', () => {
  const h = makeBattle({
    data: ds, seed: 11, autoFinish: false,
    units: [{ chessId: 'chess_char_1_02_a', row: 9, col: 6 }],
    enemies: [{ key: 'enemy_2123_dyjsww', time: 0, pos: [9, 10] }],
  });
  setGameData(ACT3);
  h.step(1);
  assert.equal(h.enemies().filter((e) => e.defId === TRAP_KEY).length, 0);
  h.run(31);
  const trap = h.enemies().find((e) => e.defId === TRAP_KEY && e.alive);
  assert.ok(trap, '古雕伥 deployed');
  const ally = h.allies()[0];
  assert.ok(Math.max(Math.abs(trap.tileR - ally.tileR), Math.abs(trap.tileC - ally.tileC)) <= 1, 'within 8 tiles');
  assert.equal(trap.blockWeight, 0, 'block 0');
  assert.equal(trap.base.tauntLevel, -1, 'taunt -1');
});

test('古雕伥 aura: phys/arts from outside the cross is cut to 25 % (PRTS)', () => {
  const h = makeBattle({
    data: ds, seed: 11, autoFinish: false,
    units: [{ chessId: 'chess_char_1_02_a', row: 9, col: 9 }, { chessId: 'chess_char_1_02_a', row: 12, col: 9 }],
    enemies: [],
  });
  setGameData(ACT3);
  h.step(1);
  const trap = spawnTrap(h.b, null, [9, 8]);
  assert.ok(trap);
  h.run(0.3);                                    // one aura tick
  const [inside, outside] = h.allies();
  const a = h.b.dealDamage(inside, trap, { amount: 10000, type: 'phys', canDodge: false });
  const b = h.b.dealDamage(outside, trap, { amount: 10000, type: 'phys', canDodge: false });
  assert.ok(a > 0 && Math.abs(b / a - 0.25) < 1e-9, `inside ${a}, outside ${b}`);
  const haste = buffs(trap, 'reg:trapHaste')[0];
  assert.ok(haste, 'enemies inside get the haste buff');
  assert.equal(haste.duration, 15, '雕伥加速 15 s (PRTS)');
});

test('后兽【无为】activates 古雕伥 on the second form; an active trap spits a 亢角兽 every 20 s (PRTS)', () => {
  const h = makeBattle({
    data: ds, seed: 11, autoFinish: false,
    units: [{ chessId: 'chess_char_1_02_a', row: 9, col: 6 }],
    enemies: [{ key: 'enemy_2123_dyjsww', time: 0, pos: [9, 10] }],
  });
  setGameData(ACT3);
  h.step(1);
  const tail = h.enemies().find((e) => e.defId === 'enemy_2123_dyjsww');
  const trap = spawnTrap(h.b, null, [9, 8]);
  const state = (t) => t.mem.ab.list.find((x) => x && x.zone);
  assert.equal(state(trap).active, false);
  // 【无为】 (data LevelUp.interval 500): the tick ability carries the form timer.
  tail.mem.ab.list.find((x) => x && x.level != null).level = 500;
  h.run(0.3);
  assert.equal(tail.mem.regForm2, true);
  assert.equal(state(trap).active, true, 'activated');
  h.run(21);
  assert.ok(h.enemies().some((e) => e.defId === HORN_KEY && e.alive), '亢角兽 summoned');
});

test('亢角兽 rests until attacked, then joins the fight (PRTS)', () => {
  const h = makeBattle({ data: ds, seed: 11, autoFinish: false, units: [{ chessId: 'chess_char_1_02_a', row: 12, col: 3 }], enemies: [] });
  setGameData(ACT3);
  h.step(1);
  const horn = h.b.spawnEnemy(HORN_KEY, {
    def: HORN_DEF, pos: [9, 6],
    route: { motion: 'WALK', start: [9, 6], end: [9, 6], steps: [{ t: 'wait', s: 99999 }] },
  });
  assert.ok(horn);
  h.step(1);
  assert.ok(buffs(horn, 'reg:hornRest').length > 0, 'resting');
  const bound = buffs(horn, 'reg:hornBound')[0];
  assert.ok(bound, '自缚');
  assert.equal(bound.duration, 150, '自缚 150 s (PRTS)');
  h.b.dealDamage(h.allies()[0], horn, { amount: 100, type: 'phys' });
  h.step(1);
  assert.ok(buffs(horn, 'reg:hornRest').length === 0, 'awake after a hit');
  const ready = buffs(horn, 'reg:hornReady')[0];
  assert.ok(ready, '临战');
  assert.equal(ready.mods.moveMul, 3, '临战移动速度 +200 % (×3)');
});

test('后兽: blocked, it makes its 100 % physical melee attack (PRTS)', () => {
  const h = makeBattle({
    data: ds, seed: 11, autoFinish: false,
    units: [{ chessId: 'chess_char_1_02_a', row: 9, col: 6 }],
    enemies: [{ key: 'enemy_2123_dyjsww', time: 0, pos: [9, 6.4] }],
  });
  setGameData(ACT3);
  h.step(1);
  const tail = h.enemies().find((e) => e.defId === 'enemy_2123_dyjsww');
  const ally = h.allies()[0];
  assert.equal(tail.blockedBy, ally, 'blocked by the operator');
  const hp = ally.hp;
  h.run(7); // its attack interval is 6 s
  assert.ok(ally.hp < hp, 'the blocked 后兽 attacks');
});

test('古雕伥 close-mouth: 20 DP, 150 s, no summon meanwhile, summons once on reopen, once per battle (PRTS 技能)', () => {
  const h = makeBattle({ data: ds, seed: 11, autoFinish: false, units: [], enemies: [] });
  setGameData(ACT3);
  h.step(1);
  const trap = spawnTrap(h.b, null, [9, 8]);
  assert.ok(trap);
  h.b.players[0].dp = 50;
  assert.equal(h.b.closeTrap(trap.id), false, 'inactive trap cannot be closed');
  activateTrap(h.b, trap);
  assert.equal(h.b.closeTrap(trap.id), true);
  assert.equal(h.b.players[0].dp, 30, '20 DP spent');
  assert.equal(h.b.trapState(trap.id).closed, true);
  const snap = h.b.snapshot();
  assert.ok(Array.isArray(snap.traps) && snap.traps.some((t) => t[0] === trap.id && t[2] === 1), 'snapshot carries the trap');
  // no spitting while closed: skip the 20 s timer
  const a = trap.mem.ab.list.find((x) => x && x.zone);
  h.run(21);
  assert.ok(!h.enemies().some((e) => e.defId === HORN_KEY), 'silent while closed');
  a.closedUntil = h.b.time - 1;                 // the 150 s are over
  h.step(1);
  assert.equal(h.b.trapState(trap.id).closed, false, 'reopened');
  assert.ok(h.enemies().some((e) => e.defId === HORN_KEY), 'summons once immediately on reopen');
  assert.equal(h.b.closeTrap(trap.id), false, 'one use per battle');
  const second = spawnTrap(h.b, null, [9, 10]);
  activateTrap(h.b, second);
  h.b.players[0].dp = 5;
  assert.equal(h.b.closeTrap(second.id), false, 'not enough DP');
});

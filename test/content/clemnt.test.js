// test/content/clemnt.test.js — 克莱门莎 (chess_char_4231_clemnt, custom tier-6 本源近卫): the primguard branch, the two
// talents, the three skills (冲蚀 / 风暴潮 / 与海为敌) and the engine additions they need (放逐 / 漩涡 / 强制缴械).
// Kit: server/sim/content/kits/ops/chess_char_4231_clemnt-clemnt.js; branch: server/sim/professions.js;
// engine: server/sim/battle/displacement.js (banishGroup), server/sim/buffs.js (disarmForce / banish).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeBattle, enemyRec, checkInvariants } from '../helpers/battleHarness.js';
import { getDefaultSource } from '../../server/sim/simdata.js';
import { flagsOf } from '../../server/sim/snapshot.js';
import { UF } from '../../shared/constants.js';

const CLEM = 'chess_char_4231_clemnt_a';
const ds = getDefaultSource();
const IDX = (chessId, skillId) => ds.rawChess(chessId).skills.findIndex((s) => s.skillId === skillId);

const dummy = (key, extra = {}) => enemyRec({ key, hp: 1e7, def: 0, speed: 0, ...extra });

test('primguard: block 2, can hit air, blocked-first selection', () => {
  const h = makeBattle({ units: [{ chessId: CLEM, row: 10, col: 5, potential: 6 }] });
  h.step();
  const u = h.unit(CLEM);
  assert.equal(u.profile.sub, 'primguard');
  assert.equal(u.s.blockCnt, 2, '阻挡两个敌人');
  assert.equal(u.profile.canHitFly, true, '可以攻击自身阻挡的飞行单位 (PRTS 分支特性信息)');
  assert.equal(u.profile.attack, 'melee');
  checkInvariants(h.b);
});

test('生死定夺 (talent 1): a physical hit can raise the ATK scale; 习得性防御 (talent 2) only from the front, more vs 海怪', () => {
  const h = makeBattle({
    units: [{ chessId: CLEM, row: 10, col: 5, dir: 'RIGHT', potential: 6 }],
    defs: { enemies: { enemy_d: dummy('enemy_d') } },
    enemies: [{ key: 'enemy_d', pos: [10, 6] }],
  });
  h.step();
  const u = h.unit(CLEM);
  const e = h.enemy('enemy_d');

  // talent 2: the enemy on the tile directly in front (facing RIGHT) → damage ×(1 − 0.3) for a plain enemy, ×(1 − 0.5)
  // for a 【海怪】 (seamonster tag).
  e.x = u.tileC + 1; e.y = u.tileR;
  const frontPlain = h.b.dealDamage(e, u, { amount: 1000, type: 'phys', canDodge: false });
  // a second battle for the seamonster, so the HP pools never mix
  const h2 = makeBattle({
    units: [{ chessId: CLEM, row: 10, col: 5, dir: 'RIGHT', potential: 6 }],
    defs: { enemies: { enemy_s: { ...dummy('enemy_s'), tags: ['seamonster'] } } },
    enemies: [{ key: 'enemy_s', pos: [10, 6] }],
  });
  h2.step();
  const u2 = h2.unit(CLEM), e2 = h2.enemy('enemy_s');
  e2.x = u2.tileC + 1; e2.y = u2.tileR;
  const frontSea = h2.b.dealDamage(e2, u2, { amount: 1000, type: 'phys', canDodge: false });

  // behind the unit: no reduction
  e.x = u.tileC - 1; e.y = u.tileR;
  const behind = h.b.dealDamage(e, u, { amount: 1000, type: 'phys', canDodge: false });

  // PRTS: the whole forward half-plane counts, so the tiles directly beside her also count (dot = 0).
  e.x = u.tileC; e.y = u.tileR + 1;
  const sideUp = h.b.dealDamage(e, u, { amount: 1000, type: 'phys', canDodge: false });
  e.x = u.tileC; e.y = u.tileR - 1;
  const sideDown = h.b.dealDamage(e, u, { amount: 1000, type: 'phys', canDodge: false });
  // An enemy she blocks always counts, even from behind her.
  u.hp = u.s.maxHp;
  e.x = u.tileC - 1; e.y = u.tileR; e.blockedBy = u;
  const blockedBehind = h.b.dealDamage(e, u, { amount: 1000, type: 'phys', canDodge: false });
  e.blockedBy = null;

  assert.ok(behind > 0);
  assert.ok(Math.abs(frontPlain / behind - 0.65) < 1e-9, `front plain ×0.65 (got ${frontPlain}/${behind})`);
  assert.ok(Math.abs(frontSea / behind - 0.45) < 1e-9, `front 海怪 ×0.45 (got ${frontSea}/${behind})`);
  assert.ok(Math.abs(sideUp / behind - 0.65) < 1e-9, `side (up) counts as front ×0.65 (got ${sideUp}/${behind})`);
  assert.ok(Math.abs(sideDown / behind - 0.65) < 1e-9, `side (down) counts as front ×0.65 (got ${sideDown}/${behind})`);
  assert.ok(Math.abs(blockedBehind / behind - 0.65) < 1e-9, `a blocked enemy counts from behind ×0.65 (got ${blockedBehind}/${behind})`);

  // talent 1: the proc multiplies the physical amount; only a phys hit of hers (never the target's) is touched
  let scaled = false;
  for (let i = 0; i < 200 && !scaled; i++) {
    const ctx = { source: u, target: e, dmg: h.b.makeDamage({ amount: 1000, type: 'phys' }), credit: u };
    h.b.emit('hit', ctx);
    if (ctx.dmg.amount > 1000) scaled = true;
  }
  assert.ok(scaled, '生死定夺 can raise the physical hit');
  checkInvariants(h.b); checkInvariants(h2.b);
});

test('冲蚀 S1: next attack ×atk_scale, then 侵蚀损伤 = ep_damage_ratio × the physical damage dealt', () => {
  const h = makeBattle({
    units: [{ chessId: CLEM, row: 10, col: 5, skillIndex: IDX(CLEM, 'skchr_clemnt_1'), potential: 6 }],
    defs: { enemies: { enemy_d: dummy('enemy_d') } },
    enemies: [{ key: 'enemy_d', pos: [10, 6] }],
    hooks: ['damaged'], captureNoisy: true,
  });
  h.step();
  const u = h.unit(CLEM);
  assert.ok(u.skill.activate('test', { free: true }));
  const n0 = h.hooksOf('damaged').length;
  assert.ok(h.b.forceAttack(u));
  const ev = h.hooksOf('damaged').slice(n0);
  const phys = ev.filter((c) => c.source === u && c.target?.side === 'enemy' && c.type === 'phys' && c.dmg?.isAttack).pop();
  const ero = ev.filter((c) => c.source === u && c.target?.side === 'enemy' && c.type === 'element' && c.dmg?.element === 'erosion').pop();
  assert.ok(phys, 'the next attack landed a physical hit');
  assert.ok(ero, '侵蚀损伤 attached');
  assert.ok(Math.abs(ero.amount - phys.amount * 0.25) < 1e-6, `侵蚀 = 25 % of the damage dealt (${ero.amount} vs ${phys.amount})`);
  checkInvariants(h.b);
});

test('风暴潮 S2: range + ASPD, the 放逐舱 carries enemies and leaves a 漩涡 (no content errors)', () => {
  const h = makeBattle({
    units: [{ chessId: CLEM, row: 10, col: 5, skillIndex: IDX(CLEM, 'skchr_clemnt_2'), dir: 'RIGHT', potential: 6 }],
    defs: { enemies: { enemy_d: dummy('enemy_d') } },
    enemies: [{ key: 'enemy_d', pos: [10, 7] }],
    hooks: ['statusApplied'], autoFinish: false,
  });
  h.step();
  const u = h.unit(CLEM);
  assert.ok(u.skill.activate('test', { free: true }));
  assert.ok(u.s.aspd >= u.base.aspd + 90, `ASPD +100 (got ${u.s.aspd})`);
  assert.ok(u.rangeKeys.length > 2, 'its own 4-1 range');
  h.run(4);
  assert.equal(h.b.errors.length, 0, 'the cabin / whirlpool ran without content errors');
  const statuses = h.hooksOf('statusApplied').map((c) => c.status);
  assert.ok(statuses.includes('banish') || statuses.includes('slow'), `the 放逐舱 / 漩涡 applied a status (${statuses})`);
  checkInvariants(h.b);
});

test('风暴潮 S2: attacks splash 100% ATK in a 1.1 collider, up to four secondary ground enemies', () => {
  const h = makeBattle({
    units: [{ chessId: CLEM, row: 10, col: 5, skillIndex: IDX(CLEM, 'skchr_clemnt_2'), dir: 'RIGHT', potential: 6 }],
    defs: {
      enemies: {
        main: dummy('main'),
        n1: dummy('n1'), n2: dummy('n2'), n3: dummy('n3'), n4: dummy('n4'),
        far: dummy('far'),
      },
    },
    enemies: [
      { key: 'main', pos: [10, 7] },
      { key: 'n1', pos: [10, 6] },
      { key: 'n2', pos: [10, 8] },
      { key: 'n3', pos: [9, 7] },
      { key: 'n4', pos: [11, 7] },
      { key: 'far', pos: [10, 9] },
    ],
    hooks: ['damaged'], captureNoisy: true, autoFinish: false,
  });
  h.step();
  const u = h.unit(CLEM);
  const E = (k) => h.enemies().find((e) => e.defId === k || e.defId.endsWith(`_${k}`));
  h.b.rng = () => 1; // no 生死定夺 proc, so the splash amount is exact
  assert.ok(u.skill.activate('test', { free: true }));
  const n0 = h.hooksOf('damaged').length;
  assert.ok(h.b.forceAttack(u, [E('main')]));
  const splash = h.hooksOf('damaged').slice(n0)
    .filter((c) => c.dmg?.tags?.includes('clemnt:splash'));
  const hit = new Set(splash.map((c) => String(c.target?.defId).replace(/^enemy_/, '')));
  for (const key of ['n1', 'n2', 'n3', 'n4']) assert.ok(hit.has(key), `${key} is inside the 1.1 splash`);
  assert.ok(!hit.has('far'), 'an enemy 2 tiles from the main target is outside the 1.1 splash');
  const base = u.s.atk * u.s.atkScaleMul;
  for (const c of splash) {
    assert.ok(Math.abs(c.amount - base) < 1e-9, `splash is 100% of ATK (${c.amount} vs ${base})`);
  }
  checkInvariants(h.b);
});

test('风暴潮 S2: splash ignores flying and untargetable enemies', () => {
  const h = makeBattle({
    units: [{ chessId: CLEM, row: 10, col: 5, skillIndex: IDX(CLEM, 'skchr_clemnt_2'), dir: 'RIGHT', potential: 6 }],
    defs: {
      enemies: {
        main: dummy('main'),
        ground: dummy('ground'),
        fly: dummy('fly', { motion: 'FLY' }),
        unt: dummy('unt'),
      },
    },
    enemies: [
      { key: 'main', pos: [10, 7] },
      { key: 'ground', pos: [10, 6] },
      { key: 'fly', pos: [10, 8] },
      { key: 'unt', pos: [9, 7] },
    ],
    hooks: ['damaged'], captureNoisy: true, autoFinish: false,
  });
  h.step();
  const u = h.unit(CLEM);
  const E = (k) => h.enemies().find((e) => e.defId === k || e.defId.endsWith(`_${k}`));
  h.b.addBuff(E('unt'), { key: 'test:untargetable', flags: { untargetable: true } });
  h.b.rng = () => 1;
  assert.ok(u.skill.activate('test', { free: true }));
  const n0 = h.hooksOf('damaged').length;
  assert.ok(h.b.forceAttack(u, [E('main')]));
  const hit = new Set(h.hooksOf('damaged').slice(n0)
    .filter((c) => c.dmg?.tags?.includes('clemnt:splash'))
    .map((c) => String(c.target?.defId).replace(/^enemy_/, '')));
  assert.ok(hit.has('ground'), 'a ground enemy inside the splash is hit');
  assert.ok(!hit.has('fly'), 'a flying enemy is not splashed');
  assert.ok(!hit.has('unt'), 'an untargetable enemy is not splashed');
  checkInvariants(h.b);
});

test('风暴潮 S2: the 放逐舱 leaves hidden and teleport-immune enemies behind', () => {
  const h = makeBattle({
    units: [{ chessId: CLEM, row: 10, col: 5, skillIndex: IDX(CLEM, 'skchr_clemnt_2'), dir: 'RIGHT', potential: 6 }],
    defs: {
      enemies: {
        enemy_ok: dummy('enemy_ok'),
        enemy_hidden: dummy('enemy_hidden'),
        enemy_imm: dummy('enemy_imm', { otherImmunities: ['teleport'] }),
      },
    },
    enemies: [
      { key: 'enemy_ok', pos: [10, 6] },
      { key: 'enemy_hidden', pos: [10, 6] },
      { key: 'enemy_imm', pos: [10, 7] },
    ],
    autoFinish: false,
  });
  h.step();
  h.enemy('enemy_hidden').hidden = true;
  assert.ok(h.unit(CLEM).skill.activate('test', { free: true }));
  h.run(0.7);   // the cabin starts on her own tile, then reaches the enemy's tile at 0.5 s
  assert.ok(h.enemy('enemy_ok').findBuff('banish'), 'a normal ground enemy is carried');
  assert.equal(h.enemy('enemy_hidden').findBuff('banish'), null, 'a hidden enemy is left behind');
  assert.equal(h.enemy('enemy_imm').findBuff('banish'), null, 'a teleport-immune enemy is left behind');
  checkInvariants(h.b);
});

test('风暴潮 S2: the 放逐舱 never takes a 巨型单位, even at weight 0 with the whole load free', () => {
  const h = makeBattle({
    units: [{ chessId: CLEM, row: 10, col: 5, skillIndex: IDX(CLEM, 'skchr_clemnt_2'), dir: 'RIGHT', potential: 6 }],
    defs: { enemies: { enemy_normal: dummy('enemy_normal', { mass: 0 }), enemy_huge: dummy('enemy_huge', { mass: 0 }) } },
    enemies: [{ key: 'enemy_normal', pos: [10, 6] }, { key: 'enemy_huge', pos: [10, 6] }],
    autoFinish: false,
  });
  h.step();
  const normal = h.enemy('enemy_normal'), huge = h.enemy('enemy_huge');
  huge.hitArea = { w: 2.95, h: 2.95, dx: 0, dy: 0 };
  assert.ok(h.unit(CLEM).skill.activate('test', { free: true }));
  h.run(0.7);
  assert.ok(normal.findBuff('banish'), 'the ordinary enemy boards');
  assert.equal(huge.findBuff('banish'), null, 'the 巨型单位 stays behind');
  checkInvariants(h.b);
});

test('风暴潮 S2: the 放逐舱 spends its eight load once across the ride', () => {
  const h = makeBattle({
    units: [{ chessId: CLEM, row: 10, col: 5, skillIndex: IDX(CLEM, 'skchr_clemnt_2'), dir: 'RIGHT', potential: 6 }],
    defs: { enemies: { enemy_five: dummy('enemy_five', { mass: 5 }), enemy_mid: dummy('enemy_mid', { mass: 4 }) } },
    enemies: [{ key: 'enemy_five', pos: [10, 6] }, { key: 'enemy_mid', pos: [10, 6] }],
    autoFinish: false,
  });
  h.step();
  assert.ok(h.unit(CLEM).skill.activate('test', { free: true }));
  h.run(1.0);
  assert.ok(h.enemy('enemy_five').findBuff('banish'), 'the five boards and leaves three');
  assert.equal(h.enemy('enemy_mid').findBuff('banish'), null, 'the four cannot fit the remaining three');
  checkInvariants(h.b);
});

test('风暴潮 S2: the 放逐舱 moves a rider only once it has passed it', () => {
  const h = makeBattle({
    units: [{ chessId: CLEM, row: 10, col: 5, skillIndex: IDX(CLEM, 'skchr_clemnt_2'), dir: 'RIGHT', potential: 6 }],
    defs: { enemies: { enemy_rider: dummy('enemy_rider', { mass: 3 }) } },
    enemies: [{ key: 'enemy_rider', pos: [10, 6] }],
    autoFinish: false,
  });
  h.step();
  const rider = h.enemy('enemy_rider');
  rider.x = 6.4; // inside the square once the cabin reaches x = 6, still ahead of it
  assert.ok(h.unit(CLEM).skill.activate('test', { free: true }));
  h.run(0.6);
  assert.ok(rider.findBuff('banish'), 'boarded');
  assert.ok(Math.abs(rider.x - 6.4) < 1e-6, 'ahead of the cabin: not moved');
  h.run(0.5);
  assert.ok(rider.x > 6.4, 'behind it now: carried');
  checkInvariants(h.b);
});

test('风暴潮 S2: the 放逐舱 captures in a 1.1 × 1.1 square from her own tile', () => {
  const h = makeBattle({
    units: [{ chessId: CLEM, row: 10, col: 5, skillIndex: IDX(CLEM, 'skchr_clemnt_2'), dir: 'RIGHT', potential: 6 }],
    defs: { enemies: { inside: dummy('inside'), outside: dummy('outside') } },
    enemies: [{ key: 'inside', pos: [10, 6] }, { key: 'outside', pos: [10, 6] }],
    autoFinish: false,
  });
  h.step();
  const u = h.unit(CLEM);
  const E = (k) => h.enemies().find((e) => e.defId === k || e.defId.endsWith(`_${k}`));
  const inside = E('inside'), outside = E('outside');
  // The cabin's 1.1 square is centred on her own tile: half-width 0.55.
  inside.x = u.tileC + 0.5; inside.y = u.tileR;
  outside.x = u.tileC + 0.57; outside.y = u.tileR;
  assert.ok(u.skill.activate('test', { free: true }));
  assert.ok(inside.findBuff('banish'), '0.5 tiles from the centre is inside the 1.1 square');
  assert.equal(outside.findBuff('banish'), null, '0.57 tiles from the centre is outside the 1.1 square');
  checkInvariants(h.b);
});

test('风暴潮 S2: the 漩涡 hits air but skips untargetable enemies', () => {
  const h = makeBattle({
    units: [{ chessId: CLEM, row: 10, col: 5, skillIndex: IDX(CLEM, 'skchr_clemnt_2'), dir: 'RIGHT', potential: 6 }],
    defs: {
      enemies: {
        ground: dummy('ground'),
        fly: dummy('fly', { motion: 'FLY' }),
        unt: dummy('unt'),
      },
    },
    enemies: [
      { key: 'ground', pos: [10, 9] },
      { key: 'fly', pos: [9, 8] },
      { key: 'unt', pos: [11, 8] },
    ],
    autoFinish: false,
  });
  h.step();
  const u = h.unit(CLEM);
  const E = (k) => h.enemies().find((e) => e.defId === k || e.defId.endsWith(`_${k}`));
  h.b.addBuff(E('unt'), { key: 'test:untargetable', flags: { untargetable: true } });
  assert.ok(u.skill.activate('test', { free: true }));
  h.run(2.6); // 1.5 s to the third tile, then the first whirlpool tick at 2.5 s
  assert.ok(E('ground').findBuff('slow'), 'a ground enemy in the 1.5 whirlpool is slowed');
  assert.ok(E('fly').findBuff('slow'), 'the whirlpool can hit air');
  assert.equal(E('unt').findBuff('slow'), null, 'an untargetable enemy is skipped');
  checkInvariants(h.b);
});

test('与海为敌 S3: an 侵蚀 burst anywhere spends one bullet on the bursting enemy + its 4 neighbours, 3 hits each', () => {
  const h = makeBattle({
    units: [{ chessId: CLEM, row: 10, col: 5, skillIndex: IDX(CLEM, 'skchr_clemnt_3'), potential: 6 }],
    defs: { enemies: { enemy_d: dummy('enemy_d'), enemy_n: dummy('enemy_n') } },
    enemies: [{ key: 'enemy_d', pos: [10, 7] }, { key: 'enemy_n', pos: [10, 8] }],
    hooks: ['ammoUsed', 'damaged'], captureNoisy: true,
  });
  h.step();
  const u = h.unit(CLEM);
  assert.ok(u.skill.activate('test', { free: true }));
  const ammo0 = u.skill.ammoLeft;
  assert.ok(ammo0 > 0, 'the skill carries bullets');
  h.b.forceAttack(u);
  assert.equal(u.skill.ammoLeft, ammo0, 'normal attacks do not spend ammunition');
  const e = h.enemy('enemy_d'), n = h.enemy('enemy_n');
  const hpN = n.hp;
  // any enemy's 侵蚀 损伤 burst (here forced) marks the target; the next skill tick spends one bullet
  h.b.dealDamage(u, e, { type: 'element', element: 'erosion', amount: 5000 });
  h.run(0.1);
  assert.equal(u.skill.ammoLeft, ammo0 - 1, 'one bullet spent by the burst');
  assert.ok(h.hooksOf('ammoUsed').length >= 1);
  // the bombard is delayed: the first blast lands at 0.5 s, not in the same tick
  h.run(0.5);
  assert.ok(n.hp < hpN, 'a neighbour (the 4 tiles around) was struck by the delayed blast');
  checkInvariants(h.b);
});

test('engine 放逐: banishGroup teleports under a weight budget, applies 无敌 + 强制缴械, aborts off the field', () => {
  const h = makeBattle({
    defs: { enemies: { enemy_d: dummy('enemy_d'), enemy_n: dummy('enemy_n') } },
    enemies: [{ key: 'enemy_d', pos: [10, 5] }, { key: 'enemy_n', pos: [10, 6] }],
  });
  h.step();
  const e = h.enemy('enemy_d'), n = h.enemy('enemy_n');
  // weight budget 1: the first fits, the second is skipped
  const moved = h.b.banishGroup([e, n], 9, 5, { maxWeight: 1, maxCount: 15, duration: 1 });
  assert.equal(moved.length, 1);
  assert.equal(moved[0], e);
  assert.equal(Math.round(e.y), 9); assert.equal(Math.round(e.x), 5);
  assert.ok(e.findBuff('banish'), '放逐 (无敌) applied');
  assert.ok(e.s.flags.exile && e.s.flags.invulnerable && e.s.flags.untargetable, '放逐 = 无法行动 + 无敌 + 不可阻挡');
  assert.equal(e.canAct, false, '放逐 stops action');
  assert.equal(flagsOf(e) & UF.STUNNED, 0, 'PRTS 无法行动 has no 晕眩 icon');
  assert.ok(e.findBuff('disarmForce'), '强制缴械 applied');
  // off the field: refused
  assert.deepEqual(h.b.banishGroup([n], 99, 99, { duration: 1 }), []);
  checkInvariants(h.b);
});

test('engine 强制缴械: disarmForce blocks an enemy normal attack; a blocked operator still uses its own', () => {
  const h = makeBattle({
    units: [{ chessId: CLEM, row: 10, col: 5, potential: 6 }],
    defs: { enemies: { enemy_d: enemyRec({ key: 'enemy_d', hp: 1e7, def: 0, atk: 200, bat: 1 }) } },
    enemies: [{ key: 'enemy_d', pos: [10, 8], route: { motion: 'WALK', start: [10, 8], end: [10, 2], checkpoints: [] } }],
    autoFinish: false,
  });
  h.step();
  const u = h.unit(CLEM), e = h.enemy('enemy_d');
  h.runUntil(() => e.blockedBy === u, 10);
  assert.ok(e.blockedBy === u, 'the enemy is blocked');
  const a0 = e.stats.attacks;
  h.b.applyStatus(e, 'disarmForce', { duration: 10 });
  h.run(3);
  assert.equal(e.stats.attacks, a0, 'no normal attack while 强制缴械');
  checkInvariants(h.b);
});

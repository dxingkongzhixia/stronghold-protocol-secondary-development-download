/* eslint-disable no-unused-vars */
// Content tests: summons / tokens (server/sim/content/tokens.js) and stage devices & terrain (content/devices.js).
// Every token of data/tokens.json and every device/terrain kind runs in a real battle through the harness.
import { COLS as KEY_COLS } from '../../../server/sim/constants.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeBattle, chessRec, enemyRec, checkInvariants } from '../../helpers/battleHarness.js';
import { hasGeneratedData, getDefaultSource } from '../../../server/sim/simdata.js';
import { genericKit } from '../../../server/sim/content/generic.js';
import { spawnYanyou, spawnMapChar, TOKEN_IDS, wolfShadows, wolfShadowInterval, wolfTacticalPoint, tileFree, findSummonTile, summonToken } from '../../../server/sim/content/tokens.js';
import { startColdWind, kjeragColdWind, activateTurrets, terrainAt, deviceOverridesOf } from '../../../server/sim/content/devices.js';
import { HUSK_REBIRTH } from '../../../server/sim/content/enemies.js';

const REAL = { skip: !hasGeneratedData() };
const ds = getDefaultSource();
const approx = (a, b, tol = 1e-6, msg = '') => assert.ok(Math.abs(a - b) <= tol * Math.max(1, Math.abs(b)), `${msg} ${a} ≈ ${b}`);
const dummy = (o = {}) => enemyRec({ key: o.key ?? 'enemy_dummy', hp: 1e7, speed: 0, ...o });
const walker = (o = {}) => enemyRec({ key: o.key ?? 'enemy_walker', hp: 1e6, speed: 1, ...o });
/** Synthetic summoner (generic kit, no skill) — its summons run the token kits unmanaged. */
const summoner = (o = {}) => chessRec({ id: 'test_owner', profession: 'CASTER', skill: null, rangeGrid: [[0, 0]], stats: { atk: 1000, maxHp: 3000, def: 0 }, ...o });
const guard = (o = {}) => chessRec({ id: 'test_guard', profession: 'WARRIOR', skill: null, stats: { atk: 0, maxHp: 4000, def: 0, blockCnt: 2 }, ...o });
/** Injected kits for real summoners: `bare` = hand-kit-like (no skill), `generic` = flagged generic (unmanaged). */
const bare = () => ({ skill: null, talents: [] });
const genericNoSkill = () => ({ skill: null, talents: [], generic: true });
const tokDef = (id, owner) => ds.getToken(id, owner);

function spawnOn(h, owner, tokenId, r, c, opts = {}) {
  const t = h.b.spawnToken(owner, tokenId, r, c, opts);
  assert.ok(t, `spawned ${tokenId} at ${r},${c}`);
  h.step();
  return t;
}


// =================================================================================================================
// verification pass: owner variants, elite numbers, prior-verifier fixes, engine-change interplay

test('every token variant: a spawn with that owner takes the owner-level stats (elite owners → `_b` variant)', REAL, () => {
  const raw = ds.raw.tokens;
  let n = 0, expected = 0;
  for (const [id, rec] of Object.entries(raw)) {
    for (const [ownerId, v] of Object.entries(rec.variants || {})) {
      if (!ds.raw.chess[ownerId]) continue;
      expected++;
      const base = ownerId.replace(/_[ab]$/, '_a');
      const h = makeBattle({ kits: { [base]: genericNoSkill }, units: [{ chessId: ownerId, row: 12, col: 2, potential: 6 }], autoFinish: false, timeLimit: 10 });
      h.step();
      const o = h.unit(ownerId);
      const t = h.b.spawnToken(o, id, 9, 8);
      assert.ok(t, `${id} for ${ownerId}`);
      assert.equal(t.base.atk, v.stats.atk, `${id}/${ownerId} ATK`);
      assert.equal(t.base.def, v.stats.def, `${id}/${ownerId} DEF`);
      assert.equal(t.base.respawnTime, v.stats.respawnTime, `${id}/${ownerId} respawn`);
      assert.equal(t.s.maxHp, v.stats.maxHp, `${id}/${ownerId} HP`);
      if (v.skill?.bb && Object.keys(v.skill.bb).length && t.skill?.bb) assert.deepEqual({ ...t.skill.bb }, { ...v.skill.bb }, `${id}/${ownerId} skill bb`);
      h.run(1);
      assert.deepEqual(h.b.errors.filter((e) => /tokens\.js|devices\.js/.test(String(e.stack))), [], `${id}/${ownerId} errors`);
      n++;
    }
  }
  // 19 chess summons × (normal, 精锐) owner variants = 38 (炎佑 / map characters have no owner variants)
  assert.equal(n, expected);
  assert.ok(n >= 38, `variants checked: ${n}`);
});

test('elite numbers: 沙之碑 230 %/1.5 s, 香槟炸弹 170 %, 纸偶 its ATK × 2.75 (full potential), “耀阳” 100 % + ×1.15 vs blocked, 医疗探机 ATK 114', REAL, () => {
  const burstOf = (ownerId, tokenId, r, c, ePos) => {
    const base = ownerId.replace(/_[ab]$/, '_a');
    const h = makeBattle({ defs: { enemies: { enemy_dummy: dummy() } }, kits: { [base]: genericNoSkill }, units: [{ chessId: ownerId, row: 12, col: 2, potential: 6 }], enemies: [{ key: 'enemy_dummy', pos: ePos }], autoFinish: false, timeLimit: 10 });
    h.step();
    const o = h.unit(ownerId);
    const t = h.b.spawnToken(o, tokenId, r, c);
    assert.ok(t);
    return { h, o, t, e: h.enemy('enemy_dummy') };
  };
  {
    const { o, t, e } = burstOf('chess_char_4_05_b', TOKEN_IDS.obelisk, 10, 6, [10, 7]);
    approx(1e7 - e.hp, o.s.atk * 2.3, 1e-9, '沙之碑 elite');
    approx(e.findBuff('stun').timeLeft, 1.5, 1e-9);
    assert.equal(t.base.def, 546);
  }
  {
    const { h, o, e } = burstOf('chess_char_3_04_b', TOKEN_IDS.champagne, 10, 7, [10, 7]);
    h.step(2);
    approx(1e7 - e.hp, o.s.atk * 1.7, 1e-9, '香槟炸弹 elite (fresh bomb: 1 hit, DEF 0)');
  }
  {
    const { t, e } = burstOf('chess_char_2_11_b', TOKEN_IDS.paperDoll, 10, 6, [11, 7]);
    assert.equal(t.base.atk, 728);
    approx(1e7 - e.hp, 728 * 2.75, 1e-9, '纸偶 elite (2.7 + the potential step of 风丸)');
  }
  {
    const { o, e } = burstOf('chess_char_6_17_b', TOKEN_IDS.radiantSword, 10, 6, [10, 7]);
    // last deployed operator = 耀骑士临光 herself (卡西米尔) ⇒ 2 hits
    approx(1e7 - e.hp, 2 * o.s.atk * 1.0, 1e-9, '耀阳 elite burst');
  }
  // trait (精锐 owner module, isToken): a blocked enemy takes ATK × 1.15; the normal owner's sword hits for ATK
  // (the sword's range is its own tile: a walker entering it is blocked and bitten)
  for (const [ownerId, mul] of [['chess_char_6_17_b', 1.15], ['chess_char_6_17_a', 1]]) {
    const hits = [];
    const h = makeBattle({ defs: { enemies: { enemy_walker: walker({ def: 0, atk: 0 }) } }, kits: { chess_char_6_17_a: genericNoSkill }, units: [{ chessId: ownerId, row: 12, col: 2, potential: 6 }], enemies: [{ key: 'enemy_walker', route: 0, time: 4 }], autoFinish: false, timeLimit: 30 });
    h.step();
    const t = h.b.spawnToken(h.unit(ownerId), TOKEN_IDS.radiantSword, 9, 6);
    h.b.on('damaged', (c) => { if (c.source === t && c.dmg?.isAttack) hits.push({ amount: c.amount, blocked: c.target.blockedBy === t }); });
    assert.ok(h.runUntil(() => hits.length > 0, 20), `${ownerId}: the sword bites a blocked walker`);
    assert.ok(hits[0].blocked);
    approx(hits[0].amount, t.s.atk * mul, 1e-9, `${ownerId} trait ×atk_scale vs blocked`);
    checkInvariants(h.b);
  }
  {
    const h = makeBattle({ kits: { chess_char_2_02_a: genericNoSkill }, units: [{ chessId: 'chess_char_2_02_b', row: 12, col: 2, potential: 6 }], autoFinish: false, timeLimit: 10 });
    h.step();
    const d = h.b.spawnToken(h.unit('chess_char_2_02_b'), TOKEN_IDS.healDrone, 10, 4);
    assert.equal(d.s.atk, 114);
  }
});

test('海嗣 elite: skill bb 55 %/80 %, lifetime 30 s, respawn 25 s', REAL, () => {
  const kit = () => ({ generic: true, talents: [], skill: { kind: 'duration', duration: 40, trigger: 'SP_FULL', spCost: 1, initSp: 1 } });
  const h = makeBattle({ defs: { chess: { test_guard: guard() }, enemies: { enemy_dummy: dummy() } }, kits: { chess_char_6_04_a: kit }, units: [{ chessId: 'chess_char_6_04_b', row: 12, col: 3, potential: 6 }, { chessId: 'test_guard', row: 10, col: 8, potential: 6 }], enemies: [{ key: 'enemy_dummy', pos: [9, 7] }], autoFinish: false, timeLimit: 120 });
  h.step(2);
  const sk = h.unit('chess_char_6_04_b');
  const sea = spawnOn(h, sk, TOKEN_IDS.seaborn, 10, 7);
  const e = h.enemy('enemy_dummy');
  h.run(1.02);
  approx(1e7 - e.hp, sk.s.atk * 0.55, 1e-9);
  approx(h.unit('test_guard').s.atk, sk.s.atk * 0.8, 1e-9);
  h.runUntil(() => !sea.alive, 32);
  approx(sea.deathAt - sea.deployedAt, 30, 0.01);
  const died = h.b.time;
  h.b.getPlayer('p1').dp = 99;
  assert.ok(h.runUntil(() => sea.alive, 40));
  approx(h.b.time - died, 25, 0.3);
  checkInvariants(h.b);
});

test('狼群 S3 bb: while 伺夜\'s timed skill runs, each bite on an enemy the pack blocks adds 伺夜 ATK × 20 % (30 % elite) arts', REAL, () => {
  for (const [ownerId, scale] of [['chess_char_3_19_a', 0.2], ['chess_char_3_19_b', 0.3]]) {
    const kit = () => ({ generic: true, talents: [], skill: { kind: 'duration', duration: 60, trigger: 'SP_FULL', spCost: 1, initSp: 1 } });
    const extra = [];
    const h = makeBattle({ defs: { enemies: { enemy_walker: walker({ atk: 0, res: 0 }) } }, kits: { chess_char_3_19_a: kit }, units: [{ chessId: ownerId, row: 10, col: 3, potential: 6 }], enemies: [{ key: 'enemy_walker', route: 0 }], autoFinish: false, timeLimit: 60,
      setup: (b) => b.on('damaged', (c) => { if (c.dmg?.tags?.includes('vigil')) extra.push(c.amount); }) });
    h.step(2);
    const vigil = h.unit(ownerId);
    const wolf = vigil.trait.reinforcement;
    assert.ok(wolf && wolf.defId === TOKEN_IDS.wolfPack && vigil.skill.active);
    const e = h.enemy('enemy_walker');
    assert.ok(h.runUntil(() => e.blockedBy === wolf && extra.length >= 2, 30), 'bonus hits');
    approx(extra[0], vigil.s.atk * scale, 1e-9, `${ownerId} S3 bonus`);
    checkInvariants(h.b);
  }
});

test('流形 fixes: elite first-deploy +5 SP only once (not after respawn); module ×0.85 from its blocked enemies even when managed', REAL, () => {
  const g = guard({ stats: { atk: 600, def: 300, maxHp: 5000, blockCnt: 2, bat: 1 } });
  const h = makeBattle({ defs: { chess: { test_guard: g }, enemies: { enemy_dummy: dummy({ atk: 1000 }) } }, kits: { chess_char_6_11_a: genericNoSkill },
    units: [{ chessId: 'chess_char_6_11_b', row: 12, col: 3, uid: 1, potential: 6 }, { kind: 'token', tokenId: TOKEN_IDS.manifold, row: 10, col: 6, uid: 3, ownerUid: 1, potential: 6 }], autoFinish: false, timeLimit: 120 });
  h.step();
  const m = h.b.allyUnits.find((u) => u.defId === TOKEN_IDS.manifold);
  assert.ok(m.mem.firstSpDone, 'first deploy bonus');
  assert.ok(m.skill.active || m.skill.sp >= m.skill.spCost - 1e-9, `95 + 5 SP ⇒ ready (${m.skill.sp})`);
  h.b.dealDamage(null, m, { amount: 1e7, type: 'true' });
  assert.equal(m.alive, false);
  const respawn = tokDef(TOKEN_IDS.manifold, 'chess_char_6_11_b').talents.find((t) => t.bb.scale != null).bb.interval;
  assert.ok(h.runUntil(() => m.alive, respawn + 2), 'respawned after the talent interval');
  // initSp again (+ at most the SP of the redeploy tick) — never initSp + 5
  assert.ok(m.skill.sp <= tokDef(TOKEN_IDS.manifold, 'chess_char_6_11_b').skill.initSp + 2 * m.s.spRecovery / 30 + 1e-9, `no second bonus (${m.skill.sp})`);
  checkInvariants(h.b);
  // module guard, owner with a hand kit (managed token)
  const h2 = makeBattle({ defs: { enemies: { enemy_walker: walker({ atk: 1000, def: 0 }) } }, kits: { chess_char_6_11_a: bare },
    units: [{ chessId: 'chess_char_6_11_b', row: 12, col: 2, uid: 1, potential: 6 }, { kind: 'token', tokenId: TOKEN_IDS.manifold, row: 9, col: 6, uid: 3, ownerUid: 1, potential: 6 }],
    enemies: [{ key: 'enemy_walker', route: 0 }], autoFinish: false, timeLimit: 60 });
  h2.step();
  const m2 = h2.b.allyUnits.find((u) => u.defId === TOKEN_IDS.manifold);
  m2.base.blockCnt = 1; m2.markDirty();
  const hits = [];
  h2.b.on('damaged', (c) => { if (c.target === m2 && c.source?.side === 'enemy') hits.push(c.amount); });
  assert.ok(h2.runUntil(() => hits.length > 0, 30), 'blocked enemy hits the copy');
  approx(hits[0], Math.max(1000 - m2.s.def, 50) * 0.85, 1e-9, 'module 梳妆流形 ×0.85');
});

test('deploy limit: a withdrawn board piece (limit 1) never respawns — no two pieces taking turns', REAL, () => {
  const h = makeBattle({ kits: { chess_char_3_19_a: genericNoSkill }, units: [{ chessId: 'chess_char_3_19_a', row: 10, col: 3, uid: 1, potential: 6 }], autoFinish: false, timeLimit: 60, hooks: ['death'] });
  h.step();
  const vigil = h.unit('chess_char_3_19_a');
  const a = vigil.trait.reinforcement;
  assert.ok(a && a.alive);
  const b = h.b.spawnToken(vigil, TOKEN_IDS.wolfPack, 12, 6);
  assert.ok(b && b.alive);
  assert.equal(a.alive, false, 'oldest withdrawn');
  h.run(a.base.respawnTime + 5);
  assert.equal(a.alive, false, 'no respawn of the replaced pack');
  assert.equal(b.alive, true);
  assert.equal(h.b.allyUnits.filter((u) => u.defId === TOKEN_IDS.wolfPack && u.alive).length, 1);
  checkInvariants(h.b);
});

test('炎佑 details: plain spawnToken works (enemy-shaped record), burn gauge = ATK × 20 % per hit, burst 7000 元素伤害, flame skips stealthed enemies', REAL, () => {
  const h = makeBattle({ defs: { enemies: { enemy_dummy: dummy() } }, units: [], enemies: [{ key: 'enemy_dummy', pos: [10, 8] }], autoFinish: false, timeLimit: 60, hooks: ['elementBurst', 'damaged'], captureNoisy: true });
  h.step();
  const y = h.b.spawnToken('p1', TOKEN_IDS.yanyou, 10, 7, { stats: { atk: 1000 } });
  assert.ok(y && y.kit?.fromTokens && y.skill?.kind === 'duration');
  assert.equal(y.motion, 'FLY');
  const e = h.enemy('enemy_dummy');
  assert.ok(h.runUntil(() => y.stats.attacks >= 1 && e.elem.burn > 0, 5));
  // 元素脆弱 raises 元素伤害 only ("受到的元素伤害提升"), never the gauge fill (damage.js)
  approx(e.elem.burn, 1000 * 0.2, 1e-6, 'gauge per hit');
  assert.ok(h.runUntil(() => h.hooksOf('elementBurst').length > 0, 20), 'burn burst');
  const burst = h.hooksOf('damaged').find((c) => c.type === 'elemental' && c.target === e);
  assert.ok(burst, 'elemental burst damage');
  approx(burst.amount, 7000 * 1.2, 1e-6, 'burst 7000 × 元素脆弱');
  checkInvariants(h.b);
  // a stealthed enemy is never the flame's target
  const h2 = makeBattle({ defs: { enemies: { enemy_dummy: dummy() } }, units: [], enemies: [{ key: 'enemy_dummy', pos: [10, 8] }], autoFinish: false, timeLimit: 60 });
  h2.step();
  const e2 = h2.enemy('enemy_dummy');
  h2.b.addBuff(e2, { key: 'test:stealth', flags: { stealth: true } });
  const [y2] = spawnYanyou(h2.b, 'p1', { atk: 1000, hp: 5000 });
  h2.run(20);
  assert.equal(e2.hp, 1e7, 'untouched');
  assert.equal(y2.skill.activations, 0, 'no flame without a target');
  assert.deepEqual(h2.b.errors, []);
});

test('预备干员-医疗: stat talent 攻击提升 (+4 % ATK) on top of the data stats', REAL, () => {
  const h = makeBattle({ stageId: 'act2autochess_m01', units: [], autoFinish: false, timeLimit: 10 });
  h.step();
  const med = spawnMapChar(h.b, 'p1', TOKEN_IDS.reserveMedic);
  approx(med.s.atk, tokDef(TOKEN_IDS.reserveMedic).stats.atk * 1.04, 1e-9);
  med.skill.activate('test', { free: true });
  approx(med.s.atk, tokDef(TOKEN_IDS.reserveMedic).stats.atk * (1.04 + 0.5), 1e-9, '治疗强化·β型 +50 %');
});

test('Touch talents: 攫升 +3 SP to the healed unit, 超脱 +5 SP when an operator in range is knocked out; extra heal = 30 % of the main heal\'s base, ×heal_scale on its own low recipient', REAL, () => {
  const g = chessRec({ id: 'test_sp', stats: { maxHp: 10000, atk: 0, spRecovery: 0 }, skill: { spCost: 100, initSp: 0 } });
  const h = makeBattle({ stageId: 'act2autochess_m01', defs: { chess: { test_sp: g } }, units: [{ chessId: 'test_sp', row: 10, col: 3, uid: 1, potential: 6 }, { chessId: 'test_sp', row: 11, col: 3, uid: 2, potential: 6 }], autoFinish: false, timeLimit: 60,
    setup: (b) => b.on('heal', (c) => { if (c.source?.defId === TOKEN_IDS.touch) (b.mem ??= []).push({ t: c.target.id, amount: c.amount, ratio: c.target.hpRatio }); }, { priority: -500 }) });
  h.step();
  const touch = spawnMapChar(h.b, 'p1', TOKEN_IDS.touch);
  const a = h.unit(1), b2 = h.unit(2);
  a.hp = 9000;
  assert.ok(h.runUntil(() => (h.b.mem ?? []).length > 0, 5));
  approx(a.skill.sp, 3, 1e-9, '攫升');
  // 超脱
  const sp0 = touch.skill.sp;
  h.b.dealDamage(null, b2, { amount: 1e6, type: 'true' });
  assert.equal(b2.alive, false);
  approx(touch.skill.sp - sp0, 5, 0.1, '超脱');
  // skill: main heal (×1.5 below 50 %) + an extra heal of 30 % of its base (ATK) on the lowest-ratio unit of the target and
  // its neighbours — the target again, still below half after the main heal: ×1.5 on its own (PRTS 技能3 备注)
  h.b.mem = [];
  touch.skill.activate('test', { free: true });
  a.hp = 2000;
  assert.ok(h.runUntil(() => h.b.mem.length >= 2, 5));
  const [main, extra] = h.b.mem;
  assert.deepEqual([main.t, extra.t], [a.id, a.id]);
  approx(main.amount, touch.s.atk * 1.5, 1e-6, 'main heal boosted');
  assert.ok(extra.ratio < 0.5);
  approx(extra.amount, touch.s.atk * 0.3 * 1.5, 1e-6, 'extra = 30 % of the base, boosted on its low recipient');
  checkInvariants(h.b);
});

test('GitHub #260: the 外勤医疗 Touch casts 恳切福音 on an injured ally only inside the skill\'s 5-2 (ACTIVE_RANGE, as the 补位 Touch); a full-HP or unhealable one does not', REAL, () => {
  // Touch stands on (10,2) facing right: her 3-3 reaches column 5, the skill's 5-2 column 7
  const h = makeBattle({ stageId: 'act2autochess_m01', defs: { chess: { test_guard: guard({ stats: { maxHp: 10000, atk: 0 } }) } },
    units: [{ chessId: 'test_guard', row: 10, col: 7, potential: 6 }], autoFinish: false, timeLimit: 60 });
  h.step();
  const touch = spawnMapChar(h.b, 'p1', TOKEN_IDS.touch);
  assert.deepEqual([touch.tileR, touch.tileC], [10, 2]);
  assert.equal(touch.skill.rule, 'ACTIVE_RANGE');
  const ally = h.unit('test_guard');
  touch.skill.gainSp(1000);
  h.run(3);
  assert.equal(touch.skill.activations, 0, 'every ally at full HP: no cast');
  ally.hp = 4000;
  const buff = h.b.addBuff(ally, { key: 'test:noHeal', flags: { noHeal: true } });
  h.run(2);
  assert.equal(touch.skill.activations, 0, 'an ally no heal can pick: no cast');
  h.b.removeBuff(ally, buff);
  assert.ok(h.runUntil(() => touch.skill.activations === 1, 2), 'the injured ally five tiles ahead (outside her 3-3) casts the skill');
  assert.ok(h.runUntil(() => ally.hp > 4000, 5), 'and she heals it from the larger range');
  checkInvariants(h.b);
});

test('spawnMapChar: per-player slots — unite: p1 #1 (10,2), p2 its multi-only slot (10,10); boss: L (3,2), R (3,18); solo never multi-only', REAL, () => {
  const players = [
    { playerId: 'p1', seat: 0, side: 'L', colOffset: 0, units: [], bonds: {} },
    { playerId: 'p2', seat: 1, side: 'R', colOffset: 8, units: [], bonds: {} },
  ];
  const u = makeBattle({ kind: 'unite', stageId: 'act2autochess_m01', players, autoFinish: false, timeLimit: 10 });
  u.step();
  const m2 = spawnMapChar(u.b, 'p2', TOKEN_IDS.touch);
  const m1 = spawnMapChar(u.b, 'p1', TOKEN_IDS.touch);
  assert.deepEqual([m1.tileR, m1.tileC], [10, 2]);
  assert.deepEqual([m2.tileR, m2.tileC], [10, 10]);
  const bossPlayers = [
    { playerId: 'p1', seat: 0, side: 'L', colOffset: 0, units: [], bonds: {} },
    { playerId: 'p2', seat: 1, side: 'R', colOffset: 0, units: [], bonds: {} },
  ];
  const bo = makeBattle({ kind: 'boss', stageId: 'act2autochess_m01', players: bossPlayers, autoFinish: false, timeLimit: 10 });
  bo.step();
  const b1 = spawnMapChar(bo.b, 'p1', TOKEN_IDS.reserveMedic), b2 = spawnMapChar(bo.b, 'p2', TOKEN_IDS.reserveMedic);
  assert.deepEqual([b1.tileR, b1.tileC], [3, 2]);
  assert.deepEqual([b2.tileR, b2.tileC], [3, 18]);
  assert.equal(b2.facing, -1);
  const solo = makeBattle({ stageId: 'act2autochess_m01', units: [], autoFinish: false, timeLimit: 10 });
  solo.step();
  assert.ok(spawnMapChar(solo.b, 'p1', TOKEN_IDS.touch));
  assert.equal(spawnMapChar(solo.b, 'p1', TOKEN_IDS.reserveMedic), null, 'the only non-multi slot is taken');
});

test('summon tiles never take the home tile of a piece that waits to redeploy (battle.isReservedTile)', REAL, () => {
  const g = guard({ stats: { maxHp: 100, atk: 0, respawnTime: 60 } });
  const h = makeBattle({ defs: { chess: { test_guard: g, test_owner: summoner({ rangeGrid: [[0, 1]] }) } }, units: [{ chessId: 'test_owner', row: 10, col: 3, uid: 1, potential: 6 }, { chessId: 'test_guard', row: 10, col: 4, uid: 2, potential: 6 }], autoFinish: false, timeLimit: 60 });
  h.step();
  const gu = h.unit(2);
  h.b.dealDamage(null, gu, { amount: 1e6, type: 'true' });
  assert.equal(gu.alive, false);
  assert.equal(tileFree(h.b, 10, 4), false);
  assert.equal(findSummonTile(h.b, h.unit(1), 'ally'), null, 'the only range tile is reserved');
  assert.equal(summonToken(h.b, h.unit(1), TOKEN_IDS.healDrone, 'ally'), null);
  checkInvariants(h.b);
});

test('“双眼皮” per player: a partner\'s 机械援助 only switches on the partner\'s turret (its layers); first hit = 900 arts; a stronger fragile is kept', REAL, () => {
  const band = [{ id: 'aceffect_band_43', key: 'auto_chess_change_map', params: { 'trap_1104_aclasert#1': 1, 'trap_1104_aclasert#2': 1 } }];
  const players = [
    { playerId: 'p1', seat: 0, side: 'L', colOffset: 0, units: [], bonds: { preciShip: { count: 3, active: true, tier: 1, layers: 300 } } },
    { playerId: 'p2', seat: 1, side: 'R', colOffset: 8, units: [], bonds: { preciShip: { count: 3, active: true, tier: 1, layers: 50 } }, playerEffects: band },
  ];
  const first = [];
  const h = makeBattle({ kind: 'unite', stageId: 'act2autochess_m01', defs: { enemies: { enemy_dummy: dummy() } }, players, enemies: [{ key: 'enemy_dummy', pos: [10, 17] }], autoFinish: false, timeLimit: 30,
    setup: (b) => b.on('damaged', (c) => { if (c.source?.kind === 'device') first.push(c.amount); }) });
  h.step();
  const turrets = h.b.allyUnits.filter((u) => u.defId === 'trap_1104_aclasert' && u.alive);
  assert.equal(turrets.length, 1, 'only p2\'s turret');
  assert.equal(turrets[0].ownerId, 'p2');
  assert.ok(turrets[0].tileC >= 11);
  const e = h.enemy('enemy_dummy');
  h.b.applyStatus(e, 'fragile', { duration: 60, value: 0.5 });
  assert.ok(h.runUntil(() => first.length >= 2, 15));
  approx(first[0], 900 * 1.5, 1e-9, 'first hit (arts, RES 0) × the stronger fragile');
  approx(e.s.dmgTakenMul, 1.5, 1e-9, 'turret fragile (1 + 50 × 0.001) never replaces the stronger one');
  approx(turrets[0].s.aspd, 100 + 50, 1e-9, 'p2 layers');
  checkInvariants(h.b);
});

// =================================================================================================================
// verification wave 2 (regressions for the fixes of this pass)

test('tactical point: without a board piece the 援军 (狼群) stands on an enemy ground path inside the tactician range', REAL, () => {
  const h = makeBattle({ kits: { chess_char_3_19_a: genericNoSkill }, units: [{ chessId: 'chess_char_3_19_a', row: 10, col: 3, potential: 6 }], autoFinish: false, timeLimit: 10 });
  h.step();
  const vigil = h.unit('chess_char_3_19_a');
  const w = vigil.trait.reinforcement;
  assert.ok(w && w.alive && w.defId === TOKEN_IDS.wolfPack);
  const onPath = new Set();
  for (const rt of h.b.routes.filter((x) => x.motion === 'WALK')) for (const [r, c] of h.b.grid.findPath(rt.start[0], rt.start[1], rt.end[0], rt.end[1]) || []) onPath.add(`${r},${c}`);
  assert.ok(onPath.has(`${w.tileR},${w.tileC}`), `on a path (${w.tileR},${w.tileC})`);
  assert.ok(vigil.baseRangeKeys.includes(w.tileR * KEY_COLS + w.tileC), 'inside the initial range');
  // official smoothed lanes (grid.js flow field): the upper gate's route (12,10) → (9,2) runs one straight diagonal
  // through (10,4), so the nearest path tile — same row first — is right beside 伺夜
  assert.deepEqual([w.tileR, w.tileC], [10, 4], 'the path tile nearest to 伺夜 (same row first)');
  checkInvariants(h.b);
});

test('狼群 (generic 伺夜): 伺夜\'s own attacks on pack-blocked enemies ignore 200 DEF (full potential) and get the S3 bonus; the pack leaves with 伺夜', REAL, () => {
  const kit = () => ({ generic: true, talents: [], skill: { kind: 'duration', duration: 60, trigger: 'SP_FULL', spCost: 1, initSp: 1 } });
  const own = [], bonus = [];
  // RES 100: the 弱点伤害 garrison keeps the attacks physical (arts would do 5 %)
  const h = makeBattle({ defs: { enemies: { enemy_walker: walker({ atk: 0, def: 300, res: 100, hp: 1e8 }) } }, kits: { chess_char_3_19_a: kit }, units: [{ chessId: 'chess_char_3_19_a', row: 10, col: 3, potential: 6 }], enemies: [{ key: 'enemy_walker', route: 0 }], autoFinish: false, timeLimit: 60,
    setup: (b) => b.on('damaged', (c) => {
      if (c.source?.defId === 'chess_char_3_19_a' && c.dmg?.isAttack) own.push({ amount: c.amount, type: c.type, blocked: c.target.blockedBy?.defId === TOKEN_IDS.wolfPack });
      if (c.dmg?.tags?.includes('vigil')) bonus.push({ src: c.source?.defId, amount: c.amount });
    }) });
  h.step(2);
  const vigil = h.unit('chess_char_3_19_a');
  const wolf = vigil.trait.reinforcement;
  assert.ok(vigil.skill.active);
  assert.ok(h.runUntil(() => own.some((x) => x.blocked) && bonus.some((x) => x.src === 'chess_char_3_19_a'), 30), 'owner hits a pack-blocked enemy');
  const hit = own.find((x) => x.blocked);
  assert.equal(hit.type, 'phys');
  // tactician trait ×1.5 vs enemies its 援军 blocks; DEF 300 − 200
  approx(hit.amount, vigil.s.atk * 1.5 - (300 - 200), 1e-6, 'DEF ignore on 伺夜\'s attack');
  approx(bonus.find((x) => x.src === 'chess_char_3_19_a').amount, vigil.s.atk * 0.2 * 0.05, 1e-6, 'S3 bonus: 20 % ATK arts vs RES 100 (5 % floor)');
  assert.ok(bonus.some((x) => x.src === TOKEN_IDS.wolfPack), 'the pack\'s bites carry the bonus too');
  // the 援军 leaves with its tactician (no respawn afterwards)
  h.b.dealDamage(null, vigil, { amount: 1e7, type: 'true' });
  assert.equal(vigil.alive, false);
  assert.equal(wolf.alive, false, 'pack withdrawn');
  h.run(wolf.base.respawnTime + 2);
  assert.equal(wolf.alive, false, 'no respawn of a withdrawn pack');
  checkInvariants(h.b);
});

test('狼群 (generic 伺夜): a killed pack waits while 伺夜 is down and comes back with him', REAL, () => {
  const h = makeBattle({ kits: { chess_char_3_19_a: genericNoSkill }, units: [{ chessId: 'chess_char_3_19_a', row: 10, col: 3, potential: 6 }], autoFinish: false, timeLimit: 120 });
  h.step();
  const vigil = h.unit('chess_char_3_19_a');
  const wolf = vigil.trait.reinforcement;
  h.b.dealDamage(null, wolf, { amount: 1e7, type: 'true' });
  h.b.dealDamage(null, wolf, { amount: 1e7, type: 'true' });
  assert.equal(wolf.alive, false, 'pack down');
  h.b.dealDamage(null, vigil, { amount: 1e7, type: 'true' });
  assert.equal(vigil.alive, false);
  h.run(wolf.base.respawnTime + 3);
  assert.equal(wolf.alive, false, 'no respawn without its tactician');
  assert.ok(h.b.redeploy(vigil, { free: true }), '伺夜 back');
  h.step();
  assert.ok(wolf.alive, 'the same pack returns with him');
  assert.equal(vigil.trait.reinforcement, wolf);
  assert.equal(h.b.allyUnits.filter((u) => u.defId === TOKEN_IDS.wolfPack && u.alive).length, 1);
  checkInvariants(h.b);
});

test('沙之碑 (token kit): a blocking pillar — it never attacks the enemies it blocks', REAL, () => {
  const h = makeBattle({ defs: { chess: { test_owner: summoner() }, enemies: { enemy_walker: walker({ atk: 0 }) } }, units: [{ chessId: 'test_owner', row: 12, col: 3, potential: 6 }], enemies: [{ key: 'enemy_walker', route: 0, time: 3 }], autoFinish: false, timeLimit: 30 });
  h.step();
  const ob = h.b.spawnToken(h.unit('test_owner'), TOKEN_IDS.obelisk, 9, 6);
  assert.ok(h.runUntil(() => h.enemy('enemy_walker')?.blockedBy === ob, 15), 'blocked by the obelisk');
  const e = h.enemy('enemy_walker');
  h.run(3);
  assert.equal(ob.stats.attacks, 0);
  assert.equal(e.hp, e.s.maxHp);
  checkInvariants(h.b);
});

test('流形 melee copy: ATK/DEF stolen up to steal_*_max; the robbed enemy loses exactly what was taken', REAL, () => {
  const steal = tokDef(TOKEN_IDS.manifold, 'chess_char_6_11_a').talents.find((t) => t.bb.steal_atk != null).bb;
  const g = guard({ stats: { atk: 600, def: 300, maxHp: 5000, blockCnt: 2, bat: 0.2 }, rangeGrid: [[0, 0], [0, 1]] });
  const h = makeBattle({ defs: { chess: { test_guard: g }, enemies: { enemy_dummy: dummy({ atk: 800, def: 600 }) } }, kits: { chess_char_6_11_a: genericNoSkill },
    units: [{ chessId: 'chess_char_6_11_b', row: 12, col: 3, uid: 1, potential: 6 }, { chessId: 'test_guard', row: 10, col: 5, uid: 2, potential: 6 }, { kind: 'token', tokenId: TOKEN_IDS.manifold, row: 10, col: 6, uid: 3, ownerUid: 1, potential: 6 }],
    enemies: [{ key: 'enemy_dummy', pos: [10, 7] }], autoFinish: false, timeLimit: 60 });
  h.step(2);
  const m = h.b.allyUnits.find((u) => u.defId === TOKEN_IDS.manifold);
  const e = h.enemy('enemy_dummy');
  assert.ok(m.mem.copy && !m.mem.copy.ranged);
  assert.ok(h.runUntil(() => m.mem.stolenAtk >= steal.steal_atk_max, 40), `stole ${m.mem.stolenAtk}`);
  h.run(2);
  assert.equal(m.mem.stolenAtk, steal.steal_atk_max);
  assert.equal(m.mem.stolenDef, steal.steal_def_max);
  approx(e.s.atk, 800 - steal.steal_atk_max, 1e-9);
  approx(e.s.def, 600 - steal.steal_def_max, 1e-9);
  approx(m.s.atk, 600 + steal.steal_atk_max, 1e-9);
  checkInvariants(h.b);
});

test('炎佑 祛恶之焰: every enemy within range_radius of the channelled target burns each second (no 3-target cap)', REAL, () => {
  const flame = new Map();
  // six enemies on one tile: all within range_radius of whichever is channelled
  const h = makeBattle({ defs: { enemies: { enemy_dummy: dummy() } }, units: [], enemies: [{ key: 'enemy_dummy', pos: [10, 6], count: 6 }], autoFinish: false, timeLimit: 60,
    setup: (b) => b.on('damaged', (c) => { if (c.dmg?.tags?.includes('flame')) flame.set(c.target.id, (flame.get(c.target.id) ?? 0) + 1); }) });
  h.step();
  const [y] = spawnYanyou(h.b, 'p1', { atk: 1000, hp: 50000 });
  assert.ok(h.runUntil(() => y.skill.activations >= 1, 20), '祛恶之焰');
  h.run(1.1);
  const t = y.mem.flame?.target;
  assert.ok(t, 'channelling');
  const r = h.b.data.rawToken(TOKEN_IDS.yanyou).skills.find((s) => s.prefabKey === 'Skill_2').bb.range_radius;
  const near = h.enemies().filter((e) => Math.hypot(e.x - t.x, e.y - t.y) <= r + 1e-9);
  assert.equal(near.length, 6, `${near.length} enemies around the target`);
  for (const e of near) assert.ok(flame.get(e.id) >= 1, `enemy ${e.id} burnt`);
  checkInvariants(h.b);
});

test('device overrides are per half: in 联防 p1\'s 模拟战场演变 removes only p1\'s crates; a card on p2 only p2\'s', REAL, () => {
  // 模拟战场演变·模式一 (map_m01_1): every crate alias of the stage → 0
  const card = {};
  for (const d of ds.getStage('act1autochess_m01').devices) if (d.role === 'crate') card[d.raw.alias] = 0;
  const crates = (h) => h.b.allyUnits.filter((u) => u.kind === 'device' && u.defId === 'trap_1105_accrate' && u.alive);
  for (const [who, keptSide] of [['p1', 'R'], ['p2', 'L']]) {
    const players = [
      { playerId: 'p1', seat: 0, side: 'L', colOffset: 0, units: [], bonds: {}, deviceOverrides: who === 'p1' ? card : {} },
      { playerId: 'p2', seat: 1, side: 'R', colOffset: 8, units: [], bonds: {}, deviceOverrides: who === 'p2' ? card : {} },
    ];
    const h = makeBattle({ kind: 'unite', stageId: 'act1autochess_m01', players, autoFinish: false, timeLimit: 10 });
    h.step();
    const left = crates(h).filter((u) => u.tileC <= 10), right = crates(h).filter((u) => u.tileC >= 11);
    assert.equal(keptSide === 'R' ? left.length : right.length, 0, `${who}'s half cleared`);
    assert.equal(keptSide === 'R' ? right.length : left.length, 3, `the partner's crates stay (${who} card)`);
    checkInvariants(h.b);
  }
});

test('“双眼皮” off-field position (act2 m01 row 8): the turret takes a void tile, never the red gate or the lane', REAL, () => {
  const players = [{ playerId: 'p1', seat: 0, side: 'L', colOffset: 0, units: [], bonds: { yanShip: { count: 3, active: true, tier: 1, layers: 10 } },
    playerEffects: [{ id: 'aceffect_band_43', key: 'auto_chess_change_map', params: { 'trap_1104_aclasert#1': 1 } }] }];
  const h = makeBattle({ stageId: 'act2autochess_m01', defs: { enemies: { enemy_dummy: dummy() } }, players, enemies: [{ key: 'enemy_dummy', pos: [12, 10] }], autoFinish: false, timeLimit: 20 });
  h.step();
  const t = h.b.allyUnits.find((u) => u.defId === 'trap_1104_aclasert');
  assert.ok(t && t.alive);
  assert.equal(h.b.grid.groundPassable(t.tileR, t.tileC, true), false, `void tile (${t.tileR},${t.tileC})`);
  assert.equal(h.b.grid.tile(t.tileR, t.tileC).build, 'NONE');
  h.run(5);
  assert.ok(h.enemy('enemy_dummy').hp < 1e7, 'still shoots its data range (the gate)');
  checkInvariants(h.b);
});

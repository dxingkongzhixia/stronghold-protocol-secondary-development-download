/* eslint-disable no-unused-vars */
// Content tests: summons / tokens (server/sim/content/tokens.js) and stage devices & terrain (content/devices.js).
// Every token of data/tokens.json and every device/terrain kind runs in a real battle through the harness.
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
// devices & terrain

test('阻隔工事: map card overrides remove crates before deployment; a harmless walker stopped by a crate breaks it', REAL, () => {
  const bb = { 'trap_1105_accrate#001': 0, 'trap_1105_accrate#002': 0, 'trap_1105_accrate#003': 0 };
  const players = [{ playerId: 'p1', seat: 0, side: 'L', colOffset: 0, units: [{ uid: 1, kind: 'chess', chessId: 'test_guard', row: 10, col: 5, potential: 6 }], bonds: {}, deviceOverrides: bb }];
  const h = makeBattle({ stageId: 'act1autochess_m01', defs: { chess: { test_guard: guard() } }, players, autoFinish: false, timeLimit: 10 });
  h.step();
  assert.equal(h.b.allyUnits.filter((u) => u.kind === 'device' && u.alive).length, 0, 'crates removed');
  assert.ok(h.unit('test_guard').deployed, 'the guard stands where crate #002 was');
  assert.equal(h.b.grid.isObstacle(10, 5), false);
  const plain = makeBattle({ stageId: 'act1autochess_m01', autoFinish: false, timeLimit: 10 });
  plain.step();
  assert.equal(plain.b.allyUnits.filter((u) => u.kind === 'device' && u.alive).length, 3);
  // walled lane: an atk-0 walker still gets through (the engine alone would stall until the time limit)
  const crates = [[9, 6], [10, 6], [11, 6], [12, 6]];
  const w = makeBattle({ flat: { crates }, timeLimit: 60, defs: { enemies: { enemy_walker: walker({ atk: 0, speed: 2 }) } }, enemies: [{ key: 'enemy_walker' }] });
  w.runToEnd(70);
  assert.equal(w.result().reason, 'cleared');
  assert.equal(w.result().perPlayer.p1.leaked.length, 1);
  assert.ok(w.b.allyUnits.some((u) => u.kind === 'device' && !u.alive));
  assert.ok(w.eventsOf('fx').some((e) => e[1] === 'crateBreak'));
  checkInvariants(w.b);
});

test('射击台 overrides (模拟战场演变·模式二): crates become platforms — obstacle + operators on them never block', REAL, () => {
  const e = ds.raw.effects?.map_m02_1;
  const ov = {};
  for (const b of e?.buffs ?? [{ bb: { 'trap_1105_accrate#001': 0, 'trap_1105_accrate#002': 0, 'trap_1106_achplat#001': 1, 'trap_1106_achplat#002': 1 } }]) Object.assign(ov, b.bb);
  const players = [{ playerId: 'p1', seat: 0, side: 'L', colOffset: 0, units: [{ uid: 1, kind: 'chess', chessId: 'test_guard', row: 12, col: 4, potential: 6 }], bonds: {}, deviceOverrides: ov }];
  const h = makeBattle({ stageId: 'act1autochess_m02', defs: { chess: { test_guard: guard() } }, players, autoFinish: false, timeLimit: 10 });
  h.step();
  const g = h.unit('test_guard');
  assert.ok(g.deployed);
  assert.equal(g.ground, false, 'elevated on the platform');
  assert.ok(h.b.grid.isObstacle(12, 4) && h.b.grid.isObstacle(12, 5), 'platform obstacles');
  assert.ok(!h.b.allyUnits.some((u) => u.kind === 'device' && u.alive && u.tileR === 12 && (u.tileC === 4 || u.tileC === 5)), 'no crates there');
  assert.equal(deviceOverridesOf(h.b).get('trap_1106_achplat#001'), true);
});

test('气流 (act2 m01 blowers): enemies moving with the flow ×(1+equal), against ×(1+opposite); operators across it unchanged', REAL, () => {
  const stage = ds.getStage('act2autochess_m01');
  const bb = stage.devices.find((d) => d.role === 'blower').raw.skill.bb;
  const run = (route) => {
    const muls = new Set();
    const h = makeBattle({ stageId: 'act2autochess_m01', defs: { chess: { test_guard: guard() }, enemies: { enemy_walker: walker() } }, units: [{ chessId: 'test_guard', row: 11, col: 5, potential: 6 }], enemies: [{ key: 'enemy_walker', route }], autoFinish: false, timeLimit: 30,
      setup: (b) => b.on('tick', () => { const e = b.enemies[0]; if (e && Math.round(e.x) === 9 && Math.round(e.y) >= 10 && Math.round(e.y) <= 11) muls.add(Math.round(e.s.moveSpeed * 100) / 100); }) });
    h.run(12);
    assert.equal(h.unit('test_guard').findBuff('terrain:airflow'), null, 'facing across the flow: ATK +0');
    return muls;
  };
  const down = run({ motion: 'WALK', start: [12, 9], end: [9, 2], checkpoints: [] });
  assert.ok(down.has(Math.round((1 + bb['blower_s_enemy[equal].move_speed']) * 100) / 100), `with the flow ${[...down]}`);
  const up = run({ motion: 'WALK', start: [9, 9], end: [12, 9], checkpoints: [] });
  assert.ok(up.has(Math.round((1 + bb['blower_s_enemy[opposite].move_speed']) * 100) / 100), `against the flow ${[...up]}`);
});

test('沼泽 (act2 m02): a trigger on entering and every second — 1 layer (an enemy of 重量 ≥ 3: 2) of ASPD −5 / move −5 %, at most 10; operators ASPD only; cleared on leaving', REAL, () => {
  const mire = ds.getStage('act2autochess_m02').special.mire;
  // PRTS 沼泽控制: "每秒将会触发一次" (sktok_mire spData maxChargeTime 1); "若其重量大于等于3，改为获得2层" (the skill's value 3)
  assert.equal(mire.intervalSec, 1);
  assert.equal(mire.heavyWeight, 3);
  const h = makeBattle({ stageId: 'act2autochess_m02', defs: { chess: { test_guard: guard() } }, units: [{ chessId: 'test_guard', row: 11, col: 7, potential: 6 }], autoFinish: false, timeLimit: 60 });
  h.step(2);
  assert.equal(terrainAt(h.b, 11, 7), 'mire');
  const g = h.unit('test_guard');
  approx(g.s.aspd, 100 + mire.aspdPerStack * 100, 1e-9, '1 layer');
  assert.equal(g.findBuff('terrain:mire').mods.moveMul, undefined, 'an operator gets the ASPD part only');
  h.run(mire.intervalSec);
  approx(g.s.aspd, 100 + 2 * mire.aspdPerStack * 100, 1e-9, '2 layers');
  h.run(mire.intervalSec * mire.maxStacks);
  approx(g.s.aspd, 100 + mire.maxStacks * mire.aspdPerStack * 100, 1e-9, 'max layers');
  // enemies standing in the mire: 重量 1 gains 1 layer a second, 重量 3 two (heavyWeight), both capped at maxStacks
  const layersOver = (mass) => {
    const key = `enemy_mass${mass}`;
    const h3 = makeBattle({ stageId: 'act2autochess_m02', defs: { enemies: { [key]: walker({ key, mass }) } }, enemies: [{ key, pos: [10, 7], route: { motion: 'WALK', start: [10, 7], end: [10, 7], checkpoints: [{ type: 'WAIT', time: 99 }] } }], autoFinish: false, timeLimit: 60 });
    h3.step();
    const e = h3.enemy(key);
    assert.equal(terrainAt(h3.b, 10, 7), 'mire');
    const t0 = e.mem.terrainSince;
    const out = [0.5, 1.5, 2.5, 4.5, 9.5, 20].map((t) => {
      h3.run(t0 + t - h3.b.time);
      const n = Math.round((e.s.aspd - 100) / (mire.aspdPerStack * 100));
      approx(e.s.moveSpeed, 1 + n * mire.moveMulPerStack, 1e-9, `move ×(1 − 5 % × ${n})`);
      return n;
    });
    checkInvariants(h3.b);
    return out;
  };
  assert.deepEqual(layersOver(1), [1, 2, 3, 5, 10, 10], 'weight 1: a layer per second');
  assert.deepEqual(layersOver(3), [2, 4, 6, 10, 10, 10], 'weight 3: two layers per second');
  // an enemy walking down col 7 (mire) is slowed there and recovers once it leaves
  const h2 = makeBattle({ stageId: 'act2autochess_m02', defs: { enemies: { enemy_walker: walker() } }, enemies: [{ key: 'enemy_walker', route: { motion: 'WALK', start: [12, 7], end: [9, 2], checkpoints: [] } }], autoFinish: false, timeLimit: 60 });
  let slowed = false;
  h2.b.on('tick', () => { const x = h2.b.enemies[0]; if (x && x.findBuff('terrain:mire') && x.s.moveSpeed < 1 - 1e-9) slowed = true; });
  h2.step();
  const x = h2.enemy('enemy_walker');
  h2.runUntil(() => Math.round(x.y) === 9 && Math.round(x.x) <= 6, 40);
  h2.step();
  assert.ok(slowed, 'slowed on the mire');
  assert.equal(x.findBuff('terrain:mire'), null, 'cleared on leaving');
  approx(x.s.moveSpeed, 1, 1e-9);
  checkInvariants(h.b);
});

test('烟雾 (act2 m03): an operator on smog is not picked by ranged enemies; the one beside it is', REAL, () => {
  const shooter = enemyRec({ key: 'enemy_shooter', hp: 1e7, speed: 0, atk: 200, range: 2.5, bat: 1 });
  const h = makeBattle({ stageId: 'act2autochess_m03', defs: { chess: { test_guard: guard() }, enemies: { enemy_shooter: shooter } }, units: [{ chessId: 'test_guard', row: 12, col: 5, uid: 1, potential: 6 }, { chessId: 'test_guard', row: 12, col: 6, uid: 2, potential: 6 }], enemies: [{ key: 'enemy_shooter', pos: [11, 5.5] }], autoFinish: false, timeLimit: 30 });
  h.run(6);
  const onSmog = h.unit(2), off = h.unit(1);
  assert.equal(terrainAt(h.b, 12, 6), 'smog');
  assert.ok(onSmog.s.flags.stealth);
  assert.equal(onSmog.stats.taken, 0, 'untouched on smog (and deployed last: would be the preferred target)');
  assert.ok(off.stats.taken > 0);
  checkInvariants(h.b);
});

test('深水 (act2 m04): ground enemies in deep water take damage/s, ASPD −60, move ×0.6', REAL, () => {
  const bb = ds.getStage('act2autochess_m04').special.deepsea.bb;
  const h = makeBattle({ stageId: 'act2autochess_m04', defs: { enemies: { enemy_dummy: dummy({ speed: 1 }), enemy_fly: dummy({ key: 'enemy_fly', motion: 'FLY', speed: 1 }) } }, routes: [{ motion: 'WALK', start: [11, 6], end: [11, 6], checkpoints: [{ type: 'WAIT', time: 99 }] }], enemies: [{ key: 'enemy_dummy', pos: [11, 6], route: { motion: 'WALK', start: [11, 6], end: [9, 2], checkpoints: [{ type: 'WAIT', time: 99 }] } }, { key: 'enemy_fly', pos: [11, 6], route: { motion: 'FLY', start: [11, 6], end: [9, 2], checkpoints: [{ type: 'WAIT', time: 99 }] } }], autoFinish: false, timeLimit: 30 });
  h.step();
  h.run(3);
  const e = h.enemy('enemy_dummy'), f = h.enemy('enemy_fly');
  assert.equal(terrainAt(h.b, 11, 6), 'deepsea');
  approx(1e7 - e.hp, 3 * bb['sea_drown[enemy].damage'], 1e-9, 'damage');
  approx(e.s.aspd, 100 + bb['sea_drown[enemy].attack_speed'] * 100, 1e-9);
  approx(e.s.moveSpeed, bb['sea_drown[enemy].move_speed'], 1e-9);
  assert.equal(f.hp, 1e7, 'flyers are not in the water');
  checkInvariants(h.b);
});

// PRTS 涨潮控制 技能3 深水: "【水蚀】的敌方单位每秒受到40点无来源真实持续伤害（不属于环境伤害，不会触发受击回复）"
test('深水: the 【水蚀】 tick is 无来源 true 持续伤害, not 环境伤害 (tags dot / periodic / deepsea, no terrain, no 受击回复) — 纠缠藤蔓 does not turn fragile in it', REAL, () => {
  const bb = ds.getStage('act2autochess_m04').special.deepsea.bb;
  const dmg = bb['sea_drown[enemy].damage'];
  const wait = (pos) => ({ motion: 'WALK', start: pos, end: [9, 2], checkpoints: [{ type: 'WAIT', time: 99 }] });
  const ticks = [];
  const h = makeBattle({ stageId: 'act2autochess_m04', defs: { enemies: { enemy_dummy: dummy({ speed: 1 }) } },
    enemies: [{ key: 'enemy_dummy', pos: [11, 6], route: wait([11, 6]) }, { key: 'enemy_2052_smgia', pos: [10, 6], route: wait([10, 6]) }], autoFinish: false, timeLimit: 30,
    setup: (b) => b.on('hit', ({ source, target, dmg: d }) => { if (target.defId === 'enemy_dummy') ticks.push({ source, type: d.type, tags: [...d.tags], sourceless: d.sourceless, noSp: d.noSp }); }) });
  h.step();
  h.run(5);
  const e = h.enemy('enemy_dummy'), vine = h.enemy('enemy_2052_smgia');
  assert.deepEqual([terrainAt(h.b, 11, 6), terrainAt(h.b, 10, 6)], ['deepsea', 'deepsea']);
  assert.equal(ticks.length, 5);
  for (const t of ticks) {
    assert.equal(t.source, null);
    assert.equal(t.type, 'true');
    assert.deepEqual(t.tags, ['dot', 'periodic', 'deepsea']);
    assert.ok(t.sourceless && t.noSp);
  }
  approx(1e7 - e.hp, 5 * dmg, 1e-9);
  assert.equal(vine.findBuff('ab:natureWeak'), null, '受到来自自然环境的伤害 does not fire');
  approx(vine.s.maxHp - vine.hp, 5 * dmg, 1e-9, '40/s, not ×2');
  checkInvariants(h.b);
});

test('活性源石 (act1 m04): units on it take damage/s and gain ATK/ASPD (allies and ground enemies)', REAL, () => {
  const bb = ds.getStage('act1autochess_m04').special.infection.bb;
  const g = guard({ stats: { atk: 1000, maxHp: 1e5 } });
  const h = makeBattle({ stageId: 'act1autochess_m04', defs: { chess: { test_guard: g }, enemies: { enemy_dummy: dummy({ atk: 500 }) } }, units: [{ chessId: 'test_guard', row: 11, col: 6, potential: 6 }], enemies: [{ key: 'enemy_dummy', pos: [10, 6] }], autoFinish: false, timeLimit: 30 });
  h.step();
  h.run(2);
  const u = h.unit('test_guard'), e = h.enemy('enemy_dummy');
  assert.equal(terrainAt(h.b, 11, 6), 'infection');
  approx(u.s.atk, 1000 * (1 + bb.atk), 1e-9);
  approx(u.s.aspd, 100 + bb.attack_speed, 1e-9);
  approx(u.stats.taken, 2 * bb.damage, 1e-9, 'ally damage');
  approx(e.s.atk, 500 * (1 + bb.atk), 1e-9);
  assert.ok(e.stats.taken >= 2 * bb.damage - 1e-9);
  checkInvariants(h.b);
});

// GitHub #33 item 6: the effect is timed (PRTS tile template "经过的敌军在{duration}s内…"), not tied to standing on the tile
test('活性源石: an enemy keeps the effect after leaving the tile — damage/s, ATK and ASPD go on for `duration` s', REAL, () => {
  const bb = ds.getStage('act1autochess_m04').special.infection.bb;
  // a harmless walker crosses (11,6) going left, then waits on (11,4), off the tile
  const route = { motion: 'WALK', start: [11, 8], end: [9, 2], checkpoints: [{ type: 'MOVE', pos: [11, 4] }, { type: 'WAIT', time: 99 }] };
  const h = makeBattle({ stageId: 'act1autochess_m04', defs: { enemies: { enemy_walker: walker({ atk: 500 }) } }, enemies: [{ key: 'enemy_walker', route }], autoFinish: false, timeLimit: 120 });
  h.step();
  const e = h.enemy('enemy_walker');
  const onTile = () => Math.round(e.y) === 11 && Math.round(e.x) === 6;
  assert.ok(h.runUntil(onTile, 10), 'steps on (11,6)');
  assert.ok(h.runUntil(() => !onTile(), 10), 'walks off');
  assert.ok(e.findBuff('terrain:infection'), 'still carries the effect after leaving');
  const hp0 = e.hp;
  h.run(20);
  assert.deepEqual([Math.round(e.y), Math.round(e.x)], [11, 4], 'waits off the tile');
  const loss = hp0 - e.hp;
  assert.ok(Math.abs(loss - 20 * bb.damage) <= bb.damage + 1e-6, `20 s after leaving: lost ${loss}, ≈ 20 × ${bb.damage}`);
  approx(e.s.atk, 500 * (1 + bb.atk), 1e-9);
  approx(e.s.aspd, 100 + bb.attack_speed, 1e-9);
  const b = e.findBuff('terrain:infection');
  assert.ok(Math.abs(b.timeLeft - (bb.duration - 20)) <= 3 * h.TICK, `${b.timeLeft} s left of ${bb.duration}`);
  checkInvariants(h.b);
});

test('活性源石: one effect per unit — contact restarts its duration, it ends `duration` s after the last contact; the tiles never switch off', REAL, () => {
  const stage = structuredClone(ds.getStage('act1autochess_m04'));
  const bb = stage.special.infection.bb;
  bb.duration = 10; // short, so that the end is inside the test
  // the walker crosses (11,6) to (11,4), walks straight back over it to (11,8) and waits there
  const route = { motion: 'WALK', start: [11, 8], end: [9, 2], checkpoints: [{ type: 'MOVE', pos: [11, 4] }, { type: 'MOVE', pos: [11, 8] }, { type: 'WAIT', time: 99 }] };
  const h = makeBattle({ stage, defs: { enemies: { enemy_walker: walker({ atk: 500 }) } }, enemies: [{ key: 'enemy_walker', route }], autoFinish: false, timeLimit: 120 });
  h.step();
  const e = h.enemy('enemy_walker');
  const onTile = () => Math.round(e.y) === 11 && Math.round(e.x) === 6;
  const hp0 = e.hp;
  let first = null, lastOn = null, end = null, contacts = 0, was = false, most = 0, atkMax = 0;
  while (h.b.time < 40 && end == null) {
    h.step();
    const on = onTile();
    if (on && !was) contacts++;
    was = on;
    const n = e.buffs.filter((x) => x.key === 'terrain:infection').length;
    most = Math.max(most, n);
    atkMax = Math.max(atkMax, e.s.atk);
    if (on) { lastOn = h.b.time; first ??= h.b.time; }
    if (first != null && n === 0) end = h.b.time;
  }
  assert.equal(contacts, 2, 'walked over the tile twice');
  assert.equal(most, 1, 'never a second effect');
  approx(atkMax, 500 * (1 + bb.atk), 1e-9, 'ATK + atk once');
  assert.ok(end != null && end > first + bb.duration, `outlived its first ${bb.duration} s: the second contact restarted it (${first} → ${end})`);
  assert.ok(Math.abs(end - (lastOn + bb.duration)) <= 2 * h.TICK, `ends ${bb.duration} s after the last contact (${lastOn} → ${end})`);
  const loss = hp0 - e.hp;
  assert.ok(Math.abs(loss - bb.damage * (end - first)) <= bb.damage + 1e-6, `${bb.damage}/s while it lasted: lost ${loss} in ${end - first} s`);
  h.run(3);
  assert.equal(e.hp, hp0 - loss, 'nothing after the end');
  approx(e.s.atk, 500, 1e-9);
  // an operator deployed on it is always in contact: it keeps draining past `duration` (no lifetime of the tiles; 3 ×
  // `duration`, so that a shut-off at `duration` followed by the effect's own `duration` would still show)
  const g = guard({ stats: { atk: 1000, maxHp: 1e5 } });
  const h2 = makeBattle({ stage, defs: { chess: { test_guard: g } }, units: [{ chessId: 'test_guard', row: 11, col: 6, potential: 6 }], autoFinish: false, timeLimit: 120 });
  h2.step();
  h2.run(3 * bb.duration);
  const u = h2.unit('test_guard');
  approx(u.stats.taken, 3 * bb.duration * bb.damage, 1e-9, 'ally damage');
  approx(u.s.atk, 1000 * (1 + bb.atk), 1e-9);
  // moved off the tile (Battle.relocate, as 乌尔比安 S3 does), it keeps the effect for its time, then it ends
  assert.ok(h2.b.relocate(u, 11, 7));
  const taken0 = u.stats.taken;
  h2.run(3);
  assert.ok(u.findBuff('terrain:infection'), 'kept after the move');
  approx(u.stats.taken - taken0, 3 * bb.damage, 1e-9, 'still draining');
  h2.run(bb.duration);
  assert.equal(u.findBuff('terrain:infection'), null, `gone ${bb.duration} s after the move`);
  approx(u.s.atk, 1000, 1e-9);
  checkInvariants(h.b);
  checkInvariants(h2.b);
});

test('活性源石: a 重生 clears the lasting effect — a 深池逐火战士 that crossed the tile, knocked out off it, stands up from its ember after 1 + 10 s', REAL, () => {
  const key = 'enemy_1288_duskls';
  const delay = ds.getEnemy(key).talent['Revive[Trigger].interval'];
  // it crosses (11,6) going left, then waits on (11,4), off the tile
  const route = { motion: 'WALK', start: [11, 8], end: [9, 2], checkpoints: [{ type: 'MOVE', pos: [11, 4] }, { type: 'WAIT', time: 99 }] };
  const h = makeBattle({ stageId: 'act1autochess_m04', enemies: [{ key, route }], autoFinish: false, timeLimit: 120 });
  h.step();
  const e = h.enemy(key);
  const onTile = () => Math.round(e.y) === 11 && Math.round(e.x) === 6;
  assert.ok(h.runUntil(onTile, 20), 'steps on (11,6)');
  assert.ok(h.runUntil(() => Math.round(e.x) === 4, 20), 'waits on (11,4)');
  assert.ok(e.findBuff('terrain:infection'), 'carries the effect off the tile');
  const max = e.s.maxHp;
  h.b.dealDamage(null, e, { amount: e.hp + 1e6, type: 'true', canDodge: false });
  assert.ok(e.alive, 'knocked out into its ember');
  assert.equal(e.findBuff('terrain:infection'), null, 'the 重生 cleared it');
  h.run(HUSK_REBIRTH + delay - 0.5);
  assert.ok(e.alive && e.s.maxHp < max, 'still the ember');
  assert.equal(e.hp, e.s.maxHp, 'no tick took one of its hits');
  h.run(1);
  assert.ok(e.alive);
  assert.equal(e.s.maxHp, max, `stood up ${HUSK_REBIRTH} + ${delay} s after the knock-out`);
  assert.equal(e.hp, max);
  assert.equal(e.findBuff('terrain:infection'), null);
  checkInvariants(h.b);
});

test('盟约寒风: every interval all enemies turn cold; a gust on cold enemies freezes them; kjeragColdWind uses live layers', REAL, () => {
  const h = makeBattle({ defs: { enemies: { enemy_dummy: dummy() } }, enemies: [{ key: 'enemy_dummy', pos: [10, 6] }, { key: 'enemy_dummy', pos: [11, 8] }], autoFinish: false, timeLimit: 60 });
  h.step();
  const wind = startColdWind(h.b, { interval: 5, duration: 6 });
  assert.ok(wind);
  h.run(4.9);
  assert.ok(h.enemies().every((e) => !e.s.flags.cold));
  h.run(0.2);
  assert.ok(h.enemies().every((e) => e.s.flags.cold), 'cold');
  h.run(5);
  assert.ok(h.enemies().every((e) => e.s.flags.freeze), 'second gust freezes');
  assert.ok(h.eventsOf('fx').filter((e) => e[1] === 'coldWind').length >= 2);
  wind.cancel();
  // bond helper: duration = base_time + time_per_stack × layers
  const bb = ds.raw.effects?.bondeffect_kjerag?.buffs?.[0]?.bb ?? { 'bond_eff_kjerag[storm].interval': 25, 'bond_eff_kjerag[storm].base_time': 20, 'bond_eff_kjerag[storm].time_per_stack': 0.1 };
  const h2 = makeBattle({ defs: { enemies: { enemy_dummy: dummy() } }, bonds: { kjeragShip: { count: 6, active: true, tier: 2, layers: 40 } }, enemies: [{ key: 'enemy_dummy', pos: [10, 6] }], autoFinish: false, timeLimit: 60 });
  h2.step();
  kjeragColdWind(h2.b, 'p1', bb);
  h2.run(bb['bond_eff_kjerag[storm].interval'] + 0.05);
  const c = h2.enemy('enemy_dummy').findBuff('cold');
  assert.ok(c);
  approx(c.duration, bb['bond_eff_kjerag[storm].base_time'] + 40 * bb['bond_eff_kjerag[storm].time_per_stack'], 1e-9);
});

test('“双眼皮” turret (机械援助 / device override): arts shots at 900 ATK on its range, ASPD + layers, fragile per layer', REAL, () => {
  const stage = ds.getStage('act2autochess_m01');
  const d = stage.devices.find((x) => x.raw?.alias === 'trap_1104_aclasert#1');
  const bb = d.raw.skill.bb;
  const L = 100;
  const players = [{ playerId: 'p1', seat: 0, side: 'L', colOffset: 0, units: [], bonds: { preciShip: { count: 3, active: true, tier: 1, layers: L } },
    playerEffects: [{ id: 'aceffect_band_43', key: 'auto_chess_change_map', params: { 'trap_1104_aclasert#1': 1 } }] }];
  const h = makeBattle({ stageId: 'act2autochess_m01', defs: { enemies: { enemy_dummy: dummy() } }, players, enemies: [{ key: 'enemy_dummy', pos: [10, 9] }], autoFinish: false, timeLimit: 30 });
  h.step();
  const t = h.b.allyUnits.find((u) => u.kind === 'device' && u.defId === 'trap_1104_aclasert');
  assert.ok(t && t.alive, 'turret online');
  assert.equal(t.ownerId, 'p1');
  assert.equal(t.s.blockCnt, 0);
  const e = h.enemy('enemy_dummy');
  h.run(3);
  assert.ok(t.stats.attacks >= 1);
  approx(t.s.aspd, 100 + Math.min(L * bb.attack_speed_per_stack, bb.max_attack_speed), 1e-9);
  const frag = e.findBuff('fragile');
  assert.ok(frag, 'fragile applied');
  approx(e.s.dmgTakenMul, Math.min(1 + L * bb.damage_scale_per_stack, bb.max_damage_scale), 1e-9);
  assert.ok(1e7 - e.hp >= d.raw.stats.atk, 'hit for ≥ ATK');
  assert.deepEqual(activateTurrets(h.b).filter((u) => u !== t), [], 'idempotent');
  // no override: no turret
  const h2 = makeBattle({ stageId: 'act2autochess_m01', autoFinish: false, timeLimit: 5 });
  h2.step();
  assert.ok(!h2.b.allyUnits.some((u) => u.defId === 'trap_1104_aclasert'));
  checkInvariants(h.b);
});

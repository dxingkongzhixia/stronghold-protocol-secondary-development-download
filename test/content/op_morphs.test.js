// test/content/op_morphs.test.js — 莫菲丝 (char_4152_morphs, 6★ 塑灵术师) and her 卡尔顿
// (token_10073_morphs_ghost), fielded the production way (a 规程 V3_1_1 DIY slot + its `diy` pick) in every form and
// skill. Numbers from data/versions/act3autochess-v3_1_1/backups.json; the fidelity checklist of kits/README.md.
// Also checks the extracted official FX / token model entries.
// Run: node --test test/content/op_morphs.test.js

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { makeBattle, enemyRec, checkInvariants } from '../helpers/battleHarness.js';
import { DataSource, getDefaultSource } from '../../server/sim/simdata.js';
import { KITS, KITTED_CHARS, VERSION_KITS } from '../../server/sim/content/kits/index.js';
import { diyPool } from '../../shared/diy.js';
import { COLS } from '../../server/sim/constants.js';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const VROOT = `${ROOT}data/versions/act3autochess-v3_1_1/`;
const VCHESS = JSON.parse(readFileSync(`${VROOT}chess.json`, 'utf8'));
const VBACKUPS = JSON.parse(readFileSync(`${VROOT}backups.json`, 'utf8'));
const DATA = new DataSource({ chess: VCHESS, backups: VBACKUPS, tokens: VBACKUPS.tokens }, getDefaultSource());
const MOR = 'char_4152_morphs';
const GHOST = 'token_10073_morphs_ghost';
const X = 'uniequip_002_morphs';
const S1 = 'skchr_morphs_1', S2 = 'skchr_morphs_2', S3 = 'skchr_morphs_3';
const HIGH = enemyRec({ key: 'enemy_high', hp: 1e9, speed: 0, mass: 0, atk: 100 });
const DONE = (h) => { checkInvariants(h.b); assert.equal(h.b.errors.length, 0, JSON.stringify(h.b.errors[0])); };
const approx = (a, b, msg, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps * Math.max(1, Math.abs(b)), `${msg}: ${a} vs ${b}`);
const ghosts = (h, u) => h.b.allyUnits.filter((t) => t.alive && t.kind === 'token' && t.ownerUnit === u && t.defId === GHOST);

function field({ skill = 0, elite = false, mod = null, row = 10, col = 5, seed = 5 } = {}) {
  const h = makeBattle({
    data: DATA, timeLimit: 120, autoFinish: false, seed, captureNoisy: true,
    hooks: ['hit', 'damaged', 'fatal', 'death', 'statusApplied', 'skillStart', 'skillEnd'],
    flags: { dpPerSec: 0, dpMax: 999, startOpCooldown: 0 },
    units: [{ uid: 1, diy: { slot: 6, charId: MOR, skillIndex: skill, ...(mod ? { uniEquipId: mod } : {}) }, elite, row, col, potential: 6 }],
  });
  h.step();
  return { h, u: h.unit(1) };
}
const highAt = (h, pos) => h.spawn('enemy_high', { pos, def: HIGH });
const killAt = (h, pos) => { const e = highAt(h, pos); h.step(); h.b.kill(e, null); return e; };
const tokenOf = (h, u) => ghosts(h, u)[0] ?? null;
const hooksOfTokenS1 = (h, t) => h.hooksOf('damaged').filter((c) => c.target === t && c.dmg?.tags?.includes('morphs:s1')).length;

test('莫菲丝 is a 规程 V3_1_1 自选 pick with a kit (all three skills), traits / talents and the summon', () => {
  assert.equal(VERSION_KITS[MOR], KITS[MOR]);
  assert.ok(KITTED_CHARS.includes(MOR));
  const data = { chess: VCHESS, backups: VBACKUPS };
  assert.ok(diyPool(6, { data, kitted: KITTED_CHARS }).includes(MOR));
  for (const [elite, mod] of [[false, null], [true, null], [true, X], [true, X]]) {
    const { h, u } = field({ skill: 1, elite, mod });
    assert.deepEqual([u.def.charId, u.def.diyFor, !!u.kit.generic, u.kit.skillSource], [MOR, 'chess_char_6_diy1_a', false, 'skills']);
    assert.deepEqual(Object.keys(u.kit.skills).sort(), [S1, S2, S3].sort());
    assert.deepEqual([u.profile.attack, u.profile.dmgType, u.profile.canHitFly, u.s.blockCnt], ['ranged', 'arts', true, 1]);
    assert.deepEqual(u.def.talents.map((t) => t.name), ['卡尔顿一箩筐', '碰碰撞圆舞曲']);
    assert.equal(u.liveRangeGrid.length, 10, '3-1');
    assert.ok(u.kit.skills[S2].targeting.priority === 'nightmare');
    DONE(h);
  }
});

test('卡尔顿一箩筐: a knock-out in her range makes a 卡尔顿; off the range nothing; at four one is stacked (+1 block, extra hit)', () => {
  const { h, u } = field({ skill: 1 });
  killAt(h, [10, 7]);
  assert.equal(ghosts(h, u).length, 0, 'not at once');
  h.run(0.11);
  const a = tokenOf(h, u);
  assert.ok(a, 'one 0.1 s later');
  assert.deepEqual([a.tileR, a.tileC, a.defId, a.s.blockCnt], [10, 7, GHOST, 1]);
  assert.equal(a.mem.morphsStacks, 0);

  killAt(h, [10, 2]);
  h.run(0.2);
  assert.equal(ghosts(h, u).length, 1, 'outside her 3-1: nothing');

  for (const pos of [[10, 6], [9, 5], [11, 6]]) {
    killAt(h, pos);
    h.run(0.2);
  }
  assert.equal(ghosts(h, u).length, 4, 'four at E2');
  const before = ghosts(h, u).map((t) => t.s.blockCnt);
  killAt(h, [10, 7]);
  h.run(0.2);
  assert.equal(ghosts(h, u).length, 4, 'no fifth');
  const stacked = ghosts(h, u).filter((t) => t.mem.morphsStacks > 0);
  assert.equal(stacked.length, 1, 'one 卡尔顿 stacked');
  assert.equal(stacked[0].mem.morphsStacks, 1);
  assert.equal(stacked[0].s.blockCnt, 2, '+1 block');
  assert.notDeepEqual(ghosts(h, u).map((t) => t.s.blockCnt), before);

  // the stacked one never dies to a lethal blow from 莫菲丝: it keeps the stack and heals to full
  stacked[0].hp = 100;
  h.b.dealDamage(u, stacked[0], { amount: 1e9, type: 'arts', ignoreSleep: true, tags: ['skill', 'morphs:s1'] });
  h.step();
  assert.ok(stacked[0].alive, 'lethal hit prevented');
  assert.equal(stacked[0].hp, stacked[0].s.maxHp, 'healed to full');
  assert.equal(stacked[0].mem.morphsStacks, 1, 'kept (the killer is 莫菲丝)');
  DONE(h);
});

test('碰碰撞圆舞曲: a 卡尔顿 hit adds permanent 【圆舞曲】 stacks; a lethal 卡尔顿 hits a nearby enemy for 0.5 s', () => {
  const { h, u } = field({ skill: 0 });
  killAt(h, [10, 7]);
  h.run(0.2);
  const t = tokenOf(h, u);
  const e = highAt(h, [10, 7]);
  h.b.dealDamage(t, e, { amount: t.s.atk, type: 'arts', isSkill: false });
  h.step();
  const penKey = `morphs:pen:${u.id}`;
  assert.ok(e.findBuff(penKey)?.stacks >= 1, 'a 卡尔顿 hit gives one stack');
  const n0 = e.findBuff(penKey).stacks;
  t.mem.morphsStacks = 1;
  const e2 = highAt(h, [10, 6]);
  h.b.dealDamage(u, t, { amount: 1e9, type: 'arts', ignoreSleep: true });
  h.run(0.7);
  const hits = h.hooksOf('damaged').filter((c) => c.target === e2 && c.dmg?.tags?.includes('morphs:collision'));
  assert.ok(hits.length >= 4, `collision ticks: ${hits.length}`);
  assert.ok(e2.findBuff(penKey)?.stacks > n0, 'each collision tick adds a stack');
  DONE(h);
});

test('碰碰撞圆舞曲: the 12-tile x-1 ring, normal arts damage, and a forced knock-down collides twice', () => {
  const { h, u } = field({ skill: 0 });
  killAt(h, [10, 7]);
  h.run(0.2);
  const t = tokenOf(h, u);
  const inRing = highAt(h, [10, 9]);   // dc = 2, on the x-1 ring
  const outRing = highAt(h, [10, 10]); // dc = 3, outside
  h.b.dealDamage(u, t, { amount: 1e9, type: 'arts', ignoreSleep: true, tags: ['skill', 'morphs:s1'] });
  h.run(0.7);
  const hitsIn = h.hooksOf('damaged').filter((c) => c.target === inRing && c.dmg?.tags?.includes('morphs:collision'));
  const hitsOut = h.hooksOf('damaged').filter((c) => c.target === outRing && c.dmg?.tags?.includes('morphs:collision'));
  assert.ok(hitsIn.length >= 5, `the x-1 ring is hit: ${hitsIn.length}`);
  assert.equal(hitsOut.length, 0, 'a tile outside x-1 is not');
  assert.equal(hitsIn[0].dmg.isSkill, false, '法术普通伤害, not skill damage');
  assert.equal(hitsIn[0].dmg.ignoreSleep, true, 'it can damage a sleeper');
  DONE(h);
});

test('碰碰撞圆舞曲: a forced knock-down (deploying on its tile) triggers the random collision twice', () => {
  const { h, u } = field({ skill: 0 });
  killAt(h, [10, 7]);
  h.run(0.2);
  const t = tokenOf(h, u);
  const a = highAt(h, [10, 6]);
  const b = highAt(h, [10, 8]);
  const order = [a, b];
  let pick = 0;
  const oldPick = h.b.rng.pick;
  h.b.rng.pick = (arr) => (arr.length === 2 && arr.includes(a) && arr.includes(b) ? order[pick++ % 2] : oldPick.call(h.b.rng, arr));
  const before = h.eventsOf('fx').filter((e) => e[1] === 'aoe' && e[4]?.skill === 'morphs:t2').length;
  h.b.kill(t, null);
  h.b.rng.pick = oldPick;
  const after = h.eventsOf('fx').filter((e) => e[1] === 'aoe' && e[4]?.skill === 'morphs:t2').length;
  assert.equal(after - before, 2, 'two independent random collisions');
  DONE(h);
});

test('群星高高挂: a 卡尔顿 lethal attempt gives a stack; the cast consumes it (×1 + 0.15 × stacks) on enemies and her 卡尔顿', () => {
  const { h, u } = field({ skill: 0 });
  killAt(h, [10, 7]);
  h.run(0.2);
  const t = tokenOf(h, u);
  t.mem.morphsStacks = 1;
  h.b.dealDamage(u, t, { amount: 1e9, type: 'arts', ignoreSleep: true, tags: ['skill', 'morphs:s1'] });
  h.step();
  assert.equal(u.findBuff('morphs:s1')?.stacks, 1, 'one 【击倒的卡尔顿】');
  highAt(h, [10, 7]);
  u.skill.addCharge(2);
  const ok = u.skill.activate('test');
  assert.equal(ok, true);
  h.step();
  const hit = h.hooksOf('hit').filter((c) => c.source === u && c.dmg?.tags?.includes('morphs:s1')).at(-1);
  assert.ok(hit, 'S1 damage');
  approx(hit.dmg.amount, u.s.atk * 4 * (1 + 0.15), 'base 400 % × the consumed stack');
  assert.ok(hooksOfTokenS1(h, t) > 0 || !t.alive, 'the 卡尔顿 in range is hit too');
  DONE(h);
});

test('闹钟静悄悄: 4 targets / 噩梦 priority, 20 % 噩梦 on her and 卡尔顿 damage, the wake burst, tokens +3', () => {
  const { h, u } = field({ skill: 1 });
  const e = highAt(h, [10, 7]);
  u.skill.gainSp(99);
  assert.equal(u.skill.activate('test'), true);
  h.step();
  assert.deepEqual(u.skill.targetingOverride(), { maxTargets: 4, priority: 'nightmare' });
  assert.equal(u.profile.hitSleep, true, 'can attack 沉睡 / 噩梦');
  let sawNightmare = false;
  for (let i = 0; i < 1200 && !sawNightmare; i++) {
    h.step();
    if (e.findBuff('morphs:nightmare')) sawNightmare = true;
  }
  assert.ok(sawNightmare, 'the 20 % sleep becomes 噩梦');
  assert.equal(e.findBuff('morphs:nightmare').status, 'sleep');
  assert.ok(e.s.flags.nightmare && e.s.flags.sleep);
  h.run(7);
  assert.ok(h.hooksOf('damaged').some((c) => c.dmg?.tags?.includes('morphs:wake')), 'the wake burst');
  u.skill.end('test');
  assert.ok(!u.profile.hitSleep, 'restored after the skill');
  DONE(h);
});

test('闹钟静悄悄: the wake uses the ATK recorded at nightmare entry, in a 1.0 radius', () => {
  const { h, u } = field({ skill: 1 });
  const e = highAt(h, [10, 8]);
  u.skill.gainSp(99);
  assert.equal(u.skill.activate('test'), true);
  h.step();
  h.b.emit('beforeStatus', { status: 'sleep', target: e, cancel: false, source: u });
  h.step();
  const buff = e.findBuff('morphs:nightmare');
  assert.ok(buff, 'the sleep became a 噩梦');
  const atk0 = u.s.atk;
  h.b.addBuff(u, { key: 'test:atk', mods: { atkPct: 1 } });
  h.step();
  assert.ok(u.s.atk > atk0, 'her ATK changed after the nightmare entry');
  const near = highAt(h, [10, 9]);   // 1.0 from the target: inside
  const far = highAt(h, [10, 11]);   // 3.0: outside
  h.b.dealDamage(u, e, { amount: e.s.maxHp * 0.4, type: 'arts', ignoreSleep: true });
  h.step();
  const wakes = h.hooksOf('damaged').filter((c) => c.dmg?.tags?.includes('morphs:wake'));
  const nearWake = wakes.find((c) => c.target === near);
  assert.ok(nearWake, 'the 1.0 radius hits the adjacent enemy');
  assert.ok(!wakes.some((c) => c.target === far), 'it does not reach 3.0');
  approx(nearWake.amount, atk0 * 3, 'the wake uses the ATK recorded at entry');
  DONE(h);
});

test('闹钟静悄悄: entering a 噩梦 outside her range still summons a 卡尔顿 at the nightmare', () => {
  const { h, u } = field({ skill: 1 });
  u.skill.gainSp(99);
  assert.equal(u.skill.activate('test'), true);
  h.step();
  const inRange = new Set(u.rangeKeys);
  let pos = null;
  for (let r = 0; r < 20 && !pos; r++) for (let c = 0; c < COLS; c++) {
    if (inRange.has(r * COLS + c)) continue;
    if (!h.b.grid.inRect(r, c) || !h.b.grid.canStand(r, c, { ranged: false }) || h.b.isReservedTile(r, c)) continue;
    const adj = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dr, dc]) => h.b.grid.inRect(r + dr, c + dc)
      && h.b.grid.canStand(r + dr, c + dc, { ranged: false }) && !h.b.isReservedTile(r + dr, c + dc));
    if (adj) pos = [r, c];
  }
  assert.ok(pos, 'found a free melee tile outside her range');
  const e = highAt(h, pos);
  h.b.emit('beforeStatus', { status: 'sleep', target: e, cancel: false, source: u });
  h.step();
  assert.ok(e.findBuff('morphs:nightmare'), 'the sleep became a 噩梦');
  h.run(0.3);
  const near = ghosts(h, u).find((g) => Math.hypot(g.x - pos[1], g.y - pos[0]) <= 2);
  assert.ok(near, 'a 卡尔顿 appeared at the nightmare, outside her attack range');
  DONE(h);
});

test('美梦无尽时: the separate 卡尔顿 splash uses the same 1.5 radius (a 2.0 tile away is safe)', () => {
  const { h, u } = field({ skill: 2 });
  u.skill.gainSp(99);
  assert.equal(u.skill.activate('test'), true);
  const list = ghosts(h, u).slice(0, 2);
  // Pick an attack tile of the S3 range that is within 1.5 of one 卡尔顿 and at least 2.0 from the other.
  let pos = null;
  for (const k of u.rangeKeys) {
    const r = Math.floor(k / COLS), c = k % COLS;
    const ds = list.map((g) => Math.hypot(g.x - c, g.y - r));
    if (ds.every((d) => d > 0) && ds.some((d) => d <= 1.5) && ds.some((d) => d >= 2.0)) { pos = [r, c]; break; }
  }
  assert.ok(pos, 'found a tile that separates the two 卡尔顿 by the splash radius');
  highAt(h, pos);
  const near = list.find((g) => Math.hypot(g.x - pos[1], g.y - pos[0]) <= 1.5);
  const far = list.find((g) => Math.hypot(g.x - pos[1], g.y - pos[0]) >= 2.0);
  h.run(2);
  const splashNear = h.hooksOf('damaged').filter((c) => c.target === near && c.dmg?.tags?.includes('morphs:s3splash'));
  const splashFar = h.hooksOf('damaged').filter((c) => c.target === far && c.dmg?.tags?.includes('morphs:s3splash'));
  assert.ok(splashNear.length > 0, 'the 1.5 splash hits the adjacent 卡尔顿');
  assert.equal(splashFar.length, 0, 'a 2.0 tile away is outside the splash');
  DONE(h);
});

test('美梦无尽时: 3-21, four 卡尔顿 immediately, target splash, and 90 % of physical damage goes to the lowest-HP 卡尔顿', () => {
  const { h, u } = field({ skill: 2 });
  const e = highAt(h, [10, 8]);
  u.skill.gainSp(99);
  assert.equal(u.skill.activate('test'), true);
  assert.equal(u.liveRangeGrid.length, 16, 'the 3-21');
  assert.equal(ghosts(h, u).length, 4, 'four 卡尔顿 immediately');
  const deployedOn = ghosts(h, u)[0];
  const op = h.b.spawnOperator('p1', { chessId: 'chess_char_1_02_a' }, deployedOn.tileR, deployedOn.tileC);
  assert.ok(op, 'an operator may deploy on a 卡尔顿 tile while S3 is selected');
  assert.equal(deployedOn.alive, false, 'the 卡尔顿 is knocked down');
  assert.deepEqual([op.tileR, op.tileC], [deployedOn.tileR, deployedOn.tileC]);
  h.run(0.4);
  assert.ok(h.hooksOf('damaged').some((c) => c.dmg?.tags?.includes('morphs:s3splash')), 'target splash');
  const before = u.hp;
  h.b.dealDamage(e, u, { amount: 1000, type: 'phys' });
  h.step();
  assert.ok(u.hp < before && before - u.hp < 200, `90 % transferred: ${before - u.hp}`);
  const transfer = h.hooksOf('damaged').filter((c) => c.dmg?.tags?.includes('morphs:transfer')).at(-1);
  assert.ok(transfer, 'the transferred life loss');
  assert.equal(transfer.source, null, 'a 无来源 life loss: hooks see no source');
  assert.equal(transfer.credit, u, 'but the kill is still credited to 莫菲丝');
  assert.equal(transfer.dmg.sourceless, true, 'the loss is marked sourceless');
  assert.ok(transfer.target?.defId === GHOST, 'a 卡尔顿 took it');
  u.skill.end('test');
  assert.ok(!u.profile.hitSleep);
  DONE(h);
});

test('低语时光: the 115 % ATK trait applies to every hit, not only to a 卡尔顿-blocked target', () => {
  const { h, u } = field({ skill: 0, elite: true, mod: X });
  const e = highAt(h, [10, 9]);
  h.b.dealDamage(u, e, { amount: 100, type: 'arts' });
  h.step();
  const hit = h.hooksOf('damaged').filter((c) => c.target === e && c.source === u).at(-1);
  assert.ok(hit, 'the hit landed');
  approx(hit.amount, 115, '100 × 1.15 on an unblocked enemy');
  DONE(h);
});

const LOCAL_FX = `${ROOT}data/local-fx.json`;
const LOCAL_ASSETS = `${ROOT}data/local-assets.json`;
const FX_INDEX = `${ROOT}public/assets/local/fx/index.json`;
const hasLocalFx = existsSync(LOCAL_FX) && existsSync(LOCAL_ASSETS) && existsSync(FX_INDEX);
test('the official FX / token model entries are on disk', {
  skip: !hasLocalFx && 'per-machine local extraction is not installed (data/local-fx.json, data/local-assets.json, public/assets/local/fx)',
}, () => {
  const fx = JSON.parse(readFileSync(`${ROOT}public/assets/local/fx/index.json`, 'utf8'));
  assert.deepEqual([S1, S2, S3].filter((id) => fx.skills[id]), [S1, S2, S3]);
  assert.ok(fx.units[MOR] && fx.units[GHOST]);
  assert.ok(Object.keys(fx.prefabs).filter((k) => k.startsWith('morphs_skill_')).length >= 12);
  const manifest = JSON.parse(readFileSync(`${ROOT}data/local-fx.json`, 'utf8'));
  assert.ok(manifest.groups['fx/prefabs'].morphs_skill_01_start_01);
  assert.ok(manifest.groups['fx/tex'] && manifest.groups['fx/mesh']);
  const assets = JSON.parse(readFileSync(`${ROOT}data/assets.json`, 'utf8'));
  assert.equal(assets.tokens[GHOST]?.spineLocal?.group, `spine/token/${GHOST}`);
  const local = JSON.parse(readFileSync(`${ROOT}data/local-assets.json`, 'utf8'));
  assert.ok(local.groups[`spine/token/${GHOST}`]);
  const meta = JSON.parse(readFileSync(`${ROOT}tools/assets/local-token-spines.json`, 'utf8'));
  assert.ok(meta.models[GHOST]);
  for (const rel of ['fx/prefabs/morphs_skill_01_start_01.json', 'fx/tex', 'fx/mesh']) {
    assert.ok(existsSync(`${ROOT}public/assets/local/${rel}`), rel);
  }
});

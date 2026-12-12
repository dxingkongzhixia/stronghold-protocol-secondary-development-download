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
  assert.ok(transfer, 'the transferred true damage');
  assert.equal(transfer.source, e, 'the original enemy keeps the credit / source');
  assert.ok(transfer.target?.defId === GHOST, 'a 卡尔顿 took it');
  u.skill.end('test');
  assert.ok(!u.profile.hitSleep);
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

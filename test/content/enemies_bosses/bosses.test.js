/* eslint-disable no-unused-vars */
// test/content/enemies_bosses/ — enemy special types / abilities (content/enemies.js) and scripted leaders
// (content/bosses.js). Every authored enemy / leader / part has at least one real battle asserting its signature effect.
// Battles run with content 'generic' (no domain modules) + extraContent [enemies, bosses] so other content modules never
// interfere (injected kits are honoured, unlike content 'none'); allies are
// synthetic (t_wall: blocks, never attacks; t_gun / t_mage: instant long-range phys / arts; t_blade: melee).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { makeBattle, chessRec, checkInvariants } from '../../helpers/battleHarness.js';
import * as enemiesMod from '../../../server/sim/content/enemies.js';
import * as bossesMod from '../../../server/sim/content/bosses.js';
import { spawnYanyou } from '../../../server/sim/content/tokens.js';
import { attackWindup } from '../../../server/sim/ai.js';

const E = JSON.parse(fs.readFileSync(new URL('../../../data/enemies.json', import.meta.url), 'utf8'));
const W = JSON.parse(fs.readFileSync(new URL('../../../data/waves.json', import.meta.url), 'utf8'));
const { KITS, STATS_ONLY, EROSION, EROSION_BURST } = enemiesMod;
const { BOSS_KITS, PART_TRANSFER, BLADE_TRANSFER, DRONE_LINK_BASE, droneLinkBase } = bossesMod;
const { HUSK_REBIRTH, TRANSLATOR_CHANGE } = enemiesMod;

const BIG = [];
for (let dr = -4; dr <= 4; dr++) for (let dc = -12; dc <= 12; dc++) BIG.push([dr, dc]);
const WALL = (id, o = {}) => chessRec({ id, profession: 'TANK', stats: { atk: o.atk ?? 0, maxHp: 1e7, def: o.def ?? 0, res: o.res ?? 0, blockCnt: o.block ?? 3, ...o.stats }, rangeGrid: [[0, 0]], skill: null });
const CHESS = {
  t_wall: WALL('t_wall'), t_wall2: WALL('t_wall2'), t_wall3: WALL('t_wall3'), t_wall4: WALL('t_wall4'),
  t_gun: chessRec({ id: 't_gun', profession: 'SNIPER', projectile: 'none', stats: { atk: 50, maxHp: 1e7, bat: 1, blockCnt: 0 }, rangeGrid: BIG, skill: null }),
  t_mage: chessRec({ id: 't_mage', profession: 'CASTER', projectile: 'none', stats: { atk: 50, maxHp: 1e7, bat: 1, blockCnt: 0 }, rangeGrid: BIG, skill: null }),
  t_blade: chessRec({ id: 't_blade', profession: 'WARRIOR', stats: { atk: 50, maxHp: 1e7, bat: 1, blockCnt: 1 }, rangeGrid: [[0, 0], [0, 1]], skill: null }),
};
const NOATK = () => ({ trait: { noAttack: true } });
const KITSIN = { t_wall: NOATK, t_wall2: NOATK, t_wall3: NOATK, t_wall4: NOATK };

function arena(o = {}) {
  const { chess = {}, kits = {}, enemies = [], ...rest } = o;
  return makeBattle({
    content: 'generic', extraContent: [enemiesMod, bossesMod], seed: 7, autoFinish: false, timeLimit: 600,
    defs: { chess: { ...CHESS, ...chess } }, kits: { ...KITSIN, ...kits }, enemies, captureNoisy: !!o.captureNoisy, ...rest,
  });
}
const pool = (hp) => ({ hp, maxHp: hp, damage(pid, a) { this.hp = Math.max(0, this.hp - a); } });
/** Spawn a pinned enemy (speed ×0) at a tile. */
const put = (h, key, pos, o = {}) => h.spawn(key, { pos, routeIndex: 0, mods: { speedMul: o.move ? 1 : 0, ...(o.mods || {}) }, tag: o.tag ?? null, route: o.route });
const tb = (key, k) => E[key].talents.bb[k];
const skb = (key, p) => E[key].skills.find((s) => s.prefabKey === p);
const approx = (a, b, eps = 1e-6, msg = '') => assert.ok(Math.abs(a - b) <= eps * Math.max(1, Math.abs(b)), `${msg} ${a} ≈ ${b}`);
const nm = (k) => `${k} ${E[k] ? E[k].name : ''}`;
const statuses = (h, id, key) => h.hooksOf('statusApplied').filter((c) => c.target.id === id && c.status === key);
const killed = (h, e, by = null) => h.b.kill(e, by);
const alive = (h, key) => h.enemies().filter((e) => e.defId === key);
/** The ability with `id` (archetypes.js skill() / a kit's own object). */
const abl = (e, id) => (e.mem.ab ? e.mem.ab.list.find((a) => a && a.id === id) : null);
/** Casts of `e`'s ability `id` so far. */
const casts = (e, id) => abl(e, id)?.casts ?? 0;


// ---------------------------------------------------------------------------------------------------------------
// leaders: shared rules

test('最终攻势: leaders take no 侵蚀 (erosion) damage; other enemies do', () => {
  const h = bossArena();
  h.step();
  const e = put(h, 'enemy_9021_acduml', [3, 10], { tag: 'boss' });
  const o = put(h, 'enemy_1007_slime', [3, 8]);
  assert.equal(h.b.dealDamage(null, e, { type: 'element', element: 'erosion', amount: 5000 }), 0);
  assert.equal(e.elem.erosion, 0);
  assert.ok(h.b.dealDamage(null, e, { type: 'element', element: 'burn', amount: 100 }) > 0);
  assert.ok(h.b.dealDamage(null, o, { type: 'element', element: 'erosion', amount: 100 }) > 0);
});

test('template overrides of talents/skills are honoured (卢西恩 evade 0.2 in act2autochess_h07_05)', () => {
  const h = arena({ kind: 'boss', sharedBoss: pool(1e6), setup(b) { b.enemyOverrides = W.act2autochess_h07_05.overrides; } });
  h.step();
  const e = put(h, 'enemy_2016_csphtm', [3, 12], { tag: 'boss' });
  h.step(2);
  assert.equal(e.s.dodgePhys, W.act2autochess_h07_05.overrides.enemy_2016_csphtm.talents.bb['evade.prob']);
});

// ---------------------------------------------------------------------------------------------------------------
// leaders (boss rounds: field rows 0–5; board rows 9–12 map to 2–5)

const bossArena = (o = {}) => arena({ kind: 'boss', sharedBoss: pool(o.hp ?? 1e6), ...o });
const setTpl = (id) => (b) => { b.opts.templateId = id; };

// PR #272 (感谢 @CXUtk): a leader's mid-fight summons are enemies like any other — the round's effects reach them
test('leader summons take the round\'s enemy effects (flags.enemyScale): HP — hit counts too — ATK, speed; the leader keeps the pool', () => {
  const enemyScale = { hpMul: 2, atkMul: 1.5, speedMul: 1.15, supplyHpMul: 1.08 };
  const stats = (u, msg) => {
    assert.ok(u, msg);
    const d = E[u.defId].stats;
    approx(u.base.atk, d.atk * 1.5, 1e-9, `${msg}: ATK`);
    approx(u.base.moveSpeed, d.moveSpeed * 1.15, 1e-9, `${msg}: speed`);
  };
  for (const [key, tpl] of [['enemy_9013_acstmk', 'act1autochess_h07_01'], ['enemy_9013_acstmk_2', 'act1autochess_h08_01']]) {
    const h = bossArena({ flags: { enemyScale }, units: [{ chessId: 't_wall', row: 10, col: 6 }], setup: setTpl(tpl) });
    h.step();
    const boss = put(h, key, [3, 10], { tag: 'boss', mods: { atkMul: 1.5, speedMul: 1.15 } });
    boss.profile.noAttack = true;
    assert.equal(boss.s.maxHp, h.b.sharedBoss.maxHp, `${key}: the leader's HP is the pool`);
    assert.ok(h.runUntil(() => alive(h, 'enemy_1005_yokai').length > 0, 90), `${key}: 死亡集群`);
    const drone = alive(h, 'enemy_1005_yokai')[0];
    stats(drone, `${key} 妖怪`);
    approx(drone.s.maxHp, E.enemy_1005_yokai.stats.maxHp * 2 * (skb(key, '2').bb['summon.hp_ratio'] ?? 1), 1e-9, `${key} 妖怪: HP × the round × its summon.hp_ratio`);
    assert.ok(h.runUntil(() => alive(h, 'enemy_9016_acstmr').length > 0, 90), `${key}: 刺胄之弹`);
    const shell = alive(h, 'enemy_9016_acstmr')[0];
    stats(shell, `${key} 刺胄之弹`);
    assert.equal(shell.s.maxHp, E.enemy_9016_acstmr.stats.maxHp * 2, `${key} 刺胄之弹: hits × the round's HP`);
  }
  const p = bossArena({ flags: { enemyScale }, setup: setTpl('act1autochess_h07_03') });
  p.step();
  put(p, 'enemy_9021_acduml', [3, 10], { tag: 'boss', mods: { atkMul: 1.5, speedMul: 1.15 } });
  assert.ok(p.runUntil(() => alive(p, 'enemy_9023_acdums').length > 0, 90), '假想敌：管 summons');
  const echo = alive(p, 'enemy_9023_acdums')[0];
  stats(echo, '余音');
  assert.equal(echo.s.maxHp, E.enemy_9023_acdums.stats.maxHp * 2, '余音: hits × the round\'s HP');
  // without the flag (tools, tests): the data's numbers
  const q = bossArena({ units: [{ chessId: 't_wall', row: 10, col: 6 }], setup: setTpl('act1autochess_h07_01') });
  q.step();
  put(q, 'enemy_9013_acstmk', [3, 10], { tag: 'boss' }).profile.noAttack = true;
  assert.ok(q.runUntil(() => alive(q, 'enemy_9016_acstmr').length > 0, 90));
  assert.equal(alive(q, 'enemy_9016_acstmr')[0].s.maxHp, E.enemy_9016_acstmr.stats.maxHp);
});

test('假想敌：胄: arts ray on a random target in range; <20 % pool: damage taken ×0.5, still one 刺胄之弹 (PRTS 能力修正)', () => {
  const h = bossArena({ units: [{ chessId: 't_wall', row: 10, col: 6 }, { chessId: 't_wall2', row: 12, col: 4 }] });
  h.step();
  const e = put(h, 'enemy_9013_acstmk', [3, 10], { tag: 'boss' });
  h.run(9);
  const arts = h.eventsOf('dmg').filter((d) => d[3] === 'arts' && (d[1] === h.unit('t_wall').id || d[1] === h.unit('t_wall2').id));
  assert.ok(arts.length >= 2);
  h.b.sharedBoss.hp = h.b.sharedBoss.maxHp * 0.1;
  h.run(0.5);
  approx(e.s.physTakenMul, tb('enemy_9013_acstmk', '1.damage_scale'));
  approx(e.s.artsTakenMul, tb('enemy_9013_acstmk', '1.damage_scale'));
  assert.equal(e.s.trueTakenMul, 1);
  h.run(skb('enemy_9013_acstmk', '1').initCooldown - 9);
  assert.equal(h.eventsOf('fx').filter((f) => f[1] === 'shell').length, 1);
  assert.equal(alive(h, 'enemy_9016_acstmr').length, 1);
});

test('假想敌：胄 + 刺胄之弹: the shell flies to the highest-ATK operator; on arrival 3×3 stun + physical DoT; 8 hits shoot it down', () => {
  const hi = WALL('t_wall', { atk: 900 });
  const h = bossArena({ units: [{ chessId: 't_wall', row: 10, col: 6 }, { chessId: 't_wall2', row: 10, col: 7 }, { chessId: 't_wall3', row: 12, col: 3 }], chess: { t_wall: hi }, hooks: ['statusApplied'] });
  h.step();
  const e = put(h, 'enemy_9013_acstmk', [3, 10], { tag: 'boss' });
  e.profile.noAttack = true;
  h.run(skb('enemy_9013_acstmk', '1').initCooldown + 0.1);
  const shell = alive(h, 'enemy_9016_acstmr')[0];
  assert.ok(shell, 'shell launched');
  assert.equal(shell.s.maxHp, E.enemy_9016_acstmr.stats.maxHp);
  const target = h.unit('t_wall');
  h.runUntil(() => !shell.alive, 60);
  const st = statuses(h, target.id, 'stun');
  assert.equal(st.length, 1);
  approx(st[0].duration, tb('enemy_9016_acstmr', 'killed.duration'));
  assert.equal(statuses(h, h.unit('t_wall2').id, 'stun').length, 1, 'neighbour tile stunned too');
  assert.equal(statuses(h, h.unit('t_wall3').id, 'stun').length, 0);
  assert.ok(target.findBuff('boss:helmShellDot'));
  // a second shell is shot down: 8 hits, no explosion
  h.run(skb('enemy_9013_acstmk', '1').cooldown - (h.b.time - skb('enemy_9013_acstmk', '1').initCooldown) + 0.2);
  const s2 = alive(h, 'enemy_9016_acstmr')[0];
  assert.ok(s2);
  for (let i = 0; i < E.enemy_9016_acstmr.stats.maxHp; i++) h.b.dealDamage(h.unit('t_wall3'), s2, { amount: 1, type: 'phys' });
  assert.ok(!s2.alive);
});

test('假想敌：胄 死亡集群: drones from the branch; a drone that dies (whoever kills it) costs the leader 2 % max HP, a leak nothing', () => {
  const h = bossArena({ hp: 675000, units: [{ chessId: 't_gun', row: 12, col: 3 }], kits: { t_gun: NOATK }, setup: setTpl('act1autochess_h07_01') });
  h.step();
  const boss = put(h, 'enemy_9013_acstmk', [3, 10], { tag: 'boss' });
  h.step();
  const s2 = skb('enemy_9013_acstmk', '2');
  const loss = 675000 * s2.bb.hp_ratio;
  const d = alive(h, 'enemy_1005_yokai')[0];
  assert.ok(d, 'drone summoned at once (icd 0)');
  assert.equal(d.s.maxHp, E.enemy_1005_yokai.stats.maxHp, 'boss_1 drones: no summon.hp_ratio — data HP (max_hp is not read)');
  let before = h.b.sharedBoss.hp;
  h.b.kill(d, h.unit('t_gun'));
  approx(before - h.b.sharedBoss.hp, loss);
  const newest = () => alive(h, 'enemy_1005_yokai').sort((a, b) => b.id - a.id)[0];
  h.run(s2.cooldown + 0.5);
  const d2 = newest();
  assert.ok(d2);
  before = h.b.sharedBoss.hp;
  h.b.kill(d2, null);                                                   // 无来源: "该无人机单位死亡时"
  approx(before - h.b.sharedBoss.hp, loss);
  h.run(s2.cooldown);
  const d3 = newest();
  assert.notEqual(d3, d2);
  assert.ok(d3);
  before = h.b.sharedBoss.hp;
  h.b.leak(d3);
  assert.equal(h.b.sharedBoss.hp, before, 'a leaked drone does not die');
  approx(h.result().perPlayer.p1.bossDamage, loss, 1e-6, 'only the operator kill is credited');
  assert.ok(boss.alive);
});

test('假想敌：胄 死亡集群: the 2 % reads the leader\'s shown max HP (the pool)', () => {
  // PRTS "该妖怪死亡时令假想敌：胄受到最大生命值2%的真实伤害" — which max HP is [ASSUMED] (DESIGN §20.10): default 'pool' = the
  // HP the battle shows (synced to the shared pool, the same HP the <20 % talent reads), so 2 % of the bar in every mode:
  // 72 000 with the 终极 pool (3 600 000); the 'unit' reading (data 600 000 → 12 000) stays a switch
  assert.equal(DRONE_LINK_BASE, 'pool');
  const h = bossArena({ hp: 3600000, units: [{ chessId: 't_gun', row: 12, col: 3 }], setup: setTpl('act1autochess_h07_01') });
  h.step();
  const boss = put(h, 'enemy_9013_acstmk', [3, 10], { tag: 'boss' });
  h.step();
  assert.equal(boss.s.maxHp, 3600000, 'the unit shows the pool');
  assert.equal(droneLinkBase(boss), 3600000, 'the link reads the shown max HP (the pool)');
  assert.equal(droneLinkBase(boss, 'unit'), 600000, "the 'unit' switch reads the data max HP");
  const d = alive(h, 'enemy_1005_yokai')[0];
  assert.ok(d, 'drone summoned at once (icd 0)');
  const before = h.b.sharedBoss.hp;
  h.b.kill(d, h.unit('t_gun'));
  approx(before - h.b.sharedBoss.hp, 3600000 * skb('enemy_9013_acstmk', '2').bb.hp_ratio);
  approx(before - h.b.sharedBoss.hp, 72000);
  assert.ok(h.result().perPlayer.p1.bossDamage >= 72000 - 1e-6);
  // a solo-sized pool (标准 247 500 × 0.25): still 2 % of the bar, never the 19 % a fixed 12 000 would take
  const solo = bossArena({ hp: 61875, units: [{ chessId: 't_gun', row: 12, col: 3 }], setup: setTpl('act1autochess_h07_01') });
  solo.step();
  put(solo, 'enemy_9013_acstmk', [3, 10], { tag: 'boss' });
  solo.step();
  const d2 = alive(solo, 'enemy_1005_yokai')[0];
  assert.ok(d2);
  const b2 = solo.b.sharedBoss.hp;
  solo.b.kill(d2, solo.unit('t_gun'));
  approx(b2 - solo.b.sharedBoss.hp, 61875 * 0.02);
  const hidden = bossArena({ hp: 7200000 });
  hidden.step();
  const hb = put(hidden, 'enemy_9013_acstmk_2', [3, 10], { tag: 'boss' });
  hidden.step();
  assert.equal(droneLinkBase(hb), 7200000, '隐秘核心 终极: 144 000 per drone');
  assert.equal(droneLinkBase(hb, 'unit'), 1200000);
});

test('假想敌：胄 (隐秘核心) 死亡集群 past 限伤: with 3 / 4 players alive the drone share (432 000 / 576 000) still lands — a share, no hit (DESIGN §25.13.4)', () => {
  // the pool counts every player alive at the fight's start (the owner's decision of 2026-10-06, PR #209): hidden 胄 终极
  // 7 200 000 × 3 / × 4 — 2 % is ≥ BOSS_HIT_LIMIT (300000), which cancels a hit; the drone link is no hit
  for (const [n, loss] of [[3, 432000], [4, 576000]]) {
    const h = bossArena({ kind: 'hidden', hp: 7200000 * n, units: [{ chessId: 't_gun', row: 12, col: 3 }], setup: setTpl('act1autochess_h08_01') });
    h.step();
    const boss = put(h, 'enemy_9013_acstmk_2', [3, 10], { tag: 'boss' });
    boss.profile.noAttack = true;
    h.run(skb('enemy_9013_acstmk_2', '2').initCooldown + 0.1);
    const d = alive(h, 'enemy_1005_yokai')[0];
    assert.ok(d, `${n} players: a drone`);
    const before = h.b.sharedBoss.hp;
    h.b.kill(d, h.unit('t_gun'));
    approx(before - h.b.sharedBoss.hp, loss, 1e-6, `${n} players: 2 % of ${7200000 * n}`);
    assert.ok(!h.eventsOf('fx').some((f) => f[1] === 'hitCap'), `${n} players: not cancelled`);
    // a hit of the same size is still cancelled (限伤)
    const hp = h.b.sharedBoss.hp;
    h.b.dealDamage(h.unit('t_gun'), boss, { amount: loss, type: 'true', canDodge: false });
    assert.equal(h.b.sharedBoss.hp, hp, `${n} players: a ${loss} hit is cancelled`);
    assert.ok(h.eventsOf('fx').some((f) => f[1] === 'hitCap'));
  }
});

test('假想敌：胄 (隐秘核心) 死亡集群: summon.hp_ratio scales the drone HP', () => {
  const h = bossArena({ units: [{ chessId: 't_gun', row: 12, col: 3 }], setup: setTpl('act1autochess_h08_01') });
  h.step();
  put(h, 'enemy_9013_acstmk_2', [3, 10], { tag: 'boss' }).profile.noAttack = true;
  const s2 = skb('enemy_9013_acstmk_2', '2');
  h.run(s2.initCooldown + 0.1);
  const d = alive(h, 'enemy_1005_yokai')[0];
  assert.ok(d);
  approx(d.s.maxHp, E.enemy_1005_yokai.stats.maxHp * s2.bb['summon.hp_ratio']);
});

for (const key of ['enemy_9013_acstmk', 'enemy_9013_acstmk_2']) {
  test(`${nm(key)}: shells only at operators within its range (PRTS 技能 "选择攻击范围内攻击力最高的1名我方干员")`, () => {
    const hi = WALL('t_wall', { atk: 900 });
    const h = bossArena({ units: [{ chessId: 't_wall', row: 10, col: 2 }, { chessId: 't_wall2', row: 12, col: 6 }], chess: { t_wall: hi } });
    h.step();
    const e = put(h, key, [3, 12], { tag: 'boss' });
    e.profile.noAttack = true;
    h.run(skb(key, '1').initCooldown + 0.1);
    const f = h.eventsOf('fx').find((x) => x[1] === 'shell');
    assert.ok(f);
    assert.equal(f[4].tx, h.unit('t_wall2').tileC, 'the high-ATK operator is out of range (col 2 vs 12, range 8)');
  });
}

const H08 = 'act1autochess_h08_01';
const handRoute = (key, kind) => {
  const t = W[H08];
  const s = t.branches[`${key === 'enemy_9014_acstma' ? 'left' : 'right'}_hand_${kind}`][0][0];
  return t.extraRoutes[s.routeIndex];
};

for (const key of ['enemy_9014_acstma', 'enemy_9015_acstmb']) {
  const s = skb(key, '1');
  test(`${nm(key)}: 初始模式 invulnerable; 掷 blinks to its preset route at the lowest-ATK operator, no normal attack; damage passes ${BLADE_TRANSFER * 100} % to 胄; ${s.bb.max_hit_cnt} hits → 【瘫痪】 (stun ${s.bb.stun} s, ground, ×${s.bb.damage_scale}), then a new 初始模式 copy with its HP replaces it`, () => {
    const h = bossArena({ hp: 1e7, units: [{ chessId: 't_wall', row: 12, col: 3 }, { chessId: 't_gun', row: 9, col: 4 }], chess: { t_gun: chessRec({ id: 't_gun', profession: 'SNIPER', projectile: 'none', stats: { atk: 5000, maxHp: 1e7, blockCnt: 0 }, rangeGrid: BIG, skill: null }) }, kits: { t_gun: NOATK }, setup: setTpl(H08), hooks: ['statusApplied'] });
    h.step();
    const boss = put(h, 'enemy_9013_acstmk_2', [3, 10], { tag: 'boss' });
    boss.profile.noAttack = true;
    const origin = handRoute(key, 'origin'), blink = handRoute(key, 'blink');
    const p = put(h, key, origin.start, { tag: 'part' });              // pinned: the dive never lands
    assert.ok(p.s.flags.invulnerable && p.s.flags.untargetable && p.s.flags.unblockable);
    h.run(s.initCooldown + 0.1);
    assert.ok(!p.s.flags.invulnerable && !p.s.flags.untargetable, '出击模式');
    assert.deepEqual([p.y, p.x], blink.start, 'blinked to the start of its blink route');
    assert.ok(p.s.flags.disarm, '出击模式: no normal attack');
    const g = h.unit('t_gun');
    const seen = [];
    h.b.on('damaged', (c) => { if (c.target === boss) seen.push(c); }, { priority: -1e9 });
    let pool0 = h.b.sharedBoss.hp;
    const d1 = h.b.dealDamage(g, p, { amount: 1000, type: 'true' });
    approx(pool0 - h.b.sharedBoss.hp, d1 * BLADE_TRANSFER, 1e-6, 'passed on during the dive too');
    for (let i = 1; i < s.bb.max_hit_cnt - 1; i++) h.b.dealDamage(g, p, { amount: 1, type: 'true' });
    assert.equal(p.motion, 'FLY');
    h.b.dealDamage(g, p, { amount: 1, type: 'true' });                 // the 15th
    assert.equal(p.motion, 'WALK', 'a ground unit');
    approx(p.s.dmgTakenMul, s.bb.damage_scale);
    assert.ok(p.s.flags.stun);
    approx(statuses(h, p.id, 'stun')[0].duration, s.bb.stun);
    pool0 = h.b.sharedBoss.hp;
    const d2 = h.b.dealDamage(g, p, { amount: 1000, type: 'true' });
    approx(d2, 1000 * s.bb.damage_scale);
    approx(pool0 - h.b.sharedBoss.hp, d2 * BLADE_TRANSFER);
    approx(pool0 - h.b.sharedBoss.hp, 1000 * s.bb.damage_scale, 1e-6, '等量: all of the ×1.3 damage');
    assert.ok(seen.length && seen.every((c) => c.source === null && c.credit === g), '无来源 (hooks see no source), credited to the attacker');
    assert.ok(h.result().perPlayer.p1.bossDamage >= d1 + (s.bb.max_hit_cnt - 2) + 1 + d2 - 1e-6, 'the per-player pool tally');
    const hp = p.hp, killed0 = h.b.killed;
    h.run(s.bb.stun - 0.2);
    assert.ok(p.alive && p.motion === 'WALK', 'still 瘫痪');
    h.run(0.3);                                                       // the stun ends → 【瘫痪】 ends (not the 20 s)
    assert.ok(!p.alive, 'the old one is killed');
    const n = alive(h, key);
    assert.equal(n.length, 1);
    assert.notEqual(n[0].id, p.id);
    assert.deepEqual([n[0].y, n[0].x], origin.start, 'summoned on its origin route');
    approx(n[0].hp, hp, 1e-9, 'inherits the HP');
    assert.ok(n[0].s.flags.invulnerable && n[0].motion === 'FLY' && n[0].tag === 'part');
    assert.equal(h.b.killed, killed0, 'a part: not counted');
    h.run(s.initCooldown - 0.2);
    assert.ok(n[0].s.flags.invulnerable, 'a new unit: 掷 waits for its initial cooldown');
    h.run(0.3);
    assert.ok(!n[0].s.flags.invulnerable);
  });
}

test('“斩胄之剑” dive that lands: 3×3 stun + physical DoT at the lowest-ATK operator, then a new copy with its HP at home', () => {
  const h = bossArena({ units: [{ chessId: 't_wall', row: 12, col: 15 }, { chessId: 't_wall2', row: 12, col: 16 }, { chessId: 't_wall3', row: 9, col: 3 }], chess: { t_wall2: WALL('t_wall2', { atk: 50 }), t_wall3: WALL('t_wall3', { atk: 100 }) }, hooks: ['statusApplied'], setup: setTpl(H08) });
  h.step();
  const origin = handRoute('enemy_9014_acstma', 'origin');
  const p = put(h, 'enemy_9014_acstma', origin.start, { tag: 'part', move: true });
  const s = skb('enemy_9014_acstma', '1');
  h.run(s.initCooldown + 0.1);
  assert.ok(p.alive && !p.s.flags.invulnerable, 'flying from the blink start (5,16) to t_wall (5,15)');
  p.hp -= 1000;
  h.runUntil(() => statuses(h, h.unit('t_wall').id, 'stun').length > 0, 30);
  approx(statuses(h, h.unit('t_wall').id, 'stun')[0].duration, s.bb.stun);
  assert.equal(statuses(h, h.unit('t_wall2').id, 'stun').length, 1, 'the 3×3 around the target');
  assert.equal(statuses(h, h.unit('t_wall3').id, 'stun').length, 0);
  assert.ok(h.unit('t_wall').findBuff('boss:bladeDiveDot'));
  assert.ok(!p.alive);
  const n = alive(h, 'enemy_9014_acstma')[0];
  assert.ok(n && n.id !== p.id && n.s.flags.invulnerable);
  assert.deepEqual([n.y, n.x], origin.start);
  approx(n.hp, n.s.maxHp - 1000);
});

test('“斩胄之剑” / “破胄之锤” 初始模式 attack: every ally in range, 锤 150 % ATK (PRTS 天赋)', () => {
  for (const [key, scale] of [['enemy_9014_acstma', 1], ['enemy_9015_acstmb', 1.5]]) {
    const h = bossArena({ units: [{ chessId: 't_wall', row: 10, col: 9 }, { chessId: 't_wall2', row: 10, col: 7 }] });
    h.step();
    put(h, key, [3, 8], { tag: 'part' });
    // (the first attack: its 0.8 / 0.867 s wind-up, then the shots — since 0.2.0 an attack strikes at its damage frame)
    h.runUntil(() => h.unit('t_wall').stats.taken > 0 && h.unit('t_wall2').stats.taken > 0, 3);
    approx(h.unit('t_wall').stats.taken, E[key].stats.atk * scale, 1e-6, key);
    approx(h.unit('t_wall2').stats.taken, E[key].stats.atk * scale, 1e-6, key);
  }
});

test('假想敌：铳: unblockable, targets the highest DEF in range, ASPD ramps on the same target, erosion on hit', () => {
  const h = bossArena({ units: [{ chessId: 't_wall', row: 10, col: 9 }, { chessId: 't_wall2', row: 10, col: 11 }], chess: { t_wall: WALL('t_wall', { def: 100 }), t_wall2: WALL('t_wall2', { def: 500 }) } });
  h.step();
  const e = put(h, 'enemy_9017_achunt', [3, 10], { tag: 'boss' });
  assert.ok(e.s.flags.unblockable);
  assert.equal(e.s.aspd, 20, 'data ASPD 0 → floor 20');
  h.runUntil(() => e.stats.attacks >= 3, 120);
  assert.equal(h.unit('t_wall').stats.taken, 0);
  assert.ok(h.unit('t_wall2').stats.taken > 0);
  assert.equal(e.s.aspd, 3 * tb('enemy_9017_achunt', '2.attack_speed'));   // 每次成功攻击前判定，至少生效1层 (PRTS)
  assert.ok(h.unit('t_wall2').elem[EROSION] > 0);
});

test('假想敌：铳 最终之罚: charges at the highest-DEF ground unit, trampling units on the way (ATK×1.2)', () => {
  const h = bossArena({ units: [{ chessId: 't_wall', row: 10, col: 5 }, { chessId: 't_wall2', row: 10, col: 7 }], chess: { t_wall: WALL('t_wall', { def: 300 }) } });
  h.step();
  const e = put(h, 'enemy_9017_achunt', [3, 10], { tag: 'boss' });
  const s = skb('enemy_9017_achunt', '1');
  h.run(s.initCooldown + 0.1);
  assert.ok(h.eventsOf('fx').some((f) => f[1] === 'charge' && f[4].kind === 'finalPenance'));
  h.run(8);
  assert.ok(e.x < 8, `moved toward the target (x ${e.x})`);
  assert.ok(h.unit('t_wall2').stats.taken >= e.s.atk * tb('enemy_9017_achunt', '3.atk_scale') - 1e-6, 'trampled on the way');
});

test('假想敌：铳 (h07_02 override) never uses 最终之罚 in the regular boss round', () => {
  const h = bossArena({ units: [{ chessId: 't_wall', row: 10, col: 5 }], setup(b) { b.enemyOverrides = W.act1autochess_h07_02.overrides; } });
  h.step();
  put(h, 'enemy_9017_achunt', [3, 10], { tag: 'boss' });
  h.run(60);
  assert.ok(!h.eventsOf('fx').some((f) => f[1] === 'charge'));
});

test('隐秘核心 铳: another gun alone grants 80% reduction from the very first hit; no stale reduction after it leaves', () => {
  const h = bossArena({ units: [{ chessId: 't_wall', row: 10, col: 7 }] });
  h.step();
  const g = put(h, 'enemy_9017_achunt_2', [3, 10], { tag: 'boss' });
  const other = put(h, 'enemy_9017_achunt_2', [3, 4], { tag: 'boss' });
  const full = 1000 * (1 - g.s.res / 100);
  approx(h.b.dealDamage(null, g, { amount: 1000, type: 'arts' }), full * 0.2);
  // Leaving the field without killing the shared boss pool isolates the companion condition.
  other.alive = false; other.deployed = false;
  approx(h.b.dealDamage(null, g, { amount: 1000, type: 'arts' }), full);
  const spring = put(h, 'enemy_9020_actrpc', [3, 6], { tag: 'part' });
  approx(h.b.dealDamage(null, g, { amount: 1000, type: 'arts' }), full * 0.2);
  spring.alive = false; spring.deployed = false;
  approx(h.b.dealDamage(null, g, { amount: 1000, type: 'arts' }), full);
  checkInvariants(h.b); assert.deepEqual(h.b.errors, []);
});

test('假想敌：铳 (隐秘核心): damage ×0.2 while springs live; 盲信之誓 lines hurt operators on them; 末日布道 dash', () => {
  const h = bossArena({ units: [{ chessId: 't_wall', row: 10, col: 7 }], setup(b) { b.enemyOverrides = W.act1autochess_h08_02.overrides; } });
  h.step();
  const g = put(h, 'enemy_9017_achunt_2', [3, 10], { tag: 'boss' });
  const sp = put(h, 'enemy_9020_actrpc', [3, 4], { tag: 'part' });
  h.run(0.5);
  const before = h.b.sharedBoss.hp;
  const dealt = h.b.dealDamage(null, g, { amount: 1000, type: 'arts' });
  approx(before - h.b.sharedBoss.hp, 1000 * (1 - g.s.res / 100) * tb('enemy_9017_achunt_2', '4.damage_scale'));
  approx(dealt, before - h.b.sharedBoss.hp);
  const w = h.unit('t_wall');
  const t0 = w.stats.taken;
  h.run(2);
  assert.ok(w.stats.taken - t0 >= skb('enemy_9017_achunt_2', '3').bb.value, 'standing on the link');
  const s2 = W.act1autochess_h08_02.overrides.enemy_9017_achunt_2.skills.find((s) => s.prefabKey === '2');
  h.run(s2.initCooldown - h.b.time + 0.2);
  assert.ok(sp.s.flags.invulnerable && sp.mem.ab.dash);
  assert.ok(sp.s.flags.disarm, '追逐模式: 不进行普通攻击');
});

test('“碎铳之簧” 法术护盾 (9018): barrier absorbs arts, physical ×0.1 with a counter; damage passes to 铳', () => {
  const h = bossArena({ units: [{ chessId: 't_gun', row: 12, col: 3 }] });
  h.step();
  put(h, 'enemy_9017_achunt_2', [3, 18], { tag: 'boss' }).profile.noAttack = true;
  const sp = put(h, 'enemy_9018_actrpa', [3, 10], { tag: 'part' });
  sp.profile.noAttack = true;
  const g = h.unit('t_gun');
  assert.ok(sp.s.flags.unblockable);
  h.b.dealDamage(g, sp, { amount: 1000, type: 'arts' });
  assert.equal(sp.hp, sp.s.maxHp, 'absorbed by the barrier');
  const pool0 = h.b.sharedBoss.hp;
  const dealt = h.b.dealDamage(g, sp, { amount: 10000, type: 'phys' });
  approx(dealt, (10000 - sp.s.def) * tb('enemy_9018_actrpa', '1.damage_scale'));
  approx(pool0 - h.b.sharedBoss.hp, dealt * PART_TRANSFER);
  assert.ok(g.stats.taken > 0 && g.elem[EROSION] > 0, 'counter');
});

test('“碎铳之簧” 元素护盾 (9019): phys/arts ×0.1 until its own element burst breaks the shield; every (spCost+1)-th attack adds a bouncing erosion shot', () => {
  const h = bossArena({ units: [{ chessId: 't_wall', row: 10, col: 9 }, { chessId: 't_wall2', row: 10, col: 8 }] });
  h.step();
  const sp = put(h, 'enemy_9019_actrpb', [3, 10], { tag: 'part' });
  const d = h.b.dealDamage(null, sp, { amount: 10000, type: 'true' });
  approx(d, 10000);
  const p = h.b.dealDamage(null, sp, { amount: 10000, type: 'phys' });
  approx(p, (10000 - sp.s.def) * tb('enemy_9019_actrpb', '1.damage_scale'));
  const sk = skb('enemy_9019_actrpb', '1');
  h.runUntil(() => sp.stats.attacks >= sk.spCost, 60);
  assert.ok(!h.eventsOf('fx').some((f) => f[1] === 'beam' && f[4].kind === 'springBullet'), 'not before the skill attack');
  h.runUntil(() => sp.stats.attacks >= sk.spCost + 1, 30);
  assert.ok(h.eventsOf('fx').some((f) => f[1] === 'beam' && f[4].kind === 'springBullet'));
  assert.ok(h.unit('t_wall').elem[EROSION] > 0 && h.unit('t_wall2').elem[EROSION] > 0, 'bounced');
  h.b.dealDamage(null, sp, { type: 'element', element: 'burn', amount: 1000 });
  assert.ok(!sp.s.flags.unblockable, 'shield down');
  approx(h.b.dealDamage(null, sp, { amount: 10000, type: 'phys' }), 10000 - sp.s.def);
});

test('“碎铳之簧” 频次护盾 (9020): negates 5 hits, then comes back 25 s after breaking; every (spCost+1)-th attack adds a ten-hit combo while shielded', () => {
  const h = bossArena({ units: [{ chessId: 't_wall', row: 10, col: 9 }] });
  h.step();
  const sp = put(h, 'enemy_9020_actrpc', [3, 10], { tag: 'part' });
  sp.profile.noAttack = true;
  for (let i = 0; i < tb('enemy_9020_actrpc', '1.block_damage_max_times'); i++) h.b.dealDamage(null, sp, { amount: 5000, type: 'true' });
  assert.equal(sp.hp, sp.s.maxHp);
  assert.ok(!sp.s.flags.unblockable);
  assert.ok(sp.hp - h.b.dealDamage(null, sp, { amount: 5000, type: 'true' }) < sp.s.maxHp);
  h.run(tb('enemy_9020_actrpc', '1.regenerate_duration') + 0.2);
  assert.ok(sp.s.flags.unblockable, 'shield regenerated');
  sp.profile.noAttack = false;
  const w = h.unit('t_wall');
  const sk = skb('enemy_9020_actrpc', '1');
  const n = sk.spCost + 1;
  h.runUntil(() => sp.stats.attacks >= n, 60);
  h.run(0.5);
  const combos = h.eventsOf('fx').filter((f) => f[1] === 'beam' && f[4].kind === 'springCombo').length;
  assert.equal(combos, 1);
  approx(w.stats.taken, n * sp.s.atk + 10 * sp.s.atk * sk.bb.atk_scale);
});

test('“碎铳之簧”: damage taken costs 假想敌：铳 as much (等量, 无来源) and, split, the other springs (never passed on twice)', () => {
  // PRTS 碎铳之簧 "受到伤害时令全场范围内仇恨值最高的1名假想敌：铳受到等量的无来源生命流失" (DESIGN §20.10; v2.5: half)
  assert.equal(PART_TRANSFER, 1);
  const h = bossArena({ units: [{ chessId: 't_gun', row: 12, col: 3 }], kits: { t_gun: NOATK } });
  h.step();
  const g = put(h, 'enemy_9017_achunt_2', [3, 18], { tag: 'boss' });
  g.profile.noAttack = true;
  const [a, b, c] = ['enemy_9018_actrpa', 'enemy_9019_actrpb', 'enemy_9020_actrpc'].map((k, i) => put(h, k, [1 + i * 2, 4], { tag: 'part' }));
  for (const x of [a, b, c]) x.profile.noAttack = true;
  h.step();
  assert.deepEqual([a.findBuff('boss:springFx:arts'), b.findBuff('boss:springFx:element'), c.findBuff('boss:springFx:hits')].map(Boolean),
    [true, true, true], 'the official shield loops\' markers');
  const seen = [];
  h.b.on('damaged', (x) => { if (x.target === g) seen.push(x); }, { priority: -1e9 });
  const pool0 = h.b.sharedBoss.hp, b0 = b.hp, c0 = c.hp;
  const dealt = h.b.dealDamage(h.unit('t_gun'), a, { amount: 1e5, type: 'true' });
  assert.ok(dealt > 0);
  assert.ok(h.eventsOf('fx').some((f) => f[1] === 'official' && f[4]?.officialKey === 'enemy_actrpa_shield_hit'), 'the barrier hit spark');
  approx(pool0 - h.b.sharedBoss.hp, dealt);
  approx(b0 - b.hp, dealt / 2);
  approx(c0 - c.hp, dealt / 2);
  assert.ok(seen.length === 1 && seen[0].source === null && seen[0].credit === h.unit('t_gun'), '无来源, credited to the attacker');
  assert.ok(h.result().perPlayer.p1.bossDamage >= dealt - 1e-6, 'the per-player pool tally');
});

test('假想敌：管: normal attack = 3×100 % arts around the targeted 余音 (1.8, no apoptosis); 裂管之奏 at 40 s; summons every 40 s', () => {
  const h = bossArena({ units: [{ chessId: 't_wall', row: 10, col: 9 }, { chessId: 't_wall2', row: 7, col: 8 }], setup: setTpl('act1autochess_h07_03') });
  h.step();
  const e = put(h, 'enemy_9021_acduml', [3, 10], { tag: 'boss' });
  const echo = put(h, 'enemy_9023_acdums', [3, 8], {
    tag: 'part',
    route: { motion: 'WALK', start: [3, 8], end: [3, 8], steps: [{ t: 'wait', s: 99999 }] },
  });
  assert.equal(echo.mem.ab.form, 'dark');
  assert.equal(e.s.interval, E.enemy_9021_acduml.stats.bat * 100 / 20);
  h.run(e.s.interval + 0.2);
  assert.ok(h.eventsOf('fx').some((f) => f[1] === 'beam' && f[4].kind === 'acdumlStrike'));
  const taken = h.unit('t_wall').stats.taken;
  assert.ok(taken > 0, 'three hits around the echo');
  assert.equal(h.unit('t_wall').elem.apoptosis, 0, 'the normal attack carries no apoptosis');
  assert.equal(h.unit('t_wall2').stats.taken, 0, 'outside the 1.8 radius');
  h.run(skb('enemy_9021_acduml', '1').initCooldown - h.b.time + 1.2);
  const strikes = h.eventsOf('fx').filter((f) => f[1] === 'explode' && f[4].kind === 'pipeStrike').length;
  assert.ok(strikes >= 3 && strikes % 3 === 0, `three strikes per dark echo (${strikes})`);
  assert.ok(h.unit('t_wall').elem.apoptosis > 0, '裂管之奏 apoptosis');
  assert.ok(alive(h, 'enemy_9023_acdums').length >= 2, 'summoned');
});

test('假想敌：管 gains 10 % physical/arts dodge below half HP (PRTS 天赋)', () => {
  const h = bossArena({ units: [{ chessId: 't_wall', row: 10, col: 9 }] });
  h.step();
  const e = put(h, 'enemy_9021_acduml', [3, 10], { tag: 'boss' });
  h.run(0.6);
  assert.equal(e.buffs.filter((b) => b.key === 'reg:pipeDodge').length, 0);
  h.b.sharedBoss.hp = h.b.sharedBoss.maxHp * 0.4;
  h.run(0.6);
  assert.equal(e.buffs.filter((b) => b.key === 'reg:pipeDodge').length, 1);
});

test('假想敌：管 (隐秘核心) + 假想敌：弦: 弦 is invulnerable, 断弦之奏 flips gold 余音 dark; 弦 leaves when 管 falls', () => {
  const h = bossArena({ units: [{ chessId: 't_wall', row: 10, col: 6 }], setup: setTpl('act1autochess_h08_03') });
  h.step();
  const pipe = put(h, 'enemy_9021_acduml_2', [3, 10], { tag: 'boss' });
  const str = put(h, 'enemy_9022_acdumm', [3, 11], { tag: 'part' });
  assert.ok(str.s.flags.invulnerable);
  const echo = put(h, 'enemy_9023_acdums', [3, 6], { tag: 'part' });
  bossesMod.setEchoForm(h.b, echo, 'gold');
  h.run(skb('enemy_9022_acdumm', '1').initCooldown + 0.1);
  assert.equal(echo.mem.ab.form, 'dark');
  assert.ok(h.unit('t_wall').stats.taken > 0);
  h.b.kill(pipe, null);
  assert.ok(!str.alive);
});

test('“余音”: 10-hit unit held only by block ≥2; pulses when hit; forms swap after 10 strikes; 合奏 charged by hits, all echoes, bars reset', () => {
  const h = bossArena({ units: [{ chessId: 't_wall', row: 4, col: 7 }, { chessId: 't_blade', row: 11, col: 6 }], kits: { t_blade: NOATK } });
  h.step();
  const e = put(h, 'enemy_9023_acdums', [3, 6], { tag: 'part' });
  assert.equal(e.s.maxHp, E.enemy_9023_acdums.stats.maxHp);
  assert.equal(e.blockWeight, 2);
  assert.equal(e.mem.ab.form, 'dark');
  approx(e.s.atk, E.enemy_9023_acdums.stats.atk * (1 + tb('enemy_9023_acdums', '2.atk')));
  assert.ok(!h.eventsOf('fx').some((f) => f[1] === 'official' && f[4]?.officialKey === 'enemy_acdums_switch'), 'no switch effect at birth');
  const formBuff = e.buffs.find((b) => b.key === 'boss:echoForm');
  assert.ok(formBuff && Math.abs(formBuff.mods.moveMul - (1 + tb('enemy_9023_acdums', '2.move_speed'))) < 1e-9, '暗色的喟叹 移速 +20 %');
  h.b.dealDamage(h.unit('t_wall'), e, { amount: 1e6, type: 'phys' });
  assert.equal(e.hp, e.s.maxHp - 1, 'one hit = 1');
  assert.ok(h.unit('t_wall').stats.taken > 0, 'pulse when hit');
  for (let i = 1; i < tb('enemy_9023_acdums', '2.hit_times_to_switch'); i++) bossesMod.echoHit(h.b, e);
  assert.equal(e.mem.ab.form, 'gold');
  assert.equal(e.s.aspd, 100 + tb('enemy_9023_acdums', '1.attack_speed'));
  assert.ok(h.eventsOf('fx').some((f) => f[1] === 'official' && f[4]?.officialKey === 'enemy_acdums_switch'), 'the switch effect');
  const e2 = put(h, 'enemy_9023_acdums', [3, 7], { tag: 'part' });
  const t0 = h.unit('t_wall').stats.taken;
  e2.mem.ab.sp = 11;                                   // one more hit fills its bar: every 余音 performs 合奏
  bossesMod.echoHit(h.b, e2);
  assert.ok(h.eventsOf('fx').some((f) => f[1] === 'explode' && /ensemble/.test(f[4].kind)));
  assert.ok(h.unit('t_wall').stats.taken > t0 && e2.alive);
  assert.equal(e2.mem.ab.sp, 0, 'bars reset');
  assert.equal(e.mem.ab.sp, 0, 'every echo resets');
  for (let i = 0; i < E.enemy_9023_acdums.stats.maxHp - 1; i++) h.b.dealDamage(h.unit('t_blade'), e, { amount: 1, type: 'phys' });
  assert.ok(!e.alive, 'the 10th hit knocks it out');
});

test('“余音” never pulses back in answer to a counter / a reflection (SIM.md §5: this `taken` deals damage, so it must not ping-pong — 0.2.0 coop4-FUNNY-6)', () => {
  // A synthetic ON_TAKE_DAMAGE counter of 泡泡 S2's shape (any enemy damage instance ⇒ tag ['counter'] damage back). Beside
  // the echo the pulse hits the counter, which counters, which — before the guard — pulsed again … hookDepth 32. The pulse
  // still fires for a normal ally hit (the counter's own hit), it just never fires for the counter / reflection itself.
  const h = bossArena({ units: [{ chessId: 't_wall', row: 10, col: 6 }] });
  h.step();
  const echo = put(h, 'enemy_9023_acdums', [3, 6], { tag: 'part' });
  const wall = h.unit('t_wall');
  h.b.on('damaged', (ctx) => {
    if (ctx.target !== wall) return;
    const tags = ctx.dmg && Array.isArray(ctx.dmg.tags) ? ctx.dmg.tags : [];
    if (!ctx.source || ctx.source.side !== 'enemy' || tags.includes('counter') || tags.includes('reflect')) return;
    h.b.dealDamage(wall, ctx.source, { amount: 5, type: 'phys', canDodge: false, tags: ['counter'] });
  }, { owner: wall });
  h.b.dealDamage(wall, echo, { amount: 1, type: 'phys' });        // a hit on the echo ⇒ its pulse
  h.run(0.2);
  assert.ok(wall.stats.taken > 0, 'the pulse reached the counter');
  assert.ok(echo.hp < echo.s.maxHp, 'the counter struck the echo');
  assert.equal(h.b.errors.length, 0, JSON.stringify(h.b.errors[0]));
  checkInvariants(h.b);
});

test('盐风主教昆图斯: 2 highest-DEF targets + neural; 崩坍 / 大潮 / 断裂生殖; growth by lost HP; 物种爆发 LP loss', () => {
  const tpl = W.act1autochess_h07_04;
  const ov = JSON.parse(JSON.stringify(tpl.overrides));
  ov.enemy_1521_dslily.skills.find((s) => s.prefabKey === 'Doom').initCooldown = 1;
  const h = bossArena({ units: [{ chessId: 't_wall', row: 10, col: 9 }, { chessId: 't_wall2', row: 11, col: 9 }, { chessId: 't_wall3', row: 12, col: 4 }],
    chess: { t_wall: WALL('t_wall', { def: 300 }), t_wall2: WALL('t_wall2', { def: 200 }) }, hooks: ['statusApplied', 'lpLoss'],
    setup(b) { b.opts.templateId = 'act1autochess_h07_04'; b.enemyOverrides = ov; } });
  h.step();
  const e = put(h, 'enemy_1521_dslily', [3, 10], { tag: 'boss' });
  h.runUntil(() => e.stats.attacks >= 1, 20);
  h.run(0.5);
  assert.ok(h.unit('t_wall').stats.taken > 0 && h.unit('t_wall2').stats.taken > 0);
  assert.equal(h.unit('t_wall3').stats.taken, 0);
  assert.ok(h.unit('t_wall').elem.neural > 0);
  h.run(skb('enemy_1521_dslily', 'Rockfall').initCooldown - h.b.time + ROCK);
  assert.ok(h.eventsOf('fx').some((f) => f[1] === 'rockfall'));
  h.run(skb('enemy_1521_dslily', 'Tidewater').initCooldown - h.b.time + 0.2);
  assert.ok(h.eventsOf('fx').some((f) => f[1] === 'tide') && h.unit('t_wall3').stats.taken > 0, 'global tide');
  h.run(skb('enemy_1521_dslily', 'SummonTentac').initCooldown - h.b.time + 0.2);
  assert.ok(h.eventsOf('fx').some((f) => f[1] === 'tentacle'));
  const atk0 = e.s.atk;
  h.b.sharedBoss.hp = h.b.sharedBoss.maxHp * 0.6;
  h.run(0.5);
  approx(e.s.atk, atk0 * (1 + tb('enemy_1521_dslily', 'atkup1.atk')));
  h.b.sharedBoss.hp = h.b.sharedBoss.maxHp * 0.3;
  h.run(0.5);
  approx(e.s.atk, atk0 * (1 + tb('enemy_1521_dslily', 'atkup2.atk')));
  h.run(6);
  assert.equal(h.hooksOf('lpLoss')[0].amount, 100);
  assert.equal(h.result().lpLoss ?? h.b.result().lpLoss ?? 100, 100);
});
const ROCK = 1.3;

test('卢西恩: evades 40 % while unblocked, ignores 40 % DEF, neural on hit; blinks past its blocker leaving a 不祥幻影', () => {
  const h = bossArena({ units: [{ chessId: 't_wall', row: 9, col: 6 }], chess: { t_wall: WALL('t_wall', { def: 500 }) }, captureNoisy: true, hooks: ['damaged'] });
  h.step();
  const e = put(h, 'enemy_2016_csphtm', [2, 8], { tag: 'boss', move: true, route: { motion: 'WALK', start: [2, 8], end: [2, 2], checkpoints: [] } });
  h.step(2);
  assert.equal(e.s.dodgePhys, tb('enemy_2016_csphtm', 'evade.prob'));
  h.runUntil(() => e.blockedBy, 20);
  h.step(2);
  assert.equal(e.s.dodgePhys, 0);
  h.runUntil(() => e.stats.attacks >= 1, 10);
  const hit = h.hooksOf('damaged').find((c) => c.source === e && c.dmg.isAttack);
  approx(hit.amount, e.s.atk - 500 * (1 - tb('enemy_2016_csphtm', 'penetrate.def_penetrate')));
  assert.ok(h.unit('t_wall').elem.neural > 0);
  h.run(skb('enemy_2016_csphtm', 'blink').initCooldown + 0.5);
  assert.equal(alive(h, 'enemy_2017_csphts').length, 1);
  assert.ok(e.x < 6 - 0.5, `blinked past (x ${e.x})`);
  assert.ok(h.eventsOf('fx').some((f) => f[1] === 'explode' && f[4].kind === 'crimsonAoe'));
});

test('不祥幻影: same evade / DEF penetration / AoE skill (radius 2) as 卢西恩, no blink', () => {
  const h = arena({ units: [{ chessId: 't_wall', row: 10, col: 6 }, { chessId: 't_wall2', row: 11, col: 6 }] });
  h.step();
  const e = put(h, 'enemy_2017_csphts', [10, 7]);
  h.step(2);
  assert.equal(e.s.dodgePhys, tb('enemy_2017_csphts', 'evade.prob'));
  approx(e.s.defIgnorePct, tb('enemy_2017_csphts', 'penetrate.def_penetrate'));
  h.run(skb('enemy_2017_csphts', 'aoe').initCooldown + 0.1);
  assert.ok(h.unit('t_wall').stats.taken > 0 && h.unit('t_wall2').stats.taken > 0);
  assert.ok(h.unit('t_wall2').elem.neural > 0);
});

test('阿利斯泰尔: 王权号令 strikes a plus shape (ATK×2) and drops equipment; 莫非王土 animates it; ≤50 %: DEF/RES up; 斥退 LP loss', () => {
  const tpl = W.act1autochess_h07_06;
  const ov = JSON.parse(JSON.stringify(tpl.overrides));
  ov.enemy_9032_aclionk.skills.find((s) => s.prefabKey === 'Suicide').initCooldown = 30;
  const h = bossArena({ units: [{ chessId: 't_wall', row: 10, col: 9 }, { chessId: 't_wall2', row: 11, col: 9 }], hooks: ['lpLoss'], setup(b) { b.enemyOverrides = ov; } });
  h.step();
  const e = put(h, 'enemy_9032_aclionk', [3, 11], { tag: 'boss' });
  e.profile.noAttack = true;
  const cost = ov.enemy_9032_aclionk.skills.find((s) => s.prefabKey === 'equip').spCost;
  h.run(cost + 0.1);
  assert.ok(h.eventsOf('fx').some((f) => f[1] === 'telegraph' && f[4].kind === 'royalDecree'));
  approx(h.unit('t_wall').stats.taken + h.unit('t_wall2').stats.taken, 2 * e.s.atk * 2);
  const eq = h.b.units.filter((u) => /enemy_100(28|29|30)/.test(u.defId));
  assert.equal(eq.length, 1);
  assert.ok(eq[0].s.flags.invulnerable && eq[0].s.flags.untargetable);
  h.run(2.2);
  assert.ok(!eq[0].alive, 'animated & consumed');
  h.b.sharedBoss.hp = h.b.sharedBoss.maxHp * 0.4;
  h.step(2);
  assert.equal(e.s.def, Math.round(E.enemy_9032_aclionk.stats.def * (1 + tb('enemy_9032_aclionk', 'advance.def'))));
  h.run(30 - h.b.time + 0.2);
  assert.equal(h.hooksOf('lpLoss')[0].amount, 100);
});

for (const key of ['enemy_10028_vtswd', 'enemy_10029_vtshld', 'enemy_10030_vtwand']) {
  test(`${nm(key)}: dropped equipment is inert (invulnerable, untargetable, never moves) until animated`, () => {
    const h = bossArena({ units: [{ chessId: 't_gun', row: 12, col: 3 }] });
    h.step();
    const q = put(h, key, [3, 6], { tag: 'part', move: true, route: { motion: 'FLY', start: [3, 6], end: [3, 6], steps: [{ t: 'wait', s: 999 }] } });
    h.run(3);
    assert.ok(q.alive && q.s.flags.invulnerable && q.s.flags.untargetable);
    assert.equal(q.stats.taken, 0);
  });
}

test('阿利斯泰尔 防护背心: an animated vest gives a barrier and −80 % damage from its side', () => {
  const h = bossArena({ units: [{ chessId: 't_gun', row: 10, col: 4 }, { chessId: 't_mage', row: 10, col: 16 }], kits: { t_gun: NOATK, t_mage: NOATK } });
  h.step();
  const e = put(h, 'enemy_9032_aclionk', [3, 10], { tag: 'boss' });
  e.profile.noAttack = true;
  const vest = put(h, 'enemy_10029_vtshld', [3, 8], { tag: 'part' });
  h.run(2.2);
  assert.ok(!vest.alive, 'animated & consumed');
  const v = e.findBuff('boss:vest');
  const st = skb('enemy_9032_aclionk', 'store').bb;
  assert.equal(v.shield, st.dynamic);
  h.b.dealDamage(h.unit('t_gun'), e, { amount: 1000, type: 'true' });      // from the vest side (left)
  approx(v.shield, st.dynamic - 1000 * (1 - st.damage_resistance));
  h.b.dealDamage(h.unit('t_mage'), e, { amount: 1000, type: 'true' });     // from the other side
  approx(v.shield, st.dynamic - 1000 * (1 - st.damage_resistance) - 1000);
});

test('阿利斯泰尔 未装配刀片 / 冲击式施术单元: sword strike (ATK×2) / next attack becomes arts and disarms', () => {
  const h = bossArena({ units: [{ chessId: 't_wall', row: 10, col: 9 }], hooks: ['statusApplied'] });
  h.step();
  const e = put(h, 'enemy_9032_aclionk', [3, 10], { tag: 'boss' });
  e.profile.noAttack = true;
  put(h, 'enemy_10028_vtswd', [3, 8], { tag: 'part' });
  h.run(2.2);
  approx(h.unit('t_wall').stats.taken, e.s.atk * skb('enemy_9032_aclionk', 'store').bb.atk_scale);
  const w2 = put(h, 'enemy_10030_vtwand', [4, 8], { tag: 'part' });
  e.profile.noAttack = false;
  h.runUntil(() => !w2.alive, 30);
  h.runUntil(() => statuses(h, h.unit('t_wall').id, 'disarm').length > 0, 30);
  assert.ok(h.eventsOf('dmg').some((d) => d[1] === h.unit('t_wall').id && d[3] === 'arts'));
});

test('“萨米的意志”: 冰凌 hits a whole column; 自然涌动 stun + arts/s; <50 %: damage ×(1−0.6) and 2 columns; Doom LP loss', () => {
  const ov = { enemy_9033_acdeer: { skills: E.enemy_9033_acdeer.skills.map((s) => (s.prefabKey === 'Doom' ? { ...s, initCooldown: 50 } : s)) } };
  const h = bossArena({ units: [{ chessId: 't_wall', row: 9, col: 6 }, { chessId: 't_wall2', row: 12, col: 6 }, { chessId: 't_wall3', row: 10, col: 8 }], hooks: ['statusApplied', 'lpLoss'], setup(b) { b.enemyOverrides = ov; } });
  h.step();
  const e = put(h, 'enemy_9033_acdeer', [3, 10], { tag: 'boss' });
  h.run(e.s.interval + 0.1);
  const col = [h.unit('t_wall'), h.unit('t_wall2'), h.unit('t_wall3')].filter((u) => u.stats.taken > 0);
  assert.ok(col.length >= 1 && col.every((u) => u.tileC === col[0].tileC));
  if (col[0].tileC === 6) assert.equal(col.length, 2, 'both units of column 6');
  h.run(skb('enemy_9033_acdeer', 'Lasso').initCooldown - h.b.time + 0.1);
  const st = h.hooksOf('statusApplied').filter((c) => c.status === 'stun');
  assert.equal(st.length, 1);
  approx(st[0].duration, skb('enemy_9033_acdeer', 'Lasso').bb.projectile_life_time);
  h.b.sharedBoss.hp = h.b.sharedBoss.maxHp * 0.4;
  h.run(0.5);
  approx(e.s.physTakenMul, 1 - tb('enemy_9033_acdeer', 'Madness.damage_resistance'));
  approx(e.s.artsTakenMul, 1 - tb('enemy_9033_acdeer', 'Madness.damage_resistance'));
  h.run(50 - h.b.time + 0.2);
  assert.equal(h.hooksOf('lpLoss')[0].amount, Math.abs(skb('enemy_9033_acdeer', 'Doom').bb.value));
});

test('“萨米的意志” on a two-player field: 冰凌 columns alternate between the players (both deploy at t = 0)', () => {
  const players = ['p1', 'p2'].map((pid, i) => ({ playerId: pid, seat: i, side: i ? 'R' : 'L', colOffset: 0, units: [{ chessId: 't_wall', row: 10, col: 5 }], bonds: {}, playerEffects: [] }));
  const h = arena({ kind: 'boss', sharedBoss: pool(1e6), players });
  h.step();
  const e = put(h, 'enemy_9033_acdeer', [3, 10], { tag: 'boss' });
  h.run(e.s.interval * 3 + 0.2);
  const cols = h.eventsOf('fx').filter((f) => f[1] === 'column').map((f) => f[4].c);
  assert.equal(cols.length, 4);
  assert.deepEqual(new Set(cols), new Set([5, 15]));
  for (let i = 1; i < cols.length; i++) assert.notEqual(cols[i], cols[i - 1], 'alternates');
  const [a, b] = h.allies();
  assert.ok(a.stats.taken > 0 && b.stats.taken > 0);
});

test('boss template: patrol leaders loop instead of leaking, and the mirrored copy spawns for two players', () => {
  const tpl = W.act2autochess_h07_05;
  const players = ['p1', 'p2'].map((pid, i) => ({ playerId: pid, seat: i, side: i ? 'R' : 'L', colOffset: 0, units: [], bonds: {}, playerEffects: [] }));
  const h = arena({ kind: 'boss', sharedBoss: pool(1e6), players, waveTemplate: tpl, routes: undefined, setup(b) { b.enemyOverrides = tpl.overrides; } });
  h.run(1);
  assert.equal(h.enemies().filter((e) => e.defId === 'enemy_2016_csphtm').length, 2, 'mirrored 卢西恩');
  h.run(240);
  assert.equal(h.enemies().filter((e) => e.defId === 'enemy_2016_csphtm').length, 2, 'still patrolling');
  assert.ok(!h.result().perPlayer.p1.leaked.some((l) => l.enemyKey === 'enemy_2016_csphtm'));
  checkInvariants(h.b);
});

test('determinism: the same boss round with the same seed produces the same outcome', () => {
  const run = () => {
    const h = arena({ kind: 'hidden', sharedBoss: pool(5e5), waveTemplate: W.act1autochess_h08_02, routes: undefined,
      units: [{ chessId: 't_gun', row: 10, col: 5 }, { chessId: 't_wall', row: 9, col: 7 }, { chessId: 't_mage', row: 11, col: 4 }], setup(b) { b.enemyOverrides = W.act1autochess_h08_02.overrides; } });
    h.run(90);
    checkInvariants(h.b);
    return [Math.round(h.b.sharedBoss.hp), h.b.enemies.filter((e) => e.alive).length, h.unit('t_gun').stats.taken, h.b.errorCount];
  };
  const a = run(), b = run();
  assert.deepEqual(a, b);
  assert.equal(a[3], 0);
});

/* eslint-disable no-unused-vars */
// Content tests: summons / tokens (server/sim/content/tokens.js) and stage devices & terrain (content/devices.js).
// Every token of data/tokens.json and every device/terrain kind runs in a real battle through the harness.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeBattle, chessRec, enemyRec, checkInvariants } from '../../helpers/battleHarness.js';
import { hasGeneratedData, getDefaultSource } from '../../../server/sim/simdata.js';
import { genericKit } from '../../../server/sim/content/generic.js';
import { spawnYanyou, spawnMapChar, TOKEN_IDS, wolfShadows, wolfShadowInterval, wolfTacticalPoint, findSummonTile, summonToken } from '../../../server/sim/content/tokens.js';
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
// tokens

test('医疗探机: heals an injured ally next to it, untargetable, self-destructs after the withdraw time (10 s)', REAL, () => {
  const h = makeBattle({ defs: { chess: { test_owner: summoner(), test_guard: guard() } }, units: [{ chessId: 'test_owner', row: 10, col: 3, potential: 6 }, { chessId: 'test_guard', row: 10, col: 5, potential: 6 }], autoFinish: false, timeLimit: 60, hooks: ['death'] });
  h.step();
  const g = h.unit('test_guard');
  g.hp = 100;
  const d = spawnOn(h, h.unit('test_owner'), TOKEN_IDS.healDrone, 10, 4);
  assert.equal(d.s.flags.untargetable, true);
  assert.equal(d.profile.dmgType, 'heal');
  h.run(2);
  assert.ok(g.hp > 100 + d.s.atk, `healed ${g.hp}`);
  const t0 = d.deployedAt;
  h.runUntil(() => !d.alive, 12);
  assert.equal(d.alive, false);
  approx(d.deathAt - t0, 10, 0.01, 'lifetime');
  assert.equal(h.hooksOf('death').find((x) => x.unit === d).reason, 'expired');
  checkInvariants(h.b);
});

test('诅咒娃娃: enemies in its range get ATK/DEF −25 % (normal) / −30 % (精锐 owner) for 15 s', REAL, () => {
  for (const [ownerId, pct] of [['chess_char_3_15_a', 0.25], ['chess_char_3_15_b', 0.3]]) {
    const h = makeBattle({ defs: { enemies: { enemy_dummy: dummy({ atk: 1000, def: 400 }) } }, kits: { chess_char_3_15_a: bare }, units: [{ chessId: ownerId, row: 12, col: 3, potential: 6 }], enemies: [{ key: 'enemy_dummy', pos: [10, 7] }], autoFinish: false, timeLimit: 60 });
    h.step();
    const doll = spawnOn(h, h.unit(ownerId), TOKEN_IDS.curseDoll, 10, 6);
    const e = h.enemy('enemy_dummy');
    h.run(0.5);
    approx(e.s.atk, 1000 * (1 - pct), 1e-9, 'ATK');
    approx(e.s.def, 400 * (1 - pct), 1e-9, 'DEF');
    assert.equal(doll.s.flags.untargetable, true);
    assert.ok(doll.profile.noAttack);
    h.runUntil(() => !doll.alive, 16);
    approx(doll.deathAt - doll.deployedAt, 15, 0.01, 'lifetime');
    h.run(0.5);
    assert.equal(e.s.atk, 1000, 'aura gone');
    checkInvariants(h.b);
  }
});

test('沙之碑: appears with owner ATK × atk_scale arts + stun on the 3×3 around it, blocks 3, lives the talent duration', REAL, () => {
  const h = makeBattle({ defs: { chess: { test_owner: summoner() }, enemies: { enemy_dummy: dummy() } }, units: [{ chessId: 'test_owner', row: 12, col: 3, potential: 6 }], enemies: [{ key: 'enemy_dummy', pos: [10, 7] }, { key: 'enemy_dummy', pos: [12, 9] }], autoFinish: false, timeLimit: 60 });
  h.step();
  const [near, far] = h.enemies();
  const ob = h.b.spawnToken(h.unit('test_owner'), TOKEN_IDS.obelisk, 10, 6);
  const bb = tokDef(TOKEN_IDS.obelisk, 'test_owner').skill.bb;
  approx(1e7 - near.hp, 1000 * bb.atk_scale, 1e-9, 'burst');
  assert.equal(far.hp, 1e7, 'outside the 3×3');
  assert.ok(near.s.flags.stun);
  approx(near.findBuff('stun').timeLeft, bb.stun, 1e-9);
  assert.equal(ob.s.blockCnt, 3);
  h.runUntil(() => !ob.alive, 25);
  approx(ob.deathAt - ob.deployedAt, 20, 0.01);
  assert.ok(h.eventsOf('fx').some((e) => e[1] === 'summonBurst'));
  checkInvariants(h.b);
});

test('迷迭香的战术装备: stuns around on appear; enemies it blocks lose talent DEF (−160); 25 s', REAL, () => {
  const h = makeBattle({ defs: { chess: { test_owner: summoner() }, enemies: { enemy_walker: walker({ def: 300 }) } }, units: [{ chessId: 'test_owner', row: 12, col: 3, potential: 6 }], enemies: [{ key: 'enemy_walker', route: 0 }], autoFinish: false, timeLimit: 60 });
  h.step();
  const gear = spawnOn(h, h.unit('test_owner'), TOKEN_IDS.rosmonGear, 9, 6);
  const e = h.enemy('enemy_walker');
  assert.ok(h.runUntil(() => e.blockedBy === gear, 20), 'blocked by the gear');
  h.step(2);
  assert.equal(e.s.def, 140);
  // appear stun on a second one spawned next to the blocked enemy
  const g2 = h.b.spawnToken(h.unit('test_owner'), TOKEN_IDS.rosmonGear, 10, 7);
  assert.ok(g2 && e.s.flags.stun, 'stunned on appear');
  approx(e.findBuff('stun').timeLeft, tokDef(TOKEN_IDS.rosmonGear, 'test_owner').skill.bb.stun, 1e-9);
  h.runUntil(() => !gear.alive, 30);
  approx(gear.deathAt - gear.deployedAt, 25, 0.01);
  checkInvariants(h.b);
});

test('“小自在”: arts melee blocker, 25 s lifetime, kills emit summonKill for its owner', REAL, () => {
  const h = makeBattle({ defs: { enemies: { enemy_dummy: dummy({ hp: 300 }) } }, kits: { chess_char_5_12_a: bare }, units: [{ chessId: 'chess_char_5_12_a', row: 12, col: 3, potential: 6 }], enemies: [{ key: 'enemy_dummy', pos: [10, 7] }], autoFinish: false, timeLimit: 60, hooks: ['summonKill'] });
  h.step();
  const xi = h.unit('chess_char_5_12_a');
  const d = spawnOn(h, xi, TOKEN_IDS.duskDragon, 10, 6);
  assert.equal(d.profile.dmgType, 'arts');
  assert.equal(d.s.blockCnt, 2);
  h.runUntil(() => h.enemies().length === 0, 10);
  const k = h.hooksOf('summonKill')[0];
  assert.ok(k && k.token === d && k.owner === xi, 'summonKill');
  h.runUntil(() => !d.alive, 30);
  approx(d.deathAt - d.deployedAt, 25, 0.01);
  checkInvariants(h.b);
});

test('斯卡蒂的海嗣: its owner\'s trait (生命回复速度) on the allies in its range; during the owner skill: true dmg/s + 鼓舞; expires, then redeploys after respawnTime', REAL, () => {
  const bb = tokDef(TOKEN_IDS.seaborn, 'chess_char_6_04_a').skill.bb;
  const ratio = tokDef(TOKEN_IDS.seaborn, 'chess_char_6_04_a').traitBb['attack@atk_to_hp_recovery_ratio'];
  // heal mode (owner skill idle)
  {
    const h = makeBattle({ defs: { chess: { test_guard: guard() } }, kits: { chess_char_6_04_a: genericNoSkill }, units: [{ chessId: 'chess_char_6_04_a', row: 12, col: 3, potential: 6 }, { chessId: 'test_guard', row: 10, col: 8, potential: 6 }], autoFinish: false, timeLimit: 90 });
    h.step();
    const sk = h.unit('chess_char_6_04_a');
    const g = h.unit('test_guard');
    g.hp = 1000;
    const sea = spawnOn(h, sk, TOKEN_IDS.seaborn, 10, 7);
    assert.equal(sea.s.flags.untargetable, true);
    h.run(1.05);
    // an hpRegen buff keyed by the owner (one trait effect per ally — professions.js bardRegen), refreshed every second
    const v = sk.s.atk * ratio;
    approx(g.findBuff(`trait:bard:${sk.id}`)?.mods.hpRegen ?? 0, v, 1e-6, 'the owner\'s trait');
    const hp0 = g.hp, t1 = h.b.time;
    h.run(2);
    assert.ok(Math.abs(g.hp - hp0 - v * (h.b.time - t1)) <= 1.5, `regenerated ${g.hp - hp0}`);
    const life = tokDef(TOKEN_IDS.seaborn, 'chess_char_6_04_a').talents[0].bb.duration;
    h.runUntil(() => !sea.alive, life + 2);
    approx(sea.deathAt - sea.deployedAt, life, 0.01, 'lifetime');
    const died = h.b.time;
    assert.ok(h.runUntil(() => sea.alive, 60), 'redeployed');
    approx(h.b.time - died, sea.base.respawnTime, 0.3, 'respawn time');
    checkInvariants(h.b);
  }
  // owner skill running: damage + inspire
  {
    const kit = () => ({ generic: true, talents: [], skill: { kind: 'duration', duration: 20, trigger: 'SP_FULL', spCost: 1, initSp: 1 } });
    const h = makeBattle({ defs: { chess: { test_guard: guard() }, enemies: { enemy_dummy: dummy() } }, kits: { chess_char_6_04_a: kit }, units: [{ chessId: 'chess_char_6_04_a', row: 12, col: 3, potential: 6 }, { chessId: 'test_guard', row: 10, col: 8, potential: 6 }], enemies: [{ key: 'enemy_dummy', pos: [9, 7] }], autoFinish: false, timeLimit: 60 });
    h.step(2);
    const sk = h.unit('chess_char_6_04_a');
    assert.ok(sk.skill.active);
    const sea = spawnOn(h, sk, TOKEN_IDS.seaborn, 10, 7);
    const e = h.enemy('enemy_dummy');
    h.run(2.05);
    approx(1e7 - e.hp, 2 * sk.s.atk * bb.atk_scale, 1e-9, 'true damage per second');
    const g = h.unit('test_guard');
    approx(g.s.atk, sk.s.atk * bb.atk, 1e-9, '鼓舞');
    assert.equal(sk.findBuff(`inspire:${sk.id}`), null, 'the owner is not inspired');
    checkInvariants(h.b);
  }
});

test('“耀阳”: true burst = owner ATK × atk_scale + stun on the plus grid; +1 hit after a 卡西米尔 deploy; ends with the owner skill', REAL, () => {
  const bb = tokDef(TOKEN_IDS.radiantSword, 'chess_char_6_17_a').skill.bb;
  const run = (withOther) => {
    const units = [{ chessId: 'chess_char_6_17_a', row: 11, col: 3, potential: 6 }];
    if (withOther) units.push({ chessId: 'test_guard', row: 9, col: 3 }); // deploys after 临光 (lower row)
    const h = makeBattle({ defs: { chess: { test_guard: guard() }, enemies: { enemy_dummy: dummy() } }, kits: { chess_char_6_17_a: bare }, units, enemies: [{ key: 'enemy_dummy', pos: [10, 7] }], autoFinish: false, timeLimit: 60 });
    h.step();
    const nearl = h.unit('chess_char_6_17_a');
    const sw = h.b.spawnToken(nearl, TOKEN_IDS.radiantSword, 10, 6);
    const e = h.enemy('enemy_dummy');
    assert.ok(e.s.flags.stun);
    approx(e.findBuff('stun').timeLeft, bb.stun, 1e-9);
    return { dmg: 1e7 - e.hp, atk: nearl.s.atk, h, sw };
  };
  const one = run(true);
  approx(one.dmg, one.atk * bb.atk_scale, 1e-9, '1 hit');
  const two = run(false);
  approx(two.dmg, 2 * two.atk * bb.atk_scale, 1e-9, '2 hits (上一名部署干员 = 临光, 卡西米尔)');
  assert.equal(two.sw.s.blockCnt, 2);
  // bound to the owner's running skill
  const kit = () => ({ talents: [], skill: { kind: 'duration', duration: 3, trigger: 'SP_FULL', spCost: 1, initSp: 1,
    onStart({ battle, unit }) { battle.spawnToken(unit, TOKEN_IDS.radiantSword, 10, 4); } } });
  const h = makeBattle({ kits: { chess_char_6_17_a: kit }, units: [{ chessId: 'chess_char_6_17_a', row: 10, col: 3, potential: 6 }], autoFinish: false, timeLimit: 60 });
  h.step(2);
  const sw = h.b.allyUnits.find((u) => u.defId === TOKEN_IDS.radiantSword);
  assert.ok(sw && sw.alive);
  h.runUntil(() => !sw.alive, 5);
  assert.equal(sw.alive, false, 'vanishes with the skill');
  approx(sw.deathAt - sw.deployedAt, 3, 0.05);
  checkInvariants(h.b);
});

test('纸偶: appear burst = its ATK × damage_scale arts on the 8 surrounding tiles; does not block', REAL, () => {
  const h = makeBattle({ defs: { chess: { test_owner: summoner() }, enemies: { enemy_dummy: dummy() } }, units: [{ chessId: 'test_owner', row: 12, col: 3, potential: 6 }], enemies: [{ key: 'enemy_dummy', pos: [11, 7] }, { key: 'enemy_dummy', pos: [10, 9] }], autoFinish: false, timeLimit: 30 });
  h.step();
  const [a, b] = h.enemies();
  const doll = h.b.spawnToken(h.unit('test_owner'), TOKEN_IDS.paperDoll, 10, 6);
  const scale = tokDef(TOKEN_IDS.paperDoll, 'test_owner').talents[0].bb.damage_scale;
  approx(1e7 - a.hp, doll.s.atk * scale, 1e-9, 'burst');
  assert.equal(b.hp, 1e7, 'outside');
  assert.equal(doll.s.blockCnt, 0);
  checkInvariants(h.b);
});

test('狼群: board piece becomes 伺夜\'s 援军; 2→3 狼影 (block & hits), fatal sheds a shadow, DEF ignore vs blocked, 战术点形态 after the last one', REAL, () => {
  let wolfHits = 0;
  const h = makeBattle({
    // DEF 250: above the pack's 200 DEF ignore (its talent at 伺夜's full potential), so a bite shows the partial ignore
    defs: { enemies: { enemy_walker: walker({ def: 250, atk: 0 }) } },
    kits: { chess_char_3_19_a: genericNoSkill },
    // the wolf is listed before its owner (higher row): it must still be linked to 伺夜 (owner-level variant)
    units: [{ kind: 'token', tokenId: TOKEN_IDS.wolfPack, row: 9, col: 6, uid: 1, ownerUid: 2, potential: 6 }, { chessId: 'chess_char_3_19_b', row: 10, col: 4, uid: 2, potential: 6 }],
    enemies: [{ key: 'enemy_walker', route: 0 }], autoFinish: false, timeLimit: 120,
    setup: (b) => b.on('damaged', (c) => { if (c.source?.defId === TOKEN_IDS.wolfPack && c.type === 'phys') { wolfHits++; c.dmgSeen = c.amount; } }),
  });
  h.step();
  const vigil = h.unit('chess_char_3_19_b');
  const wolf = h.b.allyUnits.find((u) => u.defId === TOKEN_IDS.wolfPack);
  assert.equal(wolf.ownerUnit, vigil, 'linked to its owner');
  assert.equal(wolf.base.atk, tokDef(TOKEN_IDS.wolfPack, 'chess_char_3_19_b').stats.atk, 'golden variant stats');
  assert.equal(vigil.trait.reinforcement, wolf, 'tactician reinforcement = the wolf pack');
  assert.ok(!h.b.allyUnits.some((u) => u.defId === 'token_tactician_reinforce'), 'no generic 援军');
  assert.equal(wolfShadows(wolf), 2);
  assert.equal(wolf.s.blockCnt, 2);
  const e = h.enemy('enemy_walker');
  assert.ok(h.runUntil(() => e.blockedBy === wolf && wolfHits >= 2, 30), 'blocks and bites');
  // DEF ignore: every bite does ATK − (250 − 200)
  assert.equal(tokDef(TOKEN_IDS.wolfPack, 'chess_char_3_19_b').talents[1].bb.def_penetrate_fixed, 200, 'the pack ignores 200 DEF (175 + the potential step)');
  let dealt = null;
  h.b.on('damaged', (c) => { if (c.source === wolf && c.type === 'phys') dealt = c.amount; });
  h.runUntil(() => dealt != null, 5);
  approx(dealt, wolf.s.atk - (250 - 200), 1e-9, 'def pen');
  h.runUntil(() => wolfShadows(wolf) === 3, 30);
  assert.equal(wolf.s.blockCnt, 3);
  assert.equal(wolf.profile.hitsFn(h.b, wolf), 3);
  // fatal damage with >1 shadow: lose a shadow, full HP
  h.b.dealDamage(null, wolf, { amount: 1e6, type: 'true' });
  assert.ok(wolf.alive);
  assert.equal(wolfShadows(wolf), 2);
  assert.equal(wolf.hp, wolf.s.maxHp);
  h.b.dealDamage(null, wolf, { amount: 1e6, type: 'true' });
  h.b.dealDamage(null, wolf, { amount: 1e6, type: 'true' });
  // the last shadow falls: 战术点形态 (PRTS 狼群 备注) — off the field, kept, 0 狼影, for the 狼影 interval (data), then
  // back on its tile with one 狼影 (no longer a full pack after the token's redeploy time)
  assert.equal(wolf.alive, false, 'last shadow falls');
  assert.ok(wolfTacticalPoint(wolf), '战术点形态');
  assert.equal(wolf.removed, false);
  assert.equal(wolfShadows(wolf), 0);
  const died = h.b.time, iv = wolfShadowInterval(wolf.def);
  assert.equal(iv, tokDef(TOKEN_IDS.wolfPack, 'chess_char_3_19_b').talents[0].bb.interval, 'the talent interval');
  assert.ok(h.runUntil(() => wolf.alive, iv + 1), 'back');
  approx(h.b.time - died, iv, 0.004);
  assert.deepEqual([wolf.tileR, wolf.tileC], [9, 6], 'on its tile');
  assert.equal(wolfShadows(wolf), 1, 'one 狼影');
  assert.equal(wolf.s.blockCnt, 1);
  checkInvariants(h.b);
});

test('hand-authored summoner kits: the board 狼群 deploys before 伺夜 (one pack); managed 海嗣 leaves its pulses to the owner kit', REAL, () => {
  // real 伺夜 kit (content/kits): the board wolf sits below-right of 伺夜, so it would deploy after him
  const h = makeBattle({ units: [{ chessId: 'chess_char_3_19_a', row: 11, col: 4, uid: 1, potential: 6 }, { kind: 'token', tokenId: TOKEN_IDS.wolfPack, row: 9, col: 6, uid: 2, ownerUid: 1, potential: 6 }], autoFinish: false, timeLimit: 10 });
  h.step(3);
  const vigil = h.unit('chess_char_3_19_a');
  const packs = h.b.allyUnits.filter((u) => u.defId === TOKEN_IDS.wolfPack && u.alive);
  assert.equal(packs.length, 1, 'a single pack');
  assert.equal(packs[0].uid, 2, 'the player\'s piece');
  assert.equal(vigil.trait.reinforcement, packs[0]);
  // a summoner with a hand kit (no skill here): the seaborn does not run its own trait pulses
  const h2 = makeBattle({ defs: { chess: { test_guard: guard() } }, kits: { chess_char_6_04_a: bare }, units: [{ chessId: 'chess_char_6_04_a', row: 12, col: 3, potential: 6 }, { chessId: 'test_guard', row: 10, col: 8, potential: 6 }], autoFinish: false, timeLimit: 30 });
  h2.step();
  const g = h2.unit('test_guard');
  g.hp = 1000;
  const sea = spawnOn(h2, h2.unit('chess_char_6_04_a'), TOKEN_IDS.seaborn, 10, 7);
  h2.run(3);
  assert.equal(g.hp, 1000, 'managed: no token-side trait');
  assert.equal(sea.mem.expiresAt, undefined, 'managed: lifetime left to the owner kit');
  checkInvariants(h.b);
});

test('tactician without a board piece: the 援军 is the real talent token (狼群), never the generic one', REAL, () => {
  const h = makeBattle({ kits: { chess_char_3_19_a: genericNoSkill }, units: [{ chessId: 'chess_char_3_19_a', row: 10, col: 3, potential: 6 }], autoFinish: false, timeLimit: 20 });
  h.step();
  const vigil = h.unit('chess_char_3_19_a');
  const w = vigil.trait.reinforcement;
  assert.ok(w && w.alive && w.defId === TOKEN_IDS.wolfPack);
  assert.ok(!h.b.allyUnits.some((u) => u.defId === 'token_tactician_reinforce'));
  checkInvariants(h.b);
});

test('流形: copies the nearest operator (scale × stats, block, range, damage type) after its SP fills; melee copy steals ATK/DEF', REAL, () => {
  const scaleA = tokDef(TOKEN_IDS.manifold, 'chess_char_6_11_a').talents.find((t) => t.bb.scale != null).bb.scale;
  const steal = tokDef(TOKEN_IDS.manifold, 'chess_char_6_11_a').talents.find((t) => t.bb.steal_atk != null).bb;
  const g = guard({ stats: { atk: 600, def: 300, maxHp: 5000, blockCnt: 2, bat: 1, res: 10 }, rangeGrid: [[0, 0], [0, 1]], dmgType: 'arts' });
  const h = makeBattle({
    defs: { chess: { test_guard: g }, enemies: { enemy_dummy: dummy({ atk: 500, def: 400 }) } },
    kits: { chess_char_6_11_a: genericNoSkill },
    units: [{ chessId: 'chess_char_6_11_a', row: 12, col: 3, uid: 1, potential: 6 }, { chessId: 'test_guard', row: 10, col: 5, uid: 2, potential: 6 }, { kind: 'token', tokenId: TOKEN_IDS.manifold, row: 10, col: 6, uid: 3, ownerUid: 1, potential: 6 }],
    enemies: [{ key: 'enemy_dummy', pos: [10, 7] }], autoFinish: false, timeLimit: 60,
  });
  h.step();
  const m = h.b.allyUnits.find((u) => u.defId === TOKEN_IDS.manifold);
  assert.equal(h.unit('chess_char_6_11_a').trait.reinforcement, m);
  assert.equal(m.mem.copy, null, 'not yet');
  const need = (m.skill.spCost - m.skill.sp) / m.s.spRecovery;
  assert.ok(h.runUntil(() => m.mem.copy, need + 1));
  approx(h.b.time, need, 0.1, 'copy after the SP gap (95 → 100)');
  approx(m.base.atk, 600 * scaleA, 1e-9);
  approx(m.base.def, 300 * scaleA, 1e-9);
  approx(m.base.maxHp, 5000 * scaleA, 1e-9);
  assert.equal(m.s.blockCnt, 2);
  assert.equal(m.profile.dmgType, 'arts');
  assert.equal(m.hp, m.s.maxHp);
  const e = h.enemy('enemy_dummy');
  h.run(4);
  assert.ok(m.mem.stolenAtk > 0 && m.mem.stolenAtk <= steal.steal_atk_max);
  approx(m.s.atk, 600 * scaleA + m.mem.stolenAtk, 1e-9, 'stolen ATK');
  approx(e.s.atk, 500 - m.mem.stolenAtk, 1e-9, 'robbed');
  checkInvariants(h.b);
  // 精锐: +sp ⇒ copies at once, scale 1
  const h2 = makeBattle({ defs: { chess: { test_guard: g } }, kits: { chess_char_6_11_a: genericNoSkill },
    units: [{ chessId: 'chess_char_6_11_b', row: 12, col: 3, uid: 1, potential: 6 }, { chessId: 'test_guard', row: 10, col: 5, uid: 2, potential: 6 }, { kind: 'token', tokenId: TOKEN_IDS.manifold, row: 10, col: 6, uid: 3, ownerUid: 1, potential: 6 }], autoFinish: false, timeLimit: 10 });
  h2.step(2);
  const m2 = h2.b.allyUnits.find((u) => u.defId === TOKEN_IDS.manifold);
  assert.ok(m2.mem.copy);
  approx(m2.base.atk, 600, 1e-9);
});

test('流形 ranged copy splits into a timed clone every N attacks', REAL, () => {
  const tal = tokDef(TOKEN_IDS.manifold, 'chess_char_6_11_a').talents.find((t) => t.bb.steal_atk != null).bb;
  const every = tal['mlyss_wtrman_t_2[range].max_stack_cnt'];
  const sniper = chessRec({ id: 'test_sniper', profession: 'SNIPER', skill: null, stats: { atk: 300, bat: 0.2, maxHp: 1000 }, rangeGrid: [[0, 0], [0, 1], [0, 2], [1, 1], [-1, 1]] });
  const h = makeBattle({
    defs: { chess: { test_sniper: sniper }, enemies: { enemy_dummy: dummy() } }, kits: { chess_char_6_11_a: genericNoSkill },
    units: [{ chessId: 'chess_char_6_11_b', row: 12, col: 3, uid: 1, potential: 6 }, { chessId: 'test_sniper', row: 10, col: 4, uid: 2, potential: 6 }, { kind: 'token', tokenId: TOKEN_IDS.manifold, row: 10, col: 5, uid: 3, ownerUid: 1, potential: 6 }],
    enemies: [{ key: 'enemy_dummy', pos: [10, 6] }], autoFinish: false, timeLimit: 60,
  });
  h.step(2);
  const m = h.b.allyUnits.find((u) => u.defId === TOKEN_IDS.manifold && !u.mem.isClone);
  assert.ok(m.mem.copy && m.mem.copy.ranged);
  assert.ok(h.runUntil(() => m.stats.attacks >= every, 20));
  h.step();
  const clone = h.b.allyUnits.find((u) => u.defId === TOKEN_IDS.manifold && u.mem.isClone);
  assert.ok(clone && clone.alive, 'split');
  assert.ok(m.alive, 'the original stays (clones are outside the deploy limit)');
  approx(clone.base.atk, m.base.atk, 1e-9);
  h.runUntil(() => !clone.alive, tal.interval + 1);
  approx(clone.deathAt - clone.deployedAt, tal.interval, 0.05, 'clone lifetime');
  checkInvariants(h.b);
});

test('香槟炸弹: the first ground enemy on its tile takes owner ATK × atk_scale (×2 after duration_switch s) and sluggish', REAL, () => {
  const bb = tokDef(TOKEN_IDS.champagne, 'chess_char_3_04_a').skill.bb;
  // armed for > duration_switch before contact: two hits
  const h = makeBattle({ defs: { chess: { test_owner: summoner() }, enemies: { enemy_walker: walker() } }, units: [{ chessId: 'test_owner', row: 12, col: 3, potential: 6 }], enemies: [{ key: 'enemy_walker', route: 0, time: 1 }], autoFinish: false, timeLimit: 60, hooks: ['death'] });
  h.step();
  const bomb = spawnOn(h, h.unit('test_owner'), TOKEN_IDS.champagne, 9, 6);
  assert.equal(bomb.s.flags.untargetable, true);
  const e = () => h.enemy('enemy_walker');
  assert.ok(h.runUntil(() => !bomb.alive, 30), 'consumed');
  assert.ok(h.b.time - bomb.deployedAt >= bb.duration_switch);
  approx(1e6 - e().hp, 2 * 1000 * bb['attack@atk_scale'], 1e-9, 'two hits');
  assert.ok(e().findBuff('sluggish'));
  approx(e().findBuff('sluggish').timeLeft, bb['attack@sluggish'], 0.05);
  // fresh bomb under an enemy: one hit
  const h2 = makeBattle({ defs: { chess: { test_owner: summoner() }, enemies: { enemy_dummy: dummy() } }, units: [{ chessId: 'test_owner', row: 12, col: 3, potential: 6 }], enemies: [{ key: 'enemy_dummy', pos: [9, 6] }], autoFinish: false, timeLimit: 10 });
  h2.step();
  h2.b.spawnToken(h2.unit('test_owner'), TOKEN_IDS.champagne, 9, 6);
  h2.step(2);
  approx(1e7 - h2.enemy('enemy_dummy').hp, 1000 * bb['attack@atk_scale'], 1e-9, 'one hit');
  checkInvariants(h.b);
});

test('从不混淆的方向: marker of the owner\'s tile; when the skill ends it vanishes and the owner walks back', REAL, () => {
  const kit = () => ({ talents: [], skill: { kind: 'duration', duration: 3, trigger: 'SP_FULL', spCost: 1, initSp: 1,
    onStart({ battle, unit }) {
      const [r, c] = [unit.tileR, unit.tileC];
      if (battle.relocate(unit, 10, 7)) battle.spawnToken(unit, TOKEN_IDS.ulpiaMarker, r, c);
    } } });
  const h = makeBattle({ kits: { chess_char_5_05_a: kit }, units: [{ chessId: 'chess_char_5_05_a', row: 10, col: 4, potential: 6 }], autoFinish: false, timeLimit: 20 });
  h.step(2);
  const u = h.unit('chess_char_5_05_a');
  const marker = h.b.allyUnits.find((x) => x.defId === TOKEN_IDS.ulpiaMarker);
  assert.ok(marker && marker.alive && u.tileC === 7);
  assert.equal(marker.s.flags.untargetable, true);
  assert.ok(marker.profile.noAttack);
  h.runUntil(() => !marker.alive, 5);
  assert.equal(marker.alive, false);
  assert.deepEqual([u.tileR, u.tileC], [10, 4], 'back home');
  checkInvariants(h.b);
});

test('黄金盟誓: attacks deal true damage; lasts while the owner skill runs', REAL, () => {
  const kit = () => ({ talents: [], skill: { kind: 'duration', duration: 6, trigger: 'SP_FULL', spCost: 1, initSp: 1,
    onStart({ battle, unit }) { battle.spawnToken(unit, TOKEN_IDS.goldenOath, 9, 6); } } });
  const types = new Set();
  const h = makeBattle({ defs: { enemies: { enemy_dummy: dummy({ def: 5000 }) } }, kits: { chess_char_6_07_a: kit }, units: [{ chessId: 'chess_char_6_07_a', row: 12, col: 3, potential: 6 }], enemies: [{ key: 'enemy_dummy', pos: [9, 6] }], autoFinish: false, timeLimit: 30,
    setup: (b) => b.on('damaged', (c) => { if (c.source?.defId === TOKEN_IDS.goldenOath) types.add(c.type); }) });
  h.step(2);
  const lion = h.b.allyUnits.find((x) => x.defId === TOKEN_IDS.goldenOath);
  assert.ok(lion && lion.alive);
  assert.equal(lion.profile.dmgType, 'true');
  h.runUntil(() => !lion.alive, 8);
  assert.deepEqual([...types], ['true']);
  approx(lion.deathAt - lion.deployedAt, 6, 0.05);
  checkInvariants(h.b);
});

test('爬行号·防护单元: shield = 凯瑟琳 max HP × max_shield_ratio on the operator in front; refills when not hit', REAL, () => {
  const t = tokDef(TOKEN_IDS.catShield, 'chess_char_4_11_a').talents[0].bb;
  const h = makeBattle({ defs: { chess: { test_guard: guard() } }, kits: { chess_char_4_11_a: bare }, units: [{ chessId: 'chess_char_4_11_a', row: 12, col: 3, potential: 6 }, { chessId: 'test_guard', row: 10, col: 5, potential: 6 }], autoFinish: false, timeLimit: 60 });
  h.step();
  const cathy = h.unit('chess_char_4_11_a');
  const g = h.unit('test_guard');
  const dev = spawnOn(h, cathy, TOKEN_IDS.catShield, 10, 4);
  assert.equal(dev.s.flags.untargetable, true);
  const cap = cathy.s.maxHp * t.max_shield_ratio;
  approx(g.s.shield, cap, 1e-9, 'initial shield');
  h.b.dealDamage(null, g, { amount: cap * 0.75, type: 'true' });
  approx(g.s.shield, cap * 0.25, 1e-6);
  h.run(t.interval - 0.5);
  approx(g.s.shield, cap * 0.25, 1e-6, 'no refill while recently hit');
  h.run(1.6);
  assert.ok(g.s.shield > cap * 0.25 + cathy.s.maxHp * t.shield_ratio_each_trigger * 0.99, 'refilled');
  h.run(10);
  approx(g.s.shield, cap, 1e-6, 'capped');
  // a second device cannot stack on the same operator
  const dev2 = spawnOn(h, cathy, TOKEN_IDS.catShield, 11, 5);
  assert.ok(dev2.alive);
  assert.equal(dev2.mem.target ?? null, null);
  checkInvariants(h.b);
});

test('every token of data/tokens.json spawns with data defaults and runs without content errors', REAL, () => {
  const raw = ds.raw.tokens && Object.keys(ds.raw.tokens).length ? ds.raw.tokens : {};
  const ids = Object.keys(raw).filter((id) => id !== TOKEN_IDS.yanyou);
  assert.ok(ids.length >= 21);
  const h = makeBattle({ defs: { chess: { test_owner: summoner() }, enemies: { enemy_walker: walker({ atk: 50 }) } }, units: [{ chessId: 'test_owner', row: 12, col: 2, potential: 6 }], enemies: [{ key: 'enemy_walker', route: 0, count: 5, interval: 2 }], autoFinish: false, timeLimit: 60 });
  h.step();
  const o = h.unit('test_owner');
  const tiles = [];
  for (let r = 9; r <= 12; r++) for (let c = 3; c <= 9; c++) tiles.push([r, c]);
  for (const id of ids) {
    const [r, c] = tiles.shift();
    const t = h.b.spawnToken(raw[id].kind === 'mapChar' ? 'p1' : o, id, r, c);
    assert.ok(t, `${id} spawned`);
    assert.ok(t.kit && t.kit.fromTokens, `${id} uses its token kit`);
  }
  h.run(10);
  const errs = h.b.errors.filter((e) => /tokens\.js|devices\.js/.test(String(e.stack)));
  assert.deepEqual(errs, []);
  for (const id of [TOKEN_IDS.deliveryTarget, TOKEN_IDS.eagle1, TOKEN_IDS.eagle2, TOKEN_IDS.eagle3, TOKEN_IDS.iceTarget]) {
    const t = h.b.allyUnits.find((u) => u.defId === id);
    assert.ok(t.profile.noAttack, `${id} inert`);
    assert.equal(t.stats.attacks, 0);
  }
  assert.equal(h.b.allyUnits.find((u) => u.defId === TOKEN_IDS.iceTarget).s.blockCnt, 3);
  checkInvariants(h.b);
});

test('deploy limit: a new summon of the same owner withdraws the oldest (医疗探机 limit 1)', REAL, () => {
  const h = makeBattle({ defs: { chess: { test_owner: summoner() } }, units: [{ chessId: 'test_owner', row: 12, col: 3, potential: 6 }], autoFinish: false, timeLimit: 30 });
  h.step();
  const o = h.unit('test_owner');
  const a = spawnOn(h, o, TOKEN_IDS.healDrone, 10, 4);
  const b = spawnOn(h, o, TOKEN_IDS.healDrone, 10, 6);
  assert.equal(a.alive, false);
  assert.equal(b.alive, true);
});

test('炎佑: spawnYanyou — flying ally, bond stats, 3 targets with burn + elemental fragility, 祛恶之焰 after its cooldown', REAL, () => {
  const h = makeBattle({ defs: { enemies: { enemy_dummy: dummy() } }, units: [], enemies: [{ key: 'enemy_dummy', pos: [9, 7] }, { key: 'enemy_dummy', pos: [10, 7] }, { key: 'enemy_dummy', pos: [9, 8] }, { key: 'enemy_dummy', pos: [12, 9] }], autoFinish: false, timeLimit: 60 });
  h.step();
  const ys = spawnYanyou(h.b, 'p1', { atk: 1000, hp: 6000, atkMul: 1.5, dmgTakenMul: 0.1, count: 2 });
  assert.equal(ys.length, 2);
  const y = ys[0];
  assert.equal(y.motion, 'FLY');
  approx(y.s.atk, (600 + 1000) * 1.5, 1e-9, 'template 600 + the bond share, ×1.5');
  assert.equal(y.s.maxHp, 12000 + 6000);
  assert.equal(y.hp, 18000);
  approx(y.s.dmgTakenMul, 0.1, 1e-9);
  assert.equal(y.s.blockCnt, 0);
  const x0 = y.x, y0 = y.y;
  h.run(14);
  assert.ok(Math.hypot(y.x - x0, y.y - y0) > 0.5, 'flies toward the enemies');
  const hit = h.enemies().filter((e) => e.hp < 1e7);
  assert.ok(hit.length >= 3, `hits 3 targets (${hit.length})`);
  assert.ok(ys.every((u) => u.stats.attacks > 0 && u.x >= h.b.rect.c0 && u.x <= h.b.rect.c1));
  const burned = h.enemies().find((e) => e.elem.burn > 0 || e.findBuff('burnBurst'));
  assert.ok(burned, 'burn gauge');
  const frag = h.enemies().find((e) => e.findBuff('elemFragile'));
  assert.ok(frag, 'elemental fragility (元素脆弱 status)');
  approx(frag.s.elementalTakenMul, 1.2, 1e-9);
  assert.ok(h.runUntil(() => y.skill.activations >= 1, 10), '祛恶之焰');
  approx(y.skill.lastStart, 15, 1.5, 'first flame after initCooldown');
  h.run(2);
  assert.ok(h.eventsOf('fx').some((e) => e[1] === 'yanyouFlame'));
  checkInvariants(h.b);
});

test('band map characters: spawnMapChar puts 预备干员-医疗 at its stage slot; Touch 恳切福音 heals ×heal_scale on allies below 50 % HP', REAL, () => {
  const g = guard({ stats: { maxHp: 10000 } });
  const h = makeBattle({ stageId: 'act2autochess_m01', defs: { chess: { test_guard: g } }, units: [{ chessId: 'test_guard', row: 10, col: 3, potential: 6 }], autoFinish: false, timeLimit: 60,
    setup: (b) => b.on('heal', (c) => { if (c.source?.defId === TOKEN_IDS.touch) (b.mem ??= []).push({ amount: c.amount, ratio: c.target.hpRatio, active: c.source.skill.active }); }, { priority: -500 }) });
  h.step();
  const med = spawnMapChar(h.b, 'p1', TOKEN_IDS.reserveMedic);
  assert.ok(med);
  assert.deepEqual([med.tileR, med.tileC], [10, 2]);
  const gu = h.unit('test_guard');
  assert.ok(med.aggroSeq > gu.aggroSeq, 'an ad-hoc map character keeps ordinary summon priority');
  gu.hp = 5000;
  h.run(4);
  assert.ok(gu.hp > 5000, 'healed');
  h.b.retreat(med, { reason: 'retreat', permanent: true });
  h.step();
  const touch = spawnMapChar(h.b, 'p1', TOKEN_IDS.touch);
  assert.ok(touch);
  assert.ok(touch.aggroSeq > gu.aggroSeq, 'an ad-hoc Touch also keeps ordinary summon priority');
  touch.skill.activate('test', { free: true });
  gu.hp = 3000;
  h.run(4);
  const bb = touch.skill.bb;
  const low = h.b.mem.find((x) => x.active && x.ratio < bb.hp_ratio);
  assert.ok(low, 'healed a low ally');
  approx(low.amount, touch.s.atk * bb.heal_scale, 1e-6, 'boosted heal');
  checkInvariants(h.b);
});

test('fallbacks for generic summoners: 赫默 placed drone on skill, 夕 小自在 on the first attack; 凯瑟琳 places nothing herself', REAL, () => {
  // 赫默 (generic kit): S2 fires on an injured ally → the placed drone piece takes the field on its tile
  const h = makeBattle({
    defs: { chess: { test_guard: guard({ stats: { maxHp: 1e5, atk: 0 } }) } }, kits: { chess_char_2_02_a: genericKit },
    units: [{ chessId: 'chess_char_2_02_a', row: 10, col: 3, uid: 1, potential: 6 }, { chessId: 'test_guard', row: 10, col: 4, uid: 2, potential: 6 }, { kind: 'token', tokenId: TOKEN_IDS.healDrone, ownerUid: 1, row: 11, col: 3, uid: 3, potential: 6 }],
    autoFinish: false, timeLimit: 60,
  });
  h.step();
  const hm = h.unit('chess_char_2_02_a');
  assert.equal(h.unit(3).alive, true, 'the free start deploy (PRTS; shared/constants.js SKILL_SUMMON_START_DEPLOY)');
  assert.ok(h.runUntil(() => !h.unit(3).alive, 12), 'its 10 s');
  h.unit('test_guard').hp = 500;
  assert.ok(h.runUntil(() => hm.skill.activations >= 1, 40));
  h.step();
  assert.ok(h.b.allyUnits.some((u) => u.defId === TOKEN_IDS.healDrone && u.alive && u.ownerUnit === hm && u.tileR === 11 && u.tileC === 3), 'drone deployed on its tile');
  // 夕 (generic): 小自在 near the first target
  const h2 = makeBattle({ defs: { enemies: { enemy_dummy: dummy() } }, kits: { chess_char_5_12_a: genericKit }, units: [{ chessId: 'chess_char_5_12_a', row: 10, col: 3, potential: 6 }], enemies: [{ key: 'enemy_dummy', pos: [10, 5] }], autoFinish: false, timeLimit: 30 });
  assert.ok(h2.runUntil(() => h2.b.allyUnits.some((u) => u.defId === TOKEN_IDS.duskDragon), 10));
  const dd = h2.b.allyUnits.find((u) => u.defId === TOKEN_IDS.duskDragon);
  assert.ok(Math.abs(dd.tileC - 5) + Math.abs(dd.tileR - 10) <= 1, 'at the target');
  h2.runUntil(() => !dd.alive, 30);
  approx(dd.deathAt - dd.deployedAt, 25, 0.05);
  // 凯瑟琳 (generic): her devices are hand pieces (user playtest #6) — none placed, none in battle; a placed one serves
  const h3 = makeBattle({ defs: { chess: { test_guard: guard() } }, kits: { chess_char_4_11_a: genericKit }, units: [{ chessId: 'chess_char_4_11_a', row: 10, col: 3, potential: 6 }, { chessId: 'test_guard', row: 10, col: 5, potential: 6 }, { chessId: 'test_guard', row: 11, col: 5, uid: 9, potential: 6 }], autoFinish: false, timeLimit: 10 });
  h3.run(1);
  assert.equal(h3.b.allyUnits.filter((u) => u.defId === TOKEN_IDS.catShield).length, 0, 'no device of her own');
  const h4 = makeBattle({
    defs: { chess: { test_guard: guard() } }, kits: { chess_char_4_11_a: genericKit },
    units: [{ chessId: 'chess_char_4_11_a', row: 10, col: 3, uid: 1, potential: 6 }, { chessId: 'test_guard', row: 10, col: 5, uid: 2, potential: 6 }, { kind: 'token', tokenId: TOKEN_IDS.catShield, ownerUid: 1, row: 10, col: 4, uid: 3, dir: 'RIGHT', potential: 6 }],
    autoFinish: false, timeLimit: 10,
  });
  h4.step();
  assert.ok(h4.unit(3).alive, 'the placed device deploys with the board');
  assert.ok(h4.unit(2).s.shield > 0, 'and shields the operator it faces');
  checkInvariants(h3.b);
  checkInvariants(h4.b);
});

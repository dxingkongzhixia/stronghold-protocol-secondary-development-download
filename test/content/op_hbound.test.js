import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadData } from '../../server/data.js';
import { DataSource } from '../../server/sim/simdata.js';
import { setGameData } from '../../server/sim/content/support/index.js';
import { makeBattle, enemyRec } from '../helpers/battleHarness.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const quiet = { warn() {}, error() {}, info() {} };
const ACT3 = loadData(path.join(ROOT, 'data', 'versions', 'act3autochess-v3_1'), { log: quiet });
const HBOUND = 'char_4232_hbound';
// A real V3_1 enemy with a hand-written kit: an unknown key would go through the version data's
// procedural fallback and pick up random abilities (e.g. ab:stealth), hiding it from target selection.
const ENEMY = 'enemy_1000_gopro_2';

after(() => setGameData(null));

function chessId(data, charId, elite) {
  const normal = Object.keys(data.chess).find((id) => {
    const rec = data.chess[id];
    return rec?.charId === charId && id.endsWith('_a') && (!rec.baseId || rec.baseId === id);
  });
  if (!normal) return null;
  if (!elite) return normal;
  const golden = data.chess[normal].goldenId;
  return data.chess[golden]?.charId === charId ? golden : null;
}

const approx = (actual, expected, msg, eps = 1e-6) => {
  assert.ok(Math.abs(actual - expected) <= eps, `${msg}: ${actual} != ${expected}`);
};

function battle({ skillIndex = 0, enemies = [], elite = false } = {}) {
  setGameData(ACT3);
  // Use one real, visible key for every spawned enemy; tests distinguish them by spawn order and
  // set massLevel themselves. This keeps the hand-written kit lookup (and avoids procedural stealth).
  const first = enemies[0] ?? {};
  const enemyDef = enemyRec({ ...first, key: ENEMY, mass: 1 });
  const ds = new DataSource({ ...ACT3, enemies: { ...ACT3.enemies, [ENEMY]: enemyDef } }, quiet);
  const h = makeBattle({
    data: ds, seed: 5, timeLimit: 30, autoFinish: false,
    units: [{
      uid: 1, chessId: chessId(ACT3, HBOUND, elite), row: 10, col: 5, skillIndex,
    }],
    enemies: enemies.map((e) => ({ key: ENEMY, time: 0, pos: e.pos, mods: { atkMul: 0 } })),
  });
  h.step();
  return h;
}

const skillBb = (u) => u.skill?.bb ?? {};
const talentBbOf = (u) => u.def?.talents?.[0]?.bb ?? u.s?.talents?.[0]?.bb ?? {};
const slowBuff = (e) => e.buffs.find((b) => b.key.startsWith('hbound:slow:'));

// An AUTO skill recasts by itself while the test advances time; the kit is about one cloud, so silence the skill after
// its manual activation and count only the cloud's own damage (a normal attack is physical and must not leak in).
function stopAuto(u) {
  u.skill.sp = 0;
  u.skill.charges = 0;
  u.skill.nextCastAt = Infinity;
}

function cloudDamage(h, targets, seconds = 1.1) {
  const totals = new Map(targets.map((t) => [t, 0]));
  const handle = h.b.on('damaged', (c) => {
    if (totals.has(c.target) && c.dmg?.tags?.includes('alchemy')) {
      totals.set(c.target, totals.get(c.target) + c.amount);
    }
  });
  h.run(seconds);
  h.b.off(handle);
  return totals;
}

test('旅骨 S1: the alchemy cloud hits and slows an ordinary ground enemy', () => {
  const h = battle({
    skillIndex: 0,
    enemies: [{ key: 'e1', pos: [10, 7], hp: 1_000_000, speed: 0, mass: 1 }],
  });
  const u = h.unit(1);
  const e = h.enemies()[0];
  const bb = skillBb(u);
  const atk = u.s.atk;
  const scale = Number(bb.atk_scale);
  const slow = Number(bb.move_speed);

  assert.ok(u.skill.activate('test', { free: true }));
  stopAuto(u);
  const totals = cloudDamage(h, [e]);

  approx(totals.get(e), atk * scale, 'S1 damage is atk_scale × ATK', 1e-6);
  const hits = h.eventsOf('fx').filter((ev) => ev[1] === 'strike' && ev[4]?.skill === 'hbound:s1');
  assert.ok(hits.length > 0, 'each cloud tick asks the client for its official hit effect');
  assert.equal(hits[0][4].id, u.id, 'the hit effect belongs to 旅骨');
  assert.ok(slowBuff(e), 'S1 slows the enemy inside its 1.5 radius');
  approx(slowBuff(e).mods.moveMul, Math.max(0.05, 1 + slow), 'S1 move multiplier');
  assert.ok(e.findBuff('hbound:hit'), 'S1 also carries the talent hit-rate debuff');
  approx(e.findBuff('hbound:hit').mods.hitRatePhys, -Math.abs(Number(talentBbOf(u).hitrate)), 'normal hit-rate debuff');
});

test('旅骨 S2: ordinary enemies take only the base damage and are not slowed; heavy enemies pay extra and slow', () => {
  const h = battle({
    skillIndex: 1,
    enemies: [
      { key: 'light', pos: [10, 6], hp: 1_000_000, speed: 0, mass: 1 },
      { key: 'heavy', pos: [10, 8], hp: 1_000_000, speed: 0, mass: 3 },
    ],
  });
  const u = h.unit(1);
  const [light, heavy] = h.enemies();
  heavy.s.massLevel = 3;
  const bb = skillBb(u);
  const atk = u.s.atk;
  const scale = Number(bb.atk_scale);
  const extra = Number(bb.heavy_atk_scale);

  assert.ok(u.skill.activate('test', { free: true }));
  stopAuto(u);
  const totals = cloudDamage(h, [light, heavy]);

  approx(totals.get(light), atk * scale, 'S2 base damage', 1e-6);
  assert.equal(slowBuff(light), undefined, 'S2 does not slow an ordinary enemy');
  approx(totals.get(heavy), atk * (scale + extra), 'S2 heavy damage is base + heavy extra', 1e-6);
  assert.ok(slowBuff(heavy), 'S2 slows a heavy enemy');
  approx(slowBuff(heavy).mods.moveMul, Math.max(0.05, 1 + Number(bb.move_speed)), 'S2 heavy move multiplier');
  approx(heavy.findBuff('hbound:hit').mods.hitRatePhys, -Math.abs(Number(talentBbOf(u).heavy_hitrate)), 'heavy hit-rate debuff');
});

test('旅骨 S1 uses 1.5 while S2 uses 2.0', () => {
  const make = (skillIndex) => battle({
    skillIndex,
    enemies: [
      { key: 'main', pos: [10, 7], hp: 1_000_000, speed: 0, mass: 1 },
      { key: 'far', pos: [10, 8], hp: 1_000_000, speed: 0, mass: 1 },
    ],
  });
  const s1 = make(0);
  const s1u = s1.unit(1);
  const [, s1far] = s1.enemies();
  s1far.x = 8.8; // 1.8 tiles from the cloud centre at 7.0
  assert.ok(s1u.skill.activate('test', { free: true }));
  stopAuto(s1u);
  approx(cloudDamage(s1, [s1far]).get(s1far), 0, 'outside S1 1.5 radius');

  const s2 = make(1);
  const s2u = s2.unit(1);
  const [, s2far] = s2.enemies();
  s2far.x = 8.8;
  assert.ok(s2u.skill.activate('test', { free: true }));
  stopAuto(s2u);
  assert.ok(cloudDamage(s2, [s2far]).get(s2far) > 0, 'inside S2 2.0 radius');
});

test('旅骨 T1: ordinary enemies get -10% hit rate and heavy enemies -15%', () => {
  const h = battle({
    skillIndex: 0,
    enemies: [
      { key: 'light', pos: [10, 6], hp: 1_000_000, speed: 0, mass: 1 },
      { key: 'heavy', pos: [10, 7], hp: 1_000_000, speed: 0, mass: 3 },
    ],
  });
  const u = h.unit(1);
  const [light, heavy] = h.enemies();
  heavy.s.massLevel = 3;
  const tb = talentBbOf(u);
  assert.ok(u.skill.activate('test', { free: true }));
  stopAuto(u);
  h.run(1.1);

  approx(light.findBuff('hbound:hit').mods.hitRatePhys, -Math.abs(Number(tb.hitrate)), 'ordinary hit rate');
  approx(heavy.findBuff('hbound:hit').mods.hitRatePhys, -Math.abs(Number(tb.heavy_hitrate)), 'heavy hit rate');
});

test('旅骨 clouds keep ticking after the caster leaves the field', () => {
  const h = battle({
    skillIndex: 1,
    enemies: [{ key: 'e1', pos: [10, 7], hp: 1_000_000, speed: 0, mass: 1 }],
  });
  const u = h.unit(1);
  const e = h.enemies()[0];
  const bb = skillBb(u);
  const atk = u.s.atk;
  assert.ok(u.skill.activate('test', { free: true }));
  stopAuto(u);
  u.alive = false;
  u.deployed = false;
  const totals = cloudDamage(h, [e]);
  approx(totals.get(e), atk * Number(bb.atk_scale), 'the cloud still deals damage after the caster leaves');
});

test('旅骨 only starts a cloud on an enemy inside her attack range', () => {
  const h = battle({
    skillIndex: 0,
    enemies: [
      { key: 'outside', pos: [10, 9], hp: 1_000_000, speed: 0, mass: 1 },
      { key: 'inside', pos: [10, 7], hp: 1_000_000, speed: 0, mass: 1 },
    ],
  });
  const u = h.unit(1);
  const [outside, inside] = h.enemies();
  const bb = skillBb(u);

  assert.ok(u.skill.activate('test', { free: true }));
  stopAuto(u);
  const totals = cloudDamage(h, [inside, outside]);

  assert.ok(totals.get(inside) > 0, 'the in-range enemy is hit');
  assert.equal(totals.get(outside), 0, 'the out-of-range enemy is not hit');
  approx(totals.get(inside), u.s.atk * Number(bb.atk_scale), 'the cloud centred on the in-range enemy', 1e-6);
});

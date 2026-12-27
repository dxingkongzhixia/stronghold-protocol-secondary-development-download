// 予愿安洁莉娜 (char_1015_aglna2), the chess this mode fields: her S2/S3 special mechanics and the 起飞 height the
// snapshot sends. The mode used to run the old chess_char_1015_aglna2-a kit, which only took off and slowed flyers;
// it now routes to the researched 自选 kit (kits/ops/op-aglna2.js), so these regression cases pin the parts that were
// missing there: S3's move to an unblocked flyer + marker + return, S3's air-only sanctuary, S2's 0-block chant, and
// UnitInfo.liftoffHeight / UF.LIFTOFF for the renderer's official 0.8 character-space lift.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeBattle, enemyRec } from '../helpers/battleHarness.js';
import { unitInfo, flagsOf } from '../../server/sim/snapshot.js';
import { UF } from '../../shared/constants.js';

const AGLNA2 = 'chess_char_1015_aglna2_a';
const MARKER = 'token_10071_aglna2_agairp';
const fly = (key = 'fly') => enemyRec({ key, hp: 1e9, atk: 0, speed: 0, motion: 'FLY' });
const walk = (key = 'walk') => enemyRec({ key, hp: 1e9, atk: 0, speed: 0 });

test('S3 flies to an unblocked flyer in her original 3-9, blocks it, leaves the marker, and returns home', () => {
  const h = makeBattle({
    autoFinish: false, timeLimit: 60,
    defs: { enemies: { fly: fly() } },
    units: [{ uid: 1, chessId: AGLNA2, skillIndex: 2, row: 10, col: 4 }],
  });
  h.step();
  const u = h.unit(1);
  const e = h.spawn('fly', { pos: [10, 8] });
  u.skill.gainSp(999, 'init');
  assert.ok(h.runUntil(() => u.skill.active, 3), 'S3 starts');
  assert.ok(h.runUntil(() => u.tileR === 10 && u.tileC === 8, 5), 'flies to the flyer’s tile');
  assert.equal(e.blockedBy?.id, u.id, 'blocks the flyer there');
  assert.ok(u.hasBuff('aglna2:s3'), 'the side-wing display buff follows the skill');
  const tr = h.eventsOf('fx').find((x) => x[1] === 'travel');
  assert.ok(tr, 'a display-only travel event carries the body to the flyer tile');
  assert.deepEqual([tr[4].tx, tr[4].ty], [8, 10]);
  assert.equal(tr[4].kind, 'move');
  assert.ok(tr[4].t > 0, 'over the 2 tiles/s flight');
  const marker = h.b.allyUnits.find((a) => a.defId === MARKER);
  assert.ok(marker && marker.tileR === 10 && marker.tileC === 4, '一会儿见！ stays on her deployment tile');

  u.skill.end('test');
  assert.ok(h.runUntil(() => u.tileR === 10 && u.tileC === 4, 3), 'moves back home at the end');
  const back = h.eventsOf('fx').filter((x) => x[1] === 'travel').at(-1);
  assert.deepEqual([back[4].tx, back[4].ty], [4, 10], 'the return is a display travel to the deployment tile');
  assert.equal(back[4].kind, 'return');
  assert.ok(back[4].t > 0);
  assert.ok(!u.hasBuff('aglna2:s3'), 'the display buff ends with the skill');
  assert.equal(marker.alive, false, 'the marker leaves (retreated from the field)');
});

test('S3’s anti-air sanctuary only reduces damage from a flying source', () => {
  const h = makeBattle({
    autoFinish: false, timeLimit: 60,
    defs: { enemies: { fly: fly(), walk: walk() } },
    units: [{ uid: 1, chessId: AGLNA2, skillIndex: 2, row: 10, col: 4 }],
  });
  h.step();
  const u = h.unit(1);
  const air = h.spawn('fly', { pos: [10, 8] });
  const ground = h.spawn('walk', { pos: [10, 6] });
  // both are only damage sources here: keep her from flying onto the flyer
  h.b.addBuff(air, { key: 'test:unblockable', flags: { unblockable: true }, persist: true });
  u.skill.gainSp(999, 'init');
  assert.ok(h.runUntil(() => u.skill.active, 3));

  const hp0 = u.hp;
  h.b.dealDamage(air, u, { amount: 2000, type: 'phys', ignoreSelect: true });
  const lostAir = hp0 - u.hp;
  const hp1 = u.hp;
  h.b.dealDamage(ground, u, { amount: 2000, type: 'phys', ignoreSelect: true });
  const lostGround = hp1 - u.hp;
  assert.ok(lostAir > 0 && lostGround > 0, 'both hits land');
  assert.ok(lostAir < lostGround * 0.7, `air damage is reduced (air ${lostAir.toFixed(0)} < ground ${lostGround.toFixed(0)})`);
});

test('S3 attacks 3 ground enemies plus 1 additional flyer (attack@max_walk_target / attack@max_target)', () => {
  const h = makeBattle({
    autoFinish: false, timeLimit: 30, hooks: ['attack'], captureNoisy: true,
    defs: { enemies: { g: walk('g'), f: fly('f') } },
    units: [{ uid: 1, chessId: AGLNA2, skillIndex: 2, row: 10, col: 4 }],
  });
  h.step();
  const u = h.unit(1);
  for (const pos of [[10, 5], [10, 6], [10, 7], [9, 5], [11, 5]]) h.spawn('g', { pos });
  const air = h.spawn('f', { pos: [10, 8] });
  h.b.addBuff(air, { key: 'test:unblockable', flags: { unblockable: true }, persist: true });   // stay at home
  u.skill.activate('test', { free: true });
  assert.ok(h.runUntil(() => h.hooksOf('attack').some((c) => c.attacker === u), 2));
  const first = h.hooksOf('attack').find((c) => c.attacker === u);
  assert.equal(first.targets.length, 4);
  assert.equal(first.targets.filter((t) => !t.isFlying).length, 3, 'at most 3 ground targets');
  assert.equal(first.targets.filter((t) => t.isFlying).length, 1, 'the extra flying target');
});

test('S2’s 2.5 s chant has 0 block and does not sweep; the glide starts after it', () => {
  const h = makeBattle({
    autoFinish: false, timeLimit: 60,
    defs: { enemies: { fly: fly(), walk: walk() } },
    units: [{ uid: 1, chessId: AGLNA2, skillIndex: 1, row: 10, col: 4 }],
  });
  h.step();
  const u = h.unit(1);
  const air = h.spawn('fly', { pos: [10, 5] });
  const ground = h.spawn('walk', { pos: [10, 6] });
  u.skill.gainSp(999, 'init');
  assert.ok(h.runUntil(() => u.skill.active, 3));
  assert.ok(Math.abs(u.skill.duration - 24.5) < 1e-9, `chant + 22 s = ${u.skill.duration}`);
  assert.equal(unitInfo(u).chantTime, 2.5);
  h.run(1.5);
  assert.ok(u.findBuff('aglna2:chant'), 'still chanting');
  assert.ok(flagsOf(u) & UF.CHANT, 'the snapshot marks the grey chant bar');
  assert.equal(u.blocking.length, 0, '0 block during the chant');
  assert.equal(air.blockedBy, null, 'the flyer is not held yet');
  assert.ok(!air.s.flags.groundbind && !ground.s.flags.levitate, 'no sweep during the chant');
  assert.equal(h.eventsOf('fx').filter((e) => e[1] === 'takeoff').length, 0, 'no takeoff before the chant ends');
  h.run(1.5);
  assert.equal(u.findBuff('aglna2:chant'), null, 'the chant ended');
  assert.equal(flagsOf(u) & UF.CHANT, 0, 'the grey bar ends with the chant');
  assert.ok(h.runUntil(() => h.eventsOf('fx').some((e) => e[1] === 'takeoff'), 1), 'the takeoff fx fires after the chant');
  assert.ok(h.runUntil(() => !!air.s.flags.groundbind, 1), 'the glide grounds the flyer');
  assert.ok(h.runUntil(() => !!ground.s.flags.levitate, 1), 'and levitates the ground enemy');
  const g = h.eventsOf('fx').find((e) => e[1] === 'glide');
  assert.ok(g, 'a display-only glide event tells the renderer how far the model moves');
  assert.equal(Math.abs(g[4].dx), 4, 'forward 4 tiles');
  assert.equal(g[4].dy, 0);
  assert.ok(Math.abs(g[4].t - 4 / 6) < 1e-9, 'over the sweep time (4 / 6 s)');
});

test('all three 巡空者 send the same 0.8 height_offset', () => {
  for (const [chessId, skillIndex] of [['chess_char_2_13_a', 0], ['chess_char_4165_ctrail_a', 0], ['chess_char_1015_aglna2_a', 2]]) {
    const h = makeBattle({ autoFinish: false, timeLimit: 30, units: [{ uid: 1, chessId, skillIndex, row: 10, col: 4 }] });
    h.step();
    assert.equal(unitInfo(h.unit(1)).liftoffHeight, 0.8, `${chessId}`);
  }
});

test('S2 halves levitate / groundbind on a target heavier than 3', () => {
  const h = makeBattle({
    autoFinish: false, timeLimit: 60,
    defs: { enemies: { light: enemyRec({ key: 'light', hp: 1e9, atk: 0, speed: 0, mass: 1 }),
      // 5 before T1's 失重 (-1) at the sweep: still > 3 (a 4 would become 3 and keep the full duration)
      heavy: enemyRec({ key: 'heavy', hp: 1e9, atk: 0, speed: 0, mass: 5 }) } },
    units: [{ uid: 1, chessId: AGLNA2, skillIndex: 1, row: 10, col: 4 }],
  });
  h.step();
  const u = h.unit(1);
  const light = h.spawn('light', { pos: [10, 5] });
  const heavy = h.spawn('heavy', { pos: [10, 6] });
  assert.ok(u.skill.activate('test', { free: true }));
  assert.ok(h.runUntil(() => !!light.s.flags.levitate && !!heavy.s.flags.levitate, 4), 'both are lifted');
  h.run(5.5);   // rank 4: levitate 10 s; heavy 5 s
  assert.ok(light.s.flags.levitate, 'weight ≤ 3 keeps the full 10 s');
  assert.ok(!heavy.s.flags.levitate, 'weight > 3 halves it to 5 s');
});

test('the snapshot names the 起飞 height (0.8 character space) and sets UF.LIFTOFF only while airborne', () => {
  const h = makeBattle({
    autoFinish: false, timeLimit: 60,
    units: [{ uid: 1, chessId: AGLNA2, skillIndex: 2, row: 10, col: 4 }],
  });
  h.step();
  const u = h.unit(1);
  assert.equal(unitInfo(u).liftoffHeight, 0.8);
  assert.equal(flagsOf(u) & UF.LIFTOFF, 0, 'grounded: no lift');
  assert.ok(u.skill.activate('test', { free: true }), 'S3 opens'); h.step();
  assert.ok(flagsOf(u) & UF.LIFTOFF, 'airborne: the renderer lifts by the 0.8 character-space height_offset');
});

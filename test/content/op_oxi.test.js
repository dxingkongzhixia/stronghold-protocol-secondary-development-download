// 塔露拉 (char_4247_oxi) — the official T1 怒火 / T2 足迹 and the S2 shelter / stack timing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeBattle, enemyRec } from '../helpers/battleHarness.js';

const OXI = 'char_4247_oxi';
const approx = (a, b, msg, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${msg}: ${a} != ${b}`);

function battle({ skillIndex = 0, defs = [], spawns = [] } = {}) {
  const records = [...defs, ...spawns];
  const h = makeBattle({
    units: [{ uid: 1, diy: { slot: 'chess_char_6_diy1_a', charId: OXI, skillIndex, uniEquipId: null }, row: 12, col: 6 }],
    defs: { enemies: Object.fromEntries(records.map((e) => [e.key, enemyRec(e)])) },
    enemies: spawns.map((e) => ({ key: e.key, pos: e.pos, count: e.count, interval: e.interval, route: e.route })),
    timeLimit: 30, autoFinish: false, seed: 3,
  });
  h.step();
  return h;
}

test('塔露拉 T1: attacks are Arts; 怒火 starts after 3 s, and a non-skill normal attack removes one layer', () => {
  const h = battle({ spawns: [{ key: 'e1', hp: 50000, atk: 0, speed: 0, pos: [12, 3] }] });
  const u = h.unit(1);
  const e = h.enemies()[0];
  const bb = u.def.talents[0].bb;
  const inc = bb.arcane_step;
  const max = bb.arcane_max;

  assert.equal(u.profile.dmgType, 'arts', 'T1 makes her normal attacks Arts damage');

  h.run(2.9);
  assert.equal(u.findBuff('oxi:ramp'), null, 'no 怒火 layer during the first 3 s without a normal attack');

  h.run(0.7); // ~3.6 s
  const first = u.findBuff('oxi:ramp');
  assert.ok(first, 'a layer after the 3 s idle window');
  assert.ok(first.mods.atkPct > 0 && first.mods.atkPct <= 2 * inc + 1e-9, `a small early step: ${first.mods.atkPct}`);

  h.run(3); // ~6.6 s: the cap
  approx(u.findBuff('oxi:ramp').mods.atkPct, max, 'six layers (the 18 % cap)');

  h.b.emit('hit', { source: u, target: e, dmg: { isAttack: true, isSplash: false, isSkill: false, tags: [] } });
  approx(u.findBuff('oxi:ramp').mods.atkPct, max - inc, 'a normal attack removes exactly one layer');

  h.run(bb.arcane_idle_delay - 0.2); // still inside the 3 s no-stack window
  approx(u.findBuff('oxi:ramp').mods.atkPct, max - inc, 'no stacking for 3 s after the attack');
  h.run(0.6); // stacking resumes
  assert.ok(u.findBuff('oxi:ramp').mods.atkPct > max - inc, 'stacking resumes after 3 s');

  // Skill damage (and the S2 stance's extra hits) never decay 怒火.
  const before = u.findBuff('oxi:ramp').mods.atkPct;
  h.b.emit('hit', { source: u, target: e, dmg: { isAttack: true, isSplash: false, isSkill: true, tags: [] } });
  approx(u.findBuff('oxi:ramp').mods.atkPct, before, 'a skill hit does not decay it');
  h.b.emit('hit', { source: u, target: e, dmg: { isAttack: true, isSplash: false, isSkill: false, tags: ['oxi:stance'] } });
  approx(u.findBuff('oxi:ramp').mods.atkPct, before, 'the stance extra hit does not decay it');
  h.invariants();
});

test('塔露拉 T2: a burn burst opens a 5 s footprint trail that follows the enemy and only hits targetable ground enemies', () => {
  const h = battle({
    defs: [
      { key: 'e1', hp: 50000, atk: 0, speed: 0 },
      { key: 'e2', hp: 50000, atk: 0, speed: 0 },
      { key: 'e3', hp: 50000, atk: 0, speed: 0 },
      { key: 'e_fly', hp: 50000, atk: 0, speed: 0, motion: 'FLY' },
      { key: 'e_unt', hp: 50000, atk: 0, speed: 0 },
      { key: 'e_sleep', hp: 50000, atk: 0, speed: 0 },
    ],
    spawns: [{ key: 'e1', hp: 50000, atk: 0, speed: 0, pos: [12, 4] }],
  });
  const e = h.enemies()[0];
  const foot = [];
  h.b.on('damaged', (ctx) => { if (ctx.dmg?.tags?.includes('oxi:foot')) foot.push(ctx); });

  // The burst tile itself gets a footprint at once.
  h.b.emit('elementBurst', { target: e, element: 'burn' });
  h.run(0.35);
  assert.ok(foot.some((x) => x.target === e), 'the burst tile ticks a footprint');

  // Move the burst enemy two tiles; each new tile gets a footprint for the next 5 s.
  e.x = 3;
  h.run(0.1);
  e.x = 2;
  h.run(0.1);
  const probe = h.spawn('e2', { pos: [12, 3] });
  h.run(0.35);
  assert.ok(foot.some((x) => x.target === probe), 'the trail followed the enemy to the previous tile');

  // Past the 5 s window a newly entered tile gets no footprint.
  h.run(4.3); // ~5.2 s after the burst
  e.x = 1;
  h.run(0.1);
  const late = h.spawn('e3', { pos: [12, 1] });
  const before = foot.length;
  h.run(0.35);
  assert.equal(foot.filter((x) => x.target === late).length, 0, 'no footprint after the 5 s trail window');
  assert.equal(foot.length, before, 'no other footprint tick around the late tile');

  // A fresh burst on a passable tile: a flyer and an untargetable enemy on it take no footprint damage.
  e.x = 4;
  h.run(0.1);
  h.b.emit('elementBurst', { target: e, element: 'burn' });
  const flyer = h.spawn('e_fly', { pos: [12, 4] });
  const unt = h.spawn('e_unt', { pos: [12, 4] });
  const sleeper = h.spawn('e_sleep', { pos: [12, 4] });
  h.b.addBuff(unt, { key: 'test:untargetable', flags: { untargetable: true } });
  h.b.addBuff(sleeper, { key: 'test:sleep', flags: { sleep: true } });
  const n0 = foot.length;
  h.run(0.35);
  const fresh = foot.slice(n0);
  assert.ok(fresh.some((x) => x.target === e), 'the fresh burst still ticks on the main enemy');
  assert.equal(fresh.filter((x) => x.target === flyer).length, 0, 'no footprint damage to a flyer');
  assert.equal(fresh.filter((x) => x.target === unt).length, 0, 'no footprint damage to an untargetable enemy');
  assert.ok(fresh.some((x) => x.target === sleeper), 'the area DoT still hits a sleeping enemy');
  h.invariants();
});

test('塔露拉 S2: the shelter decays to 0 and 5 stacks fall one per 5 s', () => {
  const h = battle({ skillIndex: 1 });
  const u = h.unit(1);
  const bb = u.skill.bb;
  const stackAtk = bb.atk;

  assert.ok(u.skill.activate('test', { free: true }));
  h.run(1.35);
  assert.equal(u.findBuff('oxi:shelter'), null, 'the 1.3 s shelter is gone, not stuck at the 10 % floor');
  u.skill.end('test');

  for (let i = 0; i < 5; i++) {
    u.skill.end('test');
    assert.ok(u.skill.activate('test', { free: true }), `trigger ${i + 1}`);
  }
  assert.equal(u.mem.oxiStacks, 5, 'five triggers are five layers');
  approx(u.findBuff('oxi:stance').mods.atkPct, stackAtk * 5, 'five layers of ATK');

  h.run(5.05);
  assert.equal(u.mem.oxiStacks, 4, 'after 5 s only one layer falls');
  approx(u.findBuff('oxi:stance').mods.atkPct, stackAtk * 4, 'four layers remain');
  h.run(5.05);
  assert.equal(u.mem.oxiStacks, 3, 'the next 5 s falls one more layer');
  approx(u.findBuff('oxi:stance').mods.atkPct, stackAtk * 3, 'three layers remain');
  h.invariants();
});

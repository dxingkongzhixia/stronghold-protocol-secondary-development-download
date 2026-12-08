// test/render/vfx-enemyfx.test.js — the enemy talent effects keyed to a client signal: taking HP damage
// (ENEMY_DAMAGE_FX), birth (ENEMY_BIRTH_FX) and a snapshot flag (ENEMY_FLAG_FX, the shield loops). The client plays
// them beside the normal hit / deploy / flag path; no PIXI.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  FxWiring, ENEMY_DAMAGE_FX, ENEMY_BIRTH_FX, ENEMY_FLAG_FX, ENEMY_DEATH_FX,
} from '../../public/js/render/vfx/wiring.js';
import { EXTRA_STATUS_LOOPS } from '../../public/js/render/vfx/skills.js';

function wiring(unitKey) {
  const calls = [];
  const w = Object.create(FxWiring.prototype);
  w.ofx = { active: true, time: 0 };
  w.idx = { generic: {} };
  w.loops = new Map();
  w.unitKeyOf = () => unitKey;
  w.playOn = (key) => { calls.push(key); return { key, stop() { calls.push('stop:' + key); } }; };
  w.talents = { deployed: () => false };
  w.skills = { trigger() {}, seen: () => false, auraHit: () => false, status() {} };
  w.funnels = { damage: () => false };
  w._pending = () => null; w._inAir = () => false; w.arrived = new Map(); w.pendingHit = new Map();
  return { w, calls };
}

test('damage plays an enemy takeDmg effect, birth plays its birth effect', () => {
  const { w, calls } = wiring('enemy_1430_lrrook');
  assert.equal(w.damage({ id: 3 }, 'phys', null, 0), false);
  assert.deepEqual(calls, ['enemy_irrook_hit_01']);
  const b = wiring('enemy_10081_mpplai');
  b.w.spawned({ id: 4 });
  assert.deepEqual(b.calls, ['enemy_mpplai_brith_01']);
  // a unit outside the tables stays silent
  const n = wiring('enemy_1007_slime');
  n.w.damage({ id: 5 }, 'phys', null, 0);
  n.w.spawned({ id: 5 });
  assert.deepEqual(n.calls, []);
});

test('the shield flag starts / stops the enemy shield loops', () => {
  const { w, calls } = wiring('enemy_1387_winshd');
  assert.equal(w.flagFx({ id: 6 }, 'shield', true), true);
  assert.deepEqual(calls, ['enemy_winshd_buff_01', 'enemy_winshd_buff_02']);
  assert.equal(w.flagFx({ id: 6 }, 'shield', true), true, 'the running loops are reused');
  assert.equal(calls.length, 2);
  assert.equal(w.flagFx({ id: 6 }, 'shield', false), true);
  assert.deepEqual(calls.slice(2), ['stop:enemy_winshd_buff_01', 'stop:enemy_winshd_buff_02']);
  assert.equal(w.flagFx({ id: 6 }, 'shield', false), false);
});

test('an officialKey fx follows its officialId target (the vts equipment event)', () => {
  const { w, calls } = wiring('x');
  const target = { id: 9, x: 1, y: 2, z: 0 };
  w.view = (id) => (id === 9 ? target : null);
  assert.equal(w.simFx('sword', 0, 0, { officialKey: 'enemy_vtswd_buff_01', officialId: 9 }), true);
  assert.deepEqual(calls, ['enemy_vtswd_buff_01']);
});

test('the parasite status plays the acelem loop on its host', () => {
  const { w, calls } = wiring('enemy_9007_acelem');
  w.talents = { status() {} };
  const host = { id: 7 };
  assert.equal(w.status(host, 'ab:parasite', true), true);
  assert.deepEqual(calls, ['enemy_acelem_buff']);
  assert.equal(w.status(host, 'ab:parasite', true), true, 'the running loop is reused');
  assert.equal(calls.length, 1);
  assert.equal(w.status(host, 'ab:parasite', false), true);
  assert.deepEqual(calls.slice(1), ['stop:enemy_acelem_buff']);
});

test('the magmot swim loop follows its MOVE anim', () => {
  const { w, calls } = wiring('enemy_1162_magmot');
  assert.equal(w.flagFx({ id: 8 }, 'move', true), true);
  assert.equal(w.flagFx({ id: 8 }, 'move', false), true);
  assert.deepEqual(calls, ['enemy_magmot_move_01', 'stop:enemy_magmot_move_01']);
});

test('the regulation bind and slow statuses play their client loops', () => {
  const bind = wiring('enemy_9036_acweb');
  bind.w.talents = { status() {} };
  assert.equal(bind.w.status({ id: 11 }, 'reg:acwebBind', true), true);
  assert.deepEqual(bind.calls, ['enemy_acweb_02', 'enemy_acweb_01']);
  const slow = wiring('enemy_1363_spnshd_2');
  slow.w.talents = { status() {} };
  assert.equal(slow.w.status({ id: 12 }, 'reg:spnshdSlow', true), true);
  assert.deepEqual(slow.calls, ['enemy_spnshd_debuff']);
  assert.equal(slow.w.status({ id: 12 }, 'reg:spnshdSlow', false), true);
  assert.deepEqual(slow.calls.slice(1), ['stop:enemy_spnshd_debuff']);
});

test('the regulation conditional statuses name extracted loops', () => {
  const idx = JSON.parse(readFileSync('public/assets/local/fx/index.json', 'utf8'));
  for (const name of ['reg:evade', 'reg:dslntfCombat', 'reg:dekghtRage', 'reg:ymgSpin', 'reg:zrdSoul1', 'reg:zrdSoul2', 'reg:zrdSoul3',
    'ab:accrit_noheal', 'ab:nhtank_charge', 'ab:acfort_loaded', 'reg:beastHigh', 'reg:beastLow']) {
    const keys = EXTRA_STATUS_LOOPS[name];
    assert.ok(Array.isArray(keys) && keys.length, name);
    for (const k of keys) assert.ok(idx.prefabs[k], `${name} → ${k}`);
  }
});

test('the accrit / tank / black-cloud / beast statuses play their client loops', () => {
  const noheal = wiring('enemy_9040_accrit');
  noheal.w.talents = { status() {} };
  assert.equal(noheal.w.status({ id: 21 }, 'ab:accrit_noheal', true), true);
  assert.deepEqual(noheal.calls, ['enemy_accrit_buff_02']);
  const tank = wiring('enemy_1272_nhtank');
  tank.w.talents = { status() {} };
  assert.equal(tank.w.status({ id: 22 }, 'ab:nhtank_charge', true), true);
  assert.deepEqual(tank.calls, ['enemy_nhtank_attack_buff_01']);
  const cloud = wiring('enemy_9009_acfort');
  cloud.w.talents = { status() {} };
  assert.equal(cloud.w.status({ id: 23 }, 'ab:acfort_loaded', true), true);
  assert.deepEqual(cloud.calls, ['enemy_acfort_skill_01_end']);
  const high = wiring('enemy_2124_dyjsfg');
  high.w.talents = { status() {} };
  assert.equal(high.w.status({ id: 24 }, 'reg:beastHigh', true), true);
  assert.deepEqual(high.calls, ['enemy_dyjsfg_buff_01']);
  const low = wiring('enemy_2124_dyjsfg');
  low.w.talents = { status() {} };
  assert.equal(low.w.status({ id: 24 }, 'reg:beastLow', true), true);
  assert.deepEqual(low.calls, ['enemy_dyjsfg_buff_02']);
});

test('the winbom death burst is a talent death effect', () => {
  const { w, calls } = wiring('enemy_1385_winbom');
  w.skills.release = () => {};
  w.talents.release = () => {};
  w.funnels.release = () => {};
  w.unitOf = () => null;
  assert.equal(w.death({ id: 31, isEnemy: true }), true);
  assert.deepEqual(calls, ['enemy_winbom_die_01_start']);
});

test('every table names an extracted key with a client signal', () => {
  assert.deepEqual(ENEMY_DAMAGE_FX.enemy_1430_lrrook, ['enemy_irrook_hit_01']);
  assert.deepEqual(ENEMY_BIRTH_FX.enemy_10081_mpplai, ['enemy_mpplai_brith_01']);
  assert.deepEqual(ENEMY_FLAG_FX.enemy_1387_winshd.shield, ['enemy_winshd_buff_01', 'enemy_winshd_buff_02']);
  assert.deepEqual(ENEMY_FLAG_FX.enemy_1328_cbjedi.unbalance, ['weedy_skill_03_buff']);
  assert.deepEqual(ENEMY_FLAG_FX.enemy_10043_sailor.move, ['enemy_sailor_move']);
  assert.deepEqual(ENEMY_FLAG_FX.enemy_1162_magmot.move, ['enemy_magmot_move_01']);
  assert.deepEqual(ENEMY_FLAG_FX.enemy_1283_sgkill.stealth, ['enemy_sgkill_eye_02']);
  assert.deepEqual(ENEMY_DEATH_FX.enemy_1385_winbom, ['enemy_winbom_die_01_start']);
  assert.deepEqual(ENEMY_DEATH_FX.enemy_1385_winbom_2, ['enemy_winbom_die_01_start']);
});

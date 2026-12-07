// test/render/displace-attack-cut.test.js — a push / pull's 失衡 (UNBALANCE) is a state-machine switch, and the states
// are exclusive (PRTS 状态机; 失衡期间无法自主移动、发动攻击): the attack clip the enemy was playing — or the look-ahead's
// predicted wind-up — is cut when the displacement's slide starts, and no new wind-up is predicted while it slides. A
// strike already past its damage frame stays landed (the sim's rule); only the animation stops (owner report 2026-12-07:
// 敌人被推拉时还在播放攻击动画). Headless fake PIXI (test/render/fakepixi.js).

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { installFakePixi, fakeViewCtx } from './fakepixi.js';
import { presetCamera } from '../../public/js/render/projection.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const assets = JSON.parse(readFileSync(path.join(ROOT, 'data/assets.json'), 'utf8'));
const JSHOOT = 'enemy_1019_jshoot';   // 隐形弩手: Attack 1.0 s, strike at 0.533 s; attacks every 2.7 s

let fake, SpineActor, UnitView;
before(async () => {
  fake = installFakePixi();
  ({ SpineActor } = await import('../../public/js/render/spine.js'));
  ({ UnitView } = await import('../../public/js/render/units.js'));
});
after(() => fake.restore());

const entryOf = (id) => assets.enemies[id].spine;
const dataOf = (entry) => ({ animations: Object.keys(entry.animations).map((name) => ({ name })) });
function actor() {
  const entry = entryOf(JSHOOT);
  const a = new SpineActor(dataOf(entry), entry);
  a.clipPerAttack = true;
  a.setBase('move');
  return a;
}
const cam = () => presetCamera('prep', { width: 1280, height: 720 });
const store = () => ({
  picture: (id) => (id ? `/pic/${id}.png` : null),
  image: async () => ({ width: 180, height: 180 }),
  spineEntry: () => null,
  spine: { acquire: async () => null, release() {} },
});
function view() {
  const ctx = fakeViewCtx(fake.P, { assets: store(), cam });
  return new UnitView(ctx, { id: 1, side: 'enemy', kind: 'enemy', defId: 'enemy_1007_slime', x: 5, y: 10, maxHp: 100 }, {});
}

test('SpineActor.cancelAttack ends a wind-up / swing at once and returns to the resting clip', () => {
  const a = actor();
  assert.ok(a.windUp(2.7, 0.2));
  assert.equal(a.mode, 'attack');
  assert.equal(a.current, 'Attack');
  assert.equal(a.cancelAttack(), true);
  assert.equal(a.mode, 'base');
  assert.equal(a.current, 'Move', 'back to the Move clip the enemy walks with');
  assert.equal(a.wound, false);
  assert.equal(a.windUntil, null);
  assert.equal(a.cancelAttack(), false, 'nothing left to cut');
  // a swing already started (the strike frame reached) is cut the same way
  a.attack(2.7);
  assert.equal(a.mode, 'attack');
  assert.equal(a.cancelAttack(), true);
  assert.equal(a.current, 'Move');
});

test('a displacement shown at once cuts the attack clip immediately', () => {
  const v = view();
  let cuts = 0;
  v.actor = { mode: 'attack', cancelAttack() { cuts++; return true; } };
  v._windUpAt = 12.5;
  v._pendingAttack = { lead: 0, strike: true };
  v.slideTo(7, 10, { dur: 0.8 });
  assert.equal(cuts, 1);
  assert.ok(Number.isNaN(v._windUpAt), 'the predicted strike is forgotten');
  assert.equal(v._pendingAttack, null);
});

test('the look-ahead slide (at a future snapshot) cuts when the slide actually starts, not before', () => {
  const v = view();
  let cuts = 0, winds = 0;
  v.actor = {
    mode: 'attack',
    cancelAttack() { cuts++; return true; },
    windUp() { winds++; return true; },
  };
  v.spineReady = true;
  v.atkInterval = 2;
  v.slideTo(7, 10, { at: 5, dur: 0.8 });
  assert.equal(cuts, 0, 'still playing until the destination snapshot is shown');
  assert.equal(v.windUp(0.2, 'arrow', null, null, 2), true, 'an attack due before the slide still winds up');
  assert.equal(winds, 1);
  v.followSample({ x: 7, y: 10 }, 5);
  v.spineReady = false;                 // no Spine draw path; the slide still owns the clock
  v.update(1 / 60, cam(), 0.016);
  assert.equal(cuts, 1, 'the slide begins: the clip ends');
  v.spineReady = true;
  assert.equal(v.windUp(0.2, 'arrow', null, null, 2), false, 'no new wind-up while it slides');
  assert.equal(winds, 1);
});

test('a 急停 / 静态刚体 displacement (no travel) still cuts the clip', () => {
  const v = view();
  let cuts = 0;
  v.actor = { mode: 'attack', cancelAttack() { cuts++; return true; } };
  v.slideTo(5.01, 10, { dur: 1 });
  assert.equal(v.slide, null, 'no slide for 0.01 tile');
  assert.equal(cuts, 1, 'but the 失衡 still ends the attack');
});

test('no predicted wind-up and no wind-up call while the displacement slide runs', () => {
  const v = view();
  let ahead = 0, cuts = 0;
  v.actor = {
    mode: 'base',
    cancelAttack() { cuts++; return true; },
    attackAhead() { ahead++; return { strikeSeq: 0.2, ts: 1 }; },
  };
  v.spineReady = true;
  v.gameT = 10;
  v.lastAtk = 9;
  v.atkInterval = 2;
  v.slideTo(7, 10, { dur: 1 });
  assert.equal(cuts, 1);
  v._predictWindUp();
  assert.equal(ahead, 0, 'the rhythm look-ahead is held by the slide');
  assert.equal(v.windUp(0.2, 'arrow', null, null, 2), false, 'the atk look-ahead is held too');
});

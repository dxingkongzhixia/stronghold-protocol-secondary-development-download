// An operator's model turns toward the target of an attack when that attack starts (render/facing.js, ported from the
// mainline dev@3af8a386d): the official FaceSwitcher's mirror (0.15 game s, edge-on mid-turn) and, for a target above or
// below, the Front ⇄ Back skeleton, swapped at the middle of the turn. Display only: `dir` still decides the range and
// every directional rule. No turn for an area attack (one source hitting more than one distinct target in a batch) and
// none while stunned / frozen / asleep.
//
// Headless fake PIXI (test/render/fakepixi.js); the clip's hit is the shield defender's Attack hit so a 0.2 s lead
// starts it.
//
//   node --test test/render/operator-facing.test.js
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { installFakePixi, fakeViewCtx } from './fakepixi.js';
import { presetCamera } from '../../public/js/render/projection.js';
import { FACING_TURN_S, facingDir, markAreaAttacks } from '../../public/js/render/facing.js';
import { UF } from '../../shared/constants.js';

let fake, UnitView;
before(async () => {
  fake = installFakePixi();
  ({ UnitView } = await import('../../public/js/render/units.js'));
});
after(() => fake.restore());

const tick = () => new Promise((r) => setImmediate(r));
const cam = () => presetCamera('prep', { width: 1280, height: 720 });

/** Front and (optionally) Back models of one operator, with an attack clip that has a hit at 0.467 s. */
function store({ back = true } = {}) {
  const model = (skel) => ({
    skel, atlas: skel.replace('.skel', '.atlas'),
    anims: { idle: 'Idle', attack: { loop: 'Attack' }, attackDown: { loop: 'Attack_Down' }, move: { loop: 'Move' }, die: 'Die' },
    animations: { Idle: 2, Attack: 1, 'Attack_Down': 1, Move: 1, Die: 0.9 }, hits: { Attack: [0.467], Attack_Down: [0.467] },
  });
  const front = model('/s/front.skel'), rear = model('/s/back.skel');
  return {
    picture: () => null,
    image: async () => null,
    hasBack: () => back,
    spineEntry: (id, o) => (o && o.back ? (back ? rear : null) : front),
    spine: { acquire: async () => ({ animations: [{ name: 'Idle' }, { name: 'Attack' }, { name: 'Attack_Down' }, { name: 'Move' }, { name: 'Die' }] }), release() {} },
  };
}

async function operator({ dir = 'RIGHT', back = true, x = 5, y = 12 } = {}) {
  const ctx = fakeViewCtx(fake.P, { assets: store({ back }), cam });
  const v = new UnitView(ctx, { id: 1, side: 'ally', kind: 'chess', defId: 'char_x', dir, x, y, maxHp: 100 });
  await tick(); await tick();
  assert.ok(v.spineReady && v.actor, 'spine actor built');
  return v;
}

test('an operator winding up at a target behind it turns its mirror over FACING_TURN_S and keeps it', async () => {
  assert.equal(FACING_TURN_S, 0.15);
  const v = await operator();
  assert.equal(v.visFacing, 1, 'deployed RIGHT');
  assert.equal(v.windUp(0.2, 'none', { x: 2, y: 12 }), true, 'the clip starts 0.2 s ahead of the strike');
  assert.equal(v.face.turning, true, 'a turn started');
  v.face.step(FACING_TURN_S * 0.4);
  assert.equal(v.visFacing, 1, 'still mirrored right before the turn passes edge-on');
  v.face.step(FACING_TURN_S * 0.2);
  assert.equal(v.visFacing, -1, 'past the middle it is mirrored left');
  v.face.step(0.5);
  assert.equal(v.face.turning, false);
  assert.equal(v.settledFacing, -1);
  // nothing turns it back on its own: no target, time passing, a fresh snapshot
  v.sync({ x: 5, y: 12, hp: 100, maxHp: 100, sp: 0, spMax: 0, flags: 0, anim: 0 });
  v.face.step(10);
  assert.equal(v.visFacing, -1, 'the facing is held until the next attack starts');
});

test('an area attack does not turn the operator, and neither does a stun', async () => {
  const area = await operator();
  assert.equal(area.windUp(0.2, 'none', { x: 2, y: 12 }, null, area.atkInterval, true), true);
  assert.equal(area.face.turning, false, 'no turn for an area attack');
  assert.equal(area.settledFacing, 1);

  const stunned = await operator();
  stunned.flags = UF.STUNNED;
  assert.equal(stunned.windUp(0.2, 'none', { x: 2, y: 12 }), true);
  assert.equal(stunned.face.turning, false, 'no turn while stunned');
  assert.equal(stunned.settledFacing, 1);
});

test('the rhythm prediction turns toward the nearest enemy before the strike (our fork has no mainline equivalent)', async () => {
  const v = await operator();
  const near = { x: 2, y: 12, isEnemy: true, alive: true, dying: 0 };
  v.ctx.nearestTarget = () => near;
  v.ctx.hasTarget = () => true;
  // one attack has landed (the pace is known); the next strike is 1 s after it, its wind-up already due
  v.lastAtk = 0;
  v.atkInterval = 1;
  v.gameT = 0.9;
  v._predictWindUp();
  assert.equal(v.face.turning, true, 'the predicted wind-up turns toward the enemy on the left');
  v.face.step(1);
  assert.equal(v.visFacing, -1);
});

test('the predicted wind-up keeps facing the last attack target (a blocker keeps its blocked enemy)', async () => {
  const v = await operator();
  const blocked = { id: 'b', x: 6, y: 12, isEnemy: true, alive: true, dying: 0, destroyed: false };
  const other = { id: 'o', x: 4, y: 12, isEnemy: true, alive: true, dying: 0, destroyed: false };
  v._lastTarget = blocked;
  v.ctx.nearestTarget = () => other;   // a wrong "nearest" guess in another lane
  v.ctx.hasTarget = () => true;
  v.lastAtk = 0;
  v.atkInterval = 1;
  v.gameT = 0.9;
  v._predictWindUp();
  assert.equal(v.face.turning, false, 'already facing the blocked enemy on its right');
  assert.equal(v.settledFacing, 1);

  const gone = await operator();
  gone._lastTarget = { ...blocked, alive: false };
  gone.ctx.nearestTarget = () => other;
  gone.ctx.hasTarget = () => true;
  gone.lastAtk = 0;
  gone.atkInterval = 1;
  gone.gameT = 0.9;
  gone._predictWindUp();
  assert.equal(gone.face.turning, true, 'the dead target is dropped: the nearest in range is used');
});

test('the official per-ability face mode decides the turn (none / Default / FirstCastTarget)', async () => {
  const none = await operator();
  none.faceRows = [['Attack', 'none', '', '', 0, 'attack']];
  assert.equal(none.windUp(0.2, 'none', { x: 2, y: 12 }), true);
  assert.equal(none.face.turning, false, 'none: the clip plays in the facing the model has');

  const deploy = await operator({ dir: 'LEFT' });
  deploy.faceRows = [['Attack', 'Default', '', '', 0, 'attack']];
  assert.equal(deploy.windUp(0.2, 'none', { x: 9, y: 12 }), true);
  assert.equal(deploy.face.turning, false, 'Default: the deployed facing, no turn');

  const first = await operator();
  first.faceRows = [['Attack', 'FirstCastTarget', '', '', 0, 'attack']];
  first.statuses.add('skill');
  first._castSeen = false;
  assert.equal(first.windUp(0.2, 'none', { x: 2, y: 12 }), true);
  first.face.step(1);
  assert.equal(first.settledFacing, -1, 'the skill first attack target (on the left)');
  // the next attack of the same skill at a target on the right keeps facing the first one
  assert.equal(first._faceTurn({ x: 9, y: 12 }, false), false, 'already facing it');
  assert.equal(first.settledFacing, -1);
});

test('the generated face table is well formed and only carries operators with a non-Target row', async () => {
  const { FACE_MODES } = await import('../../public/js/render/faceModes.js');
  const ids = Object.keys(FACE_MODES);
  assert.ok(ids.length >= 100, `client table operators: ${ids.length}`);
  for (const id of ids) {
    const rows = FACE_MODES[id];
    assert.ok(Array.isArray(rows) && rows.length, id);
    assert.ok(rows.some((r) => r[1] !== 'Target'), `${id}: all-Target operators are left out`);
    for (const r of rows) {
      assert.equal(r.length, 6, `${id}: [animKey, mode, up, down, escape, kind]`);
      assert.equal(typeof r[0], 'string');
      assert.equal(typeof r[1], 'string');
      assert.equal(typeof r[4], 'number');
      assert.ok(['attack', 'skill', 'other', 'unspecified'].includes(r[5]), `${id}: kind ${r[5]}`);
    }
  }
  // two rows checked against the local client (charpack): 12F's Attack never turns, Chen2's attack returns to Default
  assert.deepEqual(FACE_MODES.char_009_12fce, [['Attack', 'none', '', '', 0, 'attack']]);
  assert.ok(FACE_MODES.char_1013_chen2.some((r) => r[0] === 'Attack' && r[1] === 'Default+ForceToDirection' && r[3] === 'Attack_Down'));
});

test('a target below plays the model downward attack clip (Attack_Down), a sideways one the normal clip', async () => {
  const v = await operator();
  assert.equal(v.windUp(0.2, 'none', { x: 5, y: 11 }), true);   // one row below
  assert.equal(v.actor.current, 'Attack_Down', 'the official _downAnimKey clip for a target below');
  assert.equal(v.face.turning, false, 'down keeps the front model: no turn');

  const side = await operator();
  assert.equal(side.windUp(0.2, 'none', { x: 8, y: 12 }), true);
  assert.equal(side.actor.current, 'Attack', 'a sideways target plays the normal clip');

  const strike = await operator();
  strike.onAttack({ x: 5, y: 11 }, 1.5, 'none');
  assert.equal(strike.actor.current, 'Attack_Down', 'a strike with no wind-up picks it too');
});

test('a target above swaps to the Back skeleton at the middle of the turn (and back below)', async () => {
  const v = await operator();
  assert.equal(v._wantsBack(), false, 'deployed RIGHT: the Front model');
  assert.equal(v.windUp(0.2, 'none', { x: 5, y: 16 }), true);
  assert.equal(v.face.back, true, 'the facing asks for the Back model');
  assert.equal(v._wantsBack(), false, 'the skeleton changes edge-on, at the middle of the turn');
  v.face.step(FACING_TURN_S * 0.6);
  assert.equal(v._wantsBack(), true, 'past the middle the Back model is owed');
});

test('an operator without a Back model turns by its mirror alone', async () => {
  const v = await operator({ back: false });
  assert.equal(v._hasBackModel(), false);
  assert.equal(v.windUp(0.2, 'none', { x: 2, y: 12 }), true);
  assert.equal(v.face.back, false, 'no Back skeleton: the skeleton never changes');
  assert.equal(v.settledFacing, -1, 'the mirror still turns');
  const up = await operator({ back: false });
  assert.equal(up.windUp(0.2, 'none', { x: 5, y: 16 }), true);
  assert.equal(up.face.turning, false, 'straight above with no Back model draws the same model: no turn');
  assert.equal(up.settledFacing, 1);
});

test('facingDir: the 0.2-tile dead zone keeps the previous mirror sign', () => {
  assert.equal(facingDir(-1, 0, 1).sign, 3, 'left of the target: mirrored left');
  assert.equal(facingDir(1, 0, 3).sign, 1, 'right of the target: mirrored right');
  assert.equal(facingDir(0.1, -1, 3).sign, 3, 'mostly below, a hair to the right: the previous sign stays');
  assert.equal(facingDir(0.1, -1, 1).sign, 1);
});

test('markAreaAttacks marks one source hitting more than one distinct target in a batch', () => {
  const a = ['atk', 1, 2, 'none'], b = ['atk', 1, 3, 'none'], again = ['atk', 1, 2, 'none'];
  const single = ['atk', 9, 2, 'none'];
  const chain = ['atk', 1, 2, 'chain'];
  const out = new WeakSet();
  assert.equal(markAreaAttacks([a, b, again, single, chain], out), 3);
  assert.ok(out.has(a) && out.has(b) && out.has(again), 'the multi-target source is an area attack');
  assert.ok(!out.has(single), 'two hits on the same target stay a single-target attack');
  assert.ok(!out.has(chain), 'a chain bounce is not the attacker');

  const one = ['atk', 7, 2, 'none'];
  const out2 = new WeakSet();
  assert.equal(markAreaAttacks([one], out2), 0);
  assert.ok(!out2.has(one));
});

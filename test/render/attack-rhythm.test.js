// test/render/attack-rhythm.test.js — the rhythm wind-up (render/units.js `_predictWindUp`, owner 2026-10-16): the
// 'atk' event reaches the renderer only ~0.1–0.2 game s ahead (render/interp.js delay), shorter than an operator's
// wind-up clip (澄闪's Attack_Start is 0.167 clip s at ~0.17 game s; the sequence's strike is 0.6 game s after its
// start), so a unit attacking on its rhythm starts its sequence early — the wind-up `begin` then plays before the strike.
// The real 'atk' re-phases the SAME sequence (SpineActor.attack), so the drawn strike still lands with the damage.
//
// 澄闪 (char_377_gdglow): anims.attack = { begin: 'Attack_Start', loop: 'Attack', end: 'Attack_End' }
// (tools/assets/spine.mjs PREFAB_SPINE_ROLES, the client prefab's own table). Headless fake PIXI on the real manifest.

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { installFakePixi, fakeViewCtx } from './fakepixi.js';
import { presetCamera } from '../../public/js/render/projection.js';
import { spineEntry, hasBackSpine } from '../../public/js/assets.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const assets = JSON.parse(readFileSync(path.join(ROOT, 'data/assets.json'), 'utf8'));
const GDGLOW = 'char_377_gdglow';   // her attack IS the begin → loop → end sequence
const AMGOAT = 'char_180_amgoat';   // a plain Attack, no Begin: the loop's own pre-strike wind-up is predicted   // a plain `Attack`, no begin — nothing to predict

let fake, UnitView;
before(async () => {
  fake = installFakePixi();
  ({ UnitView } = await import('../../public/js/render/units.js'));
});
after(() => fake.restore());

const tick = () => new Promise((r) => setImmediate(r));
const cam = () => presetCamera('normal', { width: 1280, height: 720 });
function store() {
  const s = {
    picture: () => null, image: async () => null,
    hasBack: (id) => hasBackSpine(assets, id),
    spineEntry: (id, o) => spineEntry(assets, id, o),
    spine: { acquire: async (entry) => ({ animations: Object.keys(entry.animations || {}).map((name) => ({ name })) }), release() {} },
  };
  return s;
}
async function op(id, opts) {
  const ctx = fakeViewCtx(fake.P, { assets: store(), cam });
  const v = new UnitView(ctx, { id: 1, side: 'ally', kind: 'op', defId: id, spine: id, tier: 5, x: 5, y: 9, maxHp: 2657, dir: 'RIGHT' }, opts);
  await tick(); await tick();
  assert.ok(v.actor, 'Spine model built');
  return v;
}
const SAMPLE = { x: 5, y: 9, z: 0, hp: 2657, maxHp: 2657, sp: 0, spMax: 1, flags: 0, anim: 0 };
/** Advance `s` game seconds, syncing the sample (setting gameT) and updating each frame like render/app.js does. */
function run(v, seconds, t0 = 0) {
  const dt = 1 / 60;
  for (let t = t0; t < t0 + seconds - 1e-9; t += dt) {
    v.sync(SAMPLE, t + dt);
    v.update(dt, cam(), t);
  }
}

describe('the rhythm wind-up (render/units.js _predictWindUp)', () => {
  test('澄闪\'s attack clip really is the begin → loop → end sequence', () => {
    const at = assets.chars[GDGLOW].spine.front.anims.attack;
    assert.deepEqual(at, { begin: 'Attack_Start', loop: 'Attack', end: 'Attack_End' });
  });

  test('attackAhead reports the sequence and its speed only when there is a wind-up to show', async () => {
    const v = await op(GDGLOW);
    const seq = v.actor.attackAhead(1.5);
    assert.ok(seq && seq.bd > 0, 'the begin');
    // seqDur = 0.167 + 1.3 = 1.467, strikeSeq = 0.167 + 0.433 = 0.6; 1.5 s interval ⇒ ts 1 (clipPerAttack, room)
    assert.ok(Math.abs(seq.seqDur - 1.467) < 1e-6, `seqDur ${seq.seqDur}`);
    assert.ok(Math.abs(seq.strikeSeq - 0.6) < 1e-6, `strikeSeq ${seq.strikeSeq}`);
    assert.equal(seq.ts, 1);
    const plain = await op(AMGOAT);
    const loopSeq = plain.actor.attackAhead(1.5);
    assert.ok(loopSeq && loopSeq.bd === 0 && loopSeq.strikeSeq > 0, 'no Begin: predict the loop strike');
  });

  test('a rhythmically attacking unit starts its wind-up begin early; the real atk does not restart it', async () => {
    const v = await op(GDGLOW);
    v.lastAtk = 0; v.atkInterval = 1.5;
    // the predicted strike is 1.5, the sequence must start 0.6 game s before it (strikeSeq / ts) ⇒ 0.9
    run(v, 0.85);                                     // before the start: still resting
    assert.notEqual(v.actor.mode, 'attack', 'not wound up yet');
    run(v, 0.1, 0.85);                                // passes 0.9: the wind-up begins
    assert.equal(v.actor.mode, 'attack', 'the wind-up started from the rhythm');
    assert.equal(v.actor.current, 'Attack_Start', 'the wind-up BEGIN is what plays');
    assert.equal(v.actor.wound, true, 'and it is a wind-up (the strike is still ahead)');
    // the real 'atk' lands at the predicted strike: it re-phases this same sequence (no restart, no second wind-up)
    const before = v.actor.current;
    v.onAttack(null, 1.5, 'arrow');
    assert.equal(v.actor.mode, 'attack', 'still the same attack');
    assert.equal(v.actor.current, before, 'the clip is not restarted');
    assert.equal(v.actor.wound, false, 'the strike has landed (attack() consumed the wind-up)');
  });

  test('a stale rhythm stops predicting (a unit that stopped attacking does not keep winding up)', async () => {
    const v = await op(GDGLOW);
    v.lastAtk = 0; v.atkInterval = 1.5;
    run(v, 0.85);                                     // reaches the start window
    v.lastAtk = -5;                                   // the rhythm went stale
    const t = 0.85;
    v.sync(SAMPLE, t + 0.2);
    v.update(1 / 60, cam(), t);
    assert.notEqual(v.actor.mode, 'attack', 'no wind-up from a stale rhythm');
  });

  test('a loop-only attack also winds up from the rhythm (its pre-strike wind-up)', async () => {
    const v = await op(AMGOAT);
    v.lastAtk = 0; v.atkInterval = 1.5;
    run(v, 1.4);
    assert.equal(v.actor.mode, 'attack', 'the loop starts before its own strike frame');
  });

  test('an attack never ends in the same frame it starts: the strike keeps a visible tail', async () => {
    // A model whose OnAttack frame sits at the end of its loop had `seqDur - strikeSeq` = 0, so attack() set the window
    // to "now": the swing flashed for one frame and the model snapped back to idle (owner report 2026-10-27, reproduced
    // in a live solo battle as attack + attackEnd in the same frame). MIN_ATTACK_TAIL floors both paths.
    const v = await op(GDGLOW);
    v.onAttack(null, 1.0, 'arrow');                       // a late attack, no wind-up
    const late = v.actor.attackUntil - v.actor.clock;
    assert.ok(late >= 0.15 - 1e-9, `late attack window ${late}`);
    // and the wind-up path (a predicted swing whose attack never comes) is floored too
    const w = await op(GDGLOW);
    assert.equal(w.actor.windUp(w.atkInterval, 0.01), true, 'a last-moment wind-up still starts');
    const wound = w.actor.attackUntil - w.actor.clock;
    assert.ok(wound >= 0.15 - 1e-9, `wind-up attack window ${wound}`);
  });
});

// Owner reports 2026-11-28: transitions first felt stiff, then (after guessed real-second fades) soft. The official
// chararts SkeletonDataAssets settle it: defaultMix 0 for most models, with a few authored from -> to pairs in CLIP
// seconds (tools/assets/spine-mixes.json). Texas 0.2, Angel 0.2, Liskarm 0.1; everything else hard-cuts.
test('official mix tables: default 0, authored pairs in clip seconds', async () => {
  const plain = await op(AMGOAT);       // an operator with the official table, default 0
  assert.equal(plain.actor.mixTable?.default, 0);
  assert.equal(plain.actor.spine.stateData.defaultMix, 0);
  plain.actor.mode = 'base';
  plain.actor.attack(1.2, true);
  assert.equal(plain.actor.spine.state.tracks[0].mixDuration, 0, 'official default is a hard cut');

  const texas = await op('char_102_texas');
  const loop = texas.actor.roles.attack.loop;
  texas.actor.mode = 'base';
  texas.actor._play(loop, true);        // Idle -> Attack_Loop
  assert.equal(texas.actor.spine.state.tracks[0].mixDuration, 0.2);
  texas.actor._play('Idle', true);      // Attack_Loop -> Idle
  assert.equal(texas.actor.spine.state.tracks[0].mixDuration, 0.2);
  // official values are clip seconds, not real seconds: 2x playback does not double them
  texas.actor.rate = () => 2;
  texas.actor._play(loop, true);
  assert.equal(texas.actor.spine.state.tracks[0].mixDuration, 0.2);
  // an attack's End clip is not named in the table; its return to Idle uses the authored loop -> Idle pair
  assert.equal(texas.actor._officialMix('Attack_End', 'Idle'), 0.2);

  const angel = await op('char_103_angel');
  angel.actor.mode = 'base';
  angel.actor._play('Attack', false);   // Idle -> Attack
  assert.equal(angel.actor.spine.state.tracks[0].mixDuration, 0.2);

  const liskarm = await op('char_107_liskam');
  liskarm.actor.mode = 'base';
  liskarm.actor._play(liskarm.actor.roles.attack.loop, true);   // Idle -> Attack_Loop
  assert.equal(liskarm.actor.spine.state.tracks[0].mixDuration, 0.1);

  // a model with no official table keeps the renderer's real-second fallback
  const local = await op(AMGOAT);
  local.actor.mixTable = null;
  local.actor.mode = 'base';
  local.actor._play('Idle', true);
  assert.equal(local.actor.spine.state.tracks[0].mixDuration, 0.18);
});

test('a normal attack holds its strike frame for a couple of frames (contact accent)', async () => {
  // a swing that starts at its strike frame holds at once
  const v = await op(GDGLOW);
  v.ctx.settings.spineImpactAccents = true;
  v.actor.clipPerAttack = false;
  v.actor.mode = 'base';
  v.actor.attack(1.5);
  assert.ok(v.actor.hold > 0, 'the contact hold is armed');
  const track = () => v.actor.spine.state.tracks[0];
  track().trackTime = 0;
  v.actor.spine.update = (dt) => { track().trackTime += dt; };   // the fake skeleton only needs a clock here
  v.actor.update(0.005);
  assert.equal(track().trackTime, 0, 'the pose does not advance during the hold');
  v.actor.update(0.1);
  assert.ok(track().trackTime > 0, 'and it runs on after it');

  // a whole clip starting from its wind-up schedules the hold for the frame its OnAttack lands
  const a = await op(GDGLOW), b = await op(GDGLOW);
  for (const x of [a, b]) {
    x.ctx.settings.spineImpactAccents = true;
    x.actor.mode = 'base';
    x.actor.attack(1.5);
    x.actor.spine.update = (dt) => { x.actor.spine.state.tracks[0].trackTime += dt; };
  }
  assert.ok(b.actor.holdAt > b.actor.clock, 'the strike is ahead');
  a.actor.holdAt = null;                                // control: no contact hold
  a.actor.update(0.6); b.actor.update(0.6);
  const advanced = a.actor.spine.state.tracks[0].trackTime - b.actor.spine.state.tracks[0].trackTime;
  assert.ok(advanced >= 0.03 - 1e-6, `the hold removed ${advanced} clip s`);

  // the one-off cast (a bomb drop) has no rhythm and no hold
  const w = await op(GDGLOW);
  w.actor.attack(1.2, true);
  assert.equal(w.actor.hold, 0);
  assert.equal(w.actor.holdAt, null);
});

test('an operator\'s first attack after deployment starts its Attack_Begin wind-up', async () => {
  const v = await op(GDGLOW);
  v.atkInterval = 1;
  v.atkKnown = true;
  v.sync(SAMPLE, 1);
  assert.equal(v.lastAtk, 1, 'the deployment seeds the attack clock');
  v.sync(SAMPLE, 1.8);
  v._predictWindUp();
  assert.equal(v.actor.mode, 'attack');
  assert.equal(v.actor.current, 'Attack_Start', 'the wind-up begin, not a strike-frame start');
});

test('a prep piece never seeds or winds up an attack (no target on the prep board)', async () => {
  // Owner report 2026-11-30: deployed operators in the prep phase swung their attack clips with no enemy on the board.
  // A prep piece is a UnitView with `prep: true`; it has no battle rhythm, so deployment must not seed `lastAtk`.
  const v = await op(GDGLOW, { prep: true });
  v.atkInterval = 1;
  v.atkKnown = true;
  v.sync(SAMPLE, 1);
  assert.equal(v.lastAtk, -1, 'prep deployment does not seed the attack clock');
  v.sync(SAMPLE, 1.8);
  v._predictWindUp();
  assert.notEqual(v.actor.mode, 'attack', 'no predicted attack in prep');
  assert.equal(v.actor.current, 'Idle', 'the prep piece keeps its idle clip');
});

test('a battle deployment with no enemy in reach does not seed or wind up', async () => {
  // Owner report 2026-12-01: an operator deployed onto the battle board swung its attack clip once even with no enemy.
  // `sync` seeds the first attack clock only when `ctx.hasTarget` says an enemy is in reach.
  const v = await op(GDGLOW);
  v.ctx.hasTarget = () => false;
  v.atkInterval = 1;
  v.atkKnown = true;
  v.sync(SAMPLE, 1);
  assert.equal(v.lastAtk, -1, 'no seed without a target');
  v.sync(SAMPLE, 1.8);
  v._predictWindUp();
  assert.notEqual(v.actor.mode, 'attack', 'no predicted attack');
  assert.equal(v.actor.current, 'Idle', 'the operator keeps its idle clip');
  // once an enemy is in reach, the next sync seeds the clock and the first Begin can be predicted
  v.ctx.hasTarget = () => true;
  v.sync(SAMPLE, 2);
  assert.equal(v.lastAtk, 2, 'the first attack clock starts when a target is reachable');
});

test('official begin-once: later attacks skip Begin, and moving ends the engagement', async () => {
  const v = await op(GDGLOW);
  assert.equal(v.actor.beginOnce, true, 'operator normal attacks');
  v.actor.beginUsed = false;
  v.actor.mode = 'base'; v.actor.current = 'Idle'; v.actor.wound = false;
  assert.equal(v.actor.windUp(1.5, 0.2), true);
  assert.equal(v.actor.current, 'Attack_Start', 'the first attack leads with Begin');
  v.actor.beginUsed = true;
  v.actor.mode = 'base'; v.actor.current = 'Idle'; v.actor.wound = false;
  const ahead = v.actor.attackAhead(1.5);
  assert.ok(ahead && ahead.bd === 0, 'the loop strike is still predicted without Begin');
  assert.equal(v.actor.windUp(1.5, 0.2), true);
  assert.equal(v.actor.current, v.actor.roles.attack.loop, 'the next attack goes straight to the loop');
  v.actor.setBase('move');
  assert.equal(v.actor.beginUsed, false, 'moving starts a new engagement');
});
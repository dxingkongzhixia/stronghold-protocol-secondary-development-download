// Official chararts _animations.speed (public/js/render/spineAnimationSpeeds.js): a clip's timeScale is multiplied by
// it and its window is duration / speed (Slchan's Skill_Start / Skill_End are 2x in the client).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { installFakePixi } from './fakepixi.js';
import { SpineActor } from '../../public/js/render/spine.js';
import { spineEntry } from '../../public/js/assets.js';
import { spineAnimationSpeedFor, spineAnimationSpeedsFor } from '../../public/js/render/spineAnimationSpeeds.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const assets = JSON.parse(readFileSync(path.join(ROOT, 'data/assets.json'), 'utf8'));

let fake;
before(() => { fake = installFakePixi(); });
after(() => fake.restore());

test('the official base speeds are applied to timeScale and the window duration', () => {
  assert.equal(spineAnimationSpeedFor('char_173_slchan', 'Skill_Start'), 2);
  assert.equal(spineAnimationSpeedFor('char_173_slchan', 'Skill_End'), 2);
  assert.equal(spineAnimationSpeedFor('char_017_huang', 'Skill_2_Begin'), 1.75);
  assert.equal(spineAnimationSpeedFor('char_350_surtr', 'Skill_3_Loop'), 1.3);
  assert.equal(spineAnimationSpeedFor('char_173_slchan', 'Idle'), 1);

  const entry = spineEntry(assets, 'char_173_slchan', { back: false });
  entry.animationSpeeds = spineAnimationSpeedsFor(entry && 'char_173_slchan');
  const data = { animations: Object.keys(entry.animations || {}).map((name) => ({ name })) };
  const a = new SpineActor(data, entry);
  a.setSkillIndex(1);
  const raw = a.dur('Skill_Start');
  a._play('Skill_Start', false);
  assert.equal(a.spine.state.tracks[0].timeScale, 2, 'the 2x clip plays at twice its authored speed');
  a.setSkill(true);
  assert.equal(a.mode, 'skillBegin');
  assert.equal(a.current, 'Skill_Start');
  assert.ok(Math.abs((a.skillBeginUntil - a.clock) - raw / 2) < 1e-9, 'the window uses duration / speed');
});

test('an official pre-delay waits before the wind-up and still starts it', () => {
  const entry = {
    animations: { Idle: 1, Attack_Start: 0.3, Attack: 1, Attack_End: 0.3 },
    hits: { Attack: [0.5] },
    pacing: { preDelay: 0.2, maxScale: 1 },
    anims: {
      idle: 'Idle', deploy: 'Idle', die: null, move: null, stun: null,
      attack: { begin: 'Attack_Start', loop: 'Attack', end: 'Attack_End' },
    },
  };
  const a = new SpineActor({ animations: Object.keys(entry.animations).map((name) => ({ name })) }, entry);
  a.clipPerAttack = true;
  // seqDur 1.3, strikeSeq 0.8, ts 1.3 / 2 = 0.65 -> window 1.23; pre 0.2 -> starts at lead <= 1.03
  assert.equal(a.windUp(2, 1.23), false, 'too early: the official pre-delay has not elapsed');
  assert.equal(a.windUp(2, 0.59), true, 'the wind-up starts after the pre-delay');
  assert.equal(a.current, 'Attack_Start');

  a.skillPreDelays = { Skill: 0.3 };
  a.skillOn = true;
  assert.equal(a._attackPreDelay({ loop: 'Skill' }), 0.3, 'a skill attack uses its own pre-delay');
  assert.equal(a._attackPreDelay({ loop: 'Attack' }), 0.2, 'a normal attack falls back to the normal pre-delay');

});

test('FROM_ANIMATION / SPECIFIED skill attacks play at their own speed', () => {
  const entry = {
    animations: { Idle: 1, Skill: 1 },
    hits: { Skill: [0.5] },
    skillTimeModes: { Skill: 1 },
    anims: {
      idle: 'Idle', deploy: 'Idle', die: null, move: null, stun: null,
      attack: { begin: null, loop: 'Skill', end: null },
    },
  };
  const a = new SpineActor({ animations: Object.keys(entry.animations).map((name) => ({ name })) }, entry);
  a.clipPerAttack = true;
  a.skillOn = true;
  a.strike = { begin: null, loop: 'Skill', end: null };
  assert.equal(a._attackTimeMode(a._attackClip()), 1);
  a.attack(2);
  assert.equal(a.spine.state.tracks[0].timeScale, 1, 'not compressed over the 2 s interval');
});

test('a fast Attack_Begin shortens the attack sequence and its start offset', () => {
  const entry = {
    animations: { Idle: 1, Attack_Start: 2, Attack: 1, Attack_End: 0.5 },
    hits: { Attack: [0.5] },
    animationSpeeds: { Attack_Start: 2 },
    anims: {
      idle: 'Idle', deploy: 'Idle', die: null, move: null, stun: null,
      attack: { begin: 'Attack_Start', loop: 'Attack', end: 'Attack_End' },
    },
  };
  const a = new SpineActor({ animations: Object.keys(entry.animations).map((name) => ({ name })) }, entry);
  a.clipPerAttack = true;
  const seq = a._attackSeq(a.roles.attack);
  assert.equal(seq.bd, 1, '2 s begin at 2x');
  assert.equal(seq.seqDur, 2);
  assert.equal(seq.strikeSeq, 1.5);
});

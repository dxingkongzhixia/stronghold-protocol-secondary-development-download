// Enemy skill slots from the upstream PREFAB_SPINE_ROLES (public/js/render/spineEnemySkills.js): the web skeletons'
// Skill_n names do not mean slot n-1, so the renderer carries the official prefab table.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { installFakePixi } from './fakepixi.js';
import { SpineActor } from '../../public/js/render/spine.js';
import { spineEntry } from '../../public/js/assets.js';
import { SPINE_ENEMY_SKILLS, enemySkillsFor } from '../../public/js/render/spineEnemySkills.js';
import { enemySkillsAutoFor, SPINE_ENEMY_SKILLS_AUTO } from '../../public/js/render/spineEnemySkillsAuto.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const assets = JSON.parse(readFileSync(path.join(ROOT, 'data/assets.json'), 'utf8'));

let fake;
before(() => { fake = installFakePixi(); });
after(() => fake.restore());

function actor(id) {
  const entry = spineEntry(assets, id, { back: false });
  entry.enemySkills = enemySkillsFor(id);
  const data = { animations: Object.keys(entry.animations || {}).map((name) => ({ name })) };
  return new SpineActor(data, entry);
}

test('the enemy skill table covers the official prefab slots', () => {
  assert.equal(Object.keys(SPINE_ENEMY_SKILLS).length, 12);
  assert.equal(SPINE_ENEMY_SKILLS.enemy_1516_jakill.skills[0].strike, true);
  assert.equal(SPINE_ENEMY_SKILLS.enemy_1511_mdrock.skills[0].loop, 'Skill_2');
  assert.equal(SPINE_ENEMY_SKILLS.enemy_1517_xi.skills[1].begin, 'Skill_02_Begin');
});

test('an enemy cast selects its official skill slot clip', () => {
  const md = actor('enemy_1511_mdrock');
  md.setSkillIndex(0);
  md.setSkill(true);
  assert.equal(md.roles.skill.loop, 'Skill_2');
  assert.equal(md.current, 'Skill_2');

  const xi = actor('enemy_1517_xi');
  xi.setSkillIndex(1);
  xi.setSkill(true);
  assert.equal(xi.roles.skill.loop, 'Skill_02_Loop');
  assert.equal(xi.current, 'Skill_02_Begin');
});

test('prefab animation overrides fill skills with no animKey (begin / loop / end)', () => {
  const triple = (id, slot = 0) => {
    const s = enemySkillsAutoFor(id).skills[slot];
    return [s.begin, s.loop, s.end];
  };
  assert.deepEqual(triple('enemy_1404_msnip'), ['Skill_Begin', 'Skill_Loop', 'Skill_End']);
  assert.deepEqual(triple('enemy_1275_dwlock_2'), ['Skill_Begin', 'Skill_Loop', 'Skill_End']);
  assert.deepEqual(triple('enemy_10042_prtrop'), ['Skill_Begin', 'Skill_Loop', 'Skill_End'], 'sub-ability suffixes combine');
  assert.deepEqual(triple('enemy_10098_crhro'), ['Skill_1_Begin', 'Skill_1_Loop', 'Skill_1_End']);
  assert.deepEqual(triple('enemy_10144_xdelk_2'), ['Skill_Begin', 'Skill_Idle', 'Skill_End']);
  assert.deepEqual(triple('enemy_9017_achunt_2', 1), ['Skill_2_Begin', 'Skill_2_Loop', 'Skill_2_End']);
  assert.deepEqual(triple('enemy_1535_wlfmster', 0), ['B_Skill_Begin', 'B_Skill_Loop', 'B_Skill_End']);
  assert.deepEqual(triple('enemy_1535_wlfmster', 1), ['A_Skill_Begin', 'A_Skill_Loop', 'A_Skill_End']);
});

test('enemy skill timeMode / preDelay reach the actor', () => {
  const ms = actor('enemy_1404_msnip');
  ms.entry.enemySkills = enemySkillsAutoFor('enemy_1404_msnip');
  ms.setSkillIndex(0);
  ms.setSkill(true);
  assert.equal(ms._attackTimeMode(ms.roles.skill), 2, 'SPECIFIED plays at its own speed');
  assert.equal(ms._attackPreDelay(ms.roles.skill), 0);

  const dw = actor('enemy_1275_dwlock_2');
  dw.entry.enemySkills = enemySkillsAutoFor('enemy_1275_dwlock_2');
  dw.setSkillIndex(0);
  dw.setSkill(true);
  assert.ok(Math.abs(dw._attackPreDelay(dw.roles.skill) - 0.6) < 1e-6);
});

test('waitForAttackEvent=false uses the ability preDelay when the skeleton names no hit', () => {
  const a = actor('enemy_10081_mpplai');
  const role = enemySkillsAutoFor('enemy_10081_mpplai').skills[0];
  assert.equal(role.wait, 0);
  assert.equal(role.preDelay, 2);
  assert.equal(a._hitTime(role.loop, 10, role), 2, 'no OnAttack event: the official wind-up delay is the strike');
});

test('the official clip loop flag is carried: held triples loop, one-shots do not', () => {
  for (const [id, entry] of Object.entries(SPINE_ENEMY_SKILLS_AUTO)) {
    for (const [slot, role] of Object.entries(entry.skills)) {
      if (role.begin || role.end) assert.equal(role.loops, 1, `${id} slot ${slot}: a held triple needs loop=1`);
      else assert.equal(role.loops, 0, `${id} slot ${slot}: a loop-only one-shot must not hold`);
    }
  }
});

test('a one-shot loop flag never enters the held-loop path', () => {
  const mk = (loops) => {
    const v = actor('enemy_1404_msnip');
    v.entry.enemySkills = {
      skills: { 0: { begin: 'Skill_Begin', loop: 'Skill_Loop', end: 'Skill_End', index: 0, loops } },
    };
    v.setSkillIndex(0);
    v.setSkill(true);
    return v;
  };
  assert.equal(mk(0)._skillLoopHeld(), false);
  assert.equal(mk(1)._skillLoopHeld(), true);
});

test('the auto table fills the remaining prefab slots, hardcoded entries win', () => {
  assert.equal(enemySkillsAutoFor('enemy_1183_mlasrt').skills[0].loop, 'Skill');
  assert.equal(enemySkillsFor('enemy_1516_jakill').skills[0].strike, true, 'the hardcoded strike entry is kept');
  const v = actor('enemy_1183_mlasrt');
  v.entry.enemySkills = enemySkillsAutoFor('enemy_1183_mlasrt');
  v.setSkillIndex(0);
  v.setSkill(true);
  assert.equal(v.roles.skill.loop, 'Skill');
});

test('prefab anim keys resolve to the official clip, not the key name', () => {
  // char_... style keys are not always clip names: the skeleton has no `Skill` clip for these two.
  assert.equal(enemySkillsAutoFor('enemy_10065_ftzlc').skills[0].loop, '1to2');
  assert.equal(enemySkillsAutoFor('enemy_10141_xdpeng_2').skills[0].loop, 'Die_3');
  // a selectable group's children name the clip when the group node itself carries no animKey.
  assert.equal(enemySkillsAutoFor('enemy_9032_aclionk').skills[1].loop, 'Skill_2');
  assert.equal(enemySkillsAutoFor('enemy_9032_aclionk').skills[2].loop, 'Skill_2');
  assert.equal(enemySkillsAutoFor('enemy_1272_nhtank').skills[0].loop, 'Attack');
});

test('missing enemy ids and missing clips fall back safely', () => {
  assert.equal(enemySkillsFor('enemy_does_not_exist'), null);
  const md = actor('enemy_1511_mdrock');
  md.entry.enemySkills = { skills: { 99: { begin: null, loop: 'Missing_Clip', end: null, index: 99, idle: null } } };
  md.setSkillIndex(99);
  assert.notEqual(md.roles.skill?.loop, 'Missing_Clip');
});

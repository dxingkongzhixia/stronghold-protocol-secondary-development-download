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
import { SPINE_ENEMY_SKILLS_AUTO, enemySkillsAutoFor } from '../../public/js/render/spineEnemySkillsAuto.js';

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

test('the auto table fills the remaining prefab slots, hardcoded entries win', () => {
  assert.equal(Object.keys(SPINE_ENEMY_SKILLS_AUTO).length, 59);
  assert.equal(enemySkillsAutoFor('enemy_1183_mlasrt').skills[0].loop, 'Skill');
  assert.equal(enemySkillsFor('enemy_1516_jakill').skills[0].strike, true, 'the hardcoded strike entry is kept');
  const v = actor('enemy_1183_mlasrt');
  v.entry.enemySkills = enemySkillsAutoFor('enemy_1183_mlasrt');
  v.setSkillIndex(0);
  v.setSkill(true);
  assert.equal(v.roles.skill.loop, 'Skill');
});

test('missing enemy ids and missing clips fall back safely', () => {
  assert.equal(enemySkillsFor('enemy_does_not_exist'), null);
  const md = actor('enemy_1511_mdrock');
  md.entry.enemySkills = { skills: { 99: { begin: null, loop: 'Missing_Clip', end: null, index: 99, idle: null } } };
  md.setSkillIndex(99);
  assert.notEqual(md.roles.skill?.loop, 'Missing_Clip');
});

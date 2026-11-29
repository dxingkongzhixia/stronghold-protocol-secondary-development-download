// The official chararts _animations Attack role overrides (public/js/render/spineRoleData.js): clips the generic
// resolver missed (e.g. 斯卡蒂 Attack_Begin/Attack_End, 陈 Attack_Pre).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { installFakePixi } from './fakepixi.js';
import { SpineActor } from '../../public/js/render/spine.js';
import { spineEntry } from '../../public/js/assets.js';
import { SPINE_ROLE_OVERRIDES, spineRoleOverrideFor } from '../../public/js/render/spineRoleData.js';
import { spineTransitionRolesFor } from '../../public/js/render/spineTransitionRoles.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const assets = JSON.parse(readFileSync(path.join(ROOT, 'data/assets.json'), 'utf8'));
const source = JSON.parse(readFileSync(path.join(ROOT, 'tools/assets/spine-roles-ab.json'), 'utf8'));

let fake;
before(() => { fake = installFakePixi(); });
after(() => fake.restore());

test('the official Attack roles are applied only when the skeleton has the clip', () => {
  assert.equal(Object.keys(SPINE_ROLE_OVERRIDES).length, 193);
  assert.deepEqual(Object.keys(source.models).sort(), Object.keys(SPINE_ROLE_OVERRIDES).sort());
  assert.equal(spineRoleOverrideFor('char_263_skadi').begin, 'Attack_Begin');
  assert.equal(spineRoleOverrideFor('char_263_skadi').end, 'Attack_End');
  assert.equal(spineRoleOverrideFor('char_010_chen').begin, 'Attack_Pre');
  assert.equal(spineRoleOverrideFor('char_1014_nearl2').loop, 'Attack_Loop');

  const entry = spineEntry(assets, 'char_263_skadi', { back: false });
  entry.roleOverride = spineRoleOverrideFor('char_263_skadi');
  const data = { animations: Object.keys(entry.animations || {}).map((name) => ({ name })) };
  const a = new SpineActor(data, entry);
  assert.equal(a.roles.attack.begin, 'Attack_Begin');
  assert.equal(a.roles.attack.end, 'Attack_End');
  assert.equal(a.has('Attack_Begin'), true);
  a.setSkillIndex(0);
  assert.equal(a.roles.attack.begin, 'Attack_Begin', 'the override survives _applyRoles');
});

test('a _mixSettings transition clip fills a missing attack begin/end', () => {
  const entry = spineEntry(assets, 'char_1046_sbell2', { back: false });
  entry.transitionRoles = spineTransitionRolesFor('char_1046_sbell2');
  const data = { animations: Object.keys(entry.animations || {}).map((name) => ({ name })) };
  const a = new SpineActor(data, entry);
  assert.equal(a.roles.attack.begin, 'Skill_2_Begin');
  assert.equal(a.roles.attack.end, 'Skill_2_End');

  // a rule that names a different end than the manifest: the official mix clip wins (when the skeleton has it)
  const tk = spineEntry(assets, 'char_486_takila', { back: false });
  tk.transitionRoles = spineTransitionRolesFor('char_486_takila');
  const tkData = { animations: Object.keys(tk.animations || {}).map((name) => ({ name })) };
  const tkActor = new SpineActor(tkData, tk);
  tkActor.setSkillIndex(1);
  assert.equal(tkActor.roles.skill.end, 'Skill_1_End');

  // a rule naming a clip the skeleton does not have is ignored (Lmlee's Skill_End)
  const lm = spineEntry(assets, 'char_322_lmlee', { back: false });
  lm.transitionRoles = { skills: { 2: { end: 'Skill_End' } } };
  const lmData = { animations: Object.keys(lm.animations || {}).map((name) => ({ name })) };
  const lmActor = new SpineActor(lmData, lm);
  lmActor.setSkillIndex(2);
  assert.equal(lmActor.roles.skill.end, 'Skill_3_End');
});

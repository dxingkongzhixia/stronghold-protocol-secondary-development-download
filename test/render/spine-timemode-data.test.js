// The generated official skill _timeMode table (public/js/render/spineSkillTimeModes.js): 1 FROM_ANIMATION,
// 2 SPECIFIED. 0 FROM_ATTACK_SPEED is omitted.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SPINE_SKILL_TIME_MODES, spineSkillTimeModeFor } from '../../public/js/render/spineSkillTimeModes.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const source = JSON.parse(readFileSync(path.join(ROOT, 'tools/assets/spine-skill-timemodes.json'), 'utf8'));

test('the skill timeMode table is the client extraction', () => {
  assert.equal(Object.keys(SPINE_SKILL_TIME_MODES).length, 13);
  assert.deepEqual(Object.keys(source.models).sort(), Object.keys(SPINE_SKILL_TIME_MODES).sort());
  assert.equal(spineSkillTimeModeFor('char_1043_leizi2', 'Skill_1_Begin'), 2);
  assert.equal(spineSkillTimeModeFor('char_1015_aglna2', 'Skill_1_End'), 1);
  assert.equal(spineSkillTimeModeFor('char_1043_leizi2', 'Skill_2_Loop'), 0, 'FROM_ATTACK_SPEED is the default');
});

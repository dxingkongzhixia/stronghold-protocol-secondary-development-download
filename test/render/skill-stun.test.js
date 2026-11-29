// A held begin/loop/end skill turned on during a stun: Begin cannot play under the stun, so it plays when the stun
// ends (upstream mainline's skillBeginPending; render/spine.js setSkill / _leaveStun).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { installFakePixi } from './fakepixi.js';
import { SpineActor } from '../../public/js/render/spine.js';
import { spineEntry } from '../../public/js/assets.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const assets = JSON.parse(readFileSync(path.join(ROOT, 'data/assets.json'), 'utf8'));
const ID = 'char_128_plosis';   // skill = Skill_Start -> Skill_Loop -> Skill_End, no own idle: a held loop

let fake;
before(() => { fake = installFakePixi(); });
after(() => fake.restore());

test('a held skill turned on during a stun plays Begin when the stun ends', () => {
  const entry = spineEntry(assets, ID, { back: false });
  assert.ok(entry?.anims?.skill?.begin, 'the model has a begin clip');
  const data = { animations: Object.keys(entry.animations || {}).map((name) => ({ name })) };
  const a = new SpineActor(data, entry);
  a._enterStun();
  assert.equal(a.mode, 'stun');
  a.setSkill(true);
  assert.equal(a.skillBeginPending, true, 'Begin waits for the stun to end');
  a._leaveStun();
  assert.equal(a.mode, 'skillBegin');
  assert.equal(a.current, entry.anims.skill.begin, 'the Begin clip plays once the stun is gone');
});

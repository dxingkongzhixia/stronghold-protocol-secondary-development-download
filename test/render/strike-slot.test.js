// An attack-class skill's `strike` slot (render/spineStrikeSlots.js + UnitView.onCast): the next attack plays the slot's
// clip in place of the normal attack clip. The manifest has no skills map for these enemies; the renderer carries the
// upstream mainline's three official entries.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { installFakePixi, fakeViewCtx } from './fakepixi.js';
import { presetCamera } from '../../public/js/render/projection.js';
import { spineEntry, hasBackSpine } from '../../public/js/assets.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const assets = JSON.parse(readFileSync(path.join(ROOT, 'data/assets.json'), 'utf8'));
const ID = 'enemy_1516_jakill';

let fake, UnitView;
before(async () => {
  fake = installFakePixi();
  ({ UnitView } = await import('../../public/js/render/units.js'));
});
after(() => fake.restore());

const tick = () => new Promise((r) => setImmediate(r));
const cam = () => presetCamera('normal', { width: 1280, height: 720 });
function store() {
  return {
    picture: () => null, image: async () => null,
    hasBack: (id) => hasBackSpine(assets, id),
    spineEntry: (id, o) => spineEntry(assets, id, o),
    spine: { acquire: async (entry) => ({ animations: Object.keys(entry.animations || {}).map((name) => ({ name })) }), release() {} },
  };
}
async function enemy() {
  const ctx = fakeViewCtx(fake.P, { assets: store(), cam });
  const v = new UnitView(ctx, { id: 7, side: 'enemy', kind: 'enemy', defId: ID, spine: ID, x: 5, y: 9, maxHp: 1000 });
  await tick(); await tick();
  assert.ok(v.actor, 'Spine model built');
  return v;
}

test('a strike-slot cast makes the next attack play the slot clip', async () => {
  const v = await enemy();
  assert.deepEqual(v.actor.entry.strikeSlots, { 0: 'C1_Skill', 1: 'C2_Skill' });
  v.onCast(0, 10, null);
  assert.equal(v._strikeClip(0)?.loop, 'C1_Skill');
  v.onAttack(null, 10.1, 'none');
  assert.equal(v.actor.strike?.loop, 'C1_Skill', 'the actor swapped the attack clip');
  assert.equal(v.actor._attackClip().loop, 'C1_Skill');
});

test('an attack-turn cast uses the strike slot too, and a plain attack does not', async () => {
  const v = await enemy();
  assert.equal(v._turnClip(0, 1)?.loop, 'C1_Skill');
  v.onAttack(null, 20, 'none');
  assert.equal(v.actor.strike, null, 'no cast: the normal attack clip');
  assert.equal(v.actor._attackClip().loop, 'C1_Attack');
});

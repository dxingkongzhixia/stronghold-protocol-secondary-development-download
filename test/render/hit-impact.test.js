// test/render/hit-impact.test.js — the blow's presentation feedback (owner 2026-11-28: the animations no longer read
// stiff but "have no official power, feel limp"). A hit flashes, pushes the model a few pixels away from its author
// (render only: tile / HP bar / sim position unchanged), and the attacker's pose pops at its OnAttack frame.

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
const GDGLOW = 'char_377_gdglow';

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
async function op(id, x = 5) {
  const ctx = fakeViewCtx(fake.P, { assets: store(), cam });
  const v = new UnitView(ctx, { id: 1, side: 'ally', kind: 'op', defId: id, spine: id, tier: 5, x, y: 9, maxHp: 1000, dir: 'RIGHT' });
  await tick(); await tick();
  assert.ok(v.actor, 'Spine model built');
  return v;
}
const SAMPLE = { x: 5, y: 9, z: 0, hp: 1000, maxHp: 1000, sp: 0, spMax: 1, flags: 0, anim: 0 };

describe('hit impact feedback', () => {
  test('a hit flashes and pushes away from its author, scaled by the damage', async () => {
    const v = await op(GDGLOW);
    v.ctx.settings.spineImpactAccents = true;
    const src = { x: 3, y: 9 };                         // the attacker is to the LEFT: the push goes right
    v.onHit(src, 20);
    assert.equal(v.flash, 1);
    assert.equal(v.recoil, 1);
    assert.ok(v.recoilDir.x > 0.99 && Math.abs(v.recoilDir.y) < 1e-6, `dir ${v.recoilDir.x},${v.recoilDir.y}`);
    const small = v.recoilK;
    v.onHit(src, 500);                                  // half the HP: a heavier push, capped
    assert.ok(v.recoilK > small, 'a bigger hit pushes harder');
    assert.ok(v.recoilK <= 0.1, `cap ${v.recoilK}`);
    // the push decays and never moves the unit's own position
    v.recoilDir.x = 1; v.recoil = 1; v.recoilK = 0.08;
    v.sync(SAMPLE, 1);
    v.update(1 / 60, cam(), 1);
    assert.ok(v.recoil < 1 && v.recoil > 0, 'decaying');
    assert.equal(v.x, 5);
  });

  test('the impact accents are off by default (official base)', async () => {
    const v = await op(GDGLOW);
    v.onHit({ x: 3, y: 9 }, 20);
    assert.equal(v.flash, 1);
    assert.equal(v.recoil, 0, 'no pushback unless enabled');
    v.sync(SAMPLE, 1);
    v.onAttack(null, 1, 'arrow');
    assert.equal(v.strike, 0, 'no pose pop unless enabled');
  });

  test('a source-less hit (a DoT / aura tick) only flashes', async () => {
    const v = await op(GDGLOW);
    v.ctx.settings.spineImpactAccents = true;
    v.onHit(null, 30);
    assert.equal(v.flash, 1);
    assert.equal(v.recoil, 0);
  });

  test('the attacker pops at its OnAttack frame and settles', async () => {
    const v = await op(GDGLOW);
    v.ctx.settings.spineImpactAccents = true;
    v.sync(SAMPLE, 1);
    assert.equal(v.strike, 0);
    v.onAttack(null, 1, 'arrow');
    assert.equal(v.strike, 1, 'the pose pop starts at the swing');
    v.update(1 / 60, cam(), 1);
    assert.ok(v.body.scale.x > 1, 'the model pops out');
    assert.ok(v.body.scale.y < 1, 'and squashes, feet planted');
    for (let i = 0; i < 20; i++) v.update(1 / 60, cam(), 1 + i / 60);
    assert.equal(v.strike, 0);
    assert.equal(v.body.scale.x, 1);
    assert.equal(v.body.scale.y, 1);
  });

  test('an enemy gets the heavier push, an operator the lighter one', async () => {
    const ally = await op(GDGLOW);
    ally.ctx.settings.spineImpactAccents = true;
    ally.onHit({ x: 3, y: 9 }, 0);
    const ctx = fakeViewCtx(fake.P, { assets: store(), cam });
    ctx.settings.spineImpactAccents = true;
    const enemy = new UnitView(ctx, { id: 2, side: 'enemy', kind: 'enemy', defId: 'enemy_1000_gopro', spine: 'enemy_1000_gopro', x: 8, y: 9, maxHp: 1000 });
    enemy.onHit({ x: 3, y: 9 }, 0);
    assert.ok(enemy.recoilK > ally.recoilK, `enemy ${enemy.recoilK} vs ally ${ally.recoilK}`);
  });
});

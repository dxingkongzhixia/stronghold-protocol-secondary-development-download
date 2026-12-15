// test/render/vfx-element.test.js — an element gauge fill / burst plays the client's own element effect keys
// (index.generic.element / elementBurst, tools/local-extract/fx.py FX_GENERIC): wiring.damage takes the official hit on
// the unit (so app.js suppresses the procedural spark) and wiring.simFx('burst', …) the official explosion. No PIXI:
// the two methods are exercised on a prototype with a recording `playOn`.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { FxWiring } from '../../public/js/render/vfx/wiring.js';
import { fxSpec, FX_KINDS } from '../../public/js/render/fx/kinds.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const INDEX = path.join(ROOT, 'public/assets/local/fx/index.json');

function wiring(generic) {
  const calls = [];
  const w = Object.create(FxWiring.prototype);
  w.ofx = { active: true, time: 0 };
  w.idx = { generic };
  w.view = (id) => (id === 7 ? { id, x: 3, y: 4, z: 0 } : null);
  w.playOn = (key, v, o) => { calls.push({ key, v, o }); return { key }; };
  // the rest of damage()'s path (used only when no element key matches): a hit that owns no effect
  w._pending = () => null; w._inAir = () => false; w.arrived = new Map(); w.pendingHit = new Map();
  w.skills = { trigger() {}, seen() { return false; }, auraHit() { return false; } };
  w.funnels = { damage() { return false; } };
  return { w, calls };
}

test('an element gauge fill plays the official element hit; HP damage keeps the normal path', () => {
  const { w, calls } = wiring({ element: { burn: 'common_firedamage_hit', neural: 'common_darkdamage_hit' } });
  const target = { id: 7, x: 3, y: 4 };
  assert.equal(w.damage(target, 'burn', null, 0), true);
  assert.deepEqual(calls.map((c) => c.key), ['common_firedamage_hit']);
  assert.equal(calls[0].v, target, 'the element hit is anchored on the unit');
  // an element with no official key falls through (the procedural draw stays)
  const no = wiring({ element: {} });
  assert.equal(no.w.damage(target, 'erosion', null, 0), false);
  assert.equal(no.calls.length, 0);
});

test('an element burst plays the official explosion (or the element hit when the build has no explosion key)', () => {
  const { w, calls } = wiring({
    element: { burn: 'common_firedamage_hit', erosion: 'common_waterdamage_hit' },
    elementBurst: { erosion: 'common_waterelementexplosion' },
  });
  assert.equal(w.simFx('burst', 3, 4, { element: 'erosion', id: 7 }), true);
  assert.deepEqual(calls.map((c) => c.key), ['common_waterelementexplosion']);
  assert.equal(calls[0].o.follow, true, 'on a live unit the effect follows it');
  // no burst key for burn: the gauge fill's hit key is the fallback. Non-erosion bursts keep the official hit prefab
  // AND let the procedural per-element burst overlay play (false = procedural layer not suppressed); only erosion's
  // official water explosion replaces the procedural one.
  assert.equal(w.simFx('burst', 3, 4, { element: 'burn', id: 7 }), false);
  assert.deepEqual(calls.map((c) => c.key), ['common_waterelementexplosion', 'common_firedamage_hit']);
  // a position without a view still plays (a unit that left the snapshot)
  assert.equal(w.simFx('burst', 9, 9, { element: 'erosion' }), true);
  assert.equal(calls[2].v.x, 9);
});

test('the extracted generic status table keeps the official freeze / stealth loops', { skip: !existsSync(INDEX) }, () => {
  const idx = JSON.parse(readFileSync(INDEX, 'utf8'));
  assert.equal(idx.generic.status.freeze, 'buff_autochess_frozen');
  assert.ok(idx.prefabs.buff_autochess_frozen, 'the frozen loop prefab');
  assert.equal(idx.generic.status.stealth, 'common_stealth');
  assert.ok(idx.prefabs.common_stealth, 'the 隐匿 loop prefab');
  assert.equal(idx.generic.status.camou, 'common_buff_micai_01');
  assert.ok(idx.prefabs.common_buff_micai_01, 'the 迷彩 loop prefab');
  assert.equal(idx.generic.element.burn, 'common_firedamage_hit');
  assert.ok(idx.prefabs.common_firedamage_hit);
});
test('a burst carries the official element colours and the burst-only flag', () => {
  assert.equal(FX_KINDS.burst.burst, true);
  const colors = { burn: 0xff4901, neural: 0x00ffd8, erosion: 0x3da1ff, apoptosis: 0x9c8fb0, necrosis: 0x9c8fb0 };
  for (const [element, c] of Object.entries(colors)) {
    const spec = fxSpec('burst', { element });
    assert.equal(spec.a, 'element', element);
    assert.equal(spec.burst, true, element);
    assert.equal(spec.c, c, element);
  }
});

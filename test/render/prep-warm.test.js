// test/render/prep-warm.test.js — render/prepWarm.js: the prep-time warming of the next round's enemy skeletons is
// display-only, one model per turn, deduped, and stops with the view. (The battle-start measurement is in
// docs/PERFORMANCE.md §5.4.)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  warmPreviewSpines, shopSpineKeys, shopSpineOffers, createShopWarm, SHOP_WARM_DELAY_MS, SHOP_WARM_EVERY_MS,
} from '../../public/js/render/prepWarm.js';

const flush = async () => { await Promise.resolve(); await Promise.resolve(); };

test('dedupes enemy keys and skeletons, one model per turn', async () => {
  const tasks = [];
  const acquired = [];
  const released = [];
  const entries = { a: { skel: 's1' }, b: { skel: 's2' }, c: { skel: 's2' }, d: { skel: 's3' } };
  const n = warmPreviewSpines([{ enemyKey: 'a' }, { enemyKey: 'a' }, { enemyKey: 'b' }, { enemyKey: 'c' }, { enemyKey: 'd' }], {
    spineEntry: (k) => entries[k],
    acquire: (e) => { acquired.push(e.skel); return Promise.resolve(); },
    release: (e) => released.push(e.skel),
    schedule: (fn) => { tasks.push(fn); },
  });
  assert.equal(n, 3, 'three distinct skeletons');
  assert.deepEqual(acquired, ['s1'], 'the first model starts at once');
  await flush();
  assert.deepEqual(released, ['s1'], 'acquire is paired with release');
  while (tasks.length) tasks.shift()();
  assert.deepEqual(acquired, ['s1', 's2', 's3']);
});

test('skips keys with no entry, a throwing resolver and a model without a skeleton', () => {
  const acquired = [];
  const n = warmPreviewSpines([{ enemyKey: 'missing' }, { enemyKey: 'boom' }, { enemyKey: 'noskel' }, { enemyKey: 'ok' }, null, { nope: 1 }], {
    spineEntry: (k) => {
      if (k === 'boom') throw new Error('no manifest');
      if (k === 'missing') return null;
      return k === 'noskel' ? { atlas: 'a' } : { skel: k };
    },
    acquire: (e) => { acquired.push(e.skel); return Promise.resolve(); },
    release: () => {},
    schedule: () => {},
  });
  assert.equal(n, 1);
  assert.deepEqual(acquired, ['ok']);
});

test('shopSpineKeys: live chess offer operator models, deduped, skipping sold slots and items', () => {
  const recs = {
    a: { charId: 'char_a', assets: { spine: 'char_a' } },
    b: { charId: 'char_b', assets: { spine: 'char_b' } },
    c: { charId: 'char_c', assets: { spine: 'char_c_skin' } },
    d: { charId: 'char_a', assets: {} },
  };
  const keys = shopSpineKeys({
    slots: [
      { kind: 'chess', id: 'a' }, { kind: 'item', id: 'i1' }, null,
      { kind: 'chess', id: 'b', sold: true }, { kind: 'chess', id: 'c' }, { kind: 'chess', id: 'd' },
      { kind: 'chess', id: 'missing' },
    ],
    rewardOffer: { slots: [{ kind: 'chess', id: 'b' }, { kind: 'item', id: 'i2' }] },
  }, (id) => recs[id]);
  assert.deepEqual(keys, ['char_a', 'char_c_skin', 'char_b']);
  assert.deepEqual(shopSpineKeys(null, () => null), []);
  assert.deepEqual(shopSpineKeys({ slots: [{ kind: 'chess', id: 'boom' }] }, () => { throw new Error('bad'); }), []);
});

test('shopSpineOffers: resolves the record actually drawn (stand-in / DIY) and the worn skin, deduped by model', () => {
  const recs = {
    a: { charId: 'char_a', assets: { spine: 'char_a' } },
    b: { charId: 'char_b', assets: { spine: 'char_b' } },
    c: { charId: 'char_c', assets: { spine: 'char_c' } },
  };
  const models = shopSpineOffers({
    slots: [
      { kind: 'chess', id: 'a' }, { kind: 'chess', id: 'b' }, { kind: 'chess', id: 'c' },
      { kind: 'item', id: 'i1' }, { kind: 'chess', id: 'a', sold: true },
      { kind: 'chess', id: 'b' }, // same model + same skin as both slots above in this map: deduped
    ],
    rewardOffer: { slots: [{ kind: 'chess', id: 'c' }] },
  }, (id) => recs[id], (id) => {
    if (id === 'a') return { spine: 'char_a_standin', skin: null }; // 补位: the stand-in's own model
    if (id === 'b') return { spine: 'char_b', skin: 'char_b@skin1' }; // 自选 + worn skin: the skin's skeleton
    if (id === 'c') return 'char_c'; // string return = plain spine, no skin
    return null;
  });
  assert.deepEqual(models, [
    { spine: 'char_a_standin', skin: null },
    { spine: 'char_b', skin: 'char_b@skin1' },
    { spine: 'char_c', skin: null },
  ]);
  // no resolver / throwing resolver falls back to the chess record's own model
  assert.deepEqual(shopSpineOffers({ slots: [{ kind: 'chess', id: 'a' }] }, (id) => recs[id]), [{ spine: 'char_a', skin: null }]);
  assert.deepEqual(shopSpineOffers({ slots: [{ kind: 'chess', id: 'a' }] }, (id) => recs[id], () => { throw new Error('x'); }), [{ spine: 'char_a', skin: null }]);
});

test('warmPreviewSpines hands the entry its skin and dedupes by skeleton, not by key', () => {
  const tasks = [];
  const asked = [];
  const acquired = [];
  const entries = {
    'char_a|': { skel: 'a-default' },
    'char_a|skin1': { skel: 'a-skin1' },
    'char_a|skin2': { skel: 'a-skin1' }, // an art-only / alias skin resolves to the same skeleton
  };
  const n = warmPreviewSpines([
    { enemyKey: 'char_a' }, { enemyKey: 'char_a', skin: 'skin1' }, { enemyKey: 'char_a', skin: 'skin2' },
  ], {
    spineEntry: (k, o) => { asked.push([k, o]); return entries[`${k}|${o?.skin || ''}`]; },
    acquire: (e) => { acquired.push(e.skel); return Promise.resolve(); },
    release: () => {},
    schedule: (fn) => { tasks.push(fn); },
  });
  assert.deepEqual(asked, [['char_a', undefined], ['char_a', { skin: 'skin1' }], ['char_a', { skin: 'skin2' }]]);
  assert.equal(n, 2, 'skin1 and skin2 share one skeleton');
  while (tasks.length) tasks.shift()();
  assert.deepEqual(acquired, ['a-default', 'a-skin1']);
});

test('createShopWarm: starts shortly after a shop change, one model per step, supersedes a stale pass', async () => {
  const tasks = [];
  const acquired = [];
  const released = [];
  const ready = new Set();
  const schedule = (fn, ms) => { tasks.push({ fn, ms }); return tasks.length; };
  const cancel = () => {};
  const deps = {
    modelsOf: (shop) => shop.models,
    spineEntry: (id, o) => ({ skel: `${id}${o?.skin ? '@' + o.skin : ''}` }),
    acquire: (e) => { acquired.push(e.skel); ready.add(e.skel); return Promise.resolve(); },
    release: (e) => released.push(e.skel),
    peek: (e) => ready.has(e.skel),
    schedule, cancel,
  };
  const warm = createShopWarm(deps);
  const A = { models: [{ spine: 'a', skin: null }, { spine: 'b', skin: 's1' }, { spine: 'c', skin: null }] };
  assert.equal(warm.update(A), true);
  assert.equal(warm.pending(), true);
  assert.equal(tasks[0].ms, SHOP_WARM_DELAY_MS, 'starts after the short settle delay');
  assert.deepEqual(acquired, [], 'nothing loads before the delay');
  tasks.shift().fn();
  assert.deepEqual(acquired, ['a']);
  assert.equal(tasks[0].ms, SHOP_WARM_EVERY_MS, 'one model per step');
  tasks.shift().fn();
  assert.deepEqual(acquired, ['a', 'b@s1'], 'the skin entry is warmed');
  // a refresh while the pass is still walking replaces the offer list: the old pending step is cancelled / ignored
  const B = { models: [{ spine: 'x', skin: null }] };
  const stale = tasks.shift();
  assert.equal(warm.update(B), true);
  stale.fn();
  assert.deepEqual(acquired, ['a', 'b@s1'], 'the cancelled pass never warms c');
  tasks.shift().fn();
  assert.deepEqual(acquired, ['a', 'b@s1', 'x']);
  await flush();
  assert.deepEqual(released, ['a', 'b@s1', 'x']);
  // same offers: no new pass while everything is cached; an empty shop schedules nothing
  assert.equal(warm.update(B), false);
  assert.equal(warm.update({ models: [] }), false);
  assert.equal(tasks.length, 0);
  // dispose stops a pending pass
  assert.equal(warm.update(A), true);
  const pending = tasks.shift();
  warm.dispose();
  pending.fn();
  assert.deepEqual(acquired, ['a', 'b@s1', 'x'], 'nothing loads after dispose');
});

test('createShopWarm: re-warms the same offers only after the LRU dropped one, and not while a warm is in flight', async () => {
  const tasks = [];
  const acquired = [];
  const ready = new Set();
  let resolveLoad = null;
  const warm = createShopWarm({
    modelsOf: (shop) => shop.models,
    spineEntry: (id) => ({ skel: id }),
    acquire: (e) => { acquired.push(e.skel); if (!resolveLoad) { ready.add(e.skel); return Promise.resolve(); } return new Promise((r) => { resolveLoad = () => { ready.add(e.skel); r(); }; }); },
    release: () => {},
    peek: (e) => ready.has(e.skel),
    schedule: (fn) => { tasks.push(fn); return tasks.length; },
    cancel: () => {},
  });
  const shop = { models: [{ spine: 'a', skin: null }] };
  assert.equal(warm.update(shop), true);
  tasks.shift()();
  await flush();
  assert.equal(warm.update(shop), false, 'cached: no re-warm');
  ready.delete('a'); // idle LRU eviction during a long prep
  assert.equal(warm.update(shop), true, 'evicted: warmed again from the same offers');
  // while that load is in flight, repeated state ticks do not stack more passes
  resolveLoad = () => {};
  tasks.shift()();
  assert.equal(warm.update(shop), false);
  assert.deepEqual(acquired, ['a', 'a']);
});

test('stops once the view is gone and when the list is empty', () => {
  const tasks = [];
  let alive = true;
  const acquired = [];
  const deps = {
    spineEntry: (k) => ({ skel: k }),
    acquire: (e) => { acquired.push(e.skel); return Promise.resolve(); },
    release: () => {},
    schedule: (fn) => { tasks.push(fn); },
    alive: () => alive,
  };
  assert.equal(warmPreviewSpines([], deps), 0);
  assert.equal(warmPreviewSpines(null, deps), 0);
  assert.equal(acquired.length, 0);
  const n = warmPreviewSpines([{ enemyKey: 'a' }, { enemyKey: 'b' }], deps);
  assert.equal(n, 2);
  alive = false;
  while (tasks.length) tasks.shift()();
  assert.deepEqual(acquired, ['a'], 'the second model never starts after destroy');
});

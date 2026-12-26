// test/render/prep-warm.test.js — render/prepWarm.js: the prep-time warming of the next round's enemy skeletons is
// display-only, one model per turn, deduped, and stops with the view. (The battle-start measurement is in
// docs/PERFORMANCE.md §5.4.)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { warmPreviewSpines, shopSpineKeys } from '../../public/js/render/prepWarm.js';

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

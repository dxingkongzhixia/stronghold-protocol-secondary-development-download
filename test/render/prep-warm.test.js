// test/render/prep-warm.test.js — render/prepWarm.js: the prep-time warming of the next round's enemy skeletons is
// display-only, one model per turn, deduped, and stops with the view. (The battle-start measurement is in
// docs/PERFORMANCE.md §5.4.)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { warmPreviewSpines, carriedBattleIds } from '../../public/js/render/prepWarm.js';

const flush = async () => { await Promise.resolve(); await Promise.resolve(); };

test('carriedBattleIds pairs prep piece uids with the battle unit ids', () => {
  assert.deepEqual([...carriedBattleIds(new Set([11, 12]), [
    { id: 1, uid: 11 }, { id: 2, uid: 12 }, { id: 3 }, { id: 4, uid: 99 },
  ])].sort(), [1, 2], 'id is the sim sequence, uid the piece');
  assert.equal(carriedBattleIds(new Set([11]), [{ id: 1 }]), null, 'no match');
  assert.equal(carriedBattleIds(new Set(), [{ id: 1, uid: 11 }]), null, 'nothing stood in prep');
  assert.equal(carriedBattleIds(null, [{ id: 1, uid: 11 }]), null);
  assert.equal(carriedBattleIds(new Set([11]), null), null);
});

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

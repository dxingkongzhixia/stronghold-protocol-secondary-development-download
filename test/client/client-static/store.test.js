// Split from test/client/client-static/ (2026-12-12): store.

import { test, describe, assert , mod } from './harness.js';

describe('store.js', () => {
  test('createStore get/set/patch/subscribe', async () => {
    const { createStore } = await mod('store.js');
    const s = createStore({ a: 1, nested: { x: 1, y: 2 } });
    const seen = [];
    const off = s.subscribe((st, prev) => seen.push([st.a, prev.a]));
    s.set({ a: 2 });
    s.set((st) => ({ a: st.a + 1 }));
    s.patch('nested', { y: 5 });
    assert.deepEqual(s.get().nested, { x: 1, y: 5 });
    s.set(null); // ignored
    off();
    s.set({ a: 99 });
    assert.deepEqual(seen, [[2, 1], [3, 2], [3, 3]]);
    s.reset();
    assert.equal(s.get().a, 1);
  });

  test('a throwing listener does not break others', async () => {
    const { createStore } = await mod('store.js');
    const s = createStore({ v: 0 });
    let ok = 0;
    const orig = console.error;
    console.error = () => {};
    try {
      s.subscribe(() => { throw new Error('boom'); });
      s.subscribe(() => { ok++; });
      s.set({ v: 1 });
    } finally { console.error = orig; }
    assert.equal(ok, 1);
  });

  test('shallowEqual', async () => {
    const { shallowEqual } = await mod('store.js');
    assert.ok(shallowEqual({ a: 1, b: 'x' }, { a: 1, b: 'x' }));
    assert.ok(!shallowEqual({ a: 1 }, { a: 1, b: 2 }));
    assert.ok(!shallowEqual({ a: {} }, { a: {} }));
    assert.ok(shallowEqual([1, 2], [1, 2]));
    assert.ok(!shallowEqual([1], { 0: 1 }));
    assert.ok(shallowEqual(null, null));
    assert.ok(!shallowEqual(null, {}));
  });

  test('selectRoute', async () => {
    const { selectRoute } = await mod('store.js');
    const base = { session: { entered: true }, room: null, match: { public: null } };
    assert.equal(selectRoute({ ...base, session: { entered: false } }), 'title');
    assert.equal(selectRoute(base), 'lobby');
    assert.equal(selectRoute({ ...base, room: { code: 'ABCD' } }), 'room');
    assert.equal(selectRoute({ ...base, room: { code: 'ABCD', inMatch: true } }), 'game');
    assert.equal(selectRoute({ ...base, room: { code: 'ABCD' }, match: { public: { phase: 'PREP' } } }), 'game');
    assert.equal(selectRoute({ ...base, room: { code: 'ABCD' }, match: { public: { phase: 'LOBBY' } } }), 'room');
    assert.equal(selectRoute(undefined), 'title');
  });

  test('serverNow applies the clock offset', async () => {
    const { store, serverNow } = await mod('store.js');
    store.set({ clock: { offset: 5000, rtt: 10, synced: true } });
    const d = serverNow() - Date.now();
    assert.ok(d >= 4990 && d <= 5010, `offset applied (${d})`);
    store.set({ clock: { offset: NaN } });
    assert.ok(Math.abs(serverNow() - Date.now()) < 50, 'NaN offset ignored');
    store.set({ clock: { offset: 0, rtt: null, synced: false } });
  });
});

// ---- unit: net --------------------------------------------------------------------------------------------

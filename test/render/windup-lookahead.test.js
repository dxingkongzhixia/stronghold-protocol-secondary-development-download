// render/app/windup.js: the attack look-ahead reads a tick's casts and rate changes before it winds an attack up.
// A strike-slot cast in the attack's own tick passes its slot; an attack-turn cast winds its own clip; the interval
// is the last ['rate'] at or before the attack.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createWindUpLookahead } from '../../public/js/render/app/windup.js';

function interp(events) {
  return {
    forEachUpcoming(start, end, cb) {
      for (const [e, t] of events) if (t > start && t <= end) cb(e, t);
    },
  };
}

test('an attack uses the cast of its tick and the last rate before it', () => {
  const calls = [];
  const target = { id: 2 };
  const v = {
    actor: { windSkip: 0.3, windCastLeft: 1.4 },
    windUp(...args) { calls.push(['windUp', ...args]); return true; },
  };
  const views = new Map([[1, v], [2, target]]);
  const look = createWindUpLookahead({ views, woundUp: new WeakSet(), castStart: (...a) => calls.push(['castStart', ...a]) });
  const atk = ['atk', 1, 2, 'arrow'];
  look.run(interp([
    [['rate', 1, 0.9], 10.05],
    [['cast', 1, 0], 10.1],
    [atk, 10.1],
  ]), 10);
  assert.equal(calls[0][0], 'windUp');
  assert.ok(Math.abs(calls[0][1] - 0.1) < 1e-9);
  assert.equal(calls[0][2], 'arrow');
  assert.equal(calls[0][3], target);
  assert.equal(calls[0][4], 0);
  assert.equal(calls[0][5], 0.9);
  assert.equal(calls[1][0], 'castStart');
  assert.equal(calls[1][3], 'arrow');
  assert.equal(calls[1][4].skip, 0.3);
  assert.equal(calls[1][4].left, 1.4);
});

test('an attack-turn cast winds its own clip, and a wound attack is not wound twice', () => {
  const calls = [];
  const v = {
    windUp() { calls.push(['windUp']); return true; },
    windUpCast(...args) { calls.push(['windUpCast', ...args]); return true; },
    actor: {},
  };
  const look = createWindUpLookahead({ views: new Map([[1, v]]), woundUp: new WeakSet(), castStart() {} });
  const cast = ['cast', 1, 0, 1.5, 1];
  look.run(interp([[cast, 10.2]]), 10);
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0], 'windUpCast');
  assert.ok(Math.abs(calls[0][1] - 0.2) < 1e-9);
  assert.equal(calls[0][2], 0);
  assert.equal(calls[0][3], 1);

  const atk = ['atk', 1, 1, 'none'];
  const wound = new WeakSet([atk]);
  const look2 = createWindUpLookahead({ views: new Map([[1, v]]), woundUp: wound, castStart() {} });
  look2.run(interp([[atk, 10.2]]), 10);
  assert.equal(calls.length, 1, 'the already-wound attack is skipped');
});

// diag-net-gap helpers: real-outcome comparison and per-game slicing of the concatenated teacher arrays.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compareOutcome, sliceSteps } from '../../training/parity/diag-net-gap.mjs';

test('compareOutcome matches the common real fields and reports fa/hc/hidSum/win differences', () => {
  const a = { win: false, hid: false, hcl: false, fa: 0.7078, hc: 0, hidSum: 352, dead: false, round: 14, faSec: 140, faRem: 0, hcSec: null, hcRem: null, faLp: 20, lvl: 6 };
  const b = { ...a, fa: 0.70781, hidSum: 352.00001, faLp: 999, lvl: 1 };
  assert.deepEqual(compareOutcome(a, b), { match: true, diffs: [] }, 'within 1e-4 and Rust-only fields ignored');
  const bad = { ...a, fa: 0.9143, hidSum: 352.5, win: true };
  const r = compareOutcome(a, bad);
  assert.equal(r.match, false);
  assert.deepEqual(r.diffs.map((d) => d.key).sort(), ['fa', 'hidSum', 'win']);
  assert.deepEqual(r.diffs.find((d) => d.key === 'fa'), { key: 'fa', js: 0.7078, rust: 0.9143 });
});

test('sliceSteps extracts one game tokens/candidates/actions from concatenated teacher arrays', () => {
  const ti = new Int16Array(12 * 5), tf = new Float32Array(32 * 5), cp = new Int16Array(2 * 5), ct = new Uint8Array(5), a = new Int16Array(4), round = new Int16Array(4), lg = new Float32Array(5);
  for (let t = 0; t < 5; t++) { ti[t * 12] = t; tf[t * 32] = t + 0.5; cp[t * 2] = t; ct[t] = t; lg[t] = t; }
  for (let s = 0; s < 4; s++) { a[s] = s; round[s] = s + 1; }
  const steps = {
    tn: Uint8Array.from([1, 2, 1, 1]), kc: Int32Array.from([1, 2, 2, 0]), ti, tf, cp, ct,
    cA: new Uint16Array(5), cB: new Uint16Array(5), cI: new Uint16Array(5), cY: new Uint8Array(5),
    a, round, lg,
  };
  // game 0: steps 0..1, tokens 0..2 (3), candidates 0..2 (3); game 1: steps 2..3, tokens 3..4 (2), candidates 3..4 (2)
  const g0 = sliceSteps(steps, { start: 0, n: 2, kstart: 0, k: 3 });
  assert.deepEqual([...g0.tn], [1, 2]);
  assert.deepEqual([...g0.ti.filter((_, i) => i % 12 === 0)], [0, 1, 2]);
  assert.deepEqual([...g0.ct], [0, 1, 2]);
  assert.deepEqual([...g0.a], [0, 1]);
  assert.deepEqual([...g0.round], [1, 2]);
  const g1 = sliceSteps(steps, { start: 2, n: 2, kstart: 3, k: 2 });
  assert.deepEqual([...g1.tn], [1, 1]);
  assert.deepEqual([...g1.ti.filter((_, i) => i % 12 === 0)], [3, 4]);
  assert.deepEqual([...g1.ct], [3, 4]);
  assert.deepEqual([...g1.cp], [3, 0, 4, 0], 'candidates 3..4 keep their pointers');
  assert.deepEqual([...g1.a], [2, 3]);
  assert.deepEqual([...g1.lg], [3, 4]);
});

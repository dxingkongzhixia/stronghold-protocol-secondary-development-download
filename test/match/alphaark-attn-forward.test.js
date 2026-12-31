// Regression: the optimized attention economy forward (packed linear panels + per-net scratch buffers) must reproduce
// the pre-optimization forward bit-for-bit on the stored golden outputs (test/fixtures/alphaark-attn-golden.json).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const MODEL = path.join(ROOT, 'training', 'models', 'aligned', 'act3autochess-v3_1_1');

function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
}

/** Deterministic inputs for one case: tokens (econ-shaped token types), candidates and optional pool features. */
function makeCase(A, NET, seed, n, K, { tp = false } = {}) {
  const r = rng(seed);
  const ti = new Int16Array(n * A.TI), tf = new Float32Array(n * A.TF);
  const types = [0, 1, 4];
  for (let t = 0; t < n; t++) {
    const ty = t === 0 ? 0 : types[1 + Math.floor(r() * 2)];
    ti[t * A.TI] = ty;
    for (let c = 1; c < A.TI; c++) {
      const o = NET.off[ty][c];
      if (o < 0) continue;
      r();   // one draw per active column, matching the fixture generator
      if (ty === 1 && c === 1) ti[t * A.TI + c] = Math.floor(r() * 312) + 1;
      else if (ty === 1 && c >= 2 && c <= 4) ti[t * A.TI + c] = r() < 0.5 ? 0 : Math.floor(r() * 220) + 1;
      else if (ty === 4 && c === 1) ti[t * A.TI + c] = Math.floor(r() * 220) + 1;
      else if (ty === 0 && c <= 5) ti[t * A.TI + c] = Math.floor(r() * 10);
      else ti[t * A.TI + c] = r() < 0.3 ? 0 : Math.floor(r() * 6) + 1;
    }
    for (let c = 0; c < A.TF; c++) tf[t * A.TF + c] = r() < 0.25 ? 0 : (r() * 2 - 0.5) + (c % 7 === 0 ? 1 : 0);
  }
  const ptr = [], cands = [];
  for (let j = 0; j < K; j++) {
    const p0 = r() < 0.2 ? -1 : Math.floor(r() * n), p1 = r() < 0.5 ? -1 : Math.floor(r() * n);
    ptr.push([p0, p1]);
    cands.push({
      t: Math.floor(r() * 16),
      A: r() < 0.1 ? 0 : Math.floor(r() * 311) + 1,
      B: r() < 0.6 ? 0 : Math.floor(r() * 311) + 1,
      I: r() < 0.7 ? 0 : Math.floor(r() * 219) + 1,
      Y: Math.floor(r() * 64),
      dyn: Array.from({ length: NET.dynW }, () => (r() < 0.3 ? 0 : (r() * 4 - 1))),
    });
  }
  const tpv = tp ? Float32Array.from({ length: n }, () => r()) : null;
  return { ti, tf, ptr, cands, tp: tpv };
}

const CASES = [
  [1, 12, 1, false],
  [2, 40, 20, false],
  [3, 58, 47, true],
  [4, 70, 60, true],
  [5, 30, 0, false],
  [6, 100, 120, false],
];

test('attention forward matches the stored golden logits/value bit-for-bit across token counts, candidates and pool features', async () => {
  const A = await import(pathToFileURL(path.join(ROOT, 'server', 'ai', 'alphaark', 'econ', 'full', 'attn', 'attn.mjs')).href);
  const NET = A.loadAttn(MODEL);
  const golden = JSON.parse(fs.readFileSync(path.join(ROOT, 'test', 'fixtures', 'alphaark-attn-golden.json'), 'utf8'));
  assert.equal(golden.length, CASES.length);
  // Call the same net repeatedly (different sizes grow/shrink the scratch buffers) and interleave cases.
  for (let round = 0; round < 2; round++) {
    for (let i = 0; i < CASES.length; i++) {
      const [seed, n, K, tp] = CASES[i], g = golden[i];
      const c = makeCase(A, NET, seed, n, K, { tp });
      const out = A.forward(NET, c.ti, c.tf, c.ptr, c.cands, c.tp);
      assert.equal(out.logits.length, g.logits.length, `${g.name} logits length`);
      for (let k = 0; k < g.logits.length; k++) assert.ok(Object.is(out.logits[k], g.logits[k]), `${g.name} logit ${k}: ${out.logits[k]} vs ${g.logits[k]}`);
      assert.ok(Object.is(out.value, g.value), `${g.name} value: ${out.value} vs ${g.value}`);
    }
  }
});

test('attention forward keeps the exact golden outputs when called after a larger case (scratch reuse)', async () => {
  const A = await import(pathToFileURL(path.join(ROOT, 'server', 'ai', 'alphaark', 'econ', 'full', 'attn', 'attn.mjs')).href);
  const NET = A.loadAttn(MODEL);
  const golden = JSON.parse(fs.readFileSync(path.join(ROOT, 'test', 'fixtures', 'alphaark-attn-golden.json'), 'utf8'));
  const big = CASES[5], small = CASES[1];
  const cb = makeCase(A, NET, big[0], big[1], big[2], { tp: big[3] });
  A.forward(NET, cb.ti, cb.tf, cb.ptr, cb.cands, cb.tp);
  const cs = makeCase(A, NET, small[0], small[1], small[2], { tp: small[3] });
  const out = A.forward(NET, cs.ti, cs.tf, cs.ptr, cs.cands, cs.tp);
  const g = golden[1];
  for (let k = 0; k < g.logits.length; k++) assert.ok(Object.is(out.logits[k], g.logits[k]), `logit ${k}`);
  assert.ok(Object.is(out.value, g.value), 'value');
  // The returned logits buffer is the caller's: a later forward must not overwrite it.
  const snapshot = Array.from(out.logits);
  A.forward(NET, cb.ti, cb.tf, cb.ptr, cb.cands, cb.tp);
  assert.deepEqual(Array.from(out.logits), snapshot);
});

test('attention forward rejects candidates with too few dyn features', async () => {
  const A = await import(pathToFileURL(path.join(ROOT, 'server', 'ai', 'alphaark', 'econ', 'full', 'attn', 'attn.mjs')).href);
  const NET = A.loadAttn(MODEL);
  const c = makeCase(A, NET, 1, 12, 1);
  c.cands[0].dyn = c.cands[0].dyn.slice(0, 3);
  assert.throws(() => A.forward(NET, c.ti, c.tf, c.ptr, c.cands, c.tp), /dyn features/);
});

// The render resolution policy (public/js/render/app/host.js): a phone / tablet at high quality keeps its own DPR, and
// a 2×+ desktop keeps its own DPR up to 3; the adaptive load scale never drops a high-DPI canvas below 0.8 (the
// "blurry operators" the owner reported on a phone and again on a high-DPI desktop: 0.55 × 2/3 = a 1.1/1.65× buffer).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { qualityResolution, loadRenderScale } from '../../public/js/render/app/host.js';

test('qualityResolution: a high-DPI canvas keeps its device DPR (up to 3 desktop, 4 touch), 1× desktops keep 2', () => {
  assert.equal(qualityResolution('high', true, 3), 3, 'a 3× phone is not upscaled from a 2× buffer');
  assert.equal(qualityResolution('high', true, 3.5), 3.5, '3.5× phones too');
  assert.equal(qualityResolution('high', true, 4.5), 4, 'absurd DPRs stay capped at 4');
  assert.equal(qualityResolution('high', false, 3), 3, 'a 3× desktop keeps its DPR');
  assert.equal(qualityResolution('high', false, 2.5), 2.5);
  assert.equal(qualityResolution('high', false, 2), 2, 'a 2× desktop keeps the 2 cap');
  assert.equal(qualityResolution('high', false, 1), 2, 'a 1× desktop keeps the quality table (min with DPR is 1)');
  assert.equal(qualityResolution('medium', true, 3), 1.5, 'the quality choice still wins');
  assert.equal(qualityResolution('low', true, 3), 1);
  assert.equal(qualityResolution('weird', false, 3), 2, 'unknown quality → the default cap');
});

test('loadRenderScale: a scaled display keeps a 0.8 floor, a 1× desktop keeps the old table', () => {
  assert.deepEqual([0, 1, 2, 3].map((l) => loadRenderScale(l, true, 3)), [1, 0.9, 0.82, 0.8]);
  assert.deepEqual([0, 1, 2, 3].map((l) => loadRenderScale(l, false, 1.5)), [1, 0.9, 0.82, 0.8]);
  assert.deepEqual([0, 1, 2, 3].map((l) => loadRenderScale(l, false, 2)), [1, 0.9, 0.82, 0.8]);
  assert.deepEqual([0, 1, 2, 3].map((l) => loadRenderScale(l, false, 3)), [1, 0.9, 0.82, 0.8]);
  assert.deepEqual([0, 1, 2, 3].map((l) => loadRenderScale(l, false, 1)), [1, 0.82, 0.68, 0.55]);
  // the worst scaled-display case renders at least 1.2× CSS pixels (1.1× before the fix); the 1× case is 1:1
  const worst = qualityResolution('high', false, 1.5) * loadRenderScale(3, false, 1.5);
  assert.ok(worst >= 1.2, `worst scaled resolution ${worst}`);
});

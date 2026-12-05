// test/ui/band-aim.test.js — the pure helpers behind 规程's active band-skill drag (public/js/ui/bandAim.js):
// the aiming curve from the button to the pointer and the point-in-tile test used to resolve a map tile.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AIM_STEP, aimPath, insidePoly } from '../../public/js/ui/bandAim.js';

const close = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${a} ≈ ${b}`);

test('aimPath: [] when the pointer is still on the button', () => {
  assert.deepEqual(aimPath(10, 10, 10, 10), []);
  assert.deepEqual(aimPath(10, 10, 14, 13), []);
});

test('aimPath: one chevron every AIM_STEP, the last exactly on the pointer', () => {
  const pts = aimPath(0, 0, 100, 0);
  assert.equal(pts.length, Math.max(2, Math.round(100 / AIM_STEP)));
  const last = pts.at(-1);
  close(last.x, 100, 1e-9);
  close(last.y, 0, 1e-9);
  for (const p of pts) assert.ok(Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.a));
});

test('aimPath: bows up-screen for a flat drag and points along the curve', () => {
  const pts = aimPath(0, 0, 100, 0);
  for (const p of pts) assert.ok(p.y <= 0, 'above the straight line');
  // the tangent at the end points from the control point to the target: downward-right on the way back to y=0
  assert.ok(Math.sin(pts.at(-1).a) > 0);
});

test('aimPath: a short drag still yields two chevrons, a long one stays under the 160 px bow cap', () => {
  assert.equal(aimPath(0, 0, 0, 9).length, 2);
  const pts = aimPath(0, 0, 0, 1000);
  assert.equal(pts.length, Math.round(1000 / AIM_STEP));
  const mid = pts[Math.floor(pts.length / 2)];
  assert.ok(Math.abs(mid.x) <= 160.0001, `bow ${mid.x}`);
});

test('insidePoly: corners and edges of a screen tile', () => {
  const poly = [[0, 0], [10, 0], [10, 10], [0, 10]];
  assert.equal(insidePoly(5, 5, poly), true);
  assert.equal(insidePoly(-1, 5, poly), false);
  assert.equal(insidePoly(11, 5, poly), false);
  assert.equal(insidePoly(5, -1, poly), false);
  assert.equal(insidePoly(5, 11, poly), false);
});

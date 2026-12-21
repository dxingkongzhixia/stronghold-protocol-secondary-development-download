import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { normalizeMotion } from '../../shared/waveMotion.js';
import { normalizeRoute } from '../../server/sim/simdata.js';
import { routeByMotion } from '../../server/match/waves.js';

test('normalizeMotion maps numeric and string wave motions', () => {
  assert.equal(normalizeMotion(0), 'WALK');
  assert.equal(normalizeMotion(1), 'FLY');
  assert.equal(normalizeMotion(2), 'E_NUM');
  assert.equal(normalizeMotion('0'), 'WALK');
  assert.equal(normalizeMotion('1'), 'FLY');
  assert.equal(normalizeMotion('2'), 'E_NUM');
  assert.equal(normalizeMotion('walk'), 'WALK');
  assert.equal(normalizeMotion('FLY'), 'FLY');
  assert.equal(normalizeMotion('E_NUM'), 'E_NUM');
  assert.equal(normalizeMotion(undefined, 'E_NUM'), 'E_NUM');
  assert.equal(normalizeMotion(null), 'WALK');
});

test('normalizeRoute keeps numeric semantics and E_NUM', () => {
  const r = (motion) => normalizeRoute({ motion, start: [0, 1], end: [0, 2], checkpoints: [] });
  assert.equal(r(0).motion, 'WALK');
  assert.equal(r(1).motion, 'FLY');
  assert.equal(r(2).motion, 'E_NUM');
  assert.equal(r('1').motion, 'FLY');
  assert.equal(r('E_NUM').motion, 'E_NUM');
});

test('routeByMotion treats numeric FLY as flying and numeric ground/E_NUM as ground', () => {
  const routes = [
    { motion: 0, end: [1, 2] },
    { motion: 1, end: [1, 18] },
    { motion: 2, end: [1, 18] },
  ];
  assert.equal(routeByMotion(routes, true), 1);
  assert.equal(routeByMotion(routes, false), 0);
  assert.equal(routeByMotion([{ motion: 1, end: [1, 2] }, { motion: 0, end: [2, 4] }], true), 0);
  assert.equal(routeByMotion([{ motion: 1, end: [1, 18] }, { motion: 0, end: [2, 4] }], false), 1);
});

test('native fork V3_1_1 waves normalize numeric routes without changing data files', () => {
  const file = new URL('../../data/versions/act3autochess-v3_1_1/waves.json', import.meta.url);
  const waves = JSON.parse(fs.readFileSync(file, 'utf8'));
  // a native boss wave with numeric motion 0/1: the routes normalize to WALK/FLY, not all WALK
  const w = waves.act3autochess_h07_04;
  const motions = w.routes.map((r) => normalizeRoute(r).motion);
  assert.ok(motions.includes('FLY'));
  assert.ok(motions.every((m) => m === 'WALK' || m === 'FLY' || m === 'E_NUM'));
});

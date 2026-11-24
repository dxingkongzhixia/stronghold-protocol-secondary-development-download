// The act3 map system is isolated: only a stage with `layout: 'multiRegion'` + `regions` may use the native 36×55
// atlas. Every default (盟约) / act1 stage and every stage without that marker must stay on the legacy 19×21 path
// (owner 2026-11-24, docs/UPSTREAM-REGULATION.md §0.1).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isMultiRegionStage, resolveStageRegion, stageBattleRect } from '../../shared/stageRegions.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (p) => JSON.parse(readFileSync(path.join(ROOT, p), 'utf8'));

test('legacy stages are never multi-region: no layout/regions, no region resolution', () => {
  const stages = read('data/stages.json');
  for (const [id, s] of Object.entries(stages)) {
    assert.equal(s.layout, undefined, `${id}: no multiRegion layout`);
    assert.equal(s.regions, undefined, `${id}: no regions`);
    assert.equal(isMultiRegionStage(s), false, `${id}: legacy`);
    assert.equal(resolveStageRegion(s, { seat: 0 }), null, `${id}: no native region`);
    assert.equal(resolveStageRegion(s, { seat: 0, kind: 'boss', side: 'R' }), null, `${id}: no native boss region`);
  }
});

test('a version stage may opt in, but a legacy version stage stays legacy', () => {
  for (const dir of ['data/versions/act3autochess-v3_1/stages.json', 'data/versions/act2autochess-v2_1/stages.json']) {
    let stages;
    try { stages = read(dir); } catch { continue; }
    for (const [id, s] of Object.entries(stages)) {
      if (s.layout !== 'multiRegion') {
        assert.equal(isMultiRegionStage(s), false, `${id}: no marker → legacy`);
        assert.equal(resolveStageRegion(s, { seat: 0 }), null, `${id}: legacy resolution`);
        continue;
      }
      assert.ok(Array.isArray(s.regions) && s.regions.length > 0, `${id}: regions`);
      assert.ok(s.regions.every((r) => r && typeof r.id === 'string' && r.battleRect), `${id}: region shape`);
      assert.ok(isMultiRegionStage(s), `${id}: native`);
      // a native stage must resolve a normal region for seat 0, and its battle rect must stay on the atlas
      const normal = resolveStageRegion(s, { seat: 0 });
      assert.ok(normal, `${id}: seat 0 normal region`);
      const rect = stageBattleRect(s, [{ seat: 0 }], 'normal');
      assert.ok(rect && rect.r1 >= rect.r0 && rect.c1 >= rect.c0, `${id}: battle rect`);
    }
  }
});

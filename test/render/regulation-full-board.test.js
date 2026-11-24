// 规程's native maps are the 36×55 multi-region atlas: every region carries its own battle / deploy rect and hand /
// temp rows, and the preview pen is derived from the region's source crop (no custom enemy_place_rect, no legacy 19×21
// transform). 盟约 keeps the legacy 19×21 board (stage-regions.test.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { boardArea, restView } from '../../public/js/render/app/view.js';
import { penZones, nativePenRect, PEN_RECT } from '../../public/js/render/pen.js';
import { stageGeometry, stageSize } from '../../public/js/stageGeometry.js';
import { resolveStageRegion } from '../../shared/stageRegions.js';

const stages = JSON.parse(readFileSync(new URL('../../data/versions/act3autochess-v3_1/stages.json', import.meta.url), 'utf8'));
const MAPS = Object.keys(stages).filter((k) => /^act3autochess_m\d+$/.test(k)).sort();

test('规程 maps: ten native 36×55 multi-region stages with per-region inventory', () => {
  assert.equal(MAPS.length, 10);
  for (const id of MAPS) {
    const s = stages[id];
    assert.deepEqual(s.size, [36, 55], id + ': atlas size');
    assert.equal(s.layout, 'multiRegion', id + ': native layout');
    assert.equal(s.config?.enemy_place_rect, undefined, id + ': no enemy_place_rect');
    assert.equal(s.regions.length, 10, id + ': ten regions');
    assert.deepEqual(s.overviewRect, { r0: 0, r1: 35, c0: 0, c1: 54 }, id + ': overview rect');
    const seat0 = resolveStageRegion(s, { seat: 0 });
    assert.equal(seat0?.ownerSlot, 'solo.bottom-left', id + ': seat 0 region');
    assert.ok(seat0.battleRect && seat0.deployRect && seat0.hand && seat0.temp, id + ': region rects');
    assert.deepEqual(stageSize(s), { rows: 36, cols: 55 }, id + ': drawable size');
    const geometry = stageGeometry(s, seat0);
    assert.equal(geometry.ROWS, 36, id + ': native rows');
    assert.equal(geometry.COLS, 55, id + ': native cols');
    assert.deepEqual(geometry.FIELD, seat0.deployRect, id + ': native deploy field');
    assert.equal(geometry.HAND_ROW, seat0.hand.row, id + ': native hand row');
  }
});

test('the preview pen follows the region crop (bottom-left: rows 1–5, cols 12–18)', () => {
  for (const id of MAPS) {
    const s = stages[id];
    assert.deepEqual(nativePenRect(s), { r0: 1, r1: 5, c0: 12, c1: 18 }, id + ': seat 0 pen');
    assert.deepEqual(penZones(s).rect, { r0: 1, r1: 5, c0: 12, c1: 18 }, id + ': pen zones rect');
    assert.deepEqual(penZones(s).zones.map((z) => z.anchor), [[2, 12], [5, 12]], id + ': pen gates');
  }
});

test('a native camera builds the region and its pen; legacy views keep AREAS', () => {
  const s = stages.act3autochess_m11;
  const region = resolveStageRegion(s, { seat: 0 });
  const preview = { ...s, previewRegionId: region.id, previewBattleRect: region.battleRect };
  const prep = restView('prep', region.battleRect, preview);
  assert.deepEqual(prep.field, [region.battleRect.r0, region.battleRect.r1]);
  assert.ok(prep.area.some((a) => a.r0 === region.battleRect.r0 && a.r1 === region.battleRect.r1), 'the region is built');
  assert.ok(prep.area.some((a) => a.r0 === 1 && a.r1 === 5 && a.c0 === 12 && a.c1 === 18), 'its pen is built');
  assert.equal(prep.pen, true);
  const battle = restView('normal', region.battleRect, preview);
  assert.equal(battle.pen, false, 'a battle never builds the pen');
  // legacy / 盟约 stages keep the 19×21 areas
  assert.ok(boardArea('prep').some((a) => a.r0 === 13 && a.r1 === 18), 'legacy prep builds the pen block');
  assert.equal(boardArea('normal').some((a) => a.r1 === 18), false, 'a legacy battle builds the field alone');
  assert.deepEqual(penZones({}).rect, PEN_RECT);
});

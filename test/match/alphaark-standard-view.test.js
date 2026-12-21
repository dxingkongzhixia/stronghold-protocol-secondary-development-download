// test/match/alphaark-standard-view.test.js — the in-server AlphaArk standard 19×21 view of the fork's native 36×55
// V3_1_1 stages: conversion parity with tools/alphaark/fork-data.mjs, native↔standard board/wave transforms and the
// non-mutating tokenizer view wrapper.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  alphaarkTokenizerView, convertStageToStandard, standardBoardTransform, standardStageView, standardWaveView,
} from '../../shared/alphaarkStandardView.js';
import { convertForkStage, convertForkWave, REPO_ROOT } from '../../tools/alphaark/fork-data.mjs';
import { buildDeployMap } from '../../server/match/board.js';
import { deployCells, mapTiles } from '../../server/ai/alphaark/econ/full/attn/attn.mjs';

const VDIR = path.join(REPO_ROOT, 'data', 'versions', 'act3autochess-v3_1_1');
const rawStages = JSON.parse(fs.readFileSync(path.join(VDIR, 'stages.json'), 'utf8'));
const rawWaves = JSON.parse(fs.readFileSync(path.join(VDIR, 'waves.json'), 'utf8'));
const STAGE_IDS = Object.keys(rawStages).filter((id) => /^act3autochess_m\d{2}$/.test(id)).sort();
const sortedEntries = (map) => [...map.entries()].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0));

test('standardStageView matches tools/alphaark/fork-data.mjs for every V3_1_1 stage and is cached', () => {
  for (const id of Object.keys(rawStages)) {
    const native = rawStages[id];
    const ours = convertStageToStandard(native);
    const ref = convertForkStage(id, native);
    for (const k of ['id', 'size', 'rows', 'tiles', 'devices', 'mapChars', 'deployTiles', 'special']) {
      assert.deepEqual(ours[k], ref[k], `${id} ${k}`);
    }
    for (const k of ['layout', 'overviewRect', 'battleRects', 'regionSchema', 'regions', 'arena']) {
      assert.equal(k in ours, false, `${id} drops ${k}`);
    }
  }
  const m04 = rawStages.act3autochess_m04;
  const view = standardStageView(m04);
  assert.equal(view.size[0], 19);
  assert.equal(view.size[1], 21);
  assert.equal(view.rows.length, 19);
  assert.equal(standardStageView(m04), view, 'same standard stage object for the attn mapTiles cache');
  assert.equal(standardStageView(view), view, 'classic 19×21 stages are their own standard view');
  assert.equal(standardStageView({ rows: ['x'] }), null);
});

test('standardBoardTransform maps native normal / bossL / bossR deploy maps and keys onto the standard board', () => {
  for (const id of STAGE_IDS) {
    const stage = rawStages[id];
    const view = standardStageView(stage);
    const cases = [
      ['normal', 'normal', 'normal.solo.bottom-left', 'normal'],
      ['bossL', 'boss', 'normal.duo.mid-left.L', 'bossL'],
      ['bossR', 'boss', 'normal.duo.mid-left.R', 'bossR'],
    ];
    for (const [field, nativeField, regionId, stdField] of cases) {
      const region = stage.regions.find((r) => r.id === regionId);
      const tx = standardBoardTransform(stage, { field, region });
      assert.ok(tx && !tx.identity, `${id} ${field}: transform available`);
      const nativeMap = buildDeployMap(stage, { field: nativeField, region });
      const stdCells = deployCells(view, stdField);
      const mapped = new Map([...nativeMap.entries()].map(([k, v]) => [tx.keyToStandard(k), v]));
      assert.deepEqual(sortedEntries(mapped), sortedEntries(stdCells), `${id} ${field}: deploy map aligns with standard deployCells`);
      for (const [nk, cls] of nativeMap) {
        const sk = tx.keyToStandard(nk);
        assert.equal(tx.keyToNative(sk), nk, `${id} ${field}: key round-trip ${nk}`);
        if (cls === 'melee') assert.equal(stdCells.get(sk), 'melee');
      }
    }
  }
  const m01 = rawStages.act3autochess_m01;
  const normalRegion = m01.regions.find((r) => r.id === 'normal.solo.bottom-left');
  const bossL = m01.regions.find((r) => r.id === 'normal.duo.mid-left.L');
  const bossR = m01.regions.find((r) => r.id === 'normal.duo.mid-left.R');
  const tn = standardBoardTransform(m01, { field: 'normal', region: normalRegion });
  const tl = standardBoardTransform(m01, { field: 'bossL', region: bossL });
  const tr = standardBoardTransform(m01, { field: 'bossR', region: bossR });
  assert.equal(tn.keyToStandard('2,3'), '9,3');
  assert.equal(tn.pointToNative([9, 3]).join(','), '2,3');
  assert.equal(tl.keyToStandard('17,3'), '9,3');
  assert.equal(tl.pointToNative([9, 3]).join(','), '17,3');
  assert.equal(tr.keyToStandard('17,17'), '9,3');
  assert.equal(tr.pointToNative([9, 3]).join(','), '17,17');
  // a classic 19×21 stage keeps its coordinates
  const classic = { layout: 'single', rows: Array.from({ length: 19 }, () => '#'.repeat(21)), tiles: {}, devices: [] };
  const ti = standardBoardTransform(classic, { field: 'normal' });
  assert.equal(ti.identity, true);
  assert.equal(ti.keyToStandard('9,3'), '9,3');
  // the fork's escaped 5×17 template has a standard stage view but no native region transform
  assert.equal(standardBoardTransform(rawStages.act3autochess_escaped_single, { field: 'normal' }), null);
});

test('attn mapTiles/deployCells read the standard view: special tiles align across normal/boss fields', () => {
  for (const id of STAGE_IDS) {
    const stage = rawStages[id];
    const view = standardStageView(stage);
    const mt = mapTiles(view);
    assert.equal(mt.kind.length, 19 * 21);
    const normalRegion = stage.regions.find((r) => r.id === 'normal.solo.bottom-left');
    const tx = standardBoardTransform(stage, { field: 'normal', region: normalRegion });
    const nativeMap = buildDeployMap(stage, { field: 'normal', region: normalRegion });
    for (const k of nativeMap.keys()) assert.ok(deployCells(view, 'normal').has(tx.keyToStandard(k)), `${id} ${k}`);
  }
  // m04 has two special tiles on each deploy field in the converted stage (kind 4 = infection)
  const m04 = mapTiles(standardStageView(rawStages.act3autochess_m04));
  for (const counts of m04.counts) assert.deepEqual(counts, [0, 0, 0, 2, 0, 0, 0, 0]);
});

test('standardWaveView matches convertForkWave for every V3_1_1 wave template', () => {
  for (const [id, wave] of Object.entries(rawWaves)) {
    const ours = standardWaveView(id, wave, wave.kind);
    const ref = convertForkWave(id, wave);
    assert.deepEqual(ours.routes, ref.routes, `${id} routes`);
    assert.deepEqual(ours.extraRoutes, ref.extraRoutes, `${id} extraRoutes`);
    assert.deepEqual(ours.devices, ref.devices, `${id} devices`);
    assert.equal(ours.id, ref.id, `${id} id`);
  }
  const normal = standardWaveView('act3autochess_01', rawWaves.act3autochess_01, 'normal');
  assert.deepEqual(normal.routes[0], { motion: 'WALK', start: [9, 10], end: [9, 2], checkpoints: [] });
  const boss = standardWaveView('act3autochess_h07_01_s', rawWaves.act3autochess_h07_01_s, 'boss');
  assert.deepEqual(boss.routes[0], { motion: 'WALK', start: [2, 10], end: [1, 3], checkpoints: [] });
  const tr = standardWaveView('act1autochess_tr01', rawWaves.act1autochess_tr01, 'training');
  assert.deepEqual(tr.routes[0].start, [9, 10]);
  assert.equal(tr.routes[0].motion, 'WALK');
});

test('alphaarkTokenizerView serves the standard stage and board keys without mutating match state', () => {
  const native = rawStages.act3autochess_m01;
  const view = standardStageView(native);
  const nativeGd = { stage: (id) => (id === native.id ? native : null), tag: 'gd' };
  const board = new Map([['2,3', { uid: 1, id: 'chess_a', kind: 'chess' }]]);
  const m = { stageId: native.id, stage: native, gd: nativeGd, mapFeatUnknown: true, bossWaves: [], seed: 1 };
  const ps = { gd: nativeGd, board, hand: [], temp: [], playerId: 'p0' };
  const region = native.regions.find((r) => r.id === 'normal.solo.bottom-left');
  const tx = standardBoardTransform(native, { field: 'normal', region });
  const tv = alphaarkTokenizerView({ m, ps, stage: view, stageId: native.id, transform: tx });
  assert.equal(tv.m.stage, view);
  assert.equal(tv.m.mapFeatUnknown, false);
  assert.equal(tv.m.gd.stage(native.id), view);
  assert.equal(tv.m.gd.stage('other'), null);
  assert.equal(tv.ps.gd.stage(native.id), view);
  assert.deepEqual([...tv.ps.board.keys()], ['9,3']);
  assert.deepEqual([...ps.board.keys()], ['2,3'], 'original board keys stay native');
  assert.equal(m.stage, native, 'original match stage stays native');
  assert.equal(m.gd, nativeGd);
  assert.equal(ps.gd, nativeGd);
  assert.equal(m.mapFeatUnknown, true, 'wrapper does not write the match flag');
  // classic identity transform leaves the board map alone
  const tv2 = alphaarkTokenizerView({
    m: { stageId: 'classic', stage: view, gd: nativeGd, mapFeatUnknown: true },
    ps: { gd: nativeGd, board, hand: [], temp: [] }, stage: view, stageId: 'classic',
    transform: standardBoardTransform({ layout: 'single', rows: view.rows, tiles: view.tiles, devices: view.devices }, { field: 'normal' }),
  });
  assert.equal(tv2.ps.board, board);
});

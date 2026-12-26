// test/sim/pathing-native.test.js — a native multi-region field is 55 columns wide: the route follower must flatten
// grid tiles with the grid's own width, not the legacy 19×21 COLS. With COLS=21 the enemy's tile key pointed at another
// tile's flow-field entry, the chain ended immediately and the enemy walked straight through the wall to its goal.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeBattle, chessRec, enemyRec } from '../helpers/battleHarness.js';

/** 36×55 field: a playable band rows 2–5 / cols 0–10 with a wall in the middle of row 2. */
function walledNativeStage() {
  const rows = Array.from({ length: 36 }, () => 'X'.repeat(55));
  for (let r = 2; r <= 5; r++) rows[r] = 'X'.repeat(55);
  rows[2] = 'XX' + 'E' + 'fff' + '###' + 'fS' + 'f'.repeat(44);
  for (const r of [3, 4, 5]) rows[r] = 'XX' + 'f'.repeat(53);
  return { id: 'native-walls', name: 'native-walls', size: [36, 55], layout: 'multiRegion', rows, devices: [] };
}

test('native 36×55 grid: a ground enemy follows the flow field around a wall instead of walking through it', () => {
  const stage = walledNativeStage();
  const rect = { r0: 2, r1: 5, c0: 0, c1: 10 };
  const route = { motion: 'WALK', start: [2, 10], end: [2, 2], checkpoints: [] };
  const h = makeBattle({ stage, rect, routes: [route], enemies: [{ key: 'enemy_1007_slime', time: 0, route: 0 }], autoFinish: false });
  const tiles = [];
  h.b.on('tick', () => {
    const e = h.enemies()[0];
    if (!e) return;
    const k = `${Math.round(e.y)},${Math.round(e.x)}`;
    if (tiles[tiles.length - 1] !== k) tiles.push(k);
  });
  h.run(30);
  assert.ok(tiles.length > 4, `the enemy walked a path: ${tiles.join(' ')}`);
  for (const k of tiles) {
    const [r, c] = k.split(',').map(Number);
    assert.ok(h.b.grid.walkable(r, c), `${k} is walkable (path: ${tiles.join(' ')})`);
  }
  // row 2 cols 6–8 are the wall; a correct flow field goes through row 3/4 and comes back up at col 5
  assert.ok(!tiles.some((k) => ['2,6', '2,7', '2,8'].includes(k)), `no wall tile on the path: ${tiles.join(' ')}`);
  assert.ok(tiles.some((k) => k.startsWith('3,') || k.startsWith('4,')), `the path detours off row 2: ${tiles.join(' ')}`);
});

test('native 36×55 combat: an operator in a region past column 20 can attack and block (engine key stride)', () => {
  // Reproduces the V3_1/V3_1_1 untouched upper/right halves: with the legacy 19×21 key stride every range key / block
  // scan was truncated at column 20, so operators at cols 21+ never attacked or blocked (normal, 联防 and boss fields).
  const rows = Array.from({ length: 36 }, () => 'X'.repeat(55));
  for (let r = 9; r <= 12; r++) rows[r] = 'X'.repeat(19) + 'r'.repeat(17) + 'X'.repeat(19);
  const stage = { id: 'native-wide', name: 'native-wide', size: [36, 55], layout: 'multiRegion', rows, devices: [] };
  const rect = { r0: 9, r1: 12, c0: 19, c1: 35 };
  const route = { motion: 'WALK', start: [9, 34], end: [9, 20], checkpoints: [] };
  const h = makeBattle({
    stage, rect, routes: [route],
    defs: {
      chess: { t_guard: chessRec({ id: 't_guard', profession: 'WARRIOR', stats: { atk: 500, blockCnt: 2 }, rangeGrid: [[0, 0], [0, 1]], skill: null }) },
      enemies: { enemy_walker: enemyRec({ key: 'enemy_walker', hp: 1000000, speed: 1 }) },
    },
    units: [{ chessId: 't_guard', row: 9, col: 24 }],
    enemies: [{ key: 'enemy_walker', time: 0, route: 0 }],
    content: 'none', autoFinish: false,
  });
  h.step();
  const u = h.unit('t_guard');
  assert.ok(u.rangeKeys.length > 0 && u.rangeKeys.some((k) => (k % 55) > 20), `range keys reach the right half: ${u.rangeKeys}`);
  let blocked = false;
  const seen = new Set();
  for (let i = 0; i < 900 && !blocked; i++) {
    h.step();
    for (const e of h.enemies()) { if (e.blockedBy === u) blocked = true; seen.add(`${Math.round(e.y)},${Math.round(e.x)}`); }
  }
  assert.ok(blocked, `enemy blocked past col 20 (seen ${[...seen].slice(-5).join(' ')})`);
  const e = h.enemies()[0];
  const hp0 = e.hp;
  for (let i = 0; i < 120; i++) h.step();
  assert.ok(e.hp < hp0, 'the blocker attacks the enemy it blocks past col 20');
});

test('a projected route checkpoint that falls on a wall is dropped, not walked through', () => {
  const stage = walledNativeStage();
  const rect = { r0: 2, r1: 5, c0: 0, c1: 10 };
  // the escaped-template waypoint lands on row 2's wall on this native field (the 规程 联防 projection)
  const route = { motion: 'WALK', start: [2, 10], end: [2, 2], checkpoints: [{ type: 'MOVE', pos: [2, 7] }] };
  const h = makeBattle({ stage, rect, routes: [route], enemies: [{ key: 'enemy_1007_slime', time: 0, route: 0 }], autoFinish: false });
  const tiles = [];
  h.b.on('tick', () => {
    const e = h.enemies()[0];
    if (!e) return;
    const k = `${Math.round(e.y)},${Math.round(e.x)}`;
    if (tiles[tiles.length - 1] !== k) tiles.push(k);
  });
  h.run(30);
  assert.ok(tiles.length > 4, `the enemy walked a path: ${tiles.join(' ')}`);
  assert.ok(!tiles.some((k) => ['2,6', '2,7', '2,8'].includes(k)), `the wall checkpoint is skipped: ${tiles.join(' ')}`);
  assert.ok(tiles.some((k) => k.startsWith('3,') || k.startsWith('4,')), `the path detours: ${tiles.join(' ')}`);
});

// Candidate enumeration order (JS cands.mjs boardChess vs Rust econ::cands::fielded_chess): the board is walked in
// board.js boardOrder reading order (row desc, col asc), never Map / Vec insertion order, so SELL / FIELD / BENCH /
// LINK / EQUIP candidate slots match between the JS teacher and sh_env after layout moves or merges.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

test('cands boardChess is in boardOrder reading order regardless of Map insertion order', async () => {
  const prev = { ECON_VERSION: process.env.ECON_VERSION, ECON_TABLES_DIR: process.env.ECON_TABLES_DIR, SP_REPO: process.env.SP_REPO };
  process.env.ECON_VERSION = 'act2autochess';
  process.env.ECON_TABLES_DIR = path.join(ROOT, 'training', 'tables', 'versions', 'act2autochess');
  process.env.SP_REPO = ROOT;
  let mod;
  try {
    mod = await import(pathToFileURL(path.join(ROOT, 'server', 'ai', 'alphaark', 'econ', 'full', 'cands.mjs')).href);
  } finally {
    for (const [k, v] of Object.entries(prev)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  }
  const mk = (uid, kind = 'chess') => ({ uid, kind });
  const tiles = [[9, 2, 27], [12, 4, 21], [11, 3, 70], [10, 5, 29], [12, 2, 15], [9, 9, 87]];
  const mapOf = (order) => new Map([
    ...order.map((i) => { const [r, c, uid] = tiles[i]; return [`${r},${c}`, mk(uid)]; }),
    ['10,10', mk(500, 'item')],
    ['10,11', mk(600, 'token')],
  ]);
  const psA = { board: mapOf([0, 1, 2, 3, 4, 5]) };
  const psB = { board: mapOf([5, 0, 1, 2, 3, 4]) };
  // boardOrder: top row first (12), left→right; then 11, 10, 9
  const expected = [[12, 2, 15], [12, 4, 21], [11, 3, 70], [10, 5, 29], [9, 2, 27], [9, 9, 87]];
  for (const ps of [psA, psB]) {
    const got = mod.boardChess(ps).map(([k, p]) => { const [r, c] = k.split(',').map(Number); return [r, c, p.uid]; });
    assert.deepEqual(got, expected);
  }
});

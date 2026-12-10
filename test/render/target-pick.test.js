// Which enemy a model turns toward (render/targetPick.js): the attacker's own range grid rotated by its deploy direction
// (ui/facing.js rangeTiles, the same rule the battle uses) plus the tiles a blocker blocks. Display only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inRangeKeys, pickNearest, isInReach } from '../../public/js/render/targetPick.js';

const enemy = (id, x, y, extra = {}) => ({ id, isEnemy: true, alive: true, dying: 0, destroyed: false, x, y, ...extra });
const viewsOf = (...list) => new Map(list.map((v) => [v.id, v]));
const me = (x, y, dir = 'RIGHT') => ({ x, y, dir, isEnemy: false, visFacing: dir === 'LEFT' ? -1 : 1 });

test('a 强攻手 range (own tile + one ahead) picks the enemy in front, never one above / behind', () => {
  const grid = [[0, 0], [0, 1]];
  assert.deepEqual([...inRangeKeys(grid, 12, 5, 'RIGHT')].sort(), ['12,5', '12,6']);
  assert.deepEqual([...inRangeKeys(grid, 12, 5, 'LEFT')].sort(), ['12,4', '12,5']);
  assert.deepEqual([...inRangeKeys(grid, 12, 5, 'UP')].sort(), ['12,5', '13,5']);
  assert.deepEqual([...inRangeKeys(grid, 12, 5, 'DOWN')].sort(), ['11,5', '12,5']);

  const front = enemy('a', 5.9, 12);
  const above = enemy('b', 5, 13);
  const behind = enemy('c', 4.1, 12);
  const pick = pickNearest(viewsOf(front, above, behind), me(5, 12, 'RIGHT'), { grid, blocks: true });
  assert.equal(pick && pick.id, 'a', 'the front enemy, not the nearer-looking one in another lane');
});

test('a blocker with a one-tile range still sees the enemy it blocks', () => {
  const grid = [[0, 0]];
  const blocked = enemy('b', 5, 11.1);   // below the blocker (row 11)
  const pick = pickNearest(viewsOf(blocked), me(5, 12, 'RIGHT'), { grid, blocks: true });
  assert.equal(pick && pick.id, 'b');
  assert.equal(pickNearest(viewsOf(blocked), me(5, 12, 'RIGHT'), { grid, blocks: false }), null, 'no blocked tiles without a blocker');
});

test('the range rotates with the deploy direction (UP shoots up the board)', () => {
  const grid = [[0, 0], [0, 1]];
  const above = enemy('u', 5, 13);
  const right = enemy('r', 6, 12);
  assert.equal(pickNearest(viewsOf(above, right), me(5, 12, 'UP'), { grid }).id, 'u');
  assert.equal(pickNearest(viewsOf(above, right), me(5, 12, 'RIGHT'), { grid }).id, 'r');
});

test('dying, dead and destroyed enemies are not targets; no range grid means no target', () => {
  const grid = [[0, 1]];
  const dead = enemy('d', 6, 12, { alive: false });
  const dying = enemy('y', 6, 12, { dying: 0.3 });
  assert.equal(pickNearest(viewsOf(dead, dying), me(5, 12), { grid }), null);
  assert.equal(pickNearest(viewsOf(enemy('e', 6, 12)), me(5, 12), { grid: null }), null);
  assert.equal(pickNearest(viewsOf(enemy('e', 6, 12)), me(5, 12), { grid: [] }), null);
});

test('the nearest in-range enemy wins when several are attackable', () => {
  const grid = [[0, 0], [0, 1], [0, 2]];
  const far = enemy('far', 7, 12);
  const near = enemy('near', 6, 12);
  assert.equal(pickNearest(viewsOf(far, near), me(5, 12), { grid }).id, 'near');
});

test('isInReach follows the range grid: an enemy that walked out is not a live target', () => {
  const grid = [[0, 0], [0, 1]];
  const view = me(5, 12, 'RIGHT');
  assert.equal(isInReach(view, enemy('a', 5.9, 12), { grid, blocks: true }), true, 'own tile');
  assert.equal(isInReach(view, enemy('b', 7, 12), { grid, blocks: true }), false, 'two tiles ahead: near, but out of range');
  assert.equal(isInReach(view, enemy('c', 5, 11), { grid, blocks: true }), true, 'the blocked tile');
  assert.equal(isInReach(view, enemy('d', 5.9, 12, { dying: 0.1 }), { grid }), false, 'dying');
  assert.equal(isInReach(view, enemy('e', 5.9, 12), { grid: null }), false, 'no range data');
});

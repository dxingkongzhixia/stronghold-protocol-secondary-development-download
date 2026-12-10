// Which enemy a model turns toward (display only). The snapshot carries no target id, so the renderer approximates the
// sim's target choice with the unit's own range grid — the same rotation the battle uses (ui/facing.js rangeTiles,
// DESIGN §3: a grid is [dRow, dCol] relative to facing RIGHT) — plus, for a blocker, the tiles it blocks (the sim's
// targeting priority 1: 阻挡了就一定要能打到). Used by render/app.js ctx.nearestTarget for the ghost-swing gate and by
// the predicted wind-up's turn (render/units.js _predictWindUp).
import { rangeTiles } from '../ui/facing.js';

const ORTHO = Object.freeze([[0, 1], [1, 0], [-1, 0], [0, -1]]);

/**
 * The `row,col` keys a unit standing on (row, col) facing `dir` may attack: its range grid rotated to the board, and
 * for a blocker the four tiles around it (a blocked enemy stands there whatever the range grid says).
 * @param {Array<[number, number]>} grid
 * @param {{ blocks?: boolean, rows?: number, cols?: number }} [opts]
 * @returns {Set<string>}
 */
export function inRangeKeys(grid, row, col, dir, { blocks = false, rows = 64, cols = 64 } = {}) {
  const keys = new Set();
  for (const [r, c] of rangeTiles(grid, row, col, dir, { rows, cols })) keys.add(`${r},${c}`);
  if (blocks) for (const [dr, dc] of ORTHO) keys.add(`${row + dr},${col + dc}`);
  return keys;
}

/**
 * Is `target` standing on one of the keys `view` may attack (same grid rotation as pickNearest)? A target that walked
 * out of range is not (the predicted wind-up used to keep a target within 4 tiles, so an enemy passing through kept the
 * attack clip looping after it left).
 * @param {{ x: number, y: number, dir?: string|null, isEnemy?: boolean, visFacing?: number }} view
 * @param {{ x: number, y: number, alive?: boolean, dying?: number, destroyed?: boolean, isEnemy?: boolean }} target
 * @param {{ grid: Array<[number, number]>|null, blocks?: boolean, rows?: number, cols?: number }} opts
 * @returns {boolean}
 */
export function isInReach(view, target, { grid, blocks = false, rows = 64, cols = 64 } = {}) {
  if (!view || !target || !target.isEnemy || target.destroyed || !target.alive || target.dying) return false;
  if (!Array.isArray(grid) || !grid.length) return false;
  const row = Math.round(view.y), col = Math.round(view.x);
  const dir = view.dir || (Number(view.visFacing) < 0 ? 'LEFT' : 'RIGHT');
  return inRangeKeys(grid, row, col, dir, { blocks, rows, cols }).has(`${Math.round(target.y)},${Math.round(target.x)}`);
}

/**
 * The nearest live enemy view standing on one of those keys, or null.
 * @param {Map<any, any>} views id -> UnitView
 * @param {{ x: number, y: number, dir?: string|null, isEnemy?: boolean, visFacing?: number }} view the attacker
 * @param {{ grid: Array<[number, number]>|null, blocks?: boolean, rows?: number, cols?: number }} opts
 * @returns {any|null}
 */
export function pickNearest(views, view, { grid, blocks = false, rows = 64, cols = 64 } = {}) {
  if (!Array.isArray(grid) || !grid.length) return null;
  const row = Math.round(view.y), col = Math.round(view.x);
  const dir = view.dir || (Number(view.visFacing) < 0 ? 'LEFT' : 'RIGHT');
  const keys = inRangeKeys(grid, row, col, dir, { blocks, rows, cols });
  let best = null, bestD = Infinity;
  for (const v of views.values()) {
    if (!v || !v.isEnemy || v.destroyed || !v.alive || v.dying) continue;
    if (!keys.has(`${Math.round(v.y)},${Math.round(v.x)}`)) continue;
    const dx = v.x - view.x, dy = v.y - view.y, d = dx * dx + dy * dy;
    if (d < bestD) { bestD = d; best = v; }
  }
  return best;
}

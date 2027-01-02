// Presentation-only plugin contract (§34.18). The pure format rules live in shared/pluginFxFormat.js so the server
// validators and the browser share one copy without importing public/; this module re-exports them for the player.
export { PLUGIN_FX_LIMITS, FX_PHASES, fxObject, fxId, fxPath, fxNamespace, ownsFxUnit, operatorFxProblems, flipbookProblems, pluginFxProblems } from '../../../../shared/pluginFxFormat.js';

/** Exact frame boundaries, top-left atlas order; trailing cells are never displayed. Battle seconds only. */
export function flipbookFrame(b, seconds) {
  const tick = Math.floor(Math.max(0, seconds) * b.fps + 1e-9);
  if (!b.loop && tick >= b.frames) return null;
  const frame = tick % b.frames, rows = Math.ceil(b.frames / b.cols);
  return { frame, col: frame % b.cols, row: Math.floor(frame / b.cols), rows, u: (frame % b.cols) / b.cols, v: Math.floor(frame / b.cols) / rows };
}

export function pluginFxSurface() {
  return ['record.operator.fx', 'overlay.fx.index', 'overlay.fx.flipbooks', 'overlay.fx.bind', 'overlay.fx.silentPhases', 'dsl.fx.plugin'].map(name =>
    ({ name, group: 'effects', stability: 'stable', since: '0.3.1', anchor: name === 'record.operator.fx' ? 'public/js/render/vfx/pluginFormat.js#operatorFxProblems' : 'public/js/render/vfx/pluginFormat.js#pluginFxProblems' }));
}

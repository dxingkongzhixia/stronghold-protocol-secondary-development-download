// The act3 (规程) official battlefield scene is one 36×55 atlas; our 3D board is the 19×21 logical crop the sim
// plays on. The atlas' player blocks sit at piece-local offsets, so the scene is shifted by this constant to land the
// duo/normal block on the board's rows 9–12 and the boss block on rows 0–6. 盟约 (act2) scenes are already 19×21:
// this helper returns null there, so the default version's rendering is untouched (docs/UPSTREAM-REGULATION.md §0.1).
export const ACT3_SCENE_OFFSET = Object.freeze({ x: 1.5, y: -1 });

/** True for the regulation season's multi-region stages (`act3autochess_m01` … `_m12`). */
export function isAct3StageId(id) {
  return /^act3autochess_m\d{2}$/.test(String(id || ''));
}

/**
 * The scene shift for a stage, or null for every legacy / 盟约 stage.
 * @param {string|null|undefined} stageId
 * @returns {{ x: number, y: number } | null}
 */
export function act3SceneOffset(stageId) {
  return isAct3StageId(stageId) ? ACT3_SCENE_OFFSET : null;
}

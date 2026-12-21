// shared/waveMotion.js — one normalisation for wave route / enemy motion values.
//
// V3_1_1 native (规程) waves store the official numeric enum (0 WALK, 1 FLY, 2 E_NUM); the
// 盟约 version and test fixtures use the string names (WALK / FLY / E_NUM).  Every consumer
// (simdata route normalisation, bounty route selection, ground paths, studio validation,
// bot route summaries) goes through normalizeMotion so a numeric 1 is a flyer everywhere.

/** @param {unknown} motion @param {'WALK'|'FLY'|'E_NUM'} [fallback] @returns {'WALK'|'FLY'|'E_NUM'} */
export function normalizeMotion(motion, fallback = 'WALK') {
  if (typeof motion === 'number') {
    if (motion === 1) return 'FLY';
    if (motion === 2) return 'E_NUM';
    return 'WALK';
  }
  const m = String(motion ?? '').trim().toUpperCase();
  if (m === '1') return 'FLY';
  if (m === '2') return 'E_NUM';
  if (m.startsWith('F')) return 'FLY';
  if (m.startsWith('E')) return 'E_NUM';
  if (m) return 'WALK';
  return fallback;
}

// shared/alphaarkStandardView.js — the fork's native multi-region V3_1_1 stage / waves as the standard 19×21 AlphaArk
// training layout (tools/alphaark/fork-data.mjs is the snapshot generator; this is the pure in-server equivalent).
// One place owns the standard stage rows/devices/mapChars/deployTiles, the native↔standard board-coordinate
// transform for the current field/region, the wave-route transform, and the non-mutating tokenizer view wrapper.

const STANDARD_ROWS = 19;
const STANDARD_COLS = 21;
const BOARD_R0 = 9;
const DIRS = ['UP', 'RIGHT', 'DOWN', 'LEFT'];
const MOTIONS = { 0: 'WALK', 1: 'FLY', 2: 'E_NUM' };

const hasRegions = (stage) => Array.isArray(stage?.regions) && stage.regions.length > 0;

/** Crop origins of the three atlas pieces, derived from the stage regions. */
export function cropOrigins(stage) {
  /** @type {Record<string, { row: number, col: number }>} */
  const out = {};
  for (const region of stage?.regions || []) {
    const crop = region?.source?.crop;
    const origin = region?.source?.origin;
    if (typeof crop !== 'string' || !origin) continue;
    const cur = out[crop];
    if (!cur) out[crop] = { row: origin.row, col: origin.col };
    else {
      cur.row = Math.min(cur.row, origin.row);
      cur.col = Math.min(cur.col, origin.col);
    }
  }
  return out;
}

function sliceRow(atlas, r, c0, len, id) {
  const line = atlas?.[r];
  if (typeof line !== 'string' || line.length < c0 + len) {
    throw new Error(`stage ${id}: atlas row ${r} is missing or shorter than ${c0 + len}`);
  }
  return line.slice(c0, c0 + len);
}

/** Standard 19×21 rows from a native multi-region atlas (or the 5×17 escaped template). */
export function standardStageRows(stage) {
  const id = stage?.id ?? '?';
  const atlas = stage?.rows;
  if (!Array.isArray(atlas)) throw new Error(`stage ${id}: rows missing`);
  const tileKeys = stage?.tiles && typeof stage.tiles === 'object' ? stage.tiles : {};
  const filler = Object.hasOwn(tileKeys, '#') ? '#' : null;
  if (!filler) throw new Error(`stage ${id}: no '#' filler tile`);
  if (!hasRegions(stage)) {
    if (atlas.length !== 5 || atlas.some((line) => typeof line !== 'string' || line.length !== 17)) {
      throw new Error(`stage ${id}: expected a 5×17 template atlas`);
    }
    const rows = Array.from({ length: STANDARD_ROWS }, () => filler.repeat(STANDARD_COLS));
    for (let k = 0; k < 4; k++) rows[9 + k] = '##' + atlas[k] + '##';
    return rows;
  }
  const { sub_01: o1, sub_02: o2, sub_03: o3 } = cropOrigins(stage);
  if (!o1 || !o2 || !o3) throw new Error(`stage ${id}: missing sub_01/sub_02/sub_03 crop origins`);
  const rows = [];
  for (let r = 0; r < 7; r++) rows.push(sliceRow(atlas, o3.row + r, o3.col, STANDARD_COLS, id));
  rows.push(sliceRow(atlas, o1.row, o1.col, 11, id) + filler.repeat(10));
  rows.push(sliceRow(atlas, o1.row + 1, o1.col, 11, id) + filler.repeat(10));
  for (let r = 9; r <= 13; r++) rows.push(sliceRow(atlas, o2.row + (r - 8), o2.col, STANDARD_COLS, id));
  for (let r = 14; r <= 18; r++) rows.push(sliceRow(atlas, o3.row + (r - 7), o3.col, STANDARD_COLS, id));
  if (rows.length !== STANDARD_ROWS || rows.some((line) => line.length !== STANDARD_COLS)) {
    throw new Error(`stage ${id}: converted rows are not ${STANDARD_ROWS}×${STANDARD_COLS}`);
  }
  return rows;
}

const inSub2 = ([r, c]) => r >= 8 && r <= 13 && c >= 17 && c <= 37;
const inSub3 = ([r, c]) => r >= 15 && r <= 27 && c >= 0 && c <= 20;
const mapSub2 = ([r, c]) => [r, c - 17];
const mapSub3 = ([r, c]) => [r <= 21 ? r - 15 : r - 8, c];

/** Devices of the standard board: sub_02 piece first, then sub_03 left piece (matches the standard order). */
export function standardStageDevices(stage) {
  const list = Array.isArray(stage?.devices) ? stage.devices : [];
  const pick = (pred, mapper) => list
    .filter((d) => Array.isArray(d?.pos) && pred(d.pos))
    .map((d) => {
      const out = structuredClone(d);
      out.pos = mapper(d.pos);
      if (Array.isArray(d.rangeTiles)) {
        out.rangeTiles = d.rangeTiles.map((p) => (Array.isArray(p) && p.length >= 2 ? mapper(p) : p));
      }
      return out;
    });
  return [...pick(inSub2, mapSub2), ...pick(inSub3, mapSub3)];
}

/** Canonical standard mapChars (8 entries): normalize aliases/directions by standard position. */
export function standardStageMapChars(stage) {
  const list = Array.isArray(stage?.mapChars) ? stage.mapChars : [];
  const out = [];
  for (const entry of list) {
    if (!Array.isArray(entry?.pos)) continue;
    let pos;
    if (inSub2(entry.pos)) pos = mapSub2(entry.pos);
    else if (inSub3(entry.pos)) pos = mapSub3(entry.pos);
    else continue;
    const [r, c] = pos;
    const key = entry.key;
    let alias, dir;
    if (r === 10 && c === 2) { alias = `${key}#1`; dir = 'RIGHT'; }
    else if (r === 10 && c === 10) { alias = `${key}#2_multi_only`; dir = 'RIGHT'; }
    else if (r === 3 && c === 2) { alias = `${key}#3`; dir = 'RIGHT'; }
    else if (r === 3 && c === 18) { alias = `${key}#4_multi_only`; dir = 'LEFT'; }
    else {
      alias = entry.alias;
      dir = typeof entry.dir === 'number' ? DIRS[entry.dir] : entry.dir;
    }
    out.push({ ...structuredClone(entry), alias, pos, dir });
  }
  out.sort((a, b) => (b.pos[0] - a.pos[0]) || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0) || (a.pos[1] - b.pos[1]));
  return out;
}

const shiftSorted = (list, dr, dc) => (Array.isArray(list) ? list : [])
  .map(([r, c]) => [r + dr, c + dc])
  .sort((a, b) => a[0] - b[0] || a[1] - b[1]);
const mirrorSorted = (list) => (Array.isArray(list) ? list : [])
  .map(([r, c]) => [r, STANDARD_COLS - 1 - c])
  .sort((a, b) => a[0] - b[0] || a[1] - b[1]);

/** Standard deployTiles for the 19×21 board (normal +7 rows; bossLeft -7/-17; bossRight mirrors bossLeft). */
export function standardStageDeployTiles(stage) {
  const dt = stage?.deployTiles || {};
  const empty = () => ({ melee: [], rangedOnly: [], changedByDevices: [] });
  if (!hasRegions(stage)) {
    const firstHalf = (Array.isArray(dt.normal?.melee) ? dt.normal.melee : [])
      .filter(([r, c]) => r >= 0 && r <= 3 && c >= 1 && c <= 7)
      .map(([r, c]) => [r + 9, c + 2])
      .sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    return { normal: { melee: firstHalf, rangedOnly: [], changedByDevices: [] }, bossLeft: empty(), bossRight: empty() };
  }
  const n = dt.normal || {};
  const bl = dt.bossLeft || {};
  const normal = {
    melee: shiftSorted(n.melee, 7, 0),
    rangedOnly: shiftSorted(n.rangedOnly, 7, 0),
    changedByDevices: shiftSorted(n.changedByDevices, 7, 0),
  };
  const bossLeft = {
    melee: shiftSorted(bl.melee, -7, -17),
    rangedOnly: shiftSorted(bl.rangedOnly, -7, -17),
    changedByDevices: shiftSorted(bl.changedByDevices, -7, -17),
  };
  const bossRight = {
    melee: mirrorSorted(bossLeft.melee),
    rangedOnly: mirrorSorted(bossLeft.rangedOnly),
    changedByDevices: mirrorSorted(bossLeft.changedByDevices),
  };
  return { normal, bossLeft, bossRight };
}

/** Convert a native stage object into its standard 19×21 view (same fields as tools/alphaark/fork-data.mjs). */
export function convertStageToStandard(stage) {
  const src = structuredClone({ ...stage, id: stage?.id });
  const regions = hasRegions(src);
  const rows = standardStageRows(src);
  const out = {
    ...src,
    id: src.id,
    size: [STANDARD_ROWS, STANDARD_COLS],
    rows,
    devices: regions ? standardStageDevices(src) : [],
    mapChars: regions ? standardStageMapChars(src) : [],
    deployTiles: standardStageDeployTiles(src),
    groundPaths: {},
    groundPathsWithDevices: {},
  };
  for (const key of ['layout', 'overviewRect', 'battleRects', 'regionSchema', 'regions', 'arena']) delete out[key];
  return out;
}

const stageViewCache = new WeakMap();
/**
 * Cached standard 19×21 stage for the tokenizer's SH_MAP_FEAT; a classic 19×21 stage is returned as-is. Returns null
 * when the stage has no representable standard view. The input stage is never mutated.
 */
export function standardStageView(stage) {
  if (!stage || typeof stage !== 'object' || !Array.isArray(stage.rows)) return null;
  const rows = stage.rows;
  if (rows.length === STANDARD_ROWS && rows.every((line) => typeof line === 'string' && line.length === STANDARD_COLS)) return stage;
  if (stageViewCache.has(stage)) return stageViewCache.get(stage);
  let view;
  try { view = convertStageToStandard(stage); } catch { view = null; }
  stageViewCache.set(stage, view);
  return view;
}

function identityTransform(field) {
  return {
    identity: true, native: false, field, mirrored: false, regionId: null, deployRect: null,
    pointToStandard: (p) => p,
    pointToNative: (p) => p,
    keyToStandard: (k) => k,
    keyToNative: (k) => k,
  };
}

function parseKey(k) {
  if (typeof k !== 'string') return null;
  const [r, c] = k.split(',').map(Number);
  return Number.isInteger(r) && Number.isInteger(c) ? [r, c] : null;
}

/**
 * The authoritative native absolute stage coordinate ↔ standard board coordinate transform for the player's current
 * native region and deploy field:
 *   normal / bossL (not mirrored): standardRow = 9 + (r - deployRect.r0), standardCol = c - deployRect.c0
 *   mirrored (bossR, duo *.R):     standardCol = deployRect.c1 - c
 * For the solo bottom-left normal region this is (+7 rows, same col); for bossL it is (-8 rows, same col); for bossR
 * it is (-8 rows, 20 - col).
 */
export function standardBoardTransform(stage, { field = 'normal', region = null } = {}) {
  if (!stage) return null;
  if (!hasRegions(stage)) {
    if (Array.isArray(stage.rows) && stage.rows.length === STANDARD_ROWS) return identityTransform(field);
    return null;
  }
  const rect = region?.deployRect;
  if (!rect || !Number.isInteger(rect.r0) || !Number.isInteger(rect.r1) || !Number.isInteger(rect.c0) || !Number.isInteger(rect.c1)) return null;
  const mirrored = region?.source?.side ? region.source.side === 'R' : field === 'bossR';
  const pointToStandard = (p) => {
    if (!Array.isArray(p) || p.length < 2 || !Number.isFinite(p[0]) || !Number.isFinite(p[1])) return p;
    const r = BOARD_R0 + (p[0] - rect.r0);
    const c = mirrored ? rect.c1 - p[1] : p[1] - rect.c0;
    return [r, c, ...p.slice(2)];
  };
  const pointToNative = (p) => {
    if (!Array.isArray(p) || p.length < 2 || !Number.isFinite(p[0]) || !Number.isFinite(p[1])) return p;
    const r = rect.r0 + (p[0] - BOARD_R0);
    const c = mirrored ? rect.c1 - p[1] : rect.c0 + p[1];
    return [r, c, ...p.slice(2)];
  };
  const keyToStandard = (k) => { const p = parseKey(k); return p ? pointToStandard(p).slice(0, 2).join(',') : k; };
  const keyToNative = (k) => { const p = parseKey(k); return p ? pointToNative(p).slice(0, 2).join(',') : k; };
  return {
    identity: false, native: true, field, mirrored, regionId: region.id ?? null,
    deployRect: { r0: rect.r0, r1: rect.r1, c0: rect.c0, c1: rect.c1 },
    pointToStandard, pointToNative, keyToStandard, keyToNative,
  };
}

function waveOffset(id, kind) {
  // act2 (covenant) and the training templates already use standard 19x21 coordinates; only act3 regulation waves are
  // local-template coordinates that need placing at the template offsets.
  if (typeof id === 'string' && /^act[12]autochess_/.test(id)) return [0, 0];
  if (kind === 'boss' || kind === 'hidden') return [1, 2];
  return [9, 2];
}

function mapMotion(motion, id) {
  if (typeof motion === 'number') {
    if (!Object.hasOwn(MOTIONS, motion)) throw new Error(`wave ${id}: unknown motion ${motion}`);
    return MOTIONS[motion];
  }
  return motion;
}

/** One wave's routes/extraRoutes/devices in standard stage coordinates and named motions (convertForkWave). */
export function standardWaveView(id, wave, kind = wave?.kind ?? null) {
  if (!wave || typeof wave !== 'object') return wave;
  const [dr, dc] = waveOffset(id, kind);
  const shift = (p) => (Array.isArray(p) && p.length >= 2 && Number.isFinite(p[0]) && Number.isFinite(p[1])
    ? [p[0] + dr, p[1] + dc, ...p.slice(2)]
    : p);
  const mapRoute = (route) => {
    if (!route || typeof route !== 'object') return route;
    const out = { ...route };
    if ('motion' in out) out.motion = mapMotion(route.motion, id);
    if (Array.isArray(route.start)) out.start = shift(route.start);
    if (Array.isArray(route.end)) out.end = shift(route.end);
    if (Array.isArray(route.checkpoints)) {
      out.checkpoints = route.checkpoints.map((cp) => {
        if (Array.isArray(cp)) {
          if (cp.length === 2 && Number.isFinite(cp[0]) && Number.isFinite(cp[1])) return [cp[0] + dr, cp[1] + dc];
          return cp;
        }
        if (cp && typeof cp === 'object' && Array.isArray(cp.pos)) return { ...cp, pos: shift(cp.pos) };
        return cp;
      });
    }
    if (Array.isArray(route.steps)) {
      out.steps = route.steps.map((step) => {
        const s = { ...step };
        if (Array.isArray(step.p)) s.p = shift(step.p);
        return s;
      });
    }
    return out;
  };
  const out = { ...wave };
  out.id = wave.id ?? id;
  out.routes = (wave.routes || []).map(mapRoute);
  if (Array.isArray(wave.extraRoutes)) out.extraRoutes = wave.extraRoutes.map(mapRoute);
  if (Array.isArray(wave.devices)) {
    out.devices = wave.devices.map((d) => {
      const dev = structuredClone(d);
      if (Array.isArray(d.pos)) dev.pos = shift(d.pos);
      if (typeof d.dir === 'number') dev.dir = DIRS[d.dir] ?? d.dir;
      return dev;
    });
  }
  return out;
}

/**
 * A tokenizer-only view of (m, ps) that serves the standard stage from gd.stage(), clears mapFeatUnknown, and maps
 * board keys into standard board coordinates. The real match / player objects stay untouched.
 */
export function alphaarkTokenizerView({ m, ps, stage, stageId, transform = null }) {
  const gd0 = ps?.gd || m?.gd || null;
  let gdView = gd0;
  if (gd0) {
    gdView = Object.create(gd0);
    Object.defineProperty(gdView, 'stage', {
      value: (id) => (id === stageId ? stage : (typeof gd0.stage === 'function' ? gd0.stage(id) : null)),
      writable: true, configurable: true,
    });
  }
  const mView = Object.create(m);
  Object.defineProperties(mView, {
    stage: { value: stage, writable: true, configurable: true },
    mapFeatUnknown: { value: false, writable: true, configurable: true },
    gd: { value: gdView, writable: true, configurable: true },
  });
  const psView = Object.create(ps);
  const props = { gd: { value: gdView, writable: true, configurable: true } };
  if (transform && !transform.identity && ps?.board instanceof Map) {
    props.board = { value: new Map([...ps.board].map(([k, p]) => [transform.keyToStandard(k), p])), writable: true, configurable: true };
  }
  Object.defineProperties(psView, props);
  return { m: mView, ps: psView };
}

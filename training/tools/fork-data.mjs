// training/tools/fork-data.mjs — convert this fork's native 规程 V3_1_1 stages/waves into the
// standard 19×21 layout the Rust environment (and its placement generator) expects. The old
// tools/alphaark/fork-data.mjs path is a compatibility shim.
//
// The fork ships the official 36×55 multi-region atlas as `stages.json` (layout multiRegion):
// sub_01 = one player's 7×20 block, sub_02 = the shared 6×21 road block, sub_03 = the 13×21
// boss/preview block. The standard 盟约 board keeps the same cells at rows 0..18 / cols 0..20;
// see tools/versions/layouts.mjs (`composeRegulationStage`) for the original composition rules.
// `waves.json` keeps official local-template coordinates and numeric motions (0 WALK, 1 FLY,
// 2 E_NUM); the standard files place the templates at fixed offsets and use motion names.
//
// This module only transforms data for training/evaluation snapshots under training/.runs/;
// the fork's own game data stays untouched.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { computeGroundPaths } from '../../server/sim/groundPaths.js';

/** AlphaArk's version id / raw data slug. */
export const ALPHAARK_VERSION = 'act3autochess@V3_1_1';
export const ALPHAARK_VERSION_SLUG = 'act3autochess-v3_1_1';

const DIRS = ['UP', 'RIGHT', 'DOWN', 'LEFT'];
const MOTIONS = { 0: 'WALK', 1: 'FLY', 2: 'E_NUM' };
const STANDARD_ROWS = 19;
const STANDARD_COLS = 21;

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
export function convertForkStageRows(stage) {
  const id = stage?.id ?? '?';
  const atlas = stage?.rows;
  if (!Array.isArray(atlas)) throw new Error(`stage ${id}: rows missing`);
  const tileKeys = stage?.tiles && typeof stage.tiles === 'object' ? stage.tiles : {};
  const filler = Object.hasOwn(tileKeys, '#') ? '#' : null;
  if (!filler) throw new Error(`stage ${id}: no '#' filler tile`);

  if (!Array.isArray(stage.regions) || stage.regions.length === 0) {
    // act3autochess_escaped_single / _multi: a 5×17 template centered on the standard board (rows 9..12).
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
export function convertForkStageDevices(stage) {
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
export function convertForkStageMapChars(stage) {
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

/** Standard deployTiles for the 19×21 board (normal shifts +7 rows; bossLeft -7/-17; bossRight mirrors bossLeft). */
export function convertForkStageDeployTiles(stage) {
  const dt = stage?.deployTiles || {};
  const empty = () => ({ melee: [], rangedOnly: [], changedByDevices: [] });
  if (!Array.isArray(stage?.regions) || stage.regions.length === 0) {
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

/** Convert one native stage object into a standard 19×21 stage (fork tiles/semantics preserved). */
export function convertForkStage(id, stage) {
  const src = structuredClone({ ...stage, id: stage?.id ?? id });
  const hasRegions = Array.isArray(src.regions) && src.regions.length > 0;
  const rows = convertForkStageRows(src);
  const out = {
    ...src,
    id: src.id ?? id,
    size: [STANDARD_ROWS, STANDARD_COLS],
    rows,
    devices: hasRegions ? convertForkStageDevices(src) : [],
    mapChars: hasRegions ? convertForkStageMapChars(src) : [],
    deployTiles: convertForkStageDeployTiles(src),
    groundPaths: {},
    groundPathsWithDevices: {},
  };
  for (const key of ['layout', 'overviewRect', 'battleRects', 'regionSchema', 'regions', 'arena']) delete out[key];
  const gp = computeGroundPaths(out);
  out.groundPaths = gp.groundPaths;
  out.groundPathsWithDevices = gp.groundPathsWithDevices;
  if (hasRegions) {
    for (const d of out.devices) {
      if (!inStandard(d.pos)) throw new Error(`stage ${id}: device ${d.alias || d.key} mapped out of bounds (${d.pos})`);
      if (Array.isArray(d.rangeTiles)) {
        for (const p of d.rangeTiles) {
          if (Array.isArray(p) && p.length >= 2 && !inStandard(p)) throw new Error(`stage ${id}: device range tile out of bounds (${p})`);
        }
      }
    }
  }
  return out;
}

const inStandard = ([r, c]) => Number.isInteger(r) && Number.isInteger(c)
  && r >= 0 && r < STANDARD_ROWS && c >= 0 && c < STANDARD_COLS;

/** Convert the whole stages.json map. */
export function convertForkStages(stages) {
  /** @type {Record<string, any>} */
  const out = {};
  for (const [id, stage] of Object.entries(stages || {})) out[id] = convertForkStage(id, stage);
  return out;
}

function waveOffset(id, kind) {
  if (id.startsWith('act1autochess_tr')) return [0, 0];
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

/** Convert one native wave template into standard coordinates / named motions. */
export function convertForkWave(id, wave) {
  const [dr, dc] = waveOffset(id, wave?.kind);
  const shift = (p) => (Array.isArray(p) && p.length >= 2 && Number.isFinite(p[0]) && Number.isFinite(p[1])
    ? [p[0] + dr, p[1] + dc, ...p.slice(2)]
    : p);
  const mapRoute = (route) => {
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
  const out = structuredClone(wave);
  out.id = wave?.id ?? id;
  out.routes = (wave?.routes || []).map(mapRoute);
  if (Array.isArray(wave?.extraRoutes)) out.extraRoutes = wave.extraRoutes.map(mapRoute);
  if (Array.isArray(wave?.devices)) {
    out.devices = wave.devices.map((d) => {
      const dev = structuredClone(d);
      if (Array.isArray(d.pos)) dev.pos = shift(d.pos);
      if (typeof d.dir === 'number') dev.dir = DIRS[d.dir] ?? d.dir;
      return dev;
    });
  }
  return out;
}

/** Convert the whole waves.json map. */
export function convertForkWaves(waves) {
  /** @type {Record<string, any>} */
  const out = {};
  for (const [id, wave] of Object.entries(waves || {})) out[id] = convertForkWave(id, wave);
  return out;
}

/** Copy a version directory, replacing stages.json / waves.json with the converted standard forms. */
export function convertVersionData(versionDir, outVersionDir) {
  fs.mkdirSync(outVersionDir, { recursive: true });
  for (const ent of fs.readdirSync(versionDir, { withFileTypes: true })) {
    const src = path.join(versionDir, ent.name);
    const dst = path.join(outVersionDir, ent.name);
    if (ent.isDirectory()) {
      fs.cpSync(src, dst, { recursive: true });
    } else if (ent.name === 'stages.json') {
      const raw = JSON.parse(fs.readFileSync(src, 'utf8'));
      fs.writeFileSync(dst, JSON.stringify(convertForkStages(raw)));
    } else if (ent.name === 'waves.json') {
      const raw = JSON.parse(fs.readFileSync(src, 'utf8'));
      fs.writeFileSync(dst, JSON.stringify(convertForkWaves(raw)));
    } else {
      fs.copyFileSync(src, dst);
    }
  }
  return outVersionDir;
}

/** Repository root of this fork (…/stronghold-protocol-secondary-development-download). */
export const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

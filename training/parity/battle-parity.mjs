#!/usr/bin/env node
// training/parity/battle-parity.mjs
//
// Phase 2 JS <-> Rust battle parity foundation. It builds a small deterministic
// battle corpus from the staged training artifacts (simdata / tables / loadout),
// traces the battles in JS with training/engine/tools/synth_ref.mjs, compares
// them against the Rust engine with training/engine/target/release/sim_check,
// and reports identical / mismatched scenarios, field-level differences and
// separate unsupported/todo capability gaps.
//
// It never rebuilds Rust and never runs training. All writes stay in a temp
// directory (kept only with --keep) or the optional --out report file.
//
// Internal (spawned by this file): --internal-emit-specs
//   runs with a version's JS data and server code (staged repo when present)
//   and writes the deterministic BattleSpec records for synth_ref.mjs.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { VERSION_SPECS, defaultRepoRoot, resolveEnvironment, relPath } from './capability-manifest.mjs';
import { alphaarkForkEnv, versionInfo } from '../tools/fork-training.mjs';

export const SCHEMA = 'training-battle-parity/1';
export const TOOL = 'training/parity/battle-parity.mjs';
export const DEFAULT_VERSION = 'act2autochess';
export const DEFAULT_SEED = 20261224;
export const DEFAULT_MAX = 2;
export const LINEUP_SIZE = 4;
export const ALL_VERSIONS = Object.freeze(['act2autochess', 'act3autochess@V3_1', 'act3autochess@V3_1_1']);
export const CORPUS_PRESETS = Object.freeze({
  default: Object.freeze({ versions: Object.freeze([DEFAULT_VERSION]), max: DEFAULT_MAX }),
  broad: Object.freeze({ versions: ALL_VERSIONS, max: 3 }),
});
export const SIM_CHECK_ENV_MODES = Object.freeze(['both', 'plain', 'eval']);
export const SIM_CHECK_ENV_KEYS = Object.freeze([
  'SH_REAL_FIXES', 'SH_ENEMY_BUFFS', 'SH_ITEM_ROW', 'SH_DEV_FIXES', 'SH_OFFER_LOCK', 'SH_LIVE_LAYERS',
  'ECON_MODE', 'ECON_VERSION', 'ECON_POTENTIAL', 'ECON_DIY', 'SH_BOSSES', 'SH_MAP_FEAT', 'ECON_NOHUNT',
]);
export const FULL_STATE_FIELDS = Object.freeze(['id', 'kind', 'defId', 'alive', 'deployed', 'x', 'y', 'hp', 'sp', 'buffs']);

export const BOUNDARIES = Object.freeze([
  Object.freeze({
    kind: 'todo', id: 'live-match-sh-dump-battles',
    message: 'Live mid-match capture through SH_DUMP_BATTLES / sh_env (sh_env game -> jsref/synth_ref -> sim_check) is not wired in this foundation; the harness compares fixed rehearsal battle specs from staged tables/loadout.',
  }),
  Object.freeze({
    kind: 'unsupported', id: 'scenario-content-coverage',
    message: 'The fixed scenarios field operators from the staging loadout on normal round-1 waves only (no items, bonds, bands, DIY picks, stand-ins, token placements, boss/hidden/unite fields or act3 native multi-region maps).',
  }),
  Object.freeze({
    kind: 'todo', id: 'digest-fields-outside-full-state',
    message: 'sim_check full_state serializes units only; per-player DP and team LP are in the digest but not in full_state, so a digest-only tick difference whose full_state matches is reported without an exact field.',
  }),
]);

const VERSION_ALIASES = Object.freeze({
  act2: 'act2autochess',
  covenant: 'act2autochess',
  act2autochess: 'act2autochess',
  v3_1: 'act3autochess@V3_1',
  V3_1: 'act3autochess@V3_1',
  'act3autochess@V3_1': 'act3autochess@V3_1',
  v3_1_1: 'act3autochess@V3_1_1',
  V3_1_1: 'act3autochess@V3_1_1',
  'act3autochess@V3_1_1': 'act3autochess@V3_1_1',
});

export function resolveVersionId(raw) {
  return VERSION_ALIASES[String(raw)] || null;
}

export function resolveVersionSpec(raw) {
  const id = resolveVersionId(raw);
  return id ? VERSION_SPECS.find((v) => v.id === id) || null : null;
}

function isFile(p) {
  try { return fs.statSync(p).isFile(); } catch { return false; }
}

function isDir(p) {
  try { return fs.statSync(p).isDirectory(); } catch { return false; }
}

function readTextSafe(p) {
  try { return fs.readFileSync(p, 'utf8'); } catch { return null; }
}

function readJsonSafe(p) {
  try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return null; }
}

function sha256File(p) {
  try { return crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex'); } catch { return null; }
}

function sortObject(obj) {
  const out = {};
  for (const k of Object.keys(obj).sort()) out[k] = obj[k];
  return out;
}

function toPosix(p) {
  return String(p).replace(/\\/g, '/');
}

function cleanModule(moduleId) {
  return typeof moduleId === 'string' && moduleId.length > 0 && moduleId !== 'none' ? moduleId : null;
}

// ------------------------------------------------------------------------------------------------------- arguments

export function parseBattleParityArgs(argv) {
  const o = {
    versions: [],
    max: DEFAULT_MAX,
    seed: DEFAULT_SEED,
    corpus: null,
    envMode: 'both',
    keep: false,
    json: false,
    out: null,
    dryRun: false,
    repoRoot: null,
    engineDir: null,
    runsRoot: null,
    dataRoot: null,
    help: false,
  };
  let versionsGiven = false;
  let maxGiven = false;
  const need = (a, i) => {
    const v = argv[i + 1];
    if (v === undefined || v.startsWith('--')) throw new Error(`missing value for ${a}`);
    return v;
  };
  const positiveInt = (a, raw) => {
    if (!/^\d+$/.test(String(raw)) || Number(raw) <= 0) throw new Error(`${a} needs a positive integer (got ${raw})`);
    return Number(raw);
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--version') {
      const vals = need(a, i).split(',').map((x) => x.trim()).filter(Boolean);
      i++;
      if (!vals.length) throw new Error('missing value for --version');
      for (const v of vals) {
        if (v === 'all') o.versions.push(...ALL_VERSIONS);
        else o.versions.push(v);
      }
      versionsGiven = true;
    } else if (a === '--corpus') {
      const raw = need(a, i); i++;
      const key = String(raw).trim().toLowerCase();
      if (!Object.prototype.hasOwnProperty.call(CORPUS_PRESETS, key)) throw new Error(`unknown corpus "${raw}" (use ${Object.keys(CORPUS_PRESETS).join(', ')})`);
      if (o.corpus && o.corpus !== key) throw new Error(`--corpus given more than once (${o.corpus}, ${key})`);
      o.corpus = key;
    } else if (a === '--env-mode') {
      const mode = String(need(a, i)).trim().toLowerCase(); i++;
      if (!SIM_CHECK_ENV_MODES.includes(mode)) throw new Error(`--env-mode must be one of ${SIM_CHECK_ENV_MODES.join(', ')} (got ${mode})`);
      o.envMode = mode;
    } else if (a === '--max') {
      o.max = positiveInt(a, need(a, i)); i++;
      maxGiven = true;
    } else if (a === '--seed') {
      const raw = need(a, i); i++;
      if (!/^\d+$/.test(String(raw))) throw new Error(`--seed needs a non-negative integer (got ${raw})`);
      o.seed = Number(raw);
    } else if (a === '--keep') o.keep = true;
    else if (a === '--json') o.json = true;
    else if (a === '--out') { o.out = need(a, i); i++; }
    else if (a === '--dry-run') o.dryRun = true;
    else if (a === '--repo') { o.repoRoot = need(a, i); i++; }
    else if (a === '--engine') { o.engineDir = need(a, i); i++; }
    else if (a === '--runs') { o.runsRoot = need(a, i); i++; }
    else if (a === '--data') { o.dataRoot = need(a, i); i++; }
    else if (a === '--help' || a === '-h') o.help = true;
    else throw new Error(`unknown option: ${a}`);
  }
  const preset = o.corpus ? CORPUS_PRESETS[o.corpus] : null;
  if (!versionsGiven) o.versions = preset ? [...preset.versions] : [DEFAULT_VERSION];
  if (!maxGiven && preset) o.max = preset.max;
  if (!o.versions.length) o.versions = [DEFAULT_VERSION];
  o.versions = [...new Set(o.versions.map((v) => resolveVersionId(v) || v))];
  return o;
}

// ---------------------------------------------------------------------------------------------------------- planning

/** Deterministic normal-stage rotation: scenario index i uses stages[i % stages.length] (wraps, negative-safe). */
export function stageForScenario(stages, index) {
  if (!Array.isArray(stages) || !stages.length) return null;
  const n = stages.length;
  const i = Math.trunc(Number(index) || 0);
  return stages[((i % n) + n) % n];
}

/**
 * Deterministic scenario plan: `max` scenarios per version, fixed base seed, staged loadout entries in sorted order,
 * each lineup a sliding window of LINEUP_SIZE operators (skill/module kept as written in tables loadout.json).
 */
export function buildScenarioPlan({ version, max = DEFAULT_MAX, seed = DEFAULT_SEED, loadout = {} } = {}) {
  const spec = resolveVersionSpec(version);
  if (!spec) throw new Error(`unknown version "${version}" (use ${VERSION_SPECS.map((v) => v.id).join(', ')})`);
  const entries = Object.entries(loadout && typeof loadout === 'object' ? loadout : {})
    .map(([chessId, lo]) => ({
      chessId,
      skillIndex: lo && lo.skill != null && Number.isInteger(Number(lo.skill)) ? Number(lo.skill) : (lo && lo.skillIndex != null && Number.isInteger(Number(lo.skillIndex)) ? Number(lo.skillIndex) : null),
      moduleId: cleanModule(lo && (lo.module ?? lo.moduleId)),
    }))
    .filter((e) => e.chessId)
    .sort((a, b) => (a.chessId < b.chessId ? -1 : a.chessId > b.chessId ? 1 : 0));
  if (!entries.length) return [];
  const lineupSize = Math.min(LINEUP_SIZE, entries.length);
  const baseSeed = (Number(seed) >>> 0) || 1;
  const out = [];
  for (let i = 0; i < max; i++) {
    const start = (i * 3) % entries.length;
    const lineup = [];
    for (let k = 0; k < lineupSize; k++) {
      const e = entries[(start + k) % entries.length];
      lineup.push({ chessId: e.chessId, skillIndex: e.skillIndex, moduleId: e.moduleId });
    }
    const s = ((baseSeed + i) >>> 0) || (i + 1);
    out.push({ id: `bp-${spec.short}-${i}`, index: i, seed: s, lineup });
  }
  return out;
}

// -------------------------------------------------------------------------------------------------------- artifacts

export function resolveBattleArtifacts({ repoRoot = defaultRepoRoot(), version, engineDir = null, runsRoot = null, dataRoot = null } = {}) {
  const spec = resolveVersionSpec(version);
  if (!spec) throw new Error(`unknown version "${version}"`);
  const env = resolveEnvironment({ repoRoot, engineDir, runsRoot, dataRoot });
  const runCandidates = [];
  for (const r of [env.runs.path, path.join(env.repoRoot, 'training/.runs'), path.join(env.repoRoot, 'training/alphaark/.runs'), path.join(env.repoRoot, 'training/runs')]) {
    const abs = path.resolve(r);
    if (!runCandidates.includes(abs)) runCandidates.push(abs);
  }
  let stagingDir = null;
  for (const r of runCandidates) {
    const st = path.join(r, spec.stagingDirName);
    if (isDir(path.join(st, 'generated'))) { stagingDir = st; break; }
  }
  if (!stagingDir) stagingDir = path.join(env.runs.path, spec.stagingDirName);
  const genDir = path.join(stagingDir, 'generated');
  const simdataPrimary = path.join(genDir, spec.simdataFile);
  let simdata = simdataPrimary;
  let simdataFallback = false;
  if (!isFile(simdata)) {
    for (const fb of spec.simdataFallbacks || []) {
      if (isFile(path.join(genDir, fb))) { simdata = path.join(genDir, fb); simdataFallback = true; break; }
    }
  }
  const tables = path.join(genDir, spec.tablesFile);
  const stagedRepo = path.join(stagingDir, 'repo');
  const stagedRepoOk = isDir(stagedRepo) && isFile(path.join(stagedRepo, 'server/sim/Battle.js')) && isFile(path.join(stagedRepo, 'tools/versions/runtime.mjs'));
  const jsRepo = stagedRepoOk ? stagedRepo : path.resolve(env.repoRoot);
  const binaryName = process.platform === 'win32' ? 'sim_check.exe' : 'sim_check';
  const simCheckCandidates = [
    path.join(env.engine.path, 'target', 'release', binaryName),
    path.join(env.engine.path, 'target', 'release', 'sim_check'),
  ];
  const simCheck = simCheckCandidates.find(isFile) || simCheckCandidates[0];
  const synthRef = path.join(env.engine.path, 'tools', 'synth_ref.mjs');
  const simone = path.join(env.engine.path, 'tools', 'simone.mjs');
  const envRuns = stagingDir;
  return {
    spec,
    repoRoot: env.repoRoot,
    engineDir: env.engine.path,
    runsRoot: path.dirname(envRuns),
    stagingDir,
    genDir,
    simdata,
    simdataFallback,
    tables,
    jsRepo,
    jsRepoKind: stagedRepoOk ? 'staging' : 'main',
    simCheck,
    synthRef,
    simone,
  };
}

// ------------------------------------------------------------------------------------------------------- spec output

/**
 * Build the fixed BattleSpec records (using the selected version's JS data + server code) and write:
 *   specsOut: one { r, i, name, seed, fieldId, cap, spec } per line, for training/engine/tools/synth_ref.mjs
 *   planOut:  deterministic resolved scenario metadata (stage, wave, placed loadout, ticks cap)
 */
export async function emitScenarioSpecs({ version, jsRepo, tablesFile, specsOut, planOut, max = DEFAULT_MAX, seed = DEFAULT_SEED }) {
  const specInfo = resolveVersionSpec(version);
  if (!specInfo) throw new Error(`unknown version "${version}"`);
  const repo = path.resolve(jsRepo);
  const R = (p) => pathToFileURL(path.join(repo, p)).href;
  await import(R('tools/versions/runtime.mjs'));
  const { getData } = await import(R('server/data.js'));
  const { buildBattleSpec } = await import(R('server/sim/spec.js'));
  const { GameData } = await import(R('server/match/gamedata.js'));
  const { setupMatchWaves, buildNormalWave } = await import(R('server/match/waves.js'));
  const { createRng, deriveSeed } = await import(R('server/sim/rng.js'));
  const { buildDeployMap, canPlace, positionClass, tileKey } = await import(R('server/match/board.js'));
  const { GEO } = await import(R('shared/constants.js'));
  const { rehearsalCap } = await import(R('server/sim/rehearsal.js'));
  const { isMultiRegionStage } = await import(R('shared/stageRegions.js'));
  const { resolveRecordLoadout } = await import(R('shared/loadoutRecord.js'));

  const quiet = { warn() {}, error() {}, info() {}, log() {}, debug() {} };
  const data = getData({ log: quiet });
  const tables = JSON.parse(fs.readFileSync(tablesFile, 'utf8'));
  const plan = buildScenarioPlan({ version: specInfo.id, max, seed, loadout: tables.loadout || {} });
  if (!plan.length) throw new Error('staging loadout table has no entries');
  for (const sc of plan) {
    for (const u of sc.lineup) if (!data.chess || !data.chess[u.chessId]) throw new Error(`staging loadout chess "${u.chessId}" is not in this version's data`);
  }

  const modes = data.config && data.config.modes ? data.config.modes : {};
  const modeId = modes.mode_single_20 ? 'mode_single_20' : (Object.keys(modes).find((id) => id.startsWith('mode_single_')) || Object.keys(modes)[0]);
  if (!modeId) throw new Error('data.config.modes has no single-player mode');
  const gd = new GameData(data, modeId);
  const mode = modes[modeId];
  const stages = (mode.stages || []).filter((id) => data.stages && data.stages[id] && !isMultiRegionStage(data.stages[id]));
  const fallbackStages = stages.length ? stages : Object.keys(data.stages || {}).filter((id) => !isMultiRegionStage(data.stages[id]));
  if (!fallbackStages.length) throw new Error(`no usable normal stage for mode ${modeId}`);
  const round = 1;
  const pid = 'p1';
  const lines = [];
  const scenarios = [];
  for (const sc of plan) {
    const stageId = stageForScenario(fallbackStages, sc.index);
    const stage = data.stages[stageId];
    const map = buildDeployMap(stage, { field: 'normal' });
    const bounds = map.field || { r0: 9, r1: 12, c0: 2, c1: 10 };
    const traffic = new Map();
    for (const [key, tiles] of Object.entries(stage.groundPaths || {})) {
      const parts = String(key).split('->');
      if (parts.length < 2) continue;
      const [tr] = parts[1].split(',').map(Number);
      if (!(tr >= 9)) continue;
      for (const t of tiles) {
        const r = t[0], c = t[1];
        if (r >= bounds.r0 && r <= bounds.r1 && c >= bounds.c0 && c <= bounds.c1) traffic.set(tileKey(r, c), (traffic.get(tileKey(r, c)) || 0) + 1);
      }
    }
    const pathList = [...traffic.keys()].map((k) => k.split(',').map(Number));
    const dist = (r, c) => (pathList.length ? Math.min(...pathList.map(([pr, pc]) => Math.max(Math.abs(pr - r), Math.abs(pc - c)))) : 9);
    const used = new Set();
    const order = sc.lineup.slice().sort((a, b) => {
      const ma = positionClass(data.chess[a.chessId]) === 'melee' ? 1 : 0;
      const mb = positionClass(data.chess[b.chessId]) === 'melee' ? 1 : 0;
      return (mb - ma)
        || (ma ? ((data.chess[b.chessId].stats && data.chess[b.chessId].stats.blockCnt) || 0) - ((data.chess[a.chessId].stats && data.chess[a.chessId].stats.blockCnt) || 0) : 0)
        || (a.chessId < b.chessId ? -1 : a.chessId > b.chessId ? 1 : 0);
    });
    const units = [];
    for (const w of order) {
      const cls = positionClass(data.chess[w.chessId]);
      const tiles = [];
      for (let r = bounds.r1; r >= bounds.r0; r--) for (let c = bounds.c0; c <= bounds.c1; c++) {
        if (!used.has(tileKey(r, c)) && canPlace(map, cls, r, c)) tiles.push([r, c]);
      }
      if (cls === 'melee') {
        tiles.sort((a, b) => ((traffic.get(tileKey(b[0], b[1])) || 0) - (traffic.get(tileKey(a[0], a[1])) || 0)) || a[0] - b[0] || a[1] - b[1]);
      } else {
        tiles.sort((a, b) => {
          const da = dist(a[0], a[1]), db = dist(b[0], b[1]);
          const ra = da === 0 ? 1.5 : da, rb = db === 0 ? 1.5 : db;
          return ra - rb || a[0] - b[0] || a[1] - b[1];
        });
      }
      if (!tiles.length) continue;
      const [r, c] = tiles[0];
      used.add(tileKey(r, c));
      const resolved = resolveRecordLoadout(data.chess[w.chessId], { skillIndex: w.skillIndex ?? null, moduleId: w.moduleId ?? null, potential: 1 }) || { skillIndex: w.skillIndex ?? null, moduleId: w.moduleId ?? null };
      const u = { uid: units.length + 1, kind: 'chess', chessId: w.chessId, row: r, col: c, dir: 'RIGHT', items: [], potential: 1, cultivate: 0 };
      if (resolved.skillIndex != null) u.skillIndex = resolved.skillIndex;
      if (resolved.moduleId != null) u.moduleId = resolved.moduleId;
      units.push(u);
    }
    if (!units.length) throw new Error(`no deployable tile for scenario ${sc.id} on ${stageId}`);
    const wave = buildNormalWave(gd, createRng(deriveSeed(sc.seed, 'waves')), setupMatchWaves(gd, createRng(deriveSeed(sc.seed, 'setup'))), round);
    const spawns = wave.spawns.map((s) => ({ ...s, ownerPlayerId: pid }));
    const spec = buildBattleSpec({
      battleId: sc.id, fieldId: 'r:ai_0', kind: 'normal', seed: sc.seed, modeId, round, stageId,
      rect: { ...GEO.NORMAL_RECT }, timeLimit: wave.timeLimit,
      players: [{ playerId: pid, seat: 0, side: 'L', colOffset: 0, units, bonds: {}, bandId: null, playerEffects: [], deviceOverrides: {} }],
      spawns, routes: wave.routes, flags: { layerGainsEnabled: true, ...gd.dp },
      enemyOverrides: wave.overrides, waveId: wave.templateId,
    });
    const cap = rehearsalCap(wave.timeLimit);
    lines.push(JSON.stringify({ r: round, i: sc.index, name: sc.id, seed: sc.seed, fieldId: 'r:ai_0', cap, spec }));
    scenarios.push({
      id: sc.id, index: sc.index, seed: sc.seed, modeId, round, stageId, waveId: wave.templateId, cap,
      lineup: units.map((u) => ({ chessId: u.chessId, skillIndex: u.skillIndex ?? null, moduleId: u.moduleId ?? null, row: u.row, col: u.col })),
      spawns: spawns.length, timeLimit: wave.timeLimit,
    });
  }
  fs.writeFileSync(specsOut, `${lines.join('\n')}\n`);
  fs.writeFileSync(planOut, `${JSON.stringify({ schema: SCHEMA, version: specInfo.id, modeId, round, scenarios }, null, 2)}\n`);
  return { scenarios, modeId, round };
}

// ---------------------------------------------------------------------------------------------------------- parsing

function parseLooseValue(raw) {
  const s = String(raw).trim();
  if (s === 'null') return null;
  if (s === 'true') return true;
  if (s === 'false') return false;
  if (/^-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(s)) return Number(s);
  if (s.startsWith('[') || s.startsWith('{')) {
    try { return JSON.parse(s); } catch { return raw; }
  }
  return raw;
}

export function parseSimCheckDetailLines(text) {
  const fields = [];
  const notes = [];
  if (text == null || String(text).trim() === '') return { fields, fieldCounts: {}, notes };
  for (const rawPart of String(text).split(' | ')) {
    const part = rawPart.trim();
    if (!part) continue;
    if (part.startsWith('(') && part.endsWith(')')) { notes.push(part); continue; }
    if (part.startsWith('at checkpoint ')) { notes.push(part); continue; }
    if (part === 'end state:') { notes.push(part); continue; }
    let m = /^unit (\S+) (\S+): js (.*) rust (.*)$/.exec(part);
    if (m) {
      fields.push({ unitId: parseLooseValue(m[1]), field: m[2], js: parseLooseValue(m[3]), rust: parseLooseValue(m[4]) });
      continue;
    }
    m = /^unit count js (\d+) rust (\d+)$/.exec(part);
    if (m) {
      fields.push({ unitId: null, field: 'unitCount', js: Number(m[1]), rust: Number(m[2]) });
      continue;
    }
    m = /^team LP js (.*) rust (.*)$/.exec(part);
    if (m) {
      fields.push({ unitId: null, field: 'teamLp', js: parseLooseValue(m[1]), rust: parseLooseValue(m[2]) });
      continue;
    }
    m = /^reason js (.*) rust (.*)$/.exec(part);
    if (m) {
      fields.push({ unitId: null, field: 'reason', js: parseLooseValue(m[1]), rust: parseLooseValue(m[2]) });
      continue;
    }
    notes.push(part);
  }
  return { fields, fieldCounts: countFields(fields), notes };
}

export function countFields(fields) {
  const out = {};
  for (const f of Array.isArray(fields) ? fields : []) {
    const k = String(f && f.field ? f.field : 'unknown');
    out[k] = (out[k] || 0) + 1;
  }
  return sortObject(out);
}

/**
 * Parse `sim_check <simdata> <ref> --all` stdout.
 * Recognizes identical, first-difference, panic, skipped, summary and panic-summary lines.
 */
export function parseSimCheckOutput(stdout) {
  const result = { ok: 0, different: 0, lines: [], panics: [], summary: { identical: null, different: null } };
  for (const raw of String(stdout || '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    let m = /^(\d+) identical, (\d+) different$/.exec(line);
    if (m) {
      result.summary.identical = Number(m[1]);
      result.summary.different = Number(m[2]);
      result.ok = Number(m[1]);
      result.different = Number(m[2]);
      continue;
    }
    m = /^(\d+)\s*[×x]\s+(.+)$/.exec(line);
    if (m) { result.panics.push({ count: Number(m[1]), message: m[2] }); continue; }
    m = /^(.*):(\d+) r(\d+): (.*)$/.exec(line);
    if (!m) continue;
    const entry = { raw, file: m[1], line: Number(m[2]), round: Number(m[3]), tag: `${m[1]}:${m[2]} r${m[3]}`, status: 'unknown' };
    const rest = m[4];
    let mm = /^identical \((\d+) ticks\)$/.exec(rest);
    if (mm) {
      entry.status = 'identical';
      entry.ticks = Number(mm[1]);
      result.lines.push(entry);
      continue;
    }
    mm = /^first difference at tick (?:Some\((\d+)\)|None) \(ticks js (\d+) rust (\d+)\)(?:\s+(.*))?$/.exec(rest);
    if (mm) {
      entry.status = 'different';
      entry.firstDifferenceTick = mm[1] != null ? Number(mm[1]) : null;
      entry.jsTicks = Number(mm[2]);
      entry.rustTicks = Number(mm[3]);
      const detailText = mm[4] ?? '';
      const d = parseSimCheckDetailLines(detailText);
      entry.detailText = detailText;
      entry.detail = detailText ? detailText.split(' | ') : [];
      entry.fields = d.fields;
      entry.fieldCounts = d.fieldCounts;
      entry.notes = d.notes;
      result.lines.push(entry);
      continue;
    }
    mm = /^panicked: (.*)$/.exec(rest);
    if (mm) {
      entry.status = 'panicked';
      entry.message = mm[1];
      result.lines.push(entry);
      continue;
    }
    mm = /^JS battle has (\d+) handler errors.*skipped$/.exec(rest);
    if (mm) {
      entry.status = 'skipped';
      entry.handlerErrors = Number(mm[1]);
      result.lines.push(entry);
      continue;
    }
    entry.status = 'other';
    entry.message = rest;
    result.lines.push(entry);
  }
  result.totalLines = result.lines.length;
  return result;
}

export function parseFullStateDump(stdout) {
  let found = null;
  for (const raw of String(stdout || '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line.startsWith('[')) continue;
    try {
      const v = JSON.parse(line);
      if (Array.isArray(v) && (v.length === 0 || (Array.isArray(v[0]) && v[0].length >= FULL_STATE_FIELDS.length))) found = v;
    } catch { /* not the dump line */ }
  }
  return found;
}

export function valuesEqual(a, b) {
  if (typeof a === 'number' && typeof b === 'number') return a === b || (Number.isNaN(a) && Number.isNaN(b));
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (!valuesEqual(a[i], b[i])) return false;
    return true;
  }
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    const ka = Object.keys(a), kb = Object.keys(b);
    if (ka.length !== kb.length) return false;
    for (const k of ka) if (!Object.prototype.hasOwnProperty.call(b, k) || !valuesEqual(a[k], b[k])) return false;
    return true;
  }
  return a === b;
}

/** Field-level diff of two sim_check/simone full_state arrays (`[id, kind, defId, alive, deployed, x, y, hp, sp, buffs]`). */
export function diffFullState(jsState, rustState, { maxDetails = 40 } = {}) {
  const details = [];
  if (!Array.isArray(jsState) || !Array.isArray(rustState)) {
    return { equal: false, detailCount: 1, details: [{ unitId: null, field: 'state', js: jsState ?? null, rust: rustState ?? null }], fieldCounts: { state: 1 } };
  }
  if (jsState.length !== rustState.length) {
    details.push({ unitId: null, field: 'unitCount', js: jsState.length, rust: rustState.length });
  }
  const n = Math.min(jsState.length, rustState.length);
  for (let i = 0; i < n; i++) {
    const ja = Array.isArray(jsState[i]) ? jsState[i] : [];
    const ra = Array.isArray(rustState[i]) ? rustState[i] : [];
    const unitId = ja[0] ?? ra[0] ?? i;
    for (let k = 0; k < FULL_STATE_FIELDS.length; k++) {
      if (!valuesEqual(ja[k], ra[k])) details.push({ unitId, field: FULL_STATE_FIELDS[k], js: ja[k], rust: ra[k] });
    }
  }
  return {
    equal: details.length === 0,
    detailCount: details.length,
    details: details.slice(0, maxDetails),
    fieldCounts: countFields(details),
  };
}

// ------------------------------------------------------------------------------------------------------------ runner

function truncateText(s, n = 400) {
  const t = String(s || '').replace(/\r/g, '').trim();
  return t.length > n ? `${t.slice(0, n)}...` : t;
}

function runSync(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, {
    cwd: opts.cwd,
    env: opts.env || process.env,
    encoding: 'utf8',
    timeout: opts.timeout ?? 180000,
    maxBuffer: 32 * 1024 * 1024,
    windowsHide: true,
  });
  return { status: r.status, stdout: r.stdout || '', stderr: r.stderr || '', error: r.error ? String(r.error.message || r.error) : null };
}

export function makeEmptyCounts() {
  return { planned: 0, executed: 0, identical: 0, mismatched: 0, panicked: 0, skipped: 0, jsErrors: 0 };
}

function readRefRecords(refFile) {
  const text = readTextSafe(refFile);
  if (!text) return { records: [], error: 'missing JS reference file' };
  const records = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    try { records.push(JSON.parse(line)); } catch (err) { return { records, error: `bad JS reference JSON at line ${records.length}: ${err.message}` }; }
  }
  return { records, error: null };
}

function parsePlanFile(planFile) {
  const doc = readJsonSafe(planFile);
  return doc && Array.isArray(doc.scenarios) ? doc.scenarios : null;
}

function buildVersionCommands(versionId, artifacts, rel) {
  const script = rel(fileURLToPath(import.meta.url));
  const jsRepoRel = rel(artifacts.jsRepo) || '.';
  const py = 'node';
  return {
    emitSpecs: `${py} ${script} --internal-emit-specs --version ${versionId} --repo ${jsRepoRel} --tables ${rel(artifacts.tables)} --out <work>/specs.jsonl --plan-out <work>/plan.json --max <max> --seed <seed>`,
    synthRef: `SP_REPO=${jsRepoRel} ${py} ${rel(artifacts.synthRef)} <work>/specs.jsonl <work>/ref.jsonl --version ${versionId}`,
    simCheck: `${rel(artifacts.simCheck)} ${rel(artifacts.simdata)} <work>/ref.jsonl --all (plain env)`,
    simCheckEval: `${rel(artifacts.simCheck)} ${rel(artifacts.simdata)} <work>/ref.jsonl --all (alphaarkForkEnv evalMode env)`,
  };
}

/** The fork training/eval environment that sh_env and sh_check would actually run under (battle-parity validates it). */
export function buildSimCheckEnv(artifacts, mode = 'eval') {
  if (mode === 'plain') return { ...process.env };
  if (mode !== 'eval') throw new Error(`unknown sim_check env mode: ${mode}`);
  const spec = artifacts.spec;
  const version = versionInfo({ version: spec.id });
  const stagingRoot = path.resolve(artifacts.stagingDir);
  const trainingRoot = path.resolve(artifacts.engineDir, '..');
  const runsRoot = path.dirname(stagingRoot);
  const P = {
    repo: path.join(stagingRoot, 'repo'),
    generated: artifacts.genDir,
    tables: artifacts.tables,
    diy: spec.diyFile ? path.join(artifacts.genDir, spec.diyFile) : '',
    diyPool: path.join(artifacts.genDir, spec.diyPoolFile),
    simdata: artifacts.simdata,
    alphaarkRoot: trainingRoot,
    runs: runsRoot,
    genrs: spec.genrsFile ? path.join(runsRoot, 'genrs', spec.genrsFile) : '',
    version,
    profile: version.trainingProfile || `vanilla:${version.id}`,
  };
  return alphaarkForkEnv(P, { evalMode: true });
}

/** Small deterministic summary of the rule switches that affect sim_check output. */
export function summarizeSimCheckEnv(env) {
  const out = {};
  for (const k of SIM_CHECK_ENV_KEYS) out[k] = env && Object.prototype.hasOwnProperty.call(env, k) ? (env[k] ?? null) : null;
  return out;
}

function compareSimCheckOutput({ artifacts, actualPlan, refRecords, refOut, checked, env, mode, repoRoot }) {
  const parsed = parseSimCheckOutput(checked.stdout);
  const byLine = new Map(parsed.lines.map((l) => [l.line, l]));
  const counts = makeEmptyCounts();
  counts.planned = actualPlan.length;
  counts.executed = refRecords.length;
  const scenarios = [];
  const mismatches = [];
  const gaps = [];
  const aggFields = {};
  const tag = (g) => ({ ...g, envMode: mode });
  for (let i = 0; i < actualPlan.length; i++) {
    const meta = actualPlan[i];
    const jsRec = refRecords[i] || null;
    const line = byLine.get(i) || null;
    const jsErrors = jsRec ? (Number(jsRec.errors) || 0) : 0;
    const jsBuildError = jsRec && jsRec.buildError ? String(jsRec.buildError) : null;
    const scenario = {
      id: meta.id,
      index: meta.index ?? i,
      seed: meta.seed,
      stageId: meta.stageId,
      waveId: meta.waveId,
      modeId: meta.modeId,
      round: meta.round,
      cap: meta.cap,
      ticks: jsRec ? jsRec.ticks ?? null : null,
      jsHashes: jsRec && Array.isArray(jsRec.hashes) ? jsRec.hashes.length : null,
      jsErrors,
      status: 'not-run',
      firstDifferenceTick: null,
      rustTicks: null,
      fields: [],
      detail: [],
      note: null,
    };
    if (jsBuildError || jsErrors > 0) {
      scenario.status = 'js-error';
      scenario.note = jsBuildError || (jsRec.errs || []).slice(0, 3).join(' | ') || `${jsErrors} JS handler errors`;
      counts.jsErrors++;
      gaps.push(tag({ kind: 'js-battle-error', id: 'js-error', version: artifacts.spec.id, scenario: meta.id, message: truncateText(scenario.note, 240) }));
    } else if (!line) {
      scenario.status = 'not-run';
      scenario.note = 'sim_check produced no result line for this scenario';
      gaps.push(tag({ kind: 'missing-result', id: 'sim-check-line', version: artifacts.spec.id, scenario: meta.id, message: scenario.note }));
    } else if (line.status === 'identical') {
      scenario.status = 'identical';
      scenario.rustTicks = line.ticks ?? null;
      counts.identical++;
    } else if (line.status === 'skipped') {
      scenario.status = 'skipped';
      scenario.note = `sim_check skipped: JS battle has ${line.handlerErrors ?? '?'} handler errors`;
      counts.skipped++;
      gaps.push(tag({ kind: 'js-battle-error', id: 'skipped', version: artifacts.spec.id, scenario: meta.id, message: scenario.note }));
    } else if (line.status === 'panicked') {
      scenario.status = 'panicked';
      scenario.note = line.message || 'Rust panicked';
      counts.panicked++;
      gaps.push(tag({ kind: 'rust-panic', id: 'panic', version: artifacts.spec.id, scenario: meta.id, message: line.message || 'Rust panicked' }));
    } else if (line.status === 'different') {
      scenario.status = 'mismatch';
      scenario.firstDifferenceTick = line.firstDifferenceTick ?? null;
      scenario.rustTicks = line.rustTicks ?? null;
      scenario.fields = (line.fields || []).slice();
      scenario.detail = (line.detail || []).slice();
      scenario.note = line.notes && line.notes.length ? line.notes.join(' | ') : null;
      if (!scenario.fields.length && scenario.firstDifferenceTick != null) {
        // enrich with a full-state dump at the first differing tick (simone JS / sim_check --dump Rust)
        const tick = String(scenario.firstDifferenceTick);
        const rsDump = runSync(artifacts.simCheck, [artifacts.simdata, refOut, '--line', String(i), '--dump', tick], { cwd: repoRoot, env, timeout: 180000 });
        const jsDump = runSync(process.execPath, [artifacts.simone, refOut, '--line', String(i), '--dump', tick, '--version', artifacts.spec.id], {
          cwd: repoRoot, env: { ...process.env, SP_REPO: artifacts.jsRepo }, timeout: 180000,
        });
        const jsState = parseFullStateDump(jsDump.stdout);
        const rustState = parseFullStateDump(rsDump.stdout);
        if (jsState && rustState) {
          const diff = diffFullState(jsState, rustState);
          scenario.fields = diff.details;
          scenario.fieldDiffs = diff.fieldCounts;
          scenario.fullStateEqualAtDiff = diff.equal;
          if (diff.equal) scenario.note = `full_state identical at tick ${tick}; digest differs outside full_state (for example per-player DP, which sim_check full_state does not serialize)`;
          else scenario.note = `full_state compared at tick ${tick}`;
        } else {
          scenario.note = `${scenario.note || 'first difference'} (full-state dump compare unavailable: js=${!!jsState} rust=${!!rustState})`;
        }
      }
      counts.mismatched++;
      mismatches.push({
        id: meta.id, index: scenario.index, seed: meta.seed, firstDifferenceTick: scenario.firstDifferenceTick,
        jsTicks: line.jsTicks ?? scenario.ticks, rustTicks: scenario.rustTicks,
        fields: scenario.fields, detail: scenario.detail, note: scenario.note,
      });
      if (scenario.fieldDiffs) {
        for (const [k, v] of Object.entries(scenario.fieldDiffs)) aggFields[k] = (aggFields[k] || 0) + v;
      } else {
        for (const f of scenario.fields) {
          const k = String(f.field || 'unknown');
          aggFields[k] = (aggFields[k] || 0) + 1;
        }
      }
    } else {
      scenario.status = 'other';
      scenario.note = line.message || 'unrecognized sim_check result';
      counts.jsErrors++;
    }
    scenarios.push(scenario);
  }
  const summaryMismatch = parsed.summary.different;
  if (summaryMismatch != null && summaryMismatch !== counts.mismatched && summaryMismatch !== counts.panicked + counts.mismatched) {
    gaps.push(tag({
      kind: 'sim-check-summary-mismatch', id: 'summary',
      version: artifacts.spec.id,
      message: `sim_check said ${summaryMismatch} different but the parsed scenario results contain ${counts.mismatched} mismatched + ${counts.panicked} panicked`,
    }));
  }
  const status = counts.mismatched > 0 || counts.panicked > 0
    ? 'mismatch'
    : (counts.jsErrors > 0 || counts.skipped > 0 || scenarios.some((s) => s.status === 'not-run') ? 'error' : 'ok');
  if (parsed.panics.length && !gaps.some((g) => g.kind === 'rust-panic')) {
    for (const p of parsed.panics) gaps.push(tag({ kind: 'rust-panic', id: 'panic-summary', version: artifacts.spec.id, message: `${p.count}x ${p.message}` }));
  }
  return { counts, scenarios, mismatches, fieldCounts: sortObject(aggFields), gaps, status };
}



function analyzeVersion({ version, opts, artifacts, workDir }) {
  const repoRoot = artifacts.repoRoot;
  const rel = (p) => relPath(repoRoot, p);
  const gaps = [];
  const artifactsReport = {
    stagingDir: rel(artifacts.stagingDir),
    simdata: rel(artifacts.simdata),
    simdataFallback: artifacts.simdataFallback,
    simdataSha256: sha256File(artifacts.simdata),
    tables: rel(artifacts.tables),
    tablesSha256: sha256File(artifacts.tables),
    loadoutSha: null,
    loadoutEntries: 0,
    jsRepo: rel(artifacts.jsRepo) || '.',
    jsRepoKind: artifacts.jsRepoKind,
    simCheck: rel(artifacts.simCheck),
    simCheckPresent: isFile(artifacts.simCheck),
    synthRef: rel(artifacts.synthRef),
    synthRefPresent: isFile(artifacts.synthRef),
    simone: rel(artifacts.simone),
    simonePresent: isFile(artifacts.simone),
  };
  const need = [
    ['simdata', artifacts.simdata, 'staging simdata'],
    ['tables', artifacts.tables, 'staging tables/loadout'],
    ['simCheck', artifacts.simCheck, 'Rust sim_check binary (release build required; this harness never builds it)'],
    ['synthRef', artifacts.synthRef, 'JS battle trace helper training/engine/tools/synth_ref.mjs'],
    ['simone', artifacts.simone, 'JS battle dump helper training/engine/tools/simone.mjs'],
  ];
  for (const [id, file, what] of need) {
    if (!isFile(file)) {
      gaps.push({ kind: 'missing-prerequisite', id, version, message: `${what} not found: ${rel(file)}` });
    }
  }
  if (artifacts.jsRepoKind !== 'staging') {
    gaps.push({
      kind: 'todo', id: 'staging-repo-fallback', version,
      message: 'No staged fork repo found next to generated/; JS tracing falls back to the main checkout data/server code, which may not equal the snapshot that generated the staging simdata.',
    });
  }
  const tables = isFile(artifacts.tables) ? readJsonSafe(artifacts.tables) : null;
  if (isFile(artifacts.tables) && !tables) {
    gaps.push({ kind: 'invalid-prerequisite', id: 'tables-json', version, message: `cannot parse staging tables JSON: ${rel(artifacts.tables)}` });
  }
  if (tables) {
    artifactsReport.loadoutSha = tables.loadoutSha ?? null;
    artifactsReport.loadoutEntries = tables.loadout && typeof tables.loadout === 'object' ? Object.keys(tables.loadout).length : 0;
  }
  let plan = [];
  if (tables && tables.loadout) {
    try {
      plan = buildScenarioPlan({ version, max: opts.max, seed: opts.seed, loadout: tables.loadout });
    } catch (err) {
      gaps.push({ kind: 'invalid-prerequisite', id: 'scenario-plan', version, message: String(err.message || err) });
    }
  }
  const commands = buildVersionCommands(artifacts.spec.id, artifacts, rel);
  const base = {
    version: artifacts.spec.id,
    status: 'dry-run',
    artifacts: artifactsReport,
    plan,
    scenarios: [],
    counts: makeEmptyCounts(),
    mismatches: [],
    fieldCounts: {},
    capabilityGaps: gaps,
    boundaries: BOUNDARIES.map((b) => ({ ...b })),
    commands,
  };
  base.counts.planned = plan.length;
  if (opts.dryRun) {
    base.status = gaps.length ? 'blocked' : 'dry-run';
    return base;
  }
  if (gaps.some((g) => g.kind === 'missing-prerequisite' || g.kind === 'invalid-prerequisite')) {
    base.status = 'blocked';
    return base;
  }

  const vdir = path.join(workDir, artifacts.spec.short);
  fs.mkdirSync(vdir, { recursive: true });
  const specsOut = path.join(vdir, 'specs.jsonl');
  const planOut = path.join(vdir, 'plan.json');
  const refOut = path.join(vdir, 'ref.jsonl');
  const selfPath = fileURLToPath(import.meta.url);

  // 1) emit deterministic specs with the selected JS data/server code
  const emitted = runSync(process.execPath, [
    selfPath, '--internal-emit-specs', '--version', artifacts.spec.id, '--repo', artifacts.jsRepo,
    '--tables', artifacts.tables, '--out', specsOut, '--plan-out', planOut,
    '--max', String(opts.max), '--seed', String(opts.seed),
  ], { cwd: repoRoot, timeout: 180000 });
  if (emitted.status !== 0 || !isFile(specsOut) || !isFile(planOut)) {
    const msg = truncateText(emitted.error || emitted.stderr || emitted.stdout || `exit ${emitted.status}`);
    base.capabilityGaps.push({ kind: 'spec-generation-failed', id: 'emit-specs', version: artifacts.spec.id, message: msg });
    base.status = 'error';
    return base;
  }
  const actualPlan = parsePlanFile(planOut);
  if (!actualPlan) {
    base.capabilityGaps.push({ kind: 'spec-generation-failed', id: 'plan-json', version: artifacts.spec.id, message: 'spec generator did not write a readable plan.json' });
    base.status = 'error';
    return base;
  }
  base.plan = actualPlan;

  // 2) JS reference trace
  const traced = runSync(process.execPath, [artifacts.synthRef, specsOut, refOut, '--version', artifacts.spec.id], {
    cwd: repoRoot, env: { ...process.env, SP_REPO: artifacts.jsRepo }, timeout: 180000,
  });
  if (traced.status !== 0 || !isFile(refOut)) {
    const msg = truncateText(traced.error || traced.stderr || traced.stdout || `exit ${traced.status}`);
    base.capabilityGaps.push({ kind: 'js-trace-failed', id: 'synth_ref', version: artifacts.spec.id, message: msg });
    base.status = 'error';
    return base;
  }
  const refRead = readRefRecords(refOut);
  if (refRead.error) {
    base.capabilityGaps.push({ kind: 'js-trace-failed', id: 'ref-json', version: artifacts.spec.id, message: refRead.error });
    base.status = 'error';
    return base;
  }
  const refRecords = refRead.records;
  base.counts.executed = refRecords.length;

  // 3) Rust sim_check compare: default runs both the plain process env and the actual fork eval env
  // (alphaarkForkEnv(..., evalMode: true)); the eval env is the primary result when both are run.
  const modeList = opts.envMode === 'plain' ? ['plain'] : opts.envMode === 'eval' ? ['eval'] : ['plain', 'eval'];
  const envRuns = {};
  const modeGaps = [];
  const freshCounts = () => {
    const c = makeEmptyCounts();
    c.planned = actualPlan.length;
    c.executed = refRecords.length;
    return c;
  };
  for (const mode of modeList) {
    let env;
    try {
      env = buildSimCheckEnv(artifacts, mode);
    } catch (err) {
      const gap = { kind: 'eval-env-failed', id: `sim-check-env-${mode}`, version: artifacts.spec.id, envMode: mode, message: truncateText(err && err.message ? err.message : err) };
      envRuns[mode] = { env: null, counts: freshCounts(), scenarios: [], mismatches: [], fieldCounts: {}, gaps: [gap], status: 'error' };
      modeGaps.push(gap);
      continue;
    }
    const checked = runSync(artifacts.simCheck, [artifacts.simdata, refOut, '--all'], { cwd: repoRoot, env, timeout: 180000 });
    if (checked.error || checked.status === null) {
      const gap = { kind: 'sim-check-failed', id: `sim_check-${mode}`, version: artifacts.spec.id, envMode: mode, message: truncateText(checked.error || 'sim_check did not start') };
      envRuns[mode] = { env: summarizeSimCheckEnv(env), counts: freshCounts(), scenarios: [], mismatches: [], fieldCounts: {}, gaps: [gap], status: 'error' };
      modeGaps.push(gap);
      continue;
    }
    const cmp = compareSimCheckOutput({ artifacts, actualPlan, refRecords, refOut, checked, env, mode, repoRoot });
    envRuns[mode] = { env: summarizeSimCheckEnv(env), ...cmp };
    for (const g of cmp.gaps) modeGaps.push(g);
  }
  const primaryMode = envRuns.eval ? 'eval' : 'plain';
  const primary = envRuns[primaryMode];
  base.primaryEnvMode = primaryMode;
  base.envs = {};
  for (const mode of modeList) {
    const r = envRuns[mode];
    base.envs[mode] = {
      status: r.status, counts: r.counts, scenarios: r.scenarios, mismatches: r.mismatches, fieldCounts: r.fieldCounts,
    };
  }
  base.simCheckEnv = {
    plain: envRuns.plain && envRuns.plain.env ? envRuns.plain.env : summarizeSimCheckEnv(process.env),
    ...(envRuns.eval ? { eval: envRuns.eval.env || null } : {}),
  };
  base.counts = primary.counts;
  base.scenarios = primary.scenarios;
  base.mismatches = primary.mismatches;
  base.fieldCounts = primary.fieldCounts;
  base.capabilityGaps.push(...modeGaps);
  const rank = { ok: 0, error: 1, mismatch: 2 };
  base.status = 'ok';
  for (const mode of modeList) {
    const s = envRuns[mode].status;
    if ((rank[s] ?? 1) > (rank[base.status] ?? 0)) base.status = s;
  }
  return base;
}

/**
 * Run the deterministic JS <-> Rust battle parity corpus for one or more versions.
 * Pure plan/compare helpers are exported above; this entry reads staging artifacts and spawns binaries.
 */
export function runBattleParity(opts = {}) {
  const repoRoot = path.resolve(opts.repoRoot || defaultRepoRoot());
  const cli = [];
  if (opts.corpus != null) cli.push('--corpus', String(opts.corpus));
  if (opts.versions != null || opts.version != null) {
    const versions = Array.isArray(opts.versions) ? opts.versions : [opts.version || DEFAULT_VERSION];
    const canonical = [...new Set(versions.map((v) => resolveVersionSpec(v) ? resolveVersionSpec(v).id : String(v)))];
    for (const v of canonical) cli.push('--version', String(v));
  }
  if (opts.max != null) cli.push('--max', String(opts.max));
  if (opts.seed != null) cli.push('--seed', String(opts.seed));
  if (opts.envMode != null) cli.push('--env-mode', String(opts.envMode));
  if (opts.dryRun) cli.push('--dry-run');
  if (opts.keep) cli.push('--keep');
  if (opts.engineDir) cli.push('--engine', String(opts.engineDir));
  if (opts.runsRoot) cli.push('--runs', String(opts.runsRoot));
  if (opts.dataRoot) cli.push('--data', String(opts.dataRoot));
  const parsed = parseBattleParityArgs(cli);
  for (const v of parsed.versions) {
    if (!resolveVersionSpec(v)) throw new Error(`unknown version "${v}" (use ${VERSION_SPECS.map((x) => x.id).join(', ')})`);
  }
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-battle-parity-'));
  const keep = !!opts.keep;
  try {
    const versionReports = [];
    for (const v of parsed.versions) {
      const artifacts = resolveBattleArtifacts({
        repoRoot, version: v, engineDir: parsed.engineDir, runsRoot: parsed.runsRoot, dataRoot: parsed.dataRoot,
      });
      versionReports.push(analyzeVersion({ version: v, opts: parsed, artifacts, workDir }));
    }
    const summary = {
      versions: versionReports.length,
      planned: 0,
      executed: 0,
      identical: 0,
      mismatched: 0,
      panicked: 0,
      skipped: 0,
      jsErrors: 0,
      blockers: 0,
      capabilityGaps: 0,
      envMode: parsed.envMode,
      ok: true,
      dryRun: !!parsed.dryRun,
    };
    for (const vr of versionReports) {
      for (const k of ['planned', 'executed', 'identical', 'mismatched', 'panicked', 'skipped', 'jsErrors']) summary[k] += vr.counts[k] || 0;
      summary.blockers += vr.capabilityGaps.filter((g) => g.kind === 'missing-prerequisite' || g.kind === 'invalid-prerequisite').length;
      summary.capabilityGaps += vr.capabilityGaps.length;
    }
    if (!parsed.dryRun) {
      summary.ok = summary.mismatched === 0 && summary.panicked === 0 && summary.jsErrors === 0 && summary.skipped === 0
        && summary.blockers === 0 && versionReports.every((vr) => vr.status === 'ok');
    }
    const report = {
      schema: SCHEMA,
      tool: TOOL,
      dryRun: !!parsed.dryRun,
      corpus: parsed.corpus,
      envMode: parsed.envMode,
      seedBase: parsed.seed,
      maxPerVersion: parsed.max,
      versions: versionReports,
      boundaries: BOUNDARIES.map((b) => ({ ...b })),
      summary,
      ...(keep ? { workDir: toPosix(workDir) } : {}),
    };
    return report;
  } finally {
    if (!keep) fs.rmSync(workDir, { recursive: true, force: true });
  }
}

// -------------------------------------------------------------------------------------------------------- formatting

export function formatBattleParityReport(report) {
  const lines = [];
  const s = report.summary;
  lines.push(`Battle parity (${report.schema}) dryRun=${report.dryRun} corpus=${report.corpus || 'custom'} envMode=${report.envMode || s.envMode || 'both'} seeds=${report.seedBase}+i max=${report.maxPerVersion}`);
  lines.push(`Summary: versions=${s.versions} planned=${s.planned} executed=${s.executed} identical=${s.identical} mismatched=${s.mismatched} panicked=${s.panicked} skipped=${s.skipped} jsErrors=${s.jsErrors} blockers=${s.blockers} capabilityGaps=${s.capabilityGaps} ok=${s.ok}`);
  for (const vr of report.versions) {
    const a = vr.artifacts;
    lines.push('');
    lines.push(`[${vr.version}] status=${vr.status} counts: ${Object.entries(vr.counts).map(([k, v]) => `${k}=${v}`).join(' ')}`);
    lines.push(`  artifacts: staging=${a.stagingDir} simdata=${a.simdata}${a.simdataSha256 ? ` (sha256 ${a.simdataSha256.slice(0, 12)})` : ''} tables=${a.tables}${a.loadoutSha ? ` (loadoutSha ${String(a.loadoutSha).slice(0, 12)}, ${a.loadoutEntries} entries)` : ''}`);
    lines.push(`  jsRepo=${a.jsRepo} (${a.jsRepoKind}) simCheck=${a.simCheck} present=${a.simCheckPresent}`);
    if (vr.simCheckEnv) {
      const envText = (mode, e) => (e
        ? `${mode}(SH_REAL_FIXES=${JSON.stringify(e.SH_REAL_FIXES)}, SH_DEV_FIXES=${JSON.stringify(e.SH_DEV_FIXES)}, SH_ENEMY_BUFFS=${JSON.stringify(e.SH_ENEMY_BUFFS)}, SH_ITEM_ROW=${JSON.stringify(e.SH_ITEM_ROW)}, ECON_MODE=${JSON.stringify(e.ECON_MODE)})`
        : `${mode}(unavailable)`);
      lines.push(`  simCheckEnv: ${Object.entries(vr.simCheckEnv).map(([m, e]) => envText(m, e)).join(' ')}`);
    }
    if (vr.envs) {
      const envModes = Object.entries(vr.envs).map(([m, er]) => `${m}:status=${er.status},identical=${er.counts.identical},mismatched=${er.counts.mismatched},panicked=${er.counts.panicked},skipped=${er.counts.skipped},jsErrors=${er.counts.jsErrors}`);
      lines.push(`  envModes (primary=${vr.primaryEnvMode || 'eval'}): ${envModes.join(' | ')}`);
    }
    if (report.dryRun) {
      for (const p of vr.plan) {
        lines.push(`  plan ${p.id} seed=${p.seed} lineup=${p.lineup.map((u) => `${u.chessId}${u.skillIndex != null ? `/S${u.skillIndex}` : ''}`).join(',')}`);
      }
    }
    for (const sc of vr.scenarios) {
      const bits = [`${sc.id} seed=${sc.seed} stage=${sc.stageId} wave=${sc.waveId} ticks=${sc.ticks ?? '?'}/${sc.rustTicks ?? '?'}`];
      if (sc.firstDifferenceTick != null) bits.push(`firstDiffTick=${sc.firstDifferenceTick}`);
      if (sc.note) bits.push(`note=${sc.note}`);
      lines.push(`  [${sc.status}] ${bits.join(' ')}`);
      for (const f of (sc.fields || []).slice(0, 8)) {
        lines.push(`      field ${f.unitId != null ? `unit ${f.unitId} ` : ''}${f.field}: js=${JSON.stringify(f.js)} rust=${JSON.stringify(f.rust)}`);
      }
      if ((sc.fields || []).length > 8) lines.push(`      ... ${sc.fields.length - 8} more field difference(s)`);
    }
    if (vr.mismatches.length) {
      lines.push(`  Mismatches (${vr.mismatches.length}):`);
      for (const m of vr.mismatches) lines.push(`    - ${m.id}: firstDiffTick=${m.firstDifferenceTick ?? 'n/a'} jsTicks=${m.jsTicks ?? '?'} rustTicks=${m.rustTicks ?? '?'}${m.note ? ` (${m.note})` : ''}`);
      if (Object.keys(vr.fieldCounts).length) lines.push(`    field counts: ${Object.entries(vr.fieldCounts).map(([k, v]) => `${k}=${v}`).join(', ')}`);
    }
    if (vr.envs) {
      for (const [mode, er] of Object.entries(vr.envs)) {
        if (mode === (vr.primaryEnvMode || 'eval')) continue;
        if (er.status === 'ok' && er.counts.identical === er.counts.executed) continue;
        lines.push(`  env ${mode} scenarios (status=${er.status}):`);
        for (const sc of er.scenarios) {
          if (sc.status === 'identical') continue;
          const bits = [`${sc.id} ticks=${sc.ticks ?? '?'}/${sc.rustTicks ?? '?'}`];
          if (sc.firstDifferenceTick != null) bits.push(`firstDiffTick=${sc.firstDifferenceTick}`);
          if (sc.note) bits.push(`note=${sc.note}`);
          lines.push(`    [${sc.status}] ${bits.join(' ')}`);
        }
      }
    }
    if (vr.capabilityGaps.length) {
      lines.push(`  Capability gaps (unsupported/todo/missing, not field mismatches):`);
      for (const g of vr.capabilityGaps) lines.push(`    - [${g.kind}] ${g.id}${g.scenario ? ` (${g.scenario})` : ''}: ${g.message}`);
    }
  }
  lines.push('');
  lines.push('Boundaries (todo/unsupported, tracked separately from mismatches):');
  for (const b of report.boundaries || []) lines.push(`  - [${b.kind}] ${b.id}: ${b.message}`);
  if (report.workDir) lines.push(`Work directory kept: ${report.workDir}`);
  return lines.join('\n');
}

export const USAGE = [
  'usage: node training/parity/battle-parity.mjs [--version <id>[,<id>...]] [--corpus default|broad] [--max N] [--seed N]',
  '       [--env-mode both|plain|eval] [--dry-run] [--keep] [--json] [--out <path>] [--repo <dir>] [--engine <dir>] [--runs <dir>] [--data <dir>]',
  '  --version   act2autochess (default) | act3autochess@V3_1 | act3autochess@V3_1_1 | all; repeatable or comma-separated',
  '  --corpus    preset: default (act2autochess x2) | broad (all 3 versions x3 = 9 scenarios, 3 rotated normal stages each);',
  '              explicit --version / --max override the preset',
  '  --env-mode  sim_check environment: both (default: plain process env + alphaarkForkEnv evalMode env, eval is primary),',
  '              plain, or eval (unknown envMode values are rejected)',
  '  --max       scenarios per version (default 2; broad 3)',
  '  --seed      base seed (0 normalizes to 1); scenario i uses (base + i) >>> 0 || (i + 1) (default 20261224)',
  '  --dry-run   print the deterministic plan/prerequisites; never spawns node/sim_check or writes battles',
  '  --keep      keep the temporary work directory (specs.jsonl, plan.json, ref.jsonl)',
  '  --json      print the JSON report instead of the human summary (--out - is equivalent and also writes --out)',
  '  --out       write the deterministic JSON report to <path>',
  '  --repo/--engine/--runs/--data  override resolved roots (same meaning as parity-check.mjs)',
  '  exit codes: 0 all identical or dry-run; 1 mismatch/panic/blocked/error; 2 bad CLI',
  '  boundaries: fixed normal round-1 rehearsal battles from staged tables/loadout; no cargo rebuild; see README Phase 2',
].join('\n');

export function main(argv = process.argv.slice(2)) {
  let o;
  try { o = parseBattleParityArgs(argv); } catch (err) {
    console.error(String(err.message || err));
    console.error(USAGE);
    process.exitCode = 2;
    return;
  }
  if (o.help) { console.log(USAGE); return; }
  for (const v of o.versions) {
    if (!resolveVersionSpec(v)) {
      console.error(`unknown version "${v}" (use ${VERSION_SPECS.map((x) => x.id).join(', ')})`);
      console.error(USAGE);
      process.exitCode = 2;
      return;
    }
  }
  let report;
  try {
    report = runBattleParity({
      corpus: o.corpus, versions: o.versions, max: o.max, seed: o.seed, envMode: o.envMode, dryRun: o.dryRun, keep: o.keep,
      repoRoot: o.repoRoot || defaultRepoRoot(), engineDir: o.engineDir, runsRoot: o.runsRoot, dataRoot: o.dataRoot,
    });
  } catch (err) {
    console.error(String(err.message || err));
    process.exitCode = 1;
    return;
  }
  if (o.out && o.out !== '-') {
    const out = path.resolve(o.out);
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, `${JSON.stringify(report, null, 2)}\n`);
  }
  if (o.json || o.out === '-') process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  else console.log(formatBattleParityReport(report));
  if (!o.dryRun && !report.summary.ok) process.exitCode = 1;
}

// ---------------------------------------------------------------------------------------------- internal spec emitter

function parseInternalArgs(argv) {
  const o = { version: null, repo: null, tables: null, out: null, planOut: null, max: DEFAULT_MAX, seed: DEFAULT_SEED };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const v = argv[i + 1];
    if (a === '--version') { o.version = v; i++; }
    else if (a === '--repo') { o.repo = v; i++; }
    else if (a === '--tables') { o.tables = v; i++; }
    else if (a === '--out') { o.out = v; i++; }
    else if (a === '--plan-out') { o.planOut = v; i++; }
    else if (a === '--max') { o.max = Number(v); i++; }
    else if (a === '--seed') { o.seed = Number(v); i++; }
  }
  if (!o.version || !o.repo || !o.tables || !o.out || !o.planOut) throw new Error('internal emit args missing');
  return o;
}

async function runInternalEmit(argv) {
  const o = parseInternalArgs(argv);
  await emitScenarioSpecs({
    version: o.version, jsRepo: o.repo, tablesFile: o.tables, specsOut: o.out, planOut: o.planOut, max: o.max, seed: o.seed,
  });
}

const invoked = process.argv[1] ? path.resolve(process.argv[1]) : '';
if (invoked && invoked.toLowerCase() === path.resolve(fileURLToPath(import.meta.url)).toLowerCase()) {
  const argv = process.argv.slice(2);
  if (argv[0] === '--internal-emit-specs') {
    runInternalEmit(argv.slice(1)).catch((err) => {
      console.error(String(err && err.stack ? err.stack : err));
      process.exit(1);
    });
  } else {
    main(argv);
  }
}

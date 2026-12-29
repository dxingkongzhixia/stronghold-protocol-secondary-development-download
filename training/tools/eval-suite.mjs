// training/tools/eval-suite.mjs — unified greedy evaluation suite + checkpoint registry for the independent
// training system. Reuses fork-training.mjs's version profiles / staging layout / alphaarkForkEnv(..., evalMode:true)
// and drives the Rust sh_env binary directly (no Python dependency).
//
// Commands:
//   node training/tools/eval-suite.mjs run --version act2autochess --net <prefix> [--seeds 9700000,9200000]
//        [--games 100/500/1000] [--jobs 10] [--tag NAME] [--out training/.runs/eval-suite] [--register]
//   node training/tools/eval-suite.mjs register --from-run <suite tag dir> | --version <id> --net <prefix>
//        --run-dir <existing eval dir>[,<dir>...] [--tag NAME] [--kind baseline|candidate] [--iteration N] ...
//   node training/tools/eval-suite.mjs list [--version <id>] [--json]
//   node training/tools/eval-suite.mjs compare --baseline <name|key> --candidate <name|key>
//        [--games N] [--seeds 9700000,9200000] [--bootstrap 2000] [--json]
//
// Outputs under <out>/<tag>/<version.short>/seed-<seed>-g<maxGames>/: sh_env files (games.json, arrays),
// stdout.log, stderr.log, games.jsonl (one compact record per game), summary.json (summary metrics + tiers).
// The registry lives at training/eval/registry.json; entries are keyed by sha256(net prefix + prefix.json +
// version + eval env/tables/genrs fingerprint). Existing run directories are only read, never modified.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  VENDORED_ALPHAARK_ROOT, alphaarkForkEnv, assertTrainingProfile, trainingLayout, versionInfo,
} from './fork-training.mjs';
import { REPO_ROOT, TRAINING_ROOT } from './profiles.mjs';

export const REGISTRY_PATH = path.join(TRAINING_ROOT, 'eval', 'registry.json');
export const DEFAULT_EVAL_OUT = path.join(TRAINING_ROOT, '.runs', 'eval-suite');
export const DEFAULT_SEEDS = Object.freeze([9700000, 9200000]);
export const DEFAULT_GAMES = Object.freeze([100]);
export const REGISTRY_SCHEMA = 1;

/** Selection order: hcClear > hiddenReach > faWin > faProgress > lower dead > dmg > R > median. */
export const SELECTION_ORDER = Object.freeze([
  { key: 'hcClear', dir: 'desc' },
  { key: 'hiddenReach', dir: 'desc' },
  { key: 'faWin', dir: 'desc' },
  { key: 'faProgress', dir: 'desc' },
  { key: 'dead', dir: 'asc' },
  { key: 'dmg', dir: 'desc' },
  { key: 'R', dir: 'desc' },
  { key: 'median', dir: 'desc' },
]);

// ---------------------------------------------------------------------------------------------------------------
// small utilities
// ---------------------------------------------------------------------------------------------------------------
export function parseArgs(argv = []) {
  const positional = [];
  const opts = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) { positional.push(a); continue; }
    const eq = a.indexOf('=');
    const key = eq > 0 ? a.slice(2, eq) : a.slice(2);
    let val;
    if (eq > 0) val = a.slice(eq + 1);
    else if (argv[i + 1] !== undefined && !argv[i + 1].startsWith('--')) val = argv[++i];
    else val = true;
    if (opts[key] === undefined) opts[key] = val;
    else if (Array.isArray(opts[key])) opts[key].push(val);
    else opts[key] = [opts[key], val];
  }
  return { positional, opts };
}

const num = (v, d = 0) => (Number.isFinite(Number(v)) ? Number(v) : d);
const round = (v, d = 4) => {
  const f = 10 ** d;
  return Math.round((num(v) + Number.EPSILON) * f) / f;
};
const mean = (arr) => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0);
const medianUpper = (arr) => {
  if (!arr.length) return 0;
  const s = [...arr].sort((a, b) => a - b);
  return s[s.length >> 1];
};
const percentileSorted = (s, q) => {
  if (!s.length) return 0;
  const pos = Math.min(s.length - 1, Math.max(0, (s.length - 1) * q));
  const lo = Math.floor(pos), hi = Math.ceil(pos);
  return lo === hi ? s[lo] : s[lo] + (s[hi] - s[lo]) * (pos - lo);
};
const relRepo = (p) => {
  const abs = path.resolve(p);
  const rel = path.relative(REPO_ROOT, abs);
  return rel && !rel.startsWith('..') && !path.isAbsolute(rel) ? rel.replace(/\\/g, '/') : abs.replace(/\\/g, '/');
};
const absRepo = (p) => (path.isAbsolute(p) ? p : path.resolve(REPO_ROOT, p));
const fmt = (p) => String(p).replace(/\\/g, '/');

export function parseList(raw, { numbers = true } = {}) {
  const parts = (Array.isArray(raw) ? raw : [raw])
    .flatMap((v) => String(v ?? '').split(/[,/]/))
    .map((s) => s.trim())
    .filter(Boolean);
  if (!parts.length) return [];
  if (!numbers) return [...new Set(parts)];
  const out = [...new Set(parts.map((s) => Number(s)))];
  if (out.some((n) => !Number.isInteger(n) || n < 0)) throw new Error(`invalid numeric list: ${raw}`);
  return out;
}
export function parsePathList(raw) {
  const parts = (Array.isArray(raw) ? raw : [raw])
    .flatMap((v) => String(v ?? '').split(','))
    .map((s) => s.trim())
    .filter(Boolean);
  return [...new Set(parts)];
}
export function parseSeeds(raw) {
  const seeds = parseList(raw ?? DEFAULT_SEEDS.join(','), { numbers: true });
  if (!seeds.length) throw new Error('no seeds given');
  return seeds;
}
export function parseGamesTiers(raw) {
  const tiers = parseList(raw ?? DEFAULT_GAMES.join('/'), { numbers: true }).filter((n) => n > 0);
  if (!tiers.length) throw new Error('no games count given');
  return [...new Set(tiers)].sort((a, b) => a - b);
}

// ---------------------------------------------------------------------------------------------------------------
// metrics: games.json -> compact record -> summary
// ---------------------------------------------------------------------------------------------------------------
/** One games.json games[] entry -> compact numeric record (missing fields become 0 / false). */
export function gameRecord(g = {}) {
  const real = g.real && typeof g.real === 'object' ? g.real : {};
  const fin = g.final && typeof g.final === 'object' ? g.final : {};
  return {
    seed: g.seed ?? null,
    ok: Boolean(g.real && !g.err),
    err: Boolean(g.err),
    R: num(g.R, 0),
    dmg: num(fin.dmg ?? g.dmg, 0),
    surv: num(fin.surv ?? g.surv, 0),
    dead: real.dead ? 1 : 0,
    faWin: real.win ? 1 : 0,
    hidden: real.hid ? 1 : 0,
    hcClear: real.hcl ? 1 : 0,
    fa: num(real.fa, 0),
    hc: num(real.hc, 0),
    hidSum: num(real.hidSum, 0),
    rounds: num(g.rounds ?? real.round, 0),
  };
}
export function extractGames(data) {
  if (Array.isArray(data)) return data;
  if (data && Array.isArray(data.games)) return data.games;
  if (data && Array.isArray(data.records)) return data.records;
  throw new Error('games.json: expected an object with a games[] array');
}
/** Read games.json from a run directory or a direct games.json path. */
export function loadGamesJson(fileOrDir) {
  const p = fs.existsSync(fileOrDir) && fs.statSync(fileOrDir).isDirectory()
    ? path.join(fileOrDir, 'games.json')
    : fileOrDir;
  return JSON.parse(fs.readFileSync(p, 'utf8'));
}
export function gamesJsonPath(dir) {
  const p = path.resolve(dir);
  if (fs.existsSync(p) && fs.statSync(p).isFile()) return p;
  return path.join(p, 'games.json');
}

/** Pure summary compatible with sh_env's stdout fields, plus progress/hidSum stats. */
export function summarizeGames(rawGames) {
  const records = extractGames(rawGames).map(gameRecord);
  const ok = records.filter((g) => g.ok);
  const n = ok.length;
  const Rs = ok.map((g) => g.R);
  const hidSums = ok.map((g) => g.hidSum).sort((a, b) => a - b);
  const fractions = ['dead', 'faWin', 'hidden', 'hcClear'];
  const summary = {
    games: n,
    errors: records.length - n,
    R: round(mean(Rs), 4),
    median: round(medianUpper(Rs), 4),
    dmg: round(mean(ok.map((g) => g.dmg)), 4),
    surv: round(mean(ok.map((g) => g.surv)), 4),
  };
  for (const k of fractions) summary[k] = round(mean(ok.map((g) => g[k])), 4);
  summary.hiddenReach = summary.hidden;
  summary.fa = round(mean(ok.map((g) => g.fa)), 4);
  summary.hc = round(mean(ok.map((g) => g.hc)), 4);
  summary.faProgress = summary.fa;
  summary.hcProgress = summary.hc;
  summary.hidSum = {
    mean: round(mean(hidSums), 2),
    median: round(medianUpper(hidSums), 2),
    p90: round(percentileSorted(hidSums, 0.9), 2),
    max: round(hidSums.length ? hidSums[hidSums.length - 1] : 0, 2),
  };
  return summary;
}

/** Parse the last JSON summary line printed by sh_env / ppo_attn collect. */
export function parseEvalStdout(text) {
  if (!text) return null;
  const lines = String(text).split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i];
    if (!line.startsWith('{')) continue;
    try {
      const obj = JSON.parse(line);
      if (obj && typeof obj === 'object' && ('games' in obj || 'out' in obj || 'R' in obj)) return obj;
    } catch { /* keep looking */ }
  }
  return null;
}

/** Compact per-game JSONL records for output dirs. */
export function gamesJsonl(records) {
  return records.map((r) => JSON.stringify(r)).join('\n') + (records.length ? '\n' : '');
}

// ---------------------------------------------------------------------------------------------------------------
// hashing / fingerprints
// ---------------------------------------------------------------------------------------------------------------
export function sha256Hex(data) {
  return crypto.createHash('sha256').update(data).digest('hex');
}
export function sha256File(file) {
  return sha256Hex(fs.readFileSync(file));
}
export function canonicalJson(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  return `{${Object.keys(value).sort().map((k) => `${JSON.stringify(k)}:${canonicalJson(value[k])}`).join(',')}}`;
}

function normalizePrefix(prefix) {
  const abs = path.resolve(prefix);
  if (abs.endsWith('.json') && fs.existsSync(abs) && fs.existsSync(abs.slice(0, -5))) return abs.slice(0, -5);
  return abs;
}
/** Fingerprint of a sh_env net prefix: binary weights + `<prefix>.json` spec. */
export function netPrefixFingerprint(prefix) {
  const binary = normalizePrefix(prefix);
  const json = `${binary}.json`;
  if (!fs.existsSync(binary)) throw new Error(`net prefix not found: ${fmt(binary)}`);
  if (!fs.existsSync(json)) throw new Error(`net spec not found: ${fmt(json)} (expected <prefix>.json beside the weights)`);
  const ptSha256 = sha256File(binary);
  const jsonSha256 = sha256File(json);
  const netHash = sha256Hex(`${ptSha256}:${jsonSha256}`);
  return {
    prefix: relRepo(binary), binary: relRepo(binary), json: relRepo(json), ptSha256, jsonSha256, netHash,
  };
}

const PATH_ENV_KEYS = new Set([
  'NET', 'SH_BIN', 'ECON_SH_ENV', 'SP_REPO', 'SH_DATA_DIR', 'ECON_DATA_DIR', 'ECON_TABLES_DIR',
  'SH_TABLES', 'SH_LOADOUT', 'SH_SIMDATA', 'SH_DIY', 'ECON_DIY_POOL', 'ECON_GEN_RS', 'GENRS',
  // output-only switches (token/obs recording does not change greedy game outcomes)
  'SH_TOK', 'SH_NO_OBS',
]);
export function evalEnvFingerprint(env = {}) {
  const selected = {};
  for (const k of Object.keys(env).sort()) {
    if (PATH_ENV_KEYS.has(k)) continue;
    if (!/^(ECON_|SH_|ALPHAARK_PROFILE$|GENRS$)/.test(k)) continue;
    const v = env[k];
    if (v === undefined || v === null) continue;
    selected[k] = String(v);
  }
  return sha256Hex(canonicalJson(selected));
}

function listFilesRecursive(dir) {
  const out = [];
  const walk = (d, base = '') => {
    for (const ent of fs.readdirSync(d, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const rel = base ? `${base}/${ent.name}` : ent.name;
      const full = path.join(d, ent.name);
      if (ent.isDirectory()) walk(full, rel);
      else if (ent.isFile()) out.push(rel);
    }
  };
  walk(dir);
  return out;
}
export function tablesFingerprint(env = {}) {
  const parts = [];
  const dir = env.ECON_TABLES_DIR;
  if (dir && fs.existsSync(dir) && fs.statSync(dir).isDirectory()) {
    for (const rel of listFilesRecursive(dir)) parts.push(`tables:${rel}:${sha256File(path.join(dir, rel))}`);
  }
  const single = [
    ['shTables', 'SH_TABLES'], ['loadout', 'SH_LOADOUT'], ['simdata', 'SH_SIMDATA'],
    ['diy', 'SH_DIY'], ['diyPool', 'ECON_DIY_POOL'],
  ];
  for (const [label, key] of single) {
    const p = env[key];
    if (p && fs.existsSync(p) && fs.statSync(p).isFile()) parts.push(`${label}:${sha256File(p)}`);
  }
  parts.sort();
  return sha256Hex(parts.join('\n'));
}
export function genrsFingerprint(env = {}) {
  const p = env.ECON_GEN_RS || env.GENRS || '';
  if (p && fs.existsSync(p) && fs.statSync(p).isFile()) {
    return { kind: 'file', path: relRepo(p), hash: sha256File(p) };
  }
  return { kind: 'built-in', path: '', hash: sha256Hex('built-in:layout') };
}
/** Full checkpoint/eval fingerprint: net content + version + eval env + tables + placement genrs. */
export function computeFingerprint({ version, env, netPrefix }) {
  const v = typeof version === 'string' ? versionInfo({ version }) : version;
  const net = netPrefixFingerprint(netPrefix);
  const envHash = evalEnvFingerprint(env);
  const tablesHash = tablesFingerprint(env);
  const genrs = genrsFingerprint(env);
  const payload = { version: v.id, netHash: net.netHash, envHash, tablesHash, genrsHash: genrs.hash };
  const key = sha256Hex(canonicalJson(payload));
  return { key, version: v.id, versionShort: v.short, net, envHash, tablesHash, genrsHash: genrs.hash, genrs, payload };
}

// ---------------------------------------------------------------------------------------------------------------
// paired comparisons / ranking
// ---------------------------------------------------------------------------------------------------------------
export function mulberry32(seed) {
  let a = (Number(seed) >>> 0) || 1;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** Paired bootstrap percentile CI of the mean of values (deterministic RNG). */
export function bootstrapCI(values, { resamples = 2000, seed = 1 } = {}) {
  const n = values.length;
  if (!n) return { mean: 0, lo: 0, hi: 0, resamples: 0 };
  const m = mean(values);
  if (n === 1 || values.every((v) => v === values[0])) return { mean: m, lo: m, hi: m, resamples: 0 };
  const rnd = mulberry32(seed);
  const means = new Float64Array(resamples);
  for (let b = 0; b < resamples; b++) {
    let s = 0;
    for (let i = 0; i < n; i++) s += values[Math.floor(rnd() * n)];
    means[b] = s / n;
  }
  means.sort();
  return {
    mean: m,
    lo: percentileSorted(means, 0.025),
    hi: percentileSorted(means, 0.975),
    resamples,
  };
}

function logGamma(x) {
  const c = [0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313,
    -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7];
  if (x < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * x)) - logGamma(1 - x);
  const z = x - 1;
  let a = c[0];
  const t = z + 7.5;
  for (let i = 1; i < 9; i++) a += c[i] / (z + i);
  return 0.5 * Math.log(2 * Math.PI) + (z + 0.5) * Math.log(t) - t + Math.log(a);
}
const logChoose = (n, k) => logGamma(n + 1) - logGamma(k + 1) - logGamma(n - k + 1);
/** McNemar test on paired binary outcomes; b/c are discordant counts, p is exact two-sided binomial. */
export function mcnemar(baseValues, candValues) {
  let baseOnly = 0, candOnly = 0;
  const nPairs = Math.min(baseValues.length, candValues.length);
  for (let i = 0; i < nPairs; i++) {
    const a = baseValues[i] ? 1 : 0, b = candValues[i] ? 1 : 0;
    if (a && !b) baseOnly++;
    else if (!a && b) candOnly++;
  }
  const n = baseOnly + candOnly;
  let p = 1;
  if (n > 0) {
    const m = Math.min(baseOnly, candOnly);
    const logs = [];
    for (let k = 0; k <= m; k++) logs.push(logChoose(n, k) - n * Math.LN2);
    const maxLog = Math.max(...logs);
    let tail = 0;
    for (const l of logs) tail += Math.exp(l - maxLog);
    tail *= Math.exp(maxLog);
    p = Math.max(0, Math.min(1, 2 * tail));
  }
  const chi2 = n > 0 ? ((Math.abs(baseOnly - candOnly) - 1) ** 2) / n : 0;
  return { baseOnly, candOnly, chi2: round(Math.max(0, chi2), 4), p: round(p, 6) };
}

/** Per-game values used by paired comparisons. */
export function metricValue(rec, key) {
  switch (key) {
    case 'hcClear': return rec.hcClear;
    case 'hiddenReach':
    case 'hidden': return rec.hidden;
    case 'faWin': return rec.faWin;
    case 'faProgress':
    case 'fa': return rec.fa;
    case 'hcProgress':
    case 'hc': return rec.hc;
    case 'dead': return rec.dead;
    case 'dmg': return rec.dmg;
    case 'surv': return rec.surv;
    case 'R': return rec.R;
    case 'hidSum': return rec.hidSum;
    default: throw new Error(`unknown metric: ${key}`);
  }
}
const COMPARE_METRICS = ['hcClear', 'hiddenReach', 'faWin', 'faProgress', 'hcProgress', 'dead', 'dmg', 'surv', 'R', 'hidSum'];
const BINARY_METRICS = new Set(['hcClear', 'hiddenReach', 'faWin', 'dead']);

/** Paired comparison of two games[] arrays by seed (common valid seeds only). */
export function comparePaired(baseRawGames, candRawGames, { bootstrap = 2000, seed = 1 } = {}) {
  const base = extractGames(baseRawGames).map(gameRecord);
  const cand = extractGames(candRawGames).map(gameRecord);
  const candBySeed = new Map();
  for (const g of cand) if (g.seed !== null && g.ok && !candBySeed.has(g.seed)) candBySeed.set(g.seed, g);
  const pairs = [];
  const seen = new Set();
  for (const b of base) {
    if (b.seed === null || !b.ok || seen.has(b.seed)) continue;
    const c = candBySeed.get(b.seed);
    if (!c) continue;
    seen.add(b.seed);
    pairs.push({ seed: b.seed, base: b, cand: c });
  }
  const pairedSeeds = new Set(pairs.map((p) => p.seed));
  const basePairedRaw = extractGames(baseRawGames).filter((g) => pairedSeeds.has(g.seed));
  const candPairedRaw = extractGames(candRawGames).filter((g) => pairedSeeds.has(g.seed));
  const baseSummary = summarizeGames(basePairedRaw);
  const candSummary = summarizeGames(candPairedRaw);
  const metrics = {};
  for (const key of COMPARE_METRICS) {
    const bv = pairs.map((p) => metricValue(p.base, key));
    const cv = pairs.map((p) => metricValue(p.cand, key));
    const diffs = cv.map((v, i) => v - bv[i]);
    const ci = bootstrapCI(diffs, { resamples: bootstrap, seed });
    const row = {
      base: round(mean(bv), 4),
      cand: round(mean(cv), 4),
      diff: round(mean(diffs), 4),
      ci95: [round(ci.lo, 4), round(ci.hi, 4)],
    };
    if (BINARY_METRICS.has(key)) row.mcnemar = mcnemar(bv, cv);
    metrics[key] = row;
  }
  const order = compareSummarySelection(baseSummary, candSummary);
  return {
    pairs: pairs.length,
    seeds: pairs.map((p) => p.seed).sort((a, b) => a - b),
    baseline: { summary: baseSummary },
    candidate: { summary: candSummary },
    metrics,
    selection: {
      winner: order > 0 ? 'candidate' : order < 0 ? 'baseline' : 'tie',
      order,
      orderBy: SELECTION_ORDER.map((x) => `${x.dir === 'desc' ? '' : '-'}${x.key}`),
    },
  };
}

export function selectionTuple(summary = {}) {
  return SELECTION_ORDER.map(({ key, dir }) => {
    let v;
    if (key === 'hiddenReach') v = summary.hiddenReach ?? summary.hidden ?? 0;
    else if (key === 'faProgress') v = summary.faProgress ?? summary.fa ?? 0;
    else v = summary[key] ?? 0;
    return dir === 'desc' ? num(v) : -num(v);
  });
}
/** <0 when a ranks before b (a is better). */
export function compareSummarySelection(a, b) {
  const ta = selectionTuple(a), tb = selectionTuple(b);
  for (let i = 0; i < ta.length; i++) {
    if (ta[i] !== tb[i]) return ta[i] > tb[i] ? -1 : 1;
  }
  return 0;
}
/** Rank [{ key, name, summary, ... }] by the selection order; returns a new sorted array with rank. */
export function rankSummaries(items) {
  return [...items]
    .sort((a, b) => compareSummarySelection(a.summary, b.summary) || String(a.key || a.name || '').localeCompare(String(b.key || b.name || '')))
    .map((x, i) => ({ ...x, rank: i + 1 }));
}

/** Aggregate a registry entry's seed summaries (optionally at a games tier). */
export function aggregateSeedSummaries(seedRecords, { games = null } = {}) {
  const records = Array.isArray(seedRecords) ? seedRecords : Object.values(seedRecords || {});
  const picked = [];
  for (const rec of records) {
    if (!rec) continue;
    if (games != null) {
      if (rec.tiers && rec.tiers[games]) picked.push(rec.tiers[games]);
      else if (rec.games === games && rec.summary) picked.push(rec.summary);
      else if (rec.summary) picked.push(rec.summary);
    } else if (rec.summary) picked.push(rec.summary);
  }
  if (!picked.length) return null;
  const scalarKeys = ['R', 'median', 'dmg', 'surv', 'dead', 'faWin', 'hidden', 'hcClear', 'fa', 'hc'];
  const out = { runs: picked.length, games: picked.reduce((a, s) => a + num(s.games), 0) };
  for (const k of scalarKeys) out[k] = round(mean(picked.map((s) => num(s[k]))), 4);
  out.hiddenReach = out.hidden;
  out.faProgress = out.fa;
  out.hcProgress = out.hc;
  out.hidSum = {
    mean: round(mean(picked.map((s) => num(s.hidSum?.mean))), 2),
    median: round(mean(picked.map((s) => num(s.hidSum?.median))), 2),
    p90: round(mean(picked.map((s) => num(s.hidSum?.p90))), 2),
    max: round(mean(picked.map((s) => num(s.hidSum?.max))), 2),
  };
  return out;
}
/** Rank registry entries (object or array), optionally for one version. */
export function rankEntries(entries, { version = null, games = null } = {}) {
  const list = Array.isArray(entries) ? entries : Object.values(entries || {});
  const v = version ? (typeof version === 'string' ? versionInfo({ version }) : version) : null;
  const items = [];
  for (const e of list) {
    if (!e) continue;
    if (v && e.version !== v.id && e.versionShort !== v.short) continue;
    const summary = aggregateSeedSummaries(e.seeds, { games });
    if (!summary) continue;
    items.push({
      key: e.key, name: e.name || e.tag || e.key, kind: e.kind || 'candidate', version: e.version,
      versionShort: e.versionShort || '', summary,
    });
  }
  return rankSummaries(items);
}

// ---------------------------------------------------------------------------------------------------------------
// registry
// ---------------------------------------------------------------------------------------------------------------
export function loadRegistry(file = REGISTRY_PATH) {
  if (!fs.existsSync(file)) return { schema: REGISTRY_SCHEMA, entries: {} };
  const reg = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!reg || typeof reg !== 'object') throw new Error(`registry is not an object: ${fmt(file)}`);
  if (!reg.entries || typeof reg.entries !== 'object') reg.entries = {};
  if (!reg.schema) reg.schema = REGISTRY_SCHEMA;
  return reg;
}
export function saveRegistry(reg, file = REGISTRY_PATH) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(reg, null, 2) + '\n');
  return file;
}

/** Merge one checkpoint registration into a registry object (pure; returns the new registry). */
export function registerScores(registry, input, { now = new Date().toISOString() } = {}) {
  if (!input || !input.fingerprint || !input.fingerprint.key) throw new Error('registerScores: fingerprint.key required');
  const reg = structuredClone(registry && registry.entries ? registry : { schema: REGISTRY_SCHEMA, entries: {} });
  if (!reg.entries) reg.entries = {};
  const fp = input.fingerprint;
  const key = fp.key;
  const existing = reg.entries[key];
  const entry = existing || { key, createdAt: now, seeds: {} };
  if (!entry.seeds || typeof entry.seeds !== 'object') entry.seeds = {};
  entry.key = key;
  entry.name = input.name || input.tag || entry.name || key.slice(0, 12);
  entry.tag = input.tag || input.name || entry.tag || entry.name;
  entry.kind = input.kind || entry.kind || 'candidate';
  entry.version = fp.version || input.version || entry.version;
  entry.versionShort = fp.versionShort || input.versionShort || entry.versionShort || '';
  entry.netPrefix = fp.net?.prefix || input.netPrefix || entry.netPrefix || '';
  entry.netBinary = fp.net?.binary || entry.netPrefix;
  entry.netJson = fp.net?.json || entry.netJson || '';
  entry.netHash = fp.net?.netHash || fp.netHash || '';
  entry.statePt = input.statePt ?? entry.statePt ?? null;
  entry.iteration = input.iteration ?? entry.iteration ?? null;
  entry.parent = input.parent ?? entry.parent ?? null;
  entry.notes = input.notes ?? entry.notes ?? null;
  entry.fingerprint = {
    version: fp.version, versionShort: fp.versionShort, netHash: fp.net?.netHash || '',
    envHash: fp.envHash || '', tablesHash: fp.tablesHash || '', genrsHash: fp.genrsHash || '',
  };
  for (const rec of input.seedRecords || []) {
    if (rec.seed === undefined || rec.seed === null) throw new Error('registerScores: seed record without seed');
    entry.seeds[String(rec.seed)] = {
      seed: num(rec.seed),
      games: num(rec.games, rec.summary?.games ?? 0),
      summary: rec.summary,
      ...(rec.tiers ? { tiers: rec.tiers } : {}),
      runDir: rec.runDir || null,
      gamesPath: rec.gamesPath || null,
      source: rec.source || null,
    };
  }
  entry.updatedAt = now;
  reg.entries[key] = entry;
  return reg;
}

/** Resolve an entry by full key, unique key prefix, name or tag. */
export function resolveEntry(registry, query) {
  if (!query) throw new Error('entry query required');
  const entries = Object.values(registry?.entries || {});
  const exact = entries.find((e) => e.key === query || e.name === query || e.tag === query);
  if (exact) return exact;
  const pref = entries.filter((e) => String(e.key).startsWith(query));
  if (pref.length === 1) return pref[0];
  if (pref.length > 1) throw new Error(`ambiguous entry "${query}" (${pref.length} keys match)`);
  throw new Error(`registry entry not found: ${query}`);
}

// ---------------------------------------------------------------------------------------------------------------
// fork-training paths / env (mirrors fork-training.mjs pathsOf without editing that file)
// ---------------------------------------------------------------------------------------------------------------
export function forkOutRoot(version, alphaarkRoot = VENDORED_ALPHAARK_ROOT) {
  return path.join(trainingLayout(alphaarkRoot).runs, `fork-${version.short}`);
}
export function forkPaths({ version, alphaarkRoot = VENDORED_ALPHAARK_ROOT, outRoot = null, profile = null }) {
  const v = typeof version === 'string' ? versionInfo({ version }) : version;
  const root = path.resolve(outRoot || forkOutRoot(v, alphaarkRoot));
  const suffix = v.short === 'v3_1' ? 'v3_1' : 'v3_1_1';
  const P = {
    outRoot: root,
    alphaarkRoot: path.resolve(alphaarkRoot),
    repo: path.resolve(root, 'repo'),
    generated: path.resolve(root, 'generated'),
    runs: path.resolve(root, 'runs'),
    tables: path.resolve(root, 'generated', `tables_${suffix}.json`),
    diy: path.resolve(root, 'generated', `diy_${suffix}.json`),
    diyPool: path.resolve(root, 'generated', 'diy_pool.json'),
    simdata: path.resolve(root, 'generated', `simdata_${suffix}_diy_p1.json`),
    genrs: path.resolve(root, 'genrs', `placement-${v.short}.genrs`),
    version: v,
    profile,
  };
  return P;
}

function assertPrepared(P) {
  const v = P.version;
  const dataDir = v.dataDir.kind === 'root' ? path.join(P.repo, 'data') : path.join(P.repo, 'data', 'versions', v.dataDir.slug);
  const files = [P.tables, P.simdata, path.join(dataDir, 'stages.json')];
  if (v.id !== 'act2autochess') files.push(P.diy, P.diyPool);
  for (const f of files) {
    if (!fs.existsSync(f)) {
      throw new Error(`missing ${fmt(f)} — run "node training/tools/fork-training.mjs prepare --version ${v.id}" first`);
    }
  }
}

function stdoutMetaForDir(dir) {
  for (const p of [path.join(dir, 'stdout.log'), `${dir}.stdout`]) {
    if (fs.existsSync(p) && fs.statSync(p).isFile()) {
      const parsed = parseEvalStdout(fs.readFileSync(p, 'utf8'));
      if (parsed) return { path: relRepo(p), parsed };
    }
  }
  return null;
}

// ---------------------------------------------------------------------------------------------------------------
// run command
// ---------------------------------------------------------------------------------------------------------------
function slug(s) {
  return String(s || 'run').replace(/[^A-Za-z0-9._-]+/g, '_').replace(/^_+|_+$/g, '') || 'run';
}

export async function runEval(opts = {}) {
  const version = versionInfo({ version: opts.version });
  const alphaarkRoot = path.resolve(opts.alphaark || process.env.ALPHAARK_ROOT || VENDORED_ALPHAARK_ROOT);
  const profile = assertTrainingProfile({ ...opts, version: version.id });
  const P = forkPaths({ version, alphaarkRoot, outRoot: opts.outRoot || opts['fork-out'] || null, profile });
  assertPrepared(P);
  const seeds = parseSeeds(typeof opts.seeds === 'string' || Array.isArray(opts.seeds) ? opts.seeds : undefined);
  const tiers = parseGamesTiers(typeof opts.games === 'string' || Array.isArray(opts.games) ? opts.games : undefined);
  const maxGames = Math.max(...tiers);
  const jobs = Math.max(1, num(opts.jobs, 10));
  const netAbs = path.resolve(opts.net || path.join(trainingLayout(alphaarkRoot).models, 'econ-v0.3.1'));
  const outBase = path.resolve(opts.out || opts.outDir || DEFAULT_EVAL_OUT);
  const tag = slug(opts.tag || `${version.short}-${path.basename(netAbs)}-${maxGames}`);
  const tagDir = path.join(outBase, tag);
  const env = alphaarkForkEnv(P, { net: netAbs, evalMode: true, genrs: opts.genrs, potential: opts.potential });
  // pure greedy eval: no token/obs arrays are needed by this suite
  env.SH_TOK = '0';
  const exe = env.SH_BIN;
  if (!fs.existsSync(exe)) {
    throw new Error(`sh_env not found: ${fmt(exe)} — build training/engine (cargo build --release --bin sh_env) or copy sh_env(.exe) to training/engine/target/release`);
  }
  const cwd = path.join(trainingLayout(alphaarkRoot).econ, 'full');
  const outputs = [];
  const finger = computeFingerprint({ version, env, netPrefix: netAbs });
  for (const seed0 of seeds) {
    const seedDir = path.join(tagDir, version.short, `seed-${seed0}-g${maxGames}`);
    fs.rmSync(seedDir, { recursive: true, force: true });
    fs.mkdirSync(seedDir, { recursive: true });
    console.log(`[eval-suite] sh_env ${version.short} tag=${tag} seed=${seed0} games=${maxGames} jobs=${jobs} net=${fmt(netAbs)}`);
    const res = spawnSync(exe, [seedDir, 'policy', String(maxGames), String(seed0), netAbs, '1', String(jobs)], {
      cwd, env, encoding: 'utf8', windowsHide: true, maxBuffer: 64 * 1024 * 1024,
    });
    if (res.error) throw res.error;
    const stdout = res.stdout || '', stderr = res.stderr || '';
    fs.writeFileSync(path.join(seedDir, 'stdout.log'), stdout);
    fs.writeFileSync(path.join(seedDir, 'stderr.log'), stderr);
    if (res.status !== 0) {
      throw new Error(`sh_env exited with code ${res.status} (seed ${seed0}):\n${stderr.slice(-2000)}`);
    }
    const data = loadGamesJson(seedDir);
    const raw = extractGames(data);
    if (raw.length < maxGames) throw new Error(`sh_env wrote ${raw.length}/${maxGames} games (seed ${seed0})`);
    const records = raw.map(gameRecord);
    const stdoutParsed = parseEvalStdout(stdout);
    const tierSummaries = {};
    for (const n of tiers) {
      const s = summarizeGames(raw.slice(0, n));
      if (n === maxGames && stdoutParsed?.gen) s.gen = stdoutParsed.gen;
      else s.gen = null;
      tierSummaries[String(n)] = s;
    }
    const summary = tierSummaries[String(maxGames)];
    if (!summary.gen && data.gen) summary.gen = data.gen;
    fs.writeFileSync(path.join(seedDir, 'games.jsonl'), gamesJsonl(records));
    const summaryDoc = {
      schema: REGISTRY_SCHEMA, version: version.id, versionShort: version.short, tag, seed: seed0, games: maxGames,
      netPrefix: finger.net.prefix, key: finger.key, createdAt: new Date().toISOString(),
      ...summary, tiers: tierSummaries, stdout: stdoutParsed || undefined,
    };
    fs.writeFileSync(path.join(seedDir, 'summary.json'), JSON.stringify(summaryDoc, null, 2) + '\n');
    const out = {
      seed: seed0, games: maxGames, runDir: relRepo(seedDir), gamesPath: relRepo(path.join(seedDir, 'games.json')),
      summaryPath: relRepo(path.join(seedDir, 'summary.json')), stdoutPath: relRepo(path.join(seedDir, 'stdout.log')),
      summary, tiers: tierSummaries, source: 'eval-suite',
    };
    outputs.push(out);
    console.log(`[eval-suite] seed ${seed0}: R ${summary.R} median ${summary.median} dmg ${summary.dmg} ` +
      `dead ${summary.dead} fa ${summary.faWin} hid ${summary.hidden} hc ${summary.hcClear}`);
  }
  const manifest = {
    schema: REGISTRY_SCHEMA, tag, name: tag, kind: opts.kind || 'candidate', version: version.id, versionShort: version.short,
    netPrefix: finger.net.prefix, statePt: resolveStatePt(netAbs, opts.state),
    alphaarkRoot: relRepo(alphaarkRoot), outRoot: relRepo(P.outRoot), jobs, tiers, createdAt: new Date().toISOString(),
    fingerprint: { key: finger.key, version: finger.version, versionShort: finger.versionShort, netHash: finger.net.netHash,
      envHash: finger.envHash, tablesHash: finger.tablesHash, genrsHash: finger.genrsHash },
    outputs,
  };
  fs.mkdirSync(tagDir, { recursive: true });
  fs.writeFileSync(path.join(tagDir, 'run.json'), JSON.stringify(manifest, null, 2) + '\n');
  console.log(`[eval-suite] wrote ${fmt(tagDir)}/run.json (key ${finger.key.slice(0, 12)}…)`);
  if (opts.register) {
    const reg = registerFromManifest(tagDir, {
      registry: opts.registry, name: opts.name || tag, kind: opts.kind, iteration: opts.iteration, parent: opts.parent, notes: opts.notes,
      // forward the run's generator/potential so the recomputed fingerprint matches the manifest (a custom --genrs, e.g. a
      // boss-specialist bundle with ECON_GEN_RS_NORMAL, otherwise re-hashes to the installed genrs and registers under
      // another key / fails to resolve the manifest key)
      genrs: opts.genrs, potential: opts.potential,
    });
    const key = manifest.fingerprint.key;
    console.log(`[eval-suite] registered ${reg.entries[key].name} under ${key}`);
    return { manifest, entry: reg.entries[key], registry: reg };
  }
  return { manifest, fingerprint: finger };
}

function resolveStatePt(netAbs, explicit) {
  const candidate = explicit ? path.resolve(explicit) : path.join(path.dirname(netAbs), 'state.pt');
  if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) return relRepo(candidate);
  return null;
}

// ---------------------------------------------------------------------------------------------------------------
// register command
// ---------------------------------------------------------------------------------------------------------------
function summarizeCollectedDir(dir) {
  const abs = path.resolve(dir);
  const gp = gamesJsonPath(abs);
  if (!fs.existsSync(gp)) throw new Error(`games.json not found in ${fmt(abs)}`);
  const data = JSON.parse(fs.readFileSync(gp, 'utf8'));
  const raw = extractGames(data);
  if (!raw.length) throw new Error(`no games in ${fmt(gp)}`);
  const records = raw.map(gameRecord);
  const summary = summarizeGames(raw);
  const stdout = stdoutMetaForDir(abs);
  if (stdout?.parsed?.gen) summary.gen = stdout.parsed.gen;
  else if (data.gen) summary.gen = data.gen;
  const seeds = records.map((r) => r.seed).filter((s) => s !== null);
  const seed0 = seeds.length ? Math.min(...seeds) : 0;
  const runDir = abs.endsWith(`${path.sep}games.json`) ? path.dirname(abs) : abs;
  return {
    seed: seed0, games: raw.length, summary, runDir: relRepo(runDir), gamesPath: relRepo(gp), source: 'existing-run',
  };
}

export function registerFromManifest(tagDir, opts = {}) {
  const absTag = path.resolve(tagDir);
  const manifestPath = path.join(absTag, 'run.json');
  if (!fs.existsSync(manifestPath)) throw new Error(`run manifest not found: ${fmt(manifestPath)}`);
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const version = versionInfo({ version: manifest.version });
  const registryPath = path.resolve(opts.registry || REGISTRY_PATH);
  const reg = loadRegistry(registryPath);
  const netAbs = absRepo(manifest.netPrefix);
  // recompute fingerprint from the current env for eval/tables/genrs; net hash must match the manifest
  const alphaarkRoot = path.resolve(opts.alphaark || process.env.ALPHAARK_ROOT || VENDORED_ALPHAARK_ROOT);
  const P = forkPaths({ version, alphaarkRoot, profile: manifest.profile || version.trainingProfile });
  const env = alphaarkForkEnv(P, { net: netAbs, evalMode: true, genrs: opts.genrs, potential: opts.potential });
  const fp = computeFingerprint({ version, env, netPrefix: netAbs });
  const seedRecords = [];
  for (const out of manifest.outputs || []) {
    const summaryDoc = out.summaryPath && fs.existsSync(absRepo(out.summaryPath))
      ? JSON.parse(fs.readFileSync(absRepo(out.summaryPath), 'utf8'))
      : null;
    const summary = summaryDoc ? stripSummaryDoc(summaryDoc) : out.summary;
    seedRecords.push({
      seed: out.seed, games: out.games, summary, tiers: out.tiers || summaryDoc?.tiers, runDir: out.runDir,
      gamesPath: out.gamesPath, source: out.source || 'eval-suite',
    });
  }
  const iter = opts.iteration ?? manifest.iteration;
  const next = registerScores(reg, {
    name: opts.name || opts.tag || manifest.name || manifest.tag, tag: opts.tag || manifest.tag || opts.name || manifest.name,
    kind: opts.kind || manifest.kind || 'candidate',
    version: version.id, versionShort: version.short, fingerprint: fp,
    statePt: opts.state ? resolveStatePt(netAbs, opts.state) : (manifest.statePt ?? resolveStatePt(netAbs)),
    iteration: iter !== null && iter !== undefined && iter !== true ? num(iter, null) : null,
    parent: opts.parent ?? manifest.parent ?? null,
    notes: opts.notes ?? manifest.notes ?? null, seedRecords,
  });
  saveRegistry(next, registryPath);
  return next;
}

function stripSummaryDoc(doc) {
  const { schema: _schema, version: _version, versionShort: _vs, tag: _tag, seed: _seed, netPrefix: _net, key: _key,
    createdAt: _c, stdout: _stdout, tiers: _tiers, ...summary } = doc;
  return summary;
}

export function registerExisting(opts = {}) {
  const version = versionInfo({ version: opts.version });
  const alphaarkRoot = path.resolve(opts.alphaark || process.env.ALPHAARK_ROOT || VENDORED_ALPHAARK_ROOT);
  const netAbs = path.resolve(opts.net || path.join(trainingLayout(alphaarkRoot).models, 'econ-v0.3.1'));
  const dirs = parsePathList(opts['run-dir'] || opts.runs || opts.from);
  if (!dirs.length) throw new Error('register: give --from-run <suite tag dir> or --run-dir <existing eval dir>[,<dir>...]');
  const seedRecords = dirs.map((d) => summarizeCollectedDir(path.resolve(d)));
  const profile = assertTrainingProfile({ ...opts, version: version.id });
  const P = forkPaths({ version, alphaarkRoot, profile });
  const env = alphaarkForkEnv(P, { net: netAbs, evalMode: true, genrs: opts.genrs, potential: opts.potential });
  const fp = computeFingerprint({ version, env, netPrefix: netAbs });
  const registryPath = path.resolve(opts.registry || REGISTRY_PATH);
  const reg = loadRegistry(registryPath);
  const tag = opts.tag || opts.name || `${version.short}-${path.basename(netAbs)}`;
  const next = registerScores(reg, {
    name: opts.name || tag, tag, kind: opts.kind || 'candidate', version: version.id, versionShort: version.short,
    fingerprint: fp, statePt: resolveStatePt(netAbs, opts.state),
    iteration: opts.iteration !== undefined ? num(opts.iteration, null) : null,
    parent: opts.parent ?? null, notes: opts.notes ?? null, seedRecords,
  });
  saveRegistry(next, registryPath);
  return next;
}

// ---------------------------------------------------------------------------------------------------------------
// compare / list
// ---------------------------------------------------------------------------------------------------------------
function entrySeedsForCompare(entry, { games = null, seeds = null } = {}) {
  const wanted = seeds ? new Set(seeds.map(Number)) : null;
  const out = [];
  for (const rec of Object.values(entry.seeds || {})) {
    if (wanted && !wanted.has(num(rec.seed))) continue;
    const gp = rec.gamesPath ? absRepo(rec.gamesPath) : (rec.runDir ? path.join(absRepo(rec.runDir), 'games.json') : null);
    if (!gp || !fs.existsSync(gp)) throw new Error(`games.json missing for ${entry.name || entry.key} seed ${rec.seed}: ${fmt(gp || '')}`);
    let raws = extractGames(JSON.parse(fs.readFileSync(gp, 'utf8')));
    const limit = games != null ? games : num(rec.games, raws.length);
    if (limit > 0 && raws.length > limit) raws = raws.slice(0, limit);
    out.push({ seed: num(rec.seed), raws, rec });
  }
  out.sort((a, b) => a.seed - b.seed);
  return out;
}

export function compareEntries(registry, baselineQuery, candidateQuery, opts = {}) {
  const base = resolveEntry(registry, baselineQuery);
  const cand = resolveEntry(registry, candidateQuery);
  if (base.version !== cand.version) {
    throw new Error(`cannot compare different versions: baseline ${base.version} vs candidate ${cand.version}`);
  }
  const seeds = opts.seeds ? parseSeeds(opts.seeds) : null;
  const games = opts.games !== undefined ? parseGamesTiers(opts.games)[0] : null;
  const bootstrap = Math.max(0, num(opts.bootstrap, 2000));
  const baseSeeds = entrySeedsForCompare(base, { games, seeds });
  const candSeeds = entrySeedsForCompare(cand, { games, seeds });
  const candBySeed = new Map(candSeeds.map((x) => [x.seed, x]));
  const baseGames = [], candGames = [];
  for (const b of baseSeeds) {
    const c = candBySeed.get(b.seed);
    if (!c) continue;
    // fair paired comparison: cap both sides to the common per-seed game count when no explicit --games
    const limit = games != null ? games : Math.min(b.raws.length, c.raws.length);
    baseGames.push(...b.raws.slice(0, limit));
    candGames.push(...c.raws.slice(0, limit));
  }
  if (!baseGames.length) throw new Error('no overlapping seeds between baseline and candidate');
  const comparison = comparePaired(baseGames, candGames, { bootstrap, seed: opts.seed ?? 1 });
  const ranking = rankEntries(registry.entries, { version: base.version, games });
  return {
    ...comparison,
    baseline: { ...comparison.baseline, key: base.key, name: base.name, version: base.version },
    candidate: { ...comparison.candidate, key: cand.key, name: cand.name, version: cand.version },
    ranking,
  };
}

function fmtTable(rows) {
  return rows.join('\n');
}
function listCommand(registryPath, opts) {
  const reg = loadRegistry(registryPath);
  const v = opts.version ? versionInfo({ version: opts.version }) : null;
  const ranking = rankEntries(reg.entries, { version: v, games: opts.games !== undefined ? parseGamesTiers(opts.games)[0] : null });
  if (opts.json) {
    return { json: { schema: reg.schema, entries: reg.entries, ranking } };
  }
  if (!ranking.length) return { text: '(registry is empty)' };
  const lines = [];
  lines.push('rank  key          kind       version       name                          seeds  games  hcClear  hidden  faWin  fa     dead   dmg     R      median');
  for (const r of ranking) {
    const s = r.summary;
    lines.push(`${String(r.rank).padEnd(5)} ${r.key.slice(0, 12)}  ${String(r.kind).padEnd(10)} ${String(r.versionShort || r.version).padEnd(13)} ${String(r.name).slice(0, 29).padEnd(29)} ${String(s.runs).padEnd(6)} ${String(s.games).padEnd(6)} ${s.hcClear.toFixed(4)}  ${s.hiddenReach.toFixed(4)}  ${s.faWin.toFixed(4)}  ${s.faProgress.toFixed(4)}  ${s.dead.toFixed(4)}  ${s.dmg.toFixed(2).padEnd(7)} ${s.R.toFixed(3).padEnd(6)} ${s.median.toFixed(3)}`);
  }
  return { text: fmtTable(lines), ranking };
}
function compareCommand(registryPath, opts, positional = []) {
  const reg = loadRegistry(registryPath);
  const baseline = opts.baseline || opts.base || positional[0];
  const candidate = opts.candidate || opts.cand || positional[1];
  if (!baseline || !candidate) throw new Error('compare: give --baseline <name|key> and --candidate <name|key>');
  const result = compareEntries(reg, baseline, candidate, opts);
  if (opts.json) return { json: result };
  const b = result.baseline.name, c = result.candidate.name;
  const lines = [];
  lines.push(`baseline: ${b} (${result.baseline.key.slice(0, 12)}…)  candidate: ${c} (${result.candidate.key.slice(0, 12)}…)`);
  lines.push(`paired games: ${result.pairs}  seeds: ${result.seeds.length ? `${result.seeds[0]}..${result.seeds[result.seeds.length - 1]}` : '-'}  winner: ${result.selection.winner}`);
  lines.push('metric         baseline   candidate  diff      ci95                 mcnemar p');
  for (const key of Object.keys(result.metrics)) {
    const m = result.metrics[key];
    lines.push(`${key.padEnd(14)} ${m.base.toFixed(4).padStart(9)}  ${m.cand.toFixed(4).padStart(9)}  ${(m.diff >= 0 ? '+' : '') + m.diff.toFixed(4)}`.padEnd(57) +
      `  [${m.ci95[0].toFixed(4)}, ${m.ci95[1].toFixed(4)}]` + (m.mcnemar ? `  ${m.mcnemar.p.toFixed(4)} (b ${m.mcnemar.baseOnly}, c ${m.mcnemar.candOnly})` : ''));
  }
  lines.push('');
  lines.push(`selection order: ${result.selection.orderBy.join(' > ')}`);
  lines.push('registry ranking:');
  for (const r of result.ranking) {
    lines.push(`  ${r.rank}. ${r.name} [${r.key.slice(0, 12)}] hc ${r.summary.hcClear.toFixed(4)} hid ${r.summary.hiddenReach.toFixed(4)} fa ${r.summary.faWin.toFixed(4)} faProg ${r.summary.faProgress.toFixed(4)} dead ${r.summary.dead.toFixed(4)} dmg ${r.summary.dmg.toFixed(2)} R ${r.summary.R.toFixed(3)} med ${r.summary.median.toFixed(3)}`);
  }
  return { text: lines.join('\n'), result };
}

// ---------------------------------------------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------------------------------------------
export async function main(argv = process.argv.slice(2)) {
  const { positional, opts } = parseArgs(argv);
  const cmd = positional[0];
  const registryPath = path.resolve(opts.registry || REGISTRY_PATH);
  if (cmd === 'run') {
    const res = await runEval(opts);
    return res;
  }
  if (cmd === 'register') {
    let reg;
    if (opts['from-run']) {
      reg = registerFromManifest(opts['from-run'], opts);
      if (!opts.json) {
        for (const e of Object.values(reg.entries)) {
          if ((e.name === (opts.name || opts.tag) || e.tag === opts.tag) && e.updatedAt) {
            console.log(`[eval-suite] registered ${e.name} under ${e.key}`);
            break;
          }
        }
      }
    } else {
      reg = registerExisting(opts);
      const key = resolveEntry(reg, opts.name || opts.tag).key;
      console.log(`[eval-suite] registered ${reg.entries[key].name} under ${key}`);
    }
    if (opts.json) console.log(JSON.stringify({ entries: Object.values(reg.entries).map((e) => ({ key: e.key, name: e.name, version: e.version, seeds: Object.keys(e.seeds).length })) }, null, 2));
    return reg;
  }
  if (cmd === 'list') {
    const out = listCommand(registryPath, opts);
    if (out.text !== undefined) console.log(out.text);
    else console.log(JSON.stringify(out.json, null, 2));
    return out;
  }
  if (cmd === 'compare') {
    const out = compareCommand(registryPath, opts, positional.slice(1));
    if (out.text !== undefined) console.log(out.text);
    else console.log(JSON.stringify(out.json, null, 2));
    return out;
  }
  console.log('usage: node training/tools/eval-suite.mjs <run|register|list|compare> [options]');
  console.log('  run      --version <id> --net <prefix> [--seeds 9700000,9200000] [--games 100/500/1000] [--jobs 10] [--tag NAME] [--out DIR] [--register]');
  console.log('  register --from-run <suite tag dir> | --version <id> --net <prefix> --run-dir <dir>[,<dir>] [--tag NAME] [--kind baseline|candidate]');
  console.log('  list     [--version <id>] [--games N] [--json]');
  console.log('  compare  --baseline <name|key> --candidate <name|key> [--games N] [--bootstrap 2000] [--json]');
  if (cmd) throw new Error(`unknown command: ${cmd}`);
  return null;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(`[eval-suite] ${err?.message || err}`);
    process.exitCode = 1;
  });
}

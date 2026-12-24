// training/tools/placement-gate.mjs — clean export and evaluation gate for placement generator (.genrs) bundles.
//
// Commands:
//   export-clean --version act2autochess --init training/models/placement-v0.2.0.pt --out <genrs>
//       Export a checkpoint with export_gen_rs.py under the version's fork-training staging env, then verify the
//       SHGENRS4 header/tag and run one smoke game through sh_env (expects picks > 0, fallback 0, errors 0).
//   verify --version act2autochess --candidate <genrs>
//       Same smoke verification without exporting.
//   compare --version act2autochess --candidate <genrs> [--baseline <genrs>] [--seeds 9700000,9200000]
//           [--games 100] [--jobs 10] [--label name] [--install-if-better] [--json]
//       Evaluate candidate vs installed/original on act2 eval curricula (evalMode), pool the seeds, apply the gate,
//       write a report/logs under training/.runs/placement-gate/ and optionally install on gate pass (with backup).
//
// The gate requires: candidate errors 0 and fallback 0; hidden clear, hidden reach and FA progress non-regressive;
// at least one of hidden clear / hidden reach / FA progress strictly improving; dead rate not worse by >1pp.
// Lower-tier metrics (win, round, faLp, faEndLp, hc) are reported as warnings, not hard gate checks.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  alphaarkForkEnv, pathsOf, placementGenrsPath, trainingLayout, versionInfo, VENDORED_ALPHAARK_ROOT,
} from './fork-training.mjs';
import { TRAINING_ROOT } from './profiles.mjs';

export const PLACEMENT_GATE_ROOT = path.join(TRAINING_ROOT, '.runs', 'placement-gate');
export const PLACEMENT_GATE_SEEDS = Object.freeze([9700000, 9200000]);
export const GATE_DEFAULTS = Object.freeze({ games: 100, jobs: 10, deadTolerance: 0.01, eps: 0 });
const GENRS_MAGIC = /^SHGENRS[1-4]$/;

function parseArgs(argv) {
  const positional = [];
  const opts = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) { positional.push(a); continue; }
    const eq = a.indexOf('=');
    const key = eq > 0 ? a.slice(2, eq) : a.slice(2);
    const val = eq > 0 ? a.slice(eq + 1) : (argv[i + 1] !== undefined && !argv[i + 1].startsWith('--') ? argv[++i] : true);
    opts[key] = val;
  }
  return { positional, opts };
}

const timestamp = () => new Date().toISOString().replace(/[-:TZ.]/g, '').slice(0, 14);
const safeTag = (s) => String(s || 'gate').replace(/[^0-9A-Za-z._-]+/g, '-');

/** Staging paths + version profile for the CLI/options (mirrors fork-training main). */
export function resolveStaging(opts = {}) {
  const version = versionInfo(opts);
  const alphaarkRoot = path.resolve(opts.alphaark || process.env.ALPHAARK_ROOT || VENDORED_ALPHAARK_ROOT);
  const stageOut = opts['stage-out'] || opts['staging-out'] || opts.out;
  const outRoot = path.resolve(stageOut || process.env.ALPHAARK_FORK_OUT
    || path.join(trainingLayout(alphaarkRoot).runs, `fork-${version.short}`));
  const P = pathsOf(outRoot, alphaarkRoot, version);
  P.version = version;
  P.profile = version.trainingProfile || `vanilla:${version.id}`;
  return P;
}

/**
 * Net used for gate evaluations: explicit --net, else for act2 the current best PPO net
 * (<runs>/ppo-fork-act2o/cur when present), else the base econ-v0.3.1 model.
 */
export function resolveGateNet(opts = {}, P, layout = trainingLayout(P.alphaarkRoot)) {
  if (opts.net !== undefined && opts.net !== true && opts.net !== '') return path.resolve(String(opts.net));
  const v = P.version || versionInfo({});
  if (v.id === 'act2autochess') {
    const cur = path.join(P.runs || layout.runs, 'ppo-fork-act2o', 'cur');
    if (fs.existsSync(cur)) return path.resolve(cur);
  }
  return path.join(layout.models, 'econ-v0.3.1');
}

/** Resolve the placement checkpoint: explicit --init must exist; otherwise training/models then training/alphaark/models. */
export function resolvePlacementInit(opts = {}, layout = trainingLayout()) {
  if (opts.init !== undefined && opts.init !== true) {
    const explicit = path.resolve(String(opts.init));
    if (!fs.existsSync(explicit)) throw new Error(`placement checkpoint not found: ${explicit}`);
    return explicit;
  }
  const name = 'placement-v0.2.0.pt';
  const dirs = [
    layout.models,
    path.join(layout.root, 'alphaark', 'models'),
    path.join(layout.root, 'models'),
  ];
  for (const dir of [...new Set(dirs.map((d) => path.resolve(d)))]) {
    const p = path.join(dir, name);
    if (fs.existsSync(p)) return p;
  }
  throw new Error(`placement checkpoint ${name} not found under ${dirs.join(', ')}`);
}

/** Read magic/header of a .genrs bundle from a Buffer; pure (no filesystem). */
export function parseGenrsBuffer(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 16) throw new Error('genrs bundle too short');
  const magic = buf.subarray(0, 8).toString('latin1');
  if (!GENRS_MAGIC.test(magic)) throw new Error(`not a genrs bundle (magic ${JSON.stringify(magic)})`);
  const headLen = Number(buf.readBigUInt64LE(8));
  if (!Number.isSafeInteger(headLen) || headLen <= 0 || 16 + headLen > buf.length) throw new Error(`invalid genrs header length ${headLen}`);
  const header = JSON.parse(buf.subarray(16, 16 + headLen).toString('utf8'));
  const tab = header.tab || {};
  const cfg = header.cfg || {};
  return {
    magic, headLen, cfg, header,
    version: tab.version || null,
    tables: tab.src?.tables || null,
    ckpt: tab.src?.ckpt || null,
    src: tab.src || null,
    nb: cfg.NB ?? null,
    tensorCount: Array.isArray(header.tensors) ? header.tensors.length : 0,
    tensors: Array.isArray(header.tensors) ? header.tensors.map((t) => ({ name: t[0], shape: t[1], offset: t[2] })) : [],
    chessCount: tab.chess ? Object.keys(tab.chess).length : 0,
    stageCount: Array.isArray(tab.stages_idx) ? tab.stages_idx.length : 0,
    bytes: buf.length,
  };
}

export function readGenrsInfo(file) {
  return { file: path.resolve(file), ...parseGenrsBuffer(fs.readFileSync(file)) };
}

/** Parse the JSON summary line sh_env writes at the end of an evaluation. */
export function parseShEnvSummary(stdout) {
  let found = null;
  for (const line of String(stdout || '').split(/\r?\n/)) {
    const s = line.trim();
    if (!s.startsWith('{')) continue;
    try {
      const j = JSON.parse(s);
      if (j && typeof j === 'object' && j.out && (j.gen || j.mode)) found = j;
    } catch { /* ignore non-summary output */ }
  }
  if (!found) throw new Error('sh_env summary JSON not found in output');
  return found;
}

/** Read games.json (or the bare games array) and compute pooled metrics. */
export function summarizeGames(gamesOrDoc) {
  const games = Array.isArray(gamesOrDoc) ? gamesOrDoc : gamesOrDoc?.games;
  if (!Array.isArray(games) || !games.length) throw new Error('games.json has no games');
  const reals = games.map((g) => g?.real || {});
  const n = reals.length;
  const mean = (f) => reals.reduce((a, x) => a + (Number(f(x)) || 0), 0) / n;
  const rate = (f) => mean((x) => (f(x) ? 1 : 0));
  const counts = {};
  for (const k of ['win', 'hid', 'hcl', 'dead']) counts[k] = reals.filter((x) => x[k]).length;
  return {
    games: n,
    win: rate((x) => x.win),
    hid: rate((x) => x.hid),
    hcl: rate((x) => x.hcl),
    fa: mean((x) => x.fa),
    hc: mean((x) => x.hc),
    dead: rate((x) => x.dead),
    round: mean((x) => x.round),
    faLp: mean((x) => x.faLp),
    faEndLp: mean((x) => x.faEndLp),
    hidSum: mean((x) => x.hidSum),
    counts,
  };
}

/** Pool several eval runs ({seed, summary, games}) into aggregate metrics + errors/fallback totals. */
export function summarizeEvalRuns(runs) {
  if (!Array.isArray(runs) || !runs.length) throw new Error('no eval runs to summarize');
  const allGames = runs.flatMap((r) => (Array.isArray(r.games) ? r.games : r.games?.games) || []);
  const metrics = summarizeGames(allGames);
  const sum = (f) => runs.reduce((a, r) => a + (Number(f(r)) || 0), 0);
  const perSeed = {};
  for (const r of runs) perSeed[String(r.seed)] = summarizeGames(r.games);
  return {
    ...metrics,
    errors: sum((r) => r.summary?.errors),
    fallback: sum((r) => r.summary?.gen?.fallback),
    genErrors: sum((r) => r.summary?.gen?.errors),
    picks: sum((r) => r.summary?.gen?.picks),
    applied: sum((r) => r.summary?.gen?.applied),
    changed: sum((r) => r.summary?.gen?.changed),
    seeds: runs.map((r) => r.seed),
    perSeed,
  };
}

/** Wilson score upper bound of a binomial proportion (display/diagnostics). */
export function wilsonUpper(k, n, z = 1.96) {
  if (!n) return 0;
  const p = k / n;
  const den = 1 + (z * z) / n;
  const center = p + (z * z) / (2 * n);
  const margin = z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n));
  return Math.min(1, (center + margin) / den);
}

/**
 * Pure gate decision. baseline/candidate are aggregate metrics from summarizeEvalRuns (or summarizeGames plus
 * errors/fallback 0). All comparisons are pooled over the evaluated seeds.
 */
export function evaluateGate(baseline, candidate, opts = {}) {
  const eps = opts.eps ?? GATE_DEFAULTS.eps;
  const deadTolerance = opts.deadTolerance ?? GATE_DEFAULTS.deadTolerance;
  const baseN = baseline.games || 1;
  const candN = candidate.games || 1;
  const check = (ok, extra = {}) => ({ ok: !!ok, ...extra });
  const checks = {};
  const candErrors = (candidate.errors ?? 0) + (candidate.genErrors ?? 0);
  checks.errors = check(candErrors === 0, { errors: candidate.errors ?? 0, genErrors: candidate.genErrors ?? 0 });
  checks.fallback = check((candidate.fallback ?? 0) === 0, { fallback: candidate.fallback ?? 0 });
  const compareMetric = (key, label) => {
    const b = Number(baseline[key]) || 0;
    const c = Number(candidate[key]) || 0;
    const delta = c - b;
    checks[label] = check(c >= b - eps - 1e-12, { base: b, cand: c, delta, eps });
  };
  compareMetric('hcl', 'hiddenClear');
  compareMetric('hid', 'hiddenReach');
  compareMetric('fa', 'faProgress');
  const baseDeadK = baseline.counts?.dead ?? Math.round((baseline.dead || 0) * baseN);
  const candDeadK = candidate.counts?.dead ?? Math.round((candidate.dead || 0) * candN);
  const baseDead = Number(baseline.dead) || 0;
  const candDead = Number(candidate.dead) || 0;
  const deadDelta = candDead - baseDead;
  checks.deadUpper = check(candDead <= baseDead + deadTolerance + 1e-12, {
    base: baseDead, cand: candDead, delta: deadDelta, tolerance: deadTolerance,
    baseUpper95: wilsonUpper(baseDeadK, baseN), candUpper95: wilsonUpper(candDeadK, candN),
  });
  const improving = ['hcl', 'hid', 'fa'].filter((k) => (Number(candidate[k]) || 0) > (Number(baseline[k]) || 0) + 1e-12);
  checks.atLeastOneImproved = check(improving.length > 0, { improving });
  const lowerTier = {};
  for (const k of ['win', 'round', 'faLp', 'faEndLp', 'hc', 'hidSum']) {
    const b = Number(baseline[k]) || 0;
    const c = Number(candidate[k]) || 0;
    lowerTier[k] = { base: b, cand: c, delta: c - b, regressed: c < b - 1e-12 };
  }
  const warnings = Object.entries(lowerTier).filter(([, v]) => v.regressed).map(([k, v]) => `${k} ${(v.delta * 100).toFixed(2)}pp`);
  return { pass: Object.values(checks).every((c) => c.ok), checks, improving, warnings, lowerTier, deadTolerance, eps };
}

function fmtPct(x) { return `${(x * 100).toFixed(2)}%`; }
function fmtNum(x, digits = 3) { return Number(x).toFixed(digits); }

/** Human-readable comparison table for a compare report. */
export function formatCompareTable(report) {
  const b = report.baseline;
  const c = report.candidate;
  const lines = [];
  lines.push(`placement gate: ${report.label} (${report.version})`);
  lines.push(`  baseline : ${report.baselineInfo.file} [${report.baselineInfo.magic} NB ${report.baselineInfo.nb} chess ${report.baselineInfo.chessCount}]`);
  lines.push(`  candidate: ${report.candidateInfo.file} [${report.candidateInfo.magic} NB ${report.candidateInfo.nb} chess ${report.candidateInfo.chessCount}]`);
  lines.push(`  evals    : seeds ${report.seeds.join(',')} × ${report.games} games greedy jobs ${report.jobs}${report.net ? ` (net ${report.net})` : ''}`);
  lines.push('');
  const rows = [
    ['errors', (m) => String((m.errors ?? 0) + (m.genErrors ?? 0))],
    ['fallback', (m) => String(m.fallback ?? 0)],
    ['picks', (m) => String(m.picks ?? 0)],
    ['dead (<=+1pp)', (m) => fmtPct(m.dead)],
    ['hidden clear', (m) => fmtPct(m.hcl)],
    ['hidden reach', (m) => fmtPct(m.hid)],
    ['FA progress', (m) => fmtNum(m.fa, 4)],
    ['HC credit', (m) => fmtNum(m.hc, 4)],
    ['win', (m) => fmtPct(m.win)],
    ['round', (m) => fmtNum(m.round, 2)],
    ['faLp', (m) => fmtNum(m.faLp, 2)],
    ['faEndLp', (m) => fmtNum(m.faEndLp, 2)],
    ['hidSum', (m) => fmtNum(m.hidSum, 1)],
  ];
  const w0 = 16, w1 = 12, w2 = 12, w3 = 10, w4 = 6;
  lines.push(`${'metric'.padEnd(w0)} ${'baseline'.padStart(w1)} ${'candidate'.padStart(w2)} ${'delta'.padStart(w3)} ${'gate'.padEnd(w4)}`);
  for (const [name, f] of rows) {
    const bv = b[name === 'errors' ? 'errors' : name];
    const cv = c[name === 'errors' ? 'errors' : name];
    let delta;
    let verdict;
    if (name === 'errors' || name === 'fallback' || name === 'picks') {
      delta = String((Number(cv) || 0) - (Number(bv) || 0));
      verdict = name === 'picks' ? '' : ((Number(cv) || 0) === 0 ? 'ok' : 'FAIL');
    } else if (name.startsWith('dead')) {
      delta = `${((c.dead - b.dead) * 100).toFixed(2)}pp`;
      verdict = report.gate.checks.deadUpper.ok ? 'ok' : 'FAIL';
    } else if (['hidden clear', 'hidden reach'].includes(name)) {
      const key = name === 'hidden clear' ? 'hcl' : 'hid';
      delta = `${((c[key] - b[key]) * 100).toFixed(2)}pp`;
      const gk = key === 'hcl' ? 'hiddenClear' : 'hiddenReach';
      verdict = report.gate.checks[gk].ok ? 'ok' : 'FAIL';
    } else if (name === 'FA progress') {
      delta = fmtNum(c.fa - b.fa, 4);
      verdict = report.gate.checks.faProgress.ok ? 'ok' : 'FAIL';
    } else {
      const key = { 'HC credit': 'hc', win: 'win', round: 'round', faLp: 'faLp', faEndLp: 'faEndLp', hidSum: 'hidSum' }[name];
      delta = fmtNum(c[key] - b[key], 3);
      verdict = 'info';
    }
    lines.push(`${name.padEnd(w0)} ${f(b).padStart(w1)} ${f(c).padStart(w2)} ${delta.padStart(w3)} ${verdict.padEnd(w4)}`);
  }
  lines.push('');
  lines.push(`  gate: ${report.gate.pass ? 'PASS' : 'FAIL'} (improving: ${report.gate.improving.join(', ') || 'none'})`);
  for (const [name, chk] of Object.entries(report.gate.checks)) if (!chk.ok) lines.push(`    FAIL ${name}: ${JSON.stringify(chk)}`);
  if (report.gate.warnings.length) lines.push(`  lower-tier warnings: ${report.gate.warnings.join(', ')}`);
  lines.push(`  install: ${report.install.installed ? `INSTALLED -> ${report.install.target}` : report.install.requested ? 'not installed (gate not passed)' : 'not requested'}`);
  lines.push(`  report: ${report.reportPath}`);
  return lines.join('\n');
}

function spawnCapture(cmd, args, { cwd, env, maxBuffer = 64 * 1024 * 1024 } = {}) {
  return spawnSync(cmd, args, { cwd, env, encoding: 'utf8', windowsHide: true, maxBuffer });
}

function assertPrepared(P) {
  const v = P.version || versionInfo({});
  const dataDir = v.dataDir.kind === 'root' ? path.join(P.repo, 'data') : path.join(P.repo, 'data', 'versions', v.dataDir.slug);
  const files = [P.tables, P.simdata, path.join(dataDir, 'stages.json')];
  for (const f of files) {
    if (!fs.existsSync(f)) throw new Error(`missing ${f} — run "node training/tools/fork-training.mjs prepare --version ${v.id}" first`);
  }
}

/** Run one sh_env greedy evaluation of a .genrs candidate into <root>/evals/<tag>/ with a log in <root>/logs/. */
export function runEval({ P, genrs, seed, games, jobs, net, tag, root = PLACEMENT_GATE_ROOT, quiet = false }) {
  assertPrepared(P);
  const evalRoot = path.resolve(root);
  const out = path.join(evalRoot, 'evals', safeTag(tag));
  fs.rmSync(out, { recursive: true, force: true });
  fs.mkdirSync(out, { recursive: true });
  const netFile = resolveGateNet({ net }, P);
  const env = alphaarkForkEnv(P, { net: netFile, genrs: path.resolve(genrs), evalMode: true });
  const exe = env.SH_BIN;
  if (!fs.existsSync(exe)) throw new Error(`sh_env not found: ${exe}`);
  const L = trainingLayout(P.alphaarkRoot);
  const args = [out, 'policy', String(games), String(seed), env.NET, '1', String(jobs)];
  if (!quiet) console.log(`[gate] sh_env ${tag}: ${path.basename(genrs)} seed ${seed} (${games}g, jobs ${jobs})`);
  const r = spawnCapture(exe, args, { cwd: path.join(L.econ, 'full'), env });
  const logDir = path.join(evalRoot, 'logs');
  fs.mkdirSync(logDir, { recursive: true });
  const logPath = path.join(logDir, `${safeTag(tag)}.log`);
  const logText = `$ ${exe} ${args.join(' ')}\n# genrs=${path.resolve(genrs)}\n# exit=${r.status}\n--- stdout ---\n${r.stdout || ''}\n--- stderr ---\n${r.stderr || ''}\n`;
  fs.writeFileSync(logPath, logText);
  if (r.error) throw r.error;
  if (r.status !== 0) throw new Error(`sh_env exited ${r.status} (see ${logPath}): ${String(r.stderr || r.stdout || '').slice(-500)}`);
  const summary = parseShEnvSummary(r.stdout);
  const gamesPath = path.join(out, 'games.json');
  const gamesDoc = JSON.parse(fs.readFileSync(gamesPath, 'utf8'));
  if (!quiet) {
    const gen = summary.gen || {};
    console.log(`[gate] sh_env ${tag}: errors ${summary.errors} fallback ${gen.fallback} genErrors ${gen.errors} picks ${gen.picks} games ${summary.games}`);
  }
  return { seed: Number(seed), out, summary, games: gamesDoc, logPath, stdout: r.stdout, stderr: r.stderr };
}

/** Smoke-verify a .genrs bundle: SHGENRS4 header, matching version tag, and one sh_env game with picks>0, errors 0, fallback 0. */
export function verifyCandidate(opts = {}) {
  const P = opts.P || resolveStaging(opts);
  const v = P.version || versionInfo(opts);
  const candidate = path.resolve(opts.candidate);
  if (!fs.existsSync(candidate)) throw new Error(`candidate genrs not found: ${candidate}`);
  const info = readGenrsInfo(candidate);
  const requireMagic = opts.requireMagic || 'SHGENRS4';
  const magicOk = requireMagic ? info.magic === requireMagic : GENRS_MAGIC.test(info.magic);
  const tagOk = info.version === v.econVersion;
  const root = path.resolve(opts['gate-root'] || PLACEMENT_GATE_ROOT);
  const run = runEval({
    P, genrs: candidate, seed: Number(opts.seed ?? 9700000), games: Number(opts.games ?? 1), jobs: Number(opts.jobs ?? 1),
    net: opts.net, tag: opts.tag || `verify-${safeTag(path.basename(candidate, '.genrs'))}`, root, quiet: !!opts.quiet,
  });
  const gen = run.summary.gen || {};
  const errorsOk = Number(run.summary.errors || 0) === 0 && Number(gen.errors || 0) === 0;
  const fallbackOk = Number(gen.fallback ?? 0) === 0;
  const picksOk = Number(gen.picks ?? 0) > 0;
  const accepted = magicOk && tagOk && errorsOk && fallbackOk && picksOk;
  const result = {
    accepted, candidate, info: { magic: info.magic, version: info.version, nb: info.nb, tables: info.tables, ckpt: info.ckpt, bytes: info.bytes, tensorCount: info.tensorCount, chessCount: info.chessCount },
    checks: { magic: magicOk, requireMagic, tag: tagOk, expectedVersion: v.econVersion, errors: errorsOk, fallback: fallbackOk, picks: picksOk },
    verify: { logPath: run.logPath, out: run.out, summary: run.summary },
  };
  if (!opts.quiet) {
    console.log(`[gate] verify ${candidate}: ${accepted ? 'OK' : 'FAIL'} (${info.magic}, version ${info.version}, NB ${info.nb}; picks ${gen.picks}, fallback ${gen.fallback}, errors ${run.summary.errors}/${gen.errors})`);
  }
  return result;
}

/** export-clean: export --init under the version's staged fork env and verify the result. */
export function exportClean(opts = {}) {
  // --out is the exported .genrs target here; staging root is --stage-out / ALPHAARK_FORK_OUT / default
  const P = resolveStaging({ ...opts, out: opts['stage-out'] || opts['staging-out'] });
  const v = P.version;
  const L = trainingLayout(P.alphaarkRoot);
  const init = resolvePlacementInit(opts, L);
  const out = path.resolve(opts.out || path.join(PLACEMENT_GATE_ROOT, `placement-${v.short}-clean.genrs`));
  fs.mkdirSync(path.dirname(out), { recursive: true });
  const python = opts.python || process.env.ALPHAARK_PYTHON || 'python';
  const env = alphaarkForkEnv(P, { net: opts.net ? path.resolve(opts.net) : undefined, genrs: out });
  const script = path.join(L.gen, 'gen', 'export_gen_rs.py');
  console.log(`[gate] export-clean ${v.id}: init ${init} -> ${out} (ECON_VERSION ${env.ECON_VERSION}, tables ${env.ECON_TABLES_DIR || '(default)'})`);
  const r = spawnCapture(python, ['-X', 'utf8', script, 'export', init, out], { cwd: L.root, env });
  if (r.stdout) process.stdout.write(r.stdout);
  if (r.stderr) process.stderr.write(r.stderr);
  if (r.error) throw r.error;
  if (r.status !== 0) throw new Error(`export_gen_rs.py exited ${r.status}`);
  const info = readGenrsInfo(out);
  if (opts.verify === false) return { out, init, info: { magic: info.magic, version: info.version, nb: info.nb, tables: info.tables, ckpt: info.ckpt, bytes: info.bytes, chessCount: info.chessCount } };
  const verify = verifyCandidate({ ...opts, P, candidate: out, tag: opts['verify-tag'] || `verify-${v.short}-clean` });
  const result = {
    out, init,
    info: { magic: info.magic, version: info.version, nb: info.nb, tables: info.tables, ckpt: info.ckpt, bytes: info.bytes, chessCount: info.chessCount, stageCount: info.stageCount },
    verify,
  };
  if (!verify.accepted) throw new Error(`clean export failed verification: ${JSON.stringify(verify.checks)}`);
  return result;
}

/** compare: evaluate baseline vs candidate over seeds, gate, write report, optionally install on pass with backup. */
export function compare(opts = {}) {
  const P = resolveStaging(opts);
  const v = P.version;
  const candidatePath = path.resolve(String(opts.candidate));
  if (!fs.existsSync(candidatePath)) throw new Error(`candidate genrs not found: ${candidatePath}`);
  const baselinePath = path.resolve(String(opts.baseline || placementGenrsPath(P, v, {}) || P.genrs));
  if (!fs.existsSync(baselinePath)) throw new Error(`baseline genrs not found: ${baselinePath}`);
  const seeds = (opts.seeds !== undefined && opts.seeds !== true)
    ? String(opts.seeds).split(',').map((x) => Number(x.trim())).filter((x) => Number.isFinite(x))
    : [...PLACEMENT_GATE_SEEDS];
  if (!seeds.length) throw new Error('no seeds given');
  const games = Number(opts.games ?? GATE_DEFAULTS.games);
  const jobs = Number(opts.jobs ?? GATE_DEFAULTS.jobs);
  const root = path.resolve(opts['gate-root'] || PLACEMENT_GATE_ROOT);
  const netFile = resolveGateNet(opts, P);
  const label = safeTag(opts.label || opts.tag || `${path.basename(candidatePath, '.genrs')}-vs-${path.basename(baselinePath, '.genrs')}-${timestamp()}`);
  const evalTag = path.join(label);
  const baselineInfo = readGenrsInfo(baselinePath);
  const candidateInfo = readGenrsInfo(candidatePath);
  console.log(`[gate] compare ${label}: candidate ${candidatePath} [${candidateInfo.magic} NB ${candidateInfo.nb}] vs baseline ${baselinePath} [${baselineInfo.magic} NB ${baselineInfo.nb}]`);
  const baseRuns = [];
  const candRuns = [];
  for (const seed of seeds) {
    baseRuns.push(runEval({ P, genrs: baselinePath, seed, games, jobs, net: opts.net, tag: path.join(evalTag, `baseline-${seed}`), root }));
    candRuns.push(runEval({ P, genrs: candidatePath, seed, games, jobs, net: opts.net, tag: path.join(evalTag, `candidate-${seed}`), root }));
  }
  const baseline = summarizeEvalRuns(baseRuns);
  const candidate = summarizeEvalRuns(candRuns);
  const gate = evaluateGate(baseline, candidate, { eps: opts.eps, deadTolerance: opts['dead-tolerance'] });
  const stamp = timestamp();
  const report = {
    schema: 1,
    generatedAt: new Date().toISOString(),
    label, version: v.id, econVersion: v.econVersion,
    seeds, games, jobs, net: netFile,
    baselineInfo: { file: baselinePath, magic: baselineInfo.magic, version: baselineInfo.version, nb: baselineInfo.nb, tables: baselineInfo.tables, ckpt: baselineInfo.ckpt, chessCount: baselineInfo.chessCount, bytes: baselineInfo.bytes },
    candidateInfo: { file: candidatePath, magic: candidateInfo.magic, version: candidateInfo.version, nb: candidateInfo.nb, tables: candidateInfo.tables, ckpt: candidateInfo.ckpt, chessCount: candidateInfo.chessCount, bytes: candidateInfo.bytes },
    baseline, candidate, gate,
    install: { requested: !!opts['install-if-better'], installed: false, target: null, backup: null },
    logs: [...baseRuns, ...candRuns].map((r) => ({ seed: r.seed, logPath: r.logPath, out: r.out })),
  };
  if (opts['install-if-better'] && gate.pass) {
    const target = path.resolve(String(opts.target || P.genrs || placementGenrsPath(P, v, {})));
    let backup = null;
    if (fs.existsSync(target)) {
      backup = `${target}.bak-${stamp}`;
      fs.copyFileSync(target, backup);
    }
    fs.mkdirSync(path.dirname(target), { recursive: true });
    const tmp = `${target}.tmp-${process.pid}`;
    fs.copyFileSync(candidatePath, tmp);
    fs.renameSync(tmp, target);
    report.install = { requested: true, installed: true, target, backup };
  } else if (opts['install-if-better']) {
    report.install.target = path.resolve(String(opts.target || P.genrs || placementGenrsPath(P, v, {})));
    report.install.reason = `gate failed: ${Object.entries(gate.checks).filter(([, c]) => !c.ok).map(([k]) => k).join(', ')}`;
  }
  const reportDir = path.join(root, 'reports');
  fs.mkdirSync(reportDir, { recursive: true });
  const reportPath = path.join(reportDir, `${label}.json`);
  report.reportPath = reportPath;
  fs.writeFileSync(reportPath, JSON.stringify(report, null, 2));
  fs.writeFileSync(path.join(root, 'latest.json'), JSON.stringify({
    label, reportPath, generatedAt: report.generatedAt, pass: gate.pass, install: report.install,
    baseline: { file: baselinePath }, candidate: { file: candidatePath },
  }, null, 2));
  return report;
}

export async function main(argv = process.argv.slice(2)) {
  const { positional, opts } = parseArgs(argv);
  const cmd = positional[0];
  try {
    if (cmd === 'export-clean') {
      const res = exportClean(opts);
      console.log(JSON.stringify({ command: 'export-clean', out: res.out, init: res.init, info: res.info, accepted: res.verify.accepted, checks: res.verify.checks, picks: res.verify.verify.summary.gen?.picks, fallback: res.verify.verify.summary.gen?.fallback, errors: res.verify.verify.summary.errors, log: res.verify.verify.logPath }, null, 2));
      return res.verify.accepted ? undefined : 1;
    }
    if (cmd === 'verify') {
      const res = verifyCandidate(opts);
      console.log(JSON.stringify({ command: 'verify', accepted: res.accepted, candidate: res.candidate, info: res.info, checks: res.checks, picks: res.verify.summary.gen?.picks, fallback: res.verify.summary.gen?.fallback, errors: res.verify.summary.errors, log: res.verify.logPath }, null, 2));
      return res.accepted ? undefined : 1;
    }
    if (cmd === 'compare') {
      const report = compare(opts);
      console.log(formatCompareTable(report));
      if (opts.json) console.log(JSON.stringify(report, null, 2));
      return report.gate.pass ? undefined : 1;
    }
    console.log('usage: node training/tools/placement-gate.mjs <export-clean|verify|compare> [--version act2autochess] [--alphaark DIR] [--out DIR] [--init FILE] [--candidate FILE] [--baseline FILE] [--seeds 9700000,9200000] [--games 100] [--jobs 10] [--label NAME] [--install-if-better] [--json]');
    if (cmd) throw new Error(`unknown command: ${cmd}`);
    return undefined;
  } catch (err) {
    console.error(`[gate] ${err?.message || err}`);
    return 1;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().then((code) => { if (code !== undefined) process.exitCode = code; });
}

// training/parity/diag-net-gap.mjs — read-only diagnostic for the act2 "JS staging teacher vs Rust sh_env" policy gap.
//
// Default (no flags): static audit only — no games, no writes. It checks the staging snapshot freshness (key source
// files + mode/draft aliases), the tokenizer stage aliases, the data-driven equipHand rule, the teacher's default
// layout (placement generator via sh_gen), the fork difficulty layer (data/tuning.json `boost`) against the Rust
// engine, and the eval environment's Rust-only rule switches (SH_REAL_FIXES / SH_OFFER_LOCK).
//
// `--run [seed]`: one temp-output game per side (JS teacher net self-play with its default genrs layout; Rust sh_env
// policy with genrs, the same with SH_REAL_FIXES cleared, and the built-in layout) and the first token / candidate
// order / action divergence between JS and Rust (genrs). Every output goes under os.tmpdir(); training/.runs, the
// staging repo and the engine are never modified.
//
// Usage: node training/parity/diag-net-gap.mjs [--run] [--seed S] [--net PREFIX]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { PROFILES, versionInfo } from '../tools/profiles.mjs';
import {
  STAGING_KEY_FILES, alphaarkForkEnv, stagingDataIssues, stagingKeyFileDrift, trainingLayout,
} from '../tools/fork-training.mjs';
import { forkPaths } from '../tools/eval-suite.mjs';
import { act2TeacherPaths, resolveTeacherLayout } from '../tools/act2-teacher.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const STAGED_REPO = path.join(REPO, 'training', '.runs', 'fork-act2', 'repo');
const DEFAULT_NET = path.join(REPO, 'training', '.runs', 'fork-act2', 'runs', 'ppo-fork-act2o', 'cur');
const ENGINE_SRC = path.join(REPO, 'training', 'engine', 'src');

function parseArgs(argv) {
  const opts = { run: false, seed: 9700000, net: DEFAULT_NET, games: 1 };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--run') opts.run = true;
    else if (a === '--seed') opts.seed = Number(argv[++i]);
    else if (a === '--games') opts.games = Math.max(1, Math.min(5, Number(argv[++i]) || 1));
    else if (a === '--net') opts.net = path.resolve(argv[++i]);
    else if (a === '--help' || a === '-h') { console.log('usage: node training/parity/diag-net-gap.mjs [--run] [--seed S] [--games 1..5] [--net PREFIX]'); process.exit(0); }
    else throw new Error(`unknown option ${a}`);
  }
  return opts;
}

function readJson(file) { return JSON.parse(fs.readFileSync(file, 'utf8')); }
function fileText(file) { return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : ''; }
function rustSourceText() {
  const out = [];
  const walk = (dir) => {
    if (!fs.existsSync(dir)) return;
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name.endsWith('.rs')) out.push(fs.readFileSync(p, 'utf8'));
    }
  };
  walk(ENGINE_SRC);
  return out.join('\n');
}

/** Static findings (pure reads). */
export function staticAudit() {
  const out = { staleness: [], gaps: [], checks: {} };
  const drift = stagingKeyFileDrift(STAGED_REPO, REPO);
  const drifted = new Set(drift.map((d) => d.file));
  out.staleness = STAGING_KEY_FILES.map((file) => ({ file, same: !drifted.has(file) }));
  out.checks.stagingFresh = drift.length === 0;
  if (drift.length) {
    out.gaps.push({ id: 'stale-staging', severity: 'high', detail: `staging repo differs from live at: ${drift.map((d) => d.file).join(', ')}; run fork-training.mjs prepare --version act2autochess` });
  }
  const dataIssues = stagingDataIssues(STAGED_REPO, 'act2autochess');
  out.checks.dataIssues = dataIssues;
  if (dataIssues.length) {
    out.gaps.push({ id: 'staging-data-aliases', severity: 'high', detail: dataIssues.join('; ') });
  }
  const stagedAttn = fileText(path.join(STAGED_REPO, 'server/ai/alphaark/econ/full/attn/attn.mjs'));
  out.checks.stageAliases = { staged: /STAGE_ALIASES/.test(stagedAttn), rust: /STAGE_ALIASES/.test(rustSourceText()) };
  if (!out.checks.stageAliases.staged) {
    out.gaps.push({ id: 'stale-stage-tokenizer', severity: 'high', detail: 'staged attn.mjs has no STAGE_ALIASES: act2 stage tokens (global int col 6) would be 0' });
  }
  const stagedCfg = readJson(path.join(STAGED_REPO, 'data', 'config.json'));
  const rust = rustSourceText();
  const equipHandSize = stagedCfg?.economy?.equipHandSize;
  const rustEquipHand = /fn\s+equip_hand\b/.test(rust) && !/fn\s+equip_hand\s*\([^)]*\)\s*->\s*bool\s*\{\s*true\s*\}/.test(rust);
  out.checks.equipHand = { act2EquipHandSize: equipHandSize ?? 0, jsEquipHand: (equipHandSize ?? 0) > 0, rustDataDriven: rustEquipHand };
  if ((equipHandSize ?? 0) === 0 && !rustEquipHand) {
    out.gaps.push({ id: 'equip-hand-mismatch', severity: 'high', detail: 'act2 equipHandSize is 0 (items share the hand) but the Rust engine does not derive equip_hand from data' });
  }
  const choices = readJson(path.join(STAGED_REPO, 'data', 'choices.json'));
  const spRounds = stagedCfg.modes?.mode_single_20?.spRounds || [];
  const schedOk = !spRounds.length || !!choices.schedule?.mode_single_20;
  out.checks.spDraftSchedule = { mode: 'mode_single_20', spRounds, hasSchedule: !!choices.schedule?.mode_single_20 };
  if (!schedOk) {
    out.gaps.push({ id: 'sp-draft-schedule-mismatch', severity: 'medium', detail: 'mode_single_20 has spRounds but choices.schedule lacks mode_single_20: JS falls back to a supply draft while Rust generate_draft skips it' });
  }
  let layout = null;
  try {
    layout = resolveTeacherLayout({}, act2TeacherPaths(), 'net');
  } catch (e) { layout = { error: String(e.message || e) }; }
  out.checks.teacherNetLayout = layout.error ? { error: layout.error } : { kind: layout.kind, genrs: path.relative(REPO, layout.genrs).replace(/\\/g, '/'), shGen: path.basename(layout.shGen) };
  if (!layout.kind || layout.kind !== 'genrs') {
    out.gaps.push({ id: 'teacher-layout-not-genrs', severity: 'high', detail: `net teacher default layout is ${layout.error || layout.kind}, not genrs` });
  }
  // Our difficulty layer (data/tuning.json boost): enemies from fromRound get hp/atk factors, leaders a pool/stat factor.
  const tuning = readJson(path.join(STAGED_REPO, 'data', 'tuning.json'));
  const boost = tuning?.boost && tuning.boost.enabled !== false ? tuning.boost : null;
  const rustBoost = /tuning\.json|enemy_boost|boss_boost|fn\s+boost_of/.test(rust);
  out.checks.tuningBoost = { active: !!boost, fromRound: boost?.fromRound ?? null, enemy: boost?.enemy ?? null, boss: boost?.boss ?? null, rustImplements: rustBoost };
  if (boost && !rustBoost) {
    out.gaps.push({
      id: 'missing-tuning-boost',
      severity: 'high',
      detail: `staging data/tuning.json boost is active (from round ${boost.fromRound}: enemy hp/atk x${boost.enemy?.hp}/x${boost.enemy?.atk}, leader pool/stat x${boost.boss?.hp}) but the Rust engine never reads tuning.json/boost, so Rust plays weaker enemies and leaders than the JS fork from round ${boost.fromRound}`,
    });
  }
  const env = alphaarkForkEnv(forkPaths({ version: versionInfo({ version: 'act2autochess' }) }), { net: DEFAULT_NET, evalMode: true });
  out.checks.evalEnv = {
    ECON_MODE: env.ECON_MODE, ECON_BAND: env.ECON_BAND, ECON_DIY: env.ECON_DIY, ECON_VERSION: env.ECON_VERSION,
    SH_ITEM_ROW: env.SH_ITEM_ROW, SH_OFFER_LOCK: env.SH_OFFER_LOCK, SH_LIVE_LAYERS: env.SH_LIVE_LAYERS,
    SH_CORE_CHOICE: env.SH_CORE_CHOICE, SH_HC_BRANCH: env.SH_HC_BRANCH, SH_LITE: env.SH_LITE,
    SH_REAL_FIXES: env.SH_REAL_FIXES, ECON_GEN_RS: env.ECON_GEN_RS ? path.basename(env.ECON_GEN_RS) : '', ECON_NOHUNT: env.ECON_NOHUNT,
  };
  if (env.SH_REAL_FIXES && !/^(|0)$/.test(env.SH_REAL_FIXES)) {
    out.gaps.push({
      id: 'realfixes-diverge-from-js',
      severity: 'high',
      detail: `eval env sets SH_REAL_FIXES=${env.SH_REAL_FIXES}: Rust-only "real game" fixes (fixedstep/fpdamage/fpmove/...) depart from the JS fork sim; keep it empty for JS↔Rust parity`,
    });
  }
  // garrison attrByBond readers (stepsOf / requireActiveOf): only texts asking for an activated bond may gate on bondActive
  const garrisonsRs = fileText(path.join(ENGINE_SRC, 'sim', 'content', 'garrisons.rs'));
  const rustGarrisonActive = /fn\s+require_active_of\b/.test(garrisonsRs) && /need_active\s*=\s*require_active_of/.test(garrisonsRs);
  out.checks.garrisonReaders = { rustRequireActiveOf: rustGarrisonActive };
  if (!rustGarrisonActive) {
    out.gaps.push({
      id: 'garrison-attrbybond-requires-active',
      severity: 'high',
      detail: 'Rust garrisons::steps_of gates every attrByBond layer reader on bondActive; JS requireActiveOf only gates texts containing 已激活/激活且, so inactive/disabled bond layers do not count in Rust (e.g. garrison_09_a/garrison_11_a buffs missing on Victoria layers 27 -> 9 steps in the act2 leader fight)',
    });
  }
  const candsJs = fileText(path.join(STAGED_REPO, 'server/ai/alphaark/econ/full/cands.mjs'));
  if (env.SH_OFFER_LOCK === '1' && !/OFFER_LOCK|offerLock|shopOpen/.test(candsJs)) {
    out.gaps.push({ id: 'offer-lock-not-in-js-cands', severity: 'low', detail: 'Rust cands.rs gates the shop bar while an offer is pending under SH_OFFER_LOCK=1; JS cands.mjs has no such gate (only ~6/46174 econ-with-offer steps in the 300-game teacher run)' });
  }
  out.checks.liveEquipHandSize = readJson(path.join(REPO, 'data', 'config.json'))?.economy?.equipHandSize;
  out.checks.profile = PROFILES.act2autochess?.id;
  return out;
}

function f16(bytes) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const out = new Float32Array(bytes.byteLength / 2);
  for (let i = 0; i < out.length; i++) out[i] = dv.getFloat16(i * 2, true);
  return out;
}

function loadSteps(dir) {
  const rd = (n) => new Uint8Array(fs.readFileSync(path.join(dir, n)));
  const tn = rd('tn.u8'), kc = new Int32Array(rd('kc.i32').buffer);
  let T = 0, K = 0; for (const x of tn) T += x; for (const x of kc) K += x;
  return {
    N: tn.length, tn, kc, ti: new Int16Array(rd('ti.i16').buffer, 0, T * 12), tf: f16(rd('tf.f16')),
    cp: new Int16Array(rd('cp.i16').buffer), ct: rd('ct.u8'), cA: new Uint16Array(rd('cA.u16').buffer),
    cB: new Uint16Array(rd('cB.u16').buffer), cI: new Uint16Array(rd('cI.u16').buffer), cY: rd('cY.u8'),
    a: new Int16Array(rd('a.i16').buffer), round: new Int16Array(rd('round.i16').buffer), lg: new Float32Array(rd('lg.f32').buffer),
  };
}

/** First step where JS and Rust token/candidate-order/action streams differ. */
export function compareStreams(js, sh) {
  let tA = 0, kA = 0, tB = 0, kB = 0, firstToken = null, firstCandOrder = null, firstAction = null, maxLg = 0, sameSteps = 0;
  for (let s = 0; s < Math.min(js.N, sh.N); s++) {
    const nA = js.tn[s], nB = sh.tn[s], ka = js.kc[s], kb = sh.kc[s];
    let d = null;
    if (nA !== nB) d = { kind: 'ntok', js: nA, rust: nB };
    if (!d) {
      for (let i = 0; i < nA * 12; i++) if (js.ti[tA * 12 + i] !== sh.ti[tB * 12 + i]) {
        d = { kind: 'ti', token: Math.floor(i / 12), col: i % 12, js: js.ti[tA * 12 + i], rust: sh.ti[tB * 12 + i] }; break;
      }
    }
    if (!d) {
      for (let i = 0; i < nA * 32; i++) if (Math.abs(js.tf[tA * 32 + i] - sh.tf[tB * 32 + i]) > 1e-3) {
        d = { kind: 'tf', token: Math.floor(i / 32), col: i % 32, js: +js.tf[tA * 32 + i].toFixed(3), rust: +sh.tf[tB * 32 + i].toFixed(3) }; break;
      }
    }
    if (d && !firstToken) {
      firstToken = { step: s, round: js.round[s], ...d };
      if (d.token === 0) {
        const g = (x, t) => ({ round: x.ti[t * 12 + 3], phase: x.ti[t * 12 + 4], funds: +x.tf[t * 32 + 1].toFixed(3), lp: +x.tf[t * 32 + 2].toFixed(3), score: +x.tf[t * 32 + 18].toFixed(3) });
        firstToken.global = { js: g(js, tA), rust: g(sh, tB) };
      }
    }
    if (!d && ka !== kb && !firstToken) firstToken = { step: s, round: js.round[s], kind: 'kc', js: ka, rust: kb };
    if (!d && !firstCandOrder) {
      for (let j = 0; j < Math.min(ka, kb); j++) {
        const x = kA + j, y = kB + j;
        if (js.ct[x] !== sh.ct[y] || js.cA[x] !== sh.cA[y] || js.cB[x] !== sh.cB[y] || js.cI[x] !== sh.cI[y] || js.cY[x] !== sh.cY[y] || js.cp[x * 2] !== sh.cp[y * 2] || js.cp[x * 2 + 1] !== sh.cp[y * 2 + 1]) {
          firstCandOrder = { step: s, round: js.round[s], candidate: j };
          break;
        }
      }
    }
    if (!firstToken && !firstCandOrder) sameSteps++;
    if (js.a[s] !== sh.a[s] && !firstAction) {
      const act = (x, k, off) => [x.ct[k], x.cA[k], x.cB[k], x.cI[k], x.cY[k], x.cp[k * 2], x.cp[k * 2 + 1]].join(',');
      const ja = act(js, kA + js.a[s]), ra = act(sh, kB + sh.a[s]);
      firstAction = { step: s, round: js.round[s], js: js.a[s], rust: sh.a[s], kc: [ka, kb], sameActionDifferentIndex: ja === ra };
    }
    for (let j = 0; j < Math.min(ka, kb); j++) { const dd = Math.abs(js.lg[kA + j] - sh.lg[kB + j]); if (dd > maxLg) maxLg = dd; }
    tA += nA; kA += ka; tB += nB; kB += kb;
  }
  return { comparedSteps: Math.min(js.N, sh.N), identicalStreamSteps: sameSteps, firstToken, firstCandOrder, firstAction, maxLogitDiff: +maxLg.toFixed(4) };
}

/** One game's slice of the concatenated teacher arrays (games.json row start/kstart/n/k). */
export function sliceSteps(steps, row) {
  const tn = steps.tn.subarray(row.start, row.start + row.n);
  const kc = steps.kc.subarray(row.start, row.start + row.n);
  let T = 0; for (let i = 0; i < row.start; i++) T += steps.tn[i];
  const nTok = tn.reduce((a, b) => a + b, 0);
  const k0 = row.kstart, kEnd = k0 + row.k;
  return {
    N: row.n, tn, kc, ti: steps.ti.subarray(T * 12, (T + nTok) * 12), tf: steps.tf.subarray(T * 32, (T + nTok) * 32),
    cp: steps.cp.subarray(k0 * 2, kEnd * 2), ct: steps.ct.subarray(k0, kEnd), cA: steps.cA.subarray(k0, kEnd),
    cB: steps.cB.subarray(k0, kEnd), cI: steps.cI.subarray(k0, kEnd), cY: steps.cY.subarray(k0, kEnd),
    a: steps.a.subarray(row.start, row.start + row.n), round: steps.round.subarray(row.start, row.start + row.n),
    lg: steps.lg.subarray(k0, kEnd),
  };
}

const OUTCOME_KEYS = ['win', 'hid', 'hcl', 'fa', 'hc', 'hidSum', 'dead', 'round', 'faSec', 'faRem', 'hcSec', 'hcRem'];

/** Compare the common real-record fields (fa/hc/hidSum/win/hid/hcl/dead/round/faSec/faRem/hcSec/hcRem). */
export function compareOutcome(jsReal, rustReal) {
  const diffs = [];
  for (const k of OUTCOME_KEYS) {
    const a = jsReal ? jsReal[k] : undefined, b = rustReal ? rustReal[k] : undefined;
    const same = typeof a === 'number' && typeof b === 'number' ? Math.abs(a - b) <= 1e-4 : a === b;
    if (!same) diffs.push({ key: k, js: a, rust: b });
  }
  return { match: diffs.length === 0, diffs };
}

function runRust({ seed, net, tag, genrs, realfix = true }) {
  const dir = path.join(os.tmpdir(), `sp-diag-net-gap-sh-${tag}-${seed}-${process.pid}`);
  fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
  const P = forkPaths({ version: versionInfo({ version: 'act2autochess' }) });
  const env = alphaarkForkEnv(P, { net, evalMode: true });
  env.SH_TOK = '1';
  if (!genrs) { env.GENRS = ''; env.ECON_GEN_RS = ''; }
  if (!realfix) env.SH_REAL_FIXES = '';
  const res = spawnSync(env.SH_BIN, [dir, 'policy', '1', String(seed), net, '1', '1'], {
    cwd: path.join(trainingLayout().econ, 'full'), env, encoding: 'utf8', windowsHide: true, maxBuffer: 64 * 1024 * 1024,
  });
  if (res.status !== 0) throw new Error(`sh_env ${tag} failed: ${(res.stderr || '').slice(-800)}`);
  const raw = readJson(path.join(dir, 'games.json'));
  const g = (Array.isArray(raw) ? raw : raw.games || [])[0] || {};
  return { dir, real: g.real, rounds: g.rounds };
}

async function run(opts) {
  const out = path.join(os.tmpdir(), `sp-diag-net-gap-${opts.seed}-${process.pid}`);
  const jsDir = path.join(out, 'js');
  fs.rmSync(out, { recursive: true, force: true }); fs.mkdirSync(out, { recursive: true });
  const t = spawnSync(process.execPath, [path.join(REPO, 'training/tools/act2-teacher.mjs'), '--teacher', 'net', '--net', opts.net,
    '--games', String(opts.games), '--jobs', String(Math.min(opts.games, 4)), '--seed', String(opts.seed), '--out', jsDir, '--net-eval', '1', '--quiet'],
  { cwd: REPO, encoding: 'utf8', windowsHide: true });
  if (t.status !== 0) throw new Error(`act2-teacher failed: ${(t.stderr || '').slice(-800)}`);
  const jsDoc = readJson(path.join(jsDir, 'games.json'));
  const jsAll = loadSteps(jsDir);
  const brief = (r) => ({
    rounds: r.rounds, dead: r.real?.dead, win: r.real?.win, hid: r.real?.hid, hcl: r.real?.hcl,
    fa: r.real?.fa, hc: r.real?.hc, hidSum: r.real?.hidSum, faLp: r.real?.faLp, faSec: r.real?.faSec,
  });
  const perSeed = [];
  for (let i = 0; i < opts.games; i++) {
    const seed = opts.seed + i, row = jsDoc.games[i];
    const rustGen = runRust({ seed, net: opts.net, tag: 'gen', genrs: true });
    const jsSlice = sliceSteps(jsAll, row);
    const stream = compareStreams(jsSlice, loadSteps(rustGen.dir));
    const outcome = compareOutcome(row.real, rustGen.real);
    const entry = {
      seed, steps: jsSlice.N,
      stream: { identicalStreamSteps: stream.identicalStreamSteps, comparedSteps: stream.comparedSteps, firstToken: stream.firstToken, firstCandOrder: stream.firstCandOrder, firstAction: stream.firstAction },
      outcome: { match: outcome.match, diffs: outcome.diffs, js: brief(row), rust: brief(rustGen) },
    };
    if (i === 0) {
      const rustNoFix = runRust({ seed, net: opts.net, tag: 'gen-norealfix', genrs: true, realfix: false });
      const rustBase = runRust({ seed, net: opts.net, tag: 'base', genrs: false });
      entry.rustWithGenrsNoRealFixes = brief(rustNoFix);
      entry.rustBuiltInLayout = brief(rustBase);
      entry.jsVsRustGenrsNoRealFixes = compareStreams(jsSlice, loadSteps(rustNoFix.dir));
    }
    perSeed.push(entry);
  }
  console.log(JSON.stringify({ seed0: opts.seed, games: opts.games, jsDir, perSeed }, null, 2));
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const opts = parseArgs(process.argv.slice(2));
  const audit = staticAudit();
  console.log(JSON.stringify(audit, null, 2));
  if (opts.run) await run(opts);
}

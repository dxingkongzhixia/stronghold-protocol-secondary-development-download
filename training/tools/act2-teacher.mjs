// training/tools/act2-teacher.mjs — teacher (legacy rule bot) trajectory collector for the act2 (盟约) AlphaArk
// attention economy policy. It plays act2 matches on the fork-training staging snapshot (same layout as
// `training/tools/fork-training.mjs --version act2autochess`: <training>/.runs/fork-act2/{repo,generated,runs} + genrs),
// records every legacy prep decision that maps to a candidate of server/ai/alphaark/econ/full/cands.mjs, tokenizes the
// state with the vendored attention tokenizer (attn.mjs makeTokenizer + shared/alphaarkStandardView.js) and writes
// compact binary arrays under <out>/ (default <training>/.runs/fork-act2/teacher). act2_bc.py warm-starts
// econ-v0.3.1.pt on those arrays. The old tools/alphaark/act2-teacher.mjs path is a compatibility shim.
//
// Files written (all little-endian; same shapes / names as an sh_env SH_TOK run where they overlap):
//   tok.json     { TI:12, TF:32, T, N, K, DYN:92, ext:0, ban:0, diy:0, pool:0, net, env }
//   games.json   { N, K, DYN, mode, band, net, games:[{seed,start,kstart,n,k,rounds,stageId,bossId,core,real,unmatched,...}] }
// Stage features (SH_MAP_FEAT): act2 maps are act1autochess_m01..m04 + act2autochess_m01..m04, which are not in attn.mjs
// STAGES; attn.mjs STAGE_ALIASES maps them onto existing act3 slots 1..8 (same table as tokens.rs STAGE_ALIASES), so
// the global token's stage column (int 6) is non-zero for every active act2 stage without resizing the model.
//   tn.u8        tokens per step (N)
//   ti.i16       token int columns (T × 12)
//   tf.f16       token float columns (T × 32)
//   cp.i16       candidate pointers into the step's tokens (K × 2, −1 none)
//   kc.i32       candidates per step (N)
//   ct.u8        candidate type (K)             cA/cB/cI.u16  chess/item vocab ids (K)
//   cY.u8        bounty bucket (K)              cd.f16       candidate dyn features (K × DYN)
//   a.i16        the teacher's candidate index (N; hard BC label; 0 for single-candidate steps)
//   round.i16    match round (N)                phase.u8     0 econ, 1 offer, 2 card (N)
//   lg.f32       JS attention-net logits for sampled steps (K; 0 when eval == 0)
//   value.f32    JS attention-net value for sampled steps (N; 0 when eval == 0)
//   eval.u8      1 when the step's JS logits/value were computed (stride-sampled multi-candidate steps; parity check)
//
// Teacher modes:
//   --teacher rule (default): records the legacy rule bot's PlayerState calls. Each step's tokens are taken from the
//       pre-action state, and the recorded phase always matches the candidate space the action was matched in: an
//       econ action (buy/refresh/sell/equip/field/bench/level/freeze/link/end) the legacy bot makes while a reward
//       offer is pending is labelled `econ` (offer candidates only hold offer/skipOffer, so recording it as `offer`
//       would pair an econ action with an offer-only candidate list); pickReward is tried as offer, or econ then
//       offer when the model phase is econ (a blocked offer waiting for room). Moves outside the model candidate
//       space (board<->hand swaps, field-after-bench / bench-after-field inside one prep, no hand room) are counted
//       under `nonModel`, not `unmatched`.
//   --teacher net: plays the candidate policy itself with the JS attention forward (A.forward), choosing argmax
//       (--temp 0, default) or a temperature sample (--temp T > 0) over the same candidate space, and records every
//       chosen action (including offer/skipOffer/card/end) as the BC label. Enables self-play / late-game data from
//       stronger nets (e.g. training/.runs/fork-act2/runs/ppo-fork-act2o/cur). With --net-eval > 0 the step's own
//       logits/value/eval are stored on multi-candidate steps (Python parity check).
//   Placement layout (--layout genrs|legacy, --genrs <bundle>):
//       --teacher net defaults to genrs: after the same legacy layoutOnly pass the Rust env runs, the placement
//       generator (staging genrs/placement-act2.genrs, or --genrs) lays out the field via the existing sh_gen binary
//       (GenRs::respond mode b greedy, the generator generator eval/ECON_GEN_RS and the serve_gen sidecar port use).
//       --layout legacy forces the old planLayoutSteps-only pass; genrs never silently falls back to legacy (a
//       generator failure keeps the built-in layout, as eval's genPick does). The rule teacher uses legacy (a
//       --layout genrs request with --teacher rule is rejected).
//
// games.json rows also carry a real_reward.py-shaped `real` record (win/hid/hcl/fa/hc/dead/round/hidSum/faSec/faRem/
// hcSec/hcRem; fa/hc are the leader-pool share depleted when the fight ended, null times when unavailable) for
// act2_bc.py's value-target training.
//
// Usage:
//   node training/tools/act2-teacher.mjs [--out DIR] [--games N] [--seed S0] [--jobs J] [--net-eval N]
//        [--alphaark DIR] [--out-root DIR] [--net PREFIX] [--refresh-tables] [--quiet]
//        [--teacher rule|net] [--temp T] [--greedy] [--layout genrs|legacy] [--genrs BUNDLE]
//        [--hc-branch SPEC|off] [--no-hc-branch]
// Hidden Core branching defaults to the evalMode curriculum (SH_HC_BRANCH=boss_8..., SH_CORE_CHOICE=model):
// the game's own hidden core (weighted w0) plus the other listed cores replayed from the same Hidden Core round start
// (games.json `br` / `br.x`, extra steps appended after the primary steps, as Rust env.rs SH_HC_BRANCH). --hc-branch off
// or --no-hc-branch collects the single game path.
// The staging repo must already exist (`node training/tools/fork-training.mjs prepare --version act2autochess`);
// the teacher refuses a stale snapshot (key source files / act2 mode aliases checked against the live checkout).
// The tracked act2 econ tables (training/tables/versions/act2autochess) are copied into the staging repo's
// server/ai/alphaark/econ/versions/act2autochess before the match modules load, so ECON_VERSION=act2autochess resolves
// them without touching the live checkout. Deterministic per seed: the collector consumes no match RNG itself (the
// net teacher's temperature sampling uses its own per-seed RNG).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Worker, isMainThread, parentPort, workerData, threadId } from 'node:worker_threads';
import { PROFILES } from './profiles.mjs';
import {
  VENDORED_ALPHAARK_ROOT, assertStagingFresh, stagingDataIssues, trainingLayout, versionTablesDir,
} from './fork-training.mjs';

export const TI = 12, TF = 32;
const ACT2_DYN = 92;
export const PHASE_CODES = Object.freeze({ econ: 0, offer: 1, card: 2 });
// Formal evalMode (alphaarkForkEnv(..., evalMode:true)) hidden-core curriculum: every hidden core from the
// Hidden Core round's start, weighted (act2 has boss_8/9/10). --hc-branch off forces a single path.
export const ACT2_EVAL_HC_BRANCH = PROFILES.act2autochess?.evalCurricula?.SH_HC_BRANCH || 'boss_8:0.3333333,boss_9:0.3333333,boss_10:0.3333334';
export const ACT2_TEACHER_ENV = Object.freeze({
  ECON_VERSION: 'act2autochess',
  ECON_MODE: 'mode_single_20',
  ECON_BAND: 'band_amiya',
  ECON_NAT_PLAN: '1',
  ECON_MORPHFEAT: '1',
  ECON_LINEUP14: '1',
  ECON_OFFER_WAIT: '1',
  ECON_OFFER_FEAT: '1',
  ECON_MERGE_FEAT: '1',
  ECON_NO_ITEM_SELL: '1',
  ECON_ITEM_DESTROY: '0',
  ECON_DIY: '0',
  ECON_POTENTIAL: '1',
  ECON_CULTIVATE: '6=3,*=0',
  ECON_PHI: '0',
  ECON_REAL: '1',
  ECON_REAL_RW: '1',
  ECON_COMP: '0',
  // act2 config.economy.equipHand is false: items use the normal hand, no separate equipment row (matches alphaarkForkEnv)
  SH_ITEM_ROW: '0',
  SH_MAP_FEAT: '1',
  SH_POOL_FEAT: '0',
  SH_NO_AUTOSELL: '1',
  SH_DIY: '',
  // match alphaarkForkEnv's act2 evalMode env for the hidden core / Rust rule switches (recorded in tok.json env)
  SH_HC_BRANCH: ACT2_EVAL_HC_BRANCH,
  SH_CORE_CHOICE: 'model',
  SH_COCOON_FIX: '',
  SH_DEV_FIXES: 'haruka,mirror,mephis,jieyun,ursus',
  SH_OFFER_LOCK: '',
  SH_LIVE_LAYERS: '',
  SH_REAL_FIXES: '',
  PYTHONUTF8: '1',
});

/** phase name → phase.u8 code */
export function phaseCode(phase) {
  if (!Object.hasOwn(PHASE_CODES, phase)) throw new Error(`unknown phase: ${phase}`);
  return PHASE_CODES[phase];
}

/** True when the first reward offer has open slots but none has room to land in the hand (ECON_OFFER_WAIT=1 keeps it). */
export function offerBlocked(ps) {
  const o = ps?.offers?.[0]; if (!o) return false;
  const open = (o.slots || []).filter((s) => s && !s.sold);
  return open.length > 0 && open.every((s) => ps.handSlot(s.kind) < 0);
}

/** Model env phase rule (env.rs / cands.mjs): an offer with room is phase 'offer', else 'econ'. */
export function phaseOf(m, ps, env = process.env) {
  return ps?.offers?.length && !(env.ECON_OFFER_WAIT === '1' && offerBlocked(ps)) ? 'offer' : 'econ';
}

/**
 * Candidate-space phase order tried for a recorded PlayerState call. The model's offer phase only enumerates
 * offer/skipOffer candidates; every econ action (buy/refresh/sell/equip/field/bench/level/freeze/link/end) the
 * legacy bot makes while an offer is pending is therefore recorded in the econ candidate space (`phase='econ'`).
 * pickReward is matched as offer in the offer phase, or tried as econ then offer when the model phase is econ
 * (e.g. a blocked offer waiting for hand room). Pure helper shared by the collector and its unit test.
 */
export function callPhaseOrder(modelPhase, kind) {
  if (kind === 'card') return ['card'];
  if (kind === 'offer' || kind === 'skipOffer') return modelPhase === 'offer' ? ['offer', 'econ'] : ['econ', 'offer'];
  return ['econ'];
}

/** Resolve a recorded call to {phase, cands, k} by enumerating candidates phase by phase; null when no phase matches. */
export function resolveCallPhase(modelPhase, call, enumeratePhase, matchCall) {
  for (const phase of callPhaseOrder(modelPhase, call.kind)) {
    const cands = enumeratePhase(phase);
    const k = matchCall(cands, call);
    if (k >= 0) return { phase, cands, k };
  }
  return null;
}

/**
 * Classify a wrapped `ps.move(uid, to)` into a model candidate action or a non-model move. The model only has
 * field (hand -> board into a free slot while deployCount < deployCap) and bench (board -> hand with a free hand
 * slot); swaps onto an occupied chess slot, field-after-bench, bench-after-field and full-hand moves are not
 * representable and return { kind: null, nonModel }. Pure: the caller supplies the occupancy snapshot.
 */
export function classifyMove({ loc, to, boardOcc = null, handOcc = null, handFree = 0, fielded = null, benched = null, deployCount = 0, deployCap = Infinity }) {
  if (!loc || !loc.piece || loc.piece.kind !== 'chess') return null;
  const uid = loc.piece.uid ?? loc.uid ?? loc.piece.uid;
  if (loc.area === 'hand' && to?.area === 'board') {
    if (boardOcc?.kind === 'chess') return { kind: null, nonModel: 'swap' };
    if (deployCount >= deployCap) return { kind: null, nonModel: 'swap' };
    if (benched?.has(uid)) return { kind: null, nonModel: 'fieldAfterBench' };
    return { kind: 'field', uid };
  }
  if (loc.area === 'board' && to?.area === 'hand') {
    if (handOcc?.kind === 'chess') return { kind: null, nonModel: 'swap' };
    if (handFree <= 0) return { kind: null, nonModel: 'swap' };
    if (fielded?.has(uid)) return { kind: null, nonModel: 'benchAfterField' };
    return { kind: 'bench', uid };
  }
  return null;
}

/** Deterministic 32-bit RNG (mulberry32) for the net teacher's temperature sampling. */
export function makeRng(seed) {
  let a = (Number(seed) >>> 0) || 0x9e3779b9;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Choose a candidate index from logits: argmax when temp <= 0 (greedy), otherwise softmax(logits / temp) sampling. */
export function pickCandidateIndex(logits, temp = 0, rng = Math.random) {
  const n = logits?.length || 0;
  if (!n) return 0;
  if (!(temp > 0)) {
    let best = 0, bv = -Infinity;
    for (let i = 0; i < n; i++) { const v = Number.isFinite(logits[i]) ? logits[i] : -Infinity; if (v > bv) { bv = v; best = i; } }
    return best;
  }
  let mx = -Infinity;
  for (let i = 0; i < n; i++) { const v = Number.isFinite(logits[i]) ? logits[i] : -Infinity; if (v > mx) mx = v; }
  let z = 0; const p = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const v = Number.isFinite(logits[i]) ? logits[i] : -Infinity;
    p[i] = Number.isFinite(v) ? Math.exp((v - mx) / temp) : 0;
    z += p[i];
  }
  if (!(z > 0)) {
    // all -inf: uniform over candidates
    return Math.min(n - 1, Math.floor(rng() * n));
  }
  let r = rng() * z, acc = 0;
  for (let i = 0; i < n; i++) { acc += p[i]; if (r < acc) return i; }
  return n - 1;
}

/** Staging layout of `fork-training.mjs --version act2autochess` + the teacher output / staged act2 econ tables. */
export function act2TeacherPaths({ alphaarkRoot = VENDORED_ALPHAARK_ROOT, outRoot = null, out = null, net = null, tablesDir = null } = {}) {
  const ar = path.resolve(alphaarkRoot);
  const layout = trainingLayout(ar);
  const or = path.resolve(outRoot || path.join(layout.runs, 'fork-act2'));
  const repo = path.join(or, 'repo');
  return {
    alphaarkRoot: ar,
    outRoot: or,
    repo,
    generated: path.join(or, 'generated'),
    runs: path.join(or, 'runs'),
    tablesSrc: path.resolve(tablesDir || versionTablesDir(ar, PROFILES.act2autochess)),
    stagedEcon: path.join(repo, 'server', 'ai', 'alphaark', 'econ', 'versions', 'act2autochess'),
    net: path.resolve(net || path.join(layout.models, 'econ-v0.3.1')),
    genrs: path.join(or, 'genrs', 'placement-act2.genrs'),
    teacherDir: path.resolve(out || path.join(or, 'teacher')),
  };
}

/**
 * Rust env.rs SH_HC_BRANCH plan (for one game seed and its own hidden core h0):
 *   random:N      h0 plus N-1 others drawn from the rest by the seed hash, each weight 1/plan.length
 *   b1:w1,...     the listed cores + (if h0 is listed and `*` weight > 0) one unlisted core by seed hash;
 *                 '*:w' is the weight of any unlisted core. Weights must sum to 1.
 * Returns { hc0, w0, extra: [{ hc, w }] } or null when branching is off / no hidden core.
 */
export function hiddenBranchPlan(spec, seed, h0, hiddenIds = []) {
  const raw = String(spec ?? '').trim();
  if (!raw || raw === '0' || /^(off|none|false|single)$/i.test(raw)) return null;
  if (!h0 || !hiddenIds.length) return null;
  const s = seed >>> 0;
  if (raw.startsWith('random:')) {
    const n = Math.max(1, parseInt(raw.slice(7), 10) || 1);
    const rest = hiddenIds.filter((id) => id !== h0);
    const plan = [h0];
    let x = Math.imul((s ^ 0x51ed270b) >>> 0, 2654435761) >>> 0;
    while (plan.length < n && rest.length) {
      x = (Math.imul(x, 2654435761) + 0x9e3779b9) >>> 0;
      const i = (x >>> 7) % rest.length;
      plan.push(rest.splice(i, 1)[0]);
    }
    const w = 1 / plan.length;
    return { hc0: h0, w0: w, extra: plan.slice(1).map((hc) => ({ hc, w })) };
  }
  const listed = [];
  let other = 0;
  for (const part of raw.split(',')) {
    const at = part.indexOf(':');
    if (at < 0) throw new Error(`SH_HC_BRANCH=${raw}: expected bossId:weight`);
    const id = part.slice(0, at).trim();
    const w = Number(part.slice(at + 1));
    if (!id || !Number.isFinite(w)) throw new Error(`SH_HC_BRANCH=${raw}: bad entry ${part}`);
    if (id === '*') other = w;
    else listed.push([id, w]);
  }
  const tot = listed.reduce((a, x) => a + x[1], 0) + other;
  if (Math.abs(tot - 1) > 1e-6) throw new Error(`SH_HC_BRANCH=${raw}: the weights sum to ${tot}, not 1`);
  const wOf = (id) => { const hit = listed.find((x) => x[0] === id); return hit ? hit[1] : other; };
  const others = hiddenIds.filter((id) => !listed.some((l) => l[0] === id));
  const plan = listed.map((x) => x[0]).filter((id) => hiddenIds.includes(id));
  if (!plan.includes(h0)) plan.push(h0);
  else if (others.length && other > 0) {
    const x = Math.imul((s ^ 0x51ed270b) >>> 0, 2654435761) >>> 0;
    plan.push(others[(x >>> 7) % others.length]);
  }
  return {
    hc0: h0, w0: wOf(h0),
    extra: plan.filter((id) => id !== h0).map((hc) => ({ hc, w: wOf(hc) })),
  };
}

/** lineup_json(ps): the compact R14/end lineup of the real record's l14 / lend (bonds active or with layers, board items). */
export function lineupJson(ps) {
  const bonds = {};
  for (const [id, s] of Object.entries(ps?.bonds || {})) {
    if (s && (s.active || (typeof s.layers === 'number' && Number.isFinite(s.layers) && s.layers !== 0))) {
      bonds[id] = [s.count || 0, s.tier || 0, s.layers || 0];
    }
  }
  const board = [];
  for (const [, p] of ps?.board || []) if (p && p.kind === 'chess') board.push([p.id, (p.items || []).map((x) => x.id)]);
  return { bonds, board };
}

/**
 * The teacher game's `real` record in Rust env.rs / env_full keys and order:
 * win, hid, hcl, fa, hc, faLp, faEndLp, hidSum, dead, round, lp, lvl, [picks], pickMs, faBoss, hcBoss, bans,
 * faSec, faRem, hcSec, hcRem, l14, lend. Pure (unit-tested against the Rust games.json schema).
 */
export function buildTeacherReal({ summary, m, ps, gd, sh = {}, lpRows = [], picks = [], pickMs = 0, l14 = null, lend = null }) {
  if (!summary) return null;
  const fa = summary.victory ? 1 : (sh.fa ?? 0);
  const hc = summary.hiddenCleared ? 1 : (sh.hc ?? 0);
  const dead = ps ? !ps.alive && m.round < (gd?.bossRound ?? 14) : null;
  const real = {
    win: !!summary.victory, hid: !!summary.hiddenReached, hcl: !!summary.hiddenCleared,
    fa: +Number(fa).toFixed(4), hc: +Number(hc).toFixed(4),
    faLp: sh.faLp ?? null, faEndLp: sh.faEndLp ?? null,
    hidSum: Number.isFinite(m.hiddenLayerSum) ? m.hiddenLayerSum : null,
    dead, round: m.round,
    lp: lpRows, lvl: ps?.shop?.level ?? null,
  };
  if (picks && picks.length) real.picks = picks;
  real.pickMs = Math.round(Number(pickMs) || 0);
  real.faBoss = m.bossId ?? null;
  real.hcBoss = m.hiddenBossId ?? null;
  real.bans = [...(m.disabledBonds || [])].sort();
  real.faSec = sh.faSec ?? null; real.faRem = sh.faRem ?? null;
  real.hcSec = sh.hcSec ?? null; real.hcRem = sh.hcRem ?? null;
  real.l14 = l14 ?? null; real.lend = lend ?? null;
  return real;
}

/** Locate the existing sh_gen binary (GenRs::respond batch tool, same generator op as sh_env ECON_GEN_RS). */
export function findShGenBinary(alphaarkRoot = VENDORED_ALPHAARK_ROOT) {
  const exe = process.platform === 'win32' ? 'sh_gen.exe' : 'sh_gen';
  const engine = trainingLayout(alphaarkRoot).engine;
  const candidates = [
    process.env.SH_GEN_BIN,
    path.join(engine, 'target', 'release', exe),
    path.join(engine, 'target', 'debug', exe),
  ].filter(Boolean).map((p) => path.resolve(p));
  for (const c of candidates) if (fs.existsSync(c)) return c;
  throw new Error(`sh_gen not found (looked in ${candidates.join(', ')}); build "cargo build --bin sh_gen" in training/engine or use --layout legacy`);
}

/**
 * Layout pass used by the teacher:
 *   net teacher default: genrs  — the same placement generator eval/bot use (staging genrs/placement-act2.genrs,
 *                                or --genrs <bundle>), decoded by the existing sh_gen binary (mode b greedy);
 *   rule teacher default: legacy — the legacy bot's own planLayoutSteps pass (--layout genrs is net-only);
 *   --layout legacy forces the legacy planLayoutSteps pass; genrs never silently falls back to it (a generator
 *   failure leaves the built-in layout like eval's genPick).
 */
export function resolveTeacherLayout(opts = {}, paths, teacher = 'rule') {
  const raw = String(opts.layout ?? (teacher === 'net' ? 'genrs' : 'legacy')).toLowerCase();
  if (raw !== 'genrs' && raw !== 'legacy') throw new Error(`--layout must be genrs or legacy (got ${opts.layout})`);
  if (raw === 'legacy') return { kind: 'legacy', genrs: null, shGen: null };
  if (teacher !== 'net') throw new Error('--layout genrs is only supported with --teacher net (the rule teacher delegates to the legacy bot layout)');
  const genrs = path.resolve(opts.genrs || paths.genrs);
  if (!fs.existsSync(genrs)) {
    throw new Error(`placement generator not found: ${genrs} (run prepare, pass --genrs <bundle>, or force --layout legacy)`);
  }
  const magic = fs.readFileSync(genrs).subarray(0, 8).toString('latin1');
  if (!/^SHGENRS[1-4]$/.test(magic)) throw new Error(`not a genrs bundle: ${genrs} (magic ${JSON.stringify(magic)})`);
  return { kind: 'genrs', genrs, shGen: findShGenBinary(paths.alphaarkRoot) };
}

/** Copy the tracked act2 econ tables into the gitignored staging repo (ECON_VERSION=act2autochess reads them there). */
export function stageAct2EconTables(paths, { refresh = false } = {}) {
  const need = () => !fs.existsSync(path.join(paths.stagedEcon, 'full', 'vocab.json'));
  if (!need() && !refresh) return { staged: false, dir: paths.stagedEcon };
  if (!fs.existsSync(path.join(paths.tablesSrc, 'full', 'vocab.json'))) {
    throw new Error(`act2 econ tables not found at ${paths.tablesSrc} (expected full/vocab.json)`);
  }
  fs.mkdirSync(path.dirname(paths.stagedEcon), { recursive: true });
  fs.cpSync(paths.tablesSrc, paths.stagedEcon, { recursive: true, force: true });
  return { staged: true, dir: paths.stagedEcon };
}

/** The teacher's step counters: same fields the attention tokenizer reads from `st` (botAlphaArk's prep state). */
export function bumpStepStats(st, actKind, ok = true) {
  if (!ok) return st;
  st.steps = (st.steps || 0) + 1;
  if (actKind === 'refresh') st.refreshes = (st.refreshes || 0) + 1;
  else if (actKind === 'buy') st.buys = (st.buys || 0) + 1;
  else if (actKind === 'sell') st.sells = (st.sells || 0) + 1;
  return st;
}

/**
 * Pack one or more games' recorded steps into the flat typed arrays written to disk (see the header).
 * Each step: { ti: Int16Array, tf: Float32Array, ptr: [[a,b]…], cands: [{t,A,B,I,Y,dyn}…], a, round, phase,
 *              lg?: number[], value?: number, eval?: 0|1 }.
 * Pure: the collector and the unit test both call it.
 */
export function packTeacherSteps(steps, dyn) {
  const N = steps.length;
  let T = 0, K = 0;
  for (const s of steps) {
    const nTok = s.ti.length / TI;
    if (!Number.isInteger(nTok) || s.tf.length !== nTok * TF) throw new Error(`step token arrays misaligned: ti ${s.ti.length}, tf ${s.tf.length}`);
    if (nTok > 255) throw new Error(`step has ${nTok} tokens (tn.u8 holds at most 255)`);
    if (s.ptr.length !== s.cands.length) throw new Error(`step pointers ${s.ptr.length} != candidates ${s.cands.length}`);
    if (!Number.isInteger(s.a) || s.a < 0 || s.a >= s.cands.length) throw new Error(`step label ${s.a} out of range for ${s.cands.length} candidates`);
    T += nTok; K += s.cands.length;
  }
  const out = {
    tn: new Uint8Array(N), ti: new Int16Array(T * TI), tf: new Float32Array(T * TF),
    cp: new Int16Array(K * 2), kc: new Int32Array(N),
    ct: new Uint8Array(K), cA: new Uint16Array(K), cB: new Uint16Array(K), cI: new Uint16Array(K), cY: new Uint8Array(K),
    cd: new Float32Array(K * dyn),
    a: new Int16Array(N), round: new Int16Array(N), phase: new Uint8Array(N),
    lg: new Float32Array(K), value: new Float32Array(N), eval: new Uint8Array(N),
    N, K, T,
  };
  let t = 0, k = 0;
  for (let i = 0; i < N; i++) {
    const s = steps[i], nTok = s.ti.length / TI;
    out.tn[i] = nTok;
    out.ti.set(s.ti, t * TI);
    out.tf.set(s.tf, t * TF);
    out.a[i] = s.a; out.round[i] = s.round; out.phase[i] = phaseCode(s.phase);
    out.kc[i] = s.cands.length;
    out.value[i] = Number.isFinite(s.value) ? s.value : 0;
    out.eval[i] = s.eval ? 1 : 0;
    for (let j = 0; j < s.cands.length; j++) {
      const c = s.cands[j], q = k + j, p = s.ptr[j];
      if (!c || !c.dyn || c.dyn.length !== dyn) throw new Error(`candidate ${j} dyn width ${c?.dyn?.length} != ${dyn}`);
      if (p.length !== 2 || !Number.isInteger(p[0]) || !Number.isInteger(p[1]) || p[0] < -1 || p[1] < -1 || p[0] >= nTok || p[1] >= nTok) {
        throw new Error(`candidate ${j} bad pointers ${JSON.stringify(p)} (tokens ${nTok})`);
      }
      out.cp[q * 2] = p[0]; out.cp[q * 2 + 1] = p[1];
      out.ct[q] = c.t; out.cA[q] = c.A || 0; out.cB[q] = c.B || 0; out.cI[q] = c.I || 0; out.cY[q] = c.Y || 0;
      out.cd.set(c.dyn, q * dyn);
      out.lg[q] = s.lg && q - k < s.lg.length && Number.isFinite(s.lg[q - k]) ? s.lg[q - k] : 0;
    }
    t += nTok; k += s.cands.length;
  }
  return out;
}

/** Concatenate games' packed arrays in order (the worker pool returns one packed bundle per game). */
export function concatPacked(parts, dyn = ACT2_DYN) {
  if (!parts.length) {
    return packTeacherSteps([], dyn);
  }
  const keys = ['tn', 'ti', 'tf', 'cp', 'kc', 'ct', 'cA', 'cB', 'cI', 'cY', 'cd', 'a', 'round', 'phase', 'lg', 'value', 'eval'];
  let N = 0, K = 0, T = 0;
  for (const p of parts) { N += p.N; K += p.K; T += p.T; }
  const out = {
    tn: new Uint8Array(N), ti: new Int16Array(T * TI), tf: new Float32Array(T * TF), cp: new Int16Array(K * 2), kc: new Int32Array(N),
    ct: new Uint8Array(K), cA: new Uint16Array(K), cB: new Uint16Array(K), cI: new Uint16Array(K), cY: new Uint8Array(K),
    cd: new Float32Array(K * dyn),
    a: new Int16Array(N), round: new Int16Array(N), phase: new Uint8Array(N),
    lg: new Float32Array(K), value: new Float32Array(N), eval: new Uint8Array(N), N, K, T,
  };
  let n = 0, k = 0, t = 0, c = 0;
  for (const p of parts) {
    for (const key of keys) {
      if (key === 'tn' || key === 'kc' || key === 'a' || key === 'round' || key === 'phase' || key === 'value' || key === 'eval') {
        out[key].set(p[key], n);
      } else if (key === 'ti') out.ti.set(p.ti, t * TI);
      else if (key === 'tf') out.tf.set(p.tf, t * TF);
      else if (key === 'cp') out.cp.set(p.cp, k * 2);
      else if (key === 'cd') out.cd.set(p.cd, c);
      else out[key].set(p[key], k);
    }
    n += p.N; k += p.K; t += p.T; c += p.cd.length;
  }
  return out;
}

function parseArgs(argv) {
  const opts = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) continue;
    const eq = a.indexOf('=');
    const key = eq > 0 ? a.slice(2, eq) : a.slice(2);
    const val = eq > 0 ? a.slice(eq + 1) : (argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : true);
    opts[key] = val;
  }
  return opts;
}

function writeTyped(file, arr) {
  fs.writeFileSync(file, Buffer.from(arr.buffer, arr.byteOffset, arr.byteLength));
}
function writeF16(file, arr) {
  if (typeof globalThis.Float16Array !== 'function') throw new Error('Float16Array is not available in this Node.js runtime');
  const f = new globalThis.Float16Array(arr);
  fs.writeFileSync(file, Buffer.from(f.buffer, f.byteOffset, f.byteLength));
}

function filterModelCands(m, ps, phase, cands, itemKey) {
  const NO_ITEM_SELL = process.env.ECON_NO_ITEM_SELL === '1';
  if (NO_ITEM_SELL && phase === 'econ') cands = cands.filter((c) => !(c.act.kind === 'sell' && ps.find(c.act.uid)?.piece?.kind === 'item'));
  if (phase === 'econ' && cands.some((c) => c.act.kind === 'equip')) {
    cands = cands.filter((c) => {
      if (c.act.kind !== 'equip') return true;
      const piece = ps.find(c.act.item)?.piece; const rec = piece && (ps.gd || m.gd).item(piece.id);
      if (!rec || typeof rec.kind !== 'string' || !rec.kind.startsWith('consume_on_equip')) return true;
      return !!(m.registry && typeof m.registry.has === 'function' && m.registry.has('item:' + itemKey(rec.id)));
    });
  }
  return cands;
}

// ------------------------------------------------------------------------------------------ worker
if (!isMainThread) {
  const cfg = workerData.cfg;
  Object.assign(process.env, cfg.env);
  const R = (p) => pathToFileURL(path.join(cfg.repo, p)).href;
  const { Match } = await import(R('server/match/Match.js'));
  const { VirtualScheduler } = await import(R('server/match/scheduler.js'));
  const { getData } = await import(R('server/data.js'));
  const { checkLoadout } = await import(R('shared/protocol.js'));
  const { itemKey } = await import(R('server/match/gamedata.js'));
  const { defineBotStrategy, LEGACY_BOT } = await import(R('server/match/botStrategyContract.js'));
  const B = await import(R('server/match/bot.js'));
  const NP = await import(R('server/match/nationalPlan.js'));
  const { NAT_POLICY } = await import(R('server/match/botNationalPolicy.js'));
  const NAT_PREP = B.createBotPrepSteps({}, NAT_POLICY);
  // The collector keeps the Rust env's ported ECON_BAND (band_amiya) so JS and sh_env are directly comparable; the
  // national plan (P, S) is still chosen and exported as token features.
  const pickPlanBand = (m, ps) => {
    if (process.env.ECON_NAT_PLAN !== '0') NP.ensureNationalPlan(m, ps);
    return m.gd.bandIds().includes(BAND) && !m.bandTaken(BAND, ps.playerId) ? BAND : B.botPickBand(m, ps);
  };
  const { runMatch } = await import(R('tools/ai/run-match.mjs'));
  const { frontOf } = await import(R('server/sim/dir.js'));
  const SV = await import(R('shared/alphaarkStandardView.js'));
  const C = await import(pathToFileURL(path.join(cfg.stagedEcon, '..', '..', 'full', 'cands.mjs')).href);
  const A = await import(pathToFileURL(path.join(cfg.stagedEcon, '..', '..', 'full', 'attn', 'attn.mjs')).href);
  const { scoreLineup } = await import(pathToFileURL(path.join(cfg.stagedEcon, '..', '..', 'score7.mjs')).href);

  // env_full.mjs's _finishFinal wrapper: record the share of the Final Assault / Hidden Core leader pool depleted when
  // the fight ended, plus the kill time fields real_reward.py's inverse time bonus reads.
  if (typeof Match.prototype._finishFinal === 'function' && !Match.prototype._act2TeacherSharePatched) {
    const origFinishFinal = Match.prototype._finishFinal;
    Match.prototype._finishFinal = function (hidden, resultOf) {
      const k = hidden ? 'hc' : 'fa';
      const sh = (this._act2Share ??= {});
      if (sh[k] == null) {
        const p = this.bossPool;
        sh[k] = p && p.maxHp > 0 ? Math.max(0, Math.min(1, 1 - p.hp / p.maxHp)) : 0;
        if (!hidden) {
          // real.faEndLp: the merged team LP when the Final Assault field ended (Rust env.rs share_fa.1)
          const lp = Number(this.teamLp);
          sh.faEndLp = Number.isFinite(lp) ? Math.max(0, lp) : null;
        }
        if (p) {
          try {
            const gt = this.runner ? this.runner.time : null;
            const kill = this._finalEnding ? this._finalEnding === 'cleared' : p.hp <= 0;
            const sec = gt == null ? null : gt / this.gd.combatTimeScale;
            const lt = typeof this.gd.bossLevelTime === 'function' ? this.gd.bossLevelTime(this.round) : null;
            const tot = lt ?? this.gd.bossOvertimeAfterReal;
            sh[k + 'Sec'] = sec == null || !Number.isFinite(sec) ? null : +sec.toFixed(2);
            sh[k + 'Rem'] = sh[k + 'Sec'] == null ? null : kill ? +Math.max(0, 1 - sec / tot).toFixed(4) : 0;
          } catch { sh[k + 'Sec'] = null; sh[k + 'Rem'] = null; }
        }
      }
      return origFinishFinal.call(this, hidden, resultOf);
    };
    Match.prototype._act2TeacherSharePatched = true;
  }
  // env.rs real.lp's sixth column: active bond layers after onPrepEnd / ps.endPrep (the round's fight starts with them)
  if (typeof Match.prototype.endPrep === 'function' && !Match.prototype._act2TeacherEndPrepPatched) {
    const origEndPrep = Match.prototype.endPrep;
    Match.prototype.endPrep = function () {
      const r = this.round;
      const ret = origEndPrep.call(this);
      try {
        const rows = this._act2Lp;
        const row = rows && rows[rows.length - 1];
        const ps = this.order[0];
        if (ps && row && row[0] === r && row.length === 5) row.push(ps.activatedLayers());
      } catch { /* ignore */ }
      return ret;
    };
    Match.prototype._act2TeacherEndPrepPatched = true;
  }

  const errors = [];
  const quiet = { info() {}, debug() {}, warn() {}, error(...a) { errors.push(a.map(String).join(' ')); } };
  const data = getData({ log: quiet });
  const MODE = cfg.mode, BAND = cfg.band;
  const V = C.vocab(data);
  if (!C.MORPH) throw new Error('act2-teacher: ECON_MORPHFEAT=1 is required (the attention net reads 92 dyn columns)');
  if (C.DYN !== 92) throw new Error(`act2-teacher: cands DYN is ${C.DYN}, expected 92`);
  const NET = A.loadAttn(cfg.netPath);
  if (!!NET.pool !== (process.env.SH_POOL_FEAT === '1')) throw new Error(`act2-teacher: net ${NET.pool ? 'reads' : 'has no'} pool_emb; SH_POOL_FEAT must be ${NET.pool ? 1 : 0}`);
  if (NET.dynW !== 92) throw new Error(`act2-teacher: net dyn width ${NET.dynW}, expected 92`);
  const TOK = await A.makeTokenizer({ REPO: cfg.repo, C, V });
  const LOADOUT = JSON.parse(fs.readFileSync(path.join(cfg.stagedEcon, 'loadout.json'), 'utf8'));

  const enemiesOf = (wave) => (wave?.spawns || []).reduce((s, sp) => s + (sp.count || 1), 0);
  const scoreNow = (m, ps) => scoreLineup(ps.gd || m.gd, ps, { round: m.round, enemies: enemiesOf(m.wave || m.bossGroupOf?.(ps)?.wave), bossId: m.bossId, breakdown: false });
  const scoreSafe = (m, ps, fallback) => { try { return scoreNow(m, ps); } catch { return fallback; } };

  const stageOf = (m, ps) => m.stage || (ps?.gd || m.gd)?.stage?.(m.stageId) || null;
  function regionOf(m, ps, field) {
    if (typeof m.stageRegionFor !== 'function') return null;
    if (field === 'normal') return m.stageRegionFor(ps, 'normal');
    const gd = ps?.gd || m.gd;
    const hidden = typeof gd?.hiddenRound === 'number' && m.round === gd.hiddenRound && m.round !== gd.bossRound;
    return m.stageRegionFor(ps, hidden ? 'hidden' : 'boss', field === 'bossR' ? 'R' : 'L');
  }
  function standardContext(m, ps) {
    const stage = stageOf(m, ps);
    const view = SV.standardStageView(stage);
    if (!view) return null;
    const field = typeof m.deployFieldOf === 'function' ? m.deployFieldOf(ps) : 'normal';
    const region = regionOf(m, ps, field);
    const tx = SV.standardBoardTransform(stage, { field, region });
    if (!tx) return null;
    return { stage, view, field, region, tx };
  }
  function tokensOf(m, ps, ctx, st, phase, score, cands) {
    const sc = standardContext(m, ps);
    if (!sc) return TOK(m, ps, ctx, st, phase, score, cands);
    const tv = SV.alphaarkTokenizerView({ m, ps, stage: sc.view, stageId: m.stageId, transform: sc.tx });
    return TOK(tv.m, tv.ps, ctx, st, phase, score, cands);
  }

  // ---- placement generator (ECON_GEN_RS parity): same genState/genCheck/applyPlan as botAlphaArk's serve_gen
  // sidecar path, answering with the existing sh_gen binary's GenRs::respond (mode b greedy) on the bundle eval uses.
  const DIRS = ['RIGHT', 'UP', 'DOWN', 'LEFT'];
  const isBoss = (m, ps) => { const g = !m.wave && typeof m.bossGroupOf === 'function' ? m.bossGroupOf(ps) : null; return !!(g && g.wave); };
  function genState(m, ps, boss, sc) {
    const gd = ps.gd || m.gd;
    const tx = sc.tx;
    const pieces = [];
    const diyRec = (id) => { const r = gd.chess(id); return r?.diyFor ? { rec: { bonds: r.bonds || [], position: r.position ?? null, canHitFly: !!r.canHitFly, rangeGrid: r.rangeGrid ?? null } } : null; };
    for (const [k, p] of ps.board) pieces.push(p.kind === 'chess'
      ? { uid: p.uid, id: p.id, e: gd.isGolden(p.id) ? 1 : 0, t: gd.tierOf(p.id), it: (p.items || []).map((x) => x.id), at: tx.keyToStandard(k), d: p.dir || 'RIGHT', ...diyRec(p.id) }
      : { uid: p.uid, id: p.id, kind: p.kind, at: tx.keyToStandard(k), d: p.dir || 'RIGHT' });
    for (const p of ps.hand) if (p && p.kind === 'chess') pieces.push({ uid: p.uid, id: p.id, e: gd.isGolden(p.id) ? 1 : 0, t: gd.tierOf(p.id), it: (p.items || []).map((x) => x.id), at: null, ...diyRec(p.id) });
    const bonds = {};
    for (const [b, v] of Object.entries(ps.bonds || {})) if (v && (v.count || v.layers)) bonds[b] = [v.count, v.tier, v.layers || 0];
    const wave = boss ? m.bossGroupOf(ps)?.wave : m.wave;
    const counts = {};
    for (const sp of wave?.spawns || []) { const ek = sp.key ?? sp.enemyKey; if (ek) counts[ek] = (counts[ek] || 0) + (sp.count || 1); }
    const hidden = boss && m.round === gd.hiddenRound && m.round !== gd.bossRound;
    const forkNative = sc.stage?.layout === 'multiRegion';
    const tpl = wave?.templateId ? gd.wave?.(wave.templateId) : null;
    const waveStd = forkNative && wave ? SV.standardWaveView(wave.templateId, wave, tpl?.kind ?? (boss ? 'boss' : 'normal')) : wave;
    return {
      round: m.round, boss, hidden, stage: m.stageId, bossId: hidden ? m.hiddenBossId : m.bossId, lp: ps.lp, actLayers: ps.activatedLayers(), lvl: ps.shop.level, cap: ps.deployCap, band: ps.bandId, P: null,
      pieces, bonds, layers: { ...ps.layers }, deployMap: [...ps.deployMap().entries()].map(([k, v]) => [tx.keyToStandard(k), v]),
      wave: { id: wave?.templateId ?? null, enemies: counts, routes: (waveStd?.routes || []).map((r) => (r ? { m: r.motion, s: r.start, e: r.end, c: r.checkpoints } : null)) },
    };
  }
  function genCheck(ps, plan) {
    if (!Array.isArray(plan)) return 'no plan';
    const byUid = new Map([...ps.board].map(([k, p]) => [p.uid, { p, k }]));
    const seen = new Set(), occ = new Set(), where = new Map();
    for (const e of plan) {
      if (!Array.isArray(e) || e.length < 3) return 'bad entry';
      const [u, k, d] = e; const b = byUid.get(u);
      if (!b) return `${u} not on the board`;
      if (seen.has(u)) return `${u} twice`;
      if (occ.has(k)) return `${k} twice`;
      if (!DIRS.includes(d)) return `bad dir ${d}`;
      const [r, c] = String(k).split(',').map(Number);
      if (!Number.isInteger(r) || !Number.isInteger(c)) return `bad tile ${k}`;
      seen.add(u); occ.add(k); where.set(u, { k, d, r, c });
    }
    if (seen.size !== byUid.size) return 'missing pieces';
    for (const [u, w] of where) {
      const { p, k } = byUid.get(u);
      if (p.kind === 'chess') { if (!ps._legal(p, w.r, w.c)) return `${u} (${p.id}) on ${w.k}`; }
      else if (p.kind === 'token') {
        const o = p.ownerUid != null ? byUid.get(p.ownerUid) : null;
        const owner = o && o.p.kind === 'chess' ? { key: where.get(o.p.uid).k, piece: o.p, dir: where.get(o.p.uid).d } : null;
        if (!ps._legal(p, w.r, w.c, owner)) return `summon ${u} (${p.id}) on ${w.k}`;
      } else if (w.k !== k || w.d !== (p.dir || 'RIGHT')) return `${u} (${p.kind}) moved`;
    }
    return null;
  }
  function applyPlan(ps, plan, passes = 8) {
    for (let pass = 0; pass < passes; pass++) {
      let moved = false;
      for (const [u, k, d] of plan) {
        const loc = ps.find(u); if (!loc) continue;
        if (loc.area === 'board' && loc.key === k && (loc.piece.dir || 'RIGHT') === d) continue;
        const [r, c] = k.split(',').map(Number);
        try { if (C.okR(ps.move(u, { area: 'board', row: r, col: c }, d))) moved = true; } catch { /* ignore */ }
      }
      if (!moved) break;
    }
    return plan.every(([u, k, d]) => { const loc = ps.find(u); return loc && loc.area === 'board' && loc.key === k && (loc.piece.dir || 'RIGHT') === d; });
  }
  let genrsTmp = null;
  function runShGen(body) {
    const { genrs, shGen } = cfg.layout;
    if (!genrsTmp) genrsTmp = fs.mkdtempSync(path.join(os.tmpdir(), `sp-act2-genrs-${process.pid}-${threadId}-`));
    const req = path.join(genrsTmp, 'req.jsonl'), out = path.join(genrsTmp, 'out.jsonl');
    fs.writeFileSync(req, JSON.stringify(body) + '\n');
    try { fs.rmSync(out, { force: true }); } catch { /* ignore */ }
    const r = spawnSync(shGen, [genrs, req, '--modes', 'b', '--out', out], { encoding: 'utf8', windowsHide: true, maxBuffer: 16 * 1024 * 1024 });
    if (r.error) throw r.error;
    if (r.status !== 0) throw new Error(`sh_gen exited ${r.status}: ${String(r.stderr || r.stdout || '').slice(-300)}`);
    const line = fs.existsSync(out) ? fs.readFileSync(out, 'utf8').split(/\r?\n/).find((x) => x.trim()) : '';
    if (!line) throw new Error(`sh_gen wrote no reply: ${String(r.stderr || '').slice(-200)}`);
    const doc = JSON.parse(line);
    if (!doc.b) throw new Error('sh_gen reply lacks b');
    if (doc.b.error) throw new Error(String(doc.b.error));
    return doc.b;
  }
  function genrsPick(m, ps) {
    const boss = isBoss(m, ps);
    if ((!boss && !m.wave) || !ps.board.size) return null;
    if (![...ps.board.values()].some((p) => p.kind === 'chess')) return null;
    const sc = standardContext(m, ps);
    if (!sc) return null;
    const st = genState(m, ps, boss, sc);
    const start = [...ps.board].map(([k, p]) => [p.uid, k, p.dir || 'RIGHT']);
    const seed = (Math.imul(m.seed ^ 0x2545f491, 2654435761) ^ Math.imul(m.round + 1, 0x9e3779b9)) >>> 0;
    const out = runShGen({ state: st, seed, mode: 'b' });
    if (!Array.isArray(out.plan)) throw new Error('genrs: no plan');
    // the generator plans in standard board coordinates; genCheck / applyPlan stay in the match's coordinates
    const plan = out.plan.map((e) => (Array.isArray(e) && e.length >= 3 ? [e[0], sc.tx.keyToNative(e[1]), e[2]] : e));
    const sig = (p) => p.map(([u, k, d]) => `${u}@${k}:${d}`).sort().join(' ');
    const changed = sig(plan) !== sig(start);
    let ok = false, fb = out.fallback || null;
    if (changed) {
      const bad = genCheck(ps, plan);
      if (bad) fb = 'illegal: ' + bad;
      else { ok = applyPlan(ps, plan); if (!ok) fb = applyPlan(ps, start) ? 'apply' : 'apply, restore failed'; }
    }
    return { round: m.round, changed, applied: ok, src: out.src || null, fallback: fb };
  }
  async function runOne(seed, forcedHidden = null) {
    const netMode = cfg.teacher === 'net';
    const sampleRng = makeRng((seed ^ 0x9e3779b9) >>> 0);
    const S = {
      live: false, st: { refreshes: 0, buys: 0, sells: 0, steps: 0 }, lastScore: null, froze: false,
      fielded: new Set(), benched: new Set(), linked: new Set(), steps: [], unmatched: {}, unmatchedEx: null,
      nonModel: {}, nonModelEx: null, wrapErrs: 0, firstErr: null,
      genrs: { picks: 0, changed: 0, applied: 0, fallback: 0, errors: 0, ms: 0 },
      hiddenStart: null, picks: [],
    };
    // env.rs real.lp rows: [round, lp, lvl, deployCount, deployCap, activeLayers] (pushed at prep start, extended at prep end)
    const beginRound = (m, ps) => {
      const gd = ps?.gd || m.gd;
      if (!m._act2Lp) m._act2Lp = [];
      m._act2Lp.push([m.round, ps.lp]);
      if (m.round === gd.hiddenRound && m.round !== gd.bossRound && S.hiddenStart == null) S.hiddenStart = S.steps.length;
    };
    const endRound = (m, ps) => {
      const gd = ps?.gd || m.gd;
      const rows = m._act2Lp || [];
      const row = rows[rows.length - 1];
      if (row && row[0] === m.round && row.length === 2) row.push(ps.shop.level, ps.deployCount, ps.deployCap);
      if (m.round === gd.bossRound) {
        const sh = (m._act2Share ??= {});
        if (sh.faLp == null) sh.faLp = ps.lp;        // pre-FA LP (after prep end, before the Final Assault)
        if (m._act2L14 == null) m._act2L14 = lineupJson(ps);
      }
    };
    const extraOf = () => ({ frozeThisPrep: S.froze, fielded: S.fielded, benched: S.benched, linked: S.linked });
    const reducedCands = (cands) => cands.map((c) => ({ t: c.t, A: c.A || 0, B: c.B || 0, I: c.I || 0, Y: c.Y || 0, dyn: c.dyn }));
    const pushStep = (m, _ps, ctx, phase, cands, k, tk = null) => {
      tk = tk || tokensOf(m, _ps, ctx, S.st, phase, S.lastScore, cands);
      S.steps.push({
        ti: tk.ti, tf: tk.tf, ptr: tk.ptr,
        cands: reducedCands(cands),
        a: k, round: m.round, phase, lg: null, value: 0, eval: 0,
      });
      return tk;
    };
    const noteUnmatched = (call, phase, m, ps) => {
      const key = `${call.kind}@${phase}`;
      S.unmatched[key] = (S.unmatched[key] || 0) + 1;
      if (!S.unmatchedEx) {
        const l = ps.find?.(call.uid); const it = call.item != null ? ps.find?.(call.item) : null;
        S.unmatchedEx = { key, round: m.round, area: l?.area, piece: l?.piece?.id, itemType: it ? (ps.gd || m.gd).item(it.piece?.id)?.itemType : undefined };
      }
    };
    const noteNonModel = (reason, phase, m, _ps) => {
      const key = `${reason}@${phase}`;
      S.nonModel[key] = (S.nonModel[key] || 0) + 1;
      if (!S.nonModelEx) S.nonModelEx = { key, round: m.round };
    };
    const applyBookkeeping = (m, ps, a) => {
      if (a.kind === 'freeze') S.froze = true;
      if (a.kind === 'field') S.fielded.add(a.uid);
      else if (a.kind === 'bench') S.benched.add(a.uid);
      else if (a.kind === 'link') S.linked.add(a.source);
      if (['field', 'bench', 'sell', 'equip', 'buy', 'offer'].includes(a.kind)) S.lastScore = scoreSafe(m, ps, S.lastScore);
    };
    const wrapTeacher = (m, ps) => {
      if (ps._act2TeacherWrapped) return; ps._act2TeacherWrapped = true;
      const hook = (name, toCall) => {
        const orig = ps[name].bind(ps);
        ps[name] = (...args) => {
          let pending = null;
          if (S.live) {
            try {
              const call = toCall(...args);
              if (call && call.kind) {
                const modelPhase = phaseOf(m, ps);
                const ctx = C.context(m, ps);
                const resolved = resolveCallPhase(modelPhase, call,
                  (ph) => filterModelCands(m, ps, ph, C.enumerate(m, ps, ctx, ph, extraOf()), itemKey),
                  C.matchCall);
                if (resolved) {
                  // tokens must describe the pre-action state (the model env decides, then applies the action)
                  const tk = tokensOf(m, ps, ctx, S.st, resolved.phase, S.lastScore, resolved.cands);
                  pending = { m, ps, ctx, phase: resolved.phase, cands: resolved.cands, k: resolved.k, tk };
                } else {
                  noteUnmatched(call, callPhaseOrder(modelPhase, call.kind)[0], m, ps);
                }
              }
            } catch (e) { S.wrapErrs++; if (!S.firstErr) S.firstErr = String(e?.stack || e).slice(0, 600); pending = null; }
          }
          const r = orig(...args);
          if (pending && C.okR(r)) {
            const a = pending.cands[pending.k].act;
            pushStep(pending.m, pending.ps, pending.ctx, pending.phase, pending.cands, pending.k, pending.tk);
            bumpStepStats(S.st, a.kind, true);
            applyBookkeeping(m, ps, a);
          }
          return r;
        };
      };
      hook('buy', (i) => ({ kind: 'buy', idx: i }));
      hook('refresh', () => ({ kind: 'refresh' }));
      hook('levelUp', () => ({ kind: 'level' }));
      hook('freeze', () => ({ kind: 'freeze' }));
      hook('sell', (uid) => ({ kind: 'sell', uid }));
      hook('pickReward', (i) => ({ kind: 'offer', idx: i }));
      hook('equip', (item, target, rep) => (rep == null ? { kind: 'equip', item, target } : null));
      hook('move', (uid, to) => {
        const loc = ps.find(uid);
        if (!loc || loc.piece?.kind !== 'chess') return null;
        const boardOcc = to?.area === 'board' ? ps.board?.get?.(`${to.row},${to.col}`) : null;
        const handOcc = to?.area === 'hand' ? ps.hand?.[to.idx] : null;
        const handFree = ps.hand ? ps.hand.filter((x) => x == null).length : 0;
        const c = classifyMove({
          loc, to, boardOcc, handOcc, handFree, fielded: S.fielded, benched: S.benched,
          deployCount: ps.deployCount, deployCap: ps.deployCap,
        });
        if (!c) return null;
        if (!c.kind) {
          if (S.live) noteNonModel(c.nonModel, phaseOf(m, ps), m, ps);
          return { kind: null, nonModel: c.nonModel };
        }
        return c;
      });
    };

    // ---- net teacher: drive the model's own candidate policy with the JS attention forward
    const chooseNet = (m, ps, ctx, phase, cands, st, score) => {
      const tk = tokensOf(m, ps, ctx, st, phase, score, cands);
      if (cands.length <= 1) return { k: 0, tk, lg: null, value: 0, evalFlag: 0 };
      const { logits, value } = A.forward(NET, tk.ti, tk.tf, tk.ptr, cands, null);
      const k = pickCandidateIndex(logits, cfg.temp, sampleRng);
      const keep = cfg.netEval > 0;
      return { k, tk, lg: keep ? Array.from(logits) : null, value: keep ? value : 0, evalFlag: keep ? 1 : 0 };
    };
    const pushNetStep = (m, phase, res, cands) => {
      S.steps.push({
        ti: res.tk.ti, tf: res.tk.tf, ptr: res.tk.ptr,
        cands: reducedCands(cands),
        a: res.k, round: m.round, phase, lg: res.lg, value: res.value, eval: res.evalFlag,
      });
    };
    const netSetupPrep = (m, ps) => {
      m.botRehearsal = 0;
      S.st = { refreshes: 0, buys: 0, sells: 0, steps: 0 };
      S.lastScore = scoreSafe(m, ps, null);
      S.froze = false; S.fielded = new Set(); S.benched = new Set(); S.linked = new Set();
    };
    const legacyLayoutOnly = function* (m, ps) {
      const chosen = C.boardChess(ps).map(([, p]) => p);
      if (!chosen.length) return;
      const plan = yield* B.planLayoutSteps(m, ps, chosen);
      const dirOf = (uid) => (plan && plan.dirs instanceof Map ? plan.dirs.get(uid) : null) ?? 'RIGHT';
      for (const p of [...ps.board.values()]) {
        if (p && p.kind === 'token') { const i = C.freeHandIdx(ps); if (i >= 0) try { ps.move(p.uid, { area: 'hand', idx: i }); } catch { /* ignore */ } }
      }
      for (let pass = 0; pass < 3; pass++) {
        let moved = false;
        for (const p of chosen) {
          const k = plan.get(p.uid); if (!k) continue;
          const loc = ps.find(p.uid); if (!loc) continue;
          if (loc.area === 'board' && loc.key === k && (loc.piece.dir || 'RIGHT') === dirOf(p.uid)) continue;
          const [r, c] = k.split(',').map(Number);
          try {
            if (C.okR(ps.move(p.uid, { area: 'board', row: r, col: c }, dirOf(p.uid))) && loc.key !== k) moved = true;
          } catch { /* ignore */ }
        }
        if (!moved) break;
      }
      for (const p of chosen) {
        const loc = ps.find(p.uid);
        if (loc && loc.area !== 'board' && ps.deployCount < ps.deployCap) C.apply(m, ps, { act: { kind: 'field', uid: p.uid } });
      }
      try { C.autoLinks(m, ps); } catch { /* ignore */ }
      try { C.placeLinks(m, ps, frontOf); } catch { /* ignore */ }
    };
    // Same order as the Rust env: layoutOnly (built-in layout, tokens to hand, field + links) first, then the
    // placement generator replaces/keeps that layout (genPick). A generator failure leaves the built-in layout.
    const layoutOnly = function* (m, ps) {
      yield* legacyLayoutOnly(m, ps);
      if (cfg.layout?.kind !== 'genrs') return;
      const t0 = Date.now();
      try {
        const rec = genrsPick(m, ps);
        if (rec) {
          S.genrs.picks++;
          if (rec.changed) S.genrs.changed++;
          if (rec.applied) S.genrs.applied++;
          if (rec.fallback) S.genrs.fallback++;
          // Rust genPick record: [round, changed, applied, v5r gain, mode, src, fallback]
          S.picks.push([rec.round, rec.changed ? 1 : 0, rec.applied ? 1 : 0, null, 'b', rec.src ?? null, rec.fallback ?? null]);
        }
      } catch (e) {
        S.genrs.errors++; S.wrapErrs++;
        if (!S.firstErr) S.firstErr = String(e?.stack || e).slice(0, 600);
      }
      S.genrs.ms += Date.now() - t0;
    };

    const strategy = netMode
      ? defineBotStrategy({
          id: 'act2-net-teacher', base: LEGACY_BOT,
          pickBand(m, ps) { return pickPlanBand(m, ps); },
          pickCard(m, ps, cards, available) {
            const killChance = (k) => { try { return B.bountyKillChance(m, ps, k); } catch { return 0.5; } };
            const ctx = C.context(m, ps);
            const cands = C.enumerate(m, ps, ctx, 'card', { cards, available, killChance });
            if (!cands.length) return available?.[0] ?? 0;
            try {
              const res = chooseNet(m, ps, ctx, 'card', cands, S.st, S.lastScore);
              pushNetStep(m, 'card', res, cands);
              return cands[res.k].act.idx;
            } catch (e) {
              S.wrapErrs++; if (!S.firstErr) S.firstErr = String(e?.stack || e).slice(0, 600);
              return B.botPickCard(m, ps, cards, available);
            }
          },
          *prepBegin(m, ps) {
            netSetupPrep(m, ps);
            if (ps.alive) beginRound(m, ps);
            if (!ps.alive || ps.ready) return null;
            m.autoPickPersonalChoice?.(ps, 'bot');
            let steps = 0, fails = 0;
            while (steps < 160) {
              const phase = phaseOf(m, ps);
              const ctx = C.context(m, ps);
              const cands = filterModelCands(m, ps, phase, C.enumerate(m, ps, ctx, phase, extraOf()), itemKey);
              if (!cands.length) break;
              const res = chooseNet(m, ps, ctx, phase, cands, S.st, S.lastScore);
              const c = cands[res.k];
              const kind = c.act.kind;
              pushNetStep(m, phase, res, cands);
              steps++; S.st.steps++;
              if (kind === 'end') break;
              let ok = false;
              try { ok = C.apply(m, ps, c); } catch (e) { S.wrapErrs++; if (!S.firstErr) S.firstErr = String(e?.stack || e).slice(0, 600); }
              if (kind === 'skipOffer' || (!ok && phase === 'offer')) {
                if (ps.offers?.length) ps.offers.shift();
                ps.dirty?.();
              }
              if (ok) {
                if (kind === 'refresh') S.st.refreshes++;
                if (kind === 'buy') S.st.buys++;
                if (kind === 'sell') S.st.sells++;
                applyBookkeeping(m, ps, c.act);
              } else { fails++; if (fails > 12) break; }
              if (steps % 6 === 0) yield;
            }
            yield* layoutOnly(m, ps);
            return null;
          },
          *prepEnd(m, ps) {
            if (!ps.alive || ps.ready) return;
            if (ps.alive) ps._botFaHunt = m.round;
            try { B.resolveTemp(m, ps); } catch { /* none */ }
            if (ps.alive) endRound(m, ps);
            m.autoPickPersonalChoice?.(ps, 'bot');
            try { ps.setReady(true); } catch { /* ignore */ }
            yield;
          },
        })
      : defineBotStrategy({
          id: 'act2-teacher', base: LEGACY_BOT,
          pickBand(m, ps) { return pickPlanBand(m, ps); },
          pickCard(m, ps, cards, available) {
            const killChance = (k) => { try { return B.bountyKillChance(m, ps, k); } catch { return 0.5; } };
            const ctx = C.context(m, ps);
            let cands = C.enumerate(m, ps, ctx, 'card', { cards, available, killChance });
            const pick = B.botPickCard(m, ps, cards, available);
            const k = cands.findIndex((c) => c.act.idx === pick);
            if (k >= 0) {
              try { pushStep(m, ps, ctx, 'card', cands, k); } catch (e) { S.wrapErrs++; if (!S.firstErr) S.firstErr = String(e?.stack || e).slice(0, 600); }
            }
            return pick;
          },
          *prepBegin(m, ps, o) {
            m.botRehearsal = 0;
            S.live = true;
            S.st = { refreshes: 0, buys: 0, sells: 0, steps: 0 };
            S.lastScore = scoreSafe(m, ps, null);
            S.froze = false; S.fielded = new Set(); S.benched = new Set(); S.linked = new Set();
            wrapTeacher(m, ps);
            if (ps.alive) beginRound(m, ps);
            return yield* NAT_PREP.prepBegin(m, ps, o);
          },
          *prepEnd(m, ps, job) {
            if (S.live) {
              if (ps.alive) {
                try {
                  const ctx = C.context(m, ps);
                  let phase = phaseOf(m, ps);
                  let cands = filterModelCands(m, ps, phase, C.enumerate(m, ps, ctx, phase, extraOf()), itemKey);
                  let k = cands.findIndex((c) => c.act.kind === 'end' || c.act.kind === 'skipOffer');
                  if (k < 0 && phase !== 'econ') {
                    phase = 'econ';
                    cands = filterModelCands(m, ps, 'econ', C.enumerate(m, ps, ctx, 'econ', extraOf()), itemKey);
                    k = cands.findIndex((c) => c.act.kind === 'end');
                  }
                  if (k < 0) k = 0;
                  pushStep(m, ps, ctx, phase, cands, k);
                  bumpStepStats(S.st, cands[k].act.kind, true);
                } catch (e) { S.wrapErrs++; if (!S.firstErr) S.firstErr = String(e?.stack || e).slice(0, 600); }
              }
              S.live = false;
            }
            if (ps.alive) ps._botFaHunt = m.round;   // mirror the model env's ECON_NOHUNT=1 (no legacy FA item hunt)
            const ret = yield* NAT_PREP.prepEnd(m, ps, job);
            if (ps.alive) endRound(m, ps);
            try { C.autoLinks(m, ps); } catch { /* links are a model-only feature */ }
            return ret;
          },
        });

    let summary = null;
    const m = new Match({
      roomCode: 'TEACH', mode: 'solo', difficulty: data.config.modes[MODE].difficulty, modeId: MODE,
      seats: [{ seat: 0, playerId: 'ai_0', name: 'AI-1', isBot: true, connected: true }],
      seed, data, log: quiet, scheduler: new VirtualScheduler(), botRehearsal: 0, botStrategy: strategy,
      send: () => true, broadcast: () => {}, onEnd: (s) => { summary = s; },
    });
    // hidden-core branch replay: the game's own setup draw is unchanged, only the Hidden Core's leader is forced
    // (Rust env.rs SH_HC_BRANCH restores the Hidden Core round start and sets g.setup.hidden_boss_id)
    if (forcedHidden) {
      m.hiddenBossId = forcedHidden;
      if (m.gd) m.gd.hiddenBossId = forcedHidden;
    }
    try {
      const ps = m.order[0];
      m.mapFeatUnknown = !SV.standardStageView(stageOf(m, ps));
      if (ps) {
        if (ps.autoPickPersonalChoice === undefined) m.autoPickPersonalChoice = () => {}
        try { m.autoPickPersonalChoice?.(ps, 'bot'); } catch { /* info check picks at phase entry */ }
        const res = checkLoadout(LOADOUT, (id) => (ps.gd || m.gd).chess(id));
        if (res && res.ok) ps.loadout = Object.freeze(Object.fromEntries(Object.entries(res.loadout).map(([id, e]) => [id, Object.freeze({ skill: e.skill, module: e.module ?? null })])));
        // ECON_POTENTIAL=1 / ECON_CULTIVATE=6=3,*=0, same as fork-training act2 env + botAlphaArk setup
        const rar = new Map();
        for (const r of Object.values(data.chess || {})) if (r && typeof r.charId === 'string' && Number.isInteger(r.rarity)) rar.set(r.charId, r.rarity);
        const dops = data.backups?.diy?.operators || {};
        for (const c of (data.backups?.diy?.ownedPool || [])) if (typeof c === 'string' && !rar.has(c)) rar.set(c, dops[c]?.rarity ?? null);
        const cult = { 6: 3, '*': 0 };
        ps.ops = Object.freeze(Object.fromEntries([...rar.keys()].sort().map((c) => {
          const e = { potential: 1 };
          const cv = cult[rar.get(c)] ?? cult['*']; if (Number.isInteger(cv)) e.cultivate = cv;
          return [c, Object.freeze(e)];
        })));
      }
      m.start();
      await runMatch(m, () => summary != null, { maxSteps: 5e6 });
      m._act2Lend = m.order[0] ? lineupJson(m.order[0]) : null;
    } finally {
      try { m.dispose(); } catch { /* ignore */ }
    }

    // rule teacher: sample the current net's logits/value on a few multi-candidate steps (Python parity check, not BC
    // labels). the net teacher already stored its decision logits/value on multi-candidate steps when --net-eval > 0.
    if (!netMode) {
      const multi = [];
      for (let i = 0; i < S.steps.length; i++) if (S.steps[i].cands.length > 1) multi.push(i);
      const nEval = Math.min(cfg.netEval, multi.length);
      const evalIdx = [];
      for (let j = 0; j < nEval; j++) evalIdx.push(multi[Math.floor((j + 0.5) * multi.length / nEval)]);
      for (const i of evalIdx) {
        const s = S.steps[i];
        const { logits, value } = A.forward(NET, s.ti, s.tf, s.ptr, s.cands, null);
        s.lg = Array.from(logits); s.value = value; s.eval = 1;
      }
    }

    const ps = m.order[0];
    const gd = ps?.gd || m.gd;
    const real = buildTeacherReal({
      summary, m, ps, gd, sh: m._act2Share || {}, lpRows: m._act2Lp || [], picks: S.picks,
      pickMs: S.genrs.ms, l14: m._act2L14 ?? null, lend: m._act2Lend ?? null,
    });
    return { seed, S, m, ps, gd, real, errors: errors.splice(0) };
  }

  async function collectOne(seed) {
    const primary = await runOne(seed, null);
    const { S, m, ps, gd, real: primaryReal } = primary;
    const hiddenIds = typeof gd?.bossWeights === 'function' ? gd.bossWeights(true).map((x) => (Array.isArray(x) ? x[0] : x.id)) : [];
    const plan = S.hiddenStart != null && m.hiddenBossId
      ? hiddenBranchPlan(process.env.SH_HC_BRANCH, seed, m.hiddenBossId, hiddenIds)
      : null;
    const primSteps = S.steps.slice();
    const combined = primSteps.slice();
    const primK = primSteps.reduce((a, s) => a + s.cands.length, 0);
    const br = plan ? { nT: S.hiddenStart, hc0: plan.hc0, w0: plan.w0, x: [] } : null;
    if (plan && plan.extra.length) {
      for (const ex of plan.extra) {
        const brRun = await runOne(seed, ex.hc);
        if (brRun.S.hiddenStart == null) continue;
        const steps = brRun.S.steps.slice(brRun.S.hiddenStart);
        const k = steps.reduce((a, s) => a + s.cands.length, 0);
        const start = combined.length;
        const kstart = primK + br.x.reduce((a, b) => a + b.k, 0);
        combined.push(...steps);
        br.x.push({
          hc: ex.hc, w: ex.w, start, kstart, n: steps.length, k, real: brRun.real,
        });
      }
      if (!br.x.length) { /* no extra branch reached the hidden round: keep the single path */ }
    }
    const arrays = packTeacherSteps(combined, C.DYN);
    const primArrays = { N: primSteps.length, K: primK, T: primSteps.reduce((a, s) => a + s.ti.length / TI, 0) };
    const layout = { kind: cfg.layout?.kind || 'legacy', genrs: cfg.layout?.genrs ? path.basename(cfg.layout.genrs) : null, ...S.genrs };
    const game = {
      seed, teacher: cfg.teacher, band: ps?.bandId || null, rounds: m.round, stageId: m.stageId || null, bossId: m.bossId || null,
      core: m.coreBondPicked, n: primArrays.N, k: primArrays.K, t: primArrays.T,
      layout,
      real: primaryReal, dead: primaryReal?.dead ?? null, round: m.round, lp: ps?.lp, lvl: ps?.shop?.level,
      unmatched: { ...S.unmatched }, unmatchedEx: S.unmatchedEx, nonModel: { ...S.nonModel }, nonModelEx: S.nonModelEx,
      wrapErrs: S.wrapErrs, firstErr: S.firstErr, errors: primary.errors,
    };
    if (br) game.br = br;
    return { seed, arrays, game };
  }

  parentPort.on('message', async (t) => {
    try { const res = await collectOne(t.seed); res.idx = t.idx; parentPort.postMessage({ ok: true, res }); }
    catch (e) { parentPort.postMessage({ ok: false, res: { seed: t.seed, idx: t.idx, err: String(e?.stack || e).slice(0, 1500) } }); }
  });
  parentPort.postMessage({ ready: true });
}

/** CLI entry point (also called by the tools/alphaark/act2-teacher.mjs compatibility shim). */
export async function runAct2TeacherCli(argv = process.argv.slice(2)) {
  const opts = parseArgs(argv);
  const version = 'act2autochess';
  const paths = act2TeacherPaths({ alphaarkRoot: opts.alphaark || process.env.ALPHAARK_ROOT || VENDORED_ALPHAARK_ROOT, outRoot: opts['out-root'] || null, out: opts.out || null, net: opts.net || null });
  if (!fs.existsSync(path.join(paths.repo, 'server', 'match', 'Match.js')) || !fs.existsSync(path.join(paths.repo, 'data', 'config.json'))) {
    throw new Error(`staging repo not prepared at ${paths.repo}; run "node training/tools/fork-training.mjs prepare --version ${version}" first`);
  }
  // refuse a stale staging snapshot (old tokenizer/sidecar code or missing act2 aliases) before spending games on it
  assertStagingFresh(paths.repo, { version });
  const dataIssues = stagingDataIssues(paths.repo, version);
  if (dataIssues.length) {
    throw new Error(`staging data at ${paths.repo} is stale: ${dataIssues.join('; ')}; run "node training/tools/fork-training.mjs prepare --version ${version}" first`);
  }
  const tables = stageAct2EconTables(paths, { refresh: !!opts['refresh-tables'] });
  if (!opts.quiet) console.error(`[act2-teacher] staging econ tables: ${tables.staged ? 'copied' : 'present'} -> ${paths.stagedEcon}`);
  if (!fs.existsSync(paths.net + '.json') || !fs.existsSync(paths.net)) throw new Error(`net not found: ${paths.net}(.json)`);

  const teacherRaw = String(opts.teacher ?? 'rule').toLowerCase();
  const teacher = teacherRaw === 'legacy' ? 'rule' : teacherRaw;
  if (teacher !== 'rule' && teacher !== 'net') throw new Error(`--teacher must be rule or net (got ${opts.teacher})`);
  const layout = resolveTeacherLayout(opts, paths, teacher);
  if (!opts.quiet) console.error(`[act2-teacher] layout: ${layout.kind}${layout.kind === 'genrs' ? ` (${path.basename(layout.genrs)} via ${path.basename(layout.shGen)})` : ''}`);
  let temp = Math.max(0, Number(opts.temp ?? 0) || 0);
  if (opts.greedy) temp = 0;
  if (!Number.isFinite(temp)) throw new Error(`--temp must be a finite number (got ${opts.temp})`);
  const games = Math.max(1, Number(opts.games ?? 4) || 4);
  const seed0 = Number(opts.seed ?? 9500000) || 9500000;
  const jobs = Math.max(1, Math.min(games, Number(opts.jobs ?? 1) || 1));
  const env = { ...ACT2_TEACHER_ENV, SP_REPO: paths.repo };
  if (opts['no-hc-branch']) delete env.SH_HC_BRANCH;
  if (opts['hc-branch'] !== undefined) {
    const spec = String(opts['hc-branch']).trim();
    if (/^(off|none|0|false|single)$/i.test(spec)) delete env.SH_HC_BRANCH; else env.SH_HC_BRANCH = spec;
  }
  const cfg = {
    repo: paths.repo, stagedEcon: paths.stagedEcon, netPath: paths.net, mode: 'mode_single_20', band: 'band_amiya',
    teacher, temp, layout,
    netEval: Math.max(0, Number(opts['net-eval'] ?? 32) || 0), env,
  };
  if (!opts.quiet) console.error(`[act2-teacher] hidden-core branches: ${env.SH_HC_BRANCH || 'off'}`);
  fs.mkdirSync(paths.teacherDir, { recursive: true });
  const t0 = Date.now();
  const tasks = Array.from({ length: games }, (_, i) => ({ seed: seed0 + i }));
  const results = new Array(games).fill(null);
  let next = 0, done = 0, alive = 0, fatal = null;
  await new Promise((resolve) => {
    let settled = false;
    const finish = () => { if (!settled) { settled = true; resolve(); } };
    alive = Math.min(jobs, tasks.length);
    for (let w = 0; w < alive; w++) {
      const worker = new Worker(new URL(import.meta.url), { workerData: { cfg } });
      const feed = () => { if (next >= tasks.length) { worker.terminate(); if (--alive === 0) finish(); return; } const i = next++; worker.postMessage({ ...tasks[i], idx: i }); };
      worker.on('message', (msg) => {
        if (msg.ready) return feed();
        if (msg.ok) {
          const r = msg.res;
          results[r.idx] = r;
          done++;
          if (!opts.quiet) process.stderr.write(`[act2-teacher] ${done}/${tasks.length} seed ${r.seed}: steps ${r.arrays.N}, cands ${r.arrays.K}, tokens ${r.arrays.T}, rounds ${r.game.rounds}${r.game.real?.win ? ' win' : ''}\n`);
        } else {
          results[msg.res.idx] = { seed: msg.res.seed, err: msg.res.err, arrays: null, game: { seed: msg.res.seed, err: msg.res.err, n: 0, k: 0, t: 0 } };
          done++;
          if (!opts.quiet) process.stderr.write(`[act2-teacher] ${done}/${tasks.length} seed ${msg.res.seed}: ERROR ${msg.res.err.split('\n')[0]}\n`);
        }
        feed();
      });
      worker.on('error', (e) => { fatal = fatal || e; console.error('worker error', e); if (--alive === 0) finish(); });
    }
  });
  if (fatal) throw fatal;

  const ok = results.filter((r) => r && r.arrays);
  const packed = concatPacked(ok.map((r) => r.arrays), ACT2_DYN);
  const gameRows = [];
  let nOff = 0, kOff = 0;
  for (const r of results) {
    if (!r) continue;
    const g = r.game || { seed: r.seed, err: r.err };
    if (r.arrays) {
      const row = { ...g, start: nOff, kstart: kOff };
      if (g.br) row.br = { ...g.br, x: g.br.x.map((x) => ({ ...x, start: x.start + nOff, kstart: x.kstart + kOff })) };
      gameRows.push(row);
      nOff += r.arrays.N; kOff += r.arrays.K;
    } else gameRows.push({ ...g, start: nOff, kstart: kOff, n: 0, k: 0, t: 0 });
  }
  const outDir = paths.teacherDir;
  const files = {
    'tn.u8': packed.tn, 'ti.i16': packed.ti, 'cp.i16': packed.cp, 'kc.i32': packed.kc, 'ct.u8': packed.ct,
    'cA.u16': packed.cA, 'cB.u16': packed.cB, 'cI.u16': packed.cI, 'cY.u8': packed.cY,
    'a.i16': packed.a, 'round.i16': packed.round, 'phase.u8': packed.phase, 'lg.f32': packed.lg,
    'value.f32': packed.value, 'eval.u8': packed.eval,
  };
  for (const [name, arr] of Object.entries(files)) writeTyped(path.join(outDir, name), arr);
  writeF16(path.join(outDir, 'tf.f16'), packed.tf);
  writeF16(path.join(outDir, 'cd.f16'), packed.cd);
  const tok = {
    kind: 'act2-teacher', version, TI, TF, T: packed.T, N: packed.N, K: packed.K, DYN: ACT2_DYN, ext: 0, ban: 0, diy: 0, pool: 0,
    teacher: cfg.teacher, temp: cfg.temp, layout: { kind: layout.kind, genrs: layout.genrs },
    net: paths.net, env: cfg.env, wrote: 'teach', files: Object.keys(files).concat(['tf.f16', 'cd.f16']),
  };
  fs.writeFileSync(path.join(outDir, 'tok.json'), JSON.stringify(tok, null, 2));
  const gamesDoc = { N: packed.N, K: packed.K, DYN: tok.DYN, T: packed.T, mode: cfg.mode, band: cfg.band, version, teacher: cfg.teacher, temp: cfg.temp, layout: { kind: layout.kind, genrs: layout.genrs }, net: paths.net, games: gameRows };
  fs.writeFileSync(path.join(outDir, 'games.json'), JSON.stringify(gamesDoc, null, 2));

  const hist = {};
  let multi = 0, k0 = 0;
  for (let i = 0; i < packed.N; i++) {
    const kc = packed.kc[i];
    if (kc > 1) multi++;
    const t = packed.ct[k0 + packed.a[i]];
    hist[t] = (hist[t] || 0) + 1;
    k0 += kc;
  }
  const unmatched = {};
  const nonModel = {};
  let lateSteps = 0, winSteps = 0, winGames = 0;
  for (const g of gameRows) {
    for (const [k, v] of Object.entries(g.unmatched || {})) unmatched[k] = (unmatched[k] || 0) + v;
    for (const [k, v] of Object.entries(g.nonModel || {})) nonModel[k] = (nonModel[k] || 0) + v;
    if (g.real?.win) winGames++;
  }
  {
    let off = 0;
    for (const g of gameRows) {
      const n = Number(g.n || 0);
      for (let i = off; i < off + n; i++) { if (packed.round[i] >= 10) lateSteps++; if (g.real?.win) winSteps++; }
      off += n;
    }
  }
  const summary = {
    out: outDir, version, teacher: cfg.teacher, temp: cfg.temp, layout: layout.kind, games: tasks.length, errors: results.filter((r) => !r || !r.arrays).length,
    N: packed.N, multiSteps: multi, K: packed.K, T: packed.T, netEval: packed.eval.reduce((a, b) => a + b, 0),
    actionTypes: hist, unmatched, nonModel, lateSteps, winSteps, winGames, sec: Math.round((Date.now() - t0) / 1000),
  };
  console.log(JSON.stringify(summary));
}

if (isMainThread && process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await runAct2TeacherCli();

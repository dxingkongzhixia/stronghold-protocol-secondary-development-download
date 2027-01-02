// AlphaArk economy policy adapter (vendored from Archettto/alpha-ark v0.3.1, training/demo/upeval_ai.mjs, GPL-3.0-or-later;
// the model weights are CC BY-NC 4.0). It runs the pure-JS attention net over the official 规程 V3_1_1 data (solo
// mode_single_20, band 复奏) or the default 盟约 act2autochess data (solo mode_single_abyss, band 阿米娅, no DIY flow), and
// keeps every other seat / version on the legacy bot.
//
// Differences from the upstream adapter, for this fork:
//   - core-bond group choice: this fork has no pickBotBondGroup / applyBondGroup, it settles m.coreBondGroups through
//     m.ensureCoreBond -> applyCoreBondChoice (phases.js). setup() installs an ensureCoreBond that evaluates both groups
//     with the net (the bans of each group applied only while measuring) and completes the choice with applyCoreBondChoice.
//   - 选择自编: this fork picks the tier-5/6 slots through ps.diy + CUSTOM_CHECK (defaultCustomPicks / finishCustomCheck)
//     instead of upstream _diyChoice / _applyDiyBring. customSlotsOf() lazily runs the net's bring once the core group
//     is settled; finishCustomCheck is wrapped to stock the brought slots. act2autochess trains without DIY (ECON_DIY=0)
//     and skips this flow entirely.
//   - placement: the serve_gen HTTP sidecar uses the same synchronous helper thread; SP_ALPHAARK_GEN_RS=<bundle> runs the
//     pure-JS generator in a worker thread instead (lazy, once, no Python/HTTP, no main-thread block); without either the
//     legacy layout (planLayoutSteps) is the only layout pass.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Worker, MessageChannel, receiveMessageOnPort } from 'node:worker_threads';
import { alphaarkTokenizerView, standardBoardTransform, standardStageView, standardWaveView } from '../../shared/alphaarkStandardView.js';
import { versionOfData } from '../../shared/versions.js';
import { GenClient } from '../ai/alphaark/gen/genClient.js';

const HERE = fileURLToPath(new URL('.', import.meta.url));
export const REPO = path.resolve(HERE, '../..');
const ACT2 = 'act2autochess';
/** The tracked act2-localized econ tables (built by training/tables/versions/act2autochess/build_act2_econ.mjs, same schema as versions/v3_1_1). */
export const ACT2_ECON_TABLES = path.join(REPO, 'training', 'tables', 'versions', ACT2);
/** V3_1's localized tables live under versions/v3_1 (the version.mjs base fallback still points at the upstream root). */
export const V31_ECON_TABLES = path.join(REPO, 'server', 'ai', 'alphaark', 'econ', 'versions', 'v3_1');
const BANDS = Object.freeze({ [ACT2]: 'band_amiya' });
const DEFAULT_BAND = 'band_bonus';
/** Local aligned checkpoints, one per official version (weights are external / gitignored under training/models/). */
export const ALPHAARK_MODELS = Object.freeze({
  [ACT2]: path.join(REPO, 'training', 'models', 'aligned', 'act2autochess'),
  'act3autochess@V3_1': path.join(REPO, 'training', 'models', 'aligned', 'act3autochess-v3_1'),
  'act3autochess@V3_1_1': path.join(REPO, 'training', 'models', 'aligned', 'act3autochess-v3_1_1'),
});
const MODEL_ENV_KEYS = Object.freeze({
  [ACT2]: ['SP_ALPHAARK_NET_ACT2', 'SP_ALPHAARK_NET', 'UPEVAL_NET'],
  'act3autochess@V3_1': ['SP_ALPHAARK_NET_V3_1', 'SP_ALPHAARK_NET_V31', 'SP_ALPHAARK_NET', 'UPEVAL_NET'],
  'act3autochess@V3_1_1': ['SP_ALPHAARK_NET_V3_1_1', 'SP_ALPHAARK_NET_V311', 'SP_ALPHAARK_NET', 'UPEVAL_NET'],
});
/** The URL path where the host browser fetches the attention nets (server/http/static.js). */
export const ALPHAARK_MODEL_URL_BASE = '/alphaark/model';
/**
 * The attention nets the host's browser may fetch (docs/BOT-STRATEGIES.md §10): per data version whose spec (.json)
 * and f32 weights exist, its URLs and a size–mtime tag. Empty when no weights are installed (the server's own net
 * still runs the forwards then).
 * @returns {Record<string, { path: string, url: string, jsonUrl: string, tag: string }>}
 */
export function alphaArkModelBundles(env = process.env) {
  const out = {};
  for (const version of Object.keys(ALPHAARK_MODELS)) {
    const file = alphaArkModelForVersion(version, env);
    if (!alphaArkModelAvailable(file)) continue;
    try {
      const a = fs.statSync(file), b = fs.statSync(file + '.json');
      const tag = `${a.size.toString(36)}-${Math.floor(a.mtimeMs).toString(36)}-${b.size.toString(36)}-${Math.floor(b.mtimeMs).toString(36)}`;
      const slug = version.replace(/[^a-z0-9]+/gi, '-').toLowerCase();
      const url = `${ALPHAARK_MODEL_URL_BASE}/${slug}.${tag}.bin`;
      out[version] = { path: file, url, jsonUrl: url.replace(/\.bin$/, '.json'), tag };
    } catch { /* not readable: no browser model for this version */ }
  }
  return out;
}

/** Is the auto-selected AlphaArk bot enabled for player rooms when no explicit non-alpha strategy was chosen? */
export function alphaArkAutoEnabled(env = process.env) {
  const flag = String(env.SP_ALPHAARK_AUTO ?? '').trim().toLowerCase();
  if (flag === '0' || flag === 'false' || flag === 'off') return false;
  if (flag === '1' || flag === 'true' || flag === 'on') return true;
  const sel = env.SP_BOT_STRATEGY;
  return !sel || sel === 'alpha-ark';
}
/** The local checkpoint prefix a data version uses (empty/unknown version returns null). */
export function alphaArkModelForVersion(version, env = process.env) {
  for (const key of MODEL_ENV_KEYS[version] || []) if (env[key]) return env[key];
  return ALPHAARK_MODELS[version] || null;
}
/** True when both the f32 weight file and its .json spec exist. */
export function alphaArkModelAvailable(model) {
  return typeof model === 'string' && model.length > 0 && fs.existsSync(model) && fs.existsSync(model + '.json');
}
/**
 * The in-process placement generator bundle (SP_ALPHAARK_GEN_RS) for a bot: opts.genRs when given (null/'' disables),
 * else the environment. When set it takes precedence over genPorts (HTTP sidecar).
 */
export function genRsPathOf(opts = {}, env = process.env) {
  if (opts && opts.genRs !== undefined) return opts.genRs ? String(opts.genRs) : null;
  const p = String(env.SP_ALPHAARK_GEN_RS || '').trim();
  return p || null;
}
// One placement worker per bundle path per process: bots in a match (and successive matches on the same long-lived
// match host) share it instead of each spawning a 9.5 MB worker thread; requests serialize through that one worker,
// so two bots prepping at once no longer occupy both cores of a small server. Idle workers are unref'd by GenClient.
const sharedGenClients = new Map();
function sharedGenClient(genRs) {
  const key = path.resolve(String(genRs));
  let c = sharedGenClients.get(key);
  if (!c || c.failed || c.disposed) {
    c = new GenClient(key);
    sharedGenClients.set(key, c);
  }
  return c;
}
const preparedAlphaArk = new Map();
// Multiple startup paths can ask for the same version at once (for example a main
// server warm-up and a host creation). Share that load instead of reading the
// model and constructing the network twice.
const preparingAlphaArk = new Map();
/**
 * Load (once per version per process) the AlphaArk strategy of a data set and its aligned model. A missing checkpoint
 * or a load failure is logged and returns null, so a room falls back to the legacy bot instead of failing to start.
 * One data version per process: the main server serves act2 (default data), each official version runs in its own host.
 * @param {{ data: any, log?: { warn?: Function, info?: Function, error?: Function }, model?: string, env?: NodeJS.ProcessEnv }} opts
 */
export async function prepareAlphaArkBot({ data, log = console, model = null, env = process.env } = {}) {
  const version = versionOfData(data);
  if (preparedAlphaArk.has(version)) return preparedAlphaArk.get(version);
  if (!alphaArkAutoEnabled(env)) return null;
  if (preparingAlphaArk.has(version)) return preparingAlphaArk.get(version);
  const pending = prepareAlphaArkBotOnce({ data, log, model, env, version });
  preparingAlphaArk.set(version, pending);
  try { return await pending; } finally { preparingAlphaArk.delete(version); }
}

async function prepareAlphaArkBotOnce({ data, log, model, env, version }) {
  const resolved = model || alphaArkModelForVersion(version, env);
  if (!alphaArkModelAvailable(resolved)) {
    log?.warn?.(`[alphaark] ${version}: no aligned model at ${resolved || '(unmapped)'} (weights are external); using legacy bot`);
    return null;
  }
  try {
    const genPorts = String(env.SP_ALPHAARK_GEN_PORTS || env.UPEVAL_GEN_PORTS || '').split(',').map((x) => +x.trim()).filter((x) => Number.isInteger(x) && x > 0);
    const ai = await makeAlphaArkBot({
      data, model: resolved, genPorts, log,
      genRs: String(env.SP_ALPHAARK_GEN_RS || '').trim() || null,
      potential: /^[1-6]$/.test(env.ECON_POTENTIAL || '') ? +env.ECON_POTENTIAL : 1,
      cultivate: /^([1-6*]=[0-3])(,[1-6*]=[0-3])*$/.test(env.ECON_CULTIVATE || '') ? Object.fromEntries(env.ECON_CULTIVATE.split(',').map((x) => x.split('=')).map(([k, v]) => [k, +v])) : { 6: 3, '*': 0 },
      coreChoice: env.UPEVAL_CORE === 'off' ? 'off' : 'model',
      autosell: env.UPEVAL_AUTOSELL === '1',
    });
    preparedAlphaArk.set(version, ai);
    log?.info?.(`[alphaark] ${version}: model ${resolved}`);
    return ai;
  } catch (e) {
    log?.warn?.(`[alphaark] ${version}: load failed (${e?.message || e}); using legacy bot`);
    return null;
  }
}
/** The prepared AlphaArk bot for a data set, or null when auto AlphaArk is off / unavailable in this process. */
export function alphaArkForData(data, env = process.env) {
  if (!alphaArkAutoEnabled(env)) return null;
  return preparedAlphaArk.get(versionOfData(data)) || null;
}
/** Attach a prepared AlphaArk bot to a constructed match: bot seats use its strategy and get its setup hooks. */
export function attachAlphaArkToMatch(match, ai) {
  if (!match || !ai) return false;
  if (match.bot && match.bot.id !== 'alpha-ark' && match.bot.id !== 'legacy') return false;
  match.bot = ai.strategy;
  for (const ps of match.order || []) {
    if (!ps?.isBot) continue;
    try { ai.setup(match, ps); } catch { /* keep the legacy-safe strategy */ }
  }
  return true;
}
const DIRS = ['RIGHT', 'UP', 'DOWN', 'LEFT'];
const ENV_DEFAULTS = Object.freeze({
  ECON_VERSION: 'act3autochess@V3_1_1',
  ECON_MODE: 'mode_single_20',
  ECON_MORPHFEAT: '1',
  ECON_NO_ITEM_SELL: '1',
  ECON_OFFER_WAIT: '1',
  SH_ITEM_ROW: '1',
  ECON_OFFER_FEAT: '1',
  ECON_MERGE_FEAT: '1',
  ECON_DIY_TIERS: '5',
  SH_MAP_FEAT: '1',
  SH_POOL_FEAT: '0',
  ECON_POTENTIAL: '1',
  ECON_CULTIVATE: '6=3,*=0',
  SP_REPO: REPO,
});

/**
 * The AlphaArk inference profile of one data set: the econ version / table root its net was trained on, the band it plays
 * and whether the fork's DIY (选择干员) flow applies. act2autochess (default data, no config.version.id) plays band_amiya
 * with ECON_DIY=0 and the tracked act2-localized tables; regulation versions keep their own version id, band_bonus and DIY.
 * @param {{ config?: { version?: { id?: unknown } } } | null | undefined} data
 */
export function alphaArkProfile(data) {
  const version = versionOfData(data);
  const act2 = version === ACT2;
  return {
    version,
    econVersion: version,
    band: act2 ? BANDS[ACT2] : DEFAULT_BAND,
    diy: !act2,
    tablesDir: act2 ? ACT2_ECON_TABLES : (version === 'act3autochess@V3_1' ? V31_ECON_TABLES : null),
    env: act2
      ? { ...ENV_DEFAULTS, ECON_VERSION: version, ECON_DIY: '0' }
      : { ...ENV_DEFAULTS, ECON_VERSION: version },
  };
}

let appliedTablesDir = null;
let appliedAct2Diy = false;

/**
 * Set the net's player-side switches before the vendored econ modules load. Without a profile this only fills the legacy
 * V3_1_1 defaults (explicit caller values win); with a profile it pins ECON_VERSION (and the act2 table root / ECON_DIY)
 * to the data version because the loaded tables and network must match the data, while the feature switches stay defaults.
 * @param {ReturnType<typeof alphaArkProfile> | null} [profile]
 */
export function ensureAlphaArkEnv(profile = null) {
  if (!profile) {
    for (const [k, v] of Object.entries(ENV_DEFAULTS)) if (process.env[k] === undefined || process.env[k] === '') process.env[k] = v;
    process.env.SP_REPO = REPO;
    return;
  }
  for (const [k, v] of Object.entries(profile.env || ENV_DEFAULTS)) {
    if (k === 'ECON_VERSION' || k === 'ECON_DIY') process.env[k] = v;
    else if (process.env[k] === undefined || process.env[k] === '') process.env[k] = v;
  }
  if (profile.diy) {
    if (appliedAct2Diy && process.env.ECON_DIY === '0') delete process.env.ECON_DIY;
    appliedAct2Diy = false;
  } else {
    process.env.ECON_DIY = '0';
    appliedAct2Diy = true;
  }
  if (profile.tablesDir) {
    const cur = process.env.ECON_TABLES_DIR;
    if (!cur || cur === appliedTablesDir) {
      process.env.ECON_TABLES_DIR = profile.tablesDir;
      appliedTablesDir = profile.tablesDir;
    } else appliedTablesDir = null;
  } else if (appliedTablesDir && process.env.ECON_TABLES_DIR === appliedTablesDir) {
    delete process.env.ECON_TABLES_DIR;
    appliedTablesDir = null;
  }
  process.env.SP_REPO = REPO;
}

const helperBox = { value: null };
const HELPER = `
const { workerData } = require('node:worker_threads'); const http = require('node:' + 'http');
const { sab, port } = workerData; const flag = new Int32Array(sab);
const done = (s) => { port.postMessage(s); Atomics.store(flag, 0, 1); Atomics.notify(flag, 0); };
port.on('message', ({ p, body }) => {
  const req = http.request({ host: '127.0.0.1', port: p, method: 'POST', path: '/', headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) } }, (res) => {
    const chunks = []; res.on('data', (c) => chunks.push(c)); res.on('end', () => done(Buffer.concat(chunks).toString()));
  });
  req.on('error', (e) => done(JSON.stringify({ error: 'http: ' + String(e) })));
  req.end(body);
});`;
function postSync(port, body) {
  if (!helperBox.value) {
    const sab = new SharedArrayBuffer(4); const { port1, port2 } = new MessageChannel();
    const w = new Worker(HELPER, { eval: true, workerData: { sab, port: port2 }, transferList: [port2] }); w.unref();
    helperBox.value = { flag: new Int32Array(sab), port: port1 };
  }
  Atomics.store(helperBox.value.flag, 0, 0);
  helperBox.value.port.postMessage({ p: port, body });
  for (;;) {
    Atomics.wait(helperBox.value.flag, 0, 0, 1000);
    const m = receiveMessageOnPort(helperBox.value.port);
    if (m) return m.message;
  }
}

/**
 * Build the AlphaArk strategy over one process-wide data set (call after getData/getVersionData has installed the data:
 * the default 盟约 act2autochess or a 规程 version such as V3_1_1).
 * @param {{ data: any, model: string, genPorts?: number[], genRs?: string|null, genMode?: string|null, genK?: number|null, autosell?: boolean,
 *   coreChoice?: 'model'|'off', potential?: number|null, cultivate?: Record<string, number>|null, logSteps?: boolean,
 *   log?: { info?: Function, warn?: Function, error?: Function } | null }} opts
 */
export async function makeAlphaArkBot(opts) {
  const { data } = opts;
  const profile = alphaArkProfile(data);
  if (profile.tablesDir && !fs.existsSync(path.join(profile.tablesDir, 'full/vocab.json'))) {
    throw new Error(`alpha-ark: missing ${profile.econVersion} econ tables at ${profile.tablesDir}`);
  }
  const resolvedModel = opts.model || alphaArkModelForVersion(profile.version);
  if (!resolvedModel) throw new Error(`alpha-ark: no model configured for ${profile.version}`);
  ensureAlphaArkEnv(profile);
  const band = process.env.UPEVAL_BAND || profile.band;
  const R = (p) => pathToFileURL(`${REPO}/${p}`).href;
  const E = (p) => new URL(`../ai/alphaark/econ/${p}`, import.meta.url).href;
  const { defineBotStrategy, LEGACY_BOT } = await import(R('server/match/botStrategyContract.js'));
  const B = await import(R('server/match/bot.js'));
  const { frontOf } = await import(R('server/sim/dir.js'));
  const { checkLoadout } = await import(R('shared/protocol.js'));
  const { itemKey } = await import(R('server/match/gamedata.js'));
  const C = await import(E('full/cands.mjs'));
  const A = await import(E('full/attn/attn.mjs'));
  const { makeDiy } = await import(E('full/diy.mjs'));
  const { econPath, VERSION } = await import(E('version.mjs'));
  const { scoreLineup } = await import(E('score7.mjs'));
  if (VERSION !== profile.econVersion) throw new Error(`alpha-ark: econ modules loaded with ECON_VERSION ${VERSION} ≠ data ${profile.version} (needs ${profile.econVersion}; one data version per process)`);
  if (!C.MORPH) throw new Error('alpha-ark: the T5 nets read 92 dyn columns — set ECON_MORPHFEAT=1');
  const V = C.vocab(data);
  const NET = A.loadAttn(resolvedModel);
  if (!!NET.pool !== (process.env.SH_POOL_FEAT === '1')) throw new Error(`alpha-ark: the net ${NET.pool ? 'reads' : 'has no'} pool_emb — set SH_POOL_FEAT=${NET.pool ? 1 : 0}`);
  const TOK = await A.makeTokenizer({ REPO, C, V });
  // V3_1's data ships fewer DIY-pool operators than V3_1_1 (no 缪尔赛思); filter the default pool to the operators
  // this data actually offers so makeDiy's strict pool validation passes (mirrors training/tools/fork-training.mjs).
  let diyOpts = {};
  if (profile.diy && profile.version === 'act3autochess@V3_1') {
    const DM = await import(E('full/diy.mjs'));
    const cfg = DM.loadPoolConfig();
    if (cfg) {
      const allowed = new Set([...(data.backups?.diy?.ownedPool || []), ...Object.keys(data.backups?.diy?.operators || {})]);
      for (const list of Object.values(data.backups?.diy?.prototypes || {})) for (const c of list || []) allowed.add(c);
      diyOpts = { pool: { file: cfg.file, entries: cfg.entries.filter((e) => allowed.has(e.charId)) } };
    } else diyOpts = { pool: null };
  }
  const DIYM = profile.diy ? await makeDiy({ REPO, data, ...diyOpts }) : null;
  const LOADOUT = JSON.parse(fs.readFileSync(econPath('loadout.json'), 'utf8'));
  const NO_ITEM_SELL = process.env.ECON_NO_ITEM_SELL === '1';
  const OFFER_WAIT = process.env.ECON_OFFER_WAIT === '1';
  const GEN_PORTS = Array.isArray(opts.genPorts) ? opts.genPorts.filter((x) => Number.isInteger(x) && x > 0) : [];
  const GEN_RS = genRsPathOf(opts);
  // worker-backed generator: spawned lazily on the first prep, bundle loaded once in the worker, idle-unref'd
  const getGenClient = () => sharedGenClient(GEN_RS);
  const cfg = {
    net: resolvedModel, genPorts: GEN_PORTS, genRs: GEN_RS, genMode: opts.genMode ?? null, genK: opts.genK ?? null, autosell: !!opts.autosell,
    coreChoice: opts.coreChoice ?? 'model', potential: opts.potential ?? null, cultivate: opts.cultivate ?? null, logSteps: !!opts.logSteps,
  };
  const botLog = opts.log || null;
  const PERF_LOG = process.env.SP_PERF_LOG === '1'; // opt-in: one compact prep-timing line per bot prep
  let dumpN = 0;
  const DUMP = process.env.UPEVAL_DUMP ? (m, phase, tk, cands, logits, value) => { if (dumpN++ % 100 === 0) fs.appendFileSync(process.env.UPEVAL_DUMP, JSON.stringify({ seed: m.seed, r: m.round, phase, ti: [...tk.ti], tf: [...tk.tf], tp: tk.tp && [...tk.tp], ptr: tk.ptr, c: cands.map((c) => [c.t, c.A || 0, c.B || 0, c.I || 0, c.Y || 0, [...c.dyn]]), logits: [...logits], value }) + '\n'); } : null;
  const tryDo = (f) => { try { return C.okR(f()); } catch { return false; } };
  const enemiesOf = (wave) => (wave?.spawns || []).reduce((s, sp) => s + (sp.count || 1), 0);
  const scoreNow = (m, ps) => scoreLineup(ps.gd || m.gd, ps, { round: m.round, enemies: enemiesOf(m.wave || m.bossGroupOf?.(ps)?.wave), bossId: m.bossId, breakdown: false });

  // ---- fork native 36×55 V3_1_1 ↔ AlphaArk standard 19×21 staging view (shared/alphaarkStandardView.js)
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
    const view = standardStageView(stage);
    if (!view) return null;
    const field = typeof m.deployFieldOf === 'function' ? m.deployFieldOf(ps) : 'normal';
    const region = regionOf(m, ps, field);
    const tx = standardBoardTransform(stage, { field, region });
    if (!tx) return null;
    return { stage, view, field, region, tx };
  }
  function tokensOf(m, ps, ctx, st, phase, score, cands) {
    const sc = standardContext(m, ps);
    if (!sc) return TOK(m, ps, ctx, st, phase, score, cands);
    const tv = alphaarkTokenizerView({ m, ps, stage: sc.view, stageId: m.stageId, transform: sc.tx });
    return TOK(tv.m, tv.ps, ctx, st, phase, score, cands);
  }

  const S0 = () => ({ st: { refreshes: 0, buys: 0, sells: 0, steps: 0 }, lastScore: null, steps: [], rounds: [], prep: null, core: null, diy: null, errs: [] });
  const stateOf = (ps) => (ps._up ??= S0());

  /** Whether a model forward may be delegated to the room host's browser Worker (docs/BOT-STRATEGIES.md §10). */
  const canDelegateModel = (m) => !!(m && m.botRehearsalDelegate && m.botModel && typeof m.delegateModel === 'function');
  const b64 = (arr) => Buffer.from(arr.buffer, arr.byteOffset, arr.byteLength).toString('base64');
  /** The b.model input: the tokenizer/candidate tensors as base64 typed arrays and plain candidate numbers. */
  function encodeModelInput(tk, cands) {
    return {
      ti: b64(tk.ti), tf: b64(tk.tf), tp: tk.tp ? b64(tk.tp) : null,
      ptr: tk.ptr.map((p) => [p[0], p[1]]),
      cands: cands.map((c) => [c.t || 0, c.A || 0, c.B || 0, c.I || 0, c.Y || 0, b64(c.dyn)]),
    };
  }
  /** Softmax over the logits: the pick (the first maximum), the net's value, and its probability. */
  function pickOf(m, ps, phase, cands, logits, value) {
    const S = stateOf(ps);
    let a = 0, v = null, p = null;
    if (cands.length > 1) {
      let mx = -Infinity; for (const x of logits) if (x > mx) mx = x;
      let z = 0, bv = -1; const e = new Float64Array(logits.length);
      for (let i = 0; i < logits.length; i++) { e[i] = Math.exp(logits[i] - mx); z += e[i]; if (e[i] > bv) { bv = e[i]; a = i; } }
      v = value; p = e[a] / z;
    }
    if (cfg.logSteps) S.steps.push([m.round, phase, cands.length, a]);
    return { a, v, p };
  }
  /** Synchronous decision on the server's own net: draft fallbacks, diy/core choices and rooms without a delegated model. */
  function choose(m, ps, phase, cands, { st, score } = {}) {
    const S = stateOf(ps);
    if (cands.length <= 1) return pickOf(m, ps, phase, cands, null, null);
    const ctx = C.context(m, ps);
    const tk = tokensOf(m, ps, ctx, st || S.st, phase, score === undefined ? S.lastScore : score, cands);
    const { logits, value } = A.forward(NET, tk.ti, tk.tf, tk.ptr, cands, tk.tp);
    if (DUMP) DUMP(m, phase, tk, cands, logits, value);
    return pickOf(m, ps, phase, cands, logits, value);
  }
  /**
   * A decision inside the prep generator: with delegation on, the host browser's Worker runs the forward pass over the
   * same tensors (yielded like the placement request: the prep driver waits without blocking) and the server only picks
   * from the returned logits; no answer, an invalid reply or no delegated model runs the server's own net.
   */
  function* chooseGen(m, ps, phase, cands, { st, score } = {}) {
    const S = stateOf(ps);
    if (cands.length <= 1) return pickOf(m, ps, phase, cands, null, null);
    const ctx = C.context(m, ps);
    const tk = tokensOf(m, ps, ctx, st || S.st, phase, score === undefined ? S.lastScore : score, cands);
    let out = null;
    if (canDelegateModel(m)) {
      try { out = yield m.delegateModel({ ps, kind: phase, input: encodeModelInput(tk, cands) }); } catch { out = null; }
    }
    if (out && Array.isArray(out.logits) && out.logits.length === cands.length) return pickOf(m, ps, phase, cands, out.logits, out.value);
    const { logits, value } = A.forward(NET, tk.ti, tk.tf, tk.ptr, cands, tk.tp);
    if (DUMP) DUMP(m, phase, tk, cands, logits, value);
    return pickOf(m, ps, phase, cands, logits, value);
  }
  /**
   * A pending personal bounty choice inside a generator: the host's model picks when delegation is on (the same pick
   * pickCard would make), else the synchronous auto-pick. Always resolves the choice when one is pending.
   */
  function* autoPickPersonal(m, ps) {
    const pending = ps.personalChoice;
    if (!pending || !canDelegateModel(m) || typeof m.pickPersonalChoice !== 'function') { m.autoPickPersonalChoice?.(ps, 'bot'); return; }
    const S = stateOf(ps);
    try {
      const killChance = (k) => { try { return B.bountyKillChance(m, ps, k); } catch { return 0.5; } };
      const cards = pending.cards.map((c) => bountyCard(m.gd, c));
      const indices = pending.cards.map((_, i) => i);
      const ctx = C.context(m, ps);
      const cands = C.enumerate(m, ps, ctx, 'card', { cards, available: indices, killChance });
      if (!cands.length) { m.autoPickPersonalChoice?.(ps, 'bot'); return; }
      const { a } = yield* chooseGen(m, ps, 'card', cands);
      const c = cands[a];
      S.rounds.push({ t: 'card', r: m.round, a: C.describe(m, ps, c, { cards }) });
      m.pickPersonalChoice(ps, c.act.idx, pending.id);
    } catch (e) {
      S.errs.push(`personal: ${String(e?.message || e).slice(0, 160)}`);
      if (ps.personalChoice === pending) m.autoPickPersonalChoice?.(ps, 'bot');
    }
  }
  /**
   * The draft card pick as an asynchronous decision (spDraft.scheduleSpBot's decide hook): with delegation on, the
   * host's Worker runs the forward pass over the current draft's candidates and the pick is applied as g.choice; a
   * failed/late answer falls back to the server's own pickCard.
   */
  function decide(m, ps, d) {
    if (!d || d.kind !== 'card' || !canDelegateModel(m) || !m.sp) return false;
    const s = m.sp;
    try {
      const avail = s.cards.filter((c) => m.spCardAvailable(c)).map((c) => c.idx);
      if (!avail.length) return false;
      const cards = s.cards;
      const killChance = (k) => { try { return B.bountyKillChance(m, ps, k); } catch { return 0.5; } };
      const ctx = C.context(m, ps);
      const cands = C.enumerate(m, ps, ctx, 'card', { cards, available: avail, killChance });
      if (!cands.length) return false;
      const st = stateOf(ps);
      const tk = tokensOf(m, ps, ctx, st.st, 'card', st.lastScore, cands);
      m.delegateModel({ ps, kind: 'card', input: encodeModelInput(tk, cands) }).then((out) => {
        if (!d.valid() || d.complete()) return;
        if (!out || !Array.isArray(out.logits) || out.logits.length !== cands.length) { d.fallback(); return; }
        const { a } = pickOf(m, ps, 'card', cands, out.logits, out.value);
        const c = cands[a];
        st.rounds.push({ t: 'card', r: m.round, a: C.describe(m, ps, c, { cards }) });
        m.handle(ps.playerId, { t: 'g.choice', idx: c.act.idx });
      }, () => { if (d.valid() && !d.complete()) d.fallback(); });
      return true;
    } catch {
      return false;
    }
  }

  /** 确认本局信息: the net's value of the match with each core-bond group kept (measure, then let the fork choose). */
  function coreValue(m, ps) {
    const lp0 = ps.lp;
    try {
      ps.lp = m.gd.startLp(band);
      const off = new Set([...(m.disabledBonds || []), ...(m.staticInactiveBonds || [])]);
      const limits = m.gd.diyBringLimits || { 5: 2, 6: 2 };
      const st = { tier: 5, picks: [], usedOwned: new Set(), off, limits };
      const cands = DIYM ? DIYM.candidates(m, ps, V, st) : [];
      const ctx = C.context(m, ps);
      const tk = tokensOf(m, ps, ctx, { refreshes: 0, buys: 0, sells: 0, steps: 0 }, 'diy', null, cands);
      return A.forward(NET, tk.ti, tk.tf, tk.ptr, cands, tk.tp).value;
    } finally { ps.lp = lp0; }
  }
  function chooseCoreGroup(m, ps) {
    const groups = m.coreBondGroups;
    const S = stateOf(ps);
    let pick = 0;
    if (cfg.coreChoice !== 'off' && Array.isArray(groups) && groups.length >= 2) {
      const baseDisabled = m.disabledBonds;
      const basePicked = m.coreBondPicked;
      const basePool = m.pool; const baseBanned = m.bannedChess;
      const stocks = m.order.map((p) => ({ stock: p.diyStock, banned: p.diyBanned }));
      const v = [0, 1].map((idx) => {
        m.coreBondPicked = idx; m.disabledBonds = [...baseDisabled];
        m._applyCoreBondBans();
        try { return coreValue(m, ps); } catch (e) { S.errs.push(`core: ${String(e?.message || e).slice(0, 200)}`); return -Infinity; }
      });
      pick = v[1] > v[0] ? 1 : 0;
      // restore, then settle through this fork's phases.js (sets ps.coreBondPick, coreBondPicked and the final bans)
      m.coreBondPicked = basePicked; m.disabledBonds = baseDisabled; m.pool = basePool; m.bannedChess = baseBanned;
      for (const [i, p] of m.order.entries()) { p.diyStock = stocks[i].stock; p.diyBanned = stocks[i].banned; }
      S.core = { pick, v: v.map((x) => (Number.isFinite(x) ? +x.toFixed(4) : x)), groups: groups.map((g) => [...g]) };
    } else S.core = { pick, v: null, groups: Array.isArray(groups) ? groups.map((g) => [...g]) : null };
    return pick;
  }

  /** 选择自编: diy.mjs bring with the net's choices, stored in this fork's ps.diy (allowBot) for CUSTOM_CHECK. */
  function diyChoice(m, ps) {
    const S = stateOf(ps);
    try {
      const steps = [];
      const r = DIYM.bring(m, ps, V, (st, cands) => {
        const { a, p } = choose(m, ps, 'diy', cands, { st: { refreshes: 0, buys: 0, sells: 0, steps: 0 }, score: null });
        steps.push([a, cands.length, p == null ? null : +p.toFixed(3)]);
        return a;
      });
      S.diy = { slots: r.slots, picks: r.rec.picks, steps };
      return r.slots;
    } catch (e) {
      const msg = String(e?.message || e).slice(0, 300);
      S.errs.push(`diy: ${msg}`); S.diy = { error: msg }; return [];
    }
  }

  // ---- placement: national-plan picker, candidate layout pool and simulation-based rehearsal
  const NP = await import(R('server/match/nationalPlan.js'));
  const { bountyCard } = await import(R('server/match/choices.js'));
  const planData = profile.version === ACT2 && NP.nationalPlanData(data);
  const planOn = planData && process.env.SP_ALPHAARK_PLAN !== '0';
  const planBandOpt = process.env.SP_ALPHAARK_PLAN_BAND === '1';
  const fixedBand = process.env.UPEVAL_BAND || null;
  const rehearsalEnv = process.env.SP_ALPHAARK_REHEARSAL;
  const rehearsalN = rehearsalEnv !== undefined && rehearsalEnv !== '' ? Math.max(0, Math.min(8, Math.floor(Number(rehearsalEnv) || 0))) : 6;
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
    // fork native multi-region waves keep local-template coordinates / numeric motions; the sidecar expects the
    // standard staging coordinates (converted wave) like the Rust env
    const forkNative = sc.stage?.layout === 'multiRegion';
    const tpl = wave?.templateId ? gd.wave?.(wave.templateId) : null;
    const waveStd = forkNative && wave ? standardWaveView(wave.templateId, wave, tpl?.kind ?? (boss ? 'boss' : 'normal')) : wave;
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
        if (tryDo(() => ps.move(u, { area: 'board', row: r, col: c }, d))) moved = true;
      }
      if (!moved) break;
    }
    return plan.every(([u, k, d]) => { const loc = ps.find(u); return loc && loc.area === 'board' && loc.key === k && (loc.piece.dir || 'RIGHT') === d; });
  }
  /** Build the placement-generator request for the current prep (null when no layout applies). */
  function genRequest(m, ps) {
    const boss = isBoss(m, ps);
    if ((!boss && !m.wave) || !ps.board.size) return null;
    if (![...ps.board.values()].some((p) => p.kind === 'chess')) return null;
    const sc = standardContext(m, ps);
    if (!sc) return null;
    const st = genState(m, ps, boss, sc);
    const start = [...ps.board].map(([k, p]) => [p.uid, k, p.dir || 'RIGHT']);
    const seed = (Math.imul(m.seed ^ 0x2545f491, 2654435761) ^ Math.imul(m.round + 1, 0x9e3779b9)) >>> 0;
    const body = { state: st, seed };
    if (cfg.genMode) body.mode = cfg.genMode;
    if (cfg.genK != null) body.K = cfg.genK;
    return { body, sc, start };
  }
  /** Turn a generator response (HTTP sidecar JSON or worker result) into the bot's layout + meta (no board mutation). */
  function applyGenResponse(m, ps, sc, start, r) {
    if (!r || !Array.isArray(r.plan)) throw new Error('gen: ' + JSON.stringify(r).slice(0, 200));
    // the sidecar plans in standard board coordinates; genCheck / applyPlan / the board itself stay native
    const entries = r.plan.map((e) => (Array.isArray(e) && e.length >= 3 ? [e[0], sc.tx.keyToNative(e[1]), e[2]] : e));
    const sig = (p) => p.map(([u, k, d]) => `${u}@${k}:${d}`).sort().join(' ');
    const changed = sig(entries) !== sig(start);
    let fallback = r.fallback || null;
    if (changed) {
      const bad = genCheck(ps, entries);
      if (bad) { fallback = 'illegal: ' + bad; return { map: null, changed, fallback, gain: r.gain, meta: [m.round, 1, 0, r.gain == null ? null : +Number(r.gain).toFixed(3), r.mode || cfg.genMode || null, r.src || null, fallback] }; }
    }
    const map = new B.LayoutPlan();
    for (const [u, k, d] of entries) { map.set(u, k); map.dirs.set(u, d); }
    return { map, changed, fallback, gain: r.gain, meta: [m.round, changed ? 1 : 0, changed ? 1 : 0, r.gain == null ? null : +Number(r.gain).toFixed(3), r.mode || cfg.genMode || null, r.src || null, fallback] };
  }
  /** Ask the placement sidecar (HTTP, synchronous) for one layout (no board mutation yet). */
  function genPlan(m, ps) {
    const req = genRequest(m, ps);
    if (!req) return null;
    const out = postSync(GEN_PORTS[m.seed % GEN_PORTS.length], JSON.stringify(req.body));
    let r; try { r = JSON.parse(out); } catch { r = null; }
    if (!r || !Array.isArray(r.plan)) throw new Error('gen: ' + String(out).slice(0, 200));
    return applyGenResponse(m, ps, req.sc, req.start, r);
  }
  const layoutSig = (plan) => [...plan.entries()].map(([u, k]) => `${u}@${k}:${(plan.dirs instanceof Map ? plan.dirs.get(u) : null) ?? 'RIGHT'}`).sort().join(' ');
  function dedupePlans(plans) {
    const out = [], seen = new Set();
    for (const p of plans) { if (!p) continue; const s = layoutSig(p); if (seen.has(s)) continue; seen.add(s); out.push(p); }
    return out;
  }

  function* layoutOnly(m, ps, externalPlan = null) {
    const chosen = C.boardChess(ps).map(([, p]) => p);
    if (!chosen.length) return;
    const plan = externalPlan || (yield* B.planLayoutSteps(m, ps, chosen));
    const dirOf = (uid) => (plan && plan.dirs instanceof Map ? plan.dirs.get(uid) : null) ?? 'RIGHT';
    for (const p of [...ps.board.values()]) if (p && p.kind === 'token') { const i = C.freeHandIdx(ps); if (i >= 0) tryDo(() => ps.move(p.uid, { area: 'hand', idx: i })); }
    for (let pass = 0; pass < 3; pass++) {
      let moved = false;
      for (const p of chosen) {
        const k = plan.get(p.uid); if (!k) continue;
        const loc = ps.find(p.uid); if (!loc) continue;
        if (loc.area === 'board' && loc.key === k && (loc.piece.dir || 'RIGHT') === dirOf(p.uid)) continue;
        const [r, c] = k.split(',').map(Number);
        if (tryDo(() => ps.move(p.uid, { area: 'board', row: r, col: c }, dirOf(p.uid))) && loc.key !== k) moved = true;
      }
      if (!moved) break;
    }
    for (const p of chosen) { const loc = ps.find(p.uid); if (loc && loc.area !== 'board' && ps.deployCount < ps.deployCap) C.apply(m, ps, { act: { kind: 'field', uid: p.uid } }); }
    C.autoLinks(m, ps);
    C.placeLinks(m, ps, frontOf);
  }

  function pickBand(m, ps) {
    const ids = m.gd.bandIds();
    const free = (id) => !!id && ids.includes(id) && !m.bandTaken(id, ps.playerId);
    const plan = planOn ? NP.ensureNationalPlan(m, ps) : null;
    if (plan) stateOf(ps).plan = { P: plan.P, S: plan.S, band: plan.band };
    // The plan's own national band is an opt-in for live play: its prep effects are not ported to the Rust
    // environment, so the trained profile band stays the default. Plan P/S features are active either way.
    const band = free(fixedBand) ? fixedBand
      : plan && planBandOpt && free(plan.band) ? plan.band
        : free(profile.band) ? profile.band
          : B.botPickBand(m, ps);
    if (plan) stateOf(ps).plan = { ...stateOf(ps).plan, band };
    return band;
  }
  function pickCard(m, ps, cards, available) {
    const killChance = (k) => { try { return B.bountyKillChance(m, ps, k); } catch { return 0.5; } };
    const ctx = C.context(m, ps);
    const cands = C.enumerate(m, ps, ctx, 'card', { cards, available, killChance });
    if (!cands.length) return available[0];
    const { a } = choose(m, ps, 'card', cands);
    const c = cands[a];
    stateOf(ps).rounds.push({ t: 'card', r: m.round, a: C.describe(m, ps, c, { cards }) });
    return c.act.idx;
  }
  const offerBlocked = (ps) => {
    const o = ps.offers?.[0]; if (!o) return false;
    const open = (o.slots || []).filter((s) => s && !s.sold);
    return open.length > 0 && open.every((s) => ps.handSlot(s.kind) < 0);
  };
  function* prepBegin(m, ps) {
    m.botRehearsal = profile.version === ACT2 ? rehearsalN : 0;
    const S = stateOf(ps);
    S.st = { refreshes: 0, buys: 0, sells: 0, steps: 0 };
    S.lastScore = (() => { try { return scoreNow(m, ps); } catch { return null; } })();
    if (!ps.alive || ps.ready) return null;
    yield* autoPickPersonal(m, ps);
    const rec = { r: m.round, boss: !m.wave, lp: ps.lp, funds: ps.funds, lvl: ps.shop.level, acts: 0, fails: 0 };
    S.prep = rec;
    let steps = 0, fails = 0, froze = false;
    const fieldedNow = new Set(), benchedNow = new Set(), linkedNow = new Set();
    while (steps < 160) {
      const phase = ps.offers?.length && !(OFFER_WAIT && offerBlocked(ps)) ? 'offer' : 'econ';
      const ctx = C.context(m, ps);
      let cands = C.enumerate(m, ps, ctx, phase, { frozeThisPrep: froze, fielded: fieldedNow, benched: benchedNow, linked: linkedNow });
      if (NO_ITEM_SELL && phase === 'econ') cands = cands.filter((c) => !(c.act.kind === 'sell' && ps.find(c.act.uid)?.piece?.kind === 'item'));
      // consumables whose effect handler this fork's registry does not provide would only fail on equip (the net's
      // upstream candidate list assumes every official item exists); drop those candidates instead of stalling
      if (phase === 'econ' && cands.some((c) => c.act.kind === 'equip')) {
        cands = cands.filter((c) => {
          if (c.act.kind !== 'equip') return true;
          const piece = ps.find(c.act.item)?.piece; const rec = piece && (ps.gd || m.gd).item(piece.id);
          if (!rec || typeof rec.kind !== 'string' || !rec.kind.startsWith('consume_on_equip')) return true;
          return !!(m.registry && typeof m.registry.has === 'function' && m.registry.has('item:' + itemKey(rec.id)));
        });
      }
      const { a } = yield* chooseGen(m, ps, phase, cands);
      const c = cands[a]; steps++; S.st.steps++;
      if (c.act.kind === 'end') break;
      rec.acts++;
      const ok = C.apply(m, ps, c);
      if (c.act.kind === 'skipOffer' || (!ok && phase === 'offer')) { ps.offers.shift(); ps.dirty?.(); }
      if (ok) {
        if (c.act.kind === 'freeze') froze = true;
        if (c.act.kind === 'field') fieldedNow.add(c.act.uid);
        if (c.act.kind === 'bench') benchedNow.add(c.act.uid);
        if (c.act.kind === 'link') linkedNow.add(c.act.source);
        if (c.act.kind === 'refresh') S.st.refreshes++;
        if (c.act.kind === 'command') rec.cmds = (rec.cmds || 0) + 1;
        if (c.act.kind === 'buy') S.st.buys++;
        if (c.act.kind === 'sell') S.st.sells++;
        if (['field', 'bench', 'sell', 'equip', 'buy', 'offer'].includes(c.act.kind)) S.lastScore = (() => { try { return scoreNow(m, ps); } catch { return S.lastScore; } })();
      } else { rec.fails++; if (++fails > 12) break; }
      // Yield after every economy step: the prep driver checks its wall-clock slice budget only at yield points, so
      // one step (a candidate enumeration + net forward pass) is the smallest unit that can be stopped at 8 ms.
      // Yield boundaries draw no RNG and change no state, so the decision sequence is identical to yielding every 6.
      yield;
    }
    rec.endFunds = ps.funds;
    yield* layoutOnly(m, ps);
    return null;
  }
  /** Apply the chosen layout (`best`), record the prep and press Ready (the tail of prepEnd; also reached from the driver). */
  function* finishPrep(m, ps, S, rec, gen, plans, best, rt0) {
    if (best) {
      yield* layoutOnly(m, ps, best);
      rec.place = { candidates: plans.length, chosen: plans.indexOf(best), rehearsal: m.botRehearsal, gen: !!gen?.map };
      const rehearseMs = rt0 == null ? 0 : Math.round(performance.now() - rt0); // wall time across slices (perf telemetry only)
      if (rehearseMs) rec.rehearseMs = rehearseMs;
      if (gen?.map) {
        const usedGen = best === gen.map;
        rec.pick = [m.round, gen.changed ? 1 : 0, usedGen ? 1 : 0, gen.gain == null ? null : +Number(gen.gain).toFixed(3), gen.meta[4], gen.meta[5], gen.fallback];
      }
    }
    yield* autoPickPersonal(m, ps);
    rec.board = C.boardChess(ps).map(([k, p]) => [p.id, k, p.dir || 'RIGHT', (p.items || []).map((x) => x.id)]);
    rec.bonds = Object.fromEntries(Object.entries(ps.bonds || {}).filter(([, v]) => v && (v.active || v.layers)).map(([b, v]) => [b, [v.count, v.tier, v.layers || 0, v.active ? 1 : 0]]));
    rec.layers = ps.activatedLayers?.();
    rec.cap = ps.deployCap; rec.fielded = ps.deployCount;
    tryDo(() => ps.setReady(true));
    if (PERF_LOG) botLog?.info?.(`[perf] bot prep r${m.round} pick=${rec.pickMs ?? 0}ms rehearse=${rec.rehearseMs ?? 0}ms candidates=${rec.place?.candidates ?? 0}`);
    S.rounds.push(rec);
    S.prep = null;
    yield;
  }
  function* prepEnd(m, ps, job = null) {
    if (!ps.alive || ps.ready) return;
    const ctx = job && job._alphaPrep;
    if (ctx) {
      // Second call: the prep driver finished the rehearsal job this prep returned (answered, taken over or run
      // locally); apply its pick and press Ready.
      yield* finishPrep(m, ps, ctx.S, ctx.rec, ctx.gen, ctx.plans, job.best, ctx.rt0);
      return;
    }
    const S = stateOf(ps);
    const rec = S.prep && S.prep.r === m.round ? S.prep : { r: m.round, acts: 0 };
    ps._botFaHunt = m.round;
    try { B.resolveTemp(m, ps); } catch { /* none */ }
    if (C.freeHandIdx(ps) < 0) {
      if (cfg.autosell) { try { B.freeHandSlot(m, ps); rec.autoSell = 1; } catch { /* keep */ } } else rec.handFull = 1;
    }
    let gen = null;
    if (GEN_PORTS.length || GEN_RS) {
      const t0 = performance.now();
      try {
        if (GEN_RS) {
          // worker-backed pure-JS generator: yield the promise so the prep driver waits without blocking the event loop
          const req = genRequest(m, ps);
          if (req) {
            // the host's browser runs the request first (docs/BOT-STRATEGIES.md, "Placement on the host"); no answer, a
            // refusal (`error: true`) or an invalid plan resolves null, and this server's own Worker runs the same request
            let r = null;
            if (m.botGenRs && typeof m.delegateGenRs === 'function') {
              try { r = yield m.delegateGenRs({ ps, body: req.body }); } catch { r = null; }
            }
            if (!r) r = yield getGenClient().request(req.body);
            gen = applyGenResponse(m, ps, req.sc, req.start, r);
          }
        } else {
          gen = genPlan(m, ps);
        }
        S.gen = gen; if (gen) rec.pick = gen.meta.slice(1);
      } catch (e) { rec.pick = [-1, 0, null, null, null, String(e?.message || e).slice(0, 200)]; S.errs.push(`gen r${m.round}: ${String(e?.message || e).slice(0, 200)}`); }
      rec.pickMs = Math.round(performance.now() - t0);
    }
    // Candidate layout pool + real-battle rehearsal (Stronghold-RL/StrongholdAssistant approach): legacy variants
    // and contact repairs, the trained placement generator's layout, chosen by the simulator on this round's enemies.
    const chosen = C.boardChess(ps).map(([, p]) => p);
    let plans = [];
    if (chosen.length) {
      try {
        const canRehearse = m.botRehearsal > 0 && (m.wave || isBoss(m, ps));
        if (canRehearse) {
          let legacyPlans = [];
          for (const v of B.REHEARSAL_VARIANTS) legacyPlans.push(yield* B.planLayoutSteps(m, ps, chosen, { ...B.LAYOUT_PARAMS, ...v }));
          if (typeof B.adaptiveCandidatePlansSteps === 'function') {
            try { legacyPlans = yield* B.adaptiveCandidatePlansSteps(m, ps, chosen, legacyPlans); }
            catch (e) { S.errs.push(`placement-pool r${m.round}: ${String(e?.message || e).slice(0, 160)}`); }
          }
          legacyPlans = dedupePlans(legacyPlans);
          // The generator layout goes first: rehearsal only replaces it when a candidate strictly beats it on counted
          // leaks/kills, so ties keep the trained placement instead of always falling back to the first heuristic plan.
          plans = gen?.map ? [gen.map, ...legacyPlans] : legacyPlans;
          plans = dedupePlans(plans).slice(0, 8);
        } else if (gen?.map) {
          plans = [gen.map];
        } else {
          plans = [yield* B.planLayoutSteps(m, ps, chosen)];
        }
      } catch (e) {
        S.errs.push(`placement r${m.round}: ${String(e?.message || e).slice(0, 160)}`);
      }
    }
    let best;
    let rt0 = null;
    if (plans.length) {
      try {
        if (m.botRehearsal > 0 && plans.length > 1 && (m.wave || isBoss(m, ps))) {
          // The rehearsal is stepped in botSliceMs slices by the prep driver instead of one-shot synchronous B.rehearse
          // (the job is returned to the driver: same candidates, scoring, pick and delegation flow as the legacy bot).
          rt0 = performance.now();
          const out = yield* B.createRehearsalSteps(m, ps, chosen, plans, { delegate: m.botRehearsalDelegate });
          if (out) {
            out._alphaPrep = { S, rec, gen, plans, rt0 };
            return out;
          }
          best = gen?.map || plans[0];
        } else best = gen?.map || plans[0];
      } catch (e) {
        rt0 = null;
        S.errs.push(`rehearse r${m.round}: ${String(e?.message || e).slice(0, 160)}`);
        best = gen?.map || plans[0];
      }
    }
    yield* finishPrep(m, ps, S, rec, gen, plans, best, rt0);
  }

  const strategy = defineBotStrategy({ id: 'alpha-ark', base: LEGACY_BOT, pickBand, pickCard, prepBegin, prepEnd, decide });

  // ---- this fork's seat setup: core group (ensureCoreBond), 选择自编 (customSlotsOf / finishCustomCheck), loadout / ops
  function setup(m, ps) {
    const S = stateOf(ps);
    // SH_MAP_FEAT reads upstream's 19x21 stage rows. When this fork's native 36x55 multi-region stage has a standard
    // staging view, tokensOf() feeds the tokenizer that view plus standard board keys; act2 stages are already standard
    // 19x21 (identity view/transform); otherwise the block stays zero.
    m.mapFeatUnknown = !standardStageView(stageOf(m, ps));
    if (profile.diy) {
      if (!m.gd.diyBringLimits) { try { m.gd.diyBringLimits = { 5: 2, 6: 2 }; } catch { /* getter already present on this fork */ } }
      m._diyBannedSlots = function (p) {
        const off = new Set([...(this.disabledBonds || []), ...(this.staticInactiveBonds || [])]);
        const out = [];
        for (const id of Object.keys(p.diy || {})) { const r = p._diyRecords?.get(id); if (r && (p.gd || this.gd).bondsExclude?.(r, off)) out.push(id); }
        return out;
      };
    }
    if (profile.diy && Array.isArray(m.coreBondGroups) && m.coreBondGroups.length >= 2) {
      const origEnsure = m.ensureCoreBond.bind(m);
      m.ensureCoreBond = function () {
        if (this.coreBondPicked != null) return;
        if (this.phase !== 'INFO_CHECK' || this.coreBondPicked != null) { if (this.coreBondPicked == null) origEnsure(); return; }
        let pick = 0;
        try { pick = chooseCoreGroup(this, ps); } catch (e) { S.errs.push(`core-hook: ${String(e?.message || e).slice(0, 200)}`); }
        try { this.applyCoreBondChoice(ps, pick); } catch (e) { S.errs.push(`core-apply: ${String(e?.message || e).slice(0, 200)}`); origEnsure(); }
      };
    }
    if (profile.diy) {
      let diyDone = false;
      const origSlots = typeof m.customSlotsOf === 'function' ? m.customSlotsOf.bind(m) : null;
      if (origSlots) {
        m.customSlotsOf = function (p) {
          if (p === ps && !diyDone) { diyDone = true; try { diyChoice(this, p); } catch (e) { S.errs.push(`diy-hook: ${String(e?.message || e).slice(0, 200)}`); } }
          return origSlots(p);
        };
      }
      if (typeof m.finishCustomCheck === 'function') {
        const origFinish = m.finishCustomCheck.bind(m);
        m.finishCustomCheck = function () {
          const was = this.phase;
          origFinish();
          if (was === 'CUSTOM_CHECK' && this.phase !== 'CUSTOM_CHECK') {
            try { ps.initDiyStock(new Set([...(this.disabledBonds || []), ...(this.staticInactiveBonds || [])])); } catch (e) { S.errs.push(`diy-stock: ${String(e?.message || e).slice(0, 200)}`); }
          }
        };
      }
    }
    if (cfg.potential || cfg.cultivate) {
      const rar = new Map();
      for (const r of Object.values(data.chess || {})) if (r && typeof r.charId === 'string' && Number.isInteger(r.rarity)) rar.set(r.charId, r.rarity);
      const dops = data.backups?.diy?.operators || {};
      for (const c of (data.backups?.diy?.ownedPool || [])) if (typeof c === 'string' && !rar.has(c)) rar.set(c, dops[c]?.rarity ?? null);
      const cult = (rr) => (cfg.cultivate ? (cfg.cultivate[rr] ?? cfg.cultivate['*']) : undefined);
      ps.ops = Object.freeze(Object.fromEntries([...rar.keys()].sort().map((c) => {
        const e = {}; if (cfg.potential) e.potential = cfg.potential;
        const cv = cult(rar.get(c)); if (Number.isInteger(cv)) e.cultivate = cv;
        return [c, Object.freeze(e)];
      })));
    }
    const res = checkLoadout(LOADOUT, (id) => (ps.gd || m.gd).chess(id));
    if (res && res.ok) ps.loadout = Object.freeze(Object.fromEntries(Object.entries(res.loadout).map(([id, e]) => [id, Object.freeze({ skill: e.skill, module: e.module ?? null })])));
    else S.errs.push(`loadout refused: ${res?.detail || '?'}`);
  }

  return { strategy, setup, stateOf, net: cfg.net, diyPool: DIYM ? DIYM.pool : null, genRs: GEN_RS };
}

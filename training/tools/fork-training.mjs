// training/tools/fork-training.mjs — self-contained training/evaluation chain for the FORK's game data.
//
// This is the independent bot-training system rooted at training/ (GPL-3.0-or-later; see training/README.md and
// training/LICENSE). Layout: training/engine (Rust env/tools), training/trainer (Python/econ trainer), training/tables
// (localized econ tables), training/profiles (version profiles), training/models (external CC BY-NC weights, gitignored)
// and training/.runs (staged data + run outputs, gitignored). The original tools/alphaark/*.mjs paths are forwarding
// shims; an old AlphaArk checkout passed with --alphaark / ALPHAARK_ROOT keeps working through the legacy layout
// (engine/, training/econ/, training/train/, models/).
//
// This CLI turns this fork's native data into a staging snapshot (via ./fork-data.mjs), regenerates the tables / DIY
// table / simdata from the FORK's own server code and data, and then runs sh_env / ppo_attn.py against that staging
// snapshot. Nothing under data/ is modified; all outputs live under <training root>/.runs/fork-<version> by default.
// Data-only content plugins can be composed on the V3_1_1 base with --plugin id,...; script/keel/sim plugins are rejected.
//
// Commands (options: --alphaark <training root> --out <output root>):
//   node training/tools/fork-training.mjs prepare       build staging repo + generated/{tables,diy,diy_pool,simdata}
//   node training/tools/fork-training.mjs smoke         one greedy sh_env game on the fork staging data
//   node training/tools/fork-training.mjs eval          greedy sh_env evaluation (default 100 games, seed 9700000)
//   node training/tools/fork-training.mjs train         PPO training via ppo_attn.py on the fork staging data
//   node training/tools/fork-training.mjs placement     placement generator RL fine-tune via rl_gen.py (GPU)
//
// Environment: ALPHAARK_ROOT (default training/), ALPHAARK_PYTHON (default "python"; use the interpreter with
// numpy + torch). Extra options: --net <prefix> --games <n> --seed <n> --jobs <n> --iters <n> --run <name>
// --init <.pt> --potential <1-6>.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  ALPHAARK_VERSION_SLUG, REPO_ROOT, convertForkStages, convertForkWaves, convertVersionData,
} from './fork-data.mjs';
import {
  PROFILES, TABLES_ROOT, TRAINING_ROOT, profileDataDir, versionInfo,
} from './profiles.mjs';
export { versionInfo } from './profiles.mjs';

const ALPHAARK_GEN = {
  tables: 'engine/tools/gen_tables.mjs',
  diy: 'engine/tools/gen_diy.mjs',
  simdata: 'engine/tools/gen_simdata.mjs',
};
const VERSION_DIR = path.join(REPO_ROOT, 'data', 'versions', ALPHAARK_VERSION_SLUG);
const DEFAULT_PROFILE = PROFILES['act3autochess@V3_1_1'];
const ACT2_PROFILE = PROFILES.act2autochess;

function versionDataDirOf(P) {
  const v = P.version || versionInfo({});
  return profileDataDir(P.repo, v);
}
function forkVersionSourceDir(v) {
  return profileDataDir(REPO_ROOT, v);
}

/**
 * Resolve the engine/trainer/tables layout of a training root. New independent layout (training/): trainer/econ,
 * tables/versions; legacy external AlphaArk checkout: training/econ, training/train (tables under training/econ/versions).
 */
export function trainingLayout(root = TRAINING_ROOT) {
  const r = path.resolve(root);
  if (fs.existsSync(path.join(r, 'trainer', 'econ', 'version.mjs')) || fs.existsSync(path.join(r, 'tables', 'versions'))) {
    return {
      kind: 'independent', root: r, trainer: path.join(r, 'trainer'), econ: path.join(r, 'trainer', 'econ'),
      gen: path.join(r, 'trainer', 'train'), tablesRoot: path.join(r, 'tables', 'versions'),
      models: path.join(r, 'models'), engine: path.join(r, 'engine'), runs: path.join(r, '.runs'),
    };
  }
  // compatibility pointer: training/alphaark/ forwards to the relocated training/ root
  if (path.basename(r) === 'alphaark' && fs.existsSync(path.join(path.dirname(r), 'trainer', 'econ', 'version.mjs'))) {
    return trainingLayout(path.dirname(r));
  }
  return {
    kind: 'legacy', root: r, trainer: path.join(r, 'training'), econ: path.join(r, 'training', 'econ'),
    gen: path.join(r, 'training', 'train'), tablesRoot: path.join(r, 'training', 'econ', 'versions'),
    models: path.join(r, 'models'), engine: path.join(r, 'engine'), runs: path.join(r, '.runs'),
  };
}

/** Absolute localized econ tables directory of a profile (bundled training/tables/versions/<tag> as fallback). */
export function versionTablesDir(root, v) {
  const L = trainingLayout(root);
  const local = L.kind === 'independent' ? path.join(L.root, v.tablesDir) : path.join(L.tablesRoot, v.tablesTag);
  if (fs.existsSync(path.join(local, 'full', 'vocab.json'))) return local;
  const bundled = path.join(TABLES_ROOT, v.tablesTag);
  if (fs.existsSync(path.join(bundled, 'full', 'vocab.json'))) return bundled;
  return local;
}

/** The fork-local training root (engine/trainer/tables/models/.runs); name kept for existing imports. */
export const VENDORED_ALPHAARK_ROOT = TRAINING_ROOT;
export const TRAINING_PROFILE = DEFAULT_PROFILE.trainingProfile;
/** Fork reward profile (defaults from training/profiles/*.json; caller environment overrides win). */
export const FORK_REWARD = Object.freeze({ ...DEFAULT_PROFILE.rewardProfile });
export const FORK_REWARD_ACT2 = Object.freeze({ ...ACT2_PROFILE.rewardProfile });
/** act2 (盟约) training-only curricula (SH_* are stripped from ppo_attn's evals via ECON_TRAIN_ONLY and cleared in evalMode). */
export const ACT2_CURRICULA = Object.freeze({ ...ACT2_PROFILE.curricula });

/** Data-only content plugins whose patches can be composed on the fork V3_1_1 data set; script/keel/sim plugins are rejected. */
export function trainingPlugins(opts = {}) {
  const raw = opts.plugin ?? opts.plugins ?? opts['content-set'] ?? opts.cs;
  const ids = [...new Set(String(raw || '').split(',').map((x) => x.trim()).filter(Boolean))];
  for (const id of ids) {
    const manifestPath = path.join(REPO_ROOT, 'plugins', id, 'plugin.keel.json');
    if (!fs.existsSync(manifestPath)) throw new Error(`PLUGIN_UNSUPPORTED_FOR_RUST: unknown plugin "${id}" (no ${manifestPath})`);
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    const mods = Array.isArray(manifest.modules) ? manifest.modules : [];
    const bad = mods.filter((m) => !['content', 'asset'].includes(m?.kind));
    if (bad.length || manifest.keel || manifest.script) {
      throw new Error(`PLUGIN_UNSUPPORTED_FOR_RUST: plugin "${id}" has non-data modules (${bad.map((m) => m.kind).join(',') || 'script'}); ` +
        'the Rust training environment supports data-only content plugins only');
    }
  }
  return ids;
}
export function assertTrainingProfile(opts = {}) {
  const v = versionInfo(opts);
  const base = v.trainingProfile || `vanilla:${v.id}`;
  const ids = trainingPlugins(opts);
  return ids.length ? `${base}+plugins:${ids.join('+')}` : base;
}

function parseArgs(argv) {
  const positional = [];
  const opts = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) { positional.push(a); continue; }
    const eq = a.indexOf('=');
    const key = eq > 0 ? a.slice(2, eq) : a.slice(2);
    const val = eq > 0 ? a.slice(eq + 1) : (argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : true);
    opts[key] = val;
  }
  return { positional, opts };
}

const fmt = (p) => p.replace(/\\/g, '/');

function run(cmd, args, { cwd, env, label }) {
  if (label) console.log(`[alphaark] ${label}: ${fmt(cmd)} ${args.map(fmt).join(' ')}`);
  const r = spawnSync(cmd, args, { cwd, env, stdio: 'inherit', windowsHide: true });
  if (r.error) throw r.error;
  if (r.status !== 0) throw new Error(`${path.basename(cmd)} exited with code ${r.status}`);
}

/** Staging layout: <out>/repo (server/shared/tools/data + converted version dir), <out>/generated, <out>/runs. */
export function pathsOf(outRoot, alphaarkRoot, version = versionInfo({})) {
  // V3_1 uses its own generated-table names; V3_1_1/act2 keep the historical v3_1_1 names (existing staging dirs).
  const suffix = version.short === 'v3_1' ? 'v3_1' : 'v3_1_1';
  return {
    outRoot: path.resolve(outRoot),
    alphaarkRoot: path.resolve(alphaarkRoot),
    repo: path.resolve(outRoot, 'repo'),
    generated: path.resolve(outRoot, 'generated'),
    runs: path.resolve(outRoot, 'runs'),
    tables: path.resolve(outRoot, 'generated', `tables_${suffix}.json`),
    diy: path.resolve(outRoot, 'generated', `diy_${suffix}.json`),
    diyPool: path.resolve(outRoot, 'generated', 'diy_pool.json'),
    simdata: path.resolve(outRoot, 'generated', `simdata_${suffix}_diy_p1.json`),
    // fine-tuned placement generator for this version (V3_1 uses its own; V3_1_1 keeps models/placement-v0.2.0.genrs)
    genrs: path.resolve(outRoot, 'genrs', `placement-${version.short}.genrs`),
  };
}

/** The fork-localized econ tables directory of a version (tracked act2 tables, or a staged generated/econ_act2 override). */
function forkEconTablesDir(P, version) {
  if (version.id !== 'act2autochess') return null;
  const staged = P.generated ? path.join(P.generated, 'econ_act2') : '';
  if (staged && fs.existsSync(path.join(staged, 'full', 'vocab.json'))) return staged;
  return versionTablesDir(P.alphaarkRoot || TRAINING_ROOT, version);
}
/** act2 localized tables when staged (generated/econ_act2), else the tracked training/tables/versions/act2autochess copy. */
function act2EconTablesDir(P, version) {
  const d = forkEconTablesDir(P, version);
  return d && fs.existsSync(path.join(d, 'full', 'vocab.json')) ? d : null;
}
/** The fork-localized loadout of a regulation version (JS bot tables under server/ai/alphaark/econ/versions/<tag>). */
function forkLoadoutPath(alphaarkRoot, version, P) {
  if (version.id === 'act2autochess') {
    const d = P ? act2EconTablesDir(P, version) : null;
    if (d) return path.join(d, 'loadout.json');
    return path.join(trainingLayout(alphaarkRoot).econ, 'loadout.json');
  }
  return path.join(REPO_ROOT, 'server', 'ai', 'alphaark', 'econ', 'versions', version.short, 'loadout.json');
}

function copyTree(src, dst) {
  fs.cpSync(src, dst, { recursive: true, force: true });
}

/**
 * Source files of the staging snapshot that decide the JS teacher / bot semantics and the tokenizer. `prepare` copies
 * the live checkout over the staging repo (after deleting it) and verifies these files byte-for-byte; the teacher also
 * checks them before running so a stale staging repo (e.g. one prepared before a tokenizer fix) cannot silently train
 * on old behaviour.
 */
export const STAGING_KEY_FILES = Object.freeze([
  'server/ai/alphaark/econ/full/attn/attn.mjs',
  'shared/alphaarkStandardView.js',
  'server/ai/alphaark/econ/full/cands.mjs',
  'server/ai/alphaark/econ/version.mjs',
  'server/match/botAlphaArk.js',
  'server/match/nationalPlan.js',
  'server/match/botNationalPolicy.js',
  'server/match/PlayerState.js',
  'server/match/choices.js',
  'server/match/Match.js',
  'server/match/gamedata.js',
  'server/data.js',
  'tools/ai/run-match.mjs',
]);

const sha256File = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');

/**
 * Compare the staging repo's key files with the live checkout. Returns one row per file that is missing or differs
 * ({ file, live, staged, liveHash, stagedHash }); an empty list means the staging snapshot is fresh.
 */
export function stagingKeyFileDrift(repo, liveRoot = REPO_ROOT, files = STAGING_KEY_FILES) {
  const drift = [];
  for (const rel of files) {
    const live = path.join(liveRoot, rel);
    const staged = path.join(repo, rel);
    const liveHash = fs.existsSync(live) ? sha256File(live) : null;
    const stagedHash = fs.existsSync(staged) ? sha256File(staged) : null;
    if (liveHash !== null && liveHash === stagedHash) continue;
    drift.push({ file: rel, live: liveHash !== null, staged: stagedHash !== null, liveHash, stagedHash });
  }
  return drift;
}

/** Throw when the staging repo is stale; the message names every mismatching key file and the refresh command. */
export function assertStagingFresh(repo, { liveRoot = REPO_ROOT, files = STAGING_KEY_FILES, version = 'act2autochess' } = {}) {
  const drift = stagingKeyFileDrift(repo, liveRoot, files);
  if (!drift.length) return;
  const why = drift.map((d) => `${d.file} (${d.stagedHash === null ? 'missing' : 'stale'})`).join(', ');
  throw new Error(`staging repo ${fmt(repo)} is stale: ${why}; run "node training/tools/fork-training.mjs prepare --version ${version}" first`);
}

/** Data-level checks for the act2 staging aliases (mode_single_20 config mode + choices schedule). */
export function stagingDataIssues(repo, version = 'act2autochess') {
  const issues = [];
  if (version !== 'act2autochess') return issues;
  const cfgPath = path.join(repo, 'data', 'config.json');
  const choicesPath = path.join(repo, 'data', 'choices.json');
  let cfg = null, choices = null;
  try { cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8')); } catch (e) { issues.push(`data/config.json unreadable: ${e.message}`); }
  try { choices = JSON.parse(fs.readFileSync(choicesPath, 'utf8')); } catch (e) { issues.push(`data/choices.json unreadable: ${e.message}`); }
  if (cfg && !cfg.modes?.mode_single_20) issues.push('data/config.json lacks modes.mode_single_20 (mode_single_abyss alias)');
  const sched = choices?.schedule;
  if (choices) {
    if (!sched?.mode_single_20) issues.push('data/choices.json lacks schedule.mode_single_20 (mode_single_abyss alias)');
    else if (JSON.stringify(sched.mode_single_20) !== JSON.stringify(sched.mode_single_abyss)) {
      issues.push('data/choices.json schedule.mode_single_20 differs from schedule.mode_single_abyss');
    }
  }
  return issues;
}

/** Act2 staging data rewrite: alias mode_single_20 (config + choices schedule) and strip isDiy slot placeholders. */
export function stageAct2Data(repo) {
  const cfgPath = path.join(repo, 'data', 'config.json');
  const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
  let aliasedMode = false;
  if (!cfg.modes.mode_single_20) {
    const src = cfg.modes.mode_single_abyss || cfg.modes.mode_single_hard;
    if (!src) throw new Error('act2autochess config has no single-player mode to alias as mode_single_20');
    cfg.modes.mode_single_20 = { ...structuredClone(src), modeId: 'mode_single_20' };
    fs.writeFileSync(cfgPath, JSON.stringify(cfg));
    aliasedMode = true;
  }
  const choicesPath = path.join(repo, 'data', 'choices.json');
  let aliasedSchedule = false;
  if (fs.existsSync(choicesPath)) {
    const choices = JSON.parse(fs.readFileSync(choicesPath, 'utf8'));
    choices.schedule ||= {};
    if (!choices.schedule.mode_single_20) {
      const src = choices.schedule.mode_single_abyss;
      if (!src) throw new Error('act2autochess choices.json has no schedule.mode_single_abyss to alias as mode_single_20');
      choices.schedule.mode_single_20 = structuredClone(src);
      fs.writeFileSync(choicesPath, JSON.stringify(choices));
      aliasedSchedule = true;
    }
  }
  // act2 (covenant) training runs without DIY (ECON_DIY=0): its raw chess.json carries 8 isDiy slot placeholders
  // (4 bases x normal/elite) with charId=null and no kitKey. gen_simdata would stage them as 16 null-kitKey
  // defs/loadouts, so remove the placeholder records from the staging copy first.
  const chessPath = path.join(repo, 'data', 'chess.json');
  const stagedChess = JSON.parse(fs.readFileSync(chessPath, 'utf8'));
  let droppedDiy = 0;
  for (const [id, rec] of Object.entries(stagedChess)) {
    if (rec && rec.isDiy) { delete stagedChess[id]; droppedDiy++; }
  }
  if (droppedDiy) fs.writeFileSync(chessPath, JSON.stringify(stagedChess));
  return { aliasedMode, aliasedSchedule, droppedDiy };
}

function linkNodeModules(fromRepoRoot, stagingRepo) {
  const target = path.join(fromRepoRoot, 'node_modules');
  const link = path.join(stagingRepo, 'node_modules');
  if (!fs.existsSync(target)) return;
  fs.rmSync(link, { recursive: true, force: true });
  fs.symlinkSync(target, link, process.platform === 'win32' ? 'junction' : 'dir');
}

// The fork's custom tier kits for two official characters are registered under tier-specific keys; AlphaArk's Rust
// sim/content/kits implements the same characters under their official charId keys. Keep the training chain runnable
// without patching the external AlphaArk checkout by mapping the generated simdata's kitKey to the implemented kit.
const FORK_DIY_POOL = path.join(REPO_ROOT, 'server', 'ai', 'alphaark', 'econ', 'full', 'diy_pool.json');

/**
 * Stage the fork DIY pool. The default pool (server/ai/alphaark/econ/full/diy_pool.json) names V3_1_1's exclusive
 * operator (char_4152_morphs); when `allowed` is given, entries whose operator is absent from that version's
 * backups.diy are dropped (V3_1 keeps 赤刃明霄陈 + 维什戴尔, the two pool operators the fork's V3_1 data ships).
 */
export function stageDiyPool(outPath, srcPath = FORK_DIY_POOL, keepEntries = true, allowed = null) {
  const src = JSON.parse(fs.readFileSync(srcPath, 'utf8'));
  const all = keepEntries && Array.isArray(src.pool) ? src.pool : [];
  const entries = allowed ? all.filter((e) => e && allowed.has(e.charId)) : all;
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify({ ...src, pool: entries }, null, 2));
  return { kept: entries.length, dropped: all.length - entries.length };
}

/** The version's fork DIY operators (data/versions/<slug>/backups.json diy: ownedPool, prototypes, operators). */
function forkDiyOperators(version) {
  const dir = forkVersionSourceDir(version);
  const p = path.join(dir, 'backups.json');
  if (!fs.existsSync(p)) return null;
  const diy = JSON.parse(fs.readFileSync(p, 'utf8')).diy || {};
  const set = new Set();
  for (const c of diy.ownedPool || []) set.add(c);
  for (const list of Object.values(diy.prototypes || {})) for (const c of list || []) set.add(c);
  for (const c of Object.keys(diy.operators || {})) set.add(c);
  return set;
}

/** Kept as a compatibility report: all fork content is implemented in the vendored Rust engine, so nothing is rewritten. */
export function normalizeSimdata() { return { changed: 0, droppedSubs: 0, droppedTokenKits: 0, droppedEnemyKits: 0 }; }

/** Kit names the vendored Rust content dispatcher has arms for (char_*, chess_char_*, token_* string literals). */
export function rustKitKeys(alphaarkRoot) {
  const keys = new Set();
  const dir = path.join(alphaarkRoot, 'engine', 'src', 'sim', 'content', 'kits');
  for (const name of ['mod.rs', 'batch_a.rs', 'batch_b.rs', 'batch_c.rs', 'batch_d.rs', 'batch_e.rs', 'batch_f.rs']) {
    const src = fs.readFileSync(path.join(dir, name), 'utf8');
    for (const line of src.split(/\r?\n/)) {
      if (!line.includes('=>')) continue;
      for (const m of line.matchAll(/"((?:char|chess_char)_[0-9A-Za-z_]+)"/g)) keys.add(m[1]);
    }
  }
  return keys;
}

/** Act2 (盟约, 306 chess) predates the regulation roster; keep only operators whose kit exists in the Rust engine and map tier kitKeys to charId arms. */
function pruneAct2Kits(P, v, alphaarkRoot) {
  const arms = rustKitKeys(alphaarkRoot);
  const rawDir = versionDataDirOf(P);
  const chessPath = path.join(rawDir, 'chess.json');
  const raw = JSON.parse(fs.readFileSync(chessPath, 'utf8'));
  const sim = JSON.parse(fs.readFileSync(P.simdata, 'utf8'));
  const droppedBases = new Set();
  const droppedIds = new Set();
  let remapped = 0, kept = 0, droppedDefs = 0;
  for (const [key, def] of Object.entries(sim.chess || {})) {
    const recId = def.id || key.split('|')[0];
    const base = def.baseId || key.split('|')[0];
    const rec = raw[recId] || raw[base] || {};
    const charId = rec.charId || def.charId || null;
    // no operator identity / no kit (e.g. a residual isDiy slot placeholder from raw data): drop the def
    if (!charId && !def.kitKey) { droppedBases.add(base); droppedIds.add(recId); droppedDefs++; continue; }
    if (arms.has(def.kitKey)) { kept++; continue; }
    if (charId && arms.has(charId)) { def.kitKey = charId; remapped++; kept++; continue; }
    kept++; // kept: ported in kit_for or handled by the generic fallback kit
  }
  for (const key of Object.keys(sim.chess || {})) {
    const def = sim.chess[key];
    const recId = def.id || key.split('|')[0];
    if (droppedBases.has(def.baseId || key.split('|')[0]) || droppedIds.has(recId)) delete sim.chess[key];
  }
  let droppedChess = 0;
  for (const base of droppedBases) if (base in raw) { delete raw[base]; droppedChess++; }
  for (const id of droppedIds) {
    if (id in raw) { delete raw[id]; droppedChess++; }
    if (sim.loadouts) delete sim.loadouts[id];
    if (sim.cultivation) delete sim.cultivation[id];
    if (sim.tokens) for (const tk of Object.keys(sim.tokens)) if (tk.split('|')[1] === id) delete sim.tokens[tk];
  }
  // Turrets (devices.rs) and all act2 enemy kits (ekits.rs) are implemented: keep the fixtures and kit flags.
  const nullKits = Object.values(sim.chess || {}).filter((d) => !d.kitKey).length;
  fs.writeFileSync(P.simdata, JSON.stringify(sim));
  fs.writeFileSync(chessPath, JSON.stringify(raw));
  console.log(`[alphaark] ${v.id} Rust kit filter: kept ${kept} defs (${remapped} remapped to charId arms), dropped ${droppedDefs} placeholder defs / ${droppedChess} chess records (null kitKeys ${nullKits}); turrets and enemy kits kept`);
  return { droppedChess, droppedDefs, remapped, nullKits, droppedTurrets: 0, droppedEnemyKits: 0 };
}

async function materializePlugins(P, ids) {
  const flat = path.join(P.generated, 'plugin-base');
  fs.rmSync(flat, { recursive: true, force: true });
  fs.mkdirSync(flat, { recursive: true });
  for (const f of fs.readdirSync(VERSION_DIR)) {
    if (f.endsWith('.json')) fs.copyFileSync(path.join(VERSION_DIR, f), path.join(flat, f));
  }
  const { createPluginRegistry } = await import('../../server/plugins/registry.js');
  const { buildContentSet, contentSetFiles } = await import('../../server/plugins/contentSet.js');
  const registry = createPluginRegistry({
    publicDir: path.join(REPO_ROOT, 'public'), dataDir: flat, packsDir: path.join(REPO_ROOT, 'packs'),
    pluginsDir: path.join(REPO_ROOT, 'plugins'), simDir: path.join(P.repo, 'server', 'sim'), sharedDir: path.join(P.repo, 'shared'),
  });
  const set = buildContentSet({ registry, ids });
  if (set.problems?.length) {
    const why = set.problems.slice(0, 6).map((x) => `${x.code}: ${x.message}`).join('; ');
    throw new Error(`PLUGIN_UNSUPPORTED_FOR_RUST: content set ${ids.join(',')} cannot be composed on V3_1_1: ${why}`);
  }
  return { set, files: contentSetFiles(set), flat };
}
/** Drop garrison records that hit the Rust port's INSTALLER_TODO / READERS todo tables. */
export function pruneUnsupportedGarrisons(P, alphaarkRoot) {
  const rsPath = path.join(alphaarkRoot, 'engine', 'src', 'sim', 'content', 'garrisons.rs');
  const src = fs.readFileSync(rsPath, 'utf8');
  const keys = new Set();
  for (const name of ['INSTALLER_TODO', 'READERS']) {
    const m = src.match(new RegExp(`const ${name}[^=]*=\\s*\\[([\\s\\S]*?)\\];`));
    if (!m) continue;
    for (const x of m[1].matchAll(/"(act[0-9A-Za-z_]+)"/g)) keys.add(x[1]);
  }
  const bad = (v) => {
    if (typeof v === 'string') return keys.has(v);
    if (Array.isArray(v)) return v.some(bad);
    if (v && typeof v === 'object') return Object.values(v).some(bad);
    return false;
  };
  const sim = JSON.parse(fs.readFileSync(P.simdata, 'utf8'));
  const g = sim.game?.garrisons;
  let dropped = 0;
  // every key in INSTALLER_TODO / READERS now has a Rust installer, reader or hit modifier: keep all garrisons.
  const pruneUnsupported = false;
  if (pruneUnsupported && g) {
    if (Array.isArray(g)) {
      const kept = g.filter((x) => !bad(x)); dropped = g.length - kept.length; sim.game.garrisons = kept;
    } else if (g && typeof g === 'object') {
      for (const [k, v] of Object.entries(g)) if (bad(v) || keys.has(k)) { delete g[k]; dropped++; }
    }
  }
  if (dropped) {
    fs.writeFileSync(P.simdata, JSON.stringify(sim));
    console.log(`[alphaark] dropped ${dropped} garrisons unsupported by the Rust installer/readers`);
  }
  return dropped;
}

async function prepare(P, opts = {}) {
  const v = P.version || versionInfo({});
  const sourceDir = forkVersionSourceDir(v);
  const stagedDataDir = versionDataDirOf(P);
  if (!fs.existsSync(P.alphaarkRoot)) throw new Error(`AlphaArk root not found: ${P.alphaarkRoot} (set ALPHAARK_ROOT or --alphaark)`);
  for (const rel of Object.values(ALPHAARK_GEN)) {
    const f = path.join(P.alphaarkRoot, rel);
    if (!fs.existsSync(f)) throw new Error(`AlphaArk generator not found: ${f}`);
  }
  console.log(`[alphaark] staging fork ${v.id} data: ${fmt(sourceDir)} -> ${fmt(P.repo)}`);
  fs.rmSync(P.repo, { recursive: true, force: true });
  fs.mkdirSync(P.repo, { recursive: true });
  for (const dir of ['server', 'shared', 'tools', 'data']) copyTree(path.join(REPO_ROOT, dir), path.join(P.repo, dir));
  // server modules import a few browser-side helpers (fx plugin format, studio templates); copy only the code subsets
  for (const dir of ['js', 'studio', 'i18n', 'css']) copyTree(path.join(REPO_ROOT, 'public', dir), path.join(P.repo, 'public', dir));
  fs.copyFileSync(path.join(REPO_ROOT, 'package.json'), path.join(P.repo, 'package.json'));
  // regulation versions convert the fork's native stages/waves in the staging copy only; act2 already uses 19x21
  const stagedVersion = stagedDataDir;
  if (v.id !== 'act2autochess') {
    fs.rmSync(stagedVersion, { recursive: true, force: true });
    convertVersionData(sourceDir, stagedVersion);
  } else {
    // act2 (盟约) has standard 19x21 stages/waves but no mode_single_20: expose mode_single_abyss under that id for the
    // env (config mode + choices SP-draft schedule) and strip isDiy slot placeholders.
    const staged = stageAct2Data(P.repo);
    console.log(`[alphaark] act2 staged data: mode_single_20 alias (config ${staged.aliasedMode ? 'added' : 'present'}, choices schedule ${staged.aliasedSchedule ? 'added' : 'present'}); dropped ${staged.droppedDiy} isDiy placeholder chess records (DIY disabled in act2 training)`);
  }
  const drift = stagingKeyFileDrift(P.repo);
  if (drift.length) {
    throw new Error(`staging repo ${fmt(P.repo)} failed freshness check after refresh: ${drift.map((d) => d.file).join(', ')}`);
  }
  console.log(`[alphaark] staged repo key files verified (${STAGING_KEY_FILES.length} files match ${fmt(REPO_ROOT)})`);
  const pluginIds = trainingPlugins(opts);
  P.profile = `vanilla:${v.id}`;
  if (pluginIds.length) {
    if (v.id !== 'act3autochess@V3_1_1') throw new Error(`PLUGIN_UNSUPPORTED_FOR_RUST: plugin content-set composition is currently wired for act3autochess@V3_1_1 only (got ${v.id})`);
    fs.mkdirSync(P.generated, { recursive: true });
    const { set, files } = await materializePlugins(P, pluginIds);
    for (const [rel, rec] of files) {
      if (!rel.startsWith('data/')) continue;
      const name = rel.slice(5); const dst = path.join(stagedVersion, name);
      if (name === 'stages.json') fs.writeFileSync(dst, JSON.stringify(convertForkStages(JSON.parse(rec.body.toString('utf8')))));
      else if (name === 'waves.json') fs.writeFileSync(dst, JSON.stringify(convertForkWaves(JSON.parse(rec.body.toString('utf8')))));
      else fs.writeFileSync(dst, rec.body);
    }
    P.profile = `${P.profile}+plugins:${pluginIds.join('+')}@${set.cs.slice(0, 12)}`;
    P.contentSet = set.cs;
    console.log(`[alphaark] plugin content set ${pluginIds.join(',')} composed on V3_1_1 (cs ${set.cs?.slice(0, 12)})`);
  }
  linkNodeModules(REPO_ROOT, P.repo);
  fs.mkdirSync(P.generated, { recursive: true });
  // Both regulation versions have 选择自编 (config.timers.enterSteps CUSTOM_CHECK + backups.diy): V3_1_1's default pool
  // adds its exclusive operator, V3_1 keeps the pool operators its own data offers.
  const withDiy = v.id !== 'act2autochess';
  const diyPool = withDiy
    ? stageDiyPool(P.diyPool, FORK_DIY_POOL, true, v.id === 'act3autochess@V3_1' ? forkDiyOperators(v) : null)
    : { kept: 0, dropped: 0 };

  const profileTables = versionTablesDir(P.alphaarkRoot, v);
  const act2Econ = act2EconTablesDir(P, v);
  const genTablesDir = v.id === 'act2autochess' ? act2Econ : profileTables;
  if (genTablesDir) console.log(`[alphaark] ${v.id} localized econ tables: ${fmt(genTablesDir)}`);
  else if (v.id === 'act2autochess') console.warn(`[alphaark] act2 localized econ tables not found at ${fmt(forkEconTablesDir(P, v))}; falling back to the base tables`);
  const genEnv = {
    ...process.env,
    SP_REPO: P.repo,
    ECON_VERSION: v.econVersion,
    ...(genTablesDir ? { ECON_TABLES_DIR: genTablesDir } : {}),
    ECON_DIY_POOL: P.diyPool,
    PYTHONUTF8: '1',
  };
  run(process.execPath, [path.join(P.alphaarkRoot, ALPHAARK_GEN.tables), P.tables, '--version', v.id],
    { cwd: P.alphaarkRoot, env: genEnv, label: 'gen_tables' });
  if (withDiy) {
    run(process.execPath, [path.join(P.alphaarkRoot, ALPHAARK_GEN.diy), P.diy, '--version', v.id],
      { cwd: P.alphaarkRoot, env: genEnv, label: 'gen_diy' });
  }
  const simArgs = [path.join(P.alphaarkRoot, ALPHAARK_GEN.simdata), P.simdata, '--version', v.id, '--potential', '1'];
  if (withDiy) simArgs.push('--diy', P.diy);
  run(process.execPath, simArgs, { cwd: P.alphaarkRoot, env: genEnv, label: 'gen_simdata' });
  if (v.id === 'act2autochess') pruneAct2Kits(P, v, P.alphaarkRoot);
  pruneUnsupportedGarrisons(P, P.alphaarkRoot);
  if (withDiy) console.log(`[alphaark] DIY pool staged (kept ${diyPool.kept}, dropped ${diyPool.dropped} not offered by ${v.id}) -> ${fmt(P.diyPool)}`);
  else console.log(`[alphaark] ${v.id} has no 选择自编 (DIY) pool; training runs with ECON_DIY=0`);
  for (const f of withDiy ? [P.tables, P.diy, P.simdata] : [P.tables, P.simdata]) {
    const st = fs.statSync(f);
    console.log(`[alphaark] wrote ${fmt(f)} (${st.size} bytes)`);
  }
  console.log(`[alphaark] prepared staging fork data at ${fmt(P.outRoot)}`);
}

/**
 * The placement generator (.genrs) the fork env runs for a version:
 *   - V3_1_1: models/placement-v0.2.0.genrs (exported for act3autochess@V3_1_1);
 *   - V3_1: <out>/genrs/placement-v3_1.genrs, the fine-tuned export of `placement --version act3autochess@V3_1`
 *     (built-in layout when it does not exist yet; export_gen_rs tags the bundle with the run's ECON_VERSION);
 *   - act2autochess: <out>/genrs/placement-act2.genrs, exported with act2 data/tables on the base
 *     act3autochess@V3_1 tag the act2 env runs (built-in layout until it has been exported).
 * An explicit extra.genrs overrides; extra.genrs === 'none' / false forces the built-in layout.
 */
export function placementGenrsPath(P, v, extra = {}) {
  if (extra.genrs === 'none' || extra.genrs === false || extra.genrs === '') return '';
  if (extra.genrs) return path.resolve(extra.genrs);
  const pg = v.placementGenrs || {};
  const L = trainingLayout(P.alphaarkRoot || TRAINING_ROOT);
  if (pg.kind === 'model') return path.join(L.models, path.basename(pg.path || 'placement-v0.2.0.genrs'));
  if (pg.kind === 'staged') return P.genrs && fs.existsSync(P.genrs) ? P.genrs : '';
  return '';
}

/** Environment for sh_env / ppo_attn.py over the staging fork snapshot (mirrors AlphaArk env.sh + formal rules). */
export function alphaarkForkEnv(P, extra = {}) {
  const v = P.version || versionInfo({});
  const L = trainingLayout(P.alphaarkRoot || TRAINING_ROOT);
  const net = extra.net || path.join(L.models, 'econ-v0.3.1');
  const shBin = extra.shBin || process.env.ALPHAARK_SH_BIN || path.join(L.engine, 'target', 'release', process.platform === 'win32' ? 'sh_env.exe' : 'sh_env');
  const genrs = placementGenrsPath(P, v, extra);
  const withDiy = v.id !== 'act2autochess';
  const versionTables = versionTablesDir(P.alphaarkRoot || TRAINING_ROOT, v);
  const act2Econ = v.id === 'act2autochess' ? act2EconTablesDir(P, v) : null;
  const tablesDir = act2Econ || versionTables;
  const potential = String(extra.potential ?? 1);
  const env = {
    ...process.env,
    SP_REPO: P.repo,
    ECON_VERSION: v.econVersion,
    SH_DATA_DIR: versionDataDirOf(P),
    // Python (features.py / version.py) reads the raw game data through ECON_DATA_DIR; act2 runs on the base
    // act3autochess@V3_1 ECON_VERSION, so without this it would read the V3_1 directory instead of act2 data.
    ECON_DATA_DIR: versionDataDirOf(P),
    PYTHONUTF8: '1',
    PYTHONUNBUFFERED: '1',
    ECON_REAL: '1',
    ECON_REAL_PICK: 'all',
    ECON_PHI: '0',
    ECON_SALT: '0',
    ECON_NOHUNT: '1',
    ECON_PICK_METRIC: 'mean',
    ECON_REAL_RW: '1',
    ECON_COMP: '0',
    ECON_DIY: withDiy ? '1' : '0',
    ECON_DIY_POOL: withDiy ? (P.diyPool || FORK_DIY_POOL) : '',
    SH_DIY: withDiy ? P.diy : '',
    ECON_MORPHFEAT: '1',
    ECON_LINEUP14: '1',
    SH_TABLES: P.tables,
    SH_LOADOUT: forkLoadoutPath(P.alphaarkRoot, v, P),
    ...(tablesDir ? { ECON_TABLES_DIR: tablesDir } : {}),
    ECON_POTENTIAL: potential,
    ECON_CULTIVATE: '6=3,*=0',
    SH_SIMDATA: P.simdata,
    // .genrs bundles are version-tagged (src/gen.rs checks tab.version == ECON_VERSION): each version uses its own export,
    // and an empty value falls back to the engine's built-in layout
    GENRS: genrs,
    ECON_GEN_RS: genrs,
    ECON_GEN_MODE: 'b',
    ECON_MODE: 'mode_single_20',
    // The fork's own V3_1_1 version data runs the official PRTS table (config.modes.mode_single_20.enemyScale):
    // empty SH_ENEMY_BUFFS makes the Rust env read that table, not AlphaArk's in-game-recorded buff list.
    SH_ENEMY_BUFFS: '',
    ...(withDiy ? { ECON_DIY_TIERS: '5' } : {}),
    SH_BIN: shBin,
    ECON_SH_ENV: shBin,
    NET: net,
    // rules of the formal test / AlphaArk training runs
    ECON_OFFER_WAIT: '1',
    // act2 (盟约) config.economy.equipHand is false: items share the normal hand (gd.equipHandSize = 0), so the item
    // row feature is off; regulation versions keep the separate 5-slot equipment row (SH_ITEM_ROW=1).
    SH_ITEM_ROW: withDiy ? '1' : '0',
    ECON_ITEM_DESTROY: '0',
    ECON_OFFER_FEAT: '1',
    ECON_MERGE_FEAT: '1',
    // SH_COCOON_FIX=1 is upstream's #1094 fix (假想敌·茧's dodge only the first time below each HP threshold); the fork
    // JS regulation-bosses.js refreshEvade still refreshes it on every tick below 75 % (no threshold bookkeeping), so
    // keep this Rust-only fix off. SH_NO_AUTOSELL=1 does match the fork's bot teacher (botAlphaArk cfg.autosell is off:
    // a full hand stays full instead of selling its weakest piece at the prep end).
    SH_COCOON_FIX: '',
    SH_NO_AUTOSELL: '1',
    // The fork's JS sim/teacher is the source of truth. SH_DEV_FIXES gates AlphaArk's upstream-dev patch layer; only the
    // fixes the fork JS natively implements are enabled: haruka (op-haruka S2 skips only lifesteal), mirror (ver-caledo
    // injury buff + craft regen), mephis (ver-morphs dev kit), jieyun (ver-bdhkgt wheel/pierce/first-deploy) and ursus
    // (bonds/regulation.js gates the bleed + blocking arts at the 6-member tier). Every other flag changes behaviour away
    // from JS (or has no JS counterpart): child, thorns, turbo, comm, brass, silence, kada, captain, matrix, precision,
    // rampage, selfbind, punish, tumor, direct, spawner, bountyfoes, bossbounty, botr111, garrison, mostbond, frozen, undying.
    // matrix is inert on fork staging data (waves.json already carries h07_11's stats.blockCnt 2). Never use `all`.
    SH_DEV_FIXES: 'haruka,mirror,mephis,jieyun,ursus',
    // Rust cands.rs gates the shop bar (buy/refresh/level/freeze) while a reward offer waits for room; JS cands.mjs has
    // no such gate and botAlphaArk only switches to the econ phase while the offer is blocked. Keep the Rust-only lock off.
    SH_OFFER_LOCK: '',
    // The fork's JS prep-end garrison order (board.js boardOrder top row first, then hand; tie by data bond order) is the
    // source of truth; SH_LIVE_LAYERS=all is AlphaArk's Rust-only real-game order (toplayer/difflv) and shifts layers
    // between bonds on the same seed. Keep it off so training/eval match the JS teacher/token stream.
    SH_LIVE_LAYERS: '',
    // The fork's JS server/sim + server/match is the source of truth. SH_REAL_FIXES opts into AlphaArk's
    // Rust-only real-game corrections (fixedstep/fpdamage/fpmove rounding, boss clock/pool tweaks, etc.) that
    // deliberately depart from the fork JS sim; keep every one off so train/eval/placement match JS.
    SH_REAL_FIXES: '',
    ECON_NO_ITEM_SELL: '1',
    SH_MAP_FEAT: '1',
    SH_BOSSES: '1',
    // AlphaArk's training-only curricula (hidden-core branches, hard stages/enemy types, mimic item); ppo_attn strips
    // them from its own evals via ECON_TRAIN_ONLY, and evalMode clears them for direct sh_env evaluations.
    // The regulation values stay unconditional (V3_1/V3_1_1 unchanged); act2 (盟约) has its own curricula
    // (ACT2_CURRICULA: act2 stages, REFLECTION without REBORN, 拟态物质 chess_item_5_05_e_a, all three hidden cores)
    // and honors caller overrides from the environment.
    ECON_TRAIN_ONLY: 'SH_HC_BRANCH,SH_STAGE_W,SH_ETYPE_W,SH_ITEM_W',
    ALPHAARK_PROFILE: P.profile || v.trainingProfile || `vanilla:${v.id}`,
  };
  // curricula: regulation V3_1/V3_1_1 values stay unconditional; act2 (盟约) has its own curricula and honors caller
  // overrides from the environment (all come from training/profiles/<profile>.json).
  const curricula = v.curricula || {};
  const curriculaAlways = v.id !== 'act2autochess';
  for (const [k, val] of Object.entries(curricula)) {
    if (curriculaAlways || env[k] === undefined || env[k] === '') env[k] = val;
  }
  // fork reward profile (unless the caller set a reward override in the environment); act2 uses its late-game profile
  const rewardProfile = v.rewardProfile || FORK_REWARD;
  for (const [k, val] of Object.entries(rewardProfile)) if (env[k] === undefined || env[k] === '') env[k] = val;
  // GPU-heavy PPO defaults: the CUDA update is cheap (seconds), so overlap it with the next CPU rollout
  // and take more gradient passes per rollout; all remain overridable via the caller's environment
  if (env.ECON_OVERLAP === undefined) env.ECON_OVERLAP = '1';
  if (env.ECON_EPOCHS === undefined) env.ECON_EPOCHS = '3';
  if (env.ECON_UPD_FRAC === undefined) env.ECON_UPD_FRAC = '0.5';
  if (!env.OMP_NUM_THREADS) env.OMP_NUM_THREADS = '1';
  if (!env.MKL_NUM_THREADS) env.MKL_NUM_THREADS = '1';
  // GPU rollout / bf16 flags are only acted on by ppo_attn when torch sees CUDA; harmless on CPU
  if (env.ECON_GPU_ROLL === undefined) env.ECON_GPU_ROLL = '1';
  if (env.ECON_BF16 === undefined) env.ECON_BF16 = '1';
  // 盟约 act2 has no band_bonus (the regulation default). Among its 40 bands, band_amiya and band_ioleta are now
  // ported (band_ioleta's totalHp 29 and act2autochess_band3_buff are already supported by the Rust sim); the other
  // national bands still carry unported prep effects. Keep band_amiya as the default band for JS/Rust parity, and
  // enable the national-plan token features by default (ECON_NAT_PLAN='1') so training sees the plan context while
  // the opening band can still be overridden explicitly through ECON_BAND / UPEVAL_BAND.
  // Its localized econ tables (operators remapped by charId, base embedding slots preserved) live in staging generated/.
  if (v.id === 'act2autochess') {
    env.ECON_BAND = v.band || env.ECON_BAND || 'band_amiya';
    if (env.ECON_NAT_PLAN === undefined || env.ECON_NAT_PLAN === '') env.ECON_NAT_PLAN = '1';
    if (tablesDir) env.ECON_TABLES_DIR = tablesDir; else delete env.ECON_TABLES_DIR;
  } else {
    delete env.ECON_BAND;
    delete env.ECON_NAT_PLAN;
    if (tablesDir) env.ECON_TABLES_DIR = tablesDir; else delete env.ECON_TABLES_DIR;
  }
  for (const k of ['SH_BAN_W', 'SH_CORE_BAN_W', 'SH_CORE_GROUP', 'SH_CORE_CHOICE', 'ECON_DYNBAN', 'ECON_DYNBAN_FILE',
    'ECON_GEN_SEARCH', 'SH_TOK', 'SH_LITE', 'SH_ENEMY_BLEND', 'ECON_GEN_LABEL_HARD']) delete env[k];
  if (extra.evalMode) {
    for (const k of ['SH_HC_BRANCH', 'SH_STAGE_W', 'SH_ETYPE_W', 'SH_ITEM_W', 'ECON_TRAIN_ONLY']) delete env[k];
    env.SH_LITE = '1';
    env.SH_CORE_CHOICE = 'model';
    // formal AlphaArk evaluation (all hidden cores from the Hidden Core round's start); training samples random:2.
    // V3_1/V3_1_1 have six (boss_8/9/10/14/15/16); act2 (盟约) has only boss_8/9/10 (training/profiles/*.json evalCurricula).
    Object.assign(env, v.evalCurricula || {});
  }
  return env;
}

function assertPrepared(P) {
  const v = P.version || versionInfo({});
  const files = [P.tables, P.simdata, path.join(versionDataDirOf(P), 'stages.json')];
  if (v.id !== 'act2autochess') files.push(P.diy, P.diyPool);
  for (const f of files) {
    if (!fs.existsSync(f)) throw new Error(`missing ${fmt(f)} — run "node training/tools/fork-training.mjs prepare${v.id === 'act3autochess@V3_1_1' ? '' : ` --version ${v.id}`}" first`);
  }
}

function evalGame(P, opts, { games, seed, jobs, greedy, tag, evalMode }) {
  assertPrepared(P);
  const out = path.join(P.runs, tag);
  fs.rmSync(out, { recursive: true, force: true });
  fs.mkdirSync(P.runs, { recursive: true });
  // sh_env calls create_dir_all(out) and panics with PermissionDenied on Windows when the parent exists but out does not
  fs.mkdirSync(out, { recursive: true });
  const env = alphaarkForkEnv(P, { net: opts.net ? path.resolve(opts.net) : undefined, potential: opts.potential, genrs: opts.genrs, evalMode });
  const exe = env.SH_BIN;
  const L = trainingLayout(P.alphaarkRoot);
  console.log(`[alphaark] placement generator: ${env.ECON_GEN_RS ? fmt(env.ECON_GEN_RS) : 'built-in layout'}`);
  if (!fs.existsSync(exe)) throw new Error(`sh_env not found: ${fmt(exe)} — build training/engine (cargo build --release --bin sh_env) or copy sh_env(.exe) to training/engine/target/release`);
  run(exe, [out, 'policy', String(games), String(seed), env.NET, greedy ? '1' : '0', String(jobs)],
    { cwd: path.join(L.econ, 'full'), env, label: `sh_env ${tag}` });
}

function train(P, opts, { iters, games, jobs }) {
  assertPrepared(P);
  const L = trainingLayout(P.alphaarkRoot);
  const env = alphaarkForkEnv(P, { net: opts.net, potential: opts.potential, genrs: opts.genrs });
  const python = opts.python || process.env.ALPHAARK_PYTHON || 'python';
  const init = path.resolve(opts.init || path.join(L.models, 'econ-v0.3.1.pt'));
  const runDir = path.resolve(opts['run-dir'] || path.join(P.runs, opts.run || 'ppo'));
  if (!fs.existsSync(init)) throw new Error(`init checkpoint not found: ${fmt(init)}`);
  fs.mkdirSync(P.runs, { recursive: true });
  const script = path.join(L.econ, 'full', 'attn', 'ppo_attn.py');
  // GPU rollout inference server (infer_server.py): keeps sh_env's policy forward on the GPU instead of the CPU, which
  // was the rollout bottleneck (CPU forward ~180 s/iter vs GPU update ~18 s). Windows uses a loopback TCP endpoint file,
  // Unix keeps the AF_UNIX socket. Both remain overridable through the caller's environment (ECON_INFER=0 disables).
  if (env.ECON_INFER === undefined) env.ECON_INFER = '1';
  if (env.ECON_INFER_EVAL === undefined) env.ECON_INFER_EVAL = '1';
  console.log(`[alphaark] placement generator: ${env.ECON_GEN_RS ? fmt(env.ECON_GEN_RS) : 'built-in layout'}`);
  console.log(`[alphaark] PPO on fork staging data: init ${fmt(init)} -> ${fmt(runDir)} (${iters} iters × ${games} games, jobs ${jobs})`);
  run(python, ['-X', 'utf8', script, '--mode', 'single_20', init, runDir, String(iters), String(games), String(jobs)],
    { cwd: path.join(L.econ, 'full'), env, label: 'ppo_attn' });
}

/**
 * Where `placement` stages a freshly fine-tuned export for gating: <out>/genrs/candidates/, never the installed
 * <out>/genrs/placement-<short>.genrs path. Installing is a separate, gated step (`--install-if-better` runs
 * placement-gate's comparison against the currently installed bundle first).
 */
export function placementArtifactPath(P, v, runName = 'placement', stamp = new Date().toISOString().replace(/[-:TZ.]/g, '').slice(0, 14)) {
  const base = P.outRoot || path.dirname(P.genrs || P.runs || '.');
  const safe = String(runName || 'placement').replace(/[^0-9A-Za-z._-]+/g, '-');
  return path.resolve(base, 'genrs', 'candidates', `placement-${v.short}-${safe}-${stamp}.genrs`);
}

async function placement(P, opts, { maxIts, maxHours, B, K, threads, holdEvery, seeds, lr, beta }) {
  assertPrepared(P);
  const v = P.version || versionInfo({});
  const L = trainingLayout(P.alphaarkRoot);
  const env = alphaarkForkEnv(P, { net: opts.net, potential: opts.potential, genrs: opts.genrs });
  const python = opts.python || process.env.ALPHAARK_PYTHON || 'python';
  const init = path.resolve(opts.init || path.join(L.models, 'placement-v0.2.0.pt'));
  if (!fs.existsSync(init)) throw new Error(`placement checkpoint not found: ${fmt(init)}`);
  const outDir = path.resolve(opts['run-dir'] || path.join(P.runs, opts.run || 'placement'));
  const tmpDir = path.join(P.runs, 'rl-tmp', opts.run || 'placement');
  fs.mkdirSync(outDir, { recursive: true }); fs.mkdirSync(tmpDir, { recursive: true });
  const genDir = path.join(L.gen, 'gen');
  // rl_gen's evaluator (--real 1 --gen 1) lays out every teacher-game round with the in-process generator ECON_GEN_RS and
  // requires the bundle's version tag to equal ECON_VERSION (src/gen.rs). Export the initial checkpoint with THIS
  // version's tables/env so the state supply runs on the fork data even before a fine-tuned bundle exists.
  const initGenrs = path.join(outDir, 'init.genrs');
  run(python, ['-X', 'utf8', path.join(genDir, 'export_gen_rs.py'), 'export', init, initGenrs],
    { cwd: P.alphaarkRoot, env, label: `export_gen_rs(init ${v.id})` });
  env.ECON_GEN_RS = initGenrs;
  env.GENRS = initGenrs;
  console.log(`[alphaark] placement evaluator generator: ${env.ECON_GEN_RS ? fmt(env.ECON_GEN_RS) : 'built-in layout'}`);
  const script = path.join(genDir, 'rl_gen.py');
  const diyArgs = v.id === 'act2autochess' ? [] : ['--diy', '1'];
  // State supply / objective overrides forwarded to rl_gen.py (kept off unless explicitly requested so defaults stay stable).
  const pn = opts.pn !== undefined ? String(opts.pn) : '0.4';
  const hardban = opts.hardban !== undefined ? String(opts.hardban) : '0.3';
  const extraOpts = [['--seed0', 'seed0'], ['--lowlp', 'lowlp'], ['--greedy-states', 'greedy-states'],
    ['--leader-obj', 'leader-obj'], ['--leader-w', 'leader-w'], ['--leader-t0', 'leader-t0'], ['--leader-lam', 'leader-lam'],
    ['--leader-frac', 'leader-frac'], ['--leader-K', 'leader-K'], ['--leader-seeds', 'leader-seeds'],
    ['--hold-mix', 'hold-mix'], ['--hold-boss', 'hold-boss'], ['--hold-seeds', 'hold-seeds'],
    ['--bc-coef', 'bc-coef'], ['--bc-kind', 'bc-kind'], ['--kl-target', 'kl-target']];
  const extraArgs = extraOpts.flatMap(([flag, key]) => (opts[key] !== undefined && opts[key] !== true ? [flag, String(opts[key])] : []));
  run(python, ['-X', 'utf8', script, '--sh-env', env.SH_BIN, '--net', env.NET, '--init', init, '--out', outDir,
    '--tmp', tmpDir, '--resume', '1', '--obj', 'norm', '--mu', path.join(genDir, 'mu_v0.3.0.json'),
    '--real', '1', '--gen', '1', ...diyArgs, '--prep-end', '1', '--pn', pn, '--hardban', hardban,
    '--B', String(B), '--K', String(K), '--seeds', String(seeds), '--threads', String(threads), '--cap', '3000', '--refill', '512',
    '--lr', String(lr), '--beta', String(beta),
    '--max-its', String(maxIts), '--max-hours', String(maxHours), '--hold-every', String(holdEvery), '--save-every', '25', '--export-final', '1',
    ...extraArgs],
  { cwd: P.alphaarkRoot, env, label: 'rl_gen' });
  const exported = path.join(outDir, 'final.genrs');
  if (!fs.existsSync(exported) || !P.genrs) return;
  const runName = opts.run || 'placement';
  const artifact = opts['candidate-out']
    ? path.resolve(opts['candidate-out'])
    : placementArtifactPath(P, v, runName, opts['artifact-stamp'] ? String(opts['artifact-stamp']) : undefined);
  fs.mkdirSync(path.dirname(artifact), { recursive: true });
  fs.copyFileSync(exported, artifact);
  console.log(`[alphaark] placement candidate export: ${fmt(exported)} -> ${fmt(artifact)} (installed generator untouched)`);
  if (!opts['install-if-better']) {
    console.log(`[alphaark] candidate not installed; gate it with "node training/tools/placement-gate.mjs compare --version ${v.id} --candidate ${fmt(artifact)}" or rerun placement with --install-if-better`);
    return;
  }
  const gate = await import('./placement-gate.mjs');
  if (fs.existsSync(P.genrs)) {
    const report = await gate.compare({
      version: v.id, alphaark: P.alphaarkRoot, out: P.outRoot, python: opts.python, net: opts.net,
      candidate: artifact, baseline: P.genrs, seeds: opts.seeds, games: opts['gate-games'] ?? 100, jobs: opts['gate-jobs'] ?? 10,
      label: opts['gate-label'] || `placement-${runName}`, 'gate-root': opts['gate-root'], 'install-if-better': true,
    });
    if (report.install.installed) {
      console.log(`[alphaark] gate passed; installed ${v.id} placement generator -> ${fmt(report.install.target)} (backup ${fmt(report.install.backup)})`);
    } else {
      const failed = Object.entries(report.gate.checks).filter(([, c]) => !c.ok).map(([k]) => k).join(', ');
      console.log(`[alphaark] gate not passed (${failed || 'not better'}); kept current ${fmt(P.genrs)}; candidate remains at ${fmt(artifact)}`);
    }
    return;
  }
  // First install: no installed bundle to compare against. Verify the export is accepted by sh_env, then install.
  const vrf = gate.verifyCandidate({ version: v.id, alphaark: P.alphaarkRoot, out: P.outRoot, python: opts.python, net: opts.net, candidate: artifact, 'gate-root': opts['gate-root'] });
  if (!vrf.accepted) throw new Error(`placement candidate ${fmt(artifact)} failed verification: ${JSON.stringify(vrf.verify.summary?.gen || vrf.verify.summary)}`);
  fs.copyFileSync(artifact, P.genrs);
  console.log(`[alphaark] no installed generator to compare against; verified and installed ${v.id} placement generator: ${fmt(artifact)} -> ${fmt(P.genrs)}`);
}
export async function main(argv = process.argv.slice(2)) {
  const { positional, opts } = parseArgs(argv);
  const cmd = positional[0];
  const profile = assertTrainingProfile(opts);
  const version = versionInfo(opts);
  const alphaarkRoot = opts.alphaark || process.env.ALPHAARK_ROOT || VENDORED_ALPHAARK_ROOT;
  const outRoot = opts.out || process.env.ALPHAARK_FORK_OUT
    || path.join(trainingLayout(alphaarkRoot).runs, `fork-${version.short}`);
  const P = pathsOf(outRoot, alphaarkRoot, version);
  P.version = version;
  P.profile = profile;
  switch (cmd) {
    case 'prepare':
      await prepare(P, opts);
      return;
    case 'smoke':
      evalGame(P, opts, { games: Number(opts.games ?? 1), seed: Number(opts.seed ?? 9700000), jobs: Number(opts.jobs ?? 1), greedy: true, tag: opts.tag || 'smoke', evalMode: false });
      return;
    case 'eval':
      evalGame(P, opts, { games: Number(opts.games ?? 100), seed: Number(opts.seed ?? 9700000), jobs: Number(opts.jobs ?? 10), greedy: true, tag: opts.tag || 'eval', evalMode: true });
      return;
    case 'train':
      P.profile = profile;
      train(P, opts, { iters: Number(opts.iters ?? 12), games: Number(opts.games ?? 512), jobs: Number(opts.jobs ?? 12) });
      return;
    case 'placement':
      P.profile = profile;
      await placement(P, opts, { maxIts: Number(opts['max-its'] ?? 5), maxHours: Number(opts['max-hours'] ?? 1), B: Number(opts.B ?? 16), K: Number(opts.K ?? 8), threads: Number(opts.threads ?? 6), holdEvery: Number(opts['hold-every'] ?? 100), seeds: Number(opts.seeds ?? 4), lr: Number(opts.lr ?? 2e-5), beta: Number(opts.beta ?? 0.05) });
      return;
    default:
      console.log('usage: node training/tools/fork-training.mjs <prepare|smoke|eval|train|placement> [--version act2autochess|act3autochess@V3_1|act3autochess@V3_1_1] [--alphaark DIR] [--out DIR] [--plugin id,...] [options]');
      console.log('       node training/tools/models.mjs verify   # check external CC BY-NC weights under training/models/');
      if (cmd) throw new Error(`unknown command: ${cmd}`);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();

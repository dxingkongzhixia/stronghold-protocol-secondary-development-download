// tools/alphaark/fork-training.mjs — self-contained training/evaluation chain for the FORK's V3_1_1 data.
//
// The AlphaArk engine/trainer is vendored under training/alphaark (GPL-3.0-or-later; see its README). Model weights
// (econ-v0.3.1.*, placement-v0.2.0.*) are external CC BY-NC artifacts under training/alphaark/models (gitignored) or an
// ALPHAARK_ROOT override. This CLI turns this fork's native 36×55 multi-region V3_1_1 data into a staging snapshot (via
// ./fork-data.mjs), regenerates the tables / DIY table / simdata from the FORK's own server code and data, and then
// runs sh_env / ppo_attn.py against that staging snapshot. Nothing under data/ is modified; all outputs live under
// <alphaark>/.runs/fork-v3_1_1 by default (sh_env cannot create output files under this checkout on Windows sandboxed
// shells). Data-only content plugins can be composed on the V3_1_1 base with --plugin id,...; script/keel/sim plugins are rejected.
//
// Commands (options: --alphaark <alphaark root> --out <output root>):
//   node tools/alphaark/fork-training.mjs prepare       build staging repo + generated/{tables,diy,diy_pool,simdata}
//   node tools/alphaark/fork-training.mjs smoke         one greedy sh_env game on the fork staging data
//   node tools/alphaark/fork-training.mjs eval          greedy sh_env evaluation (default 100 games, seed 9700000)
//   node tools/alphaark/fork-training.mjs train         PPO training via ppo_attn.py on the fork staging data
//   node tools/alphaark/fork-training.mjs placement     placement generator RL fine-tune via rl_gen.py (GPU)
//
// Environment: ALPHAARK_ROOT (default training/alphaark), ALPHAARK_PYTHON (default "python"; use the interpreter with
// numpy + torch). Extra options: --net <prefix> --games <n> --seed <n> --jobs <n> --iters <n> --run <name>
// --init <.pt> --potential <1-6>.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  ALPHAARK_VERSION, ALPHAARK_VERSION_SLUG, REPO_ROOT, convertForkStages, convertForkWaves, convertVersionData,
} from './fork-data.mjs';

const ALPHAARK_GEN = {
  tables: 'engine/tools/gen_tables.mjs',
  diy: 'engine/tools/gen_diy.mjs',
  simdata: 'engine/tools/gen_simdata.mjs',
};
const VERSION_DIR = path.join(REPO_ROOT, 'data', 'versions', ALPHAARK_VERSION_SLUG);

/** The fork-local AlphaArk engine/trainer checkout (models and build outputs are gitignored). */
export const VENDORED_ALPHAARK_ROOT = path.join(REPO_ROOT, 'training', 'alphaark');
export const TRAINING_PROFILE = 'vanilla:act3autochess@V3_1_1';
/** Fork reward profile: lower survival-only credit, stronger Final Assault / Hidden Core completion and speed. */
export const FORK_REWARD = Object.freeze({
  ECON_REAL_SURV: '3',
  ECON_REAL_FA: '15',
  ECON_REAL_HC: '15',
  ECON_REAL_TB_MODE: 'linear',
  ECON_REAL_TB_FA: '0.5',
  ECON_REAL_TB_HC: '0.5',
});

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
  const ids = trainingPlugins(opts);
  return ids.length ? `${TRAINING_PROFILE}+plugins:${ids.join('+')}` : TRAINING_PROFILE;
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
function pathsOf(outRoot, alphaarkRoot) {
  return {
    outRoot: path.resolve(outRoot),
    alphaarkRoot: path.resolve(alphaarkRoot),
    repo: path.resolve(outRoot, 'repo'),
    generated: path.resolve(outRoot, 'generated'),
    runs: path.resolve(outRoot, 'runs'),
    tables: path.resolve(outRoot, 'generated', 'tables_v3_1_1.json'),
    diy: path.resolve(outRoot, 'generated', 'diy_v3_1_1.json'),
    diyPool: path.resolve(outRoot, 'generated', 'diy_pool.json'),
    simdata: path.resolve(outRoot, 'generated', 'simdata_v3_1_1_diy_p1.json'),
  };
}

function copyTree(src, dst) {
  fs.cpSync(src, dst, { recursive: true, force: true });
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

/** Copy the full fork DIY pool (wisdel included): the Rust engine now ships every fork kit. */
export function stageDiyPool(outPath, srcPath = FORK_DIY_POOL) {
  const src = JSON.parse(fs.readFileSync(srcPath, 'utf8'));
  const entries = Array.isArray(src.pool) ? src.pool : [];
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify({ ...src, pool: entries }, null, 2));
  return { kept: entries.length, dropped: 0 };
}

/** Kept as a compatibility report: all fork content is implemented in the vendored Rust engine, so nothing is rewritten. */
export function normalizeSimdata() { return { changed: 0, droppedSubs: 0, droppedTokenKits: 0, droppedEnemyKits: 0 }; }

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
async function prepare(P, opts = {}) {
  if (!fs.existsSync(P.alphaarkRoot)) throw new Error(`AlphaArk root not found: ${P.alphaarkRoot} (set ALPHAARK_ROOT or --alphaark)`);
  for (const rel of Object.values(ALPHAARK_GEN)) {
    const f = path.join(P.alphaarkRoot, rel);
    if (!fs.existsSync(f)) throw new Error(`AlphaArk generator not found: ${f}`);
  }
  console.log(`[alphaark] staging fork data: ${fmt(VERSION_DIR)} -> ${fmt(P.repo)}`);
  fs.rmSync(P.repo, { recursive: true, force: true });
  fs.mkdirSync(P.repo, { recursive: true });
  for (const dir of ['server', 'shared', 'tools', 'data']) copyTree(path.join(REPO_ROOT, dir), path.join(P.repo, dir));
  // server modules import a few browser-side helpers (fx plugin format, studio templates); copy only the code subsets
  for (const dir of ['js', 'studio', 'i18n', 'css']) copyTree(path.join(REPO_ROOT, 'public', dir), path.join(P.repo, 'public', dir));
  fs.copyFileSync(path.join(REPO_ROOT, 'package.json'), path.join(P.repo, 'package.json'));
  // the fork's native V3_1_1 stages/waves are replaced in the staging copy only
  const stagedVersion = path.join(P.repo, 'data', 'versions', ALPHAARK_VERSION_SLUG);
  fs.rmSync(stagedVersion, { recursive: true, force: true });
  convertVersionData(VERSION_DIR, stagedVersion);
  const pluginIds = trainingPlugins(opts);
  P.profile = TRAINING_PROFILE;
  if (pluginIds.length) {
    fs.mkdirSync(P.generated, { recursive: true });
    const { set, files } = await materializePlugins(P, pluginIds);
    for (const [rel, rec] of files) {
      if (!rel.startsWith('data/')) continue;
      const name = rel.slice(5); const dst = path.join(stagedVersion, name);
      if (name === 'stages.json') fs.writeFileSync(dst, JSON.stringify(convertForkStages(JSON.parse(rec.body.toString('utf8')))));
      else if (name === 'waves.json') fs.writeFileSync(dst, JSON.stringify(convertForkWaves(JSON.parse(rec.body.toString('utf8')))));
      else fs.writeFileSync(dst, rec.body);
    }
    P.profile = `${TRAINING_PROFILE}+plugins:${pluginIds.join('+')}@${set.cs.slice(0, 12)}`;
    P.contentSet = set.cs;
    console.log(`[alphaark] plugin content set ${pluginIds.join(',')} composed on V3_1_1 (cs ${set.cs?.slice(0, 12)})`);
  }
  linkNodeModules(REPO_ROOT, P.repo);
  fs.mkdirSync(P.generated, { recursive: true });
  const diyPool = stageDiyPool(P.diyPool);

  const genEnv = {
    ...process.env,
    SP_REPO: P.repo,
    ECON_VERSION: ALPHAARK_VERSION,
    ECON_DIY_POOL: P.diyPool,
    PYTHONUTF8: '1',
  };
  run(process.execPath, [path.join(P.alphaarkRoot, ALPHAARK_GEN.tables), P.tables, '--version', ALPHAARK_VERSION],
    { cwd: P.alphaarkRoot, env: genEnv, label: 'gen_tables' });
  run(process.execPath, [path.join(P.alphaarkRoot, ALPHAARK_GEN.diy), P.diy, '--version', ALPHAARK_VERSION],
    { cwd: P.alphaarkRoot, env: genEnv, label: 'gen_diy' });
  run(process.execPath, [path.join(P.alphaarkRoot, ALPHAARK_GEN.simdata), P.simdata, '--version', ALPHAARK_VERSION,
    '--potential', '1', '--diy', P.diy], { cwd: P.alphaarkRoot, env: genEnv, label: 'gen_simdata' });
  console.log(`[alphaark] DIY pool staged (kept ${diyPool.kept}, dropped ${diyPool.dropped} unsupported) -> ${fmt(P.diyPool)}`);
  for (const f of [P.tables, P.diy, P.simdata]) {
    const st = fs.statSync(f);
    console.log(`[alphaark] wrote ${fmt(f)} (${st.size} bytes)`);
  }
  console.log(`[alphaark] prepared staging fork data at ${fmt(P.outRoot)}`);
}

/** Environment for sh_env / ppo_attn.py over the staging fork snapshot (mirrors AlphaArk env.sh + formal rules). */
export function alphaarkForkEnv(P, extra = {}) {
  const net = extra.net || path.join(P.alphaarkRoot, 'models', 'econ-v0.3.1');
  const shBin = extra.shBin || path.join(P.alphaarkRoot, 'engine', 'target', 'release', process.platform === 'win32' ? 'sh_env.exe' : 'sh_env');
  const genrs = extra.genrs || path.join(P.alphaarkRoot, 'models', 'placement-v0.2.0.genrs');
  const potential = String(extra.potential ?? 1);
  const env = {
    ...process.env,
    SP_REPO: P.repo,
    ECON_VERSION: ALPHAARK_VERSION,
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
    ECON_DIY: '1',
    ECON_DIY_POOL: P.diyPool || FORK_DIY_POOL,
    SH_DIY: P.diy,
    ECON_MORPHFEAT: '1',
    ECON_LINEUP14: '1',
    SH_TABLES: P.tables,
    SH_LOADOUT: path.join(REPO_ROOT, 'server', 'ai', 'alphaark', 'econ', 'versions', 'v3_1_1', 'loadout.json'),
    ECON_POTENTIAL: potential,
    ECON_CULTIVATE: '6=3,*=0',
    SH_SIMDATA: P.simdata,
    GENRS: genrs,
    ECON_GEN_RS: genrs,
    ECON_GEN_MODE: 'b',
    ECON_MODE: 'mode_single_20',
    // The fork's own V3_1_1 version data runs the official PRTS table (config.modes.mode_single_20.enemyScale):
    // empty SH_ENEMY_BUFFS makes the Rust env read that table, not AlphaArk's in-game-recorded buff list.
    SH_ENEMY_BUFFS: '',
    ECON_DIY_TIERS: '5',
    SH_BIN: shBin,
    ECON_SH_ENV: shBin,
    NET: net,
    // rules of the formal test / AlphaArk training runs
    ECON_OFFER_WAIT: '1',
    SH_ITEM_ROW: '1',
    ECON_ITEM_DESTROY: '0',
    ECON_OFFER_FEAT: '1',
    ECON_MERGE_FEAT: '1',
    SH_COCOON_FIX: '1',
    SH_NO_AUTOSELL: '1',
    SH_DEV_FIXES: 'all',
    SH_OFFER_LOCK: '1',
    SH_LIVE_LAYERS: 'all',
    // fork V3_1_1 plays the configured 2× boss clock (bossRules.timeScale) and its 500000 boss pool HP; the
    // real-fix bossclock (1.5×) and poolextra (+1%) would diverge from the fork server
    SH_REAL_FIXES: 'all,-bossclock,-poolextra',
    ECON_NO_ITEM_SELL: '1',
    SH_MAP_FEAT: '1',
    SH_BOSSES: '1',
    // AlphaArk's training-only curricula (hidden-core branches, hard stages/enemy types, mimic item); ppo_attn strips
    // them from its own evals via ECON_TRAIN_ONLY, and evalMode clears them for direct sh_env evaluations.
    SH_HC_BRANCH: 'random:2',
    SH_STAGE_W: 'm09:5,m12:5,m04:2',
    SH_ETYPE_W: 'REBORN:3,FLY:2,TIMES:2,INVISIBLE:1.5',
    SH_ITEM_W: 'chess_item_5_03_e_a:3',
    ECON_TRAIN_ONLY: 'SH_HC_BRANCH,SH_STAGE_W,SH_ETYPE_W,SH_ITEM_W',
    ALPHAARK_PROFILE: P.profile || TRAINING_PROFILE,
  };
  // fork reward profile (unless the caller set a reward override in the environment)
  for (const [k, v] of Object.entries(FORK_REWARD)) if (env[k] === undefined || env[k] === '') env[k] = v;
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
  for (const k of ['SH_BAN_W', 'SH_CORE_BAN_W', 'SH_CORE_GROUP', 'SH_CORE_CHOICE', 'ECON_DYNBAN', 'ECON_DYNBAN_FILE',
    'ECON_GEN_SEARCH', 'SH_TOK', 'SH_LITE', 'SH_ENEMY_BLEND', 'ECON_GEN_LABEL_HARD']) delete env[k];
  if (extra.evalMode) {
    for (const k of ['SH_HC_BRANCH', 'SH_STAGE_W', 'SH_ETYPE_W', 'SH_ITEM_W', 'ECON_TRAIN_ONLY']) delete env[k];
    env.SH_LITE = '1';
    env.SH_CORE_CHOICE = 'model';
    // formal AlphaArk evaluation (all six hidden cores from the Hidden Core round's start); training samples random:2
    env.SH_HC_BRANCH = 'boss_8:0.1666667,boss_9:0.1666667,boss_10:0.1666667,boss_14:0.1666667,boss_15:0.1666667,boss_16:0.1666665';
  }
  return env;
}

function assertPrepared(P) {
  for (const f of [P.tables, P.diy, P.diyPool, P.simdata, path.join(P.repo, 'data', 'versions', ALPHAARK_VERSION_SLUG, 'stages.json')]) {
    if (!fs.existsSync(f)) throw new Error(`missing ${fmt(f)} — run "node tools/alphaark/fork-training.mjs prepare" first`);
  }
}

function evalGame(P, opts, { games, seed, jobs, greedy, tag, evalMode }) {
  assertPrepared(P);
  const out = path.join(P.runs, tag);
  fs.rmSync(out, { recursive: true, force: true });
  fs.mkdirSync(P.runs, { recursive: true });
  // sh_env calls create_dir_all(out) and panics with PermissionDenied on Windows when the parent exists but out does not
  fs.mkdirSync(out, { recursive: true });
  const env = alphaarkForkEnv(P, { net: opts.net ? path.resolve(opts.net) : undefined, potential: opts.potential, evalMode });
  const exe = env.SH_BIN;
  if (!fs.existsSync(exe)) throw new Error(`sh_env not found: ${fmt(exe)} — build AlphaArk engine/target/release/sh_env`);
  run(exe, [out, 'policy', String(games), String(seed), env.NET, greedy ? '1' : '0', String(jobs)],
    { cwd: path.join(P.alphaarkRoot, 'training', 'econ', 'full'), env, label: `sh_env ${tag}` });
}

function train(P, opts, { iters, games, jobs }) {
  assertPrepared(P);
  const env = alphaarkForkEnv(P, { net: opts.net, potential: opts.potential });
  const python = opts.python || process.env.ALPHAARK_PYTHON || 'python';
  const init = path.resolve(opts.init || path.join(P.alphaarkRoot, 'models', 'econ-v0.3.1.pt'));
  const runDir = path.resolve(opts['run-dir'] || path.join(P.runs, opts.run || 'ppo'));
  if (!fs.existsSync(init)) throw new Error(`init checkpoint not found: ${fmt(init)}`);
  fs.mkdirSync(P.runs, { recursive: true });
  const script = path.join(P.alphaarkRoot, 'training', 'econ', 'full', 'attn', 'ppo_attn.py');
  console.log(`[alphaark] PPO on fork staging data: init ${fmt(init)} -> ${fmt(runDir)} (${iters} iters × ${games} games, jobs ${jobs})`);
  run(python, ['-X', 'utf8', script, '--mode', 'single_20', init, runDir, String(iters), String(games), String(jobs)],
    { cwd: P.alphaarkRoot, env, label: 'ppo_attn' });
}

function placement(P, opts, { maxIts, maxHours, B, K, threads }) {
  assertPrepared(P);
  const env = alphaarkForkEnv(P, { net: opts.net, potential: opts.potential });
  const python = opts.python || process.env.ALPHAARK_PYTHON || 'python';
  const init = path.resolve(opts.init || path.join(P.alphaarkRoot, 'models', 'placement-v0.2.0.pt'));
  if (!fs.existsSync(init)) throw new Error(`placement checkpoint not found: ${fmt(init)}`);
  const outDir = path.resolve(opts['run-dir'] || path.join(P.runs, opts.run || 'placement'));
  const tmpDir = path.join(P.runs, 'rl-tmp', opts.run || 'placement');
  fs.mkdirSync(outDir, { recursive: true }); fs.mkdirSync(tmpDir, { recursive: true });
  const script = path.join(P.alphaarkRoot, 'training', 'train', 'gen', 'rl_gen.py');
  run(python, ['-X', 'utf8', script, '--sh-env', env.SH_BIN, '--net', env.NET, '--init', init, '--out', outDir,
    '--tmp', tmpDir, '--resume', '1', '--obj', 'norm', '--mu', 'training/train/gen/mu_v0.3.0.json',
    '--real', '1', '--gen', '1', '--diy', '1', '--prep-end', '1', '--pn', '0.4', '--hardban', '0.3',
    '--B', String(B), '--K', String(K), '--seeds', '4', '--threads', String(threads), '--cap', '3000', '--refill', '512',
    '--max-its', String(maxIts), '--max-hours', String(maxHours), '--hold-every', '100', '--save-every', '25', '--export-final', '1'],
  { cwd: P.alphaarkRoot, env, label: 'rl_gen' });
}
export async function main(argv = process.argv.slice(2)) {
  const { positional, opts } = parseArgs(argv);
  const cmd = positional[0];
  const profile = assertTrainingProfile(opts);
  const alphaarkRoot = opts.alphaark || process.env.ALPHAARK_ROOT || VENDORED_ALPHAARK_ROOT;
  const outRoot = opts.out || process.env.ALPHAARK_FORK_OUT
    || path.join(alphaarkRoot, '.runs', `fork-${ALPHAARK_VERSION_SLUG.split('-').pop()}`);
  const P = pathsOf(outRoot, alphaarkRoot);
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
      placement(P, opts, { maxIts: Number(opts['max-its'] ?? 5), maxHours: Number(opts['max-hours'] ?? 1), B: Number(opts.B ?? 16), K: Number(opts.K ?? 8), threads: Number(opts.threads ?? 6) });
      return;
    default:
      console.log('usage: node tools/alphaark/fork-training.mjs <prepare|smoke|eval|train|placement> [--alphaark DIR] [--out DIR] [--plugin id,...] [options]');
      if (cmd) throw new Error(`unknown command: ${cmd}`);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();

#!/usr/bin/env node
// training/parity/parity-check.mjs
//
// Phase 1 design/skeleton for JS <-> Rust parity. It audits the staging
// prerequisites for one training version and reports the capability gaps from
// capability-manifest.mjs. It never launches training, cargo or Python; the
// real battle/token replay harness is a Phase 2 deliverable (see README).

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildManifest, defaultRepoRoot, resolveEnvironment, VERSION_SPECS, relPath } from './capability-manifest.mjs';

export const PARITY_SCHEMA = 'training-parity-check/1';

function isDir(p) {
  try { return fs.statSync(p).isDirectory(); } catch { return false; }
}

function isFile(p) {
  try { return fs.statSync(p).isFile(); } catch { return false; }
}

function versionSpec(raw) {
  const id = { act2: 'act2autochess', covenant: 'act2autochess', v3_1: 'act3autochess@V3_1', V3_1: 'act3autochess@V3_1', v3_1_1: 'act3autochess@V3_1_1', V3_1_1: 'act3autochess@V3_1_1' }[raw] || raw;
  return VERSION_SPECS.find((v) => v.id === id) || null;
}

function check(id, required, file, note = '') {
  return { id, required, present: isFile(file), path: file, note };
}

/**
 * Build a dry-run parity readiness report for one version.
 * @param {{ repoRoot?: string, version?: string, manifest?: object, engineDir?: string, runsRoot?: string, dataRoot?: string }} [opts]
 */
export function parityCheck(opts = {}) {
  const spec = versionSpec(String(opts.version || 'act3autochess@V3_1_1'));
  if (!spec) throw new Error(`unknown version "${opts.version}" (use act2autochess, act3autochess@V3_1, act3autochess@V3_1_1)`);
  const env = resolveEnvironment({
    repoRoot: opts.repoRoot || defaultRepoRoot(),
    engineDir: opts.engineDir,
    runsRoot: opts.runsRoot,
    dataRoot: opts.dataRoot,
  });
  const manifest = opts.manifest || buildManifest({
    repoRoot: env.repoRoot,
    engineDir: opts.engineDir,
    runsRoot: opts.runsRoot,
    dataRoot: opts.dataRoot,
  });
  const v = manifest.versions[spec.id];
  const checkEnv = manifest.repo;

  const genCandidates = [];
  for (const runs of [env.runs.path, path.join(env.repoRoot, 'training/.runs'), path.join(env.repoRoot, 'training/alphaark/.runs')]) {
    const d = path.join(runs, spec.stagingDirName, 'generated');
    if (!genCandidates.includes(d)) genCandidates.push(d);
  }
  const genDir = genCandidates.find(isDir) || genCandidates[0];
  const simdataFile = v.simdata.path ? path.join(env.repoRoot, v.simdata.path) : path.join(genDir, spec.simdataFile);
  const modelDirCandidates = ['training/models', 'training/alphaark/models'].map((d) => path.join(env.repoRoot, d));
  const modelDir = modelDirCandidates.find(isDir) || modelDirCandidates[0];
  const placementFile = spec.id === 'act3autochess@V3_1_1'
    ? path.join(modelDir, 'placement-v0.2.0.genrs')
    : path.join(env.runs.path, spec.stagingDirName, 'genrs', spec.genrsFile);
  const binExe = path.join(env.engine.path, 'target', 'release', process.platform === 'win32' ? 'sh_env.exe' : 'sh_env');
  const binPlain = path.join(env.engine.path, 'target', 'release', 'sh_env');
  const shEnv = isFile(binExe) ? binExe : (isFile(binPlain) ? binPlain : binExe);

  const checks = [
    check('simdata', true, simdataFile, `source=${v.simdata.source}`),
    check('tables', true, path.join(genDir, spec.tablesFile), 'fork-training prepare output'),
    ...(spec.diy ? [check('diy', true, path.join(genDir, spec.diyFile), 'DIY selection table')] : []),
    ...(spec.diy ? [check('diyPool', true, path.join(genDir, spec.diyPoolFile), 'DIY pool')] : []),
    check('placementGenrs', true, placementFile, 'placement generator (or staged placeholder for a first smoke)'),
    check('shEnvBinary', true, shEnv, 'release binary built from the Rust engine source'),
    check('econNetWeights', false, path.join(modelDir, 'econ-v0.3.1.pt'), 'needed for policy/eval, not for token/static audits'),
    check('jsTrainer', false, path.join(env.repoRoot, 'training/trainer/train/ppo_attn.py'), 'Python trainer/real reward harness (optional; not vendored in every layout)'),
  ];

  const cap = v.capabilities;
  const parity = {
    tokenKitIds: { total: cap.tokenKitIds.total, covered: cap.tokenKitIds.covered, missing: cap.tokenKitIds.missing },
    chessKitKeys: { total: cap.chessKitKeys.total, covered: cap.chessKitKeys.covered, missing: cap.chessKitKeys.missing },
    enemyKits: { available: cap.enemyKits.available, hasKit: cap.enemyKits.hasKit, covered: cap.enemyKits.covered, missing: cap.enemyKits.missing },
    subProfessions: { total: cap.subProfessions.total, covered: cap.subProfessions.covered, missing: cap.subProfessions.missing },
  };

  const blockers = checks.filter((c) => c.required && !c.present).map((c) => `${c.id}: missing ${relPath(env.repoRoot, c.path)}`);
  const gapMessages = [];
  if (cap.chessKitKeys.missing.length) gapMessages.push(`Rust kitKey dispatch missing ${cap.chessKitKeys.missing.length} keys (fall back to the generic kit): ${cap.chessKitKeys.missing.slice(0, 10).join(', ')}${cap.chessKitKeys.missing.length > 10 ? ', ...' : ''}`);
  if (cap.subProfessions.missing.length) gapMessages.push(`Rust professions.rs has no explicit SUB arm for: ${cap.subProfessions.missing.join(', ')}`);
  if (cap.tokenKitIds.missing.length) gapMessages.push(`Rust tokens.rs token_kit missing ${cap.tokenKitIds.missing.length} tokenKitIds: ${cap.tokenKitIds.missing.join(', ')}`);
  if (cap.enemyKits.missing.length) gapMessages.push(`Rust ekits.rs kit_for missing ${cap.enemyKits.missing.length} hasKit enemies: ${cap.enemyKits.missing.slice(0, 10).join(', ')}${cap.enemyKits.missing.length > 10 ? ', ...' : ''}`);
  const needed = [...blockers, ...gapMessages];
  needed.push('Real battle parity is not automated in Phase 1: Phase 2 compares JS simrun and Rust sh_env/sim_check on the same seed, loadout, stage and battle input (step/checkpoint trace) before claiming token/real parity.');
  const stagingReady = blockers.length === 0;
  const staticGaps = (cap.chessKitKeys.missing.length + cap.subProfessions.missing.length + cap.tokenKitIds.missing.length + cap.enemyKits.missing.length);

  return {
    schema: PARITY_SCHEMA,
    version: spec.id,
    dryRun: true,
    stagingReady,
    staticGapCount: staticGaps,
    readyForRealParity: false,
    note: 'Phase 1 dry-run audit only: real JS/Rust battle parity harness is Phase 2 and is not wired here.',
    repo: {
      engineDir: checkEnv.engineDir,
      runsDir: checkEnv.runsDir,
      dataDir: checkEnv.dataDir,
    },
    checks,
    parity,
    blockers,
    needed,
    commands: {
      prepareStaging: `node tools/alphaark/fork-training.mjs prepare --version ${spec.id}`,
      manifest: 'node training/parity/capability-manifest.mjs --json parity-manifest.json',
      tokenAudit: `node training/parity/parity-check.mjs --version ${spec.id} --json`,
      rustSmokePlan: `node tools/alphaark/fork-training.mjs smoke --version ${spec.id}`,
      realParityPlan: 'Phase 2: compare a deterministic JS simrun trace with Rust sh_env/sim_check on the same staging inputs',
    },
  };
}

export function formatParityReport(report) {
  const lines = [];
  lines.push(`Training parity check (${report.schema}) version=${report.version} dryRun=${report.dryRun}`);
  lines.push(`stagingReady=${report.stagingReady} staticGapCount=${report.staticGapCount} readyForRealParity=${report.readyForRealParity}`);
  if (report.note) lines.push(report.note);
  lines.push('Prerequisites:');
  for (const c of report.checks) {
    const tag = c.present ? 'ok' : (c.required ? 'MISSING' : 'optional-missing');
    lines.push(`  [${tag}] ${c.id}: ${c.path}${c.note ? ` (${c.note})` : ''}`);
  }
  lines.push('Capability gaps:');
  lines.push(`  chess kitKeys missing: ${report.parity.chessKitKeys.missing.length}/${report.parity.chessKitKeys.total ?? 'n/a'}`);
  lines.push(`  subProfessions missing: ${report.parity.subProfessions.missing.length}/${report.parity.subProfessions.total ?? 'n/a'}${report.parity.subProfessions.missing.length ? ` [${report.parity.subProfessions.missing.join(', ')}]` : ''}`);
  lines.push(`  tokenKitIds missing: ${report.parity.tokenKitIds.missing.length}/${report.parity.tokenKitIds.total ?? 'n/a'}${report.parity.tokenKitIds.missing.length ? ` [${report.parity.tokenKitIds.missing.join(', ')}]` : ''}`);
  lines.push(`  enemy hasKit missing: ${report.parity.enemyKits.missing.length}/${report.parity.enemyKits.hasKit ?? 'n/a'}`);
  lines.push('Needed:');
  for (const n of report.needed) lines.push(`  - ${n}`);
  return lines.join('\n');
}

export const PARITY_USAGE = [
  'usage: node training/parity/parity-check.mjs [--version act2autochess|act3autochess@V3_1|act3autochess@V3_1_1]',
  '       [--manifest <path>] [--json] [--strict] [--repo <dir>] [--engine <dir>] [--runs <dir>] [--data <dir>]',
  '  --json        print the JSON report instead of the human summary',
  '  --manifest    reuse an existing capability manifest JSON instead of rebuilding it',
  '  --strict      exit 1 when required staging prerequisites are missing',
  '  (dry-run only: this Phase 1 tool never runs cargo, Python or training)',
].join('\n');

export function parseParityArgs(argv) {
  const o = { version: 'act3autochess@V3_1_1', manifest: null, json: false, strict: false, repoRoot: null, engineDir: null, runsRoot: null, dataRoot: null, help: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const need = () => {
      const v = argv[++i];
      if (v === undefined || v.startsWith('--')) throw new Error(`missing value for ${a}`);
      return v;
    };
    if (a === '--version') o.version = need();
    else if (a === '--manifest') o.manifest = need();
    else if (a === '--json') o.json = true;
    else if (a === '--strict') o.strict = true;
    else if (a === '--repo') o.repoRoot = need();
    else if (a === '--engine') o.engineDir = need();
    else if (a === '--runs') o.runsRoot = need();
    else if (a === '--data') o.dataRoot = need();
    else if (a === '--help' || a === '-h') o.help = true;
    else throw new Error(`unknown option: ${a}`);
  }
  return o;
}

export function main(argv = process.argv.slice(2)) {
  let o;
  try { o = parseParityArgs(argv); } catch (err) {
    console.error(String(err.message || err));
    console.error(PARITY_USAGE);
    process.exitCode = 2;
    return;
  }
  if (o.help) { console.log(PARITY_USAGE); return; }
  let manifest = null;
  if (o.manifest) {
    try { manifest = JSON.parse(fs.readFileSync(path.resolve(o.manifest), 'utf8')); } catch (err) {
      console.error(`cannot read manifest ${o.manifest}: ${err.message}`);
      process.exitCode = 1;
      return;
    }
  }
  let report;
  try {
    report = parityCheck({ repoRoot: o.repoRoot || defaultRepoRoot(), version: o.version, manifest, engineDir: o.engineDir, runsRoot: o.runsRoot, dataRoot: o.dataRoot });
  } catch (err) {
    console.error(String(err.message || err));
    process.exitCode = 1;
    return;
  }
  if (o.json) process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  else console.log(formatParityReport(report));
  if (o.strict && report.blockers.length > 0) process.exitCode = 1;
}

const invoked = process.argv[1] ? path.resolve(process.argv[1]) : '';
if (invoked && invoked.toLowerCase() === path.resolve(fileURLToPath(import.meta.url)).toLowerCase()) {
  main();
}

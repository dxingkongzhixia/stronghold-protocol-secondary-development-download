#!/usr/bin/env node
// training/parity/capability-manifest.mjs
//
// Phase 1 parity / capability audit for owning the training stack.
// Pure Node ESM: reads the fork's game data, staged simdata and the Rust
// engine sources, and emits a deterministic JSON capability manifest plus a
// short human summary. Nothing is written unless --json/--out is given.
//
// Files are discovered at runtime so the script survives the
// training/alphaark -> training/{engine,trainer,tools,tables,profiles} move:
//   engine:  training/engine/src        or training/alphaark/engine/src
//   runs:    training/alphaark/.runs    (also training/.runs, training/runs)
//   data:    data/ (act2) and data/versions/act3autochess-v3_1{,_1}/

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

export const SCHEMA = 'training-parity-capability/1';
export const TOOL = 'training/parity/capability-manifest.mjs';

/** Version registry used by the fork's training profiles (tools/alphaark/fork-training.mjs FORK_VERSIONS). */
export const VERSION_SPECS = Object.freeze([
  Object.freeze({
    id: 'act2autochess',
    short: 'act2',
    slug: '',
    suffix: 'v3_1_1',
    stageFamily: 'covenant',
    canonicalStagePrefix: 'act2autochess',
    acceptedStagePrefixes: Object.freeze(['act1autochess', 'act2autochess']),
    stageAliases: Object.freeze(['act1', 'act2']),
    trainingProfile: 'vanilla:act2autochess',
    rewardProfile: 'FORK_REWARD_ACT2',
    econVersion: 'act3autochess@V3_1',
    econTag: 'act2autochess',
    diy: false,
    plugins: 'unsupported',
    stagingDirName: 'fork-act2',
    simdataFile: 'simdata_v3_1_1_diy_p1.json',
    simdataFallbacks: Object.freeze(['unpruned_sim.json']),
    tablesFile: 'tables_v3_1_1.json',
    diyFile: null,
    diyPoolFile: 'diy_pool.json',
    genrsFile: 'placement-act2.genrs',
  }),
  Object.freeze({
    id: 'act3autochess@V3_1',
    short: 'v3_1',
    slug: 'act3autochess-v3_1',
    suffix: 'v3_1',
    stageFamily: 'regulation',
    canonicalStagePrefix: 'act3autochess',
    acceptedStagePrefixes: Object.freeze(['act3autochess']),
    stageAliases: Object.freeze(['act3']),
    trainingProfile: 'vanilla:act3autochess@V3_1',
    rewardProfile: 'FORK_REWARD',
    econVersion: 'act3autochess@v3_1',
    econTag: 'v3_1',
    diy: true,
    plugins: 'unsupported',
    stagingDirName: 'fork-v3_1',
    simdataFile: 'simdata_v3_1_diy_p1.json',
    simdataFallbacks: Object.freeze(['simdata_v3_1_test.json', 'simdata_v3_1_1_diy_p1.json']),
    tablesFile: 'tables_v3_1.json',
    diyFile: 'diy_v3_1.json',
    diyPoolFile: 'diy_pool.json',
    genrsFile: 'placement-v3_1.genrs',
  }),
  Object.freeze({
    id: 'act3autochess@V3_1_1',
    short: 'v3_1_1',
    slug: 'act3autochess-v3_1_1',
    suffix: 'v3_1_1',
    stageFamily: 'regulation',
    canonicalStagePrefix: 'act3autochess',
    acceptedStagePrefixes: Object.freeze(['act3autochess']),
    stageAliases: Object.freeze(['act3']),
    trainingProfile: 'vanilla:act3autochess@V3_1_1',
    rewardProfile: 'FORK_REWARD',
    econVersion: 'act3autochess@V3_1_1',
    econTag: 'v3_1_1',
    diy: true,
    plugins: 'data-only',
    stagingDirName: 'fork-v3_1_1',
    simdataFile: 'simdata_v3_1_1_diy_p1.json',
    simdataFallbacks: Object.freeze([]),
    tablesFile: 'tables_v3_1_1.json',
    diyFile: 'diy_v3_1_1.json',
    diyPoolFile: 'diy_pool.json',
    genrsFile: 'placement-v0.2.0.genrs',
  }),
]);

/** Global stage prefix -> activity family alias map (act1/act2 are the covenant data, act3 is regulation). */
export const STAGE_ALIAS_MAP = Object.freeze({
  act1: 'act2autochess',
  act2: 'act2autochess',
  act3: 'act3autochess',
});

const KIT_DISPATCH_FILES = Object.freeze([
  'mod', 'batch_a', 'batch_b', 'batch_c', 'batch_d', 'batch_e', 'batch_f', 'batch_g', 'fork_custom', 'wisdel',
]);

const CONTENT_RS = {
  professions: 'sim/professions.rs',
  tokens: 'sim/content/tokens.rs',
  ekits: 'sim/content/ekits.rs',
  items: 'sim/content/items.rs',
  bonds: 'sim/content/bonds.rs',
  garrisons: 'sim/content/garrisons.rs',
};

const TOKEN_ARM_MARKER = /^\s*match\s+name\.as_str\(\)\s*\{/;
const SUBPROF_ARM_MARKER = /^\s*match\s+def\.sub_prof/;
const KEY_ARM_MARKER = /\bmatch\s+key\s*\{/;

// ---------------------------------------------------------------------------------------------------------------- paths

function toPosix(p) {
  return String(p).replace(/\\/g, '/');
}

export function relPath(root, target) {
  const rel = path.relative(path.resolve(root), path.resolve(target));
  return toPosix(rel || '.');
}

function isDir(p) {
  try { return fs.statSync(p).isDirectory(); } catch { return false; }
}

function isFile(p) {
  try { return fs.statSync(p).isFile(); } catch { return false; }
}

function readText(file) {
  try { return fs.readFileSync(file, 'utf8'); } catch { return null; }
}

function readJson(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; }
}

function listRsFiles(dir) {
  const out = [];
  const walk = (d) => {
    let entries;
    try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const e of entries) {
      const full = path.join(d, e.name);
      if (e.isDirectory()) walk(full);
      else if (e.isFile() && e.name.endsWith('.rs')) out.push(full);
    }
  };
  walk(dir);
  return out;
}

function uniqueSorted(list) {
  return [...new Set(list.filter((x) => typeof x === 'string' && x.length > 0))].sort();
}

export function defaultRepoRoot() {
  return path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
}

/** Resolve engine/runs/data roots at runtime, tolerating the training/* move. */
export function resolveEnvironment({ repoRoot = defaultRepoRoot(), engineDir = null, runsRoot = null, dataRoot = null } = {}) {
  const repo = path.resolve(repoRoot);
  const pickDir = (explicit, candidates, expected) => {
    if (explicit) {
      const abs = path.resolve(repo, explicit);
      return { path: abs, relative: relPath(repo, abs), exists: isDir(abs), expected };
    }
    for (const c of candidates) {
      const abs = path.resolve(repo, c);
      if (isDir(abs)) return { path: abs, relative: relPath(repo, abs), exists: true, expected };
    }
    const first = path.resolve(repo, candidates[0]);
    return { path: first, relative: relPath(repo, first), exists: false, expected };
  };

  const engine = pickDir(engineDir, ['training/engine', 'training/alphaark/engine'], 'engine');
  const src = path.join(engine.path, 'src');
  const runs = pickDir(runsRoot, ['training/alphaark/.runs', 'training/.runs', 'training/runs'], 'runs');
  const data = pickDir(dataRoot, ['data'], 'data');
  return {
    repoRoot: repo,
    engine: { ...engine, src, srcRelative: relPath(repo, src), srcExists: isDir(src) },
    runs,
    data,
  };
}

export function hashRustSources(srcDir) {
  if (!isDir(srcDir)) return { sourceHash: null, files: 0 };
  const files = listRsFiles(srcDir).sort((a, b) => (toPosix(a) < toPosix(b) ? -1 : toPosix(a) > toPosix(b) ? 1 : 0));
  const h = crypto.createHash('sha256');
  for (const file of files) {
    h.update(toPosix(path.relative(srcDir, file)));
    h.update('\0');
    h.update(fs.readFileSync(file));
    h.update('\0');
  }
  return { sourceHash: h.digest('hex'), files: files.length };
}

function sha256File(file) {
  try {
    return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
  } catch {
    return null;
  }
}

// -------------------------------------------------------------------------------------------------------- Rust parsing

/**
 * Extract the body of a Rust function starting at `signature` by balancing braces.
 * Strings, char literals, line comments and block comments are skipped.
 */
export function extractFunctionBody(source, signature) {
  const start = source.indexOf(signature);
  if (start < 0) return null;
  const open = source.indexOf('{', start + signature.length);
  if (open < 0) return null;
  let depth = 0;
  for (let i = open; i < source.length; i++) {
    const ch = source[i];
    const next = source[i + 1];
    if (ch === '/' && next === '/') {
      const eol = source.indexOf('\n', i);
      if (eol < 0) return source.slice(open + 1);
      i = eol;
      continue;
    }
    if (ch === '/' && next === '*') {
      let d = 1;
      i += 2;
      for (; i < source.length && d > 0; i++) {
        if (source[i] === '/' && source[i + 1] === '*') { d++; i++; }
        else if (source[i] === '*' && source[i + 1] === '/') { d--; i++; }
      }
      i--;
      continue;
    }
    if (ch === '"') {
      i++;
      for (; i < source.length; i++) {
        if (source[i] === '\\') { i++; continue; }
        if (source[i] === '"') break;
      }
      continue;
    }
    if (ch === '\'') {
      const m = /^'(?:\\.|[^\\'])'/.exec(source.slice(i, i + 12));
      if (m) { i += m[0].length - 1; continue; }
      continue;
    }
    if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) return source.slice(open + 1, i);
    }
  }
  return source.slice(open + 1);
}

/** Index of the first `=>` outside string literals, or -1. */
function arrowIndex(text) {
  let inStr = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inStr) {
      if (ch === '\\') { i++; continue; }
      if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') { inStr = true; continue; }
    if (ch === '=' && text[i + 1] === '>') return i;
  }
  return -1;
}

function stringLiterals(text) {
  const out = [];
  let i = 0;
  while (i < text.length) {
    if (text[i] !== '"') { i++; continue; }
    let j = i + 1;
    let val = '';
    for (; j < text.length; j++) {
      const c = text[j];
      if (c === '\\') {
        const esc = text[j + 1];
        if (esc === '"' || esc === '\\') val += esc;
        else if (esc === 'n') val += '\n';
        else if (esc === 't') val += '\t';
        else val += `\\${esc ?? ''}`;
        j++;
        continue;
      }
      if (c === '"') break;
      val += c;
    }
    out.push(val);
    i = j + 1;
  }
  return out;
}

/**
 * Parse the top-level arms of a Rust `match` block by line indentation.
 * Returns [{ pattern, keys, guard }] for every arm whose pattern has string
 * literals; wildcard/fallback arms without keys are skipped.
 */
export function parseMatchArms(source, markerRegex) {
  const lines = String(source).split(/\r?\n/);
  let start = -1;
  for (let i = 0; i < lines.length; i++) {
    if (markerRegex.test(lines[i])) { start = i; break; }
  }
  if (start < 0) return [];
  const baseIndent = (lines[start].match(/^\s*/) || [''])[0].length;
  const armIndent = baseIndent + 4;
  const arms = [];
  let buffer = '';
  for (let i = start + 1; i < lines.length; i++) {
    const line = lines[i];
    const indent = (line.match(/^\s*/) || [''])[0].length;
    const trimmed = line.trim();
    if (!trimmed) continue;
    if (indent <= baseIndent && trimmed.startsWith('}')) break;
    if (indent === armIndent && trimmed.startsWith('}')) continue;
    if (indent < armIndent) {
      if (trimmed.startsWith('}')) break;
      continue;
    }
    if (indent === armIndent) {
      if (trimmed.startsWith('//')) continue;
      if (buffer === '' && !trimmed.startsWith('|') && !trimmed.startsWith('"') && !trimmed.startsWith('_') && !/^[A-Za-z_][A-Za-z0-9_]*\s*(?:\||=>|if)/.test(trimmed)) {
        // Not a pattern line (for example a closing continuation token).
        continue;
      }
      buffer = buffer ? `${buffer} ${trimmed}` : trimmed;
    } else if (buffer !== '' && trimmed.startsWith('|')) {
      buffer = `${buffer} ${trimmed}`;
    } else {
      continue;
    }
    const arrow = arrowIndex(buffer);
    if (arrow < 0) continue;
    const pattern = buffer.slice(0, arrow).trim();
    buffer = '';
    const keys = stringLiterals(pattern);
    if (keys.length === 0) continue;
    const guard = /^_\s+if\b/.test(pattern);
    arms.push({ pattern, keys, guard });
  }
  return arms;
}

function armKeys(source, markerRegex, { guardAs = 'keys', filter = null } = {}) {
  const arms = parseMatchArms(source, markerRegex);
  const keys = [];
  const guardKeys = [];
  for (const arm of arms) {
    for (const key of arm.keys) {
      if (filter && !filter(key)) continue;
      if (arm.guard && guardAs !== 'keys') guardKeys.push(key);
      else keys.push(key);
    }
  }
  return { keys: uniqueSorted(keys), guardKeys: uniqueSorted(guardKeys) };
}

/** kitKey string arms of kits/*.rs (`pub fn kit_for` -> match key). */
export function parseKitDispatchArms(source) {
  const body = extractFunctionBody(String(source), 'pub fn kit_for');
  if (body == null) return [];
  return armKeys(body, KEY_ARM_MARKER, { filter: (k) => /^[a-z0-9_]+$/.test(k) }).keys;
}

/** Enemy key arms of ekits.rs (`pub fn kit_for` -> match key), ignoring nested matches. */
export function parseEnemyKitArms(source) {
  const body = extractFunctionBody(String(source), 'pub fn kit_for');
  if (body == null) return [];
  return armKeys(body, KEY_ARM_MARKER, { filter: (k) => k.startsWith('enemy_') }).keys;
}

/** token_kit dispatch: tokenIds names plus direct token-id guards. */
export function parseTokenKitArms(source) {
  const body = extractFunctionBody(String(source), 'pub fn token_kit');
  if (body == null) return { names: [], ids: [], all: [] };
  const names = armKeys(body, TOKEN_ARM_MARKER, { guardAs: 'guard', filter: (k) => !k.startsWith('token_') }).keys;
  const ids = armKeys(body, TOKEN_ARM_MARKER, { guardAs: 'guard', filter: (k) => k.startsWith('token_') }).guardKeys;
  const all = uniqueSorted([...names, ...ids]);
  return { names, ids, all };
}

/** SUB profile arms of professions.rs (`match def.sub_prof ...`). */
export function parseSubProfileArms(source) {
  const keys = armKeys(String(source), SUBPROF_ARM_MARKER, { filter: (k) => k.length > 0 }).keys;
  return keys;
}

/** Executable todo!/unimplemented! markers with line numbers. */
export function parseTodoMarkers(source, file = null) {
  const out = [];
  const lines = String(source).split(/\r?\n/);
  const re = /\b(todo!|unimplemented!)\s*\(\s*(?:"([^"]*)")?/g;
  for (let i = 0; i < lines.length; i++) {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(lines[i])) !== null) {
      out.push({ file, line: i + 1, kind: m[1], message: m[2] ?? '' });
    }
  }
  return out;
}

/** Comment-only todo/unsupported notes (e.g. items.rs "Todo: BY_EFFECT ..."). */
export function parseTodoComments(source) {
  const out = [];
  const lines = String(source).split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const idx = line.indexOf('//');
    if (idx < 0) continue;
    const comment = line.slice(idx).replace(/^\/\/[!/]?\s*/, '').trim();
    if (/\b(todo|unimplemented|unsupported)\b/i.test(comment)) out.push({ line: i + 1, text: comment });
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------- data helpers

/** Count stage/wave ids by their act1/act2/act3 prefix. */
export function countPrefixes(ids) {
  const out = { act1: 0, act2: 0, act3: 0, other: 0 };
  for (const id of ids) {
    const m = /^(act[123])/.exec(String(id));
    if (m) out[m[1]]++;
    else out.other++;
  }
  return out;
}

export function stagePrefixOf(id) {
  const m = /^(act[123])/.exec(String(id));
  return m ? m[1] : 'other';
}

/** Sorted set comparison between data keys and Rust dispatch keys. */
export function coverage(dataKeys, rustKeys) {
  const data = uniqueSorted(dataKeys);
  const rust = new Set(rustKeys);
  const dataSet = new Set(data);
  const missing = data.filter((k) => !rust.has(k));
  const unused = uniqueSorted(rustKeys).filter((k) => !dataSet.has(k));
  return { total: data.length, covered: data.length - missing.length, missing, unused };
}

function resolveSimdata(spec, env) {
  const repo = env.repoRoot;
  const baseDirs = [];
  const pushDir = (d) => { if (d && !baseDirs.includes(d)) baseDirs.push(d); };
  pushDir(env.runs.path);
  pushDir(path.join(repo, 'training/alphaark/.runs'));
  pushDir(path.join(repo, 'training/.runs'));
  pushDir(path.join(repo, 'training/runs'));
  pushDir(path.join(repo, 'training/alphaark/runs'));
  const tried = [];
  const candidateList = [];
  for (const base of baseDirs) {
    const gen = path.join(base, spec.stagingDirName, 'generated');
    candidateList.push({ file: path.join(gen, spec.simdataFile), kind: 'staging' });
    for (const fb of spec.simdataFallbacks || []) {
      candidateList.push({ file: path.join(gen, fb), kind: 'staging-fallback' });
    }
  }
  const seen = new Set();
  for (const c of candidateList) {
    const key = path.resolve(c.file);
    if (seen.has(key)) continue;
    seen.add(key);
    tried.push(relPath(repo, c.file));
    if (isFile(c.file)) return { file: c.file, kind: c.kind, tried };
  }
  return { file: null, kind: 'raw-data-fallback', tried };
}

function stagingGeneratedCandidates(spec, env) {
  const repo = env.repoRoot;
  const dirs = [];
  for (const d of [env.runs.path, path.join(repo, 'training/alphaark/.runs'), path.join(repo, 'training/.runs'), path.join(repo, 'training/runs')]) {
    if (d && !dirs.includes(d)) dirs.push(d);
  }
  return dirs.map((d) => path.join(d, spec.stagingDirName, 'generated'));
}

function findEconTables(spec, env) {
  const repo = env.repoRoot;
  const candidates = [
    `training/tables/versions/${spec.econTag}`,
    `training/trainer/econ/versions/${spec.econTag}`,
    `training/alphaark/training/econ/versions/${spec.econTag}`,
    `training/tables/econ/versions/${spec.econTag}`,
    `training/econ/versions/${spec.econTag}`,
  ];
  for (const c of candidates) {
    const abs = path.join(repo, c);
    if (isDir(abs)) return { path: c, present: true };
  }
  return { path: candidates[0], present: false };
}

function findProfileFile(spec, env) {
  const repo = env.repoRoot;
  const candidates = [
    `training/profiles/${spec.slug || spec.id}.json`,
    `training/alphaark/profiles/${spec.slug || spec.id}.json`,
  ];
  for (const c of candidates) {
    const abs = path.join(repo, c);
    if (isFile(abs)) return { path: c, json: readJson(abs) };
  }
  return { path: null, json: null };
}

function summarizeSimdataLoaded(sim) {
  const chess = sim?.chess && typeof sim.chess === 'object' ? sim.chess : {};
  const tokens = sim?.tokens && typeof sim.tokens === 'object' ? sim.tokens : {};
  const enemies = sim?.enemies && typeof sim.enemies === 'object' ? sim.enemies : {};
  const stages = sim?.stages && typeof sim.stages === 'object' ? sim.stages : {};
  const game = sim?.game && typeof sim.game === 'object' ? sim.game : {};
  const chessValues = Object.values(chess).filter((v) => v && typeof v === 'object');
  const enemyValues = Object.values(enemies).filter((v) => v && typeof v === 'object');
  const kitKeys = uniqueSorted(chessValues.map((v) => (typeof v.kitKey === 'string' ? v.kitKey : null)));
  const hasKitIds = uniqueSorted(Object.entries(enemies).filter(([, v]) => v && v.hasKit === true).map(([k]) => k));
  const hasBossKitIds = uniqueSorted(Object.entries(enemies).filter(([, v]) => v && v.hasBossKit === true).map(([k]) => k));
  const tokenKitIds = uniqueSorted(Array.isArray(game.tokenKitIds) ? game.tokenKitIds : []);
  const subProfessions = uniqueSorted(Array.isArray(game.jsTables?.subProfessions) ? game.jsTables.subProfessions : []);
  const tokenIds = game.jsTables?.tokenIds && typeof game.jsTables.tokenIds === 'object' ? game.jsTables.tokenIds : {};
  return {
    counts: {
      chessEntries: Object.keys(chess).length,
      chessIds: uniqueSorted(chessValues.map((v) => (typeof v.id === 'string' ? v.id : ''))).length,
      chessWithKitKey: chessValues.filter((v) => typeof v.kitKey === 'string' && v.kitKey.length > 0).length,
      chessKitKeys: kitKeys.length,
      tokens: Object.keys(tokens).length,
      tokenKitIds: tokenKitIds.length,
      enemies: Object.keys(enemies).length,
      enemiesHasKit: hasKitIds.length,
      enemiesHasBossKit: hasBossKitIds.length,
      stages: Object.keys(stages).length,
      subProfessions: subProfessions.length,
      diy: Object.keys(sim?.diy || {}).length,
      diyTokens: Object.keys(sim?.diyTokens || {}).length,
      standIns: Object.keys(sim?.standIns || {}).length,
      gameWaves: Object.keys(game.waves || {}).length,
    },
    chessKitKeys: kitKeys,
    enemiesHasKitIds: hasKitIds,
    hasKitAvailable: true,
    tokenKitIds,
    tokenIds,
    subProfessions,
    tokenKitAvailable: true,
  };
}

function summarizeRawFallback(spec, dataDir) {
  const chess = readJson(path.join(dataDir, 'chess.json')) || {};
  const tokens = readJson(path.join(dataDir, 'tokens.json')) || {};
  const enemies = readJson(path.join(dataDir, 'enemies.json')) || {};
  const stages = readJson(path.join(dataDir, 'stages.json')) || {};
  const chessValues = Object.values(chess).filter((v) => v && typeof v === 'object');
  const tokenValues = Object.values(tokens).filter((v) => v && typeof v === 'object');
  const subs = new Set();
  for (const rec of [...chessValues, ...tokenValues]) {
    if (rec && typeof rec.subProfessionId === 'string') subs.add(rec.subProfessionId);
  }
  const kitKeys = uniqueSorted(chessValues.map((v) => (typeof v.kitKey === 'string' ? v.kitKey : null)));
  return {
    counts: {
      chessEntries: Object.keys(chess).length,
      chessIds: uniqueSorted(chessValues.map((v) => (typeof v.id === 'string' ? v.id : ''))).length,
      chessWithKitKey: 0,
      chessKitKeys: kitKeys.length,
      tokens: Object.keys(tokens).length,
      tokenKitIds: 0,
      enemies: Object.keys(enemies).length,
      enemiesHasKit: null,
      enemiesHasBossKit: null,
      stages: Object.keys(stages).length,
      subProfessions: subs.size,
      diy: 0,
      diyTokens: 0,
      standIns: 0,
      gameWaves: 0,
    },
    chessKitKeys: kitKeys,
    enemiesHasKitIds: [],
    hasKitAvailable: false,
    tokenKitIds: [],
    tokenIds: {},
    subProfessions: uniqueSorted([...subs]),
    tokenKitAvailable: false,
  };
}

// ----------------------------------------------------------------------------------------------------------- Rust audit

function readRustAudit(env) {
  const src = env.engine.src;
  const repo = env.repoRoot;
  const srcExists = env.engine.srcExists;
  const kitsDir = path.join(src, 'sim/content/kits');
  const dispatchFiles = {};
  const allDispatchKeys = [];
  for (const name of KIT_DISPATCH_FILES) {
    const file = path.join(kitsDir, `${name}.rs`);
    const text = readText(file);
    const keys = text == null ? [] : parseKitDispatchArms(text);
    dispatchFiles[name] = {
      path: relPath(repo, file),
      exists: text != null,
      arms: keys.length,
      keys,
    };
    allDispatchKeys.push(...keys);
  }
  const kitKeys = uniqueSorted(allDispatchKeys);

  const ekitsText = readText(path.join(src, CONTENT_RS.ekits));
  const enemyKitKeys = ekitsText == null ? [] : parseEnemyKitArms(ekitsText);
  const tokensText = readText(path.join(src, CONTENT_RS.tokens));
  const tokenKit = tokensText == null ? { names: [], ids: [], all: [] } : parseTokenKitArms(tokensText);
  const profText = readText(path.join(src, CONTENT_RS.professions));
  const subProfessions = profText == null ? [] : parseSubProfileArms(profText);
  const versionText = readText(path.join(src, 'version.rs')) || '';
  const baseVersionMatch = /pub\s+const\s+BASE_VERSION\s*:\s*&str\s*=\s*"([^"]+)"/.exec(versionText);

  const markersByGroup = {};
  const groups = ['kits', 'professions', 'tokens', 'ekits', 'items', 'bonds', 'garrisons', 'other'];
  for (const g of groups) markersByGroup[g] = [];
  if (srcExists) {
    for (const file of listRsFiles(src)) {
      const rel = toPosix(path.relative(src, file));
      let group = 'other';
      if (rel.startsWith('sim/content/kits/')) group = 'kits';
      else if (rel === CONTENT_RS.professions) group = 'professions';
      else if (rel === CONTENT_RS.tokens) group = 'tokens';
      else if (rel === CONTENT_RS.ekits) group = 'ekits';
      else if (rel === CONTENT_RS.items) group = 'items';
      else if (rel === CONTENT_RS.bonds) group = 'bonds';
      else if (rel === CONTENT_RS.garrisons) group = 'garrisons';
      const text = readText(file);
      if (text == null) continue;
      for (const m of parseTodoMarkers(text, rel)) markersByGroup[group].push({ ...m, group });
    }
  }
  for (const g of groups) {
    markersByGroup[g].sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : a.line - b.line || a.message.localeCompare(b.message)));
  }
  const markerCounts = Object.fromEntries(groups.map((g) => [g, markersByGroup[g].length]));

  const commentNotes = {};
  for (const key of ['items', 'bonds', 'garrisons']) {
    const text = readText(path.join(src, CONTENT_RS[key]));
    commentNotes[key] = text == null ? [] : parseTodoComments(text).map((x) => ({ file: CONTENT_RS[key], ...x }));
  }

  const hash = hashRustSources(src);
  return {
    engineDir: env.engine.relative,
    sourceDir: env.engine.srcRelative,
    sourceAvailable: srcExists,
    sourceHash: hash.sourceHash,
    sourceFiles: hash.files,
    baseVersion: baseVersionMatch ? baseVersionMatch[1] : null,
    dispatch: {
      kitsDir: relPath(repo, kitsDir),
      files: dispatchFiles,
      kitKeys,
      kitKeyCount: kitKeys.length,
      perFileCounts: Object.fromEntries(KIT_DISPATCH_FILES.map((n) => [n, dispatchFiles[n].arms])),
    },
    enemyKits: {
      file: CONTENT_RS.ekits,
      armCount: enemyKitKeys.length,
      keys: enemyKitKeys,
    },
    tokenKits: {
      file: CONTENT_RS.tokens,
      names: tokenKit.names,
      ids: tokenKit.ids,
      all: tokenKit.all,
    },
    subProfessions: {
      file: CONTENT_RS.professions,
      explicit: subProfessions,
      explicitCount: subProfessions.length,
    },
    markers: {
      counts: markerCounts,
      byGroup: markersByGroup,
      commentNotes,
      commentNoteCounts: Object.fromEntries(Object.entries(commentNotes).map(([k, v]) => [k, v.length])),
    },
  };
}

// ------------------------------------------------------------------------------------------------------------- manifest

function versionProfile(spec, env, config) {
  const econ = findEconTables(spec, env);
  const profileFile = findProfileFile(spec, env);
  const p = profileFile.json;
  return {
    versionId: config?.version?.id ?? (spec.slug ? spec.id : null),
    season: config?.season ?? null,
    family: config?.version?.family ?? spec.stageFamily,
    modes: Object.keys(config?.modes || {}).length,
    trainingProfile: (typeof p?.trainingProfile === 'string' ? p.trainingProfile : spec.trainingProfile),
    rewardProfile: spec.rewardProfile,
    rewardProfileValues: p?.rewardProfile && typeof p.rewardProfile === 'object' ? p.rewardProfile : null,
    econVersion: (typeof p?.econVersion === 'string' ? p.econVersion : spec.econVersion),
    econTablesPath: econ.path,
    econTablesPresent: econ.present,
    diy: typeof p?.diy === 'boolean' ? p.diy : spec.diy,
    plugins: spec.plugins,
    simdataSuffix: spec.suffix,
    stagingDir: `fork-${spec.short}`,
    stageFamily: spec.stageFamily,
    profileFile: profileFile.path,
    displayName: typeof p?.displayName === 'string' ? p.displayName : null,
    aliases: Array.isArray(p?.aliases) ? [...p.aliases] : [],
    tablesTag: typeof p?.tablesTag === 'string' ? p.tablesTag : spec.econTag,
    tablesDir: typeof p?.tablesDir === 'string' ? p.tablesDir : null,
    placementGenrs: typeof p?.placementGenrs?.path === 'string' ? p.placementGenrs.path : (typeof p?.placementGenrs?.pattern === 'string' ? p.placementGenrs.pattern : null),
    curricula: p?.curricula && typeof p.curricula === 'object' ? p.curricula : null,
    evalCurricula: p?.evalCurricula && typeof p.evalCurricula === 'object' ? p.evalCurricula : null,
    stageAliasesNote: typeof p?.stageAliasesNote === 'string' ? p.stageAliasesNote : null,
  };
}

function versionDataAudit(spec, env, rust) {
  const repo = env.repoRoot;
  const dataDir = spec.slug ? path.join(env.data.path, 'versions', spec.slug) : env.data.path;
  const dataAvailable = isDir(dataDir);
  const config = dataAvailable ? readJson(path.join(dataDir, 'config.json')) : null;
  const stagesMap = dataAvailable ? readJson(path.join(dataDir, 'stages.json')) : null;
  const wavesMap = dataAvailable ? readJson(path.join(dataDir, 'waves.json')) : null;
  const items = dataAvailable ? readJson(path.join(dataDir, 'items.json')) : null;
  const bonds = dataAvailable ? readJson(path.join(dataDir, 'bonds.json')) : null;
  const garrisons = dataAvailable ? readJson(path.join(dataDir, 'garrisons.json')) : null;
  const bands = dataAvailable ? readJson(path.join(dataDir, 'bands.json')) : null;
  const effects = dataAvailable ? readJson(path.join(dataDir, 'effects.json')) : null;

  const resolved = resolveSimdata(spec, env);
  let sim = null;
  let simSource = resolved.kind;
  let simFile = resolved.file;
  if (simFile) {
    sim = readJson(simFile);
    if (!sim) simSource = 'raw-data-fallback';
  }
  const loaded = sim && typeof sim === 'object' ? summarizeSimdataLoaded(sim) : summarizeRawFallback(spec, dataDir);

  const simdata = {
    available: !!sim,
    source: sim ? simSource : 'raw-data-fallback',
    path: simFile ? relPath(repo, simFile) : null,
    tried: resolved.tried,
    sha256: simFile && sim ? sha256File(simFile) : null,
    bytes: simFile && sim ? (fs.statSync(simFile).size) : null,
    loadoutSha: sim?.loadoutSha ?? null,
    potential: sim?.potential ?? null,
    counts: loaded.counts,
  };

  const stageIds = uniqueSorted(Object.keys(stagesMap || {}));
  const waveIds = uniqueSorted(Object.keys(wavesMap || {}));
  const stages = {
    count: stageIds.length,
    byPrefix: countPrefixes(stageIds),
    aliases: {
      canonicalPrefix: spec.canonicalStagePrefix,
      acceptedPrefixes: [...spec.acceptedStagePrefixes],
      stageAliases: [...spec.stageAliases],
    },
    ids: stageIds,
  };
  const waves = {
    count: waveIds.length,
    byPrefix: countPrefixes(waveIds),
    ids: waveIds,
  };

  const rustKitKeySet = rust.dispatch.kitKeys;
  const chessKit = coverage(loaded.chessKitKeys, rustKitKeySet);
  const subProf = coverage(loaded.subProfessions, rust.subProfessions.explicit);
  const enemyKit = loaded.hasKitAvailable
    ? coverage(loaded.enemiesHasKitIds, rust.enemyKits.keys)
    : { total: null, covered: null, missing: [], unused: [] };

  const idToTokenName = {};
  for (const [name, id] of Object.entries(loaded.tokenIds || {})) {
    if (typeof id === 'string' && !(id in idToTokenName)) idToTokenName[id] = name;
  }
  const rustTokenNames = new Set(rust.tokenKits.names);
  const rustTokenIds = new Set(rust.tokenKits.ids);
  const tokenCovered = [];
  const tokenMissing = [];
  if (loaded.tokenKitAvailable) {
    for (const id of loaded.tokenKitIds) {
      const name = idToTokenName[id] || null;
      if (rustTokenIds.has(id) || (name && rustTokenNames.has(name))) tokenCovered.push(id);
      else tokenMissing.push(id);
    }
  }
  const tokenKit = {
    available: loaded.tokenKitAvailable,
    total: loaded.tokenKitAvailable ? loaded.tokenKitIds.length : null,
    covered: loaded.tokenKitAvailable ? tokenCovered.length : null,
    missing: uniqueSorted(tokenMissing),
    unused: uniqueSorted([
      ...rust.tokenKits.names.filter((n) => !Object.values(idToTokenName).includes(n)),
      ...rust.tokenKits.ids.filter((id) => !loaded.tokenKitIds.includes(id)),
    ]),
  };

  const capabilities = {
    chessKitKeys: {
      available: loaded.chessKitKeys.length > 0 || loaded.counts.chessEntries === 0,
      total: chessKit.total,
      covered: chessKit.covered,
      missing: chessKit.missing,
      unused: chessKit.unused,
    },
    subProfessions: {
      total: subProf.total,
      covered: subProf.covered,
      missing: subProf.missing,
      unused: subProf.unused,
    },
    tokenKitIds: tokenKit,
    enemyKits: {
      available: loaded.hasKitAvailable,
      simdataEnemies: loaded.counts.enemies,
      hasKit: loaded.counts.enemiesHasKit,
      covered: enemyKit.covered,
      missing: enemyKit.missing,
      unused: enemyKit.unused,
    },
    todoMarkers: {
      counts: rust.markers.counts,
      commentNotes: rust.markers.commentNoteCounts,
    },
  };

  return {
    id: spec.id,
    short: spec.short,
    slug: spec.slug,
    dataDir: relPath(repo, dataDir),
    dataAvailable,
    profile: versionProfile(spec, env, config),
    content: {
      items: items ? Object.keys(items).length : null,
      bonds: bonds ? Object.keys(bonds).length : null,
      garrisons: garrisons ? Object.keys(garrisons).length : null,
      bands: bands ? Object.keys(bands).length : null,
      effects: effects ? Object.keys(effects).length : null,
    },
    simdata,
    stages,
    waves,
    capabilities,
  };
}

/**
 * Build the deterministic capability manifest.
 * @param {{ repoRoot?: string, engineDir?: string, runsRoot?: string, dataRoot?: string }} [opts]
 */
export function buildManifest(opts = {}) {
  const env = resolveEnvironment(opts);
  const rust = readRustAudit(env);
  const versions = {};
  for (const spec of VERSION_SPECS) versions[spec.id] = versionDataAudit(spec, env, rust);

  const versionKeys = VERSION_SPECS.map((v) => v.id);
  const perVersion = {};
  const missing = { chessKitKeys: {}, subProfessions: {}, tokenKitIds: {}, enemyKits: {} };
  for (const id of versionKeys) {
    const v = versions[id];
    const c = v.capabilities;
    perVersion[id] = {
      simdataSource: v.simdata.source,
      simdataAvailable: v.simdata.available,
      stages: v.stages.count,
      waves: v.waves.count,
      chessKitKeysMissing: c.chessKitKeys.missing.length,
      subProfessionsMissing: c.subProfessions.missing.length,
      tokenKitIdsMissing: c.tokenKitIds.missing.length,
      enemyKitsMissing: c.enemyKits.missing.length,
      todoMarkers: Object.values(c.todoMarkers.counts).reduce((a, b) => a + b, 0),
    };
    missing.chessKitKeys[id] = c.chessKitKeys.missing;
    missing.subProfessions[id] = c.subProfessions.missing;
    missing.tokenKitIds[id] = c.tokenKitIds.missing;
    missing.enemyKits[id] = c.enemyKits.missing;
  }

  return {
    schema: SCHEMA,
    tool: TOOL,
    repo: {
      engineDir: env.engine.relative,
      engineSourceDir: env.engine.srcRelative,
      engineSourceAvailable: env.engine.srcExists,
      runsDir: env.runs.relative,
      dataDir: env.data.relative,
      stageAliasMap: { ...STAGE_ALIAS_MAP },
    },
    rust: {
      engineDir: rust.engineDir,
      sourceDir: rust.sourceDir,
      sourceAvailable: rust.sourceAvailable,
      sourceHash: rust.sourceHash,
      sourceFiles: rust.sourceFiles,
      baseVersion: rust.baseVersion,
      dispatch: {
        kitsDir: rust.dispatch.kitsDir,
        perFileCounts: rust.dispatch.perFileCounts,
        files: rust.dispatch.files,
        kitKeys: rust.dispatch.kitKeys,
        kitKeyCount: rust.dispatch.kitKeyCount,
      },
      enemyKits: {
        file: rust.enemyKits.file,
        armCount: rust.enemyKits.armCount,
        keyCount: rust.enemyKits.keys.length,
      },
      tokenKits: {
        file: rust.tokenKits.file,
        names: rust.tokenKits.names,
        ids: rust.tokenKits.ids,
        nameCount: rust.tokenKits.names.length,
        idCount: rust.tokenKits.ids.length,
      },
      subProfessions: {
        file: rust.subProfessions.file,
        explicit: rust.subProfessions.explicit,
        explicitCount: rust.subProfessions.explicitCount,
      },
      markers: {
        counts: rust.markers.counts,
        commentNoteCounts: rust.markers.commentNoteCounts,
        byGroup: rust.markers.byGroup,
        commentNotes: rust.markers.commentNotes,
      },
    },
    profiles: Object.fromEntries(VERSION_SPECS.map((s) => [s.id, versions[s.id].profile])),
    versions,
    summary: {
      versionKeys,
      counts: {
        versions: versionKeys.length,
        rustSourceFiles: rust.sourceFiles,
        rustKitKeys: rust.dispatch.kitKeyCount,
        rustEnemyKitKeys: rust.enemyKits.keys.length,
        rustTokenKitNames: rust.tokenKits.names.length,
        rustTokenKitIds: rust.tokenKits.ids.length,
        rustSubProfessions: rust.subProfessions.explicitCount,
        rustTodoMarkers: Object.values(rust.markers.counts).reduce((a, b) => a + b, 0),
        rustTodoCommentNotes: Object.values(rust.markers.commentNoteCounts).reduce((a, b) => a + b, 0),
      },
      perVersion,
      missing,
    },
  };
}

// ----------------------------------------------------------------------------------------------------------- formatting

export function formatSummary(manifest) {
  const lines = [];
  const r = manifest.rust;
  lines.push(`Training parity capability manifest (${manifest.schema})`);
  lines.push(`Rust engine: ${r.sourceDir} (${r.sourceAvailable ? 'present' : 'MISSING'}, ${r.sourceFiles} files, sha256 ${r.sourceHash ? r.sourceHash.slice(0, 16) : 'n/a'}, base ${r.baseVersion ?? 'n/a'})`);
  lines.push(`Rust dispatch: ${r.dispatch.kitKeyCount} kit keys (${Object.entries(r.dispatch.perFileCounts).map(([k, v]) => `${k}:${v}`).join(', ')}); ${r.enemyKits.keyCount} enemy kit keys; ${r.tokenKits.names.length} token names + ${r.tokenKits.ids.length} token ids; ${r.subProfessions.explicitCount} explicit SUB profiles`);
  lines.push(`Rust todo!/unimplemented!: ${Object.entries(r.markers.counts).map(([k, v]) => `${k}:${v}`).join(', ')}; comment todo notes: ${Object.entries(r.markers.commentNoteCounts).map(([k, v]) => `${k}:${v}`).join(', ')}`);
  lines.push('');
  for (const id of manifest.summary.versionKeys) {
    const v = manifest.versions[id];
    const c = v.capabilities;
    lines.push(`${id} [${v.profile.family}, stages ${v.stages.aliases.acceptedPrefixes.join('/')}]`);
    lines.push(`  data: ${v.dataDir} ${v.dataAvailable ? '' : '(MISSING)'} items=${v.content.items} bonds=${v.content.bonds} garrisons=${v.content.garrisons} bands=${v.content.bands} effects=${v.content.effects}`);
    const s = v.simdata;
    lines.push(`  simdata: ${s.source} ${s.path ?? '(none)'}${s.sha256 ? ` sha256 ${s.sha256.slice(0, 12)}` : ''} loadoutSha ${s.loadoutSha ? s.loadoutSha.slice(0, 12) : 'n/a'}`);
    lines.push(`    chess=${s.counts.chessEntries} (ids ${s.counts.chessIds}, kitKeys ${s.counts.chessKitKeys}); tokens=${s.counts.tokens}; tokenKitIds=${s.counts.tokenKitIds}; enemies=${s.counts.enemies} (hasKit ${s.counts.enemiesHasKit ?? 'n/a'}); stages=${s.counts.stages}; subs=${s.counts.subProfessions}`);
    lines.push(`  stages: ${v.stages.count} ${JSON.stringify(v.stages.byPrefix)}; waves: ${v.waves.count} ${JSON.stringify(v.waves.byPrefix)}`);
    lines.push(`  chess kitKeys: ${c.chessKitKeys.covered}/${c.chessKitKeys.total} covered, missing ${c.chessKitKeys.missing.length}${c.chessKitKeys.missing.length ? ` [${c.chessKitKeys.missing.slice(0, 8).join(', ')}${c.chessKitKeys.missing.length > 8 ? ', ...' : ''}]` : ''}`);
    lines.push(`  subProfessions: ${c.subProfessions.covered}/${c.subProfessions.total} explicit in Rust, missing ${c.subProfessions.missing.length}${c.subProfessions.missing.length ? ` [${c.subProfessions.missing.join(', ')}]` : ''}`);
    lines.push(`  tokenKitIds: ${c.tokenKitIds.covered ?? 'n/a'}/${c.tokenKitIds.total ?? 'n/a'} covered, missing ${c.tokenKitIds.missing.length}${c.tokenKitIds.missing.length ? ` [${c.tokenKitIds.missing.slice(0, 6).join(', ')}${c.tokenKitIds.missing.length > 6 ? ', ...' : ''}]` : ''}`);
    lines.push(`  enemy hasKit: ${c.enemyKits.covered ?? 'n/a'}/${c.enemyKits.hasKit ?? 'n/a'} covered, missing ${c.enemyKits.missing.length}${c.enemyKits.missing.length ? ` [${c.enemyKits.missing.slice(0, 8).join(', ')}${c.enemyKits.missing.length > 8 ? ', ...' : ''}]` : ''}`);
  }
  lines.push('');
  lines.push('Missing arrays are in summary.missing.{chessKitKeys,subProfessions,tokenKitIds,enemyKits}[version].');
  return lines.join('\n');
}

// ----------------------------------------------------------------------------------------------------------------- CLI

export const USAGE = [
  'usage: node training/parity/capability-manifest.mjs [--json <path>] [--out <path>] [--repo <dir>]',
  '       [--engine <dir>] [--runs <dir>] [--data <dir>] [--no-summary] [--help]',
  '  --json <path>   write the deterministic JSON manifest (path "-" prints JSON only on stdout)',
  '  --out <path>    alias of --json',
  '  --repo <dir>    repository root (default: two levels above this script)',
  '  --engine <dir>  Rust engine dir holding src/ (default: training/engine or training/alphaark/engine)',
  '  --runs <dir>    staging runs root (default: training/alphaark/.runs, then training/.runs, training/runs)',
  '  --data <dir>    game data root (default: data)',
  '  --no-summary    do not print the human summary',
  '  --help          show this help',
].join('\n');

export function parseArgs(argv) {
  const opts = { json: null, repoRoot: null, engineDir: null, runsRoot: null, dataRoot: null, summary: true, help: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const need = () => {
      const v = argv[++i];
      if (v === undefined || v.startsWith('--')) throw new Error(`missing value for ${a}`);
      return v;
    };
    if (a === '--json' || a === '--out') opts.json = need();
    else if (a === '--repo') opts.repoRoot = need();
    else if (a === '--engine') opts.engineDir = need();
    else if (a === '--runs') opts.runsRoot = need();
    else if (a === '--data') opts.dataRoot = need();
    else if (a === '--no-summary') opts.summary = false;
    else if (a === '--help' || a === '-h') opts.help = true;
    else throw new Error(`unknown option: ${a}`);
  }
  return opts;
}

export function main(argv = process.argv.slice(2)) {
  let opts;
  try {
    opts = parseArgs(argv);
  } catch (err) {
    console.error(String(err.message || err));
    console.error(USAGE);
    process.exitCode = 2;
    return;
  }
  if (opts.help) {
    console.log(USAGE);
    return;
  }
  const manifest = buildManifest({
    repoRoot: opts.repoRoot || defaultRepoRoot(),
    engineDir: opts.engineDir,
    runsRoot: opts.runsRoot,
    dataRoot: opts.dataRoot,
  });
  if (opts.json === '-') {
    process.stdout.write(`${JSON.stringify(manifest, null, 2)}\n`);
    return;
  }
  if (opts.json) {
    const out = path.resolve(opts.json);
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, `${JSON.stringify(manifest, null, 2)}\n`);
  }
  if (opts.summary) console.log(formatSummary(manifest));
}

const invoked = process.argv[1] ? path.resolve(process.argv[1]) : '';
if (invoked && invoked.toLowerCase() === path.resolve(fileURLToPath(import.meta.url)).toLowerCase()) {
  main();
}

// tools/toolkit/lib.mjs — the pure core of the agent toolkit: registry, local-client detection, run resolution,
// provenance, and source probes. The CLI (tools/toolkit.mjs) is a thin wrapper, so every function here is unit-testable
// without spawning Python/Chrome or touching the network.
import fs from 'node:fs';
import path from 'node:path';

export const REGISTRY_REL = 'tools/toolkit/registry.json';

/** Read and validate the registry. @param {string} root repository root */
export function loadRegistry(root) {
  const file = path.join(root, REGISTRY_REL);
  const reg = JSON.parse(fs.readFileSync(file, 'utf8'));
  validateRegistry(reg, root);
  return reg;
}

/** Throws on a duplicate id, an unknown runtime or a missing script. */
export function validateRegistry(reg, root) {
  if (!reg || reg.version !== 1) throw new Error('registry: expected version 1');
  const ids = new Set();
  const CATS = new Set(['data', 'assets', 'reverse']);
  for (const t of reg.tools || []) {
    if (!t.id || ids.has(t.id)) throw new Error(`registry: duplicate/missing tool id ${t.id}`);
    ids.add(t.id);
    if (!['node', 'python'].includes(t.runtime)) throw new Error(`registry: ${t.id}: bad runtime ${t.runtime}`);
    if (!t.script || !fs.existsSync(path.join(root, t.script))) throw new Error(`registry: ${t.id}: missing ${t.script}`);
    if (!t.summary) throw new Error(`registry: ${t.id}: no summary`);
    if (!CATS.has(t.category)) throw new Error(`registry: ${t.id}: bad category ${t.category}`);
    if (!['cli', 'module'].includes(t.kind)) throw new Error(`registry: ${t.id}: bad kind ${t.kind}`);
    if (t.kind === 'module' && !t.via) throw new Error(`registry: ${t.id}: a module needs via`);
  }
  const sids = new Set();
  for (const s of reg.sources || []) {
    if (!s.id || sids.has(s.id)) throw new Error(`registry: duplicate/missing source id ${s.id}`);
    sids.add(s.id);
    if (!s.url) throw new Error(`registry: source ${s.id}: no url`);
  }
  for (const t of reg.tools || []) for (const s of t.sources || []) if (!sids.has(s)) throw new Error(`registry: ${t.id}: unknown source ${s}`);
  return reg;
}

/** Replace <root>/<data>/<ab>/<voice> in a registry default. */
export function expandDefault(value, vars) {
  if (typeof value !== 'string') return value;
  return value.replace(/<(\w+)>|\{client\.(\w+)\}/g, (whole, angle, clientKey) => {
    if (angle) return vars[angle] ?? whole;
    return vars.client?.[clientKey] ?? whole;
  });
}

/**
 * Find an installed Arknights client.
 * @param {{ root?: string, env?: NodeJS.ProcessEnv, registry?: any }} [opts]
 * @returns {{ found: boolean, root: string|null, data?: string, ab?: string, voice?: string,
 *            bundles?: string, persistent?: string, has: Record<string, boolean>, checked: string[] }}
 */
export function detectClient({ root = process.cwd(), env = process.env, registry = null } = {}) {
  const cfg = registry?.client ?? {};
  const candidates = [];
  if (root && root !== process.cwd()) candidates.push(root);
  if (env[cfg.env || 'SP_CLIENT_ROOT']) candidates.push(env[cfg.env || 'SP_CLIENT_ROOT']);
  for (const r of cfg.defaultRoots || []) candidates.push(r);
  const checked = [];
  for (const candidate of candidates) {
    if (!candidate || !fs.existsSync(candidate)) continue;
    checked.push(candidate);
    const gameRoot = findGameRoot(candidate, cfg.marker || 'Arknights_Data', cfg.searchDepth ?? 5);
    if (!gameRoot) continue;
    const data = path.join(gameRoot, cfg.marker || 'Arknights_Data');
    const vars = { root: gameRoot, data };
    const norm = (p) => path.normalize(p);
    const ab = norm(expandDefault(cfg.paths?.ab ?? '<data>/StreamingAssets/AB/Windows', vars));
    const voice = norm(expandDefault(cfg.paths?.voice ?? '<data>/StreamingAssets/AB/Windows/audio/sound_beta_2', vars));
    const bundles = norm(expandDefault(cfg.paths?.bundles ?? '<data>/PersistentData/Bundles', vars));
    const persistent = norm(expandDefault(cfg.paths?.persistent ?? '<data>/PersistentData', vars));
    const has = { data: fs.existsSync(data), ab: fs.existsSync(ab), voice: fs.existsSync(voice), bundles: fs.existsSync(bundles), persistent: fs.existsSync(persistent) };
    return { found: true, root: gameRoot, data, ab, voice, bundles, persistent, has, checked };
  }
  return { found: false, root: null, has: {}, checked };
}

/** The directory that contains `marker` (the client root), searching down from `dir`. */
export function findGameRoot(dir, marker, depth) {
  if (path.basename(dir) === marker) return path.dirname(dir);
  const direct = path.join(dir, marker);
  if (fs.existsSync(direct) && fs.statSync(direct).isDirectory()) return dir;
  if (depth <= 0) return null;
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return null; }
  for (const e of entries) {
    if (!e.isDirectory()) continue;
    const hit = findGameRoot(path.join(dir, e.name), marker, depth - 1);
    if (hit) return hit;
  }
  return null;
}

/** The Python that can import UnityPy/Pillow: a repo venv first, then PATH. */
export function findPython(root) {
  const venv = [path.join(root, '.venv-extract', 'Scripts', 'python.exe'), path.join(root, '.venv-extract', 'bin', 'python')];
  for (const p of venv) if (fs.existsSync(p)) return { command: p, source: 'venv' };
  return { command: process.platform === 'win32' ? 'python' : 'python3', source: 'path' };
}

/**
 * Resolve a registry tool + user args into a spawnable command, filling defaults the user did not pass.
 * @param {{ registry: any, id: string, args?: string[], root: string, client?: any }} o
 */
export function resolveRun({ registry, id, args = [], root, client = null }) {
  const tool = (registry.tools || []).find((t) => t.id === id);
  if (!tool) throw new Error(`unknown tool ${id} (see: node tools/toolkit.mjs list)`);
  if (tool.kind === 'module') throw new Error(`${id} is a library module, not a runnable tool — ${tool.via}`);
  const out = [];
  for (const [flag, value] of Object.entries(tool.defaults || {})) {
    const given = args.some((a) => a === flag || a.startsWith(`${flag}=`));
    if (given) continue;
    out.push(flag, String(expandDefault(value, { root, client })));
  }
  out.push(...args);
  const command = tool.runtime === 'node' ? process.execPath : findPython(root).command;
  return {
    id: tool.id,
    runtime: tool.runtime,
    command,
    args: [path.join(root, tool.script), ...out],
    cwd: root,
    client,
    sources: tool.sources || [],
    outputs: tool.outputs || [],
    summary: tool.summary,
  };
}

/** Append one run to the provenance ledger (best effort; never fails the run). */
export function appendProvenance(entry, { root, env = process.env } = {}) {
  const file = env.SP_TOOLKIT_PROVENANCE || path.join(root, '.cache', 'toolkit-provenance.jsonl');
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.appendFileSync(file, `${JSON.stringify(entry)}\n`);
    return file;
  } catch {
    return null;
  }
}

/** Read the ledger (oldest first). @param {{ root: string, env?: any, tail?: number }} o */
export function readProvenance({ root, env = process.env, tail = 20 } = {}) {
  const file = env.SP_TOOLKIT_PROVENANCE || path.join(root, '.cache', 'toolkit-provenance.jsonl');
  if (!fs.existsSync(file)) return { file, records: [] };
  const lines = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean);
  const records = [];
  for (const line of lines.slice(Math.max(0, lines.length - tail))) {
    try { records.push(JSON.parse(line)); } catch { /* skip a torn line */ }
  }
  return { file, records };
}

/** HEAD a source URL with a timeout; used by `sources --check`. */
export async function probeSource(url, { timeoutMs = 10000 } = {}) {
  const started = Date.now();
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const r = await fetch(url, { method: 'HEAD', signal: ctrl.signal, redirect: 'follow' });
    return { ok: r.ok, status: r.status, ms: Date.now() - started };
  } catch (e) {
    return { ok: false, status: 0, ms: Date.now() - started, error: e?.name === 'AbortError' ? 'timeout' : String(e?.message || e) };
  } finally {
    clearTimeout(timer);
  }
}

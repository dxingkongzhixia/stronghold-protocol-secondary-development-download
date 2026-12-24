// training/tools/profiles.mjs — version profiles of the independent bot-training system.
//
// Each profile in training/profiles/*.json is the single source of truth for one playable game-data version:
// version id / alias, econ version tag, localized econ tables directory, data directory kind, reward and curricula
// defaults, evaluation curricula, placement-generator location and the stage-alias note. The CLI (fork-training.mjs),
// act2-teacher.mjs and the tests read these files; nothing here requires model weights or Python.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** training/ — root of the independent training system. */
export const TRAINING_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
/** Repository root (…/stronghold-protocol-secondary-development-download). */
export const REPO_ROOT = path.resolve(TRAINING_ROOT, '..');
export const PROFILES_DIR = path.join(TRAINING_ROOT, 'profiles');
/** Localized econ tables root: training/tables/versions/<tag>/. */
export const TABLES_ROOT = path.join(TRAINING_ROOT, 'tables', 'versions');
/** External model weights directory (gitignored; CC BY-NC 4.0, never committed). */
export const MODELS_DIR = path.join(TRAINING_ROOT, 'models');
export const DEFAULT_VERSION = 'act3autochess@V3_1_1';

function deepFreeze(value) {
  if (!value || typeof value !== 'object' || Object.isFrozen(value)) return value;
  for (const child of Object.values(value)) deepFreeze(child);
  return Object.freeze(value);
}

function loadProfiles() {
  const byId = {};
  const aliases = {};
  const files = fs.readdirSync(PROFILES_DIR).filter((f) => f.endsWith('.json')).sort();
  for (const file of files) {
    const full = path.join(PROFILES_DIR, file);
    const p = JSON.parse(fs.readFileSync(full, 'utf8'));
    for (const key of ['id', 'short', 'econVersion', 'tablesTag', 'tablesDir', 'dataDir', 'rewardProfile', 'curricula']) {
      if (p[key] === undefined) throw new Error(`training profile ${file}: missing "${key}"`);
    }
    if (byId[p.id]) throw new Error(`training profile ${file}: duplicate id ${p.id}`);
    byId[p.id] = { ...p, file: `profiles/${file}` };
    for (const alias of [p.id, p.short, ...(p.aliases || [])]) {
      if (!alias) continue;
      if (aliases[alias] && aliases[alias] !== p.id) throw new Error(`training profile ${file}: alias "${alias}" already maps to ${aliases[alias]}`);
      aliases[alias] = p.id;
    }
  }
  return { byId: deepFreeze(byId), aliases: deepFreeze(aliases) };
}

const loaded = loadProfiles();
export const PROFILES = loaded.byId;
export const VERSION_ALIASES = loaded.aliases;
export const PROFILE_LIST = Object.freeze(Object.values(PROFILES));

/** Version profile selected with --version / ALPHAARK_FORK_VERSION (defaults to regulation V3_1_1). */
export function versionInfo(opts = {}) {
  const raw = String(opts.version || process.env.ALPHAARK_FORK_VERSION || DEFAULT_VERSION);
  const id = VERSION_ALIASES[raw] || raw;
  const v = PROFILES[id];
  if (!v) throw new Error(`unknown fork training version "${raw}" (use ${Object.keys(PROFILES).join(', ')})`);
  return v;
}

/** Absolute game-data root of a profile inside a checkout/repo root. */
export function profileDataDir(repoRoot, v) {
  return v.dataDir.kind === 'root' ? path.join(repoRoot, 'data') : path.join(repoRoot, 'data', 'versions', v.dataDir.slug);
}

#!/usr/bin/env node
// training/tools/models.mjs — external model-weight manifest and verification for the training system.
//
// The weights (EconNet econ-v0.3.1, placement generator placement-v0.2.0) are external CC BY-NC 4.0 artifacts: they are
// NOT committed (training/models/ is gitignored). Put them under training/models/ (or pass --dir / --alphaark-root) and
// verify their SHA-256 with:
//   node training/tools/models.mjs list
//   node training/tools/models.mjs verify [--dir DIR] [--no-hash]
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const MODEL_LICENSE = 'CC BY-NC 4.0';
export const MODEL_DIR_NAME = 'models';

/** SHA-256 manifest of the external weights (matches training/models/SHA256SUMS when present). */
export const MODEL_MANIFEST = Object.freeze([
  Object.freeze({ name: 'econ-v0.3.1', bytes: 4355592, sha256: 'bb2f8abaf42d01757da0d2415dad76da78fa77188a2cc0dfcc4f9372c853b82d', roles: ['econ-net'], required: true }),
  Object.freeze({ name: 'econ-v0.3.1.json', bytes: 2865, sha256: 'b64b91aad4e715c2234b2abe6691124f7758ac757077980a92ee06dbd1fc7de6', roles: ['econ-net'], required: true }),
  Object.freeze({ name: 'econ-v0.3.1.pt', bytes: 4378944, sha256: 'e0e36cf0b4a4618f4a858a0c5d5a317a89e1a139ca1a3c9259620a0c951e2f45', roles: ['econ-init'], required: true }),
  Object.freeze({ name: 'placement-v0.2.0.genrs', bytes: 9562883, sha256: 'f97cef538b69e0e194a7924ef482cf2c3ec282c14700ec036704024c09bfa82a', roles: ['placement-genrs'], required: true }),
  Object.freeze({ name: 'placement-v0.2.0.pt', bytes: 9231096, sha256: 'b5784964118a66db122afc436fba0849502b654c4b9832cf8330fe92deebf162', roles: ['placement-init'], required: true }),
]);

/** Manifest entries needed for a role (econ-net, econ-init, placement-genrs, placement-init), or all entries. */
export function manifestFor(role) {
  if (!role) return MODEL_MANIFEST;
  const entries = MODEL_MANIFEST.filter((m) => m.roles.includes(role));
  if (!entries.length) throw new Error(`unknown model role "${role}" (use econ-net, econ-init, placement-genrs, placement-init)`);
  return entries;
}

/** SHA-256 of a file as lowercase hex. */
export function sha256File(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

/**
 * Verify the external weights in `dir`. Returns { ok, dir, checked, missing, mismatched, skipped? }.
 * A missing required file, a wrong SHA-256 or a size mismatch makes ok false; --no-hash still checks existence/size.
 */
export function verifyModels({ dir, role = null, checkHashes = true } = {}) {
  const root = path.resolve(dir || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', MODEL_DIR_NAME));
  const entries = manifestFor(role);
  const missing = [];
  const mismatched = [];
  let checked = 0;
  for (const entry of entries) {
    const file = path.join(root, entry.name);
    if (!fs.existsSync(file)) { missing.push(entry.name); continue; }
    const size = fs.statSync(file).size;
    if (size !== entry.bytes) { mismatched.push({ name: entry.name, reason: `size ${size} != ${entry.bytes}` }); continue; }
    if (checkHashes) {
      const digest = sha256File(file);
      if (digest !== entry.sha256) { mismatched.push({ name: entry.name, reason: `sha256 ${digest} != ${entry.sha256}` }); continue; }
    }
    checked++;
  }
  return { ok: missing.length === 0 && mismatched.length === 0, dir: root, role, checkHashes, checked, missing, mismatched };
}

/** SHA256SUMS text of the manifest. */
export function manifestSumsText() {
  return MODEL_MANIFEST.map((m) => `${m.sha256}  ${m.name}`).join('\n') + '\n';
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

export function main(argv = process.argv.slice(2)) {
  const { positional, opts } = parseArgs(argv);
  const cmd = positional[0] || 'help';
  if (cmd === 'list') {
    for (const m of MODEL_MANIFEST) console.log(`${m.sha256}  ${m.name}  (${m.bytes} bytes; ${m.roles.join(',')})`);
    console.log(`# ${MODEL_LICENSE}; external weights, not committed`);
    return 0;
  }
  if (cmd === 'verify') {
    const dir = opts.dir ? path.resolve(opts.dir) : undefined;
    const r = verifyModels({ dir, role: opts.role || null, checkHashes: opts['no-hash'] !== true });
    console.log(JSON.stringify(r));
    return r.ok ? 0 : 1;
  }
  console.log('usage: node training/tools/models.mjs <list|verify> [--dir DIR] [--role econ-net|econ-init|placement-genrs|placement-init] [--no-hash]');
  return cmd === 'help' ? 0 : 2;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main();
}

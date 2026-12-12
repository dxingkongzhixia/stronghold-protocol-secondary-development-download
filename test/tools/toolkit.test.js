// test/tools/toolkit.test.js — the agent toolkit (tools/toolkit.mjs): registry integrity, local-client detection, default
// filling, provenance, and the CLI's --print path. No Python, Chrome or network: the extractors are never executed.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import {
  loadRegistry, validateRegistry, detectClient, resolveRun, appendProvenance, readProvenance, expandDefault,
} from '../../tools/toolkit/lib.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');
const tmp = mkdtempSync(join(tmpdir(), 'sp-toolkit-'));
const clientRoot = join(tmp, 'launcher', 'games', 'Arknights');
const dataDir = join(clientRoot, 'Arknights_Data');
const ab = join(dataDir, 'StreamingAssets', 'AB', 'Windows');
const voice = join(ab, 'audio', 'sound_beta_2');
const bundles = join(dataDir, 'PersistentData', 'Bundles');
mkdirSync(voice, { recursive: true });
mkdirSync(bundles, { recursive: true });
const provFile = join(tmp, 'provenance.jsonl');

after(() => rmSync(tmp, { recursive: true, force: true }));

test('the registry is valid: unique ids, existing scripts, known sources', () => {
  const reg = loadRegistry(ROOT);
  assert.ok(reg.tools.length >= 8);
  assert.deepEqual(validateRegistry(reg, ROOT).tools.map((t) => t.id).sort(), validateRegistry(reg, ROOT).tools.map((t) => t.id).sort());
  for (const t of reg.tools) assert.ok(t.sources.every((s) => reg.sources.some((x) => x.id === s)), t.id);
});

test('detectClient finds Arknights_Data under a launcher path and resolves its subtrees', () => {
  const reg = loadRegistry(ROOT);
  const c = detectClient({ root: clientRoot, env: {}, registry: reg });
  assert.equal(c.found, true);
  assert.equal(c.root, clientRoot);
  assert.equal(c.data, dataDir);
  assert.equal(c.ab, ab);
  assert.equal(c.voice, voice);
  assert.equal(c.bundles, bundles);
  assert.equal(c.has.ab, true);
  assert.equal(c.has.bundles, true);
  assert.equal(detectClient({ root: join(tmp, 'nope'), env: {}, registry: { ...reg, client: { ...reg.client, defaultRoots: [] } } }).found, false);
});

test('resolveRun fills the local-client default once and expands {client.*}', () => {
  const reg = loadRegistry(ROOT);
  const client = detectClient({ root: clientRoot, env: {}, registry: reg });
  const r = resolveRun({ registry: reg, id: 'extract', args: ['--only', 'map/autochess'], root: ROOT, client });
  assert.equal(r.args[0], join(ROOT, 'tools/local-extract/extract.py'));
  assert.deepEqual(r.args.slice(1, 3), ['--game', ab]);
  assert.deepEqual(r.args.slice(3), ['--only', 'map/autochess']);
  const given = resolveRun({ registry: reg, id: 'extract', args: ['--game', 'CUSTOM'], root: ROOT, client });
  assert.equal(given.args.filter((a) => a === '--game').length, 1);
  assert.ok(given.args.includes('CUSTOM'));
  assert.equal(expandDefault('{client.ab}/x', { client }), `${ab}/x`);
});

test('provenance appends and reads back, and a torn line is skipped', () => {
  writeFileSync(provFile, '{"broken":\n', 'utf8');
  appendProvenance({ at: '2026-12-12T00:00:00.000Z', id: 'extract', exitCode: 0 }, { root: tmp, env: { SP_TOOLKIT_PROVENANCE: provFile } });
  const { records } = readProvenance({ root: tmp, env: { SP_TOOLKIT_PROVENANCE: provFile }, tail: 10 });
  assert.equal(records.length, 1);
  assert.equal(records[0].id, 'extract');
});

test('the CLI --print path resolves the client without spawning the extractor', () => {
  const r = spawnSync(process.execPath, [join(ROOT, 'tools/toolkit.mjs'), 'run', 'extract', '--print', '--json', '--root', clientRoot], {
    cwd: ROOT, encoding: 'utf8', env: { ...process.env, SP_TOOLKIT_PROVENANCE: provFile },
  });
  assert.equal(r.status, 0, r.stderr);
  const j = JSON.parse(r.stdout);
  assert.equal(j.id, 'extract');
  assert.equal(j.runtime, 'python');
  assert.equal(j.client.ab, ab);
  assert.equal(j.args[0], join(ROOT, 'tools/local-extract/extract.py'));
  assert.deepEqual(j.args.slice(1, 3), ['--game', ab]);
});

test('the CLI client command reports the same tree as JSON', () => {
  const r = spawnSync(process.execPath, [join(ROOT, 'tools/toolkit.mjs'), 'client', '--json', '--root', clientRoot], {
    cwd: ROOT, encoding: 'utf8', env: { ...process.env, SP_TOOLKIT_PROVENANCE: provFile },
  });
  assert.equal(r.status, 0, r.stderr);
  const j = JSON.parse(r.stdout);
  assert.equal(j.found, true);
  assert.equal(j.ab, ab);
});

test('the reverse category is discoverable: CLIs run, library modules carry via', () => {
  const reg = loadRegistry(ROOT);
  const rev = reg.tools.filter((t) => t.category === 'reverse');
  assert.ok(rev.length >= 15, `reverse tools: ${rev.length}`);
  assert.ok(rev.some((t) => t.id === 'extract' && t.kind === 'cli'));
  assert.ok(rev.some((t) => t.id === 'fx' && t.kind === 'module' && /extract\.py/.test(t.via)));
  assert.throws(() => resolveRun({ registry: reg, id: 'fx', args: [], root: ROOT }), /library module/);
});

test('list --category reverse returns only that category (CLI)', () => {
  const r = spawnSync(process.execPath, [join(ROOT, 'tools/toolkit.mjs'), 'list', '--category', 'reverse', '--json'], { cwd: ROOT, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const j = JSON.parse(r.stdout);
  assert.ok(j.tools.length >= 15);
  assert.ok(j.tools.every((t) => t.category === 'reverse'));
  assert.ok(j.tools.some((t) => t.id === 'aklz4' && t.kind === 'module'));
});

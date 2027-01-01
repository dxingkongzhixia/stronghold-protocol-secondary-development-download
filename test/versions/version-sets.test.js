// test/versions/version-sets.test.js — the official versions a server offers (server/http/config.js versionsFrom and
// server/versions.js createVersionSets): nothing set enables the default alone; an enabled 规程 version gets its content
// hash, its own data directory and index, and its bounds snapshot from its own tables. The static routes that serve
// them are test/server/http-versions.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isFetchBadPort, matchHostMaxFrom, versionsFrom } from '../../server/http/config.js';
import { createVersionSets, versionIndexOf } from '../../server/versions.js';
import { DATA_SHIM_JS } from '../../server/http/static.js';
import { getData, resetData } from '../../server/data.js';
import { DEFAULT_VERSION } from '../../shared/versions.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const dirs = {
  simDir: path.join(ROOT, 'server', 'sim'),
  sharedDir: path.join(ROOT, 'shared'),
  dataDir: path.join(ROOT, 'data'),
};
const quiet = { info() {}, warn() {}, error() {}, debug() {} };

test('versionsFrom: nothing set is the default version alone, with no version host', () => {
  const v = versionsFrom({}, {});
  assert.deepEqual(v.enabled, [DEFAULT_VERSION]);
  assert.equal(v.default, DEFAULT_VERSION);
  assert.equal(v.maxHosts, 0);
  assert.deepEqual(v.unknown, []);
});

test('matchHostMaxFrom: preserves the default and clamps small-server overrides', () => {
  assert.equal(matchHostMaxFrom({}), 6);
  assert.equal(matchHostMaxFrom({ SP_MATCH_HOST_MAX: '2' }), 2);
  assert.equal(matchHostMaxFrom({ SP_MATCH_HOST_MAX: '99' }), 6);
  assert.equal(matchHostMaxFrom({ SP_MATCH_HOST_MAX: '0' }), 6);
  assert.equal(matchHostMaxFrom({ SP_MATCH_HOST_MAX: 'bad' }), 6);
});

test('isFetchBadPort: the WHATWG bad ports Node fetch refuses are known, ordinary ports are not', () => {
  // the bad ports inside Windows' default dynamic range (1024–13977): an ephemeral port can land on one
  for (const p of [1719, 2049, 3659, 4045, 5060, 6000, 6566, 6667, 6679, 6697, 10080]) assert.equal(isFetchBadPort(p), true, String(p));
  for (const p of [1024, 3000, 8080, 13977, 49152, 65535]) assert.equal(isFetchBadPort(p), false, String(p));
});

test('versionsFrom: SP_VERSIONS all / a list, an unknown id dropped, the default option and max hosts', () => {
  const all = versionsFrom({}, { SP_VERSIONS: 'all' });
  assert.deepEqual(all.enabled, [DEFAULT_VERSION, 'act3autochess@V3_1', 'act3autochess@V3_1_1']);
  assert.equal(all.maxHosts, 2, 'two non-default versions');
  const one = versionsFrom({ versions: { enabled: 'act3autochess@V3_1' } }, {});
  assert.deepEqual(one.enabled, [DEFAULT_VERSION, 'act3autochess@V3_1']);
  const bad = versionsFrom({ versions: { enabled: 'nope,act3autochess@V3_1' } }, {});
  assert.deepEqual(bad.unknown, ['nope']);
  assert.deepEqual(bad.enabled, [DEFAULT_VERSION, 'act3autochess@V3_1']);
  assert.equal(versionsFrom({ versions: { enabled: 'act3autochess@V3_1', default: 'act3autochess@V3_1' } }, {}).default, 'act3autochess@V3_1');
  assert.equal(versionsFrom({ versions: { enabled: 'act3autochess@V3_1', default: 'nope' } }, {}).default, DEFAULT_VERSION, 'an unknown default falls back');
  assert.equal(versionsFrom({ versions: { enabled: 'act3autochess@V3_1', maxHosts: 3 } }, {}).maxHosts, 3);
  assert.equal(versionsFrom({}, { SP_VERSIONS: 'act3autochess@V3_1', SP_MAX_VERSION_HOSTS: '2' }).maxHosts, 2);
});

test('createVersionSets: the 规程 version gets a cs, its data directory, its index and its own bounds', () => {
  const sets = createVersionSets({ ...dirs, enabled: [DEFAULT_VERSION, 'act3autochess@V3_1'], default: DEFAULT_VERSION,
    maxHosts: 1, shim: DATA_SHIM_JS, log: quiet });
  assert.equal(sets.list.length, 1);
  const set = sets.byId('act3autochess@V3_1');
  assert.ok(set, 'enabled');
  assert.equal(sets.stats().loaded, 0, 'stats never triggers the lazy load');
  assert.equal(set.slug, 'act3autochess-v3_1');
  assert.match(set.cs, /^[0-9a-f]{16,64}$/);
  assert.equal(sets.byCs(set.cs), set);
  assert.equal(sets.byId(DEFAULT_VERSION), null, 'the default version is not a set');
  assert.equal(sets.available(DEFAULT_VERSION), true, 'but it is playable');
  assert.equal(sets.available('act3autochess@V3_1'), true);
  // the index: the vanilla shape with the version's own data URLs, its id, and the bounds body's hash and size
  assert.equal(set.index.version, 'act3autochess@V3_1');
  assert.equal(set.index.vanilla, true);
  assert.match(set.index.bounds.official.url, new RegExp(`^/cs/${set.cs.slice(0, 16)}/bounds/official\\.json$`));
  assert.match(set.index.bounds.official.sha256, /^[0-9a-f]{64}$/);
  assert.equal(set.index.bounds.official.bytes, Buffer.byteLength(JSON.stringify(set.bounds())));
  assert.equal(sets.stats().loaded, 1, 'the manifest carries the bounds snapshot');
  // welcome lists the version's own game-text languages (upstream #990): the picker hides its Chinese-only note
  const welcome = sets.welcome();
  assert.deepEqual(welcome.find((e) => e.id === 'act3autochess@V3_1').i18n, ['en']);
  assert.equal('i18n' in welcome.find((e) => e.id === DEFAULT_VERSION), false, 'the default version has no overlay');
  const config = set.index.data.config;
  assert.match(config.url, /^\/data\/versions\/act3autochess-v3_1\/config\.json\?v=[0-9a-f]{8}$/);
  assert.match(config.sha256, /^[0-9a-f]{64}$/);
  // the data loads from its own directory (not the default data/)
  resetData();
  const data = set.data;
  assert.equal(data.config.season, 'act3autochess');
  assert.equal(data.config.version?.id, 'act3autochess@V3_1');
  assert.notEqual(data, getData({ log: quiet }));
  // and its bounds come from its own tables, without touching the default content's cache
  const bounds = set.bounds();
  assert.equal(bounds.v, 1);
  assert.ok(Object.keys(bounds.bb).length > 0);
  resetData();
});

test('the version index keeps the vanilla formula and replaces only the data URLs, id and bounds', () => {
  const content = { cs: 'a'.repeat(64), app: 'x', vanilla: true, sim: 's', simFiles: { 'a.js': 'h' },
    data: { config: { file: 'config.json', sha256: 'b'.repeat(64), bytes: 10 } } };
  const entry = { id: 'act3autochess@V3_1', dir: 'versions/act3autochess-v3_1/', season: 'act3autochess', family: 'regulation', label: 'x', roomModes: [] };
  const body = Buffer.from(JSON.stringify({ v: 1, bb: {} }));
  const index = versionIndexOf(entry, content, body);
  assert.deepEqual(index.data.config, { url: `/data/versions/act3autochess-v3_1/config.json?v=${'b'.repeat(8)}`, sha256: 'b'.repeat(64), bytes: 10 });
  assert.equal(index.version, 'act3autochess@V3_1');
  assert.equal(index.cs, content.cs);
  assert.equal(index.bounds.official.bytes, body.length);
  assert.match(index.bounds.official.sha256, /^[0-9a-f]{64}$/);
});

test('the version index lists the optional <dir>/i18n overlays outside cs (upstream #990)', () => {
  const content = { cs: 'a'.repeat(64), app: 'x', vanilla: true, sim: 's', simFiles: {},
    data: { config: { file: 'config.json', sha256: 'b'.repeat(64), bytes: 10 } } };
  const entry = { id: 'act3autochess@V3_1', dir: 'versions/act3autochess-v3_1/', season: 'act3autochess', family: 'regulation', label: 'x', roomModes: [] };
  const body = Buffer.from(JSON.stringify({ v: 1, bb: {} }));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-version-i18n-'));
  try {
    assert.equal('i18n' in versionIndexOf(entry, content, body), false, 'no data directory → no overlays');
    fs.mkdirSync(path.join(dir, 'i18n'));
    const en = JSON.stringify({ version: 1, lang: 'en', files: {} });
    fs.writeFileSync(path.join(dir, 'i18n', 'en.json'), en);
    fs.writeFileSync(path.join(dir, 'i18n', 'README.txt'), 'not an overlay');
    fs.writeFileSync(path.join(dir, 'i18n', 'bad name.json'), '{}');
    const index = versionIndexOf(entry, content, body, dir);
    assert.deepEqual(Object.keys(index.i18n), ['en']);
    assert.match(index.i18n.en.url, /^\/data\/versions\/act3autochess-v3_1\/i18n\/en\.json\?v=[0-9a-f]{8}$/);
    assert.equal(index.i18n.en.bytes, Buffer.byteLength(en));
    assert.match(index.i18n.en.sha256, /^[0-9a-f]{64}$/);
    // the overlay is presentation only: the content hash is unchanged
    assert.equal(index.cs, content.cs);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

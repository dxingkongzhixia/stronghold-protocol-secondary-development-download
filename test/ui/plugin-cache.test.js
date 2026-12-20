// public/js/pluginCache.js + public/js/pluginPrefetch.js: content-addressed plugin cache keys / LRU planning, the
// relay-first candidate order with the game server last, the prefetch preference, and the background prefetch pass
// over /plugins/prefetch.json (visual sets and content sets), verified through content.js's own fetchers.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  PLUGIN_CACHE, PLUGIN_CACHE_LIMIT, isPluginCacheUrl, pluginCacheKey, pluginCandidates, setPluginSources, pluginSourcesNow,
  evictPlan, pluginPrefetchEnabled, setPluginPrefetchEnabled, pluginCacheBackend, cacheWrite, cacheRead, cacheDelete,
  cacheStats, clearPluginCache,
} from '../../public/js/pluginCache.js';
import {
  pluginPrefetch, startPluginPrefetch, resetPluginPrefetch,
} from '../../public/js/pluginPrefetch.js';
import { contentHashOf } from '../../shared/plugins/identity.js';
import { sha256Hex, sha256HexAsync } from '../../shared/sha256.js';
import { visualHashOf, writesHashOf, VISUAL_HASH_VERSION } from '../../shared/plugins/visual.js';

const A = 'a'.repeat(64);
const CS = 'd'.repeat(64);
const VS = 'e'.repeat(64);

describe('plugin cache keys, candidates and LRU', () => {
  test('only content-addressed plugin paths are cacheable, with a group key each', () => {
    assert.equal(isPluginCacheUrl(`/cs/${CS.slice(0, 16)}/data/chess.json`), true);
    assert.equal(isPluginCacheUrl(`/vs/${VS.slice(0, 16)}/overlay.json`), true);
    assert.equal(isPluginCacheUrl('/p/black-snake/0123abcd/art/a.webp'), true);
    assert.equal(isPluginCacheUrl('/data/chess.json'), false, 'plain base data is not plugin cache');
    assert.equal(isPluginCacheUrl('/plugins/index.json'), false);
    assert.equal(isPluginCacheUrl('/cs/abc/data/x.json'), false, 'needs the 16 hex url part');
    assert.equal(isPluginCacheUrl('/p/id/0123abcd/../x'), false, 'no traversal');
    assert.equal(isPluginCacheUrl('https://elsewhere.example/cs/' + CS.slice(0, 16) + '/x'), false);
    assert.equal(pluginCacheKey(`/cs/${CS.slice(0, 16)}/data/a.json`), `cs:${CS.slice(0, 16)}`);
    assert.equal(pluginCacheKey(`/vs/${VS.slice(0, 16)}/overlay.json`), `vs:${VS.slice(0, 16)}`);
    assert.equal(pluginCacheKey('/p/black-snake/0123abcd/art/a.webp'), 'p:black-snake/0123abcd');
    assert.equal(pluginCacheKey('/data/chess.json'), null);
  });

  test('the default limit is 2 GiB; LRU eviction drops the least recently used groups first and keeps the new one', () => {
    assert.equal(PLUGIN_CACHE_LIMIT, 2 * 1024 * 1024 * 1024);
    const meta = { keys: { a: { bytes: 600, used: 1 }, b: { bytes: 600, used: 3 }, c: { bytes: 600, used: 2 } } };
    assert.deepEqual(evictPlan(meta, 1500, null), ['a']);
    assert.deepEqual(evictPlan(meta, 1200, 'a'), ['c'], 'the key just written is kept, the next oldest goes');
    assert.deepEqual(evictPlan(meta, 5000, null), [], 'under the cap nothing is evicted');
  });

  test('candidates: full mirrors (relay) first, the game server last; non-plugin URLs only use the server', () => {
    const relay = 'https://relay.example:56148';
    const backup = 'https://mirror.example';
    const prev = pluginSourcesNow();
    try {
      setPluginSources([relay, backup, relay, 'not a url']);
      assert.deepEqual(pluginSourcesNow(), [relay, backup]);
      assert.deepEqual(pluginCandidates(`/cs/${CS.slice(0, 16)}/data/chess.json`), [
        `${relay}/cs/${CS.slice(0, 16)}/data/chess.json`, `${backup}/cs/${CS.slice(0, 16)}/data/chess.json`, `/cs/${CS.slice(0, 16)}/data/chess.json`,
      ]);
      assert.deepEqual(pluginCandidates('/data/chess.json'), ['/data/chess.json']);
      assert.deepEqual(pluginCandidates('/data/chess.json', [relay]), ['/data/chess.json']);
    } finally { setPluginSources(prev); }
  });

  test('without SubtleCrypto a multi-chunk hash still matches the synchronous SHA-256 (old plain-HTTP entry)', async () => {
    const bytes = new Uint8Array(600 * 1024);
    for (let i = 0; i < bytes.length; i++) bytes[i] = (i * 31) & 255;
    const want = sha256Hex(bytes);
    const had = Object.prototype.hasOwnProperty.call(globalThis, 'crypto');
    const old = globalThis.crypto;
    Object.defineProperty(globalThis, 'crypto', { value: {}, configurable: true, writable: true });
    try {
      assert.equal(await sha256HexAsync(bytes), want);
    } finally {
      if (had) Object.defineProperty(globalThis, 'crypto', { value: old, configurable: true, writable: true });
      else delete globalThis.crypto;
    }
  });

  test('no persistent backend on Node; the prefetch preference defaults on and round-trips through localStorage', () => {
    assert.equal(pluginCacheBackend(), 'none');
    assert.equal(pluginPrefetchEnabled(), true);
    const mem = new Map();
    const fake = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)) };
    const had = Object.prototype.hasOwnProperty.call(globalThis, 'localStorage');
    const old = globalThis.localStorage;
    Object.defineProperty(globalThis, 'localStorage', { value: fake, configurable: true, writable: true });
    try {
      setPluginPrefetchEnabled(false);
      assert.equal(pluginPrefetchEnabled(), false);
      setPluginPrefetchEnabled(true);
      assert.equal(pluginPrefetchEnabled(), true);
    } finally {
      if (had) Object.defineProperty(globalThis, 'localStorage', { value: old, configurable: true, writable: true });
      else delete globalThis.localStorage;
    }
  });

  test('Cache Storage backend: verified writes, reads and a damaged entry is dropped as a miss; clear empties it', async () => {
    const stored = new Map();
    const opened = [];
    const fakeCache = {
      put: async (k, res) => { stored.set(String(k), await res.arrayBuffer()); },
      match: async (k) => (stored.has(String(k)) ? new Response(stored.get(String(k))) : undefined),
      delete: async (k) => stored.delete(String(k)),
    };
    const fakeCaches = {
      open: async (name) => { opened.push(name); return fakeCache; },
      delete: async () => { stored.clear(); return true; },
    };
    const mem = new Map();
    const fakeLs = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
    const hadCaches = Object.prototype.hasOwnProperty.call(globalThis, 'caches');
    const oldCaches = globalThis.caches;
    const hadLs = Object.prototype.hasOwnProperty.call(globalThis, 'localStorage');
    const oldLs = globalThis.localStorage;
    Object.defineProperty(globalThis, 'caches', { value: fakeCaches, configurable: true, writable: true });
    Object.defineProperty(globalThis, 'localStorage', { value: fakeLs, configurable: true, writable: true });
    const url = '/p/demo/0123abcd/art/a.webp';
    const bytes = new TextEncoder().encode('verified-art-bytes');
    const sha = sha256Hex(bytes);
    try {
      assert.equal(pluginCacheBackend(), 'cache');
      assert.equal(await cacheWrite(url, bytes, sha), true);
      assert.deepEqual(opened, [PLUGIN_CACHE]);
      assert.equal(stored.size, 1);
      assert.deepEqual(cacheStats(), { backend: 'cache', bytes: bytes.length, files: 1, keys: 1, cap: PLUGIN_CACHE_LIMIT });
      const hit = await cacheRead(url, { sha256: sha, bytes: bytes.length });
      assert.equal(hit.ok, true);
      assert.equal(hit.sha256, sha);
      assert.deepEqual([...new Uint8Array(hit.bytes)], [...bytes]);
      const damaged = await cacheRead(url, { sha256: 'f'.repeat(64) });
      assert.equal(damaged.ok, false);
      assert.equal(damaged.corrupt, true);
      assert.equal(stored.size, 0, 'a damaged entry is removed');
      assert.equal((await cacheRead(url)).ok, false);
      assert.equal(await cacheWrite(url, bytes, sha), true);
      await cacheDelete(url);
      assert.equal(stored.size, 0);
      await cacheWrite(url, bytes, sha);
      await clearPluginCache();
      assert.equal(stored.size, 0);
      assert.equal(cacheStats().bytes, 0);
    } finally {
      await clearPluginCache();
      if (hadCaches) Object.defineProperty(globalThis, 'caches', { value: oldCaches, configurable: true, writable: true });
      else delete globalThis.caches;
      if (hadLs) Object.defineProperty(globalThis, 'localStorage', { value: oldLs, configurable: true, writable: true });
      else delete globalThis.localStorage;
    }
  });
});

describe('plugin prefetch pass', () => {
  const res = (status, body, binary = false) => ({
    ok: status >= 200 && status < 300, status,
    text: async () => (binary ? new TextDecoder().decode(body) : typeof body === 'string' ? body : JSON.stringify(body)),
    json: async () => body,
    arrayBuffer: async () => (binary ? body.buffer.slice(body.byteOffset, body.byteOffset + body.byteLength) : new TextEncoder().encode(JSON.stringify(body)).buffer),
  });

  test('prefetches every visual set file and content set file through /plugins/prefetch.json and reports progress', async () => {
    resetPluginPrefetch({ auto: true });
    const fileBytes = new TextEncoder().encode('{"ok":true}');
    const fileSha = sha256Hex(fileBytes);
    const pngBytes = new TextEncoder().encode('fake-png-bytes');
    const pngSha = sha256Hex(pngBytes);
    const parts = { assets: A, overlays: [{ id: 'art-pack', version: '1.0.0', files: { 'assets/a.png': pngSha, 'plugin.lock.json': sha256Hex(new TextEncoder().encode('{}')) }, writes: writesHashOf([{ at: ['chars', 'x', 'avatar'], file: 'a.png' }]) }] };
    const vs = visualHashOf(parts);
    const vdoc = { visual: { v: VISUAL_HASH_VERSION, vs, ...parts }, writes: [{ id: 'art-pack', ops: [{ at: ['chars', 'x', 'avatar'], file: 'a.png' }] }] };
    const pngUrl = `/p/art-pack/${pngSha.slice(0, 8)}/assets/a.png`;
    const app = '0.4.0'; const sim = 'sim-1';
    const cs = contentHashOf({ app, sim, data: { chess: fileSha }, plugins: [], settings: {} });
    const indexUrl = `/cs/${cs.slice(0, 16)}/index.json`;
    const chessUrl = `/cs/${cs.slice(0, 16)}/data/chess.json`;
    const index = { app, sim, cs, vanilla: false, plugins: [], settings: {}, data: { chess: { url: chessUrl, bytes: fileBytes.length, sha256: fileSha } } };
    const seen = [];
    const fetch = async (url) => {
      seen.push(url);
      if (url === '/plugins/prefetch.json') return res(200, { version: 1, visuals: [vs], sets: [cs] });
      if (url === `/vs/${vs.slice(0, 16)}/overlay.json`) return res(200, vdoc);
      if (url === pngUrl) return res(200, pngBytes, true);
      if (url === indexUrl) return res(200, index);
      if (url === chessUrl) return res(200, fileBytes, true);
      return res(404, '');
    };
    const out = await startPluginPrefetch({ force: true, fetch });
    assert.equal(out.status, 'done', out.error || '');
    assert.equal(out.failed, 0);
    assert.equal(out.error, null);
    assert.equal(out.done, 2, 'the /p/ art file and the content set');
    assert.ok(out.loaded >= fileBytes.length + pngBytes.length, `bytes: ${out.loaded}`);
    assert.deepEqual(seen, ['/plugins/prefetch.json', `/vs/${vs.slice(0, 16)}/overlay.json`, pngUrl, indexUrl, chessUrl]);
    resetPluginPrefetch({ auto: true });
  });

  test('a missing prefetch list fails quietly; a disabled preference makes the pass a no-op', async () => {
    resetPluginPrefetch({ auto: true });
    const out = await startPluginPrefetch({ force: true, fetch: async () => res(404, '') });
    assert.equal(out.status, 'failed');
    assert.match(out.error, /prefetch\.json: HTTP 404/);
    const mem = new Map();
    const fake = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)) };
    const had = Object.prototype.hasOwnProperty.call(globalThis, 'localStorage');
    const old = globalThis.localStorage;
    Object.defineProperty(globalThis, 'localStorage', { value: fake, configurable: true, writable: true });
    try {
      setPluginPrefetchEnabled(false);
      let called = 0;
      const off = await startPluginPrefetch({ force: true, fetch: async () => { called++; return res(200, { visuals: [], sets: [] }); } });
      assert.equal(off.status, 'off');
      assert.equal(called, 0);
      assert.equal(pluginPrefetch.get().status, 'off');
      setPluginPrefetchEnabled(true);
    } finally {
      if (had) Object.defineProperty(globalThis, 'localStorage', { value: old, configurable: true, writable: true });
      else delete globalThis.localStorage;
      resetPluginPrefetch({ auto: true });
    }
  });

  test('an empty prefetch list completes immediately', async () => {
    resetPluginPrefetch({ auto: true });
    const out = await startPluginPrefetch({ force: true, fetch: async () => res(200, { version: 1, visuals: ['bad'], sets: [] }) });
    assert.equal(out.status, 'done');
    assert.equal(out.done, 0);
    resetPluginPrefetch({ auto: true });
  });
});

describe('plugin cache settings section and boot wiring', () => {
  test('settings mounts the management section: usage / 2 GiB cap, backend, prefetch switch, prefetch now and clear', () => {
    const section = readFileSync(new URL('../../public/js/ui/pluginCacheSection.js', import.meta.url), 'utf8');
    const settings = readFileSync(new URL('../../public/js/ui/settings.js', import.meta.url), 'utf8');
    const main = readFileSync(new URL('../../public/js/main.js', import.meta.url), 'utf8');
    assert.match(section, /export function PluginCacheSection\(\)/);
    assert.match(section, /data-testid="plugin-cache"/);
    assert.match(section, /data-testid="plugin-prefetch-status"/);
    assert.match(section, /pluginPrefetchEnabled, setPluginPrefetchEnabled,/);
    assert.match(section, /startPluginPrefetch\(\{ force: true \}\)/);
    assert.match(section, /clearPluginCache\(\)/);
    assert.match(section, /formatBytes\(stats\.cap\)/);
    assert.match(settings, /import \{ PluginCacheSection \} from '\.\/pluginCacheSection\.js';/);
    assert.ok(settings.includes('<${PluginCacheSection} />'));
    assert.match(main, /void initPluginSources\(\)\.catch/);
    assert.match(main, /startPluginPrefetch\(\{ auto: true \}\)/);
    assert.match(main, /if \(!E2E\)/);
  });
});

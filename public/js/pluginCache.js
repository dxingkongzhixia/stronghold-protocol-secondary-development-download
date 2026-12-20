// public/js/pluginCache.js — the persistent local cache of checked plugin bytes (docs/PLUGIN-BUILD.md "Cache layers").
//
// A page that joins a mod room downloads the room's plugin files (/cs/<cs16>/..., its visual set /vs/<vs16>/overlay.json
// and the art files /p/<id>/<hash8>/..., plus the manifest and overlay documents' pinned files) and checks every byte
// against its manifest. Those URLs name their content, so a checked copy never goes stale: keeping it on the player's
// machine lets the next room entry, page reload or prefetch read it with no network at all.
//
// Two storage backends, chosen at call time:
//   * Cache Storage `sp-plugins-v1` on HTTPS / localhost (same browser store as the art cache, but a separate cache);
//   * IndexedDB `sp-plugin-cache` (store `blobs`, key = same-origin path) on the old plain-HTTP entry, where Cache
//     Storage does not exist. The cache-management UI names the backend in use.
// Bookkeeping (sizes, hashes, LRU) lives in localStorage `sp.pluginCache.meta.v1` (memory when storage is unavailable).
// The default cap is 2 GiB; the least recently used content key (one cs, one vs or one /p/<id>/<hash8>) is evicted as
// a whole when a write pushes the total over the cap. Every read is verified (self hash and, when given, the caller's
// expected sha256 / byte length); a damaged entry is dropped and reported as a miss so the caller downloads it afresh.
//
// Downloads try the full mirrors (GET /asset-mirrors.json `fullSources`, the relay first) before the same-origin game
// server: `pluginCandidates` builds that order, and `content.js` verifies bytes from whichever source answers. Local
// dev hosts (localhost, 127.0.0.1) and Node tests (no location) never use remote sources.

import { sha256HexAsync } from '../../shared/sha256.js';

/** Cache Storage name of the persistent plugin cache. */
export const PLUGIN_CACHE = 'sp-plugins-v1';
/** IndexedDB database / object store of the plain-HTTP fallback (key = same-origin path, value = ArrayBuffer). */
export const PLUGIN_DB = 'sp-plugin-cache';
export const PLUGIN_STORE = 'blobs';
/** localStorage key of the cache bookkeeping. */
export const PLUGIN_META_KEY = 'sp.pluginCache.meta.v1';
/** localStorage preference: prefetch all plugin content in the background (default on). */
export const PLUGIN_PREFETCH_PREF = 'sp.pref.pluginPrefetch';
/** Default cache cap: 2 GiB. */
export const PLUGIN_CACHE_LIMIT = 2 * 1024 * 1024 * 1024;
/** Hosts that never ask the remote mirrors (local development and the test server). */
export const PLUGIN_DEV_HOSTS = Object.freeze(['localhost', '127.0.0.1', '::1', '']);
const MIRRORS_URL = '/asset-mirrors.json';
const META_VERSION = 1;
const CS_PATH = /^\/cs\/([0-9a-f]{16})\//;
const VS_PATH = /^\/vs\/([0-9a-f]{16})\//;
const P_PATH = /^\/p\/([a-z0-9][a-z0-9-]{1,31})\/([0-9a-f]{8})\//;

/** The same-origin path of a URL (absolute URLs on this origin are accepted), or the input when it is relative. */
function pathOf(url) {
  if (typeof url !== 'string' || !url) return '';
  try {
    if (/^[a-z][a-z0-9+.-]*:\/\//i.test(url)) {
      const u = new URL(url);
      if (!globalThis.location || u.origin !== globalThis.location.origin) return '';
      return u.pathname + u.search;
    }
  } catch { return ''; }
  return url;
}

/**
 * Whether `url` names a content-addressed plugin resource the persistent cache may keep: a content set file
 * (`/cs/<cs16>/...`), a visual set document (`/vs/<vs16>/overlay.json`) or a cosmetic plugin file
 * (`/p/<id>/<hash8>/...`). Plain `/data/...` files and the catalogue are not part of it.
 */
export function isPluginCacheUrl(url) {
  const p = pathOf(url);
  if (!p || p.includes('..')) return false;
  return CS_PATH.test(p) || VS_PATH.test(p) || P_PATH.test(p);
}

/**
 * The LRU key of a cached path: `cs:<cs16>`, `vs:<vs16>` or `p:<id>/<hash8>`; null when not cacheable.
 * A whole content set / visual set / plugin file group is evicted together.
 */
export function pluginCacheKey(url) {
  const p = pathOf(url);
  if (!p || p.includes('..')) return null;
  let m = CS_PATH.exec(p);
  if (m) return `cs:${m[1]}`;
  m = VS_PATH.exec(p);
  if (m) return `vs:${m[1]}`;
  m = P_PATH.exec(p);
  if (m) return `p:${m[1]}/${m[2]}`;
  return null;
}

// ---- storage backends -------------------------------------------------------------------------------------------

function cacheStorage() {
  try { return globalThis.caches && typeof globalThis.caches.open === 'function' ? globalThis.caches : null; } catch { return null; }
}
function idbFactory() {
  try { return globalThis.indexedDB && typeof globalThis.indexedDB.open === 'function' ? globalThis.indexedDB : null; } catch { return null; }
}

/** Which persistent backend this page can use: 'cache' (Cache Storage), 'idb' (IndexedDB), or 'none'. */
export function pluginCacheBackend() {
  return cacheStorage() ? 'cache' : idbFactory() ? 'idb' : 'none';
}

let dbPromise = null;
function openDb() {
  if (!dbPromise) {
    const factory = idbFactory();
    dbPromise = new Promise((resolve, reject) => {
      const req = factory.open(PLUGIN_DB, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(PLUGIN_STORE)) db.createObjectStore(PLUGIN_STORE);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
      req.onblocked = () => reject(new Error('plugin cache database is blocked'));
    }).catch((e) => { dbPromise = null; throw e; });
  }
  return dbPromise;
}

function idbCall(mode, fn) {
  return openDb().then((db) => new Promise((resolve, reject) => {
    let out;
    const tx = db.transaction(PLUGIN_STORE, mode);
    const req = fn(tx.objectStore(PLUGIN_STORE));
    req.onsuccess = () => { out = req.result; };
    tx.oncomplete = () => resolve(out);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('plugin cache transaction aborted'));
  }));
}

function toArrayBuffer(data) {
  if (data instanceof ArrayBuffer) return data;
  if (ArrayBuffer.isView(data)) return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
  return null;
}

// ---- bookkeeping (localStorage + memory) ------------------------------------------------------------------------

let meta = null;
let saveTimer = null;

function emptyMeta() { return { v: META_VERSION, seq: 0, files: {}, keys: {} }; }

function readMeta() {
  if (meta) return meta;
  let parsed = null;
  try {
    const raw = globalThis.localStorage?.getItem(PLUGIN_META_KEY);
    if (raw) parsed = JSON.parse(raw);
  } catch { parsed = null; }
  if (!parsed || parsed.v !== META_VERSION || !parsed.files || typeof parsed.files !== 'object' || !parsed.keys || typeof parsed.keys !== 'object') parsed = emptyMeta();
  if (!Number.isFinite(parsed.seq)) parsed.seq = 0;
  meta = parsed;
  return meta;
}

function saveMetaNow() {
  if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
  try {
    const ls = globalThis.localStorage;
    if (!ls) return;
    if (!meta || !Object.keys(meta.files).length) ls.removeItem(PLUGIN_META_KEY);
    else ls.setItem(PLUGIN_META_KEY, JSON.stringify(meta));
  } catch { /* private mode / quota: bookkeeping stays in memory for this page */ }
}

function saveMetaSoon() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => { saveTimer = null; saveMetaNow(); }, 250);
  saveTimer.unref?.();
}

function totalBytes(m) {
  let total = 0;
  for (const k of Object.values(m.keys)) total += Number(k.bytes) || 0;
  return total;
}

/**
 * Pure: which LRU keys to evict so the total fits `cap` (the key just written, if any, is kept).
 * @param {{ keys: Record<string, { bytes?: number, used?: number }> }} m
 * @param {number} cap
 * @param {string | null} keepKey
 * @returns {string[]}
 */
export function evictPlan(m, cap = PLUGIN_CACHE_LIMIT, keepKey = null) {
  const keys = Object.entries(m?.keys || {});
  let total = keys.reduce((n, [, k]) => n + (Number(k?.bytes) || 0), 0);
  if (total <= cap) return [];
  const order = keys.filter(([name]) => name !== keepKey).sort((a, b) => (Number(a[1]?.used) || 0) - (Number(b[1]?.used) || 0));
  const drop = [];
  for (const [name, k] of order) {
    if (total <= cap) break;
    drop.push(name);
    total -= Number(k?.bytes) || 0;
  }
  return drop;
}

function touchFile(m, path, key, bytes, sha256) {
  const old = m.files[path];
  if (old) {
    const oldKey = m.keys[old.key];
    if (oldKey) oldKey.bytes = Math.max(0, (Number(oldKey.bytes) || 0) - (Number(old.bytes) || 0));
  }
  const seq = ++m.seq;
  m.files[path] = { bytes, sha256: sha256 || null, key, used: seq };
  const k = m.keys[key] || (m.keys[key] = { bytes: 0, used: seq });
  k.bytes = (Number(k.bytes) || 0) + bytes;
  k.used = seq;
}

function forgetFile(m, path) {
  const old = m.files[path];
  if (!old) return;
  const k = m.keys[old.key];
  if (k) {
    k.bytes = Math.max(0, (Number(k.bytes) || 0) - (Number(old.bytes) || 0));
    if (k.bytes === 0) delete m.keys[old.key];
  }
  delete m.files[path];
}

async function backendDelete(path, backend) {
  try {
    if (backend === 'cache') { const c = await cacheStorage()?.open(PLUGIN_CACHE); await c?.delete(path); }
    else if (backend === 'idb') await idbCall('readwrite', (s) => s.delete(path));
  } catch { /* already gone */ }
}

async function evictKeys(m, names, backend) {
  const gone = new Set(names);
  if (!gone.size) return;
  const paths = Object.entries(m.files).filter(([, f]) => gone.has(f.key)).map(([p]) => p);
  for (const key of gone) delete m.keys[key];
  for (const p of paths) { delete m.files[p]; await backendDelete(p, backend); }
}

// ---- public cache operations ------------------------------------------------------------------------------------

export function pluginCacheLimit() { return PLUGIN_CACHE_LIMIT; }

/**
 * Read a cached file. With `want` ({ sha256?, bytes? }) its bytes are checked against the expected hash / length (a
 * mismatch drops the entry and is a miss); without it the stored self hash is re-computed and checked. Touches the
 * entry's LRU key on a hit.
 * @param {string} url same-origin path of the cached resource
 * @param {{ sha256?: string, bytes?: number } | null} [want]
 * @returns {Promise<{ ok: boolean, bytes?: ArrayBuffer, sha256?: string, corrupt?: boolean }>}
 */
export async function cacheRead(url, want = null) {
  const path = pathOf(url);
  if (!isPluginCacheUrl(path)) return { ok: false };
  const backend = pluginCacheBackend();
  if (backend === 'none') return { ok: false };
  const key = pluginCacheKey(path);
  const m = readMeta();
  const ent = m.files[path] || null;
  let buf = null;
  try {
    if (backend === 'cache') {
      const c = await cacheStorage()?.open(PLUGIN_CACHE);
      const res = c ? await c.match(path) : null;
      if (res) buf = await res.arrayBuffer();
    } else {
      const v = await idbCall('readonly', (s) => s.get(path));
      buf = v ? toArrayBuffer(v) : null;
    }
  } catch { buf = null; }
  if (!buf) {
    if (ent) { forgetFile(m, path); saveMetaSoon(); }
    return { ok: false };
  }
  const bytes = new Uint8Array(buf);
  let sha;
  try { sha = await sha256HexAsync(bytes); } catch { sha = null; }
  const wantSha = want && typeof want.sha256 === 'string' ? want.sha256 : null;
  const wantBytes = want && Number.isFinite(want.bytes) ? want.bytes : null;
  const badSha = sha && ((ent && ent.sha256 && ent.sha256 !== sha) || (wantSha && sha !== wantSha));
  const badBytes = wantBytes != null && bytes.length !== wantBytes;
  if (badSha || badBytes) {
    forgetFile(m, path);
    saveMetaSoon();
    await backendDelete(path, backend);
    return { ok: false, corrupt: true };
  }
  if (ent) {
    const seq = ++m.seq;
    ent.used = seq;
    const k = m.keys[key];
    if (k) k.used = seq;
    saveMetaSoon();
  } else {
    touchFile(m, path, key, bytes.length, sha);
    saveMetaSoon();
  }
  return { ok: true, bytes: buf, sha256: sha };
}

/**
 * Store verified bytes under their same-origin path, updating bookkeeping and evicting least-recently-used keys
 * when the total would pass the cap (2 GiB).
 * @param {string} url @param {ArrayBuffer | Uint8Array} data @param {string | null} [sha256]
 * @returns {Promise<boolean>} whether the bytes were kept
 */
export async function cacheWrite(url, data, sha256 = null) {
  const path = pathOf(url);
  if (!isPluginCacheUrl(path)) return false;
  const backend = pluginCacheBackend();
  if (backend === 'none') return false;
  const buf = toArrayBuffer(data);
  if (!buf) return false;
  const key = pluginCacheKey(path);
  const sha = typeof sha256 === 'string' && sha256 ? sha256 : await sha256HexAsync(new Uint8Array(buf));
  try {
    if (backend === 'cache') {
      const c = await cacheStorage()?.open(PLUGIN_CACHE);
      if (!c) return false;
      // fetch() already decoded the body: keep only a neutral content type so no stale encoding headers survive.
      await c.put(path, new Response(buf, { status: 200, headers: { 'content-type': 'application/octet-stream' } }));
    } else {
      await idbCall('readwrite', (s) => s.put(buf, path));
    }
  } catch { return false; /* over quota / unavailable */ }
  const m = readMeta();
  touchFile(m, path, key, buf.byteLength, sha);
  const drop = evictPlan(m, PLUGIN_CACHE_LIMIT, key);
  if (drop.length) await evictKeys(m, drop, backend);
  saveMetaNow();
  return true;
}

/** Drop one cached file (e.g. an overlay document that failed its check). */
export async function cacheDelete(url) {
  const path = pathOf(url);
  if (!isPluginCacheUrl(path)) return;
  const backend = pluginCacheBackend();
  const m = readMeta();
  forgetFile(m, path);
  saveMetaSoon();
  if (backend !== 'none') await backendDelete(path, backend);
}

/** Stats for the settings UI: backend, usage, files, keys and the 2 GiB cap. */
export function cacheStats() {
  const m = readMeta();
  const keys = Object.keys(m.keys).length;
  const files = Object.keys(m.files).length;
  return { backend: pluginCacheBackend(), bytes: totalBytes(m), files, keys, cap: PLUGIN_CACHE_LIMIT };
}

/** Remove every cached plugin file and its bookkeeping. */
export async function clearPluginCache() {
  try {
    if (cacheStorage()) await cacheStorage().delete(PLUGIN_CACHE);
  } catch { /* ignore */ }
  try {
    if (idbFactory()) {
      dbPromise = null;
      const factory = idbFactory();
      await new Promise((resolve) => {
        const req = factory.deleteDatabase(PLUGIN_DB);
        req.onsuccess = req.onerror = req.onblocked = () => resolve();
      });
    }
  } catch { /* ignore */ }
  meta = emptyMeta();
  saveMetaNow();
}

// ---- download sources (relay first, game server last) ----------------------------------------------------------

let pluginSources = [];
let pluginSourcesPromise = null;

/** The remote prefixes (full mirrors, relay first) used for plugin downloads on this page; [] on dev/Node. */
export function pluginSourcesNow() { return pluginSources; }

/** Set the remote prefixes (used by initPluginSources and tests). @param {unknown} list @returns {string[]} */
export function setPluginSources(list) {
  const seen = new Set();
  pluginSources = (Array.isArray(list) ? list : [])
    .filter((s) => typeof s === 'string' && /^https?:\/\/[^\s]+$/i.test(s.trim()))
    .map((s) => s.trim().replace(/\/+$/, ''))
    .filter((s) => { if (seen.has(s)) return false; seen.add(s); return true; });
  return pluginSources;
}

/**
 * Load `fullSources` from /asset-mirrors.json once per page (HTTPS/HTTP production hosts only; skipped on localhost,
 * file:// and Node). A failed fetch leaves the list empty: the same-origin server is always the final candidate.
 * @param {{ fetch?: typeof fetch, hostname?: string, mirrorsUrl?: string }} [o]
 * @returns {Promise<string[]>}
 */
export function initPluginSources({ fetch: doFetch = globalThis.fetch, hostname = globalThis.location?.hostname, mirrorsUrl = MIRRORS_URL } = {}) {
  if (hostname === undefined || PLUGIN_DEV_HOSTS.includes(String(hostname))) return Promise.resolve(pluginSourcesNow());
  if (pluginSourcesPromise) return pluginSourcesPromise;
  pluginSourcesPromise = (async () => {
    try {
      const res = await doFetch(mirrorsUrl, { cache: 'no-store' });
      if (res && res.ok) {
        const cfg = await res.json();
        setPluginSources(cfg?.fullSources);
      }
    } catch { /* same-origin only */ }
    return pluginSourcesNow();
  })();
  return pluginSourcesPromise;
}

/**
 * Pure: the ordered download candidates for a plugin URL — full mirrors first (relay), the same-origin game server
 * last. Non-plugin URLs (`/data/...`) only ever use the server.
 * @param {string} url @param {string[]} [sources]
 * @returns {string[]}
 */
export function pluginCandidates(url, sources = pluginSourcesNow()) {
  if (!isPluginCacheUrl(url)) return [url];
  return [...sources.map((base) => base + url), url];
}

// ---- preference -------------------------------------------------------------------------------------------------

/** Whether background prefetch of all plugin content is enabled (default true). */
export function pluginPrefetchEnabled() {
  try {
    const raw = globalThis.localStorage?.getItem(PLUGIN_PREFETCH_PREF);
    return raw == null ? true : JSON.parse(raw) !== false;
  } catch { return true; }
}

/** Store the background prefetch preference. @param {boolean} on */
export function setPluginPrefetchEnabled(on) {
  try { globalThis.localStorage?.setItem(PLUGIN_PREFETCH_PREF, JSON.stringify(!!on)); } catch { /* ignore */ }
}

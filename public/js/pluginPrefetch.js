// Background prefetch of every plugin's verified bytes into the persistent plugin cache.
//
// The server's /plugins/prefetch.json lists the visual sets (every plugin's `vs`, whose overlay.json names every
// /p/ art file by sha256) and the content sets it currently holds. Each file goes through the same verified fetch
// as a room visit (relay first, game server fallback, byte length + sha256 checked, verified bytes kept in
// pluginCache.js), one pass at a time, idle so the lobby stays responsive. Scripts and native modules in a content
// set are fetched as bytes only; running them still asks for consent in content.js.
//
// The store below feeds the management UI: status, bytes loaded (cache hits included), files finished, failures.

import { createStore } from './store.js';
import { data } from './data.js';
import { fetchVisualDoc, fetchChecked, loadContentSet } from './content.js';
import { isContentHash } from '../../shared/plugins/identity.js';
import {
  cacheStats, isPluginCacheUrl, pluginPrefetchEnabled, setPluginPrefetchEnabled,
} from './pluginCache.js';

const PREFETCH_URL = '/plugins/prefetch.json';
const PREFETCH_FILES = 6;
const PATCH_MS = 150;

export { pluginPrefetchEnabled, setPluginPrefetchEnabled };

export const pluginPrefetch = createStore({
  status: 'idle', loaded: 0, done: 0, failed: 0, at: 0, error: null,
});

let running = null;
let autoStarted = false;

const defaultFetch = (...a) => globalThis.fetch(...a);
const validHash = (v) => isContentHash(v);
// Same URL shared/plugins/visual.js pluginFileUrl builds (kept local so the vanilla page never imports visual.js).
const pluginFileUrl = (id, hash8, rel) => `/p/${id}/${hash8}/${String(rel).split('/').map(encodeURIComponent).join('/')}`;

async function readPrefetchList(doFetch) {
  const res = await doFetch(PREFETCH_URL, { cache: 'no-store' });
  if (!res || !res.ok) throw new Error(`${PREFETCH_URL}: HTTP ${res?.status || 'error'}`);
  const doc = await res.json();
  const visuals = [...new Set((Array.isArray(doc?.visuals) ? doc.visuals : []).filter(validHash))];
  const sets = [...new Set((Array.isArray(doc?.sets) ? doc.sets : []).filter(validHash))];
  return { visuals, sets };
}

/** Run `worker` over `items`, at most `n` at once. */
async function pool(items, n, worker) {
  let next = 0;
  const run = async () => {
    while (next < items.length) {
      const i = next++;
      await worker(items[i], i);
    }
  };
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, run));
}

/**
 * Prefetch every known plugin set/file into the persistent cache. Non-blocking; resolves when the pass ends.
 * @param {{ force?: boolean, auto?: boolean, fetch?: typeof fetch }} [opts]
 */
export function startPluginPrefetch({ force = false, auto = false, fetch: doFetch = defaultFetch } = {}) {
  if (!pluginPrefetchEnabled()) {
    pluginPrefetch.set({ ...pluginPrefetch.get(), status: 'off', error: null });
    return Promise.resolve(pluginPrefetch.get());
  }
  if (running) return running;
  if (auto && autoStarted && !force) return Promise.resolve(pluginPrefetch.get());
  if (auto) autoStarted = true;

  let loaded = 0;
  let done = 0;
  let failed = 0;
  let timer = null;
  let lastFlush = Date.now();
  const flush = (extra = {}) => {
    if (timer) { clearTimeout(timer); timer = null; }
    lastFlush = Date.now();
    pluginPrefetch.set({ ...pluginPrefetch.get(), loaded, done, failed, ...extra });
  };
  const touch = () => {
    if (timer) return;
    const wait = Math.max(0, PATCH_MS - (Date.now() - lastFlush));
    timer = setTimeout(() => { timer = null; flush(); }, wait);
  };

  running = (async () => {
    flush({ status: 'running', at: 0, error: null });
    try {
      const { visuals, sets } = await readPrefetchList(doFetch);
      const onBytes = (n) => { loaded += Number(n) || 0; touch(); };
      for (const vs of visuals) {
        if (!pluginPrefetchEnabled()) { flush({ status: 'off' }); return pluginPrefetch.get(); }
        try {
          const r = await fetchVisualDoc(vs, { fetch: doFetch });
          if (!r || 'error' in r) throw new Error(r?.error || `${vs}: overlay unavailable`);
          const files = [];
          for (const o of r.doc?.visual?.overlays || []) {
            const id = o?.id;
            const map = o?.files;
            if (typeof id !== 'string' || !id || !map || typeof map !== 'object') continue;
            for (const [rel, sha] of Object.entries(map)) {
              // Only the art files under assets/ are served at /p/<id>/<hash8>/... (plugin.json / lock / keel metadata
              // are listed in the table for hashing but have no /p/ URL).
              if (typeof rel !== 'string' || !rel.startsWith('assets/') || !validHash(sha)) continue;
              files.push([pluginFileUrl(id, sha.slice(0, 8), rel), { sha256: sha }]);
            }
          }
          await pool(files, PREFETCH_FILES, async ([url, want]) => {
            if (!pluginPrefetchEnabled()) return;
            try {
              await fetchChecked(url, want, { fetch: doFetch, parse: 'bytes', onBytes });
              done++;
            } catch { failed++; }
            touch();
          });
        } catch { failed++; touch(); }
      }
      for (const cs of sets) {
        if (!pluginPrefetchEnabled()) { flush({ status: 'off' }); return pluginPrefetch.get(); }
        try {
          let seen = 0;
          const set = await loadContentSet(cs, {
            fetch: doFetch, base: data,
            onProgress: (l) => { const delta = Math.max(0, (Number(l) || 0) - seen); seen += delta; if (delta) onBytes(delta); },
          });
          done++;
          for (const f of Object.values(set?.index?.i18n || {})) {
            if (!f || typeof f.url !== 'string' || !isPluginCacheUrl(f.url)) continue;
            try {
              await fetchChecked(f.url, f, { fetch: doFetch, parse: 'bytes', onBytes });
              done++;
            } catch { failed++; }
            touch();
          }
          // Pinned scripts / native modules are cached as opaque verified bytes; consent still gates running them.
          for (const f of [...Object.values(set?.index?.scripts || {}), ...(Array.isArray(set?.index?.keel?.plugins) ? set.index.keel.plugins.flatMap((p) => Object.values(p?.modules || {})) : [])]) {
            if (!f || typeof f.url !== 'string' || !isPluginCacheUrl(f.url) || typeof f.sha256 !== 'string') continue;
            try {
              await fetchChecked(f.url, f, { fetch: doFetch, parse: 'bytes', onBytes });
              done++;
            } catch { failed++; }
            touch();
          }
        } catch { failed++; touch(); }
      }
      flush({ status: failed > 0 ? 'failed' : 'done', at: Date.now(), error: failed > 0 ? `${failed} file(s) did not finish` : null });
    } catch (e) {
      flush({ status: 'failed', at: Date.now(), error: String(e?.message || e) });
    } finally {
      if (timer) { clearTimeout(timer); timer = null; }
      running = null;
    }
    return pluginPrefetch.get();
  })();
  return running;
}

/** Reset the in-memory status (tests / clearing the cache). */
export function resetPluginPrefetch({ auto = false } = {}) {
  if (auto) autoStarted = false;
  pluginPrefetch.set({ status: 'idle', loaded: 0, done: 0, failed: 0, at: 0, error: null });
}

export { cacheStats };

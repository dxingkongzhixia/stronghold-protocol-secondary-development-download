// server/http/static.js — the static file server (routes.js hands it every GET / HEAD that is not an API route):
// (i18n-ignore-file: the error pages are bilingual by design, 中文 · English — docs/I18N.md)
//
//     /        → public/      (index.html for directories)
//     /data/   → data/        (generated game data)
//     /shared/ → shared/      (ESM shared with the browser)
//     /sim/    → server/sim/  (the battle simulation, read-only, `.js` only — client-side
//                              combat, DESIGN §14; the Node-only loader nodeData.js is not served)
//     /data.js → a generated browser stand-in of server/data.js (the sim's content modules
//                import `../../../data.js`; in the browser it serves the data injected with
//                /sim/simdata.js setSimData). No other server file is ever served.
//     /media/bgm/act1 → public/assets/audio/bgm/act1.mp3 — the same audio files, addressed
//                **without** an extension so download managers (IDM / 迅雷 …) stop popping a
//                "下载文件信息" dialog for every BGM track (media.js, shared/media.js, public/js/media.js)
//     /packs/index.json → the language packs of this server (server/plugins/registry.js: public/i18n/, the pack
//                folders of packs/ and the lang plugins of plugins/, re-read when they change; never cached)
//     /packs/<id>/<file> → a file of a pack or lang plugin folder — only one its manifest names (registry servable)
//     /plugins/index.json → the plugin catalogue: every plugin and pack found, by class and status, and the vanilla
//                content hash (DESIGN §32; never cached). Of plugins/ only the files a lang manifest names (through
//                /packs/<id>/<file>), the files a loaded cosmetic overlay names and the frame files of a loaded ui
//                plugin (/p/…; a ui file also sends the frame Content-Security-Policy) are served
//     /cs/<cs16>/index.json → the manifest of the vanilla content set (server/plugins/identity.js contentIndexOf),
//                cached for good — for this server's vanilla `cs` (its first 16 hex digits) and, from P1c (DESIGN §32.6),
//                a content set with gameplay plugins a room uses or used lately (server/plugins/contentSets.js: the same
//                shape with `vanilla: false`, its plugins, settings and modes)
//     /cs/<cs16>/data/<file>.json → a data file that content set patched, its served bytes from memory (cached for good;
//                every other data file of the set is named by its plain /data/<file>?v=<8 hex> URL in the manifest)
//     /vs/<vs16>/overlay.json → a visual set of cosmetic plugins (server/plugins/visualSet.js): its composition and
//                its plugins' writes, which a page lays over the manifest it loaded itself (a room's set, a player's
//                personal plugin) — no-cache, the body's hash as ETag; 404 for a set this server does not know
//     /p/<id>/<hash8>/<path> → a file of a loaded cosmetic plugin — only one its overlay names — or a frame file of a
//                loaded ui plugin (html / js / css / png under entry.client). registry pluginFile is the whitelist
//                (no dot file, no `..`; only the very file the scan hashed — a symbolic link put in its place, or in place
//                of a folder on its way, is never followed, wherever it leads). A ui file's response carries
//                UI_FRAME_CSP (shared/plugins/ui.js); a cosmetic file does not. A hash naming its current bytes (its own
//                first 8 hex digits, or its Spine model's) answers `immutable` for a year while the file keeps the size,
//                mtime, inode and ctime it was hashed with; any other hash, or a file changed since the scan, the current
//                file with `no-cache` — as for /assets/~<hash>/ below — and a changed file has the registry read the
//                folders again. An audio file is also served without its extension — /p/<id>/<hash8>/<path without
//                .mp3 / .ogg> — for the same download managers as /media/ below (public/js/media.js mediaUrl; when both
//                a .mp3 and a .ogg are listed, the one whose hash the URL names)
//     /assets/~<hash>/…, /fonts/~<hash>/…, /media/~<hash>/… → the same files: the content-hash segment
//                (shared/assetPaths.js) is stripped. A hash that names the file's current bytes (assetIndex.js
//                urlHashOk: its own hash, or its Spine model's) answers `immutable` for a year; any other hash —
//                an old page, a URL derived from another file's — the current file with `no-cache`
//     /data/assets.json, /data/local-assets.json, /data/local-fx.json → the served manifests (assetViews.js: every art
//                URL with its content-hash segment; no-cache, the ETag of the view) once the asset index is ready, the
//                files as they are before that or without an index
//
// Traversal & dotfile protection, a directory without its trailing slash → 301, 404 page. /data/local-assets.json is
// answered with the UNION of the committed data/local-assets.committed.json (the art that ships, tools/local-extract/
// committed-manifest.mjs) and the per-machine data/local-assets.json (the optional extraction): every committed entry
// is always listed — a present but stale/partial per-machine manifest no longer shadows the shipped art — and the
// per-machine extras are kept. With only one of the two it is served as-is, with neither an empty manifest. Files go
// out through files.js serveFile.

import fsp from 'node:fs/promises';
import path from 'node:path';
import zlib from 'node:zlib';
import { MEDIA_PREFIX } from '../../shared/media.js';
import { SCENE_PREFIX } from '../../shared/scene.js';
import { CLIP_PREFIX } from '../../shared/clip.js';
import { splitHashedPath } from '../../shared/assetPaths.js';
import { ROOT, noopLog } from './config.js';
import { sendError, sendJson } from './common.js';
import { MIME, CompressCache, isNotModified, serveFile, serveBuffer, RateLimiter, assetRateBytesPerSec, IMMUTABLE_CACHE } from './files.js';
import { ASSET_INDEX_ROOTS, hashedFileOpts } from './assetIndex.js';
import { serveMedia } from './media.js';
import { serveScene } from './scene.js';
import { serveClip } from './clip.js';
import { createPackRegistry } from '../packs.js';
import { createAssetIndex } from '../assetindex.js';
import { createPluginRegistry, sameIdentity, statIdentity } from '../plugins/registry.js';
import { computeVanillaContent } from '../plugins/identity.js';
import { createVisualSets } from '../plugins/visualSet.js';
import { isStudioPath } from '../studio/paths.js';
import { PACKS_URL, PACK_INDEX_FILE } from '../../shared/packs.js';
import { PLUGINS_URL, PLUGIN_INDEX_VERSION, buildPluginIndex, extOf, isPackPath, isPluginId } from '../../shared/plugins/manifest.js';
import { csUrlPart, isContentHash } from '../../shared/plugins/identity.js';
import { FILE_URL_DIGITS, PLUGIN_AUDIO_EXTS, PLUGIN_FILES_URL, VISUAL_DOC_FILE, VISUAL_SETS_URL, VS_URL_DIGITS } from '../../shared/plugins/visual.js';
import { UI_FRAME_CSP } from '../../shared/plugins/ui.js';
import { SIM_WORKER_CSP } from './csp.js';

/** Browser stand-in of server/data.js, served at /data.js (see the header). Served byte for byte: its first line names the entry, server/index.js. */
export const DATA_SHIM_JS = `// Generated by server/index.js — browser stand-in for server/data.js (DESIGN §14 client-side combat).
// The simulation's content modules (/sim/content/support/index.js) import getData() from here; it returns the game data
// the page injected with /sim/simdata.js setSimData(data).
import { getSimData } from './sim/simdata.js';
export function getData() { return getSimData() || {}; }
export function resetData() {}
`;
/** Files under server/sim that are never served (Node-only). */
const SIM_PRIVATE = new Set(['nodedata.js']); // lower-case (compared case-insensitively)

// ---------------------------------------------------------------------------------------------------
// Static file handler
// ---------------------------------------------------------------------------------------------------

/** Optional per-machine art manifest (tools/local-extract) and the empty stand-in served when it is absent. */
const LOCAL_ART_MANIFEST = 'local-assets.json';
/** The official effects' file list (DESIGN §33; tools/local-extract/fx.py): per-machine like the manifest above. */
const LOCAL_FX_MANIFEST = 'local-fx.json';
// Committed manifest of the art tracked under public/assets/local (tools/local-extract/committed-manifest.mjs): a fresh
// clone has the pictures but no per-machine manifest, so the packages that ARE committed (the 3D board, the local
// enemy / token spines, the UI icons, the fx official-art tier) would fall back. This one is served in place of an
// absent data/local-assets.json, so a clone gets the official tier with no extraction step.
const COMMITTED_LOCAL_ART = 'local-assets.committed.json';
const EMPTY_LOCAL_ART = Buffer.from(JSON.stringify({ version: 1, source: 'none', count: 0, groups: {} }));

/** The content-set manifest's cache policy: its URL names its content (the `cs`), so it never changes. */
const IMMUTABLE_JSON = 'public, max-age=31536000, immutable';
/** /vs/<vs16>/overlay.json */
const VISUAL_DOC = new RegExp(`^${VISUAL_SETS_URL}([0-9a-f]{${VS_URL_DIGITS}})/${VISUAL_DOC_FILE.replace('.', '\\.')}$`);
/** A plugin file URL's hash segment. */
const FILE_HASH = new RegExp(`^[0-9a-f]{${FILE_URL_DIGITS}}$`);
/** /cs/<cs16>/<path> of a content set with gameplay plugins (DESIGN §32.6). */
const CS_FILE = /^\/cs\/([0-9a-f]{16})\/([A-Za-z0-9._\/-]{1,200})$/;

/**
 * Create the static request handler.
 * @param {{ publicDir: string, dataDir: string, sharedDir: string, simDir?: string, packsDir?: string, pluginsDir?: string,
 *   packs?: ReturnType<typeof createPluginRegistry>, content?: import('../plugins/identity.js').VanillaContent | null,
 *   log?: object,
 *   assetIndex?: ReturnType<typeof import('./assetIndex.js').createAssetIndex> | null,
 *   views?: ReturnType<typeof import('./assetViews.js').createManifestViews> | null,
 *   visual?: ReturnType<typeof createVisualSets> | null,
 *   contents?: ReturnType<typeof import('../plugins/contentSets.js').createContentSets> | null }} dirs
 *   packs: the server's plugin registry (default: one over publicDir, dataDir, packsDir and pluginsDir — ROOT/packs, and
 *   the plugins/ folder beside packsDir); content: the vanilla content (default: computed from simDir, sharedDir and
 *   dataDir on first use); assetIndex / views: the content hashes and the served manifests (none: plain URLs,
 *   size-mtime ETags); visual: the visual sets (default: one over the registry — a registry of 0.2.0's shape has none:
 *   /vs/ and /p/ answer 404); contents: the content sets with gameplay plugins (DESIGN §32.6; none: only the vanilla
 *   set's /cs/ manifest)
 * @returns {(req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse, rawPath: string, query: string) => Promise<void>}
 */
export function createStaticHandler({ publicDir, dataDir, sharedDir, simDir = path.join(ROOT, 'server', 'sim'), packsDir = path.join(ROOT, 'packs'),
  pluginsDir = path.join(path.dirname(path.resolve(packsDir)), 'plugins'), skinsDir = path.join(ROOT, 'skins'), packs = null, content = null, log = noopLog,
  assetIndex = null, views = null, visual = null, contents = null, versions = null, genrsBundle = null, modelBundles = null }) {
  // The AlphaArk attention nets the host's browser fetches (docs/BOT-STRATEGIES.md §10): URL -> file, served immutable.
  const modelFiles = new Map();
  for (const b of Object.values(modelBundles || {})) {
    if (!b || typeof b.url !== 'string' || typeof b.jsonUrl !== 'string') continue;
    modelFiles.set(b.url, { file: b.path, type: 'application/octet-stream', hash: `model-${b.tag}-bin` });
    modelFiles.set(b.jsonUrl, { file: b.path + '.json', type: 'application/json', hash: `model-${b.tag}-json` });
  }
  const registry = packs || createPluginRegistry({ publicDir, dataDir, packsDir, pluginsDir }, { log: /** @type {any} */ (log) });
  const sets = visual || (typeof registry.pluginFile === 'function' ? createVisualSets({ registry, log }) : null);
  let vanilla = content;
  const vanillaContent = () => (vanilla ||= computeVanillaContent({ simDir, sharedDir, dataDir, shim: DATA_SHIM_JS, log: /** @type {any} */ (log) }));
  const mounts = [
    { prefix: '/data/', name: 'data', dir: path.resolve(dataDir) },
    { prefix: '/shared/', name: 'shared', dir: path.resolve(sharedDir) },
    // the simulation: ES modules only (no directory listings, no other file types, no Node-only loader)
    { prefix: '/sim/', name: 'sim', dir: path.resolve(simDir), only: new Set(['.js']), deny: SIM_PRIVATE },
    // the AlphaArk placement generator the host's browser Worker runs (docs/BOT-STRATEGIES.md, "Placement on the
    // host"): the browser-safe generator module only (the Node worker and its client stay here)
    { prefix: '/alphaark/gen/', name: 'alphaark-gen', dir: path.join(ROOT, 'server', 'ai', 'alphaark', 'gen'), only: new Set(['.js']), deny: new Set(['worker.js', 'genclient.js']) },
    // the AlphaArk strategy-model forward pass the host's browser Worker runs (docs/BOT-STRATEGIES.md §10): the econ
    // modules the attention net lives in (ES modules only; the Node-only loaders are never imported by the browser)
    { prefix: '/alphaark/econ/', name: 'alphaark-econ', dir: path.join(ROOT, 'server', 'ai', 'alphaark', 'econ'), only: new Set(['.mjs']) },
    // Core skin art (docs/SKINS.md): a local extraction under skins/sets/, plus the tracked catalogue. No directory
    // listings; the catalogue is JSON and revalidates, the art keeps the long media cache.
    { prefix: '/skins/', name: 'skins', dir: path.resolve(skinsDir) },
    { prefix: '/', name: 'public', dir: path.resolve(publicDir) },
  ];
  // An enabled official version's data directory (server/versions.js): served at /data/versions/<slug>/ only while the
  // server enables it, before the /data/ mount (the first matching prefix wins; a disabled version is a 404).
  if (versions) {
    for (const s of [...versions.list].reverse()) mounts.unshift({ prefix: `/data/versions/${s.slug}/`, name: 'data', dir: path.resolve(s.dir), version: true });
  }
  // the real path of public/studio/ (the plugin studio's page — never a static file, in whatever spelling the disk folds:
  // /ſtudio/ on a case-insensitive macOS disk, /studio./ on Windows)
  let studioReal;
  const studioRealPath = async () => {
    if (studioReal === undefined) studioReal = await fsp.realpath(path.join(path.resolve(publicDir), 'studio')).catch(() => null);
    return studioReal;
  };
  const shimBody = Buffer.from(DATA_SHIM_JS);
  const shimTag = `"shim-${shimBody.length.toString(16)}"`;
  const gzipCache = new CompressCache();
  const dataDirAbs = path.resolve(dataDir);
  const clientAssetIndex = createAssetIndex({ dataDir: dataDirAbs, publicDir: path.resolve(publicDir), log });
  // Bulk asset downloads are paced server-side (a last-resort fallback after the CDN mirrors): SP_ASSET_RATE_KBPS.
  const assetLimiter = new RateLimiter(assetRateBytesPerSec());
  let localMerge = null; // cached { key, plain, gz, etag, mtime } of the merged manifest (rebuilt when either file changes)

  /**
   * The union of the committed manifest (authoritative for the art that ships) and the per-machine one (extras): every
   * committed group+name is kept and points at its committed path, and a per-machine group/entry the committed manifest
   * does not list is added. `count` is the number of listed files.
   */
  function mergeLocalArt(committed, local) {
    const groups = {};
    for (const [g, entries] of Object.entries(local && local.groups || {})) groups[g] = { ...entries };
    for (const [g, entries] of Object.entries(committed && committed.groups || {})) groups[g] = { ...(groups[g] || {}), ...entries };
    let count = 0;
    for (const g of Object.keys(groups)) count += Object.keys(groups[g]).length;
    return { version: 1, source: 'local-client+committed', count, groups };
  }

  /**
   * /data/local-assets.json: the committed manifest (or the empty stand-in) when no per-machine one exists; the
   * per-machine file as-is when there is no committed one; their union (cached, gzipped) when both exist. Never throws
   * (a broken manifest falls back to the per-machine file as-is) and never 404s, so no page load logs an error.
   */
  async function serveLocalArt(req, res, query) {
    const localAbs = path.join(dataDirAbs, LOCAL_ART_MANIFEST);
    const committedAbs = path.join(dataDirAbs, COMMITTED_LOCAL_ART);
    const [lst, cst] = await Promise.all([fsp.stat(localAbs).catch(() => null), fsp.stat(committedAbs).catch(() => null)]);
    const localOk = !!lst && lst.isFile();
    const committedOk = !!cst && cst.isFile();
    if (!localOk && !committedOk) {
      res.writeHead(200, { 'Content-Type': MIME['.json'], 'Cache-Control': 'no-cache', 'Content-Length': EMPTY_LOCAL_ART.length });
      res.end(req.method === 'HEAD' ? undefined : EMPTY_LOCAL_ART);
      return;
    }
    if (!localOk) { await serveFile(req, res, committedAbs, cst, 'data', [COMMITTED_LOCAL_ART], query, gzipCache, log); return; }
    if (!committedOk) { await serveFile(req, res, localAbs, lst, 'data', [LOCAL_ART_MANIFEST], query, gzipCache, log); return; }
    try {
      const key = `${lst.size}:${Math.floor(lst.mtimeMs)}:${cst.size}:${Math.floor(cst.mtimeMs)}`;
      if (!localMerge || localMerge.key !== key) {
        const [lb, cb] = await Promise.all([fsp.readFile(localAbs), fsp.readFile(committedAbs)]);
        const plain = Buffer.from(JSON.stringify(mergeLocalArt(JSON.parse(String(cb)), JSON.parse(String(lb)))));
        localMerge = {
          key, plain, gz: Buffer.from(zlib.gzipSync(plain)),
          etag: `"merge-${lst.size.toString(16)}-${Math.floor(lst.mtimeMs).toString(16)}-${cst.size.toString(16)}-${Math.floor(cst.mtimeMs).toString(16)}"`,
          mtime: new Date(Math.max(lst.mtimeMs, cst.mtimeMs)),
        };
      }
    } catch {
      // an unreadable / malformed manifest: never blank the art — serve the per-machine file as-is
      await serveFile(req, res, localAbs, lst, 'data', [LOCAL_ART_MANIFEST], query, gzipCache, log);
      return;
    }
    const useGzip = /\bgzip\b/.test(String(req.headers['accept-encoding'] || ''));
    const body = useGzip ? localMerge.gz : localMerge.plain;
    const headers = { 'Content-Type': MIME['.json'], 'Cache-Control': 'no-cache', Vary: 'Accept-Encoding', ETag: localMerge.etag };
    if (isNotModified(req, localMerge.etag, localMerge.mtime)) { res.writeHead(304, headers); res.end(); return; }
    if (useGzip) headers['Content-Encoding'] = 'gzip';
    headers['Content-Length'] = body.length;
    res.writeHead(200, headers);
    res.end(req.method === 'HEAD' ? undefined : body);
  }

  /**
   * /data/local-fx.json: the official battle effects' file list (DESIGN §33, tools/local-extract/fx.py) — the
   * per-machine file as-is when it exists, an empty manifest otherwise, so no page load logs an error. It has no
   * committed counterpart (the fx art ships under public/assets/local/fx/ and a clone that never extracted serves the
   * empty list; the client's procedural tier covers the effects then).
   */
  async function serveLocalFx(req, res, query) {
    const fxAbs = path.join(dataDirAbs, LOCAL_FX_MANIFEST);
    const st = await fsp.stat(fxAbs).catch(() => null);
    if (!st || !st.isFile()) {
      res.writeHead(200, { 'Content-Type': MIME['.json'], 'Cache-Control': 'no-cache', 'Content-Length': EMPTY_LOCAL_ART.length });
      res.end(req.method === 'HEAD' ? undefined : EMPTY_LOCAL_ART);
      return;
    }
    await serveFile(req, res, fxAbs, st, 'data', [LOCAL_FX_MANIFEST], query, gzipCache, log);
  }

  return async function serveStatic(req, res, rawPath, query) {
    let decoded;
    try { decoded = decodeURIComponent(rawPath); } catch { sendError(req, res, 400, '请求地址无效 · Bad request'); return; }
    if (!decoded.startsWith('/') || decoded.includes('\0') || decoded.includes('\\')) {
      sendError(req, res, 400, '请求地址无效 · Bad request');
      return;
    }
    // the plugin studio's page is never a static file (server/studio/index.js isStudioPath: any spelling of /studio/)
    if (isStudioPath(decoded)) { sendError(req, res, 404, '页面不存在 · Not found', decoded.length <= 200 ? decoded : ''); return; }
    // /assets/~<hash>/x → /assets/x (the hash decides the cache policy below)
    const hashed = splitHashedPath(decoded);
    const urlHash = hashed.hash;
    decoded = hashed.path;
    if (decoded === '/data.js') {
      const headers = { 'Content-Type': MIME['.js'], 'Cache-Control': 'no-cache', ETag: shimTag, 'Content-Length': shimBody.length };
      if (isNotModified(req, shimTag, new Date(0))) { delete headers['Content-Length']; res.writeHead(304, headers); res.end(); return; }
      res.writeHead(200, headers);
      res.end(req.method === 'HEAD' ? undefined : shimBody);
      return;
    }
    // the asset index the client's local cache (public/js/assetCache.js) diffs against: current art version + per-file sizes
    if (decoded === '/asset-index.json') {
      res.setHeader('Access-Control-Allow-Origin', '*'); // readable from a player's own machine (js/assetSource.js)
      sendJson(req, res, 200, clientAssetIndex.get());
      return;
    }
    // The served manifests: every art URL with its content hash (assetViews.js), once the index is ready.
    // Checked before the raw local-art routes so /data/local-assets.json carries hashed scene / lightmap / UI / fx
    // URLs too (the browser's cache-first Service Worker drops stale files when their bytes change); the raw routes
    // below remain the fallback while the index is not ready or disabled.
    if (views && (decoded === '/data/assets.json' || decoded === '/data/local-assets.json' || decoded === '/data/local-fx.json')) {
      const view = await views.get(decoded.slice('/data/'.length));
      if (view) {
        await serveBuffer(req, res, { body: view.body, hash: view.hash, type: MIME['.json'], cacheControl: 'no-cache', key: `view:${decoded}`, cache: gzipCache });
        return;
      }
    }
    // the optional local-art manifest: the committed ∪ per-machine union (see the header), never a 404
    if (decoded === '/data/local-assets.json') {
      await serveLocalArt(req, res, query);
      return;
    }
    // the official effects' file list (DESIGN §33): per-machine only, never a 404 either
    if (decoded === '/data/local-fx.json') {
      await serveLocalFx(req, res, query);
      return;
    }
    // Content packs (server/packs.js): the live index, and only the files a pack's manifest names

    // The plugin catalogue (server/plugins/registry.js; never cached) and the vanilla content set's manifest
    if (decoded === `${PLUGINS_URL}index.json`) {
      const vanilla = vanillaContent().cs;
      // a registry of 0.2.0's shape (a caller's own `packs`) has no catalogue: an empty one
      sendJson(req, res, 200, typeof registry.pluginIndex === 'function' ? registry.pluginIndex({ vanilla }) : buildPluginIndex([], { vanilla }));
      return;
    }
    // What a browser may prefetch into its local plugin cache: every catalogue visual set (each names all the /p/ art
    // files it uses) and every content set this server keeps now (rooms' sets and recently built ones). The browser
    // still checks each file and each document itself — this list is only a hint, never trusted as content.
    if (decoded === `${PLUGINS_URL}prefetch.json`) {
      const vanilla = vanillaContent().cs;
      const index = typeof registry.pluginIndex === 'function' ? registry.pluginIndex({ vanilla }) : buildPluginIndex([], { vanilla });
      const visuals = [...new Set((Array.isArray(index?.plugins) ? index.plugins : []).map((p) => p && p.vs).filter(isContentHash))];
      const sets = contents && typeof contents.known === 'function' ? [...new Set(contents.known().map((x) => x && x.cs).filter(isContentHash))] : [];
      sendJson(req, res, 200, { version: 1, visuals, sets });
      return;
    }
    // The main interface's personal plugin preview (owner 2026-10-24): the browser stores which content plugins it wants
    // to see in 干员调配 / S.W.E.E.P outside a room; the server composes that set and answers its cs, which the page loads
    // from /cs/<cs>/ like a room's own set. Read-only and personal — a match always uses its room's set (or vanilla),
    // and scripts/trusted plugins are never previewed (they need the room's consent path).
    if (decoded === `${PLUGINS_URL}preview`) {
      const raw = new URLSearchParams(String(query || '').replace(/^\?/, '')).get('ids') || '';
      const ids = [...new Set(raw.split(',').map((s) => s.trim()).filter(Boolean))].slice(0, 8);
      if (!ids.length) { sendJson(req, res, 200, { cs: null }); return; }
      const known = (id) => {
        const p = typeof registry.plugin === 'function' ? registry.plugin(id) : null;
        return p && p.status === 'loaded' && p.class === 'content' && p.content && p.builtin !== false
          && Array.isArray(p.manifest?.scope) && p.manifest.scope.includes('room') && p.manifest.compatible !== false;
      };
      const bad = ids.filter((id) => !known(id));
      if (bad.length) { sendJson(req, res, 400, { error: 'PLUGIN_UNKNOWN', ids: bad }); return; }
      if (!contents) { sendJson(req, res, 200, { cs: null }); return; }
      const r = contents.resolve(ids);
      if (!r || !r.ok) { sendJson(req, res, 409, { error: r?.error || 'PLUGIN_BLOCKED', detail: r?.detail || '' }); return; }
      sendJson(req, res, 200, { cs: r.set.cs });
      return;
    }
    if (decoded.startsWith('/cs/')) {
      const c = vanillaContent();
      // An enabled official version's manifest and bounds (server/versions.js); its cs names its content, so immutable —
      // except the manifest, which lists the optional i18n overlays that are NOT part of cs: no-cache so a later overlay
      // is picked up. Any other path under an enabled version's cs is a 404 (a version has no patched data files).
      const vm = /^\/cs\/([0-9a-f]{16})\/(index\.json|bounds\/official\.json)$/.exec(decoded);
      const vset = versions && vm ? versions.byCs(vm[1]) : null;
      if (vset) {
        const body = Buffer.from(JSON.stringify(vm[2] === 'index.json' ? vset.index : vset.bounds()));
        await serveBuffer(req, res, { body, hash: `cs-${vm[1]}-${vm[2] === 'index.json' ? 'index' : 'bounds'}`, type: MIME['.json'],
          cacheControl: vm[2] === 'index.json' ? 'no-cache' : IMMUTABLE_JSON, key: `cs:${decoded}`, cache: gzipCache });
        return;
      }
      if (decoded !== `/cs/${csUrlPart(c.cs)}/index.json`) {
        // a content set with gameplay plugins (DESIGN §32.6, server/plugins/contentSets.js): its manifest and its patched
        // data files — a URL naming its content, so cached for good; 404 for a set this server does not keep
        const m = CS_FILE.exec(decoded);
        const f = m && contents && !m[2].split('/').some((s) => s === '' || s === '.' || s === '..' || s.startsWith('.')) ? contents.file(m[1], m[2]) : null;
        if (!f) { sendError(req, res, 404, '页面不存在 · Not found', decoded.length <= 200 ? decoded : ''); return; }
        await serveBuffer(req, res, { body: f.body, hash: `cs-${m[1]}-${(f.sha256 || 'index').slice(0, 8)}`, type: f.type || MIME['.json'], cacheControl: IMMUTABLE_JSON, key: `cs:${decoded}`, cache: gzipCache });
        return;
      }
      const body = Buffer.from(JSON.stringify(c.index));
      const tag = `"cs-${csUrlPart(c.cs)}-v${PLUGIN_INDEX_VERSION}"`;
      const headers = { 'Content-Type': MIME['.json'], 'Cache-Control': IMMUTABLE_JSON, ETag: tag, 'Content-Length': body.length };
      if (isNotModified(req, tag, new Date(0))) { delete headers['Content-Length']; res.writeHead(304, headers); res.end(); return; }
      res.writeHead(200, headers);
      res.end(req.method === 'HEAD' ? undefined : body);
      return;
    }
    // Visual sets (server/plugins/visualSet.js): a set's composition and writes
    if (decoded.startsWith(VISUAL_SETS_URL)) {
      const m = VISUAL_DOC.exec(decoded);
      const doc = m && sets ? await sets.doc(m[1]) : null;
      if (!doc) { sendError(req, res, 404, '页面不存在 · Not found', decoded.length <= 200 ? decoded : ''); return; }
      await serveBuffer(req, res, { body: doc.body, hash: doc.hash, type: MIME['.json'], cacheControl: 'no-cache', key: `vs:${decoded}`, cache: gzipCache });
      return;
    }
    // A cosmetic plugin's files, or a ui plugin's frame files, at the hash of their bytes (see the header)
    if (decoded.startsWith(PLUGIN_FILES_URL)) {
      const [id, hash, ...segments] = decoded.slice(PLUGIN_FILES_URL.length).split('/');
      const rel = segments.join('/');
      const ok = isPluginId(id) && FILE_HASH.test(hash || '') && segments.length > 0 && isPackPath(rel)
        && !segments.some((x) => x === '' || x === '.' || x === '..' || x.startsWith('.'));
      let f = ok && sets ? sets.file(id, rel) : null;
      // extension-less audio (download managers: shared/media.js): the listed audio file of that name — the one whose
      // hash the URL names when there are two
      if (!f && ok && sets && !extOf(rel)) {
        const found = PLUGIN_AUDIO_EXTS.map((e) => sets.file(id, rel + e)).filter(Boolean);
        f = found.find((x) => x.urlHashes.has(hash)) || found[0] || null;
      }
      // the very file the scan hashed: a symbolic link put in its place is never followed (wherever it leads — another
      // file of the folder, a dot file, outside), nor is one put in place of a folder on its way (its real path changed)
      const st = f ? await fsp.lstat(f.abs).catch(() => null) : null;
      const real = st && st.isFile() ? await fsp.realpath(f.abs).catch(() => null) : null;
      if (!st || !st.isFile() || !real || real !== f.real) { sendError(req, res, 404, '页面不存在 · Not found', decoded.length <= 200 ? decoded : ''); return; }
      // still the bytes that were hashed: the same size, mtime, inode and ctime (registry.js statIdentity) — else the
      // current file goes out with no-cache and the folders are read again
      const same = sameIdentity(statIdentity(st), f);
      if (!same) sets.noteChanged();
      await serveFile(req, res, f.abs, st, 'plugins', segments, query, gzipCache, log, {
        // the ETag: the content hash of the bytes the scan hashed — of a changed file, its stat identity (size and mtime
        // alone would revalidate a rewrite that kept them: a 304 for other bytes)
        contentHash: same ? f.sha256.slice(0, 16) : `${st.size.toString(16)}-${Math.floor(st.mtimeMs).toString(16)}-${st.ino.toString(16)}-${Math.floor(st.ctimeMs * 1000).toString(16)}`,
        cacheControl: same && f.urlHashes.has(hash) ? IMMUTABLE_CACHE : 'no-cache',
        // [ASSUMED] the frame CSP is only on a ui plugin's /p/ files (f.frame). 'self' may not match the opaque origin.
        headers: f.frame ? { 'Content-Security-Policy': UI_FRAME_CSP } : null,
      });
      return;
    }
    // Dev render harness only: read an official version's stage/chess table even when version switching is off
    // (normally /data/versions/<slug>/ is served only for enabled versions). Only the two committed JSON tables are
    // exposed, never arbitrary files, so the dev page can preview 规程 battlefields with a default server.
    if (decoded.startsWith('/dev/version-data/')) {
      const m = /^\/dev\/version-data\/([a-z0-9_-]+)\/(stages|chess)\.json$/.exec(decoded);
      const abs = m ? path.join(path.resolve(dataDir), 'versions', m[1], `${m[2]}.json`) : null;
      const st = abs ? await fsp.stat(abs).catch(() => null) : null;
      if (!st || !st.isFile()) {
        sendError(req, res, 404, '页面不存在 · Not found', decoded.length <= 200 ? decoded : '');
        return;
      }
      await serveFile(req, res, abs, st, 'dev-version', [m[1], `${m[2]}.json`], query, gzipCache, log);
      return;
    }
    // Language packs (server/plugins/registry.js): the live index, and only the files a lang manifest names
    if (decoded.startsWith(PACKS_URL)) {
      const parts = decoded.slice(PACKS_URL.length).split('/');
      if (parts.length === 1 && parts[0] === PACK_INDEX_FILE) { sendJson(req, res, 200, registry.index()); return; }
      const abs = parts.length >= 2 && !parts.some((s) => s === '' || s === '.' || s === '..') ? registry.servable(parts[0], parts.slice(1).join('/')) : null;
      const st = abs ? await fsp.stat(abs).catch(() => null) : null;
      if (!st || !st.isFile()) { sendError(req, res, 404, '页面不存在 · Not found', decoded.length <= 200 ? decoded : ''); return; }
      await serveFile(req, res, abs, st, 'packs', parts, query, gzipCache, log);
      return;
    }
    // Extension-less audio (download-manager avoidance): /media/bgm/act1 → /assets/audio/bgm/act1.mp3
    if (decoded.startsWith(MEDIA_PREFIX)) {
      await serveMedia(req, res, decoded.slice(MEDIA_PREFIX.length), query, publicDir, gzipCache, log, { urlHash, assetIndex }, assetLimiter);
      return;
    }
    // Extension-less scene bundle (same trick): /scene/act2autochess_m04/bin → /assets/local/scene/…/scene.bin
    if (decoded.startsWith(SCENE_PREFIX)) {
      await serveScene(req, res, decoded.slice(SCENE_PREFIX.length), query, publicDir, gzipCache, log, { urlHash, assetIndex }, assetLimiter);
      return;
    }
    // Extension-less clips (same trick): /clip/boot?v=2 → /assets/loading/boot.mp4
    if (decoded.startsWith(CLIP_PREFIX)) {
      await serveClip(req, res, decoded.slice(CLIP_PREFIX.length), query, publicDir, gzipCache, log, { urlHash, assetIndex }, assetLimiter);
      return;
    }
    // The served manifests: every art URL with its content hash (assetViews.js), once the index is ready
    if (views && (decoded === '/data/assets.json' || decoded === '/data/local-assets.json')) {
      const view = await views.get(decoded.slice('/data/'.length));
      if (view) {
        await serveBuffer(req, res, { body: view.body, hash: view.hash, type: MIME['.json'], cacheControl: 'no-cache', key: `view:${decoded}`, cache: gzipCache });
        return;
      }
    }
    // Bare mount paths (e.g. "/data") → treat as the mount directory.
    // The AlphaArk placement bundle (docs/BOT-STRATEGIES.md, "Placement on the host"): one configured file outside the
    // static mounts. The URL is stable and the tag rides in the ETag, so a browser caches the bytes for good.
    if (genrsBundle && decoded === genrsBundle.url) {
      try {
        const body = await fsp.readFile(genrsBundle.path);
        await serveBuffer(req, res, { body, hash: `genrs-${genrsBundle.tag}`, type: 'application/octet-stream', cacheControl: IMMUTABLE_CACHE, key: `genrs:${genrsBundle.tag}`, cache: gzipCache });
      } catch {
        sendError(req, res, 404, '页面不存在 — Not found');
      }
      return;
    }
    // The AlphaArk attention net the host's browser Worker runs (docs/BOT-STRATEGIES.md §10): its f32 weights and spec.
    const modelFile = modelFiles.get(decoded);
    if (modelFile) {
      try {
        const body = await fsp.readFile(modelFile.file);
        await serveBuffer(req, res, { body, hash: modelFile.hash, type: modelFile.type, cacheControl: IMMUTABLE_CACHE, key: `model:${modelFile.hash}`, cache: gzipCache });
      } catch {
        sendError(req, res, 404, '页面不存在 — Not found');
      }
      return;
    }
    const mount = mounts.find((m) => decoded.startsWith(m.prefix) || decoded === m.prefix.slice(0, -1)) || mounts[mounts.length - 1];
    // data/versions/ is served only through an enabled version's own mount (added above): the default /data/ mount must
    // not expose the committed version directories of versions this server does not offer.
    if (decoded.startsWith('/data/versions/') && mount.name === 'data' && !mount.version) {
      sendError(req, res, 404, '页面找不到 — Not found');
      return;
    }
    const rest = decoded.length > mount.prefix.length ? decoded.slice(mount.prefix.length) : '';
    const segments = rest.split('/').filter((s) => s.length > 0);
    if (segments.some((s) => s === '..' || s === '.')) { sendError(req, res, 403, '禁止访问 · Forbidden'); return; }
    if (segments.some((s) => s.startsWith('.'))) { sendError(req, res, 404, '页面不存在 · Not found'); return; }
    if (mount.only && (!segments.length || !mount.only.has(path.extname(segments[segments.length - 1]).toLowerCase())
      // (case-insensitive: the host may be Windows / macOS, where NODEDATA.JS opens nodeData.js)
      || (mount.deny && mount.deny.has(segments[segments.length - 1].toLowerCase())))) {
      sendError(req, res, 404, '页面不存在 · Not found');
      return;
    }
    let absPath = path.join(mount.dir, ...segments);
    if (absPath !== mount.dir && !absPath.startsWith(mount.dir + path.sep)) { sendError(req, res, 403, '禁止访问 · Forbidden'); return; }

    let stat;
    let viaDirectory = false;
    try {
      stat = await fsp.stat(absPath);
      if (stat.isDirectory()) {
        if (!decoded.endsWith('/')) {
          // Built from normalized segments (never from the raw path) so "//host" can't become an open redirect.
          const loc = (mount.prefix + segments.map(encodeURIComponent).join('/') + '/').replace(/\/{2,}/g, '/');
          res.writeHead(301, { Location: loc + (query ? `?${query}` : ''), 'Cache-Control': 'no-cache', 'Content-Length': 0 });
          res.end();
          return;
        }
        absPath = path.join(absPath, 'index.html');
        segments.push('index.html');
        viaDirectory = true;
        stat = await fsp.stat(absPath);
      }
      // Not a regular file, or a file addressed like a directory ("/app.js/") → 404.
      if (!stat.isFile() || (decoded.endsWith('/') && !viaDirectory)) {
        throw Object.assign(new Error('not a file'), { code: 'ENOENT' });
      }
      if (mount.deny) {
        // the on-disk name decides (case-insensitive file systems, Windows 8.3 short names like NODEDA~1.JS)
        const real = await fsp.realpath(absPath);
        if (mount.deny.has(path.basename(real).toLowerCase())) throw Object.assign(new Error('private'), { code: 'ENOENT' });
      }
    } catch (e) {
      if (e && (e.code === 'ENOENT' || e.code === 'ENOTDIR' || e.code === 'EISDIR' || e.code === 'ENAMETOOLONG')) {
        sendError(req, res, 404, '页面不存在 · Not found', decoded.length <= 200 ? decoded : '');
      } else if (e && (e.code === 'EACCES' || e.code === 'EPERM')) {
        sendError(req, res, 403, '禁止访问 · Forbidden');
      } else {
        log.error('[http] stat failed', e);
        sendError(req, res, 500, '服务器内部错误 · Internal error');
      }
      return;
    }
    const indexed = mount.name === 'public' && segments.length > 1 && ASSET_INDEX_ROOTS.includes(segments[0]);
    const opts = indexed ? hashedFileOpts(assetIndex, segments.join('/'), stat, urlHash) : (urlHash ? { cacheControl: 'no-cache' } : {});
    const first = segments[0] || '';
    if (mount.name === 'public' && (first.toLowerCase().startsWith('studio') || /[^\x00-\x7f]/.test(first))) {
      const studio = await studioRealPath();
      const real = studio ? await fsp.realpath(absPath).catch(() => null) : null;
      if (studio && (!real || real === studio || real.startsWith(studio + path.sep))) { sendError(req, res, 404, '页面不存在 · Not found', decoded.length <= 200 ? decoded : ''); return; }
    }
    // Compare the actual file, including case-insensitive / encoded aliases, before every 200/206/304.
    if (mount.name === 'public' && path.basename(absPath).toLowerCase() === 'simworker.js') {
      const real = await fsp.realpath(absPath);
      const worker = await fsp.realpath(path.join(publicDir, 'js/battle/simWorker.js')).catch(() => null);
      if (real === worker) res.setHeader('Content-Security-Policy', SIM_WORKER_CSP);
    }
    // The native Keel sandbox frame is gone (D9): native modules run only in the simulation Worker.
    await serveFile(req, res, absPath, stat, mount.name, segments, query, gzipCache, log, opts, assetLimiter);
  };
}

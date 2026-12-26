// render/board3d/load.js — loading of three.js and the official board art (local-client extraction, DESIGN §13/§15).
//
//   const THREE = await loadThree()            // '/vendor/three.module.js' (tools/vendor.mjs), null when missing
//   const pack = await loadBoardPack(assets)   // null when the board art is not installed (→ 2D board)
//   → { key, images: { D, N?, R?, E?, common?, commonE?, BG?, wind?, gate?, waterN?, caustics?, noise?, platform?, crate? },
//       meshes: { crate?, box?, platform?, blower?, bgPlane?, gate: { startDown?, startUp?, startBack?, endDown?, endUp? } },
//       tiles, uv, materials: { theme?, fx?, trap? } }
//   const scene = await loadScenePack(assets, stageId, stage)   // the stage's official scene (tools/local-extract/scenes.py),
//   → { key, stage, doc, chunks: [{ material, lightmap, group, bounds, position, uv, uv1, normal, color, index }],
//       groups: { name: [x0, y0, x1, y1] }, images: { tex: { name: img }, lm: [img|null] } }     null when not extracted
//
// Everything is optional except the diffuse atlas: a missing map or mesh only drops that feature (e.g. no normal
// map → flat shading of the atlas; no crate mesh → a procedural box). URLs come from data/local-assets.json only
// (assets.localUrl) — nothing is guessed. Results are cached per page.

import { resolveUvTable } from './atlas.js';
import { idbEnabled, idbGet, idbPut } from '../../assetIdb.js';
import { mirrorRouteUrl, mirrorCandidates } from '../../assetMirror.js';
import { sceneRouteUrl } from '../../../../shared/scene.js';
import { parseObj } from './obj.js';
import { act3SceneSubIds, act3SceneInstances, act3PrefabPlacement, transformAct3SceneChunk } from './act3SceneTransforms.js';

export const THREE_URL = '/vendor/three.module.js';

let threePromise = null;
let threeFailures = 0;
/** Dynamic import of the vendored three.js ESM build (browser only); null when unavailable. */
export function loadThree(url = THREE_URL) {
  if (!threePromise) {
    // Browsers also cache failed module imports. Two bounded retry URLs permit a transient download failure to
    // recover; clearing only our promise would keep receiving that same cached rejection without another request.
    if (threeFailures >= 3) return Promise.resolve(null);
    const source = new URL(url, import.meta.url);
    if (threeFailures) source.searchParams.set('sp-retry', String(threeFailures));
    const pending = import(/* @vite-ignore */ source.href).then((m) => (m && m.WebGLRenderer ? m : null), () => null).then((m) => {
      if (!m && threePromise === pending) { threePromise = null; threeFailures++; }
      return m;
    });
    threePromise = pending;
  }
  return threePromise;
}

/**
 * Can this browser run the 3D board? (WebGL2 — three r163+ requires it.) Software / blocklisted GPUs ("major
 * performance caveat") count as unavailable unless `allowSlow` (an explicit `?board=3d`).
 */
export function webgl2Available(allowSlow = false) {
  try {
    if (typeof document === 'undefined') return false;
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2', allowSlow ? {} : { failIfMajorPerformanceCaveat: true });
    if (!gl) return false;
    const lose = gl.getExtension('WEBGL_lose_context');
    if (lose) lose.loseContext();
    return true;
  } catch { return false; }
}

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** Manifest key → pack slot. */
export const PACK_IMAGES = Object.freeze({
  D: ['map/autochess', 'TX_autochessi_D'],
  N: ['map/autochess', 'TX_autochessi_N_rgb'],
  R: ['map/autochess', 'TX_autochessi_M_rough'],
  E: ['map/autochess', 'TX_autochessi_E'],
  common: ['map/autochess', 'TX_autochessi_common_D'],
  commonE: ['map/autochess', 'TX_autochessi_common_E'],
  BG: ['map/autochess', 'TX_autochessi_BG'],
  wind: ['map/common', 'TX_wind_device'],
  gate: ['map/fx', '[opt]merged_textures'],
  waterN: ['map/water', '[ucp]TX_water_normal'],
  caustics: ['map/water', 'TX_Caustics256'],
  noise: ['map/water', 'T_noise_clouds_01'],
  platform: ['mesh/trap_110', 'TX_trap_1106_achplat'],
  crate: ['mesh/trap_110', 'TX_trap_1105_accrate'],
});

export const PACK_MESHES = Object.freeze({
  crate: ['mesh/trap_110', 'trap_1105_accrate'],
  box: ['mesh/s_common_box_01', 'pCube2'],
  blower: ['mesh/s_wind_device', 'S_wild_wind_device'],
  bgPlane: ['mesh/s_background_common', 'pPlane1'],
  platform: ['mesh/trap_110', 'trap_1106_achplat'],
});

/** The official gate / objective boxes: prefab node → pack slot (meshes resolved through map/fx/prefab.json). */
export const GATE_NODES = Object.freeze({
  startDown: 'Start_down', startUp: 'Start_up', startBack: 'Start_back', endDown: 'Start_down1', endUp: 'Start_up1',
});

let cached = null;

/**
 * Does the local-art manifest list the board atlas? Reads the manifest only (no images): decides whether the
 * ~2 MB three.js build is worth downloading at all (most hosts have no local-client art → 2D board, no three).
 */
export async function boardArtListed(assets) {
  if (!assets || typeof assets.local !== 'function' || typeof assets.localUrl !== 'function') return false;
  try { await assets.local(); } catch { return false; }
  const u = assets.localUrl(...PACK_IMAGES.D);
  return typeof u === 'string' && u.length > 0;
}

/**
 * The bytes stored for one `kind` (js/assetIdb.js): `json` is encoded, `text` and the buffers go in verbatim. The
 * reader hands a `text` entry straight back, so encoding it corrupts it — v1 did exactly that (`JSON.stringify`), which
 * is why the gate meshes (the `.obj` files the board fetches as text) parsed to nothing on the second visit and the
 * 红门/蓝门 disappeared (owner report 2026-10-14). js/assetIdb.js bumps the store version so the entries v1 wrote do
 * not survive the fix.
 */
export function idbBodyFor(kind, out) {
  return kind === 'json' ? JSON.stringify(out) : out;
}

/** The inverse of `idbBodyFor`: what a stored entry decodes to. */
export function idbValueFrom(kind, text) {
  return kind === 'json' ? JSON.parse(text) : text;
}

async function fetchScene(url, kind, keyUrl = url) {
  if (idbEnabled()) {
    try {
      const blob = await idbGet(keyUrl);
      if (blob) {
        if (kind === 'arrayBuffer') return await blob.arrayBuffer();
        return idbValueFrom(kind, await blob.text());
      }
    } catch { /* a broken cached entry must not break the load */ }
  }
  let out = null;
  try {
    const r = await fetch(url, { cache: 'no-cache' });
    if (r && r.ok) out = kind === 'arrayBuffer' ? await r.arrayBuffer() : (kind === 'json' ? await r.json() : await r.text());
  } catch { out = null; }
  if (out != null && idbEnabled()) {
    try {
      const body = idbBodyFor(kind, out);
      await idbPut(keyUrl, new Blob([body], { type: kind === 'json' ? 'application/json' : undefined }));
    } catch { /* quota / private mode */ }
  }
  return out ?? null;
}
async function fetchText(url) { return fetchScene(url, 'text'); }
async function fetchJson(url) { return fetchScene(url, 'json'); }

/** Content hash segment of a manifest URL (`/assets/~<16hex>/...`), or null. */
export function urlHashOf(url) {
  const m = typeof url === 'string' ? /\/~([0-9a-f]{16})\//i.exec(url) : null;
  return m ? m[1].toLowerCase() : null;
}

/** The IndexedDB key of a scene route: the canonical route plus the manifest URL's content hash when present. */
export function sceneCacheKey(routeUrl, directUrl) {
  const h = urlHashOf(directUrl);
  return h ? `${routeUrl || directUrl}?h=${h}` : (routeUrl || directUrl);
}

/** The relay's route first, then GitHub and its mirrors (their plain file), then this server's route, then the plain
 *  /assets file (a static host has no route). The IndexedDB entry is keyed by the canonical route plus the manifest
 *  URL's content hash, so a relay going away still hits the cache while changed scene bytes (a new hash) never reuse
 *  the old cached bundle. */
async function fetchSceneViaRoute(routeUrl, directUrl, kind) {
  const key = sceneCacheKey(routeUrl, directUrl);
  const fileTiers = directUrl ? mirrorCandidates(directUrl).slice(1, -1) : [];
  const chain = [...new Set([mirrorRouteUrl(routeUrl), ...fileTiers, routeUrl, directUrl])].filter(Boolean);
  for (const u of chain) {
    const v = await fetchScene(u, kind, key);
    if (v != null) return v;
  }
  return null;
}

/**
 * Load the board pack through the asset store of public/js/assets.js (needs local(), localUrl(), image()).
 * @returns {Promise<object|null>}
 */
export function loadBoardPack(assets) {
  if (cached) return cached;
  const pending = (async () => {
    if (!assets || typeof assets.local !== 'function' || typeof assets.localUrl !== 'function' || typeof assets.image !== 'function') return null;
    const manifest = await assets.local().catch(() => null);
    if (!isObj(manifest)) return null;
    const url = (g, n) => { const u = assets.localUrl(g, n); return typeof u === 'string' && u ? encodeURI(u) : null; };
    const dUrl = url(...PACK_IMAGES.D);
    if (!dUrl) return null;
    const images = {};
    await Promise.all(Object.entries(PACK_IMAGES).map(async ([k, [g, n]]) => {
      const u = url(g, n);
      if (!u) return;
      const img = await assets.image(u, { retry: true }).catch(() => null);
      if (img && (img.width || img.naturalWidth) > 0) images[k] = img;
    }));
    if (!images.D) return null;
    const dir = dUrl.replace(/\/[^/]*$/, '');
    const [tiles, theme, fxMats, fxPrefab, trapMats] = await Promise.all([
      fetchJson(`${dir}/tiles.json`),
      (async () => { const u = url('map/autochess', 'materials'); return u ? fetchJson(u) : null; })(),
      (async () => { const u = url('map/fx', 'materials'); return u ? fetchJson(u) : null; })(),
      (async () => { const u = url('map/fx', 'prefab'); return u ? fetchJson(u) : null; })(),
      (async () => { const u = url('mesh/trap_110', 'materials'); return u ? fetchJson(u) : null; })(),
    ]);
    const meshes = { gate: {} };
    await Promise.all(Object.entries(PACK_MESHES).map(async ([k, [g, n]]) => {
      const u = url(g, n);
      const text = u ? await fetchText(u) : null;
      const m = text ? parseObj(text) : null;
      if (m) meshes[k] = m;
    }));
    const prefab = Array.isArray(fxPrefab) ? fxPrefab : [];
    await Promise.all(Object.entries(GATE_NODES).map(async ([slot, node]) => {
      const rec = prefab.find((p) => p && p.name === node && (node !== 'Start_back' || p.parent === '[opt]start_box'));
      const key = rec && typeof rec.mesh === 'string' ? rec.mesh : node;
      const u = url('map/fx', key);
      const text = u ? await fetchText(u) : null;
      const m = text ? parseObj(text) : null;
      if (m) meshes.gate[slot] = { mesh: m, material: rec && Array.isArray(rec.materials) ? rec.materials[0] || null : null };
    }));
    return {
      key: `${dUrl}#${tiles?.version || 0}`,
      images, meshes, tiles: isObj(tiles) ? tiles : null, uv: resolveUvTable(isObj(tiles) ? tiles : null),
      materials: { theme: isObj(theme) ? theme : null, fx: isObj(fxMats) ? fxMats : null, trap: isObj(trapMats) ? trapMats : null },
    };
  })().catch((err) => { console.warn('[board3d] art load failed', err); return null; }).then((pack) => {
    // A timeout / failed atlas is not proof the host lacks 3D art. A later mount or visibility change may retry.
    // An older attempt finishing after reset must not discard a newer cached request.
    if (!pack && cached === pending) cached = null;
    return pack;
  });
  cached = pending;
  return pending;
}

/** Manifest group of a stage's official scene, and of the textures the scenes share. */
export const sceneGroup = (stageId) => `scene/${stageId}`;
export const SCENE_TEX_GROUP = 'scene/tex';
export const SCENE_VERSION = 1;
/** Bytes per vertex of a scene chunk: position f32×3, uv f32×2, lightmap uv f32×2, normal i8×4, colour u8×4. */
export const SCENE_VERTEX_BYTES = 36;

/**
 * Typed-array views of the chunks of a scene.bin (scenes.py pack_chunk); null when a record does not fit the buffer.
 * @param {object} doc scene.json
 * @param {ArrayBuffer} buf scene.bin
 */
export function parseSceneChunks(doc, buf) {
  if (!isObj(doc) || !Array.isArray(doc.chunks) || !(buf instanceof ArrayBuffer)) return null;
  const out = [];
  for (const c of doc.chunks) {
    const n = c?.verts | 0, m = (c?.tris | 0) * 3, o = c?.offset | 0;
    const end = o + n * SCENE_VERTEX_BYTES + m * (c.index32 ? 4 : 2);
    if (!(n > 0) || !(m > 0) || o < 0 || o % 4 || end > buf.byteLength || typeof c.material !== 'string') return null;
    let p = o;
    const position = new Float32Array(buf, p, n * 3); p += n * 12;
    const uv = new Float32Array(buf, p, n * 2); p += n * 8;
    const uv1 = new Float32Array(buf, p, n * 2); p += n * 8;
    const normal = new Int8Array(buf, p, n * 4); p += n * 4;
    const color = new Uint8Array(buf, p, n * 4); p += n * 4;
    const index = c.index32 ? new Uint32Array(buf, p, m) : new Uint16Array(buf, p, m);
    out.push({
      material: c.material, lightmap: Number.isInteger(c.lightmap) ? c.lightmap : -1, group: typeof c.group === 'string' ? c.group : '',
      bounds: Array.isArray(c.bounds) ? c.bounds : null, position, uv, uv1, normal, color, index,
    });
  }
  return out;
}

/**
 * Mesh bucket of a scene chunk. One material and one lightmap page are one draw. Water ignores the page: that shader
 * has no lightmap (`scene.js` `sceneWaterMaterial`).
 * @param {{ material?: string, lightmap?: number }} chunk
 * @param {{ kind?: string }|null} info scene.json materials[name]
 */
export function sceneMaterialKey(chunk, info) {
  return `${chunk?.material}|${info?.kind === 'water' || isSceneWater(info, chunk?.material) ? '' : chunk?.lightmap}`;
}

/** Surface water, not the DynamicWaterTile helper mesh (both are extracted as kind: water; scene.js skips the latter). */
export function isSceneWater(info, name = '') {
  if (!isObj(info)) return false;
  const shader = typeof info.shader === 'string' ? info.shader : '';
  if (shader.endsWith('/DynamicWaterTile')) return false;
  return shader.endsWith('/StylizedWater') || /_water\d*$/i.test(name);
}

/**
 * Pick this map's water record by shader, then by name, never by a theme-specific name. An explicit surface pick
 * wins. [ASSUMED] With several surfaces the board takes the first StylizedWater; each scene mesh keeps its own
 * record (including water2). No surface record → null, so the caller restores the procedural water defaults.
 */
export function sceneWaterInfo(doc) {
  const mats = isObj(doc?.materials) ? doc.materials : {};
  const name = doc?.waterMaterial;
  if (typeof name === 'string' && isSceneWater(mats[name], name)) return mats[name];
  const entries = Object.entries(mats).filter(([n, info]) => isSceneWater(info, n));
  return entries.find(([, info]) => typeof info.shader === 'string' && info.shader.endsWith('/StylizedWater'))?.[1] || entries[0]?.[1] || null;
}

/**
 * One scene chunk from several that share a material bucket (`sceneMaterialKey`). Vertex attributes stay in the
 * scene.bin layout (position f32×3, uv f32×2, lightmap uv f32×2, normal i8×4, colour u8×4) and indices are rewritten
 * with the vertex offset; past 65535 vertices the index is 32-bit (WebGL2). A single chunk is returned as-is, so the
 * pack's views of scene.bin stay shared. The caller passes chunks of one bucket that are on screen together: a
 * file-level merge would bake a switched-off HIDDEN part into the base mesh.
 * @param {object[]|null} chunks
 * @returns {object|null}
 */
export function mergeSceneChunks(chunks) {
  if (!Array.isArray(chunks) || chunks.length === 0) return null;
  if (chunks.length === 1) return chunks[0];
  const first = chunks[0];
  let nv = 0, ni = 0, index32 = false;
  for (const c of chunks) {
    const n = c?.position?.length / 3;
    if (!Number.isInteger(n) || n <= 0) throw new Error(`scene chunk ${c?.material}: ${c?.position?.length ?? 0} position components`);
    if (c.material !== first.material) throw new Error(`scene merge mixes ${first.material} and ${c.material}`);
    if (c.uv?.length !== n * 2 || c.uv1?.length !== n * 2 || c.normal?.length !== n * 4 || c.color?.length !== n * 4) {
      throw new Error(`scene chunk ${c.material}: attributes do not match ${n} vertices`);
    }
    if (!c.index || c.index.length === 0) throw new Error(`scene chunk ${c.material}: no indices`);
    nv += n;
    ni += c.index.length;
    if (c.index instanceof Uint32Array) index32 = true;
  }
  if (nv > 65535) index32 = true;
  const position = new Float32Array(nv * 3);
  const uv = new Float32Array(nv * 2);
  const uv1 = new Float32Array(nv * 2);
  const normal = new Int8Array(nv * 4);
  const color = new Uint8Array(nv * 4);
  const index = index32 ? new Uint32Array(ni) : new Uint16Array(ni);
  let vo = 0, io = 0, bounds = null;
  for (const c of chunks) {
    const n = c.position.length / 3;
    position.set(c.position, vo * 3);
    uv.set(c.uv, vo * 2);
    uv1.set(c.uv1, vo * 2);
    normal.set(c.normal, vo * 4);
    color.set(c.color, vo * 4);
    for (let i = 0; i < c.index.length; i++) {
      const v = c.index[i];
      if (v < 0 || v >= n) throw new Error(`scene chunk ${c.material}: index ${v} out of ${n}`);
      index[io + i] = v + vo;
    }
    vo += n;
    io += c.index.length;
    if (Array.isArray(c.bounds) && c.bounds.length >= 6) {
      const b = c.bounds;
      bounds = bounds
        ? [Math.min(bounds[0], b[0]), Math.min(bounds[1], b[1]), Math.min(bounds[2], b[2]), Math.max(bounds[3], b[3]), Math.max(bounds[4], b[4]), Math.max(bounds[5], b[5])]
        : b.slice();
    }
  }
  return { material: first.material, lightmap: first.lightmap, group: '', bounds, position, uv, uv1, normal, color, index };
}

/** Ground rect [x0, y0, x1, y1] (board space) of every named group of chunks (the scene's switchable parts). */
export function sceneGroupRects(chunks) {
  const out = {};
  for (const c of chunks || []) {
    if (!c.group || !c.bounds) continue;
    const b = c.bounds, r = out[c.group];
    out[c.group] = r ? [Math.min(r[0], b[0]), Math.min(r[1], b[1]), Math.max(r[2], b[3]), Math.max(r[3], b[4])] : [b[0], b[1], b[3], b[4]];
  }
  return out;
}

async function fetchBuffer(url) {
  return fetchScene(url, 'arrayBuffer');
}

const sceneCache = new Map();

/** Does the local-art manifest list the official scene of `stageId`? (manifest only) */
export async function sceneListed(assets, stageId) {
  if (!stageId || !assets || typeof assets.local !== 'function' || typeof assets.localUrl !== 'function') return false;
  try { await assets.local(); } catch { return false; }
  return !!assets.localUrl(sceneGroup(stageId), 'scene') && !!assets.localUrl(sceneGroup(stageId), 'bin');
}

/**
 * Load a stage's official scene (scene.json + scene.bin + lightmap pages + the materials' albedo and emission
 * (`images.tex`, sRGB) and normal / metallic-gloss (`images.data`, linear) textures + the reflection atlas
 * `images.env`). A missing texture, lightmap page or atlas only drops that map; a missing or malformed scene
 * gives null (→ the procedural board). scene.json `version` stays the mesh layout (SCENE_VERSION).
 * @returns {Promise<object|null>}
 */
function loadScenePackSingle(assets, stageId) {
  if (typeof stageId !== 'string' || !stageId) return Promise.resolve(null);
  if (sceneCache.has(stageId)) return sceneCache.get(stageId);
  const pending = (async () => {
    if (!(await sceneListed(assets, stageId)) || typeof assets.image !== 'function') return null;
    const url = (g, n) => { const u = assets.localUrl(g, n); return typeof u === 'string' && u ? encodeURI(u) : null; };
    const group = sceneGroup(stageId);
    // The scene bundle goes through the extension-less route first (shared/scene.js: a download manager hijacks
    // `.bin` URLs), then the direct /assets/ URL a plain static host serves.
    const [doc, buf] = await Promise.all([
      fetchSceneViaRoute(sceneRouteUrl(stageId, 'meta'), url(group, 'scene'), 'json'),
      fetchSceneViaRoute(sceneRouteUrl(stageId, 'bin'), url(group, 'bin'), 'arrayBuffer'),
    ]);
    if (!isObj(doc) || doc.version !== SCENE_VERSION || !buf) return null;
    const chunks = parseSceneChunks(doc, buf);
    if (!chunks || !chunks.length) return null;
    const img = async (u) => {
      if (!u) return null;
      const i = await assets.image(u, { retry: true }).catch(() => null);
      return i && (i.width || i.naturalWidth) > 0 ? i : null;
    };
    const mats = isObj(doc.materials) ? doc.materials : {};
    const namesOf = (...keys) => [...new Set(Object.values(mats).flatMap((m) => keys.map((k) => (isObj(m) && typeof m[k] === 'string' ? m[k] : null))).filter(Boolean))];
    const names = namesOf('map', 'emissionMap'), dataNames = namesOf('normalMap', 'glossMap');
    const pages = Math.max(0, Math.min(16, doc.lightmaps | 0));
    const [texList, dataList, lm, env] = await Promise.all([
      Promise.all(names.map((n) => img(url(SCENE_TEX_GROUP, n)))),
      Promise.all(dataNames.map((n) => img(url(SCENE_TEX_GROUP, n)))),
      Promise.all(Array.from({ length: pages }, (_, i) => img(url(group, `lm${i}`)))),
      isObj(doc.env) ? img(url(group, 'env')) : null,
    ]);
    const tex = {}, data = {};
    names.forEach((n, i) => { if (texList[i]) tex[n] = texList[i]; });
    dataNames.forEach((n, i) => { if (dataList[i]) data[n] = dataList[i]; });
    return { key: `${url(group, 'scene')}#${doc.binBytes | 0}`, stage: stageId, doc, chunks, groups: sceneGroupRects(chunks), images: { tex, data, lm, env } };
  })().catch((err) => { console.warn('[board3d] scene load failed', err); return null; }).then((pack) => {
    if (!pack && sceneCache.get(stageId) === pending) sceneCache.delete(stageId);
    return pack;
  });
  sceneCache.set(stageId, pending);
  return pending;
}

/**
 * Compose a native ACT3 stage's official scene from its three baked sub-prefabs (sub_01 / sub_02 / sub_03) at the
 * stage-declared rigid placements. The 36×55 overview is seven instances of those three prefabs; the camera only
 * builds the instance(s) of the player's region (scene.js `instanceRects` / `sceneInstanceVisible`). Returns null
 * when a prefab is missing or does not carry the exporter's prefab-root origin (→ the procedural board).
 * @param {any} stage the stage record (its `regions` name each instance's crop and origin)
 * @param {(object|null)[]} packs the three single packs in SLOTS order
 */
export function composeAct3ScenePack(stage, packs) {
  const instances = act3SceneInstances(stage);
  if (!instances.length || packs.some((p) => !p)) return null;
  const byId = new Map(packs.map((p) => [p.stage, p]));
  const chunks = [], groups = {}, instanceRects = {}, materials = {}, materialLights = {}, lm = [], tex = {}, data = {};
  const pages = new Map();
  for (const pack of packs) {
    const slot = pack.stage.split('_').slice(-2).join('_');
    pages.set(pack.stage, lm.length); lm.push(...(pack.images?.lm || []));
    Object.assign(tex, pack.images?.tex || {}); Object.assign(data, pack.images?.data || {});
    for (const [name, info] of Object.entries(pack.doc.materials || {})) {
      materials[`${slot}:${name}`] = info;
      materialLights[`${slot}:${name}`] = pack.doc.light;
    }
  }
  for (const instance of instances) {
    const pack = byId.get(instance.stageId);
    if (!pack) return null;
    instanceRects[instance.key] = instance.rects;
    const placement = act3PrefabPlacement(instance, pack.doc);
    if (!placement) return null;
    for (const c of pack.chunks) {
      if (c.group === 'inactive') continue;
      const next = transformAct3SceneChunk(c, placement);
      next.lightmap = c.lightmap < 0 ? -1 : c.lightmap + pages.get(pack.stage);
      next.material = `${instance.subId}:${c.material}`;
      next.group = instance.key;
      chunks.push(next);
    }
  }
  Object.assign(groups, sceneGroupRects(chunks));
  const doc = { ...packs[0].doc, stage: stage.id, materials, materialLights, lightmaps: lm.length };
  return { key: packs.map((p) => p.key).join('|') + '#act3-root-placement-v3', stage: stage.id,
    doc, chunks, groups, instanceRects, instances, images: { tex, data, lm, env: packs[0].images?.env || null } };
}

/**
 * Load a stage's official scene. Native ACT3 stages (36×55 multi-region) are composed from their three sub-prefabs,
 * so the 19×21 scene a pre-native build shipped for the same id is never drawn; every other stage keeps its own
 * single scene. `stage` is required for ACT3 (see composeAct3ScenePack) and ignored elsewhere.
 * @returns {Promise<object|null>}
 */
export function loadScenePack(assets, stageId, stage = null) {
  const subs = act3SceneSubIds(stageId);
  if (!subs.length) return loadScenePackSingle(assets, stageId);
  if (!act3SceneInstances(stage).length) return Promise.resolve(null);
  if (sceneCache.has(stageId)) return sceneCache.get(stageId);
  const pending = Promise.all(subs.map((slot) => loadScenePackSingle(assets, `${stageId}_${slot}`)))
    .then((packs) => composeAct3ScenePack(stage, packs))
    .catch((err) => { console.warn('[board3d] ACT3 scene compose failed', err); return null; })
    .then((pack) => { if (!pack && sceneCache.get(stageId) === pending) sceneCache.delete(stageId); return pack; });
  sceneCache.set(stageId, pending);
  return pending;
}

/** Forget the cached pack and the three.js import attempt (tests / hot reload). */
export function resetBoardPack() { cached = null; threePromise = null; threeFailures = 0; sceneCache.clear(); }

// ---- fork: standing props split out of the merged terrain (scene.js `_buildScene`) --------------------------
// Kept across the upstream scene loader rewrite: each connected component that reads as a standing prop becomes its
// own mesh so it casts a crisp realtime shadow, while the terrain keeps its baked lightmap shadow.
/**
 * Prop / terrain split tuning (`splitSceneProps`). A connected component of a merged chunk is a candidate PROP when it
 * stands above the ground plane (`minHeight`, the component's z extent) and its footprint is compact (`maxFootprint`,
 * x × y tiles²). Ground/terrain pieces are flat tiles and broad low-relief patches (they stay merged — the draw-call
 * win); props are rocks / crates / cacti / grass tufts (they become their own mesh so each casts onto the terrain).
 * Tuned against the extracted scenes: the flat tile plates have dz ≤ 0.10 and the broad dune / background patches have a
 * footprint ≫ 120 tiles², while every rock / crate / cactus / tuft has dz ≥ 0.4 and a footprint ≤ ~20 tiles².
 * `minProps` — a bucket whose props are fewer triangles than this stays one mesh (a 2-triangle speck is not worth a
 * draw call of its own).
 */
export const PROP_SPLIT = Object.freeze({ minHeight: 0.30, maxFootprint: 120, minProps: 12 });

/**
 * Split a merged scene chunk into a `ground` part (its flat tiles and broad low-relief terrain, still merged) and a
 * `props` part (the compact, standing pieces — rocks, crates, cacti, tufts), by connected component of the triangle
 * graph, so a chunk whose ground and props share a material no longer fuses them into one mesh: each prop
 * `castShadow`s onto the ground and receives the sun on its own lit / shaded sides instead of the degenerate self-shadow
 * of one big island. Each part is a compact chunk: only the vertices its triangles use are copied out (in the scene.bin
 * attribute layout), so every shown vertex stays in exactly one mesh. A chunk with no props (or all props) is returned
 * unchanged as `ground`, so a scene without props keeps exactly one mesh per material/lightmap.
 * @param {object|null} merged a `mergeSceneChunks` result
 * @param {{ minHeight?: number, maxFootprint?: number }} [opts]
 * @returns {{ ground: object|null, props: object|null, propsCount: number }}
 */
export function splitSceneProps(merged, opts = PROP_SPLIT) {
  const index = merged?.index;
  if (!merged || !index || index.length === 0) return { ground: merged || null, props: null, propsCount: 0 };
  const nv = merged.position.length / 3;
  const parent = new Int32Array(nv);
  for (let i = 0; i < nv; i++) parent[i] = i;
  const find = (x) => { let r = x; while (parent[r] !== r) r = parent[r]; while (parent[x] !== r) { const n = parent[x]; parent[x] = r; x = n; } return r; };
  for (let i = 0; i < index.length; i += 3) { const a = find(index[i]), b = find(index[i + 1]); if (a !== b) parent[a] = b; const c = find(index[i + 1]), d = find(index[i + 2]); if (c !== d) parent[c] = d; }
  // component extents → is the island a standing prop?
  const seen = new Map();
  const p = merged.position;
  for (let v = 0; v < nv; v++) {
    const r = find(v);
    let e = seen.get(r);
    if (!e) { e = { x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity, z0: Infinity, z1: -Infinity }; seen.set(r, e); }
    const x = p[v * 3], y = p[v * 3 + 1], z = p[v * 3 + 2];
    if (x < e.x0) e.x0 = x; if (x > e.x1) e.x1 = x;
    if (y < e.y0) e.y0 = y; if (y > e.y1) e.y1 = y;
    if (z < e.z0) e.z0 = z; if (z > e.z1) e.z1 = z;
  }
  const minHeight = Number.isFinite(opts?.minHeight) ? opts.minHeight : PROP_SPLIT.minHeight;
  const maxFoot = Number.isFinite(opts?.maxFootprint) ? opts.maxFootprint : PROP_SPLIT.maxFootprint;
  const propRoot = new Map();
  for (const [r, e] of seen) propRoot.set(r, (e.z1 - e.z0) >= minHeight && (e.x1 - e.x0) * (e.y1 - e.y0) <= maxFoot);
  const isProp = (v) => propRoot.get(find(v));
  const minProps = Number.isFinite(opts?.minProps) ? opts.minProps : PROP_SPLIT.minProps;
  let hasProp = false, hasGround = false, propTris = 0;
  for (let i = 0; i < index.length; i += 3) { if (isProp(index[i])) { hasProp = true; propTris++; } else hasGround = true; }
  if (!hasProp || !hasGround || propTris < minProps) return { ground: merged, props: null, propsCount: 0 };
  const index32 = index instanceof Uint32Array || nv > 65535;
  // a compact part: copy only the vertices its triangles use, remap the indices (attributes stay the scene.bin layout)
  const part = (prop) => {
    const remap = new Map();
    const pos = [], uv = [], uv1 = [], nrm = [], col = [], idx = [];
    const P = merged.position, U = merged.uv, L = merged.uv1, N = merged.normal, C = merged.color;
    const push = (v) => {
      let j = remap.get(v);
      if (j === undefined) {
        j = remap.size; remap.set(v, j);
        pos.push(P[v * 3], P[v * 3 + 1], P[v * 3 + 2]);
        uv.push(U[v * 2], U[v * 2 + 1]);
        uv1.push(L[v * 2], L[v * 2 + 1]);
        nrm.push(N[v * 4], N[v * 4 + 1], N[v * 4 + 2], N[v * 4 + 3]);
        col.push(C[v * 4], C[v * 4 + 1], C[v * 4 + 2], C[v * 4 + 3]);
      }
      return j;
    };
    for (let i = 0; i < index.length; i += 3) {
      if (isProp(index[i]) !== prop) continue;
      idx.push(push(index[i]), push(index[i + 1]), push(index[i + 2]));
    }
    const arr = (a, Type) => Type.from(a);
    return {
      material: merged.material, lightmap: merged.lightmap, group: '', bounds: merged.bounds,
      position: arr(pos, Float32Array), uv: arr(uv, Float32Array), uv1: arr(uv1, Float32Array),
      normal: arr(nrm, Int8Array), color: arr(col, Uint8Array), index: arr(idx, index32 ? Uint32Array : Uint16Array),
    };
  };
  const ground = part(false), props = part(true);
  return { ground, props, propsCount: props.index.length / 3 };
}

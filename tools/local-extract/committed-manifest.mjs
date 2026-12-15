#!/usr/bin/env node
// tools/local-extract/committed-manifest.mjs — write the COMMITTED local-art manifest (data/local-assets.committed.json)
// from the art actually tracked under public/assets/local.
//
// tools/local-extract/extract.py writes data/local-assets.json, a per-machine manifest: it lists everything that
// machine's client was asked to extract and is git-ignored (its root path / extra groups are machine-specific). The
// public/assets/local/** art itself IS committed (see .gitignore), so a fresh clone has the pictures but no manifest —
// every consumer (the fx official-art tier, the 3D board, the local enemy/token spines, the UI icons) fell back to
// procedural / the web mirror.
//
// This script closes that gap: it walks public/assets/local and emits a manifest covering exactly the committed art,
// with the same `{ groups: { group: { name: { path, kind, w?, h? } } } }` shape the clients read (assets.js
// localAssetUrl). The server (server/http/static.js) serves it in place of an absent per-machine data/local-assets.json,
// so a clone gets the official tier with no extraction step. Re-run it after changing the committed art
// (`node tools/local-extract/committed-manifest.mjs`); the nightly/per-machine extraction only needs the ignored file.
//
// One batch under public/assets/local is deliberately NOT in this file (it IS committed, but it is served through
// another list):
//   * `fx/tex/**` — the official battle-effect FORMAT batch (DESIGN §33: prefabs / textures / meshes) is listed by
//     data/local-fx.json, which has its own vocabulary; `fx/<operator>` piles stay in this file (the local-art tier
//     resolves them by name), but the format batch must not (test/render/vfx-*.test.js read the other list).
//
// `scene/**` IS in this file. A scene group asks for `scene` (scene.json) and `bin` (scene.bin) by those names, not by
// their stems, so sceneKey() keeps them apart (the extractor writes those keys too); the lightmap pages keep their own
// stems. A clone therefore gets the 3D board's scenes without a per-machine extraction.
//
// Usage: node tools/local-extract/committed-manifest.mjs [--out data/local-assets.committed.json] [--local public/assets/local]

import { readdirSync, statSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

function arg(name, fallback) {
  const i = process.argv.indexOf(name);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

const localDir = path.resolve(ROOT, arg('--local', 'public/assets/local'));
const outFile = path.resolve(ROOT, arg('--out', 'data/local-assets.committed.json'));

/** PNG pixel size from the IHDR chunk (no dependency); null for anything else. */
function pngSize(buf) {
  if (buf.length < 24 || buf.readUInt32BE(0) !== 0x89504e47) return null;
  return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
}

/** Manifest `kind` of a file (mirrors tools/local-extract/extract.py's names where it has one). */
function kindOf(name) {
  const ext = path.extname(name).toLowerCase();
  if (ext === '.png') return 'Texture2D';
  if (ext === '.webp') return 'webp';
  if (ext === '.skel') return 'TextAsset';
  if (ext === '.atlas') return 'TextAsset';
  if (ext === '.obj') return 'Mesh';
  if (ext === '.json') return path.basename(name).replace(/\.json$/, '');
  return ext ? ext.slice(1) : 'file';
}

/** Every file under `dir`, recursively (relative posix paths, sorted). */
function walk(dir, base = '') {
  const out = [];
  for (const name of readdirSync(dir).sort()) {
    const p = path.join(dir, name);
    const rel = base ? `${base}/${name}` : name;
    if (statSync(p).isDirectory()) out.push(...walk(p, rel));
    else out.push(rel);
  }
  return out;
}

/**
 * Manifest key of a file, matching tools/local-extract/extract.py: a Sprite/Texture2D/Mesh/Derived/JSON entry is keyed
 * by its name without the final extension (the client looks the picture up by `TX_board` / `flow_1_2`, not `.png`),
 * while a Spine skeleton / atlas / page is keyed by its **full file name** (`localSpineEntry` asks for `x.skel`,
 * `x.atlas`, `<page>.png`). `.webp` copies replace their `.png` under the same key (the board textures ship webp).
 */
function keyOf(group, name) {
  // a Spine model (skeleton, atlas AND its page textures) is keyed by its full file name — localSpineEntry asks for
  // `x.skel` / `x.atlas` / `<page>.png` (extract.py write_spine); a skeleton / atlas elsewhere is too (ui/battle).
  const ext = path.extname(name).toLowerCase();
  if (group === 'spine' || group.startsWith('spine/') || ext === '.skel' || ext === '.atlas') return name;
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(0, dot) : name;
}

const files = walk(localDir);

/**
 * Groups this file must not carry (see the header): `fx/tex/**` is the vfx FORMAT batch (data/local-fx.json).
 * Everything else is covered, including the `fx/<operator>` piles and `scene/**`.
 * @param {string} group
 */
const skipped = (group) => group === 'fx/tex' || group.startsWith('fx/tex/');

/** `scene.json` / `scene.bin` are looked up as `scene` / `bin` (render/board3d/load.js sceneListed). */
const sceneKey = (name) => {
  const low = name.toLowerCase();
  if (low === 'scene.json') return 'scene';
  if (low === 'scene.bin') return 'bin';
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(0, dot) : name;
};

/** The extractor's kinds for the scene batch (readers use the path; the kinds keep the file's own vocabulary). */
const sceneKind = (name) => {
  const low = name.toLowerCase();
  if (low === 'scene.json') return 'Scene';
  if (low === 'scene.bin') return 'SceneData';
  if (/^lm\d+\.(png|webp)$/.test(low)) return 'Lightmap';
  return kindOf(name);
};

const groups = {};
let count = 0;
for (const rel of [...files].sort((a, b) => {
  // png before webp so a webp copy wins the key (extract.py lists the copy); everything else already sorts
  const w = (p) => (p.toLowerCase().endsWith('.webp') ? 1 : 0);
  return w(a) - w(b) || (a < b ? -1 : 1);
})) {
  // Theme packs are one manifest group per theme, keyed by the file's path inside it (`prefabs.json`,
  // `sprites/<name>.webp`, `spine/<name>.atlas`) exactly as tools/local-extract/autochess_themes.py lists them:
  // ui/prefab/view.js looks `sprites/<name>.webp` up under `themes/<id>` (not under a `sprites/` subgroup).
  const tm = /^themes\/([^/]+)\/(.+)$/.exec(rel);
  if (tm) {
    const tgroup = `themes/${tm[1]}`;
    const tname = tm[2];
    const entry = { path: `/assets/local/${rel}`, kind: tname.toLowerCase().endsWith('.json') ? 'TextAsset' : kindOf(tname) };
    if (tname.toLowerCase().endsWith('.png')) {
      try {
        const size = pngSize(readFileSync(path.join(localDir, rel)));
        if (size) { entry.w = size.w; entry.h = size.h; }
      } catch { /* a broken PNG only loses its size */ }
    }
    const g = groups[tgroup] || (groups[tgroup] = {});
    if (!g[tname]) count++;
    g[tname] = entry;
    continue;
  }
  const slash = rel.lastIndexOf('/');
  const group = slash < 0 ? '' : rel.slice(0, slash);
  const name = slash < 0 ? rel : rel.slice(slash + 1);
  if (!group) continue; // a file loose in local/ is not part of any client group
  if (skipped(group)) continue; // the vfx format batch (see the header)
  // A scene group keeps `scene.json` and `scene.bin` on the keys the board asks for (not one shared stem).
  if (group === 'scene' || group.startsWith('scene/')) {
    const key = sceneKey(name);
    if (!key) continue;
    const entry = { path: `/assets/local/${rel}`, kind: sceneKind(name) };
    if (name.toLowerCase().endsWith('.png')) {
      try {
        const size = pngSize(readFileSync(path.join(localDir, rel)));
        if (size) { entry.w = size.w; entry.h = size.h; }
      } catch { /* a broken PNG only loses its size */ }
    }
    const g = groups[group] || (groups[group] = {});
    if (!g[key]) count++;
    g[key] = entry;
    continue;
  }
  const entry = { path: `/assets/local/${rel}`, kind: kindOf(name) };
  if (name.toLowerCase().endsWith('.png')) {
    try {
      const size = pngSize(readFileSync(path.join(localDir, rel)));
      if (size) { entry.w = size.w; entry.h = size.h; }
    } catch { /* a broken PNG only loses its size */ }
  }
  // Theme prefab documents keep their full file name as the key: the prefab pack reader asks for `prefabs.json`
  // (ui/prefab/view.js prefabPackUrl) and the season film reader for the same key (ui/regulationFilm.js).
  if (name === 'prefabs.json') {
    const g = groups[group] || (groups[group] = {});
    if (!g[name]) count++;
    g[name] = { path: `/assets/local/${rel}`, kind: 'TextAsset' };
    continue;
  }
  // only the extract jobs' materials.json / prefab.json are manifest entries; a hand-added table (map/autochess/
  // tiles.json, read through its own URL by render/boardArt.js) is not a `localUrl` name and stays out.
  if (name.toLowerCase().endsWith('.json') && name !== 'materials.json' && name !== 'prefab.json') continue;
  const key = keyOf(group, name);
  const g = groups[group] || (groups[group] = {});
  if (!g[key]) count++;
  g[key] = entry;
}

const sorted = {};
for (const g of Object.keys(groups).sort()) sorted[g] = Object.fromEntries(Object.entries(groups[g]).sort(([a], [b]) => (a < b ? -1 : 1)));
const doc = { version: 1, source: 'committed', count, groups: sorted };
writeFileSync(outFile, JSON.stringify(doc), 'utf8');
console.log(`wrote ${path.relative(ROOT, outFile)}: ${count} files in ${Object.keys(sorted).length} groups`);

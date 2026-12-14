#!/usr/bin/env node
// tools/board3d-audit.mjs — audit the official 3D board assets we commit/extract locally.
//
//   node tools/board3d-audit.mjs [--root <repo>] [--json]
//   node tools/toolkit.mjs run board3d-audit -- --json
//
// Checks, against data/local-assets.committed.json / public/assets/local/fx/index.json / the extracted scene
// records under public/assets/local/scene/*/scene.json (the same inputs the 3D board loads):
//   - crate: the client's trap_1105_accrate (阻隔工事) + trap_1106_achplat (射击台) meshes, textures and
//     materials/prefab records are listed and their files exist under public/assets/local/mesh/trap_110/;
//   - scenes: every extracted scene's chunks reference a known material and valid lightmap page, its
//     scene.json / scene.bin / lightmap / texture files exist, and the official water records are split the way
//     render/board3d/load.js + scene.js draw them: surface water (StylizedWater / *_water) vs the DynamicWaterTile
//     deep-water cell overlay (MT_Dosshore_UI, texture fangkuai_06). Reports deep-water overlays, water bottoms
//     (shuidi) and the HIDDEN@n area parts;
//   - tile FX: every index.generic.tile entry (duelGrass → mapeff_079_dikuai_01, infection → map_promote_01)
//     resolves to a listed prefab, its prefab file, and every texture the prefab uses (including the half-size
//     tier copy).
// Exit code 0 when no issues, 1 when any listed/on-disk check fails (bad JSON / missing files). Read-only.
//
// The surface-water test mirrors public/js/render/board3d/load.js isSceneWater; this script stays importable in
// plain Node (load.js imports browser asset modules), so keep the two in sync when the rule changes.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CRATE_GROUP = 'mesh/trap_110';
const CRATE_MODELS = ['trap_1105_accrate', 'trap_1106_achplat'];
const REQUIRED_TILE_FX = ['duelGrass', 'infection'];

export function isSurfaceWater(info, name = '') {
  if (!info || typeof info !== 'object') return false;
  const shader = typeof info.shader === 'string' ? info.shader : '';
  if (shader.endsWith('/DynamicWaterTile')) return false;
  return shader.endsWith('/StylizedWater') || /_water\d*$/i.test(name);
}

const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const exists = (file) => { try { return fs.statSync(file).isFile(); } catch { return false; } };

/** `/assets/local/...` manifest path → file under `<root>/public/`. */
const assetFile = (root, url) => path.join(root, 'public', ...String(url || '').replace(/^\//, '').split('/'));

function auditCrate(root, manifest, issues) {
  const group = manifest.groups?.[CRATE_GROUP];
  const out = { group: CRATE_GROUP, present: !!group, models: {}, files: {}, missing: [] };
  if (!group) {
    issues.push(`missing asset group ${CRATE_GROUP}`);
    return out;
  }
  const names = [...CRATE_MODELS, ...CRATE_MODELS.map((m) => `TX_${m}`)];
  for (const name of names) {
    const rec = group[name];
    if (!rec || !rec.path) {
      out.missing.push(name);
      issues.push(`crate asset missing from ${CRATE_GROUP}: ${name}`);
      continue;
    }
    const file = assetFile(root, rec.path);
    const ok = exists(file);
    out.models[name] = { path: rec.path, kind: rec.kind || null, exists: ok };
    out.files[name] = rec.path;
    if (!ok) {
      out.missing.push(name);
      issues.push(`crate asset file not on disk: ${rec.path}`);
    }
  }
  for (const extra of ['materials', 'prefab']) {
    const rec = group[extra];
    if (!rec || !rec.path) {
      out.missing.push(extra);
      issues.push(`crate asset missing from ${CRATE_GROUP}: ${extra}`);
    } else if (!exists(assetFile(root, rec.path))) {
      out.missing.push(extra);
      issues.push(`crate asset file not on disk: ${rec.path}`);
    }
  }
  out.ok = out.missing.length === 0;
  return out;
}

function auditScene(root, manifest, dirName, issues) {
  const dir = path.join(root, 'public/assets/local/scene', dirName);
  const sceneFile = path.join(dir, 'scene.json');
  let doc;
  try { doc = readJson(sceneFile); } catch (e) {
    issues.push(`${dirName}: unreadable scene.json (${e.message})`);
    return null;
  }
  const stage = doc.stage || dirName;
  const group = manifest.groups?.[`scene/${stage}`] || manifest.groups?.[`scene/${dirName}`];
  const sceneTex = manifest.groups?.['scene/tex'] || {};
  if (!group) issues.push(`${stage}: no scene/${dirName} group in the committed manifest`);
  const info = { stage, dir: dirName, chunks: doc.chunks?.length || 0, materials: Object.keys(doc.materials || {}),
    groups: Array.isArray(doc.groups) ? doc.groups : [], water: [], surfaceWater: [], deepWaterOverlays: [],
    hasShuidi: false, files: { scene: true, bin: true, missingTextures: [] } };
  if (group) {
    for (const slot of ['scene', 'bin']) {
      const rec = group[slot];
      if (!rec || !exists(assetFile(root, rec.path))) {
        info.files[slot] = false;
        issues.push(`${stage}: missing scene file ${slot}`);
      }
    }
    for (let i = 0; i < (doc.lightmaps | 0); i++) {
      const rec = group[`lm${i}`];
      if (!rec || !exists(assetFile(root, rec.path))) issues.push(`${stage}: missing lightmap lm${i}`);
    }
  }
  const mats = doc.materials && typeof doc.materials === 'object' ? doc.materials : {};
  for (const [name, m] of Object.entries(mats)) {
    if (!m || typeof m !== 'object') continue;
    for (const slot of ['map', 'normalMap', 'glossMap', 'metalGlossMap', 'emissionMap']) {
      const tex = m[slot];
      if (!tex) continue;
      const rec = sceneTex[tex];
      if (!rec || !exists(assetFile(root, rec.path))) {
        info.files.missingTextures.push(tex);
        issues.push(`${stage}: missing scene texture ${tex} (${slot} of ${name})`);
      }
    }
  }
  const chunkByMat = new Map();
  for (const c of doc.chunks || []) {
    if (!mats[c.material]) issues.push(`${stage}: chunk references unknown material ${c.material}`);
    if (typeof c.lightmap === 'number' && c.lightmap >= 0 && c.lightmap >= (doc.lightmaps | 0)) {
      issues.push(`${stage}: chunk ${c.material} lightmap ${c.lightmap} out of range`);
    }
    const cur = chunkByMat.get(c.material) || { material: c.material, chunks: 0, tris: 0, quads: 0, bounds: null };
    cur.chunks += 1;
    cur.tris += Number(c.tris) || 0;
    cur.quads += Math.round((Number(c.tris) || 0) / 2);
    chunkByMat.set(c.material, cur);
  }
  for (const [name, m] of Object.entries(mats)) {
    if (!m || typeof m !== 'object') continue;
    if (/shuidi/i.test(name) || /shuidi/i.test(String(m.map || ''))) info.hasShuidi = true;
    if (m.kind !== 'water') continue;
    const stat = chunkByMat.get(name) || { material: name, chunks: 0, tris: 0, quads: 0 };
    const rec = { material: name, shader: m.shader || '', chunks: stat.chunks, tris: stat.tris, quads: stat.quads, map: m.map || null };
    info.water.push(rec);
    if (isSurfaceWater(m, name)) info.surfaceWater.push(rec);
    else info.deepWaterOverlays.push(rec);
  }
  for (const rec of info.deepWaterOverlays) {
    if (rec.tris % 2 !== 0) issues.push(`${stage}: DynamicWaterTile overlay ${rec.material} has odd triangle count ${rec.tris}`);
  }
  return info;
}

function auditTileFx(root, issues) {
  const fxRoot = path.join(root, 'public/assets/local/fx');
  const out = { index: 'public/assets/local/fx/index.json', keys: {}, entries: {}, missing: [] };
  let idx;
  try { idx = readJson(path.join(fxRoot, 'index.json')); } catch (e) {
    issues.push(`fx index unreadable: ${e.message}`);
    return out;
  }
  let texDoc = { textures: {} };
  try { texDoc = readJson(path.join(fxRoot, 'textures.json')); } catch (e) {
    issues.push(`fx textures unreadable: ${e.message}`);
  }
  const tile = idx.generic?.tile && typeof idx.generic.tile === 'object' ? idx.generic.tile : {};
  out.keys = { ...tile };
  for (const slot of REQUIRED_TILE_FX) {
    if (!tile[slot]) {
      out.missing.push(slot);
      issues.push(`fx generic.tile missing required entry ${slot}`);
    }
  }
  for (const [slot, key] of Object.entries(tile)) {
    const entry = { slot, key, prefab: null, prefabFile: null, textures: [], missing: [] };
    const meta = idx.prefabs?.[key];
    if (!meta) {
      entry.missing.push(`prefab:${key}`);
      issues.push(`fx generic.tile.${slot}=${key} is not in index.prefabs`);
    } else {
      entry.prefab = meta;
      const pf = path.join(fxRoot, meta.file || `prefabs/${key}.json`);
      entry.prefabFile = path.relative(root, pf).replace(/\\/g, '/');
      if (!exists(pf)) {
        entry.missing.push(`prefab:${key}`);
        issues.push(`fx prefab file missing: ${entry.prefabFile}`);
      } else {
        try {
          const prefab = readJson(pf);
          for (const texKey of prefab.textures || []) {
            const tmeta = texDoc.textures?.[texKey];
            const rec = { key: texKey, file: tmeta?.file || null, half: tmeta?.half || null, exists: false };
            if (!tmeta) {
              entry.missing.push(`texture:${texKey}`);
              issues.push(`fx texture metadata missing: ${texKey} (used by ${key})`);
            } else {
              const f1 = path.join(fxRoot, tmeta.file || '');
              const f2 = tmeta.half ? path.join(fxRoot, tmeta.half) : null;
              rec.exists = exists(f1) && (!f2 || exists(f2));
              if (!rec.exists) {
                entry.missing.push(`texture:${texKey}`);
                issues.push(`fx texture file missing: ${texKey} (used by ${key})`);
              }
            }
            entry.textures.push(rec);
          }
        } catch (e) {
          entry.missing.push(`prefab:${key}`);
          issues.push(`fx prefab unreadable: ${key} (${e.message})`);
        }
      }
    }
    out.entries[slot] = entry;
  }
  return out;
}

/** Audit crate / extracted scenes / official tile FX. Pure read-only; returns `{ ok, issues, crate, scenes, tileFx }`. */
export function auditBoard3d({ root = ROOT } = {}) {
  const rootDir = path.resolve(root);
  const issues = [];
  let manifest = { groups: {} };
  try { manifest = readJson(path.join(rootDir, 'data/local-assets.committed.json')); } catch (e) {
    issues.push(`committed manifest unreadable: ${e.message}`);
  }
  const crate = auditCrate(rootDir, manifest, issues);
  const scenes = {};
  const sceneRoot = path.join(rootDir, 'public/assets/local/scene');
  if (!fs.existsSync(sceneRoot)) {
    issues.push('no extracted scenes directory public/assets/local/scene');
  } else {
    const dirs = fs.readdirSync(sceneRoot, { withFileTypes: true })
      .filter((d) => d.isDirectory() && d.name !== 'tex' && exists(path.join(sceneRoot, d.name, 'scene.json')))
      .map((d) => d.name).sort();
    if (!dirs.length) issues.push('no extracted scene.json files under public/assets/local/scene');
    for (const dir of dirs) {
      const rec = auditScene(rootDir, manifest, dir, issues);
      if (rec) scenes[rec.stage] = rec;
    }
  }
  const tileFx = auditTileFx(rootDir, issues);
  const deepWater = Object.values(scenes).filter((s) => s.deepWaterOverlays.length)
    .map((s) => ({ stage: s.stage, overlays: s.deepWaterOverlays, hasShuidi: s.hasShuidi }));
  return { ok: issues.length === 0, issues, crate, scenes, deepWater, tileFx };
}

function printHuman(result) {
  console.log(`3D board audit: ${result.ok ? 'OK' : `${result.issues.length} issue(s)`}`);
  console.log(`  crate: ${result.crate.ok ? 'official trap_1105_accrate + trap_1106_achplat present' : `missing ${result.crate.missing.join(', ')}`}`);
  const sceneList = Object.values(result.scenes);
  console.log(`  scenes: ${sceneList.length}`);
  for (const s of sceneList) {
    const overlays = s.deepWaterOverlays.map((o) => `${o.material}(${o.quads} tiles)`).join(', ');
    const surf = s.surfaceWater.map((o) => o.material).join(', ');
    console.log(`    ${s.stage}: ${s.chunks} chunks, ${s.materials.length} materials, groups [${s.groups.join(', ')}]` +
      `${s.hasShuidi ? ' +shuidi' : ''}${surf ? ` water: ${surf}` : ''}${overlays ? ` deep-overlay: ${overlays}` : ''}`);
  }
  console.log(`  tile FX: ${Object.entries(result.tileFx.entries).map(([slot, e]) => `${slot}=${e.key}:${e.missing.length ? 'broken' : 'ok'}`).join(', ') || 'none'}`);
  if (result.issues.length) {
    console.log('issues:');
    for (const issue of result.issues) console.log(`  - ${issue}`);
  }
}

function main() {
  const argv = process.argv.slice(2);
  let root = ROOT, asJson = false;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--json') asJson = true;
    else if (argv[i] === '--root') root = path.resolve(argv[++i] || ROOT);
    else if (argv[i] === '--help' || argv[i] === '-h') {
      console.log('Usage: node tools/board3d-audit.mjs [--root <repo>] [--json]');
      return 0;
    } else {
      console.error(`unknown argument: ${argv[i]}`);
      return 2;
    }
  }
  const result = auditBoard3d({ root });
  if (asJson) console.log(JSON.stringify(result, null, 2));
  else printHuman(result);
  return result.ok ? 0 : 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = main();

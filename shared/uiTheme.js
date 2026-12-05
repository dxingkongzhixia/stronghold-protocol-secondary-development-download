// shared/uiTheme.js — the official UI theme packs (P3): one entry per official version that ships a theme bundle. Pure
// data, read by the server tools and the browser. Only the version build's `config.version.id` selects a theme, so the
// default 盟约 UI never changes.
//
// No version ships a theme today. 规程·序列Ⅰ briefly had one (the red/black accent of
// ui_zone_home_theme_act3autochess); the owner asked for the 盟约 look instead (2026-11-17), so the registry is empty
// and every room — regulation included — keeps the default mint/green tokens. The mechanism stays for a future
// version: public/js/uiTheme.js applies `<html data-ui-theme="<id>">`, public/css/ui-theme.css styles it, and
// tools/theme-template.mjs --check validates each registered theme's art and CSS block.

import { splitHashedPath } from './assetPaths.js';


export const UI_THEMES = Object.freeze({});

/**
 * The theme of a version id (`config.version.id` / `m.public.version`), or null for the default 盟约 data.
 * @param {unknown} version
 */
export function uiThemeForVersion(version) {
  if (typeof version !== 'string' || !version) return null;
  for (const theme of Object.values(UI_THEMES)) if (theme.version === version) return theme;
  return null;
}


// ---- helpers the mainline's prefab-pack renderer reads (ui/prefab/view.js) ------------------------------------------
// Our fork has no theme-pack registry: a pack is always the local-client season entry, looked up in
// data/local-assets.json's group, and nothing is imported from a user file.

/** A pack file's URL: only a path inside the group's own folder is followed. */
export function officialAssetUrl(group, entry) {
  if (typeof group !== 'string' || !group || group.includes('..') || /[\\?#\s]/.test(group)) return '';
  const path = entry && typeof entry === 'object' ? entry.path : entry;
  if (typeof path !== 'string') return '';
  if (path.includes('..') || path.includes('\\') || /[?#\s\u0000]/.test(path)) return '';
  // The server serves the manifest with content-hash segments ('/assets/~<hash>/local/…'): check the plain path, return
  // the served one.
  const plain = splitHashedPath(path).path;
  if (!plain.startsWith('/assets/local/')) return '';
  const prefix = `/assets/local/${group}/`;
  return plain.startsWith(prefix) ? path : '';
}

/** An imported theme-pack document (a user file): none in this fork. */
export function importedPrefabDoc() { return null; }

/**
 * The official prefab packs extracted from the local client. They are not selectable themes (`UI_THEMES` stays empty):
 * the shared in-match top bar draws its group_hud / countdown / ready pieces from `ac_n_initial`, and the other group is
 * kept for reference. `usePrefabPack` needs the group only.
 */
export const OFFICIAL_THEMES = Object.freeze([
  Object.freeze({ id: 'ac_n_initial', group: 'themes/ac_n_initial' }),
  Object.freeze({ id: 'ac_n_iron', group: 'themes/ac_n_iron' }),
]);

/** A registered official theme's record, or null. */
export function officialThemeById(id) {
  return OFFICIAL_THEMES.find((row) => row.id === id) || null;
}

/** A theme character's Spine key: no theme characters here. */
export function themeCharacterKey() { return null; }

/** The clip names of a theme character (ui/themeCharacter.js): unused here. */
export function characterAnimName() { return null; }
export function characterIdleName() { return null; }

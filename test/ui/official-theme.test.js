// test/ui/official-theme.test.js — the official prefab packs the shared top bar draws from (shared/uiTheme.js):
// the ac_n_initial / ac_n_iron groups and the asset-path guard, including the server's content-hash segments.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { OFFICIAL_THEMES, officialAssetUrl, officialThemeById } from '../../shared/uiTheme.js';

test('the official packs: ac_n_initial and ac_n_iron are known groups', () => {
  assert.deepEqual(OFFICIAL_THEMES.map((t) => t.id), ['ac_n_initial', 'ac_n_iron']);
  assert.equal(officialThemeById('ac_n_initial')?.group, 'themes/ac_n_initial');
  assert.equal(officialThemeById('ac_n_iron')?.group, 'themes/ac_n_iron');
  assert.equal(officialThemeById('nope'), null);
});

test('the in-match TopBar loads the local-art manifest itself, so both versions draw the official bar', () => {
  const src = readFileSync(new URL('../../public/js/ui/hud.js', import.meta.url), 'utf8');
  assert.match(src, /useData\('local'\)/, 'a fresh match loads data/local-assets.json');
  assert.match(src, /usePrefabPack\(data\.get\('local'\)\?\.groups, 'ac_n_initial'/, 'and then finds the group_hud pack');
});

test('officialAssetUrl: a file of its own group, plain or with the server hash segment', () => {
  const plain = { path: '/assets/local/themes/ac_n_initial/prefabs.json' };
  assert.equal(officialAssetUrl('themes/ac_n_initial', plain), plain.path);
  const hashed = { path: '/assets/~0123456789abcdef/local/themes/ac_n_initial/prefabs.json' };
  assert.equal(officialAssetUrl('themes/ac_n_initial', hashed), hashed.path);
});

test('officialAssetUrl: refuses another group, traversal and query values', () => {
  assert.equal(officialAssetUrl('themes/ac_n_initial', { path: '/assets/local/themes/ac_n_iron/x.webp' }), '');
  assert.equal(officialAssetUrl('themes/ac_n_initial', { path: '/assets/local/themes/ac_n_initial/../ac_n_iron/x' }), '');
  assert.equal(officialAssetUrl('themes/ac_n_initial', { path: '/assets/local/themes/ac_n_initial/x.webp?x' }), '');
  assert.equal(officialAssetUrl('themes/../x', { path: '/assets/local/x/y' }), '');
  assert.equal(officialAssetUrl('themes/ac_n_initial', null), '');
});

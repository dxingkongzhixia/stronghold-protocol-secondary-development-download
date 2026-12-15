// test/ui/official-theme.test.js — the official prefab packs the shared top bar draws from (shared/uiTheme.js):
// the ac_n_initial / ac_n_iron groups and the asset-path guard, including the server's content-hash segments.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { OFFICIAL_THEMES, officialAssetUrl, officialThemeById } from '../../shared/uiTheme.js';
import { makePack, packFileUrl } from '../../public/js/ui/prefab/view.js';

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

test('the committed local-art manifest lists every prefabs.json under its full key (top bar, season film)', () => {
  const manifest = JSON.parse(readFileSync(new URL('../../data/local-assets.committed.json', import.meta.url), 'utf8'));
  for (const group of ['themes/ac_n_initial', 'themes/ac_n_iron', 'ui/season/act3autochess/entry']) {
    const entry = manifest.groups?.[group]?.['prefabs.json'];
    assert.equal(entry?.path, `/assets/local/${group}/prefabs.json`, `${group}: full prefabs.json key`);
    assert.equal(entry?.kind, 'TextAsset');
    assert.equal(officialAssetUrl(group, entry), entry.path);
  }
});

test('the committed manifest keeps theme pack files in one group keyed by their path inside it', () => {
  const manifest = JSON.parse(readFileSync(new URL('../../data/local-assets.committed.json', import.meta.url), 'utf8'));
  assert.equal(Object.keys(manifest.groups['themes/ac_n_initial']).length, 225);
  assert.equal(Object.keys(manifest.groups['themes/ac_n_iron']).length, 185);
  for (const group of ['themes/ac_n_initial', 'themes/ac_n_iron']) {
    assert.equal(manifest.groups?.[group]?.['layout.json']?.path, `/assets/local/${group}/layout.json`);
    assert.equal(manifest.groups?.[group]?.['theme.json']?.path, `/assets/local/${group}/theme.json`);
    assert.equal(manifest.groups?.[`${group}/sprites`], undefined, 'no split sprites subgroup');
  }
  const sprite = manifest.groups?.['themes/ac_n_initial']?.['sprites/bg_circle_left.webp'];
  assert.equal(sprite?.path, '/assets/local/themes/ac_n_initial/sprites/bg_circle_left.webp');
  assert.equal(manifest.groups?.['themes/ac_n_initial']?.['spine/trap_1096_acshopup.atlas']?.path,
    '/assets/local/themes/ac_n_initial/spine/trap_1096_acshopup.atlas');
});

test('packFileUrl accepts a CDN-mirrored local sprite of its own group (top bar icons stay on mirror hosts)', () => {
  const mirrored = { path: 'https://relay.example/assets/local/themes/ac_n_initial/sprites/bg_circle_left.webp?h=abc' };
  assert.equal(packFileUrl('themes/ac_n_initial', mirrored), mirrored.path);
  const pack = makePack({ 'themes/ac_n_initial': { 'sprites/bg_circle_left.webp': mirrored } }, 'themes/ac_n_initial', { fonts: [], textures: {} });
  assert.equal(pack.sprite('bg_circle_left', 'sprites/bg_circle_left.webp'), mirrored.path);
  assert.equal(packFileUrl('themes/ac_n_initial', { path: 'https://relay.example/assets/local/themes/ac_n_iron/x.webp?h=1' }), '');
  assert.equal(packFileUrl('themes/ac_n_initial', { path: 'https://relay.example/assets/local/themes/ac_n_initial/../ac_n_iron/x.webp' }), '');
});

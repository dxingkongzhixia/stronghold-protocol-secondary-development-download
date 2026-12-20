// test/ui/protocol-boot.test.js — the battle-entry loading screen: official background art, cards,
// title, and the temporary omission of the Spine chibi / minion / boss models.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (rel) => readFileSync(path.join(ROOT, rel), 'utf8');

test('protocol boot: official name-card / enemy layers and image preload stay wired', () => {
  const js = read('public/js/ui/protocolBoot.js');
  assert.match(js, /class="pboot__players"/);
  assert.match(js, /class="pboot__enemies"/);
  assert.match(js, /export function preloadBootArt\(\)/);
  assert.match(js, /export function onBootArtReady\(fn\)/);
  assert.match(js, /data\.get\('local'\)/);
  assert.doesNotMatch(js, /^import .* from '\.\.\/assets\.js';/m);
  const css = read('public/css/screens/protocol-boot.css');
  assert.match(css, /\.pboot \.pboot__players/);
  assert.match(css, /\.pboot \.pboot__enemies/);
  assert.match(css, /\.pboot__schematic/);
});

test('turn banner: official your-turn prefab draws its dissolve rings and additive glows', () => {
  const banner = read('public/js/ui/turnBanner.js');
  assert.match(banner, /export const TURN_BANNER_PREFAB = 'banner\/effect_choose_self_select';/);
  assert.match(banner, /panel_your_turn_show', fps: 60/);
  assert.match(banner, /uifx_ring\.webp/);
  assert.match(banner, /uifx_basicglow\.webp/);
  assert.match(banner, /export async function preloadTurnBanner\(/);
  const view = read('public/js/ui/prefab/view.js');
  assert.match(view, /function artStyle\(img, over, art\)/);
  assert.match(view, /mixBlendMode = 'screen'/);
  const player = read('public/js/ui/prefab/player.js');
  assert.match(player, /export function sampleClip\(clip, wrapper, fps = FPS\)/);
  assert.match(player, /sampleClip\(job\.clip, job\.on, Number\(job\.fps\) > 0 \? Number\(job\.fps\) : FPS\)/);
  for (const f of ['uifx_ring.webp', 'uifx_basicglow.webp']) {
    assert.ok(existsSync(path.join(ROOT, 'public/assets/local/themes/ac_n_initial/sprites', f)), `${f} present`);
  }
});

test('protocol boot: Spine chibi / minion / boss models are temporarily left out', () => {
  const js = read('public/js/ui/protocolBoot.js');
  assert.doesNotMatch(js, /ensurePixi|loadSpineData|spineEntry|warmBootSpines|selectBootChibis|bootMinions|bootBossEntry/);
  assert.doesNotMatch(js, /CHIBI_SLOTS|MINION_SLOTS|ENEMY_BOSS_SLOT|bootVisualBounds/);
  assert.doesNotMatch(js, /pboot__fx|useEffect|PIXI/);
  const main = read('public/js/main.js');
  const game = read('public/js/screens/game.js');
  assert.doesNotMatch(main, /warmBootSpines/);
  assert.doesNotMatch(game, /warmBootSpines/);
});

test('battle entry middle scene uses the official rhodes schematic without CSS masks', () => {
  const js = read('public/js/ui/protocolBoot.js');
  const css = read('public/css/screens/protocol-boot.css');
  assert.match(js, /rhodes_hd\.png/);
  assert.match(js, /rhodes_outline_hd\.png/);
  assert.doesNotMatch(js, /\$\{BATTLE\}rhodes\.png|\$\{BATTLE\}rhodes_outline\.png/);
  assert.match(js, /class="pboot__shipimg pboot__schematic"/);
  assert.match(js, /class="pboot__shipline"/);
  assert.match(js, /pboot__ring--2/);
  assert.match(js, /pboot__deco--1/);
  assert.match(js, /pboot__burst--1/);
  assert.match(js, /title_deco\.png/);
  assert.doesNotMatch(js, /training_rhodes_island\.png/);
  assert.doesNotMatch(js, /bg_desc_left|bg_line_|bg_plus|bg_frame|highlight_point_back_grid/);
  assert.doesNotMatch(js, /mask=\$\{?true/);
  assert.match(css, /official battle-ready middle scene \(autochess_battle_ready_state prefab\)/);
  assert.match(css, /\.pboot \.pboot__shipimg, \.pboot \.pboot__schematic/);
  assert.match(css, /\.pboot \.pboot__ship \{[^}]*transform: rotate\(58\.3deg\)/);
  assert.match(css, /\.pboot \.pboot__terrain \{[^}]*mask: none/);
  assert.doesNotMatch(css, /hue-rotate\(26deg\)/);
  assert.doesNotMatch(css, /\.pboot \.pboot__shipimg, \.pboot \.pboot__schematic \{[^}]*drop-shadow/);
  assert.match(css, /\.pboot \.pboot__shipimg, \.pboot \.pboot__schematic \{[^}]*filter: brightness\(1\.08\)/);
  const block = js.match(/BOOT_ART = Object\.freeze\(\[([\s\S]*?)\]\);/);
  assert.ok(block, 'BOOT_ART list');
  const files = [...block[1].matchAll(/\$\{(BATTLE|OUTER)\}([^`]+\.png)/g)];
  assert.equal(files.length, 16);
  for (const [, base, name] of files) {
    const dir = base === 'BATTLE' ? 'public/assets/ui/battleReady' : 'public/assets/local/ui/outer';
    assert.ok(existsSync(path.join(ROOT, dir, name)), `${dir}/${name} exists`);
  }
  for (const name of ['bg_mountain1.png', 'bg_mountain2.png', 'bg_terrain.png', 'bg_ring.png', 'rhodes_hd.png', 'rhodes_white.png', 'rhodes_outline_hd.png']) {
    assert.ok(existsSync(path.join(ROOT, 'public/assets/ui/battleReady', name)), `${name} present`);
  }
});

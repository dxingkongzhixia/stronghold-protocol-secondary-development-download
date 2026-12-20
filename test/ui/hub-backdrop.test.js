// Hub backdrop themes (ui/hub/appearance.js + storyImages.js): the owner's 2026-10-25 set — 夜巡 / 剧情背景 /
// 自定义背景, with one story tile that cycles the CG set instead of listing every image.

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { HUB_THEMES, sanitizeBackdrop, backdropScene, backdropTheme } from '../../public/js/ui/hub/appearance.js';
import { STORY_IMAGES } from '../../public/js/ui/hub/storyImages.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

describe('Hub backdrop themes', () => {
  test('the picker offers 夜巡 and 剧情背景 (custom is appended by the dialog)', () => {
    assert.deepEqual(HUB_THEMES.map((x) => x.id), ['night', 'story']);
    assert.deepEqual(HUB_THEMES.map((x) => x.name), ['夜巡', '剧情背景']);
  });

  test('old procedural themes fall back to 夜巡; story, its chosen file and custom survive', () => {
    for (const old of ['frost', 'ember', 'calm']) assert.equal(sanitizeBackdrop({ theme: old }).theme, 'night', old);
    assert.equal(sanitizeBackdrop({ theme: 'story' }).theme, 'story');
    assert.equal(sanitizeBackdrop({ theme: 'custom' }).theme, 'custom');
    assert.equal(sanitizeBackdrop({ theme: 'nope' }).theme, 'night');
    const file = STORY_IMAGES[0].file;
    assert.equal(sanitizeBackdrop({ theme: 'story', story: file }).story, file);
    assert.equal(sanitizeBackdrop({ theme: 'night', story: file }).story, file, 'switching themes keeps the chosen CG');
    assert.equal(sanitizeBackdrop({ theme: 'story', story: '/assets/ui/hub/story/nope.webp' }).story, null);
    assert.equal(sanitizeBackdrop({ theme: 'story', story: 42 }).story, null);
  });

  test('a story theme renders the photo layer only with an image, else the night scene', () => {
    assert.equal(backdropScene({ pref: { theme: 'story' }, storyUrl: '/assets/ui/hub/story/story-01.webp' }), 'story');
    assert.equal(backdropScene({ pref: { theme: 'story' }, storyUrl: null }), 'night');
    assert.equal(backdropTheme({ pref: { theme: 'story' }, storyUrl: '/x.webp' }), 'story');
    assert.equal(backdropScene({ pref: { theme: 'custom' }, imageUrl: '/blob:x', ready: true }), 'photo');
    assert.equal(backdropScene({ pref: { theme: 'custom' }, imageUrl: null, ready: true }), 'night');
  });

  test('the story set is one indexed tile source: unique local files, all on disk', () => {
    assert.ok(STORY_IMAGES.length > 1);
    const files = STORY_IMAGES.map((x) => x.file);
    assert.equal(new Set(files).size, files.length);
    for (const x of STORY_IMAGES) {
      assert.match(x.file, /^\/assets\/ui\/hub\/story\/story-\d{2}\.webp$/);
      assert.ok(x.name.trim(), `${x.file}: the source image name is shown in the chooser`);
      assert.ok(existsSync(path.join(ROOT, 'public', x.file)), x.file);
    }
  });

  test('protocol difficulty selection copies the upstream hub: sliding card, hand-drawn ring, tick and 已选定', () => {
    const css = readFileSync(path.join(ROOT, 'public/css/screens/hub.css'), 'utf8');
    const js = readFileSync(path.join(ROOT, 'public/js/screens/hub/lobby.js'), 'utf8');
    assert.match(css, /\.pcard\.is-on \{ transform: translateX\(calc\(-0\.44 \* var\(--ui-unit, 1rem\)\)\); border-color: #8f9496; \}/);
    assert.match(css, /\.pcard__stamp \{ position: absolute; right: calc\(0\.2 \* var\(--ui-unit, 1rem\)\); top: 50%; display: none; width: max\(calc\(1\.3 \* var\(--ui-unit, 1rem\)\), calc\(0\.7 \* var\(--ui-unit, 1rem\)\)\); height: max\(calc\(1\.1 \* var\(--ui-unit, 1rem\)\), calc\(0\.6 \* var\(--ui-unit, 1rem\)\)\); transform: translateY\(-50%\) rotate\(-6deg\);/);
    assert.match(css, /\.pcard__ring \{ position: absolute; inset: calc\(-0\.1 \* var\(--ui-unit, 1rem\)\) calc\(-0\.14 \* var\(--ui-unit, 1rem\)\);/);
    assert.match(css, /\.pcard__ring path \{ fill: none; stroke: #fff; stroke-width: 3; stroke-linecap: round; opacity: \.9; \}/);
    assert.match(css, /\.pcard__tick \{[^}]*background: #f5f5f5;/);
    assert.match(css, /\.pcard__ok \{[^}]*white-space: nowrap; \}/);
    assert.match(js, /function StampRing\(\)/);
    assert.match(js, /class="pcard__ring" viewBox="0 0 120 100"/);
    assert.match(js, /<path pathLength="1" d="M18 62C6 34 34 8 70 10c34 2 48 30 38 54-10 24-46 32-72 22C20 80 10 66 16 50" \/>/);
    assert.match(js, /<span class="pcard__stamp" aria-hidden="true"><\$\{StampRing\} \/><span class="pcard__tick"><\$\{Icon\} name="check" \/><\/span><span class="pcard__ok">\$\{t\('已选定'\)\}<\/span><\/span>/);
  });
});

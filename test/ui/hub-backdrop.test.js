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

  test('protocol difficulty selection copies the client: accent frame + tinted check panel on the right', () => {
    const css = readFileSync(path.join(ROOT, 'public/css/screens/hub.css'), 'utf8');
    assert.match(css, /\.pcard\.is-on \{ border-color: var\(--d-color\);[^}]*box-shadow: 0 0 0 1px color-mix\(in srgb, var\(--d-color\) 55%, transparent\)/);
    assert.doesNotMatch(css, /\.pcard\.is-on \{ transform: translateX/);
    assert.match(css, /\.pcard__stamp \{ position: absolute; right: calc\(0\.09 \* var\(--ui-unit, 1rem\)\); top: calc\(0\.09 \* var\(--ui-unit, 1rem\)\); bottom: calc\(0\.09 \* var\(--ui-unit, 1rem\)\); display: none; width: max\(calc\(1\.36 \* var\(--ui-unit, 1rem\)\)/);
    assert.match(css, /\.pcard__stamp \{[^}]*border: 2px solid color-mix\(in srgb, var\(--d-color\) 64%, #fff\)/);
    assert.match(css, /\.pcard__tick \{[^}]*background: #f3f4f3;[^}]*transform: rotate\(-8deg\)/);
  });
});

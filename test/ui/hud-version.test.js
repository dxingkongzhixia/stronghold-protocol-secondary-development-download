// test/ui/hud-version.test.js — the HUD mark (public/js/ui/hud.js versionMarkModel): the season label only, for both
// the default 盟约 and the version builds. The room's difficulty is a separate `DifficultyTag` (the old look), never
// merged into the version pill.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { versionMarkModel } from '../../public/js/ui/hud.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const load = (p) => JSON.parse(fs.readFileSync(path.join(ROOT, p), 'utf8'));

test('规程 shows only 规程·序列Ⅰ (no mode name inside the version pill)', () => {
  const config = load('data/versions/act3autochess-v3_1/config.json');
  assert.deepEqual(versionMarkModel(config, { modeId: 'mode_single_7' }), { label: '规程·序列Ⅰ' });
  assert.deepEqual(versionMarkModel(config, { modeId: 'mode_multi_hard' }), { label: '规程·序列Ⅰ' });
});

test('the default 盟约 HUD carries the same version label', () => {
  assert.deepEqual(versionMarkModel(load('data/config.json'), { modeId: 'mode_multi_hard' }), { label: '第二期下半' });
  assert.equal(versionMarkModel(null, { modeId: 'mode_multi_hard' }), null);
  assert.equal(versionMarkModel({ version: { id: 'x', family: 'covenant' } }, { modeId: 'mode_multi_hard' }), null);
});

test('the top bar draws the difficulty tag on its own (the old style), outside the version mark', () => {
  const src = fs.readFileSync(path.join(ROOT, 'public/js/ui/hud.js'), 'utf8');
  assert.match(src, /pub\?\.difficulty \? html`<\$\{DifficultyTag\}/, 'the difficulty tag is not gated on the version mark');
  assert.doesNotMatch(src, /versionMark\.level/, 'the mode name is no longer appended to the version pill');
});

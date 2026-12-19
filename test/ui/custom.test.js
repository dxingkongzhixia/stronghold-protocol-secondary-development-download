// test/ui/custom.test.js — 选择自编: the selection helper (≤2 per tier), the CUSTOM_CHECK phase routing and the official
// step count (at most 3 numbered pre-game steps; the BATTLE_CHECK loading screen is not numbered).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { toggleCustomPick, CUSTOM_MAX_PER_TIER } from '../../public/js/screens/custom.js';
import { phaseMode, preGameSteps } from '../../public/js/ui/gameLogic/phases.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const load = (p) => JSON.parse(fs.readFileSync(path.join(ROOT, p), 'utf8'));
const slots = [
  { slotId: 't5a', tier: 5 }, { slotId: 't5b', tier: 5 }, { slotId: 't5c', tier: 5 },
  { slotId: 't6a', tier: 6 }, { slotId: 't6b', tier: 6 },
];

test('toggle: add, remove, and the per-tier limit', () => {
  assert.equal(CUSTOM_MAX_PER_TIER, 2);
  assert.deepEqual(toggleCustomPick(slots, [], 't5a'), ['t5a']);
  assert.deepEqual(toggleCustomPick(slots, ['t5a'], 't5a'), [], 'a click on a taken slot removes it');
  assert.deepEqual(toggleCustomPick(slots, ['t5a', 't5b'], 't5c'), null, 'a third tier-5 slot is refused');
  assert.deepEqual(toggleCustomPick(slots, ['t5a', 't6a'], 't6b'), ['t5a', 't6a', 't6b'], 'the other tier is free');
  assert.equal(toggleCustomPick(slots, [], 'nope'), null);
});

test('CUSTOM_CHECK routes to the custom screen and counts the official steps', () => {
  assert.equal(phaseMode('CUSTOM_CHECK'), 'custom');
  assert.equal(preGameSteps(load('data/versions/act3autochess-v3_1/config.json')), 3);
  assert.equal(preGameSteps(load('data/config.json')), 3);
  assert.equal(preGameSteps({ timers: { enterSteps: [{ step: 'INFO_CHECK' }, { step: 'BAND_CHECK' }] } }), 2, 'two-step configs stay two');
  assert.equal(preGameSteps(null), 2);
});

test('official custom lineup screen: markup, emblems, chat, CTA, mock and server hooks', () => {
  const src = fs.readFileSync(path.join(ROOT, 'public/js/screens/custom.js'), 'utf8');
  assert.match(src, /custom--official/);
  assert.match(src, /usable\.length \? 'c' : 'g'/);
  assert.match(src, /diy_choose_level_icon_\$\{tier\}_\$\{emblem\}\.png/);
  assert.match(src, /custom__chat/);
  assert.match(src, /const roomCount = Math\.max\(1, Math\.min\(4,/);
  assert.match(src, /Array\.from\(\{ length: roomCount \}/);
  const css = fs.readFileSync(path.join(ROOT, 'public/css/screens/game-panels.css'), 'latin1');
  assert.match(css, /\.custom--official\.draft--official \.draft-order > \.custom__chat/);
  assert.match(css, /btn_confirm\.png/);
  assert.match(css, /\.diycard__ban/);
  assert.match(css, /\.custom--official\.screen \{/);
  const mock = fs.readFileSync(path.join(ROOT, 'public/dev/game-mock.js'), 'utf8');
  assert.match(mock, /case PHASE\.CUSTOM_CHECK:/);
  assert.match(mock, /case 'g\.custom':/);
  assert.match(mock, /case 'g\.customReady':/);
  assert.match(mock, /pub\.difficulty = 'ABYSS'/);
  const views = fs.readFileSync(path.join(ROOT, 'server/match/match/views.js'), 'utf8');
  assert.match(views, /customReady: !!ps\.customReady/);
  for (const loc of ['en', 'ja', 'ko', 'zh-TW']) {
    const pack = load(`public/i18n/${loc}.json`);
    for (const key of ['确定自选编队', '尚不存在{tier}阶自选编队', '阵容不完整的盟约难以在模拟中激活']) {
      assert.ok(pack[key], `${loc} has ${key}`);
    }
  }
});

// test/ui/band-viewer.test.js — the right-hand official strategy widget + detail dialog (ui/bandViewer.js).
// Compared with the local client prefabs: autochess_skill_panel (top-right slot anchored 234 units down; bg_skill_bottom
// + ic_skill_detail + 查看, bg_skill_band disc, dc_skill_band_active/passive/locked ring) and
// autochess_hud_skill_detail_dialog (right-edge 375-unit panel, bg_skill_detail sliced, band name + description,
// dc_skill_detail_scrollbar).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { bandViewState } from '../../public/js/ui/bandViewer.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (p) => readFileSync(path.join(ROOT, p), 'utf8');

test('bandViewState: passive without an active skill, active when usable, locked otherwise', () => {
  assert.equal(bandViewState(null, 99), 'passive');
  assert.equal(bandViewState({ available: true, cost: 2, usesLeft: 1 }, 5), 'active');
  assert.equal(bandViewState({ available: true, cost: 2, usesLeft: 1 }, 1), 'locked', 'not enough funds');
  assert.equal(bandViewState({ available: false, cost: 0, usesLeft: 1 }, 5), 'locked', 'unavailable');
  assert.equal(bandViewState({ available: true, cost: 0, usesLeft: 0, cooldown: 0 }, 5), 'locked', 'no uses left');
  assert.equal(bandViewState({ available: true, cost: 0, usesLeft: 0, cooldown: 2 }, 5), 'active', 'cooldown is still an active ring');
});

test('right-hand strategy widget uses the official client sprites and layout hooks', () => {
  const src = read('public/js/ui/bandViewer.js');
  for (const sprite of ['bg_skill_bottom', 'ic_skill_detail', 'dc_skill_band_active', 'dc_skill_band_locked', 'dc_skill_band_passive', 'bg_skill_detail', 'dc_skill_detail_scrollbar']) {
    assert.ok(src.includes(`'${sprite}'`), `bandViewer.js names the official sprite ${sprite}`);
  }
  assert.match(src, /band\.descRaw \|\| band\.desc/, 'the dialog shows the band description, as the client text_skill_desc');
  assert.match(src, /role="dialog" aria-label=\$\{t\('策略详情'\)\}/);
  assert.match(src, /e\.key === 'Escape'/, 'Escape closes the detail dialog');
  assert.match(src, /e\.target\.closest\('\.gbview'\)/, 'a click outside closes the detail dialog');
  const css = read('public/css/screens/game.css');
  for (const sel of ['.gbview {', '.gbview__inspect {', '.gbview__plate {', '.gbview__band {', '.gbview__ring {', '.gbdetail {', '.gbdetail__title {', '.gbdetail__desc {']) {
    assert.ok(css.includes(sel), `game.css has ${sel}`);
  }
  assert.match(css, /\.gbview \{[^}]*top: 3\.37rem; right: 0;/, 'top-right 234-unit client offset');
  assert.match(css, /\.gbdetail \{[^}]*right: 2\.25rem; top: 50%;/, 'dialog sits left of the widget and centres on its disc');
  assert.match(css, /\.gbdetail \{[^}]*transform: translateY\(-50%\)/, 'vertically centred on the band widget');
  assert.match(css, /\.gbdetail \{[^}]*background: rgba\(12, 13, 13, \.88\);/, 'dark translucent panel with a thin frame, as the client screenshot');
  assert.match(css, /\.gbdetail \{[^}]*border: 1px solid rgba\(180, 184, 181, \.5\);/, 'thin square frame');
  assert.match(css, /\.gbview__inspect \{[^}]*transform: translateY\(-50%\)/, 'the plate box is centred on the band disc (as the official row: plate centre 434 vs ring 436)');
  assert.match(css, /\.gbview__label \{[^}]*transform: translateY\(-50%\)/, 'magnifier + 查看 stay on the disc centre line');
  assert.match(css, /\.gbview__ring \{[^}]*transform: translate\(-50%, calc\(-50% \+ \.1152rem\)\)/, 'the ring sprite\'s visible circle is 8 units above its centre: the image drops 8 units to hug the portrait');
});

test('game.js mounts the right-hand viewer for the own picked band, or the scouted teammate while watching', () => {
  const src = read('public/js/screens/game.js');
  assert.match(src, /import \{ BandViewer \} from '\.\.\/ui\/bandViewer\.js';/);
  assert.match(src, /const ownBandId = priv\?\.bandId \|\| players\.find\(\(p\) => p\.playerId === myId\)\?\.bandId \|\| null;/);
  assert.match(src, /const viewerBandId = \(scoutPid && scoutBandId\) \|\| ownBandId;/);
  assert.match(src, /<\$\{BandViewer\} bandId=\$\{viewerBandId\}/);
  assert.match(src, /bandSkill=\$\{spectator \|\| watchingOther \? null : priv\?\.bandSkill\}/);
  assert.match(src, /phase !== PHASE\.RESULT/, 'hidden on the result overlay');
});

test('strategy detail i18n exists in all four language packs', () => {
  for (const lang of ['en', 'ja', 'ko', 'zh-TW']) {
    const pack = JSON.parse(read(`public/i18n/${lang}.json`));
    assert.equal(typeof pack['策略详情'], 'string');
    assert.ok(pack['策略详情'].length > 0);
  }
});

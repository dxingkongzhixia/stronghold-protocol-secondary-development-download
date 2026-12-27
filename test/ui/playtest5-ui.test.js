// Regression tests (Node) of user playtest #5, UI items (workstream W5):
//   8  the settings button's gear (bottom-left corner, next to 交流 / 📖 / ⛶) looked deformed: the hand-written path had
//      teeth of different sizes on a rim that was not round. It is now a regular 8-tooth gear (ui/gameComponents.js
//      gearPath): every vertex on the tip / root circle, 8-fold rotational and mirror symmetric, a centred round hole.
//      On phones the corner glyphs keep half the grown button (css/devices.css).
//   9  on phones in landscape the shop bar covered the lower part of the bench (整备区, row 7): the prep camera keeps
//      the bench / temp rows and the field's back row between the HUD bands (ui/fieldHost.js hudBands →
//      render/app.js → render/projection.js clearHud; the camera math itself: test/render/projection.test.js). The
//      bands mirror the CSS; here: the CSS rules they depend on, the wiring, and every bench / temp / back-row tile at
//      the phone viewports through the real hudBands. Browser measurement: test/ui/playtest5-ui.e2e.test.js.

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (p) => readFileSync(path.join(ROOT, p), 'utf8');

const { GLYPHS, gearPath, GIcon } = await import('../../public/js/ui/gameComponents.js');
const { hudBands, HUD_REM } = await import('../../public/js/ui/fieldHost.js');
const { presetCamera, tileQuad } = await import('../../public/js/render/projection.js');
const { romanLevel } = await import('../../public/js/ui/shopBar.js');

// ---- 8: the gear ----------------------------------------------------------------------------------------------------

/** Outer-contour vertices (endpoints of M / L / A commands before the first Z) and the arcs' radii of a gear path. */
function contour(d) {
  const outer = d.slice(0, d.indexOf('Z'));
  const pts = [];
  const radii = [];
  for (const m of outer.matchAll(/([MLA])([^MLAZ]+)/g)) {
    const n = m[2].trim().split(/[\s,]+/).map(Number);
    if (m[1] === 'A') { radii.push(n[0], n[1]); pts.push([n[5], n[6]]); } else pts.push([n[0], n[1]]);
  }
  return { pts, radii };
}

/** A regular gear: vertices on two circles about (12, 12), invariant under a 1/teeth turn and the mirror x → 24 − x. */
function regularGear(d, teeth = 8, eps = 0.03) {
  // absolute commands only (the old hand-written path used relative ones — not a generated gear at all)
  if (/[a-z]/.test(d.replace(/e-?\d/g, ''))) return false;
  const { pts } = contour(d);
  const r = pts.map(([x, y]) => Math.hypot(x - 12, y - 12));
  const rs = [...new Set(r.map((v) => v.toFixed(1)))];
  if (rs.length !== 2) return false;
  const has = ([x, y]) => pts.some(([u, v]) => Math.abs(u - x) < eps && Math.abs(v - y) < eps);
  const a = (2 * Math.PI) / teeth;
  for (const [x, y] of pts) {
    const dx = x - 12, dy = y - 12;
    if (!has([12 + dx * Math.cos(a) - dy * Math.sin(a), 12 + dx * Math.sin(a) + dy * Math.cos(a)])) return false;
    if (!has([24 - x, y])) return false;
  }
  return true;
}

describe('8: the settings gear is a clean, regular icon', () => {
  const OLD = 'M10.3 2h3.4l.5 2.6c.6.2 1.2.5 1.7.9l2.5-.9 1.7 2.9-2 1.8c.1.6.1 1.2 0 1.8l2 1.8-1.7 2.9-2.5-.9c-.5.4-1.1.7-1.7.9l-.5 2.6h-3.4l-.5-2.6c-.6-.2-1.2-.5-1.7-.9l-2.5.9L2 14.9l2-1.8a6 6 0 0 1 0-1.8L2 9.5l1.7-2.9 2.5.9c.5-.4 1.1-.7 1.7-.9zM12 8.8a3.2 3.2 0 1 0 0 6.4 3.2 3.2 0 0 0 0-6.4z';

  test('reproduction: the v2.3 path was not a regular gear', () => {
    assert.equal(regularGear(OLD), false);
  });

  test('the gear glyph: 8 teeth, every vertex on the tip (r 10) or root (r 7.4) circle, rotational + mirror symmetric', () => {
    assert.equal(GLYPHS.gear, gearPath());
    assert.ok(regularGear(GLYPHS.gear), GLYPHS.gear);
    const { pts, radii } = contour(GLYPHS.gear);
    assert.equal(pts.length, 1 + 8 * 4, 'start + 4 vertices per tooth');
    const rs = pts.map(([x, y]) => Math.hypot(x - 12, y - 12));
    assert.ok(Math.min(...rs) > 7.38 && Math.max(...rs) < 10.02, `${Math.min(...rs)}..${Math.max(...rs)}`);
    assert.deepEqual([...new Set(radii)].sort(), ['10', '7.4'].map(Number).sort());
    // inside the 24 × 24 box, centred: the same extent as the 📖 glyph next to it (x 2–22)
    const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
    assert.ok(Math.min(...xs) >= 2 && Math.max(...xs) <= 22 && Math.min(...ys) >= 2 && Math.max(...ys) <= 22);
    assert.ok(Math.abs(Math.min(...xs) + Math.max(...xs) - 24) < 0.02 && Math.abs(Math.min(...ys) + Math.max(...ys) - 24) < 0.02);
    // the hole: a circle of r 3.3 about the centre (even-odd)
    assert.match(GLYPHS.gear, /ZM12 8\.7A3\.3 3\.3 0 1 0 12 15\.3A3\.3 3\.3 0 1 0 12 8\.7Z$/);
    // other gear shapes stay regular too (the generator, not one lucky constant)
    assert.ok(regularGear(gearPath({ teeth: 6, tipW: 3.6, rootW: 5 }), 6));
  });

  test('GIcon draws it as an even-odd 24 × 24 SVG path', () => {
    const v = GIcon({ name: 'gear' });
    assert.equal(v.type, 'svg');
    assert.equal(v.props.viewBox, '0 0 24 24');
    const p = [v.props.children].flat(3).find((c) => c && c.type === 'path');
    assert.equal(p.props.d, GLYPHS.gear);
    assert.equal(p.props['fill-rule'], 'evenodd');
  });

  test('phones: the corner glyphs keep half of the grown 34 px buttons (not an 11 px glyph)', () => {
    const css = read('public/css/devices.css');
    const phone = css.slice(css.indexOf('@media (max-height: 600px) and (pointer: coarse)'));
    const block = phone.slice(0, phone.indexOf('\n}\n'));
    assert.match(block, /\.gm__gear \{ width: max\(\.56rem, 34px\); height: max\(\.56rem, 34px\); \}/);
    assert.match(block, /\.gm__corner \.gm__gear \.icon \{ width: max\(\.28rem, 17px\); height: max\(\.28rem, 17px\); \}/);
    // desktop: .28rem in a .56rem button — the same half
    assert.match(read('public/css/screens/game.css'), /\.gm__gear \.icon \{ width: \.28rem; height: \.28rem; \}/);
  });
});

// ---- 9: the bench stays clear of the shop bar on phones -------------------------------------------------------------

/** Root font size of css/theme.css: clamp(40px, min(100vw / 19.2, 100vh / 10.8), 240px). */
const remAt = (w, h) => Math.max(40, Math.min(w / 19.2, h / 10.8, 240));

/** Run `fn` with a stubbed DOM: the root font size, and the HUD layer's top (safe-area inset). */
function withDom(rem, hudTop, fn) {
  const g = globalThis;
  const saved = { document: g.document, getComputedStyle: g.getComputedStyle };
  g.getComputedStyle = () => ({ fontSize: `${rem}px` });
  g.document = { documentElement: {}, querySelector: (s) => (s === '.gm__hud' ? { getBoundingClientRect: () => ({ top: hudTop }) } : null) };
  try { return fn(); } finally { g.document = saved.document; g.getComputedStyle = saved.getComputedStyle; }
}

describe('9: the prep camera keeps the bench clear of the shop bar on phones in landscape', () => {
  test('HUD_REM mirrors the CSS it measures (bond strip bottom, shop bar top, the notched-phone rule)', () => {
    const game = read('public/css/screens/game.css');
    const shop = read('public/css/screens/game-shop.css');
    // bond strip: centred (left: 0; right: 0; justify-content: centre) and moved up to top .80rem (2026-10-06, so it
    // clears the top board row's operators). bondStripBottom stays 2.16rem — the band keeps ~0.28rem more than the
    // strip's real bottom (≈1.58rem) as headroom for unit sprites above the back row.
    assert.match(game, /\.gm__bonds \{ position: absolute; left: 0; right: 0; top: \.80rem;/);
    assert.match(game, /\.bslot \.bond \{ --disc: \.52rem; \}/);
    assert.equal(HUD_REM.bondStripBottom, 2.16);
    // shop bar: bottom .2rem + row padding .1rem × 2 + 2.24rem cards (level / operator / item) + 2 px + 1 px borders
    assert.match(shop, /\.shopbar \{\n {2}position: absolute; right: \.26rem; bottom: \.2rem;/);
    assert.match(shop, /\.shopbar__row \{\n {2}position: relative; display: flex; align-items: stretch; gap: \.08rem; padding: \.1rem;\n[^}]*border: 1px solid var\(--line-2\); border-top: 2px solid var\(--mint-700\);/);
    assert.match(shop, /\.lvcard \{\n {2}position: relative; width: 1\.92rem; height: 2\.24rem;/);
    assert.match(shop, /\.scard \{\n {2}--tc: var\(--tier-1\);\n {2}position: relative; width: 1\.92rem; height: 2\.24rem;/);
    assert.equal(HUD_REM.shopBarTop, 0.2 + 0.1 * 2 + 2.24);
    assert.equal(HUD_REM.shopBarBorderPx, 3);
    // the bar stays on the viewport's bottom edge on a notched phone (DESIGN §18.1): no bottom inset to add
    assert.match(read('public/css/devices.css'), /\.gm__hud > \.shopbar \{ bottom: calc\(\.2rem - var\(--sa-b\)\); \}/);
    // official shop bar reskin: panel_shop_main / autochess_shop_card_item art layered over the base rules
    assert.match(shop, /\/\* ---- official shop bar \(panel_shop_main prefab \+ shopPanel \/ shopCard art\)/);
    // current-season skin (ac_n_initial btnsmall / battle cost_bg_1+2): flat blue/gold buttons, black-tile icons,
    // client price-badge plates and the FREE pill — replacing the old shopPanel-sized buttons and the CSS hexagon
    for (const art of ['frozen_bg_normal', 'frozen_bg_unselect', 'refresh_bg_normal', 'bg_lock', 'bg_money', 'cost_bg_1', 'cost_bg_2', 'cost_free']) {
      assert.match(shop, new RegExp(`/assets/local/ui/shop/skin/${art}\\.png`));
      read(`public/assets/local/ui/shop/skin/${art}.png`);
    }
    for (const art of ['frozen_icon', 'frozen_icon2', 'frozen_icon_lock', 'refresh_icon', 'refresh_icon_lock', 'icon_x']) {
      read(`public/assets/local/ui/shop/skin/${art}.png`);
    }
    for (const art of ['bg_close']) {
      assert.match(shop, new RegExp(`/assets/ui/shopPanel/${art}\\.png`));
    }
    for (const art of ['frame_lv1', 'frame_lv2', 'frame_lv3', 'bg_black', 'bg_empty', 'deco_item', 'repeat_line', 'ice_matte']) {
      assert.match(shop, new RegExp(`/assets/ui/shopCard/${art}\\.png`));
    }
    for (const art of ['shadow_total', 'close_text_shadow']) {
      assert.match(shop, new RegExp(`/assets/ui/shopPanel/${art}\\.png`));
    }
    // LEVEL card uses the current-season ac_n_initial upgrade art (112x188 / 112x189 plates, 45x10 LEVEL strip),
    // not the old 111x175 shopPanel files
    for (const art of ['frame', 'frame_matte', 'frame_glow', 'level', 'icon', 'deco_up', 'deco_down', 'stripe_line', 'upgrade_disable', 'upgrade_max', 'check_arrow', 'check_frame', 'check_frame_fill', 'check_grad']) {
      assert.match(shop, new RegExp(`/assets/local/ui/shop/upgrade/${art}\\.png`));
      read(`public/assets/local/ui/shop/upgrade/${art}.png`);
    }
    assert.doesNotMatch(shop, /\/assets\/ui\/shopPanel\/(upgrade_disable|upgrade_max|stripe_line|deco_up|deco_down|frame_glow)\.png/);
    assert.doesNotMatch(shop, /\/assets\/ui\/shopCard\/stripe_line\.png/);
    // client panel_shop_main geometry: 112x190 upgrade, 155x187 cards, 192x213 money column
    assert.match(shop, /\.shopbar \.lvcard \{\n[^}]*width: 1\.12rem; height: 1\.90rem;/);
    assert.match(shop, /\.shopbar \.scard \{\n[^}]*width: 1\.55rem; height: 1\.87rem;/);
    assert.match(shop, /\.shopbar \.scard__clip \{\n[^}]*position: absolute; inset: 0;/);
    assert.match(shop, /\.shopbar \.funds \{\n[^}]*width: 1\.92rem; height: 2\.13rem;/);
    assert.match(shop, /\.shopbar \.scard__skill \{ display: none; \}/);
    const shopSrc = read('public/js/ui/shopBar.js');
    assert.match(shopSrc, /SHOP_SKIN = '\/assets\/local\/ui\/shop\/skin'/);
    // the equipment / item slot sits to the left of the operator cards
    assert.ok(shopSrc.indexOf('<div class="shopbar__item">') > 0 && shopSrc.indexOf('<div class="shopbar__item">') < shopSrc.indexOf('<div class="shopbar__cards">'), 'the item slot comes before the operator cards');
    assert.match(shopSrc, /skinUrl\(frzReason \? 'frozen_icon_lock' : frozen \? 'frozen_icon2' : 'frozen_icon'\)/);
    assert.match(shopSrc, /skinUrl\(refReason \|\| refreshBusy \? 'refresh_icon_lock' : 'refresh_icon'\)/);
    assert.match(shopSrc, /class="scard__clip"/);
    assert.match(shopSrc, /class="funds__collapse-x"/);
    assert.match(shopSrc, /skinUrl\('icon_x'\)/);
    assert.match(shopSrc, /shopCard\/icon_ice/);
    assert.match(shopSrc, /shopCard\/icon_item/);
    // LEVEL card goes through the client's own 45x10 wordmark strip, frame stack and prefab text boxes
    assert.match(shop, /\.shopbar \.lvcard \{\n[^}]*background: #17796a;/);
    assert.match(shop, /\.shopbar \.lvcard__micro \{\n[^}]*background: url\('\/assets\/local\/ui\/shop\/upgrade\/level\.png'\) center \/ 100% 100% no-repeat;[^}]*color: transparent; font-size: 0;/);
    assert.match(shop, /\.shopbar \.lvcard__num \{\n[^}]*top: \.415rem;[^}]*font-family: 'Novecento Wide', var\(--font-display\);[^}]*font-size: max\(calc\(\.50 \* var\(--t\)\), 30px\); font-weight: 700;[^}]*color: #64f5d8;/);
    assert.match(shop, /\.shopbar \.lvcard__label \{\n[^}]*top: 1\.25rem; height: \.30rem; line-height: \.30rem;[^}]*font-family: 'SourceHanSansCN-Heavy', var\(--font-cjk\);[^}]*font-size: max\(calc\(\.205 \* var\(--t\)\), 13px\); font-weight: 900;[^}]*color: #7bf9df;/);
    // dark keycap + white legend: the legacy base rule marks color/border/background !important, so ours must too
    assert.match(shop, /\.shopbar \.lvcard__key \{\n[^}]*left: 50%; bottom: \.12rem; transform: translateX\(-50%\);[^}]*min-width: \.22rem; height: \.24rem;[^}]*background: rgba\(70, 73, 72, \.97\) !important; border: 2px solid rgba\(222, 224, 222, \.9\) !important;[^}]*color: #ffffff !important;/);
    assert.match(shop, /\.shopbar \.lvcard\.is-disabled, \.shopbar \.lvcard\.is-max \{\n[^}]*background: url\('\/assets\/local\/ui\/shop\/upgrade\/upgrade_disable\.png'\) center \/ 100% 100% no-repeat, #2a3230;/);
    assert.match(shop, /\.shopbar \.lvcard\.is-max \{ background-image: url\('\/assets\/local\/ui\/shop\/upgrade\/upgrade_max\.png'\); \}/);
    assert.match(shop, /\.shopbar \.lvcard\.is-disabled \.lvcard__num, \.shopbar \.lvcard\.is-max \.lvcard__num \{ top: \.78rem;/);
    // disabled / max upgrade plates carry the baked LEVEL box: our frame, glyph and LEVEL overlay are switched off
    assert.match(shop, /\.shopbar \.lvcard\.is-disabled \.lvcard__frame::before, \.shopbar \.lvcard\.is-max \.lvcard__frame::before,[\s\S]*?display: none;/);
    // the bond list hugs the name row (prefab bond_list childAlignment LowerLeft) even with a single bond
    assert.match(shop, /\.shopbar \.scard__bonds \{\n[^}]*justify-content: flex-end;/);
    // square official profession glyphs for the shop name row (arts/profession_no_shadow_hub)
    for (const k of ['pioneer', 'warrior', 'tank', 'sniper', 'caster', 'medic', 'support', 'special']) {
      read(`public/assets/ui/prof/icon_profession_${k}.png`);
    }
    assert.match(shopSrc, /icon_profession_\$\{k\}\.png/);
    assert.match(shopSrc, /profGlyphUrl\(c\?\.profession\)/);
    assert.match(shop, /\.shopbar \.scard__prof \{[^}]*width: \.25rem; height: \.25rem;[^}]*object-fit: contain; opacity: 1; filter: brightness\(0\) invert\(\.86\)/);
    assert.match(shop, /\.shopbar \.scard\.is-disabled \.scard__prof \{ filter: brightness\(0\) invert\(\.86\) drop-shadow\(0 1px 1px rgba\(0, 0, 0, \.8\)\); opacity: 1; \}/);
    // client profession sprites are glyph-only (76x80 white symbol on transparent), not white tiles
    for (const k of ['pioneer', 'warrior', 'tank', 'sniper', 'caster', 'medic', 'support', 'special']) {
      read(`public/assets/ui/prof/icon_profession_${k}.png`);
    }
    // live official screenshot pass: teal footer strip with the client STRONGHOLD PROTOCOL decal (used as a mask,
    // not CSS text), bond watermark, gold-on-dark prices (silver when the upgrade card is disabled / max),
    // no funds caption, horizontal 收起 ✕
    assert.match(shop, /\.shopbar \.scard__class \{[\s\S]*?linear-gradient\(90deg, rgba\(26, 128, 108, \.62\) 0%/);
    // footer measured against the live client capture: teal band is 72/257 of the card width → .44rem (was .60rem)
    assert.match(shop, /\.shopbar \.scard__class \{[\s\S]*?height: \.44rem; padding: 0 \.07rem 0 \.06rem;/);
    assert.match(shop, /\.shopbar \.scard__class \{[^}]*align-items: center;/);
    assert.match(shop, /\.shopbar \.scard__class::before \{\n[^}]*left: \.06rem; top: \.045rem; width: \.50rem; height: \.06rem;[^}]*mask: url\('\/assets\/local\/ui\/shop\/dec_stronghold_protocol\.png'\)/);
    assert.doesNotMatch(shop, /content: 'STRONGHOLD PROTOCOL'/);
    read('public/assets/local/ui/shop/dec_stronghold_protocol.png');
    // bottom-right system micro-label: client texture frame_lv2_bottomtxt (AUTO CHESS SYSTEM)
    assert.match(shop, /\.shopbar \.scard__class::after \{\n[^}]*right: \.06rem; bottom: \.04rem; width: \.46rem; height: \.035rem;[^}]*mask: url\('\/assets\/local\/ui\/shop\/frame_bottomtxt\.png'\)/);
    read('public/assets/local/ui/shop/frame_bottomtxt.png');
    assert.match(shop, /\.shopbar \.scard__name \{\n[^}]*font-family: 'NotoSansHans-Medium', var\(--font-cjk\);[^}]*font-size: max\(calc\(\.165 \* var\(--t\)\), 11px\); line-height: 1; font-weight: 500;/);
    assert.match(shop, /\.shopbar \.scard__itemicon \{ width: \.25rem; height: \.25rem; \}/);
    assert.match(shop, /\.shopbar \.scard__water \{\n[^}]*left: \.09rem; top: \.44rem;[^}]*width: \.74rem; height: \.74rem;/);
    assert.match(shop, /\.shopbar \.scard__bonds \{\n[^}]*bottom: \.51rem;/);
    assert.match(shop, /\.shopbar \.scard__bond \{[\s\S]*?font-family: 'NotoSansHans-Medium', var\(--font-cjk\);[^}]*font-size: max\(calc\(\.145 \* var\(--t\)\), 10px\);/);
    assert.match(shop, /\.shopbar \.scard__water img \{ filter: grayscale\(1\) brightness\(0\) invert\(\.45\); opacity: \.30; \}/);
    assert.match(shopSrc, /bonds\[0\] \? html`<\$\{BondGlyph\} bondId=\$\{bonds\[0\]\}/);
    assert.match(shop, /\.shopbar \.scard__bond \{[\s\S]*?background: none;/);
    // card artwork uses the client's uniform 180x180 square avatar (head framing standardized across operators) sized
    // to match 角峰's old head size, feathered on every edge (elliptical mask); mask_char was removed
    assert.match(shop, /\.shopbar \.scard__art \{\n[^}]*right: -\.01rem; top: \.05rem; z-index: 1; width: 1\.10rem; height: 1\.10rem; max-width: none;/);
    assert.match(shop, /\.shopbar \.scard__art \{\n[^}]*mask-image: radial-gradient\(ellipse 58% 55% at 50% 42%, #000 58%, transparent 100%\);/);
    assert.match(shop, /\.shopbar \.scard__art--portrait \{\n[^}]*width: 1\.06rem; height: 1\.46rem; object-fit: cover; object-position: top center;/);
    assert.match(shopSrc, /chessAvatarUrl\(m, c\)/);
    assert.match(shopSrc, /class=\$\{cx\('scard__art', !avatar && 'scard__art--portrait'\)\}/);
    assert.doesNotMatch(shop, /mask_char\.png/);
    assert.match(shop, /\.shopbar \.scard\.is-disabled \.scard__art \{ filter: saturate\(\.95\) brightness\(\.96\) contrast\(1\.03\); \}/);
    assert.match(shop, /\.shopbar \.scard\.is-disabled \.scard__itemart \{ filter: none; \}/);
    // official disable_matte: unaffordable cards wear only the client's grey disable_color sprite (one .6-alpha grey
    // sheet) over the whole card — no stacked background colour or darkening filter (the 无法购买 strip z7 and frozen
    // lock z6 stay above it); the LEVEL plate counts in Roman numerals (I…VI)
    assert.match(shop, /\.shopbar \.scard\.is-disabled:not\(\.scard--sold\)::after \{\n[^}]*inset: 0; height: auto; z-index: 5; pointer-events: none; border: 0;\n  background: url\('\/assets\/local\/themes\/ac_n_initial\/sprites\/disable_color\.webp'\) center \/ 100% 100% no-repeat;/);
    // frozen cards: .scard__ice is its own layer (z6) carrying the official 157x66 ice_matte strip and the icon_ice
    // snowflake; it sits above the disabled veil, so an unaffordable frozen card shows both the grey matte and the
    // blue frost strip + snowflake (the old shared ::after lost the frost on disabled cards)
    assert.match(shop, /\.shopbar \.scard\.is-frozen::after \{ display: none; \}/);
    assert.match(shop, /\.shopbar \.scard__ice \{\n[^}]*bottom: 0;[^}]*height: \.66rem; z-index: 6;[\s\S]*?background: url\('\/assets\/ui\/shopCard\/ice_matte\.png'\) center bottom \/ 100% 100% no-repeat;/);
    assert.match(shop, /\.shopbar \.scard__ice img, \.shopbar \.scard__ice svg \{\n[^}]*width: \.31rem; height: \.34rem;/);
    assert.doesNotMatch(shop, /background: rgba\(91, 91, 91, \.6\) url\('\/assets\/local\/themes\/ac_n_initial\/sprites\/disable_color\.webp'\)/);
    read('public/assets/local/themes/ac_n_initial/sprites/disable_color.webp');
    assert.match(shopSrc, /<b class="lvcard__num num">\$\{romanLevel\(lv\)\}<\/b>/);
    assert.deepEqual([1, 2, 3, 4, 5, 6, 9, 14].map(romanLevel), ['I', 'II', 'III', 'IV', 'V', 'VI', 'IX', 'XIV']);
    // blocked cards keep the two-tap refusal: first tap arms + opens a one-line 无法购买 strip (no 资金不足 sub-line,
    // so the strip stays compact); the second tap toasts the reason through onRefuse.
    assert.match(shopSrc, /if \(reason\) \{ onRefuse\?\.\(reason\); return; \}/);
    assert.match(shopSrc, /if \(armed !== key\) \{ setArmed\(key\);/);
    assert.match(shopSrc, /<span class="scard__confirm is-no" role="status"><b>\$\{t\('无法购买'\)\}<\/b><\/span>/);
    assert.doesNotMatch(shopSrc, /<b>\$\{t\('无法购买'\)\}<\/b><small>/);
    assert.doesNotMatch(shopSrc, /if \(lvReason\) \{ onRefuse/);
    assert.match(shopSrc, /<span class="scard__confirm" role="status"><b>\$\{free \? t\([^)]*\) : t\([^)]*\)\}<\/b><\/span>/);
    assert.doesNotMatch(shopSrc, /scard__confirm[^\n]*<small>/);
    // the refusal strip is centred at the bottom edge with compact padding (official double-check text placement)
    assert.match(shop, /\.shopbar \.scard__confirm\.is-no \{ padding: \.11rem 0 \.10rem; background: linear-gradient\(0deg, rgba\(90, 26, 19, \.97\), rgba\(53, 16, 12, \.97\)\); color: #ffb0a6; \}/);
    assert.match(shop, /\.shopbar \.scard__confirm\.is-no b \{ font-size: calc\(\.195 \* var\(--t\)\); font-weight: 900; letter-spacing: \.08em; padding-left: \.08em; \}/);
    assert.match(shop, /\.shopbar \.hex \{\n[^}]*width: \.48rem; height: \.40rem;[^}]*background: url\('\/assets\/local\/ui\/shop\/skin\/cost_bg_1\.png'\) center \/ 100% 100% no-repeat; clip-path: none; color: #ffd24a;/);
    assert.match(shop, /\.shopbar \.hex \{\n[^}]*filter: drop-shadow\(0 0 \.04rem rgba\(255, 190, 60, \.55\)\)/);
    assert.match(shop, /\.shopbar \.scard__top \.scard__price, \.shopbar \.scard__top \.scard__free \{\n[^}]*top: -\.11rem;/);
    assert.match(shop, /\.shopbar \.lvcard__price \{ position: absolute; top: -\.10rem;/);
    assert.match(shop, /\.shopbar \.hex__fill \{ width: 100%; height: 100%; min-width: 0; padding: 0; display: grid; place-items: center; background: none; clip-path: none; color: inherit; \}/);
    // the cost_bg art is not optically centred (rim centre 46.9% x / 43.8% y) and the digit ink sits low in its
    // line box; the nudge puts every price digit on the ring centre instead of the lower-right
    assert.match(shop, /\.shopbar \.hex__value \{ position: relative; left: -\.010rem; top: 0; font-family: 'Novecento Wide', var\(--font-display\); font-size: max\(calc\(\.205 \* var\(--t\)\), 12px\); font-weight: 500;/);
    assert.match(shop, /\.shopbar \.hex\.is-poor, \.shopbar \.hex--dark \{\n[^}]*background-image: url\('\/assets\/local\/ui\/shop\/skin\/cost_bg_2\.png'\); color: #f3f5f6;/);
    assert.match(shop, /\.shopbar \.lvcard\.is-disabled \.lvcard__price\.hex, \.shopbar \.lvcard\.is-max \.lvcard__price\.hex \{\n[^}]*background-image: url\('\/assets\/local\/ui\/shop\/skin\/cost_bg_2\.png'\); color: #f3f5f6;/);
    assert.match(shop, /\.shopbar \.lvcard\.is-disabled \.lvcard__key, \.shopbar \.lvcard\.is-max \.lvcard__key \{ display: none; \}/);
    // official tool buttons: source/prefab 168x72 box (never squashed), hanging keycap, FREE pill
    assert.match(shop, /\.shopbar__tools \{\n[^}]*bottom: 2\.15rem;/);
    assert.match(shop, /\.shopbar__remain \{\n[^}]*bottom: calc\(100% \+ \.26rem\);[^}]*height: \.36rem;[^}]*background: rgba\(18, 20, 19, \.68\); border-left: 0;/);
    assert.match(shop, /\.shopbar \.toolbtn \{\n[^}]*top: \.04rem; width: 1\.68rem; height: \.72rem; min-width: 0; padding: 0 0 \.18rem \.54rem;[^}]*font-weight: 500;/);
    // icon and label sit on the visible plate centre (prefab: bg y=-9 of the 72px box -> 37.5%), not the box middle
    assert.match(shop, /\.shopbar \.toolbtn__img \{\n[^}]*position: absolute; left: \.19rem; top: 37\.5%; transform: translateY\(-50%\);[^}]*width: \.35rem; height: \.35rem;/);
    // hanging keycap is attached under the visible plate bottom (plate ends 52/72 into the 72px box), not the
    // transparent box bottom; the whole tool row moved down so the keycap sits just above the card price badges
    assert.match(shop, /\.shopbar \.toolbtn kbd \{\n[^}]*display: inline-grid; place-items: center; position: absolute; left: 50%; top: calc\(100% - \.23rem\);[^}]*min-width: \.34rem; height: \.24rem;[^}]*border: 1\.5px solid rgba\(205, 208, 206, \.78\);[^}]*font-size: max\(calc\(\.16 \* var\(--t\)\), 11px\);/);
    // the old base `.toolbtn:hover:not(:disabled)` has higher specificity and would swap the skin plate for a
    // dark color-mix shorthand (dark text on dark plate), so hover/active must re-state each skin background
    assert.match(shop, /\.shopbar \.toolbtn--ice:hover:not\(:disabled\), \.shopbar \.toolbtn--ice:active:not\(:disabled\) \{\n  background: url\('\/assets\/local\/ui\/shop\/skin\/frozen_bg_normal\.png'\) center \/ 100% 100% no-repeat; color: #0b1920;\n\}/);
    assert.match(shop, /\.shopbar \.toolbtn--ice\.is-on:hover:not\(:disabled\), \.shopbar \.toolbtn--ice\.is-on:active:not\(:disabled\) \{\n  background: url\('\/assets\/local\/ui\/shop\/skin\/frozen_bg_unselect\.png'\) center \/ 100% 100% no-repeat; color: #10201c;\n\}/);
    assert.match(shop, /\.shopbar \.toolbtn--amber:hover:not\(:disabled\), \.shopbar \.toolbtn--amber:active:not\(:disabled\) \{\n  background: url\('\/assets\/local\/ui\/shop\/skin\/refresh_bg_normal\.png'\) center \/ 100% 100% no-repeat; color: #2b2106;\n\}/);
    assert.match(shop, /\.shopbar \.toolbtn__free \{\n[^}]*background: url\('\/assets\/local\/ui\/shop\/skin\/cost_free\.png'\) center \/ 100% 100% no-repeat;/);
    assert.match(shop, /\.shopbar \.scard \.scard__free \{\n[^}]*background: url\('\/assets\/local\/ui\/shop\/skin\/cost_free\.png'\) center \/ 100% 100% no-repeat;/);
    assert.match(shopSrc, /class="toolbtn__free" title=\$\{t\('免费 ×\{free\}', \{ free \}\)\}><b>\$\{free\}<\/b><\/span>/);
    assert.match(shop, /\.shopbar \.funds__label \{ display: none; \}/);
    // total funds number centred in the empty right slot of the bg_money plate (official capture: ~62% of the plate)
    assert.match(shop, /\.shopbar \.funds__hex \{\n[^}]*left: \.45rem; top: \.05rem; z-index: 3; width: 1\.02rem; height: \.40rem;[^}]*padding: 0;\n  display: block;/);
    // top 38%: optical centre of the gold rim minus the Novecento digit ink sitting low in its line box
    assert.match(shop, /\.shopbar \.funds__num \{\n[^}]*position: absolute; left: 62%; top: 38%; transform: translate\(-50%, -50%\);/);
    // official 1844/1905 capture: Novecentowide-Medium #ffba00, no golden glow (Bender 700 read as heavy/harsh)
    assert.match(shop, /\.shopbar \.funds__num \{\n[^}]*font-family: 'Novecento Wide', var\(--font-num\), sans-serif;[^}]*font-size: max\(calc\(\.20 \* var\(--t\)\), 12px\); font-weight: 500;[^}]*color: #ffba00; text-shadow: 0 1px 2px rgba\(0, 0, 0, \.75\);/);
    assert.match(shop, /\.shopbar \.funds__collapse \{\n[^}]*display: flex; flex-direction: row-reverse;/);
    // 1.37x anchored right/bottom: a real browser viewport (rem~90.7) then matches the 2559x1440 capture
    // (card frames 257 physical px, freeze plate 242x81 physical px)
    assert.match(shop, /\.shopbar \{\n[^}]*width: calc\(100% \/ 1\.37\);[^}]*transform: scale\(1\.37\); transform-origin: 100% 100%;/);
    // close-button mascot: official Spine trap_1096_acshopup (ac_n_initial fold_mask_spine, Idle @ 0.5x)
    for (const f of ['trap_1096_acshopup.json', 'trap_1096_acshopup.atlas', 'trap_1096_acshopup.png']) {
      read(`public/assets/local/ui/shop/trap_1096_acshopup/${f}`);
    }
    const chibiSrc = read('public/js/ui/shopChibi.js');
    assert.match(chibiSrc, /P\.Assets\.load\(SKEL\)/);
    assert.match(chibiSrc, /trap_1096_acshopup\.json/);
    assert.match(chibiSrc, /opts\.idle \|\| 'Idle'/);
    assert.match(chibiSrc, /setAnimation\(0, anim\.name, true\)/);
    assert.match(chibiSrc, /timeScale = 0\.5/);
    assert.match(shopSrc, /mountShopChibi/);
    assert.match(shopSrc, /class="funds__chibi"/);
    assert.match(shop, /\.shopbar \.funds__chibi \{\n[^}]*position: absolute; left: \.10rem; top: \.09rem; width: 1\.74rem; height: 2\.24rem;/);
    // official prefab initialFlipX=1: mirrored chibi (paper left, fist right), scaled up and clipped by the money column
    assert.match(chibiSrc, /const flipX = opts\.flipX !== false;/);
    assert.match(chibiSrc, /const s = 0\.48 \* u;/);
    assert.match(chibiSrc, /spine\.scale\.set\(-s, s\)/);
    assert.match(chibiSrc, /96\.7 \* u \+ s \* \(box\.x \+ bw \/ 2\)/);
    assert.match(chibiSrc, /234\.2 \* u - s \* \(box\.y \+ bh\)/);
    assert.match(shop, /\.shopbar \.funds \{[^}]*overflow: hidden;/);
    assert.match(shop, /\.shopbar \.funds__collapse \{\n[^}]*bottom: \.29rem;[^}]*font-size: max\(calc\(\.205 \* var\(--t\)\), 12px\);/);
    // official A keycap under 收起 ✕ and the live A-key fold shortcut
    assert.match(shop, /\.shopbar \.funds__key \{\n[^}]*left: 50%; bottom: \.06rem;[^}]*min-width: \.34rem; height: \.24rem;[^}]*background: rgba\(56, 59, 58, \.96\); border: 1\.5px solid rgba\(205, 208, 206, \.78\);/);
    assert.match(shopSrc, /<kbd class="funds__key" aria-hidden="true">A<\/kbd>/);
    const gameSrc = read('public/js/screens/game.js');
    assert.match(gameSrc, /e\.code === 'KeyA'/);
    assert.match(gameSrc, /setCollapsed\(!L\.collapsedNow\)/);
    assert.match(gameSrc, /L\.pub\?\.phase === PHASE\.SP_DRAFT \|\| L\.pub\?\.phase === PHASE\.ROUND_START/);
    // official 19:24 capture sampled text tones: bond text ~#b6bfbc (170-184), footer/name ~#d7dcda (215-220),
    // not pure white; the LEVEL label is the client mint #7bf9df instead of near-white #a3fbe9
    assert.match(shop, /\.shopbar \.scard__bond \{[\s\S]*?color: #98a29e;/);
    assert.match(shop, /\.shopbar \.scard__name \{\n[^}]*color: #b4bcb9;/);
    assert.match(shop, /\.shopbar \.scard__class \{\n[^}]*color: #b4bcb9;/);
    assert.match(shop, /\.shopbar__remain \{\n[^}]*color: #bdc6c3;/);
    // shop typography: official client prefab font map self-hosted through /fonts/shop-fonts.css.
    // NotoSansHans-Medium = Noto Sans SC 500 subsets; SourceHanSansCN-Heavy = Noto Sans SC 900 subsets;
    // Novecentowide-Medium/Bold = real 500/700 weights (before, every weight fell back to Novecento Wide Normal).
    assert.match(shop, /^@import url\('\/fonts\/shop-fonts\.css'\);/);
    const shopFonts = read('public/fonts/shop-fonts.css');
    for (const w of [500, 900]) {
      for (let i = 0; i < 6; i++) {
        const name = `shop-cjk-${w}-${i}.woff2`;
        assert.ok(shopFonts.includes(`/fonts/${name}`), name);
        read(`public/fonts/${name}`);
      }
      read('public/fonts/novecento-wide-' + (w === 500 ? 'medium' : 'bold') + '.woff2');
    }
    assert.match(shopFonts, /font-family: 'NotoSansHans-Medium';\n  font-style: normal;\n  font-weight: 500;/);
    assert.match(shopFonts, /font-family: 'SourceHanSansCN-Heavy';\n  font-style: normal;\n  font-weight: 900;/);
    assert.match(shopFonts, /font-family: 'Novecento Wide';\n  font-style: normal;\n  font-weight: 500;\n  font-display: swap;\n  src: url\('\/fonts\/novecento-wide-medium\.woff2'\)/);
    assert.match(shopFonts, /font-family: 'Novecento Wide';\n  font-style: normal;\n  font-weight: 700;\n  font-display: swap;\n  src: url\('\/fonts\/novecento-wide-bold\.woff2'\)/);
    assert.match(shopFonts, /unicode-range: U\+/);
    assert.match(shop, /\.shopbar__remain \{\n[^}]*font-family: 'NotoSansHans-Medium', var\(--font-cjk\);/);
    assert.match(shop, /\.shopbar__remain b \{[^}]*font-family: 'Novecento Wide', var\(--font-display\);[^}]*font-weight: 400;/);
    assert.match(shop, /\.shopbar \.toolbtn \{\n[^}]*font-family: 'NotoSansHans-Medium', var\(--font-cjk\);[^}]*font-size: max\(calc\(\.196 \* var\(--t\)\), 12px\);/);
    assert.match(shop, /\.shopbar \.toolbtn__free b \{ font-family: 'NotoSansHans-Medium', var\(--font-cjk\); font-size: max\(calc\(\.205 \* var\(--t\)\), 12px\); font-weight: 500;[^}]*transform: translateY\(-\.04rem\);/);
    assert.match(shop, /\.shopbar \.lvcard__num \{\n[^}]*font-family: 'Novecento Wide', var\(--font-display\);[^}]*font-weight: 700;/);
    assert.match(shop, /\.shopbar \.funds__num \{\n[^}]*font-family: 'Novecento Wide', var\(--font-num\), sans-serif;[^}]*font-weight: 500;/);
    assert.match(shop, /\.shopbar \.scard__confirm \{\n[^}]*font-family: 'SourceHanSansCN-Heavy', var\(--font-cjk\);/);
    assert.match(shop, /\.shopbar \.funds__collapse \{\n[^}]*font-family: 'SourceHanSansCN-Heavy', var\(--font-cjk\);\n  font-size: max\(calc\(\.205 \* var\(--t\)\), 12px\); font-weight: 900;/);
  });

  test('hudBands: prep / Final Assault prep only; rem-scaled; below the top safe-area inset; clamped', () => {
    withDom(40, 0, () => {
      for (const k of ['normal', 'unite', 'boss', 'hidden', 'pen']) assert.equal(hudBands(k, { width: 844, height: 390 }), null, k);
      for (const k of ['prep', 'bossPrep']) {
        const b = hudBands(k, { width: 844, height: 390 });
        assert.ok(Math.abs(b.top - 86.4) < 1e-9 && Math.abs(b.bottom - 108.6) < 1e-9, `${k} ${JSON.stringify(b)}`);
      }
    });
    withDom(100, 0, () => assert.deepEqual(hudBands('prep', { width: 1920, height: 1080 }), { top: 216, bottom: 267 }));
    withDom(40, 12, () => assert.ok(Math.abs(hudBands('prep', { width: 844, height: 390 }).top - 98.4) < 1e-9, 'top inset'));
    withDom(40, 0, () => assert.deepEqual(hudBands('prep', { width: 640, height: 200 }), { top: 80, bottom: 80 }), 'clamped at 40 % of the height');
  });

  test('wiring: the game hands hudBands to the view, the view to the prep cameras', () => {
    assert.match(read('public/js/ui/fieldHost.js'), /padding: hudPadding, hud: hudBands \}/);
    const app = read('public/js/render/app.js');
    // (the folded shop's band since public issue #5: test/ui/issue5-fold-camera.test.js)
    assert.match(app, /hud: hudBands\(vk, sz, \{ shop: o\.shop !== false \}\),/);
    assert.match(app, /presetCamera\('prep', \{ width: s0\.width, height: s0\.height, padding: defaultPadding\('prep', s0\) \}, \{ hud: hudBands\('prep', s0\) \}\)/);
  });

  // phones in landscape (CSS px) incl. the user's Android: its 2772×1272 px screenshot shows the page right of a 141 px
  // black cutout band, 2631×1272 px at DPR ≈ 3.48 = 756×366 (798×366 had the page covered the cutout too)
  const PHONES = [[844, 390], [932, 430], [915, 412], [914, 411], [800, 360], [960, 411], [756, 366], [798, 366], [924, 424]];
  const stage = JSON.parse(read('data/stages.json')).act2autochess_m01;
  const H = { h: 0.42, '#': 0.3, X: 0.55, a: 0.16, A: 0.16 }; // render/style.js TILE_H by glyph
  const heightAt = (r, c) => H[stage.rows[r]?.[c]] ?? 0; // rows[0] = the bottom row (DATA.md)

  /** Screen y extent of the bench (row 7 / boss row 0), temp (8 / 1) and back row (12 / 5) tile tops. */
  function extents(cam, rows) {
    const ys = (r, c0, c1) => { const out = []; for (let c = c0; c <= c1; c++) for (const p of tileQuad(cam, r, c, heightAt(r, c))) out.push(p.y); return out; };
    return { benchBottom: Math.max(...ys(rows.bench, 0, 9)), tempBottom: Math.max(...ys(rows.temp, 4, 8)), backTop: Math.min(...ys(rows.back, 4, 10)) };
  }

  test('reproduction + fix: at every phone viewport every bench / temp tile ends above the shop bar, the back row below the bond strip', () => {
    assert.ok(stage, 'stage act2autochess_m01');
    for (const [w, h] of PHONES) {
      const rem = remAt(w, h);
      const shopTop = h - (HUD_REM.shopBarTop * rem + 3);
      for (const [kind, rows] of [['prep', { bench: 7, temp: 8, back: 12 }], ['bossPrep', { bench: 0, temp: 1, back: 5 }]]) {
        const hud = withDom(rem, 0, () => hudBands(kind, { width: w, height: h }));
        const before = extents(presetCamera(kind, { width: w, height: h }), rows);
        const after = extents(presetCamera(kind, { width: w, height: h }, { hud }), rows);
        const tag = `${kind} ${w}×${h}`;
        if (w <= 844) assert.ok(before.benchBottom > shopTop + 5, `${tag}: v2.3 bench under the shop bar (${before.benchBottom} vs ${shopTop})`);
        assert.ok(after.benchBottom <= shopTop + 1e-6, `${tag}: bench ${after.benchBottom} ≤ shop bar ${shopTop}`);
        assert.ok(after.tempBottom < after.benchBottom, `${tag}: temp row above the bench`);
        assert.ok(after.backTop >= hud.top - 1e-6, `${tag}: back row ${after.backTop} ≥ bond strip ${hud.top}`);
      }
    }
  });
});

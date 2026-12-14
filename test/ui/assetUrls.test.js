// Asset URL helpers (public/js/ui/assetUrls.js) against the real manifest: every visible chess resolves its
// avatar and portrait (normal + golden), bonds / bands / items / enemies / factions / titles resolve, and
// nothing outside the manifest is ever returned.

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  uiUrl, chessAvatarUrl, chessPortraitUrl, seatArtUrl, avatarUrl, skillIconUrl, skillRecordIconUrl, profIconUrl, subProfIconUrl, bondIconUrl, bandIconUrl, itemIconUrl,
  enemyIconUrl, tokenAvatarUrl, factionIconUrl, titleIconUrl, effectIconUrl,
} from '../../public/js/ui/assetUrls.js';
import { data } from '../../public/js/data.js';
import { skillIconOf as classicSkillIconOf } from '../../public/js/screens/loadout.js';
import { skillIconOf as deckSkillIconOf } from '../../public/js/screens/loadoutDeck.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const load = (f) => JSON.parse(readFileSync(path.join(ROOT, 'data', f), 'utf8'));
const m = load('assets.json');
const chess = load('chess.json');

function manifestUrls(obj, out = new Set()) {
  if (typeof obj === 'string' && obj.startsWith('/assets/')) out.add(obj);
  else if (obj && typeof obj === 'object') for (const v of Object.values(obj)) manifestUrls(v, out);
  return out;
}
const ALL = manifestUrls(m);
const inManifest = (u) => u == null || ALL.has(u);

describe('assetUrls', () => {
  test('every visible chess (normal + golden) has avatar, portrait and skill icon', () => {
    let n = 0;
    for (const c of Object.values(chess)) {
      if (!c.charId || c.isDiy) continue;
      // The plugin-only act3 operators (承曦格雷伊 / 霍尔海雅 / 云迹 / 逻各斯) draw from the local manifest; the web
      // manifest only carries the default roster's art. The room that switches the boost on composes the local layer.
      if (!c.visible && !m.chars[c.charId]) continue;
      const a = chessAvatarUrl(m, c);
      const p = chessPortraitUrl(m, c);
      assert.ok(a && inManifest(a), `avatar ${c.chessId}`);
      assert.ok(p && inManifest(p), `portrait ${c.chessId}`);
      assert.ok(inManifest(skillIconUrl(m, c)), `skill ${c.chessId}`);
      assert.ok(inManifest(profIconUrl(m, c.profession)));
      assert.ok(inManifest(subProfIconUrl(m, c)));
      n++;
    }
    assert.ok(n >= 200);
    const golden = Object.values(chess).find((c) => c.isGolden && m.chars[c.charId]?.avatarE2);
    assert.equal(chessAvatarUrl(m, golden), m.chars[golden.charId].avatarE2, 'golden uses E2 art');
  });
  test('bonds, bands, items, enemies, tokens, factions, titles, effects', () => {
    for (const id of Object.keys(load('bonds.json'))) assert.ok(bondIconUrl(m, id), id);
    for (const id of Object.keys(load('bands.json'))) assert.ok(bandIconUrl(m, id), id);
    for (const it of Object.values(load('items.json'))) assert.ok(inManifest(itemIconUrl(m, it)), it.id);
    assert.ok(itemIconUrl(m, Object.values(load('items.json'))[0]));
    const enemies = load('enemies.json');
    let found = 0;
    for (const k of Object.keys(enemies)) { const u = enemyIconUrl(m, k); assert.ok(inManifest(u), k); if (u) found++; }
    assert.ok(found > Object.keys(enemies).length * 0.9);
    for (const t of Object.values(load('factions.json').types)) assert.ok(factionIconUrl(m, t.icon), t.type);
    for (const t of load('config.json').titles) assert.ok(titleIconUrl(m, t.picId), t.id);
    assert.ok(tokenAvatarUrl(m, 'token_10028_vigil_wolf'));
    assert.ok(effectIconUrl(m, { iconKind: 'team' }));
    assert.ok(effectIconUrl(m, { iconKind: 'choice' }));
    assert.ok(effectIconUrl(m, { iconKind: 'band', iconId: 'band_bldsk' }));
    assert.ok(effectIconUrl(m, { iconKind: 'garrison' }));
    assert.equal(effectIconUrl(m, { iconKind: 'x' }), null);
    assert.ok(uiUrl(m, 'hudPanel/icon_hp'));
  });
  test('missing manifest / ids ⇒ null, never throws', () => {
    for (const fn of [chessAvatarUrl, chessPortraitUrl, skillIconUrl, subProfIconUrl, itemIconUrl]) {
      assert.equal(fn(null, null), null);
      assert.equal(fn(m, { assets: {} }) ?? null, fn === skillIconUrl ? uiUrl(m, 'skillIcon/empty') : null);
    }
    assert.equal(bondIconUrl(m, 'nope'), null);
    assert.equal(bandIconUrl(null, 'band_bldsk'), null);
    assert.equal(enemyIconUrl(m, 'enemy_nope'), null);
    assert.equal(profIconUrl(m, 'NOPE'), null);
    assert.equal(uiUrl(undefined, 'x'), null);
    assert.equal(tokenAvatarUrl(m, null), null);
    assert.equal(seatArtUrl(null, 'char_003_kalts'), null);
    assert.equal(seatArtUrl(m, null), null);
  });
  test('seatArtUrl: the default full body, a core skin key, and the portrait fallback', () => {
    const fake = { chars: { char_x: {
      illust: '/assets/i.webp', portrait: '/assets/p.png', portraitE2: '/assets/p2.png',
      skins: { 'char_x@skin#1': { illust: '/skins/s.webp' } },
    } } };
    assert.equal(seatArtUrl(fake, 'char_x'), '/assets/i.webp');
    assert.equal(seatArtUrl(fake, 'char_x@skin#1'), '/skins/s.webp');
    assert.equal(seatArtUrl(fake, 'char_x@missing'), '/assets/i.webp', 'an unknown skin falls back to the default art');
    assert.equal(seatArtUrl({ chars: { char_y: { portrait: '/p.png', portraitE2: '/p2.png' } } }, 'char_y'), '/p2.png');
    assert.equal(seatArtUrl({ chars: { char_z: { portrait: '/p.png' } } }, 'char_z'), '/p.png');
    assert.equal(seatArtUrl(fake, 'char_nope'), null);
  });
  test('avatarUrl: an uploaded file, an operator charId, and nothing else', () => {
    const file = `${'ab'.repeat(16)}.webp`;
    assert.equal(avatarUrl(file), `/avatar/${file}`);
    assert.equal(avatarUrl('char_003_kalts', m), m.chars.char_003_kalts.avatarE2 || m.chars.char_003_kalts.avatar);
    assert.equal(avatarUrl('char_003_kalts', null), null, 'the charId form needs the manifest');
    assert.equal(avatarUrl('not-an-avatar'), null);
    assert.equal(avatarUrl(null), null);
  });
  test('enemy icons fall back to the local client manifest', () => {
    data.setContent({
      id: 'local-enemy-icon-test',
      values: { local: { groups: { 'enemy/icon': { enemy_1064_snsbr: { path: '/assets/local/enemy/icon/enemy_1064_snsbr.png' } } } } },
    });
    try {
      assert.equal(enemyIconUrl({}, 'enemy_1064_snsbr'), '/assets/local/enemy/icon/enemy_1064_snsbr.png');
      assert.equal(enemyIconUrl({}, 'enemy_1064_snsbr_2'), '/assets/local/enemy/icon/enemy_1064_snsbr.png', 'a variant falls back to its base');
    } finally {
      data.setContent(null);
    }
  });
  test('operator avatars / portraits fall back to the local client manifest', () => {
    data.setContent({
      id: 'local-char-art-test',
      values: { local: { groups: {
        'char/avatar/char_new': { char_new: { path: '/assets/local/char/avatar/char_new/char_new.png' }, char_new_2: { path: '/assets/local/char/avatar/char_new/char_new_2.png' } },
        // 规程's 医疗阿米娅: the client ships only her E2 avatar
        'char/avatar/char_e2only': { char_e2only_2: { path: '/assets/local/char/avatar/char_e2only/char_e2only_2.png' } },
        'char/portrait/char_new': { char_new_1: { path: '/assets/local/char/portrait/char_new/char_new_1.png' }, char_new_2: { path: '/assets/local/char/portrait/char_new/char_new_2.png' } },
      } } },
    });
    try {
      assert.equal(chessAvatarUrl({}, { charId: 'char_new' }), '/assets/local/char/avatar/char_new/char_new.png');
      assert.equal(chessAvatarUrl({}, { charId: 'char_new', isGolden: true }), '/assets/local/char/avatar/char_new/char_new_2.png');
      assert.equal(chessAvatarUrl({}, { charId: 'char_e2only' }), '/assets/local/char/avatar/char_e2only/char_e2only_2.png', 'a form with only E2 art uses it');
      assert.equal(chessPortraitUrl({}, { charId: 'char_new' }), '/assets/local/char/portrait/char_new/char_new_1.png');
      assert.equal(chessPortraitUrl({}, { charId: 'char_new', isGolden: true }), '/assets/local/char/portrait/char_new/char_new_2.png');
    } finally {
      data.setContent(null);
    }
  });
  test('skill icons fall back to the local client manifest', () => {
    data.setContent({
      id: 'local-skill-icon-test',
      values: { local: { groups: { 'skill/skchr_new_1': { skchr_new_1: { path: '/assets/local/skill/skchr_new_1/skchr_new_1.png' } } } } },
    });
    try {
      assert.equal(skillIconUrl({}, { skill: { iconId: 'skchr_new_1' } }), '/assets/local/skill/skchr_new_1/skchr_new_1.png');
      assert.equal(skillRecordIconUrl({}, { iconId: 'skchr_new_1' }), '/assets/local/skill/skchr_new_1/skchr_new_1.png');
      assert.equal(skillRecordIconUrl({}, { iconId: 'skchr_new_1' }, { empty: false }), '/assets/local/skill/skchr_new_1/skchr_new_1.png');
    } finally {
      data.setContent(null);
    }
  });
  test('loadout skill icons fall back to the local client manifest and prefer manifest icons', () => {
  data.setContent({
    id: 'loadout-local-skill-icon-test',
    values: { local: { groups: { 'skill/skchr_new_1': { skchr_new_1: { path: '/assets/local/skill/skchr_new_1/skchr_new_1.png' } } } } },
  });
  try {
    for (const fn of [classicSkillIconOf, deckSkillIconOf]) {
      assert.equal(fn({}, { iconId: 'skchr_new_1', skillId: 'skchr_new_1' }), '/assets/local/skill/skchr_new_1/skchr_new_1.png');
      assert.equal(fn({}, { skillId: 'skchr_new_1' }), '/assets/local/skill/skchr_new_1/skchr_new_1.png');
      assert.equal(
        fn({ skills: { skchr_new_1: '/assets/skill/skchr_new_1.png' }, skillsById: {} }, { iconId: 'skchr_new_1', skillId: 'skchr_new_1' }),
        '/assets/skill/skchr_new_1.png',
      );
      assert.equal(
        fn({ skills: { skchr_alias_1: '/assets/skill/skchr_alias_1.png' }, skillsById: { skchr_new_1: 'skchr_alias_1' } }, { skillId: 'skchr_new_1' }),
        '/assets/skill/skchr_alias_1.png',
      );
    }
  } finally {
    data.setContent(null);
  }
});

test('band / bond / item icons fall back to the local client manifest', () => {
    data.setContent({
      id: 'local-icon-test',
      values: { local: { groups: {
        'band/band_dance': { band_dance: { path: '/assets/local/band/band_dance/band_dance.png' } },
        'bond/ursusShip': { ursusShip: { path: '/assets/local/bond/ursusShip/ursusShip.png' } },
        'item/trap_1126_acarm126': { trap_1126_acarm126: { path: '/assets/local/item/trap_1126_acarm126/trap_1126_acarm126.png' } },
      } } },
    });
    try {
      assert.equal(bandIconUrl({}, 'band_dance'), '/assets/local/band/band_dance/band_dance.png');
      assert.equal(bondIconUrl({}, 'ursusShip'), '/assets/local/bond/ursusShip/ursusShip.png');
      assert.equal(itemIconUrl({}, 'trap_1126_acarm126'), '/assets/local/item/trap_1126_acarm126/trap_1126_acarm126.png');
      assert.equal(itemIconUrl({}, { iconId: 'trap_1126_acarm126', id: 'chess_item_1_06_e_a' }), '/assets/local/item/trap_1126_acarm126/trap_1126_acarm126.png');
    } finally {
      data.setContent(null);
    }
  });
});

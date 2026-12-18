// test/ui/protocol-boot.test.js — the battle-entry loading screen's chibi selection:
// chosen account skins win, otherwise a deterministic random operator from the player's activated bonds.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { selectBootChibis, bootMinions } from '../../public/js/ui/protocolBoot.js';
import { spineEntry } from '../../public/js/assets.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

function spine(id) {
  return { skel: `/assets/${id}.skel`, atlas: `/assets/${id}.atlas`, textures: [`/assets/${id}.png`], anims: { idle: 'Idle' } };
}

function assets() {
  return {
    chars: {
      char_skin: { spine: { front: spine('base_skin') }, skins: { outfit: { spine: { front: spine('outfit') } } } },
      char_a: { spine: { front: spine('a') } },
      char_b: { spine: { front: spine('b') } },
      char_c: { spine: { front: spine('c') } },
      char_d: { spine: { front: spine('d') } },
    },
    tokens: {},
    enemies: {},
  };
}

const chess = {
  chess_a: { chessId: 'chess_a', charId: 'char_a' },
  chess_b: { chessId: 'chess_b', charId: 'char_b' },
  chess_c: { chessId: 'chess_c', charId: 'char_c' },
  chess_d: { chessId: 'chess_d', charId: 'char_d' },
};
const bonds = {
  bond_a: { bondId: 'bond_a', visibleMembers: ['chess_a', 'chess_b'], members: ['chess_a', 'chess_b'] },
  bond_off: { bondId: 'bond_off', visibleMembers: ['chess_c'], members: ['chess_c'] },
};

test('selectBootChibis: a chosen playable skin wins and uses the skin Spine', () => {
  const out = selectBootChibis([{ playerId: 'p1', skins: { char_skin: 'outfit' }, bonds: [{ bondId: 'bond_a', active: true, tier: 2, layers: 3 }] }], {
    assets: assets(), bonds, chess, spine: spineEntry, seed: 's',
  });
  assert.equal(out[0].charId, 'char_skin');
  assert.equal(out[0].skinId, 'outfit');
  assert.equal(out[0].entry.skel, '/assets/outfit.skel');
  assert.equal(out[0].source, 'skin');
});

test('selectBootChibis: without a chosen skin it picks deterministically from activated bonds', () => {
  const opts = {
    assets: assets(), bonds, chess, spine: spineEntry, seed: 'match-1',
  };
  const players = [{ playerId: 'p1', bonds: [{ bondId: 'bond_a', active: true, tier: 1, layers: 0 }, { bondId: 'bond_off', active: false, tier: 0, layers: 0 }] }];
  const a = selectBootChibis(players, opts);
  const b = selectBootChibis(players, opts);
  assert.deepEqual(a, b, 'same seed and player pick the same operator');
  assert.ok(['char_a', 'char_b'].includes(a[0].charId), 'must come from the activated bond, never the inactive one');
  assert.equal(a[0].source, 'bond');
});

test('selectBootChibis: no usable activated bond falls back to the visible roster', () => {
  const out = selectBootChibis([{ playerId: 'p1', bonds: [{ bondId: 'bond_off', active: false, tier: 0, layers: 0 }] }], {
    assets: assets(), bonds, chess, spine: spineEntry, seed: 'fallback',
  });
  assert.ok(['char_a', 'char_b', 'char_c', 'char_d'].includes(out[0].charId));
  assert.equal(out[0].source, 'roster');
});

test('selectBootChibis: four players get distinct chibis and local skins apply to self only', () => {
  const out = selectBootChibis([
    { playerId: 'p1', bonds: [{ bondId: 'bond_a', active: true, tier: 1, layers: 0 }] },
    { playerId: 'p2', bonds: [{ bondId: 'bond_a', active: true, tier: 1, layers: 0 }] },
    { playerId: 'p3', bonds: [{ bondId: 'bond_a', active: true, tier: 1, layers: 0 }] },
    { playerId: 'p4', bonds: [{ bondId: 'bond_a', active: true, tier: 1, layers: 0 }] },
  ], {
    myId: 'p1', assets: assets(), bonds, chess, localSkins: { char_skin: 'outfit' }, spine: spineEntry, seed: 'four',
  });
  assert.equal(out[0].charId, 'char_skin');
  assert.equal(out[0].skinId, 'outfit');
  const ids = out.map((x) => x.charId);
  assert.equal(new Set(ids).size, 4, `operators must not repeat: ${ids.join(', ')}`);
});

test('protocol boot: official name-card / Spine layers and local-manifest Spine option stay wired', () => {
  const js = readFileSync(path.join(ROOT, 'public/js/ui/protocolBoot.js'), 'utf8');
  assert.match(js, /class="pboot__players"/);
  assert.match(js, /class="pboot__enemies"/);
  assert.match(js, /class="pboot__fx"/);
  assert.match(js, /ensurePixi\(\)/);
  assert.match(js, /Math\.max\(1, Number\(globalThis\.devicePixelRatio\) \|\| 1\)/);
  assert.match(js, /resolution: dpr/);
  assert.match(js, /await import\('\.\.\/assets\.js'\)/);
  assert.match(js, /const spineFn = assetsMod\.spineEntry/);
  assert.match(js, /spineOf\(m, charId, skinId, local, spine\)/);
  assert.doesNotMatch(js, /^import .* from '\.\.\/assets\.js';/m);
  assert.match(js, /data\.get\('local'\)/);
  assert.match(js, /bootBossEntry\(pub, assets, local, spineFn\)/);
  const css = readFileSync(path.join(ROOT, 'public/css/screens/protocol-boot.css'), 'utf8');
  assert.match(css, /\.pboot \.pboot__players/);
  assert.match(css, /\.pboot \.pboot__enemies/);
  assert.match(css, /\.pboot__schematic/);
});

test('bootMinions: picks deterministic valid pool enemies for active factions', () => {
  const entry = (key) => ({ skel: `/e/${key}.skel`, atlas: `/e/${key}.atlas`, textures: [`/e/${key}.png`], anims: { idle: 'Idle' } });
  const assets = { chars: {}, enemies: { enemy_ok: { spine: entry('enemy_ok') }, enemy_t: { spine: entry('enemy_t') } }, tokens: {} };
  const spine = (m, id) => (m.enemies?.[id]?.spine || null);
  const types = {
    FLY: { pool: ['enemy_bad', 'enemy_ok'] },
    TIMES: { pool: ['enemy_t'] },
    ELEMENT: { pool: ['enemy_bad'] },
    REFLECTION: { pool: ['enemy_t', 'enemy_ok'] },
  };
  const pub = { factions: ['FLY', 'TIMES', 'ELEMENT', 'REFLECTION'], stageId: 's', modeId: 'm' };
  const a = bootMinions(pub, assets, null, spine, types);
  const b = bootMinions(pub, assets, null, spine, types);
  assert.deepEqual(a.map((x) => x.key), b.map((x) => x.key));
  assert.deepEqual(a.map((x) => x.key), ['enemy_ok', 'enemy_t']);
  assert.equal(a[0].entry.skel, '/e/enemy_ok.skel');
});

test('battle entry layout: chibi and enemy slots fit inside the 1920x1080 stage with minions', () => {
  const js = readFileSync(path.join(ROOT, 'public/js/ui/protocolBoot.js'), 'utf8');
  let slots = 0;
  for (const m of js.matchAll(/\{ cx: (\d+), bottom: (\d+), w: (\d+), h: (\d+) \}/g)) {
    slots += 1;
    const [, cx, bottom, w, h] = m.map(Number);
    assert.ok(bottom <= 1080, `bottom ${bottom} inside stage`);
    assert.ok(cx - w / 2 >= 0 && cx + w / 2 <= 1920, `slot ${cx},${w} inside stage width`);
    assert.ok(bottom - h >= 0, `slot top ${bottom - h} inside stage height`);
  }
  assert.ok(slots >= 8, 'chibi + boss + minion slots found');
  assert.match(js, /ENEMY_BOSS_SLOT/);
  assert.match(js, /MINION_SLOTS/);
  assert.match(js, /export function bootMinions\(/);
  assert.match(js, /const minions = bootMinions\(/);
  // Height-driven slots: operators and minions share one target height; the boss is only modestly larger.
  const listOf = (name) => {
    const m = js.match(new RegExp(`const ${name} = \\[([\\s\\S]*?)\\];`));
    assert.ok(m, `${name} list`);
    return [...m[1].matchAll(/\{ cx: (\d+), bottom: (\d+), w: (\d+), h: (\d+) \}/g)].map((x) => ({ cx: Number(x[1]), bottom: Number(x[2]), w: Number(x[3]), h: Number(x[4]) }));
  };
  const chibis = listOf('CHIBI_SLOTS');
  const minions = listOf('MINION_SLOTS');
  const bossM = js.match(/const ENEMY_BOSS_SLOT = \{ cx: (\d+), bottom: (\d+), w: (\d+), h: (\d+) \};/);
  assert.ok(bossM, 'ENEMY_BOSS_SLOT');
  const boss = { cx: Number(bossM[1]), bottom: Number(bossM[2]), w: Number(bossM[3]), h: Number(bossM[4]) };
  assert.equal(chibis.length, 4);
  assert.equal(minions.length, 3);
  for (const s of [...chibis, ...minions]) {
    assert.equal(s.h, chibis[0].h, 'minions and operators share one target height');
  }
  for (const m of minions) assert.ok(m.w >= chibis[0].w, 'minions get a wider cap for their wider shapes');
  assert.ok(boss.h > chibis[0].h && boss.w > chibis[0].w, 'boss is larger than operators/minions');
  assert.ok(boss.h < chibis[0].h * 1.6 && boss.w < chibis[0].w * 1.5, 'boss stays only a bit larger');
  assert.ok(Math.max(...minions.map((m) => m.cx)) < boss.cx, 'minions sit left of the boss');
  assert.ok(boss.bottom < chibis[0].bottom, 'boss is lifted above the connect readout');
});

test('battle entry middle scene uses the official rhodes schematic without CSS masks', () => {
  const js = readFileSync(path.join(ROOT, 'public/js/ui/protocolBoot.js'), 'utf8');
  const css = readFileSync(path.join(ROOT, 'public/css/screens/protocol-boot.css'), 'utf8');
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
  assert.match(css, /\.pboot \.pboot__conn \{[^}]*top: calc\(1024 \* var\(--px\)\)/);
  assert.doesNotMatch(css, /hue-rotate\(26deg\)/);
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
  assert.doesNotMatch(css, /\.pboot \.pboot__shipimg, \.pboot \.pboot__schematic \{[^}]*drop-shadow/);
  assert.match(css, /\.pboot \.pboot__shipimg, \.pboot \.pboot__schematic \{[^}]*filter: brightness\(1\.08\)/);
});

test('protocol boot: self chibi keeps its seat and falls back when a chosen skin fails', () => {
  const js = readFileSync(path.join(ROOT, 'public/js/ui/protocolBoot.js'), 'utf8');
  assert.doesNotMatch(js, /selectBootChibis\(players, \{[^}]*\bpriv\b/);
  assert.match(js, /selectBootChibis\(players, \{ myId, pub, assets, local, localSkins, spine: spineFn \}\)/);
  assert.match(js, /const slot = CHIBI_SLOTS\[i\] \|\| CHIBI_SLOTS\[0\]/);
  assert.match(js, /const fallback = c\.charId \? spineOf\(assets, c\.charId, null, local, spineFn\) : null/);
  assert.match(js, /spec\.fallback\.skel !== spec\.entry\.skel/);
  assert.match(js, /buildSpine\(await assetsMod\.loadSpineData\(spec\.fallback\), spec\)/);
});

test('protocol boot: room creation and match data warm Spine models asynchronously', async () => {
  const js = readFileSync(path.join(ROOT, 'public/js/ui/protocolBoot.js'), 'utf8');
  const main = readFileSync(path.join(ROOT, 'public/js/main.js'), 'utf8');
  const game = readFileSync(path.join(ROOT, 'public/js/screens/game.js'), 'utf8');
  assert.match(js, /export function warmBootSpines\(pub = null, players = null, myId = null\)/);
  assert.match(js, /function bootWarmEntries\(/);
  assert.match(js, /function bootWarmRun\(/);
  assert.match(js, /await import\('\.\.\/assets\.js'\)/);
  assert.match(js, /assetsMod\.loadSpineData\(entry\)/);
  assert.match(main, /data\.loadAll\(GAME_FILES\)[\s\S]{0,220}warmBootSpines\?\.\(\)/);
  assert.match(game, /warmBootSpines\(pub, sortedPlayers\(pub\), myId\)/);
  const { warmBootSpines } = await import('../../public/js/ui/protocolBoot.js');
  assert.equal(await warmBootSpines(), false, 'no-op outside the browser');
});

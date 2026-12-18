// test/ui/protocol-boot.test.js — the battle-entry loading screen's chibi selection:
// chosen account skins win, otherwise a deterministic random operator from the player's activated bonds.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { selectBootChibis } from '../../public/js/ui/protocolBoot.js';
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

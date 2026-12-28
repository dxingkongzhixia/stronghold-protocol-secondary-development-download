// AlphaArk fork training data: native 36x55 规程 stages/waves → standard 19x21 staging data.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  ALPHAARK_VERSION_SLUG, REPO_ROOT,
  convertForkStage, convertForkStages, convertForkWave, convertForkWaves, convertVersionData,
} from '../../training/tools/fork-data.mjs';
import {
  ACT2_CURRICULA, FORK_REWARD, FORK_REWARD_ACT2, STAGING_KEY_FILES, TRAINING_PROFILE, assertStagingFresh,
  assertTrainingProfile, normalizeSimdata, alphaarkForkEnv, stageAct2Data, stageDiyPool, stagingDataIssues,
  stagingKeyFileDrift, versionInfo,
} from '../../training/tools/fork-training.mjs';
import { MODEL_MANIFEST, manifestSumsText, verifyModels } from '../../training/tools/models.mjs';
import { PROFILES, PROFILE_LIST } from '../../training/tools/profiles.mjs';
import * as legacyForkData from '../../tools/alphaark/fork-data.mjs';
import * as legacyForkTraining from '../../tools/alphaark/fork-training.mjs';
import * as legacyAct2Teacher from '../../tools/alphaark/act2-teacher.mjs';
import { checkLoadout } from '../../shared/protocol.js';

const VDIR = path.join(REPO_ROOT, 'data', 'versions', ALPHAARK_VERSION_SLUG);
const rawStages = JSON.parse(fs.readFileSync(path.join(VDIR, 'stages.json'), 'utf8'));
const rawWaves = JSON.parse(fs.readFileSync(path.join(VDIR, 'waves.json'), 'utf8'));

const M04_ROWS = [
  'AAAAAAAAAA#AAAAAAAAAA',
  '###IBBBBB###BBBBBI###',
  '##Err###rrOrr###rrE##',
  '###brrirrfffrrirrb###',
  '###brrirrfffrrirrb###',
  '###br###rfOfr###rb###',
  '#####################',
  'AAAAAAAAAA###########',
  '####BBBBB############',
  '##Err###rrSrr###rrS##',
  '###brrirrf#brrirrf###',
  '###brrirrf#brrirrf###',
  '###br###rfSbr###rfS##',
  'XXXXXXXXXXXXXXXXXXXXX',
  '#######fffffff#######',
  '#######Sffffff#######',
  '#######ppppppp#######',
  '#######fffffff#######',
  '#######Sffffff#######',
];

const in19x21 = ([r, c]) => Number.isInteger(r) && Number.isInteger(c) && r >= 0 && r < 19 && c >= 0 && c < 21;

test('m04 stage converts to the canonical 19x21 board, devices, mapChars and deployTiles', () => {
  const s = convertForkStage('act3autochess_m04', rawStages.act3autochess_m04);
  assert.deepEqual(s.size, [19, 21]);
  assert.deepEqual(s.rows, M04_ROWS);
  for (const k of ['layout', 'overviewRect', 'battleRects', 'regionSchema', 'regions', 'arena']) assert.equal(k in s, false, k);

  // devices: sub_02 (normal field) first, then sub_03 left (boss + preview); the other 24 copies are dropped.
  assert.equal(s.devices.length, 16);
  assert.deepEqual(s.devices[0].pos, [12, 3]);
  assert.deepEqual(s.devices[0].rangeTiles, [[12, 3]]);
  assert.deepEqual(s.devices.slice(0, 8).map((d) => d.pos), [[12, 3], [12, 4], [12, 8], [12, 11], [12, 12], [12, 16], [13, 8], [13, 16]]);
  assert.deepEqual(s.devices.slice(8).map((d) => d.pos), [[6, 8], [6, 12], [5, 3], [5, 4], [5, 8], [5, 17], [5, 16], [5, 12]]);
  assert.equal(s.devices.some((d) => d.pos[0] === 34 || d.pos[1] === 37), false, 'native copies stay out');

  // mapChars: 8 canonical entries, upstream order.
  assert.deepEqual(s.mapChars.map((m) => [m.key, m.alias, m.pos, m.dir]), [
    ['char_605_cmedic', 'char_605_cmedic#1', [10, 2], 'RIGHT'],
    ['char_605_cmedic', 'char_605_cmedic#2_multi_only', [10, 10], 'RIGHT'],
    ['char_613_acmedc', 'char_613_acmedc#1', [10, 2], 'RIGHT'],
    ['char_613_acmedc', 'char_613_acmedc#2_multi_only', [10, 10], 'RIGHT'],
    ['char_605_cmedic', 'char_605_cmedic#3', [3, 2], 'RIGHT'],
    ['char_605_cmedic', 'char_605_cmedic#4_multi_only', [3, 18], 'LEFT'],
    ['char_613_acmedc', 'char_613_acmedc#3', [3, 2], 'RIGHT'],
    ['char_613_acmedc', 'char_613_acmedc#4_multi_only', [3, 18], 'LEFT'],
  ]);

  // deployTiles: normal +7 rows, bossLeft -7/-17, bossRight mirrors bossLeft; fork rangedOnly/values preserved.
  assert.deepEqual(s.deployTiles.normal, {
    melee: [[9, 3], [9, 4], [9, 8], [9, 9], [10, 3], [10, 4], [10, 5], [10, 6], [10, 7], [10, 8], [11, 3], [11, 4], [11, 5], [11, 6], [11, 7], [11, 8]],
    rangedOnly: [],
    changedByDevices: [[12, 3], [12, 4], [12, 8]],
  });
  assert.deepEqual(s.deployTiles.bossLeft, {
    melee: [[2, 3], [2, 4], [2, 8], [2, 9], [3, 3], [3, 4], [3, 5], [3, 6], [3, 7], [3, 8], [4, 3], [4, 4], [4, 5], [4, 6], [4, 7], [4, 8]],
    rangedOnly: [],
    changedByDevices: [[5, 3], [5, 4], [5, 8]],
  });
  assert.deepEqual(s.deployTiles.bossRight, {
    melee: [[2, 11], [2, 12], [2, 16], [2, 17], [3, 12], [3, 13], [3, 14], [3, 15], [3, 16], [3, 17], [4, 12], [4, 13], [4, 14], [4, 15], [4, 16], [4, 17]],
    rangedOnly: [],
    changedByDevices: [[5, 12], [5, 16], [5, 17]],
  });

  assert.equal(Object.keys(s.groundPaths).length, 12);
  assert.equal(Object.keys(s.groundPathsWithDevices).length, 12);
  assert.ok(s.groundPaths['9,10->9,2']);
});

test('escaped stages center their 5x17 template in the 19x21 board', () => {
  const s = convertForkStage('act3autochess_escaped_single', rawStages.act3autochess_escaped_single);
  assert.deepEqual(s.size, [19, 21]);
  assert.equal(s.rows.length, 19);
  for (let r = 0; r < 19; r++) assert.equal(s.rows[r].length, 21, `row ${r}`);
  assert.equal(s.rows[9], '##ErrrrrrrSrrrrrrrS##');
  assert.equal(s.rows[10], '###rrrrrrr#rrrrrrr###');
  assert.equal(s.rows[11], '###rrrrrrr#rrrrrrr###');
  assert.equal(s.rows[12], '###rrrrrrrSrrrrrrrS##');
  for (const r of [0, 8, 13, 18]) assert.equal(s.rows[r], '#'.repeat(21));
  assert.equal(s.devices.length, 0);
  assert.deepEqual(Object.keys(s.groundPaths), Object.keys(s.groundPathsWithDevices));
  assert.equal(s.deployTiles.normal.melee.length, 28);
  assert.deepEqual(s.deployTiles.normal.melee[0], [9, 3]);
  assert.deepEqual(s.deployTiles.bossLeft, { melee: [], rangedOnly: [], changedByDevices: [] });
  assert.deepEqual(s.deployTiles.bossRight, { melee: [], rangedOnly: [], changedByDevices: [] });
});

test('all stages stay inside the standard board and keep their own legend', () => {
  const all = convertForkStages(rawStages);
  assert.equal(Object.keys(all).length, 12);
  for (const [id, s] of Object.entries(all)) {
    assert.equal(s.rows.length, 19, id);
    for (const [r, row] of s.rows.entries()) {
      assert.equal(row.length, 21, `${id} row ${r}`);
      for (const ch of row) assert.ok(Object.hasOwn(s.tiles, ch), `${id}: glyph ${ch} missing from tiles`);
    }
    for (const field of ['normal', 'bossLeft', 'bossRight']) {
      for (const list of Object.values(s.deployTiles[field])) for (const p of list) assert.ok(in19x21(p), `${id} ${field} ${p}`);
    }
    for (const d of s.devices) {
      assert.ok(in19x21(d.pos), `${id} device ${d.alias || d.key}`);
      for (const t of d.rangeTiles || []) assert.ok(in19x21(t), `${id} rangeTiles ${t}`);
    }
    for (const m of s.mapChars || []) assert.ok(in19x21(m.pos), `${id} mapChar ${m.alias}`);
    for (const [maps, paths] of [[s.groundPaths, 'groundPaths'], [s.groundPathsWithDevices, 'groundPathsWithDevices']]) {
      for (const [key, p] of Object.entries(maps)) assert.ok(Array.isArray(p) && p.length > 0, `${id} ${paths} ${key}`);
    }
  }
});

test('waves get standard coordinates, string motions and shifted devices; extra fork routes survive', () => {
  const tr = convertForkWave('act1autochess_tr01', rawWaves.act1autochess_tr01);
  assert.deepEqual(tr.routes[0].start, [9, 10]);
  assert.deepEqual(tr.routes[0].end, [9, 2]);
  assert.equal(tr.routes[0].motion, 'WALK');

  const normal = convertForkWave('act3autochess_01', rawWaves.act3autochess_01);
  assert.deepEqual(normal.routes[0].start, [9, 10]);
  assert.deepEqual(normal.routes[0].end, [9, 2]);

  const boss = convertForkWave('act3autochess_h07_04', rawWaves.act3autochess_h07_04);
  assert.equal(boss.routes.length, 37);
  assert.deepEqual(boss.routes[0], {
    motion: 'WALK', start: [2, 10], end: [1, 3], checkpoints: [[1, 17]],
    steps: [{ t: 'move', p: [1, 17] }, { t: 'disappear' }, { t: 'wait', s: 3 }, { t: 'appear', p: [5, 10] }],
  });
  assert.deepEqual(boss.devices, [
    { key: 'trap_039_dstnta', alias: 'trap_039_dstnta#1', pos: [5, 9], dir: 'UP', hidden: true },
    { key: 'trap_039_dstnta', alias: 'trap_039_dstnta#2', pos: [5, 11], dir: 'UP', hidden: true },
    { key: 'trap_039_dstnta', alias: 'trap_039_dstnta#3', pos: [3, 9], dir: 'UP', hidden: true },
    { key: 'trap_039_dstnta', alias: 'trap_039_dstnta#4', pos: [3, 11], dir: 'UP', hidden: true },
  ]);

  const waves = convertForkWaves(rawWaves);
  assert.equal(Object.keys(waves).length, Object.keys(rawWaves).length);
  for (const [id, w] of Object.entries(waves)) {
    assert.equal(w.routes.length, rawWaves[id].routes.length, `${id} route count`);
    assert.equal(w.extraRoutes.length, rawWaves[id].extraRoutes.length, `${id} extra route count`);
    for (const route of [...w.routes, ...w.extraRoutes]) {
      assert.ok(['WALK', 'FLY', 'E_NUM'].includes(route.motion), `${id} motion ${route.motion}`);
      assert.ok(in19x21(route.start), `${id} start ${route.start}`);
      assert.ok(in19x21(route.end), `${id} end ${route.end}`);
      for (const p of route.checkpoints || []) assert.ok(in19x21(p), `${id} checkpoint ${p}`);
      for (const st of route.steps || []) if (st.p) assert.ok(in19x21(st.p), `${id} step ${st.t} ${st.p}`);
    }
    for (const d of w.devices || []) {
      assert.ok(in19x21(d.pos), `${id} device pos ${d.pos}`);
      assert.equal(typeof d.dir, 'string', `${id} device dir`);
    }
  }
});

test('convertVersionData stages a converted copy and leaves the source untouched', async () => {
  const tmp = await fsp.mkdtemp(path.join(os.tmpdir(), 'sp-alphaark-data-'));
  try {
    const src = path.join(tmp, 'src');
    const dst = path.join(tmp, 'dst');
    await fsp.mkdir(path.join(src, 'i18n'), { recursive: true });
    const stages = { act3autochess_m04: rawStages.act3autochess_m04 };
    const waves = { act1autochess_tr01: rawWaves.act1autochess_tr01 };
    await fsp.writeFile(path.join(src, 'config.json'), '{"version":{"id":"act3autochess@V3_1_1"}}');
    await fsp.writeFile(path.join(src, 'stages.json'), JSON.stringify(stages));
    await fsp.writeFile(path.join(src, 'waves.json'), JSON.stringify(waves));
    await fsp.writeFile(path.join(src, 'i18n', 'zh.json'), '{"ok":1}');
    await convertVersionData(src, dst);
    assert.deepEqual(JSON.parse(await fsp.readFile(path.join(dst, 'stages.json'), 'utf8')).act3autochess_m04.rows, M04_ROWS);
    assert.equal(JSON.parse(await fsp.readFile(path.join(dst, 'waves.json'), 'utf8')).act1autochess_tr01.routes[0].start[0], 9);
    assert.equal(JSON.parse(await fsp.readFile(path.join(dst, 'i18n', 'zh.json'), 'utf8')).ok, 1);
    assert.deepEqual(JSON.parse(await fsp.readFile(path.join(src, 'stages.json'), 'utf8')), stages, 'source stays native');
  } finally {
    await fsp.rm(tmp, { recursive: true, force: true });
  }
});

test('normalizeSimdata keeps the complete fork content now that the Rust port implements it', async () => {
  const tmp = await fsp.mkdtemp(path.join(os.tmpdir(), 'sp-alphaark-norm-'));
  try {
    const root = path.join(tmp, 'alphaark');
    const ekits = path.join(root, 'engine', 'src', 'sim', 'content', 'ekits.rs');
    await fsp.mkdir(path.dirname(ekits), { recursive: true });
    await fsp.writeFile(ekits, 'const X: &[&str] = &["enemy_kit_a", "enemy_key"];\n');
    const p = path.join(tmp, 'simdata.json');
    await fsp.writeFile(p, JSON.stringify({
      chess: {
        a: { kitKey: 'chess_char_1027_greyy2_a' },
        b: { kitKey: 'chess_char_4231_clemnt_a' },
        c: { kitKey: 'char_1027_greyy2' },
      },
      game: {
        jsTables: { subProfessions: ['soulcaster', 'archer', 'watchman'] },
        tokenKitIds: ['token_10073_morphs_ghost', 'token_keep'],
      },
      enemies: {
        enemy_kit_a: { hasKit: true },
        enemy_kit_bad: { hasKit: true },
        enemy_kit_off: { hasKit: false },
      },
    }));
    const counts = normalizeSimdata(p, root);
    assert.deepEqual(counts, { changed: 0, droppedSubs: 0, droppedTokenKits: 0, droppedEnemyKits: 0 });
    const out = JSON.parse(await fsp.readFile(p, 'utf8'));
    assert.equal(out.chess.a.kitKey, 'chess_char_1027_greyy2_a');
    assert.equal(out.chess.b.kitKey, 'chess_char_4231_clemnt_a');
    assert.equal(out.chess.c.kitKey, 'char_1027_greyy2');
    assert.deepEqual(out.game.jsTables.subProfessions, ['soulcaster', 'archer', 'watchman']);
    assert.deepEqual(out.game.tokenKitIds, ['token_10073_morphs_ghost', 'token_keep']);
    assert.equal(out.enemies.enemy_kit_a.hasKit, true);
    assert.equal(out.enemies.enemy_kit_bad.hasKit, true);
    assert.equal(out.enemies.enemy_kit_off.hasKit, false);
  } finally {
    await fsp.rm(tmp, { recursive: true, force: true });
  }
});

test('alphaarkForkEnv points the Rust env and PPO at the staging data', () => {
  const P = { repo: 'R', tables: 'T', diy: 'D', diyPool: 'POOL', simdata: 'S', alphaarkRoot: 'A', runs: 'X' };
  const train = alphaarkForkEnv(P, { net: 'N', potential: 2 });
  assert.equal(train.SP_REPO, 'R');
  assert.equal(train.SH_TABLES, 'T');
  assert.equal(train.SH_DIY, 'D');
  assert.equal(train.SH_SIMDATA, 'S');
  assert.equal(train.SH_LOADOUT, path.join(REPO_ROOT, 'server', 'ai', 'alphaark', 'econ', 'versions', 'v3_1_1', 'loadout.json'));
  assert.equal(train.ECON_TABLES_DIR, path.join(REPO_ROOT, 'training', 'tables', 'versions', 'v3_1_1'));
  assert.equal(train.ECON_DIY_POOL, 'POOL');
  assert.equal(train.ECON_GPU_ROLL, '1', 'GPU rollouts are preferred when CUDA is available');
  assert.equal(train.ECON_BF16, '1', 'bf16 is preferred when CUDA is available');
  assert.equal(train.ECON_OVERLAP, '1', 'overlap the next CPU rollout with the CUDA update');
  assert.equal(train.ECON_EPOCHS, '3', 'GPU-heavy PPO gradient passes per rollout');
  assert.equal(train.ECON_UPD_FRAC, '0.5', 'GPU-heavy share of steps updated per epoch');
  assert.equal(train.ECON_VERSION, 'act3autochess@V3_1_1');
  assert.equal(train.ECON_DATA_DIR, path.join('R', 'data', 'versions', 'act3autochess-v3_1_1'));
  assert.equal(train.NET, 'N');
  assert.equal(train.ECON_POTENTIAL, '2');
  assert.equal(train.ECON_DIY, '1');
  assert.equal(train.SH_MAP_FEAT, '1');
  assert.equal(train.ECON_SH_ENV, train.SH_BIN);
  assert.equal(train.SH_ENEMY_BUFFS, '', 'empty: the Rust env reads the fork config mode enemyScale');
  assert.equal(train.SH_REAL_FIXES, '', 'fork JS is the source of truth: no Rust-only real-game fixes are enabled');
  assert.equal(train.SH_DEV_FIXES, 'haruka,mirror,mephis,jieyun,ursus', 'only dev fixes the fork JS natively implements are enabled');
  assert.equal(train.SH_OFFER_LOCK, '', 'JS cands.mjs does not gate the shop bar while an offer waits');
  assert.equal(train.SH_COCOON_FIX, '', 'JS refreshEvade keeps the 0.4.1 dodge refresh, not upstream #1094');
  assert.equal(train.SH_NO_AUTOSELL, '1', 'fork bot teacher has autosell off: a full hand stays full');
  assert.equal(train.ECON_OFFER_WAIT, '1', 'matches botAlphaArk OFFER_WAIT default');
  assert.equal(train.ECON_NO_ITEM_SELL, '1', 'matches botAlphaArk NO_ITEM_SELL default');
  assert.equal(train.ECON_ITEM_DESTROY, '0');
  assert.equal(train.SH_HC_BRANCH, 'random:2', 'training samples two hidden-core branches per game');
  assert.equal(train.SH_STAGE_W, 'm09:5,m12:5,m04:2');
  assert.equal(train.SH_ETYPE_W, 'REBORN:3,FLY:2,TIMES:2,INVISIBLE:1.5');
  assert.equal(train.SH_ITEM_W, 'chess_item_5_03_e_a:3');
  assert.equal(train.ECON_TRAIN_ONLY, 'SH_HC_BRANCH,SH_STAGE_W,SH_ETYPE_W,SH_ITEM_W');
  assert.equal(train.SH_ITEM_ROW, '1', 'regulation versions keep the 5-slot equipment row');
  assert.equal(train.ALPHAARK_PROFILE, TRAINING_PROFILE);
  for (const [k, v] of Object.entries(FORK_REWARD)) assert.equal(train[k], v, `fork reward profile ${k}`);
  assert.equal(train.ECON_REAL_TB_T0, undefined, 'regulation versions keep the linear time bonus');
  assert.equal(train.ECON_REAL_TB_FA_MAX, undefined);
  assert.equal(train.ECON_REAL_TB_HC_MAX, undefined);
  for (const k of ['SH_LITE', 'SH_TOK', 'SH_CORE_CHOICE', 'SH_BAN_W', 'ECON_GEN_SEARCH', 'SH_ENEMY_BLEND', 'ECON_GEN_LABEL_HARD']) assert.equal(train[k], undefined, k);
  const ev = alphaarkForkEnv(P, { net: 'N', evalMode: true });
  assert.equal(ev.SH_LITE, '1');
  assert.equal(ev.SH_CORE_CHOICE, 'model');
  assert.equal(ev.SH_ENEMY_BUFFS, '');
  assert.equal(ev.SH_REAL_FIXES, '', 'eval also disables Rust-only SH_REAL_FIXES');
  assert.equal(ev.SH_DEV_FIXES, 'haruka,mirror,mephis,jieyun,ursus');
  assert.equal(ev.SH_OFFER_LOCK, '');
  assert.equal(ev.SH_COCOON_FIX, '');
  for (const k of ['SH_STAGE_W', 'SH_ETYPE_W', 'SH_ITEM_W', 'ECON_TRAIN_ONLY']) assert.equal(ev[k], undefined, `eval clears ${k}`);
  assert.match(ev.SH_HC_BRANCH, /^boss_8:0\.1666667,/);
});

test('fork env disables Rust-only SH_REAL_FIXES across all versions, commands and inherited caller env', () => {
  for (const raw of [undefined, 'act3autochess@V3_1', 'act2autochess']) {
    const version = raw ? versionInfo({ version: raw }) : versionInfo({});
    const P = {
      repo: 'R', generated: path.join(os.tmpdir(), 'sp-alphaark-no-generated'), tables: 'T', diy: 'D', diyPool: 'POOL',
      simdata: 'S', alphaarkRoot: 'A', runs: 'X', version,
    };
    for (const evalMode of [false, true]) {
      const env = alphaarkForkEnv(P, { net: 'N', evalMode });
      assert.equal(env.SH_REAL_FIXES, '', `${version.id} evalMode=${evalMode} disables every Rust-only real fix`);
    }
  }
  const saved = process.env.SH_REAL_FIXES;
  try {
    process.env.SH_REAL_FIXES = 'all,-bossclock,-poolextra';
    const env = alphaarkForkEnv({ repo: 'R', tables: 'T', diy: 'D', diyPool: 'POOL', simdata: 'S', alphaarkRoot: 'A', runs: 'X' }, { net: 'N' });
    assert.equal(env.SH_REAL_FIXES, '', 'an inherited SH_REAL_FIXES value is overridden');
  } finally {
    if (saved === undefined) delete process.env.SH_REAL_FIXES; else process.env.SH_REAL_FIXES = saved;
  }
  const src = fs.readFileSync(path.join(REPO_ROOT, 'training', 'parity', 'battle-parity.mjs'), 'utf8');
  assert.match(src, /import \{ alphaarkForkEnv, versionInfo \} from '\.\.\/tools\/fork-training\.mjs'/);
  assert.match(src, /alphaarkForkEnv\(P, \{ evalMode: true \}\)/);
  assert.match(src, /SH_REAL_FIXES/);
});

test('fork env keeps Rust-only dev fixes, offer lock and cocoon fix off across versions and inherited caller env', () => {
  const DEV_FIXES = 'haruka,mirror,mephis,jieyun,ursus';
  const RUST_ONLY = ['child', 'thorns', 'turbo', 'comm', 'brass', 'silence', 'kada', 'captain', 'matrix', 'precision',
    'rampage', 'selfbind', 'punish', 'tumor', 'direct', 'spawner', 'bountyfoes', 'bossbounty', 'botr111', 'garrison',
    'mostbond', 'frozen', 'undying'];
  for (const raw of [undefined, 'act3autochess@V3_1', 'act2autochess']) {
    const version = raw ? versionInfo({ version: raw }) : versionInfo({});
    const P = {
      repo: 'R', generated: path.join(os.tmpdir(), 'sp-alphaark-no-generated'), tables: 'T', diy: 'D', diyPool: 'POOL',
      simdata: 'S', alphaarkRoot: 'A', runs: 'X', version,
    };
    for (const evalMode of [false, true]) {
      const env = alphaarkForkEnv(P, { net: 'N', evalMode });
      assert.equal(env.SH_DEV_FIXES, DEV_FIXES, `${version.id} evalMode=${evalMode}: only JS-native dev fixes`);
      assert.equal(env.SH_OFFER_LOCK, '', `${version.id} evalMode=${evalMode}: no Rust-only offer shop lock`);
      assert.equal(env.SH_COCOON_FIX, '', `${version.id} evalMode=${evalMode}: JS keeps the old cocoon dodge refresh`);
      assert.equal(env.SH_NO_AUTOSELL, '1');
      assert.equal(env.SH_REAL_FIXES, '');
      assert.equal(env.SH_LIVE_LAYERS, '');
      const active = env.SH_DEV_FIXES.split(',').filter(Boolean);
      assert.ok(active.length > 0 && !active.includes('all'));
      for (const flag of RUST_ONLY) assert.equal(active.includes(flag), false, `${flag} must stay off`);
    }
  }
  const saved = Object.fromEntries(['SH_DEV_FIXES', 'SH_OFFER_LOCK', 'SH_COCOON_FIX'].map((k) => [k, process.env[k]]));
  try {
    process.env.SH_DEV_FIXES = 'all';
    process.env.SH_OFFER_LOCK = '1';
    process.env.SH_COCOON_FIX = '1';
    const env = alphaarkForkEnv({ repo: 'R', tables: 'T', diy: 'D', diyPool: 'POOL', simdata: 'S', alphaarkRoot: 'A', runs: 'X' }, { net: 'N' });
    assert.equal(env.SH_DEV_FIXES, DEV_FIXES, 'inherited SH_DEV_FIXES=all is overridden');
    assert.equal(env.SH_OFFER_LOCK, '', 'inherited SH_OFFER_LOCK=1 is overridden');
    assert.equal(env.SH_COCOON_FIX, '', 'inherited SH_COCOON_FIX=1 is overridden');
  } finally {
    for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  }
});

test('SH_DEV_FIXES subset is backed by the fork JS implementations and excludes Rust-only patches', () => {
  const src = fs.readFileSync(path.join(REPO_ROOT, 'training', 'tools', 'fork-training.mjs'), 'utf8');
  const match = src.match(/SH_DEV_FIXES:\s*'([^']*)'/);
  assert.ok(match, 'alphaarkForkEnv declares SH_DEV_FIXES');
  const enabled = match[1].split(',').filter(Boolean);
  assert.deepEqual(enabled, ['haruka', 'mirror', 'mephis', 'jieyun', 'ursus']);
  // every enabled name exists in the Rust devfix table
  const devfix = fs.readFileSync(path.join(REPO_ROOT, 'training', 'engine', 'src', 'devfix.rs'), 'utf8');
  const names = devfix.match(/const NAMES: &\[&str\] = &\[([\s\S]*?)\];/);
  assert.ok(names, 'devfix NAMES table');
  const known = new Set([...names[1].matchAll(/"([a-z0-9]+)"/g)].map((m) => m[1]));
  for (const flag of enabled) assert.ok(known.has(flag), `Rust knows dev fix ${flag}`);
  // JS sources that implement the enabled fixes natively
  const js = (rel) => fs.readFileSync(path.join(REPO_ROOT, rel), 'utf8');
  const haruka = js('server/sim/content/kits/ops/op-haruka.js');
  assert.match(haruka, /c\.opts\?\.lifesteal/, 'haruka: S2 skips only lifesteal');
  assert.doesNotMatch(haruka, /c\.opts\?\.self\b/, 'haruka: ordinary self-heals splash');
  const caledo = js('server/sim/content/kits/ops/ver-caledo.js');
  assert.match(caledo, /caledo:mirror/);
  assert.match(caledo, /injury:\s*mirrorCut/);
  assert.match(caledo, /hpRegenRatio/);
  const morphs = js('server/sim/content/kits/ops/ver-morphs.js');
  assert.match(morphs, /const WAKE_RADIUS = 1\.0/);
  assert.match(morphs, /const NIGHTMARE_DURATION = 6/);
  const bdhkgt = js('server/sim/content/kits/ops/ver-bdhkgt.js');
  assert.match(bdhkgt, /wheelTile/);
  assert.match(bdhkgt, /bdhkgt:pierce/);
  assert.match(bdhkgt, /c\.move \|\| unit\.mem\.bdhkgtFirst/);
  const bonds = js('server/sim/content/bonds/regulation.js');
  assert.match(bonds, /if \(!reached\(battle, pid, id, num\(bb\.power_bond_char_cnt, 6\)\)\) return;/);
  // Rust-only switches that must not be enabled because the fork JS does not implement them
  const rust = (rel) => fs.readFileSync(path.join(REPO_ROOT, 'training', 'engine', 'src', rel), 'utf8');
  assert.match(js('server/sim/content/enemies/leaders.js'), /enemy_mdrock_s_1\[charge\]\.atk'\) \?\? 0\) \/ 6/);
  assert.doesNotMatch(js('server/sim/content/bonds/addon/battle.js'), /isRangedOp|placeOnRanged/);
  assert.match(rust('sim/content/bonds.rs'), /SH_DEV_FIXES=precision/);
  assert.match(rust('sim/content/regbosses.rs'), /SH_COCOON_FIX/);
  assert.doesNotMatch(js('server/sim/content/regulation-bosses.js'), /cocoonEvadeSteps/);
  assert.match(js('server/sim/content/regulation-bosses.js'), /Math\.floor\(\(1 - e\.hpRatio\) \/ ratio \+ 1e-9\)/);
});

test('SH_OFFER_LOCK stays off because JS cands has no shop gate, while offer wait and no-autosell match JS', () => {
  const candsJs = fs.readFileSync(path.join(REPO_ROOT, 'server', 'ai', 'alphaark', 'econ', 'full', 'cands.mjs'), 'utf8');
  assert.doesNotMatch(candsJs, /OFFER_LOCK|offerLock|shopOpen|shop_open/);
  const candsRs = fs.readFileSync(path.join(REPO_ROOT, 'training', 'engine', 'src', 'econ', 'cands.rs'), 'utf8');
  assert.match(candsRs, /fn offer_lock\(\)/);
  assert.match(candsRs, /let shop_open = !\(offer_lock\(\) && !self\.offers\.is_empty\(\)\)/);
  const teacher = fs.readFileSync(path.join(REPO_ROOT, 'server', 'match', 'botAlphaArk.js'), 'utf8');
  assert.match(teacher, /ECON_OFFER_WAIT:\s*'1'/);
  assert.match(teacher, /ECON_NO_ITEM_SELL:\s*'1'/);
  assert.match(teacher, /autosell:\s*!!opts\.autosell/);
  const envSrc = fs.readFileSync(path.join(REPO_ROOT, 'training', 'tools', 'fork-training.mjs'), 'utf8');
  assert.match(envSrc, /SH_OFFER_LOCK:\s*''/);
  assert.match(envSrc, /SH_NO_AUTOSELL:\s*'1'/);
  assert.match(envSrc, /ECON_OFFER_WAIT:\s*'1'/);
  assert.match(envSrc, /ECON_NO_ITEM_SELL:\s*'1'/);
});

test('alphaarkForkEnv uses the fork-localized V3_1 tables and loadout', () => {
  const version = versionInfo({ version: 'act3autochess@V3_1' });
  const P = { repo: 'R', tables: 'T', diy: 'D', diyPool: 'POOL', simdata: 'S', alphaarkRoot: 'A', runs: 'X', version };
  const env = alphaarkForkEnv(P, { net: 'N' });
  assert.equal(env.ECON_VERSION, 'act3autochess@v3_1', 'non-base lowercase tag reads econ/versions/v3_1/');
  assert.equal(env.SH_DATA_DIR, path.join('R', 'data', 'versions', 'act3autochess-v3_1'));
  assert.equal(env.ECON_DATA_DIR, path.join('R', 'data', 'versions', 'act3autochess-v3_1'));
  assert.equal(env.SH_LOADOUT, path.join(REPO_ROOT, 'server', 'ai', 'alphaark', 'econ', 'versions', 'v3_1', 'loadout.json'));
  assert.equal(env.ECON_DIY, '1', 'V3_1 has 选择自编 (CUSTOM_CHECK + backups.diy): training enables ECON_DIY like V3_1_1');
  assert.equal(env.SH_DIY, 'D');
  assert.equal(env.ECON_DIY_POOL, 'POOL');
  assert.equal(env.ECON_DIY_TIERS, '5');
  assert.equal(env.GENRS, '', 'no fine-tuned V3_1 placement generator staged: built-in layout');
  assert.equal(env.ECON_GEN_RS, '');
  assert.equal(env.ALPHAARK_PROFILE, 'vanilla:act3autochess@V3_1');
  assert.equal(assertTrainingProfile({ version: 'act3autochess@V3_1' }), 'vanilla:act3autochess@V3_1');
  const withGenrs = alphaarkForkEnv(P, { net: 'N', genrs: path.join(REPO_ROOT, 'placement-v3_1.genrs') });
  assert.equal(withGenrs.ECON_GEN_RS, path.join(REPO_ROOT, 'placement-v3_1.genrs'), 'a V3_1 export is accepted for V3_1');
  assert.equal(withGenrs.GENRS, withGenrs.ECON_GEN_RS);
  assert.equal(alphaarkForkEnv(P, { net: 'N', genrs: 'none' }).ECON_GEN_RS, '', 'built-in layout can be forced');
  assert.equal(env.ECON_TABLES_DIR, path.join(REPO_ROOT, 'training', 'tables', 'versions', 'v3_1'));
  const staged = { ...P, genrs: path.join(REPO_ROOT, 'training', '.runs', 'fork-v3_1', 'genrs', 'placement-v3_1.genrs') };
  assert.equal(alphaarkForkEnv(staged, { net: 'N' }).ECON_GEN_RS, fs.existsSync(staged.genrs) ? staged.genrs : '', 'staged fine-tuned V3_1 generator is picked up when present');
  const ev = alphaarkForkEnv(P, { net: 'N', evalMode: true });
  assert.equal(ev.SH_LITE, '1');
  assert.equal(ev.SH_LOADOUT, env.SH_LOADOUT);
});

test('alphaarkForkEnv uses act2-localized tables, curricula, loadout and placement generator', async () => {
  const tmp = await fsp.mkdtemp(path.join(os.tmpdir(), 'sp-alphaark-act2-env-'));
  try {
    const version = versionInfo({ version: 'act2autochess' });
    const act2Tables = path.join(REPO_ROOT, 'training', 'tables', 'versions', 'act2autochess');
    const P = {
      repo: 'R', generated: path.join(tmp, 'generated'), tables: 'T', simdata: 'S', alphaarkRoot: 'A', runs: 'X',
      version, genrs: path.join(tmp, 'genrs', 'placement-act2.genrs'),
    };
    const dataDir = path.join(REPO_ROOT, 'data');
    const stages = JSON.parse(fs.readFileSync(path.join(dataDir, 'stages.json'), 'utf8'));
    const items = JSON.parse(fs.readFileSync(path.join(dataDir, 'items.json'), 'utf8'));
    const factions = JSON.parse(fs.readFileSync(path.join(dataDir, 'factions.json'), 'utf8'));
    const env = alphaarkForkEnv(P, { net: 'N' });
    assert.equal(env.ECON_VERSION, 'act3autochess@V3_1');
    assert.equal(env.SH_DATA_DIR, path.join('R', 'data'));
    assert.equal(env.ECON_DATA_DIR, path.join('R', 'data'), 'Python data_dir follows the act2 data');
    assert.equal(env.SH_LOADOUT, path.join(act2Tables, 'loadout.json'));
    assert.equal(env.ECON_TABLES_DIR, act2Tables);
    assert.equal(env.ECON_DIY, '0');
    assert.equal(env.SH_DIY, '');
    assert.equal(env.ECON_DIY_POOL, '');
    assert.equal(env.ECON_DIY_TIERS, undefined);
    // act2 band: only band_amiya is both ported by the Rust env and offered by the act2 data; there is no act2 equivalent
    // of band_bonus (复奏, promote_char_extra_award), so the env never synthesizes a regulation band into act2.
    const bands = JSON.parse(fs.readFileSync(path.join(dataDir, 'bands.json'), 'utf8'));
    assert.ok(bands.band_amiya, 'act2 data offers band_amiya');
    assert.equal(bands.band_bonus, undefined, 'act2 data has no band_bonus');
    assert.equal(Object.values(bands).some((b) => (b.buffs || []).some((x) => x.key === 'promote_char_extra_award')), false,
      'no act2 band carries 复奏 promote_char_extra_award');
    assert.equal(env.ECON_BAND, 'band_amiya');
    for (const [k, v] of Object.entries(ACT2_CURRICULA)) assert.equal(env[k], v, `act2 curriculum ${k}`);
    assert.equal(env.SH_HC_BRANCH, 'random:3', 'act2 has three hidden cores: train on all of them');
    assert.equal(env.SH_STAGE_W, 'act2autochess_m01:1,act2autochess_m02:4,act2autochess_m03:4,act2autochess_m04:3');
    assert.equal(env.SH_ETYPE_W, 'REFLECTION:3,FLY:2,TIMES:2,INVISIBLE:1.5,ELEMENT:1,DOT:1');
    assert.equal(env.SH_ITEM_W, 'chess_item_5_05_e_a:3');
    assert.equal(env.ECON_TRAIN_ONLY, 'SH_HC_BRANCH,SH_STAGE_W,SH_ETYPE_W,SH_ITEM_W');
    for (const [k, v] of Object.entries(FORK_REWARD_ACT2)) assert.equal(env[k], v, `act2 reward profile ${k}`);
    // The profile must carry the reward that plan1/plan2 and align6..13 actually trained under (SURV3/FA20/HC50/TB_HC_MAX70);
    // before 2026-12-28 it still said SURV1/HC35/TB_HC_MAX50, so a train command without env overrides silently changed
    // the reward. Pin the values, not just profile == env, so a drift back fails here.
    assert.equal(FORK_REWARD_ACT2.ECON_REAL_SURV, '3', 'act2 survival weight');
    assert.equal(FORK_REWARD_ACT2.ECON_REAL_FA, '20', 'act2 Final Assault credit');
    assert.equal(FORK_REWARD_ACT2.ECON_REAL_HC, '50', 'act2 Hidden Core credit');
    assert.equal(FORK_REWARD_ACT2.ECON_REAL_TB_HC_MAX, '70', 'act2 Hidden Core time bonus cap');
    assert.equal(FORK_REWARD_ACT2.ECON_REAL_HID_GATE_MODE, 'hinge', 'act2 gate shaping uses the hinge curve');
    assert.equal(FORK_REWARD_ACT2.ECON_REAL_HID_GATE_W, '40');
    assert.equal(FORK_REWARD_ACT2.ECON_REAL_TB_MODE, 'inverse', 'act2 uses the no-cutoff inverse time bonus');
    assert.equal(FORK_REWARD_ACT2.ECON_REAL_TB_T0, '120');
    assert.equal(FORK_REWARD_ACT2.ECON_REAL_TB_FA_MAX, '30');
    assert.equal(FORK_REWARD_ACT2.ECON_REAL_HID_GATE_KNEE, '0.75');
    assert.equal(env.ECON_REAL_SURV, FORK_REWARD_ACT2.ECON_REAL_SURV, 'act2 survival credit follows the profile');
    assert.equal(env.ECON_REAL_FA, FORK_REWARD_ACT2.ECON_REAL_FA, 'act2 Final Assault credit follows the profile');
    assert.equal(env.ECON_REAL_HC, FORK_REWARD_ACT2.ECON_REAL_HC, 'act2 Hidden Core credit follows the profile');
    assert.equal(env.ECON_REAL_HID_GATE_MODE, 'hinge', 'act2 gate shaping uses the hinge curve');
    assert.equal(env.ECON_REAL_HID_GATE_W, '40');
    assert.equal(env.ECON_REAL_TB_MODE, 'inverse', 'act2 uses the no-cutoff inverse time bonus');
    assert.equal(env.ECON_REAL_TB_T0, '120');
    assert.equal(env.ECON_REAL_TB_FA_MAX, '30');
    assert.equal(env.ECON_REAL_TB_HC_MAX, '70');
    for (const k of ['ECON_REAL_TB_FA', 'ECON_REAL_TB_HC']) assert.equal(env[k], undefined, `act2 does not use linear ${k}`);
    for (const kv of env.SH_STAGE_W.split(',')) {
      const [id, w] = kv.split(':');
      assert.ok(stages[id] && stages[id].active !== false && Number(w) > 0, `act2 curriculum stage ${id}`);
    }
    for (const kv of env.SH_ETYPE_W.split(',')) {
      const [t, w] = kv.split(':');
      assert.ok(factions.types[t] && Number(w) > 0, `act2 curriculum enemy type ${t}`);
    }
    const itemId = env.SH_ITEM_W.split(':')[0];
    assert.match(items[itemId]?.name || '', /拟态物质/, 'act2 mimic item id');
    assert.equal(env.SH_ITEM_ROW, '0', 'act2 equipHand=false: item row feature is off');
    assert.equal(env.ECON_GEN_RS, '', 'built-in layout until placement-act2.genrs is exported');
    assert.equal(env.GENRS, '');
    fs.mkdirSync(path.dirname(P.genrs), { recursive: true });
    fs.writeFileSync(P.genrs, 'fixture');
    const withGenrs = alphaarkForkEnv(P, { net: 'N' });
    assert.equal(withGenrs.ECON_GEN_RS, P.genrs, 'exported act2 placement generator is picked up');
    assert.equal(withGenrs.GENRS, P.genrs);
    assert.equal(alphaarkForkEnv(P, { net: 'N', genrs: 'none' }).ECON_GEN_RS, '', 'built-in layout can be forced');
    assert.equal(alphaarkForkEnv(P, { net: 'N', genrs: path.join(REPO_ROOT, 'placement-x.genrs') }).ECON_GEN_RS,
      path.join(REPO_ROOT, 'placement-x.genrs'), 'explicit genrs overrides');
    const ev = alphaarkForkEnv(P, { net: 'N', evalMode: true });
    assert.equal(ev.SH_LITE, '1');
    assert.equal(ev.SH_CORE_CHOICE, 'model');
    assert.equal(ev.SH_LOADOUT, env.SH_LOADOUT);
    assert.equal(ev.ECON_DATA_DIR, env.ECON_DATA_DIR);
    assert.equal(ev.ECON_GEN_RS, P.genrs);
    assert.equal(ev.SH_HC_BRANCH, 'boss_8:0.3333333,boss_9:0.3333333,boss_10:0.3333334', 'act2 has three hidden cores');
    for (const k of ['SH_STAGE_W', 'SH_ETYPE_W', 'SH_ITEM_W', 'ECON_TRAIN_ONLY']) assert.equal(ev[k], undefined, `eval clears ${k}`);
  } finally {
    await fsp.rm(tmp, { recursive: true, force: true });
  }
});

test('act2 env honors caller reward/curriculum overrides while keeping band_amiya', () => {
  const version = versionInfo({ version: 'act2autochess' });
  const P = { repo: 'R', generated: path.join(os.tmpdir(), 'sp-alphaark-no-such-generated'), tables: 'T', simdata: 'S', alphaarkRoot: 'A', runs: 'X', version };
  const keys = ['ECON_REAL_FA', 'ECON_REAL_HC', 'ECON_REAL_TB_MODE', 'SH_STAGE_W', 'SH_HC_BRANCH', 'ECON_BAND'];
  const saved = Object.fromEntries(keys.map((k) => [k, process.env[k]]));
  try {
    process.env.ECON_REAL_FA = '33';
    process.env.ECON_REAL_HC = '44';
    process.env.ECON_REAL_TB_MODE = 'linear';
    process.env.SH_STAGE_W = 'act2autochess_m01:5';
    process.env.SH_HC_BRANCH = 'random:2';
    process.env.ECON_BAND = 'band_bonus';
    const env = alphaarkForkEnv(P, { net: 'N' });
    assert.equal(env.ECON_REAL_FA, '33', 'caller reward override wins');
    assert.equal(env.ECON_REAL_HC, '44');
    assert.equal(env.ECON_REAL_TB_MODE, 'linear');
    assert.equal(env.ECON_REAL_TB_T0, FORK_REWARD_ACT2.ECON_REAL_TB_T0, 'unset act2 defaults still apply');
    assert.equal(env.SH_STAGE_W, 'act2autochess_m01:5', 'caller curriculum override wins');
    assert.equal(env.SH_HC_BRANCH, 'random:2');
    assert.equal(env.SH_ETYPE_W, ACT2_CURRICULA.SH_ETYPE_W, 'unset curricula still use act2 defaults');
    assert.equal(env.ECON_BAND, 'band_amiya', 'act2 stays on the ported band its data offers');
  } finally {
    for (const k of keys) {
      if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k];
    }
  }
});

test('act2 localized loadout covers the supported base roster and passes checkLoadout', () => {
  const chess = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'data', 'chess.json'), 'utf8'));
  const dir = path.join(REPO_ROOT, 'training', 'tables', 'versions', 'act2autochess');
  const loadout = JSON.parse(fs.readFileSync(path.join(dir, 'loadout.json'), 'utf8'));
  const validBases = Object.values(chess)
    .filter((b) => !b.isGolden && !b.isDiy && b.visible !== false && !b.isHidden && (!b.baseId || b.baseId === b.chessId))
    .map((b) => b.chessId)
    .sort();
  assert.deepEqual(Object.keys(loadout).sort(), validBases, 'explicit loadout choices for every valid act2 base operator');
  assert.ok(Object.keys(loadout).length >= 100, `act2 loadout has ${Object.keys(loadout).length} entries`);
  const checked = checkLoadout(loadout, (id) => chess[id]);
  assert.equal(checked.ok, true, JSON.stringify(checked));
  for (const [id, e] of Object.entries(loadout)) {
    const base = chess[id];
    assert.ok(base && !base.isGolden && !base.isDiy && base.visible !== false && !base.isHidden && (!base.baseId || base.baseId === id), id);
    assert.ok(base.skills.some((s) => s.index === e.skill), `${id} skill ${e.skill}`);
    const golden = chess[base.goldenId];
    assert.ok(golden, id);
    const mods = Array.isArray(golden.modules) ? golden.modules : [];
    assert.ok(e.module === 'none' ? mods.length === 0 : mods.some((m) => m.uniEquipId === e.module), `${id} module ${e.module}`);
  }
  assert.deepEqual(Object.keys(checked.loadout).sort(), [
    'chess_char_3_21_a', 'chess_char_4_09_a', 'chess_char_4_25_a', 'chess_char_5_11_a',
    'chess_char_5_14_a', 'chess_char_6_15_a', 'chess_char_6_18_a',
  ], 'normalized loadout keeps the V3_1_1-remapped non-default choices and drops explicit defaults');
  for (const [id, e] of Object.entries(checked.loadout)) assert.deepEqual(loadout[id], e);
  // V3_1_1's curated loadout remapped by charId + skillId for the operators act2 shares
  assert.deepEqual(loadout.chess_char_6_15_a, { skill: 0, module: 'uniequip_002_qiubai' });
  assert.deepEqual(loadout.chess_char_4_09_a, { skill: 0, module: 'uniequip_002_mizuki' });
  assert.deepEqual(loadout.chess_char_5_14_a, { skill: 1, module: 'uniequip_002_svash2' });
  assert.deepEqual(loadout.chess_char_5_11_a, { skill: 2, module: 'uniequip_002_demkni' });
  assert.deepEqual(loadout.chess_char_4_25_a, { skill: 1, module: 'uniequip_002_cetsyr' });
  assert.deepEqual(loadout.chess_char_6_18_a, { skill: 1, module: 'uniequip_002_whitw2' });
  assert.deepEqual(loadout.chess_char_3_21_a, { skill: 0, module: 'uniequip_002_archet' });
  // Legacy act2 operators whose raw records are hidden (visible:false) are rejected by checkLoadout, so they stay out.
  for (const id of ['chess_char_1015_aglna2_a', 'chess_char_1052_kalts2_a', 'chess_char_2027_wang_a',
    'chess_char_4217_makoto_a', 'chess_char_4229_aphris_a']) {
    assert.equal(chess[id].visible, false, `${id} raw visibility`);
    assert.equal(checkLoadout({ [id]: { skill: 0 } }, (x) => chess[x]).ok, undefined, `${id} rejected by checkLoadout`);
    assert.equal(Object.hasOwn(loadout, id), false, `${id} not in loadout`);
  }
  // Four of the five are vanilla DIY officialPool picks (human-only slots; act2 training runs ECON_DIY=0 and strips
  // the isDiy slots): their DIY score rows are already inherited from the base tables. Makoto is plugin-only.
  const backups = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'data', 'backups.json'), 'utf8'));
  const officialDiy = ['char_1015_aglna2', 'char_1052_kalts2', 'char_2027_wang', 'char_4229_aphris'];
  const tab = JSON.parse(fs.readFileSync(path.join(dir, 'cycle_dps2.json'), 'utf8'));
  const zones = JSON.parse(fs.readFileSync(path.join(dir, 'zones.json'), 'utf8'));
  for (const charId of officialDiy) {
    assert.ok(backups.diy.officialPool.includes(charId), `${charId} is an official-DIY pick`);
    for (const tier of [5, 6]) for (const elite of [0, 1]) {
      const key = `diy:${tier}:${charId}:${elite}`;
      assert.ok(tab.ops[key], `act2 cycle_dps2 ${key}`);
      assert.ok(zones.ops[key], `act2 zones ${key}`);
    }
  }
  assert.equal(backups.diy.officialPool.includes('char_4217_makoto'), false, 'makoto is not in the vanilla DIY pool');
  // The act2 localized vocab keeps the frozen 310 chess / 116 item row layout (unused base DIY slots stay padding);
  // every explicit loadout choice must be a valid vocab entry.
  const vocab = JSON.parse(fs.readFileSync(path.join(dir, 'full/vocab.json'), 'utf8'));
  assert.equal(vocab.chess.length, 310);
  assert.equal(vocab.chessStatic.length, 310);
  assert.equal(vocab.items.length, 116);
  for (const id of Object.keys(loadout)) assert.ok(vocab.chess.includes(id), `loadout ${id} in vocab`);
});

test('V3_1 localized tables are built from the fork V3_1 data and match across server/training', () => {
  const vdir = path.join(REPO_ROOT, 'data', 'versions', 'act3autochess-v3_1');
  const chess = JSON.parse(fs.readFileSync(path.join(vdir, 'chess.json'), 'utf8'));
  const items = JSON.parse(fs.readFileSync(path.join(vdir, 'items.json'), 'utf8'));
  const dirs = [
    path.join(REPO_ROOT, 'server', 'ai', 'alphaark', 'econ', 'versions', 'v3_1'),
    path.join(REPO_ROOT, 'training', 'tables', 'versions', 'v3_1'),
  ];
  const files = ['cycle_dps2.json', 'zones.json', 'rates.json', 'rates_user.json', 'rates_skillref.json', 'loadout.json', 'full/vocab.json'];
  for (const f of files) {
    const copies = dirs.map((d) => fs.readFileSync(path.join(d, f), 'utf8'));
    assert.equal(copies[0], copies[1], `server/training versions/v3_1/${f} identical`);
  }
  const dir = dirs[0];
  const loadout = JSON.parse(fs.readFileSync(path.join(dir, 'loadout.json'), 'utf8'));
  assert.ok(Object.keys(loadout).length >= 13, 'V3_1_1 loadout choices carried over where valid');
  const checked = checkLoadout(loadout, (id) => chess[id]);
  assert.equal(checked.ok, true, JSON.stringify(checked));

  const chessIds = new Set(Object.keys(chess));
  const vocab = JSON.parse(fs.readFileSync(path.join(dir, 'full/vocab.json'), 'utf8'));
  assert.deepEqual(vocab.chess, Object.keys(chess).sort());
  assert.deepEqual(vocab.items, Object.keys(items).sort());
  assert.equal(vocab.chess.length, 310);
  const i101 = vocab.chess.indexOf('chess_char_1_01_a');
  assert.ok(i101 >= 0);
  assert.ok(Math.abs(vocab.chessStatic[i101][10] - chess.chess_char_1_01_a.stats.maxHp / 5000) < 1e-9, 'chessStatic uses fork V3_1 maxHp');
  assert.ok(Math.abs(vocab.chessStatic[i101][11] - chess.chess_char_1_01_a.stats.def / 800) < 1e-9, 'chessStatic uses fork V3_1 def');
  const iItem = vocab.items.indexOf('chess_item_3_11_e_a');
  assert.ok(iItem >= 0);
  assert.equal(vocab.itemStatic[iItem][2], 0, 'itemStatic uses the fork V3_1 item record');
  const rootVocab = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'training', 'trainer', 'econ', 'full', 'vocab.json'), 'utf8'));
  assert.notDeepEqual(vocab.chessStatic, rootVocab.chessStatic, 'localized vocab differs from the upstream root vocab');

  const tab = JSON.parse(fs.readFileSync(path.join(dir, 'cycle_dps2.json'), 'utf8'));
  assert.ok(Object.keys(tab.ops).length >= 500);
  for (const k of Object.keys(tab.ops)) assert.ok(chessIds.has(k) || k.startsWith('diy:'), `cycle_dps2 op ${k}`);
  const zones = JSON.parse(fs.readFileSync(path.join(dir, 'zones.json'), 'utf8'));
  assert.ok(Object.keys(zones.ops).length >= 500);
  for (const k of Object.keys(zones.ops)) assert.ok(chessIds.has(k) || k.startsWith('diy:'), `zones op ${k}`);
  for (const f of ['rates.json', 'rates_user.json', 'rates_skillref.json']) {
    const rates = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
    for (const k of Object.keys(rates)) assert.ok(chessIds.has(k), `${f} key ${k}`);
  }
});

test('stageDiyPool stages the complete fork DIY pool', async () => {
  const tmp = await fsp.mkdtemp(path.join(os.tmpdir(), 'sp-alphaark-pool-'));
  try {
    const src = path.join(tmp, 'src.json');
    const out = path.join(tmp, 'staged.json');
    await fsp.writeFile(src, JSON.stringify({
      _doc: 'fixture',
      pool: [
        { charId: 'char_4152_morphs', tiers: [5] },
        { charId: 'char_1035_wisdel', tiers: [5] },
        { charId: 'char_1050_chen3', tiers: [5] },
      ],
    }));
    assert.deepEqual(stageDiyPool(out, src), { kept: 3, dropped: 0 });
    const staged = JSON.parse(await fsp.readFile(out, 'utf8'));
    assert.deepEqual(staged.pool.map((p) => p.charId), ['char_4152_morphs', 'char_1035_wisdel', 'char_1050_chen3']);
    assert.equal(staged._doc, 'fixture');
    // V3_1's data has no char_4152_morphs (V3_1_1's exclusive operator): keep only the pool operators V3_1 offers
    const allowed = new Set(['char_1035_wisdel', 'char_1050_chen3']);
    assert.deepEqual(stageDiyPool(out, src, true, allowed), { kept: 2, dropped: 1 });
    const filtered = JSON.parse(await fsp.readFile(out, 'utf8'));
    assert.deepEqual(filtered.pool.map((p) => p.charId), ['char_1035_wisdel', 'char_1050_chen3']);
  } finally {
    await fsp.rm(tmp, { recursive: true, force: true });
  }
});

test('assertTrainingProfile accepts vanilla and data-only content plugins, rejects unknown/scripted ones', () => {
  assert.equal(assertTrainingProfile({}), TRAINING_PROFILE);
  for (const opt of ['content-set', 'cs', 'plugin']) {
    assert.equal(assertTrainingProfile({ [opt]: 'prts-kaltsit' }), `${TRAINING_PROFILE}+plugins:prts-kaltsit`);
    assert.equal(assertTrainingProfile({ [opt]: 'prts-kaltsit,prts-source-code' }), `${TRAINING_PROFILE}+plugins:prts-kaltsit+prts-source-code`);
  }
  assert.throws(() => assertTrainingProfile({ plugin: 'no-such-plugin' }), /PLUGIN_UNSUPPORTED_FOR_RUST/);
});

test('training profiles describe every version and resolve their localized tables', () => {
  assert.deepEqual(Object.keys(PROFILES).sort(), ['act2autochess', 'act3autochess@V3_1', 'act3autochess@V3_1_1']);
  assert.equal(PROFILE_LIST.length, 3);
  assert.equal(versionInfo({}), PROFILES['act3autochess@V3_1_1']);
  for (const alias of ['v3_1_1', 'V3_1_1']) assert.equal(versionInfo({ version: alias }).id, 'act3autochess@V3_1_1');
  for (const alias of ['v3_1', 'V3_1']) assert.equal(versionInfo({ version: alias }).id, 'act3autochess@V3_1');
  for (const alias of ['act2', 'covenant']) assert.equal(versionInfo({ version: alias }).id, 'act2autochess');
  assert.throws(() => versionInfo({ version: 'nope' }), /unknown fork training version/);
  for (const p of PROFILE_LIST) {
    assert.equal(p.tablesDir, `tables/versions/${p.tablesTag}`);
    assert.ok(fs.existsSync(path.join(REPO_ROOT, 'training', p.tablesDir, 'full', 'vocab.json')), `${p.id} tables`);
    assert.ok(p.stageAliasesNote && p.dataDir && p.evalCurricula?.SH_HC_BRANCH, `${p.id} metadata`);
  }
  assert.match(PROFILES.act2autochess.stageAliasesNote, /STAGE_ALIASES/);
});

test('training model manifest lists external CC BY-NC weights with SHA-256 and verifies a directory', async () => {
  assert.equal(MODEL_MANIFEST.length, 5);
  for (const m of MODEL_MANIFEST) assert.match(m.sha256, /^[0-9a-f]{64}$/);
  assert.deepEqual(manifestSumsText().trim().split('\n').length, MODEL_MANIFEST.length);
  const tmp = await fsp.mkdtemp(path.join(os.tmpdir(), 'sp-training-models-'));
  try {
    const miss = verifyModels({ dir: tmp });
    assert.equal(miss.ok, false);
    assert.equal(miss.missing.length, MODEL_MANIFEST.length);
    // a same-size but wrong content file is reported as mismatched
    await fsp.writeFile(path.join(tmp, MODEL_MANIFEST[0].name), Buffer.alloc(MODEL_MANIFEST[0].bytes));
    const bad = verifyModels({ dir: tmp, role: 'econ-net' });
    assert.equal(bad.ok, false);
    assert.equal(bad.mismatched[0].name, MODEL_MANIFEST[0].name);
  } finally {
    await fsp.rm(tmp, { recursive: true, force: true });
  }
});

test('legacy tools/alphaark shims re-export the relocated training tools', () => {
  assert.equal(legacyForkData.convertForkStage, convertForkStage);
  assert.equal(legacyForkData.REPO_ROOT, REPO_ROOT);
  assert.equal(legacyForkTraining.alphaarkForkEnv, alphaarkForkEnv);
  assert.equal(legacyForkTraining.versionInfo({ version: 'act2' }).id, 'act2autochess');
  assert.equal(typeof legacyAct2Teacher.act2TeacherPaths, 'function');
  assert.equal(typeof legacyAct2Teacher.runAct2TeacherCli, 'function');
});

test('staging key-file hash guard detects stale or missing files and accepts fresh copies', async () => {
  const tmp = await fsp.mkdtemp(path.join(os.tmpdir(), 'sp-alphaark-staging-fresh-'));
  try {
    const live = path.join(tmp, 'live');
    const repo = path.join(tmp, 'repo');
    const files = ['server/ai/alphaark/econ/full/attn/attn.mjs', 'shared/alphaarkStandardView.js'];
    for (const root of [live, repo]) {
      for (const rel of files) {
        await fsp.mkdir(path.dirname(path.join(root, rel)), { recursive: true });
        await fsp.writeFile(path.join(root, rel), `// ${rel} live\n`);
      }
    }
    assert.deepEqual(stagingKeyFileDrift(repo, live, files), []);
    assert.doesNotThrow(() => assertStagingFresh(repo, { liveRoot: live, files }));
    await fsp.writeFile(path.join(repo, files[0]), '// old staged copy without STAGE_ALIASES\n');
    const drift = stagingKeyFileDrift(repo, live, files);
    assert.deepEqual(drift.map((d) => [d.file, d.live, d.staged, d.liveHash === d.stagedHash]), [[files[0], true, true, false]]);
    assert.throws(() => assertStagingFresh(repo, { liveRoot: live, files }), /stale: .*attn\.mjs/);
    await fsp.rm(path.join(repo, files[1]));
    assert.throws(() => assertStagingFresh(repo, { liveRoot: live, files }), /missing/);
    // the real key list names the tokenizer + standard view the teacher imports
    assert.ok(STAGING_KEY_FILES.includes('server/ai/alphaark/econ/full/attn/attn.mjs'));
    assert.ok(STAGING_KEY_FILES.includes('shared/alphaarkStandardView.js'));
    // when the prepared staging repo exists it must be fresh with the live checkout
    const stagedRepo = path.join(REPO_ROOT, 'training', '.runs', 'fork-act2', 'repo');
    if (fs.existsSync(path.join(stagedRepo, 'server', 'match', 'Match.js'))) {
      assert.deepEqual(stagingKeyFileDrift(stagedRepo), [], 'staging repo matches live key files (run prepare --version act2autochess after edits)');
      assert.deepEqual(stagingDataIssues(stagedRepo, 'act2autochess'), []);
    }
  } finally {
    await fsp.rm(tmp, { recursive: true, force: true });
  }
});

test('stageAct2Data aliases mode_single_20 config + choices schedule and strips isDiy placeholders', async () => {
  const tmp = await fsp.mkdtemp(path.join(os.tmpdir(), 'sp-alphaark-act2-stage-'));
  try {
    const repo = path.join(tmp, 'repo');
    const data = path.join(repo, 'data');
    await fsp.mkdir(data, { recursive: true });
    const abyss = { rounds: { 3: { families: [{ family: 'bounty', weight: 100 }], cards: 3 } }, spRounds: [3] };
    const choices = { schedule: { mode_single_abyss: abyss }, cards: {} };
    const cfg = { modes: { mode_single_abyss: { modeId: 'mode_single_abyss', difficulty: 'ABYSS' } } };
    const chess = { a: { isDiy: true }, b: { charId: 'x' } };
    await fsp.writeFile(path.join(data, 'config.json'), JSON.stringify(cfg));
    await fsp.writeFile(path.join(data, 'choices.json'), JSON.stringify(choices));
    await fsp.writeFile(path.join(data, 'chess.json'), JSON.stringify(chess));
    assert.deepEqual(stagingDataIssues(repo, 'act2autochess').length, 2, 'unaliased snapshot has config + choices schedule issues');
    const first = stageAct2Data(repo);
    assert.deepEqual(first, { aliasedMode: true, aliasedSchedule: true, droppedDiy: 1 });
    const outCfg = JSON.parse(await fsp.readFile(path.join(data, 'config.json'), 'utf8'));
    const outChoices = JSON.parse(await fsp.readFile(path.join(data, 'choices.json'), 'utf8'));
    const outChess = JSON.parse(await fsp.readFile(path.join(data, 'chess.json'), 'utf8'));
    assert.deepEqual(outCfg.modes.mode_single_20, { modeId: 'mode_single_20', difficulty: 'ABYSS' });
    assert.deepEqual(outChoices.schedule.mode_single_20, abyss);
    assert.notEqual(outChoices.schedule.mode_single_20, outChoices.schedule.mode_single_abyss, 'aliased schedule is a deep copy');
    assert.deepEqual(outChoices.schedule.mode_single_20, outChoices.schedule.mode_single_abyss);
    assert.deepEqual(Object.keys(outChess), ['b']);
    assert.deepEqual(stagingDataIssues(repo, 'act2autochess'), []);
    assert.deepEqual(stageAct2Data(repo), { aliasedMode: false, aliasedSchedule: false, droppedDiy: 0 }, 'idempotent');
  } finally {
    await fsp.rm(tmp, { recursive: true, force: true });
  }
});

test('Rust serve states derive the band strategy from ECON_BAND (act2 placement state supply)', () => {
  const src = fs.readFileSync(path.join(REPO_ROOT, 'training', 'engine', 'src', 'serve.rs'), 'utf8');
  const statesAt = src.indexOf('fn states(&mut self, req: &Value');
  const coopAt = src.indexOf('fn coop_states(&mut self, req: &Value');
  assert.ok(statesAt > 0 && coopAt > statesAt);
  const block = src.slice(statesAt, coopAt);
  assert.match(block, /std::env::var\("ECON_BAND"\)/, 'states must read ECON_BAND like policy/eval');
  assert.doesNotMatch(block, /band:\s*crate::env::DEFAULT_BAND\.to_string\(\)/, 'states must not hardcode band_bonus');
});

// test/match/alphaark-act2.test.js — the AlphaArk adapter's default 盟约 act2autochess profile: version detection (the
// default data has no config.version.id), econ version/table root, band_amiya + no-DIY switches, and the already-standard
// 19×21 act2 stages/waves through shared/alphaarkStandardView.js. No model weights or Python are needed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { ACT2_ECON_TABLES, REPO, alphaArkProfile, ensureAlphaArkEnv } from '../../server/match/botAlphaArk.js';
import { standardBoardTransform, standardStageView, standardWaveView } from '../../shared/alphaarkStandardView.js';
import { deployCells, mapTiles } from '../../server/ai/alphaark/econ/full/attn/attn.mjs';
import { buildDeployMap } from '../../server/match/board.js';

const readJson = (rel) => JSON.parse(fs.readFileSync(path.join(REPO, rel), 'utf8'));
const ACT2_CONFIG = readJson('data/config.json');
const V311_CONFIG = readJson('data/versions/act3autochess-v3_1_1/config.json');
const sortedEntries = (map) => [...map.entries()].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0));

const ENV_KEYS = ['ECON_VERSION', 'ECON_MODE', 'ECON_MORPHFEAT', 'ECON_NO_ITEM_SELL', 'ECON_OFFER_WAIT', 'SH_ITEM_ROW', 'ECON_OFFER_FEAT',
  'ECON_MERGE_FEAT', 'ECON_DIY_TIERS', 'SH_MAP_FEAT', 'SH_POOL_FEAT', 'ECON_POTENTIAL', 'ECON_CULTIVATE', 'SP_REPO', 'ECON_DIY', 'ECON_TABLES_DIR', 'ECON_NAT_PLAN'];

test('alphaArkProfile detects default act2 data (no config.version.id) and V3_1_1, with its version band / DIY rules', () => {
  assert.equal(ACT2_CONFIG.version, undefined, 'the default 盟约 config has no version.id');
  const act2 = alphaArkProfile({ config: ACT2_CONFIG });
  assert.equal(act2.version, 'act2autochess');
  assert.equal(act2.econVersion, 'act2autochess');
  assert.equal(act2.band, 'band_amiya');
  assert.equal(act2.diy, false);
  assert.equal(act2.tablesDir, ACT2_ECON_TABLES);
  assert.equal(act2.env.ECON_VERSION, 'act2autochess');
  assert.equal(act2.env.ECON_DIY, '0');
  assert.equal(alphaArkProfile({ config: { season: 'act2autochess' } }).version, 'act2autochess');
  for (const f of ['full/vocab.json', 'cycle_dps2.json', 'zones.json', 'loadout.json']) {
    assert.ok(fs.existsSync(path.join(act2.tablesDir, f)), `act2 econ table ${f}`);
  }

  const reg = alphaArkProfile({ config: V311_CONFIG });
  assert.equal(reg.version, 'act3autochess@V3_1_1');
  assert.equal(reg.econVersion, 'act3autochess@V3_1_1');
  assert.equal(reg.band, 'band_bonus');
  assert.equal(reg.diy, true);
  assert.equal(reg.tablesDir, null);
  assert.equal(reg.env.ECON_VERSION, 'act3autochess@V3_1_1');
  assert.equal(reg.env.ECON_DIY, undefined);

  const act2Bands = readJson('data/bands.json');
  const regBands = readJson('data/versions/act3autochess-v3_1_1/bands.json');
  assert.equal(Object.hasOwn(act2Bands, 'band_bonus'), false, 'act2 has no band_bonus');
  assert.ok(act2Bands[act2.band], 'act2 offers the chosen band');
  assert.ok(regBands[reg.band], 'V3_1_1 offers the chosen band');
});

test('ensureAlphaArkEnv pins act2 ECON_VERSION / tables / ECON_DIY=0 before the econ modules load and resets for V3_1_1', async () => {
  const snap = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
  try {
    process.env.ECON_VERSION = 'act3autochess@V3_1_1'; // a stale shell env must not override the data version
    process.env.ECON_MERGE_FEAT = '0'; // an explicit feature switch is a caller value and stays
    delete process.env.ECON_TABLES_DIR;
    delete process.env.ECON_DIY;
    const act2 = alphaArkProfile({ config: ACT2_CONFIG });
    ensureAlphaArkEnv(act2);
    assert.equal(process.env.ECON_VERSION, 'act2autochess');
    assert.equal(process.env.ECON_DIY, '0');
    assert.equal(process.env.ECON_TABLES_DIR, ACT2_ECON_TABLES);
    assert.equal(process.env.ECON_MORPHFEAT, '1');
    assert.equal(process.env.SH_MAP_FEAT, '1');
    assert.equal(process.env.ECON_MERGE_FEAT, '0');
    assert.equal(process.env.SP_REPO, REPO);

    // version.mjs reads ECON_VERSION / ECON_TABLES_DIR at load time; a query-suffixed import evaluates a fresh copy
    const V = await import(`${pathToFileURL(path.join(REPO, 'server/ai/alphaark/econ/version.mjs')).href}?alphaark-act2-test`);
    assert.equal(V.VERSION, 'act2autochess');
    assert.equal(V.ROOT, ACT2_ECON_TABLES);
    assert.equal(V.econPath('full/vocab.json'), path.join(ACT2_ECON_TABLES, 'full/vocab.json'));
    assert.equal(V.econPath('cycle_dps2.json'), path.join(ACT2_ECON_TABLES, 'cycle_dps2.json'));

    ensureAlphaArkEnv(alphaArkProfile({ config: V311_CONFIG }));
    assert.equal(process.env.ECON_VERSION, 'act3autochess@V3_1_1');
    assert.equal(process.env.ECON_TABLES_DIR, undefined, 'the act2 table override is removed');
    assert.equal(process.env.ECON_DIY, undefined, 'the act2 DIY pin is removed');

    // an explicit caller ECON_TABLES_DIR for act2 (e.g. a staged generated/econ_act2) wins over the tracked path
    process.env.ECON_TABLES_DIR = path.join(REPO, 'custom-act2-tables');
    ensureAlphaArkEnv(act2);
    assert.equal(process.env.ECON_VERSION, 'act2autochess');
    assert.equal(process.env.ECON_DIY, '0');
    assert.equal(process.env.ECON_TABLES_DIR, path.join(REPO, 'custom-act2-tables'));
  } finally {
    for (const [k, v] of Object.entries(snap)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
});

test('act2 stages/waves are already the standard 19×21 view (identity stage, board transform, deploy cells and wave routes)', () => {
  const stages = readJson('data/stages.json');
  const waves = readJson('data/waves.json');
  const mode = ACT2_CONFIG.modes.mode_single_abyss;
  assert.ok(Array.isArray(mode.stages) && mode.stages.length > 0);
  for (const id of mode.stages) {
    const stage = stages[id];
    assert.ok(stage, `${id} exists`);
    assert.equal(stage.rows.length, 19, `${id} rows`);
    assert.ok(stage.rows.every((line) => line.length === 21), `${id} cols`);
    const view = standardStageView(stage);
    assert.equal(view, stage, `${id}: classic 19×21 stage is its own standard view`);
    assert.equal(mapTiles(view).kind.length, 19 * 21, `${id}: mapTiles reads the classic stage`);
    for (const field of ['normal', 'bossL', 'bossR']) {
      const tx = standardBoardTransform(stage, { field });
      assert.equal(tx.identity, true, `${id} ${field}: identity board transform`);
      assert.equal(tx.keyToStandard('9,3'), '9,3');
      assert.equal(tx.keyToNative('9,3'), '9,3');
      assert.deepEqual(sortedEntries(deployCells(view, field)), sortedEntries(buildDeployMap(stage, { field })), `${id} ${field}: deploy cells`);
    }
  }
  const waveIds = new Set();
  for (const r of Object.values(mode.rounds)) {
    if (r.template) waveIds.add(r.template);
    for (const t of Object.values(r.bossTemplates || {})) waveIds.add(t);
  }
  assert.ok(waveIds.size > 0);
  for (const id of waveIds) {
    const wave = waves[id];
    assert.ok(wave, `${id} wave exists`);
    const view = standardWaveView(id, wave, wave.kind);
    assert.deepEqual(view.routes, wave.routes, `${id}: wave routes stay in standard coordinates`);
    assert.deepEqual(view.extraRoutes, wave.extraRoutes, `${id}: extra routes stay`);
    assert.deepEqual(view.devices, wave.devices, `${id}: devices stay`);
    assert.equal(view.id, wave.id ?? id);
  }
});

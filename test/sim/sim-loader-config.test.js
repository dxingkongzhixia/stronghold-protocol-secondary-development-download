// The browser simulation's data: `config` is not one of SIM_DATA_FILES (the battle does not read it), but the content
// modules detect another official version's build by `config.version` (shared/versions.js isVersionData). act3 reuses
// chess ids for other operators (chess_char_1_07_a = 灰喉 in 规程 / 普罗旺斯 in 盟约), so dropping config made every
// browser battle resolve the DEFAULT version's tier kit for those operators �� wrong skills and skill windows, so their
// official effects never played. The room's config travels among the checked content values; loadBrowserSim must keep it.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { loadData } from '../../server/data.js';
import { loadBrowserSim } from '../../public/js/battle/runner.js';
import { setSimData } from '../../server/sim/simdata.js';
import { officialKitKey } from '../../server/sim/content/index.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const quiet = { warn() {}, error() {}, info() {} };
const ACT3 = loadData(path.join(ROOT, 'data', 'versions', 'act3autochess-v3_1'), { log: quiet });
after(() => setSimData(null));

test('loadBrowserSim keeps a content set\'s config so the version kits resolve (规程 reuses chess ids)', async () => {
  const base = new URL('../../server/sim/', import.meta.url).href;
  const loaded = await loadBrowserSim({ base, data: ACT3 });
  assert.equal(loaded.raw.config?.version?.id, 'act3autochess@V3_1', 'config.version reaches the simulation');
  assert.ok(Object.isFrozen(loaded.raw.config), 'the sim data stays frozen');
  // the def of 灰喉's shop chess: its charId kit, never the default Provence kit of the same chess id
  const def = loaded.ds.getChess('chess_char_1_07_a', { skillIndex: 1 });
  assert.equal(def.charId, 'char_367_swllow');
  assert.equal(officialKitKey(def, loaded.raw), 'char_367_swllow');
});

test('a real version room (values without config.json, only its version id) keeps the flag too', async () => {
  const base = new URL('../../server/sim/', import.meta.url).href;
  const values = { ...ACT3 };
  delete values.config;
  const loaded = await loadBrowserSim({ base, data: values, version: 'act3autochess@V3_1' });
  assert.equal(loaded.raw.config?.version?.id, 'act3autochess@V3_1');
  const def = loaded.ds.getChess('chess_char_1_17_a', { skillIndex: 0 });
  assert.equal(def.charId, 'char_219_meteo');
  assert.equal(officialKitKey(def, loaded.raw), 'char_219_meteo');
});

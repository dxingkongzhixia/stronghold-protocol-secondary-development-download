// test/sim/r100-beast-block.test.js — 规程's 矩兽 (enemy_2124_dyjsfg) takes two block slots in its 最终攻势 fields:
// official blockVolume 2 in the round-100 level override (PRTS 更新记录 2026-11-06 「占用阻挡数变为2」), built into
// waves.json `overrides.…stats.blockCnt`. Its kit's Overload.block_volume 1 is dropped until round 100.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getVersionData } from '../../server/data.js';
import * as enemiesMod from '../../server/sim/content/enemies.js';
import * as bossesMod from '../../server/sim/content/bosses.js';
import { makeBattle } from '../helpers/battleHarness.js';

const VERSIONS = ['act3autochess@V3_1', 'act3autochess@V3_1_1'];
const WAVES = ['act3autochess_h07_11', 'act3autochess_h07_11_s'];

for (const version of VERSIONS) {
  test(`${version}: 矩兽's 最终攻势 override takes two block slots`, () => {
    const data = getVersionData(version);
    for (const id of WAVES) {
      const wave = data.waves[id];
      assert.equal(wave?.overrides?.enemy_2124_dyjsfg?.stats?.blockCnt, 2, id);
    }
    const wave = data.waves[WAVES[0]];
    const h = makeBattle({
      kind: 'boss', timeLimit: 10, autoFinish: false, content: 'generic',
      defs: { enemies: data.enemies }, extraContent: [enemiesMod, bossesMod],
      setup: (b) => { b.enemyOverrides = wave.overrides; },
    });
    h.b.start();
    const e = h.spawn('enemy_2124_dyjsfg', { pos: [4, 8], route: { motion: 'WALK', start: [4, 8], end: [4, 8], steps: [{ t: 'wait', s: 9999 }] } });
    assert.ok(e, '矩兽 is on the field');
    assert.equal(e.blockWeight, 2, 'two block slots');
    e.hp = e.s.maxHp * 0.4;
    h.step(1);
    assert.ok(e.findBuff('reg:beastLow'), 'waiting in place shows the low-resistance loop (enemy_dyjsfg_buff_02)');
    assert.ok(!e.findBuff('reg:beastHigh'), 'and never both');
    assert.ok(e.findBuff('reg:overload'), 'overloaded below half health');
    assert.equal(e.blockWeight, 1, 'Overload.block_volume 1 afterwards');
    assert.equal(h.b.errorCount, 0);
  });
}

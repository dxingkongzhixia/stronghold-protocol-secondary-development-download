// test/sim/regulation-death-spawns.test.js — 规程's死亡替换 (deathrattle) children are real enemies of the round: a child
// that walks into the goal costs LP / breaks 完美作战, while a periodic SummonToken child (countInTotal:false) stays out
// of both. The engine reads the child's own data (spawns.js counted = countInTotal ?? !notCountInTotal).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { getVersionData } from '../../server/data.js';
import { setGameData } from '../../server/sim/content/support/index.js';
import * as enemiesMod from '../../server/sim/content/enemies.js';
import { makeBattle } from '../helpers/battleHarness.js';

const VERSIONS = ['act3autochess@V3_1', 'act3autochess@V3_1_1'];
const route = () => ({ motion: 'WALK', start: [9, 6], end: [9, 2], steps: [] });

after(() => setGameData(null));

function field(data) {
  return makeBattle({
    kind: 'normal', content: 'generic', extraContent: [enemiesMod], defs: { enemies: data.enemies },
    timeLimit: 40, autoFinish: false, seed: 3,
  });
}

for (const version of VERSIONS) {
  test(`${version}: a Sarkaz deathrattle child counts for settlement but stays out of the wave counter`, () => {
    const data = getVersionData(version);
    setGameData(data);
    const h = field(data);
    const parent = h.spawn('enemy_1222_dpvt', { pos: [9, 6], route: route() });
    assert.ok(parent, 'the parent is on the field');
    h.b.kill(parent, null);
    assert.equal(h.runUntil(() => h.b.enemies.some((e) => e.defId === 'enemy_1220_dzoms' && e.alive), 5), true, 'the child appears');
    const child = h.b.enemies.find((e) => e.defId === 'enemy_1220_dzoms' && e.alive);
    assert.deepEqual([child.counted, child.inTotal], [true, false], 'counted for LP, outside the capsule');
    h.b.leak(child);
    const row = h.b.result().perPlayer.p1;
    assert.deepEqual(row.leaked.map((l) => [l.enemyKey, l.lpr, l.counted]), [['enemy_1220_dzoms', 1, true]]);
    assert.equal(row.perfect, false, 'a leaked child breaks 完美作战');
    assert.equal(h.b.errorCount, 0);
  });

  test(`${version}: a periodic SummonToken child stays outside settlement and the wave counter`, () => {
    const data = getVersionData(version);
    setGameData(data);
    const h = field(data);
    h.spawn('enemy_1133_harchn', { pos: [9, 6], route: route() });
    assert.equal(h.runUntil(() => h.b.enemies.some((e) => e.defId === 'enemy_1137_plasm'), 12), true, 'the periodic child appears');
    const child = h.b.enemies.find((e) => e.defId === 'enemy_1137_plasm');
    assert.deepEqual([child.counted, child.inTotal], [false, false], 'a periodic summon is not billed');
    h.b.leak(child);
    const row = h.b.result().perPlayer.p1;
    assert.deepEqual(row.leaked.map((l) => [l.enemyKey, l.counted]), [['enemy_1137_plasm', false]]);
    assert.equal(row.perfect, true, 'a periodic summon does not break 完美作战');
    assert.equal(h.b.errorCount, 0);
  });
}

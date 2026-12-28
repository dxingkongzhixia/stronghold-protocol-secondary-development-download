// test/tools/alphaark-act2-diagnose.test.js — training/tools/act2-diagnose.mjs (act2 eval outcome breakdown).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { diagnoseGames, diagnoseRuns, findGamesFiles, formatDiagnosis } from '../../training/tools/act2-diagnose.mjs';

const snap = (bonds, board) => ({ bonds, board });

/** A game in the raw eval-suite games.json shape (real + final + br branch outcomes). */
function game(seed, real, extra = {}) {
  const fin = real.dead ? null : { dmg: extra.dmg ?? 80, surv: 4 };
  return {
    seed,
    final: fin,
    real: { win: false, hid: false, hcl: false, fa: 0, hc: 0, faLp: 20, faEndLp: 0, hidSum: 400, dead: false, round: 14, lp: [], l14: null, ...real },
    R: extra.R ?? 10,
    ...extra.top,
  };
}

test('diagnoseGames: funnel stages, hidden conversion, alive FA failures and dead rounds', () => {
  const games = [
    // FA win -> hidden -> clear (boss_8)
    game(1, { win: true, hid: true, hcl: true, fa: 1, hc: 1, hidSum: 560, round: 15, hcBoss: 'boss_8', faBoss: 'boss_5' },
      { R: 16, dmg: 120, top: { br: { x: [{ hc: 'boss_8', real: { hcl: true } }, { hc: 'boss_9', real: { hcl: false } }] } } }),
    // FA win -> hidden -> fail (boss_9)
    game(2, { win: true, hid: true, hcl: false, fa: 1, hc: 0.4, hidSum: 520, round: 15, hcBoss: 'boss_9', faBoss: 'boss_6' },
      { R: 13, dmg: 70, top: { br: { x: [{ hc: 'boss_8', real: { hcl: true } }, { hc: 'boss_9', real: { hcl: false } }] } } }),
    // FA win without reaching hidden
    game(3, { win: true, hid: false, hcl: false, fa: 1, hc: 0, faEndLp: 12, faBoss: 'boss_5' }, { R: 11, dmg: 55 }),
    // alive, FA progress .7, failed FA at round 14
    game(4, { win: false, hid: false, hcl: false, fa: 0.7, hc: 0, faEndLp: 0, faSec: 140, faRem: 0, round: 14, faBoss: 'boss_7', lp: [[1, 25, 1, 2, 8, 0], [14, 18, 5, 8, 8, 380]],
      l14: snap({ preciShip: [3, 2, 150], skillfulShip: [3, 1, 100] }, [['chess_char_1_17_b', ['chess_item_5_02_e_b']], ['chess_char_6_16_a', []]]) },
      { R: 9, dmg: 60 }),
    // dead at round 12
    game(5, { win: false, dead: true, fa: 0.2, round: 12, lp: [[1, 25, 1, 2, 8, 0], [12, 0, 4, 7, 8, 250]] },
      { R: 5, dmg: 30 }),
  ];
  const d = diagnoseGames(games, { top: 3 });
  assert.equal(d.games, 5);
  assert.equal(d.funnel.faWin, 0.6);
  assert.equal(d.funnel.hiddenReach, 0.4);
  assert.equal(d.funnel.hiddenGivenFaWin, 0.6667, '2 of 3 FA wins reach hidden');
  assert.equal(d.funnel.hiddenConversion, 0.5, '1 of 2 hidden reaches clear');
  assert.equal(d.funnel.faWinNoHidden.count, 1);
  assert.equal(d.funnel.aliveFaFail.count, 1);
  assert.equal(d.funnel.aliveFaFail.rate, 0.2);
  assert.equal(d.funnel.dead.count, 1);
  assert.deepEqual(d.finalAssault.deadRounds, { 12: 1 });
  assert.equal(d.finalAssault.aliveFail.roundsMean, 14);
  assert.equal(d.finalAssault.aliveFail.faMean, 0.7);
  assert.equal(d.finalAssault.aliveFail.faSecMean, 140);
  assert.equal(d.finalAssault.aliveFailComp.totalLayers, 250);
  assert.equal(d.finalAssault.aliveFailComp.mainLayers, 150);
  assert.equal(d.finalAssault.aliveFailComp.boardSize, 2);
  assert.equal(d.finalAssault.aliveFailComp.golden, 1);
  assert.equal(d.finalAssault.aliveFailComp.items, 1);
  assert.equal(d.finalAssault.failBoss.boss_7.total, 1, 'alive FA fail boss counted at fail');
  assert.equal(d.finalAssault.winBoss.boss_5.clear, 2);
});

test('diagnoseGames: per-boss hidden clears, counterfactual branches, composition and LP curve', () => {
  const games = [
    game(1, { win: true, hid: true, hcl: true, hcBoss: 'boss_8', hidSum: 560, round: 15, lp: [[1, 25, 1, 2, 8, 0], [14, 16, 5, 8, 8, 450]],
      l14: snap({ preciShip: [3, 2, 160], skillfulShip: [3, 1, 100] }, [['chess_char_1_17_b', []], ['chess_char_6_16_a', []]]) },
      { top: { br: { x: [{ hc: 'boss_8', real: { hcl: true } }, { hc: 'boss_9', real: { hcl: true } }, { hc: 'boss_10', real: { hcl: false } }] } } }),
    game(2, { win: true, hid: true, hcl: false, hcBoss: 'boss_9', hidSum: 480, round: 15, lp: [[1, 25, 1, 2, 8, 0], [14, 17, 5, 8, 8, 480]],
      l14: snap({ preciShip: [3, 2, 140], skillfulShip: [3, 1, 80], arcaneShip: [2, 1, 40] }, [['chess_char_1_17_b', ['chess_item_5_02_e_b']]]) },
      { top: { br: { x: [{ hc: 'boss_8', real: { hcl: false } }, { hc: 'boss_9', real: { hcl: true } }, { hc: 'boss_10', real: { hcl: false } }] } } }),
  ];
  const d = diagnoseGames(games);
  assert.deepEqual(d.hiddenCores.actualHiddenReach.boss_8, { total: 1, clear: 1, rate: 1 });
  assert.deepEqual(d.hiddenCores.actualHiddenReach.boss_9, { total: 1, clear: 0, rate: 0 });
  assert.equal(d.hiddenCores.actualHiddenReach.boss_10, undefined);
  assert.equal(d.hiddenCores.branches.segments, 6);
  assert.deepEqual(d.hiddenCores.branches.byBoss.boss_8, { total: 2, clear: 1, rate: 0.5 }, 'branch outcomes count every br.x segment');
  assert.deepEqual(d.hiddenCores.branches.byBoss.boss_9, { total: 2, clear: 2, rate: 1 });
  assert.deepEqual(d.hiddenCores.branches.byBoss.boss_10, { total: 2, clear: 0, rate: 0 });
  assert.equal(d.hiddenCores.hiddenFailByBoss.boss_9.total, 1);
  const c = d.composition;
  assert.equal(c.totalLayers, 260, 'mean total layers: (260 + 260) / 2');
  assert.equal(c.mainLayers, 150);
  assert.equal(c.boardSize, 1.5);
  assert.equal(c.mainBond.preciShip, 2);
  assert.equal(c.bonds[0].id, 'preciShip');
  assert.equal(c.bonds[0].meanLayers, 150);
  assert.equal(c.topOps[0].id, 'chess_char_1_17_b');
  assert.equal(c.topOps[0].presence, 1);
  const r1 = d.lpCurve.find((x) => x.round === 1);
  const r14 = d.lpCurve.find((x) => x.round === 14);
  assert.equal(r1.games, 2);
  assert.equal(r1.lpMean, 25);
  assert.equal(r14.lpMean, 16.5);
  assert.equal(r14.hidMean, 465);
  const text = formatDiagnosis(d, { name: 'fixture' });
  assert.match(text, /hidden branches/);
  assert.match(text, /main bond: preciShip/);
});

test('findGamesFiles / diagnoseRuns read an eval-suite tag directory and a games.json file', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'act2-diag-'));
  try {
    const dir = path.join(tmp, 'tag', 'act2', 'seed-1-g2');
    fs.mkdirSync(dir, { recursive: true });
    const doc = { games: [
      game(1, { win: true, hid: true, hcl: true, hcBoss: 'boss_8', round: 15 }),
      game(2, { win: false, dead: true, round: 11 }),
    ] };
    const file = path.join(dir, 'games.json');
    fs.writeFileSync(file, JSON.stringify(doc));
    const files = findGamesFiles(path.join(tmp, 'tag'));
    assert.deepEqual(files, [file]);
    const d = diagnoseRuns([path.join(tmp, 'tag')]);
    assert.equal(d.games, 2);
    assert.equal(d.files[0].games, 2);
    assert.match(d.files[0].file, /seed-1-g2\/games\.json$/);
    assert.throws(() => findGamesFiles(path.join(tmp, 'missing')), /run not found/);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

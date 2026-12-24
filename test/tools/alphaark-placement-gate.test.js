// placement generator gate: clean export/gate pure helpers (training/tools/placement-gate.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  evaluateGate, formatCompareTable, parseGenrsBuffer, parseShEnvSummary, resolveGateNet, resolvePlacementInit,
  summarizeEvalRuns, summarizeGames, wilsonUpper,
} from '../../training/tools/placement-gate.mjs';
import { placementArtifactPath, pathsOf, versionInfo } from '../../training/tools/fork-training.mjs';

function makeGenrs({ magic = 'SHGENRS4', version = 'act3autochess@V3_1', cfg = { NB: 226 }, tab = {}, tensors = [] } = {}) {
  const header = Buffer.from(JSON.stringify({
    cfg, tensors,
    tab: { version, src: { ckpt: 'placement-v0.2.0.pt', tables: 'tables_v3_1_1.json' }, chess: { a: {}, b: {} }, stages_idx: ['s1'], ...tab },
  }), 'utf8');
  const len = Buffer.alloc(8);
  len.writeBigUInt64LE(BigInt(header.length));
  return Buffer.concat([Buffer.from(magic, 'latin1'), len, header]);
}

const game = (real) => ({ real });
const real = (over = {}) => ({
  win: false, hid: false, hcl: false, fa: 0, hc: 0, dead: false, round: 10, faLp: 0, faEndLp: 0, hidSum: 0, ...over,
});

test('parseGenrsBuffer reads magic, header, tag, NB and tensor summary', () => {
  const buf = makeGenrs({
    cfg: { NB: 226, summon: 1 }, tensors: [['idemb.weight', [226, 32], 0], ['other', [2], 7232]],
    tab: { chess: { a: {}, b: {}, c: {} } },
  });
  const info = parseGenrsBuffer(buf);
  assert.equal(info.magic, 'SHGENRS4');
  assert.equal(info.version, 'act3autochess@V3_1');
  assert.equal(info.nb, 226);
  assert.equal(info.chessCount, 3);
  assert.equal(info.stageCount, 1);
  assert.equal(info.tables, 'tables_v3_1_1.json');
  assert.equal(info.ckpt, 'placement-v0.2.0.pt');
  assert.equal(info.tensorCount, 2);
  assert.deepEqual(info.tensors[0], { name: 'idemb.weight', shape: [226, 32], offset: 0 });
  assert.throws(() => parseGenrsBuffer(Buffer.from('not-genrs-data-at-all')), /not a genrs bundle/);
  assert.throws(() => parseGenrsBuffer(Buffer.alloc(4)), /too short/);
});

test('parseShEnvSummary finds the last sh_env JSON summary line', () => {
  const stdout = [
    'loading tables...',
    '{"out":"x","mode":"policy","games":1,"errors":0,"gen":{"picks":12,"fallback":0,"errors":0}}',
    'tail noise',
  ].join('\n');
  const s = parseShEnvSummary(stdout);
  assert.equal(s.games, 1);
  assert.equal(s.gen.picks, 12);
  assert.equal(s.gen.fallback, 0);
  assert.throws(() => parseShEnvSummary('nothing here'), /summary JSON not found/);
});

test('summarizeGames computes pooled rates and means from games.json games', () => {
  const doc = {
    N: 1, mode: 'policy',
    games: [
      game(real({ win: true, hid: true, hcl: true, fa: 1, hc: 0.5, dead: false, round: 14, faLp: 20, faEndLp: 10, hidSum: 300 })),
      game(real({ win: false, hid: false, hcl: false, fa: 0, hc: 0.25, dead: true, round: 8, faLp: 16, faEndLp: 4, hidSum: 200 })),
      game(real({ win: true, hid: true, hcl: false, fa: 1, hc: 1, dead: false, round: 15, faLp: 22, faEndLp: 12, hidSum: 400 })),
      game(real({ win: false, hid: true, hcl: false, fa: 0.5, hc: 0, dead: false, round: 12, faLp: 18, faEndLp: 8, hidSum: 250 })),
    ],
  };
  const m = summarizeGames(doc);
  assert.equal(m.games, 4);
  assert.equal(m.win, 0.5);
  assert.equal(m.hid, 0.75);
  assert.equal(m.hcl, 0.25);
  assert.equal(m.fa, 0.625);
  assert.equal(m.hc, 0.4375);
  assert.equal(m.dead, 0.25);
  assert.equal(m.round, 12.25);
  assert.equal(m.faLp, 19);
  assert.equal(m.faEndLp, 8.5);
  assert.equal(m.hidSum, 287.5);
  assert.deepEqual(m.counts, { win: 2, hid: 3, hcl: 1, dead: 1 });
  assert.equal(summarizeGames(doc.games).games, 4);
  assert.throws(() => summarizeGames({ games: [] }), /no games/);
});

test('summarizeEvalRuns pools seeds and sums errors/fallback/picks', () => {
  const runs = [
    { seed: 9700000, summary: { errors: 0, gen: { picks: 10, fallback: 0, errors: 0, applied: 9, changed: 10 } }, games: { games: [game(real({ win: true, hid: true, hcl: true, fa: 1, hc: 0.5, round: 14 }))] } },
    { seed: 9200000, summary: { errors: 1, gen: { picks: 20, fallback: 2, errors: 3, applied: 18, changed: 19 } }, games: { games: [game(real({ win: false, hid: false, hcl: false, fa: 0, hc: 0, round: 8 }))] } },
  ];
  const m = summarizeEvalRuns(runs);
  assert.equal(m.games, 2);
  assert.equal(m.errors, 1);
  assert.equal(m.fallback, 2);
  assert.equal(m.genErrors, 3);
  assert.equal(m.picks, 30);
  assert.equal(m.applied, 27);
  assert.equal(m.changed, 29);
  assert.equal(m.win, 0.5);
  assert.equal(m.dead, 0);
  assert.deepEqual(m.seeds, [9700000, 9200000]);
  assert.equal(m.perSeed['9700000'].win, 1);
  assert.equal(m.perSeed['9200000'].round, 8);
});

test('evaluateGate passes only when errors/fallback are 0, upper metrics improve without regressions and dead <= +1pp', () => {
  const base = { games: 200, counts: { dead: 10 }, errors: 0, genErrors: 0, fallback: 0, hcl: 0.04, hid: 0.22, fa: 0.82, dead: 0.05, win: 0.45, round: 14.1, faLp: 18.5, faEndLp: 8.5, hc: 0.13, hidSum: 300 };
  const pass = evaluateGate(base, { ...base, hcl: 0.05, counts: { dead: 10 } });
  assert.equal(pass.pass, true);
  assert.deepEqual(pass.improving, ['hcl']);
  assert.equal(pass.checks.atLeastOneImproved.ok, true);
  assert.equal(pass.checks.hiddenClear.ok, true);
  assert.equal(pass.checks.deadUpper.ok, true);

  // equivalent candidate (no metric strictly improving) fails
  const flat = evaluateGate(base, { ...base });
  assert.equal(flat.pass, false);
  assert.equal(flat.checks.atLeastOneImproved.ok, false);

  // hidden clear regression fails even if hidden reach improves
  const hclDown = evaluateGate(base, { ...base, hcl: 0.039, hid: 0.25, fa: 0.83 });
  assert.equal(hclDown.pass, false);
  assert.equal(hclDown.checks.hiddenClear.ok, false);
  assert.equal(hclDown.checks.hiddenReach.ok, true);

  // hidden reach or FA regression fails
  assert.equal(evaluateGate(base, { ...base, hid: 0.21, fa: 0.83 }).checks.hiddenReach.ok, false);
  assert.equal(evaluateGate(base, { ...base, fa: 0.81, hid: 0.23 }).checks.faProgress.ok, false);

  // errors / fallback / gen errors fail
  assert.equal(evaluateGate(base, { ...base, hcl: 0.05, errors: 1 }).pass, false);
  assert.equal(evaluateGate(base, { ...base, hcl: 0.05, fallback: 1 }).pass, false);
  assert.equal(evaluateGate(base, { ...base, hcl: 0.05, genErrors: 1 }).pass, false);

  // dead: +1pp is allowed, >1pp fails
  assert.equal(evaluateGate(base, { ...base, hcl: 0.05, dead: 0.06, counts: { dead: 12 } }).checks.deadUpper.ok, true);
  assert.equal(evaluateGate(base, { ...base, hcl: 0.05, dead: 0.0601, counts: { dead: 13 } }).checks.deadUpper.ok, false);
  const deadFail = evaluateGate(base, { ...base, hcl: 0.05, dead: 0.08 });
  assert.equal(deadFail.pass, false);
  assert.equal(deadFail.checks.deadUpper.ok, false);

  // lower-tier regressions are reported as warnings, not hard failures
  const lower = evaluateGate(base, { ...base, hcl: 0.05, win: 0.4, round: 13, faLp: 17 });
  assert.equal(lower.pass, true);
  assert.ok(lower.warnings.some((w) => w.startsWith('win ')));
});

test('wilsonUpper is a bounded upper confidence bound', () => {
  assert.equal(wilsonUpper(0, 0), 0);
  const u = wilsonUpper(10, 200);
  assert.ok(u > 0.05 && u < 0.2);
  assert.ok(wilsonUpper(0, 100) > 0 && wilsonUpper(0, 100) < 0.05);
});

test('resolvePlacementInit prefers explicit --init, then training/models, then training/alphaark/models', async () => {
  const tmp = await fsp.mkdtemp(path.join(os.tmpdir(), 'sp-placement-init-'));
  try {
    const layout = { root: tmp, models: path.join(tmp, 'models') };
    assert.throws(() => resolvePlacementInit({ init: path.join(tmp, 'missing.pt') }, layout), /checkpoint not found/);
    const explicit = path.join(tmp, 'custom.pt');
    fs.writeFileSync(explicit, 'x');
    assert.equal(resolvePlacementInit({ init: explicit }, layout), explicit);
    const fallback = path.join(tmp, 'alphaark', 'models', 'placement-v0.2.0.pt');
    fs.mkdirSync(path.dirname(fallback), { recursive: true });
    fs.writeFileSync(fallback, 'x');
    assert.equal(resolvePlacementInit({}, layout), fallback, 'falls back to alphaark/models when training/models is absent');
    const primary = path.join(layout.models, 'placement-v0.2.0.pt');
    fs.mkdirSync(layout.models, { recursive: true });
    fs.writeFileSync(primary, 'x');
    assert.equal(resolvePlacementInit({}, layout), primary, 'training/models wins when present');
    assert.throws(() => resolvePlacementInit({ init: true }, { root: path.join(tmp, 'empty'), models: path.join(tmp, 'empty', 'models') }), /not found/);
  } finally {
    await fsp.rm(tmp, { recursive: true, force: true });
  }
});

test('resolveGateNet uses --net, else act2 best cur when present, else base econ-v0.3.1', async () => {
  const tmp = await fsp.mkdtemp(path.join(os.tmpdir(), 'sp-gate-net-'));
  try {
    const version = versionInfo({ version: 'act2autochess' });
    const layout = { root: tmp, models: path.join(tmp, 'models'), runs: path.join(tmp, 'runs'), econ: path.join(tmp, 'trainer', 'econ') };
    const base = path.join(layout.models, 'econ-v0.3.1');
    const P = { version, runs: layout.runs, alphaarkRoot: path.join(tmp, 'missing-root') };
    const explicit = path.join(tmp, 'net.pt');
    assert.equal(resolveGateNet({ net: explicit }, P, layout), path.resolve(explicit));
    assert.equal(resolveGateNet({}, P, layout), base, 'falls back to base econ when no act2 cur exists');
    const cur = path.join(layout.runs, 'ppo-fork-act2o', 'cur');
    fs.mkdirSync(path.dirname(cur), { recursive: true });
    fs.writeFileSync(cur, 'x');
    assert.equal(resolveGateNet({}, P, layout), path.resolve(cur), 'act2 defaults to the act2o best cur net');
  } finally {
    await fsp.rm(tmp, { recursive: true, force: true });
  }
});

test('placementArtifactPath stages candidates under genrs/candidates, never the installed path', () => {
  const version = versionInfo({ version: 'act2autochess' });
  const P = pathsOf(path.join('X:', 'stage'), path.join('X:', 'training'), version);
  const artifact = placementArtifactPath(P, version, 'act2 run/1', '20261224');
  assert.equal(artifact, path.resolve(P.outRoot, 'genrs', 'candidates', 'placement-act2-act2-run-1-20261224.genrs'));
  assert.notEqual(artifact, P.genrs);
  assert.ok(!artifact.includes(`${path.sep}genrs${path.sep}placement-act2.genrs`));
});

test('formatCompareTable prints the gate verdict and install status', () => {
  const base = { games: 200, counts: { dead: 10 }, errors: 0, genErrors: 0, fallback: 0, picks: 500, hcl: 0.04, hid: 0.22, fa: 0.82, dead: 0.05, win: 0.45, round: 14.1, faLp: 18.5, faEndLp: 8.5, hc: 0.13, hidSum: 300 };
  const cand = { ...base, hcl: 0.05, picks: 520 };
  const gate = evaluateGate(base, cand);
  const info = { file: 'x.genrs', magic: 'SHGENRS4', nb: 226, chessCount: 298 };
  const report = {
    label: 'demo', version: 'act2autochess', seeds: [9700000, 9200000], games: 100, jobs: 10,
    baselineInfo: info, candidateInfo: { ...info, file: 'y.genrs' }, baseline: base, candidate: cand, gate,
    install: { requested: false, installed: false }, reportPath: 'report.json',
  };
  const table = formatCompareTable(report);
  assert.match(table, /placement gate: demo/);
  assert.match(table, /gate: PASS/);
  assert.match(table, /hidden clear/);
  assert.match(table, /install: not requested/);
});

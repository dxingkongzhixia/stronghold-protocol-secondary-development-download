// training/tools/eval-suite.mjs: pure metric / paired-comparison / fingerprint / registry helpers (no binaries, no Python).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  aggregateSeedSummaries, bootstrapCI, canonicalJson, comparePaired, compareSummarySelection, computeFingerprint,
  evalEnvFingerprint, extractGames, gameRecord, gamesJsonl, loadRegistry, mcnemar, parseEvalStdout, parseGamesTiers,
  parseSeeds, rankEntries, rankSummaries, registerScores, resolveEntry, selectionTuple, sha256Hex, summarizeGames,
} from '../../training/tools/eval-suite.mjs';

const GM = (seed, R, dmg, surv, real, extra = {}) => ({
  seed, R, final: { dmg, surv }, err: null, real: { dead: false, win: false, hid: false, hcl: false, fa: 0, hc: 0, hidSum: 0, ...real }, ...extra,
});

test('parseSeeds / parseGamesTiers accept comma and slash lists', () => {
  assert.deepEqual(parseSeeds('9700000,9200000'), [9700000, 9200000]);
  assert.deepEqual(parseSeeds('9700000/9200000'), [9700000, 9200000]);
  assert.deepEqual(parseGamesTiers('500/100/1000'), [100, 500, 1000]);
  assert.deepEqual(parseGamesTiers('100'), [100]);
  assert.throws(() => parseGamesTiers('0'), /no games/);
  assert.throws(() => parseSeeds('abc'), /invalid numeric list/);
});

test('summarizeGames reports sh_env fields plus fa/hc progress and hidSum stats', () => {
  const raw = [
    GM(10, 10, 30, 5, { win: true, hid: true, hcl: true, fa: 1, hc: 0.5, hidSum: 300 }),
    GM(11, 6, 20, 4, { dead: true, fa: 0.25, hc: 0, hidSum: 0, round: 8 }),
    { seed: 12, R: 0, err: 'boom' },
  ];
  const s = summarizeGames({ games: raw });
  assert.equal(s.games, 2);
  assert.equal(s.errors, 1);
  assert.equal(s.R, 8);
  assert.equal(s.median, 10); // upper median, same as real_reward.py / sh_env
  assert.equal(s.dmg, 25);
  assert.equal(s.surv, 4.5);
  assert.equal(s.dead, 0.5);
  assert.equal(s.faWin, 0.5);
  assert.equal(s.hidden, 0.5);
  assert.equal(s.hiddenReach, 0.5);
  assert.equal(s.hcClear, 0.5);
  assert.equal(s.fa, 0.625);
  assert.equal(s.hc, 0.25);
  assert.equal(s.faProgress, 0.625);
  assert.equal(s.hcProgress, 0.25);
  assert.equal(s.hidSum.mean, 150);
  assert.equal(s.hidSum.median, 300);
  assert.equal(s.hidSum.max, 300);
  assert.ok(s.hidSum.p90 >= 250 && s.hidSum.p90 <= 300);
  // record extraction / jsonl round-trip keep the compact fields
  const rec = gameRecord(raw[0]);
  assert.equal(rec.hcClear, 1);
  assert.equal(rec.hidSum, 300);
  const lines = gamesJsonl([rec, gameRecord(raw[2])]).trim().split('\n');
  assert.equal(lines.length, 2);
  assert.equal(JSON.parse(lines[1]).ok, false);
  // extractGames handles arrays and objects
  assert.equal(extractGames(raw).length, 3);
  assert.equal(extractGames({ games: raw }).length, 3);
});

test('parseEvalStdout reads the last JSON summary line and keeps gen', () => {
  const text = 'some progress\n{"out":"x","games":100,"R":9.4,"gen":{"picks":10,"applied":10}}\n';
  const p = parseEvalStdout(text);
  assert.equal(p.games, 100);
  assert.equal(p.R, 9.4);
  assert.deepEqual(p.gen, { picks: 10, applied: 10 });
  assert.equal(parseEvalStdout('no json here'), null);
  assert.equal(parseEvalStdout('{broken}'), null);
  assert.deepEqual(parseEvalStdout('{broken}\n{"games":1}'), { games: 1 });
});

test('canonicalJson / sha256Hex / fingerprints are deterministic and content sensitive', () => {
  assert.equal(sha256Hex('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  assert.equal(canonicalJson({ b: 1, a: [2, { d: 4, c: 3 }] }), '{"a":[2,{"c":3,"d":4}],"b":1}');

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-eval-suite-'));
  try {
    const net = path.join(tmp, 'cur');
    fs.writeFileSync(net, 'weights-v1');
    fs.writeFileSync(`${net}.json`, '{"kind":"attn"}');
    const tables = path.join(tmp, 'tables');
    fs.mkdirSync(tables);
    fs.writeFileSync(path.join(tables, 'vocab.json'), '{"a":1}');
    const genrs = path.join(tmp, 'placement.genrs');
    fs.writeFileSync(genrs, 'genrs-v1');
    const env = {
      ECON_VERSION: 'act3autochess@V3_1_1', ECON_REAL: '1', SH_ENEMY_BUFFS: '', ECON_TABLES_DIR: tables, ECON_GEN_RS: genrs,
      NET: path.join(tmp, 'ignored-net'), SP_REPO: path.join(tmp, 'ignored-repo'),
    };
    const f1 = computeFingerprint({ version: 'v3_1_1', env, netPrefix: net });
    const f2 = computeFingerprint({ version: 'v3_1_1', env: { ...env, NET: '/other/net', SP_REPO: '/other/repo' }, netPrefix: net });
    assert.equal(f1.key, f2.key);
    assert.equal(f1.net.netHash.length, 64);
    assert.equal(f1.envHash, evalEnvFingerprint(env));
    // changing the net spec, a table, the genrs or the version changes the entry key
    fs.writeFileSync(`${net}.json`, '{"kind":"attn","v":2}');
    const fNet = computeFingerprint({ version: 'v3_1_1', env, netPrefix: net });
    assert.notEqual(fNet.key, f1.key);
    assert.notEqual(fNet.net.netHash, f1.net.netHash);
    fs.writeFileSync(`${net}.json`, '{"kind":"attn"}');
    fs.writeFileSync(path.join(tables, 'vocab.json'), '{"a":2}');
    const fTab = computeFingerprint({ version: 'v3_1_1', env, netPrefix: net });
    assert.notEqual(fTab.tablesHash, f1.tablesHash);
    assert.notEqual(fTab.key, f1.key);
    fs.writeFileSync(path.join(tables, 'vocab.json'), '{"a":1}');
    fs.writeFileSync(genrs, 'genrs-v2');
    const fGen = computeFingerprint({ version: 'v3_1_1', env, netPrefix: net });
    assert.notEqual(fGen.genrsHash, f1.genrsHash);
    assert.notEqual(fGen.key, f1.key);
    fs.writeFileSync(genrs, 'genrs-v1');
    const fVer = computeFingerprint({ version: 'act2autochess', env, netPrefix: net });
    assert.notEqual(fVer.key, f1.key);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('mcnemar exact two-sided p-value and bootstrapCI are deterministic', () => {
  const m = mcnemar([1, 0, 0, 0, 0], [0, 1, 1, 1, 1]);
  assert.equal(m.baseOnly, 1);
  assert.equal(m.candOnly, 4);
  assert.ok(Math.abs(m.p - 0.375) < 1e-9);
  assert.equal(mcnemar([1, 0, 1, 0], [0, 1, 0, 1]).p, 1);
  const same = mcnemar([1, 1], [1, 1]);
  assert.equal(same.baseOnly, 0);
  assert.equal(same.candOnly, 0);
  assert.equal(same.p, 1);

  const a = bootstrapCI([1, 2, 3, 4], { resamples: 300, seed: 7 });
  const b = bootstrapCI([1, 2, 3, 4], { resamples: 300, seed: 7 });
  assert.deepEqual(a, b);
  assert.equal(a.mean, 2.5);
  assert.ok(a.lo <= a.mean && a.mean <= a.hi);
  assert.deepEqual(bootstrapCI([2, 2, 2], { resamples: 100, seed: 1 }), { mean: 2, lo: 2, hi: 2, resamples: 0 });
});

test('comparePaired pairs by seed, computes diffs/CI/McNemar and selection winner', () => {
  const base = [
    GM(1, 2, 10, 3, { fa: 0.2, hc: 0, hidSum: 50 }),
    GM(2, 4, 20, 4, { win: true, fa: 1, hc: 0.1, hidSum: 100 }),
    GM(3, 6, 30, 5, { fa: 0.5, hc: 0.2, hidSum: 150 }),
  ];
  const cand = [
    GM(1, 3, 12, 3, { hcl: true, fa: 0.2, hc: 0.6, hidSum: 60 }),
    GM(2, 4, 20, 4, { win: true, fa: 1, hc: 0.1, hidSum: 100 }),
    GM(3, 5, 28, 5, { dead: true, fa: 0.4, hc: 0.1, hidSum: 120 }),
    GM(4, 99, 999, 99, { hcl: true, fa: 1, hc: 1, hidSum: 999 }), // unpaired extra seed ignored
  ];
  const c = comparePaired(base, cand, { bootstrap: 200, seed: 3 });
  assert.equal(c.pairs, 3);
  assert.deepEqual(c.seeds, [1, 2, 3]);
  assert.equal(c.metrics.hcClear.base, 0);
  assert.equal(c.metrics.hcClear.cand, 0.3333);
  assert.equal(c.metrics.hcClear.mcnemar.candOnly, 1);
  assert.equal(c.metrics.faWin.diff, 0);
  assert.equal(c.metrics.R.diff, 0);
  assert.equal(c.metrics.dmg.diff, 0);
  assert.equal(c.metrics.hcProgress.diff, 0.1667);
  assert.ok(c.metrics.hcProgress.ci95[0] <= c.metrics.hcProgress.diff && c.metrics.hcProgress.ci95[1] >= c.metrics.hcProgress.diff);
  assert.equal(c.selection.winner, 'candidate');
  assert.equal(c.baseline.summary.hcClear, 0);
  assert.equal(c.candidate.summary.hcClear, 0.3333);
  assert.equal(c.candidate.summary.games, 3);
});

test('selection ranking follows hcClear > hiddenReach > faWin > faProgress > lower dead > dmg > R > median', () => {
  const base = { hcClear: 0.5, hiddenReach: 0.5, faWin: 0.5, faProgress: 0.5, dead: 0.5, dmg: 10, R: 5, median: 5 };
  assert.ok(compareSummarySelection({ ...base, hcClear: 0.6 }, { ...base, dmg: 1000 }) < 0, 'hcClear dominates dmg');
  assert.ok(compareSummarySelection({ ...base, hiddenReach: 0.6 }, { ...base, hcClear: 0.6 }) > 0, 'hcClear beats hiddenReach');
  assert.ok(compareSummarySelection({ ...base, faWin: 0.6, faProgress: 0.5 }, { ...base, faWin: 0.5, faProgress: 1 }) < 0, 'faWin before faProgress');
  assert.ok(compareSummarySelection({ ...base, faProgress: 0.6, dead: 0.5 }, { ...base, faProgress: 0.5, dead: 0 }) < 0, 'faProgress before dead');
  assert.ok(compareSummarySelection({ ...base, dead: 0.4 }, { ...base, dead: 0.5, dmg: 1000 }) < 0, 'lower dead wins');
  assert.ok(compareSummarySelection({ ...base, dmg: 20 }, { ...base, dmg: 10, R: 1000 }) < 0, 'dmg before R');
  assert.ok(compareSummarySelection({ ...base, R: 6 }, { ...base, R: 5, median: 1000 }) < 0, 'R before median');
  assert.ok(compareSummarySelection({ ...base, median: 6 }, base) < 0, 'median last');
  assert.deepEqual(selectionTuple(base), [0.5, 0.5, 0.5, 0.5, -0.5, 10, 5, 5]);

  const ranked = rankSummaries([
    { key: 'b', name: 'B', summary: { ...base, hcClear: 0.4 } },
    { key: 'a', name: 'A', summary: { ...base, hcClear: 0.8 } },
    { key: 'c', name: 'C', summary: { ...base, hcClear: 0.8, hiddenReach: 0.9 } },
  ]);
  assert.deepEqual(ranked.map((r) => r.name), ['C', 'A', 'B']);
  assert.deepEqual(ranked.map((r) => r.rank), [1, 2, 3]);
});

test('registry registration merges seeds under a content+env key and resolves by name/prefix', () => {
  const fp = {
    key: 'a'.repeat(64), version: 'act2autochess', versionShort: 'act2',
    net: { prefix: 'training/models/x', binary: 'training/models/x', json: 'training/models/x.json', netHash: 'n'.repeat(64) },
    envHash: 'e'.repeat(64), tablesHash: 't'.repeat(64), genrsHash: 'g'.repeat(64),
  };
  const summary = summarizeGames([GM(9200000, 9, 30, 5, { win: true, hcl: true, fa: 1, hc: 0.2, hidSum: 100 })]);
  const reg0 = { schema: 1, entries: {} };
  const reg1 = registerScores(reg0, {
    name: 'baseline-act2', tag: 'baseline-act2', kind: 'baseline', fingerprint: fp, statePt: 'training/.runs/x/state.pt',
    iteration: 163, seedRecords: [{ seed: 9200000, games: 100, summary, runDir: 'training/.runs/x/eval', gamesPath: 'training/.runs/x/eval/games.json' }],
  }, { now: '2026-01-01T00:00:00.000Z' });
  assert.equal(Object.keys(reg0.entries).length, 0, 'input registry is not mutated');
  assert.equal(Object.keys(reg1.entries).length, 1);
  const e1 = reg1.entries[fp.key];
  assert.equal(e1.name, 'baseline-act2');
  assert.equal(e1.kind, 'baseline');
  assert.equal(e1.statePt, 'training/.runs/x/state.pt');
  assert.equal(e1.iteration, 163);
  assert.equal(e1.seeds['9200000'].games, 100);
  assert.equal(e1.seeds['9200000'].summary.hcClear, 1);
  assert.equal(e1.seeds['9200000'].summary.hcProgress, 0.2);
  assert.equal(e1.fingerprint.envHash, fp.envHash);

  const summary2 = summarizeGames([GM(9700000, 10, 32, 5, { win: true, fa: 1, hc: 0.3, hidSum: 120 })]);
  const reg2 = registerScores(reg1, {
    name: 'baseline-act2', tag: 'baseline-act2', kind: 'baseline', fingerprint: fp,
    seedRecords: [{ seed: 9700000, games: 100, summary: summary2, tiers: { 100: summary2 } }],
  }, { now: '2026-01-02T00:00:00.000Z' });
  const e2 = reg2.entries[fp.key];
  assert.deepEqual(Object.keys(e2.seeds).sort(), ['9200000', '9700000']);
  assert.equal(e2.createdAt, '2026-01-01T00:00:00.000Z');
  assert.equal(e2.updatedAt, '2026-01-02T00:00:00.000Z');
  assert.equal(e2.statePt, 'training/.runs/x/state.pt');
  assert.equal(resolveEntry(reg2, 'baseline-act2').key, fp.key);
  assert.equal(resolveEntry(reg2, fp.key.slice(0, 10)).key, fp.key);
  assert.throws(() => resolveEntry(reg2, 'missing'), /not found/);

  const agg = aggregateSeedSummaries(e2.seeds);
  assert.equal(agg.runs, 2);
  assert.equal(agg.hcClear, 0.5);
  assert.equal(agg.faWin, 1);
  assert.equal(agg.hcProgress, 0.25);
  const aggTier = aggregateSeedSummaries(e2.seeds, { games: 100 });
  assert.equal(aggTier.hcClear, 0.5);
  const ranked = rankEntries(reg2.entries, { version: 'act2autochess' });
  assert.equal(ranked.length, 1);
  assert.equal(ranked[0].name, 'baseline-act2');
  assert.equal(ranked[0].summary.runs, 2);
});

test('games.jsonl + summary doc shape stays registry compatible', () => {
  const s = summarizeGames([GM(9700000, 9, 30, 5, { win: true, fa: 1, hc: 0.2, hidSum: 100 })]);
  assert.equal(gameRecord(GM(1, 1, 1, 1, {})).ok, true);
  assert.equal(s.faWin, 1);
  assert.ok(gamesJsonl([gameRecord(GM(1, 1, 1, 1, {}))]).endsWith('\n'));
  // loading a missing registry is empty, not an error
  const missing = path.join(os.tmpdir(), `sp-missing-registry-${process.pid}-${Date.now()}.json`);
  const reg = loadRegistry(missing);
  assert.deepEqual(reg, { schema: 1, entries: {} });
});

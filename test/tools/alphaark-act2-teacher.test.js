// act2 (盟约) teacher trajectory collector: pure packing / path helpers (training/tools/act2-teacher.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  ACT2_TEACHER_ENV, TI, TF, act2TeacherPaths, bumpStepStats, callPhaseOrder, classifyMove, concatPacked,
  makeRng, offerBlocked, packTeacherSteps, phaseCode, phaseOf, pickCandidateIndex, resolveCallPhase,
} from '../../training/tools/act2-teacher.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

const tokStep = (nTok, vals = {}) => {
  const ti = new Int16Array(nTok * TI);
  const tf = new Float32Array(nTok * TF);
  for (let t = 0; t < nTok; t++) { ti[t * TI] = t; tf[t * TF] = t + 0.5; }
  if (vals.ti) for (const [i, v] of vals.ti) ti[i] = v;
  return { ti, tf };
};
const cand = (t, a, b, i, y, dyn) => ({ t, A: a, B: b, I: i, Y: y, dyn: Float32Array.from(dyn) });

test('act2TeacherPaths matches fork-training --version act2autochess staging layout', () => {
  const ar = path.join('X:', 'repo', 'training', 'alphaark');
  const p = act2TeacherPaths({ alphaarkRoot: ar });
  assert.equal(p.outRoot, path.join(path.resolve(ar), '.runs', 'fork-act2'));
  assert.equal(p.repo, path.join(path.resolve(ar), '.runs', 'fork-act2', 'repo'));
  assert.equal(p.stagedEcon, path.join(p.repo, 'server', 'ai', 'alphaark', 'econ', 'versions', 'act2autochess'));
  assert.equal(p.tablesSrc, path.join(ROOT, 'training', 'tables', 'versions', 'act2autochess'));
  assert.equal(p.net, path.join(path.resolve(ar), 'models', 'econ-v0.3.1'));
  assert.equal(p.teacherDir, path.join(p.outRoot, 'teacher'));
  const q = act2TeacherPaths({ alphaarkRoot: ar, outRoot: 'Y:/stage', out: 'Y:/teach', net: 'Y:/net' });
  assert.equal(q.repo, path.resolve('Y:/stage', 'repo'));
  assert.equal(q.teacherDir, path.resolve('Y:/teach'));
  assert.equal(q.net, path.resolve('Y:/net'));
});

test('act2 teacher env selects act2 tables, band_amiya and the 92-column morph features', () => {
  assert.equal(ACT2_TEACHER_ENV.ECON_VERSION, 'act2autochess');
  assert.equal(ACT2_TEACHER_ENV.ECON_BAND, 'band_amiya');
  assert.equal(ACT2_TEACHER_ENV.ECON_MORPHFEAT, '1');
  assert.equal(ACT2_TEACHER_ENV.SH_POOL_FEAT, '0');
  assert.equal(ACT2_TEACHER_ENV.ECON_NO_ITEM_SELL, '1');
  assert.equal(ACT2_TEACHER_ENV.SH_ITEM_ROW, '1');
  assert.equal(ACT2_TEACHER_ENV.SH_MAP_FEAT, '1');
});

test('act2 stages map onto existing attention stage slots; act3 stage codes and Rust aliases stay in sync', async () => {
  const attnPath = path.join(ROOT, 'server', 'ai', 'alphaark', 'econ', 'full', 'attn', 'attn.mjs');
  const { STAGES, STAGE_ALIASES, stageCode } = await import(pathToFileURL(attnPath).href);
  const ACT3 = ['act3autochess_m01', 'act3autochess_m02', 'act3autochess_m03', 'act3autochess_m04', 'act3autochess_m05',
    'act3autochess_m06', 'act3autochess_m09', 'act3autochess_m10', 'act3autochess_m11', 'act3autochess_m12'];
  assert.deepEqual(STAGES, ACT3);
  for (let i = 0; i < ACT3.length; i++) assert.equal(stageCode(ACT3[i]), i + 1, `${ACT3[i]} keeps its slot`);
  const expected = {
    act1autochess_m01: 1, act1autochess_m02: 2, act1autochess_m03: 3, act1autochess_m04: 4,
    act2autochess_m01: 5, act2autochess_m02: 6, act2autochess_m03: 7, act2autochess_m04: 8,
  };
  assert.deepEqual(Object.keys(STAGE_ALIASES).sort(), Object.keys(expected).sort());
  for (const [id, code] of Object.entries(expected)) {
    assert.equal(STAGE_ALIASES[id], ACT3[code - 1], `${id} alias target`);
    assert.equal(stageCode(id), code, `${id} mapped code`);
  }
  assert.equal(stageCode('act1autochess_m05'), 0, 'inactive act1 stages stay unknown');
  assert.equal(stageCode('act1autochess_escaped_single'), 0);
  assert.equal(stageCode(null), 0);
  // Every normal V3_1 / V3_1_1 stage id resolves exactly as before (STAGES index + 1, no alias).
  for (const tag of ['act3autochess-v3_1', 'act3autochess-v3_1_1']) {
    const stages = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'versions', tag, 'stages.json'), 'utf8'));
    for (const id of Object.keys(stages)) {
      if (ACT3.includes(id)) assert.equal(stageCode(id), ACT3.indexOf(id) + 1, `${tag} ${id}`);
    }
  }
  // The server and training attention tokenizers are copies of one file.
  const trainingAttn = path.join(ROOT, 'training', 'trainer', 'econ', 'full', 'attn', 'attn.mjs');
  assert.equal(fs.readFileSync(attnPath, 'utf8'), fs.readFileSync(trainingAttn, 'utf8'), 'server/training attn.mjs identical');
  // tokens.rs carries the same STAGES order and alias table (no Rust build needed to check the source parity).
  const rs = fs.readFileSync(path.join(ROOT, 'training', 'engine', 'src', 'econ', 'tokens.rs'), 'utf8');
  const sm = rs.match(/pub const STAGES: \[&str; 10\] = \[([\s\S]*?)\];/);
  assert.ok(sm, 'tokens.rs STAGES present');
  assert.deepEqual([...sm[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]), ACT3);
  const am = rs.match(/pub const STAGE_ALIASES: \[\(&str, &str\); \d+\] = \[([\s\S]*?)\];/);
  assert.ok(am, 'tokens.rs STAGE_ALIASES present');
  const pairs = [...am[1].matchAll(/\("([^"]+)",\s*"([^"]+)"\)/g)].map((m) => [m[1], m[2]]);
  assert.deepEqual(Object.fromEntries(pairs), STAGE_ALIASES);
});

test('phaseCode / bumpStepStats mirror the model prep counters', () => {
  assert.deepEqual(['econ', 'offer', 'card'].map(phaseCode), [0, 1, 2]);
  assert.throws(() => phaseCode('diy'));
  const st = { refreshes: 0, buys: 0, sells: 0, steps: 0 };
  bumpStepStats(st, 'buy');
  bumpStepStats(st, 'refresh');
  bumpStepStats(st, 'sell');
  bumpStepStats(st, 'end');
  bumpStepStats(st, 'buy', false);
  assert.deepEqual(st, { refreshes: 1, buys: 1, sells: 1, steps: 4 });
});

test('packTeacherSteps lays out tokens, candidates, pointers, labels and eval arrays', () => {
  const dyn = 4;
  const s1 = {
    ...tokStep(2, { ti: [[0, 0], [1 * TI, 1], [1 * TI + 5, 9]] }),
    ptr: [[-1, -1], [0, 1]],
    cands: [cand(1, 10, 0, 0, 7, [1, 2, 3, 4]), cand(3, 20, 30, 40, 0, [5, 6, 7, 8])],
    a: 1, round: 3, phase: 'econ', lg: [0.5, -0.25], value: 1.5, eval: 1,
  };
  const s2 = {
    ...tokStep(1),
    ptr: [[-1, -1]],
    cands: [cand(0, 0, 0, 0, 0, [9, 9, 9, 9])],
    a: 0, round: 4, phase: 'card',
  };
  const p = packTeacherSteps([s1, s2], dyn);
  assert.equal(p.N, 2); assert.equal(p.T, 3); assert.equal(p.K, 3);
  assert.deepEqual([...p.tn], [2, 1]);
  assert.deepEqual([...p.kc], [2, 1]);
  assert.equal(p.ti.length, 3 * TI);
  assert.equal(p.tf.length, 3 * TF);
  assert.equal(p.ti[1 * TI], 1);
  assert.equal(p.ti[1 * TI + 5], 9);
  assert.equal(p.tf[1 * TF], 1.5);
  assert.deepEqual([...p.cp], [-1, -1, 0, 1, -1, -1]);
  assert.deepEqual([...p.ct], [1, 3, 0]);
  assert.deepEqual([...p.cA], [10, 20, 0]);
  assert.deepEqual([...p.cB], [0, 30, 0]);
  assert.deepEqual([...p.cI], [0, 40, 0]);
  assert.deepEqual([...p.cY], [7, 0, 0]);
  assert.deepEqual([...p.cd], [1, 2, 3, 4, 5, 6, 7, 8, 9, 9, 9, 9]);
  assert.deepEqual([...p.a], [1, 0]);
  assert.deepEqual([...p.round], [3, 4]);
  assert.deepEqual([...p.phase], [0, 2]);
  assert.deepEqual([...p.lg], [0.5, -0.25, 0]);
  assert.deepEqual([...p.value], [1.5, 0]);
  assert.deepEqual([...p.eval], [1, 0]);
  assert.throws(() => packTeacherSteps([{ ...s1, a: 2 }], dyn), /label/);
  assert.throws(() => packTeacherSteps([{ ...s1, tf: new Float32Array(TF) }], dyn), /misaligned/);
  assert.throws(() => packTeacherSteps([{ ...s1, cands: [cand(1, 0, 0, 0, 0, [1, 2, 3]), s1.cands[1]] }], dyn), /dyn width/);
  assert.throws(() => packTeacherSteps([{ ...s1, ptr: [[0, 999], [0, 1]] }], dyn), /pointer/);
});

test('concatPacked joins games in order and keeps offsets intact', () => {
  const dyn = 2;
  const mk = (n, round, a) => ({
    ...tokStep(n), ptr: [[-1, -1], [-1, -1]],
    cands: [cand(1, 1, 0, 0, 0, [1, 2]), cand(2, 2, 0, 0, 0, [3, 4])],
    a, round, phase: 'econ', lg: [0.1, 0.2], value: round, eval: 1,
  });
  const g1 = packTeacherSteps([mk(2, 1, 0), mk(1, 2, 1)], dyn);
  const g2 = packTeacherSteps([mk(3, 5, 1)], dyn);
  const all = concatPacked([g1, g2], dyn);
  assert.equal(all.N, 3); assert.equal(all.T, 6); assert.equal(all.K, 6);
  assert.deepEqual([...all.tn], [2, 1, 3]);
  assert.deepEqual([...all.kc], [2, 2, 2]);
  assert.deepEqual([...all.a], [0, 1, 1]);
  assert.deepEqual([...all.round], [1, 2, 5]);
  assert.deepEqual([...all.cd], [1, 2, 3, 4, 1, 2, 3, 4, 1, 2, 3, 4]);
  assert.deepEqual([...all.lg], [0.1, 0.2, 0.1, 0.2, 0.1, 0.2].map(Math.fround));
  const empty = concatPacked([], dyn);
  assert.equal(empty.N, 0); assert.equal(empty.K, 0); assert.equal(empty.T, 0); assert.equal(empty.cd.length, 0);
});

test('phaseOf / offerBlocked mirror the model env offer wait rule', () => {
  const mk = (slots, handRoom) => ({
    offers: slots ? [{ slots }] : [],
    handSlot: (kind) => (handRoom[kind] == null ? -1 : handRoom[kind]),
  });
  const openChess = [{ kind: 'chess', sold: false }];
  const openItem = [{ kind: 'item', sold: false }];
  assert.equal(offerBlocked({ offers: [] }), false);
  assert.equal(offerBlocked(mk(openChess, { chess: 0 })), false);
  assert.equal(offerBlocked(mk(openChess, { chess: -1 })), true);
  assert.equal(offerBlocked(mk([{ kind: 'chess', sold: true }], { chess: -1 })), false, 'sold slots are not open');
  const envOn = { ECON_OFFER_WAIT: '1' }, envOff = {};
  assert.equal(phaseOf(null, mk(openChess, { chess: 2 }), envOn), 'offer');
  assert.equal(phaseOf(null, mk(openChess, { chess: -1 }), envOn), 'econ', 'blocked offer waits in econ');
  assert.equal(phaseOf(null, mk(openChess, { chess: -1 }), envOff), 'offer', 'offer wait off: always offer');
  assert.equal(phaseOf(null, mk(null, {}), envOn), 'econ');
  assert.equal(phaseOf(null, mk(openItem, { item: -1 }), envOn), 'econ', 'item offer blocked by equipment row');
});

test('callPhaseOrder / resolveCallPhase record econ actions under an offer in the econ candidate space', () => {
  assert.deepEqual(callPhaseOrder('offer', 'buy'), ['econ']);
  assert.deepEqual(callPhaseOrder('offer', 'refresh'), ['econ']);
  assert.deepEqual(callPhaseOrder('offer', 'bench'), ['econ']);
  assert.deepEqual(callPhaseOrder('offer', 'field'), ['econ']);
  assert.deepEqual(callPhaseOrder('econ', 'buy'), ['econ']);
  assert.deepEqual(callPhaseOrder('offer', 'offer'), ['offer', 'econ']);
  assert.deepEqual(callPhaseOrder('econ', 'offer'), ['econ', 'offer']);
  assert.deepEqual(callPhaseOrder('econ', 'card'), ['card']);

  const econCands = [{ act: { kind: 'end' } }, { act: { kind: 'buy', idx: 2 } }, { act: { kind: 'refresh' } }];
  const offerCands = [{ act: { kind: 'offer', idx: 0 } }, { act: { kind: 'skipOffer' } }];
  const enumerate = (phase) => (phase === 'offer' ? offerCands : econCands);
  const matchCall = (cands, call) => cands.findIndex((c) => {
    const a = c.act;
    if (call.kind === 'offer' || call.kind === 'buy') return a.kind === call.kind && a.idx === call.idx;
    return a.kind === call.kind;
  });
  // legacy teacher buys / refreshes while a reward offer is pending: model offer space has no buy, so label econ
  const buy = resolveCallPhase('offer', { kind: 'buy', idx: 2 }, enumerate, matchCall);
  assert.equal(buy.phase, 'econ');
  assert.equal(buy.k, 1);
  assert.equal(buy.cands, econCands);
  const refresh = resolveCallPhase('offer', { kind: 'refresh' }, enumerate, matchCall);
  assert.equal(refresh.phase, 'econ');
  assert.equal(refresh.k, 2);
  // pickReward is matched in the offer space, also when the model phase was econ (waiting offer)
  const pick = resolveCallPhase('econ', { kind: 'offer', idx: 0 }, enumerate, matchCall);
  assert.equal(pick.phase, 'offer');
  assert.equal(pick.k, 0);
  assert.equal(resolveCallPhase('offer', { kind: 'offer', idx: 1 }, enumerate, matchCall), null, 'unmatched offer stays unmatched');
  // a move classification result marked nonModel is never resolved as a real call
  assert.equal(resolveCallPhase('econ', { kind: 'bay', idx: 9 }, enumerate, matchCall), null);
});

test('classifyMove separates model field/bench candidates from non-model swaps', () => {
  const piece = { kind: 'chess', uid: 7, id: 'c1' };
  const handLoc = { area: 'hand', idx: 0, piece };
  const boardLoc = { area: 'board', key: '9,2', piece };
  assert.deepEqual(classifyMove({ loc: handLoc, to: { area: 'board', row: 9, col: 2 }, deployCount: 1, deployCap: 4 }), { kind: 'field', uid: 7 });
  assert.deepEqual(classifyMove({ loc: boardLoc, to: { area: 'hand', idx: 0 }, handFree: 1 }), { kind: 'bench', uid: 7 });
  assert.deepEqual(
    classifyMove({ loc: handLoc, to: { area: 'board', row: 9, col: 2 }, boardOcc: { kind: 'chess', uid: 9 }, deployCount: 1, deployCap: 4 }),
    { kind: null, nonModel: 'swap' });
  assert.deepEqual(
    classifyMove({ loc: handLoc, to: { area: 'board', row: 9, col: 2 }, deployCount: 4, deployCap: 4 }),
    { kind: null, nonModel: 'swap' });
  assert.deepEqual(
    classifyMove({ loc: handLoc, to: { area: 'board', row: 9, col: 2 }, benched: new Set([7]), deployCount: 1, deployCap: 4 }),
    { kind: null, nonModel: 'fieldAfterBench' });
  assert.deepEqual(
    classifyMove({ loc: boardLoc, to: { area: 'hand', idx: 0 }, handOcc: { kind: 'chess', uid: 8 }, handFree: 1 }),
    { kind: null, nonModel: 'swap' });
  assert.deepEqual(
    classifyMove({ loc: boardLoc, to: { area: 'hand', idx: 0 }, handFree: 0 }),
    { kind: null, nonModel: 'swap' });
  assert.deepEqual(
    classifyMove({ loc: boardLoc, to: { area: 'hand', idx: 0 }, fielded: new Set([7]), handFree: 1 }),
    { kind: null, nonModel: 'benchAfterField' });
  assert.equal(classifyMove({ loc: { area: 'board', piece: { kind: 'token', uid: 3 } }, to: { area: 'hand', idx: 0 }, handFree: 1 }), null);
  assert.equal(classifyMove({ loc: boardLoc, to: { area: 'board', row: 10, col: 3 }, deployCount: 1, deployCap: 4 }), null);
});

test('pickCandidateIndex picks argmax greedily and samples deterministically with temperature', () => {
  assert.equal(pickCandidateIndex([]), 0);
  assert.equal(pickCandidateIndex([0.1, 2.5, 2.5, -3]), 1, 'ties take the first max');
  assert.equal(pickCandidateIndex([-Infinity, -1, -2]), 1);
  assert.equal(pickCandidateIndex([0, 10, 0], 0), 1);
  assert.equal(pickCandidateIndex([0, 10, 0], 0.0, () => 0.99), 1, 'temp 0 is greedy even if rng would pick otherwise');
  const a = makeRng(12345), b = makeRng(12345);
  for (let i = 0; i < 5; i++) assert.equal(a(), b(), 'same seed, same stream');
  const logits = [0, 0, 0];
  const r1 = makeRng(7), r2 = makeRng(7);
  const seq1 = Array.from({ length: 30 }, () => pickCandidateIndex(logits, 1, r1));
  const seq2 = Array.from({ length: 30 }, () => pickCandidateIndex(logits, 1, r2));
  assert.deepEqual(seq1, seq2);
  assert.ok(new Set(seq1).size > 1, 'temperature sampling explores');
  const sharp = makeRng(9);
  let hit = 0;
  for (let i = 0; i < 200; i++) if (pickCandidateIndex([0, 8, 0], 0.5, sharp) === 1) hit++;
  assert.ok(hit > 180, `low temperature concentrates on the best logit (${hit}/200)`);
  assert.equal(pickCandidateIndex([0, 0], 1, () => 0.999999), 1, 'rng at the top of the range picks the last bucket');
});

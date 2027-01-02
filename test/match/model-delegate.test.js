// The AlphaArk strategy-model forward delegation (docs/BOT-STRATEGIES.md §10; MatchModel): the server sends the host
// `b.model { taskId, playerId, kind, url, jsonUrl, tag, input }`, the host's browser answers `b.modelResult
// { taskId, logits, value }`, and the match hands on only a finite logit per candidate (the server itself softmaxes
// and applies the pick). No answer (timeout), `error: true`, an unusable answer, a host change or the prep ending
// resolves null so the server's own net runs the very same tensors; two failures in a row trip the delegation for
// the rest of the match. A reply from anyone but the task's executor is ignored.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeMatch, checkInvariants } from './harness.js';
import { sanitizeModelResult, MODEL_ANSWER_MS, MODEL_FAIL_LIMIT } from '../../server/match/match/model.js';
import { validateC2S, S2C } from '../../shared/protocol.js';

const SEATS = [
  { seat: 0, playerId: 'p_0', name: 'P0', isBot: false, connected: true },
  { seat: 1, playerId: 'p_1', name: 'P1', isBot: false, connected: true },
  { seat: 2, playerId: 'ai_0', name: 'AI0', isBot: true, connected: true },
];
const MODEL = { url: '/alphaark/model/act2autocheck-1.bin', jsonUrl: '/alphaark/model/act2autocheck-1.json', tag: '1' };
const INPUT = { ti: 'AAAA', tf: 'AAAA', tp: null, ptr: [[-1, -1], [-1, -1], [0, 1]], cands: [[1, 0, 0, 0, 0, 'AAAA'], [1, 0, 0, 0, 0, 'AAAA'], [1, 0, 0, 0, 0, 'AAAA']] };
const GOOD = { logits: [0.1, 0.7, -0.2], value: 1.25 };

/** A running co-op match with host delegation on and the model bundle named (p_0 = host), recording b.model frames. */
function setup(o = {}) {
  const h = makeMatch({ mode: 'coop', difficulty: 'NORMAL', seats: SEATS, seed: 5, hostId: 'p_0', botRehearsalDelegate: true, botModel: MODEL, ...o }).start();
  const frames = [], cancels = [];
  h.onSend.push((pid, msg) => {
    if (msg.t === 'b.model') frames.push({ pid, msg });
    if (msg.t === 'b.modelCancel') cancels.push({ pid, msg });
  });
  const ps = h.m.players.get('ai_0');
  return { h, ps, frames, cancels };
}

/** Let the virtual clock run `ms`, then read what the delegation promise settled to (undefined when still pending). */
async function settle(h, p, ms = 0) {
  let out;
  let done = false;
  p.then((v) => { out = v; done = true; });
  h.sched.advance(ms);
  await Promise.resolve();
  await Promise.resolve();
  return { value: out, done };
}

test('protocol: b.modelResult shape and the b.model / b.modelCancel server frames', () => {
  assert.ok(S2C.includes('b.model') && S2C.includes('b.modelCancel'));
  assert.equal(validateC2S({ t: 'b.modelResult', taskId: 't.1', logits: [0.1, 0.2], value: 1 }), null);
  assert.equal(validateC2S({ t: 'b.modelResult', taskId: 't.1', error: true }), null);
  assert.match(validateC2S({ t: 'b.modelResult', taskId: 't.1', logits: 'no', value: 1 }) || '', /bad field logits/);
  assert.match(validateC2S({ t: 'b.modelResult', taskId: 't.1', logits: [0], value: 'no' }) || '', /bad field value/);
  assert.match(validateC2S({ t: 'b.modelResult', logits: [0], value: 1 }) || '', /bad field taskId/);
});

test('sanitizeModelResult keeps one finite logit per candidate and a finite value', () => {
  assert.deepEqual(sanitizeModelResult(GOOD, 3), GOOD);
  assert.deepEqual(sanitizeModelResult({ logits: [0], value: 0 }, 1), { logits: [0], value: 0 });
  for (const bad of [null, {}, { logits: [1], value: 1 }, { logits: [], value: 1 }, { logits: ['1', 2], value: 1 },
    { logits: [1, 2], value: Number.NaN }, { logits: [1, 2], value: '1' }, { logits: [1, 2] }]) {
    assert.equal(sanitizeModelResult(bad, 2), null, JSON.stringify(bad));
  }
  assert.equal(sanitizeModelResult({ logits: [Number.POSITIVE_INFINITY, 1], value: 1 }, 2), null);
});

test('delegation off, no model bundle or no host: nothing is sent and the caller falls back at once', async () => {
  for (const o of [{ botRehearsalDelegate: false }, { botModel: null }, { hostId: 'ai_0' }]) {
    const h = makeMatch({ mode: 'coop', difficulty: 'NORMAL', seats: SEATS, seed: 5, hostId: 'p_0', botRehearsalDelegate: true, botModel: MODEL, ...o }).start();
    assert.equal(await h.m.delegateModel({ ps: h.m.players.get('ai_0'), kind: 'econ', input: INPUT }), null);
    assert.equal(h.m.modelStats.delegated, 0);
    h.m.dispose();
  }
});

test('the host\'s answer is checked and handed on; a frame from another seat or the wrong length is ignored', async () => {
  const { h, ps, frames } = setup();
  const p = h.m.delegateModel({ ps, kind: 'econ', input: INPUT });
  assert.equal(frames.length, 1);
  const { pid, msg } = frames[0];
  assert.equal(pid, 'p_0');
  assert.deepEqual({ t: msg.t, playerId: msg.playerId, kind: msg.kind, url: msg.url, jsonUrl: msg.jsonUrl, tag: msg.tag }, { t: 'b.model', playerId: 'ai_0', kind: 'econ', url: MODEL.url, jsonUrl: MODEL.jsonUrl, tag: MODEL.tag });
  assert.equal(msg.input.ti, INPUT.ti);
  assert.equal(h.m.modelStats.delegated, 1);
  // the teammate's reply is not the executor's; a wrong logit count / non-finite logit resolves null (no retry)
  assert.equal(h.m.handle('p_1', { t: 'b.modelResult', taskId: msg.taskId, ...GOOD }).ok, true);
  assert.equal((await settle(h, p, 1)).done, false, 'p_1 cannot answer the host\'s task');
  assert.equal(h.m.handle('p_0', { t: 'b.modelResult', taskId: msg.taskId, logits: [0.1], value: 1 }).ok, true);
  const first = await settle(h, p);
  assert.equal(first.done, true);
  assert.equal(first.value, null, 'a logit count other than the candidate count is an unusable answer');
  assert.equal(h.m.modelStats.answered, 0);
  assert.equal(h.m.modelStats.takeovers, 1);

  const p2 = h.m.delegateModel({ ps, kind: 'econ', input: INPUT });
  h.m.handle('p_0', { t: 'b.modelResult', taskId: frames[1].msg.taskId, ...GOOD });
  assert.deepEqual((await settle(h, p2)).value, GOOD);
  assert.equal(h.m.modelStats.answered, 1);
  // a repeated answer and an unknown task change nothing
  assert.equal(h.m.handle('p_0', { t: 'b.modelResult', taskId: frames[0].msg.taskId, logits: [0, 0, 0], value: 0 }).ok, true);
  assert.equal(h.m.handle('p_0', { t: 'b.modelResult', taskId: 'no.such.task', logits: [0], value: 0 }).ok, true);
  assert.deepEqual(h.m.modelStats, { delegated: 2, answered: 1, takeovers: 1 });
  checkInvariants(h.m);
  h.m.dispose();
});

test('two failures in a row stop delegation for the match and release the passes still waiting', async () => {
  const { h, ps, frames } = setup({ botModelMs: 1000 });
  assert.equal(MODEL_FAIL_LIMIT, 2);
  assert.equal(MODEL_ANSWER_MS, 4000);
  // first: the browser says it cannot run a model
  const p1 = h.m.delegateModel({ ps, kind: 'econ', input: INPUT });
  h.m.handle('p_0', { t: 'b.modelResult', taskId: frames[0].msg.taskId, error: true });
  assert.equal((await settle(h, p1)).value, null);
  assert.equal(h.m._modelTripped, false, 'one failure does not trip the delegation');
  // second: no answer within the timeout — the waiting task is cancelled on the host and the breaker trips
  const p2 = h.m.delegateModel({ ps, kind: 'econ', input: INPUT });
  const p3 = h.m.delegateModel({ ps, kind: 'econ', input: INPUT });
  assert.equal(frames.length, 3);
  const s2 = await settle(h, p2, 1000);
  assert.equal(s2.done, true);
  assert.equal(s2.value, null);
  assert.equal((await settle(h, p3)).value, null, 'the other waiting pass is released at once');
  assert.equal(h.m._modelTripped, true);
  assert.deepEqual(frames.map((f) => f.msg.taskId), [frames[0].msg.taskId, frames[1].msg.taskId, frames[2].msg.taskId]);
  assert.equal(h.m.modelStats.delegated, 3);
  // nothing more is sent to the host for this match
  assert.equal(await h.m.delegateModel({ ps, kind: 'econ', input: INPUT }), null);
  assert.equal(frames.length, 3);
  h.m.dispose();
});

test('a host change resolves null without tripping, and the new host is asked next', async () => {
  const { h, ps, frames, cancels } = setup();
  const p1 = h.m.delegateModel({ ps, kind: 'econ', input: INPUT });
  h.m.setHost('p_1');
  assert.equal((await settle(h, p1)).value, null);
  assert.deepEqual(cancels, [{ pid: 'p_0', msg: { t: 'b.modelCancel', taskId: frames[0].msg.taskId } }]);
  assert.equal(h.m._modelTripped, false);
  const p2 = h.m.delegateModel({ ps, kind: 'econ', input: INPUT });
  assert.equal(frames[1].pid, 'p_1');
  h.m.handle('p_1', { t: 'b.modelResult', taskId: frames[1].msg.taskId, ...GOOD });
  assert.deepEqual((await settle(h, p2)).value, GOOD);
  assert.deepEqual(h.m.modelStats, { delegated: 2, answered: 1, takeovers: 1 });
  h.m.dispose();
});

test('ending the prep or disposing the match drops every waiting pass', async () => {
  const { h, ps, frames, cancels } = setup();
  const p1 = h.m.delegateModel({ ps, kind: 'econ', input: INPUT });
  h.m._cancelModel();
  assert.equal((await settle(h, p1)).value, null);
  assert.equal(cancels[0].msg.taskId, frames[0].msg.taskId);
  assert.equal(h.m._modelTasks.size, 0);
  h.m.dispose();
});

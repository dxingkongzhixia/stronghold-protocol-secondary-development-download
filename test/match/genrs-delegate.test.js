// The AlphaArk placement request delegated to the room's host (docs/BOT-STRATEGIES.md, "Placement on the host";
// MatchGenRs): the server sends the host `b.genrs { taskId, playerId, url, tag, body }`, the host's browser answers
// `b.genrsResult { taskId, result }` over the snapshot the server sent, and the match hands only the bounded plan
// fields on (the caller re-validates it against the board with genCheck). No answer (timeout), `error: true` (the
// browser cannot run it), an unusable result, a host change or the prep ending resolves null so the server's own
// Worker runs the very same request; a reply from anyone but the task's executor is ignored.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeMatch, checkInvariants } from './harness.js';
import { sanitizeGenRsResult, GENRS_ANSWER_MS } from '../../server/match/match/genrs.js';
import { validateC2S, S2C } from '../../shared/protocol.js';

const SEATS = [
  { seat: 0, playerId: 'p_0', name: 'P0', isBot: false, connected: true },
  { seat: 1, playerId: 'p_1', name: 'P1', isBot: false, connected: true },
  { seat: 2, playerId: 'ai_0', name: 'AI0', isBot: true, connected: true },
];
const BUNDLE = { url: '/alphaark/placement.genrs', tag: 'abc-1' };
const GOOD = { plan: [['u1', 'k1', 'RIGHT'], [2, 'k2', 'UP']], gain: 12.5, src: 'net', mode: 'b' };

/** A running co-op match with the placement delegation on (p_0 = host), recording every `b.genrs` / cancel frame. */
function setup(o = {}) {
  const h = makeMatch({ mode: 'coop', difficulty: 'NORMAL', seats: SEATS, seed: 5, hostId: 'p_0', botRehearsalDelegate: true, botGenRs: BUNDLE, ...o }).start();
  const genrs = [], cancels = [];
  h.onSend.push((pid, msg) => {
    if (msg.t === 'b.genrs') genrs.push({ pid, msg });
    if (msg.t === 'b.genrsCancel') cancels.push({ pid, msg });
  });
  const ps = h.m.players.get('ai_0');
  return { h, ps, genrs, cancels };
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

test('protocol: b.genrsResult shape and the b.genrs / b.genrsCancel server frames', () => {
  assert.ok(S2C.includes('b.genrs') && S2C.includes('b.genrsCancel'));
  assert.equal(validateC2S({ t: 'b.genrsResult', taskId: 't.1', result: GOOD }), null);
  assert.equal(validateC2S({ t: 'b.genrsResult', taskId: 't.1', error: true }), null);
  assert.match(validateC2S({ t: 'b.genrsResult', taskId: 't.1', result: { plan: 'no' } }) || '', /bad field result/);
  const padded = { plan: [] };
  for (let i = 0; i < 16; i++) padded['k' + i] = i;
  assert.match(validateC2S({ t: 'b.genrsResult', taskId: 't.1', result: padded }) || '', /bad field result/);
  // the generator's own response (11 keys: plan, src, changed, mode, vStart, vPick, gain, fallback, illegal, ms, plans)
  assert.equal(validateC2S({ t: 'b.genrsResult', taskId: 't.1', result: { plan: [], src: 'net', changed: false, mode: 'b', vStart: 0, vPick: 0, gain: null, fallback: null, illegal: null, ms: 1, plans: null } }), null);
  assert.match(validateC2S({ t: 'b.genrsResult', result: GOOD }) || '', /bad field taskId/);
});

test('sanitizeGenRsResult keeps only the bounded plan fields', () => {
  assert.deepEqual(sanitizeGenRsResult(GOOD), GOOD);
  assert.deepEqual(sanitizeGenRsResult({ plan: [], gain: Number.NaN, src: 'x'.repeat(99), mode: 7, extra: 'drop' }), { plan: [] });
  for (const bad of [null, undefined, 'x', [], {}, { plan: 'no' }, { plan: [['u']] }, { plan: [['', 'k', 'UP']] }, { plan: [[1.5, 'k', 'UP']] }, { plan: [['u', 'k', 3]] }, { plan: [['u', 42, 'UP']] }]) {
    assert.equal(sanitizeGenRsResult(bad), null, JSON.stringify(bad));
  }
  const big = { plan: Array.from({ length: 257 }, (_, i) => [`u${i}`, 'k', 'UP']) };
  assert.equal(sanitizeGenRsResult(big), null);
});

test('delegation off, no bundle or no host: nothing is sent and the caller falls back at once', async () => {
  for (const o of [{ botRehearsalDelegate: false }, { botGenRs: null }, { hostId: 'ai_0' }]) {
    const h = makeMatch({ mode: 'coop', difficulty: 'NORMAL', seats: SEATS, seed: 5, hostId: 'p_0', botRehearsalDelegate: true, botGenRs: BUNDLE, ...o }).start();
    assert.equal(await h.m.delegateGenRs({ ps: h.m.players.get('ai_0'), body: {} }), null);
    assert.equal(h.m.genRsStats.delegated, 0);
    h.m.dispose();
  }
});

test('the host\'s answer is handed on as the bounded plan; a frame from another seat is ignored', async () => {
  const { h, ps, genrs } = setup();
  const p = h.m.delegateGenRs({ ps, body: { state: { a: 1 }, seed: 7 } });
  assert.equal(genrs.length, 1);
  const { pid, msg } = genrs[0];
  assert.equal(pid, 'p_0');
  assert.equal(msg.t, 'b.genrs');
  assert.equal(msg.playerId, 'ai_0');
  assert.equal(msg.url, BUNDLE.url);
  assert.equal(msg.tag, BUNDLE.tag);
  assert.deepEqual(msg.body, { state: { a: 1 }, seed: 7 });
  assert.equal(h.m.genRsStats.delegated, 1);
  // the teammate's reply is not the executor's
  assert.equal(h.m.handle('p_1', { t: 'b.genrsResult', taskId: msg.taskId, result: GOOD }).ok, true);
  assert.equal((await settle(h, p, 1)).done, false, 'p_1 cannot answer the host\'s task');
  assert.equal(h.m.handle('p_0', { t: 'b.genrsResult', taskId: msg.taskId, result: { ...GOOD, extra: 'drop' } }).ok, true);
  assert.deepEqual((await settle(h, p)).value, GOOD);
  assert.deepEqual(h.m.genRsStats, { delegated: 1, answered: 1, takeovers: 0 });
  // a repeated answer and an unknown task change nothing
  assert.equal(h.m.handle('p_0', { t: 'b.genrsResult', taskId: msg.taskId, result: { plan: [] } }).ok, true);
  assert.equal(h.m.handle('p_0', { t: 'b.genrsResult', taskId: 'no.such.task', result: GOOD }).ok, true);
  assert.deepEqual(h.m.genRsStats, { delegated: 1, answered: 1, takeovers: 0 });
  checkInvariants(h.m);
  h.m.dispose();
});

test('error: true and a shape-valid but unusable result both resolve null at once (the server runs the request)', async () => {
  const { h, ps, genrs } = setup();
  const p1 = h.m.delegateGenRs({ ps, body: {} });
  h.m.handle('p_0', { t: 'b.genrsResult', taskId: genrs[0].msg.taskId, error: true });
  assert.equal((await settle(h, p1)).value, null);
  const p2 = h.m.delegateGenRs({ ps, body: {} });
  // plan entries must be strings: protocol shape passes, sanitizeGenRsResult refuses
  h.m.handle('p_0', { t: 'b.genrsResult', taskId: genrs[1].msg.taskId, result: { plan: [['u1', 42, 'RIGHT']] } });
  assert.equal((await settle(h, p2)).value, null);
  assert.deepEqual(h.m.genRsStats, { delegated: 2, answered: 0, takeovers: 2 });
  h.m.dispose();
});

test('no answer within the timeout resolves null and cancels the task on the host', async () => {
  const { h, ps, genrs, cancels } = setup({ botGenRsMs: 1200 });
  assert.equal(GENRS_ANSWER_MS, 8000);
  const p = h.m.delegateGenRs({ ps, body: {} });
  assert.equal((await settle(h, p, 1000)).done, false, 'still waiting before the timeout');
  const { done, value } = await settle(h, p, 400);
  assert.equal(done, true);
  assert.equal(value, null);
  assert.deepEqual(cancels, [{ pid: 'p_0', msg: { t: 'b.genrsCancel', taskId: genrs[0].msg.taskId } }]);
  assert.equal(h.m.genRsStats.takeovers, 1);
  // the late answer after the timeout is ignored
  h.m.handle('p_0', { t: 'b.genrsResult', taskId: genrs[0].msg.taskId, result: GOOD });
  assert.equal(h.m.genRsStats.answered, 0);
  h.m.dispose();
});

test('a host change and the prep ending both resolve null and cancel the pending task', async () => {
  const { h, ps, genrs, cancels } = setup();
  const p1 = h.m.delegateGenRs({ ps, body: {} });
  h.m.setHost('p_1');
  assert.equal((await settle(h, p1)).value, null);
  assert.deepEqual(cancels.map((c) => c.msg.taskId), [genrs[0].msg.taskId]);
  h.m.setHost('p_0');
  const p2 = h.m.delegateGenRs({ ps, body: {} });
  h.m._cancelGenRs();
  assert.equal((await settle(h, p2)).value, null);
  assert.equal(cancels.at(-1).msg.taskId, genrs[1].msg.taskId);
  // the host change is a takeover; the prep ending drops the second task without counting one
  assert.equal(h.m.genRsStats.takeovers, 1);
  assert.equal(h.m._genRsTasks.size, 0);
  h.m.dispose();
});

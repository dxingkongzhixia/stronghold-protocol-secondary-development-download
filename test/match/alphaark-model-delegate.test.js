// AlphaArk strategy-model delegation to the host's browser (docs/BOT-STRATEGIES.md §10): every forward pass of the
// prep economy loop is offered to the host (b.model); the host's answer (the same logits computed from the tensors
// the frame carried) becomes the bot's pick. A match with an answering host plays exactly the match the server-only
// run plays (same boards, funds and levels), every pass was answered and none ran on the server; a host that answers
// `error: true` trips the delegation after MODEL_FAIL_LIMIT passes and the server's own net finishes the match with
// the same result. Skips when the external aligned model or the placement bundle are not installed (gitignored).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PHASE } from '../../shared/constants.js';
import { makeMatch, DATA, checkInvariants } from './harness.js';
import { prepareAlphaArkBot, attachAlphaArkToMatch, alphaArkModelForVersion } from '../../server/match/botAlphaArk.js';
import { loadAttn, forward } from '../../server/ai/alphaark/econ/full/attn/attn.mjs';
import { loadGenRs } from '../../server/ai/alphaark/gen/genrs.js';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const BUNDLE = path.join(REPO, 'training', '.runs', 'fork-act2', 'genrs', 'placement-act2.genrs');
const MODEL = alphaArkModelForVersion('act2autochess', {});
const WHY = !fs.existsSync(BUNDLE) ? `placement bundle not present: ${BUNDLE}`
  : !(MODEL && fs.existsSync(MODEL) && fs.existsSync(MODEL + '.json')) ? 'aligned AlphaArk model weights are not installed' : false;
const QUIET = { info() {}, warn() {}, error() {}, debug() {} };
const MODEL_BUNDLE = { url: '/alphaark/model/act2autochess.test.bin', jsonUrl: '/alphaark/model/act2autochess.test.json', tag: 'test-1' };
const GENRS_BUNDLE = { url: '/alphaark/placement.genrs', tag: 'test-1' };

const TYPES = { ti: Int16Array, tf: Float32Array, tp: Float32Array, dyn: Float32Array };
/** Decode a b.model input the way public/js/ai/modelWorker.js does. */
function decodeInput(input) {
  const typed = (s, Type) => { const b = Buffer.from(s, 'base64'); return new Type(b.buffer, b.byteOffset, Math.floor(b.byteLength / Type.BYTES_PER_ELEMENT)); };
  return {
    ti: typed(input.ti, TYPES.ti), tf: typed(input.tf, TYPES.tf), tp: input.tp ? typed(input.tp, TYPES.tp) : null,
    ptr: input.ptr, cands: input.cands.map((c) => ({ t: c[0], A: c[1], B: c[2], I: c[3], Y: c[4], dyn: typed(c[5], TYPES.dyn) })),
  };
}

/** The state a bot's decisions show up in: every seat's board, hand, funds, level and LP. */
const stateOf = (m) => JSON.stringify([...m.players.values()].map((ps) => ({
  board: [...ps.board.entries()].map(([k, p]) => [k, p.id, p.dir ?? null]).sort(),
  hand: ps.hand.map((p) => p && p.id), funds: ps.funds, level: ps.shop.level, lp: ps.lp,
})));
const copy = (v) => JSON.parse(v);

/**
 * Drive the virtual scheduler like the real event loop: after every callback, drain microtasks, because a delegated
 * forward answers by resolving a Promise whose continuation the prep driver schedules on the virtual clock.
 */
async function driveAsync(h, pred, maxSteps = 4e6) {
  for (let i = 0; i < maxSteps; i++) {
    if (pred()) return true;
    const pending = h.m._botPending && h.m._botPending.size > 0;
    if (pending || h.sched.nextAt() == null) {
      for (let k = 0; k < 6; k++) await Promise.resolve();
      if (pred()) return true;
      if (pending && h.sched.nextAt() == null) continue; // microtasks still settling the awaited hook
    }
    if (!h.sched.runNext()) {
      await new Promise((r) => setImmediate(r));
      if (!pred() && h.sched.nextAt() == null) return false;
    }
    // let a promise resolved by this callback schedule its continuation before the next virtual callback runs
    for (let k = 0; k < 4; k++) await Promise.resolve();
  }
  return !!pred();
}

/**
 * Play a default-version co-op match (one human, one AlphaArk seat) to the SETTLE view of round `round`.
 * host: 'answer' (the host's browser computes every forward from the frame), 'error' (answers error: true) or
 * 'local' (no botModel: the server's own net runs everything).
 */
async function play(ai, round, host, opts = {}) {
  const h = makeMatch({ mode: 'coop', difficulty: 'NORMAL', humans: 1, bots: 1, seed: 5, botRehearsal: 0,
    botRehearsalDelegate: true, hostId: 'p_0', botGenRs: GENRS_BUNDLE, ...(host === 'local' ? {} : { botModel: MODEL_BUNDLE }), ...opts });
  assert.equal(attachAlphaArkToMatch(h.m, ai), true);
  const gen = loadGenRs(BUNDLE);
  const net = host === 'answer' ? loadAttn(MODEL) : null;
  const frames = { model: 0, genrs: 0 };
  h.onSend.push((pid, msg) => {
    if (msg.t === 'b.genrs') {
      frames.genrs++;
      const result = gen.respond(structuredClone(msg.body));
      h.sched.setTimeout(() => { h.m.handle(pid, { t: 'b.genrsResult', taskId: msg.taskId, result }); }, 0);
    } else if (msg.t === 'b.model') {
      frames.model++;
      assert.equal(pid, 'p_0', 'the request goes to the host');
      assert.equal(msg.url, MODEL_BUNDLE.url);
      assert.equal(msg.jsonUrl, MODEL_BUNDLE.jsonUrl);
      if (host === 'answer') {
        const d = decodeInput(msg.input);
        const out = forward(net, d.ti, d.tf, d.ptr, d.cands, d.tp);
        const reply = { t: 'b.modelResult', taskId: msg.taskId, logits: Array.from(out.logits), value: out.value };
        h.sched.setTimeout(() => { h.m.handle(pid, reply); }, 0);
      } else {
        h.sched.setTimeout(() => { h.m.handle(pid, { t: 'b.modelResult', taskId: msg.taskId, error: true }); }, 0);
      }
    }
  });
  h.start();
  h.autoHumans();
  await driveAsync(h, () => (h.m.phase === PHASE.SETTLE && h.m.round >= round) || h.ended != null);
  assert.ok(h.ended != null || (h.m.phase === PHASE.SETTLE && h.m.round >= round), `round ${round} reached`);
  assert.equal(h.m.errorCount, 0, h.logs.error.join('\n'));
  checkInvariants(h.m);
  const bot = h.m.players.get('ai_0');
  assert.ok((bot._up.rounds || []).length >= round - 1, `the bot finished its prep in every round (${(bot._up.rounds || []).length})`);
  assert.ok(bot.board.size > 0, 'the bot placed units on its board');
  const state = stateOf(h.m), stats = { ...h.m.modelStats }, genrsStats = { ...h.m.genRsStats }, tripped = h.m._modelTripped;
  h.m.dispose();
  return { state, stats, genrsStats, tripped, frames };
}

test('an answering host plays the server-only match exactly: every forward pass was answered on the host', { skip: WHY }, async () => {
  const prev = process.env.SP_ALPHAARK_GEN_RS;
  process.env.SP_ALPHAARK_GEN_RS = BUNDLE;
  try {
    const ai = await prepareAlphaArkBot({ data: DATA, log: QUIET });
    assert.ok(ai, 'the AlphaArk model preparation succeeds');
    const local = await play(ai, 2, 'local');
    const delegated = await play(ai, 2, 'answer');
    assert.ok(delegated.frames.model >= 5, `several forward passes were delegated (${delegated.frames.model})`);
    assert.equal(delegated.stats.delegated, delegated.frames.model);
    assert.equal(delegated.stats.answered, delegated.frames.model, 'every pass was answered by the host');
    assert.equal(delegated.stats.takeovers, 0, 'the server net was not needed');
    assert.equal(delegated.tripped, false);
    assert.equal(delegated.genrsStats.delegated, delegated.frames.genrs);
    assert.equal(delegated.genrsStats.answered, delegated.frames.genrs);
    assert.equal(delegated.state, local.state, 'the same boards, funds and levels as the server-only run');
    assert.equal(local.stats.delegated, 0);
    assert.deepEqual(copy(local.state), JSON.parse(local.state));
  } finally {
    if (prev === undefined) delete process.env.SP_ALPHAARK_GEN_RS; else process.env.SP_ALPHAARK_GEN_RS = prev;
  }
});

test('a host that cannot run the model trips the delegation after two passes and the server net finishes identically', { skip: WHY }, async () => {
  const prev = process.env.SP_ALPHAARK_GEN_RS;
  process.env.SP_ALPHAARK_GEN_RS = BUNDLE;
  try {
    const ai = await prepareAlphaArkBot({ data: DATA, log: QUIET });
    assert.ok(ai, 'the AlphaArk model preparation succeeds');
    const local = await play(ai, 2, 'local');
    const refused = await play(ai, 2, 'error');
    assert.equal(refused.tripped, true, 'two refused passes stop delegation for the match');
    assert.equal(refused.stats.delegated, 2);
    assert.equal(refused.stats.answered, 0);
    assert.equal(refused.stats.takeovers, 2);
    assert.equal(refused.frames.model, 2, 'no further forward pass is sent to the host');
    assert.equal(refused.state, local.state, 'the same boards, funds and levels as the server-only run');
  } finally {
    if (prev === undefined) delete process.env.SP_ALPHAARK_GEN_RS; else process.env.SP_ALPHAARK_GEN_RS = prev;
  }
});

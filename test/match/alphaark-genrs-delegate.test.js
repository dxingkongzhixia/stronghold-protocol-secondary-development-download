// AlphaArk placement on the host's browser (docs/BOT-STRATEGIES.md, "Placement on the host"): a default-version
// in-process match with a served bundle offers each placement request to the host (b.genrs); the host's answer (the
// generator's response over the snapshot the server sent) is validated against the board (genCheck) and becomes the
// bot's placement. The server's own Worker is not asked when the host answered. Skips when the external aligned model
// weights or the placement bundle are not installed (both are gitignored).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PHASE } from '../../shared/constants.js';
import { makeMatch, DATA, checkInvariants } from './harness.js';
import { prepareAlphaArkBot, attachAlphaArkToMatch } from '../../server/match/botAlphaArk.js';
import { loadGenRs } from '../../server/ai/alphaark/gen/genrs.js';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const BUNDLE = path.join(REPO, 'training', '.runs', 'fork-act2', 'genrs', 'placement-act2.genrs');
const MODEL = path.join(REPO, 'training', 'models', 'aligned', 'act2autochess');
const WHY = !fs.existsSync(BUNDLE) ? `placement bundle not present: ${BUNDLE}` : !fs.existsSync(MODEL) ? 'aligned AlphaArk model weights are not installed' : false;
const QUIET = { info() {}, warn() {}, error() {}, debug() {} };

/** Virtual time driven like the real event loop: drain microtasks after each callback (a delegated answer resumes via Promise). */
async function driveAsync(h, pred, maxSteps = 4e6) {
  for (let i = 0; i < maxSteps; i++) {
    if (pred()) return true;
    const pending = h.m._botPending && h.m._botPending.size > 0;
    if (pending || h.sched.nextAt() == null) {
      for (let k = 0; k < 6; k++) await Promise.resolve();
      if (pred()) return true;
      if (pending && h.sched.nextAt() == null) continue;
    }
    if (!h.sched.runNext()) {
      await new Promise((r) => setImmediate(r));
      if (!pred() && h.sched.nextAt() == null) return false;
    }
    for (let k = 0; k < 4; k++) await Promise.resolve();
  }
  return !!pred();
}

test('AlphaArk offers its placement request to the host browser and applies the validated plan', { skip: WHY }, async () => {
  const prev = process.env.SP_ALPHAARK_GEN_RS;
  process.env.SP_ALPHAARK_GEN_RS = BUNDLE;
  try {
    const ai = await prepareAlphaArkBot({ data: DATA, log: QUIET });
    assert.ok(ai, 'the AlphaArk model preparation succeeds');
    assert.equal(ai.genRs, BUNDLE, 'the prepared bot runs the in-process generator');
    const h = makeMatch({ mode: 'coop', difficulty: 'NORMAL', humans: 1, bots: 1, seed: 5, botRehearsal: 0,
      botRehearsalDelegate: true, hostId: 'p_0', botGenRs: { url: '/alphaark/placement.genrs', tag: 'test-1' } });
    assert.equal(attachAlphaArkToMatch(h.m, ai), true);
    h.start();
    h.autoHumans();
    const gen = loadGenRs(BUNDLE);
    const tasks = [];
    h.onSend.push((pid, msg) => {
      if (msg.t !== 'b.genrs') return;
      assert.equal(pid, 'p_0', 'the request goes to the host');
      assert.equal(msg.url, '/alphaark/placement.genrs');
      assert.equal(msg.tag, 'test-1');
      tasks.push(msg.taskId);
      // the host browser's Worker answers over the snapshot the frame carried (synchronously here, as its plan)
      const result = gen.respond(structuredClone(msg.body));
      h.sched.setTimeout(() => {
        assert.equal(h.m.handle(pid, { t: 'b.genrsResult', taskId: msg.taskId, result }).ok, true);
      }, 0);
    });
    await driveAsync(h, () => (h.m.phase === PHASE.SETTLE && h.m.round >= 2) || h.ended != null);
    assert.equal(h.m.errorCount, 0, h.logs.error.join('\n'));
    const bot = h.m.players.get('ai_0');
    assert.ok((bot._up.rounds || []).length >= 1, 'the bot finished its prep');
    assert.ok(bot.board.size > 0, 'the delegated placement was applied to the board');
    assert.ok(tasks.length >= 1, 'the host was asked for at least one placement');
    assert.equal(h.m.genRsStats.delegated, tasks.length);
    assert.equal(h.m.genRsStats.answered, tasks.length, 'every request was answered by the host');
    assert.equal(h.m.genRsStats.takeovers, 0, 'the server Worker was not needed');
    checkInvariants(h.m);
    h.m.dispose();
  } finally {
    if (prev === undefined) delete process.env.SP_ALPHAARK_GEN_RS; else process.env.SP_ALPHAARK_GEN_RS = prev;
  }
});

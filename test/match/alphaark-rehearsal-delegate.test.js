// AlphaArk's layout rehearsal goes through the same delegated host-browser path as the legacy bot: prepEnd returns
// the delegated job to the prep driver, the host's pick is applied on the second prepEnd and the seat presses Ready.
// Skips when the external aligned model weights are not installed (weights are gitignored).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PHASE } from '../../shared/constants.js';
import { makeMatch, DATA, checkInvariants } from './harness.js';
import { attachRehearsalHost } from './simClient.js';
import { prepareAlphaArkBot, attachAlphaArkToMatch } from '../../server/match/botAlphaArk.js';

test('AlphaArk delegates its layout rehearsal to the host browser and applies the pick', async (t) => {
  const prev = process.env.SP_ALPHAARK_REHEARSAL;
  process.env.SP_ALPHAARK_REHEARSAL = '2';
  try {
    const ai = await prepareAlphaArkBot({ data: DATA, log: { info() {}, warn() {}, error() {} } });
    if (!ai) { t.skip('aligned AlphaArk model weights are not installed'); return; }
    const h = makeMatch({ mode: 'coop', difficulty: 'NORMAL', humans: 1, bots: 1, seed: 5, botRehearsal: 2,
      botRehearsalDelegate: true, hostId: 'p_0' });
    assert.equal(attachAlphaArkToMatch(h.m, ai), true);
    h.start();
    h.autoHumans();
    const host = attachRehearsalHost(h);
    h.run(() => (h.m.phase === PHASE.SETTLE && h.m.round >= 2) || h.ended != null, { maxSteps: 8e6 });
    assert.equal(h.m.errorCount, 0, h.logs.error.join('\n'));
    assert.ok(host.tasks.length >= 1, 'the host answered at least one delegated rehearsal');
    assert.ok(h.m.rehearsalStats.delegated >= 1);
    assert.equal(h.m.rehearsalStats.takeovers, 0);
    assert.ok(h.m.rehearsalStats.answered >= 1);
    assert.equal(h.m.rehearsalStats.answered, host.answered);
    checkInvariants(h.m);
    h.m.dispose();
  } finally {
    if (prev === undefined) delete process.env.SP_ALPHAARK_REHEARSAL; else process.env.SP_ALPHAARK_REHEARSAL = prev;
  }
});

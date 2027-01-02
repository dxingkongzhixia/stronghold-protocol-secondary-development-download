// The delegated AlphaArk placement request in a real browser (docs/BOT-STRATEGIES.md, "Placement on the host"): the
// page's installer (public/js/battle/genrs.js), its module Worker (public/js/battle/genrsWorker.js, importing the
// browser-safe /alphaark/gen/genrs.js) and the served `.genrs` bundle run a real prep's request in headless Chrome and
// must return exactly the plan Node computes from the same request body — the browser runs the same pure-JS generator,
// so a placement made on the host is the placement the server would make.
//
// Opt-in (starts a browser, needs the gitignored placement bundle and aligned model weights):
//   SIM_E2E=1 node --test test/sim/genrs-worker.browser.test.js   (or RENDER_E2E=1)
import { chromePath } from '../../tools/browser-path.mjs';
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const CHROME = chromePath();
const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const BUNDLE = path.join(REPO, 'training', '.runs', 'fork-act2', 'genrs', 'placement-act2.genrs');
const MODEL = path.join(REPO, 'training', 'models', 'aligned', 'act2autochess');
const enabled = (process.env.RENDER_E2E === '1' || process.env.SIM_E2E === '1') && existsSync(CHROME) && existsSync(BUNDLE) && existsSync(MODEL);
const skip = enabled ? false : 'set SIM_E2E=1 or RENDER_E2E=1 (needs Chrome, the placement bundle and the AlphaArk weights)';

/** The first `b.genrs` frame of a real AlphaArk prep (the host is silent; the task is dropped after capture). */
async function captureTask() {
  const { makeMatch, DATA } = await import('../match/harness.js');
  const { prepareAlphaArkBot, attachAlphaArkToMatch } = await import('../../server/match/botAlphaArk.js');
  const prev = process.env.SP_ALPHAARK_GEN_RS;
  process.env.SP_ALPHAARK_GEN_RS = BUNDLE;
  try {
    const ai = await prepareAlphaArkBot({ data: DATA, log: { info() {}, warn() {}, error() {}, debug() {} } });
    assert.ok(ai, 'the AlphaArk model preparation succeeds');
    const h = makeMatch({ mode: 'coop', difficulty: 'NORMAL', humans: 1, bots: 1, seed: 5, botRehearsal: 0,
      botRehearsalDelegate: true, hostId: 'p_0', botGenRs: { url: '/alphaark/placement.genrs', tag: 'e2e' } }).start();
    attachAlphaArkToMatch(h.m, ai);
    const frames = [];
    h.onSend.push((pid, msg) => { if (msg.t === 'b.genrs') frames.push(msg); });
    h.autoHumans();
    h.run(() => frames.length >= 1 || h.ended != null, { maxSteps: 8e6 });
    h.m.dispose();
    return frames[0] || null;
  } finally {
    if (prev === undefined) delete process.env.SP_ALPHAARK_GEN_RS; else process.env.SP_ALPHAARK_GEN_RS = prev;
  }
}

describe('a delegated placement request in the browser', { skip }, () => {
  let srv, browser, frame, wantPlan;
  before(async () => {
    const puppeteer = (await import('puppeteer-core')).default;
    const { startServer } = await import('../../server/index.js');
    const { loadGenRs } = await import('../../server/ai/alphaark/gen/genrs.js');
    frame = await captureTask();
    assert.ok(frame, 'the match offered a placement request to the host');
    wantPlan = loadGenRs(BUNDLE).respond(structuredClone(frame.body)).plan;
    srv = await startServer({ port: 0, host: '127.0.0.1', quiet: true, genrsBundle: BUNDLE });
    browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--no-first-run'] });
  });
  after(async () => {
    await browser?.close();
    await srv?.close();
  });

  test('the Worker loads the served bundle, runs the request and returns the plan Node computes', { timeout: 120000 }, async () => {
    const page = await browser.newPage();
    const problems = [];
    page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) problems.push(`console: ${m.text()}`); });
    page.on('response', (r) => { if (r.status() >= 400 && !/favicon/.test(r.url())) problems.push(`HTTP ${r.status()} ${r.url()}`); });
    await page.goto(`http://127.0.0.1:${srv.port}/sim/spec.js`);
    const answers = await page.evaluate(async (task) => {
      const { installGenrs } = await import('/js/battle/genrs.js');
      const sent = [];
      const handlers = new Map();
      const net = {
        on(t, fn) { handlers.set(t, fn); return () => handlers.delete(t); },
        send(t, fields) { sent.push({ t, ...fields }); return true; },
      };
      const host = installGenrs({ net });
      handlers.get('b.genrs')(task);
      for (let i = 0; i < 1200 && sent.length < 1; i++) await new Promise((r) => setTimeout(r, 25));
      host.dispose();
      return sent;
    }, frame);
    assert.deepEqual(problems, []);
    assert.equal(answers.length, 1, 'the task was answered');
    const [a] = answers;
    assert.equal(a.t, 'b.genrsResult');
    assert.equal(a.taskId, frame.taskId);
    assert.equal(a.error, undefined, `the Worker ran the request: ${JSON.stringify(a).slice(0, 200)}`);
    assert.deepEqual(a.result.plan, wantPlan, 'the browser plan is the Node plan');

    // a later visit (a new page load in the same browser profile): the bundle comes from Cache Storage, no network request
    const page2 = await browser.newPage();
    const net2 = [];
    page2.on('request', (r) => { if (r.url().includes('/alphaark/placement.genrs')) net2.push(r.url()); });
    await page2.goto(`http://127.0.0.1:${srv.port}/sim/spec.js`);
    const again = await page2.evaluate(async (t) => {
      const { installGenrs } = await import('/js/battle/genrs.js');
      const sent = [];
      const handlers = new Map();
      const net = { on(type, fn) { handlers.set(type, fn); return () => handlers.delete(type); }, send(type, fields) { sent.push({ t: type, ...fields }); return true; } };
      const host = installGenrs({ net });
      handlers.get('b.genrs')(t);
      for (let i = 0; i < 400 && sent.length < 1; i++) await new Promise((r) => setTimeout(r, 25));
      host.dispose();
      return sent;
    }, { ...frame, taskId: frame.taskId + '.again' });
    assert.equal(again.length, 1);
    assert.equal(again[0].error, undefined, 'the second page ran the request');
    assert.deepEqual(again[0].result.plan, wantPlan);
    assert.deepEqual(net2, [], 'the bundle was served from Cache Storage, not downloaded again');
  });
});

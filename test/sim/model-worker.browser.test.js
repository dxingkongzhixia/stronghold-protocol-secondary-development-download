// The delegated AlphaArk strategy-model forward pass in a real browser (docs/BOT-STRATEGIES.md §10): the page's
// installer (public/js/ai/model.js), its module Worker (public/js/ai/modelWorker.js, importing the browser-safe
// /alphaark/econ/full/attn/attn.mjs) and the served attention net run a real prep's forward pass in headless Chrome and
// must return the logits Node computes from the same frame — the browser runs the same forward() code on the same
// weights, so the pick made on the host is the pick the server would make.
//
// Opt-in (starts a browser, needs the gitignored placement bundle and aligned model weights):
//   SIM_E2E=1 node --test test/sim/model-worker.browser.test.js   (or RENDER_E2E=1)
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
const enabled = (process.env.RENDER_E2E === '1' || process.env.SIM_E2E === '1') && existsSync(CHROME) && existsSync(BUNDLE) && existsSync(MODEL) && existsSync(MODEL + '.json');
const skip = enabled ? false : 'set SIM_E2E=1 or RENDER_E2E=1 (needs Chrome, the placement bundle and the AlphaArk weights)';

/** The first `b.model` frame of a real AlphaArk prep (the host never answers; the task is dropped after capture). */
async function captureFrame() {
  const { makeMatch, DATA } = await import('../match/harness.js');
  const { prepareAlphaArkBot, attachAlphaArkToMatch, ALPHAARK_MODEL_URL_BASE } = await import('../../server/match/botAlphaArk.js');
  const prev = process.env.SP_ALPHAARK_GEN_RS;
  process.env.SP_ALPHAARK_GEN_RS = BUNDLE;
  try {
    const ai = await prepareAlphaArkBot({ data: DATA, log: { info() {}, warn() {}, error() {}, debug() {} } });
    assert.ok(ai, 'the AlphaArk model preparation succeeds');
    const h = makeMatch({ mode: 'coop', difficulty: 'NORMAL', humans: 1, bots: 1, seed: 5, botRehearsal: 0,
      botRehearsalDelegate: true, hostId: 'p_0', botGenRs: { url: '/alphaark/placement.genrs', tag: 'e2e' },
      botModel: { url: `${ALPHAARK_MODEL_URL_BASE}/capture.bin`, jsonUrl: `${ALPHAARK_MODEL_URL_BASE}/capture.json`, tag: 'e2e' } });
    attachAlphaArkToMatch(h.m, ai);
    const frames = [];
    h.onSend.push((pid, msg) => { if (msg.t === 'b.model') frames.push(msg); });
    h.start();
    h.autoHumans();
    h.run(() => frames.length >= 1 || h.ended != null, { maxSteps: 8e6 });
    h.m.dispose();
    return frames[0] || null;
  } finally {
    if (prev === undefined) delete process.env.SP_ALPHAARK_GEN_RS; else process.env.SP_ALPHAARK_GEN_RS = prev;
  }
}

describe('a delegated strategy-model forward pass in the browser', { skip }, () => {
  let srv, browser, frame, bundle, want;
  before(async () => {
    const puppeteer = (await import('puppeteer-core')).default;
    const { startServer } = await import('../../server/index.js');
    const { alphaArkModelBundles } = await import('../../server/match/botAlphaArk.js');
    const { loadAttn, forward } = await import('../../server/ai/alphaark/econ/full/attn/attn.mjs');
    frame = await captureFrame();
    assert.ok(frame, 'the match offered a forward pass to the host');
    const bundles = alphaArkModelBundles();
    bundle = bundles.act2autochess || Object.values(bundles)[0] || null;
    assert.ok(bundle, 'the installed default model is served');
    // what Node computes for the same frame's tensors
    const typed = (s, Type) => { const b = Buffer.from(s, 'base64'); return new Type(b.buffer, b.byteOffset, Math.floor(b.byteLength / Type.BYTES_PER_ELEMENT)); };
    const d = {
      ti: typed(frame.input.ti, Int16Array), tf: typed(frame.input.tf, Float32Array), tp: frame.input.tp ? typed(frame.input.tp, Float32Array) : null,
      ptr: frame.input.ptr, cands: frame.input.cands.map((c) => ({ t: c[0], A: c[1], B: c[2], I: c[3], Y: c[4], dyn: typed(c[5], Float32Array) })),
    };
    const out = forward(loadAttn(MODEL), d.ti, d.tf, d.ptr, d.cands, d.tp);
    want = { logits: Array.from(out.logits), value: out.value };
    srv = await startServer({ port: 0, host: '127.0.0.1', quiet: true, genrsBundle: BUNDLE });
    browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--no-first-run'] });
  });
  after(async () => {
    await browser?.close();
    await srv?.close();
  });

  test('the Worker loads the served net, runs the tensors and returns Node\'s logits', { timeout: 120000 }, async () => {
    // the frame from capture names a placeholder URL: use the served net's URLs and tag instead
    const task = { ...frame, url: bundle.url, jsonUrl: bundle.jsonUrl, tag: bundle.tag };
    const page = await browser.newPage();
    const problems = [];
    page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) problems.push(`console: ${m.text()}`); });
    page.on('response', (r) => { if (r.status() >= 400 && !/favicon/.test(r.url())) problems.push(`HTTP ${r.status()} ${r.url()}`); });
    await page.goto(`http://127.0.0.1:${srv.port}/sim/spec.js`);
    const answers = await page.evaluate(async (t) => {
      const { installModel } = await import('/js/ai/model.js');
      const sent = [];
      const handlers = new Map();
      const net = {
        on(type, fn) { handlers.set(type, fn); return () => handlers.delete(type); },
        send(type, fields) { sent.push({ t: type, ...fields }); return true; },
      };
      const host = installModel({ net });
      handlers.get('b.model')(t);
      for (let i = 0; i < 1600 && sent.length < 1; i++) await new Promise((r) => setTimeout(r, 25));
      host.dispose();
      return sent;
    }, task);
    assert.deepEqual(problems, []);
    assert.equal(answers.length, 1, 'the task was answered');
    const [a] = answers;
    assert.equal(a.t, 'b.modelResult');
    assert.equal(a.taskId, frame.taskId);
    assert.equal(a.error, undefined, `the Worker ran the pass: ${JSON.stringify(a).slice(0, 200)}`);
    assert.equal(a.logits.length, want.logits.length);
    for (let i = 0; i < want.logits.length; i++) assert.ok(Math.abs(a.logits[i] - want.logits[i]) < 1e-4, `logit ${i}: ${a.logits[i]} vs ${want.logits[i]}`);
    assert.ok(Math.abs(a.value - want.value) < 1e-4, `value ${a.value} vs ${want.value}`);

    // a later visit (a new page load in the same browser profile): the net comes from Cache Storage, no network request
    const page2 = await browser.newPage();
    const net2 = [];
    page2.on('request', (r) => { if (r.url().includes('/alphaark/model/')) net2.push(r.url()); });
    const problems2 = [];
    page2.on('pageerror', (e) => problems2.push(e.message));
    await page2.goto(`http://127.0.0.1:${srv.port}/sim/spec.js`);
    const again = await page2.evaluate(async (t) => {
      const { installModel } = await import('/js/ai/model.js');
      const sent = [];
      const handlers = new Map();
      const net = { on(type, fn) { handlers.set(type, fn); return () => handlers.delete(type); }, send(type, fields) { sent.push({ t: type, ...fields }); return true; } };
      const host = installModel({ net });
      handlers.get('b.model')(t);
      for (let i = 0; i < 400 && sent.length < 1; i++) await new Promise((r) => setTimeout(r, 25));
      host.dispose();
      return sent;
    }, { ...task, taskId: frame.taskId + '.again' });
    assert.deepEqual(problems2, []);
    assert.equal(again.length, 1);
    assert.equal(again[0].error, undefined, 'the second page ran the pass');
    assert.equal(again[0].taskId, frame.taskId + '.again');
    assert.deepEqual(net2, [], 'the net was served from Cache Storage, not downloaded again');
  });
});

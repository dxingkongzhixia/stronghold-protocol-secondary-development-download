// The host's side of the delegated AlphaArk strategy-model forwards (public/js/ai/model.js): the page fetches the
// attention net once per url+jsonUrl+tag (weights + spec), runs it in one module Worker and answers the match with
// logits/value — or `error: true` when this browser cannot run it, so the server runs its own net at once.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installModel, MAX_PENDING_TASKS } from '../../public/js/ai/model.js';

function fakeNet() {
  const handlers = new Map();
  const net = {
    sent: [],
    on(t, fn) { handlers.set(t, fn); return () => handlers.delete(t); },
    send(t, fields) { net.sent.push({ t, ...fields }); return true; },
    push(msg) { handlers.get(msg && msg.t)?.(msg); },
    status(status) { handlers.get('status')?.({ status }); },
    listeners: () => handlers.size,
  };
  return net;
}

/** A Worker double mirroring ai/modelWorker.js: an async `loaded` once given a net, then one task at a time. */
function fakeWorker({ autoLoad = true } = {}) {
  let handler = null;
  const w = {
    messages: [], terminated: false, onerror: null, loadedTag: null, failLoad: false, logits: [0.25, 0.75], value: 2,
    postMessage(m) {
      w.messages.push(m);
      if (m.t === 'net' && autoLoad) setImmediate(() => {
        if (w.failLoad) { w.reply({ t: 'loadError', tag: m.tag, message: 'bad net' }); return; }
        w.loadedTag = m.tag;
        w.reply({ t: 'loaded', tag: m.tag });
      });
    },
    terminate() { w.terminated = true; },
    reply(msg) { handler?.({ data: msg }); },
    nets: () => w.messages.filter((m) => m.t === 'net'),
    task: () => w.messages.filter((m) => m.t === 'task').pop() || null,
  };
  Object.defineProperty(w, 'onmessage', { get: () => handler, set(fn) { handler = fn; } });
  return w;
}

const URL_ = '/alphaark/model/act2autochess.test.bin';
const JURL = '/alphaark/model/act2autochess.test.json';
const INPUT = { ti: 'AAAA', tf: 'AAAA', tp: null, ptr: [[-1, -1], [-1, -1]], cands: [[1, 0, 0, 0, 0, 'AAAA'], [1, 0, 0, 0, 0, 'AAAA']] };
const task = (id, tag = 't-1') => ({ t: 'b.model', taskId: id, playerId: 'ai_0', kind: 'econ', url: URL_, jsonUrl: JURL, tag, input: INPUT });
const flush = () => new Promise((r) => setImmediate(r));
const settle = async () => { for (let i = 0; i < 4; i++) await flush(); };
const QUIET = { warn() {} };

function fakeFetch() {
  const bytes = [], json = [];
  const fn = async (u) => { bytes.push(u); return new ArrayBuffer(16); };
  fn.calls = bytes;
  const fj = async (u) => { json.push(u); return { kind: 'attn', tensors: [] }; };
  fj.calls = json;
  return { fn, fj };
}

test('a task downloads the net once, loads it in the worker, and the logits are answered', async () => {
  const net = fakeNet();
  const worker = fakeWorker();
  const { fn, fj } = fakeFetch();
  const r = installModel({ net, createWorker: () => worker, fetchBytes: fn, fetchJson: fj, log: QUIET });
  net.push(task('t1'));
  await settle();
  assert.deepEqual(fn.calls, [URL_]);
  assert.deepEqual(fj.calls, [JURL]);
  const load = worker.nets()[0];
  assert.equal(load.tag, `${URL_}\n${JURL}\nt-1`);
  assert.deepEqual(load.spec, { kind: 'attn', tensors: [] });
  assert.ok(load.weights instanceof ArrayBuffer);
  assert.equal(worker.task().taskId, 't1');
  assert.deepEqual(worker.task().input, INPUT);
  assert.deepEqual(net.sent, []);
  worker.reply({ t: 'done', taskId: 't1', logits: worker.logits, value: worker.value });
  assert.deepEqual(net.sent, [{ t: 'b.modelResult', taskId: 't1', logits: worker.logits, value: worker.value }]);
  // a second task reuses the worker and the loaded net: no second download, no second net message
  net.push(task('t2'));
  await settle();
  assert.equal(fn.calls.length, 1);
  assert.equal(fj.calls.length, 1);
  assert.equal(worker.nets().length, 1);
  assert.equal(worker.task().taskId, 't2');
  worker.reply({ t: 'done', taskId: 't2', logits: [1, 0], value: 0 });
  assert.equal(net.sent.length, 2);
  r.dispose();
});

test('a task whose tag differs loads the new net in the same worker', async () => {
  const net = fakeNet();
  const worker = fakeWorker();
  const { fn, fj } = fakeFetch();
  const r = installModel({ net, createWorker: () => worker, fetchBytes: fn, fetchJson: fj, log: QUIET });
  net.push(task('t1', 't-1'));
  await settle();
  worker.reply({ t: 'done', taskId: 't1', logits: [1, 1], value: 1 });
  net.push(task('t2', 't-2'));
  await settle();
  assert.equal(fn.calls.length, 2);
  assert.equal(fj.calls.length, 2);
  assert.equal(worker.nets().length, 2);
  assert.equal(worker.task().taskId, 't2');
  worker.reply({ t: 'done', taskId: 't2', logits: [0, 1], value: 1 });
  assert.equal(net.sent.length, 2);
  r.dispose();
});

test('tasks arriving while the worker is busy are queued in order, and the queue is bounded', async () => {
  const net = fakeNet();
  const worker = fakeWorker();
  const r = installModel({ net, createWorker: () => worker, fetchBytes: fakeFetch().fn, fetchJson: fakeFetch().fj, log: QUIET });
  net.push(task('t1'));
  await settle();
  const queued = Array.from({ length: MAX_PENDING_TASKS + 1 }, (_, i) => `t${i + 2}`);
  for (const id of queued) net.push(task(id));
  const refused = queued[queued.length - 1];
  assert.deepEqual(net.sent, [{ t: 'b.modelResult', taskId: refused, error: true }]);
  assert.equal(r.pending(), MAX_PENDING_TASKS);
  worker.reply({ t: 'done', taskId: 't1', logits: [1, 0], value: 1 });
  await settle();
  assert.equal(worker.task().taskId, 't2', 'the oldest queued task runs next');
  for (const id of queued.slice(0, -1)) {
    worker.reply({ t: 'done', taskId: id, logits: [1, 0], value: 1 });
    await settle();
  }
  assert.deepEqual(net.sent.map((m) => [m.taskId, m.error === true]), [[refused, true], ['t1', false], ...queued.slice(0, -1).map((id) => [id, false])]);
  r.dispose();
});

test('worker and fetch failures are answered as errors at once; a crashed worker refuses later tasks', async () => {
  const net = fakeNet();
  const worker = fakeWorker();
  const r = installModel({ net, createWorker: () => worker, fetchBytes: fakeFetch().fn, fetchJson: fakeFetch().fj, log: QUIET });
  net.push(task('t1'));
  await settle();
  worker.reply({ t: 'error', taskId: 't1', message: 'boom' });
  assert.deepEqual(net.sent, [{ t: 'b.modelResult', taskId: 't1', error: true }]);
  net.push(task('t2'));
  await settle();
  assert.equal(worker.task().taskId, 't2');
  worker.onerror?.({ message: 'worker crashed' });
  assert.deepEqual(net.sent[1], { t: 'b.modelResult', taskId: 't2', error: true });
  assert.equal(worker.terminated, true);
  net.push(task('t3'));
  await settle();
  assert.deepEqual(net.sent[2], { t: 'b.modelResult', taskId: 't3', error: true });
  assert.equal(worker.messages.filter((m) => m.t === 'task').length, 2);
  r.dispose();
  // a failed model download and a missing Worker constructor refuse every task at once
  for (const kind of ['fetch', 'no-worker']) {
    const n2 = fakeNet();
    const w2 = fakeWorker();
    const install = kind === 'fetch'
      ? installModel({ net: n2, createWorker: () => w2, fetchBytes: async () => { throw new Error('HTTP 404'); }, fetchJson: async () => ({}), log: QUIET })
      : installModel({ net: n2, createWorker: () => { throw new Error('no workers'); }, fetchBytes: fakeFetch().fn, fetchJson: fakeFetch().fj, log: QUIET });
    n2.push(task('t1'));
    await settle();
    n2.push(task('t2'));
    await settle();
    assert.deepEqual(n2.sent.map((m) => [m.taskId, m.error]), [['t1', true], ['t2', true]], kind);
    install.dispose();
  }
});

test('a cancel terminates the running task\'s worker; going offline clears; dispose unsubscribes', async () => {
  const net = fakeNet();
  const workers = [];
  const { fn, fj } = fakeFetch();
  const r = installModel({ net, createWorker: () => { const w = fakeWorker(); workers.push(w); return w; }, fetchBytes: fn, fetchJson: fj, log: QUIET });
  net.push(task('t1'));
  await settle();
  net.push(task('t2'));
  net.push({ t: 'b.modelCancel', taskId: 't1' });
  await settle();
  assert.equal(workers[0].terminated, true);
  assert.equal(workers.length, 2, 't2 started in a fresh worker');
  assert.equal(fn.calls.length, 1, 'the net came from the page cache, not a second download');
  assert.equal(workers[1].task().taskId, 't2');
  workers[1].reply({ t: 'done', taskId: 't2', logits: [0, 1], value: 0 });
  assert.deepEqual(net.sent, [{ t: 'b.modelResult', taskId: 't2', logits: [0, 1], value: 0 }]);
  net.push(task('t3'));
  await settle();
  net.status('reconnecting');
  assert.equal(workers[1].terminated, true);
  assert.equal(r.pending(), 0);
  r.dispose();
  assert.equal(net.listeners(), 0);
});

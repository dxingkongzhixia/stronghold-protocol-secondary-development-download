// The host's side of the delegated AlphaArk placement request (public/js/battle/genrs.js): the page fetches the
// configured placement bundle once per url+tag, runs the generator in one module Worker off the main thread, and
// answers the match with the result — or `error: true` when this browser cannot run the task, so the server runs the
// very same request in its own Worker at once instead of waiting for its timeout.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installGenrs, MAX_PENDING_TASKS } from '../../public/js/battle/genrs.js';

/** The socket double: records sent frames and lets a test push one in. */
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

/**
 * A Worker double mirroring battle/genrsWorker.js: when given a bundle it loads it asynchronously and reports
 * `{ t: 'loaded', tag }`; a task is answered only after its bundle loaded (a task without a bundle is an error).
 */
function fakeWorker({ autoLoad = true } = {}) {
  let handler = null;
  const w = {
    messages: [], terminated: false, onerror: null, bundleTag: null, failLoad: false,
    postMessage(m) {
      w.messages.push(m);
      if (m.t === 'bundle' && autoLoad) setImmediate(() => {
        if (w.failLoad) { w.reply({ t: 'loadError', tag: m.tag, message: 'bad bundle' }); return; }
        w.bundleTag = m.tag;
        w.reply({ t: 'loaded', tag: m.tag });
      });
    },
    terminate() { w.terminated = true; },
    reply(msg) { handler?.({ data: msg }); },
    bundles: () => w.messages.filter((m) => m.t === 'bundle'),
    task: () => w.messages.filter((m) => m.t === 'task').pop() || null,
  };
  Object.defineProperty(w, 'onmessage', { get: () => handler, set(fn) { handler = fn; } });
  return w;
}

const URL_ = '/alphaark/placement.genrs';
const task = (id, tag = 't-1') => ({ t: 'b.genrs', taskId: id, playerId: 'ai_0', url: URL_, tag, body: { state: { a: 1 }, seed: 3 } });
const flush = () => new Promise((r) => setImmediate(r));
const settle = async () => { for (let i = 0; i < 4; i++) await flush(); };
const QUIET = { warn() {} };
const RESULT = { plan: [['u1', 'k1', 'RIGHT']], gain: 3.5 };

/** A bundle download double: returns a fresh ArrayBuffer per call and records the requested URLs. */
function fakeFetch() {
  const calls = [];
  const fn = async (url) => { calls.push(url); return new ArrayBuffer(16); };
  fn.calls = calls;
  return fn;
}

test('a task downloads the bundle once, loads it in the worker, and the result is answered', async () => {
  const net = fakeNet();
  const worker = fakeWorker();
  const fetchBytes = fakeFetch();
  const r = installGenrs({ net, createWorker: () => worker, fetchBytes, log: QUIET });
  net.push(task('t1'));
  await settle();
  assert.deepEqual(fetchBytes.calls, [`${URL_}?v=t-1`], 'the bundle URL carries the tag');
  assert.equal(worker.bundles().length, 1);
  assert.equal(worker.bundles()[0].tag, `${URL_}\nt-1`);
  assert.ok(worker.bundles()[0].bytes instanceof ArrayBuffer);
  assert.equal(worker.task().taskId, 't1');
  assert.deepEqual(worker.task().body, { state: { a: 1 }, seed: 3 });
  assert.deepEqual(net.sent, [], 'nothing is answered before the worker replies');
  worker.reply({ t: 'done', taskId: 't1', result: RESULT });
  assert.deepEqual(net.sent, [{ t: 'b.genrsResult', taskId: 't1', result: RESULT }]);
  // a second task reuses the worker and the loaded bundle: no second download, no second bundle message
  net.push(task('t2'));
  await settle();
  assert.equal(fetchBytes.calls.length, 1);
  assert.equal(worker.bundles().length, 1);
  assert.equal(worker.task().taskId, 't2');
  worker.reply({ t: 'done', taskId: 't2', result: { plan: [] } });
  assert.equal(net.sent.length, 2);
  r.dispose();
});

/** A Cache Storage double (the browser's `caches` global): keyed by URL, survives a fresh installer. */
function fakeCaches() {
  const store = new Map();
  return {
    store,
    open: async () => ({
      match: async (url) => { const v = store.get(url); return v ? new Response(v.body, { status: 200, headers: { 'Content-Type': 'application/octet-stream' } }) : undefined; },
      put: async (url, res) => { store.set(url, { body: Buffer.from(await res.arrayBuffer()), type: res.headers.get('content-type') || '' }); },
    }),
  };
}

test('the placement bundle stays cached across page loads (Cache Storage): a new installer does not download it again', async () => {
  const prev = globalThis.caches;
  globalThis.caches = fakeCaches();
  try {
    const fetchBytes = fakeFetch();
    const worker1 = fakeWorker(), net1 = fakeNet();
    const r1 = installGenrs({ net: net1, createWorker: () => worker1, fetchBytes, log: QUIET });
    net1.push(task('t1'));
    await settle();
    worker1.reply({ t: 'done', taskId: 't1', result: RESULT });
    r1.dispose();
    assert.deepEqual(fetchBytes.calls, [`${URL_}?v=t-1`]);
    // second page load: fresh installer + worker, empty memory -> the cached bundle is used, no network
    const worker2 = fakeWorker(), net2 = fakeNet();
    const r2 = installGenrs({ net: net2, createWorker: () => worker2, fetchBytes, log: QUIET });
    net2.push(task('t2'));
    await settle();
    assert.deepEqual(fetchBytes.calls, [`${URL_}?v=t-1`], 'no second download of the bundle');
    assert.equal(worker2.bundles().length, 1);
    assert.equal(worker2.task().taskId, 't2');
    worker2.reply({ t: 'done', taskId: 't2', result: RESULT });
    assert.deepEqual(net2.sent, [{ t: 'b.genrsResult', taskId: 't2', result: RESULT }]);
    r2.dispose();
    // a replaced bundle (new tag -> new URL) is downloaded afresh
    const worker3 = fakeWorker(), net3 = fakeNet();
    const r3 = installGenrs({ net: net3, createWorker: () => worker3, fetchBytes, log: QUIET });
    net3.push(task('t3', 't-2'));
    await settle();
    assert.deepEqual(fetchBytes.calls, [`${URL_}?v=t-1`, `${URL_}?v=t-2`]);
    r3.dispose();
  } finally {
    if (prev === undefined) delete globalThis.caches; else globalThis.caches = prev;
  }
});

test('a task whose bundle tag differs reloads the bundle in the same worker', async () => {
  const net = fakeNet();
  const worker = fakeWorker();
  const fetchBytes = fakeFetch();
  const r = installGenrs({ net, createWorker: () => worker, fetchBytes, log: QUIET });
  net.push(task('t1', 't-1'));
  await settle();
  worker.reply({ t: 'done', taskId: 't1', result: RESULT });
  net.push(task('t2', 't-2'));
  await settle();
  assert.deepEqual(fetchBytes.calls, [`${URL_}?v=t-1`, `${URL_}?v=t-2`]);
  assert.equal(worker.bundles().length, 2);
  // the second task went out only after its own bundle loaded
  assert.equal(worker.task().taskId, 't2');
  worker.reply({ t: 'done', taskId: 't2', result: RESULT });
  assert.equal(net.sent.length, 2);
  r.dispose();
});

test('tasks arriving while the worker is busy are queued in order, and the queue is bounded', async () => {
  const net = fakeNet();
  const worker = fakeWorker();
  const r = installGenrs({ net, createWorker: () => worker, fetchBytes: fakeFetch(), log: QUIET });
  net.push(task('t1'));
  await settle();
  const queued = Array.from({ length: MAX_PENDING_TASKS + 1 }, (_, i) => `t${i + 2}`);
  for (const id of queued) net.push(task(id));
  const refused = queued[queued.length - 1];
  assert.deepEqual(net.sent, [{ t: 'b.genrsResult', taskId: refused, error: true }]);
  assert.equal(r.pending(), MAX_PENDING_TASKS);
  worker.reply({ t: 'done', taskId: 't1', result: RESULT });
  await settle();
  assert.equal(worker.task().taskId, 't2', 'the oldest queued task runs next');
  for (const id of queued.slice(0, -1)) {
    worker.reply({ t: 'done', taskId: id, result: RESULT });
    await settle();
  }
  assert.deepEqual(net.sent.map((m) => [m.taskId, m.error === true]), [
    [refused, true], ['t1', false], ...queued.slice(0, -1).map((id) => [id, false]),
  ]);
  r.dispose();
});

test('a worker error is answered as an error and keeps the worker; a crashed worker refuses later tasks', async () => {
  const net = fakeNet();
  const worker = fakeWorker();
  const r = installGenrs({ net, createWorker: () => worker, fetchBytes: fakeFetch(), log: QUIET });
  net.push(task('t1'));
  await settle();
  worker.reply({ t: 'error', taskId: 't1', message: 'boom' });
  assert.deepEqual(net.sent, [{ t: 'b.genrsResult', taskId: 't1', error: true }]);
  net.push(task('t2'));
  await settle();
  assert.equal(worker.task().taskId, 't2');
  worker.onerror?.({ message: 'worker crashed' });
  assert.deepEqual(net.sent[1], { t: 'b.genrsResult', taskId: 't2', error: true });
  assert.equal(worker.terminated, true);
  net.push(task('t3'));
  await settle();
  assert.deepEqual(net.sent[2], { t: 'b.genrsResult', taskId: 't3', error: true });
  assert.equal(worker.messages.filter((m) => m.t === 'task').length, 2, 'nothing is posted to a dead worker');
  r.dispose();
});

test('a bundle that cannot be downloaded or loaded fails every waiting task at once and stops using workers', async () => {
  for (const kind of ['fetch', 'load', 'no-worker']) {
    const net = fakeNet();
    const worker = fakeWorker();
    if (kind === 'load') worker.failLoad = true;
    const fetchBytes = kind === 'fetch' ? async () => { throw new Error('HTTP 404'); } : fakeFetch();
    const createWorker = kind === 'no-worker' ? () => { throw new Error('no workers here'); } : () => worker;
    const r = installGenrs({ net, createWorker, fetchBytes, log: QUIET });
    net.push(task('t1'));
    await settle();
    net.push(task('t2'));
    await settle();
    assert.deepEqual(net.sent, [
      { t: 'b.genrsResult', taskId: 't1', error: true },
      { t: 'b.genrsResult', taskId: 't2', error: true },
    ], kind);
    r.dispose();
  }
});

test('a cancel of the running task terminates its worker; the next task builds a new worker with the cached bundle', async () => {
  const net = fakeNet();
  const workers = [];
  const fetchBytes = fakeFetch();
  const r = installGenrs({ net, createWorker: () => { const w = fakeWorker(); workers.push(w); return w; }, fetchBytes, log: QUIET });
  net.push(task('t1'));
  await settle();
  net.push(task('t2'));
  net.push({ t: 'b.genrsCancel', taskId: 't1' });
  await settle();
  assert.equal(workers[0].terminated, true);
  assert.equal(workers.length, 2, 't2 started in a fresh worker');
  assert.deepEqual(fetchBytes.calls, [`${URL_}?v=t-1`], 'the bundle came from the page cache, not a second download');
  assert.equal(workers[1].bundles().length, 1);
  assert.equal(workers[1].task().taskId, 't2');
  workers[1].reply({ t: 'done', taskId: 't2', result: RESULT });
  assert.deepEqual(net.sent, [{ t: 'b.genrsResult', taskId: 't2', result: RESULT }], 'the cancelled task is never answered');
  // a cancel for a queued task only forgets it
  net.push(task('t3'));
  net.push(task('t4'));
  net.push({ t: 'b.genrsCancel', taskId: 't4' });
  workers[1].reply({ t: 'done', taskId: 't3', result: RESULT });
  await settle();
  assert.equal(net.sent.length, 2);
  assert.equal(r.pending(), 0);
  r.dispose();
});

test('going offline clears the tasks; a malformed frame is ignored; dispose unsubscribes', async () => {
  const net = fakeNet();
  const worker = fakeWorker();
  const r = installGenrs({ net, createWorker: () => worker, fetchBytes: fakeFetch(), log: QUIET });
  net.push(task('t1'));
  await settle();
  net.push({ t: 'b.genrs', taskId: 'bad' }); // no url / tag / body
  assert.equal(r.pending(), 0);
  net.status('reconnecting');
  assert.equal(worker.terminated, true);
  net.push(task('t2'));
  await settle();
  assert.equal(r.pending(), 0, 'a cleared task is not re-queued');
  r.dispose();
  assert.equal(net.listeners(), 0);
});

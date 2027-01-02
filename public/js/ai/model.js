// public/js/ai/model.js — the host's side of the delegated AlphaArk strategy-model forwards (docs/BOT-STRATEGIES.md §10).
//
// The server hands the match's current host each forward-pass request of a bot prep or draft pick (`b.model`
// { taskId, playerId, kind, url, jsonUrl, tag, input }); this module fetches the attention net once per url+jsonUrl+tag
// (the f32 weights and the JSON spec), runs the net in a module Worker (ai/modelWorker.js, off the page's main thread)
// and answers `b.modelResult { taskId, logits, value }` — or `{ taskId, error: true }` when this browser cannot run it
// (no module Worker, the model fetch failed, the worker died): the server then runs the very same tensors through its
// own net at once, instead of waiting for its timeout. The server validates the reply, picks the action itself and
// applies it to its own state, so a reply here can never do more than rank the candidates the server sent.
//
// A cancelled task (`b.modelCancel`: timeout, host change, prep over) that is still running is stopped by terminating
// the Worker; the next task builds a fresh one and the page's cached model bytes are sent again. The page drops its
// tasks when the match on screen is over (`clear`, wired in main.js) and when the socket is not online.
//
//   installModel({ net, createWorker, fetchBytes, fetchJson, log }) → { pending(), clear(), dispose() } | null

/** The module Worker that runs the attention net (public/ is served at the root). */
export const WORKER_URL = '/js/ai/modelWorker.js';
/** Tasks kept while the single worker is busy; one more may always run. */
export const MAX_PENDING_TASKS = 8;
/** Nets kept in memory (one per server configuration / data version). */
export const MAX_CACHED_NETS = 2;

/** Cache Storage bucket for the AlphaArk files (Cache API survives reloads and browser restarts, per origin). */
export const CACHE_NAME = 'sp-alphaark-v1';

/** The page's Cache Storage, or null where the Cache API is unavailable (Node tests, insecure contexts). */
async function openStore() {
  try { return globalThis.caches && typeof globalThis.caches.open === 'function' ? await globalThis.caches.open(CACHE_NAME) : null; } catch { return null; }
}
/** A cached same-origin response, or null. */
async function cacheGet(store, url) {
  if (!store) return null;
  try { const res = await store.match(url); return res && res.ok ? res : null; } catch { return null; }
}
/** Keep a downloaded file for the next page load (the URLs carry the content tag, so a stale entry is never hit). */
async function cachePut(store, url, body, type) {
  if (!store) return;
  try { await store.put(url, new Response(body, { status: 200, headers: { 'Content-Type': type } })); } catch { /* quota etc.: the HTTP cache still applies */ }
}

const defaultFetchBytes = async (url) => {
  const res = await fetch(url, { credentials: 'same-origin' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.arrayBuffer();
};
const defaultFetchJson = async (url) => {
  const res = await fetch(url, { credentials: 'same-origin' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
};

/**
 * @param {{ net?: any, createWorker?: () => Worker, fetchBytes?: (url: string) => Promise<ArrayBuffer>,
 *   fetchJson?: (url: string) => Promise<any>, log?: object }} [deps]
 * @returns {null | { pending: () => number, clear: () => void, dispose: () => void }} null without a socket, or in Node
 */
export function installModel({ net, createWorker = () => new Worker(WORKER_URL, { type: 'module' }), fetchBytes = defaultFetchBytes, fetchJson = defaultFetchJson, log = console } = {}) {
  if (!net || typeof net.on !== 'function') return null;
  /** The tasks waiting for the worker, oldest first. */
  const queue = [];
  /** { bytes, spec } by cache key (url + jsonUrl + tag): the model is fetched once per page. */
  const models = new Map();
  /** The live worker with its own state — `task` is the one it runs now, `loaded` is the model key its net was built from. */
  let w = null;
  /** The browser cannot run a module Worker at all: every task is answered `error` at once. */
  let broken = false;

  const answer = (task, fields) => {
    if (task.settled) return;
    task.settled = true;
    net.send('b.modelResult', { taskId: task.id, ...fields });
  };

  const killWorker = () => {
    const dead = w;
    w = null;
    if (dead) { try { dead.port.terminate(); } catch { /* ignore */ } }
    return dead;
  };

  const failWorker = (why, err) => {
    log.warn?.(`[model] ${why}`, err || '');
    broken = true;
    const dead = killWorker();
    const tasks = queue.splice(0);
    if (dead && dead.task) tasks.unshift({ ...dead.task, settled: false });
    for (const task of tasks) answer(task, { error: true });
  };

  function startWorker() {
    if (w || broken) return w;
    const inst = { port: null, loaded: '', loading: '', task: null };
    try {
      inst.port = createWorker();
    } catch (err) {
      failWorker('module Worker unavailable', err);
      return null;
    }
    inst.port.onmessage = (ev) => onWorkerMessage(inst, ev && ev.data);
    inst.port.onerror = (ev) => { if (w === inst) failWorker('worker failed', ev && ev.message); };
    w = inst;
    return inst;
  }

  /**
   * The weights and spec (once per url+jsonUrl+tag, and once per origin): the in-memory copy serves every later match
   * in this page, the Cache Storage copy every later page load — a new match or a reload never downloads the net again.
   * The URLs carry a size–mtime tag, so a replaced model is a new URL and the old entries are simply not read.
   */
  function modelData(url, jsonUrl, tag) {
    const key = `${url}\n${jsonUrl}\n${tag}`;
    let p = models.get(key);
    if (!p) {
      p = (async () => {
        const store = await openStore();
        let bytesRes = await cacheGet(store, url);
        let specRes = await cacheGet(store, jsonUrl);
        if (!bytesRes) {
          const buf = await Promise.resolve().then(() => fetchBytes(url));
          if (!(buf instanceof ArrayBuffer)) throw new Error('the weights are not an ArrayBuffer');
          bytesRes = buf;
          await cachePut(store, url, buf, 'application/octet-stream');
        }
        let spec;
        if (specRes) spec = await specRes.json();
        else {
          spec = await Promise.resolve().then(() => fetchJson(jsonUrl));
          await cachePut(store, jsonUrl, JSON.stringify(spec), 'application/json');
        }
        return { bytes: bytesRes instanceof ArrayBuffer ? bytesRes : await bytesRes.arrayBuffer(), spec };
      })();
      models.set(key, p);
      p.catch(() => { if (models.get(key) === p) models.delete(key); });
      if (models.size > MAX_CACHED_NETS) {
        const oldest = models.keys().next().value;
        if (oldest !== key) models.delete(oldest);
      }
    }
    return p;
  }

  /** Give the worker its net (once per instance and key), then the task itself. */
  function sendTask(inst, task) {
    const key = `${task.url}\n${task.jsonUrl}\n${task.tag}`;
    if (inst.loaded === key) {
      inst.port.postMessage({ t: 'task', taskId: task.id, input: task.input });
      return;
    }
    if (inst.loading === key) return; // the model is on its way; 'loaded' sends the task
    inst.loading = key;
    modelData(task.url, task.jsonUrl, task.tag).then(({ bytes, spec }) => {
      if (w !== inst || inst.task !== task || inst.loading !== key) return;
      inst.port.postMessage({ t: 'net', tag: key, spec, weights: bytes });
    }, (err) => {
      if (w !== inst || inst.task !== task) return;
      failWorker('model unavailable', err);
    });
  }

  function onWorkerMessage(inst, msg) {
    if (!msg || w !== inst) return; // a late message of a worker that was dropped
    if (msg.t === 'loaded' || msg.t === 'loadError') {
      const task = inst.task;
      if (!task || inst.loading !== String(msg.tag || '')) return;
      inst.loading = '';
      if (msg.t === 'loadError') { failWorker('attention net failed to load', msg.message); return; }
      inst.loaded = String(msg.tag || '');
      inst.port.postMessage({ t: 'task', taskId: task.id, input: task.input });
      return;
    }
    const task = inst.task;
    if (!task || msg.taskId !== task.id) return; // an answer to a task the server already took over
    inst.task = null;
    if (msg.t === 'done' && Array.isArray(msg.logits) && typeof msg.value === 'number') answer(task, { logits: msg.logits, value: msg.value });
    else { log.warn?.('[model] the task failed', msg && msg.message); answer(task, { error: true }); }
    pump();
  }

  function pump() {
    if (w && w.task) return; // the worker is busy
    const task = queue.shift();
    if (!task) return;
    const inst = startWorker();
    if (!inst) { answer(task, { error: true }); return; }
    inst.task = task;
    sendTask(inst, task);
  }

  /** A task from the match (shape check only; the server validates the answer). */
  function onTask(msg) {
    if (!msg || typeof msg !== 'object' || typeof msg.taskId !== 'string' || typeof msg.playerId !== 'string'
      || typeof msg.url !== 'string' || !msg.url.startsWith('/') || typeof msg.jsonUrl !== 'string' || !msg.jsonUrl.startsWith('/')
      || typeof msg.tag !== 'string' || !msg.input || typeof msg.input !== 'object' || typeof msg.input.ti !== 'string') return;
    const task = { id: msg.taskId, url: msg.url, jsonUrl: msg.jsonUrl, tag: msg.tag, input: msg.input, settled: false };
    if (broken || queue.length >= MAX_PENDING_TASKS) {
      answer(task, { error: true });
      return;
    }
    queue.push(task);
    pump();
  }

  function onCancel(msg) {
    if (!msg || typeof msg.taskId !== 'string') return;
    if (w && w.task && w.task.id === msg.taskId) {
      w.task.settled = true;
      killWorker();
      pump();
      return;
    }
    const i = queue.findIndex((task) => task.id === msg.taskId);
    if (i >= 0) queue.splice(i, 1)[0].settled = true;
  }

  function clear() {
    const dead = killWorker();
    if (dead && dead.task) dead.task.settled = true;
    for (const task of queue.splice(0)) task.settled = true;
  }

  function onStatus(snap) {
    if (!snap || snap.status !== 'online') clear();
  }

  const offTask = net.on('b.model', onTask);
  const offCancel = net.on('b.modelCancel', onCancel);
  const offStatus = net.on('status', onStatus);
  return {
    /** The tasks queued but not started (tests). */
    pending: () => queue.length,
    /** The match context is over (main.js): nothing of it may keep the worker busy. */
    clear,
    dispose() {
      offTask();
      offCancel();
      offStatus();
      clear();
    },
  };
}

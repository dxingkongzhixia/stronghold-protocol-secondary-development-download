// public/js/battle/genrs.js — the host's side of the delegated AlphaArk placement request (docs/BOT-STRATEGIES.md,
// "Placement on the host").
//
// The server hands the match's current host one generator request for a bot seat about to place its board (`b.genrs`
// { taskId, playerId, url, tag, body }); this module fetches the configured `.genrs` bundle once per url+tag, runs the
// generator in a module Worker (battle/genrsWorker.js, off the page's main thread) and answers
// `b.genrsResult { taskId, result }` — or `{ taskId, error: true }` when this browser cannot run it (no module Worker,
// the bundle fetch failed, the worker died): the server then runs the very same request in its own Worker at once,
// instead of waiting for its timeout. The server keeps state, validates the plan against the board (genCheck) and
// falls back to its own Worker on any invalid answer, so a reply here can never do more than propose a placement over
// the snapshot the server sent.
//
// A cancelled task (`b.genrsCancel`: timeout, host change, prep over) that is still running is stopped by terminating
// the Worker; the next task builds a fresh one and the page's cached bundle bytes are sent again. The page drops its
// tasks when the match on screen is over (`clear`, wired in main.js) and when the socket is not online.
//
//   installGenrs({ net, createWorker, fetchBytes, log }) → { pending(), clear(), dispose() } | null   (wired in main.js)

/** The module Worker that runs the placement generator (public/ is served at the root). */
export const WORKER_URL = '/js/battle/genrsWorker.js';
/** Tasks kept while the single worker is busy; one more may always run. */
export const MAX_PENDING_TASKS = 6;
/** Bundles kept in memory (one file per server configuration; a restart with a new bundle adds one). */
export const MAX_CACHED_BUNDLES = 2;

/** Cache Storage bucket for the AlphaArk files (Cache API survives reloads and browser restarts, per origin). */
export const CACHE_NAME = 'sp-alphaark-v1';

/** The page's Cache Storage, or null where the Cache API is unavailable (Node tests, insecure contexts). */
async function openStore() {
  try { return globalThis.caches && typeof globalThis.caches.open === 'function' ? await globalThis.caches.open(CACHE_NAME) : null; } catch { return null; }
}
/** Keep a downloaded file for the next page load (the URL carries the content tag, so a stale entry is never hit). */
async function cachePut(store, url, body) {
  if (!store) return;
  try { await store.put(url, new Response(body, { status: 200, headers: { 'Content-Type': 'application/octet-stream' } })); } catch { /* quota etc.: the HTTP cache still applies */ }
}

/**
 * @param {{ net?: any, createWorker?: () => Worker, fetchBytes?: (url: string) => Promise<ArrayBuffer>, log?: object }} [deps]
 *   `net` = the app socket (default: none — the caller passes it), `createWorker` = the Worker factory (tests),
 *   `fetchBytes` = the bundle download (tests)
 * @returns {null | { pending: () => number, clear: () => void, dispose: () => void }} null without a socket, or in Node
 */
export function installGenrs({ net, createWorker = () => new Worker(WORKER_URL, { type: 'module' }), fetchBytes = defaultFetchBytes, log = console } = {}) {
  if (!net || typeof net.on !== 'function') return null;
  /** The tasks waiting for the worker, oldest first. */
  const queue = [];
  /** Bundle bytes by cache key (url + tag): the 9 MB file is fetched once per page, not once per task. */
  const bundles = new Map();
  /**
   * The live worker with its own state — `task` is the one it runs now, `loaded` is the bundle key its generator was
   * built from. It is dropped as a whole, so a replacement starts with fresh flags and a late callback of the old one
   * finds itself unknown (`w !== inst`).
   */
  let w = null;
  /** The browser cannot run a module Worker at all: every task is answered `error` at once. */
  let broken = false;

  const answer = (task, fields) => {
    if (task.settled) return;
    task.settled = true;
    net.send('b.genrsResult', { taskId: task.id, ...fields });
  };

  /** Terminate the live worker (the only way to stop a generator run under way) and forget it. */
  const killWorker = () => {
    const dead = w;
    w = null;
    if (dead) { try { dead.port.terminate(); } catch { /* ignore */ } }
    return dead;
  };

  /**
   * This browser cannot run the tasks (no module Worker, the worker's script or the bundle failed): answer the running
   * one and everything queued `error`, so the server runs those requests in its own Worker at once.
   */
  const failWorker = (why, err) => {
    log.warn?.(`[genrs] ${why}`, err || '');
    broken = true;
    const dead = killWorker();
    const tasks = queue.splice(0);
    if (dead && dead.task) tasks.unshift({ ...dead.task, settled: false });
    for (const task of tasks) answer(task, { error: true });
  };

  /** The live worker, created on the first task (null once this browser was found unable to run one). */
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
    // a late error of a worker that was already dropped (its task was cancelled) says nothing about the live one
    inst.port.onerror = (ev) => { if (w === inst) failWorker('worker failed', ev && ev.message); };
    w = inst;
    return inst;
  }

  /**
   * The bundle bytes: in memory for every later match in this page, in Cache Storage for every later page load (the
   * URL carries the tag, so a replaced bundle is a new URL); fetched once per url+tag. A failed fetch is forgotten.
   */
  function bundleBytes(url, tag) {
    const key = `${url}\n${tag}`;
    let p = bundles.get(key);
    if (!p) {
      const full = `${url}${url.includes('?') ? '&' : '?'}v=${encodeURIComponent(tag)}`;
      p = (async () => {
        const store = await openStore();
        if (store) {
          try { const hit = await store.match(full); if (hit && hit.ok) return await hit.arrayBuffer(); } catch { /* fall through to the network */ }
        }
        const buf = await Promise.resolve().then(() => fetchBytes(full));
        if (!(buf instanceof ArrayBuffer)) throw new Error('the bundle is not an ArrayBuffer');
        await cachePut(store, full, buf);
        return buf;
      })();
      bundles.set(key, p);
      p.catch(() => { if (bundles.get(key) === p) bundles.delete(key); });
      // keep memory bounded: drop the oldest bundle when a new one arrives
      if (bundles.size > MAX_CACHED_BUNDLES) {
        const oldest = bundles.keys().next().value;
        if (oldest !== key) bundles.delete(oldest);
      }
    }
    return p;
  }

  /** Give the worker its bundle (once per instance and key), then the task itself. */
  function sendTask(inst, task) {
    const key = `${task.url}\n${task.tag}`;
    if (inst.loaded === key) {
      inst.port.postMessage({ t: 'task', taskId: task.id, body: task.body });
      return;
    }
    if (inst.loading === key) return; // the bundle is on its way; 'loaded' sends the task
    inst.loading = key;
    bundleBytes(task.url, task.tag).then((bytes) => {
      if (w !== inst || inst.task !== task || inst.loading !== key) return;
      // no transfer list: the cached copy stays usable for the next worker
      inst.port.postMessage({ t: 'bundle', tag: key, bytes });
    }, (err) => {
      if (w !== inst || inst.task !== task) return;
      failWorker('placement bundle unavailable', err);
    });
  }

  function onWorkerMessage(inst, msg) {
    if (!msg || w !== inst) return; // a late message of a worker that was dropped
    if (msg.t === 'loaded' || msg.t === 'loadError') {
      const task = inst.task;
      if (!task || inst.loading !== String(msg.tag || '')) return; // a bundle for a task that is gone
      inst.loading = '';
      if (msg.t === 'loadError') { failWorker('placement generator failed to load', msg.message); return; }
      inst.loaded = String(msg.tag || '');
      inst.port.postMessage({ t: 'task', taskId: task.id, body: task.body });
      return;
    }
    const task = inst.task;
    if (!task || msg.taskId !== task.id) return; // an answer to a task the server already took over
    inst.task = null;
    if (msg.t === 'done' && msg.result && typeof msg.result === 'object') answer(task, { result: msg.result });
    else { log.warn?.('[genrs] the task failed', msg && msg.message); answer(task, { error: true }); }
    pump();
  }

  /** Hand the next queued task to the worker (a fresh one after a termination). */
  function pump() {
    if (w && w.task) return; // the worker is busy
    const task = queue.shift();
    if (!task) return;
    const inst = startWorker();
    if (!inst) { answer(task, { error: true }); return; } // no module Worker: failWorker answered the rest of the queue
    inst.task = task;
    sendTask(inst, task);
  }

  /** A task from the match (its own validation: the server's frames are trusted, but a shape check keeps the worker safe). */
  function onTask(msg) {
    if (!msg || typeof msg !== 'object' || typeof msg.taskId !== 'string' || typeof msg.playerId !== 'string'
      || typeof msg.url !== 'string' || !msg.url.startsWith('/') || typeof msg.tag !== 'string'
      || !msg.body || typeof msg.body !== 'object') return;
    const task = { id: msg.taskId, url: msg.url, tag: msg.tag, body: msg.body, settled: false };
    // past the queue, or a browser already found unable to run a generator: answer now, so the server runs it itself
    if (broken || queue.length >= MAX_PENDING_TASKS) {
      answer(task, { error: true });
      return;
    }
    queue.push(task);
    pump();
  }

  /**
   * The server dropped one task (`b.genrsCancel`): the page drops it too. A task still queued is simply forgotten; the
   * running one is stopped by terminating its worker. A cancel for any other task is ignored, so it can never touch
   * the task that replaced it.
   */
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

  /** Drop every task of the match that is over: the worker is terminated and the queue emptied; the next task builds a new worker. */
  function clear() {
    const dead = killWorker();
    if (dead && dead.task) dead.task.settled = true;
    for (const task of queue.splice(0)) task.settled = true;
  }

  /**
   * The socket is not online (a drop, a reconnect, another page taking this session over): `net.send` refuses every
   * frame then, so this page could not answer the task any more — nothing it computes is still worth a Worker.
   */
  function onStatus(snap) {
    if (!snap || snap.status !== 'online') clear();
  }

  const offTask = net.on('b.genrs', onTask);
  const offCancel = net.on('b.genrsCancel', onCancel);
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

/** The bundle download: same-origin, the URL carries the bundle's tag. */
async function defaultFetchBytes(url) {
  const res = await fetch(url, { credentials: 'same-origin' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.arrayBuffer();
}

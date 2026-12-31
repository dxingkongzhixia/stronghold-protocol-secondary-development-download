// Async client for the in-process placement generator worker (server/ai/alphaark/gen/worker.js): sends a serve_gen
// request body to the worker and resolves with the respond(body) response; errors propagate as rejections.
// The worker is spawned lazily on the first request, loads the bundle once, and is unref'd while idle (ref'd while a
// request is pending) so awaiting a request keeps the process alive but an idle client never blocks process exit.
import path from 'node:path';
import { Worker } from 'node:worker_threads';

const WORKER_URL = new URL('./worker.js', import.meta.url);

export class GenClient {
  constructor(bundlePath) {
    this.path = path.resolve(String(bundlePath));
    this.worker = null;
    this.pending = new Map();
    this.nextId = 1;
    this.disposed = false;
    this.failed = null;
  }

  _rejectPending(err) {
    for (const p of this.pending.values()) p.reject(err);
    this.pending.clear();
    if (this.worker && this.pending.size === 0) { try { this.worker.unref(); } catch { /* already gone */ } }
  }

  _fail(err) {
    if (!this.failed) this.failed = err;
    this._rejectPending(err);
    const w = this.worker;
    this.worker = null;
    if (w) { try { w.terminate(); } catch { /* already gone */ } }
  }

  _ensureWorker() {
    if (this.disposed) throw new Error('gen worker disposed');
    if (this.failed) throw this.failed;
    if (this.worker) return this.worker;
    let w;
    try {
      w = new Worker(WORKER_URL, { workerData: { path: this.path } });
    } catch (e) {
      this.failed = e;
      throw e;
    }
    this.worker = w;
    w.unref();
    w.on('message', (msg) => {
      const p = this.pending.get(msg && msg.id);
      if (!p) return;
      this.pending.delete(msg.id);
      if (msg.ok) p.resolve(msg.result);
      else {
        const info = msg.error || {};
        const err = new Error(info.message || 'gen worker error');
        if (info.name) err.name = info.name;
        if (info.stack) err.stack = info.stack;
        p.reject(err);
      }
      if (this.pending.size === 0) { try { w.unref(); } catch { /* already gone */ } }
    });
    w.on('error', (err) => { this._fail(err instanceof Error ? err : new Error(String(err))); });
    w.on('exit', (code) => {
      if (this.disposed || this.worker !== w) return;
      this._fail(new Error(`gen worker exited (code ${code})`));
    });
    return w;
  }

  /** Send one serve_gen request body; resolves with the respond(body) response, rejects on generator/worker errors. */
  request(body) {
    let w;
    try { w = this._ensureWorker(); } catch (e) { return Promise.reject(e); }
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      // keep the event loop alive while a request is in flight, unref again on settlement
      try { w.ref(); } catch { /* worker gone */ }
      try {
        w.postMessage({ id, body });
      } catch (e) {
        this.pending.delete(id);
        if (this.pending.size === 0) { try { w.unref(); } catch { /* gone */ } }
        reject(e);
      }
    });
  }

  /** Terminate the worker and reject in-flight requests (future requests reject too). */
  dispose() {
    if (this.disposed) return Promise.resolve(0);
    this.disposed = true;
    const w = this.worker;
    this.worker = null;
    const err = new Error('gen worker disposed');
    for (const p of this.pending.values()) p.reject(err);
    this.pending.clear();
    if (!w) return Promise.resolve(0);
    try { return w.terminate().catch(() => 0); } catch { return Promise.resolve(0); }
  }
}

export function createGenClient(bundlePath) { return new GenClient(bundlePath); }

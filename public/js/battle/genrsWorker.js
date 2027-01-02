// public/js/battle/genrsWorker.js — the host browser's Worker for delegated AlphaArk placement (docs/BOT-STRATEGIES.md,
// "Placement on the host"). It loads the placement generator module (/alphaark/gen/genrs.js, served by the static
// handler) and the configured `.genrs` bundle bytes sent once by battle/genrs.js, then answers each { t: 'task' }
// with the generator's response. Everything here is the same pure-JS code as the server's own placement Worker
// (server/ai/alphaark/gen/worker.js); the server validates the returned plan against the board (MatchGenRs).
//
//   { t: 'bundle', tag, bytes }   -> { t: 'loaded', tag } | { t: 'loadError', tag, message }
//   { t: 'task', taskId, body }   -> { t: 'done', taskId, result } | { t: 'error', taskId, message }

let gen = null;
let loadedTag = null;

self.onmessage = async (ev) => {
  const msg = ev && ev.data;
  if (!msg || typeof msg !== 'object') return;
  try {
    if (msg.t === 'bundle') {
      try {
        const mod = await import('/alphaark/gen/genrs.js');
        gen = new mod.GenRs(msg.bytes instanceof ArrayBuffer ? new Uint8Array(msg.bytes) : msg.bytes);
        loadedTag = String(msg.tag || '');
        self.postMessage({ t: 'loaded', tag: loadedTag });
      } catch (err) {
        gen = null;
        loadedTag = null;
        self.postMessage({ t: 'loadError', tag: String(msg.tag || ''), message: String(err?.message || err) });
      }
      return;
    }
    if (msg.t === 'task') {
      if (!gen) { self.postMessage({ t: 'error', taskId: msg.taskId, message: 'placement bundle not loaded' }); return; }
      try {
        const result = gen.respond(msg.body);
        self.postMessage({ t: 'done', taskId: msg.taskId, result });
      } catch (err) {
        self.postMessage({ t: 'error', taskId: msg.taskId, message: String(err?.message || err) });
      }
    }
  } catch (err) {
    self.postMessage({ t: 'error', taskId: msg.taskId || null, message: String(err?.message || err) });
  }
};

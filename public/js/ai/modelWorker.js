// public/js/ai/modelWorker.js — the host browser's Worker for delegated AlphaArk strategy-model forward passes
// (docs/BOT-STRATEGIES.md §10). It loads the attention-net module (/alphaark/econ/full/attn/attn.mjs, served by the
// static handler) and the net's spec + f32 weights sent once by ai/model.js, then answers each { t: 'task' } with the
// net's logits and value. This is the same pure-JS forward() the server runs (server/ai/alphaark/econ/full/attn/attn.mjs).
//
//   { t: 'net', tag, spec, weights }          -> { t: 'loaded', tag } | { t: 'loadError', tag, message }
//   { t: 'task', taskId, input }              -> { t: 'done', taskId, logits, value } | { t: 'error', taskId, message }

let net = null;
let forwardFn = null;
let loadedTag = null;

/** base64 -> typed array view over the decoded bytes */
function b64(b64text, Type) {
  const bin = atob(b64text);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Type(bytes.buffer, bytes.byteOffset, Math.floor(bytes.byteLength / Type.BYTES_PER_ELEMENT));
}

self.onmessage = async (ev) => {
  const msg = ev && ev.data;
  if (!msg || typeof msg !== 'object') return;
  try {
    if (msg.t === 'net') {
      try {
        const mod = await import('/alphaark/econ/full/attn/attn.mjs');
        net = mod.buildAttn(msg.spec, new Float32Array(msg.weights), 'browser');
        forwardFn = mod.forward;
        loadedTag = String(msg.tag || '');
        self.postMessage({ t: 'loaded', tag: loadedTag });
      } catch (err) {
        net = null;
        loadedTag = null;
        self.postMessage({ t: 'loadError', tag: String(msg.tag || ''), message: String(err?.message || err) });
      }
      return;
    }
    if (msg.t === 'task') {
      if (!net) { self.postMessage({ t: 'error', taskId: msg.taskId, message: 'model not loaded' }); return; }
      try {
        const input = msg.input;
        const ti = b64(input.ti, Int16Array), tf = b64(input.tf, Float32Array);
        const tp = input.tp ? b64(input.tp, Float32Array) : null;
        const cands = input.cands.map((c) => ({ t: c[0], A: c[1], B: c[2], I: c[3], Y: c[4], dyn: b64(c[5], Float32Array) }));
        const out = forwardFn(net, ti, tf, input.ptr, cands, tp);
        // copy out of the net's scratch-backed views into plain arrays for the reply
        self.postMessage({ t: 'done', taskId: msg.taskId, logits: Array.from(out.logits), value: out.value });
      } catch (err) {
        self.postMessage({ t: 'error', taskId: msg.taskId, message: String(err?.message || err) });
      }
    }
  } catch (err) {
    self.postMessage({ t: 'error', taskId: msg.taskId || null, message: String(err?.message || err) });
  }
};

// Worker-thread host for the pure-JS placement generator (genrs.js). Loads the .genrs bundle once and answers
// {id, body} messages sequentially with {id, ok: true, result} or {id, ok: false, error} (respond(body) semantics,
// including thrown errors such as unsupported mode a without plans).
import { parentPort, workerData } from 'node:worker_threads';
import { loadGenRs } from './genrs.js';

let gen = null;
let loadError = null;
try {
  gen = loadGenRs(workerData.path);
} catch (e) {
  loadError = e;
}

parentPort.on('message', (msg) => {
  const id = msg && msg.id;
  try {
    if (loadError) throw loadError;
    const result = gen.respond(msg.body);
    parentPort.postMessage({ id, ok: true, result });
  } catch (e) {
    parentPort.postMessage({
      id, ok: false,
      error: { name: e && e.name ? String(e.name) : 'Error', message: String(e && e.message !== undefined ? e.message : e), stack: e && e.stack ? String(e.stack) : null },
    });
  }
});

// AlphaArk strategy-model delegation (docs/BOT-STRATEGIES.md §10, "Strategy model on the host"): the attention net's
// forward passes (band draft card pick, prep economy steps, personal bounty picks) are pure computation over the
// tokenizer tensors and candidate features. When the match's current host is a connected human, host delegation is
// on (botRehearsalDelegate) and the served model bundle is named (botModel { url, jsonUrl, tag }), the bot prep hands
// the request to that host's browser (S2C 'b.model'); the browser runs forward() in a module Worker with the same
// code and weights and answers C2S 'b.modelResult' { taskId, logits, value }. The server only softmaxes the logits
// and applies the pick to its own state. Any error, bad shape, timeout or host change settles the waiting promise
// with null and botAlphaArk.js runs the very same tensors through the server's own net — the outcome never depends
// on the host.
const isPlain = (v) => !!v && typeof v === 'object' && !Array.isArray(v) && Object.getPrototypeOf(v) === Object.prototype;
const isFiniteNum = (v) => typeof v === 'number' && Number.isFinite(v);

/** How long the host's browser gets to answer one forward pass (the net's forward takes well under a millisecond). */
export const MODEL_ANSWER_MS = 4000;
const MAX_LOGITS = 512;
/** Consecutive failures (timeouts, errors, unusable answers) after which this match stops delegating forwards. */
export const MODEL_FAIL_LIMIT = 2;

/**
 * The logits an answer carries, checked: one finite number per candidate the task was sent with.
 * @param {unknown} msg @param {number} k candidates of the task (-1: unknown)
 * @returns {{ logits: number[], value: number } | null}
 */
export function sanitizeModelResult(msg, k = -1) {
  if (!isPlain(msg) || !Array.isArray(msg.logits)) return null;
  const logits = msg.logits;
  if (logits.length === 0 || logits.length > MAX_LOGITS) return null;
  if (k >= 0 && logits.length !== k) return null;
  if (!isFiniteNum(msg.value)) return null;
  const out = new Array(logits.length);
  for (let i = 0; i < logits.length; i++) {
    if (!isFiniteNum(logits[i])) return null;
    out[i] = logits[i];
  }
  return { logits: out, value: msg.value };
}

export class MatchModel {
  /**
   * Run one forward pass on the host's browser: resolves { logits, value } or null (the caller then runs locally).
   * @param {{ ps: any, kind: string, input: object }} o
   * @returns {Promise<{ logits: number[], value: number } | null>}
   */
  delegateModel({ ps, kind, input }) {
    if (!this.botRehearsalDelegate || !this.botModel || this._modelTripped || this.disposed || this.ended) return Promise.resolve(null);
    if (!ps || ps.isBot !== true) return Promise.resolve(null);
    const host = this.hostId ? this.players.get(this.hostId) : null;
    if (!host || host.isBot || host.left || !host.connected) return Promise.resolve(null);
    const id = `${this.battlePrefix}.${this.round}.${ps.seat}.m${++this._modelSeq}`;
    const k = input && Array.isArray(input.ptr) ? input.ptr.length : -1;
    return new Promise((resolve) => {
      const task = { id, executor: host.playerId, resolve, timer: null, k };
      this._modelTasks.set(id, task);
      task.timer = this.later(this.scaled(this.botModelMs), () => this._modelTimeout(task));
      const sent = this.sendTo(task.executor, {
        t: 'b.model', taskId: id, playerId: ps.playerId, kind: kind || 'econ',
        url: this.botModel.url, jsonUrl: this.botModel.jsonUrl, tag: this.botModel.tag, input,
      });
      if (!sent) {
        this._modelDrop(task, false);
        this.modelStats.takeovers++;
        resolve(null);
        return;
      }
      this.modelStats.delegated++;
    });
  }

  /** C2S b.modelResult from the task's executor: the logits are checked and handed on, anything else resolves null. */
  _onModelResult(ps, msg) {
    const task = this._modelTasks.get(msg.taskId);
    if (!task || task.executor !== ps.playerId) return;
    const out = msg.error === true ? null : sanitizeModelResult(msg, task.k);
    this._modelDrop(task, false);
    if (out) { this.modelStats.answered++; this._modelFailStreak = 0; } else { this.modelStats.takeovers++; this._modelTrip(); }
    task.resolve(out);
  }

  /** A failed delegation: after MODEL_FAIL_LIMIT in a row the match stops delegating and runs the server's own net. */
  _modelTrip() {
    if (this._modelTripped) return;
    if (++this._modelFailStreak < MODEL_FAIL_LIMIT) return;
    this._modelTripped = true;
    // every other pass still waiting on that host runs on the server's own net now instead of waiting for its timeout
    for (const task of [...this._modelTasks.values()]) {
      this._modelDrop(task, !this.disposed);
      task.resolve(null);
    }
  }

  _modelTimeout(task) {
    task.timer = null;
    if (this._modelTasks.get(task.id) !== task) return;
    this.modelStats.takeovers++;
    this._modelDrop(task, true);
    task.resolve(null);
    this._modelTrip();
  }

  /** The host changed, disconnected or left: every task waiting on it resolves null and is cancelled on that browser. */
  _modelHostChanged() {
    for (const task of [...this._modelTasks.values()]) {
      const host = this.players.get(task.executor);
      if (task.executor === this.hostId && host && !host.left && host.connected) continue;
      this.modelStats.takeovers++;
      this._modelDrop(task, true);
      task.resolve(null);
    }
  }

  /** The prep ended or the match was disposed: nothing stays pending (the caller's generator is over or gone). */
  _cancelModel() {
    for (const task of [...this._modelTasks.values()]) {
      this._modelDrop(task, !this.disposed);
      task.resolve(null);
    }
  }

  _modelDrop(task, cancel = false) {
    if (this._modelTasks.get(task.id) !== task) return;
    this._modelTasks.delete(task.id);
    if (task.timer != null) { this.cancel(task.timer); task.timer = null; }
    if (cancel) this.sendTo(task.executor, { t: 'b.modelCancel', taskId: task.id });
  }
}

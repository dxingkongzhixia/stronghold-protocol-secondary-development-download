// AlphaArk placement delegation (docs/BOT-STRATEGIES.md, "Placement on the host"): the trained placement generator
// (GenRS, server/ai/alphaark/gen/genrs.js) is pure computation on the round's standard-position snapshot. When the
// match's current host is a connected human and host delegation is on (botRehearsalDelegate, SP_BOT_REHEARSAL=host),
// the bot prep hands the request to that host's browser (S2C 'b.genrs'); the browser runs it in a module Worker and
// answers with C2S 'b.genrsResult'. The server only accepts a reply for the task it sent to that exact player, keeps
// the few fields applyGenResponse reads (bounded primitives) and validates the plan against the board itself
// (genCheck in botAlphaArk.js). Any error, bad shape, timeout or host change settles the waiting promise with null
// and botAlphaArk.js runs the request in its own Node Worker — the outcome of the round never depends on the host.
const isPlain = (v) => !!v && typeof v === 'object' && !Array.isArray(v) && Object.getPrototypeOf(v) === Object.prototype;

/** How long the host's browser gets to answer one placement request (the trained model's Worker answers in ~0.25 s). */
export const GENRS_ANSWER_MS = 8000;

const MAX_PLAN_ENTRIES = 256;
const MAX_ID = 64;
const MAX_KEY = 48;
const MAX_DIR = 8;
const MAX_TEXT = 32;

/**
 * The answer applyGenResponse reads, rebuilt from primitives: `{ plan: [uid, standardKey, dir][], gain?, src?, mode? }`.
 * Returns null when the value is not that shape at all (the caller then runs the request locally).
 * @param {unknown} v
 * @returns {{ plan: [string | number, string, string][], gain?: number, src?: string, mode?: string } | null}
 */
export function sanitizeGenRsResult(v) {
  if (!isPlain(v) || !Array.isArray(v.plan) || v.plan.length > MAX_PLAN_ENTRIES) return null;
  const plan = [];
  for (const entry of v.plan) {
    if (!Array.isArray(entry) || entry.length < 3) return null;
    const [uid, key, dir] = entry;
    // a board piece's uid: the generator's own numeric ids, or a string id in other snapshots
    const uidOk = (typeof uid === 'string' && uid.length > 0 && uid.length <= MAX_ID) || (typeof uid === 'number' && Number.isSafeInteger(uid));
    if (!uidOk) return null;
    if (typeof key !== 'string' || key.length === 0 || key.length > MAX_KEY) return null;
    if (typeof dir !== 'string' || dir.length === 0 || dir.length > MAX_DIR) return null;
    plan.push([uid, key, dir]);
  }
  const out = { plan };
  if (typeof v.gain === 'number' && Number.isFinite(v.gain)) out.gain = v.gain;
  if (typeof v.src === 'string' && v.src.length <= MAX_TEXT) out.src = v.src;
  if (typeof v.mode === 'string' && v.mode.length <= MAX_TEXT) out.mode = v.mode;
  return out;
}

export class MatchGenRs {
  /**
   * Ask the host's browser for a placement plan. Resolves with a sanitized result or null (run it locally).
   * @param {{ ps: any, body: any }} request  ps = the bot seat, body = the generator request (genRequest in botAlphaArk.js)
   * @returns {Promise<{ plan: [string, string, string][], gain?: number, src?: string, mode?: string } | null>}
   */
  delegateGenRs({ ps, body }) {
    if (!this.botRehearsalDelegate || !this.botGenRs || this.disposed || this.ended) return Promise.resolve(null);
    if (!ps || ps.isBot !== true) return Promise.resolve(null);
    const host = this.hostId ? this.players.get(this.hostId) : null;
    if (!host || host.isBot || host.left || !host.connected) return Promise.resolve(null);
    const id = `${this.battlePrefix}.${this.round}.${ps.seat}.g${++this._genRsSeq}`;
    return new Promise((resolve) => {
      const task = { id, executor: host.playerId, resolve, timer: null };
      this._genRsTasks.set(id, task);
      task.timer = this.later(this.scaled(this.botGenRsMs), () => this._genRsTimeout(task));
      if (!this.sendTo(task.executor, { t: 'b.genrs', taskId: id, playerId: ps.playerId, url: this.botGenRs.url, tag: this.botGenRs.tag, body })) {
        // the socket refused the frame (never happens for a connected host): no task, run it locally
        this._genRsDrop(task, false);
        this.genRsStats.takeovers++;
        resolve(null);
        return;
      }
      this.genRsStats.delegated++;
    });
  }

  /** C2S 'b.genrsResult' from the executor: accept a valid plan, give up at once on `error` or a bad shape. */
  _onGenRsResult(ps, msg) {
    const task = this._genRsTasks.get(msg.taskId);
    if (!task || task.executor !== ps.playerId) return;
    const result = msg.error === true ? null : sanitizeGenRsResult(msg.result);
    this._genRsDrop(task, false);
    if (result) this.genRsStats.answered++; else this.genRsStats.takeovers++;
    task.resolve(result);
  }

  _genRsTimeout(task) {
    if (this._genRsTasks.get(task.id) !== task) return;
    this.genRsStats.takeovers++;
    this._genRsDrop(task, true);
    task.resolve(null);
  }

  /** A host changed (setHost: host migration) or the host is gone (disconnect / leave): pending tasks run locally. */
  _genRsHostChanged() {
    for (const task of [...this._genRsTasks.values()]) {
      const host = this.players.get(task.executor);
      if (task.executor === this.hostId && host && !host.left && host.connected) continue;
      this.genRsStats.takeovers++;
      this._genRsDrop(task, true);
      task.resolve(null);
    }
  }

  /** Every pending task is dropped and settles null: the prep that owned it ended, or the match is being disposed. */
  _cancelGenRs() {
    for (const task of [...this._genRsTasks.values()]) {
      this._genRsDrop(task, !this.disposed);
      task.resolve(null);
    }
  }

  /** Drop one task: late answers are ignored from now on; with `cancel` the executor is told (b.genrsCancel). */
  _genRsDrop(task, cancel = false) {
    if (this._genRsTasks.get(task.id) !== task) return;
    this._genRsTasks.delete(task.id);
    if (task.timer) { this.cancel(task.timer); task.timer = null; }
    if (cancel) this.sendTo(task.executor, { t: 'b.genrsCancel', taskId: task.id });
  }
}

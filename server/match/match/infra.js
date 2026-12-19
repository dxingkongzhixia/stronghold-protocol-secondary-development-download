// server/match/match/infra.js — Match methods: infrastructure — error isolation (guard, reportError), timers tracked
// for dispose (later, cancel, scaled) and the phase deadline (setDeadline), soloUntimed, uids, the player lists
// (alivePlayers, humans), the bonds this match's pool holds (bondInPool, bondLive), a player's boss-round group, deploy
// field and deploy map, and the guarded meta dispatch (dispatch, dispatchItem → effectsMeta.js EffectDispatcher).
// Installed on Match.prototype by server/match/Match.js (a method container: never instantiated; `this` is the match).

import { buildDeployMap } from '../board.js';
import { resolveStageRegion, stageRegionById } from '../../../shared/stageRegions.js';
import { isAct3Stage, relocateAct3Point, relocateAct3Direction } from '../../../shared/act3BattleGeometry.js';

export class MatchInfra {
  /** Run a callback with error isolation, then flush the views. */
  guard(fn) {
    if (this.disposed) return;
    try { fn(); } catch (e) { this.reportError('guard', e); }
    try { this.flush(); } catch (e) { this.reportError('flush', e); }
  }

  reportError(label, e) {
    this.errorCount++;
    const msg = `${label}: ${e && e.message ? e.message : e}`;
    if (this.errors.length < 50) this.errors.push({ label, message: String(e && e.message ? e.message : e), stack: e && e.stack ? String(e.stack).split('\n').slice(0, 6).join('\n') : null });
    this.log.error?.(`[match ${this.roomCode}] ${msg}`, e && e.stack ? String(e.stack).split('\n').slice(1, 4).join(' | ') : '');
  }

  /** Schedule a guarded callback (tracked for dispose). */
  later(ms, fn) {
    if (this.disposed) return null;
    let h = null;
    h = this.sched.setTimeout(() => {
      this._timers.delete(h);
      if (this.disposed) return;
      this.guard(fn);
    }, ms);
    if (h) this._timers.add(h);
    return h;
  }

  cancel(h) {
    if (!h) return;
    this.sched.clearTimeout(h);
    this._timers.delete(h);
  }

  scaled(ms) { return Math.max(0, Math.round(ms * this.timerScale)); }

  /**
   * Set the phase deadline (seconds; null/0 ⇒ untimed) and its timeout callback. `silent`: the timer runs but no
   * deadline is published (m.public.deadline 0 ⇒ no countdown) — the fixed presentation steps of a solo match.
   */
  setDeadline(seconds, fn, { silent = false } = {}) {
    this.cancel(this._phaseTimer);
    this._phaseTimer = null;
    this._phaseFn = null;
    this._phaseEndsAt = 0;
    this._phaseSilent = false;
    if (this.test === true) { this._testHeld = null; this._testArmed = null; }
    if (this.test === true && this.testTimers === false && seconds > 0 && typeof fn === 'function') {
      this.deadline = 0;
      const held = { seconds, fn, silent: !!silent };
      this._testHeld = held;
      this._testArmed = held;
      return;
    }
    if (!(seconds > 0) || typeof fn !== 'function') {
      this.deadline = 0;
      if (this.test === true) { this._testHeld = null; this._testArmed = null; }
      return;
    }
    const ms = this.scaled(seconds * 1000);
    this.deadline = silent ? 0 : this.sched.now() + ms;
    this._phaseFn = fn;
    this._phaseEndsAt = this.sched.now() + ms;
    this._phaseSilent = !!silent;
    this._phaseTimer = this.later(ms, () => {
      this._phaseTimer = null; this._phaseFn = null; this._phaseEndsAt = 0;
      if (this.test === true) { this._testArmed = null; this._testHeld = null; }
      fn();
    });
    if (this.test === true) this._testArmed = { seconds, fn, silent: !!silent };
  }

  /**
   * Solo timers (research 01 §843 / 06 §3: 下半 独立模拟 has no time limit on 休整期 / 机变 — "休整期及机变阶段没有时间
   * 限制"; the strategy draft is free too): INFO_CHECK always keeps the official countdown (25 s default / 50 s
   * regulation) and enters BAND_DRAFT on timeout; BAND_DRAFT / SP_DRAFT / PREP are untimed for a lone human, and the fixed
   * presentation steps (BATTLE_CHECK, ROUND_START, SETTLE) run silently (no countdown). The same holds for any match
   * with a single human (loneHuman: a 同盟 room started alone or with AI teammates only — user playtest #4 item 3),
   * except that 同盟's strategy draft always shows its countdown (BAND_DRAFT is timed for every !isSolo room); AI seats
   * act at once.
   */
  get soloUntimed() { return this.isSolo || this.loneHuman; }

  nextUid() { return ++this.uidSeq; }

  /** The strategy that plays a bot-controlled seat: its SP_BOT_STRATEGY_SEATS override, else the match's (#816 P1). */
  botFor(ps) { return this.seatBots[ps.seat] ?? this.bot; }

  alivePlayers() { return this.order.filter((p) => p.alive); }

  /** Whether any chess of a bond is in this match's pool (a 驰援 card of a fully banned bond is never offered). */
  bondInPool(bondId) {
    for (const id of this.pool.entries.keys()) {
      const c = this.gd.chess(id);
      if (c && Array.isArray(c.bonds) && c.bonds.includes(bondId)) return true;
    }
    return false;
  }

  /**
   * Whether a bond can matter in this match: not in the mode's static inactive list (标准: 拉特兰 / 阿戈尔 / 卡西米尔 /
   * 奥术 … never activate, research 02 §2.1) and still with chess in the pool. 机变 tactic cards whose every target bond
   * is dead are not offered (choices.js).
   */
  bondLive(bondId) {
    return !this.gd.modeInactiveBonds.has(bondId) && this.bondInPool(bondId);
  }
  humans() { return this.order.filter((p) => !p.isBot && !p.left); }

  /** [ASSUMED] Touch's initial, match-long team grant survives its holder's elimination/quit; focus alone grants none. */
  teamMedicGranted() { return this.order.some(p => (this.gd.band(p.bandId)?.effectRef ?? p.bandId) === 'band_amedic'); }

  /**
   * The boss-round group of a player (`bossWaves`: the per-match random pairs, planned in startRound
   * before the players' round start) and its side — 'L', or 'R' for the second player of a pair (the mirrored right
   * half) — or null outside a boss round / for a player without a field.
   * @returns {{ wave: object, players: string[], side: 'L'|'R' } | null}
   */
  bossGroupOf(ps) {
    if (!ps || !Array.isArray(this.bossWaves)) return null;
    const g = this.bossWaves.find((x) => Array.isArray(x.players) && x.players.includes(ps.playerId));
    return g ? { wave: g.wave, players: g.players, side: g.players.indexOf(ps.playerId) === 1 ? 'R' : 'L' } : null;
  }

  /**
   * The field a player deploys on (server/match/board.js DEPLOY_FIELDS): in a boss round (最终攻势 / 隐秘核心, from its
   * ROUND_START on — the pairing exists before PlayerState.startRound's recompute) the player's half of the boss field,
   * 'bossL' or 'bossR' (bossGroupOf); otherwise its own normal board. User playtest #5 item 7.
   * @returns {'normal'|'bossL'|'bossR'}
   */
  deployFieldOf(ps) {
    const g = this.bossGroupOf(ps);
    return !g ? 'normal' : g.side === 'R' ? 'bossR' : 'bossL';
  }

  /**
   * A fresh deploy map of a player on `field` (default: the field it deploys on now) under its device / tile overrides.
   * Pure — no PlayerState cache is touched (the read-only checker invariants.js uses it; PlayerState.deployMap caches).
   */
  deployMapFor(ps, field = this.deployFieldOf(ps)) {
    const boss = field !== 'normal';
    const region = this.stageRegionFor(ps, boss ? 'boss' : 'normal', field === 'bossR' ? 'R' : 'L');
    return buildDeployMap(this.stage, {
      deviceOverrides: ps.deviceOverrides, tileOverrides: ps.tileOverrides, field,
      ...(region ? { region } : {}),
    });
  }

  /**
   * A native multi-region stage's region for this player (act3), or null on every legacy / 盟约 stage. Kept next to
   * deployFieldOf so the region-aware prep/sim reads one function, like wsxy-source's implementation.
   */
  stageRegionFor(ps, kind = 'normal', side = null) {
    if (this.sharedDefense) return null;
    return resolveStageRegion(this.stage, {
      regionId: ps?.regionId, ownerSlot: ps?.ownerSlot, seat: ps?.seat, side, kind,
      group: Math.max(0, (this.bossPairs || []).findIndex((ids) => ids.includes(ps?.playerId))),
    });
  }

  /**
   * Move every player's board onto this round's native region when a boss pairing sends them to another act3 region
   * (and back). Legacy stages and 盟约 are untouched.
   */
  _syncAct3BoardRegions(kind = 'normal') {
    if (!isAct3Stage(this.stage)) return;
    for (const ps of this.alivePlayers()) {
      const group = this.bossGroupOf(ps);
      const pair = (this.bossPairs || []).find((ids) => ids.includes(ps.playerId));
      const to = this.stageRegionFor(ps, kind, pair ? (pair.indexOf(ps.playerId) === 1 ? 'R' : 'L') : group?.side || 'L');
      const from = stageRegionById(this.stage, ps._act3BoardRegion) || this.stageRegionFor(ps, 'normal');
      if (!to || !from || to.id === from.id) { if (to) ps._act3BoardRegion = to.id; continue; }
      const board = new Map();
      for (const [key, piece] of ps.board) {
        const [r, c] = key.split(',').map(Number), q = from.battleRect;
        // Preserve a test/editor's already-native destination placement; only a source-field piece is relocated.
        const at = r >= q.r0 && r <= q.r1 && c >= q.c0 && c <= q.c1 ? relocateAct3Point(from, to, r, c) : [r, c];
        if (at[0] !== r || at[1] !== c) piece.dir = relocateAct3Direction(from, to, piece.dir);
        board.set(`${at[0]},${at[1]}`, piece);
      }
      ps.board = board; ps._act3BoardRegion = to.id; ps.invalidateDeployMap();
    }
  }

  dispatch(ps, hook, ev = {}, opts = {}) {
    this.externalAI?.observe(ps, hook, ev);
    try { return this.dispatcher.dispatch(ps, hook, ev, opts); } catch (e) { this.reportError(`dispatch ${hook}`, e); return ev; }
  }

  dispatchItem(ps, item, holder, hook, ev) {
    try { return this.dispatcher.dispatchItem(ps, item, holder, hook, ev); } catch (e) { this.reportError(`dispatchItem ${hook}`, e); return ev; }
  }
}

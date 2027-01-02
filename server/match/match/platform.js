// server/match/match/platform.js — Match methods: the platform interface of the server/match/Match.js header
// (server/lobby.js ⇄ Match) — start, handle (validation, error isolation, flush; the intents themselves: intents.js
// _handle), setLoadout (INFO_CHECK only), onDisconnect / onReconnect and the full resync of one human, onLeave and 中途退出
// = elimination (_quit), dispose.
// Installed on Match.prototype by server/match/Match.js (a method container: never instantiated; `this` is the match).

import { C2S } from '../../../shared/protocol.js';
import { PHASE, ERR } from '../../../shared/constants.js';
import { syntheticResult } from '../fields.js';
import { FLOW_TICKER_PRIORITY, KEEL_COMMAND_TYPES, OK, fail } from './common.js';
import { msg } from '../../../shared/i18n.js';
import { ruleOption } from '../../../shared/plugins/rules.js';

const GAME_TYPES = new Set(Object.keys(C2S).filter((t) => Object.hasOwn(C2S, t) && (t.startsWith('g.') || t.startsWith('b.'))));
/** Intents the platform may still accept while a plugin-owned custom phase has the floor. */
const CUSTOM_PHASE_INTENTS = new Set(['g.watch', 'g.leave', 'g.emote', 'b.rehearsalResult', 'b.genrsResult', 'b.modelResult']);

export class MatchPlatform {
  start() {
    if (this.disposed || this.ended || this.phase !== PHASE.LOBBY) return;
    this.guard(() => {
      if (!this.gd.visibleChess.length || this.pool.entries.size === 0) {
        this.log.error?.(`[match ${this.roomCode}] game data unusable (no chess pool) — ending the match`);
        this.phase = PHASE.INFO_CHECK;
        this.markPublic();
        this.flush(true);
        this.finish({ victory: false, reason: 'error' });
        return;
      }
      this.enterInfoCheck();
      if (!this.ended) {
        this.dispatchAlive('onMatchStart', { round: 0 });
        this.dispatchGameplay('onMatchStart', { round: 0 });
        this.keelRun('match.onMatchStart', { round: 0 });
      }
    });
  }

  /** Run one Keel match/policy hook and publish its views/HUD. */
  keelRun(name, ctx = {}) {
    if (!this.keelMatch) return null;
    const before = this.keelMatch.errors.length;
    const hook = this.keelMatch.runHook(name, ctx);
    if (this.keelMatch.errors.length > before) {
      const e = this.keelMatch.errors[this.keelMatch.errors.length - 1];
      this.reportError(`keel ${name}`, new Error(`${e.module}: ${e.code} ${e.message}`));
    }
    for (const view of Object.values(this.keelMatch.views)) this.publishKeelView(view);
    this.markPublic();
    if (name === 'match.checkEnd' && this.keelMatch.finished && !this.ended) {
      const f = this.keelMatch.finished;
      this.finish({ victory: f.winner === 'players', reason: f.reason ?? 'keel' });
    }
    // `results` carries every hook return value (policy.decide / policy.onDraft); `finished` keeps the old contract.
    return { ...hook, finished: this.keelMatch.finished };
  }

  /**
   * Apply one command from a `match` / `policy` Keel module. The command list is deliberately small and auditable
   * (`KEEL_COMMAND_TYPES`): funds, layers, a chess / item from the pool, a free refresh and a toast. Every command
   * names a player (`playerId`, default the first alive player) and uses the same PlayerState methods the match
   * itself uses. Unknown commands are refused, not ignored.
   * @param {any} command @param {string} [moduleId]
   */
  keelApplyCommand(command, moduleId = 'keel') {
    if (!command || typeof command !== 'object' || Array.isArray(command)) return { ok: false, error: 'a command is an object' };
    const type = typeof command.type === 'string' ? command.type : '';
    if (!KEEL_COMMAND_TYPES.includes(type)) return { ok: false, error: `unsupported command ${type || '(none)'}` };
    const ps = command.playerId != null ? this.players.get(String(command.playerId)) : this.alivePlayers()[0];
    if (!ps || !ps.alive || ps.left) return { ok: false, error: 'no eligible player' };
    const reason = `keel:${String(moduleId || 'keel').slice(0, 80)}`;
    const amount = (v, max) => {
      const n = Math.trunc(Number(v));
      return Number.isFinite(n) ? Math.max(-max, Math.min(max, n)) : 0;
    };
    switch (type) {
      case 'addFunds': {
        const n = amount(command.amount, 1000);
        if (!n) return { ok: false, error: 'amount is 0' };
        return { ok: true, type, playerId: ps.playerId, added: ps.addFunds(n, { reason }) };
      }
      case 'spendFunds': {
        const n = Math.max(0, amount(command.amount, 1000));
        if (!(n > 0) || !ps.spend(n)) return { ok: false, error: 'not enough funds' };
        ps._afterSpend(n, reason);
        return { ok: true, type, playerId: ps.playerId, spent: n };
      }
      case 'addLayers': {
        const bond = typeof command.bond === 'string' ? command.bond : '';
        const n = Math.max(0, amount(command.amount, 100));
        if (!bond || !(n > 0) || !ps.gd.bond(bond)) return { ok: false, error: 'no bond / amount' };
        const added = ps.addLayers(bond, n, { requireActive: !!command.requireActive, reason });
        // A cap / inactive bond is a no-op, not a failed command (addLayers itself says how many landed).
        return { ok: true, type, playerId: ps.playerId, bond, added, layers: ps.layers[bond] || 0 };
      }
      case 'grantChess': {
        const id = typeof command.id === 'string' ? command.id : '';
        if (!id || !ps.gd.chess(id)) return { ok: false, error: 'no chess' };
        const piece = ps.acquireChess(id, { source: reason, toTemp: !!command.toTemp, fromPool: command.fromPool !== false });
        return piece ? { ok: true, type, playerId: ps.playerId, uid: piece.uid, id: piece.id } : { ok: false, error: 'no free copy' };
      }
      case 'grantItem': {
        const id = typeof command.id === 'string' ? command.id : '';
        if (!id || !ps.gd.item(id)) return { ok: false, error: 'no item' };
        const piece = ps.acquireItem(id, { source: reason, toTemp: !!command.toTemp, requirePool: command.requirePool !== false });
        return piece ? { ok: true, type, playerId: ps.playerId, uid: piece.uid, id: piece.id } : { ok: false, error: 'no free copy' };
      }
      case 'freeRefresh': {
        const n = Math.max(0, amount(command.amount, 10));
        if (!(n > 0)) return { ok: false, error: 'amount is 0' };
        ps.shop.freeRefreshes += n;
        ps.dirty();
        return { ok: true, type, playerId: ps.playerId, freeRefreshes: ps.shop.freeRefreshes };
      }
      case 'toast': {
        const text = typeof command.text === 'string' ? command.text.slice(0, 200) : '';
        if (!text) return { ok: false, error: 'empty text' };
        this.toast(ps, 'info', text);
        return { ok: true, type, playerId: ps.playerId };
      }
      default:
        return { ok: false, error: 'unsupported command' };
    }
  }

  /** Translate a Keel view into the existing declarative pluginView HUD. */
  publishKeelView(view) {
    if (!view || !this.keelUi?.length) return;
    for (const { id, ui } of this.keelUi) {
      const bySlot = {};
      for (const slot of ui.slots ?? []) {
        const target = slot.slot === 'hud.right' ? 'right' : 'overlay';
        const blocks = [];
        for (const child of slot.children ?? []) {
          const key = String(child.value ?? '').split('.').pop();
          if (!(key in view)) continue;
          if (child.type === 'text') blocks.push({ type: 'text', label: key, text: String(view[key]) });
          if (child.type === 'bar') blocks.push({ type: 'bar', label: key, value: Number(view[key]), max: Number(child.max ?? 100) });
        }
        if (blocks.length) bySlot[target] = (bySlot[target] ?? []).concat(blocks);
      }
      if (Object.keys(bySlot).length) this.setPluginView(id, { hud: bySlot });
    }
  }

  /** Run a lifecycle hook for every alive player (script plugins see it once per player). */
  dispatchAlive(hook, ev = {}) {
    for (const ps of this.alivePlayers()) {
      try { this.dispatch(ps, hook, ev); } catch (e) { this.reportError(`dispatch ${hook}`, e); }
    }
  }

  /** Run a match-level `gameplay:` hook once, if its plugin registered one. */
  dispatchGameplay(hook, ev = {}) {
    try { this.dispatcher.dispatchGameplay(hook, ev); }
    catch (e) { this.reportError(`dispatch gameplay ${hook}`, e); }
  }

  /** Ask rules plugins for an explicit end-of-match decision. */
  checkGameplayEnd(ev = {}) {
    try { return this.dispatcher.checkGameplayEnd(ev); }
    catch (e) { this.reportError('check gameplay end', e); return null; }
  }

  /**
   * @param {string} playerId
   * @param {{ t: string }} msg validated intent
   * @returns {{ ok: true } | { error: string, detail?: string }}
   */
  handle(playerId, msg) {
    const ps = this.players.get(playerId) || this.spectators.get(playerId);
    if (!ps || ps.isBot || ps.left) return fail(ERR.NOT_IN_ROOM);
    return this._handleSeatIntent(ps, msg);
  }

  /**
   * Shared human / external-AI semantic validation and dispatch (an external strategy's validated intents come here, not
   * through the lobby): the same checks a human's frame gets, so an AI seat cannot do what a player could not.
   * @param {object} ps
   * @param {{ t: string }} msg validated intent
   * @returns {{ ok: true } | { error: string, detail?: string }}
   */
  _handleSeatIntent(ps, msg) {
    if (msg?.t === 'g.test' && !this.test) return fail(ERR.TEST_FORBIDDEN);
    // match test mode: the host's commands go straight to the match's own primitives
    if (this.test && msg?.t === 'g.test') {
      let res;
      try { res = this.applyTestCommand(ps, msg); }
      catch (e) { this.reportError('handle g.test', e); res = fail(ERR.INTERNAL); }
      try { this.flush(); } catch (e) { this.reportError('flush', e); }
      return res && res.error ? res : OK;
    }
    if (this.customPhase && (!msg || !CUSTOM_PHASE_INTENTS.has(msg.t))) return fail(ERR.WRONG_PHASE, 'plugin phase');
    // a spectator seat only watches (the platform routes nothing else of it)
    if (ps.spectator && (!msg || msg.t !== 'g.watch')) return fail(ERR.SPECTATOR);
    if (this.disposed || this.ended) {
      // A report that crossed the match end (the last b.progress of a field, a delegated rehearsal's answer) is stale:
      // ignored, never an error (DESIGN §14 — an error frame without a rid would surface as a toast in the browser).
      if (msg && (msg.t === 'b.rehearsalResult' || msg.t === 'b.genrsResult' || msg.t === 'b.modelResult')) return OK;
      return this.clientCombat && msg && (msg.t === 'b.progress' || msg.t === 'b.result') ? OK : fail(ERR.WRONG_PHASE);
    }
    if (!msg || typeof msg !== 'object' || typeof msg.t !== 'string' || !GAME_TYPES.has(msg.t)) return fail(ERR.BAD_MSG);
    let res;
    try {
      res = this._handle(ps, msg);
    } catch (e) {
      this.reportError(`handle ${msg.t}`, e);
      res = fail(ERR.INTERNAL);
    }
    try { this.flush(); } catch (e) { this.reportError('flush', e); }
    if (res && typeof res === 'object' && res.error) return res;
    return OK;
  }

  /**
   * room.loadout during the match (DESIGN §16): only while INFO_CHECK runs (the briefing's 干员调配 entry); the lobby
   * already checked it against the data (PlayerState.setLoadout re-checks it). `ops` (0.2.2): the per-operator 潜能 /
   * 练度 that come with it (undefined = unchanged).
   * @param {string} playerId
   * @param {Record<string, { skill: number, module: string|null }> | null} loadout
   * @param {Record<string, { potential: number, cultivate: number }> | null} [ops]
   * @returns {{ ok: true } | { error: string, detail?: string }}
   */
  setLoadout(playerId, loadout, ops = undefined) {
    const ps = this.players.get(playerId);
    if (!ps || ps.isBot || ps.left) return fail(ERR.NOT_IN_ROOM);
    const prep = this.phase === PHASE.PREP && ruleOption(this.rules, 'prepLoadout') === 'prep';
    if (this.disposed || this.ended || (this.phase !== PHASE.INFO_CHECK && !prep)) return fail(ERR.WRONG_PHASE, 'loadout locked for this match');
    if (prep && ps.ready) return fail(ERR.WRONG_PHASE, 'loadout locked for this match');
    let res = OK;
    this.guard(() => {
      if (!ps.setLoadout(loadout, ops, prep ? { merge: true } : undefined)) { res = fail(ERR.BAD_TARGET, 'loadout does not match the game data'); return; }
      if (prep) {
        if (typeof ps._reconcileTokensFor === 'function') for (const owner of ps.allChess()) ps._reconcileTokensFor(owner);
        ps.recompute();
      } else this.markPrivate(ps);
    });
    return res;
  }

  /**
   * room.skins during the match: accepted in any phase (cosmetic and public), marks the owner's private view and
   * publishes the new public selection.
   */
  setSkins(playerId, skins) {
    const ps = this.players.get(playerId);
    if (!ps || ps.isBot || ps.left) return fail(ERR.NOT_IN_ROOM);
    let res = OK;
    this.guard(() => {
      if (!ps.setSkins(skins)) { res = fail(ERR.BAD_MSG, 'bad skin selection'); return; }
      this.markPrivate(ps);
      this.markPublic();
    });
    return res;
  }

  onDisconnect(playerId) {
    const ps = this.players.get(playerId);
    if (!ps || ps.isBot || this.disposed) return;
    this.guard(() => {
      ps.connected = false;
      // A disconnected human's silence is never consent to a new setup.
      this.cancelSetupVote();
      // a paused solo battle resumes (the server takes the field over; nobody is left to resume it)
      this._resume();
      if (this.clientCombat) this._authorityLost(ps, 'disconnect');
      // a rehearsal a host was running falls back to the server (DESIGN §14; a no-op without tasks)
      this._rehearsalHostChanged();
      this._genRsHostChanged();
      this._modelHostChanged();
      this._peekForget(playerId);
      this.markPublic();
    });
  }

  onReconnect(playerId) {
    const ps = this.players.get(playerId);
    if (!ps || ps.isBot || ps.left || this.disposed) return;
    this.guard(() => {
      const was = ps.connected;
      ps.connected = true;
      this._resync(ps);
      if (!was) this.markPublic();
    });
  }

  /**
   * The full state of one human (a reconnect, a resync, a spectator seat): m.public, its m.private (players only), the
   * field it is on / watches — a spectator, like an eliminated player, the field of the player it follows (item 56),
   * else the first; in a prep phase that player's board — or the result once ended.
   */
  _resync(ps) {
    const playerId = ps.playerId;
    this.sendTo(playerId, this.publicView());
    if (!this.ended) {
      if (!ps.spectator) {
        ps._lastPriv = null;
        this._sendPrivate(ps, true);
      }
      if (this.clientCombat) this._resendBattle(ps);
      else if (!this.fields.length && this._follows(ps)) this._followScout(ps, { keep: true });
      else {
        let fid = this.watchers.get(playerId);
        if (!fid && ps.spectator && this.fields.length) { fid = (this._watchTargetField(ps, this.fields) || this.fields[0]).fieldId; this.watchers.set(playerId, fid); }
        if (fid) this._sendField(playerId, fid);
      }
    } else if (this.lastResultMsg) {
      this.sendTo(playerId, { ...this.lastResultMsg, playerId });
    }
  }

  onLeave(playerId) {
    const ps = this.players.get(playerId);
    if (!ps || ps.isBot || ps.left || this.disposed) return;
    this.guard(() => {
      ps.left = true;
      this.cancelSetupVote();
      ps.connected = false;
      ps.autoplay = false;
      this.watchers.delete(playerId);
      this._peekForget(playerId);
      if (this.ended) return;
      this._resume();
      if (this.clientCombat) this._authorityLost(ps, 'left');
      // a rehearsal the departed seat was running falls back to the server (DESIGN §14; a no-op without tasks)
      this._rehearsalHostChanged();
      this._genRsHostChanged();
      this._modelHostChanged();
      this.markPublic();
      if (!this.order.some((p) => !p.isBot && !p.left)) {
        this.finish({ victory: false, reason: 'abandoned' });
        return;
      }
      this._quit(ps);
    });
  }

  /**
   * 中途退出 counts as elimination (research 00-INDEX §3, 01 §9, 06 §7 / §10.3): every copy the player holds goes back
   * to the shared pool at once, and the seat has no place in later rounds, the Final Assault pairing or the boss pool
   * (bloodPoint per player alive at the fight's start, DESIGN §25.13.4). Rounds passed = the rounds the player had
   * survived when leaving.
   */
  _quit(ps) {
    this.maybeEndInfo();
    if (!ps.alive) return;
    const phase = this.phase;
    const d = this.draft;
    if (phase === PHASE.BAND_DRAFT && d && !d.picks[ps.playerId]) {
      // the departed seat passes its turn with the default band (never one a teammate holds — defaultBand)
      const turn = this.draftTurn() === ps.playerId;
      d.picks[ps.playerId] = this.defaultBand(ps.playerId);
      ps.bandId = d.picks[ps.playerId];
      if (turn) this.startDraftTurn();
    }
    const passedRound = phase === PHASE.SETTLE ? this.round + 1 : Math.max(1, this.round);
    // its own normal battle has nobody left to fight for
    for (const f of this.fields) {
      if (f.live && f.kind === 'normal' && f.players.length === 1 && f.players[0] === ps.playerId) {
        if (this.clientCombat && f.cc) {
          if (!f.result) f.result = syntheticResult(f.players);
          this._fieldDone(f);
          continue;
        }
        try { f.battle.forceEnd('left'); } catch (e) { this.reportError('quit forceEnd', e); }
      }
    }
    ps.lp = 0;
    ps.eliminate(passedRound);
    this.tickerText(msg('{name}博士中途退出了模拟', { name: ps.name }), FLOW_TICKER_PRIORITY);
    if (this.bossWaves && (phase === PHASE.ROUND_START || phase === PHASE.SP_DRAFT || phase === PHASE.PREP)) {
      // before the boss fight: pair the players left again (the prep preview shows the new partner / template); a
      // player moved to the other half re-checks its board there at once (recompute → deployMap, marks it private)
      this._planBossWaves();
      for (const p of this.alivePlayers()) p.recompute();
    }
    // whoever scouted the departed player's board follows the next player still in (item 56)
    for (const v of this._viewers()) if (this.watchers.get(v.playerId) === `n:${ps.playerId}`) this._followScout(v);
    this.markPublic();
    if (this.teamLp != null) this._syncTeamLp();
    if (!this.alivePlayers().length) {
      // only eliminated spectators are left
      this.finish({ victory: false, reason: 'eliminated' });
      return;
    }
    if (phase === PHASE.SP_DRAFT && this.sp && this.spTurn() === ps.playerId) this.startSpTurn();
    else if (phase === PHASE.PREP) this.maybeEndPrep();
  }

  /** Host-only asynchronous input for an external strategy (sp-ai/1); journalled by testTrace, never a C2S message. */
  externalReply(id, reply, failed) {
    this.guard(() => this.externalAI?.receive(id, reply, failed));
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.externalAI?.close();
    if (this.runner) { try { this.runner.stop(); } catch { /* ignore */ } }
    this._stopClientCombat();
    this._cancelRehearsal();
    this._cancelGenRs();
    this._cancelModel();
    for (const h of this._timers) { try { this.sched.clearTimeout(h); } catch { /* ignore */ } }
    this._timers.clear();
    if (this._pubTimer) { try { this.sched.clearTimeout(this._pubTimer); } catch { /* ignore */ } this._pubTimer = null; }
    if (this.ownsScheduler) this.sched.dispose();
  }
}

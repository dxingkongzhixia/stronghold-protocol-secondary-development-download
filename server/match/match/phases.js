// server/match/match/phases.js — Match methods: the round flow up to the prep — INFO_CHECK, the strategy draft
// (BAND_DRAFT: one countdown of BAND_TURN_SECONDS per turn, 队友已选, the highlighted strategy on a timeout, skips),
// BATTLE_CHECK and ROUND_START (the round's enemies — a normal wave or the boss pairing — planned before the players'
// round start).
// Installed on Match.prototype by server/match/Match.js (a method container: never instantiated; `this` is the match).

import { PHASE, ERR } from '../../../shared/constants.js';
import { buildNormalWave, buildBossWave } from '../waves.js';
import { SharedPool } from '../pool.js';
import { pairPlayers, bossPairSalt } from '../finalAssault.js';
import { createRng, deriveSeed } from '../../sim/rng.js';
import { readBandGrants } from '../../../shared/plugins/bandGrants.js';
import { bandSpecial, isBandGrant, bandIdOf } from '../player/special.js';
import { tileKey } from '../board.js';
import { OK, fail, DELAYS, BAND_TURN_SECONDS, keelLegalActions } from './common.js';

/** 选择自编: at most this many slots of each tier (5 / 6) enter the match. */
const CUSTOM_MAX_PER_TIER = 2;

export class MatchPhases {
  enterInfoCheck() {
    this.phase = PHASE.INFO_CHECK;
    for (const ps of this.order) if (ps.botControlled) ps.infoReady = true;
    // official INFO_CHECK countdown (unified 50 s): on timeout confirm the default core-bond group (if any) and enter
    // the strategy draft (official BAND_CHECK) automatically.
    this.setDeadline(this.gd.timer('infoCheck'), () => {
      this.ensureCoreBond();
      this.enterBandDraft();
    });
    this.markPublic();
    for (const ps of this.order) this.markPrivate(ps);
    this.flush(true);
    this.maybeEndInfo();
  }

  maybeEndInfo() {
    if (this.phase !== PHASE.INFO_CHECK || this.setupVote || this._infoAdvanceTimer) return;
    if (this.order.every((p) => p.isBot || p.left || p.infoReady)) {
      // every player confirmed: next step directly (no waiting for the countdown, no queued extra tick)
      this.setDeadline(0);
      // a client that does not send g.coreBond yet still gets the briefing's default (the first group)
      this.ensureCoreBond();
      this.enterBandDraft();
    }
  }

  /**
   * 规程 personal briefing: keep one core-bond group (g.coreBond), the other group's bonds join the match's bans and its
   * operators leave the simulation (they are absent from the rebuilt pool and the 自选 stock). Solo only.
   * @param {import('../PlayerState.js').PlayerState} ps @param {number} group 0 or 1
   */
  applyCoreBondChoice(ps, group) {
    if (this.phase !== PHASE.INFO_CHECK) return fail(ERR.WRONG_PHASE);
    if (!this.coreBondGroups) return fail(ERR.BAD_TARGET, 'this match has no core-bond choice');
    if (!Number.isInteger(group) || group < 0 || group >= this.coreBondGroups.length) return fail(ERR.BAD_TARGET);
    if (ps.coreBondPick != null) return fail(ERR.BAD_TARGET, 'already chosen');
    ps.coreBondPick = group;
    if (this.coreBondPicked == null) {
      this.coreBondPicked = group;
      this._applyCoreBondBans();
    }
    ps.dirty();
    this.markPublic();
    return OK;
  }

  /** Add the unchosen group's bonds to the match's bans and rebuild the pool / 自选 stock (the chosen group stays). */
  _applyCoreBondBans() {
    if (this.coreBondPicked == null || !this.coreBondGroups) return;
    const out = this.coreBondGroups.find((_, i) => i !== this.coreBondPicked) || [];
    this.disabledBonds = [...new Set([...this.disabledBonds, ...out])].sort();
    const off = new Set([...this.disabledBonds, ...this.staticInactiveBonds]);
    const banned = [];
    for (const id of this.gd.visibleChess) if (this.gd.bondsExclude(this.gd.chess(id), off)) banned.push(id);
    this.bannedChess = banned;
    this.pool = new SharedPool(this.gd, { banned });
    for (const p of this.order) p.initDiyStock(off);
  }

  /** The briefing's default when nobody chose (current clients): the first human's group 0. */
  ensureCoreBond() {
    if (!this.coreBondGroups || this.coreBondPicked != null) return;
    const ps = this.order.find((p) => !p.isBot && p.alive) || this.order[0];
    if (ps) this.applyCoreBondChoice(ps, 0);
  }

  /**
   * The strategy draft (user playtest #4 item 4): ONE countdown — every turn has the same clock, BAND_TURN_SECONDS, and
   * m.public.deadline is the current turn's end (= draft.turnDeadline; the step header and the turn indicator show the
   * same number). No separate step cap: the turns bound the step (≤ (seats + skips) × turn). AI seats pick at once. A
   * turn that runs out takes the strategy the player has highlighted (g.bandFocus) while it is free, else the default
   * (timeoutBand). Every 同盟 room is timed — even with only one human (and AI teammates), so the strategy screen always
   * shows the countdown; only solo is untimed. Solo also keeps seat order and has no skip.
   */
  enterBandDraft() {
    if (this.phase !== PHASE.INFO_CHECK) return;
    this.phase = PHASE.BAND_DRAFT;
    let order = this.order.map((p) => p.playerId);
    if (!this.isSolo) this.rngDraft.shuffle(order);
    order = this.humansFirst(order);
    const skips = this.isSolo ? 0 : this.gd.bandDraft.skipsPerPlayer;
    const untimed = this.isSolo;
    this.draft = {
      order, idx: 0, picks: {}, skipsLeft: Object.fromEntries(order.map((pid) => [pid, skips])), untimed, turnDeadline: 0,
      /** playerId → the strategy highlighted in the draft screen (g.bandFocus) */
      focus: new Map(),
    };
    this.setDeadline(0);
    this.startDraftTurn();
    this.markPublic();
  }

  /**
   * The co-op room option 「AI 队友最后选择」 (this.aiPicksLast, GitHub #338): every human seat before every AI seat, each
   * group in the order the draft drew (a stable partition applied AFTER the shuffle — no extra random draw: the order
   * with the option off is unchanged, and with it on every random stream stands where it would without it; only the
   * picks made in the new order can differ). A human is any seat that is not an AI seat (room.addBot): under AI 托管,
   * disconnected or departed it still counts as a human. Used by the strategy draft and the 机变 draft
   * (MatchSpDraft.enterSpDraft).
   * @param {string[]} order playerIds in drawn order
   * @returns {string[]}
   */
  humansFirst(order) {
    if (!this.aiPicksLast) return order;
    const bot = (pid) => !!this.players.get(pid)?.isBot;
    return [...order.filter((pid) => !bot(pid)), ...order.filter(bot)];
  }

  draftTurn() {
    const d = this.draft;
    if (!d) return null;
    return d.order[d.idx] ?? null;
  }

  /** Real ms of one strategy-draft turn (BAND_TURN_SECONDS × timerScale). */
  bandTurnMs() { return this.scaled(BAND_TURN_SECONDS * 1000); }

  startDraftTurn() {
    const d = this.draft;
    this.cancel(this._turnTimer);
    this._turnTimer = null;
    if (this.test) this.setDeadline(0);
    while (d.idx < d.order.length && d.picks[d.order[d.idx]]) d.idx++;
    if (d.idx >= d.order.length) {
      d.turnDeadline = 0;
      this.deadline = 0;
      this.later(0, () => this.finishBandDraft(false));
      return;
    }
    const token = ++this._turnToken;
    if (!d.untimed) {
      const ms = this.bandTurnMs();
      d.turnDeadline = this.sched.now() + ms;
      // the step's countdown IS the turn's (one number everywhere)
      this.deadline = d.turnDeadline;
      const expire = () => {
        if (this.phase !== PHASE.BAND_DRAFT || token !== this._turnToken) return;
        const pid = this.draftTurn();
        if (pid) this._applyBand(this.players.get(pid), this.timeoutBand(pid));
      };
      if (this.test) { this.setDeadline(ms / 1000 / (this.timerScale || 1), expire); d.turnDeadline = this.deadline; }
      else this._turnTimer = this.later(ms, expire);
    } else {
      d.turnDeadline = 0;
      this.deadline = 0;
    }
    const cur = this.players.get(this.draftTurn());
    if (cur && cur.botControlled) this.scheduleBandBot();
    this.markPublic();
  }

  /** An AI seat's (or an AI 托管 seat's) turn: it picks at once (user playtest #4 item 4 — nobody waits on the AI). */
  scheduleBandBot() {
    const token = this._turnToken;
    this.later(0, () => {
      if (this.phase !== PHASE.BAND_DRAFT || token !== this._turnToken) return;
      const ps = this.players.get(this.draftTurn());
      if (!ps || !ps.botControlled) return;
      // a strategy a teammate already took is not selectable (队友已选): the bot re-draws, else the first free one
      const fallback = () => {
        let id = this.botFor(ps).pickBand(this, ps);
        for (let k = 0; k < 8 && this.bandTaken(id, ps.playerId); k++) id = this.botFor(ps).pickBand(this, ps);
        if (this.bandTaken(id, ps.playerId)) id = this.gd.bandIds().find((b) => !this.bandTaken(b, ps.playerId)) || id;
        this._applyBand(ps, id, { dedupe: true });
      };
      // an external strategy (sp-ai/1) answers asynchronously; the built-in picker is its fallback
      if (this.botFor(ps).decide?.(this, ps, { kind: 'band',
        valid: () => this.phase === PHASE.BAND_DRAFT && token === this._turnToken,
        complete: () => token !== this._turnToken || !!this.draft?.picks[ps.playerId], fallback })) return;
      fallback();
    });
  }

  /**
   * Whether `bandId` was already picked by another player of this draft. Research 09 §5 / DESIGN §14 corrections:
   * the strategy draft marks a teammate's pick as 队友已选 and it cannot be chosen again (co-op). The automatic
   * assignments — a turn that runs out and a departing seat — obey the same rule: see timeoutBand / defaultBand.
   */
  bandTaken(bandId, playerId) {
    const picks = this.draft?.picks || {};
    for (const [pid, id] of Object.entries(picks)) if (pid !== playerId && id === bandId) return true;
    return false;
  }

  /**
   * The strategy an automatic assignment gives `playerId` (a departing seat; a timed-out turn without a usable
   * highlight, timeoutBand): the official default 「华法琳」 (bandDraft.timeoutBandId) while no teammate holds it, else the
   * first strategy of the mode (sortId order, gd.bandIds) that nobody else picked — never a duplicate (队友已选; the
   * client shows the same choice: public/js/screens/bandDraft.js timeoutBand). Solo drafts have no teammates, so it is
   * always the default.
   * @param {string} playerId
   */
  defaultBand(playerId) {
    const def = this.gd.bandDraft.timeoutBandId;
    if (this.gd.bandAllowed(def) && !this.bandTaken(def, playerId)) return def;
    return this.gd.bandIds().find((b) => !this.bandTaken(b, playerId)) || def;
  }

  /**
   * What a turn that runs out assigns (user playtest #4 item 4): the strategy the player has highlighted in the draft
   * screen (g.bandFocus — the detail pane's band, the one 确认选择 would take) while it is allowed and no teammate holds
   * it, else defaultBand.
   * @param {string} playerId
   */
  timeoutBand(playerId) {
    const f = this.draft && this.draft.focus instanceof Map ? this.draft.focus.get(playerId) : null;
    if (typeof f === 'string' && this.gd.bandAllowed(f) && !this.bandTaken(f, playerId)) return f;
    return this.defaultBand(playerId);
  }

  /**
   * g.bandFocus { bandId? }: the strategy the player highlights in the draft screen (any time before its pick; also
   * while waiting for its turn). A missing / null bandId clears it. Only a timed-out turn reads it (timeoutBand).
   */
  bandFocus(ps, bandId) {
    if (this.phase !== PHASE.BAND_DRAFT || !this.draft) return fail(ERR.WRONG_PHASE);
    const d = this.draft;
    if (d.picks[ps.playerId]) return fail(ERR.ALREADY);
    if (!(d.focus instanceof Map)) d.focus = new Map();
    if (bandId == null) { d.focus.delete(ps.playerId); return OK; }
    if (typeof bandId !== 'string' || !this.gd.bandAllowed(bandId)) return fail(ERR.BAD_TARGET);
    d.focus.set(ps.playerId, bandId);
    return OK;
  }

  pickBand(ps, bandId) {
    if (this.phase !== PHASE.BAND_DRAFT || !this.draft) return fail(ERR.WRONG_PHASE);
    if (this.draft.picks[ps.playerId]) return fail(ERR.ALREADY);
    if (this.draftTurn() !== ps.playerId) return fail(ERR.NOT_YOUR_TURN);
    if (typeof bandId !== 'string' || !this.gd.bandAllowed(bandId)) return fail(ERR.BAD_TARGET);
    if (this.bandTaken(bandId, ps.playerId)) return fail(ERR.BAD_TARGET, '队友已选'); // i18n-ignore: developer detail (players see ERR_TEXT)
    this._applyBand(ps, bandId);
    return OK;
  }

  _applyBand(ps, bandId, { dedupe = false } = {}) {
    const d = this.draft;
    if (!d || !ps || d.picks[ps.playerId]) return;
    let id = this.gd.bandAllowed(bandId) ? bandId : this.defaultBand(ps.playerId);
    if (dedupe && this.bandTaken(id, ps.playerId)) id = this.gd.bandIds().find((b) => !this.bandTaken(b, ps.playerId)) || id;
    d.picks[ps.playerId] = id;
    ps.bandId = id;
    ps.lp = this.gd.startLp(id);
    this.applyBandGrants(ps, id);
    this.markPrivate(ps);
    this.markPublic();
    this.startDraftTurn();
  }

  /**
   * Apply a band's generic grant block (PRTS Touch contract): the special unit is a normal chess record found by its
   * `charId`, so a content plugin can ship it without new engine code. The unit is marked special/unsellable and is
   * returned by the next prep after a knockout (the latter is consumed by the prep recovery hook).
   */
  /**
   * A bounded, server-authoritative custom phase owned by one gameplay plugin. Core actions are closed while it
   * runs; the core phase timer is suspended and re-armed with its remaining time when the custom phase ends. A
   * plugin may end it through ctx.endPhase or let the declared duration do it. The core phase enum is unchanged:
   * m.public.customPhase names the extension, and plugin HUD/views present it.
   */
  enterCustomPhase(pluginId, name, opts = {}) {
    if (this.disposed || this.ended || this.customPhase) return false;
    if (typeof pluginId !== 'string' || !pluginId || typeof name !== 'string' || !/^[a-z][a-z0-9_-]{0,31}$/.test(name)) return false;
    if (this.phase === PHASE.LOBBY || this.phase === PHASE.RESULT) return false;
    let data = {};
    if (opts.data !== undefined) {
      try { data = JSON.parse(JSON.stringify(opts.data)); } catch { return false; }
      if (JSON.stringify(data).length > 8192) return false;
    }
    const milliseconds = Number.isFinite(opts.seconds) && opts.seconds > 0 ? this.scaled(opts.seconds * 1000) : 0;
    if (!milliseconds) return false;
    const resume = this._phaseFn && this._phaseEndsAt
      ? { phase: this.phase, fn: this._phaseFn, endsAt: this._phaseEndsAt, silent: this._phaseSilent }
      : null;
    const cp = { pluginId, name, phase: this.phase, data, resume, startedAt: this.sched.now(), until: milliseconds ? this.sched.now() + milliseconds : 0 };
    this.customPhase = cp;
    this.setDeadline(0);
    this.markPublic();
    this.dispatchGameplay('onCustomPhaseStart', { name, data, phase: this.phase });
    if (this.customPhase === cp && milliseconds) {
      this._customPhaseTimer = this.later(milliseconds, () => this.endCustomPhase(pluginId, name, 'timeout'));
    }
    return true;
  }

  /** End the custom phase `pluginId` owns (optionally only the named one); resumes the suspended core deadline. */
  endCustomPhase(pluginId, name = null, reason = 'end') {
    const cp = this.customPhase;
    if (!cp || (pluginId && cp.pluginId !== pluginId) || (name && cp.name !== name)) return false;
    this.cancel(this._customPhaseTimer);
    this._customPhaseTimer = null;
    this.customPhase = null;
    if (cp.resume && cp.resume.phase === this.phase) {
      const left = Math.max(0, cp.resume.endsAt - this.sched.now());
      if (left > 0) this.setDeadline(left / 1000, cp.resume.fn, { silent: cp.resume.silent });
    }
    this.markPublic();
    this.dispatchGameplay('onCustomPhaseEnd', { name: cp.name, data: cp.data, phase: cp.phase, reason });
    return true;
  }

  /** The stage slot of the reserve medic Touch replaces at battle start. */
  amedicSlot() {
    return this.stage?.mapChars?.find((m) => m?.key === 'char_605_cmedic' && Array.isArray(m.pos) && m.pos[0] >= 9
      && m.pos[0] <= 12 && m.pos[1] >= 0 && m.pos[1] <= 10 && !/multi_only/.test(String(m.alias))) || null;
  }

  applyBandGrants(ps, bandId) {
    const band = this.gd.band(bandId);
    const { grants } = readBandGrants(band?.grants);
    if (!grants?.grantUnit) return;
    // A team grant is "every player", AI teammates included: a bot's field must show the same
    // Kal'tsit instead of falling back to Touch's reserve-medic map character.
    const targets = grants.team ? this.alivePlayers() : (ps ? [ps] : []);
    for (const target of targets) this.grantBandUnit(target, grants.grantUnit, bandId);
  }

  grantBandUnit(ps, unit, bandId) {
    const owns = (p) => [...p.hand, ...p.temp, ...p.board.values()].some((x) => x && x.kind === 'chess' && x.meta?.special === `band:${bandId}`);
    if (owns(ps)) return null;
    const chess = Object.values(this.gd.raw.chess || {}).find((c) => c && c.charId === unit.charId && !c.isGolden);
    if (!chess) return null;
    const piece = ps.newPiece('chess', chess.chessId);
    piece.meta = {
      ...(piece.meta || {}),
      special: `band:${bandId}`, // legacy serialized shape; specialUnit is the descriptor every rule reads
      specialUnit: bandSpecial(bandId, { placement: unit.placement }),
    };
    piece.unsellable = true;
    piece.returnNextPrep = true;
    // A Touch-style band replaces the reserve medic at its stage slot. The special chess is a real board
    // piece there (not a hand piece): the client hides the reserve map character while the tile is occupied.
    const slot = unit.placement === 'amedicSlot' ? this.amedicSlot() : null;
    if (slot) {
      const key = tileKey(slot.pos[0], slot.pos[1]);
      if (!ps.board.has(key)) {
        piece.dir = slot.dir || 'RIGHT';
        ps.board.set(key, piece);
        ps.grantTokensFor(piece);
        ps.recompute();
        return piece;
      }
    }
    ps.stow(piece, { allowTemp: true });
    ps.recompute();
    return piece;
  }

  /**
   * `grants.eliteGate`: at battle start only, a band's special chess switches to its elite record when at least
   * `others` OTHER elite operators are deployed. The check excludes every special band unit, so Kal'tsit/M3 cannot
   * satisfy their own gate. Idempotent; the same special piece stays elite for the rest of the match.
   */
  applyBandEliteGate(ps) {
    if (!ps) return;
    const specials = [...ps.board.values()].filter((p) => p && p.kind === 'chess' && isBandGrant(p));
    if (!specials.length) return;
    const others = [...ps.board.values()].filter((p) => p && p.kind === 'chess' && !isBandGrant(p) && this.gd.isGolden(p.id)).length;
    for (const piece of specials) {
      const bandId = bandIdOf(piece);
      const { grants } = readBandGrants(this.gd.band(bandId)?.grants);
      const gate = grants?.eliteGate;
      if (!gate || others < gate.others) continue;
      const elite = this.gd.goldenIdOf(piece.id);
      if (elite && this.gd.chess(elite)) piece.id = elite;
    }
  }

  /**
   * `grants.restEndBondLayers`: at a rest end (the next round's start), a deployed special band operator grants
   * layers to its own ACTIVE bonds only, capped by each bond's maxCount. Once per round.
   */
  applyBandRestLayers(ps) {
    if (!ps || !ps.alive || ps.downed) return;
    const specials = [...ps.board.values()].filter((p) => p && p.kind === 'chess' && isBandGrant(p));
    for (const piece of specials) {
      const bandId = bandIdOf(piece);
      const { grants } = readBandGrants(this.gd.band(bandId)?.grants);
      const rest = grants?.restEndBondLayers;
      if (!rest) continue;
      for (const [bondId, state] of Object.entries(ps.bonds || {})) {
        if (rest.activeOnly && !state?.active) continue;
        const cap = Number.isInteger(this.gd.bond(bondId)?.maxCount) ? this.gd.bond(bondId).maxCount : null;
        ps.addLayers(bondId, rest.layers, { requireActive: rest.activeOnly, cap });
      }
    }
  }

  /**
   * `grants.restEndRandomChess`: at a round start (a rest period) the band grants `count` random operators
   * between `minTier` and `maxTier` from the shared pool. `rounds` limits the grant to those rounds (round 1
   * included when listed) and `maxTierByRound` lowers the cap for a named round — the Kal'tsit strategy gains on
   * rounds 2/4/6/8/10/12, with rounds 2/4/6 capped at tier 3. It follows the player's OWN strategy (`ps.bandId`):
   * a teammate who only received the band's unit through `team: true` never triggers this grant.
   */
  applyBandRestRandomChess(ps, round = this.round) {
    if (!ps || !ps.alive || !ps.bandId) return [];
    const { grants } = readBandGrants(this.gd.band(ps.bandId)?.grants);
    const cfg = grants?.restEndRandomChess;
    if (!cfg) return [];
    if (cfg.rounds && !cfg.rounds.includes(round)) return [];
    const maxTier = cfg.maxTierByRound?.[round] ?? cfg.maxTier;
    const got = [];
    for (let i = 0; i < cfg.count; i++) {
      const id = this.pool.roll(this.rngMeta, {
        maxTier,
        filter: (chessId) => this.gd.tierOf(chessId) >= cfg.minTier && !String(chessId).startsWith('char_x_'),
      });
      if (!id) break;
      const piece = ps.acquireChess(id, { source: 'band' });
      if (piece) got.push(piece);
    }
    return got;
  }

  skipBand(ps) {
    if (this.phase !== PHASE.BAND_DRAFT || !this.draft) return fail(ERR.WRONG_PHASE);
    const d = this.draft;
    if (this.isSolo) return fail(ERR.WRONG_PHASE, 'no skip in solo');
    if (d.picks[ps.playerId]) return fail(ERR.ALREADY);
    if (this.draftTurn() !== ps.playerId) return fail(ERR.NOT_YOUR_TURN);
    if (!(d.skipsLeft[ps.playerId] > 0)) return fail(ERR.ALREADY, 'no skip left');
    if (d.order.length - d.idx <= 1) return fail(ERR.BAD_TARGET, 'nobody to pass to');
    d.skipsLeft[ps.playerId]--;
    d.order.splice(d.idx, 1);
    // the skipper goes to the end; with 「AI 队友最后选择」 to the end of the humans still to pick — behind them, ahead of
    // the AI seats — and to the very end only when no other human is left to pass to [ASSUMED: the option's intent,
    // humans before AI, kept through a skip; no source, a remake option]
    let at = d.order.length;
    if (this.aiPicksLast) {
      for (let j = d.order.length - 1; j >= d.idx; j--) {
        if (!this.players.get(d.order[j])?.isBot) { at = j + 1; break; }
      }
    }
    d.order.splice(at, 0, ps.playerId);
    // "unless every human skips, stay as before": once all still-unpicked humans have spent their skip, put the AI
    // seats back in front of the skipped humans (the old draft order) instead of cycling the skipped humans ahead.
    if (this.aiPicksLast) {
      const humansLeft = d.order.filter((pid) => !this.players.get(pid)?.isBot);
      if (humansLeft.length && humansLeft.every((pid) => !(d.skipsLeft[pid] > 0))) {
        const bots = d.order.filter((pid) => this.players.get(pid)?.isBot);
        d.order = [...bots, ...humansLeft];
      }
    }
    this.startDraftTurn();
    return OK;
  }

  finishBandDraft(timeout) {
    if (this.phase !== PHASE.BAND_DRAFT) return;
    this.cancel(this._turnTimer);
    this._turnTimer = null;
    for (const ps of this.order) {
      if (!this.draft.picks[ps.playerId]) {
        // one after another in seat order, so each default sees the ones assigned before it (no duplicates)
        const id = this.defaultBand(ps.playerId);
        this.draft.picks[ps.playerId] = id;
        ps.bandId = id;
        ps.lp = this.gd.startLp(id);
      }
      this.markPrivate(ps);
    }
    void timeout;
    // enter 选择自编 only when someone in the match actually brought 自编 slots (any player, not just me)
    const anyCustom = !!this.gd.customStep && this.alivePlayers().some((ps) => this.customSlotsOf(ps).length > 0);
    if (anyCustom) this.enterCustomCheck();
    else this.enterBattleCheck();
  }

  /**
   * 选择自编 (`CUSTOM_CHECK`, official enterSteps): the player takes at most 2 tier-5 and 2 tier-6 自编 slots of the ones
   * their 自选编队 already picked into the match. Entered only when at least one living player has 自编 slots (and the
   * data's `timers.enterSteps` names the step). Players with no 自编 picks (and bots) are ready at once. A timeout
   * applies the current (default) selection.
   */
  enterCustomCheck() {
    if (this.phase !== PHASE.BAND_DRAFT) return;
    this.phase = PHASE.CUSTOM_CHECK;
    for (const ps of this.alivePlayers()) {
      const slots = this.customSlotsOf(ps);
      ps.customPick = this.defaultCustomPicks(slots);
      ps.customReady = false;
      if (ps.botControlled || !slots.length) ps.customReady = true;
      this.markPrivate(ps);
    }
    const step = this.gd.customStep;
    const secs = this.soloUntimed ? 0 : step?.time ?? 30;
    this.setDeadline(secs, () => this.finishCustomCheck());
    this.markPublic();
    this.maybeFinishCustom();
  }

  /** The player's 自编 slots (their picked 自选编队, tier 5 / 6), in slot order. */
  customSlotsOf(ps) {
    const out = [];
    for (const [slotId, pick] of Object.entries(ps.diy || {})) {
      if (!pick) continue;
      const tier = this.gd.tierOf(slotId);
      if (tier !== 5 && tier !== 6) continue;
      const rec = ps._diyRecords?.get(slotId) || null;
      out.push({ slotId, tier, charId: pick.charId, name: rec?.name || pick.charId });
    }
    return out.sort((a, b) => a.tier - b.tier || (a.slotId < b.slotId ? -1 : a.slotId > b.slotId ? 1 : 0));
  }

  /** The default selection: the first CUSTOM_MAX_PER_TIER slots of each tier. */
  defaultCustomPicks(slots) {
    const per = { 5: 0, 6: 0 };
    const out = [];
    for (const s of slots) {
      if (per[s.tier] >= CUSTOM_MAX_PER_TIER) continue;
      per[s.tier]++;
      out.push(s.slotId);
    }
    return out;
  }

  /** g.custom { slots }: the player's selection (slot ids of their own 自编), at most 2 per tier. */
  setCustomPicks(ps, slots) {
    if (this.phase !== PHASE.CUSTOM_CHECK) return fail(ERR.WRONG_PHASE);
    if (ps.customReady) return fail(ERR.ALREADY, 'already confirmed');
    if (!Array.isArray(slots) || slots.length > CUSTOM_MAX_PER_TIER * 2) return fail(ERR.BAD_TARGET);
    const known = new Map(this.customSlotsOf(ps).map((s) => [s.slotId, s]));
    const per = { 5: 0, 6: 0 };
    const seen = new Set();
    for (const id of slots) {
      const s = known.get(id);
      if (!s || seen.has(id) || ++per[s.tier] > CUSTOM_MAX_PER_TIER) return fail(ERR.BAD_TARGET, 'not an available custom slot');
      seen.add(id);
    }
    ps.customPick = slots.slice();
    ps.dirty();
    this.markPublic();
    return OK;
  }

  /** g.customReady { ready }: confirm the selection (all living players ready ends the step at once). */
  setCustomReady(ps, ready) {
    if (this.phase !== PHASE.CUSTOM_CHECK) return fail(ERR.WRONG_PHASE);
    ps.customReady = !!ready;
    ps.dirty();
    this.markPublic();
    if (ps.customReady) this.maybeFinishCustom();
    return OK;
  }

  maybeFinishCustom() {
    if (this.phase !== PHASE.CUSTOM_CHECK) return;
    const alive = this.alivePlayers();
    if (!alive.length || alive.every((p) => p.customReady || p.botControlled || p.left)) this.finishCustomCheck();
  }

  /** Apply the selections (`ps.setDiy` + the stock against the match's bans) and start BATTLE_CHECK. */
  finishCustomCheck() {
    if (this.phase !== PHASE.CUSTOM_CHECK) return;
    this.setDeadline(0);
    const off = new Set([...this.disabledBonds, ...this.staticInactiveBonds]);
    for (const ps of this.alivePlayers()) {
      const chosen = new Set(ps.customPick || []);
      const picks = {};
      for (const [slotId, pick] of Object.entries(ps.diy || {})) if (pick && chosen.has(slotId)) picks[slotId] = pick;
      const before = Object.keys(ps.diy || {}).length;
      if (Object.keys(picks).length !== before) {
        ps.setDiy(picks, { kitted: this.diyKitted });
        ps.initDiyStock(off);
      }
      ps.customReady = true;
      ps.dirty();
      this.markPrivate(ps);
    }
    this.markPublic();
    this.enterBattleCheck();
  }

  enterBattleCheck() {
    this.phase = PHASE.BATTLE_CHECK;
    this.setDeadline(this.gd.timer('battleCheck'), () => this.startRound(1), { silent: this.soloUntimed });
    this.markPublic();
  }

  startRound(r, afterStart = null) {
    // Every round, including boss rounds. [ASSUMED] Expire nonblocking windows at the next round.
    for (const w of this.offerWin) this._closeOffer(w);
    this.offersDispose(); // A test-console round jump must discard the older continuation too.
    const step = () => { this._startRoundAfterOffers(r); afterStart?.(); };
    if (this.openOfferWindow('battleCheck', r) !== 'open') { step(); return; }
    this._offerResume = step;
  }

  _startRoundAfterOffers(r) {
    this.phase = PHASE.ROUND_START;
    this.round = r;
    this.keelRun('match.onRoundStart', { round: r });
    {
      const ps = this.alivePlayers()[0];
      const legal = keelLegalActions();
      const decision = this.keelRun('policy.decide', { round: r, observation: { round: r, gold: ps?.funds ?? 0, lives: ps?.lp ?? 0 }, legal });
      this.keelPolicyDecisions = decision?.results ?? [];
      const action = this.keelPolicyDecisions.map((x) => x.value).find((v) => v && typeof v === 'object' && !Array.isArray(v));
      this.keelPolicyDecision = action ?? null;
      if (action) {
        if (!legal.some((x) => x.type === action.type)) {
          this.reportError('keel policy.decide', new Error(`action ${String(action.type || '(none)')} is not legal`));
        } else {
          const applied = this.keelApplyCommand({ ...action, playerId: action.playerId ?? ps?.playerId }, 'policy');
          if (!applied?.ok) this.reportError('keel policy.decide', new Error(applied?.error || 'action refused'));
        }
      }
    }
    this.fields = [];
    this.watchers.clear();
    this.unitePlan = null;
    this.uniteResultView = null;
    this.sp = null;
    this.wave = null;
    this.bossWaves = null;
    const alive = this.alivePlayers();
    // the round's enemies (shared composition, generated now so the prep preview is exact). Planned BEFORE the players'
    // round start: its recompute() checks the board on the field the player deploys on this round (deployFieldOf reads
    // the boss pairing), so R14 → R15 never re-checks a boss-field board against the normal field (user playtest #5
    // item 7). rngWaves is used only here, so the order leaves every random stream unchanged.
    const isBoss = r === this.gd.bossRound || r === this.gd.hiddenRound;
    if (isBoss) {
      this._planBossWaves();
    } else {
      this.wave = buildNormalWave(this.gd, this.rngWaves, this.factions, r);
    }
    this._syncAct3BoardRegions(isBoss ? 'boss' : 'normal');
    for (const ps of alive) ps.startRound(r);
    for (const ps of alive) this.dispatch(ps, 'onRoundStart', { round: r });
    // an eliminated player's pending 信标 gift still goes to its teammate (effects flagged afterElimination; GitHub #86)
    for (const ps of this.order) {
      if (ps.alive) continue;
      try { this.dispatcher.dispatchEliminated(ps, 'onRoundStart', { round: r }); } catch (e) { this.reportError('dispatch onRoundStart (eliminated)', e); }
    }
    for (const ps of alive) ps.recompute();
    this.setDeadline(DELAYS.ROUND_START / 1000, () => this.afterRoundStart(), { silent: this.soloUntimed });
    this.markPublic();
    // eliminated humans and spectator seats scout the board of the player they follow through the round's prep, not
    // their own empty board (community report of 2026-10-06, item 56; MatchWatch._followScout)
    for (const ps of this._viewers()) this._followScout(ps);
  }

  /** The round's pairs and their templates, generated before the prep preview / board validation. */
  _planBossWaves() {
    const r = this.round;
    const hidden = r === this.gd.hiddenRound && r !== this.gd.bossRound;
    const bossId = hidden ? this.hiddenBossId : this.bossId;
    // Pairing uses an independent seeded draw, consuming no shop, wave, draft or battle randomness. The Hidden Core
    // draws its pairs and sides anew (GitHub #845: the official R15 of BV1VCXyBjEN1 p1 pairs 1-2 / 3-4 after an R14 of
    // 1-4 / 2-3; GitHub #845, superseding §30.12's kept partners) from a stream of its own, so the Final Assault's
    // draw is unchanged; a player who changes half keeps the board (bossFieldPlacement mirrors it, the halves' deploy
    // maps are identical).
    const groups = pairPlayers(this.alivePlayers(), createRng(deriveSeed(this.seed, bossPairSalt(this.gd, r))), hidden ? null : this.bossPairs);
    this.bossPairs = groups.map(g => g.map(p => p.playerId));
    this.bossWaves = groups.map((g) => ({
      players: g.map((p) => p.playerId),
      wave: buildBossWave(this.gd, this.rngWaves, this.factions, r, { bossId, solo: this.isSolo || g.length === 1 }),
    }));
    this._syncAct3BoardRegions(hidden ? 'hidden' : 'boss');
  }

  afterRoundStart() {
    if (this.gd.spRounds().includes(this.round)) this.enterSpDraft();
    else this.beforePrepOffers();
  }

  beforePrepOffers() {
    // The official round start and its draw/draft finish first; only entering prep waits.
    this.sp = null;
    const step = () => this.enterPrep();
    if (this.openOfferWindow('prep', this.round) !== 'open') { step(); return; }
    this._offerResume = step;
  }
}

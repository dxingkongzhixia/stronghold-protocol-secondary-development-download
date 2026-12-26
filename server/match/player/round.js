// server/match/player/round.js — PlayerState methods: the round lifecycle the match calls — startRound (income, pending
// coins, the shop, summon stacks topped up), endPrep, eliminate (every copy back to the pool), recompute (legality,
// out-of-range summons, temp pieces into free hand slots, bonds; onActiveBonds when the set of active bonds changed),
// the bond views — and battleInput (the player's PlayerBattleInput: board units with their loadout, their 补位 mark or
// their 自选 pick, carried 联防 state, the reached layers).
// Installed on PlayerState.prototype by server/match/PlayerState.js (a method container: never instantiated; `this` is
// the player state).

import { boardOrder, pieceDir } from '../board.js';
import { computeBonds, bondSnapshot, activatedLayers, bondsWithGains } from '../bondsMeta.js';
import { REVIVE } from '../../../shared/constants.js';

export class PlayerRound {
  startRound(r) {
    this.round = { refreshes: 0, buys: 0, sells: 0, spent: 0, gainedChess: 0, arts: 0 };
    // marks an active band skill gave an operator for the round's battle are spent: the next round needs a new use
    this.bandMarks = Object.create(null);
    this.bandGlobal = [];
    // a rest end is the next round's start: a band's special operator grants its active-bond layers here; a band
    // with restEndRandomChess grants its random operators at the round starts its `rounds` names (Kal'tsit:
    // 2/4/6/8/10/12).
    this.m?.applyBandRestRandomChess?.(this, r);
    if (r > 1) this.m?.applyBandRestLayers?.(this);
    this.pendingLayerGains = null; // settled (or lapsed) at the last SETTLE
    if (r > 1) this.shop.upgradePrice = Math.max(0, this.shop.upgradePrice - 1);
    // onIncome handlers may rewrite ev.income / ev.pending (e.g. 老鲤 withholds R1–R2 income until R3)
    const ev = { round: r, income: this.gd.income(r), pending: this.pendingFunds };
    this.pendingFunds = 0;
    this.m.dispatch(this, 'onIncome', ev);
    const nonNeg = (v) => (Number.isFinite(v) && v > 0 ? Math.trunc(v) : 0);
    this.addFunds(nonNeg(ev.income) + nonNeg(ev.pending), { reason: 'income' });
    // temp is NOT wiped here: the last prep's deadline resolved what the player could act on (endPrep); what overflowed
    // after it (battle-result grants, SETTLE merges, returned equipment) is shown and usable in this prep (tempDue).
    // Likewise the queued reward offers: the last prep's deadline lapsed the ones the player could act on (endPrep);
    // what is still queued arrived after that (after Ready, at the prep end, in COMBAT / SETTLE) and is shown in this
    // prep, lapsing at its end (offerDue, upstream §37.339)
    this.ready = false;
    // summon stacks removed from temp at the last prep deadline come back (PRTS 卫戍协议/帮助 §手牌区); full hand ⇒ temp
    for (const p of [...this.board.values()]) if (p.kind === 'chess') this.grantTokensFor(p);
    this.rollShop({ keepFrozen: true });
    this.shop.frozen = false;
    for (const s of this.shop.slots) if (s) s.frozen = false;
    this.recompute();
  }

  /**
   * Prep deadline (Match.endPrep, after the <休整期结束时> onPrepEnd effects): the temp pieces due at this prep are
   * resolved; what overflowed after Ready or during onPrepEnd stays for the next prep, which `prepsEnded` now names.
   */
  endPrep() {
    this.resolveTemp();
    this.lapseOffers();
    this.prepsEnded++;
    for (const uid of [...this._tempDue.keys()]) if (!this.temp.some((p) => p && p.uid === uid)) this._tempDue.delete(uid);
    this.clearUnfrozenShop();
    if (!this.gd.leftoverKeptBands.includes(this.bandId)) this.funds = 0;
    this.ready = true;
    this.dirty();
  }

  /**
   * Prep deadline: every queued reward offer due at this prep (offerDue ≤ prepsEnded) lapses unpicked — nothing is
   * picked for the player, and a multi-pick offer goes as a whole, its open picks too. The official client tip
   * 「晋级的特殊奖励无法被刷新、冻结，也不会保留至下一回合」(autoChessData.gameTipsList, every season) names the promotion
   * reward; the strategies' special refreshes and the item / 调度中心 offers follow it [ASSUMED] (upstream §37.339 — it
   * reverses the keep-until-picked rule of §32.14.32). Offers queued after the player could no longer act in this prep
   * (after Ready, during onPrepEnd) wait for the next prep. The Final Assault and Hidden Core preps end the same way
   * [ASSUMED, as before].
   */
  lapseOffers() {
    const kept = this.offers.filter((o) => this.offerDue(o) > this.prepsEnded);
    if (kept.length === this.offers.length) return;
    this.offers = kept;
    this.dirty();
  }

  // `effects` are kept: a 信标 gift still pending is delivered to the teammate at the next round start (builtin_gift is
  // flagged afterElimination — GitHub #86); nothing else of an eliminated player is dispatched.
  /**
   * The final lineup as m.result reports it, frozen before eliminate() returns the pieces to the pool and clears the
   * board: a wiped team's result page still draws each player's last board (without this the settlement cards were all
   * NO INFO and the team page fell back to the name initials).
   */
  snapshotLineup() {
    const gd = this.m?.gd || this.gd;
    if (!gd) return [];
    return boardOrder(this.board).filter((x) => x.piece.kind === 'chess').map(({ r, c, piece }) => {
      const e = { id: piece.id, golden: gd.isGolden(piece.id), tier: gd.tierOf(piece.id), row: r, col: c, items: (piece.items || []).map((i) => i.id) };
      const pick = typeof this.diyPickOf === 'function' ? this.diyPickOf(piece.id) : null;
      if (pick) e.diy = { charId: pick.charId, skillIndex: pick.skillIndex, uniEquipId: pick.uniEquipId };
      const si = typeof this.fieldsStandIn === 'function' && this.fieldsStandIn(piece.id) ? gd.standIn(piece.id) : null;
      if (si && si.standInFor) e.standInFor = si.standInFor;
      return e;
    });
  }

  eliminate(round) {
    if (!Array.isArray(this.finalLineup)) this.finalLineup = this.snapshotLineup();
    this.downed = false;
    this.revivePool = 0;
    this.reviveNeed = 0;
    this.reviveGivers = [];
    this.alive = false;
    this.ready = false;
    this.eliminatedRound = round;
    const all = [];
    for (const p of this.board.values()) all.push(p);
    for (const p of this.hand) if (p) all.push(p);
    for (const p of this.temp) if (p) all.push(p);
    for (const p of all) this.returnCopies(p);
    this.board.clear();
    this.hand.fill(null);
    this.temp.fill(null);
    this._tempDue.clear();
    this.offers = [];
    this.bounties = [];
    this.personalChoice = null;
    this.shop.slots = [];
    this.funds = 0;
    this.pendingFunds = 0;
    this.recompute();
  }

  /**
   * 分血救援: LP hit 0 while another human can still fight — freeze everything (no clearing: `eliminate` does that) and
   * wait for a teammate's single point. `reviveGivers` remembers who already paid for THIS downing (each teammate may
   * give one point per downed teammate); `reviveNeed` stays 1, the match-wide cap is `revivesUsed < REVIVE.MAX`.
   * @param {number} round
   */
  down(round) {
    this.alive = false;
    this.downed = true;
    this.downedRound = round;
    this.ready = false;
    this.revivePool = 0;
    this.reviveNeed = REVIVE.NEED;
    this.reviveGivers = [];
    this.dirty();
  }

  /**
   * A teammate paid the single point: back on his own board with LP 1. The board / hand / funds were never cleared while
   * downed, so he resumes exactly where he fell.
   */
  revive() {
    if (!this.downed) return false;
    this.alive = true;
    this.downed = false;
    this.lp = this.revivePool;
    this.revivePool = 0;
    this.reviveNeed = 0;
    this.reviveGivers = [];
    this.revivesUsed++;
    this.downedRound = null;
    this.dirty();
    return true;
  }

  recompute() {
    this.deployMap(); // a change of the deploy field (a boss round's prep) marks the legality stale
    if (this._legalityStale) this._evictIllegal();
    this._liftOutOfRange();
    // a free regular hand slot pulls a temp piece in (PRTS 卫戍协议/帮助 §手牌区 "常规手牌区出现空位时自动移入")
    this._fillHandFromTemp();
    // the states the last recompute stored: the change since then is reported once (_reportActiveBonds)
    const before = this.bonds;
    this.bonds = computeBonds(this.gd, this);
    this.dirty();
    this._reportActiveBonds(before, this.bonds);
  }

  /**
   * onActiveBonds (docs/META.md §2.2): the set of active bonds differs between `before` and `after` — every path that
   * changes what the bonds count ends in recompute (a board edit in prep: place, move, swap, withdraw; buys, sells,
   * merges, transformations, temp moves, equipment, effects, an eviction). Bonds that light up pay their owed layer
   * milestones at once (维多利亚's hammers, 远见 / 奇迹's funds — the maintainer's report of 2026-10-15). Each recompute
   * reports the difference to the previous computed state, so a handler's own recompute (a hammer's onGain) reports
   * only what changed after it, and nothing twice. Never for an eliminated player (eliminate clears the board) nor a
   * detached copy (preview.js previewPlayer).
   */
  _reportActiveBonds(before, after) {
    if (!this.alive || typeof this.m.dispatch !== 'function') return;
    if (this.m.players && this.m.players.get(this.playerId) !== this) return;
    const activated = [];
    const deactivated = [];
    for (const id of this.gd.bondIds) {
      const was = !!(before && before[id] && before[id].active);
      const is = !!(after && after[id] && after[id].active);
      if (is && !was) activated.push(id);
      else if (was && !is) deactivated.push(id);
    }
    if (activated.length || deactivated.length) this.m.dispatch(this, 'onActiveBonds', { activated, deactivated });
  }

  activatedLayers() { return activatedLayers(this.bonds); }

  /**
   * The bond states the views show (m.private bonds, m.public players[].bonds): the computed states plus the pending
   * in-battle gains of this round's finished normal battle (bondsMeta.bondsWithGains). The 联防 field fights with them too
   * (battleInput `reached`); no other rule reads them.
   */
  bondsView() { return bondsWithGains(this.bonds, this.pendingLayerGains); }

  /**
   * The bond snapshot a battle starts from: `this.bonds` (computeBonds — EVERY bond, the 本局禁用 ones included, so a
   * banned bond whose members reach its threshold carries `active: true` and its effect applies — the owner's rule:
   * the ban only stops it being OFFERED, never makes an active bond inert). A 本局禁用 bond that has not reached its
   * threshold rides along inactive (`active: false, tier: 0`) so its layers still exist and count: 持续叠加 特质 stack
   * them and 「每叠加N层」readers (sim/content/garrisons/battle.js `stepsOf`) see them (§27).
   * @param {boolean} reached 联防: use the layers this battle reached (view + pending gains)
   */
  battleBonds(reached = false) {
    return bondSnapshot(reached ? this.bondsView() : this.bonds);
  }

  /**
   * `reached`: the bonds carry the layers this round's own combat reached (bondsView: the pending in-battle gains, capped
   * like settle()) — the 联防 field (unite.js; PRTS 卫戍协议/帮助 §联防阶段 "将以其阵地当前的状态", [ASSUMED] the current
   * state includes those layers, as the strip shows them). The gains stay pending: settle() adds them once.
   */
  /**
   * The battle-input loadout fields of an owned chess (DESIGN §16 / docs/SIM.md §12): a 自选 pick, a 补位 stand-in, or
   * the equipped skill / module; 0.2.2 练度 (潜能 / cultivation, never a stand-in's) and the skin.
   */
  _loadoutFieldsFor(piece, chessId = piece.id) {
    const out = {};
    const pick = this.diyPickOf(piece.id);
    const rec = this.gd.chess(chessId);
    if (pick) {
      // 0.2.0 自选编队: a slotted DIY slot fights as its pick (the pick's body, skill and module — no loadout fields)
      out.diy = { charId: pick.charId, skillIndex: pick.skillIndex, uniEquipId: pick.uniEquipId };
    } else if (this.fieldsStandIn(piece.id)) {
      // 0.2.0 补位: a chess this player does not own fights as its stand-in (the backup skill / module)
      out.standIn = true;
    } else {
      const lo = this.loadoutFor(rec);
      out.skillIndex = lo.skillIndex;
      out.moduleId = lo.moduleId;
    }
    // 0.2.2: the potential / 练度 of an operator the player owns (the chess as itself, an owned 自选 pick — the player's
    // 干员调配 settings, 潜能 6 / 精英2 Lv.60 by default and for bots; never a stand-in's nor a prototype pick's)
    const cv = out.standIn ? null : this.cultivationFor(rec);
    if (cv) { out.potential = cv.potential; out.cultivate = cv.cultivate; }
    const skinId = this.skinFor(rec, pick ? pick.charId : null);
    if (skinId) out.skin = skinId;
    return out;
  }

  /**
   * The chess id a piece is fielded as in this battle: a `battle_upgrade` mark (全场聚焦) fields the elite form
   * ("下次战斗开始时变为精锐干员，持续至战斗结束") without changing the owned piece.
   */
  _battleChessId(piece) {
    const marks = this.bandMarks[piece.uid];
    if (marks && marks.some((m) => m && m.tag === 'battle_upgrade') && !this.gd.isGolden(piece.id)) {
      return this.gd.goldenIdOf(piece.id) || piece.id;
    }
    return piece.id;
  }

  /**
   * The next battle's unit input of an owned chess (battleInput's shape without row / col / dir) — also the bench
   * operator a `knockdown_summon` mark summons (消解空间).
   */
  _unitInputFor(piece) {
    const chessId = this._battleChessId(piece);
    return { uid: piece.uid, kind: 'chess', chessId, items: (piece.items || []).map((i) => i.id), ...this._loadoutFieldsFor(piece, chessId) };
  }

  /** The rightmost operator of the hand (整备区; the hand fills right-to-left, so index 0). */
  _benchRightmost() {
    for (let i = 0; i < this.hand.length; i++) {
      const p = this.hand[i];
      if (p && p.kind === 'chess') return p;
    }
    return null;
  }

  /** The marks for a unit's next battle, with the bench summon of `knockdown_summon` resolved now. */
  _battleMarks(piece) {
    const marks = this.bandMarks[piece.uid];
    if (!marks || !marks.length) return null;
    return marks.map((m) => {
      if (!m || m.tag !== 'knockdown_summon') return m;
      const bench = this._benchRightmost();
      return bench ? { ...m, summon: this._unitInputFor(bench) } : m;
    });
  }

  /** The held band's bond-replacement effect record (`auto_chess_effect_replace`), or null in the default data. */
  _bandReplacementEffect() {
    const band = this.bandId ? this.gd.band(this.bandId) : null;
    const rep = band && Array.isArray(band.buffs) ? band.buffs.find((b) => b && b.key === 'auto_chess_effect_replace') : null;
    const id = rep && rep.bbStr ? Object.values(rep.bbStr).find((v) => typeof v === 'string' && v) : null;
    return id ? this.gd.effect(id) : null;
  }

  /**
   * 规程 阿戈尔's second direction (bondeffect_egir_2): with `power_bond_char_cnt` distinct members of the replacement's
   * bond on the board, the first `switch_cnt_max` of them knocked down summon the hand's rightmost member of that bond.
   * The sim gets the bench operator's battle input; the mark is player-level (`battleInput().bandMarks`).
   */
  _bandBenchMark() {
    const rep = this._bandReplacementEffect();
    const p = rep && rep.params;
    const count = p && Number.isInteger(p.switch_cnt_max) ? p.switch_cnt_max : 0;
    const bondId = p && typeof p.bond_id === 'string' ? p.bond_id : null;
    if (!(count > 0) || !bondId) return null;
    const isMember = (piece) => !!piece && piece.kind === 'chess'
      && ((this.gd.chess(this.gd.baseIdOf(piece.id)) || {}).bonds || []).includes(bondId);
    const distinct = new Set([...this.board.values()].filter(isMember).map((piece) => this.gd.baseIdOf(piece.id)));
    if (distinct.size < Math.max(1, Number(p.power_bond_char_cnt) || 6)) return null;
    const bench = this.hand.find(isMember); // rightmost first: the hand fills right-to-left
    if (!bench) return null;
    return { tag: 'egir_bench', bondId, count, summon: this._unitInputFor(bench) };
  }

  battleInput({ side = 'L', colOffset = 0, carry = null, reached = false } = {}) {
    // a band elite gate is checked once at battle start (a preview uses the same input and reports the same stats)
    this.m?.applyBandEliteGate?.(this);
    // a terrain change not yet followed by a recompute (a content hook at the prep end) never fields an illegal board
    this.deployMap();
    if (this._legalityStale) this.recompute();
    const units = [];
    for (const { r, c, piece } of boardOrder(this.board)) {
      if (piece.kind === 'chess') {
        const u = { uid: piece.uid, kind: 'chess', row: r, col: c, dir: pieceDir(piece), items: (piece.items || []).map((i) => i.id), ...this._unitInputFor(piece) };
        // marks of an active band skill for this battle (PlayerState.bandMarks; the sim applies them at its start)
        const marks = this._battleMarks(piece);
        if (marks) u.marks = marks;
        if (carry && carry.has(piece.uid)) u.carryState = carry.get(piece.uid);
        units.push(u);
      } else if (piece.kind === 'token') {
        const u = { uid: piece.uid, kind: 'token', tokenId: piece.id, row: r, col: c, dir: pieceDir(piece), ownerUid: piece.ownerUid };
        if (carry && carry.has(piece.uid)) u.carryState = carry.get(piece.uid); // 联防: { sp } (unite.js)
        units.push(u);
      }
    }
    // player-level band marks for this battle: the skill's marks, and 规程's bench-summon second direction
    const bandMarks = this.bandGlobal.map((m) => ({ ...m }));
    const bench = this._bandBenchMark();
    if (bench) bandMarks.push(bench);
    return {
      playerId: this.playerId,
      seat: this.seat,
      side,
      colOffset,
      units,
      bonds: this.battleBonds(reached),
      bandId: this.bandId,
      playerEffects: this.effects.filter((e) => e.battle !== false).map((e) => ({
        id: e.id, key: e.key ?? null, source: e.iconKind ?? null, params: e.params ?? null, counter: e.counter ?? null, data: e.data ?? null,
      })),
      // player-level band-skill marks for this battle (PlayerState.bandGlobal, plus 规程's bench summon)
      ...(bandMarks.length ? { bandMarks } : {}),
      deviceOverrides: { ...this.deviceOverrides },
    };
  }
}

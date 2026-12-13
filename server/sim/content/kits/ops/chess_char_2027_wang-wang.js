// server/sim/content/kits/ops/chess_char_2027_wang-wang.js — 望 (char_2027_wang) kit, tier 6 (custom:
// tools/build-data.mjs CUSTOM_CHESS). Relocated from the pre-0.2.0 kits/tier6.js; kit contract and rules: ../README.md.

import { COLS } from '../../../constants.js';
import { rotateOffset, localOrder } from '../../../dir.js';
import { bodyOnTile } from '../../../body.js';
import { TOKEN_IDS, wangStone as wangStoneKit } from '../../tokens.js';
import { tokenStat } from '../shared/summoner.js';

// helpers (kit-local: not exported by ../shared/tierN.js)

const num = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);

const tbb = (def, i) => (def && def.talents && def.talents[i] && def.talents[i].bb) || {};

const STATE = new WeakMap();
/** Per-battle shared state for kits (trackers registered once per battle). */
function bstate(battle) {
  let s = STATE.get(battle);
  if (!s) { s = {}; STATE.set(battle, s); }
  return s;
}

const skillGridOf = (def) => (def?.skill?.rangeGrid?.length ? def.skill.rangeGrid : null);

const live = (u) => !!u && u.alive && u.deployed && !u.removed && !u.hidden;

// 望 chess_char_2027_wang (特种·陷阱师) — S1 取势 / S2 连星 / S3 天下劫; 铸子; 料敌机先
//
// His 棋子 (token_10064_wang_stone1, content/tokens.js `wangStone`) are deployable 装置 traps: a piece only TRIGGERS
// while it touches another piece of the same owner (相连 = 相互激活), and an enemy stepping on an active piece's tile
// fires the effect of 望's SELECTED skill. This kit is the owner side of the mechanic (docs/MATCHMAKING.md §30):
//   * every skill's active effect is just "获得 N 枚棋子": the pieces join the owner's summon stock and, because the
//     battle is deterministic and auto-simulated here (a hand card cannot be placed mid-battle), deploy at once inside
//     the attack range — S3 first on the tiles enemies stand on (where a piece may be placed at all);
//   * "手动部署棋子时，望在相邻位置额外部署一枚棋子（跟子）": every piece brought in (the board pieces the hand placed, and
//     the skill's pieces, which in-game the player also places by hand) gets one follow-piece on an adjacent tile by the
//     official priority (有敌人 > 无敌人 · 不可部署地面 > 可部署地面 > 可部署高台 · 上 > 右 > 下 > 左), up to 铸子's 最多9枚.
//     The follow-piece carries the SAME trigger kit as the piece it follows (按所选技能传触发).
function wang(bb, chess, def) {
  const t0 = tbb(def, 0);
  const tok = TOKEN_IDS.wangStone;
  const spawnCap = Math.max(0, Math.floor(num(t0['attack@max_spawn_cnt'], 9)));          // 跟子 最多9枚
  /** "最多拥有7枚" — the TOKEN's own deck stack cap (data, not the operator's 0). */
  const stockCapOf = (battle, unit) => Math.max(1, Math.floor(num(tokenStat(battle, unit, tok, 'deckStack'), 7)));
  /** The real pieces this owner holds ON THE FIELD (followers do not take a deployment slot). 铸子 "可以使用7枚棋子":
   *  placing beyond the token's own `deployLimit` makes tokens.js WITHDRAW the oldest piece — a placement that costs a
   *  bullet and changes nothing. */
  const heldPieces = (battle, unit) => battle.allyUnits.filter((t) => t.alive && t.kind === 'token' && t.defId === tok
    && t.ownerUnit === unit && !t.mem.wangFollow);
  const fieldCapOf = (battle, unit) => Math.max(1, Math.floor(num(tokenStat(battle, unit, tok, 'deployLimit'), 6)));
  /** Per-battle follow-piece guard (a follow-piece never spawns another). */
  const wstate = (battle) => {
    const s = bstate(battle);
    return s.wang || (s.wang = { busy: false });
  };
  /**
   * The trigger kit of a piece, per 望's SELECTED skill (the token def's own `bySkill` variant bb). A 跟子 does NOT
   * take a deployment slot (`fromTokens:false`), so the deploy-limit handler only ever withdraws real pieces. Every real
   * piece that is used up goes back into 望's stock and comes back on its home tile after `respawnTime`.
   */
  const scheduleReturn = (battle, unit, token) => {
    const at = battle.time + Math.max(0, num(token.base.respawnTime, 2));
    battle.every(0.25, (b, sched) => {
      if (token.alive || token.removed || b.finished) { sched.cancel(); return; }
      if (b.time + 1e-9 < at || !live(unit)) return;
      const stock = unit.mem.summonStock || (unit.mem.summonStock = {});
      if (Math.floor(num(stock[tok], 0)) < 1) return;
      const r = token.homeR, c = token.homeC;
      const inS3 = s3Active(unit) && !!unit.rangeKeySet?.has(r * COLS + c);
      if (!inS3 && b.enemies.some((e) => e.alive && !e.hidden && !e.isFlying && bodyOnTile(e, r, c))) return;
      if (!b.redeploy(token, { free: false })) return;
      stock[tok] = Math.max(0, Math.floor(num(stock[tok], 0)) - 1);
      sched.cancel();
    }, { owner: unit });
  };
  const triggerKit = (battle, unit, { follow = false } = {}) => {
    let bbTok = null;
    try { bbTok = battle.tokenDef?.(tok, unit)?.skill?.bb ?? null; } catch { /* the token may not exist yet */ }
    const base = wangStoneKit(bbTok ?? {});
    return { ...base, fromTokens: !follow };
  };
  const enemyOn = (battle, r, c) => battle.enemies.some((e) => e.alive && !e.hidden && bodyOnTile(e, r, c));
  // 铸子 「棋子相连时相互激活」 (docs/MATCHMAKING.md §30.1): 相连 = 上下/左右贴邻. The player places pieces by hand, so they
  // always form a connected chain; our auto-placement must MIMIC that. A piece dropped on a tile that touches no other piece
  // is never activated and never triggers (the owner's 「总有一个棋子不爆炸」). So every automatic placement after the first
  // of a group must stand on a tile orthogonally adjacent to a piece already on the field; the first of a group is linked by
  // its own 铸子 跟子 (spawnFollow below), which is why an empty field may still take a seed. See also §35.
  const DIR4 = [[-1, 0], [0, 1], [1, 0], [0, -1]];
  const pieceAt = (battle, unit, r, c) => battle.allyUnits.some((t) => t && t.alive && t.kind === 'token' && t.defId === tok && t.ownerUnit === unit && t.tileR === r && t.tileC === c);
  /** Whether (r,c) keeps the chain 相连 — it touches (orthogonally) one of our living pieces. */
  const touchesChain = (battle, unit, r, c) => DIR4.some(([dr, dc]) => pieceAt(battle, unit, r + dr, c + dc));
  /** A 跟子 is placed next to a piece: latch the axis itself so the token's deploy hook cannot miss it. */
  const latchFollow = (battle, unit, f) => {
    let v = false, h = false;
    for (const [dr, dc] of DIR4) {
      if (!pieceAt(battle, unit, f.tileR + dr, f.tileC + dc)) continue;
      if (dr) v = true; else h = true;
    }
    if (v || h) f.mem.wangAxes = { v, h };
  };
  /** S3 天下劫 runs (stopped attacking, 20 bullets): its extra placements spend the bullets. */
  const s3Active = (unit) => {
    const s = unit.skill;
    return !!s && s.active && s.kind === 'ammo' && s.id === 'skchr_wang_3';
  };
  const spendAmmo = (battle, unit) => {
    const s = unit.skill;
    if (!s || !s.active || s.kind !== 'ammo') return;
    s.ammoLeft -= 1;
    unit.mem.wangAmmo = s.ammoLeft;
    battle.emit('ammoUsed', { unit, left: s.ammoLeft, skill: s });
    if (s.ammoLeft <= 0) s.end('ammo');   // 弹药耗尽后技能结束
  };
  /** 铸子 · 跟子: the pieces a single placement brings in on its adjacent tiles — the tapped order (上 > 右 > 下 > 左
   *  in the piece's own facing frame) over the official priority 有敌人 > 无敌人 · 不可部署地面 > 可部署地面 > 可部署高台. */
  const FOLLOW_DIRS = [[-1, 0], [0, 1], [1, 0], [0, -1]];
  /** 天下劫 S3 (skill text): 「第一天赋额外至多部署 **3** 枚棋子并消耗等量弹药」 — while S3 runs one placement brings up to
   *  THREE 跟子 (not one), each spending a bullet; the plain state keeps 铸子's 「在相邻位置额外部署一枚」. */
  const S3_FOLLOWS = 3;
  const spawnFollow = (battle, unit, piece, { count = null, spend = true } = {}) => {
    const st = wstate(battle);
    if (st.busy) return 0;
    const s3 = s3Active(unit);
    const want = count == null ? (s3 ? S3_FOLLOWS : 1) : Math.max(0, Math.floor(count));
    const cands = [];
    for (let i = 0; i < FOLLOW_DIRS.length; i++) {
      const [adr, adc] = rotateOffset(FOLLOW_DIRS[i][0], FOLLOW_DIRS[i][1], piece.dir ?? unit.dir);
      const r = piece.tileR + adr, c = piece.tileC + adc;
      if (!battle.grid.inRect(r, c) || battle.isReservedTile(r, c)) continue;
      const ally = battle.unitAt?.(r, c);
      if (ally && ally.alive) continue;                 // never overwrite an ally
      const ground = battle.grid.canStand(r, c, { ranged: false });
      const high = battle.grid.canStand(r, c, { ranged: true });
      if (!ground && !high && !battle.grid.isLow(r, c)) continue; // no void / forbidden tile
      const cls = ground ? 1 : (battle.grid.isLow(r, c) ? 0 : 2); // 不可部署地面 > 可部署地面 > 可部署高台
      cands.push({ r, c, score: [enemyOn(battle, r, c) ? 0 : 1, cls, i] });
    }
    cands.sort((a, b) => a.score[0] - b.score[0] || a.score[1] - b.score[1] || a.score[2] - b.score[2]);
    if (!cands.length) return 0;
    let placed = 0;
    st.busy = true;
    try {
      for (const t of cands.slice(0, want)) {
        if (s3 && spend && Math.floor(num(unit.skill?.ammoLeft, 0)) <= 0) break;   // 并消耗等量弹药
        const mine = battle.allyUnits.filter((x) => x.kind === 'token' && x.defId === tok && x.ownerUnit === unit && x.mem.wangFollow && x.alive);
        if (mine.length >= spawnCap) break;                                      // 铸子 跟子上限 (attack@max_spawn_cnt)
        const f = battle.spawnToken(unit, tok, t.r, t.c, { force: true, kit: triggerKit(battle, unit, { follow: true }) });
        if (!f) continue;
        f.mem.wangFollow = true;
        latchFollow(battle, unit, f);
        placed++;
        if (s3 && spend) { unit.mem.wangS3Follows = Math.floor(num(unit.mem.wangS3Follows, 0)) + 1; spendAmmo(battle, unit); }
        battle.fx('summon', { x: f.x, y: f.y, id: f.id, src: unit.id });
      }
    } finally { st.busy = false; }
    return placed;
  };
  /** Tiles of 望's attack range a piece may take (S3: the tiles enemies stand on first), in 望's facing frame. */
  const placeTiles = (battle, unit, { enemiesFirst = false } = {}) => {
    const keys = unit.rangeKeys || [];
    const byLocal = (a, b) => {
      const la = localOrder(a[0] - unit.tileR, a[1] - unit.tileC, unit.dir);
      const lb = localOrder(b[0] - unit.tileR, b[1] - unit.tileC, unit.dir);
      return la[0] - lb[0] || la[1] - lb[1];
    };
    const enemyTiles = [];
    const regular = [];
    if (enemiesFirst) {
      for (const k of keys) {
        const r = (k / COLS) | 0, c = k % COLS;
        if (battle.grid.inRect(r, c) && enemyOn(battle, r, c) && !battle.unitAt?.(r, c)?.alive) enemyTiles.push([r, c]);
      }
      enemyTiles.sort(byLocal);
    }
    for (const k of keys) {
      const r = (k / COLS) | 0, c = k % COLS;
      if (!battle.grid.inRect(r, c) || battle.isReservedTile(r, c)) continue;
      if (!battle.grid.canStand(r, c, { ranged: true })) continue;
      regular.push([r, c]);
    }
    regular.sort(byLocal);
    const out = [], seen = new Set();
    for (const [r, c] of [...enemyTiles, ...regular]) { const k = r * COLS + c; if (!seen.has(k) && out.length < 64) { seen.add(k); out.push([r, c]); } }
    return out;
  };
  /** Place up to `n` extra 跟子 around the real pieces, without spending bullets (S3's 8 granted pieces over the cap). */
  const placeOverflowFollowers = (battle, unit, n) => {
    let left = Math.max(0, Math.floor(n));
    for (const p of heldPieces(battle, unit)) {
      if (left <= 0) break;
      left -= spawnFollow(battle, unit, p, { count: left, spend: false });
    }
    if (left <= 0) return Math.max(0, Math.floor(n) - left);
    // no real piece to hang them on: put the remainder on the S3 range, enemy tiles first
    const kit = triggerKit(battle, unit, { follow: true });
    const followers = () => battle.allyUnits.filter((x) => x.kind === 'token' && x.defId === tok && x.ownerUnit === unit && x.mem.wangFollow && x.alive).length;
    for (const [r, c] of placeTiles(battle, unit, { enemiesFirst: true })) {
      if (left <= 0) break;
      if (followers() >= spawnCap) break;
      if (battle.unitAt?.(r, c)?.alive) continue;
      if (heldPieces(battle, unit).length > 0 && !touchesChain(battle, unit, r, c)) continue;
      if (battle.allyUnits.some((t) => t.alive && t.kind === 'token' && t.defId === tok && t.ownerUnit === unit && t.tileR === r && t.tileC === c)) continue;
      const f = battle.spawnToken(unit, tok, r, c, { kit });
      if (!f) continue;
      f.mem.wangFollow = true;
      latchFollow(battle, unit, f);
      left--;
      battle.fx('summon', { x: f.x, y: f.y, id: f.id, src: unit.id });
    }
    return Math.max(0, Math.floor(n) - left);
  };
  /** "获得 N 枚棋子": to the stock, then deploy every stock piece the range still holds. */
  const deployStock = (battle, unit, { spend = true } = {}) => {
    const stock = unit.mem.summonStock;
    if (!stock) return;
    const s3 = unit.skill?.id === 'skchr_wang_3';
    const kit = triggerKit(battle, unit);
    let left = Math.max(0, Math.floor(num(stock[tok], 0)));
    for (const [r, c] of placeTiles(battle, unit, { enemiesFirst: s3 })) {
      if (left <= 0) break;
      const held = heldPieces(battle, unit);
      if (held.length >= fieldCapOf(battle, unit)) break;                       // never place past the field cap (drops nothing)
      if (battle.unitAt?.(r, c)?.alive) continue;                               // tile taken (S3 still allows enemy tiles — unitAt is allies only)
      if (held.length > 0 && !touchesChain(battle, unit, r, c)) continue;        // keep the 相连 chain (a lone piece could never fire)
      const p = battle.spawnToken(unit, tok, r, c, { kit });
      if (p) {
        left--;
        if (s3Active(unit) && spend) spendAmmo(battle, unit);
      }
    }
    stock[tok] = left;
  };
  const givePieces = (battle, unit, n, { overflow = false, spend = true } = {}) => {
    if (!(n > 0)) return;
    const cap = stockCapOf(battle, unit);
    const stock = unit.mem.summonStock || (unit.mem.summonStock = {});
    const total = Math.floor(num(stock[tok], 0)) + n;
    stock[tok] = Math.min(cap, total);
    if (!overflow) { deployStock(battle, unit, { spend }); return; }
    // S3's grant is auto-deployed by the skill, not a hand placement: it does not fan out a 跟子 for every piece. The
    // pieces over the stock cap, and the stock the field cannot take, become 跟子 instead (no bullets: only the S3
    // refill's extra placements spend them). This keeps the base 8 intact — the 8th is not lost.
    unit.mem.wangNoFollow = (unit.mem.wangNoFollow ?? 0) + 1;
    try {
      deployStock(battle, unit, { spend });
      const over = Math.max(0, total - cap);
      const leftover = Math.floor(num(stock[tok], 0));
      const want = over + leftover;
      if (want <= 0) return;
      const placed = placeOverflowFollowers(battle, unit, want);
      stock[tok] = Math.max(0, leftover - Math.max(0, placed - over));
    } finally {
      unit.mem.wangNoFollow = Math.max(0, (unit.mem.wangNoFollow ?? 1) - 1);
    }
  };
  const give = (n) => ({ battle, unit }) => givePieces(battle, unit, Math.max(0, Math.floor(n)));
  const cnt = Math.max(0, Math.floor(num(bb.cnt, 0)));
  const skills = {
    // S1 取势 / S2 连星 (自动): "立即获得2枚棋子"; the trigger rides the token's bySkill variant (停顿 / 连星)
    skchr_wang_1: { kind: 'instant', onStart: give(cnt || 2) },
    skchr_wang_2: { kind: 'instant', onStart: give(cnt || 2) },
  };
  const skillGrid = skillGridOf(def);
  return {
    skills,
    install(battle, unit) {
      battle.on('deploy', ({ unit: u }) => {
        if (u.kind !== 'token' || u.defId !== tok || u.ownerUnit !== unit) return;
        if (u.mem.wangFollow || unit.mem.wangNoFollow) return;
        spawnFollow(battle, unit, u);
      }, { owner: unit });
      // S1/S2 "棋子库存达到上限时阻回": no SP gain while the stock is full
      battle.every(0.1, () => {
        const sid = unit.skill?.id;
        if (sid !== 'skchr_wang_1' && sid !== 'skchr_wang_2') return;
        const full = Math.floor(num(unit.mem.summonStock?.[tok], 0)) >= stockCapOf(battle, unit);
        const has = unit.findBuff('wang:stockFull');
        if (full && !has) battle.addBuff(unit, { key: 'wang:stockFull', flags: { noSp: true }, tags: ['skill'] });
        else if (!full && has) battle.removeBuff(unit, 'wang:stockFull');
      }, { owner: unit });
      // 望 leaves the field: her pieces go with her (their return timers bring them back when she returns)
      // Every real piece (the board pieces and every piece a skill brings in) comes back after its respawn time.
      // The hook lives on the owner so the board pieces, whose kit is the token registry's, share it.
      battle.on('death', (ctx) => {
        const t = ctx.unit;
        if (!t || t.kind !== 'token' || t.defId !== tok || t.ownerUnit !== unit || t.mem.wangFollow || t.mem.replaced) return;
        if (battle.finished) return;
        t.removed = false;
        delete t.mem.wangAxes;
        t.mem.wangNode = null;
        const stock = unit.mem.summonStock || (unit.mem.summonStock = {});
        stock[tok] = Math.min(stockCapOf(battle, unit), Math.floor(num(stock[tok], 0)) + 1);
        scheduleReturn(battle, unit, t);
      }, { owner: unit, priority: -10 });

      battle.on('death', (ctx) => {
        if (ctx.unit !== unit || battle.finished) return;
        for (const a of battle.allyUnits) {
          if (a.kind === 'token' && a.defId === tok && a.ownerUnit === unit && a.alive) battle.retreat(a, { reason: 'expired', permanent: true });
        }
      }, { owner: unit });
      // S3 天下劫 "有空地就不断下棋子": while the skill runs, the field is continuously refilled — every free tile of the
      // expanded range takes a piece (铺满 or 弹药耗尽, whichever comes first) as pieces explode. Bounded by the piece's
      // own per-owner deploy limit (铸子 "可以使用6枚棋子"), or a placement would just withdraw the oldest piece and burn
      // a bullet for nothing. Runs on a short interval so one tick never spawns the whole budget at once.
      battle.every(0.25, () => {
        if (!s3Active(unit)) return;
        const lim = Math.max(1, Math.floor(num(tokenStat(battle, unit, tok, 'deployLimit'), 6)));
        for (const [r, c] of placeTiles(battle, unit, { enemiesFirst: true })) {
          if (Math.floor(num(unit.skill?.ammoLeft, 0)) <= 0) break;
          const held = heldPieces(battle, unit);
          if (held.length >= lim) break;
          const onTile = battle.allyUnits.some((t) => t.alive && t.kind === 'token' && t.defId === tok && t.ownerUnit === unit && t.tileR === r && t.tileC === c);
          if (onTile || battle.unitAt?.(r, c)?.alive) continue;
          if (held.length > 0 && !touchesChain(battle, unit, r, c)) continue;    // 有空地就不断下棋子 — but only onto the 相连 chain
          unit.mem.wangNoFollow = (unit.mem.wangNoFollow ?? 0) + 1;
          let p;
          try { p = battle.spawnToken(unit, tok, r, c, { kit: triggerKit(battle, unit) }); }
          finally { unit.mem.wangNoFollow = Math.max(0, (unit.mem.wangNoFollow ?? 1) - 1); }
          if (p) spendAmmo(battle, unit);
        }
      }, { owner: unit });
      // S3 "棋子耗尽后技能结束": no piece left on the field and none in stock while it runs
      battle.every(0.5, () => {
        if (!s3Active(unit)) return;
        const field = battle.allyUnits.some((t) => t.alive && t.kind === 'token' && t.defId === tok && t.ownerUnit === unit);
        if (!field && Math.floor(num(unit.mem.summonStock?.[tok], 0)) <= 0) unit.skill.end('ammo');
      }, { owner: unit });
    },
    // S3 天下劫 (默认): 停止攻击、攻击范围扩大；立即获得8枚棋子（优先部署在范围内敌人所在位置）；20 发弹药
    skill: {
      kind: 'ammo',
      ammo: Math.max(1, Math.floor(num(bb.trigger_time, 20))),
      attack: { noAttack: true },
      ...(skillGrid ? { targeting: { rangeGrid: skillGrid } } : {}),
      onStart({ battle, unit }) {
        unit.mem.wangS3Follows = 0;
        unit.mem.wangAmmo = Math.max(0, Math.floor(num(unit.skill?.ammoLeft, num(bb.trigger_time, 20))));
        // The base 8 are a grant, not extra placements: they never spend bullets. Anything over the stock/field caps
        // becomes a 跟子 at once (S3 "将超出上限的棋子优先部署在范围内敌人所在位置"), so the 8th piece is never lost.
        givePieces(battle, unit, cnt || 8, { overflow: true, spend: false });
      },
      onEnd({ battle, unit, reason }) {
        // `SkillRuntime.end` already zeroed ammoLeft: the ammo we knew (wangAmmo) is the remainder → 返还为棋子
        const left = Math.max(0, Math.floor(num(unit.mem.wangAmmo, 0)));
        unit.mem.wangAmmo = 0;
        if (left <= 0 || reason === 'death' || !live(unit)) return;
        const stock = unit.mem.summonStock || (unit.mem.summonStock = {});
        stock[tok] = Math.min(stockCapOf(battle, unit), Math.floor(num(stock[tok], 0)) + left);
        deployStock(battle, unit);
      },
    },
    talents: [],
  };
}

export default {
  chess_char_2027_wang_a: wang,
};

// server/sim/content/kits/ops/ver-morphs.js — 莫菲丝 (char_4152_morphs) version-only 自选 operator kit: 6★ 塑灵术师
// (术师), released 2026-12-02 with 序列Ⅰ·下篇. She is an owned-6★ pick of the 规程 V3_1_1 data
// (`data/versions/act3autochess-v3_1_1/backups.json` `diy.ownedPool`), not of the default 盟约 pool, so this is a
// VERSION_KIT_FILES entry: merged into KITS by charId, offered only where that version's pool lists her. Every skill,
// both talents, the trait, the SOC-X module 低语时光 at every form, and the kit of her summon 卡尔顿
// (token_10073_morphs_ghost).
//
// Sources: the official zh_CN rows in the V3_1_1 form data (`data/versions/act3autochess-v3_1_1/backups.json`),
// PRTS 莫菲丝 (talent / skill notes 备注 incl. 堆叠 / 重生 / 圆舞曲 / 噩梦 / 十二格 / 1.0 半径), the official
// modules, and the local client's charpack char_4152_morphs + token prefab token_10073_morphs_ghost. The numbers
// are read from the blackboards of the composed 自选 record (rank 4 normal, rank 7 / module stage 1 or 3 elite).
//
// - Trait (塑灵术师) "攻击造成法术伤害，可以通过击倒敌人生成召唤物，可攻击到自身召唤物阻挡的敌人": ranged arts,
//   3-1, hits air; the tiles of the enemies her 卡尔顿 block are her targets too (Battle.setExtraRange, re-read
//   every tick). SOC-X 低语时光 adds "且攻击力提升至115%" (trait bb atk_scale): an unconditional × atk_scale on
//   every hit of hers (PRTS does not make it conditional on a 卡尔顿-blocked target).
// - T1 卡尔顿一箩筐 "攻击范围内敌人被击倒时召唤一只卡尔顿，最多召唤2/3/4只；若无法再次召唤则使一只卡尔顿额外堆叠
//   一只；卡尔顿被击倒后有40–68%概率重生（被莫菲丝击倒则必定重生）": an enemy knocked out in her attack range
//   (by anyone; stealth ignored) queues one summon on its tile; queued summons are made one every 0.1 s:
//   with fewer than max_token_cnt of hers on the field, a 卡尔顿 on the hinted tile when it is a free, low
//   melee tile of her range, else on a random such tile of her range (enemy tiles first); at the cap (or no
//   tile) the 卡尔顿 with the fewest stacks is stacked once and healed to full. A stack = +1 block and one
//   extra melee arts hit per attack (PRTS 备注: 阻挡数 1+1, 每次攻击额外造成一次近战途径的法术伤害). A stacked
//   卡尔顿 that takes a lethal hit does not die: it rolls the T1 respawn chance; on success it keeps its stacks
//   and heals, otherwise it loses the stacks and heals (PRTS 备注: 受到足以致命的伤害时取消该次伤害，回复全部
//   生命值并失去堆叠的效果). A normal 卡尔顿 rolls the respawn chance (100% when the killer is 莫菲丝); a success
//   cancels the hit and heals to full. Every lethal attempt (respawn, stack loss, real death) triggers T2 and
//   one S1 stack when S1 is carried.
// - T2 碰碰撞圆舞曲 "卡尔顿被击倒时撞向周围的随机敌人…；卡尔顿对敌人造成伤害时，使莫菲丝无视其0.8法术抗性
//   （最多叠加15层）": a random enemy on the 12-tile x-1 ring (PRTS "周围十二格"; the centre tile excluded) takes
//   her ATK × damage_scale as normal (non-skill) arts every interval (0.1 s) for damage_duration (0.5 s), tagged
//   so it never stacks; each 卡尔顿 damage instance (including each collision tick) adds one permanent 【圆舞曲】
//   stack to that enemy, and her damage against it ignores stacks × pen_per_stack RES (max 15/18, module-adjusted
//   by the composed talent). Collisions can hit a sleeper (PRTS: 可以伤害沉睡); a forced knock-down collides twice.
// - S1 群星高高挂 (MANUAL, charges 2): every enemy in her range and every 卡尔顿 in it takes ATK ×
//   base_atk_scale arts; consuming all 【击倒的卡尔顿】 stacks (max 5) multiplies that by
//   (1 + extra_atk_scale × stacks). A 卡尔顿 knocked out / respawned / losing stacks gives one stack while S1 is
//   carried. Can hit sleepers (PRTS 备注: 自身由技能直接或间接输出的伤害均可以伤害沉睡的单位).
// - S2 闹钟静悄悄 (MANUAL, duration): ATK +atk, ASPD +attack_speed, 4 targets at once, max_token_cnt +3.
//   Every damage instance from her or a 卡尔顿 has an attack@sleep_prob (20%) chance to put the target into
//   噩梦 (fixed 6 s, 40 % of its max HP as the wake threshold); a nightmare entry queues a summon on its tile
//   (outside her range allowed, PRTS); she prefers nightmare targets (targeting priority). A wake deals the ATK
//   recorded at nightmare entry × attack@wake_atk_scale (300%) arts in a 1.0 radius (PRTS 备注). The sleep chance
//   is per damage instance (PRTS "莫菲丝和卡尔顿的伤害").
// - S3 美梦无尽时 (MANUAL, duration): attack range = the skill's 3-21, ATK +atk, two targets for
//   attack@atk_scale (190%), other enemies and her 卡尔顿 around each target for splash_atk_scale (105%);
//   immediately queues 4 卡尔顿 and max_token_cnt +2; a 卡尔顿 that really dies has a
//   talent@skill_spawn_prob (25%) chance to add another one elsewhere. 90% of physical / arts damage she takes
//   is transferred to the lowest-HP 卡尔顿 (equal HP: higher taunt) as a 无来源 life loss
//   (damage_morphs_resistance / damage_ghost_scale), while the kill is still credited to her. Can hit sleepers.
//   PRTS S3 备注: the attack splash radius is 1.5, plus a separate 1.5 splash on every 卡尔顿 (owner not checked,
//   camouflage ignored); the transfer is the post-mitigation amount.
//
// fx kinds emitted: summon, aoe, sleep, grow, dodge (engine). The kit keeps every random draw on battle.rng.

import { num, talentBb, traitBb, skillRec, up } from '../shared/tier1.js';
import { absoluteRangeKeys } from '../../../targeting.js';
import { bodyInRange } from '../../../body.js';
import { COLS } from '../../../constants.js';
import { hypot } from '../../../detmath.js';

const S1 = 'skchr_morphs_1';
const S2 = 'skchr_morphs_2';
const S3 = 'skchr_morphs_3';
export const GHOST = 'token_10073_morphs_ghost';
const CHAR = 'char_4152_morphs';
/** One summon / stack attempt every 0.1 s (the soulcaster spawn queue). */
const QUEUE_EVERY = 0.1;
const NIGHTMARE_KEY = 'morphs:nightmare';
const PEN_KEY = 'morphs:pen';
const STACK_KEY = 'morphs:stack';
const S1_STACK_KEY = 'morphs:s1';
const COLLISION_KEY = 'morphs:collision';
const NIGHTMARE_DURATION = 6;
const NIGHTMARE_THRESHOLD = 0.4;
/** PRTS S2 备注: the wake burst's damage radius is 1.0 (中点判定). */
const WAKE_RADIUS = 1.0;
/** PRTS S3 备注: attack splash radius 1.5; a separate 1.5 splash hits every 卡尔顿. */
const S3_SPLASH_RADIUS = 1.5;
/** The 12 tiles around a 卡尔顿 (range x-1 without its centre tile; T2 随机撞击 索敌范围). */
const X1_RING = Object.freeze([[2, 0], [1, -1], [1, 0], [1, 1], [0, -2], [0, -1], [0, 1], [0, 2], [-1, -1], [-1, 0], [-1, 1], [-2, 0]]);

const tileKey = (r, c) => r * COLS + c;
const bbOf = (chess, id) => skillRec(chess, id)?.bb ?? {};
const stacksOf = (token) => Math.max(0, token?.mem?.morphsStacks ?? 0);
const ghosts = (battle, owner) => battle.allyUnits.filter((t) => t.alive && t.deployed
  && t.kind === 'token' && t.ownerUnit === owner && t.defId === GHOST);
/** Every 卡尔顿 on the field, whatever its owner (S1 / S3 do not check ownership, PRTS 备注). */
const allGhosts = (battle) => battle.allyUnits.filter((t) => t.alive && t.deployed
  && t.kind === 'token' && t.defId === GHOST);
const ownRange = (unit) => new Set(absoluteRangeKeys(unit.liveRangeGrid ?? unit.rangeGrid ?? [[0, 0]], unit.tileR, unit.tileC, unit.dir, 0));
/** The 12 tiles of the T2 collision ring around `token`. */
const collisionKeys = (token) => absoluteRangeKeys(X1_RING, token.tileR, token.tileC, 0, 0);
const collisionFoes = (battle, token) => {
  const keys = new Set(collisionKeys(token));
  return battle.enemies.filter((e) => e.alive && !e.hidden && bodyInRange(e, keys));
};

/** Heal a 卡尔顿 to full (the talent's "回复全部生命值", 无视禁疗). */
const healFull = (battle, token) => { if (token?.alive) battle.heal(token, token, token.s.maxHp, { self: true, ignoreHealFree: true }); };

/**
 * The T2 【圆舞曲】 stacks on `target` for `owner` (one permanent buff per owner; several 莫菲丝 never share).
 * @returns {any|null}
 */
const penBuff = (target, owner) => target?.findBuff(`${PEN_KEY}:${owner.id}`) ?? null;

export default {
  char_4152_morphs: (bb, chess) => {
    // The composed 自选 record: the selected skill's own blackboard is `bb`; every skill is authored for the
    // player's chosen skill (the 自选 pick may choose any of the three at run time).
    const b1 = bbOf(chess, S1), b2 = bbOf(chess, S2), b3 = bbOf(chess, S3);
    const s3 = skillRec(chess, S3);
    const t1 = talentBb(chess, 0);
    const t2 = talentBb(chess, 1);
    const traitScale = num(traitBb(chess).atk_scale, 1);
    const maxBase = Math.max(1, Math.floor(num(t1.max_token_cnt, 2)));
    const spawnProb = Math.min(1, Math.max(0, num(t1.spawn_prob, 0.6)));
    const penPer = num(t2.pen_per_stack, 0.8);
    const penMax = Math.max(1, Math.floor(num(t2['morphs_t_2[penetrate].max_stack_cnt'], 15)));
    const collisionScale = num(t2.damage_scale, 0.1);
    const collisionRadius = num(t2.range_radius, 1.5);
    const collisionEvery = Math.max(0.02, num(t2.interval, 0.1));
    const collisionDur = Math.max(collisionEvery, num(t2.damage_duration, 0.5));
    const collisionTicks = Math.max(1, Math.round(collisionDur / collisionEvery));
    const s1Max = Math.max(1, Math.floor(num(b1.max_stack_cnt, 5)));
    const wakeScale = num(b2['attack@wake_atk_scale'], 3);
    const sleepProb = Math.min(1, Math.max(0, num(b2['attack@sleep_prob'], 0.2)));

    /** Her state for the battle. */
    const stateOf = (unit) => unit.mem.morphs ?? (unit.mem.morphs = { queue: [], timer: null });

    /** Tokens allowed now: the T1 base plus S2's / S3's +N while that skill runs. */
    const maxTokens = (owner) => {
      let n = maxBase;
      if (owner.skill?.active && owner.skill.id === S2) n += Math.max(0, Math.floor(num(b2['talent@skill_token_cnt_add'], 0)));
      if (owner.skill?.active && owner.skill.id === S3) n += Math.max(0, Math.floor(num(b3['talent@skill_token_cnt_add'], 0)));
      return n;
    };

    /** Free low melee tiles of her range, the ones with an enemy first (the soulcaster selector). */
    const spawnTiles = (battle, unit) => {
      const free = [], withEnemy = [];
      for (const k of ownRange(unit)) {
        const r = Math.floor(k / COLS), c = k % COLS;
        if (!battle.grid.inRect(r, c) || battle.isReservedTile(r, c) || !battle.grid.canStand(r, c, { ranged: false })) continue;
        free.push([r, c]);
        if (battle.enemies.some((e) => e.alive && !e.hidden && Math.round(e.y) === r && Math.round(e.x) === c)) withEnemy.push([r, c]);
      }
      return withEnemy.length ? withEnemy : free;
    };
    const freeMeleeTile = (battle, r, c) => Number.isInteger(r) && Number.isInteger(c) && battle.grid.inRect(r, c)
      && !battle.isReservedTile(r, c) && battle.grid.canStand(r, c, { ranged: false });
    const tileOk = (battle, unit, r, c) => freeMeleeTile(battle, r, c) && ownRange(unit).has(tileKey(r, c));
    /** Free melee tiles near `[r, c]`, nearest first (an occupied nightmare tile falls back to its neighbours). */
    const nearbyFree = (battle, r, c) => {
      const out = [];
      for (let dr = -2; dr <= 2; dr++) for (let dc = -2; dc <= 2; dc++) {
        const rr = r + dr, cc = c + dc;
        if ((dr || dc) && freeMeleeTile(battle, rr, cc)) out.push([rr, cc, dr * dr + dc * dc]);
      }
      out.sort((a, b) => a[2] - b[2] || a[0] - b[0] || a[1] - b[1]);
      return out.map(([rr, cc]) => [rr, cc]);
    };

    /** One 【圆舞曲】 stack on `target` (one per damage instance, max 15/18, permanent). */
    const addPen = (battle, owner, target) => {
      if (!owner || !target || !target.alive || !(penPer > 0)) return;
      const key = `${PEN_KEY}:${owner.id}`;
      battle.addBuff(target, { key, refresh: 'stack', stacks: 1, maxStacks: penMax, persist: true, allowDead: true,
        visible: true, tags: ['talent'], data: { pen: penPer, ownerId: owner.id } });
    };

    /**
     * The T2 collision: one random enemy in the 12-tile ring takes ATK × scale as normal (non-skill) arts
     * every interval, for 0.5 s (PRTS: 法术普通伤害, 可以伤害沉睡). `times` = 2 for a forced knock-down.
     */
    const collide = (battle, owner, token, times = 1) => {
      if (!owner || !token) return;
      for (let n = 0; n < Math.max(1, Math.floor(times)); n++) {
        const foes = collisionFoes(battle, token);
        if (!foes.length) return;
        const target = battle.rng.pick(foes);
        if (!target || target.findBuff(COLLISION_KEY)) continue; // 不可叠加
        battle.addBuff(target, { key: COLLISION_KEY, duration: collisionDur, refresh: 'keep', visible: false, tags: ['talent'] });
        for (let i = 1; i <= collisionTicks; i++) {
          battle.after(collisionEvery * i, () => {
            if (!target.alive || !owner.alive) return;
            battle.dealDamage(owner, target, { amount: owner.s.atk * collisionScale, type: 'arts', isSkill: false,
              ignoreSleep: true, tags: ['talent', 'morphs:collision'] });
            addPen(battle, owner, target);
          }, { owner });
        }
        battle.fx('aoe', { x: target.x, y: target.y, radius: collisionRadius, id: owner.id, skill: 'morphs:t2' });
      }
    };

    /** One 【击倒的卡尔顿】 stack while S1 is carried (max 5). */
    const addS1Stack = (battle, owner) => {
      if (!owner || owner.skill?.id !== S1 || !up(owner)) return;
      battle.addBuff(owner, { key: S1_STACK_KEY, refresh: 'stack', stacks: 1, maxStacks: s1Max, visible: true, tags: ['talent'] });
    };

    /** The S1 stack count and its consumption (the cast's damage multiplier). */
    const takeS1Stacks = (battle, owner) => {
      const b = owner.findBuff(S1_STACK_KEY);
      const n = b?.stacks ?? 0;
      if (b) battle.removeBuff(owner, b);
      return n;
    };

    /** Add / remove one stack on a 卡尔顿 (+1 block, one extra melee arts hit per attack). */
    const setStacks = (battle, token, n) => {
      const next = Math.max(0, Math.floor(n));
      token.mem.morphsStacks = next;
      if (next > 0) {
        battle.addBuff(token, { key: STACK_KEY, refresh: 'replace', mods: { blockCnt: next }, tags: ['talent'] });
      } else {
        battle.removeBuff(token, STACK_KEY);
        try { battle.releaseBlocked(token); } catch { /* ignore */ }
      }
    };

    /** Put an enemy to sleep as a 噩梦 (S2's conversion). Returns the buff. */
    const applyNightmare = (battle, owner, target) => {
      if (!owner || !up(owner) || !target || !target.alive || target.side !== 'enemy') return null;
      if (target.findBuff(NIGHTMARE_KEY)) return null;
      if (target.def?.immune?.has?.('sleep') || target.def?.immune?.has?.('nightmare')) return null;
      const buff = battle.addBuff(target, {
        key: NIGHTMARE_KEY, status: 'sleep', visible: true, duration: NIGHTMARE_DURATION, refresh: 'replace',
        flags: { sleep: true, nightmare: true, noBlock: true }, tags: ['skill', 'nightmare'],
        // PRTS S2 备注: the wake uses the ATK recorded when the unit entered the nightmare.
        data: { ownerId: owner.id, atk: owner.s.atk, threshold: target.s.maxHp * NIGHTMARE_THRESHOLD, acc: 0, done: false },
        onExpire: ({ battle: b, unit: u, buff: bf }) => wake(b, owner, u, bf, 'timeout'),
      });
      try { battle._unblock(target); } catch { /* ignore */ }
      battle.fx('sleep', { x: target.x, y: target.y, id: target.id });
      // "当敌人进入噩梦时，优先于其所在位置额外召唤一只卡尔顿"; PRTS: 可以召唤在自身攻击范围外.
      if (owner.skill?.active && owner.skill.id === S2) {
        queue(battle, owner, 1, [Math.round(target.y), Math.round(target.x)], { allowOutside: true });
      }
      return buff;
    };

    /** A 噩梦 ends: remove it and deal ATK × wakeScale arts around it. */
    const wake = (battle, owner, target, buff, _reason) => {
      if (!buff || buff.data?.done) return;
      buff.data.done = true;
      battle.removeBuff(target, buff);
      if (!target.alive) return;
      const scale = wakeScale;
      const atk = buff.data?.atk ?? owner?.s?.atk ?? 0;
      if (owner?.alive && scale > 0) {
        for (const e of battle.foesInRadius(target.x, target.y, WAKE_RADIUS, true)) {
          if (e.alive) battle.dealDamage(owner, e, { amount: atk * scale, type: 'arts', isSkill: true,
            ignoreSleep: true, tags: ['skill', 'morphs:wake'] });
        }
      }
      battle.fx('aoe', { x: target.x, y: target.y, radius: WAKE_RADIUS, id: owner?.id, skill: 'morphs:wake' });
      battle.fx('sleep', { x: target.x, y: target.y, id: target.id, off: true });
    };

    /** A new 卡尔顿 on [r, c]. */
    const makeGhost = (battle, owner, r, c) => {
      const token = battle.spawnToken(owner, GHOST, r, c, {
        kit: ghostKit(owner, battle.tokenDef(GHOST, owner)), dir: owner.dir, anySource: true,
      });
      if (!token) return null;
      token.mem.morphsStacks = 0;
      stateOf(owner);
      battle.fx('summon', { x: token.x, y: token.y, id: token.id, src: owner.id });
      return token;
    };

    /** Stack the 卡尔顿 with the fewest stacks (the four already on the field). */
    const stackOne = (battle, owner) => {
      const list = ghosts(battle, owner);
      if (!list.length) return false;
      list.sort((a, b) => stacksOf(a) - stacksOf(b) || a.hp - b.hp);
      const token = list[0];
      setStacks(battle, token, stacksOf(token) + 1);
      healFull(battle, token);
      battle.fx('grow', { x: token.x, y: token.y, id: token.id, n: stacksOf(token) });
      return true;
    };

    /**
     * S3's opening summons are immediate (立即): spawn until the cap, then stack. Unlike the 0.1 s T1 queue, the
     * official skill text says the four 卡尔顿 appear at once.
     */
    const summonNow = (battle, owner, n) => {
      for (let i = 0; i < n; i++) {
        if (ghosts(battle, owner).length >= maxTokens(owner)) { stackOne(battle, owner); continue; }
        const opts = spawnTiles(battle, owner);
        const tile = opts.length ? battle.rng.pick(opts) : null;
        if (!(tile && makeGhost(battle, owner, tile[0], tile[1]))) stackOne(battle, owner);
      }
    };

    /** Process the summon queue head (one spawn / stack per QUEUE_EVERY). */
    const step = (battle, owner) => {
      const st = stateOf(owner);
      if (!up(owner)) { st.queue.length = 0; return; }
      if (!st.queue.length) return;
      const item = st.queue.shift();
      const hint = item?.hint ?? null;
      if (ghosts(battle, owner).length < maxTokens(owner)) {
        let tile = hint && (item.allowOutside ? freeMeleeTile(battle, hint[0], hint[1]) : tileOk(battle, owner, hint[0], hint[1]))
          ? hint : null;
        if (tile && item.allowOutside) {
          // PRTS: the nightmare summon may be outside her attack range; if its own tile is occupied,
          // take the nearest free melee tile so the summon still appears at the nightmare.
          for (const [r, c] of [tile, ...nearbyFree(battle, tile[0], tile[1])]) {
            if (makeGhost(battle, owner, r, c)) return;
          }
          tile = null;
        } else if (tile && makeGhost(battle, owner, tile[0], tile[1])) return;
        if (!tile) { const opts = spawnTiles(battle, owner); tile = opts.length ? battle.rng.pick(opts) : null; }
        if (tile && makeGhost(battle, owner, tile[0], tile[1])) return;
      }
      stackOne(battle, owner);
    };

    /** Queue `n` summons (a tile hint or null = a random tile of her range; `allowOutside` = S2's nightmare tile). */
    const queue = (battle, owner, n, hint = null, { allowOutside = false } = {}) => {
      const st = stateOf(owner);
      const item = { hint, allowOutside };
      for (let i = 0; i < n; i++) st.queue.push(item);
      if (st.timer) return;
      st.timer = battle.every(QUEUE_EVERY, (b, sc) => {
        if (!st.queue.length) { sc.cancel(); st.timer = null; return; }
        step(b, owner);
      }, { owner });
    };

    /** A lethal hit on a 卡尔顿: T2 + S1 stack, then the respawn / stack-loss / death rules. */
    const fatalGhost = (battle, owner, token, ctx) => {
      if (!token || !owner || ctx.prevented) return;
      const tags = ctx.dmg?.tags ?? [];
      // PRTS T1 备注: a normal 卡尔顿's 必定重生 is on a kill credited to 莫菲丝 (S3 transfer included);
      // a stacked one only on S1 / S3 attack damage, not on the transfer (or on any other source).
      const forced = stacksOf(token) > 0
        ? tags.includes('morphs:s1') || tags.includes('morphs:s3splash')
          || (owner.skill?.active && owner.skill.id === S3 && !!ctx.dmg?.isSkill && !tags.includes('morphs:transfer'))
        : ctx.source === owner || ctx.credit === owner;
      const n = stacksOf(token);
      const roll = forced || battle.rng.chance(spawnProb);
      collide(battle, owner, token);
      addS1Stack(battle, owner);
      if (n > 0) {
        // A stacked 卡尔顿 never dies here: a successful respawn keeps the stacks (and heals); otherwise it
        // reverts to a normal one (all stacks lost) and heals.
        ctx.prevented = true;
        if (!roll) setStacks(battle, token, 0);
        healFull(battle, token);
        battle.fx('grow', { x: token.x, y: token.y, id: token.id, n: 0 });
        return;
      }
      if (roll) {
        ctx.prevented = true;
        healFull(battle, token);
        battle.fx('grow', { x: token.x, y: token.y, id: token.id, n: 0 });
        return;
      }
      // Real death (the death hook must not repeat T2 / S1 for this fatal hit). S3 may add one more 卡尔顿 elsewhere (25 %).
      token.mem.morphsLethalHandled = true;
      if (owner.skill?.active && owner.skill.id === S3 && battle.rng.chance(Math.max(0, Math.min(1, num(b3['talent@skill_spawn_prob'], 0.25))))) {
        queue(battle, owner, 1, null);
      }
    };

    /** The 卡尔顿's kit (`def` = its token def for her loadout). */
    const ghostKit = (owner, _def) => {
      const ownerSkill = owner.skill?.id ?? null;
      return {
        trait: {}, talents: [],
        install(battle, me) {
          // While S1 / S3 is carried, the skill's direct and indirect damage can hit sleepers (PRTS 备注).
          if (ownerSkill === S3 && me.profile) me.profile = { ...me.profile, hitSleep: true };
          battle.on('hit', (ctx) => {
            if (ctx.source !== me || !ctx.target || ctx.target.side !== 'enemy') return;
            addPen(battle, owner, ctx.target);
            // 20 % 沉睡 / 噩梦 on the damage of 莫菲丝 and her 卡尔顿 (S2 only; the skill turns sleep into 噩梦).
            if (owner.skill?.active && owner.skill.id === S2 && battle.rng.chance(sleepProb)) applyNightmare(battle, owner, ctx.target);
            if (ctx.dmg?.tags?.includes('morphs:extra')) return;
            const n = stacksOf(me);
            if (!(n > 0)) return;
            // One extra melee arts hit per stack (PRTS 备注: 每次攻击额外造成一次近战途径的法术伤害).
            const target = ctx.target;
            for (let i = 0; i < n; i++) {
              battle.after(0, () => {
                if (!me.alive || !target.alive) return;
                battle.dealDamage(me, target, { amount: me.s.atk, type: 'arts', isSkill: false,
                  tags: ['summon', 'morphs:extra'] });
              }, { owner: me });
            }
          }, { owner: me });
          battle.on('fatal', (ctx) => {
            if (ctx.unit !== me) return;
            fatalGhost(battle, owner, me, ctx);
          }, { owner: me, priority: 20 });
          // A forced knock-out that never went through `fatal` — deploying an operator on a 卡尔顿's tile while S3 is
          // selected (`Battle.yieldsDeployTile` → `Battle.kill`). A damage death is marked above and skipped here.
          battle.on('death', (ctx) => {
            if (ctx.unit !== me) return;
            if (me.mem.morphsLethalHandled) { delete me.mem.morphsLethalHandled; return; }
            if (ctx.reason !== 'killed' || !owner?.alive) return;
            // PRTS T2 备注: a forced knock-down (deploying on its tile) triggers the random collision twice.
            collide(battle, owner, me, 2);
            addS1Stack(battle, owner);
            const byHer = ctx.killer === owner || ctx.killer?.def?.charId === CHAR;
            const roll = byHer ? 1 : spawnProb;
            if (roll >= 1 || (roll > 0 && battle.rng.chance(roll))) queue(battle, owner, 1, [me.tileR, me.tileC]);
            if (owner.skill?.active && owner.skill.id === S3
              && battle.rng.chance(Math.max(0, Math.min(1, num(b3['talent@skill_spawn_prob'], 0.25))))) {
              queue(battle, owner, 1, null);
            }
          }, { owner: me, priority: 20 });
        },
      };
    };

    return {
      skills: {
        [S1]: {
          kind: 'charges',
          // Consume the 【击倒的卡尔顿】 stacks, then hit every enemy and every 卡尔顿 in her range.
          onStart({ battle, unit }) {
            const consumed = takeS1Stacks(battle, unit);
            const mult = num(b1.base_atk_scale, 1) * (1 + num(b1.extra_atk_scale, 0) * consumed);
            const atk = unit.s.atk * mult;
            const range = [...ownRange(unit)];
            const prev = unit.profile?.hitSleep;
            if (unit.profile) unit.profile.hitSleep = true; // 可以攻击沉睡的敌人
            try {
              for (const e of battle.enemiesInKeys(range, unit, unit.profile)) {
                if (e.alive) battle.dealDamage(unit, e, { amount: atk, type: 'arts', isSkill: true, ignoreSleep: true, tags: ['skill', 'morphs:s1'] });
              }
              // PRTS S1 备注: the skill does not check the 卡尔顿's owner (other 莫菲丝's included).
              for (const t of allGhosts(battle)) {
                if (t.alive && bodyInRange(t, ownRange(unit))) {
                  battle.dealDamage(unit, t, { amount: atk, type: 'arts', isSkill: true, ignoreSleep: true, tags: ['skill', 'morphs:s1'] });
                }
              }
            } finally {
              if (unit.profile) unit.profile.hitSleep = prev;
            }
            battle.fx('aoe', { x: unit.x, y: unit.y, radius: 3, id: unit.id, skill: 'morphs:s1', n: consumed });
          },
        },
        [S2]: {
          kind: 'duration',
          mods: { atkPct: num(b2.atk), aspd: num(b2.attack_speed) },
          targeting: { maxTargets: Math.max(1, Math.floor(num(b2['attack@max_target'], 4))), priority: 'nightmare' },
          onStart({ battle, unit }) {
            // 可以攻击沉睡 / 噩梦中的敌人.
            if (unit.profile) unit.profile.morphsHitSleep = unit.profile.hitSleep;
            if (unit.profile) unit.profile.hitSleep = true;
            battle.fx('buff', { x: unit.x, y: unit.y, id: unit.id, kind: 'atk' });
          },
          onEnd({ battle, unit }) {
            if (unit.profile) unit.profile.hitSleep = unit.profile.morphsHitSleep;
            if (unit.profile) delete unit.profile.morphsHitSleep;
            battle.fx('buff', { x: unit.x, y: unit.y, id: unit.id, kind: 'atk', off: true });
          },
        },
        [S3]: {
          kind: 'duration',
          mods: { atkPct: num(b3.atk) },
          targeting: { rangeGrid: s3?.rangeGrid ?? null, maxTargets: 2 },
          attack: {
            maxTargets: 2,
            atkScale: num(b3['attack@atk_scale'], 1.9),
            onHit({ battle, unit, target }) {
              if (!target || !target.alive) return;
              const splash = num(b3['attack@splash_atk_scale'], 1.05);
              const atk = unit.s.atk * splash;
              for (const e of battle.foesInRadius(target.x, target.y, S3_SPLASH_RADIUS, true)) {
                if (e === target || !e.alive) continue;
                battle.dealDamage(unit, e, { amount: atk, type: 'arts', isSkill: true, ignoreSleep: true, tags: ['skill', 'morphs:s3splash'] });
              }
              // PRTS S3 备注: a separate, same-radius (1.5) splash hits every 卡尔顿, whatever its owner,
              // and it ignores camouflage.
              for (const t of allGhosts(battle)) {
                if (t.alive && hypot(t.x - target.x, t.y - target.y) <= S3_SPLASH_RADIUS) {
                  battle.dealDamage(unit, t, { amount: atk, type: 'arts', isSkill: true, ignoreSleep: true, tags: ['skill', 'morphs:s3splash'] });
                }
              }
            },
          },
          onStart({ battle, unit }) {
            if (unit.profile) unit.profile.morphsHitSleep = unit.profile.hitSleep;
            if (unit.profile) unit.profile.hitSleep = true;
            // 立即召唤4只卡尔顿（同步；超过上限时堆叠）
            summonNow(battle, unit, Math.max(0, Math.floor(num(b3.spawn_cnt_start, 4))));
            battle.fx('aoe', { x: unit.x, y: unit.y, radius: 3, id: unit.id, skill: 'morphs:s3' });
          },
          onEnd({ unit }) {
            if (unit.profile) unit.profile.hitSleep = unit.profile.morphsHitSleep;
            if (unit.profile) delete unit.profile.morphsHitSleep;
          },
        },
      },
      talents: [
        {
          // 卡尔顿一箩筐: a knock-out in her range queues a summon; she and her summons carry the trait's
          // block-target range (her targets include the enemies her 卡尔顿 block).
          install(battle, unit) {
            battle.on('death', (ctx) => {
              const e = ctx.unit;
              if (!e || e.side !== 'enemy' || ctx.reason !== 'killed' || !up(unit)) return;
              if (!bodyInRange(e, ownRange(unit))) return;
              queue(battle, unit, 1, [Math.round(e.y), Math.round(e.x)]);
            }, { owner: unit });
            // her summons leave with her (the soulcaster trait)
            battle.on('death', (ctx) => {
              if (ctx.unit !== unit) return;
              const st = stateOf(unit);
              st.queue.length = 0;
              for (const t of ghosts(battle, unit)) battle.retreat(t, { reason: 'expired', permanent: true });
              // her 噩梦 ends with her
              for (const e of battle.enemies) if (e.alive && e.findBuff(NIGHTMARE_KEY)) battle.removeBuff(e, NIGHTMARE_KEY);
            }, { owner: unit });
            // the trait: the enemies her 卡尔顿 block are valid targets too
            const blockedKeys = () => {
              if (!up(unit)) return [];
              const keys = [];
              for (const t of ghosts(battle, unit)) for (const e of t.blocking ?? []) {
                if (e.alive && e.blockedBy === t) keys.push(tileKey(Math.round(e.y), Math.round(e.x)));
              }
              return [...new Set(keys)].sort((a, b) => a - b);
            };
            battle.on('tick', () => {
              if (!up(unit)) return;
              const uniq = blockedKeys();
              const cur = unit.extraRangeKeys ?? [];
              if (uniq.length === cur.length && uniq.every((k, i) => k === cur[i])) return;
              battle.setExtraRange(unit, uniq.length ? uniq : null);
            }, { owner: unit });
          },
        },
        {
          // 碰碰撞圆舞曲: her damage on an enemy carrying 【圆舞曲】 ignores stacks × pen_per_stack RES. The
          // stacks themselves are added by a 卡尔顿's hits / the T2 collision (ghostKit / collide).
          install(battle, unit) {
            battle.on('hit', (ctx) => {
              if (ctx.source !== unit || !ctx.target || ctx.target.side !== 'enemy') return;
              // SOC-X 低语时光 "攻击力提升至115%": an unconditional ATK multiplier on every hit of hers.
              if (traitScale !== 1) ctx.dmg.amount *= traitScale;
              const p = penBuff(ctx.target, unit);
              if (p && penPer > 0) ctx.dmg.resIgnoreFlat = (ctx.dmg.resIgnoreFlat ?? 0) + p.stacks * penPer;
              // S2: 莫菲丝's own damage has the same 20 % sleep (噩梦) chance as her 卡尔顿's.
              if (unit.skill?.active && unit.skill.id === S2 && battle.rng.chance(sleepProb)) applyNightmare(battle, unit, ctx.target);
            }, { owner: unit });
            // S3's damage transfer: 90 % of the physical / arts damage she actually takes goes to the lowest-HP
            // 卡尔顿 as true damage (hpDamage runs after mitigation / shields — the official "受到…伤害" amount).
            battle.on('hpDamage', (ctx) => {
              if (ctx.target !== unit || !ctx.dmg || (ctx.dmg.type !== 'phys' && ctx.dmg.type !== 'arts')) return;
              if (ctx.dmg.tags?.includes('morphs:transfer')) return;
              if (!(unit.skill?.active && unit.skill.id === S3) || !(ctx.amount > 0)) return;
              // PRTS S3 备注: the transfer does not check the 卡尔顿's owner; equal HP picks the higher taunt.
              const list = allGhosts(battle).filter((t) => t.alive);
              if (!list.length) return;
              list.sort((a, b) => a.hp - b.hp || (b.s.tauntLevel ?? 0) - (a.s.tauntLevel ?? 0) || a.id - b.id);
              const take = Math.max(0, Math.min(1, num(b3.damage_morphs_resistance, 0.9)));
              const keep = Math.max(0, Math.min(1, 1 - num(b3.damage_ghost_scale, 0.9)));
              const transfer = ctx.amount * take;
              ctx.amount *= keep;
              // PRTS: 无来源生命流失 (not damage), but the kill is still credited to 莫菲丝 so T1's
              // "被莫菲丝击倒则必定重生" can trigger on an S3 transfer that really kills a 卡尔顿.
              if (transfer > 0) battle.loseHp(list[0], transfer, { source: unit, sourceless: true,
                from: ctx.dmg, tags: ['skill', 'morphs:transfer'] });
            }, { owner: unit, priority: 20 });
            // The nightmare's accumulated damage: absorb the HP loss and wake at 40 % of the entry max HP.
            battle.on('hpDamage', (ctx) => {
              const target = ctx.target;
              const buff = target?.findBuff?.(NIGHTMARE_KEY);
              if (!buff || buff.data?.done || !(ctx.amount > 0)) return;
              buff.data.acc = (buff.data.acc ?? 0) + ctx.amount;
              ctx.amount = 0;
              if (buff.data.acc >= buff.data.threshold) wake(battle, unit, target, buff, 'threshold');
            }, { owner: unit });
            // Any sleep applied while S2 runs becomes 噩梦 (other sleep sources too).
            battle.on('beforeStatus', (ctx) => {
              if (ctx.status !== 'sleep' || ctx.target?.side !== 'enemy') return;
              if (!(unit.skill?.active && unit.skill.id === S2)) return;
              ctx.cancel = true;
              applyNightmare(battle, unit, ctx.target);
            }, { owner: unit });
          },
        },
      ],
      install(_battle, unit) {
        // The S2 wake / damage / S3 transfer hooks are installed above; the trait's extra range is per tick.
        // (S2 / S3 switch `profile.hitSleep` on in their own onStart and restore it onEnd.)
        stateOf(unit);
      },
    };
  },
};

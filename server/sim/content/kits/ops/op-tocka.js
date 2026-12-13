// server/sim/content/kits/ops/op-tocka.js — 冻河 (char_4244_tocka), 6★ 支援射手 (supportiveranger), the other 6★ of
// the 2026-11-01 banner 「将雪投火」. Data: character_table / skill_table 26-11-01, no module.
//
// The 支援射手 trait grants 触发型效果 support. This kit owns the trigger marks:
//   T1 夜的哑然 — whenever one of her marks triggers: +sp SP and heal one ally in range for heal_scale × ATK.
//   T2 雪的印痕 — after applying a mark her next normal attack is an area hit and leaves the target with
//      `attack@t2_atk` ATK for `attack@t2_buff_duration` s and `attack@t2_magic_atk_scale` × ATK Arts per second.
//   S1 标记射击 — mark up to max_target allies: when a marked ally is hit it gains a shield (shield_atk_scale × ATK,
//      decaying over shield_time) and the attacker is stunned for `stun` s. The official buff template's
//      FilterDamageModifer(damageMask ELEMENT) + IfNot skips element gauge fills / elemental bursts (no attack).
//   S2 交替撤离 — mark one ally; when that ally's skill can open (SP ready, able to act, and for a rule that asks no
//      target of its own an enemy in reach) the mark fires: attack_speed for buff_duration s and a cast window that makes
//      its MANUAL skill behave like an AUTO one (no operation cooldown). Marks of different kinds coexist on one holder.
//   S3 剑走偏锋 — attack_speed, 4-target attacks ×atk_scale with a 0.5 s stun; the mark moves to the ally with the
//      highest SP ratio; the caster and that ally gain a decaying `bonus_init_atk` ATK for `bonus_duration` s and the
//      marked ally gains `bonus_sp` SP per second while the skill runs.
// Kit contract: ../README.md.
import { num, talentBb, skillRec, giveSp, isMainHit, enemyInRange } from '../shared/tier1.js';
import { placeTrigger, triggerOf } from '../shared/triggerEffect.js';
import { openCastWindow } from '../shared/castWindow.js';
import { queueShot, takeShot } from '../shared/shotRecord.js';

const S1 = 'skchr_tocka_1', S2 = 'skchr_tocka_2', S3 = 'skchr_tocka_3';
const bbOf = (raw, id) => skillRec(raw, id)?.bb ?? {};

export default {
  char_4244_tocka: (bb, raw) => {
    const t1 = talentBb(raw, 0), t2 = talentBb(raw, 1);
    const b1 = bbOf(raw, S1), b2 = bbOf(raw, S2), b3 = bbOf(raw, S3);
    return {
      skills: {
        [S1]: {
          kind: 'instant',
          onStart({ battle, unit }) {
            // PRTS: lowest HP ratio first, then the most recently created unit.
            const allies = battle.alliesInGrid(unit)
              .filter((a) => a !== unit && !triggerOf(a, unit, S1))
              .sort((a, b) => (a.hpRatio - b.hpRatio) || ((b.deploySeq ?? b.id) - (a.deploySeq ?? a.id)))
              .slice(0, num(b1.max_target, 2));
            for (const a of allies) {
              if (placeTrigger(battle, unit, a, { kind: S1, status: 'tocka_s1_mark', placedAt: battle.time })) {
                // T2: every successful application of a trigger effect arms one 印痕.
                unit.mem.tockaEmpower = true;
              }
              // The official mark on the ally: its buff loops tocka_skill_01_buff_02 / _01, bound to this cue by
              // render/vfx/regulation-fx.js (the _start_01 one-shot is the mark's arrival and is not bound).
              battle.fx('mark', { x: a.x, y: a.y, id: unit.id, target: a.id });
            }
          },
        },
        [S2]: {
          kind: 'instant',
          onStart({ battle, unit }) {
            // PRTS: the most recently created other ally, or herself when nobody else is eligible; a holder of the
            // mark or of the ASPD buff is skipped, as are passive / skill-less units.
            const pool = battle.alliesFor(unit)
              .filter((a) => !triggerOf(a, unit, S2) && !a.findBuff('tocka:s2aspd') && a.skill && !a.skill.noSkill && a.skill.kind !== 'passive');
            const others = pool.filter((a) => a !== unit);
            const latest = (a, b) => (b.deploySeq ?? b.id) - (a.deploySeq ?? a.id);
            const pick = (others.length ? others : pool).sort(latest)[0];
            if (!pick) return;
            if (placeTrigger(battle, unit, pick, { kind: S2, status: 'tocka_s2_mark', placedAt: battle.time })) {
              // T2: every successful application of a trigger effect arms one 印痕.
              unit.mem.tockaEmpower = true;
            }
            // The official link on the ally: projectile_chr_tocka_s2's hit (tocka_skill_02_hit_01) and the action's
            // buff loop (tocka_skill_02_buff_02) — the kit's cue is what render/vfx/regulation-fx.js binds them to.
            battle.fx('allyMark', { x: pick.x, y: pick.y, id: unit.id, target: pick.id });
          },
        },
        [S3]: {
          kind: 'duration',
          mods: { aspd: num(b3.attack_speed) },
          attack: {
            atkScale: num(b3['attack@atk_scale'], 1.9), maxTargets: num(b3['attack@max_target'], 4),
            onEachHit({ battle, unit, target }) {
              if (target?.alive) battle.applyStatus(target, 'stun', { duration: num(b3['attack@stun'], 0.5), source: unit });
            },
          },
          onStart({ battle, unit }) {
            const ratio = (a) => (a.skill?.spTotal ? (a.skill.sp ?? 0) / a.skill.spTotal : 0);
            // "冻河攻击范围内技力比例最高的另一名干员": an operator inside her range, not the whole field
            const allies = battle.alliesInGrid(unit)
              .filter((a) => a !== unit && a.kind === 'op')
              .sort((a, b) => ratio(b) - ratio(a));
            const target = allies[0];
            let markTarget = target;
            if (target) {
              // Official “已存在时改为将其触发”: fire the mark this target already holds (whatever kind), then place S3's.
              const prev = triggerOf(target, unit);
              if (prev) {
                // 图卡 S3: the existing mark triggers here; the client's tocka_s3[trigger_listener] → tocka_s3[trigger]
                // plays tocka_s3_trigger_start_audio (docs/research/18-tech-debt.md TD-6)
                battle.fx('buffAudio', { signal: 'tocka_s3_trigger_start_audio', x: target.x, y: target.y, id: unit.id });
                battle.removeBuff(target, prev);
                const kind = prev.data?.kind;
                if (kind === S2) {
                  battle.addBuff(target, { key: 'tocka:s2aspd', duration: num(b2.buff_duration, 15), mods: { aspd: num(b2.attack_speed, 35) } });
                  openCastWindow(battle, target, num(b2.buff_duration, 15));
                } else giveSp(target, 1, 'talent');
                giveSp(unit, num(t1.sp, 2), 'talent');
                const hurt = battle.alliesInGrid(unit).filter((x) => x.alive && x.hpRatio < 1).sort((x, y) => x.hpRatio - y.hpRatio)[0];
                if (hurt) battle.heal(unit, hurt, unit.s.atk * num(t1.heal_scale, 1), { tags: ['talent'] });
              }
              // PRTS: an existing mark is triggered and the new S3 mark goes to another ally; with no existing mark
              // it goes to the highest-SP-ratio ally we picked above.
              markTarget = prev
                ? (allies.find((a) => a !== target && !triggerOf(a, unit, S3)) ?? null)
                : target;
              if (markTarget && placeTrigger(battle, unit, markTarget, { kind: S3, placedAt: battle.time })) {
                // T2: applying the S3 trigger effect also arms one 印痕.
                unit.mem.tockaEmpower = true;
              }
            }
            const init = num(b3.bonus_init_atk, 0.9), dec = num(b3.bonus_atk_dec_per_sec, 0.06);
            const dur = num(b3.bonus_duration, 15);
            const holders = [unit, target].filter(Boolean);
            let left = dur;
            battle.every(1, (b, sc) => {
              const k = Math.max(0, init - dec * (dur - left));
              for (const a of holders) {
                if (!a.alive) continue;
                b.removeBuff(a, 'tocka:bonus');
                if (k > 0) b.addBuff(a, { key: 'tocka:bonus', duration: 1.05, mods: { atkPct: k } });
              }
              if (markTarget?.alive && unit.skill?.id === S3 && unit.skill.active) giveSp(markTarget, num(b3.bonus_sp, 1), 'talent');
              if (--left <= 0) sc.cancel();
            }, { owner: unit, immediate: true });
          },
        },
      },
      talents: [{
        install(battle, unit) {
          // T2: the next normal attack after a mark is area damage + weakness. What the shot does is decided at LAUNCH
          // (「施加触发型效果后的下次普通攻击」) and applied when that arrow lands: two arrows in flight each keep their own
          // decision (upstream bfd2a9209's shot records).
          const t2dur = num(t2['attack@t2_buff_duration'], 8);
          const t2scale = num(t2['attack@t2_magic_atk_scale'], 0.8);
          const t2atk = num(t2['attack@t2_atk'], -0.2);
          const burst = (target) => {
            for (const e of battle.foesInRadius ? battle.foesInRadius(target.x, target.y, num(t2['attack@projectile_range'], 1.5)) : [target]) {
              if (!e.alive || e.side !== 'enemy') continue;
              battle.addBuff(e, { key: 'tocka:weak', duration: t2dur, mods: { atkPct: t2atk }, source: unit });
              let left = Math.max(1, Math.round(t2dur));
              battle.every(1, (b, sc) => {
                if (e.alive) b.dealDamage(unit, e, { amount: unit.s.atk * t2scale, type: 'arts', isSkill: true, tags: ['talent', 'tocka:t2'] });
                if (--left <= 0) sc.cancel();
              }, { owner: unit });
            }
          };
          // at launch: an empowered attack spends the empowerment and records one shot per target
          const s3Running = () => unit.skill?.active && unit.skill.id === S3;
          battle.on('attack', (c) => {
            // PRTS: the 印痕 is only spent by normal attacks outside S3.
            if (c.attacker !== unit || !unit.mem.tockaEmpower || s3Running()) return;
            unit.mem.tockaEmpower = false;
            for (const t of c.targets || []) if (t) queueShot(unit, c.attackId, t, { t2: true });
          }, { owner: unit });
          // on impact: the record that belongs to this arrow (damage DEALT by her — `onHitOn` is damage TO the unit)
          battle.on('damaged', (c) => {
            const target = c.target, dmg = c.dmg;
            if (c.source !== unit || !target?.alive || !isMainHit(dmg)) return;
            const shot = takeShot(unit, dmg.attackId, target);
            // a melee attack has no flight: the launch event fires after its damage, so fall back to the flag
            if (!shot) {
              // do not spend the 印痕 on an S3 attack; it waits for the next normal attack outside S3
              if (s3Running() || !unit.mem.tockaEmpower) return;
              unit.mem.tockaEmpower = false;
            }
            burst(target);
          }, { owner: unit });
          // S2: the mark triggers when the marked ally's skill can open (official 技能可开启时): SP ready, able to act, not
          // silenced, and a legal target of its own kind — an injured ally for a heal skill, else an enemy in its attack
          // or skill range (or one it blocks; the owner's test of 2026-11-03: 「没敌人不会放」). Then ASPD + buff_duration
          // and a cast window: the MANUAL skill behaves like an AUTO one meanwhile (「期间技能变为自动开启」).
          const canOpen = (b, a) => {
            const sk = a.skill;
            if (!sk || sk.noSkill || sk.kind === 'passive' || sk.active) return false;
            if (!sk.ready || !a.canAct || a.s.flags.silence) return false;
            if (sk.healSkill) return b.injuredAlliesInKeys(a.rangeKeys, a).length > 0;
            return !!a.blockedBy || enemyInRange(b, a);
          };
          const t1Trigger = () => {
            giveSp(unit, num(t1.sp, 2), 'talent');
            const hurt = battle.alliesInGrid(unit).filter((x) => x.alive && x.hpRatio < 1).sort((x, y) => x.hpRatio - y.hpRatio)[0];
            if (hurt) battle.heal(unit, hurt, unit.s.atk * num(t1.heal_scale, 1), { tags: ['talent'] });
          };
          const fireS2 = (b, a, mark) => {
            b.removeBuff(a, mark);
            b.addBuff(a, { key: 'tocka:s2aspd', duration: num(b2.buff_duration, 15), mods: { aspd: num(b2.attack_speed, 35) } });
            openCastWindow(b, a, num(b2.buff_duration, 15));
            t1Trigger();
          };
          battle.every(0.2, (b) => {
            for (const a of battle.alliesFor(unit)) {
              if (!a.alive) continue;
              const mark = triggerOf(a, unit, S2);
              if (!mark) continue;
              if (!canOpen(b, a)) continue;
              fireS2(b, a, mark);
            }
          }, { owner: unit });
          // PRTS: the S2 mark also triggers when the holder opens (or switches) its skill, not only on the 0.2 s poll.
          battle.on('skillStart', (c) => {
            const a = c.unit;
            const mark = triggerOf(a, unit, S2);
            if (!mark) return;
            // the mark placed by this very cast must not fire on its caster's own skillStart in the same frame
            if (battle.time - num(mark.data?.placedAt, -1) < 1e-9) return;
            fireS2(battle, a, mark);
          }, { owner: unit });
          // PRTS S3: when the holder opens its skill the mark transfers to another ally (a fresh application).
          const s3Next = (b, from) => {
            const ratio = (a) => (a.skill?.spTotal ? (a.skill.sp ?? 0) / a.skill.spTotal : 0);
            return b.alliesInGrid(unit)
              .filter((a) => a !== unit && a !== from && a.kind === 'op' && !triggerOf(a, unit, S3))
              .sort((a, b2) => ratio(b2) - ratio(a))[0] ?? null;
          };
          battle.on('skillStart', (c) => {
            const a = c.unit;
            const mark = triggerOf(a, unit, S3);
            if (!mark) return;
            if (battle.time - num(mark.data?.placedAt, -1) < 1e-9) return;
            battle.removeBuff(a, mark);
            const next = s3Next(battle, a);
            if (next && placeTrigger(battle, unit, next, { kind: S3, placedAt: battle.time })) unit.mem.tockaEmpower = true;
          }, { owner: unit });
          // T1 + the marks' on-hit effects.
          battle.on('damaged', (ctx) => {
            const ally = ctx.target;
            if (!ally?.alive || ally.side !== 'ally') return;
            // Official tocka_s1[trigger]: FilterDamageModifer(`_damageMask: ELEMENT`) + IfNot — element gauge fills and
            // elemental burst damage are no attack on the ally and do not fire the shield.
            if (ctx.type === 'element' || ctx.type === 'elemental') return;
            const mark = triggerOf(ally, unit);
            if (!mark) return;
            if (mark.data?.kind === S2) return; // S2 triggers on the skill becoming able to open, not on damage
            battle.removeBuff(ally, mark);
            const kind = mark.data?.kind;
            if (kind === S1) {
              const gain = unit.s.atk * num(b1.shield_atk_scale, 1.9);
              const life = num(b1.shield_time, 10);
              // PRTS: re-triggering replaces the old shield with the larger of its remaining value and the new one.
              const old = ally.findBuff('tocka:shield');
              const shield = Math.max(gain, old?.shield ?? 0);
              if (old) battle.removeBuff(ally, old);
              battle.addBuff(ally, {
                key: 'tocka:shield', shield, duration: life, visible: true, tags: ['skill'],
                interval: 1,
                onTick: ({ unit: u, buff }) => { if (life > 0) { buff.shield = Math.max(0, (buff.shield || 0) - shield / life); u.markDirty(); } },
              });
              if (ctx.source?.alive && ctx.source.side === 'enemy') battle.applyStatus(ctx.source, 'stun', { duration: num(b1.stun, 3), source: unit });
            }
            // T1 fires, but triggering a mark does not arm T2: only a fresh application does.
            t1Trigger();
          }, { owner: unit });
        },
      }],
    };
  },
};

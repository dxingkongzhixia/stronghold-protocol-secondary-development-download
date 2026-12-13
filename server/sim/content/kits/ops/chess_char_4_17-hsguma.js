// server/sim/content/kits/ops/chess_char_4_17-hsguma.js — 星熊 (char_136_hsguma) kit, tier 4.
// Conventions of the tier-4 kits: ../shared/tier4.js; kit contract and rules: ../README.md.

import { AURA, num, tbb, whileDeployed, pulse, toggleBuff, isSel, alt, withDefaults } from '../shared/tier4.js';
import { byEnemyAttack } from '../shared/tier1.js';
import { absoluteRangeKeys } from '../../../targeting.js';

// ChannelingMeleeAttack triggerDelta (the skill's client ability): the blackboard has no atk_scale, so each step is
// 100 % of her current ATK, the first one a second after the cast [ASSUMED] — the same cadence as 煌 S3 / 莫斯提马 S2.
const S3_INTERVAL = 1;
// 前方一格, authored facing RIGHT. Her 1-1 grid also contains her own tile; the skill text does not. Ground only: a
// protector's physical melee cannot hit flyers, and the client stores no selector.
const SAW_FRONT = [[0, 1]];

function sawTargets(battle, unit) {
  const keys = absoluteRangeKeys(SAW_FRONT, unit.tileR, unit.tileC, unit.dir, 0);
  return battle.enemiesInKeys(keys, unit, { canHitFly: false });
}

export default withDefaults({
  // ===== 星熊 (protector) S2 荆棘 (passive) — DEF +13 %, answers every enemy damage instance with 65 % ATK phys on its source; talents
  //       S1 战意 (TAKE_DAMAGE: DEF/ATK up); S3 力之锯 (ATK/DEF up; every 1 s, 100 % ATK phys to ground enemies on
  //       the one tile in front — the channel replaces her attacks); module PRO-X (护身符): DEF +20 % while blocking
  chess_char_4_17_a: (bb, chess, def) => {
    const t0 = tbb(def, 0), t1 = tbb(def, 1);
    const tb = def.traitBb || {};
    const S2 = isSel(def, 'skchr_hsguma_2');
    return {
      skills: alt(def, {
        skchr_hsguma_1: () => ({ kind: 'duration', mods: { defPct: num(bb.def), atkPct: num(bb.atk) } }),
        skchr_hsguma_3: () => ({
          kind: 'duration',
          mods: { atkPct: num(bb.atk), defPct: num(bb.def) },
          // The channel is the attack (ChannelingMeleeAttack): no ordinary attacks while it runs.
          attack: { noAttack: true },
          onStart({ battle, unit }) {
            unit.mem.hsgumaSaw = { acc: 0 };
            battle.fx('overclock', { x: unit.x, y: unit.y, id: unit.id });
          },
          onTick({ battle, unit, dt }) {
            const s = unit.mem.hsgumaSaw;
            if (!s) return;
            s.acc += dt;
            while (s.acc + 1e-9 >= S3_INTERVAL) {
              s.acc -= S3_INTERVAL;
              for (const e of sawTargets(battle, unit)) {
                if (!e.alive) continue;
                battle.fx('strike', { x: e.x, y: e.y, id: unit.id, skill: 'hsguma:s3' });
                battle.dealDamage(unit, e, { amount: unit.s.atk, type: 'phys', isSkill: true, tags: ['skill', 'hsguma:s3'] });
              }
            }
          },
          onEnd({ unit }) { unit.mem.hsgumaSaw = null; },
        }),
      }),
      skill: { kind: 'passive', mods: { defPct: num(bb.def) } },
      talents: [
        { install(battle, unit) { // 战术装甲: 25 % 伤害抵挡 — negates an enemy phys/arts damage instance ("抵挡一次物理或法术伤害")
          battle.on('hit', (c) => { // 抵挡 is target-side: a 无来源 burst (source null) counts via the enemy credited with it
            const src = c.source || c.credit;
            if (c.target !== unit || !src || src.side !== 'enemy' || c.dmg.cancel || (c.dmg.type !== 'phys' && c.dmg.type !== 'arts')) return;
            if (battle.rng.chance(num(t0.prob, 0.25))) { c.dmg.cancel = true; battle.fx('block', { x: unit.x, y: unit.y, id: unit.id }); }
          }, { owner: unit });
        } },
        { install(battle, unit) { // 特种作战策略: 重装 allies DEF +6 %
          whileDeployed(battle, unit, AURA, () => { for (const a of battle.allies(unit.ownerId)) if (a.def?.profession === 'TANK') pulse(battle, a, 'hsguma:def', { defPct: num(t1.def, 0.06) }); });
        } },
      ],
      install(battle, unit) {
        const bd = num(tb.def, 0); // module PRO-X: 阻挡敌人时防御力+20%
        if (bd) whileDeployed(battle, unit, 0.1, () => toggleBuff(battle, unit, 'hsguma:module', unit.blocking.length > 0, { defPct: bd }));
        if (!S2) return;
        battle.on('damaged', (c) => {
          const src = c.source;
          // 荆棘 = the official inverse_damage: every enemy damage instance, not its attacks only (tier1 byEnemyAttack)
          if (c.target !== unit || !unit.alive || !byEnemyAttack(c) || !src.alive) return;
          battle.dealDamage(unit, src, { amount: unit.s.atk * num(bb.atk_scale, 0.65), type: 'phys', canDodge: false, isSkill: true, tags: ['counter'] });
          battle.fx('thorns', { x: unit.x, y: unit.y, id: unit.id });
        }, { owner: unit });
      },
    };
  },
});

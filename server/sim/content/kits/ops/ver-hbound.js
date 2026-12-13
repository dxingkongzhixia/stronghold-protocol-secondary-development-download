// server/sim/content/kits/ops/ver-hbound.js — 旅骨 (char_4232_hbound), a version kit keyed by charId
// (kits/index.js VERSION_KIT_FILES). S1 is an alchemy unit for 9 s: ground enemies within 1.5 tiles move 40 %
// slower and take 60 % of ATK as arts damage a second. S2 lasts 32 s: within 2.0 tiles every ground enemy takes
// 17 % of ATK a second; heavy enemies (massLevel >= 3) move 70 % slower and take an extra 150 %. The talent lowers
// ground enemies' physical/arts hit rate in the cloud by 10 % (15 % for heavy enemies) and, like the cloud itself,
// keeps working after 旅骨 leaves the field (PRTS: the alchemy unit is the source).
import { hypot } from '../../../detmath.js';
import { enemiesInGrid, num } from '../shared/tier1.js';
import { kitSkills } from '../shared/version.js';

const S1 = 'skchr_hbound_1';
const S2 = 'skchr_hbound_2';

let cloudSeq = 0;

function placeCloud(battle, unit, x, y, {
  dur, radius, atk, scale, heavyExtra, slow, heavySlow, hitDown, heavyHitDown, heavyMass, fxSkill,
}) {
  const until = battle.time + dur;
  const id = ++cloudSeq;
  const slowKey = `hbound:slow:${id}`;
  battle.every(1, (b, sc) => {
    if (b.time > until + 1e-9) { sc.cancel(); return; }
    for (const e of b.enemies) {
      if (!e.alive || e.side !== 'enemy' || e.isFlying) continue;
      if (hypot(e.x - x, e.y - y) > radius) continue;
      const heavy = (e.s.massLevel ?? 0) >= heavyMass;
      const dmgScale = scale + (heavy ? heavyExtra : 0);
      if (dmgScale > 0) {
        b.fx('strike', { x: e.x, y: e.y, id: unit.id, skill: fxSkill });
        b.dealDamage(unit, e, {
          amount: atk * dmgScale, type: 'arts', isSkill: true, canDodge: false,
          tags: ['skill', 'alchemy', 'dot'],
        });
      }
      const slowV = heavy ? heavySlow : slow;
      if (slowV < 0) {
        b.addBuff(e, {
          key: slowKey, duration: 1.2, refresh: 'replace', source: unit, visible: true,
          mods: { moveMul: Math.max(0.05, 1 + slowV) },
        });
      } else {
        b.removeBuff(e, slowKey);
      }
      // The talent's hit-rate cut does not stack across alchemy units: keep the strongest reduction.
      const cur = e.findBuff('hbound:hit');
      const prev = cur ? Math.max(0, -(cur.mods?.hitRatePhys ?? 0)) : 0;
      const best = Math.max(prev, heavy ? heavyHitDown : hitDown);
      b.addBuff(e, {
        key: 'hbound:hit', duration: 1.2, refresh: 'replace', source: unit, visible: true,
        mods: { hitRatePhys: -best, hitRateArts: -best },
      });
    }
  }, { owner: unit });
}

function hbound(_bb, chess, def) {
  const t0 = chess?.talents?.[0]?.bb ?? {};
  const hitDown = Math.abs(num(t0.hitrate, 0.1));
  const heavyHitDown = Math.abs(num(t0.heavy_hitrate, 0.15));
  const heavyMass = num(t0.value, 3);
  const b1 = chess?.skills?.find((s) => s.skillId === S1)?.bb ?? {};
  const pickTarget = (battle, unit) => enemiesInGrid(battle, unit, null, { n: 1, groundOnly: true })[0]
    ?? enemiesInGrid(battle, unit, null, { n: 1 })[0];
  const cast = (battle, unit, sbb, s2) => {
    const target = pickTarget(battle, unit);
    if (!target) return;
    placeCloud(battle, unit, target.x, target.y, {
      dur: num(sbb.projectile_delay_time, s2 ? 32 : 9),
      radius: num(sbb.projectile_range, s2 ? 2 : 1.5),
      atk: unit.s.atk,
      scale: num(sbb.atk_scale, s2 ? 0.17 : 0.6),
      heavyExtra: s2 ? num(sbb.heavy_atk_scale, 1.5) : 0,
      slow: s2 ? 0 : num(sbb.move_speed, -0.4),
      heavySlow: s2 ? num(sbb.move_speed, -0.7) : num(sbb.move_speed, -0.4),
      hitDown, heavyHitDown, heavyMass,
      fxSkill: s2 ? 'hbound:s2' : 'hbound:s1',
    });
    battle.fx('alchemy', { x: target.x, y: target.y, id: unit.id });
  };
  const { skills, skill } = kitSkills(chess, def, (id, rec, sbb) => {
    if (id === S2) return { kind: 'instant', onStart: ({ battle, unit }) => cast(battle, unit, sbb, true) };
    return { kind: 'instant', onStart: ({ battle, unit }) => cast(battle, unit, b1, false) };
  });
  return { skills, skill };
}

export default { char_4232_hbound: hbound };

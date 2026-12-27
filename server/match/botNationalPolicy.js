// National-route procurement policy (adapted from Stronghold-RL trackm/routebots.mjs): legacy's buy loop with a
// policy object that gathers all live members of the chosen nation P toward tier 2, adds a secondary class bond S,
// and sets the legacy focus bond to P. Used by the act2 teacher collector and as a rule fallback; the live AlphaArk
// seat still chooses its economy actions with the attention net.
import { NATION_ORDER, PAIRS, ensureNationalPlan } from './nationalPlan.js';

const bondsOf = (gd, id) => gd.chess(id)?.bonds || [];
const T2of = (gd, P) => gd.bond(P)?.thresholds?.[1] ?? gd.bond(P)?.thresholds?.[0] ?? 3;
const thOf = (gd, S) => { const t = gd.bond(S)?.thresholds || [2]; return t[Math.min(1, t.length - 1)]; };
const offOf = (m, gd) => new Set([...(m.disabledBonds || []), ...(m.staticInactiveBonds || []), ...(gd.modeInactiveBonds || [])]);

function held(gd, ps) {
  const normal = new Map(), elites = new Set();
  for (const p of ps.allChess()) {
    const b = gd.baseIdOf(p.id);
    if (gd.isGolden(p.id)) elites.add(b);
    else normal.set(b, (normal.get(b) || 0) + 1);
  }
  return { normal, elites, has: (b) => normal.has(b) || elites.has(b) };
}
function distinctOf(gd, ps, bond) {
  if (!bond) return 0;
  const h = held(gd, ps);
  let n = 0;
  for (const b of new Set([...h.normal.keys(), ...h.elites])) if (bondsOf(gd, b).includes(bond)) n++;
  return n;
}

/** Pick P/S/band once and install the legacy focus hint; returns the seat's plan. */
export function natSetup(m, ps, forced = null) {
  if (ps._natPlan) return ps._natPlan;
  const plan = ensureNationalPlan(m, ps);
  const gd = ps.gd || m.gd;
  if (forced && NATION_ORDER.includes(forced) && !offOf(m, gd).has(forced)) plan.P = forced;
  ps._nat = plan;
  if (plan.P) {
    ps._nat.T2 = T2of(gd, plan.P);
    ps._nat.thS = plan.S ? thOf(gd, plan.S) : 0;
    const members = gd.bond(plan.P)?.visibleMembers || [];
    ps._nat.lowTier = members.filter((id) => gd.tierOf(id) <= 4 && (m.pool?.has?.(id) ?? true)).length >= ps._nat.T2;
    try { ps._envPlanBonds = [{ id: plan.P, priority: 1 }]; } catch { /* optional hint */ }
  }
  return plan;
}

function natTarget(m, ps, id) {
  const gd = ps.gd || m.gd, N = ps._nat;
  if (!N?.P) return null;
  const base = gd.baseIdOf(id), bs = bondsOf(gd, base);
  if (bs.includes(N.P)) return { base, bond: N.P, elite: true, stage: gd.tierOf(base), copies: gd.mergeCount(base) || 3 };
  if (N.S && bs.includes(N.S) && (distinctOf(gd, ps, N.S) < N.thS || held(gd, ps).has(base))) {
    return { base, bond: N.S, elite: true, stage: gd.tierOf(base), copies: gd.mergeCount(base) || 3 };
  }
  return null;
}

export const NAT_POLICY = Object.freeze({
  trade: true, spendDown: true,
  target: natTarget,
  core(m, ps, id) { const t = natTarget(m, ps, id); return !!t && t.stage <= ps.shop.level; },
  buyBonus(m, ps, id) {
    const gd = ps.gd || m.gd, N = ps._nat;
    if (!N?.P) return 0;
    const rec = gd.chess(id);
    if (!rec) return 0;
    const base = gd.baseIdOf(id), h = held(gd, ps), n = h.normal.get(base) || 0;
    if (!rec.isGolden && h.elites.has(base)) return -160;
    const bs = bondsOf(gd, base);
    if (bs.includes(N.P)) {
      if (!h.has(base)) { const d = distinctOf(gd, ps, N.P); return d + 1 >= N.T2 ? 95 : d < N.T2 ? 70 : 10; }
      return n >= 2 ? 25 : 8;
    }
    if (N.S && bs.includes(N.S) && !h.has(base) && distinctOf(gd, ps, N.S) < N.thS) return 30;
    return 0;
  },
  canLevel(m, ps) {
    const gd = ps.gd || m.gd, N = ps._nat, lv = ps.shop.level, r = m.round;
    if (lv >= gd.maxShopLevel || ps.funds < Math.max(0, ps.shop.upgradePrice)) return false;
    if (ps.shop.upgradePrice <= 0) return true;
    const t2 = N?.P && distinctOf(gd, ps, N.P) >= N.T2;
    const want = lv < 2 ? r >= 3 : lv < 3 ? r >= 5 : lv < 4 ? r >= 7
      : lv < 5 ? (N?.lowTier ? (t2 ? r >= 9 : r >= 11) : r >= 9) : (t2 ? r >= 11 : r >= 12);
    return want;
  },
  searchTargets(m, ps) {
    const gd = ps.gd || m.gd, N = ps._nat;
    if (!N?.P) return [];
    const h = held(gd, ps), out = [];
    if (distinctOf(gd, ps, N.P) < N.T2) {
      for (const b of gd.bond(N.P)?.visibleMembers || []) {
        if (!h.has(b) && gd.tierOf(b) <= ps.shop.level && (ps.poolOf?.(b) || m.pool)?.left?.(b) > 0) out.push({ base: b });
      }
    }
    return out;
  },
});

export { NATION_ORDER, PAIRS };

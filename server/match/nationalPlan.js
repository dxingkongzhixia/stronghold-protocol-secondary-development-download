// National-plan strategy selection for act2 (盟约). The value order and secondary pairs come from the community
// route study (Stronghold-RL trackm/routebots.mjs / recipes-M.json); the opening band follows the plan's nation.
//
// The plan is fixed for the seat's match: P is the first live nation bond no living teammate has reserved, S is the
// first live community pair for P. This module is pure apart from caching the result on `ps._natPlan`; it never draws
// random numbers and never changes match state.
export const NATION_ORDER = Object.freeze([
  'lateranoShip', 'victoriaShip', 'kjeragShip', 'kazimierzShip',
  'yanShip', 'sargonShip', 'siracusaShip', 'egirShip',
]);

export const PAIRS = Object.freeze({
  lateranoShip: ['preciShip', 'skillfulShip'],
  sargonShip: ['preciShip', 'swiftShip', 'skillfulShip'],
  victoriaShip: ['arcaneShip', 'preciShip'],
  siracusaShip: ['arcaneShip', 'swiftShip'],
  yanShip: ['arcaneShip', 'preciShip'],
  kjeragShip: ['arcaneShip', 'preciShip', 'skillfulShip'],
  kazimierzShip: ['raidShip', 'indomShip', 'steadShip'],
  egirShip: ['raidShip', 'indomShip'],
});

// Stronghold-RL's ABYSS band table puts ioleta, amedic and amiya ahead of the rest. Used only when the plan's own
// national band is not available (for example a teammate took it, or P is missing from the mode's bond list).
const FALLBACK_BANDS = Object.freeze(['band_ioleta', 'band_amedic', 'band_amiya', 'band_bldsk']);

const has = (setOrArray, x) => (setOrArray instanceof Set ? setOrArray.has(x) : Array.isArray(setOrArray) ? setOrArray.includes(x) : false);

function aliveOthers(m, ps) {
  try {
    if (typeof m.alivePlayers === 'function') return m.alivePlayers().filter((q) => q && q !== ps && q.alive !== false);
  } catch { /* fall through */ }
  if (m.players && typeof m.players.values === 'function') return [...m.players.values()].filter((q) => q && q !== ps && q.alive !== false);
  return (m.order || []).filter((q) => q && q !== ps && q.alive !== false);
}

function planOff(m, gd) {
  const out = new Set();
  for (const src of [m.disabledBonds, m.staticInactiveBonds, gd.modeInactiveBonds]) {
    if (src instanceof Set) for (const x of src) out.add(x);
    else if (Array.isArray(src)) for (const x of src) out.add(x);
  }
  return out;
}

function bondLive(m, gd, bond) {
  const rec = gd.bond?.(bond);
  if (!rec) return false;
  if (m.pool && m.pool.entries instanceof Map) {
    for (const [id, e] of m.pool.entries) {
      if (e && e.left > 0 && (gd.chess(id)?.bonds || []).includes(bond)) return true;
    }
    return false;
  }
  const banned = m.bannedChess instanceof Set ? m.bannedChess : new Set(m.bannedChess || []);
  return (gd.visibleChess || []).some((id) => !banned.has(id) && (gd.chess(id)?.bonds || []).includes(bond));
}

/** Pick the seat's national-plan (P, S) and opening band; returns { P, S, band }. */
export function chooseNationalPlan(m, ps) {
  const gd = ps?.gd || m.gd;
  const off = planOff(m, gd);
  const usedP = new Set(), reserved = new Set();
  for (const q of aliveOthers(m, ps)) {
    if (q._natPlan?.P) { usedP.add(q._natPlan.P); reserved.add(q._natPlan.P); }
    if (q.bandId && typeof gd.bandBondIds === 'function') {
      for (const b of gd.bandBondIds(q.bandId)) reserved.add(b);
    }
  }
  const bondIds = Array.isArray(gd.bondIds) ? gd.bondIds : (gd.bondIds ? [...gd.bondIds] : []);
  const known = new Set(bondIds);
  const P = NATION_ORDER.find((b) => known.has(b) && !off.has(b) && !reserved.has(b) && !usedP.has(b) && bondLive(m, gd, b)) || null;
  const S = P ? ((PAIRS[P] || []).find((b) => known.has(b) && !off.has(b)) || null) : null;

  const ids = typeof gd.bandIds === 'function' ? gd.bandIds() : [];
  const available = (id) => ids.includes(id) && (typeof gd.bandAllowed !== 'function' || gd.bandAllowed(id)) && !(typeof m.bandTaken === 'function' && m.bandTaken(id, ps?.playerId));
  let band = P
    ? ids.find((id) => available(id) && (gd.bandBondIds?.(id) || []).includes(P)) || null
    : null;
  if (!band) {
    for (const id of FALLBACK_BANDS) {
      if (!available(id)) continue;
      if ((gd.bandBondIds?.(id) || []).some((b) => off.has(b))) continue;
      band = id; break;
    }
  }
  if (!band) {
    const rest = ids.filter((id) => available(id) && !(gd.bandBondIds?.(id) || []).some((b) => off.has(b)))
      .sort((a, b) => ((gd.startLp?.(b) || 0) - (gd.startLp?.(a) || 0)));
    band = rest[0] || null;
  }
  return { P, S, band };
}

/** Return the cached plan, choosing and installing it (with the legacy focus hint) on first use. */
export function ensureNationalPlan(m, ps) {
  if (ps._natPlan) return ps._natPlan;
  const plan = chooseNationalPlan(m, ps);
  ps._natPlan = plan;
  if (plan.P) {
    try { ps._envPlanBonds = [{ id: plan.P, priority: 1 }]; } catch { /* optional legacy hint */ }
  }
  return plan;
}

/** Whether a data set carries the nation bond vocabulary (act2); regulation versions leave plan features off. */
export function nationalPlanData(gd) {
  if (!gd) return false;
  const has = (b) => (typeof gd.bond === 'function' ? !!gd.bond(b) : !!(gd.bonds && typeof gd.bonds === 'object' && gd.bonds[b]));
  return NATION_ORDER.every(has);
}

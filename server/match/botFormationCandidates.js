// [ASSUMED] Whole-layout contact heuristics derived from #452 and the #690 follow-up.
// Inputs are current routes, legal placements and resolved attack ranges; no map IDs or taught coordinates.
// This scores geometry, not survival or skill timing. The caller must compare candidates in real rehearsal.
const attacks = unit => !unit.heal && unit.rec?.attackKind !== 'none' && unit.dps > 0;
const blocks = unit => (unit.rec?.stats?.blockCnt ?? unit.block ?? 0) > 0;

export function formationRelations(model, units) {
  const n = units.length, nr = model.routes.length;
  const contacts = new Array(n);
  const active = new Array(n);
  const healed = new Array(n);
  const isAttack = new Array(n), isBlock = new Array(n);
  const healers = [], groundAttackers = [];
  const held = [], air = [];
  for (let i = 0; i < n; i++) {
    contacts[i] = new Array(nr).fill(null);
    active[i] = false;
    const u = units[i];
    isAttack[i] = attacks(u);
    isBlock[i] = blocks(u);
    if (u.heal) healers.push(u);
    if (isAttack[i] && u.ground) groundAttackers.push(u);
  }
  // A unit is healed when another healer covers its tile (healers taken once for all units).
  for (let i = 0; i < n; i++) {
    const u = units[i];
    let ok = false;
    for (let j = 0; j < healers.length; j++) {
      const h = healers[j];
      if (h !== u && h.cover.has(u.key)) { ok = true; break; }
    }
    healed[i] = ok;
  }
  let missing = 0, exposure = 0;
  for (let ri = 0; ri < nr; ri++) {
    const route = model.routes[ri];
    const fronts = [];
    if (!route.fly) {
      for (let i = 0; i < n; i++) {
        if (!isBlock[i]) continue;
        const at = route.tiles.indexOf(units[i].key);
        if (at >= 0) fronts.push({ u: units[i], i, at });
      }
    }
    held.push(fronts.length > 0);
    for (let f = 0; f < fronts.length; f++) {
      const front = fronts[f];
      const previous = route.tiles[Math.max(0, front.at - 1)];
      let supported = false;
      for (let a = 0; a < groundAttackers.length; a++) {
        const attacker = groundAttackers[a];
        if (attacker !== front.u && attacker.cover.has(front.u.key) && attacker.cover.has(previous)) { supported = true; break; }
      }
      contacts[front.i][ri] = supported;
      if (!supported) missing++;
    }
    let first = route.tiles.length - 1;
    for (let f = 0; f < fronts.length; f++) if (fronts[f].at < first) first = fronts[f].at;
    // [ASSUMED] A blocked enemy lingers on its incoming contact tile longer than a traversed tile.
    const contact = fronts.length ? route.tiles[Math.max(0, first - 1)] : null;
    const routeN = route.n || 1;
    let airDps = 0;
    for (let i = 0; i < n; i++) {
      const u = units[i];
      if (!isAttack[i] || (route.fly ? !u.air : !u.ground)) continue;
      let tiles = 0;
      for (let t = 0; t <= first; t++) if (u.cover.has(route.tiles[t])) tiles++;
      if (contact && u.cover.has(contact)) tiles += 3;
      if (tiles) active[i] = true;
      exposure += routeN * u.dps * tiles;
      if (route.fly) airDps += u.dps * tiles;
    }
    air.push(airDps);
  }
  let unused = 0;
  for (let i = 0; i < n; i++) if (isAttack[i] && !active[i]) unused++;
  return { contacts, active, held, air, healed, rank: [-missing, -unused, exposure] };
}

export function preservesFormation(before, after) {
  return before.contacts.every((row, i) => row.every((v, ri) => v !== true || after.contacts[i][ri] !== false))
    && before.active.every((v, i) => !v || after.active[i])
    && before.held.every((v, i) => !v || after.held[i])
    && before.air.every((v, i) => after.air[i] >= v)
    && before.healed.every((v, i) => !v || after.healed[i]);
}

function better(a, b) {
  for (let i = 0; i < a.rank.length; i++) {
    if (Math.abs(a.rank[i] - b.rank[i]) > 1e-9) return a.rank[i] > b.rank[i];
  }
  return false;
}

/**
 * Refine a detached layout with legal options supplied by the production planner. Preserve input order for stable
 * ties and return the original array if nothing improves. No RNG, live board mutations or rehearsal here.
 * `placements(unit)` yields records for the same unit (including in-place rotations) in deterministic order.
 * Pure medics and tokens remain fixed; the production deployment path owns token withdrawal/redeployment.
 */
export function* refineFormationSteps(model, original, placements, { passes = 2 } = {}) {
  if (!Number.isInteger(passes) || passes < 0 || passes > 2) throw new RangeError('Formation passes must be 0..2');
  if (!model?.routes?.length || !original.length || !passes) return original;
  const units = original.slice();
  let changed = false;
  for (let pass = 0; pass < passes; pass++) {
    let improved = false;
    for (let i = 0; i < units.length; i++) {
      const unit = units[i];
      if (unit.kind === 'token' || unit.heal || !attacks(unit)) continue;
      const occupied = new Set(units.filter((_, j) => j !== i).map(u => u.key));
      const before = formationRelations(model, units);
      let best = unit, bestScore = before, tried = 0;
      for (const candidate of placements(unit)) {
        if (candidate.uid !== unit.uid || occupied.has(candidate.key)) continue;
        units[i] = candidate;
        const score = formationRelations(model, units);
        units[i] = unit;
        if (preservesFormation(before, score) && better(score, bestScore)) { best = candidate; bestScore = score; }
        if (++tried % 16 === 0) yield;
      }
      if (best !== unit) { units[i] = best; improved = true; changed = true; }
      yield;
    }
    if (!improved) break;
  }
  return changed ? units : original;
}

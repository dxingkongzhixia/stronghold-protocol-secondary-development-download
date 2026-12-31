// public/js/screens/game/battleView.js — the slice of the local battle runner's state (battle/runner.js `state()`)
// that the match screen reads, and its value equality. screens/game.js selects it from the store with
// `useStore((s) => battleView(s.match.battle, …), sameBattleView)`: the runner publishes a fresh `battle` object (with
// fresh `leaks` / `uniteLeft` / `bondLayers` records) whenever any leak or live bond layer changed, and the screen only
// re-renders when a value it actually shows changed (its own field's leak count, 联防 survivors while 联防 shows them,
// live layers while the bond strip / popups read them, or an identity / status field it branches on).

/** Shallow value equality of two `{ key: number }` records (null / undefined equal only to each other). */
function sameCounts(a, b) {
  if (a === b) return true;
  if (!a || !b) return false;
  const ka = Object.keys(a), kb = Object.keys(b);
  if (ka.length !== kb.length) return false;
  for (const k of ka) if (a[k] !== b[k]) return false;
  return true;
}

/** Value equality of the nested live-layer record `{ playerId: { bondId: layers } }` (fresh inner objects per publish). */
function sameLayers(a, b) {
  if (a === b) return true;
  if (!a || !b) return false;
  const ka = Object.keys(a), kb = Object.keys(b);
  if (ka.length !== kb.length) return false;
  for (const k of ka) {
    const x = a[k], y = b[k];
    if (x === y) continue;
    if (!sameCounts(x, y)) return false;
  }
  return true;
}

/**
 * The fields of `battleState` the match screen consumes, as a small plain object (null without a battle). Everything
 * else the runner publishes is not shown and stays out of the equality:
 *   battleId / loading   resumedWatch (a reload while observing a teammate's battle)
 *   fieldId / done       finishBattle effect, localDone, watched field, strip field, resume
 *   kind / watch / own   localDone, watched-while-dead field, resumedWatch
 *   ownLeaks             the own field's counted leaks (liveLp / round loss) as a number
 *   uniteLeft            the 联防 replica's survivors per leaker (team rows) — kept only while `unite`
 *   bondLayers           live bond layers (strip, popups, detail chips) — kept only while `layers`
 * @param {any} b store `match.battle`
 * @param {{ ownField?: string|null, unite?: boolean, layers?: boolean }} [o] what the current render reads
 */
export function battleView(b, { ownField = null, unite = false, layers = false } = {}) {
  if (!b || typeof b !== 'object') return null;
  const leaks = b.leaks;
  const n = leaks && ownField != null ? Number(leaks[ownField]) : 0;
  return {
    battleId: b.battleId ?? null,
    fieldId: typeof b.fieldId === 'string' ? b.fieldId : null,
    kind: b.kind ?? null,
    loading: !!b.loading,
    own: !!b.own,
    watch: !!b.watch,
    done: !!b.done,
    ownLeaks: Number.isFinite(n) ? n : 0,
    uniteLeft: unite && b.uniteLeft && typeof b.uniteLeft === 'object' ? b.uniteLeft : null,
    bondLayers: layers && b.bondLayers && typeof b.bondLayers === 'object' ? b.bondLayers : null,
  };
}

/** Whether two selected battle views show the same values (useStore's equality for `battleView`). */
export function sameBattleView(a, b) {
  if (a === b) return true;
  if (!a || !b) return false;
  return a.battleId === b.battleId && a.fieldId === b.fieldId && a.kind === b.kind
    && a.loading === b.loading && a.own === b.own && a.watch === b.watch && a.done === b.done
    && a.ownLeaks === b.ownLeaks && sameCounts(a.uniteLeft, b.uniteLeft) && sameLayers(a.bondLayers, b.bondLayers);
}

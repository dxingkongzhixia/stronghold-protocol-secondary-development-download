// render/prepWarm.js — warm the NEXT round's enemy skeletons while the board is still in prep, so the prep → battle
// switch does not start every first-seen model's download + skeleton parse in the middle of the fight.
//
// Why: m.private.nextEnemies already names the round's composition during prep, but the prep board only references the
// player's own models, so `assets.spine` holds no enemy skeleton. A local headless run (real server, solo, two rounds)
// showed `assets.spine.stats()` at `ready 0 / loading 5 / failed 2` two seconds INTO the battle: every enemy model was
// first requested at the switch, drawing the fallback diamond until it arrived. Warming here parses those skeletons in
// prep, while the board is idle, and leaves them in the LRU's idle budget (`SPINE_IDLE_BYTES`), well above a round.
//
// One model per turn (`every`, default 150 ms): parsing five skeletons in one task blocked the prep UI for ~450 ms on
// the same local run; serialised, the long tasks disappear. Nothing is drawn and nothing touches the simulation — the
// plan is display-only and failures are ignored (the battle view's own retry still covers a model that really fails).
//
// Kept out of render/app.js so the orchestration is unit-testable with fake timers (test/render/prep-warm.test.js).

/**
 * The operator Spine ids of the shop offers currently shown (the 5 shop chess slots and any free reward offer):
 * the keys `assets.spineEntry` resolves. `chessOf(id)` looks up a chess record (`data.chess`).
 * @param {any} shop m.private.shop
 * @param {(id: string) => any} chessOf
 * @returns {string[]}
 */
export function shopSpineKeys(shop, chessOf) {
  const out = [];
  const seen = new Set();
  const add = (slots) => {
    for (const s of Array.isArray(slots) ? slots : []) {
      if (!s || s.kind !== 'chess' || typeof s.id !== 'string' || !s.id || s.sold) continue;
      let c;
      try { c = typeof chessOf === 'function' ? chessOf(s.id) : null; } catch { c = null; }
      const id = c?.assets?.spine || c?.charId || '';
      if (id && !seen.has(id)) { seen.add(id); out.push(id); }
    }
  };
  add(shop?.slots);
  add(shop?.rewardOffer?.slots);
  return out;
}

/**
 * Warm `list` (an m.private.nextEnemies preview list) through the asset layer.
 *
 * @param {Array<object>|null} list
 * @param {{
 *   spineEntry?: (id: string) => any,
 *   acquire?: (entry: any) => any,
 *   release?: (entry: any) => void,
 *   schedule?: (fn: () => void, ms: number) => any,
 *   every?: number,
 *   max?: number,
 *   alive?: () => boolean,
 * }} [deps]
 * @returns {number} how many distinct skeletons the plan warmed (0 without a list / entries)
 */
export function warmPreviewSpines(list, deps = {}) {
  const { spineEntry, acquire, release, schedule = (fn, ms) => setTimeout(fn, ms), every = 150, max = 40,
    alive = () => true } = deps;
  if (typeof spineEntry !== 'function' || typeof acquire !== 'function') return 0;
  const keys = [];
  for (const e of Array.isArray(list) ? list : []) {
    const k = e && typeof e.enemyKey === 'string' ? e.enemyKey : '';
    if (k && !keys.includes(k)) keys.push(k);
  }
  if (!keys.length) return 0;
  const seen = new Set();
  const entries = [];
  for (const k of keys.slice(0, max)) {
    let entry;
    try { entry = spineEntry(k); } catch { continue; }
    if (!entry || !entry.skel || seen.has(entry.skel)) continue;
    seen.add(entry.skel);
    entries.push(entry);
  }
  let i = 0;
  const step = () => {
    if (!alive() || i >= entries.length) return;
    const entry = entries[i++];
    try {
      const p = acquire(entry);
      if (p && typeof p.then === 'function') {
        p.then(() => { try { release?.(entry); } catch { /* ignore */ } }, () => {});
      } else {
        try { release?.(entry); } catch { /* ignore */ }
      }
    } catch { /* a failed warm is not the battle's problem: its own view retries */ }
    if (i < entries.length) schedule(step, every);
  };
  step();
  return entries.length;
}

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
 * How long a shop change (refresh / level up / round start) waits before the first offer model is warmed: only long
 * enough for the state flush to settle, not the 350 ms the enemy preview waits (a player can refresh and confirm a
 * buy in well under that — the card's first tap arms it, the second buys).
 */
export const SHOP_WARM_DELAY_MS = 60;
/** Spacing between two offer models' loads: enough that their parses do not land in one task, short enough that the
 * last of five (reward offers included) still starts ~0.3 s after the shop changed (was 150 ms → ~0.95 s with the 350 ms delay). */
export const SHOP_WARM_EVERY_MS = 60;

/**
 * The models the shop offers actually draw, one `{ spine, skin }` per distinct model: the 5 shop chess slots and any
 * free reward offer. A 补位 (stand-in) slot draws the stand-in's model and a 自选 (DIY) slot the pick's — the same record
 * `render/app.js#pieceInfo` / `ui/shopBar.js#ChessCard` choose — and a worn skin (docs/SKINS.md) is another skeleton;
 * warming the plain chess record instead left those purchases cold. `chessOf(id)` looks up the chess record
 * (`data.chess`); `modelOf(id, chess)` returns `{ spine, skin }` for the record actually shown (default: the chess's own).
 * @param {any} shop m.private.shop
 * @param {(id: string) => any} chessOf
 * @param {(id: string, chess: any) => ({ spine?: string, skin?: string|null }|string|null)} [modelOf]
 * @returns {Array<{ spine: string, skin: string|null }>}
 */
export function shopSpineOffers(shop, chessOf, modelOf) {
  const out = [];
  const seen = new Set();
  const add = (slots) => {
    for (const s of Array.isArray(slots) ? slots : []) {
      if (!s || s.kind !== 'chess' || typeof s.id !== 'string' || !s.id || s.sold) continue;
      let c;
      try { c = typeof chessOf === 'function' ? chessOf(s.id) : null; } catch { c = null; }
      let m = null;
      if (c && typeof modelOf === 'function') { try { m = modelOf(s.id, c); } catch { m = null; } }
      const spine = (typeof m === 'string' ? m : m?.spine) || c?.assets?.spine || c?.charId || '';
      if (!spine) continue;
      const skin = typeof m === 'object' && m && typeof m.skin === 'string' && m.skin ? m.skin : null;
      const sig = `${spine}|${skin || ''}`;
      if (seen.has(sig)) continue;
      seen.add(sig);
      out.push({ spine, skin });
    }
  };
  add(shop?.slots);
  add(shop?.rewardOffer?.slots);
  return out;
}

/**
 * The Spine ids the shop offers draw (`shopSpineOffers` without stand-in / DIY / skin resolution).
 * @param {any} shop m.private.shop
 * @param {(id: string) => any} chessOf
 * @returns {string[]}
 */
export function shopSpineKeys(shop, chessOf) {
  return shopSpineOffers(shop, chessOf).map((m) => m.spine);
}

/**
 * Keeps the current shop offers' models warm while the player decides (render/app.js warmShopSpines). The state is a
 * closure so the timing and re-warm rules are unit-testable with fake timers (test/render/prep-warm.test.js):
 *   - a changed offer list (refresh / level up / round start / reward offer) warms after `delay` ms, one model per
 *     `every` ms via warmPreviewSpines' acquire-then-release pattern, and supersedes any pending pass of the old list;
 *   - the same list is not warmed again, except when the Spine LRU has dropped one of its models (a long prep past the
 *     idle budget) and no warm is in flight;
 *   - `dispose()` stops everything (the field view is gone).
 * @param {{
 *   modelsOf: (shop: any) => Array<{ spine: string, skin?: string|null }>,
 *   spineEntry: (id: string, opts?: { skin?: string }) => any,
 *   acquire: (entry: any) => any,
 *   release?: (entry: any) => void,
 *   peek: (entry: any) => any,
 *   schedule?: (fn: () => void, ms: number) => any,
 *   cancel?: (handle: any) => void,
 *   delay?: number,
 *   every?: number,
 *   alive?: () => boolean,
 * }} deps
 * @returns {{ update: (shop: any) => boolean, pending: () => boolean, dispose: () => void }}
 */
export function createShopWarm(deps) {
  const { modelsOf, spineEntry, acquire, release, peek, schedule = (fn, ms) => setTimeout(fn, ms),
    cancel = (h) => clearTimeout(h), delay = SHOP_WARM_DELAY_MS, every = SHOP_WARM_EVERY_MS, alive = () => true } = deps;
  let sig;
  let timer = null;
  let inflight = 0;
  let token = 0;
  let disposed = false;

  const entryOf = (m) => {
    try { return spineEntry(m.spine, m.skin ? { skin: m.skin } : undefined) || null; } catch { return null; }
  };
  const sigOf = (models) => models.map((m) => `${m.spine}${m.skin ? `@${m.skin}` : ''}`).join('|');

  function load(entry) {
    try {
      const p = acquire(entry);
      if (p && typeof p.then === 'function') {
        inflight += 1;
        const done = () => { inflight = Math.max(0, inflight - 1); };
        p.then(() => { done(); try { release?.(entry); } catch { /* ignore */ } }, done);
      } else {
        try { release?.(entry); } catch { /* ignore */ }
      }
    } catch { /* a failed warm is not the purchase's problem: its own view loads / retries */ }
  }

  function step(models, my, at) {
    timer = null;
    if (disposed || my !== token || !alive()) return;
    let next = at;
    while (next < models.length) {
      const entry = entryOf(models[next++]);
      if (!entry || !entry.skel) continue;
      load(entry);
      break;
    }
    if (next < models.length) timer = schedule(() => step(models, my, next), every);
  }

  return {
    /** Warm `shop`'s offers if they changed (or a warmed model was dropped from the LRU). Returns whether a pass started. */
    update(shop) {
      if (disposed) return false;
      let models;
      try { const got = modelsOf(shop); models = Array.isArray(got) ? got : []; } catch { models = []; }
      const next = sigOf(models);
      if (next === sig) {
        if (!models.length || timer != null || inflight > 0) return false;
        const dropped = models.some((m) => { const e = entryOf(m); return !!e && !peek(e); });
        if (!dropped) return false;
      } else {
        sig = next;
        if (timer != null) { cancel(timer); timer = null; }
        token += 1; // a pending step of the previous offer list must not run
        if (!models.length) return false;
      }
      const my = ++token;
      timer = schedule(() => step(models, my, 0), delay);
      return true;
    },
    pending() { return timer != null || inflight > 0; },
    dispose() {
      disposed = true;
      token += 1;
      if (timer != null) { cancel(timer); timer = null; }
    },
  };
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
  const seenKey = new Set();
  for (const e of Array.isArray(list) ? list : []) {
    const k = e && typeof e.enemyKey === 'string' ? e.enemyKey : '';
    const skin = e && typeof e.skin === 'string' && e.skin ? e.skin : null;
    const sig = `${k}|${skin || ''}`;
    if (k && !seenKey.has(sig)) { seenKey.add(sig); keys.push({ k, skin }); }
  }
  if (!keys.length) return 0;
  const seen = new Set();
  const entries = [];
  for (const { k, skin } of keys.slice(0, max)) {
    let entry;
    try { entry = spineEntry(k, skin ? { skin } : undefined); } catch { continue; }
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

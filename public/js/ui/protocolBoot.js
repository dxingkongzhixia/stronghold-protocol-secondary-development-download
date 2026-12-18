// Battle entry loading screen (`协议启动！ / STRONGHOLD PROTOCOL / 正在连接…`) shown over the
// BATTLE_CHECK step. Rebuilt from the official 规程 `autochess_battle_ready_state` prefab:
// top-left name cards for the players, top-right leader + 特训敌人 list, centre terrain / ring /
// Rhodes Island schematic, bottom-left chibi operator Spines, bottom-right leader enemy Spine,
// and the title / parallelogram plaque / connect readout under it.
//
// The chibi operators prefer an account's chosen skin (spine skin) and, when an account/player has
// no chosen outfit, take a deterministic random operator from that player's activated bonds.
import { useEffect, useRef } from '../../vendor/hooks.module.js';
import { html } from './components.js';
import { PlayerAvatar } from './gameComponents.js';
import { uiUrl, factionIconUrl, enemyIconUrl } from './assetUrls.js';
import { data } from '../data.js';
import { ensurePixi } from '../render/app/pixi.js';
import { useStore } from '../store.js';
import { skinsStore, skinHasModel } from './skins.js';
import { t } from '../../../shared/i18n.js';

export const BOOT_LEAVE_MS = 350;
export const BOOT_STAGE_W = 1920;
export const BOOT_STAGE_H = 1080;
const BATTLE = '/assets/ui/battleReady/';
const OUTER = '/assets/local/ui/outer/';

/** Every image the loading screen draws (scene + card decorations). */
export const BOOT_ART = Object.freeze([
  `${BATTLE}bg_mountain1.png`,
  `${BATTLE}bg_mountain2.png`,
  `${BATTLE}bg_terrain.png`,
  `${BATTLE}bg_ring.png`,
  `${BATTLE}rhodes_hd.png`,
  `${BATTLE}rhodes_white.png`,
  `${BATTLE}rhodes_outline_hd.png`,
  `${OUTER}card_deco_left.png`,
  `${OUTER}card_deco_right.png`,
  `${OUTER}connecting_bg.png`,
  `${OUTER}bg_deco1.png`,
  `${OUTER}bg_deco2.png`,
  `${OUTER}bg_deco3.png`,
  `${OUTER}bg_ring_slice.png`,
  `${OUTER}title_deco.png`,
  `${OUTER}point.png`,
]);

let bootArt = null;
const bootArtWaiters = new Set();

/** True once the early image preload has settled (used by game.js to raise the screen in time). */
export function bootArtReady() {
  return bootArt === true;
}

/** Run `fn` once the early image preload has settled (immediately if it already has). Returns an unsubscribe. */
export function onBootArtReady(fn) {
  if (typeof fn !== 'function') return () => {};
  if (bootArt === true) {
    fn();
    return () => {};
  }
  bootArtWaiters.add(fn);
  return () => { bootArtWaiters.delete(fn); };
}

/** Preload the scene pieces once (band draft / game boot call this while gd.ready). */
export function preloadBootArt() {
  if (bootArt !== null || typeof Image !== 'function') {
    if (typeof Image !== 'function') bootArt = true;
    return;
  }
  bootArt = false;
  try {
    if (typeof data.load === 'function' && !data.get('local')) {
      Promise.resolve(data.load('local')).catch(() => {});
    }
  } catch { /* ignore */ }
  let left = BOOT_ART.length;
  const done = () => {
    left -= 1;
    if (left <= 0 && bootArt !== true) {
      bootArt = true;
      for (const fn of [...bootArtWaiters]) {
        try { fn(); } catch { /* a listener must not block the preload */ }
      }
      bootArtWaiters.clear();
    }
  };
  for (const src of BOOT_ART) {
    const img = new Image();
    img.onload = done;
    img.onerror = done;
    img.src = src;
  }
}

// ---- background Spine warming (host room created / match data arrives) --------------------------
const bootWarmDone = new Set();
const bootWarmPending = new Map();

function bootWarmEntries(pub, players, myId, assetsMod, local, assets) {
  const spineFn = assetsMod.spineEntry;
  const out = [];
  const push = (entry) => { if (entry && typeof entry.skel === 'string' && entry.skel) out.push(entry); };
  const safeSpine = (id) => {
    try { return spineFn(assets, id, local ? { local } : undefined); } catch { return null; }
  };
  if (pub && Array.isArray(players) && players.length) {
    let localSkins;
    try { localSkins = skinsStore.get()?.skins || null; } catch { localSkins = null; }
    try {
      for (const c of selectBootChibis(players, { myId, pub, assets, local, localSkins, spine: spineFn })) {
        push(c?.entry);
        if (c?.charId) push(spineOf(assets, c.charId, null, local, spineFn));
      }
    } catch { /* ignore */ }
    try { push(bootBossEntry(pub, assets, local, spineFn)?.entry); } catch { /* ignore */ }
    try { for (const m of bootMinions(pub, assets, local, spineFn)) push(m?.entry); } catch { /* ignore */ }
    return out;
  }
  // Before the match public state arrives: warm a small representative pool of minions, bosses
  // and operators so entering the first battle screen hits PIXI's loaded Spine cache.
  const factionTypes = data.get('factions')?.types || {};
  let minions = 0;
  for (const type of Object.keys(factionTypes).sort()) {
    if (minions >= 4) break;
    const pool = Array.isArray(factionTypes[type]?.pool) ? factionTypes[type].pool : [];
    for (const key of pool.slice(0, 4)) {
      const entry = safeSpine(key);
      if (entry && typeof entry.skel === 'string' && entry.skel) { push(entry); minions += 1; break; }
    }
  }
  const bossMap = data.get('bosses') || {};
  const bossList = Array.isArray(bossMap) ? bossMap : Object.values(bossMap);
  const seenBoss = new Set();
  let bosses = 0;
  for (const boss of bossList) {
    if (bosses >= 2) break;
    if (!boss?.enemyKey || seenBoss.has(boss.enemyKey)) continue;
    seenBoss.add(boss.enemyKey);
    const entry = safeSpine(boss.enemyKey);
    if (entry && typeof entry.skel === 'string' && entry.skel) { push(entry); bosses += 1; }
  }
  const chessData = data.get('chess') || {};
  const all = Array.isArray(chessData) ? chessData : Object.values(chessData);
  const seenChar = new Set();
  let chibis = 0;
  for (const rec of all) {
    if (chibis >= 4) break;
    const charId = rec?.charId;
    if (!charId || seenChar.has(charId) || rec.visible === false || rec.isGolden) continue;
    const entry = spineOf(assets, charId, null, local, spineFn);
    if (entry) { seenChar.add(charId); push(entry); chibis += 1; }
  }
  if (!chibis) {
    for (const charId of Object.keys(assets?.chars || {}).sort()) {
      if (chibis >= 4) break;
      const entry = spineOf(assets, charId, null, local, spineFn);
      if (entry) { push(entry); chibis += 1; }
    }
  }
  return out;
}

function bootWarmRun(assetsMod, entries) {
  const list = entries.filter((e) => e && typeof e.skel === 'string' && e.skel);
  let next = 0;
  const worker = async () => {
    while (next < list.length) {
      const entry = list[next];
      next += 1;
      const key = entry.skel;
      if (bootWarmDone.has(key)) continue;
      let p = bootWarmPending.get(key);
      if (!p) {
        p = Promise.resolve().then(() => assetsMod.loadSpineData(entry))
          .then(() => { bootWarmDone.add(key); return true; }, () => { bootWarmDone.add(key); return false; })
          .finally(() => { bootWarmPending.delete(key); });
        bootWarmPending.set(key, p);
      }
      await p;
    }
  };
  return Promise.all([worker(), worker()]).then(() => true, () => true);
}

/**
 * Best-effort background warm-up of the loading screen's Spine models. Called after the host
 * creates a room (generic pool) and again once match data arrives (the real picks). Never blocks
 * and never throws; PIXI caches loaded skeletons so ProtocolBoot's own load resolves immediately.
 */
export function warmBootSpines(pub = null, players = null, myId = null) {
  if (typeof document === 'undefined') return Promise.resolve(false);
  return (async () => {
    try {
      const assetsMod = await import('../assets.js');
      if (!pub) {
        for (const key of ['assets', 'chess', 'bonds', 'bosses', 'factions', 'local']) {
          if (!data.get(key) && typeof data.load === 'function') {
            try { await data.load(key); } catch { /* ignore */ }
          }
        }
      }
      let local = data.get('local') || null;
      if (!local && typeof data.load === 'function') {
        try { await data.load('local'); local = data.get('local') || null; } catch { /* ignore */ }
      }
      const entries = bootWarmEntries(pub, players, myId, assetsMod, local, data.get('assets') || {});
      if (!entries.length) return false;
      await ensurePixi();
      return await bootWarmRun(assetsMod, entries);
    } catch {
      return false;
    }
  })();
}

/** The old layout helper stays exported for compatibility with earlier callers/tests. */
export function bootLayout(n) {
  const count = Math.max(1, Math.min(6, n | 0));
  const solo = count <= 1;
  return Array.from({ length: count }, (_, i) => {
    const left = i % 2 === 0;
    const row = solo ? 0 : Math.floor(i / 2);
    return {
      side: left ? 'l' : 'r',
      x: solo ? 703 : (left ? 172 : 1233),
      y: solo ? 645 : 414 + row * 166 - (count > 4 ? 83 : 0),
    };
  });
}

function Art({ k, class: cls, mask = false }) {
  const src = /^(\/|https?:|data:)/.test(k) ? k : uiUrl(data.get('assets'), k);
  if (!src) return null;
  if (mask) return html`<i class=${cls} style=${`--src:url("${src}")`}></i>`;
  return html`<img class=${cls} src=${src} alt="" draggable="false" />`;
}

function hash32(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

function lookupBoss(bosses, id) {
  if (!bosses || !id) return null;
  if (Array.isArray(bosses)) return bosses.find((b) => b && b.bossId === id) || null;
  return bosses[id] || null;
}

function lookupChess(chess, id) {
  if (!chess || !id) return null;
  if (Array.isArray(chess)) return chess.find((c) => c && c.chessId === id) || null;
  return chess[id] || null;
}

function lookupBond(bonds, id) {
  if (!bonds || !id) return null;
  if (Array.isArray(bonds)) return bonds.find((b) => b && b.bondId === id) || null;
  return bonds[id] || null;
}

function chosenPlayableSkin(assets, charId, entries) {
  const skinId = entries && typeof entries === 'object' ? entries[charId] : null;
  if (!skinId) return null;
  const skin = assets?.chars?.[charId]?.skins?.[skinId];
  return skin && skinHasModel(skin) ? skinId : null;
}

function spineOf(assets, charId, skinId = null, local = null, spine = null) {
  if (!charId || typeof spine !== 'function') return null;
  try {
    const opts = {};
    if (skinId) opts.skin = skinId;
    if (local) opts.local = local;
    const entry = spine(assets, charId, Object.keys(opts).length ? opts : undefined);
    return entry && typeof entry.skel === 'string' && entry.skel ? entry : null;
  } catch {
    return null;
  }
}

/**
 * Pick one loading-screen chibi per player.
 * 1. A chosen playable outfit on the account wins (skin first).
 * 2. Otherwise a deterministic random operator from the player's activated bonds.
 * 3. If the player has no activated bond with a usable Spine, fall back to the visible roster.
 * Exported for the unit tests; no DOM/PIXI use here.
 */
export function selectBootChibis(players, {
  myId = null,
  pub = null,
  assets = null,
  bonds = null,
  chess = null,
  localSkins = null,
  local = null,
  spine = null,
  seed = null,
} = {}) {
  const m = assets || data.get('assets') || {};
  const bondData = bonds || data.get('bonds') || {};
  const chessData = chess || data.get('chess') || {};
  const baseSeed = seed ?? `${pub?.modeId || ''}|${pub?.stageId || ''}|${pub?.round ?? ''}|${pub?.bossId || ''}`;
  const used = new Set();
  const list = (Array.isArray(players) ? players : []).slice(0, 4);
  return list.map((p, idx) => {
    const pid = p?.playerId ?? null;
    const entries = { ...(p?.skins && typeof p.skins === 'object' ? p.skins : {}) };
    if (localSkins && typeof localSkins === 'object' && pid != null && pid === myId) {
      for (const [charId, skinId] of Object.entries(localSkins)) {
        if (skinId && !entries[charId]) entries[charId] = skinId;
      }
    }
    // 1) chosen outfit on the account (only playable Spine skins count for the chibi)
    for (const charId of Object.keys(entries).sort()) {
      if (used.has(charId)) continue;
      const skinId = chosenPlayableSkin(m, charId, entries);
      if (!skinId) continue;
      const entry = spineOf(m, charId, skinId, local, spine);
      if (entry) {
        used.add(charId);
        return { playerId: pid, charId, skinId, entry, source: 'skin' };
      }
    }
    // 2) activated bonds -> random member operator (skin still preferred for that operator)
    const pBonds = Array.isArray(p?.bonds) ? p.bonds : [];
    const active = pBonds.filter((b) => b && b.off !== true
      && (b.active === true || (b.active === undefined && ((Number(b.tier) || 0) >= 1 || (Number(b.layers) || 0) > 0))));
    active.sort((a, b) => (Number(b.layers) || 0) - (Number(a.layers) || 0)
      || (Number(b.tier) || 0) - (Number(a.tier) || 0)
      || String(a.bondId || '').localeCompare(String(b.bondId || '')));
    const candidates = [];
    const seen = new Set();
    const pushChar = (charId) => {
      if (!charId || seen.has(charId) || used.has(charId)) return;
      const skinId = chosenPlayableSkin(m, charId, entries);
      const entry = spineOf(m, charId, skinId, local, spine);
      if (!entry) return;
      seen.add(charId);
      candidates.push({ charId, skinId, entry });
    };
    for (const b of active) {
      const bond = lookupBond(bondData, b.bondId);
      const members = Array.isArray(bond?.visibleMembers) ? bond.visibleMembers
        : (Array.isArray(bond?.members) ? bond.members : []);
      for (const chessId of members) {
        const rec = lookupChess(chessData, chessId);
        if (rec?.charId) pushChar(rec.charId);
      }
    }
    if (!candidates.length) {
      const all = Array.isArray(chessData) ? chessData : Object.values(chessData || {});
      all.filter((c) => c && c.charId && c.visible !== false && !c.isGolden)
        .sort((a, b) => String(a.chessId || a.charId || '').localeCompare(String(b.chessId || b.charId || '')))
        .forEach((c) => pushChar(c.charId));
    }
    if (!candidates.length) {
      for (const charId of Object.keys(m.chars || {}).sort()) {
        const entry = spineOf(m, charId, null, local, spine);
        if (entry && !used.has(charId)) {
          candidates.push({ charId, skinId: null, entry });
          break;
        }
      }
    }
    if (!candidates.length) return { playerId: pid, charId: null, skinId: null, entry: null, source: 'none' };
    const start = hash32(`${baseSeed}|${pid ?? ''}|${idx}`) % candidates.length;
    let pick = null;
    for (let k = 0; k < candidates.length; k += 1) {
      const c = candidates[(start + k) % candidates.length];
      if (!used.has(c.charId)) { pick = c; break; }
    }
    if (!pick) pick = candidates[start];
    used.add(pick.charId);
    return {
      playerId: pid,
      charId: pick.charId,
      skinId: pick.skinId || null,
      entry: pick.entry,
      source: pick.skinId ? 'bond-skin' : (active.length ? 'bond' : 'roster'),
    };
  });
}

/** Top-right official enemy list: the stage leader followed by the match's 特训敌人 factions. */
export function bootEnemies(pub, assets = data.get('assets') || {}) {
  const factions = data.get('factions') || {};
  const bosses = data.get('bosses') || {};
  const types = factions.types || {};
  const out = [];
  const boss = lookupBoss(bosses, pub?.bossId);
  if (boss) {
    let enemy;
    try { enemy = data.lookup ? data.lookup('enemies', boss.enemyKey) : null; } catch { enemy = null; }
    let icon;
    try { icon = enemyIconUrl(assets, boss.enemyKey) || null; } catch { icon = null; }
    if (!icon && enemy?.icon) {
      try { icon = enemyIconUrl(assets, enemy.icon) || null; } catch { icon = null; }
    }
    out.push({ kind: 'boss', key: boss.bossId || 'boss', name: boss.name || enemy?.name || '', icon });
  }
  for (const type of (Array.isArray(pub?.factions) ? pub.factions : [])) {
    if (out.length >= 4) break;
    const f = types[type];
    if (!f) continue;
    let icon;
    try { icon = factionIconUrl(assets, f.icon || null) || null; } catch { icon = null; }
    if (!icon && f.icon) icon = `${OUTER}${f.icon}.png`;
    out.push({ kind: 'type', key: type, name: f.name || type, icon });
  }
  return out;
}

/** Leader enemy spine entry for the bottom-right corner. */
export function bootBossEntry(pub, assets = data.get('assets') || {}, local = null, spine = null) {
  const boss = lookupBoss(data.get('bosses') || {}, pub?.bossId) || lookupBoss(data.get('bosses') || {}, pub?.hiddenBossId);
  if (!boss?.enemyKey || typeof spine !== 'function') return null;
  try {
    const entry = spine(assets, boss.enemyKey, local ? { local } : undefined);
    return entry && typeof entry.skel === 'string' && entry.skel ? { key: boss.enemyKey, entry } : null;
  } catch {
    return null;
  }
}

/** Choose up to 3 representative small enemies for the bottom-right enemy group. */
export function bootMinions(pub, assets = data.get('assets') || {}, local = null, spine = null, types = null) {
  if (typeof spine !== 'function') return [];
  const fact = data.get('factions') || {};
  const typeMap = types || fact.types || {};
  const out = [];
  const seen = new Set();
  const seed = `${pub?.modeId || ''}|${pub?.stageId || ''}|${pub?.round ?? ''}|${pub?.bossId || ''}`;
  for (const type of (Array.isArray(pub?.factions) ? pub.factions : [])) {
    if (out.length >= 3) break;
    const f = typeMap[type];
    const pool = Array.isArray(f?.pool) ? f.pool : [];
    if (!pool.length) continue;
    const start = hash32(`${seed}|${type}`) % pool.length;
    let chosen = null;
    for (let k = 0; k < pool.length; k += 1) {
      const key = pool[(start + k) % pool.length];
      if (!key || seen.has(key)) continue;
      let entry;
      try { entry = spine(assets, key, local ? { local } : undefined); } catch { continue; }
      if (entry && typeof entry.skel === 'string' && entry.skel) {
        chosen = { key, type, entry };
        break;
      }
    }
    if (chosen) { seen.add(chosen.key); out.push(chosen); }
  }
  return out;
}

// Height-driven slots: operators and minions share the same target height (270px) so narrow
// humanoids and wide monsters read as the same size; the boss is ~1.25x taller and lifted above
// the 正在连接 readout. The width caps are generous so only extreme shapes are clamped.
const CHIBI_SLOTS = [
  { cx: 150, bottom: 1048, w: 300, h: 270 },
  { cx: 298, bottom: 1048, w: 300, h: 270 },
  { cx: 446, bottom: 1048, w: 300, h: 270 },
  { cx: 594, bottom: 1048, w: 300, h: 270 },
];
const ENEMY_BOSS_SLOT = { cx: 1760, bottom: 1016, w: 320, h: 340 };
const MINION_SLOTS = [
  { cx: 1580, bottom: 1052, w: 360, h: 270 },
  { cx: 1390, bottom: 1052, w: 360, h: 270 },
  { cx: 1200, bottom: 1052, w: 360, h: 270 },
];

export function ProtocolBoot({ players = [], myId = null, leaving = false }) {
  const pub = useStore((s) => s.match?.public || null);
  const fxRef = useRef(null);
  const assets = data.get('assets') || {};
  const enemies = bootEnemies(pub, assets);
  const shown = (Array.isArray(players) ? players : []).slice(0, 4);
  const solo = shown.length <= 1;
  const playersKey = shown.map((p, i) => `${p?.playerId ?? i}:${p?.name || ''}:${JSON.stringify(p?.skins || null)}:${(p?.bonds || []).map((b) => `${b?.bondId}:${b?.active ? 1 : 0}:${b?.tier ?? ''}:${b?.layers ?? ''}`).join(';')}`).join('|');
  const pubKey = `${pub?.modeId || ''}:${pub?.stageId || ''}:${pub?.round ?? ''}:${pub?.bossId || ''}:${pub?.hiddenBossId || ''}:${(pub?.factions || []).join(',')}`;

  useEffect(() => {
    const host = fxRef.current;
    if (!host || typeof document === 'undefined') return undefined;
    let disposed = false;
    let app = null;
    (async () => {
      try {
        const assetsMod = await import('../assets.js');
        if (disposed) return;
        let local = data.get('local') || null;
        if (!local && typeof data.load === 'function') {
          try { await data.load('local'); local = data.get('local') || null; } catch { /* no local manifest */ }
        }
        if (disposed) return;
        let localSkins;
        try { localSkins = skinsStore.get()?.skins || null; } catch { localSkins = null; }
        const spineFn = assetsMod.spineEntry;
        const chibis = selectBootChibis(players, { myId, pub, assets, local, localSkins, spine: spineFn });
        const boss = bootBossEntry(pub, assets, local, spineFn);
        const minions = bootMinions(pub, assets, local, spineFn);
        const specs = [];
        chibis.forEach((c, i) => {
          if (!c) return;
          const slot = CHIBI_SLOTS[i] || CHIBI_SLOTS[0];
          // A chosen outfit that fails to load falls back to the operator's default Spine; the
          // slot stays tied to the player's seat index so a missing model never shifts teammates.
          const fallback = c.charId ? spineOf(assets, c.charId, null, local, spineFn) : null;
          if (c.entry?.skel) specs.push({ kind: 'chibi', entry: c.entry, fallback, clip: c.entry.anims?.idle || 'Idle', slot });
          else if (fallback?.skel) specs.push({ kind: 'chibi', entry: fallback, clip: fallback.anims?.idle || 'Idle', slot });
        });
        if (boss?.entry?.skel) specs.push({ kind: 'boss', entry: boss.entry, clip: boss.entry.anims?.idle || 'Idle', slot: ENEMY_BOSS_SLOT });
        minions.slice(0, 3).forEach((m, i) => {
          if (m.entry?.skel) specs.push({ kind: 'minion', entry: m.entry, clip: m.entry.anims?.idle || 'Idle', slot: MINION_SLOTS[i] || MINION_SLOTS[0] });
        });
        if (!specs.length) return;
        const PIXI = await ensurePixi();
        if (disposed) return;
        // Render the Spine stage at the device pixel ratio so HiDPI screens and CSS downscaling stay crisp.
        const dpr = Math.min(2, Math.max(1, Number(globalThis.devicePixelRatio) || 1));
        app = new PIXI.Application({ width: 1920, height: 1080, backgroundAlpha: 0, antialias: true, autoDensity: false, resolution: dpr });
        if (disposed) {
          try { app.destroy(true, { children: true }); } catch { /* ignore */ }
          return;
        }
        const view = app.view;
        view.style.width = '100%';
        view.style.height = '100%';
        view.style.display = 'block';
        host.appendChild(view);
        const buildSpine = (skelData, spec) => {
          const spine = new PIXI.spine.Spine(skelData);
          try {
            const names = (spine.spineData?.animations || []).map((x) => x.name);
            const clip = names.includes(spec.clip) ? spec.clip : (names.includes('Idle') ? 'Idle' : names[0]);
            if (clip) spine.state.setAnimation(0, clip, true);
          } catch { /* keep setup pose */ }
          spine.update(0);
          try { spine.skeleton.setToSetupPose(); } catch { /* ignore */ }
          spine.update(0);
          const b = spine.getLocalBounds();
          if (!(b.width > 0 && b.height > 0) || !Number.isFinite(b.x) || !Number.isFinite(b.y)) throw new Error('empty bounds');
          return { spine, b };
        };
        const tasks = specs.map(async (spec) => {
          let loaded;
          try {
            loaded = buildSpine(await assetsMod.loadSpineData(spec.entry), spec);
          } catch (err) {
            if (spec.fallback?.skel && spec.fallback.skel !== spec.entry.skel) {
              try {
                loaded = buildSpine(await assetsMod.loadSpineData(spec.fallback), spec);
              } catch (err2) {
                console.warn('[boot] spine failed', spec.kind, err2?.message || err2);
                return;
              }
            } else {
              console.warn('[boot] spine failed', spec.kind, err?.message || err);
              return;
            }
          }
          if (disposed) return;
          const { spine, b } = loaded;
          const bw = Math.max(1, b.width || 1);
          const bh = Math.max(1, b.height || 1);
          const scale = Math.min(spec.slot.w / bw, spec.slot.h / bh);
          const flip = spec.kind === 'chibi' ? 1 : -1;
          spine.scale.set(scale * flip, scale);
          const cx = spec.slot.cx - (b.x + bw / 2) * scale * flip;
          const cy = spec.slot.bottom - (b.y + bh) * scale;
          spine.position.set(cx, cy);
          if (spec.kind === 'boss') spine.alpha = 0.98;
          app.stage.addChild(spine);
        });
        await Promise.all(tasks);
      } catch (err) {
        console.warn('[boot] pixi failed', err?.message || err);
      }
    })();
    return () => {
      disposed = true;
      try { app?.destroy(true, { children: true }); } catch { /* ignore */ }
      app = null;
      try { host.innerHTML = ''; } catch { /* ignore */ }
    };
  }, [playersKey, pubKey]);

  return html`
    <div class=${`pboot${solo ? ' pboot--solo' : ''}${leaving ? ' is-leaving' : ''}`} role="status" aria-live="polite" aria-label=${t('协议启动！')} data-testid="protocol-boot">
      <div class="pboot__stage">
        <div class="pboot__scene" aria-hidden="true">
          <img class="pboot__mtn pboot__mtn--1" src=${`${BATTLE}bg_mountain1.png`} alt="" draggable="false" />
          <img class="pboot__mtn pboot__mtn--2" src=${`${BATTLE}bg_mountain2.png`} alt="" draggable="false" />
          <img class="pboot__terrain" src=${`${BATTLE}bg_terrain.png`} alt="" draggable="false" />
          <img class="pboot__ring" src=${`${OUTER}bg_ring_slice.png`} alt="" draggable="false" />
          <img class="pboot__ring pboot__ring--2" src=${`${BATTLE}bg_ring.png`} alt="" draggable="false" />
          <img class="pboot__deco pboot__deco--1" src=${`${OUTER}bg_deco3.png`} alt="" draggable="false" />
          <img class="pboot__deco pboot__deco--2" src=${`${OUTER}bg_deco2.png`} alt="" draggable="false" />
          <img class="pboot__burst pboot__burst--1" src=${`${OUTER}bg_deco2.png`} alt="" draggable="false" />
          <img class="pboot__burst pboot__burst--2" src=${`${OUTER}bg_deco2.png`} alt="" draggable="false" />
          <img class="pboot__burst pboot__burst--3" src=${`${OUTER}bg_deco2.png`} alt="" draggable="false" />
          <i class="pboot__cross" style="--x:117;--y:393"></i>
          <i class="pboot__cross" style="--x:117;--y:732"></i>
          <i class="pboot__cross" style="--x:1800;--y:393"></i>
          <i class="pboot__cross" style="--x:1800;--y:732"></i>
        </div>
        <div class="pboot__ship" aria-hidden="true">
          <img class="pboot__shipimg pboot__schematic" src=${`${BATTLE}rhodes_hd.png`} alt="" draggable="false" />
          <img class="pboot__shipline" src=${`${BATTLE}rhodes_outline_hd.png`} alt="" draggable="false" />
        </div>
        <div class="pboot__fx" ref=${fxRef} aria-hidden="true"></div>
        <div class="pboot__players" aria-label="players">
          ${shown.map((p, i) => html`
            <div key=${p?.playerId ?? i} class=${`pboot__player${p?.playerId === myId ? ' is-self' : ''}`}>
              <span class="pboot__avatar">
                <${PlayerAvatar} player=${p} self=${p?.playerId === myId} />
                ${p && (p.connected === false || p.left) ? html`<span class="pboot__pban" aria-hidden="true"></span>` : null}
              </span>
              <span class="pboot__pinfo">
                <b class="pboot__pname">${p?.name || t('博士')}</b>
                <img class="pboot__pdeco" src=${`${OUTER}card_deco_left.png`} alt="" draggable="false" />
              </span>
            </div>
          `)}
        </div>
        <div class="pboot__enemies" aria-label="enemies">
          ${enemies.map((e, i) => html`
            <div key=${e.key || i} class=${`pboot__enemyrow pboot__enemyrow--${e.kind}`}>
              <span class="pboot__etext">
                <b class="pboot__ename">${e.name}</b>
                <img class="pboot__edeco" src=${`${OUTER}card_deco_right.png`} alt="" draggable="false" />
              </span>
              <span class="pboot__eicon">
                ${e.icon ? html`<img src=${e.icon} alt="" draggable="false" />` : html`<i class="pboot__eicon-ph">${[...String(e.name || '?')][0] || '?'}</i>`}
              </span>
            </div>
          `)}
        </div>
        <h2 class="pboot__title">${t('协议启动！')}</h2>
        <span class="pboot__sub"><img src=${`${OUTER}title_deco.png`} alt="STRONGHOLD PROTOCOL" draggable="false" /></span>
        <span class="pboot__conn">${t('正在连接')}<i class="pboot__dots"></i></span>
      </div>
      <div class="pboot__veil" aria-hidden="true"></div>
    </div>
  `;
}

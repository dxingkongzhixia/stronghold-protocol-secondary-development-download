// Battle entry loading screen (`协议启动！ / STRONGHOLD PROTOCOL / 正在连接…`) shown over the
// BATTLE_CHECK step. Rebuilt from the official 规程 `autochess_battle_ready_state` prefab:
// top-left name cards for the players, top-right leader + 特训敌人 list, centre terrain / ring /
// Rhodes Island schematic, and the title / plaque / connect readout under it.
// The Spine chibi / minion / boss models are temporarily left out (the official background art
// and cards are kept).
import { html } from './components.js';
import { PlayerAvatar } from './gameComponents.js';
import { factionIconUrl, enemyIconUrl } from './assetUrls.js';
import { data } from '../data.js';
import { useStore } from '../store.js';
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

function lookupBoss(bosses, id) {
  if (!bosses || !id) return null;
  if (Array.isArray(bosses)) return bosses.find((b) => b && b.bossId === id) || null;
  return bosses[id] || null;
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

export function ProtocolBoot({ players = [], myId = null, leaving = false }) {
  const pub = useStore((s) => s.match?.public || null);
  const assets = data.get('assets') || {};
  const enemies = bootEnemies(pub, assets);
  const shown = (Array.isArray(players) ? players : []).slice(0, 4);
  const solo = shown.length <= 1;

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

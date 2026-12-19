// Auxiliary in-match drawer opened from the 本局信息 dialog's footer buttons (the left 🔍 opens the official 本局信息
// dialog itself, ui/matchInfo.js MatchInfoDialog — the same blocks as the briefing and the draft):
//   敌方情报 — the secondary enemy list: m.private.nextEnemies (icons, names, counts, tags, 特训 faction tags) + this
//              match's factions and the enemy leader on boss rounds. The primary enemy preview is the pen on the board
//              (the right 🔍▶▶ pans the camera there; tapping an enemy in the pen opens its detail card) — research 09 §6.2;
//   装备报告 — 规程's equipment area and equipped items (below).

import { html, Icon, Tabs, MicroLabel } from './components.js';
import { Img, UnitThumb, PieceThumb, ItemIcon, RichText, GIcon } from './gameComponents.js';
import { groupEnemies, factionTypes } from './gameLogic.js';
import { factionIconUrl } from './assetUrls.js';
import { data } from '../data.js';
import { t, tParts, N_ } from '../../../shared/i18n.js';

const cx = (...p) => p.flat().filter(Boolean).join(' ');
const TAG = { boss: N_('领袖'), bounty: N_('悬赏'), escort: N_('护卫') };

function FactionChips({ types }) {
  const f = data.get('factions')?.types || {};
  const m = data.get('assets');
  return html`<div class="fchips">${types.map((t) => html`<span key=${t} class="fchip" title=${f[t]?.desc || ''}>
    <${Img} src=${factionIconUrl(m, f[t]?.icon)} class="fchip__icon" /><span>${f[t]?.name || t}</span></span>`)}</div>`;
}

function EnemiesTab({ pub, priv, onEnemy }) {
  const rows = groupEnemies(priv?.nextEnemies, (k) => data.lookup('enemies', k));
  const types = factionTypes(pub?.factions);
  const f = data.get('factions')?.types || {};
  const total = rows.reduce((s, r) => s + r.count, 0);
  const boss = pub?.bossId ? data.lookup('bosses', pub.bossId) : null;
  return html`<div class="edrawer__body">
    <div class="edrawer__sum">
      <span>${tParts('第 {r} 回合 · 即将迎击 {n} 名敌人', { r: html`<b class="num">${pub?.round ?? '-'}</b>`, n: html`<b class="num t-orange">${total}</b>`, count: total })}</span>
      ${types.length ? html`<${FactionChips} types=${types} />` : null}
    </div>
    ${rows.length ? html`<div class="elist">
      ${rows.map((r) => html`<button key=${`${r.enemyKey}|${r.tag}`} type="button" class=${cx('erow', r.tag && `erow--${r.tag}`, `erow--${r.rank.toLowerCase()}`)}
          onClick=${() => onEnemy(r.enemyKey, r.count)}>
        <${UnitThumb} kind="enemy" id=${r.enemyKey} size="md" />
        <span class="erow__text">
          <b class="erow__name">${r.name}</b>
          <span class="erow__tags">
            ${r.tag ? html`<span class=${`etag etag--${r.tag}`}>${t(TAG[r.tag] || r.tag)}</span>` : null}
            ${r.rank === 'ELITE' ? html`<span class="etag etag--elite">${t('精英')}</span>` : null}
            ${r.fly ? html`<span class="etag etag--fly">${t('空中')}</span>` : null}
            ${r.acTypes.map((ty) => html`<span key=${ty} class="etag etag--faction">${(f[ty]?.name || ty).replace(t('特训敌人·'), '')}</span>`)}
          </span>
        </span>
        <b class="erow__count num">×${r.count}</b>
      </button>`)}
    </div>` : html`<p class="edrawer__empty"><${GIcon} name="target" />${t('暂无敌方情报')}</p>`}
    ${boss ? html`<div class="eboss">
      <${UnitThumb} kind="enemy" id=${boss.enemyKey} size="md" />
      <div><${MicroLabel} tone="gold">${t('ENEMY LEADER // 敌方领袖')}</${MicroLabel}><b>${boss.name}</b>
        <span class="t-lo">${t('第 {r} 回合 · 最终攻势', { r: data.get('config')?.modes?.[pub.modeId]?.bossRound ?? pub.lastRound ?? 14 })}</span></div>
    </div>` : null}
  </div>`;
}

/**
 * @param {{ tab:'enemies'|'equip', onTab:(t:string)=>void, pub:any, priv:any, onClose:Function, onEnemy:(key:string, count:number)=>void }} props
 */
/** The 装备报告 model: the equipment-area items and the holders with their equipped items (board, then hand, then temp). */
export function equipmentReport(priv) {
  const area = (Array.isArray(priv?.equipHand) ? priv.equipHand : []).filter(Boolean);
  const holders = [...(Array.isArray(priv?.board) ? priv.board : []), ...(Array.isArray(priv?.hand) ? priv.hand : []),
    ...(Array.isArray(priv?.temp) ? priv.temp : [])]
    .filter((p) => p && p.kind === 'chess' && (p.items?.length || 0) > 0)
    .map((p) => ({ piece: p, items: p.items.slice() }));
  return { area, holders, equipped: holders.reduce((n, h) => n + h.items.length, 0) };
}

/**
 * 装备报告 (规程, economy.equipHandSize > 0): every equipment the player owns — the separate equipment area first, then
 * each operator's equipped items with their official effect text. The default 盟约 drawer has no such tab (equipment
 * shares the hand there).
 */
function EquipmentTab({ priv }) {
  const itemOf = (id) => data.lookup('items', id);
  const chessOf = (id) => data.lookup('chess', id);
  const { area, holders, equipped } = equipmentReport(priv);
  const card = (it, key) => {
    const rec = itemOf(it.id) || {};
    return html`<div key=${key} class="ereport__item">
      <${ItemIcon} itemId=${it.id} size="md" />
      <div class="ereport__text"><b>${rec.name || it.id}</b>
        <${RichText} text=${rec.descRaw || rec.desc || ''} class="ereport__desc" /></div>
    </div>`;
  };
  return html`<div class="edrawer__body">
    <div class="edrawer__sum"><span>${t('装备报告')}<span class="t-dim"> · ${t('装备区')} <b class="num">${area.length}</b> · ${t('已装备')} <b class="num">${equipped}</b></span></span></div>
    ${area.length || equipped ? null : html`<p class="edrawer__empty"><${GIcon} name="shield" />${t('无装备')}</p>`}
    ${area.length ? html`<h4 class="ihead">${t('装备区')} <small class="num">${area.length}</small></h4>
      <div class="ereport__grid">${area.map((it) => card(it, `e${it.uid}`))}</div>` : null}
    ${holders.length ? html`<h4 class="ihead">${t('已装备')} <small class="num">${equipped}</small></h4>
      ${holders.map(({ piece, items }) => html`<div key=${piece.uid} class="ereport__holder">
        <div class="ereport__who"><${PieceThumb} piece=${piece} size="sm" /><b>${chessOf(piece.id)?.name || piece.id}</b></div>
        <div class="ereport__grid">${items.map((it) => card(it, `${piece.uid}:${it.uid}`))}</div>
      </div>`)}` : null}
  </div>`;
}

export function EnemyDrawer({ tab, onTab, pub, priv, onClose, onEnemy }) {
  // 规程's own equipment area (config.economy.equipHandSize, written only by the version build): the 装备报告 tab
  const report = (data.get('config')?.economy?.equipHandSize ?? 0) > 0;
  const tabs = [{ id: 'enemies', label: t('敌方情报') }];
  if (report) tabs.push({ id: 'equip', label: t('装备报告') });
  const active = tab === 'equip' && report ? 'equip' : 'enemies';
  const title = (tabs.find((x) => x.id === active) || tabs[0]).label;
  return html`<div class="edrawer brackets" role="dialog" aria-label=${title}>
    <div class="edrawer__top">
      <${Tabs} size="sm" value=${active} onChange=${onTab} items=${tabs} />
      <button type="button" class="edrawer__close tapx" aria-label=${t('关闭')} onClick=${onClose}><${Icon} name="close" /></button>
    </div>
    ${active === 'equip' ? html`<${EquipmentTab} priv=${priv} />`
      : html`<${EnemiesTab} pub=${pub} priv=${priv} onEnemy=${onEnemy} />`}
  </div>`;
}

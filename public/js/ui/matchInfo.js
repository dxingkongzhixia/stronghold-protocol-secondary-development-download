// Match info — the bonds and banned operators of a match (research 06 §4.1 "1/2 确认本局信息", research 01 A2 / 06
// addendum D), one implementation for every place that shows them, so they never drift:
//   * the INFO_CHECK briefing's right column (screens/briefing.js);
//   * the strategy draft's 本局信息 dialog (screens/bandDraft.js; GitHub issue #8 item 1 "选策略时没法返回查看禁用的干员和盟约":
//     players choose a strategy partly by the bonds and operators the match leaves them);
//   * the data of the in-game 本局信息 tab (ui/enemyDrawer.js InfoTab, its own compact chips and avatars).
// matchInfoModel (pure) derives everything from m.public and the static data: the two kinds of greyed bonds
// (gameLogic disabledBondSets over config.modes[modeId].inactiveBondIds — the drawn set D "部分盟约所含干员阵容不完整",
// still activatable through other bonds' operators or items, and the mode's static inactive bonds "本局禁用", e.g.
// 标准模拟's 10), every bond in the briefing order (bondOrder, then identifier) split into 核心 / 附加, the banned
// operators (m.public bannedChess, known chess only) sorted by tier, the banned-member count per bond (gameLogic
// bannedPerBond) and — from the viewer's own m.private — its slotted 自选 pieces left out of the shop because all their
// bonds are off (gameLogic diyBannedPieces; 0.2.0). The blocks are hookless (unit-tested by calling them): the 核心盟约 /
// 附加盟约 rows of bond discs —
// greyed with the ✕, the red banned-member badge, the briefingBondTip tooltip — the legend and the 本局禁用干员 grid.
// MatchInfoDialog shows the same blocks and the caller's enemy information read-only in a components.js Modal
// (关闭, a tap outside or Esc close it) with a status line (the draft's turn and countdown stays in view).
// Styles: css/screens/briefing.css (.brief-*), css/screens/draft.css (.minfo-dlg).

import { html, Button, Icon, MicroLabel, BondDisc, Tooltip, Modal } from './components.js';
import { UnitThumb } from './gameComponents.js';
import { bannedPerBond, disabledBondSets, briefingBondTip, diyBannedPieces } from './gameLogic.js';
import { bondIconUrl } from './assetUrls.js';
import { data, localAsset } from '../data.js';
import { t, dn } from '../../../shared/i18n.js';

const cx = (...p) => p.flat().filter(Boolean).join(' ');

/**
 * @typedef {{ sets: { drawn: Set<string>, off: Set<string> }, stateOf: (bondId: string) => 'off'|'drawn'|null,
 *   bonds: any[], core: any[], addon: any[], banned: string[], perBond: Map<string, number>,
 *   diyBanned: Array<{ slotId: string, charId: string, name: string }> }} MatchInfoModel
 */

/**
 * Everything the match-info blocks show.
 * @param {any} pub m.public (drawnDisabledBonds / disabledBonds, bannedChess)
 * @param {{ bonds?: any[], chess?: (id: string) => any, mode?: any, priv?: any, diyData?: any }} [src]
 *   bonds: bonds.json records (data.list('bonds')); chess: the chess lookup; mode: config.json modes[pub.modeId]; priv: the
 *   viewer's m.private (its 自选 pieces out of the shop, diyBanned) with diyData (`{ chess, backups }`: data.get('chess') /
 *   data.get('backups')) to name them
 * @returns {MatchInfoModel}
 *   stateOf: 'off' = the mode never activates the bond (本局禁用), 'drawn' = in the drawn set D (阵容不完整), null = normal;
 *   banned: the banned chess ids the data knows, by tier (ties keep the server's order); perBond: bondId → banned members
 */
export function matchInfoModel(pub, { bonds = [], chess = () => null, mode = null, priv = null, diyData = null } = {}) {
  const sets = disabledBondSets(pub, mode?.inactiveBondIds);
  const stateOf = (id) => (sets.off.has(id) ? 'off' : sets.drawn.has(id) ? 'drawn' : null);
  // The client puts the enabled bonds first, then the greyed ones (drawn/off), each group in data order.
  const list = (Array.isArray(bonds) ? bonds : []).filter((b) => !!b && typeof b === 'object' && typeof b.bondId === 'string')
    .sort((a, b) => (stateOf(a.bondId) ? 1 : 0) - (stateOf(b.bondId) ? 1 : 0)
      || (a.bondOrder ?? 0) - (b.bondOrder ?? 0) || (a.identifier ?? 0) - (b.identifier ?? 0));
  const tierOf = (id) => chess(id)?.tier ?? 0;
  const banned = (Array.isArray(pub?.bannedChess) ? pub.bannedChess : []).filter((id) => typeof id === 'string' && !!chess(id))
    .sort((a, b) => tierOf(a) - tierOf(b));
  return {
    sets, stateOf, bonds: list, core: list.filter((b) => b.isCore), addon: list.filter((b) => !b.isCore),
    banned, perBond: bannedPerBond(list, banned),
    diyBanned: priv && diyData ? diyBannedPieces(priv, chess, diyData) : [],
  };
}

/**
 * The viewer's 自选 pieces out of the shop this match (MatchInfoModel `diyBanned`): one line under 本局禁用干员, or nothing.
 * @param {{ model: MatchInfoModel, class?: string }} props
 */
export function DiyBannedLine({ model, class: cls = 'brief-banned__diy' }) {
  const list = model?.diyBanned || [];
  if (!list.length) return null;
  return html`<p class=${cls} data-testid="diy-banned"><span class="diybanned__tag">${t('自选')}</span>
    ${t('{names}的盟约本局全部禁用，不会出现在你的商店', { names: list.map((x) => dn(x.name)) })}</p>`;
}

/**
 * The box beside a bond's tooltip: its banned members (the badge's count), each with avatar, name and bonds (the hovered
 * one highlighted); null when none are banned.
 * @param {any} bond @param {MatchInfoModel} model @param {Set<string>} banned
 */
function BondBannedAside(bond, model, banned) {
  const ids = (Array.isArray(bond.visibleMembers) ? bond.visibleMembers : []).filter((id) => banned.has(id));
  if (!ids.length) return null;
  const nameOf = new Map(model.bonds.map((b) => [b.bondId, b.name]));
  return html`<div class="brief-bantip">
    <div class="brief-bantip__h">${t('本局禁用干员')}</div>
    ${ids.map((id) => {
      const c = data.lookup('chess', id);
      const bonds = (Array.isArray(c?.bonds) ? c.bonds : []).filter((b) => nameOf.has(b));
      return html`<div key=${id} class="brief-bantip__op" data-chess=${id}>
        <${UnitThumb} kind="chess" id=${id} size="xs" showTier=${false} />
        <div class="brief-bantip__txt"><b>${c?.name || id}</b>
          <span>${bonds.map((b, i) => html`${i ? ' · ' : ''}<span class=${cx(b === bond.bondId && 'is-this')}>${nameOf.get(b)}</span>`)}</span></div>
      </div>`;
    })}
  </div>`;
}

/**
 * One row of bond discs (核心盟约 / 附加盟约): a greyed disc (✕) for a bond in the drawn set D or one the mode never
 * activates, the red badge with its banned members, a red ring on an enabled bond that lost members; the tooltip says
 * which (briefingBondTip). A bond with banned members lists them in a second box beside the tooltip (BondBannedAside).
 * @param {{ title: string, micro: string, bonds: any[], model: MatchInfoModel }} props
 */
export function MatchBondRow({ title, micro, bonds, model, kind = null }) {
  const m = data.get('assets');
  const banned = new Set(model.banned);
  const k = kind || (bonds?.[0]?.isCore ? 'core' : 'addon');
  const headBg = localAsset('ui/outer', 'img_group_title');
  const tipBg = localAsset('ui/outer', 'img_bond_title_tip_bkg');
  // the client's sprites: the star marks 核心盟约 (temp_bond icon), the pennant 附加盟约 (perm_bond icon)
  const headIcon = localAsset('ui/outer', k === 'core' ? 'img_title_icon_temp_bond' : 'img_title_icon_perm_bond');
  const lack = localAsset('ui/outer', 'img_bond_banned');
  return html`<div class="brief-bonds">
    <h3 class="brief-sec__head" style=${headBg ? `--sec-bg:url("${headBg}")` : undefined}>
      ${headIcon ? html`<img class="brief-sec__icon" src=${headIcon} alt="" draggable="false" />` : null}
      <span class="brief-sec__title">${title}</span>
      <span class="brief-sec__sub" style=${tipBg ? `--tip-bg:url("${tipBg}")` : undefined}><${Icon} name="user" />${t('部分盟约所含干员阵容不完整')}</span>
    </h3>
    <div class="brief-bonds__row">
      ${bonds.map((b) => {
        const state = model.stateOf(b.bondId);
        const off = !!state;
        const bannedN = model.perBond.get(b.bondId) || 0;
        return html`<${Tooltip} key=${b.bondId} text=${briefingBondTip(b.name, state, bannedN)}
          aside=${bannedN > 0 ? BondBannedAside(b, model, banned) : null}>
          <div class=${cx('brief-bond', off && 'is-off', state === 'drawn' && 'is-incomplete', !off && bannedN > 0 && 'is-partial')} data-bond=${b.bondId}>
            <${BondDisc} name=${b.name} icon=${bondIconUrl(m, b.bondId)} active=${!off} disabled=${off} tier=${off ? 0 : (b.thresholds?.length || 1)}
              maxTier=${Math.max(1, b.thresholds?.length || 1)} size="md" />
            ${off ? html`<span class="brief-bond__lack" style=${lack ? `--lack:url("${lack}")` : undefined} aria-hidden="true"></span>` : null}
            ${!off && bannedN > 0 ? html`<span class="brief-bond__ban num"><${Icon} name="user" />${bannedN}</span>` : null}
          </div>
        <//>`;
      })}
    </div>
  </div>`;
}

/**
 * The legend under the bond rows ("或本模式禁用" only when the mode switches bonds off).
 * @param {{ model: MatchInfoModel }} props
 */
export function MatchLegend({ model }) {
  return html`<p class="brief-legend"><span class="brief-legend__off"></span>${t('灰色：部分盟约所含干员阵容不完整（仍可通过其他盟约的干员或装备激活）')}${model.sets.off.size ? t('，或本模式禁用') : ''} · <span class="brief-legend__ban"><${Icon} name="user" /></span>${t('该盟约中无法出现的干员数')}</p>`;
}

/**
 * 本局禁用干员: the count and the greyed avatars by tier.
 * @param {{ model: MatchInfoModel }} props
 */
export function BannedOperators({ model }) {
  const { banned } = model;
  return html`<div class="brief-banned">
    <h3 class="brief-h"><span>${t('本局禁用干员')}</span><${MicroLabel}>BANNED OPERATORS</${MicroLabel}><b class="num brief-banned__n">${banned.length}</b></h3>
    ${banned.length ? html`<div class="brief-banned__grid">
      ${banned.map((id) => html`<${BannedThumb} key=${id} id=${id} />`)}
    </div>` : html`<p class="t-dim">${t('本局没有禁用干员')}</p>`}
    <${DiyBannedLine} model=${model} />
  </div>`;
}

/**
 * One operator of the 本局禁用干员 list as the official briefing draws it: the full-colour portrait under the subtle mask
 * (ui/outer img_chess_banned_mask), the red 禁用 corner on its top-right (ui/outer img_chess_banned) and the tier mark on
 * its bottom-left. Exported for the UI tests.
 * @param {{ id: string }} props
 */
export function BannedThumb({ id }) {
  const ban = localAsset('ui/outer', 'img_chess_banned');
  const mask = localAsset('ui/outer', 'img_chess_banned_mask');
  const badge = ban
    ? html`<span class="uthumb__ban" style=${`--ban:url("${ban}")`} aria-hidden="true"></span>`
    : html`<span class="uthumb__ban is-plain" aria-hidden="true">✕</span>`;
  return html`<span class="reg-ban__thumb" style=${mask ? `--ban-mask:url("${mask}")` : undefined}>
    <${UnitThumb} kind="chess" id=${id} size="sm" dim=${false} class="uthumb--banned" badge=${badge} />
  </span>`;
}

/**
 * The official banned operators grouped by the GREYED bonds that lost members (prefab
 * prefab_auto_chess_stage_info_chess_banned_group: a banned-bond panel on the left — bond icon, red 禁用 corner, name,
 * divider — and that bond's banned operators on the right). Only greyed bonds (drawn or mode-off) get a group; core
 * bonds come first; an operator belonging to two greyed bonds is listed under each, while the title count is the unique
 * total. Banned ids under no greyed bond stay in a final groupless row. Exported for the UI tests.
 * @param {{ model: MatchInfoModel }} props
 */
export function BannedByBond({ model }) {
  const banned = model?.banned || [];
  const order = new Map(banned.map((id, i) => [id, i]));
  const claimed = new Set();
  const groups = [];
  for (const bond of [...(model?.core || []), ...(model?.addon || [])]) {
    if (!model?.stateOf?.(bond.bondId)) continue;
    const members = (Array.isArray(bond.visibleMembers) ? bond.visibleMembers : [])
      .filter((id) => order.has(id))
      .sort((a, b) => order.get(a) - order.get(b));
    if (!members.length) continue;
    for (const id of members) claimed.add(id);
    groups.push({ bond, members });
  }
  const rest = banned.filter((id) => !claimed.has(id));
  const m = data.get('assets');
  const titleBg = localAsset('ui/outer', 'img_group_title');
  const titleIcon = localAsset('ui/outer', 'img_title_icon_chess');
  const groupBg = localAsset('ui/outer', 'img_content_bkg');
  const bondBg = localAsset('ui/outer', 'img_bond_banned_bkg');
  const bondBan = localAsset('ui/outer', 'img_bond_banned');
  const bondSplit = localAsset('ui/outer', 'img_bond_banned_split');
  const styleVars = [
    titleBg && `--ban-title:url("${titleBg}")`,
    groupBg && `--ban-group-bg:url("${groupBg}")`,
    bondBg && `--ban-bond-bg:url("${bondBg}")`,
  ].filter(Boolean).join(';');
  const groupStyle = [bondBg && `--ban-bond-bg:url("${bondBg}")`].filter(Boolean).join(';');
  return html`<div class="brief-banned reg-ban" style=${styleVars || undefined}>
    <div class="reg-ban__head">
      ${titleIcon ? html`<img class="reg-ban__head-icon" src=${titleIcon} alt="" draggable="false" />` : null}
      <span class="reg-ban__title">${t('本局禁用干员')}</span>
      <b class="num reg-ban__n">${banned.length}</b>
    </div>
    ${banned.length ? html`<div class="reg-ban__groups">
      ${groups.map(({ bond, members }) => html`<div class="reg-ban__group" key=${bond.bondId} data-bond=${bond.bondId} style=${groupStyle}>
        <div class="reg-ban__bond">
          <span class="reg-ban__bond-icon"><img src=${bondIconUrl(m, bond.bondId)} alt="" draggable="false" /></span>
          ${bondBan ? html`<img class="reg-ban__bond-ban" src=${bondBan} alt="" aria-hidden="true" draggable="false" />` : null}
          <span class="reg-ban__bond-name">${bond.name}</span>
          ${bondSplit ? html`<img class="reg-ban__split" src=${bondSplit} alt="" aria-hidden="true" draggable="false" />` : null}
        </div>
        <div class="reg-ban__ops">
          ${members.map((id) => html`<${BannedThumb} key=${`${bond.bondId}:${id}`} id=${id} />`)}
        </div>
      </div>`)}
      ${rest.length ? html`<div class="reg-ban__group reg-ban__group--rest" data-testid="banned-rest" style=${groupStyle}>
        <div class="reg-ban__ops reg-ban__ops--rest">
          ${rest.map((id) => html`<${BannedThumb} key=${id} id=${id} />`)}
        </div>
      </div>` : null}
    </div>` : html`<p class="reg-ban__none t-dim">${t('本局没有禁用干员')}</p>`}
    <${DiyBannedLine} model=${model} />
  </div>`;
}

/**
 * The briefing's bonds and banned operators: 核心盟约, 附加盟约, the legend, 本局禁用干员.
 * `banned="byBond"` draws the official grouped list (briefing); the default flat grid is kept for the draft dialog.
 * @param {{ model: MatchInfoModel, banned?: 'flat'|'byBond' }} props
 */
export function MatchInfo({ model, banned = 'flat' }) {
  return html`<${MatchBondRow} title=${t('核心盟约')} micro="CORE BONDS" bonds=${model.core} model=${model} />
    <${MatchBondRow} title=${t('附加盟约')} micro="ADD-ON BONDS" bonds=${model.addon} model=${model} />
    <${MatchLegend} model=${model} />
    ${banned === 'byBond' ? html`<${BannedByBond} model=${model} />` : html`<${BannedOperators} model=${model} />`}`;
}

/**
 * The read-only match-info dialog (the strategy draft's 本局信息): MatchInfo in a Modal that 关闭, a tap outside or Esc
 * closes. `enemies` is the shared briefing enemy block; `status` (e.g. the draft's turn and countdown) sits left of 关闭.
 * @param {{ open: boolean, onClose: Function, model: MatchInfoModel|null, enemies?: any, status?: any }} props
 */
export function MatchInfoDialog({ open, onClose, model, enemies = null, status = null }) {
  return html`<${Modal} open=${open && !!model} onClose=${onClose} title=${t('本局信息')} micro="MATCH INFO" class="minfo-dlg"
    actions=${html`${status ? html`<div class="minfo-dlg__status" data-testid="match-info-status">${status}</div>` : null}
      <${Button} variant="secondary" icon="close" data-autofocus data-testid="match-info-close" onClick=${onClose}>${t('关闭')}<//>`}>
    ${open && model ? html`<div class=${cx('minfo-dlg__content', enemies && 'has-enemies')}>
      ${enemies ? html`<section class="minfo-dlg__enemies">${enemies}</section>` : null}
      <section class="minfo-dlg__bonds"><${MatchInfo} model=${model} banned="byBond" /></section>
    </div>` : null}
  <//>`;
}

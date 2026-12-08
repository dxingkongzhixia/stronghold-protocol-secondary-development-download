// The official 增益 (buff check) dialog of the autochess battle HUD: `btn_check_buff` opens
// `autochess_hud_buff_dialog`, a scroll list of `autochess_hud_buff_item`s — the client's buff-slot plate
// (`buff_icon_bg`) + a category/specific icon + the name and description. Our `m.private.effects` is the same list
// (band / 机变 / team / item / garrison effects with counters); the right-edge effects column it replaced is not part
// of the client's UI (docs/research/18-tech-debt.md TD-5).
import { html, Modal } from './components.js';
import { RichText, GIcon } from './gameComponents.js';
import { localAsset } from '../data.js';
import { t, tName } from '../../../shared/i18n.js';
import { effectDesc } from './effectsList.js';

/** The official `buff_icon_hub` category a kind uses (the hub's `_keys`), else the player-buff badge. */
const CATEGORY = Object.freeze({
  band: 'icon_band_skill',
  team: 'icon_team_buff',
  choice: 'icon_specific_char',
  item: 'icon_player_buff',
  garrison: 'icon_specific_char',
  stage: 'icon_stage_buff',
});

/** @param {{ open:boolean, effects:any[]|null, onClose:()=>void }} props */
export function BuffDialog({ open, effects, onClose }) {
  const list = (Array.isArray(effects) ? effects : []).filter((e) => e && (e.name || e.desc));
  const plate = localAsset('ui/battle', 'buff_icon_bg');
  return html`<${Modal} open=${open} title=${t('生效中的效果')} micro="BUFF" onClose=${onClose}
      width="min(92vw, 7.2rem)" class="buffdlg">
    ${list.length ? html`<div class="buffdlg__list" data-testid="buff-list">
      ${list.map((e, i) => {
        const icon = localAsset('ui/battle', CATEGORY[e.iconKind] || 'icon_player_buff');
        const desc = effectDesc(e);
        return html`<div class="buffdlg__row" key=${e.id ?? i}>
          <span class="buffdlg__icon" style=${plate ? `--plate:url("${plate}")` : ''}>
            ${icon ? html`<img src=${icon} alt="" loading="lazy" />` : html`<${GIcon} name="bolt" />`}
          </span>
          <div class="buffdlg__body">
            <b>${tName(e.name) || t('效果')}</b>
            ${desc ? html`<${RichText} as="p" text=${desc} />` : null}
          </div>
          ${e.counter != null && e.counter !== '' ? html`<span class="buffdlg__n num">${e.counter}</span>` : null}
        </div>`;
      })}
    </div>` : html`<p class="buffdlg__empty">${t('无')}</p>`}
  <//>`;
}

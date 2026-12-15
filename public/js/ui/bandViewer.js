// public/js/ui/bandViewer.js — the official in-match strategy (band) widget at the top right and its detail dialog.
//
// Mirrors the local client's autochess HUD: `autochess_skill_panel` (panel_skill → skill_slot anchored to the top-right,
// 234 units down) draws the round band icon inside the dark bg_skill_band disc with the strategy state ring
// (dc_skill_band_active / passive / locked) and the attached bg_skill_bottom plate carrying the magnifier + 查看 label;
// clicking it opens `autochess_hud_skill_detail_dialog` anchored to the right edge (bg_skill_detail sliced frame,
// band name in SourceHanSansCN-Heavy, a 1px separator and the description in NotoSansHans-Medium with the official
// scrollbar). The dialog closes on a click outside, Escape, a band / phase / round change or a second click.
import { useEffect, useRef, useState } from '../../vendor/hooks.module.js';
import { html, Icon } from './components.js';
import { BandIcon, RichText } from './gameComponents.js';
import { data, localAsset, useData } from '../data.js';
import { t } from '../../../shared/i18n.js';

const cx = (...p) => p.flat().filter(Boolean).join(' ');

/** CSS url(...) value of a local-client sprite, or '' when the manifest has no such entry. */
function spriteUrl(name) {
  const url = localAsset('ui/battle', name);
  return url ? `url("${url}")` : '';
}

/**
 * The ring state of the right-hand strategy widget: `passive` for a band without an active skill (all of 盟约), `active`
 * while 规程's strategy skill can be used, `locked` while it cannot (not available, no uses left / cooldown, or short of
 * funds). Exported for the UI tests.
 * @param {any} bandSkill m.private.bandSkill
 * @param {number} funds m.private.funds
 * @returns {'passive'|'active'|'locked'}
 */
export function bandViewState(bandSkill, funds = 0) {
  if (!bandSkill) return 'passive';
  const cost = Number(bandSkill.cost) || 0;
  const noUse = bandSkill.usesLeft != null && Number(bandSkill.usesLeft) <= 0 && !(Number(bandSkill.cooldown) > 0);
  if (bandSkill.available === false || noUse || cost > (Number(funds) || 0)) return 'locked';
  return 'active';
}

/**
 * @param {{ bandId?: string|null, bandSkill?: any, funds?: number, phase?: string|null, round?: number|null }} props
 */
export function BandViewer({ bandId = null, bandSkill = null, funds = 0, phase = null, round = null }) {
  useData('bands', 'local');
  const [open, setOpen] = useState(false);
  const root = useRef(null);
  const band = typeof bandId === 'string' && bandId ? data.lookup('bands', bandId) : null;
  const state = bandViewState(bandSkill, funds);
  const key = `${bandId || ''}:${phase || ''}:${round ?? ''}`;
  useEffect(() => { setOpen(false); }, [key]);
  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => {
      if (e.target instanceof Element && e.target.closest('.gbview')) return;
      setOpen(false);
    };
    const onKey = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown, true);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);
  if (!bandId) return null;
  const plate = spriteUrl('bg_skill_bottom');
  const ring = localAsset('ui/battle', state === 'active' ? 'dc_skill_band_active' : state === 'locked' ? 'dc_skill_band_locked' : 'dc_skill_band_passive');
  const mag = localAsset('ui/battle', 'ic_skill_detail');
  const detail = spriteUrl('bg_skill_detail');
  const sbHandle = spriteUrl('dc_skill_detail_scrollbar');
  const detailStyle = [detail && `--gb-detail:${detail}`, sbHandle && `--gb-sb-handle:${sbHandle}`].filter(Boolean).join(';');
  const toggle = () => setOpen((v) => !v);
  const label = `${t('查看')} · ${t('策略')}`;
  return html`<div class="gbview" ref=${root}>
    <button type="button" class=${cx('gbview__inspect', 'tapx', open && 'is-open')} aria-expanded=${String(open)}
      aria-controls="gbview-detail" aria-label=${label} title=${label} onClick=${toggle}>
      <span class="gbview__plate" style=${plate ? `--gb-plate:${plate}` : undefined} aria-hidden="true"></span>
      <span class="gbview__label" aria-hidden="true">
        ${mag ? html`<img class="gbview__mag" src=${mag} alt="" draggable="false" />` : html`<${Icon} name="search" class="gbview__mag" />`}
        <span>${t('查看')}</span>
      </span>
    </button>
    <button type="button" class=${cx('gbview__band', 'tapx', `is-${state}`, open && 'is-open')} aria-label=${label}
      title=${band?.name || t('策略')} onClick=${toggle}>
      <span class="gbview__band-bg" aria-hidden="true"></span>
      <${BandIcon} bandId=${bandId} class="gbview__icon" />
      ${ring ? html`<img class="gbview__ring" src=${ring} alt="" aria-hidden="true" draggable="false" />` : null}
    </button>
    ${open && band ? html`<div class="gbdetail" id="gbview-detail" role="dialog" aria-label=${t('策略详情')} style=${detailStyle || undefined}>
      <h3 class="gbdetail__title">${band.name}</h3>
      <i class="gbdetail__bar" aria-hidden="true"></i>
      <${RichText} as="p" text=${band.descRaw || band.desc} class="gbdetail__desc" />
    </div>` : null}
  </div>`;
}

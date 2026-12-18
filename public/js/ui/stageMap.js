// public/js/ui/stageMap.js — battlefield map preview (official prefab prefab_auto_chess_stage_info_map_preview:
// a 350×200 card whose 329.94×187.13 image is framed by bg_map with the img_check magnifier at the lower right).
// The map pictures are the local client's arts/ui/stage/mappreviews <stageId>_sub_01..03 textures (常规场地 / 联防场地 /
// 最终领袖场地); a stage without extracted previews renders nothing rather than a broken card.
// Clicking the card (or the magnifier) opens the map in a larger dialog with the sub-field tabs.
import { useEffect, useState } from '../../vendor/hooks.module.js';
import { html, Button, Icon, Modal } from './components.js';
import { localAsset, useData } from '../data.js';
import { stageLabel } from '../screens/lobbyData.js';
import { t } from '../../../shared/i18n.js';

const cx = (...p) => p.flat().filter(Boolean).join(' ');
const MAP_GROUP = 'ui/stage/mappreviews';
const SUB_FIELDS = Object.freeze([{ key: 'sub_01' }, { key: 'sub_02' }, { key: 'sub_03' }]);
const subLabel = (key) => (key === 'sub_01' ? t('常规场地') : key === 'sub_02' ? t('联防场地') : t('最终领袖场地'));

/**
 * The extracted map previews of a stage, in field order (常规 → 联防 → 最终领袖). `local` defaults to the manifest
 * lookup and may be replaced in tests. Exported for the UI tests.
 * @param {string|null|undefined} stageId
 * @param {(group: string, name: string) => string|null} [local]
 * @returns {Array<{ key: string, label: string, url: string }>}
 */
export function stageMapImages(stageId, local = localAsset) {
  if (typeof stageId !== 'string' || !stageId) return [];
  const out = [];
  for (const f of SUB_FIELDS) {
    const url = local(MAP_GROUP, `${stageId}_${f.key}`);
    if (url) out.push({ key: f.key, label: subLabel(f.key), url });
  }
  return out;
}

/**
 * The briefing's map preview card + its enlarged dialog. `stageId` is m.public.stageId, `stageName` the localized name.
 * @param {{ stageId?: string|null, stageName?: string|null }} props
 */
export function StageMapPreview({ stageId = null, stageName = null }) {
  useData('local');
  const [open, setOpen] = useState(false);
  const [pick, setPick] = useState(0);
  useEffect(() => {
    if (!open || typeof document === 'undefined') return undefined;
    document.body.classList.add('stage-map-open');
    return () => document.body.classList.remove('stage-map-open');
  }, [open]);
  const images = stageMapImages(stageId);
  if (!images.length) return null;
  const idx = Math.min(pick, images.length - 1);
  const img = images[idx];
  const title = t('查看战场地图');
  const derived = stageLabel(stageId);
  const given = stageName && stageName !== stageId && stageName !== '—' && !/^act\d+autochess_/.test(stageName) ? stageName : '';
  const name = given || derived || stageId || '';
  const frame = localAsset('ui/outer', 'bg_map');
  const zoom = localAsset('ui/outer', 'img_check');
  const onTabKey = (e) => {
    if (images.length < 2) return;
    const next = e.key === 'ArrowRight' ? (idx + 1) % images.length : e.key === 'ArrowLeft' ? (idx - 1 + images.length) % images.length : null;
    if (next == null) return;
    e.preventDefault();
    setPick(next);
    const tabs = e.currentTarget.querySelectorAll('[role="tab"]');
    tabs?.[next]?.focus();
  };
  return html`<div class="brief-mapwrap">
    <button type="button" class="brief-map tapx" style=${`--map-img:url("${img.url}")`} aria-label=${title} title=${title} onClick=${() => { setPick(0); setOpen(true); }}>
      ${frame ? html`<span class="brief-map__frame" style=${`--map-frame:url("${frame}")`} aria-hidden="true"></span>` : null}
      <img class="brief-map__img" src=${img.url} alt=${name} draggable="false" />
      <span class="brief-map__zoom" aria-hidden="true">
        ${zoom ? html`<img src=${zoom} alt="" draggable="false" />` : html`<${Icon} name="search" />`}
      </span>
    </button>
    <${Modal} open=${open} onClose=${() => setOpen(false)} title=${name || t('战场')} micro="BATTLEFIELD MAP" class="stage-mapmodal" veilClass="stage-mapveil"
      actions=${html`<${Button} variant="secondary" icon="close" data-autofocus data-testid="stage-map-close" onClick=${() => setOpen(false)}>${t('关闭')}<//>`}>
      ${images.length > 1 ? html`<div class="stage-mapmodal__tabs" role="tablist" aria-label=${t('战场地图')} onKeyDown=${onTabKey}>
        ${images.map((im, i) => html`<button key=${im.key} type="button" role="tab" aria-selected=${String(i === idx)}
          tabindex=${i === idx ? '0' : '-1'}
          class=${cx('stage-mapmodal__tab', i === idx && 'is-active')} onClick=${() => setPick(i)}>${im.label}</button>`)}
      </div>` : null}
      <div class="stage-mapmodal__view" style=${`--map-img:url("${img.url}")`}>
        ${frame ? html`<span class="stage-mapmodal__frame" style=${`--map-frame:url("${frame}")`} aria-hidden="true"></span>` : null}
        <img src=${img.url} alt=${`${name} · ${img.label}`} draggable="false" />
      </div>
      <div class="stage-mapmodal__caption">${img.label}</div>
    </${Modal}>
  </div>`;
}

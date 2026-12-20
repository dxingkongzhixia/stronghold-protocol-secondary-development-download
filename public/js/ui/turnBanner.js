// 「请选择策略」 — the strategy draft's your-turn cue, drawn from the official theme prefab
// `banner/effect_choose_self_select` (ac_n_initial theme, clip `panel_your_turn_show`, 1.3333 s): the winking cube
// drops in over a soft radial glow, the second square spins out, the four plus corners expand, and the teal rule with
// the cyan 请选择策略 title fades in before the whole emblem fades out. PrefabView (ui/prefab/view.js) lays it out and
// plays the clip with Web Animations; sprites come from the theme asset pack (prefabs.json + sprites/*.webp).
// screens/bandDraft.js shows it with the 轮到你 sound (co-op only), once the art is in (ui/protocolBoot.js bootArtReady);
// never with prefers-reduced-motion — the draft's header says whose turn it is. Styles: css/screens/protocol-boot.css.
import { useEffect, useMemo, useState } from '../../vendor/hooks.module.js';
import { html } from './components.js';
import { data } from '../data.js';
import { t } from '../../../shared/i18n.js';
import { PrefabView, usePrefabPack } from './prefab/view.js';

/** The official clip's length (prefabs.json: panel_your_turn_show, 1.3333 s). */
export const TURN_BANNER_MS = 1334;
/** The prefab key in the ac_n_initial theme pack. */
export const TURN_BANNER_PREFAB = 'banner/effect_choose_self_select';

/**
 * The 「请选择策略」 cue; calls onDone when it has played.
 * @param {{ onDone?: Function }} props
 */
export function TurnBanner({ onDone }) {
  const [groups, setGroups] = useState(() => data.get('local')?.groups ?? null);
  useEffect(() => {
    if (groups) return undefined;
    let live = true;
    Promise.resolve(data.load?.('local')).then(() => { if (live) setGroups(data.get('local')?.groups ?? null); }).catch(() => {});
    return () => { live = false; };
  }, [groups]);
  const pack = usePrefabPack(groups, 'ac_n_initial', { includeDefault: true });
  const prefab = pack?.doc?.prefabs?.[TURN_BANNER_PREFAB] ?? null;
  const texts = useMemo(() => new Map([[2, t('请选择策略')]]), []);
  useEffect(() => {
    if (!prefab) return undefined;
    const id = setTimeout(() => onDone?.(), TURN_BANNER_MS);
    return () => clearTimeout(id);
  }, [prefab]);
  // if the theme pack never arrives, let the draft go on after a short grace period
  useEffect(() => {
    const id = setTimeout(() => onDone?.(), TURN_BANNER_MS + 2500);
    return () => clearTimeout(id);
  }, []);
  return html`<div class="tbanner" role="status" aria-live="polite" data-testid="turn-banner">
    <span class="tbanner__text">${t('请选择策略')}</span>
    ${pack && prefab ? html`<${PrefabView} pack=${pack} prefab=${prefab} texts=${texts} play=${[{ clip: 'panel_your_turn_show' }]} scale=${1.44} className="tbanner__prefab" />` : null}
  </div>`;
}

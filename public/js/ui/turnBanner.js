// 「请选择策略」 — the strategy draft's your-turn cue, drawn from the official theme prefab
// `banner/effect_choose_self_select` (ac_n_initial theme, clip `panel_your_turn_show`, 1.3333 s): the winking cube
// drops in over a soft radial glow, the second square spins out, the four plus corners expand, and the teal rule with
// the cyan 请选择策略 title fades in before the whole emblem fades out. PrefabView (ui/prefab/view.js) lays it out and
// plays the clip with Web Animations; sprites come from the theme asset pack (prefabs.json + sprites/*.webp).
// The prefab's three ripple rings (root_circle/circle1-3, material m_wipe_circle) and its two additive glows
// (glow_behind / glow_front, material m_add) use textures from the shared fx bundle, not the theme pack; they are
// handed to PrefabView as `art` (uifx_ring.webp / uifx_basicglow.webp, extracted from the client's img_uifx_* sprites).
// screens/bandDraft.js shows it with the 轮到你 sound (co-op only), once the art is in (ui/protocolBoot.js bootArtReady);
// never with prefers-reduced-motion — the draft's header says whose turn it is. Styles: css/screens/protocol-boot.css.
import { useEffect, useMemo, useState } from '../../vendor/hooks.module.js';
import { html } from './components.js';
import { data } from '../data.js';
import { t } from '../../../shared/i18n.js';
import { PrefabView, prefetchPrefabPack, makePack, usePrefabPack } from './prefab/view.js';
import { resolvePath } from './prefab/anim.js';

/** The official clip's length (prefabs.json: panel_your_turn_show, 1.3333 s). */
export const TURN_BANNER_MS = 1334;
/** The prefab key in the ac_n_initial theme pack. */
export const TURN_BANNER_PREFAB = 'banner/effect_choose_self_select';
const THEME = 'ac_n_initial';
const SPRITE_DIR = '/assets/local/themes/ac_n_initial/sprites/';
const RING_URL = `${SPRITE_DIR}uifx_ring.webp`;
const GLOW_URL = `${SPRITE_DIR}uifx_basicglow.webp`;
const MANIFEST_SPRITES = ['bg_circle', 'square_1', 'square_2', 'square_fill_1', 'square_fill_2', 'plus', 'bottom', 'white_sprite'];

/**
 * The prefab nodes the theme pack cannot draw itself: node → the official fx sprite that fills its Image.
 * @param {any} prefab
 */
export function turnBannerArt(prefab) {
  if (!prefab) return null;
  const art = new Map();
  for (const id of ['circle1', 'circle2', 'circle3']) {
    const node = resolvePath(prefab, `root_circle/${id}`);
    if (node) art.set(node, { url: RING_URL, tint: '#18E6B8' });
  }
  for (const name of ['glow_behind', 'glow_front']) {
    const node = resolvePath(prefab, name);
    if (node) art.set(node, { url: GLOW_URL, screen: true });
  }
  return art;
}

/**
 * Warm the banner's prefab pack and decode its sprites while the draft is showing, so my first turn is not delayed by
 * the fetches. @param {Record<string, any>|null|undefined} groups data.get('local').groups
 */
export async function preloadTurnBanner(groups) {
  if (!groups) return;
  let doc;
  try { doc = await prefetchPrefabPack(groups, THEME, { includeDefault: true }); } catch { doc = null; }
  if (!doc) return;
  const pack = makePack(groups, 'themes/ac_n_initial', doc);
  const urls = [...MANIFEST_SPRITES.map((name) => pack.sprite(name)), RING_URL, GLOW_URL].filter(Boolean);
  if (typeof Image === 'undefined') return;
  await Promise.all(urls.map((url) => new Promise((resolve) => {
    const img = new Image();
    img.onload = () => { const done = () => resolve(); if (typeof img.decode === 'function') img.decode().then(done).catch(done); else done(); };
    img.onerror = () => resolve();
    img.src = url;
  })));
}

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
  const pack = usePrefabPack(groups, THEME, { includeDefault: true });
  const prefab = pack?.doc?.prefabs?.[TURN_BANNER_PREFAB] ?? null;
  const art = useMemo(() => turnBannerArt(prefab), [prefab]);
  const texts = useMemo(() => new Map([[2, t('请选择策略')]]), []);
  const play = useMemo(() => [{ clip: 'panel_your_turn_show', fps: 60 }], []);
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
    ${pack && prefab ? html`<${PrefabView} pack=${pack} prefab=${prefab} texts=${texts} art=${art} play=${play} scale=${1.44} className="tbanner__prefab" />` : null}
  </div>`;
}

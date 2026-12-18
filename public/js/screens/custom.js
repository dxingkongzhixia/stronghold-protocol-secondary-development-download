// 选择自编 — 规程's CUSTOM_CHECK step (official enterSteps: INFO_CHECK → BAND_CHECK → CUSTOM_CHECK → BATTLE_CHECK,
// shown as 3/3 like the official client). The player's 自选编队 picks are fixed before the match; here they take at
// most two tier-5 and two tier-6 slots for this run. Each slot is a card: a banned slot (out of this match's shop —
// `priv.diyBanned`) is dimmed with the official 本局禁用 overlay, the rest toggle in and out of the run (gold outline
// for tier 5, orange for tier 6). The right column carries the official tier V / VI emblems and used/limit counters;
// an empty tier shows the official 尚不存在N阶自选编队 placeholder. The screen reuses the official draft top bar and
// player panel (`.draft--official`) and the official btn_confirm artwork for 准备就绪.
import { useState } from '../../vendor/hooks.module.js';
import { html, Icon } from '../ui/components.js';
import { Img, useGameData, PlayerAvatar, BandIcon } from '../ui/gameComponents.js';
import { StepHeader, ExitModal } from '../ui/matchChrome.js';
import { MatchInfoDialog, matchInfoModel } from '../ui/matchInfo.js';
import { MatchEnemies } from '../ui/matchEnemies.js';
import { actions } from '../ui/gameActions.js';
import { useStore } from '../store.js';
import { data } from '../data.js';
import { chessPortraitUrl, profIconUrl, skillRecordIconUrl } from '../ui/assetUrls.js';
import { defaultPick, slotRecord } from '../ui/diyModel.js';
import { sortedPlayers, preGameSteps } from '../ui/gameLogic.js';
import { playerAwardLevel } from './bandDraft.js';
import { t } from '../../../shared/i18n.js';

/** The per-tier take limit (official 自选编队: at most two tier-5 and two tier-6 picks). */
export const CUSTOM_MAX_PER_TIER = 2;

/**
 * Toggle a slot in the run's custom picks. Returns the next picked id list, or null when the slot is unknown or its
 * tier already holds CUSTOM_MAX_PER_TIER picks (a removal always succeeds).
 * @param {Array<{slotId:string,tier:number}>} slots
 * @param {string[]} picked
 * @param {string} slotId
 * @returns {string[]|null}
 */
export function toggleCustomPick(slots, picked, slotId) {
  const list = Array.isArray(picked) ? picked.slice() : [];
  const slot = (Array.isArray(slots) ? slots : []).find((s) => s && s.slotId === slotId);
  if (!slot) return null;
  const at = list.indexOf(slotId);
  if (at >= 0) {
    list.splice(at, 1);
    return list;
  }
  const used = (Array.isArray(slots) ? slots : []).filter((s) => s && s.tier === slot.tier && list.includes(s.slotId)).length;
  if (used >= CUSTOM_MAX_PER_TIER) return null;
  list.push(slotId);
  return list;
}

function avatarFallback(p, i) {
  const n = String((((p?.seat ?? i) % 15) + 15) % 15 + 1).padStart(2, '0');
  return `/assets/local/ui/outer/avatar_def_${n}.png`;
}

function PersonSilhouette() {
  return html`<svg class="custom__sil-svg" viewBox="0 0 16 24" aria-hidden="true" focusable="false">
    <circle cx="8" cy="5" r="3.4" fill="currentColor" />
    <path d="M8 9.2c-3.6 0-6.4 2.6-7.2 6.4L.2 19h4.2l.5 4.2h6.2l.5-4.2h4.2l-.6-3.4C14.4 11.8 11.6 9.2 8 9.2Z" fill="currentColor" />
  </svg>`;
}

export function CustomScreen() {
  const pub = useStore((s) => s.match.public);
  const priv = useStore((s) => s.match.private);
  const gd = useGameData();
  const [exit, setExit] = useState(false);
  const [sending, setSending] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);
  const custom = priv?.custom || null;
  const slots = custom?.slots || [];
  const banned = new Set(Array.isArray(priv?.diyBanned) ? priv.diyBanned : []);
  const rawPicked = Array.isArray(custom?.picked) ? custom.picked : [];
  // banned slots cannot be carried into the run; keep them out of the visible picks & the tier counters
  const picked = rawPicked.filter((id) => !banned.has(id));
  const pickedSet = new Set(picked);
  const ready = !!custom?.ready;
  const players = sortedPlayers(pub);
  const myId = priv?.playerId ?? pub?.myId ?? null;
  const readyN = pub?.custom?.ready ?? players.filter((p) => p.customReady !== undefined ? !!p.customReady : (p.playerId === myId ? ready : !!p.ready)).length;
  // one ready-area silhouette per player in the room (solo → 1, full co-op → 4)
  const roomCount = Math.max(1, Math.min(4, players.length || Number(pub?.custom?.total) || 1));
    const step = (gd.config?.timers?.enterSteps || []).find((s) => s && s.step === 'CUSTOM_CHECK');
  const totalSteps = preGameSteps(gd.config);
  const shownSteps = Math.min(3, totalSteps);
  const mode = gd.config?.modes?.[pub?.modeId] || null;
  const info = infoOpen ? matchInfoModel(pub, {
    bonds: gd.list('bonds'), chess: gd.chess, mode, priv,
    diyData: { chess: data.get('chess'), backups: data.get('backups') },
  }) : null;
  const m = gd?.m || data.get('assets');
  const D = { chess: data.get('chess'), backups: data.get('backups') };

  const pick = async (slot) => {
    if (ready || sending || !slot || banned.has(slot.slotId)) return;
    const next = toggleCustomPick(slots, picked, slot.slotId);
    if (!next) return;
    setSending(true);
    try { await actions.custom(next); } finally { setSending(false); }
  };
  const confirm = async () => {
    if (ready || sending) return;
    setSending(true);
    try {
      // drop any banned ids a server default may have carried before marking ready
      const dirty = rawPicked.length !== picked.length || rawPicked.some((id) => banned.has(id));
      if (dirty) await actions.custom(picked);
      await actions.customReady(true);
    } finally { setSending(false); }
  };

  const card = (s) => {
    const isBanned = banned.has(s.slotId);
    const on = !isBanned && pickedSet.has(s.slotId);
    const list = slots.filter((x) => x.tier === s.tier && !banned.has(x.slotId));
    const used = list.filter((x) => pickedSet.has(x.slotId)).length;
    const full = !on && !isBanned && used >= CUSTOM_MAX_PER_TIER;
    let rec;
    try {
      const dp = defaultPick(s.charId, s.slotId, D) || { charId: s.charId };
      rec = slotRecord(s.slotId, dp, D) || null;
    } catch { rec = null; }
    const name = rec?.name || s.name || s.charId;
    const art = rec ? chessPortraitUrl(m, rec) : null;
    const prof = rec ? profIconUrl(m, rec.profession) : null;
    let skill;
    try { skill = rec?.skill ? skillRecordIconUrl(m, rec.skill, { empty: false }) : null; } catch { skill = null; }
    const stars = Math.max(1, Math.min(6, Math.round(Number(rec?.rarity) || 6)));
    const badge = s.tier === 6 ? 'VI' : 'V';
    return html`<button key=${s.slotId} type="button" class=${`diycard diycard--t${s.tier}${on ? ' is-on' : ''}${isBanned ? ' is-banned' : ''}${full ? ' is-full' : ''}`} data-banned=${isBanned ? 'true' : 'false'} disabled=${ready || sending || isBanned || full} onClick=${() => pick(s)}>
      <span class=${`diycard__badge diycard__badge--t${s.tier}`}>${badge}</span>
      <span class="diycard__art">
        ${art ? html`<${Img} src=${art} alt="" fallback=${html`<span class="diycard__ph">${[name][0] || '?'}</span>`} />` : html`<span class="diycard__ph">${[name][0] || '?'}</span>`}
        ${prof ? html`<span class="diycard__prof"><${Img} src=${prof} alt="" /></span>` : null}
        <span class="diycard__stats">
          <span class="diycard__stat diycard__stat--mod"><i aria-hidden="true"></i><b>${s.tier === 6 ? 3 : 1}</b></span>
          <span class="diycard__stat diycard__stat--lv"><i aria-hidden="true"></i><b>60</b></span>
        </span>
        <span class="diycard__kit">
          <span class="diycard__skill">${skill ? html`<${Img} src=${skill} alt="" />` : html`<${Icon} name="skill" />`}</span>
          <span class="diycard__equip" aria-hidden="true"><${Icon} name="close" /></span>
        </span>
        ${isBanned ? html`<span class="diycard__ban"><img src="/assets/local/ui/outer/ban.png" alt="" draggable="false" /><span>${t('本局禁用')}</span></span>` : null}
      </span>
      <span class="diycard__stars" aria-hidden="true">${'★'.repeat(stars)}</span>
      <b class="diycard__name">${name}</b>
      ${!isBanned ? html`<span class="diycard__mark" aria-hidden="true">✦</span>` : html`<span class="diycard__mark diycard__mark--ban" aria-hidden="true"></span>`}
      ${on ? html`<span class="diycard__check"><${Icon} name="check" /></span>` : null}
    </button>`;
  };

  const tierSection = (tier) => {
    const list = slots.filter((s) => s.tier === tier);
    const usable = list.filter((s) => !banned.has(s.slotId));
    const used = usable.filter((s) => pickedSet.has(s.slotId)).length;
    const emblem = usable.length ? 'c' : 'g';
    return html`<div class=${`custom__tier custom__tier--${tier}`} data-tier=${tier}>
      ${list.length
        ? html`<div class="custom__cards">${list.map(card)}</div>`
        : html`<div class="custom__placeholder"><img src="/assets/local/ui/outer/empty.png" alt="" draggable="false" /><span>${t('尚不存在{tier}阶自选编队', { tier })}</span></div>`}
      <div class=${`custom__level custom__level--${tier}`}>
        <img class="custom__level-emblem" src=${`/assets/local/ui/outer/diy_choose_level_icon_${tier}_${emblem}.png`} alt="" draggable="false" />
        <span class="custom__counter"><b>${used}</b>/${CUSTOM_MAX_PER_TIER}</span>
      </div>
      
    </div>`;
  };

  const shownPlayers = players;
  const lone = shownPlayers.length === 1;

  return html`<div class="screen custom custom--official draft--official">
    <div class="brief__bg" aria-hidden="true"></div>
    <${StepHeader}
      step=${3}
      of=${shownSteps}
      title=${t('确定自选编队')}
      micro="CUSTOM // CUSTOM CHECK"
      pub=${pub}
      total=${step?.time ?? 30}
      onExit=${() => setExit(true)}
      showGuide=${false}
      lead=${html`<img class="stephead__mascot" src="/assets/local/themes/ac_n_initial/sprites/img_char_spine_outer.webp" alt="" draggable="false" />`}
      extra=${html`<button class="stephead__info" type="button" onClick=${() => setInfoOpen(true)}><${Icon} name="search" /><span>${t('本局信息')}</span></button>`}
    />
    <main class="custom__layout">
      <aside class=${`draft-order custom__order${lone ? ' is-lone' : ''}`}>
        <div class="draft-order__radar" aria-hidden="true"></div>
        <span class="draft-order__deco" aria-hidden="true"></span>
        ${shownPlayers.map((p, i) => {
          const isMe = p.playerId === myId;
          const bandId = p.bandId || (isMe ? priv?.bandId : null) || null;
          const isReady = p.customReady !== undefined ? !!p.customReady : (isMe ? ready : !!p.ready);
          const award = playerAwardLevel(p, { self: isMe, localTrophies: 0, medals: gd.config?.trophies?.medals, fallbackIndex: i });
          return html`<div key=${p.playerId} class=${`dorder dorder--c${i % 4}${isMe ? ' is-cur is-self' : ''}${isReady ? ' is-done is-ready' : ''}`}>
            <div class="dorder__card">
              <${PlayerAvatar} player=${p} self=${isMe} fallbackSrc=${avatarFallback(p, i)} />
              <div class="dorder__text">
                <b class="dorder__name"><span class="dorder__pname">${p.name || t('博士')}</span>${p.agent ? html`<span class="dorder__ai">AGENT</span>` : p.isBot ? html`<span class="dorder__ai">AI</span>` : null}</b>
                <img class="dorder__award" src=${`/assets/local/ui/outer/trophy_level${award}_icon.png`} alt="" draggable="false" />
              </div>
            </div>
            <span class=${`dorder__box ${bandId ? 'is-picked' : 'is-waiting'}${isMe && bandId ? ' is-self-picked' : ''}`}>
              ${bandId ? html`<span class="dorder__band"><${BandIcon} bandId=${bandId} size="md" /></span>
                <img class="dorder__zoom" src="/assets/local/ui/outer/btn_check_player_team.png" alt="" draggable="false" />` : html`<span class="dorder__waitbox"><img class="dorder__waiting" src="/assets/local/ui/outer/player_card_waiting.png" alt="" draggable="false" /></span>`}
              ${isReady ? html`<img class="dorder__done" src="/assets/local/ui/outer/player_card_ready.png" alt="" draggable="false" />` : null}
            </span>
          </div>`;
        })}
        <button class="custom__chat" type="button"><span class="custom__chat-ico" aria-hidden="true"><${Icon} name="chat" /></span><span>${t('交流')}</span></button>
      </aside>
      <section class="custom__stage">
        <div class="custom__panel">
          ${tierSection(5)}
          ${tierSection(6)}
        </div>
        <div class="custom__bottom">
          <p class="custom__note"><span class="custom__note-ico" aria-hidden="true">!</span><span>*${t('阵容不完整的盟约难以在模拟中激活')}</span></p>
          <div class="custom__ready" aria-label=${t('已就绪')}>
            <div class="custom__ready-row">
              <img class="custom__br" src="/assets/local/ui/outer/img_player_list_frame.png" alt="" draggable="false" />
              <span class="custom__people">${Array.from({ length: roomCount }, (_, i) => html`<span key=${i} class=${`custom__sil${i < readyN ? ' is-on' : ''}`}><${PersonSilhouette} /></span>`)}</span>
              <img class="custom__br is-right" src="/assets/local/ui/outer/img_player_list_frame.png" alt="" draggable="false" />
            </div>
            <span class="custom__ready-label">${t('已就绪')}</span>
          </div>
          <button class=${`custom__cta${ready ? ' is-ready' : ''}`} type="button" disabled=${ready || sending} onClick=${confirm}>
            <span>${ready ? t('已就绪') : t('准备就绪')}</span>
          </button>
        </div>
      </section>
    </main>
    <${ExitModal} open=${exit} onClose=${() => setExit(false)} solo=${String(pub?.modeId || '').includes('single')} />
    <${MatchInfoDialog} open=${infoOpen} onClose=${() => setInfoOpen(false)} model=${info} enemies=${infoOpen ? html`<${MatchEnemies} pub=${pub} gd=${gd} />` : null} />
  </div>`;
}

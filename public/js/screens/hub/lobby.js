// Hub lobby (new main interface, admin-switchable): the special 0.3.0 fork's cinematic hub — a procedural fortress
// backdrop, a centred emblem/radar, side tiles for the utility entries and three large mode entries that open a
// full-screen 选择模拟协议 page (isometric scene + difficulty cards). The classic lobby (screens/lobby.js) is kept
// intact; both screens share the same store, net actions and feature overlays.
//
// Every Hub feature is reachable here: 公开房间, 更新日志, 加入同盟/观战, 最近密钥, 野排队列,
// 测试房间, 公开可见性, S.W.E.E.P., 干员调配, 统计, 账号, 设置, 玩法说明, 大厅背景. The Hub deliberately drops
// 作战提示 and 资料库 (they stay in the classic lobby). `?room=` deep links and room-state routing are handled by
// main.js and never touched by the skin.
//
// Styles: css/screens/hub.css (ported from the fork with its GPL attribution; classic styles untouched).

import { useEffect, useRef, useState } from '../../../vendor/hooks.module.js';
import { DIFFICULTIES, DIFFICULTY_NAMES, DIFFICULTY_COLORS, ROOM_CODE_LEN, MAX_SEATS, MAX_SPECTATORS, ERR } from '../../../../shared/constants.js';
import { html, Button, Icon, MicroLabel, Modal, TextField, PingPill, AvatarFrame, Tooltip, Spinner, DifficultyIcon, doctorNo, Tabs, RoleTag, confirmDialog } from '../../ui/components.js';
import { toast, toastError } from '../../ui/toasts.js';
import { openStats } from '../stats.js';
import { SweepReport } from '../sweep.js';
import { AchievementEntry, AchievementPanel } from '../../ui/achievements.js';
import { PreviewPluginPanel } from '../../ui/previewPlugins.js';
import { LoadoutButton } from '../loadout.js';
import { SettingsButton } from '../../ui/settings.js';
import { MusicButton, MusicPanel } from '../../ui/musicPicker.js';
import { GuideButton } from '../../ui/guide.js';
import { NoticesButton } from '../../ui/notices.js';
import { AccountDialog } from '../../ui/account.js';
import { avatarUrl } from '../../ui/assetUrls.js';
import { Sprite } from '../../ui/gameComponents.js';
import { ChangelogOverlay } from '../../ui/community.js';
import { OnlineOverlay } from '../online.js';
import { PublicRoomsScreen } from '../rooms.js';
import { net, identity } from '../../net.js';
import { store, useStore, shallowEqual, loadPref, savePref, setRoomsReturn, consumeRoomsReturn, setProtocolReturn, consumeProtocolReturn, setOnlineOpen, setOnlineFilter, setOnlineStatsReturn } from '../../store.js';
import { data, useData, localAsset } from '../../data.js';
import { t } from '../../../../shared/i18n.js';
import { MODE_CARDS, difficultyInfo, normalizeCode, codeArg, remembersRoomOrigin } from '../lobbyData.js';
import { Emblem } from '../title.js';
import { HubBackdrop, HubRadar, BackdropGlyph, BackdropSettings } from '../../ui/hub/backdrop.js';
import { useHubBackdrop, backdropTheme } from '../../ui/hub/appearance.js';
import { RegulationBackdrop, seasonOf, REGULATION, REGULATION_ART } from '../../ui/regulationBackdrop.js';
import { VersionChip } from '../../ui/versionChip.js';
import { hubVersion, roomVersion, versionById } from '../../versions.js';
import { ProtocolScene } from '../../ui/hub/protocolScene.js';
import { contentSet } from '../../content.js';

/** The card's own picture (the reference row carries art, not a wire icon): one drawing per mode. */
function ModeArt({ id }) {
  const common = { class: 'hub-entry__art', viewBox: '0 0 64 64', 'aria-hidden': 'true', fill: 'none' };
  if (id === 'solo') {
    return html`<svg ...${common}>
      <circle cx="32" cy="21" r="9.5" stroke="currentColor" stroke-width="2.6" />
      <path d="M12 56c0-11.3 9-19.5 20-19.5S52 44.7 52 56" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" />
    </svg>`;
  }
  if (id === 'coop') {
    return html`<svg ...${common}>
      <path d="M32 4c1.6 14.6 7.4 22.4 22 24.4C39.4 30.4 33.6 38.2 32 52.8 30.4 38.2 24.6 30.4 10 28.4 24.6 26.4 30.4 18.6 32 4z" stroke="currentColor" stroke-width="2.4" stroke-linejoin="round" />
      <rect x="27.5" y="24" width="9" height="9" fill="currentColor" />
      <path d="M18 44h28" stroke="currentColor" stroke-width="1.6" opacity=".5" />
    </svg>`;
  }
  return html`<svg ...${common}>
    <circle cx="32" cy="32" r="25" stroke="currentColor" stroke-width="1.5" opacity=".45" />
    <circle cx="32" cy="32" r="17" stroke="currentColor" stroke-width="1.5" opacity=".7" />
    <circle cx="32" cy="32" r="9" stroke="currentColor" stroke-width="1.8" />
    <path d="M32 32 53 17" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" />
    <circle cx="43" cy="42" r="2.6" fill="currentColor" />
  </svg>`;
}

/** A hub mode entry (bottom-right): the fork's big bracket button, laid out like the official three-card row. */
function HubEntry({ card, tone = 'mint', disabled = false, featured = false, onClick }) {
  return html`<button type="button" class=${`hub-entry hub-entry--${tone} hub-entry--${card.id}${featured ? ' is-featured' : ''}`} disabled=${disabled} onClick=${onClick}>
    <${ModeArt} id=${card.id} />
    <span class="hub-entry__en">${card.en}</span>
    <span class="hub-entry__name">${t(card.name)}</span>
    <span class="hub-entry__corner" aria-hidden="true"></span>
  </button>`;
}

/** A side utility tile (join / rooms / codex / records). */
function HubTile({ icon, label, en, onClick }) {
  return html`<button type="button" class="hub-tile" onClick=${onClick}>
    <span class="hub-tile__icon"><${Icon} name=${icon} /></span>
    <span class="hub-tile__text"><span class="hub-tile__label">${label}</span><span class="hub-tile__en">${en}</span></span>
  </button>`;
}

/** The bright plate used for S.W.E.E.P. (same look as the fork's report plate). */
function SweepPlate({ onClick }) {
  return html`<button type="button" class="hub-plate hub-plate--sweep" onClick=${onClick}>
    <span class="hub-plate__glyph"><${Icon} name="book" /></span>
    <span class="hub-plate__label">${t('S.W.E.E.P.报告')}</span><span class="hub-plate__tag">REPORT</span>
  </button>`;
}

/** The room's official version label; a room without `version` is the default. */
const roomVersionName = (room) => {
  const v = versionById(roomVersion(room));
  return v ? t(v.label) : '';
};

/**
 * 公开房间 (adapted from the reference hub's RECRUITING panel): the live public co-op rooms of /online/api — the
 * waiting ones (组队中, 加入) and the ones already playing (正在模拟, 观战), four at most, each with 原版 / MOD and the
 * occupied seats; 全部 opens the full directory. Token-free and read-only; the same endpoint the classic lobby's
 * 公开同盟 chips and the 在线 overlay use.
 */
function PublicRoomsPanel({ onAll, onJoin, onSpectate }) {
  const [rooms, setRooms] = useState(null);
  const [total, setTotal] = useState(0);
  useEffect(() => {
    let alive = true;
    const tick = async () => {
      try {
        const r = await fetch('/online/api', { cache: 'no-store' });
        if (!r.ok) return;
        const j = await r.json();
        const waiting = (Array.isArray(j.openRooms) ? j.openRooms : [])
          .filter((x) => !x.full).map((x) => ({ ...x, state: 'lobby' }));
        const playing = (Array.isArray(j.playRooms) ? j.playRooms : [])
          .sort((a, b) => (Number(b.bots > 0) - Number(a.bots > 0)) || ((b.spectators || 0) - (a.spectators || 0)) || (b.humans - a.humans))
          .map((x) => ({ ...x, state: 'playing' }));
        // 组队中 first (they can still take a player), then the 模拟中 rooms with AI, then the most watchers; three at most.
        const all = [...waiting, ...playing];
        if (alive) {
          setRooms(all.slice(0, 3));
          // The real totals from the server: the list above is capped (four playing rooms), so counting it under-reports
          // while the directory lists them all (owner 2026-11-02: the badge said 4 while the directory listed 5).
          const c = j.counts?.rooms;
          setTotal(c ? (Number(c.open) || 0) + (Number(c.play) || 0) : all.length);
        }
      } catch { /* keep the last list */ }
    };
    tick();
    const id = setInterval(tick, 4000);
    return () => { alive = false; clearInterval(id); };
  }, []);
  const list = rooms || [];
  return html`<section class="hub-public" aria-label=${t('公开房间')} data-testid="hub-public-rooms">
    <div class="hub-public__head">
      <span class="hub-public__title"><${Icon} name="users" />${t('公开房间')}<b class="num">${total}</b></span>
      <button type="button" class="hub-public__all" onClick=${onAll}>${t('全部')}<${Icon} name="chevronRight" /></button>
    </div>
    <div class="hub-public__list">
      ${list.length ? list.map((r) => html`<div key=${r.code} class="hub-public__row">
        <div class="hub-public__rowhead">
          <span class="hub-public__name" title=${r.host || ''}>${t('{host}的同盟', { host: r.host || t('博士') })}</span>
          <button type="button" class=${`hub-public__join${r.state === 'playing' ? ' is-watch' : ''}`}
            onClick=${() => (r.state === 'playing' ? onSpectate(r.code) : onJoin(r.code))}>
            ${r.state === 'playing' ? t('观战') : t('加入')}
          </button>
        </div>
        <div class="hub-public__meta">
          <span class=${`hub-public__state${r.state === 'playing' ? ' is-live' : ''}`}>${r.state === 'playing' ? t('正在模拟') : t('组队中')}</span>
          <span class="hub-public__version">${roomVersionName(r)}</span>
          <span class=${`hub-public__mod${r.modded ? ' is-mod' : ''}`}>${r.modded ? 'MOD' : t('原版')}</span>
          <span class="hub-public__diff">${r.difficultyName || ''}</span>
          <span class="hub-public__seats num"><${Icon} name="users" />${r.humans}/${MAX_SEATS}</span>
        </div>
      </div>`) : html`<p class="hub-public__empty">${rooms ? t('暂无公开房间') : t('正在连接…')}</p>`}
    </div>
  </section>`;
}

/** Server-side online count (the header badge; clicking opens the player list). */
function OnlineBadge({ onOpen }) {
  const [n, setN] = useState(null);
  useEffect(() => {
    let alive = true;
    const tick = async () => {
      try {
        const r = await fetch('/healthz', { cache: 'no-store' });
        if (!r.ok) return;
        const j = await r.json();
        if (alive && Number.isFinite(j.online)) setN(j.online);
      } catch { /* offline: keep the last value */ }
    };
    tick();
    const id = setInterval(tick, 15000);
    return () => { alive = false; clearInterval(id); };
  }, []);
  return html`<button type="button" class="online-badge" title=${t('查看在线玩家')} onClick=${onOpen}>
    <${Icon} name="users" /><span>${t('在线')}</span><b class="num">${n == null ? '—' : n}</b>
  </button>`;
}

/** The 野排 queue strip: head count, difficulty and the AI-backfill countdown. */
function QueuePanel({ mm, onCancel, onView }) {
  if (!mm?.queued) return null;
  const need = Number.isFinite(mm.need) && mm.need > 0 ? mm.need : MAX_SEATS;
  const waiting = Number.isFinite(mm.waiting) ? Math.max(0, mm.waiting) : 0;
  const elapsed = Math.max(0, Math.floor((mm.elapsedMs || 0) / 1000));
  const left = Math.max(0, Math.ceil(((mm.deadlineMs || 0) - Date.now()) / 1000));
  const clock = (s) => s < 60 ? `${s}s` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  return html`<div class="match-queue brackets" role="status" aria-live="polite">
    <div class="match-queue__head"><${Icon} name="signal" /><div><${MicroLabel} tone="mint">ALLIANCE MATCHMAKING<//>
      <b>${t('正在寻找同盟队友')}</b></div><span class="num">${waiting}/${need}</span></div>
    <div class="match-queue__meta">
      <span>${t('难度')} <b>${mm.difficulty ? t(DIFFICULTY_NAMES[mm.difficulty]) : '-'}</b></span>
      <span>${t('已等待')} <b class="num">${clock(elapsed)}</b></span>
      <span class="num">${left > 0 ? t('{left} 后由 AI 补位开局', { left: clock(left) }) : t('正在组队…')}</span>
    </div>
    <div class="match-queue__actions">
      <${Button} variant="secondary" size="sm" icon="search" onClick=${onView}>${t('查看')}<//>
      <${Button} variant="secondary" size="sm" icon="close" onClick=${onCancel}>${t('退出匹配')}<//>
    </div>
  </div>`;
}

/** The hand-drawn ring of the 已选定 stamp (two loose strokes, copied from the upstream lobby). */
function StampRing() {
  return html`<svg class="pcard__ring" viewBox="0 0 120 100" aria-hidden="true" focusable="false">
    <path pathLength="1" d="M18 62C6 34 34 8 70 10c34 2 48 30 38 54-10 24-46 32-72 22C20 80 10 66 16 50" />
    <path pathLength="1" d="M30 20c22-14 62-12 78 10 12 18 4 44-16 54" />
  </svg>`;
}

/** One difficulty card in the protocol page. */
function ProtocolCard({ roomMode, difficulty, selected, onSelect }) {
  const info = difficultyInfo(roomMode, difficulty);
  return html`<button type="button" class=${`pcard${selected ? ' is-on' : ''}`} style=${`--d-color:${DIFFICULTY_COLORS[difficulty]}`}
      onClick=${() => onSelect(difficulty)} aria-pressed=${selected ? 'true' : 'false'}>
    <span class="pcard__glow" aria-hidden="true"></span>
    <span class="pcard__head"><${DifficultyIcon} difficulty=${difficulty} class="pcard__glyph" />
      <span class="pcard__name">${t(DIFFICULTY_NAMES[difficulty])}</span></span>
    <span class="pcard__desc">${info.desc}</span>
    <span class="pcard__effects">${info.effects.map((e) => html`<span key=${e}>${e}</span>`)}</span>
    <span class="pcard__meta">
      ${info.code ? html`<span class="num">${info.code}</span>` : null}
      <span><b class="num">${info.rounds}</b> ${t('回合')}${info.hidden ? t(' + 隐秘核心') : ''}</span>
      ${info.stageNote ? html`<span>${info.stageNote}</span>` : null}
    </span>
    <span class="pcard__stamp" aria-hidden="true"><${StampRing} /><span class="pcard__tick"><${Icon} name="check" /></span><span class="pcard__ok">${t('已选定')}</span></span>
  </button>`;
}

/** The reference's little scout: it walks on the scanning wave — the legs, the hop, the eyes and the skyline all move. */
function Scout() {
  const sky = 'M10 70h8v-14h6v14h10v-24h6v24h12v-10h6v10h20v-18h4v-6h4v24h18v-12h6v12h10v-20h6v20h14v-8h8v8';
  return html`<svg class="mm-scout" viewBox="0 0 240 90" aria-hidden="true" focusable="false">
    <path class="mm-scout__wave" d="M0 58 C30 40 50 76 80 58 S130 40 160 58 S210 76 240 58" />
    <g class="mm-scout__sky">
      ${[-120, 0, 120, 240].map((x) => html`<path key=${x} transform=${`translate(${x} 0)`} d=${sky} />`)}
    </g>
    <g class="mm-scout__bot">
      <rect x="104" y="34" width="26" height="22" rx="3" />
      <rect class="mm-scout__eye" x="110" y="41" width="4" height="5" />
      <rect class="mm-scout__eye mm-scout__eye--r" x="120" y="41" width="4" height="5" />
      <rect x="114" y="26" width="6" height="8" />
      <rect x="112" y="22" width="10" height="4" />
      <rect class="mm-scout__leg mm-scout__leg--a" x="108" y="56" width="5" height="7" />
      <rect class="mm-scout__leg mm-scout__leg--b" x="121" y="56" width="5" height="7" />
    </g>
    <line class="mm-scout__ground" x1="60" y1="70" x2="180" y2="70" />
    <text x="120" y="84" text-anchor="middle">SCANNING · · ·</text>
  </svg>`;
}

/**
 * 同盟集结: the searching state of 同盟匹配 (the official reference: big 搜寻中… with the elapsed clock, the search
 * chips, the SCANNING chart, the pool note and the red 停止搜寻). It reads the same `mm` state the queue strip does.
 */
function SearchPanel({ difficulty, mm, color, onCancel }) {
  const need = Number.isFinite(mm?.need) && mm.need > 0 ? mm.need : MAX_SEATS;
  const waiting = Number.isFinite(mm?.waiting) ? Math.max(0, mm.waiting) : 1;
  const elapsed = Math.max(0, Math.floor((mm?.elapsedMs || 0) / 1000));
  const left = Math.max(0, Math.ceil(((mm?.deadlineMs || 0) - Date.now()) / 1000));
  const clock = (s) => s < 60 ? `${s}s` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  const leftText = left > 0 ? t('{left} 后由 AI 补位', { left: clock(left) }) : t('正在组队…');
  return html`<div class="mm-search" role="status" aria-live="polite">
    <div class="mm-search__brand"><i aria-hidden="true"></i>STRONGHOLD PROTOCOL</div>
    <div class="mm-search__title"><h3>${t('搜寻中…')}</h3><span class="num">(${clock(elapsed)})</span></div>
    <div class="mm-search__chips">
      <span class="mm-chip is-on"><${Icon} name="signal" />${t('多人匹配')}</span>
      <span class="mm-chip" style=${`--chip-c:${color}`}><${DifficultyIcon} difficulty=${difficulty} />${t(DIFFICULTY_NAMES[difficulty])}</span>
      <span class="mm-chip"><${Icon} name="shield" />${t('标准规则')}</span>
    </div>
    <div class="mm-search__scene" aria-hidden="true">
      <i class="mm-cross mm-cross--tl"></i><i class="mm-cross mm-cross--tr"></i>
      <${Scout} />
      <i class="mm-cross mm-cross--bl"></i><i class="mm-cross mm-cross--br"></i>
    </div>
    <p class="mm-search__desc">${t('进入共享池，最多 5 分钟凑齐 4 人，不足由 AI 补位')}</p>
    <p class="mm-search__wait">${t('正在寻找同盟队友 {waiting}/{need} · 已等待 {elapsed} · {left}', {
      waiting, need, elapsed: clock(elapsed), left: leftText })}</p>
    <p class="mm-search__scope">${t('所选范围最多等待 {n} 人（含你）', { n: need })}</p>
    <button type="button" class="mm-search__stop" onClick=${onCancel}>
      <span class="mm-search__stopmark" aria-hidden="true"><${Icon} name="close" /></span>${t('停止搜寻')}
    </button>
  </div>`;
}

/**
 * 选择模拟协议: the fork's full-screen difficulty page. It never mutates the classic lobby — the caller owns the
 * create/queue actions and receives `onStart`.
 */
function ProtocolPage({ mode, difficulty, onDifficulty, onClose, online, busy, isPublic, onPublic, testMode, asTest, onTest,
  blockedReason, needAccount, onStart, queued = false, mm = null, onCancel }) {
  const card = MODE_CARDS.find((c) => c.id === mode) || MODE_CARDS[0];
  const info = difficultyInfo(mode === 'mm' ? 'coop' : mode, difficulty);
  const color = DIFFICULTY_COLORS[difficulty];
  const searching = !!queued && mode === 'mm';
  const startLabel = queued ? t('退出匹配')
    : mode === 'solo' ? t('开始独立模拟') : mode === 'mm' ? t('搜寻队友') : t('创建同盟');
  const blocked = !online || !!busy || (!queued && (!!blockedReason || (mode === 'mm' && needAccount)));
  const clock = (s) => s < 60 ? `${s}s` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  const queueHint = (() => {
    if (!queued) return null;
    const need = Number.isFinite(mm?.need) && mm.need > 0 ? mm.need : MAX_SEATS;
    const waiting = Number.isFinite(mm?.waiting) ? Math.max(0, mm.waiting) : 0;
    const left = Math.max(0, Math.ceil(((mm?.deadlineMs || 0) - Date.now()) / 1000));
    return t('正在寻找同盟队友 {waiting}/{need} · 已等待 {elapsed} · {left}', {
      waiting, need, elapsed: clock(Math.max(0, Math.floor((mm?.elapsedMs || 0) / 1000))), left: left > 0 ? t('{left} 后由 AI 补位', { left: clock(left) }) : t('正在组队…'),
    });
  })();
  const hint = queued ? queueHint : !online ? t('正在连接服务器…') : needAccount ? t('需先在标题页登录 / 注册账号') : blockedReason
    || (mode === 'coop' ? (isPublic ? t('公开：其他博士可在大厅「公开房间」直接加入')
      : t('不公开：仅凭同盟密钥加入')) : mode === 'mm' ? t('进入共享池，最多 5 分钟凑齐 4 人，不足由 AI 补位')
      : t('创建后即可开始模拟'));
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') { e.preventDefault(); onClose(); } };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return html`<main class="screen protocol-screen" aria-label=${`${t(card.name)} · ${t('选择模拟协议')}`}>
    <div class=${`proto${searching ? ' is-searching' : ''}`} style=${`--d-color:${color}`}>
      <div class="proto__bg" aria-hidden="true"></div>
      <header class="proto-top">
        <button type="button" class="proto-back" onClick=${onClose} title=${t('返回大厅')} aria-label=${t('返回大厅')}>
          <${Icon} name="chevronLeft" /><span class="proto-back__home"><${Icon} name="rook" /></span>
        </button>
        <div class="proto-title">
          <h2>${searching ? t('同盟集结') : t('选择模拟协议')}</h2>
          <span class="proto-title__mode">${searching ? t('多人匹配') : t(card.name)}<i>${searching ? 'PUBLIC MATCHMAKING' : card.en}</i></span>
        </div>
      </header>
      <div class="proto-body">
        <section class="proto-stage">
          <${ProtocolScene} key=${difficulty} difficulty=${difficulty} />
          ${searching ? null : html`<div class="proto-brief">
            <span class="proto-brief__code num">${info.code}</span>
            <b class="proto-brief__name">${t(DIFFICULTY_NAMES[difficulty])}</b>
            <p>${t(card.desc, card.params)}</p>
          </div>`}
        </section>
        <section class=${`proto-side${searching ? ' proto-side--search' : ''}`}>
          ${searching ? html`<${SearchPanel} difficulty=${difficulty} mm=${mm} color=${color} onCancel=${onCancel} />` : html`
          <div class="proto-list" aria-label=${t('模拟难度')}>
            ${DIFFICULTIES.map((d) => html`<${ProtocolCard} key=${d} roomMode=${mode === 'mm' ? 'coop' : mode}
              difficulty=${d} selected=${difficulty === d} onSelect=${onDifficulty} />`)}
          </div>
          <div class="proto-foot">
            ${mode === 'coop' ? html`<div class="proto-vis">
              <span class="t-dim">${t('房间可见性')}</span>
              <${Tabs} size="sm" value=${isPublic ? 'public' : 'private'} onChange=${onPublic}
                items=${[{ id: 'public', label: t('公开') }, { id: 'private', label: t('不公开') }]} />
            </div>` : null}
            ${testMode && mode !== 'mm' ? html`<label class="proto-test">
              <input type="checkbox" checked=${asTest} onChange=${(e) => onTest(!!e.currentTarget.checked)} />
              <span>${t('测试房间')}</span>
            </label>` : null}
            <p class="proto-hint">${hint}</p>
            <button type="button" class="proto-start" disabled=${blocked} onClick=${queued ? onCancel : onStart}>
              <span class="proto-start__mark" aria-hidden="true"><span class="proto-start__rook"><${Icon} name="rook" /></span></span>
              <span class="proto-start__label">${busy ? html`<${Spinner} size="sm" />` : null}${startLabel}</span>
              <span class="proto-start__deco" aria-hidden="true"></span>
            </button>
          </div>`}
        </section>
      </div>
    </div>
  </main>`;
}

/** Hub lobby component (the new main interface). */
export function LobbyScreen() {
  const me = useStore((s) => s.me, shallowEqual);
  const conn = useStore((s) => s.connection, shallowEqual);
  const auth = useStore((s) => s.auth, shallowEqual);
  const mm = useStore((s) => s.mm, shallowEqual);
  const testMode = useStore((s) => s.testMode === true);
  const showOnline = useStore((s) => s.ui.onlineOpen);
  // 多人匹配只支持原版: a plugin preview set lays non-vanilla data, so the shared pool (a vanilla room) is blocked
  // until it is off (content.js: ui.previewCs is what the page installs outside a room).
  const previewCs = useStore((s) => s.ui?.previewCs || null);
  const activeCs = useStore((s) => s.cs, Object.is, contentSet);
  const mmBlocked = !!activeCs || !!previewCs;
  const bg = useHubBackdrop();

  const [roomMode, setRoomMode] = useState(() => {
    const m = loadPref('lobby.mode', 'coop');
    return m === 'solo' || m === 'coop' || m === 'mm' ? m : 'coop';
  });
  const [difficulty, setDifficulty] = useState(() => {
    const d = loadPref('lobby.difficulty', 'FUNNY');
    return DIFFICULTIES.includes(d) ? d : 'FUNNY';
  });
  const [isPublic, setIsPublic] = useState(() => loadPref('lobby.public', true) !== false);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(null);
  const [asTest, setAsTest] = useState(false);
  // a room created from 选择模拟协议 returns there on leave; any other entry starts on the main Hub
  const [protocol, setProtocol] = useState(() => (consumeProtocolReturn() && roomMode !== 'mm' ? roomMode : null));
  const [showJoin, setShowJoin] = useState(false);
  const [bgOpen, setBgOpen] = useState(false);
  const [musicOpen, setMusicOpen] = useState(false);
  const [showAccount, setShowAccount] = useState(false);
  const [showCommunity, setShowCommunity] = useState(() => (consumeRoomsReturn() ? 'rooms' : null));
  const [sweepOpen, setSweepOpen] = useState(false);
  const [achOpen, setAchOpen] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const alive = useRef(true);
  const inFlight = useRef(false);
  useData('config', 'assets');
  useEffect(() => () => { alive.current = false; }, []);

  const online = conn.status === 'online';
  const codeOk = new RegExp(`^[A-Z0-9]{${ROOM_CODE_LEN}}$`).test(code);
  const queued = !!mm.queued;
  const entryBlocked = queued ? t('匹配中不可创建房间，请先退出匹配') : '';

  const pickDifficulty = (d) => { setDifficulty(d); savePref('lobby.difficulty', d); };
  const pickPublic = (v) => { const b = v === 'public'; setIsPublic(b); savePref('lobby.public', b); };

  const run = async (kind, fn) => {
    if (inFlight.current) return;
    if (!online) { toast(t('尚未连接到服务器，请稍后'), 'warn'); return; }
    inFlight.current = true;
    setBusy(kind);
    try { await fn(); } catch (err) { toastError(err); } finally {
      inFlight.current = false;
      if (alive.current) setBusy(null);
    }
  };
  const create = () => {
    if (entryBlocked) { toast(entryBlocked, 'warn'); return; }
    const mode = protocol || roomMode;
    // The main screen's official-version choice seeds the room (versions.js hubVersion); the room screen can switch it
    // again (room.proposeVersion) and writes the host's pick back to the same preference.
    run('create', () => net.request('room.create', {
      mode, difficulty, public: isPublic, version: hubVersion(store.get().versions), ...(testMode && asTest && mode !== 'mm' ? { test: true } : {}),
    }).then((r) => { setProtocolReturn(true); return r; }));
  };
  const joinRequest = (type, k) => net.request(type, { code: k }).catch((err) => {
    if (err?.code !== ERR.TEST_CONFIRM) throw err;
    return confirmDialog({ title: t('测试房间'), text: t('这是测试房间，不计入任何记录。确认加入？'), okText: t('加入') })
      .then((ok) => { if (!ok) throw err; return net.request(type, { code: k, testAck: true }); });
  });
  const join = (c = code, source = null) => {
    const k = codeArg(c, code);
    if (!k) { toast(t('同盟密钥为 {ROOM_CODE_LEN} 位字母或数字', { ROOM_CODE_LEN }), 'warn'); return; }
    const fromRooms = remembersRoomOrigin(source);
    run('join', () => {
      setProtocolReturn(false);
      if (fromRooms) setRoomsReturn(true); else setRoomsReturn(false);
      return joinRequest('room.join', k).then((r) => {
        if (queued) store.patch('mm', { queued: false, difficulty: null });
        setShowJoin(false);
        return r;
      }).catch((err) => { if (fromRooms) setRoomsReturn(false); throw err; });
    });
  };
  const spectate = (c = code, source = null) => {
    const k = codeArg(c, code);
    if (!k) { toast(t('同盟密钥为 {ROOM_CODE_LEN} 位字母或数字', { ROOM_CODE_LEN }), 'warn'); return; }
    const fromRooms = remembersRoomOrigin(source);
    run('spectate', () => {
      setProtocolReturn(false);
      if (fromRooms) setRoomsReturn(true); else setRoomsReturn(false);
      return joinRequest('room.spectate', k).then((r) => {
        if (queued) mmCancel();
        setShowJoin(false);
        return r;
      }).catch((err) => {
        if (fromRooms) setRoomsReturn(false);
        if (err?.code === ERR.ROOM_NOT_FOUND) {
          toast(t('没有找到密钥 {k} 对应的同盟：请和房主核对密钥（同盟结束后密钥即失效）', { k }), 'warn');
          return;
        }
        if (err?.code === ERR.ALREADY) {
          toast(t('你已经是该同盟的博士：先离开同盟，才能以观战身份进入'), 'warn');
          return;
        }
        throw err;
      });
    });
  };
  const mmJoin = () => run('mm', () => net.request('mm.join', { difficulty }));
  const mmCancel = () => {
    // optimistic local clear; a real mm.state re-syncs
    store.patch('mm', { queued: false, difficulty: null });
    net.request('mm.cancel').catch(() => {});
  };
  const startProtocol = () => {
    const mode = protocol || roomMode;
    setRoomMode(mode);
    savePref('lobby.mode', mode);
    if (mode === 'mm') { mmJoin(); return; }
    create();
  };
  const backToTitle = () => {
    if (mm.queued) mmCancel();
    setRoomsReturn(false);
    setProtocolReturn(false);
    setOnlineOpen(false);
    setOnlineFilter('');
    setOnlineStatsReturn(false);
    identity.setEntered(false);
    store.set((s) => ({ session: { ...s.session, entered: false }, mm: { ...s.mm, queued: false, difficulty: null } }));
  };

  if (showCommunity === 'rooms') {
    return html`<div class="screen lobby-screen">
      <${PublicRoomsScreen} onBack=${() => setShowCommunity(null)}
        onJoin=${(c) => { setShowCommunity(null); setCode(c); join(c, 'rooms'); }}
        onSpectate=${(c) => { setShowCommunity(null); setCode(c); spectate(c, 'rooms'); }} />
    </div>`;
  }
  if (protocol) {
    return html`<${ProtocolPage} mode=${protocol} difficulty=${difficulty} onDifficulty=${pickDifficulty}
      onClose=${() => setProtocol(null)} online=${online} busy=${busy} isPublic=${isPublic} onPublic=${pickPublic}
      testMode=${testMode} asTest=${asTest} onTest=${setAsTest}
      blockedReason=${protocol === 'mm' ? (mmBlocked ? t('多人匹配仅支持原版内容，请先关闭插件预览') : '') : entryBlocked} needAccount=${protocol === 'mm' && !auth?.account}
      queued=${queued} mm=${mm} onCancel=${mmCancel}
      onStart=${startProtocol} />`;
  }

  const season = seasonOf(hubVersion(useStore((s) => s.versions)));
  // 规程's season mark is the official fist (the entry's own sprite); 盟约 keeps the dotted emblem
  const regLogo = season === REGULATION ? localAsset(REGULATION_ART, 'sprites/entry_anim_season_logo.webp') : null;
  return html`<div class="screen lobby-screen lobby-hub" data-season=${season} data-hub-theme=${backdropTheme(bg)}>
    <${HubBackdrop} bg=${bg} />
    ${season === REGULATION ? html`<${RegulationBackdrop} />` : null}
    <header class="topbar hub-topbar">
      <div class="topbar__left">
        <${Button} variant="ghost" size="sm" icon="chevronLeft" onClick=${backToTitle} title=${t('返回标题')}>${t('返回')}<//>
        <div class="connection-status">
          <${PingPill} ms=${conn.ping} online=${online} />
          <${OnlineBadge} onOpen=${() => setOnlineOpen(true)} />
          <${NoticesButton} />
        </div>
        <div class="topbar__tools">
          <${MusicButton} onClick=${() => setMusicOpen(true)} />
          <${Button} variant="secondary" size="sm" square=${true} title=${t('大厅背景')} aria-label=${t('大厅背景')}
            onClick=${() => setBgOpen(true)}><${BackdropGlyph} /><//>
          <${SettingsButton} class="hub-settings" variant="secondary" size="sm" square=${true} />
          <${GuideButton} class="hub-guide" variant="secondary" size="sm" square=${true} />
        </div>
      </div>
      <div class="topbar__right">
        <${VersionChip} />
        ${html`<${Button} variant="secondary" size="sm" icon="user" class="hub-account"
          onClick=${() => setShowAccount(true)}>${auth?.account ? t('账号') : t('登录 / 注册')}<//>`}
        <button type="button" class="me-chip me-chip--btn" onClick=${openStats} title=${t('统计数据')} aria-label=${t('统计数据')}>
          <${AvatarFrame} size="sm" src=${avatarUrl(auth?.account?.avatar, data.get('assets'))} name=${me.name} seat=${0} self=${true} />
          <span class="me-chip__text">
            <span class="me-chip__name">${me.name || t('博士')}<${RoleTag} role=${auth?.account?.role} />${auth?.account ? null : html`<em class="me-chip__guest">${t('游客')}</em>`}</span>
            <${MicroLabel}>${me.playerId != null ? `DOCTOR #${doctorNo(me.playerId)}` : 'DOCTOR'}<//>
          </span>
          <${Icon} name="chart" class="me-chip__stats" />
        </button>
      </div>
    </header>

    <main class="hub-stage screen__scroll">
      <div class="hub-center" aria-hidden="true">
        <div class="hub-center__mark"><${HubRadar} bg=${bg} />${regLogo
          ? html`<img class="hub-center__logo hub-center__logo--reg" src=${regLogo} alt="" />`
          : html`<${Sprite} k="entry/season_logo" class="hub-center__logo" fallback=${html`<${Emblem} />`} />`}</div>
        <span class="hub-center__en">STRONGHOLD <b>PROTOCOL</b></span>
        <h1 class="hub-center__title">${season === REGULATION ? t('卫戍协议：规程') : t('卫戍协议：盟约')}</h1>
      </div>

      <aside class="hub-side">
        <${AchievementEntry} onOpen=${() => setAchOpen(true)} />
        <${HubTile} icon="key" label=${t('加入同盟')} en="ALLIANCE KEY" onClick=${() => setShowJoin(true)} />
        <${HubTile} icon="book" label=${t('更新日志')} en="CHANGELOG" onClick=${() => setShowCommunity('changelog')} />
      </aside>

      <aside class="hub-right">
        <${PublicRoomsPanel} onAll=${() => setShowCommunity('rooms')} onJoin=${(code) => join(code)}
          onSpectate=${(code) => spectate(code)} />
        <${SweepPlate} onClick=${() => setSweepOpen(true)} />
        <${LoadoutButton} from="lobby" size="lg" class="lobby-loadout hub-plate hub-plate--loadout" label=${t('干员调配')} />
        <${HubTile} icon="gear" label=${t('插件')} en="PLUGINS" onClick=${() => setPreviewOpen(true)} />
      </aside>

      <section class="hub-entries" aria-label=${t('模拟方式')}>
        ${queued ? html`<${QueuePanel} mm=${mm} onCancel=${mmCancel} onView=${() => setProtocol('mm')} />` : null}
        <div class="hub-entries__row">
          <div class="hub-group hub-group--solo">
            <span class="hub-entry__group"><${Icon} name="user" />${t('独立模拟')}</span>
            <${HubEntry} card=${MODE_CARDS.find((c) => c.id === 'solo')} tone="mint"
              disabled=${queued} onClick=${() => setProtocol('solo')} />
          </div>
          <div class="hub-group hub-group--union">
            <span class="hub-entry__group"><${Icon} name="users" />${t('联合模拟')}</span>
            <div class="hub-group__cards">
              ${['coop', 'mm'].map((id) => MODE_CARDS.find((c) => c.id === id)).map((c) => html`<${HubEntry} key=${c.id} card=${c}
                tone=${c.id === 'mm' ? 'amber' : 'mint'} featured=${c.id === 'mm'} disabled=${queued}
                onClick=${() => setProtocol(c.id)} />`)}
            </div>
          </div>
        </div>
      </section>
    </main>

    <${Modal} open=${showJoin} utility=${true} class="hub-dialog" title=${t('加入同盟')} micro="ALLIANCE KEY"
      onClose=${() => setShowJoin(false)}>
      <div class="join-panel">
        <div class="join-row">
          <${TextField} size="code" icon="key" value=${code} placeholder=${t('输入同盟密钥 / 粘贴邀请链接')}
            transform=${normalizeCode} onInput=${(v) => setCode(normalizeCode(v))} onEnter=${() => join()} />
          <${Button} variant="amber" size="lg" icon="users" loading=${busy === 'join'} disabled=${!codeOk || !online}
            onClick=${() => join()}>${t('加入同盟')}<//>
          <${Tooltip} text=${t('以观战者身份进入：不占博士席位，只能观看（每个同盟最多 {MAX_SPECTATORS} 名，模拟进行中也可进入）', { MAX_SPECTATORS })}>
            <${Button} variant="secondary" size="lg" icon="eye" class="join-spectate" loading=${busy === 'spectate'}
              disabled=${!codeOk || !online} onClick=${spectate}>${t('观战')}<//>
          <//>
        </div>
        <div class="join-foot">
          <span class="t-dim">${t('向同伴索取 {ROOM_CODE_LEN} 位同盟密钥，或直接打开邀请链接', { ROOM_CODE_LEN })}</span>
        </div>
        <div class="join-foot"><button type="button" class="btn btn--ghost btn--sm" onClick=${() => { setShowJoin(false); setShowCommunity('rooms'); }}>
          ${t('浏览公开房间')}</button></div>
      </div>
    <//>

    <${Modal} open=${bgOpen} utility=${true} class="hub-backdrop-panel" title=${t('大厅背景')} micro="LOBBY BACKDROP"
      onClose=${() => setBgOpen(false)}><${BackdropSettings} bg=${bg} /><//>

    <${MusicPanel} open=${musicOpen} onClose=${() => setMusicOpen(false)} />

    ${showAccount ? html`<${AccountDialog} defaultName=${me.name} onClose=${() => setShowAccount(false)} />` : null}
    ${showOnline ? html`<${OnlineOverlay} onClose=${() => setOnlineOpen(false)} />` : null}
    ${showCommunity === 'changelog' ? html`<${ChangelogOverlay} onClose=${() => setShowCommunity(null)} />` : null}
    ${sweepOpen ? html`<${SweepReport} onClose=${() => setSweepOpen(false)} />` : null}
    ${achOpen ? html`<${AchievementPanel} me=${me} onClose=${() => setAchOpen(false)} />` : null}
    <${PreviewPluginPanel} open=${previewOpen} onClose=${() => setPreviewOpen(false)} />
  </div>`;
}

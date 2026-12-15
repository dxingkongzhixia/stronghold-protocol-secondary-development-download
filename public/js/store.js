// Minimal observable store for the browser client.
//
// One app-wide store holds everything the UI renders from:
//   connection  – socket status + latency (fed by net.js via main.js)
//   me          – { playerId, name, token } from `welcome`
//   content     – `welcome.content`: the server's content identity { vanilla: <cs> } (DESIGN §32), or null
//   session     – { entered } (the player pressed 开始 on the title screen in this tab)
//   room        – last `room.state` payload (without `t`) or null
//   match       – { public, private, field, result } from the `m.*` pushes; `battle` = the local battle runner's
//                 state (client-side combat, public/js/battle/runner.js): { battleId, fieldId, kind, authoritative,
//                 watch, done, own, members, loading, speed, paused, leaks } | null — `paused`: the solo pause holds
//                 every local clock; `leaks`: { [fieldId]: counted leaks so far } of every normal field simulated
//                 locally (the live LP of ui/hud.js liveLp, user playtest #3 item 2). Under client-side combat `field`
//                 is published by the runner (the m.field shape of the battle on screen, `local: true`).
//   ticker      – recent `m.ticker` lines, emotes – recent `m.emote` events, chat – recent `m.chat` messages
//   clock       – { offset, rtt } server clock correction: serverNow ≈ Date.now() + offset
//   ui          – small bits of local UI state shared between screens
//
// The store is framework-agnostic (get/set/subscribe); `useStore(selector)` binds it to Preact.
// Updates are immutable at the top level: `set` shallow-merges a patch object, `patch(key, obj)`
// shallow-merges into one nested object. Subscribers are notified synchronously.

import { useLayoutEffect, useReducer, useRef } from '../vendor/hooks.module.js';
import { PHASE } from '../../shared/constants.js';
import { t } from '../../shared/i18n.js';

/**
 * Create an observable store.
 * @template S
 * @param {S} initial initial state object
 * @returns {{ get: () => S, set: (patch: Partial<S> | ((s: S) => Partial<S>)) => void,
 *             patch: (key: keyof S, value: object | ((prev: any) => object)) => void,
 *             subscribe: (fn: (s: S, prev: S) => void) => () => void, reset: () => void }}
 */
export function createStore(initial) {
  let state = { ...initial };
  const listeners = new Set();

  const notify = (prev) => {
    for (const fn of [...listeners]) {
      try { fn(state, prev); } catch (err) { console.error('[store] listener failed', err); }
    }
  };

  return {
    get: () => state,
    set(patch) {
      const p = typeof patch === 'function' ? patch(state) : patch;
      if (!p || typeof p !== 'object') return;
      const prev = state;
      state = { ...state, ...p };
      notify(prev);
    },
    patch(key, value) {
      const cur = state[key];
      const p = typeof value === 'function' ? value(cur) : value;
      if (!p || typeof p !== 'object') return;
      const prev = state;
      state = { ...state, [key]: { ...(cur && typeof cur === 'object' ? cur : {}), ...p } };
      notify(prev);
    },
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    reset() {
      const prev = state;
      state = { ...initial };
      notify(prev);
    },
  };
}

/** Fresh (empty) match slice. */
export const emptyMatch = () => ({ public: null, private: null, field: null, result: null, battle: null, peek: null });

/** Initial app state (exported for tests and resets). */
export const initialState = Object.freeze({
  connection: { status: 'idle', ping: null, attempt: 0, retryAt: 0, lastError: null, everOnline: false },
  me: { playerId: null, name: '', token: null },
  // account (docs/MATCHMAKING.md): { id, name } once logged in; error = the last auth.error code
  auth: { account: null, error: null },
  // 野排 queue state (server mm.state): queued + progress; null difficulty = not queueing
  mm: { queued: false, difficulty: null, waiting: 0, need: 4, elapsedMs: 0, deadlineMs: 0 },
  // operator notice (sys.notice, the admin page's 通知): { id, text, sign, at } until dismissed; null = none.
  // `origin: true` marks the private "use the official address" reminder, shown even on the title screen.
  notice: null,
  // the room's content set (server/plugins/identity.js): { cs, vanilla, plugins } or null
  content: null,
  // the official versions this server offers (welcome.versions, public/js/versions.js: null = the default alone)
  versions: null,
  // how many unofficial plugins the server has (DESIGN §32 P1a: /healthz or welcome `content.plugins`; content.js)
  installedPlugins: 0,
  // welcome.testMode: this process allows test rooms (the server omits the key when off). The client cannot set it.
  testMode: false,
  session: { entered: false },
  room: null,
  // one-time agent-seat invite (S2C agent.invite): { token, seat, code, expiresAt } until the dialog is dismissed
  agentInvite: null,
  match: emptyMatch(),
  ticker: [],
  emotes: [],
  // room text chat (docs/MATCHMAKING.md §38): recent `m.chat` events, used only to mount transient speech bubbles
  // (ui/chat.js activeChatBubbles); nothing is displayed as a list and nothing is persisted.
  chat: [],
  clock: { offset: 0, rtt: null, synced: false },
  ui: { pendingJoin: null, restoring: false, buildStale: false, roomsReturn: false, protocolReturn: false, onlineOpen: false, onlineFilter: '', onlineStatsReturn: false, previewCs: null },
});

/** The app-wide store singleton. */
export const store = createStore(initialState);

/**
 * Which screen the router shows for a given app state:
 * not entered → title; m.public.phase ≠ LOBBY or room.inMatch → game; in a room → room; else lobby.
 * @param {any} s store state
 * @returns {'title'|'lobby'|'room'|'game'}
 */
export function selectRoute(s) {
  if (!s?.session?.entered) return 'title';
  const phase = s.match?.public?.phase;
  if (phase && phase !== PHASE.LOBBY) return 'game';
  if (s.room?.inMatch) return 'game'; // match starting: m.public is on its way
  if (s.room) return 'room';
  return 'lobby';
}

/**
 * Remember that the room the player is entering was opened from the 公开房间 screen, so that an intentional leave can
 * return them there instead of the plain lobby (owner 2026-10-09; docs/MATCHMAKING.md §36.4). Transient UI intent
 * (`ui.roomsReturn`, never persisted): set only by the lobby's 公开房间 加入 / 观战 handlers, consumed once on the next
 * lobby mount. Cleared on the title, a session reset, a kick / destroyed room or a 野排 disband — never for a manual
 * 创建 / 密钥 / inline-chip / `?room=` entry.
 * @param {boolean} on
 */
export function setRoomsReturn(on) {
  store.patch('ui', { roomsReturn: !!on });
}

/**
 * Read and clear the 公开房间 return flag in one step (one-shot): the lobby calls this once on mount to reopen the
 * 公开房间 view; every later call — and any unrelated leave — sees false.
 * @returns {boolean} whether the 公开房间 view must reopen
 */
export function consumeRoomsReturn() {
  const on = !!store.get().ui.roomsReturn;
  if (on) store.patch('ui', { roomsReturn: false });
  return on;
}

/**
 * Remember that the room was created from the Hub's 「选择模拟协议」 page, so leaving it returns to that page (with the
 * mode stored in `lobby.mode`) instead of the main Hub (owner 2026-10-24). Like `ui.roomsReturn` this is transient UI
 * intent, one-shot, set only by a successful protocol create and cleared by every other room entry / title return.
 * @param {boolean} on
 */
export function setProtocolReturn(on) {
  store.patch('ui', { protocolReturn: !!on });
}

/** Read and clear the 选择模拟协议 return flag in one step (one-shot). @returns {boolean} */
export function consumeProtocolReturn() {
  const on = !!store.get().ui.protocolReturn;
  if (on) store.patch('ui', { protocolReturn: false });
  return on;
}

/**
 * Open / close the in-game 在线玩家 overlay (`OnlineOverlay`). Kept in the store (not local component state) so the
 * stats viewer it opens can pop back to it; transient UI intent, never persisted (docs/MATCHMAKING.md §8).
 * @param {boolean} on
 */
export function setOnlineOpen(on) {
  store.patch('ui', { onlineOpen: !!on });
}

/**
 * The 在线玩家 search text (in-memory only, not a pref): kept in the store so it survives the stats view a row opens.
 * @param {string} q
 */
export function setOnlineFilter(q) {
  store.patch('ui', { onlineFilter: typeof q === 'string' ? q : '' });
}

/**
 * Remember that another player's stats were opened FROM the 在线玩家 list, so closing them returns to that overlay with
 * its list state (one-shot, like `ui.roomsReturn`). Set only by that list's row handler; consumed once when the stats
 * viewer closes; a title / session reset or the room taking over clears it (docs/MATCHMAKING.md §8).
 * @param {boolean} on
 */
export function setOnlineStatsReturn(on) {
  store.patch('ui', { onlineStatsReturn: !!on });
}

/**
 * Read and clear the 在线玩家 stats return flag in one step (one-shot): the stats viewer calls this once on close to
 * pop back to the online list; every later call sees false.
 * @returns {boolean} whether the 在线玩家 overlay must reopen
 */
export function consumeOnlineStatsReturn() {
  const on = !!store.get().ui.onlineStatsReturn;
  if (on) store.patch('ui', { onlineStatsReturn: false });
  return on;
}

/**
 * Whether the player holds one of the room's spectator seats (room.state `spectators`; community report #26, a remake
 * feature): it is no player of the room or its match, watches like an eliminated player and may not act.
 * @param {any} room room.state payload
 * @param {string|null|undefined} playerId
 * @returns {boolean}
 */
export function isSpectating(room, playerId) {
  return playerId != null && Array.isArray(room?.spectators) && room.spectators.some((s) => s && s.playerId === playerId);
}

/**
 * The notice after a `welcome` that starts a brand-new server session (the server restarted, or this session expired
 * on it: a new playerId) while a room or a match was on screen — everything shown is gone. Null when nothing is lost
 * (the first welcome, a resumed session, only the title / lobby on screen).
 * @param {any} prev store state before the welcome
 * @param {string|null|undefined} playerId the welcome's playerId
 * @returns {string|null}
 */
export function sessionResetNotice(prev, playerId) {
  const prevId = prev?.me?.playerId;
  if (prevId == null || prevId === playerId) return null;
  if (prev?.match?.public || prev?.room?.inMatch) return t('服务器会话已重置，上一局模拟已结束');
  if (prev?.room) return t('服务器会话已重置，已返回大厅');
  return null;
}

/**
 * Current server time in ms since epoch, corrected by the measured clock offset.
 * @returns {number}
 */
export function serverNow() {
  const off = store.get().clock?.offset;
  return Date.now() + (Number.isFinite(off) ? off : 0);
}

/**
 * Shallow equality for plain objects / arrays (use as `useStore(sel, shallowEqual)`).
 * @param {any} a
 * @param {any} b
 * @returns {boolean}
 */
export function shallowEqual(a, b) {
  if (Object.is(a, b)) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a);
  const kb = Object.keys(b);
  if (ka.length !== kb.length) return false;
  for (const k of ka) if (!Object.prototype.hasOwnProperty.call(b, k) || !Object.is(a[k], b[k])) return false;
  return true;
}

// ---- tiny persisted preferences (localStorage, failure-tolerant) --------------------------------

/**
 * Read a JSON preference from localStorage.
 * @template T
 * @param {string} key
 * @param {T} fallback
 * @returns {T}
 */
export function loadPref(key, fallback) {
  try {
    const raw = globalThis.localStorage?.getItem(`sp.pref.${key}`);
    return raw == null ? fallback : JSON.parse(raw);
  } catch {
    return fallback;
  }
}

/**
 * Write a JSON preference to localStorage (silently ignores quota/privacy errors).
 * @param {string} key
 * @param {any} value
 */
export function savePref(key, value) {
  try { globalThis.localStorage?.setItem(`sp.pref.${key}`, JSON.stringify(value)); } catch { /* ignore */ }
}

const identity = (s) => s;

/**
 * Preact hook: subscribe to a slice of a store. Re-renders only when the selected value changes
 * (by `isEqual`, default `Object.is`).
 * @template S, T
 * @param {(s: S) => T} [selector]
 * @param {(a: T, b: T) => boolean} [isEqual]
 * @param {ReturnType<typeof createStore>} [target] store to read (defaults to the app store)
 * @returns {T}
 */
export function useStore(selector = identity, isEqual = Object.is, target = store) {
  const [, force] = useReducer((c) => c + 1, 0);
  const selRef = useRef(selector);
  const eqRef = useRef(isEqual);
  selRef.current = selector;
  eqRef.current = isEqual;

  let value;
  try { value = selector(target.get()); } catch (err) { console.error('[store] selector failed', err); value = undefined; }
  const valRef = useRef(value);
  valRef.current = value;

  useLayoutEffect(() => {
    const check = (s) => {
      let next;
      try { next = selRef.current(s); } catch { return; }
      if (!eqRef.current(next, valRef.current)) force();
    };
    const unsub = target.subscribe(check);
    check(target.get()); // catch updates between render and subscription
    return unsub;
  }, [target]);

  return value;
}

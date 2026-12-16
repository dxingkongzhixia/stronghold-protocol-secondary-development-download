// Asset URL resolution against data/assets.json (docs/ASSETS.md). Pure-ish: every function takes the manifest object
// (or null) and returns a URL string or null — callers draw their own fallback (glyph, CSS shape) when null. Only URLs
// present in the manifest (or the optional local-client manifest, for enemy icons the default roster never needed) are
// ever returned, so the client never requests files the asset pipeline did not produce (no 404 noise in the console).

import { localAsset } from '../data.js';

const str = (v) => (typeof v === 'string' && v ? v : null);
const obj = (v) => (v && typeof v === 'object' ? v : null);

/** @param {any} m manifest @param {string} key 'group/key' */
export function uiUrl(m, key) {
  return str(obj(obj(m)?.ui)?.[key]);
}

/**
 * The half-body portrait of a raw operator charId (the seat card's 立绘 choice: `room.setArt` / `account.setArt`
 * store a charId, not a chess id). E2 is preferred when the manifest has it — the same art the shop card shows.
 * @param {any} m manifest (data/assets.json)
 * @param {string|null} charId
 */
export function charPortraitUrl(m, charId) {
  const entry = obj(obj(m)?.chars)?.[str(charId)];
  return str(entry?.portraitE2) || str(entry?.portrait) || null;
}

/**
 * An avatar's URL from the account/seat field. The field is either an uploaded file (`<32 hex>.<png|jpg|webp>`,
 * served at /avatar/<file>) or an operator charId (the built-in operator avatar from the manifest). Pass `m` for the
 * charId form; without it only uploaded files resolve.
 * @param {string|null|undefined} avatar
 * @param {any} [m] data/assets.json
 */
export function avatarUrl(avatar, m = null) {
  const v = str(avatar);
  if (!v) return null;
  if (/^[0-9a-f]{32}\.(png|jpg|webp)$/.test(v)) return `/avatar/${v}`;
  if (/^char_/.test(v)) {
    const entry = obj(obj(m)?.chars)?.[v];
    if (entry) return str(entry.avatarE2) || str(entry.avatar) || null;
    // A version-only operator is absent from data/assets.json; its avatar comes from the local client.
    const base = v.replace(/_\d+$/, '');
    return localAsset(`char/avatar/${base}`, v) || localAsset(`char/avatar/${base}`, base)
      || localAsset(`char/avatar/${base}`, `${base}_2`) || null;
  }
  return null;
}

/**
 * The seat card's 立绘 for an art choice: a charId (the operator's default full-body illustration, `chars[id].illust`)
 * or a core-skin key (`char_x@skin`, whose own `illust` sits under `chars[charId].skins[key]`, docs/SKINS.md). Falls
 * back to the half-body portrait when the full-body file is absent, so an installation without the illust assets still
 * draws something.
 * @param {any} m manifest (data/assets.json, core skins merged in)
 * @param {string|null|undefined} art charId or skin key
 */
export function seatArtUrl(m, art) {
  const key = str(art);
  if (!key) return null;
  const at = key.indexOf('@');
  const charId = at >= 0 ? key.slice(0, at) : key;
  const entry = obj(obj(m)?.chars)?.[charId];
  // Official-version-only operators are not in data/assets.json (the plan covers the default roster); the local-client
  // manifest carries their full-body 立绘 and portrait (tools/local-extract/illust.py), so a seat art choice still
  // draws the operator instead of the generic card.
  const localIllust = localAsset(`char/illust/${charId}`, charId);
  const localPortrait = localAsset(`char/portrait/${charId}`, `${charId}_2`) || localAsset(`char/portrait/${charId}`, `${charId}_1`);
  if (!entry) return localIllust || localPortrait;
  const skin = at >= 0 ? obj(entry.skins)?.[key] : null;
  return str(skin?.illust) || str(entry.illust) || localIllust || str(entry.portraitE2) || str(entry.portrait) || localPortrait || null;
}

/**
 * Operator avatar for a chess record (golden → E2 art when present).
 * @param {any} m manifest
 * @param {any} chess chess.json record (or { assets: { avatar } })
 */
export function chessAvatarUrl(m, chess) {
  const chars = obj(obj(m)?.chars);
  const id = str(chess?.assets?.avatar) || str(chess?.charId);
  const charId = str(chess?.charId) || (id ? id.replace(/_\d+$/, '') : null);
  // local art is the client's own (data/local-assets.committed.json); a form that only has E2 art there (规程's 医疗阿米娅,
  // whose E1 avatar the client does not ship) falls back to it, like the portrait below
  const local = charId ? localAsset(`char/avatar/${charId}`, chess?.isGolden ? `${charId}_2` : charId) || localAsset(`char/avatar/${charId}`, `${charId}_2`) : null;
  if (!chars || !id) return local;
  if (id.endsWith('_2') && !chars[id]) {
    const base = chars[id.slice(0, -2)];
    return str(base?.avatarE2) || str(base?.avatar) || local;
  }
  // A golden piece whose avatar id is the character key uses that entry's E2 art when it has one.
  // Official ids are `charId` or `charId_2` (the suffix branch above). Model and voice have no E2
  // field on the character entry: the composed `spine` / `voice` id is already the form's.
  const entry = chars[id];
  if (entry && chess?.isGolden && str(entry.avatarE2)) return str(entry.avatarE2);
  return str(entry?.avatar) || (chess?.charId ? str(chars[chess.charId]?.avatar) : null) || local;
}

/**
 * Half-body portrait (180×360) for a chess record (golden → E2 portrait when present).
 * @param {any} m
 * @param {any} chess
 */
export function chessPortraitUrl(m, chess, opts = null) {
  const chars = obj(obj(m)?.chars);
  const id = str(chess?.assets?.portrait);
  const charId = str(chess?.charId) || (id ? id.replace(/_\d+$/, '') : null);
  const local = charId ? localAsset(`char/portrait/${charId}`, chess?.isGolden ? `${charId}_2` : `${charId}_1`) || localAsset(`char/portrait/${charId}`, `${charId}_2`) : null;
  if (!chars) return local;
  // A chosen outfit's portrait, when the composed manifest carries one; the operator's own portrait is the fallback.
  const skin = opts && typeof opts.skin === 'string' ? opts.skin : '';
  if (skin && chess?.charId) {
    const chosen = obj(chars[chess.charId]?.skins)?.[skin];
    const art = str(chosen?.portrait) || str(chosen?.illust);
    if (art) return art;
  }
  if (id) {
    // A golden piece whose portrait id is the character key uses portraitE2 when the entry has one.
    // An entry with only `portrait` (a custom golden URL included) keeps that URL. Official ids are
    // `charId_1` / `charId_2` and are not character keys, so they stay on the suffix branches below.
    if (chars[id]) return (chess?.isGolden ? str(chars[id].portraitE2) : null) || str(chars[id].portrait) || local;
    if (id.endsWith('_2')) {
      const base = chars[id.slice(0, -2)];
      if (base) return str(base.portraitE2) || str(base.portrait) || local;
    }
    if (id.endsWith('_1')) {
      const base = chars[id.slice(0, -2)];
      if (base) return str(base.portrait) || local;
    }
  }
  const byChar = chess?.charId ? chars[chess.charId] : null;
  if (!byChar) return local;
  return (chess?.isGolden ? str(byChar.portraitE2) : null) || str(byChar.portrait) || local;
}

/** Skill icon of a chess record (manifest `skills[iconId]`, else the empty skill sprite). */
export function skillIconUrl(m, chess) {
  const skills = obj(obj(m)?.skills);
  const id = str(chess?.assets?.skillIcon) || str(chess?.skill?.iconId) || str(chess?.skill?.skillId);
  if (skills && id && skills[id]) return str(skills[id]);
  const byId = obj(obj(m)?.skillsById);
  const alt = byId && chess?.skill?.skillId ? byId[chess.skill.skillId] : null;
  if (skills && alt && skills[alt]) return str(skills[alt]);
  for (const sid of [id, alt, str(chess?.skill?.skillId)]) if (sid && localAsset(`skill/${sid}`, sid)) return localAsset(`skill/${sid}`, sid);
  return uiUrl(m, 'skillIcon/empty');
}

/**
 * Skill icon of one skill record (DESIGN §16 `skills[]`: iconId / skillId), else the empty skill sprite — or null with
 * `{ empty: false }` (the asset manifest only carries the default skills' icons: callers then draw a lettered S1–S3
 * tile instead of a blank square).
 */
export function skillRecordIconUrl(m, skill, { empty = true } = {}) {
  const skills = obj(obj(m)?.skills);
  for (const id of [str(skill?.iconId), str(skill?.skillId)]) if (skills && id && skills[id]) return str(skills[id]);
  const byId = obj(obj(m)?.skillsById);
  const alt = byId && skill?.skillId ? byId[skill.skillId] : null;
  if (skills && alt && skills[alt]) return str(skills[alt]);
  for (const id of [str(skill?.iconId), str(skill?.skillId), alt]) if (id && localAsset(`skill/${id}`, id)) return localAsset(`skill/${id}`, id);
  return empty ? uiUrl(m, 'skillIcon/empty') : null;
}

const PROF_KEY = {
  PIONEER: 'pioneer', WARRIOR: 'warrior', TANK: 'tank', SNIPER: 'sniper', CASTER: 'caster', MEDIC: 'medic',
  SUPPORT: 'support', SPECIAL: 'special',
};

/** Profession icon (small white glyph). */
export function profIconUrl(m, profession) {
  const k = PROF_KEY[String(profession || '').toUpperCase()];
  return k ? str(obj(obj(obj(m)?.prof)?.icon)?.[k]) : null;
}

/** Sub-profession icon from a chess record (`assets.subProfIcon` = 'sub_<id>_icon'). */
export function subProfIconUrl(m, chess) {
  const sub = obj(obj(obj(m)?.prof)?.sub);
  if (!sub) return null;
  const raw = str(chess?.assets?.subProfIcon);
  const id = raw ? raw.replace(/^sub_/, '').replace(/_icon$/, '') : str(chess?.subProfessionId);
  return id ? str(sub[id]) : null;
}

/** Bond glyph (white; tint in CSS). */
export function bondIconUrl(m, bondId) {
  return bondId ? str(obj(obj(m)?.bonds)?.[bondId]) || localAsset(`bond/${bondId}`, bondId) : null;
}

/** Band (strategy) icon. */
export function bandIconUrl(m, bandId) {
  return bandId ? str(obj(obj(m)?.bands)?.[bandId]) || localAsset(`band/${bandId}`, bandId) : null;
}

/** Item icon for an items.json record (by trapId / iconId) or a raw trap id. */
export function itemIconUrl(m, item) {
  const id = typeof item === 'string' ? item : item?.iconId || item?.trapId;
  const items = obj(obj(m)?.items);
  const url = items && id ? str(items[id]) : null;
  return url || (id ? localAsset(`item/${id}`, id) : null);
}

/** Enemy icon (manifest keeps fallbacks resolved). */
export function enemyIconUrl(m, enemyKey) {
  const e = enemyKey ? obj(obj(obj(m)?.enemies)?.[enemyKey]) : null;
  if (e?.icon) return str(e.icon);
  // an act3 enemy's icon only the local client has (`data/local-assets.json` group enemy/icon)
  const local = enemyKey ? localAsset('enemy/icon', enemyKey) : null;
  if (local) return local;
  // `_2` / `_3` variants fall back to their base enemy
  const base = typeof enemyKey === 'string' ? enemyKey.replace(/_\d+$/, '') : null;
  if (!base || base === enemyKey) return null;
  const baseIcon = str(obj(obj(obj(m)?.enemies)?.[base])?.icon);
  return baseIcon || localAsset('enemy/icon', base);
}

/** Token avatar: its outfit's picture (`tokens[id].skins[<owner skin>]`), else its own, else its owner's (docs/SKINS.md). */
export function tokenAvatarUrl(m, tokenId, opts) {
  const tokens = obj(obj(m)?.tokens);
  const t = tokenId ? obj(tokens?.[tokenId]) : null;
  if (!t) return null;
  const skin = opts?.skin ? obj(obj(t.skins)?.[String(opts.skin)]) : null;
  if (skin?.avatar) return str(skin.avatar);
  if (t?.avatar) return str(t.avatar);
  if (t?.owner) return str(obj(obj(obj(m)?.chars)?.[t.owner])?.avatar);
  return null;
}

/** Faction (特训敌人 type) icon: `enemyTypeIcon/<icon>`. */
export function factionIconUrl(m, iconId) {
  if (!iconId) return null;
  return uiUrl(m, `enemyTypeIcon/${iconId}`) || localAsset('ui/outer', iconId) || null;
}

/** Title (评语) icon: `titleIcon/<picId>`. */
export function titleIconUrl(m, picId) {
  return picId ? uiUrl(m, `titleIcon/${picId}`) : null;
}

/** Greek type letters of some modules (ISW-α, …) → the Latin letter of the client's icon file names (isw-a). */
const GREEK = { 'α': 'a', 'β': 'b', 'γ': 'g', 'δ': 'd', 'Δ': 'd' };
/** Lower-cased key → path index of a local `groups.module` object (built once per manifest object). */
const moduleIconIndex = new WeakMap();

/**
 * Official module (uniequip) TYPE icon from the local-client art (DESIGN §13 / §16): `data/local-assets.json`
 * `groups.module[<type>]`, matched case-insensitively against the module's typeName ('MAR-X' → key 'mar-x', 'PRI-X' →
 * key 'PRI-X' — the client's file names are mixed case). null when the manifest, the group or the entry is missing
 * (callers draw the lettered tile / type text instead).
 * @param {any} local the local-art manifest (`data.get('local')`) or null
 * @param {string} typeName e.g. 'MAR-X'
 */
export function moduleTypeIconUrl(local, typeName) {
  const g = obj(obj(obj(local)?.groups)?.module);
  const t = str(typeName)?.trim();
  if (!g || !t) return null;
  const exact = str(obj(g[t])?.path);
  if (exact) return exact;
  let idx = moduleIconIndex.get(g);
  if (!idx) {
    idx = new Map();
    for (const [k, v] of Object.entries(g)) {
      const p = str(obj(v)?.path);
      if (p && !idx.has(k.toLowerCase())) idx.set(k.toLowerCase(), p);
    }
    moduleIconIndex.set(g, idx);
  }
  const key = t.replace(/[αβγδΔ]/g, (c) => GREEK[c]).toLowerCase();
  return idx.get(key) || null;
}

/**
 * Icon for an m.private.effects entry: { iconKind: 'band'|'choice'|'team'|'item'|'garrison', iconId }.
 * @param {any} m
 * @param {{ iconKind?: string, iconId?: string }} eff
 */
export function effectIconUrl(m, eff) {
  const kind = eff?.iconKind;
  const id = str(eff?.iconId);
  if (kind === 'band') return bandIconUrl(m, id) || (id && id.startsWith('icon_') ? bandIconUrl(m, `band_${id.slice(5)}`) : null);
  if (kind === 'item') return itemIconUrl(m, id);
  if (kind === 'garrison') return uiUrl(m, `garrisonTypeIcon/${id || 's_icon_bond'}`) || uiUrl(m, 'garrisonTypeIcon/s_icon_bond');
  if (kind === 'team') return uiUrl(m, `buffIcon/${id && id.startsWith('icon_') ? id : 'icon_team_buff'}`);
  if (kind === 'choice') return uiUrl(m, `buffIcon/${id && id.startsWith('icon_') ? id : 'icon_player_buff'}`);
  return id ? uiUrl(m, `buffIcon/${id}`) : null;
}

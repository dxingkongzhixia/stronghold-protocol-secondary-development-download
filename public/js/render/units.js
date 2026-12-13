// render/units.js — per-unit views for battle units and prep pieces (DESIGN §9).
//
// UnitView = shadow sprite (shadow layer) + body container (depth-sorted unit layer: elite aura, Spine actor or
// the avatar-in-rarity-diamond fallback) + HUD container (bar layer: HP bar with delayed "ghost" damage, SP bar
// with ready glow / draining skill bar — an ammo skill's segmented magazine, with its count under it when 设置「弹药数量」
// is on (PR #552) —, tier chip, status icons, blocked marker). The fallback shows at once and
// cross-fades to the Spine model when it has loaded (the game never blocks on Spine); an optional local-client model
// (assets.js spineEntry `fallback`, DESIGN §13: 灼热源石虫 / 炽焰源石虫) falls back to the web model first; that web alias
// (the plain 源石虫) is drawn tinted toward the slug's own colours (ALIAS_TINT). A model that failed or timed out is
// loaded again after SPINE_RETRY_MS (bounded), and `retryAssets()` re-resolves a view's picture and model when the
// asset manifest arrives after the view was built or the tab is shown again (render/app.js; public issue #8 item 5:
// after a reload whose manifest was slow or failed, every operator stayed the image-less placeholder for good) — and
// whenever the manifest changes under a view that is already drawn (a room's cosmetic plugins arriving after the board
// was built — a reconnect, a spectator joining a match —, a personal plugin switched during a match, a plugin file that
// failed and fell back: DESIGN §32 P1a): a picture or model other than the one the manifest names now is loaded again
// (the new model replaces the old in place, like a Front ⇄ Back swap); a load begun while the tab was hidden and still
// in flight SPINE_STUCK_MS after it is shown again is started again (assets.js spine.restart: GitHub #68, such a load
// may never settle — its view stayed the placeholder). Every bar is a tinted Texture.WHITE sprite, so HUDs batch into
// few draw calls.
//
// Placement: feet anchored at world (x, y, z); scale = camera px-per-tile at the feet × UNIT.modelScale, so
// chibis shrink with distance like the original. An enemy's model is also scaled by its official prefab factor
// (enemies.json `modelScale`, user playtest #6 item 9: the official battle prefab shrinks e.g. 威龙 to 0.16 / 0.27 of
// the standard size — tools/build-data.mjs MODEL_SCALES; `enemyModelScale`). Operators and summons face their deploy direction `dir`
// (research 09 §1.2, DESIGN §3: UP|RIGHT|DOWN|LEFT, chosen with the direction wheel; UnitInfo / piece `dir`, else
// the legacy `facing` ±1): the Back model for UP (when one exists, research 07 §5.5), the Front model for RIGHT and
// DOWN, mirrored for LEFT; the orange ground wedge "›" of prep board pieces points along `dir` (rotated on the ground
// plane). `setDir(dir)` re-orients a live view (swapping Front ⇄ Back without a fallback flash). Enemies flip by the
// sign of their horizontal velocity (with hysteresis). A dead or knocked-out operator facing UP falls and lies with its
// Front model — 131 of the 135 Back skeletons have no Die clip (GitHub issue #25: the Back model went on with its
// attack loop under the redeploy ring) — and stands up again with the Back model (`_wantsBack`, `_syncModel`).
//
// Knocked-out operators (user playtest #4 item 9, b.snap `down`): `setDown([id, respawnAt, respawnTime, state, row,
// col])` keeps a dead operator on the tile it lies on (row / col: where it fell, or its home — sim Battle._layBody,
// player report F5 after 0.1.0) in its knocked-down pose — the Spine Die clip played once and held on its last
// frame (the collapsed / kneeling pose with closed eyes; the Front model's for one facing UP unless its Back skeleton has its own Die clip, see above), slightly
// greyed — with a redeploy ring above its head:
// a dark disc, a mint arc filling as the respawn timer runs and the seconds left; once the timer is done and it still
// waits, a full amber ring with "DP" (not enough DP) or a red ring with "!" (its tile is taken). `onDeploy` (the
// redeploy) plays the deploy clip and restores the normal look; `setDown(null)` on a dead view lets it fade out.
// An operator that enters a battle already knocked out (联防, user playtest #5 item 2: sim 'die' reason 'forcedExit')
// goes down with `die(true)`: straight to the held end of the clip, no fall.
// Prep landings (PR #416 by @Cromemadnd): `land()` plays a prep piece's deploy clip (Start) again with its landing sound
// — the round start's replay of the own board (render/app.js replayDeploys), a purchase, a move onto or across the board.
// One landing, one sound: a piece whose Start still plays (on its model, owed to a model still loading, or cued less than
// a clip ago) keeps it and sounds nothing more, and only an idle prep piece is ever pulled into it — never a battle unit
// or one in an attack, skill, death or form clip. The sound is `ctx.audio.deployCue` (public/js/audio.js: the unit's own
// battle deploy sound through the SFX volume and mute, in landing voices of its own that hand the oldest one's voice to
// the newest instead of dropping it); `onDeploy` itself — the sim's 'deploy' events — stays silent:
// audio.handleBattleEvents sounds those.
// Enemy modes (the `form` of a sim fx — shared/protocol.js fxForm — → `setForm(form, fx)`): 掠海漂移体 dropping to 爬行模式
// (user playtest #5 item 1) plays its skeleton's 'Change' clip once, then the crawl set (*_02); 暴鸰 flies on without its
// bomb (*_2) after the drop (feedback D4); 转译基底's forms, the 逐火 embers, 再生's puppet, the leaders' 重生 and 守墓石像
// likewise (user report after 0.1.0) — FORMS; an operator's form is a 傀儡师's 替身 (GitHub issue #44). A view built later
// (`info.form` = UnitInfo `form`, the sim's current form, through render/app.js renderInfo) starts in the mode; a dead
// view keeps the form it died in (`_dieForm`) for a model built while it lies down.
// Element gauges (b.snap `elem` → sample `el` / `elFill` / `elUntil` / `elDur`), the official form (PRTS 元素: "模型
// 下部会显示对应的元素图标，并以白条显示剩余的元素值"; enemies "小尺寸图标（不显示元素图标，仅根据元素种类改变背景色）"): a row
// right under the unit's own HP / SP bars and inside their span — the element's disc at the left (operators with its
// glyph, enemies smaller and plain) and a white bar of the remaining 元素值 (1 − fill) that runs out right to left
// like the HP bar above it; during a 爆发冷却 the bar refills over the cooldown (PRTS: "元素条显示缓慢恢复至上限"), drawn in
// the element's colour with the disc pulsing [ASSUMED look], so a refill never reads as 元素值 still left while the
// burst's stun / damage / 凋亡 ticks hit the unit. User playtest #6 (report 11): the v2.3 ring right of the bars sat on
// the next operator's tier chip and bars (drawn under them) and read as that operator's gauge, a shrinking ring reads
// like a filling progress ring, and its refill was the same white as the 元素值 left. The disc comes from the hudRings
// atlas, the bars are tinted Texture.WHITE sprites; built on first use and hidden when idle.
//
// ItemView renders hand items as their floating shop icon (frameless, upstream #993); DeviceView renders battle devices
// (crates) as 3D boxes with an HP bar once damaged.
//
// Cost control (low-end devices): a unit whose body is outside the viewport (`ctx.viewport()`, with a margin) is not
// animated or drawn at all (its clock catches up, ≤ 0.5 s, when it comes back); `opts.lod: 'idle'` (the enemy preview
// pen: idle loops only) animates through the impostor atlas every 3rd frame; under the view's adaptive load level
// (`ctx.loadLevel()` 1–3, app.js) small / far units (< ~56 px per tile) animate every 2nd frame, and from level 2 on
// every unit does. An impostor's slot is sized from every clip the unit can play (`impostorBox`, GitHub #542: a slot sized
// from the first pose drawn cut 野鬃's idle flag and 浊心斯卡蒂's S3 flight, and what crossed its edge was left in the
// neighbouring slots); its skeleton's clips are measured once, a few frames after the model loads (spine.js clipBounds) —
// until then the unit is drawn directly —, and a clip too large for the box is drawn directly while it plays.
//
// Picking is by tile (render/pick.js, user playtest #4 item 1): views carry no hit shapes; `bounds()` is the drawn body's
// screen rect for tooltips and overlays (view.pieceScreenRect). A dragged (lifted) item plate is drawn centred on its
// ground point, i.e. on the pointer (render/app.js).

import { UF, ANIM } from '../../../shared/constants.js';
import { SpineActor } from './spine.js';
import { FacingState, faceAction, faceModeFlags, faceModeFor, facingDir } from './facing.js';
import { FACE_MODES } from './faceModes.js';
import { spineMixFor } from './spineMix.js';
import { spinePacingFor } from './spinePacing.js';
import { spineEnemyPacingFor } from './spineEnemyPacing.js';
import { spineRoleOverrideFor } from './spineRoleData.js';
import { spineTransitionRolesFor } from './spineTransitionRoles.js';
import { strikeSlotFor } from './spineStrikeSlots.js';
import { spineAnimationSpeedsFor } from './spineAnimationSpeeds.js';
import { spineEnemyAnimationSpeedsFor } from './spineEnemyAnimationSpeeds.js';
import { spineSkillPreDelaysFor } from './spineSkillPreDelays.js';
import { spineSkillTimeModesFor } from './spineSkillTimeModes.js';
import { enemySkillsFor } from './spineEnemySkills.js';
import { enemyRolesFor } from './spineEnemyRoles.js';
import { enemySkillsAutoFor } from './spineEnemySkillsAuto.js';
import { MoteRing } from './motes.js';
import { skillAttackMode } from './skillAttack.js';
import { planFor } from './vfx/skills.js';
import { startAtkInterval, nextAtkInterval, clampAtkInterval } from './attackRate.js';
import { MANIFOLD, isManifold, manifoldCopyForm, manifoldAttackForm } from './manifold.js';
import { diamondTexture, shadowTexture, fxAtlas, tierChip, statusTexture, itemTexture, itemIconTexture, ITEM_ICON, hudRings, ringArc, downLabel, HUD_DISC, ELEMENT_RING } from './textures.js';
import { COLORS, TIER_COLORS, ENEMY_FRAME, UNIT, PROJ, BENCH_ITEM } from './style.js';
import { drawCrate, rowDepthKey, ROW_KEY, deviceBoxOf, DEVICE_BOX } from './tiles.js';

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
/** A one-clip animation role (the manifold form's combat override). */
const loop = (name) => Object.freeze({ begin: null, loop: name, end: null });
const DIRS = ['UP', 'RIGHT', 'DOWN', 'LEFT'];
/** Official clips while a unit is travelling in 飞行 / 滑翔 (S3's outbound and return flights). */
const TRAVEL_CLIPS = Object.freeze({
  char_1015_aglna2: Object.freeze({ move: 'Skill_3_Move', return: 'Skill_3_Restart_Begin' }),
});
/** Official takeoff clips a skill's `S<n>_TakeOff` uses beyond the generic Skill Begin (予愿 S2 has its own trio). */
const TAKEOFF_CLIPS = Object.freeze({
  char_1015_aglna2: Object.freeze({
    1: Object.freeze({ begin: 'Skill_2_Takeoff_Begin', loop: 'Skill_2_Takeoff_Loop', end: 'Skill_2_Takeoff_End' }),
  }),
});
/** Deploy direction of an ally from a UnitInfo / piece: `dir` (any case), else the legacy `facing` sign. */
export function unitDir(info) {
  const d = typeof info?.dir === 'string' ? info.dir.toUpperCase() : null;
  if (d && DIRS.includes(d)) return d;
  return info?.facing === -1 ? 'LEFT' : 'RIGHT';
}
/**
 * Official size factor of an enemy's model (enemies.json `modelScale`: its battle prefab's scale / the standard 0.27;
 * 1 when absent or unusable) — applied on top of UNIT.modelScale to the skeleton and to the head (bar) height.
 */
export function enemyModelScale(rec) {
  const k = Number(rec && rec.modelScale);
  return Number.isFinite(k) && k > 0.05 && k < 20 ? k : 1;
}
/**
 * Vertical stretch of an enemy's model on top of `enemyModelScale` (enemies.json `modelScaleY`, the official battle
 * prefab's `Graphic` scale sy ÷ sx; 1 when absent or unusable). `modelScale` only carries the horizontal product of
 * Graphic / FaceSwitcher / Spine, so a model whose prefab has a non-uniform scale is drawn too short without this.
 * Two enemies have one — 帝国炮火先兆者 and 帝国炮火中枢先兆者 at 1.263 (Graphic (0.19, 0.24, 0.24): the official draws
 * them 26 % taller than their width implies); a sweep of all 242 readable enemy prefabs found no other
 * (tools/local-extract/enemy_model_offsets.py, docs/research/12 §3.1; PR #211 by @xcdoge).
 */
export function enemyModelScaleY(rec) {
  const k = Number(rec && rec.modelScaleY);
  return Number.isFinite(k) && k > 0.2 && k < 5 ? k : 1;
}
/**
 * Seconds of the death clip of a manifest Spine entry (`anims.die`, else a 'Die' clip, as SpineActor.dieClip; its
 * `animations` duration), 0 when it has none — 131 of the 135 operator Back models (GitHub issue #25).
 */
export function dieClipDur(entry) {
  const durs = entry && entry.animations && typeof entry.animations === 'object' ? entry.animations : null;
  if (!durs) return 0;
  const name = (entry.anims && typeof entry.anims.die === 'string' && entry.anims.die) || 'Die';
  const d = Object.hasOwn(durs, name) ? Number(durs[name]) : NaN;
  return Number.isFinite(d) && d > 0 ? d : 0;
}
/**
 * render/app.js syncBattle's step for one view and its interpolated sample `s` at render time `t`: a living view (or a
 * device) takes the whole sample; a dying one only the position — its DIE window in the snapshots; one shown alive
 * again (redeployed without an event) stands up first.
 */
export function syncView(v, s, t) {
  if (v.alive || v.info?.kind === 'device') v.sync(s, t);
  else if (v.dying > 0) { if (typeof v.followSample === 'function') v.followSample(s, t); else { v.x = s.x; v.y = s.y; } }
  else if (s.anim !== ANIM.DIE && s.hp > 0) { v.revive?.(); v.sync(s, t); }
}
/** World step (x = col, y = row) of a direction. */
export const DIR_STEP = Object.freeze({ UP: [0, 1], RIGHT: [1, 0], DOWN: [0, -1], LEFT: [-1, 0] });
const nowMs = () => (globalThis.performance ? globalThis.performance.now() : Date.now());
/** Units with no art in the game data drawn as an ice diamond: 圣聆初雪 S2's frozen protection point (保护目标（冻结状态）, PRTS
 *  无头像; data/assets.json has no avatar or model for it, so the token fallback showed 圣聆初雪's own face) — the marker of a
 *  frozen gate. */
const ICE_TOKENS = new Set(['token_10058_sbell2_icetgt']);
/**
 * Units that never show an HP bar: 琳琅诗怀雅's 香槟炸弹 — PRTS 香槟炸弹 备注 "即使自身生命值未满，模型下方也不会显示生命值槽"
 * (the owner's report of 2026-10-08, 「香槟会掉血，会被治疗」: the bar showed every change). Only the bar: its HP, the
 * damage it takes (活性源石 hurts what stands on it) and healing are unchanged — no source makes it invulnerable.
 */
const NO_HP_BAR = new Set(['token_10031_swire2_gdtrap']);
const ICE_FRAME = 0x9fe6ff;
/** How long a view waits for its avatar before showing the image-less placeholder diamond. */
const PIC_WAIT_MS = 400;
/**
 * Waits (ms, real time) before a view loads its Spine model again after the load failed or timed out (assets.js, 20 s).
 * The last interval repeats for good (a model missing when the battle began still appears when the link recovers); the
 * view keeps its fallback diamond meanwhile, and `retryAssets` (a late manifest, the tab shown again) retries at once.
 * Counted from the failure; a hidden tab runs no frames, so nothing is retried while hidden.
 */
export const SPINE_RETRY_MS = Object.freeze([2000, 6000, 15000, 30000]);
/**
 * A Spine load begun while the tab was hidden and still in flight this long (ms, real time) after the tab is shown again
 * is started again (`retryAssets` arms it, `update` fires it; GitHub #68: such a load — a request the hidden tab left
 * hanging — may never settle, and the view stayed the placeholder). A load that finishes within it is never doubled.
 * [ASSUMED] the length: a healthy load finishes within a few seconds once the tab is visible.
 */
export const SPINE_STUCK_MS = 5000;
/**
 * Seconds a prep landing (UnitView.land) counts as playing when the model's Start clip length is unknown (no manifest entry
 * yet): the operators' Start clips run 0.77–1.2 s, most of them 1 s (data/assets.json). [ASSUMED]
 */
export const START_CLIP_FALLBACK = 1;

/** Heights above this count as standing on a raised top (bench pads are the lowest raised tiles, 0.16). */
const RAISED_Z = 0.12;
/**
 * Flying units hover this many tiles up (PR #211 by @xcdoge; the owner's decision of 2026-10-06;
 * docs/research/12-flying-visuals-official.md): an enemy flyer above the road (z 0) whatever tile it crosses — a raised
 * block under it is no step (GitHub #277) —, an operator or summon above its tile.
 *
 * The official client's fly offset is a **single constant, `Vector3(0, 0.35f, 0)`**: `Torappu.Battle.CharacterAnimator`'s
 * constructor stores it in the instance field at +0x114 (`GameAssembly.dll` 0x180600555 reads the constant at 0x186a78a50 =
 * 0x3EB33333; x and z are 0), and `_SetFlyMountPointOffset` / `_SetFlyHitOffset` add it to the mount / hit transforms
 * while the unit flies and add its negation when it lands (the sign flips through the −0.0 mask at 0x186a77e00). It is
 * model-independent: no store to that field exists anywhere in the binary except the constructor.
 *
 * `0.35` is that constant in the client's own (character) space, whose unit is the standard battle-prefab scale **0.27**
 * (our `enemies.json modelScale` is a multiple of it — units.js `enemyModelScale`), so the lift is **0.35 / 0.27 ≈ 1.3
 * tiles** [ASSUMED: the hierarchy that yields the 1 / 0.27 factor]. An official screenshot (帝国炮火先兆者 over a tile)
 * measures the same: the drone's art bottom sits 1.2–1.4 tiles above the ground it crosses.
 *
 * **No per-model term** — (a) the binary never rewrites the offset; (b) the battle prefabs carry no per-model vertical
 * correction for flyers (their `Graphic` node sits at local (0,0,0), or at the (0,−0.2,−0.06) their ground-unit prefab
 * family shares — unrelated to how far each model's art hangs below its pivot). So a model whose art hangs below its
 * origin keeps that hang in the official too: 妖怪 flies with its rotors ≈ 0.9 tiles up, 帝国炮火先兆者 with its art
 * bottom ≈ 1.3. It replaced a flat 0.32 (player report 2026-10-05: 无人机等飞行单位位置明显偏低 — every flyer was ~1 tile
 * too low). The shadow stays on the ground under the unit; the HP bar, damage numbers, projectile hits and skill rings
 * ride the body (`hover`); range highlights are tiles.
 */
export const FLY_HOVER = 1.3;
/**
 * The standard battle-prefab scale of the client's character space (research 12): a `height_offset` read from the
 * official skill / trait blackboard becomes `height_offset / 0.27` tiles.
 */
export const STANDARD_PREFAB_SCALE = 0.27;
/**
 * 起飞 (巡空者 / 守望者) lifts the model by the official `height_offset` from the unit's skill / trait blackboard
 * (0.8 for 云迹 / 蒂比 / 予愿安洁莉娜; character space, so 0.8 / 0.27 ≈ 2.96 tiles). This is taller than an enemy
 * flyer's flat CharacterAnimator constant (0.35 → FLY_HOVER) and is display-only: the unit's tile, blocking and
 * targeting stay on the ground (PRTS 行动方式 "起飞后单位的行动方式依旧是地面").
 */
export const LIFTOFF_HOVER = 0.8 / STANDARD_PREFAB_SCALE;
/**
 * A push / pull slide (推拉, PR #380 by @xcdoge). The sim displaces at once — server/sim/battle/displacement.js walks its
 * 0.1-tile steps inside one call — and then holds the enemy in its 失衡 (UNBALANCE) state (PR #392's idea): a push for the
 * 位移时间 of its 受力等级 (PRTS 游戏数据基础 推力-位移近似对应表: 0.2 … 35/30 game s), a pull for its force window (推与拉:
 * 0.5 / 1 s). The snapshots only ever show the destination, so the view slides there under a constant deceleration
 * (UnitView.slideTo) for that same span: the `displace` fx carries it (`dur`, game seconds) and the view divides it by the
 * playback rate (ctx.animRate — 2 game s per real second by default: a 0.8 s push slides 0.4 real s) — it lands as the
 * sim's state ends. v0 = 2D/T, a = v0/T then run the distance in exactly T. DISPLACE_SLIDE (real s per √tile, kept in
 * 0.12–0.45 s) is only the fallback for an fx without `dur` (a recording made before 0.2.2) [ASSUMED].
 */
export const DISPLACE_SLIDE = 0.14;
/**
 * Terrain friction factor of a slide: 1 = normal land, < 1 = slippery (ICE_LAND) slides longer. Every tile of this mode
 * is normal land (its 11 maps have no ice or slime), so it is always 1.
 */
export const SLIDE_FRICTION = 1;
/**
 * Seconds of the death fade that follows the Die clip in `dying` (die(): the clip, then this tail). A flying unit keeps
 * its lift for the whole clip and drops only inside this tail (PR #380: the official client removes its fly offset in
 * `CharacterAnimator.OnFinish`, when the finish state ends — docs/research/14-death-animations.md).
 */
const DIE_FADE_TAIL = 0.55;
/** Real seconds a model takes to turn through the mirror axis (an enemy changing lane, a target behind it). */
const FLIP_TWEEN_S = 0.06;
/** Game s within which an 'atk' after an enemy's attack-class `cast` is that cast's attack (UnitView.onCast). */
const STRIKE_WINDOW = 0.25;
/**
 * Longest Die clip a death plays out (s): the longest enemy Die clip of data/assets.json is 盐风主教昆图斯's 7.97 s (234
 * enemy Die clips; the old 1.6 s cap cut 25 of them short — the bosses' most), and the official client plays its clip
 * out (PR #380). It only bounds a view whose data lies.
 */
export const DIE_CLIP_MAX = 8;

/** b.snap `down` entry states (server/sim/constants.js DOWN_STATE). */
export const DOWN_STATE = Object.freeze({ COUNTING: 0, WAIT_DP: 1, WAIT_TILE: 2 });
/** Knocked-down look: model tint and alpha; redeploy ring colours per state; ring size (tiles) and height. */
export const DOWN_LOOK = Object.freeze({
  tint: 0xb4b4b4, alpha: 0.92,
  ring: Object.freeze({ [DOWN_STATE.COUNTING]: 0x4ed8af, [DOWN_STATE.WAIT_DP]: 0xffc600, [DOWN_STATE.WAIT_TILE]: 0xff4b3e }),
  size: 0.42, height: 1.02,
});
/**
 * An enemy drawn with another enemy's web model because its own is only in the local client (manifest `spineAliasOf`
 * + `spineLocal`: 灼热 / 炽焰源石虫 → the plain 源石虫's skeleton, feedback D3 after 0.1.0): a multiply tint toward its own
 * lava colours (orange / red-orange), so it reads apart from the plain slug where the local art was not extracted
 * (research 07 §5.6 "a hue shift") [ASSUMED look]. Never on its official (local) model; status tints win over it.
 */
export const ALIAS_TINT = Object.freeze({ enemy_1305_mhslim: 0xffc48a, enemy_1305_mhslim_2: 0xff9070 });
/**
 * Element gauge row under the bars (see header): the disc's diameter in tiles and its pixel clamp (enemies × `enemy`),
 * the gap under the bars (px). The white bar is as tall as the SP bar and fills the rest of the bars' width. During a
 * 爆发冷却 the refilling bar takes the element's colour (textures.js ELEMENT_RING `tint`) and the disc's alpha pulses
 * between `pulse` and 1 at `pulseHz` (real time).
 */
export const EL_BAR = Object.freeze({ icon: 0.15, min: 8, max: 15, enemy: 0.8, gap: 1, pulse: 0.45, pulseHz: 1.5 });

/** The share of a model's height a bar is placed above (the head is not the very top of the silhouette). */
export const HEAD_TOP_K = 0.92;
/** Enemies whose model is taller than this many tiles keep their bar at the cap — a bar must stay on screen. */
export const HEAD_TILES_CAP = 2.2;
export const HEAD_TILES_CAP_BOSS = 3.2;

/**
 * Tiles above the feet where a unit's HP bar / name tag sits.
 *
 * Operators and tokens are uniform chibis (UNIT.headroom). Enemies vary: with a known model they use **how far the model
 * reaches above its own origin** (spine.js `top` = `bounds.y + bounds.height`, not the box's raw height — a body whose
 * origin sits mid-model, 逐腐兽, would otherwise push its bar ~a tile too high), scaled by the official model factor and
 * the vertical-stretch quirk; without bounds they fall back to the chibi headroom × that factor.
 * @param {{ isEnemy:boolean, isBoss:boolean, spineShown:boolean, bounds?:{y?:number,height?:number}|null, modelK:number, modelKY:number }} o
 * @returns {number} tiles
 */
export function headTilesForUnit(o) {
  const k = (Number.isFinite(o.modelK) ? o.modelK : 1) * (Number.isFinite(o.modelKY) ? o.modelKY : 1);
  if (!o.isEnemy) return UNIT.headroom;
  const cap = o.isBoss ? HEAD_TILES_CAP_BOSS : HEAD_TILES_CAP;
  const b = o.spineShown ? o.bounds : null;
  if (b && Number.isFinite(b.height) && b.height > 20) {
    // how far the box reaches *above the origin*: 猎狗pro −3.7, 大鲍勃 −2.6 (feet-anchored, ≈ height), 逐腐兽 −404.7 of
    // 722.6 and 锏 −798 of 1183 (origin mid-body). Using the raw height there put the bar about a tile too high.
    const top = Number.isFinite(b.y) ? b.y + b.height : b.height;
    return clamp(Math.min(Math.max(top, 20), 900) * UNIT.modelScale * k * HEAD_TOP_K, 0.55, cap);
  }
  if (o.isBoss) return HEAD_TILES_CAP;
  if (o.spineShown) return clamp(UNIT.headroom * k, 0.55, HEAD_TILES_CAP);
  return UNIT.headroom;
}
/**
 * The HP-bar readouts under the bars (b.snap `ammo`, `wolves`, `neg`; render/interp.js header):
 *  - AMMO_BAR — the ammo skill's segmented bar replaces the SP bar: a cell per round, `height` of the HP bar's thickness
 *    (the SP bar's is 0.6), cells drawn only while they are at least `minCell` px wide;
 *  - WOLF_PIPS — 伺夜's 狼影 count as `size` (tiles) wide diamonds, clamped to `min`…`max` px, `gap` px apart, `pad` px
 *    below the rows above; a lit diamond is a 狼影 left, a dim one a spent slot (`dim` alpha).
 * [ASSUMED] the look: the count is data (skill_table `attack@trigger_time` 14 for 隐现's S2; the talent text 「至多3只」), the
 * official HUD art of neither is in the game data.
 */
export const AMMO_BAR = Object.freeze({ height: 0.85, minCell: 2 });
export const WOLF_PIPS = Object.freeze({ size: 0.1, min: 5, max: 9, gap: 2, pad: 1.5, dim: 0.25 });

// Model forms (another clip set of the same skeleton): the catalogue lives in shared/forms.js, shared with
// tools/build-data.mjs so the sim can stand an enemy for its own form’s attack clip. Re-exported for importers.
import { FORMS } from '../../../shared/forms.js';
export { FORMS };
/**
 * Enemy forms that follow the snapshot's stealth bit (UF.STEALTH: the sim sends it only while the enemy's 隐匿 is on —
 * not blocked, not revealed) instead of a sim fx, per Spine id: the FORMS kind drawn while the bit is OFF; the manifest's
 * clips while it is on. Switched at once (UnitView.sync, and for a model loaded later the load callback).
 */
export const STEALTH_FORMS = Object.freeze({ enemy_9008_acbunn: 'revealed' });

/**

/**
 * The clips a unit can play, clip name → true for a one-off clip (GitHub #542: its impostor box is sized from them,
 * `impostorBox`): every role of its manifest entry (`anims`, with every skill's set — `skills` — and the Run cycle) and of
 * its model forms (`forms` = FORMS[id]: their clip sets and their change, closing and leaving clips). One-off = the deploy
 * clip, a skill's, stun's, move's or run's begin and end clips and a form's change, closing and leaving clips; everything
 * else loops or is held (idle, attack — its begin and end come with every attack —, a skill's loop and idle, the move and
 * run loops, the stun loop, the death clip a knocked-out operator lies in). A name with both kinds of role loops.
 * @returns {Map<string, boolean>}
 */
export function playedClips(anims, forms = null) {
  const out = new Map();
  const add = (name, once) => { if (typeof name === 'string' && name) out.set(name, out.has(name) ? out.get(name) && once : once); };
  const clip = (c, endsOnce) => {
    if (!c || typeof c !== 'object') return;
    add(c.loop, false); add(c.idle, false); add(c.begin, endsOnce); add(c.end, endsOnce);
  };
  const roles = (r) => {
    if (!r || typeof r !== 'object') return;
    add(r.idle, false); add(r.deploy, true); add(r.die, false);
    clip(r.attack, false); clip(r.skill, true); clip(r.move, true); clip(r.run, true); clip(r.stun, true);
    if (r.skills && typeof r.skills === 'object') for (const s of Object.values(r.skills)) clip(s, true);
  };
  roles(anims);
  if (forms && typeof forms === 'object') {
    for (const f of Object.values(forms)) {
      if (!f || typeof f !== 'object') continue;
      add(f.change, true); add(f.end, true); add(f.leave, true);
      roles(f.roles);
    }
  }
  return out;
}

/**
 * Impostor box limits (GitHub #542, `impostorBox`): a clip enters a unit's box while the box stays within `steady` × the
 * area of its idle clip (a looping or held clip), `transient` × for a one-off clip; `pad` × the box's longer side +
 * `padMin` skeleton units is added on every side for the poses between two samples (spine.js CLIP_SAMPLE_HZ).
 * [ASSUMED] the values: on the current roster they keep every looping / held clip of 668 of the 681 skeletons in the box
 * (the 13 others hold a screen-wide skill, attack or death effect: 帕拉斯, 诗怀雅's attack …; at 4 × the attack or skill
 * loops of 39 would be drawn directly whenever they play) and leave out 355 of the 681 deploy clips (mostly the drop from
 * above, up to 1700 units tall); the boxes add up to 1.26 × the area of boxes sized from the idle's first frame (the
 * median skeleton's 1.13 ×).
 */
export const IMP_BOX = Object.freeze({ steady: 5, transient: 2, pad: 0.03, padMin: 8 });

/**
 * A unit's impostor box (GitHub #542) in skeleton space, from rects [x0, y0, x1, y1] (y down; null = nothing drawn): its
 * idle clip always (the core); then each other clip the unit plays (`clips`: [name, rect, once], `playedClips`) in the
 * order of the area it adds, taken while the box stays within IMP_BOX.steady × the core's area (IMP_BOX.transient × for a
 * one-off clip). A clip that does not fit and is not inside the box anyway is `over`: its unit is drawn directly while it
 * plays (units.js _updateImpostor), so a rare huge clip (a deploy drop from above, a screen-wide sweep) does not grow every
 * refresh of the unit's slot. Padded by IMP_BOX.pad. The setup pose needs no room: no model shows it (spine.js
 * SpineActor.update poses one frozen before its first update at its clip's first frame). A clip whose rect is `false`
 * (its sampling threw, spine.js clipBounds) is `over` as well — drawn directly, never taken as drawing nothing. Without an
 * idle clip that draws anything, the looping clips make the core. null when nothing is drawn.
 * @returns {{ x0: number, y0: number, w: number, h: number, over: Set<string> } | null}
 */
export function impostorBox(idle, clips = []) {
  const ok = (r) => Array.isArray(r) && r.length === 4 && r.every(Number.isFinite) && r[0] <= r[2] && r[1] <= r[3];
  const join = (a, b) => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])];
  const area = (r) => Math.max(1, r[2] - r[0]) * Math.max(1, r[3] - r[1]);
  let core = ok(idle) ? idle.slice() : null;
  if (!core) for (const [, r, once] of clips) if (!once && ok(r)) core = core ? join(core, r) : r.slice();
  if (!core) return null;
  const limit = area(core);
  const order = clips.filter(([, r]) => ok(r)).map(([name, r, once]) => ({ name, r, once, grow: area(join(core, r)) }))
    .sort((a, b) => a.grow - b.grow || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  let box = core;
  const left = [];
  for (const c of order) {
    const u = join(box, c.r);
    if (area(u) <= (c.once ? IMP_BOX.transient : IMP_BOX.steady) * limit) box = u;
    else left.push(c);
  }
  const over = new Set(clips.filter(([, r]) => r === false).map(([name]) => name));
  for (const c of left) if (c.r[0] < box[0] || c.r[1] < box[1] || c.r[2] > box[2] || c.r[3] > box[3]) over.add(c.name);
  const pad = IMP_BOX.pad * Math.max(box[2] - box[0], box[3] - box[1]) + IMP_BOX.padMin;
  return { x0: box[0] - pad, y0: box[1] - pad, w: box[2] - box[0] + 2 * pad, h: box[3] - box[1] + 2 * pad, over };
}
/** No clip is drawn past the box (a pen figure; the legacy box of a runtime that cannot be sampled). Never added to. */
const NO_CLIPS = new Set();

/**
 * Keep `obj` in the right layer: the surface container of block row round(y) when it lies on a raised top at
 * height `z` (drawn after that row's blocks), else `fallback`. Reparents only on change.
 */
export function placeOnGround(ctx, obj, fallback, y, z) {
  let layer = fallback;
  if (z > RAISED_Z && ctx.surfaceLayer) layer = ctx.surfaceLayer(Math.round(y)) || fallback;
  if (obj.parent !== layer) layer.addChild(obj);
}

/** Standing height of a world point (tile top incl. raised devices); 0 off-grid / without a stage. */
export function groundZ(ctx, x, y) {
  if (!ctx.heightAt) return 0;
  const h = ctx.heightAt(Math.round(y), Math.round(x));
  return Number.isFinite(h) && h > 0 ? h : 0;
}

/** Enemy Spine models face right by default like operators (verified by eye on Ark-Models skeletons). */
export const ENEMY_MODEL_FACES_LEFT = false;

let _whiteTex = null;
const white = () => (_whiteTex || (_whiteTex = globalThis.PIXI.Texture.WHITE));

function bar(P, parent, color, alpha = 1) {
  const s = new P.Sprite(white());
  s.tint = color;
  s.alpha = alpha;
  s.anchor.set(0, 0.5);
  parent.addChild(s);
  return s;
}

/**
 * Shared context handed to every view by app.js (`audio`: the audio manager of public/js/audio.js — prep landings, land()).
 * @typedef {{ P: any, layers: { shadow: any, units: any, bars: any, groundFx: any },
 *   assets: any, audio?: any, cam: () => any, heightAt: (r:number,c:number)=>number, fx: any, time: () => number,
 *   settings: { damageNumbers: boolean, quality: string, ammoCount?: boolean, mysticEnergy?: boolean } }} ViewCtx
 */

/** Scratch skeletons per skeleton data (bonePose): one pose is computed and read at a time. */
const POSE_SKELETONS = new WeakMap();
/** Bones by name per skeleton (spine's findBone walks every bone): a skeleton's bones keep their identity. */
const BONES = new WeakMap();

/** A skeleton's bone by name (cached), or null. */
function boneOf(sk, name) {
  let m = BONES.get(sk);
  if (!m) { m = new Map(); BONES.set(sk, m); }
  let b = m.get(name);
  if (b === undefined) { b = (typeof sk.findBone === 'function' && sk.findBone(name)) || null; m.set(name, b); }
  return b;
}

/**
 * A bone of a Spine display posed by one clip alone at a time — `anim` / `time`, else its first track's clip at the
 * track's time — on a scratch skeleton of the same data, so the model drawn (and its cross-fade) is untouched; null
 * when there is no clip or the runtime's shape is unknown.
 * @param {any} sp a PIXI.spine Spine
 * @param {any} bone a bone of its skeleton
 * @param {any} [anim] a spine Animation
 * @param {number} [time] seconds into it
 */
export function bonePose(sp, bone, anim, time) {
  try {
    const tr = sp.state && sp.state.tracks ? sp.state.tracks[0] : null;
    const a = anim || (tr && tr.animation);
    if (!a || typeof a.apply !== 'function') return null;
    let s = POSE_SKELETONS.get(sp.spineData);
    if (!s) { s = new sp.skeleton.constructor(sp.spineData); POSE_SKELETONS.set(sp.spineData, s); }
    const t = Number.isFinite(time) ? time : typeof tr.getAnimationTime === 'function' ? tr.getAnimationTime() : tr.trackTime;
    const loop = !anim && !!tr.loop;
    // one pose serves every point read of it (a shot and its muzzle flash read the same strike frame)
    if (s._poseOf !== a || s._poseAt !== t || s._poseLoop !== loop) {
      s.setToSetupPose();
      // MixBlend.setup (0), MixDirection.mixIn (0): the clip over the setup pose, as a track's first application does
      a.apply(s, t, t, loop, null, 1, 0, 0);
      s.updateWorldTransform();
      s._poseOf = a; s._poseAt = t; s._poseLoop = loop;
    }
    return boneOf(s, bone.data ? bone.data.name : bone.name);
  } catch { return null; }
}

export class UnitView {
  /**
   * @param {ViewCtx} ctx
   * @param {object} info UnitInfo-like: { id, uid?, kind, side, defId, spine, avatar, tier, golden, facing, maxHp, boss?, motion?, name? }
   * @param {{ prep?: boolean }} [opts]
   */
  constructor(ctx, info, opts = {}) {
    const P = ctx.P;
    this.ctx = ctx;
    this.P = P;
    this.info = { ...info };
    this.id = info.id;
    this.uid = info.uid ?? null;
    // the skill slot whose Spine clip the unit shows (DESIGN §16): an ally's equipped skill; an enemy's cast slot when the
    // sim reports one (`cast` event, setSkillSlot — a multi-skill boss's Skill_01..04, PR #275)
    this.skillIndex = Number.isInteger(info.skillIndex) ? info.skillIndex : null;
    this.prep = !!opts.prep;
    this.lodIdle = opts.lod === 'idle';
    this.culled = false;          // outside the viewport this frame (not animated, not drawn)
    this._offDt = 0;              // animation time skipped while culled
    this._faceHold = 0;           // how long a cast keeps the Front model round after its flag (game s; _skillFacesFront)
    this._allOutHold = 0;         // how long the S.E.E.S. all-out keeps the Front model round (game s; Front-only clips)
    this._allOutPending = false;  // the all-out waits for the Front model to load before it can play
    this._allOutUntil = 0;        // real-time guard: one T2 cast's per-member fx play the sequence once
    this._far = false;            // small on screen (adaptive LOD, with hysteresis)
    this.isEnemy = info.side === 'enemy';
    this.isBoss = !!info.boss;
    // enemies: the official prefab's size factor (1 for operators, summons and enemies at the standard size)
    const def = this.isEnemy && ctx.lookupDef ? ctx.lookupDef(info) : null;
    this.modelK = this.isEnemy ? enemyModelScale(def) : 1;
    // a fast enemy walks on its model's own Run cycle when it has one (PR #275 by @xcdoge: 猎狗pro, moveSpeed 1.9, Run_Loop
    // 0.53 s next to Move_Loop 0.80 s; also 深池侦察犬 1.7). [ASSUMED] the threshold: faster than the standard 1
    this.moveFast = this.isEnemy && Number(def?.stats?.moveSpeed) > 1;
    // the official's own model quirks (enemies.json, read from its battle prefabs — tools/local-extract/enemy_model_offsets.py,
    // PR #211): a vertical stretch (its Graphic scale's sy / sx, the two 帝国炮火先兆者 at 1.263) and a mirrored X scale
    // (the Graphic's sx is negative, so the official draws the authored model flipped: 木制瑞印)
    this.modelKY = this.isEnemy ? enemyModelScaleY(def) : 1;
    this.mirrorX = this.isEnemy && !!(def && def.mirrorX);
    this.isToken = info.kind === 'token';
    this.golden = !!info.golden;
    this.tier = clamp(Number(info.tier) || 1, 1, 6);
    this.x = Number(info.x) || 0; this.y = Number(info.y) || 0; this.z = 0;
    this.zTarget = null;          // battle: standing height the feet ease towards (tile top under the unit; 0 for enemies)
    this.slide = null;            // a push / pull slide (slideTo): held, then easing into the sim's position (update)
    this.unbalanceUntil = 0;      // game time the displacement's 失衡 ends (ENEMY_FLAG_FX 'unbalance')
    this._unbalanceOn = false;
    /** @type {number|null} */
    this.shadowZ = null;          // an enemy flyer's shadow height (the tile top under it), else null: the shadow is at z
    /** @type {number|null} */
    this.shadowZTarget = null;
    this.flying = info.motion === 'FLY';
    // 起飞 (巡空者 / 守望者): the snapshot's UF.LIFTOFF decides when; UnitInfo.liftoffHeight is the official
    // character-space offset (0.8 → LIFTOFF_HOVER tiles), a def without a height stays grounded (never guess another model)
    this.liftoff = false;
    this.liftoffHover = Number(info.liftoffHeight) > 0 ? Number(info.liftoffHeight) / STANDARD_PREFAB_SCALE : 0;
    // a pre-cast chant (予愿 S2): the skill bar runs grey for `chantTime` s, then the normal skill bar starts full
    this.chant = false;
    this.chantTime = Number(info.chantTime) > 0 ? Number(info.chantTime) : 0;
    this.hover = 0;               // flying: body height above the road / the ground under it
    this.dir = this.isEnemy ? null : unitDir(info);
    // whether the direction is known (UnitInfo / piece `dir`), not just the legacy ±1: battle and scouting views show
    // the ground wedge only then (a derived RIGHT would mislabel an UP / DOWN operator)
    this.hasDir = !this.isEnemy && typeof info.dir === 'string' && DIRS.includes(info.dir.toUpperCase());
    this.facing = this.dir === 'LEFT' ? -1 : 1;
    // the model's official facing (render/facing.js): an operator turns toward its attack's target and keeps that facing
    // until the next attack; an enemy keeps the plain sign below (its walk / slide already picks it)
    this.face = this.isEnemy ? null : new FacingState(this.dir);
    // the official per-ability face modes of this operator (render/faceModes.js; none = Target for every clip)
    this.faceRows = this.isEnemy ? null : FACE_MODES[this.info.spine] || FACE_MODES[this.info.defId] || null;
    this._castSeen = false;       // the running skill has started an attack already (FirstCastTarget rows)
    this._castTarget = null;      // FirstCastTarget: the target of the running skill's first attack
    this._lastTarget = null;      // the last attack's target view: the predicted wind-up keeps facing it
    this._visFacing = this.isEnemy ? -1 : this.facing;
    this._flipShown = this._visFacing; // enemies: the drawn facing, eased over FLIP_TWEEN_S (no one-frame cut)
    this.hp = Number(info.maxHp) || 1; this.maxHp = Number(info.maxHp) || 1; this.ghostHp = this.hp;
    this.sp = 0; this.spMax = 0;
    this.ammo = null;             // [rounds left, rounds in the magazine] while an ammo skill runs (sync; b.snap `ammo`)
    this.wolves = null;           // [狼影 left, the talent's maximum] of a 狼群 (sync; b.snap `wolves`)
    this.coins = null;            // [balance, cap] of 琳琅诗怀雅's skill purse, including zero
    this.coinHud = null;
    this.energy = null;           // [stored energies, the trait's maximum] of a 秘术师, including zero (sync; b.snap `energy`)
    this.energyHud = null;
    this.neg = 0;                 // the share of its cap a negative-HP pool holds, 0 = none (sync; b.snap `neg`, 斩业星熊's 我执)
    this.flags = 0; this.anim = ANIM.IDLE;
    this.statuses = new Set();
    this.alive = true;
    this.dying = 0;               // seconds left of the death fade (0 = not dying)
    this.dieT = 0;                // seconds since die() (the Die clip's clock; a late Spine model catches up)
    this.consumedDur = 0;         // a consumed trap's trigger clip (consume) — die() plays it out instead of the idle
    this.remove = false;          // set when the death fade ended (owner removes the view)
    this.down = null;             // knocked out, waiting to redeploy: { until, total, state } (setDown) — no fade meanwhile
    this.gameT = 0;               // battle game time of the frame (render clock), for the redeploy ring's countdown and the element bar's refill
    this.el = null; this.elFill = 0; this.elUntil = 0; this.elDur = 0;   // shown element gauge (sync)
    this._elBar = null;           // { root, disc, bg, fill } sprites of the element gauge row, built on first use
    this._wolfPips = null;        // { root, back[], lit[] } diamonds of the 狼影 row, built on first use
    this.ammoCuts = [];           // the thin separators between the ammo bar's cells (_updateAmmoCuts)
    this._downRing = null;        // { disc, track, arc, text } sprites (text: the shared label, textures.js downLabel), built on first use
    this.alpha = 1; this.fadeIn = this.prep ? 1 : 0;
    this.lunge = 0; this.lungeDir = { x: 1, y: 0 };
    this.recoil = 0; this.recoilDir = { x: 1, y: 0 }; this.recoilK = 0;  // the blow's pushback (tiles), render only
    this.strike = 0;                                                       // the attacker's pose pop at its OnAttack frame
    this.flash = 0;
    this.bob = Math.random() * Math.PI * 2;
    this.hovered = false; this.dimmed = false; this.lift = 0;
    // 予愿安洁莉娜 S2's model-only glide (PRTS 备注: the model moves forward, the tile / centre do not). World-space
    // offset added to the drawn body only; the shadow, range, block point and projectiles stay on (x, y).
    this.glideX = 0; this.glideY = 0;
    this.glideSX = 0; this.glideSY = 0; this.glideTX = 0; this.glideTY = 0;
    this.glideT = 1; this.glideDur = 0.6;
    // 予愿 S3's model travel: the view moves to a tile at 2 tiles/s while snapshots still carry the old position;
    // the sim's moveRedeploy changes the tile only on arrival (the target sample then clears this).
    this.travel = null;
    this.lastAtk = -1;
    this._seededAtk = false;   // the first attack's clock starts at deployment (no real 'atk' yet)
    this._channelKey = null;
    this._channeling = false;
    // #729: the sim's own interval (`UnitInfo.atkInterval`) is authoritative when present — the clip is paced over it
    // instead of the base-record guess, and a measured gap is then ignored rather than smoothed (`atkKnown`). The event
    // path (['rate', …]) only has to keep this value current.
    this.atkKnown = Number.isFinite(Number(info.atkInterval)) && Number(info.atkInterval) > 0;
    this.atkSeen = false;
    this.atkInterval = startAtkInterval(info.atkInterval, defaultInterval(ctx, info));
    this._windUpAt = NaN;         // the predicted strike the rhythm wind-up was already started for (see _predictWindUp)
    this._pendingAttack = null;   // an attack a Front ⇄ Back swap is continuing (_holdAttack / _resumeAttack)
    this._cast = null;            // the last attack-class `cast` of a strike slot: { index, t }
    this.shake = 0;
    this.screen = { x: 0, y: 0, s: 1, top: 0 };
    this.placed = false;          // set by the first update's projection: until then `screen` is not on screen (bounds)
    this.destroyed = false;
    this.form = typeof info.form === 'string' ? info.form : null;   // the unit's model form: an enemy's mode, a 傀儡师's 替身 (setForm, FORMS)
    this._dieForm = null;         // the form it died in (die): a model built while it lies down shows that form's death

    // --- display objects
    this.shadow = new P.Sprite(ctx.shadowTex || shadowTexture());
    this.shadow.anchor.set(0.5);
    this.shadow.alpha = 0.55;
    ctx.layers.shadow.addChild(this.shadow);

    this.root = new P.Container();
    this.root.sortableChildren = false;
    ctx.layers.units.addChild(this.root);

    const fx = fxAtlas();
    this.aura = null;
    if (this.golden) {
      // 精锐 effect as the official client shows it: a few golden glints drifting around the operator (the gold arc
      // under the feet in the reference clip is the facing marker, unrelated). No ground pool / halo.
      this.auraSparks = [[-0.32, -0.62], [0.28, -0.5], [0.12, -0.82], [-0.12, -0.38], [0.34, -0.78], [-0.3, -0.3]].map(([sx, sy], i) => {
        const sp = new P.Sprite(fx.tex.glow);
        sp.anchor.set(0.5);
        sp.tint = 0xfff0b0;
        sp.blendMode = P.BLEND_MODES.ADD;
        this.root.addChild(sp);
        return { sp, sx, sy, ph: i * 1.31 };
      });
    }
    this.body = new P.Container();
    this.root.addChild(this.body);
    this.fallback = new P.Sprite(P.Texture.EMPTY);
    this.fallback.anchor.set(0.5, 1);
    this.body.addChild(this.fallback);
    this.actor = null;
    this.spineReady = false;
    this.motes = null;            // 魔王's orbiting 「微尘」: { n, wide } | null (sync; b.snap `motes`, render/motes.js)
    this.moteRing = null;
    this._modelDirty = false;            // died / stood up since the last frame: update() checks Front ⇄ Back (_syncModel)
    this._pendingDeployElapsed = null;  // elapsed game seconds until a late model can continue Start
    this._landUntil = 0;                 // a prep landing (land) owns the Start clip until then (ms, performance clock)
    this._spineBusy = false;             // a Spine load of this view is in flight
    this._spineTries = 0;                // failed loads since the last model (SPINE_RETRY_MS)
    this._retryAt = 0;                   // when the next retry is due (ms, performance clock; 0 = none)
    this._spineHidden = false;           // the load in flight began while the tab was hidden (SPINE_STUCK_MS)
    this._stuckAt = 0;                   // when that load is started again unless it settled (ms; 0 = none)
    this.baseTint = 0xffffff;            // the drawn model's own tint (ALIAS_TINT), under the status tints

    this.hud = new P.Container();
    ctx.layers.bars.addChild(this.hud);
    this._buildHud();

    this.facingArrow = null;
    this._loadPicture();
    this._loadSpine();
  }

  // ---- loading ---------------------------------------------------------------------------------------------

  _frameColor() {
    if (this.isEnemy) return this.isBoss ? ENEMY_FRAME.boss : this.tier >= 2 ? ENEMY_FRAME.elite : ENEMY_FRAME.normal;
    if (ICE_TOKENS.has(this.info.defId)) return ICE_FRAME;
    if (this.golden) return 0xffc600;
    return TIER_COLORS[this.tier] || TIER_COLORS[1];
  }

  // The fallback portrait (avatar in a rarity diamond, a 160×160 canvas cached by textures.js) is built lazily, on
  // the first frame it is actually visible: never for a unit whose Spine model is ready before that, and never as
  // an image-less placeholder that the avatar replaces a moment later (the placeholder only shows when the avatar
  // is missing or still loading after PIC_WAIT_MS).
  /** The picture the manifest names for this unit now (an ICE_TOKENS unit takes none: the token fallback would be its
   *  owner's face — assets.js tokenAvatarUrl). */
  _pictureUrl() {
    const a = this.ctx.assets;
    const o = this.info.skin ? { skin: this.info.skin } : undefined;
    return ICE_TOKENS.has(this.info.defId) ? null : a && (a.picture ? a.picture(this.info.avatar, o) || a.picture(this.info.defId, o) || a.picture(this.info.spine, o) : null) || null;
  }

  /** @param {boolean} [replace] another picture replaces a shown one: the old one stays on the diamond until it is there */
  _loadPicture(replace = false) {
    const a = this.ctx.assets;
    const url = this._pictureUrl();
    const old = replace && this._pic && this._pic.state === 'img' ? this._pic : null;
    this._pic = { key: String(this.info.avatar || this.info.defId || 'unknown') + (this.info.skin ? `|${this.info.skin}` : ''), color: this._frameColor(), img: null, state: 'none', shown: null, t0: nowMs(), url, prev: !!old };
    if (!url || !a.image) return;
    const cached = typeof a.imageNow === 'function' ? a.imageNow(url) : null;
    if (cached) { this._pic.img = cached; this._pic.state = 'img'; return; }
    this._pic.state = 'wait';
    const pic = this._pic;
    Promise.resolve().then(() => a.image(url)).then((img) => {
      if (img) { pic.img = img; pic.state = 'img'; } else pic.state = 'none';
    }, () => { pic.state = 'none'; });
  }

  /**
   * No picture any more (the manifest names none: its layer went away): a fresh record — a load still in flight resolves
   * into the old one and is never drawn — and nothing of the old picture on the diamond (the placeholder comes back with
   * _ensurePicture while no model shows).
   */
  _clearPicture() {
    this._pic = { key: String(this.info.avatar || this.info.defId || 'unknown'), color: this._frameColor(), img: null, state: 'none', shown: null, t0: nowMs(), url: null, prev: false };
    try { this.fallback.texture = this.P.Texture.EMPTY; } catch { /* ignore */ }
  }

  /**
   * No model any more (the manifest names none: a plugin's model for a slot the installation leaves empty, its layer gone):
   * the model shown is dropped and released, a load in flight superseded (`_spineReq`: it releases its entry when it
   * lands, never shown), the retries stopped — and the diamond shows again.
   */
  _dropModel() {
    this._spineReq = (this._spineReq || 0) + 1;
    if (this.actor) this._dropActor();
    this._spineBusy = false;
    this._spineHidden = false;
    this._resolved = null;
    this.entry = null;
    this._retryAt = 0;
    this._stuckAt = 0;
    this.swapT = 0;
    this.fallback.visible = true;
    this.fallback.alpha = 1;
  }

  /** Put the right diamond on the fallback sprite (called while the fallback is visible). */
  _ensurePicture() {
    const pic = this._pic;
    if (!pic || this.destroyed) return;
    let want = pic.state === 'img' ? 'img' : 'placeholder';
    // still loading: nothing new yet (a replaced picture keeps the old one meanwhile; else the placeholder after a while)
    if (pic.state === 'wait' && (pic.prev || nowMs() - pic.t0 < PIC_WAIT_MS)) want = null;
    if (!want || pic.shown === want) return;
    // a drawn picture is cached by its URL too: another picture of the same unit (a cosmetic plugin's) is another diamond
    const key = want === 'img' && pic.url ? `${pic.key}|${pic.url}` : pic.key;
    this.fallback.texture = diamondTexture(key, want === 'img' ? pic.img : null, pic.color, { enemy: this.isEnemy, golden: this.golden, ice: ICE_TOKENS.has(this.info.defId) });
    pic.shown = want;
  }

  /**
   * The Spine entry the manifest names for this unit now — Front/Back rule (research 07 §5.5 / 09 §1.2): Front facing
   * right/down (mirrored for left), Back facing up — while standing (a knocked-out operator lies with the model that has
   * a fall: _wantsBack) —, or null.
   * @param {boolean} [back]
   */
  _modelEntry(back = this._wantsBack()) {
    const a = this.ctx.assets;
    const id = this.info.spine || this.info.defId;
    return a && a.spineEntry && id ? a.spineEntry(id, this.info.skin ? { back, skin: this.info.skin } : { back }) || null : null;
  }

  /** @param {boolean} [retry] load again even after a remembered failure (assets.js acquire `{ retry }`) */
  _loadSpine(retry = false) {
    const a = this.ctx.assets;
    if (!a || !a.spineEntry || !a.spine) return;
    const id = this.info.spine || this.info.defId;
    const back = this._wantsBack();
    const entry = this._modelEntry(back);
    if (!entry || this.ctx.settings?.quality === 'low' && this.isEnemy && !this.isBoss && this.ctx.crowded?.()) return;
    this.entryBack = back;
    this._resolved = entry; // what the manifest named (the model drawn may be its `fallback`)
    this._acquireSpine(entry, id, retry);
  }

  /**
   * Re-resolve what this view draws (public issue #8 item 5; DESIGN §32 P1a): the picture when it has none (no avatar URL —
   * the asset manifest arrived after the view was built — or the image failed) or when the manifest names another one now,
   * and, at once, the Spine model when none is shown and none is loading (no manifest entry then, or a load that failed /
   * timed out) or when the manifest names another model than the one shown or loading — a room's cosmetic plugins that
   * arrived after the board was built, a personal plugin switched during a match, a plugin file that failed and fell back
   * (the new model replaces the old in place, no fallback diamond in between). render/app.js calls it for every view when
   * the manifest changes (assets.js onChange) and when the tab is shown again. A load still in flight that began while the
   * tab was hidden gets SPINE_STUCK_MS from now (the tab visible) to finish, then `update` starts it again (GitHub #68).
   * Nothing to do otherwise.
   */
  retryAssets() {
    if (this.destroyed) return;
    const url = this._pictureUrl();
    if (!this._pic || this._pic.state === 'none') this._loadPicture();
    else if (url && url !== this._pic.url) this._loadPicture(true);
    // the picture came from a layer that is gone — the manifest names none now (a plugin's art for a slot the installation
    // leaves empty): off the diamond, and a load still in flight lands in the old record, never this view's
    else if (!url && this._pic.url) this._clearPicture();
    // another model than the one shown / loading (compared by skeleton URL: the same file is the same model), for the
    // side it was resolved for (Front ⇄ Back stays _syncModel's); the optional local-client model that only arrived now
    // (data/local-assets.json late: its `fallback` is the model shown) is no change — a view keeps its model then, as
    // before cosmetic plugins (DESIGN §13)
    const want = this._modelEntry(this._resolved ? !!this.entryBack : this._wantsBack());
    // the model likewise: none named now → none drawn, a load in flight dropped (it releases its entry when it lands)
    if (!want && this._resolved) { this._dropModel(); return; }
    const moved = !!want && !!this._resolved && want.skel !== this._resolved.skel
      && !(want.local && want.fallback && want.fallback.skel === this._resolved.skel);
    if (this.actor) {
      if (moved) { this._retryAt = 0; this._loadSpine(true); }
      return;
    }
    if (!this._spineBusy || moved) { this._retryAt = 0; this._loadSpine(true); return; }
    if (this._spineHidden && !this._stuckAt && !globalThis.document?.hidden) this._stuckAt = nowMs() + SPINE_STUCK_MS;
  }

  /**
   * Load `entry` and show it. Every acquire is paired with exactly one release: a superseded / failed / post-destroy
   * load releases its own entry; the displayed model's entry (`_actorEntry`) is released when that model is replaced or
   * destroyed. A model that fails to load falls back to the entry's `fallback` (an optional local-client model,
   * assets.js spineEntry: DESIGN §13) when it names one; otherwise the view keeps its fallback diamond and — while no
   * model is shown — loads again after SPINE_RETRY_MS (a timed-out or failed download used to stay a diamond for good).
   */
  _acquireSpine(entry, id, retry = false) {
    const a = this.ctx.assets;
    this.entry = entry;
    // official Spine mix table (public/js/render/spineMix.js): attached to the manifest entry once. Local-client
    // models and skins are not covered by this table and keep the renderer's fallback.
    if (!entry.local && !this.info.skin) {
      const mix = spineMixFor(id, this.entryBack);
      if (mix && !entry.mix) entry.mix = mix;
      const pacing = spinePacingFor(id) || spineEnemyPacingFor(id);
      if (pacing && !entry.pacing) entry.pacing = pacing;
      const roles = spineRoleOverrideFor(id);
      if (roles && !entry.roleOverride) entry.roleOverride = roles;
      const transitions = spineTransitionRolesFor(id);
      if (transitions && !entry.transitionRoles) entry.transitionRoles = transitions;
      const speeds = spineAnimationSpeedsFor(id) || spineEnemyAnimationSpeedsFor(id);
      if (speeds && !entry.animationSpeeds) entry.animationSpeeds = speeds;
      const skillPre = spineSkillPreDelaysFor(id);
      if (skillPre && !entry.skillPreDelays) entry.skillPreDelays = skillPre;
      const skillModes = spineSkillTimeModesFor(id);
      if (skillModes && !entry.skillTimeModes) entry.skillTimeModes = skillModes;
    }
    if (!entry.local) {
      const strike = strikeSlotFor(id);
      if (strike && !entry.strikeSlots) entry.strikeSlots = strike;
    }
    const enemySkills = enemySkillsFor(id) || enemySkillsAutoFor(id);
    if (enemySkills && !entry.enemySkills) entry.enemySkills = enemySkills;
    const enemyRoles = enemyRolesFor(id);
    if (enemyRoles && !entry.fullRoles) entry.fullRoles = enemyRoles;
    const req = this._spineReq = (this._spineReq || 0) + 1;
    this._spineBusy = true;
    this._spineHidden = !!globalThis.document?.hidden;
    this._stuckAt = 0;
    a.spine.acquire(entry, retry ? { retry: true } : undefined).then((data) => {
      if (req === this._spineReq) { this._spineBusy = false; this._stuckAt = 0; }
      if (this.destroyed || req !== this._spineReq) { this._releaseEntry(entry); return; }
      this._spineTries = 0;
      this._retryAt = 0;
      let actor = null;
      try {
        actor = new SpineActor(data, entry, {
          rate: () => this.ctx.animRate?.() || 1,
          // official normal attacks lead with Begin only on the first attack of an engagement (operators; enemies and
          // tokens keep their existing per-attack clip)
          beginOnce: this.info.kind === 'op' && !this.isEnemy,
          // non-official presentation accents (contact hold) stay off unless explicitly enabled for A/B
          impactAccents: () => this.ctx.settings?.spineImpactAccents === true,
          // a unit with official travel clips (予愿 S3: Skill_3_Move / Skill_3_Restart_Begin)
          travelClips: TRAVEL_CLIPS[this.info.spine] || null,
        });
        // a local-client operator's entry was resolved from the skeleton (spineRoles.js): the view reads the same
        // roles / clip durations (the deploy Start length, dieClipDur) from here
        if (actor.entry && actor.entry !== entry) this.entry = actor.entry;
        actor.setSkillIndex(this.skillIndex ?? undefined);
        if (this.info.kind === 'op' && !this.isEnemy && (this.flags & UF.SKILL)) actor.clipPerAttack = this._isChanneling();
        // Query at attack time: late index loads, skill slots and facing changes need no new model or request.
        actor.skillAttackMode = () => {
          // [ASSUMED] §34.31's cast heuristic is for operators; enemy abilities and token controllers keep their roles.
          if (this.info.kind !== 'op') return { preserve: true };
          const mode = skillAttackMode(this.ctx.skillAttackIndex?.(), {
            info: this.info, rec: this.ctx.lookupDef?.(this.info), skillIndex: this.skillIndex, localModel: !!entry.local,
            blocked: !!(this.flags & UF.BLOCKED),
          });
          return mode ? { ...mode, down: this.dir === 'DOWN' } : null;
        };
        actor.setRunMode(this.moveFast);
        // every unit plays its attack clip once per attack at the clip's own speed, then its resting clip (GitHub #58
        // for enemies; the same for operators, so a swing never loops/stretches across attacks — the official look)
        actor.clipPerAttack = true;
      } catch (err) {
        console.warn('[render] spine build failed', id, err?.message || err);
        this._releaseEntry(entry);
        // a cosmetic plugin's model the renderer cannot build falls back like one that did not load (assets.js `failed`:
        // the manifest changes, retryAssets loads the installation's); the installation's own: no change
        try { a.failed?.(entry.skel); } catch { /* ignore */ }
        return;
      }
      // a Front ⇄ Back swap (setDir, or knocked out / standing again: _syncModel) replaces the previous model in place:
      // no fallback diamond in between; a deploy clip it was playing goes on on the new model (an operator facing UP
      // redeployed: its Back model takes over from the Front model it lay down with)
      const swap = !!this.actor;
      const deployed = swap && this.alive ? this.actor.deployElapsed() : this._pendingDeployElapsed;
      this._pendingDeployElapsed = null;
      if (swap) this._dropActor();
      this.actor = actor;
      this._actorEntry = entry;
      // content records may name a colour (`tint`, read from the raw data record); the hidden PRTS uses it
      const rawTint = this.ctx.lookupDef?.(this.info)?.raw?.tint;
      const tint = Number(rawTint);
      this.baseTint = Number.isFinite(tint) && tint >= 0 && tint <= 0xffffff ? tint
        : (!entry.local && ALIAS_TINT[id]) || 0xffffff;   // the web alias of a local-only model
      this.body.addChild(this.actor.spine);
      this.spineReady = true;
      this.swapT = swap ? 1 : 0;
      this.actor.spine.alpha = swap ? 1 : 0;
      // measure the clips it can play now (sampled over the next frames, render/app.js stepClipBounds): its impostor box
      // is ready before a crowd needs it (_impBox)
      try { this.actor.clipBounds([...this._clipNames().keys()]); } catch { /* _impBox asks again */ }
      // a mode the unit is already in (a model built or rebuilt after the change): its clip set, no change clip — a dead
      // one lies in the form it died in (a 替身 knocked out: the sim resets the form at once, but the Front model it lies
      // down with facing UP, §22.1, is built a frame later; a model rebuilt while it is down)
      const f = this._formSpec() || (this.alive ? null : this._dieForm);
      if (f) this.actor.setForm(f.roles);
      // replay current state (a dead model resumes its Die clip where it would be — a knocked-down one holds its end)
      if (!this.alive) {
        const d = this.actor.die();
        const at = Math.min(d, this.dieT * (this.ctx.animRate?.() || 1));
        if (at > 0) this.actor.update(at);
      } else {
        // the skill stance: the flag still on, or its clip's window not yet over — an instant skill's UF.SKILL lasts a
        // single snapshot while the Front model is only being loaded now (剑雨's clip is 2.17 s), and a model built after
        // the flag dropped used to stand in its idle on the Front model: the turn happened, the skill animation did not
        if (this.flags & UF.SKILL || (this._faceHold > 0 && this._skillFacesFront())) {
          this.actor.setSkill(true);
          // a late Front model starts the clip from its beginning: keep it on screen for the clip's own length (and its
          // End) instead of the window the flag left
          const d = this._skillFaceDur(false) + this._skillFaceDur(true);
          if (d > 0) this._faceHold = Math.max(this._faceHold, d);
        }
        this.actor.setBase(this._baseFromAnim());
        if (deployed != null) { this.actor.deploy(this._deployScale()); if (deployed > 0) this.actor.update(deployed); }
        // a Front ⇄ Back swap the facing turn asked for: the swing goes on on the new skeleton (no idle stand)
        if (swap) this._resumeAttack();
        // the S.E.E.S. all-out was waiting for the Front model: start it now, from the clip's beginning
        if (this._allOutPending) {
          this._allOutPending = false;
          const d = this.actor.playAllOut?.() ?? 0;
          if (d > 0) this._allOutUntil = nowMs() + Math.max(1800, d * 1000);
        }
        // a stealth-driven form (STEALTH_FORMS): the pose of the clip set in force now, even under a frozen stun
        if (STEALTH_FORMS[id]) this.actor.syncFormPose();
      }
    }, () => {
      if (req === this._spineReq) { this._spineBusy = false; this._stuckAt = 0; }
      this._releaseEntry(entry);
      if (this.destroyed || req !== this._spineReq) return;
      if (entry.fallback) { this._acquireSpine(entry.fallback, id, retry); return; }
      // keep the fallback diamond (or the model already shown: a failed Front ⇄ Back swap) and try again later. The
      // last interval repeats for good: a model that could not be loaded when the battle began (a slow link, a phone
      // waking up, the tab backgrounded) must still appear when the network recovers, without a page reload.
      if (!this.actor) {
        const wait = SPINE_RETRY_MS[Math.min(this._spineTries, SPINE_RETRY_MS.length - 1)];
        if (this._spineTries < SPINE_RETRY_MS.length) this._spineTries++;
        this._retryAt = nowMs() + wait;
      }
    });
  }

  _formSpec() {
    const form = this.form || (isManifold(this.info) ? 'Default' : null);
    const f = form ? FORMS[this.info.spine || this.info.defId]?.[form] || null : null;
    if (f?.combat && this._manifoldCombat) return { ...f, roles: { ...f.roles, attack: loop(f.combat), skill: { ...f.roles.skill, loop: f.combat } } };
    return f;
  }

  /** Existing 'copy' fx: select one official form, before its next attack (both board renderers). */
  copyFrom(rec) {
    if (!isManifold(this.info)) return;
    const form = manifoldCopyForm(rec);
    if (form) this.setForm(form);
  }

  _attackForm(kind) {
    if (!isManifold(this.info)) return;
    const form = manifoldAttackForm(kind);
    const combat = kind === 'none' && !!(this.flags & UF.BLOCKED), changed = combat !== this._manifoldCombat;
    this._manifoldCombat = combat;
    // A late join / split clone has no copy event. Do not replay a transformation over its attack.
    if (form && form !== this.form) this.setForm(form, { late: Infinity });
    else if (changed && this.actor) this.actor.setForm(this._formSpec()?.roles || null);
  }

  /**
   * The unit changed mode (the `form` of a sim fx — shared/protocol.js fxForm; `fx` = that fx's extra): the mode's clip
   * set (FORMS) after its change clip, and its closing clip (`end`, landing in the `next` form's clips) timed to end
   * `fx.dur` game s later — the unit is still in this mode while it plays (an ember can be beaten in its last second),
   * so this mode's death clip stays until the next mode's fx; null goes back to the manifest clips (through the old
   * mode's `leave` clip when it has one: a 替身's 本体 coming back); a kind this skeleton has no clip set for (an arts
   * barrier, a broken charge …) changes nothing. Kept for a model built later.
   */
  setForm(kind, fx = null) {
    const k = typeof kind === 'string' ? kind : null;
    if (k === this.form) return;
    if (k && !FORMS[this.info.spine || this.info.defId]?.[k]) return;
    const prev = this._formSpec();
    this.form = k;
    this.info.form = k;
    const f = this._formSpec();
    if (!this.actor) return;
    const dur = fx && Number(fx.dur);
    let next = f && f.next ? FORMS[this.info.spine || this.info.defId]?.[f.next]?.roles || null : null;
    if (next && typeof f.roles.die === 'string') next = { ...next, die: f.roles.die };
    // an fx handed out late (render/app.js: a stall, a hidden tab) skips a change clip that would already have ended
    const late = fx && Number(fx.late) > 0 ? Number(fx.late) : 0;
    const change = f && f.change && !(late > 0 && late >= (this.actor.dur?.(f.change) ?? Infinity)) ? f.change : null;
    if (f) this.actor.setForm(f.roles, change, f.end && dur > 0 ? { clip: f.end, in: dur, roles: next } : null);
    else if (prev) this.actor.setForm(null, prev.leave && !(late > 0 && late >= (this.actor.dur?.(prev.leave) ?? Infinity)) ? prev.leave : null);
  }

  // ---- HUD -------------------------------------------------------------------------------------------------

  _buildHud() {
    const P = this.P, h = this.hud;
    this.hpBg = bar(P, h, COLORS.hpBack, 0.85);
    this.hpGhost = bar(P, h, COLORS.hpGhost, 0.9);
    this.hpFill = bar(P, h, this.isEnemy ? (this.isBoss ? COLORS.hpBoss : COLORS.hpEnemy) : COLORS.hpAlly);
    // a negative-HP pool (斩业星熊's 我执), drawn over the drained HP bar as the red bar
    this.negFill = bar(P, h, COLORS.hpNeg);
    this.shieldBar = bar(P, h, COLORS.shield, 0.95);
    this.spBg = bar(P, h, COLORS.hpBack, 0.85);
    this.spFill = bar(P, h, COLORS.sp);
    this.spGlow = new P.Sprite(fxAtlas().tex.glow);
    this.spGlow.anchor.set(0.5);
    this.spGlow.tint = COLORS.spReady;
    this.spGlow.blendMode = P.BLEND_MODES.ADD;
    h.addChild(this.spGlow);
    // nothing shows until the first HUD update decides (a culled or prep view never draws bars)
    for (const b of [this.hpBg, this.hpGhost, this.hpFill, this.negFill, this.shieldBar, this.spBg, this.spFill, this.spGlow]) b.visible = false;
    this.chip = null;
    // operators only: summon tokens have no tier (hand and field alike)
    if (!this.isEnemy && !this.isToken && this.info.kind !== 'device') {
      this.chip = new P.Sprite(tierChip(this.tier, this.golden, this.ctx?.assets));
      this.chip.anchor.set(0.5);
      h.addChild(this.chip);
    }
    this.blockIcon = new P.Sprite(statusTexture('blocked'));
    this.blockIcon.anchor.set(0.5);
    this.blockIcon.visible = false;
    this.ctx.layers.groundFx.addChild(this.blockIcon);
    this.countText = null;
    this.ammoText = null;          // 设置「弹药数量」: the magazine's count under the ammo bar (_updateAmmoCount)
    this.itemPips = [];
    this._itemPipRows = 0;
  }

  /** Show a stack count (token stacks in the hand) — BitmapText-free: a tiny canvas-less chip via Text. */
  setCount(n) {
    const P = this.P;
    if (!(n > 1)) { if (this.countText) this.countText.visible = false; return; }
    if (!this.countText) {
      this.countText = new P.Text('', { fontFamily: 'Bender, Oxanium, sans-serif', fontSize: 22, fontWeight: '700', fill: '#ffffff', stroke: '#0b0f0e', strokeThickness: 5 });
      this.countText.anchor.set(0.5);
      this.hud.addChild(this.countText);
    }
    this.countText.text = `×${n}`;
    this.countText.visible = true;
  }

  /** Equipped item pips (prep): list of item icon URLs. */
  setItems(urls) {
    const P = this.P;
    // Display every carried item. Icons keep their size and are laid out in centred rows of at most three:
    // 4 → 2+2, 5 → 3+2, 6 → 3+3, 7 → 3+2+2; more items use more rows instead of being cut off (a carrier of the
    // official equipment pools has more than two slots). The bottom edge is fixed: extra rows grow upward.
    const list = Array.isArray(urls) ? urls : [];
    const rows = Math.ceil(list.length / 3);
    this._itemPipRows = rows;
    const shortRow = rows ? Math.floor(list.length / rows) : 0, longRows = rows ? list.length % rows : 0;
    let row = 0, col = 0;
    while (this.itemPips.length > list.length) this.itemPips.pop().destroy(); // loop-cap: the previous carried-item count
    list.forEach((u, i) => {
      let s = this.itemPips[i];
      if (!s) { s = new P.Sprite(P.Texture.EMPTY); s.anchor.set(0.5); this.hud.addChild(s); this.itemPips[i] = s; }
      const columns = shortRow + (row < longRows ? 1 : 0);
      s._itemRow = row; s._itemCol = col; s._itemColumns = columns;
      if (++col === columns) { row++; col = 0; }
      if (s._url === u) return;
      s._url = u;
      const a = this.ctx.assets;
      s.texture = itemTexture(u || 'none', null, 0x4ed8af);
      if (u && a?.image) a.image(u).then((img) => { if (!s.destroyed && s._url === u) s.texture = itemTexture(u, img, 0x4ed8af); }, () => {});
    });
  }

  // ---- state input ---------------------------------------------------------------------------------------

  _baseFromAnim() {
    if (this.anim === ANIM.STUN || (this.flags & (UF.STUNNED | UF.FROZEN | UF.SLEEP))) return 'stun';
    if (this.anim === ANIM.MOVE) return 'move';
    return 'idle';
  }

  /** Apply an interpolated sample (render/interp.js); `t` = the render clock's game time (ring countdowns). */
  sync(s, t) {
    if (!s) return;
    if (Number.isFinite(t)) this.gameT = t;
    // An operator's attack clock starts at its deployment, before the first 'atk' event: seed it so the first swing can
    // start its Attack_Begin wind-up like its later rhythm. One seeded prediction at most (an operator that never finds
    // a target must not keep swinging). Prep pieces are not in a battle: their deploy must not swing at all. A battle
    // deployment with no enemy in reach must not seed either (owner report 2026-12-01: a ghost swing on the board).
    if (!this.prep && !this._seededAtk && this.lastAtk < 0 && !this.isEnemy && this.info?.kind === 'op' && Number.isFinite(this.gameT)
      && (!this.ctx.hasTarget || this.ctx.hasTarget(this))) {
      this.lastAtk = this.gameT;
      this._seededAtk = true;
    }
    // the element gauge shown (b.snap `elem`): element, fill 0..1, cooldown end (game s) and length
    this.el = typeof s.el === 'string' ? s.el : null;
    this.elFill = this.el ? s.elFill || 0 : 0; this.elUntil = this.el ? s.elUntil || 0 : 0; this.elDur = this.el ? s.elDur || 0 : 0;
    this.followSample(s, t);
    this.flying = !!(s.flags & UF.FLYING) || this.info.motion === 'FLY';
    this.liftoff = !!(s.flags & UF.LIFTOFF);
    this.chant = !!(s.flags & UF.CHANT);
    // enemies keep to the road plane: ground enemies only ever walk low tiles (a rounding step onto a block edge must not
    // pop them up), and a flyer hovers FLY_HOVER above the road whatever tile it crosses — the official lift is one
    // constant over the route (docs/research/12), so a block under it is no step (GitHub #277: a flyer passing over one
    // high-ground / forbidden block rose and dropped like stairs). Its shadow still lies on the tile top under it.
    // While sliding, the floor is read under the view's own (mid-flight) position, not the destination's.
    const floor = this.slide ? groundZ(this.ctx, this.x, this.y) : groundZ(this.ctx, s.x, s.y);
    const gz = this.isEnemy ? 0 : floor;
    if (this.zTarget == null) this.z = gz;
    this.zTarget = gz;
    this.shadowZTarget = this.isEnemy && this.flying ? floor : null;
    if (this.shadowZTarget == null) this.shadowZ = null;
    else if (this.shadowZ == null) this.shadowZ = this.z;
    if (s.maxHp > 0) this.maxHp = s.maxHp;
    const hp = clamp(s.hp, 0, this.maxHp);
    if (hp < this.hp - 0.5 && this.isBoss) this.shake = 0.25;
    this.hp = hp;
    this.sp = s.sp; this.spMax = s.spMax;
    this.ammo = s.ammo || null; this.wolves = s.wolves || null; this.neg = s.neg > 0 ? Math.min(1, s.neg) : 0;
    this.motes = s.motes && s.motes.n > 0 ? s.motes : null;
    this.coins = s.coins || null;
    this.energy = s.energy || null;
    const prevFlags = this.flags;
    const prevAnim = this.anim;
    this.flags = s.flags | 0;
    this.anim = s.anim | 0;
    // a talent loop tied to walking (ENEMY_FLAG_FX 'move'): the snapshot's anim code is the client's own signal
    if (this.isEnemy && (prevAnim === ANIM.MOVE) !== (this.anim === ANIM.MOVE)) {
      this.ctx.onFlagFx?.(this, 'move', this.anim === ANIM.MOVE);
    }
    // a stealth-driven form (STEALTH_FORMS: 假想敌：骨刺) follows this snapshot's stealth bit at once — before a DIE in the
    // same snapshot, so it dies in the form it had
    const stealthForm = this.isEnemy && this.alive ? STEALTH_FORMS[this.info.spine || this.info.defId] : null;
    if (stealthForm) {
      const form = this.flags & UF.STEALTH ? null : stealthForm;
      if (form !== this.form) {
        this.setForm(form);
        this.actor?.syncFormPose();
        if (this.imp) this.imp.dirty = true;
      }
    }
    if (this.isEnemy && !this.slide?.keepFacing && Math.abs(s.vx) > 0.08) this.visFacing = s.vx < 0 ? -1 : 1;
    // a scripted sign (心虚设计师, b.snap face) wins while the unit stands: a block freezes vx, so velocity never turns it
    if (this.isEnemy && (s.face === -1 || s.face === 1) && !this.slide) this.visFacing = s.face;
    if ((prevFlags ^ this.flags) & UF.SKILL) this.setSkill(!!(this.flags & UF.SKILL));
    // 隐匿 has no buff status event (the sim keeps it as a buff FLAG that a block / 反隐 switches off), so the
    // snapshot's bit drives the official `common_stealth` loop through the status wiring. Enemies only: the bit also
    // means 迷彩 on an ally, whose own official effect is a different prefab.
    if (this.isEnemy && ((prevFlags ^ this.flags) & UF.STEALTH)) {
      const on = !!(this.flags & UF.STEALTH);
      this.ctx.onFlagStatus?.(this, 'stealth', on);
      this.ctx.onFlagFx?.(this, 'stealth', on);   // a talent's own 隐匿 loop beside common_stealth (ENEMY_FLAG_FX)
    }
    // 迷彩 is its own snapshot bit (snapshot.js flagsOf): the official common_buff_micai_* loop, not 隐匿's.
    if ((prevFlags ^ this.flags) & UF.CAMOU) this.ctx.onFlagStatus?.(this, 'camou', !!(this.flags & UF.CAMOU));
    // whitelisted buffs whose official effect is a client loop (shared/constants.js FX_BUFF_KEYS, snapshot `fxbuffs`:
    // ally auras — the buff itself is untouched, so the doll-switch cleanse keeps its meaning): diff and run the loops
    {
      // a facing pair (FACING_LOOPS) swaps with the model's side: when the settled facing changes, re-report the running
      // buffs so the renderer stops the old side and starts the other (the client's CheckFaceLOrR re-checks the same way)
      const face = this.settledFacing;
      if (this._fxFace !== face) {
        this._fxFace = face;
        if (this._fxBuffs?.length) {
          for (const k of this._fxBuffs) this.ctx.onBuffFx?.(this, k, false);
          for (const k of this._fxBuffs) this.ctx.onBuffFx?.(this, k, true);
        }
      }
      const now = Array.isArray(s.buffs) ? s.buffs : null;
      const before = this._fxBuffs;
      if (now || before) {
        const on = new Set(now || []);
        for (const k of now || []) if (!before || !before.includes(k)) this.ctx.onBuffFx?.(this, k, true);
        for (const k of before || []) if (!on.has(k)) this.ctx.onBuffFx?.(this, k, false);
        this._fxBuffs = now ? now.slice() : null;
      }
    }
    // a talent loop tied to a snapshot flag (守墓石像's shield loops): ENEMY_FLAG_FX, render/vfx/wiring.js flagFx
    if (this.isEnemy && ((prevFlags ^ this.flags) & UF.SHIELD)) this.ctx.onFlagFx?.(this, 'shield', !!(this.flags & UF.SHIELD));
    if (this.anim === ANIM.DIE && this.alive) this.die();
    if (this.actor && this.alive) this.actor.setBase(this._baseFromAnim());
  }

  setWorld(x, y, z = 0) { this.x = x; this.y = y; this.z = z; }

  /**
   * 予愿安洁莉娜 S2's glide: offset the drawn model by (dx, dy) world tiles over `dur` game seconds, without changing
   * the view's tile (x, y). Held while the skill runs, eased back when it ends (`update`). Only the body and its HUD
   * move; the shadow, range highlight, block point and effects stay on the tile.
   */
  glideTo(dx, dy, dur) {
    if (!Number.isFinite(dx) || !Number.isFinite(dy)) return;
    this.glideSX = this.glideX; this.glideSY = this.glideY;
    this.glideTX = dx; this.glideTY = dy;
    const rate = this.ctx.animRate?.() || 1;
    this.glideDur = Math.max(0.05, (Number(dur) > 0 ? Number(dur) : 0.7) / rate);
    this.glideT = 0;
  }

  /**
   * 予愿 S2's official takeoff transition (`Skill_2_Takeoff_Begin` → `Skill_2_Takeoff_Loop`): the `takeoff` fx now
   * fires when the 2.5 s chant ends, not at the cast. Other units keep their skill Begin clip.
   */
  takeoff() {
    const c = Number.isInteger(this.skillIndex) ? TAKEOFF_CLIPS[this.info.spine]?.[this.skillIndex] : null;
    if (c) this.actor?.setTakeoff?.(c);
  }

  /**
   * 结城理's S.E.E.S. 总攻击 (S.E.E.S.队长): the official body clip `Skill_AllOutAttack_Loop` → `_End` on the 本体. The
   * kit's `makotoAllout` fx fires once per S.E.E.S. member; the short guard makes the model animation play once per
   * cast (one 1.6 s sequence). The clips exist on the Front skeleton only, so a Back-facing unit is turned round for
   * their length and the sequence starts as soon as the Front model has loaded. The official talent prefab is still
   * drawn by its FX_BINDINGS entry.
   */
  allOutAttack() {
    if (!this.alive || !this.actor) return false;
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (now < (this._allOutUntil ?? 0) || this._allOutPending) return false;
    // keep the Front model round for the official sequence (its own length, or the documented 1.6 s fallback)
    const front = this._modelEntry(false);
    const durs = (front && front.animations) || {};
    const hold = (Number(durs['Skill_AllOutAttack_Loop']) || 0)
      + (Number(durs['Skill_AllOutAttack_End']) || 0) || 1.6;
    this._allOutHold = Math.max(this._allOutHold, hold);
    // the unit is showing its Back model: turn it round and start the sequence once the Front has loaded
    if (this.entryBack) {
      this._allOutPending = true;
      this._modelDirty = true;
      return true;
    }
    const dur = this.actor.playAllOut?.() ?? 0;
    if (!(dur > 0)) return false;
    this._allOutUntil = now + Math.max(1800, dur * 1000);
    return true;
  }

  /**
   * 予愿 S3's travel: move the view's tile position to (x, y) at the fx's game duration (2 tiles/s) while the sim's
   * snapshots still carry the old tile. The arrival snapshot (or `endTravel`) clears the travel; a sample that does
   * not reach it within the fallback window also clears it so a cancelled flight cannot strand the body.
   */
  travelTo(x, y, dur, now, kind = 'move') {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    const rate = this.ctx.animRate?.() || 1;
    const T = Math.max(0.05, (Number(dur) > 0 ? Number(dur) : 0.5) / rate);
    this.travel = { x0: this.x, y0: this.y, x1: x, y1: y, t: 0, dur: T, done: false, kind,
      endAt: (Number.isFinite(now) ? now : 0) + T + 1.5 };
    this.actor?.setTravel?.(true, kind);
    this.ctx.onTravel?.(this, true);
  }

  /** Finish a travel now (a deploy / removal): the body sits on the destination, then the next sample takes over. */
  endTravel() {
    if (!this.travel) return;
    this.x = this.travel.x1; this.y = this.travel.y1;
    this.travel = null;
    this.actor?.setTravel?.(false);
    this.ctx.onTravel?.(this, false);
  }

  /**
   * The sampled position: the view's — unless a push / pull slide owns it (slideTo), which only anchors where it eases
   * to on it, from the snapshot that carries the destination on (`at`; before that the sample is still sliding or
   * snapping there). sync() starts with it; a dying view gets nothing else (syncView: the DIE window of the snapshots),
   * so a unit killed on the step of its push still lands where the sim put the body (Grok's review of fb7-render).
   */
  followSample(s, t) {
    const tr = this.travel;
    if (tr) {
      // the flight is drawn between tiles; snapshots still name the old tile until moveRedeploy
      if ((tr.done && Math.abs(s.x - tr.x1) < 1e-3 && Math.abs(s.y - tr.y1) < 1e-3) || t > tr.endAt) {
        this.travel = null;
        this.actor?.setTravel?.(false);
        this.ctx.onTravel?.(this, false);
        this.x = s.x; this.y = s.y;
      }
      return;
    }
    const sl = this.slide;
    if (!sl) { this.x = s.x; this.y = s.y; }
    else if (!(t < sl.at)) { sl.lx = s.x; sl.ly = s.y; sl.live = true; }
  }

  /**
   * Slide to a displacement's destination (推拉, the `displace` fx at (x, y)) instead of appearing there: `opts.dur` = the
   * fx's 失衡 time in game seconds (real seconds = dur / ctx.animRate), else the DISPLACE_SLIDE·√D fallback.
   * `at` (game s): the time of the snapshot that carries the destination — render/app.js starts the slide as soon as the
   * interpolator shows the interval before it, and until the render clock reaches `at` the view holds where it stood
   * (the sample in between is a lerp or a snap towards the destination). From then on it eases from there into the
   * sampled position — the destination, and the walk the enemy resumes from it —, so it lands without a jump. Without
   * `at` the destination counts as shown. A unit that dies on the way finishes the slide: its body lies where the push
   * put it (the sim's position); a dead one is placed there, a knocked-down one is left to setDown.
   */
  slideTo(x, y, opts = {}) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    // already on the way there: app.js starts the slide ahead of the event, then the event itself asks again
    if (this.slide && this.slide.x1 === x && this.slide.y1 === y) return;
    if (this.down) { this.slide = null; return; }
    const dx = x - this.x, dy = y - this.y;
    const D = Math.hypot(dx, dy);
    if (!this.alive || !(D > 0.05)) {
      this.x = x; this.y = y; this.slide = null;
      if (this.alive) this.interruptAttack();   // a 急停 / 静态刚体 still enters 失衡: the swing is cut
      return;
    }
    const f = Number.isFinite(opts.friction) && opts.friction > 0 ? opts.friction : SLIDE_FRICTION;
    // the sim's 失衡 time (game s) at the playback rate; a slippery tile (f < 1) slides longer
    const rate = this.ctx.animRate?.() || 1;
    const T = Math.max(0.05, (opts.dur > 0 ? opts.dur / rate : clamp(DISPLACE_SLIDE * Math.sqrt(D), 0.12, 0.45)) / f);
    // v0 = 2D/T and a = v0/T run the distance in exactly T with the velocity reaching 0 there, integrated in update().
    // Push and pull fx carry keepFacing by default: the victim retains its pre-hit facing through the slide. Raw
    // displacements have no flag and still face their travel; snapshots take over when the slide ends.
    if (this.isEnemy && !opts.keepFacing) this.visFacing = dx < 0 ? -1 : 1;
    const v0 = 2 * D / T;
    const at = Number.isFinite(opts.at) ? opts.at : -Infinity;
    this.slide = {
      x1: x, y1: y, sx: this.x, sy: this.y, ux: dx / D, uy: dy / D, D, done: 0, v: v0, a: v0 / T, t: 0, dur: T,
      at, live: at === -Infinity, lx: x, ly: y, ox: 0, oy: 0, run: false, wait: 0, keepFacing: opts.keepFacing === true,
      unbalance: Number(opts.dur) > 0 ? Number(opts.dur) : 0,
    };
    // the fx shown now (no look-ahead `at`): the 失衡 starts here, so the attack clip ends here too
    if (at === -Infinity) this.interruptAttack();
  }

  /**
   * A displacement's 失衡 cuts the attack animation it stood for (PRTS 状态机: UNBALANCE and ATTACK are exclusive;
   * 失衡期间无法…发动攻击). The sim already cut the swing before its damage frame; a strike already made stays made —
   * only the clip is stopped. The look-ahead's predicted wind-up is cancelled too, and stays off while the slide runs.
   */
  interruptAttack() {
    this._pendingAttack = null;
    this._windUpAt = NaN;
    if (this.actor) this.actor.cancelAttack?.();
    if (this.imp) this.imp.dirty = true;
  }

  /**
   * The displacement's 失衡 window (the `displace` fx's `dur`, game seconds): a talent loop keyed to the state
   * (ENEMY_FLAG_FX 'unbalance') runs until it ends. A running longer window is kept, like the sim's `_unbalance`.
   */
  _startUnbalance(dur) {
    if (!this.isEnemy || !(dur > 0)) return;
    this.unbalanceUntil = Math.max(this.unbalanceUntil, this.gameT + dur);
    if (!this._unbalanceOn) {
      this._unbalanceOn = true;
      this.ctx.onFlagFx?.(this, 'unbalance', true);
    }
  }

  setFacing(f) {
    if (this.isEnemy) { this.facing = f === -1 ? -1 : 1; return; }
    // the legacy ±1 only speaks about left / right: an UP / DOWN operator keeps its direction
    if (f === -1) this.setDir('LEFT');
    else if (this.dir === 'LEFT') this.setDir('RIGHT');
  }

  /**
   * Whether the facing asks for the Back model: deployed UP, or — in battle — the last attack turn went to a target
   * above (render/facing.js FacingState.shownBack: the skeleton changes in the middle of the 0.15 s turn).
   */
  _facesUp() { return this.face ? this.face.shownBack : this.dir === 'UP'; }

  /** The unit's appearance has a Back skeleton at all (assets.js hasBack). */
  _hasBackModel() {
    const a = this.ctx.assets;
    const id = this.info.spine || this.info.defId;
    return !this.isEnemy && !!id && !!a && typeof a.hasBack === 'function' && !!a.hasBack(id, this.info.skin);
  }

  /** The model cannot start an attack (its stun clip plays in place): no turn. */
  _heldFacing() {
    return this.anim === ANIM.STUN || !!(this.flags & (UF.STUNNED | UF.FROZEN | UF.SLEEP));
  }

  /**
   * Whether the model drawn while the unit stands is the Back one (facing up): true unless the unit is down, is an
   * enemy, or has no Back skeleton — and false when the skill it casts is drawn by the Front model (_skillFacesFront).
   * A knocked-out operator lies with the model that has a fall (GitHub issue #25): the Back model's fall is used when
   * others have no Die clip, so the Front model shows the fall and the held knocked-down pose (GitHub issue #25: the
   * Back model went on with its attack loop under the redeploy ring) [ASSUMED: no source says which model the official
   * client lies down with; a Back skeleton without a Die clip cannot show a fall].
   * A skill cast is the same story with the skill clip: while the skill runs (or its clip is still on screen) and only
   * the Front model has an animation for it, the Front model shows it — see _skillFacesFront.
   */
  _wantsBack() {
    const a = this.ctx.assets;
    const id = this.info.spine || this.info.defId;
    if (this.isEnemy || !this._facesUp() || !this._hasBackModel()) return false;
    // the S.E.E.S. all-out clips exist on the Front skeleton only: keep the Front model round for the sequence
    if (this._allOutHold > 0) return false;
    // the skill's own animation only the Front model has: turn it round for the cast (as the fall does when the Back
    // model has no Die clip) — the Back model otherwise plays the attack triple as its skill (via:'attack')
    if ((this.flags & UF.SKILL || this._faceHold > 0) && this._skillFacesFront()) return false;
    return this.alive || dieClipDur(typeof a.spineEntry === 'function' ? a.spineEntry(id, this.info.skin ? { back: true, skin: this.info.skin } : { back: true }) : null) > 0;
  }

  /**
   * Whether the skill this unit casts is drawn by its Front model: the Back model's role for that skill — `anims.skill`,
   * or `anims.skills[skillIndex]` — is borrowed from the attack triple (`via: 'attack'`: the resolver had no Skill clip
   * to name, tools/assets/anim-roles.mjs) while the Front model's role is a clip of its own. Then the official client
   * cannot show it on the Back model, and turns the Front round for the cast — the maintainer's report of 2026-10-18
   * ("开技能转正面"). That is 8 of the operators in this fork's manifest (德克萨斯 S2 剑雨, 推进之王, 蛇屠箱, 初雪,
   * 艾雅法拉, 年 S1, 塞雷娅, 铃兰 S3); a Back model with a skill clip of its own keeps playing it in place (灰烬's Back
   * skeleton has Skill_Loop_Up / Skill_Idle_Up), and the rest have the attack triple on both sides (the skill IS the
   * attack). [ASSUMED] no source names the model for a cast (the data only proves the Back skeleton has nothing to show).
   */
  _skillFacesFront() {
    if (!this.alive || this.isEnemy || !this._facesUp()) return false;
    if (!this.ctx.assets || typeof this.ctx.assets.spineEntry !== 'function') return false;
    const role = (e) => {
      const a = e && e.anims;
      if (!a) return null;
      const s = (Number.isInteger(this.skillIndex) && a.skills && a.skills[this.skillIndex]) || a.skill;
      return s && typeof s === 'object' ? s : null;
    };
    const b = role(this._modelEntry(true));
    const f = role(this._modelEntry(false));
    return !!b && !!f && b.via === 'attack' && f.via !== 'attack' && typeof f.loop === 'string' && f.loop !== '';
  }

  /**
   * How long the Front model stays for a cast (game seconds): the clip an instant skill shows after the flag went off
   * (spine.js plays such a clip once for its own length), else its End clip. 0 = the skill flag alone decides.
   */
  _skillFaceDur(afterFlag) {
    const front = this._modelEntry(false);
    const a = front && front.anims;
    if (!a) return 0;
    const s = (Number.isInteger(this.skillIndex) && a.skills && a.skills[this.skillIndex]) || a.skill;
    if (!s || typeof s !== 'object' || s.via === 'attack') return 0;
    const durs = (front && front.animations) || {};
    const dur = (n) => (typeof n === 'string' && Number.isFinite(durs[n]) ? durs[n] : 0);
    if (!afterFlag) return !s.begin && !s.end && s.loop !== a.idle ? dur(s.loop) : 0;
    return dur(s.end);
  }

  /**
   * Load the model the unit wants when it is not the one shown or loading (Front ⇄ Back: its direction, or it went down /
   * stood up again). A swap replaces the model in place (_acquireSpine: no diamond in between; a fall or a deploy clip
   * goes on where it is). Nothing before the first model was asked for (no manifest entry yet).
   */
  _syncModel() {
    if (this.entry && this._wantsBack() !== !!this.entryBack) this._loadSpine();
  }

  /**
   * The facing the model is drawn with. An operator's is its official attack facing (render/facing.js FacingState: the
   * mirror, passing edge-on through a turn) — the same seam the mainline uses, so every `visFacing = …` below (an
   * enemy's walk, a slide, a knockback) keeps working: the setter stores the legacy sign the enemy path reads.
   */
  get visFacing() { return this.face ? this.face.drawSign() : this._visFacing; }
  set visFacing(v) { this._visFacing = v; }

  /** The facing an operator's running turn ends on (`visFacing` when none runs): the side its effects belong to. */
  get settledFacing() { return this.face ? this.face.endSign() : this._visFacing; }

  /** The model's horizontal draw sign: −1 when it is drawn mirrored (facing left; an enemy's own quirks applied). */
  modelFlip(settled = false) {
    const f = settled ? this.settledFacing : this.face ? this.visFacing : (this._flipShown ?? this._visFacing);
    return (this.isEnemy ? (ENEMY_MODEL_FACES_LEFT ? -f : f) : f) * (this.mirrorX ? -1 : 1);
  }

  /**
   * Where a bone of the model is drawn now (render/vfx/mounts.js: the client's BoneFollower mount points — Muzzle, the
   * Special points — move with the skeleton): the first of `names` the skeleton has, as `out.x` tiles along the
   * screen's right from the feet (the facing applied), `out.up` tiles up the model (UNIT.modelScale and the enemy factors
   * applied: the scale the model is drawn at), `out.angle` the bone's angle in the skeleton (degrees counter-clockwise
   * from its x axis, before the facing) and `out.flip` the draw sign; null when no model is drawn or none of the names
   * is a bone of it. `strike`: the bone as the attack clip playing now poses it at its strike frame (SpineActor
   * strikePose — a shot leaves the muzzle at the attack's OnAttack frame, whatever frame the model was last posed in:
   * a swung staff moves 0.3 tiles in a frame); else a clip started since the model was last posed (an attack nobody
   * wound up starts at its strike frame, a wind-up just began) is read at its own pose at its track time (bonePose:
   * not the previous clip's the cross-fade still shows).
   * @param {string|string[]} names
   * @param {{ x: number, up: number, angle: number, flip: number }} [out]
   * @param {boolean} [strike]
   */
  boneOffset(names, out = { x: 0, up: 0, angle: 0, flip: 1 }, strike = false) {
    const a = this.actor;
    const sp = a && this.spineReady && !this.destroyed ? a.spine : null;
    const sk = sp && sp.skeleton;
    if (!sk || typeof sk.findBone !== 'function') return null;
    let b = null;
    for (const n of Array.isArray(names) ? names : [names]) if (n && (b = boneOf(sk, n))) break;
    if (!b) return null;
    const hit = strike && typeof a.strikePose === 'function' ? a.strikePose() : null;
    if (hit) b = bonePose(sp, b, hit.anim, hit.time) || b;
    else if (!a._applied && !a.frozen) b = bonePose(sp, b) || b;
    // pixi-spine keeps the bone's world transform in `matrix` (skeleton space, y down; spine-ts's worldX / worldY else)
    const m = b.matrix;
    const tx = m ? m.tx : b.worldX, ty = m ? m.ty : b.worldY;
    if (!Number.isFinite(tx) || !Number.isFinite(ty)) return null;
    const flip = this.modelFlip(true);   // effects belong to the side the running turn ends on
    const k = UNIT.modelScale * this.modelK;
    out.x = tx * k * flip;
    out.up = -ty * k * this.modelKY;
    out.angle = m ? Math.atan2(-m.b, m.a) * (180 / Math.PI) : (typeof b.getWorldRotationX === 'function' ? -b.getWorldRotationX() : 0);
    out.flip = flip;
    return out;
  }

  /**
   * Re-orient an operator / summon (UP|RIGHT|DOWN|LEFT, any case; the direction wheel's live preview and the stored
   * m.private `dir`). Mirrors for LEFT, swaps to the Back model for UP (and back) when the model differs.
   */
  setDir(dir) {
    if (this.isEnemy || this.destroyed) return;
    const d = unitDir({ dir, facing: this.facing });
    if (typeof dir !== 'string' || d === this.dir) return;
    this.dir = d;
    this.info.dir = d;
    this.hasDir = true;
    this.facing = d === 'LEFT' ? -1 : 1;
    // the direction change settles the facing at once (a placement / a wheel preview is not a combat turn)
    this.face?.reset(d);
    this.visFacing = this.facing;
    this._flipShown = this.facing; // the prep wheel snaps, it is not a combat turn
    if (this.imp) this.imp.dirty = true;
    this._syncModel();
  }

  _releaseEntry(entry) {
    try { this.ctx.assets?.spine?.release(entry); } catch { /* ignore */ }
  }

  /**
   * 魔王 T1 过往尘埃 的「微尘」: b.snap `motes` → { n, wide } (sync). render/motes.js draws `n` sprites of her model's
   * own `C_Eff_Moire_B` region circling her (the official slots `C_Eff_Moire_B` / `B2` / `B3` are attached at runtime in
   * the real client, and every animation leaves them empty); the ring lives inside the spine container so it inherits
   * the model's scale, facing and alpha. Orbit: the hidden 5★'s parameters (1.15 tiles, 30°/s), S2's wider
   * `outside_radius` (2 tiles) comes as `wide`. `n` drops when a mote touches an operator (it comes back 6 s later).
   * The 4★'s ring is decoration only: her collision is a whole-circle check, so the drawn positions do not decide
   * anything. The hidden 5★'s ring is not drawn yet (its kit publishes no `motes`). No state, no model or no motes:
   * nothing is drawn (and the ring is torn down).
   */
  _syncMotes(dt) {
    const st = this.motes;
    if (!st || !(st.n > 0)) {
      if (this.moteRing) { this.moteRing.destroy(); this.moteRing = null; }
      return;
    }
    const spine = this.actor && this.spineReady ? this.actor.spine : null;
    if (!spine) return;                               // no model yet (or the fallback picture): nothing to circle
    if (!this.moteRing) {
      this.moteRing = new MoteRing({ PIXI: this.P, getTexture: () => this.actor?.effectTexture?.('C_Eff_Moire_B', 'C_Eff_Moire_B') });
      spine.addChild(this.moteRing.root);
    }
    this.moteRing.setState(st.n, st.wide);
    this.moteRing.update(dt);
  }

  /** Destroy the current Spine actor (and its impostor) and release its asset entry (model swap / destroy). */
  _dropActor() {
    if (this.imp) {
      try { if (this.imp.slot) this.ctx.impostors?.free(this.imp.slot); this.imp.sprite.destroy(); if (this.imp.rt) this.imp.rt.destroy(true); } catch { /* ignore */ }
      this.imp = null;
    }
    this._box = null;
    this._tint = undefined;   // the next model gets the current tint on its first frame (a knocked-down one its grey)
    const old = this.actor;
    this.actor = null;
    this.spineReady = false;
    // nothing is drawn between this drop and the next model: put the diamond back (the next update also guards this,
    // but a swap that completes inside the same frame must not leave a stale hidden fallback behind)
    this.fallback.visible = true;
    this.fallback.alpha = 1;
    this.swapT = 0;
    if (old) { try { old.destroy(); } catch { /* ignore */ } }
    if (this._actorEntry) this._releaseEntry(this._actorEntry);
    this._actorEntry = null;
  }

  /**
   * An attack was made (b.ev 'atk'). `target` = view or null; `wound` = a wind-up already started it (the look-ahead),
   * `area` = the batch hit more than one distinct target (no operator turn).
   */
  onAttack(target, now, kind, wound = false, area = false) {
    if (!this.alive) return;
    this._attackForm(kind);
    this._pendingDeployElapsed = null;
    // a one-off cast (PROJ[kind].once: 暴鸰's bomb drop) is no attack rhythm: its clip plays once at its own speed
    const once = !!PROJ[kind]?.once;
    if (!once) {
      if (this.lastAtk >= 0) {
        // a measured gap only matters when no sim value was ever learnt (#729): the sim owns the rhythm, so with an
        // authoritative interval a gap is just the time the unit was not attacking (a stop, a stun, a redeploy)
        const r = nextAtkInterval(this.atkInterval, now - this.lastAtk, this.atkSeen, { authoritative: this.atkKnown });
        this.atkInterval = r.interval;
        if (r.measured) this.atkSeen = true;
      }
      this.lastAtk = now;
      this._seededAtk = false;
    }
    this._faceAttack(target);
    if (target && target.alive !== false && !target.destroyed) this._lastTarget = target;
    if (target) {
      const dx = target.x - this.x, dy = target.y - this.y, len = Math.hypot(dx, dy) || 1;
      this.lungeDir.x = dx / len; this.lungeDir.y = dy / len;
    }
    this.lunge = 1;
    // non-official pose pop, opt-in (settings.spineImpactAccents; off by default for the official base)
    this.strike = this.ctx.settings?.spineImpactAccents === true ? 1 : 0;
    if (this.actor) {
      // an attack-class skill cast in this tick plays its slot's strike clip instead of the normal attack clip
      this.actor.castStrike?.(this._takeStrike(now));
      this._setAttackDown(target);   // Attack_Down for a target below (the official _downAnimKey)
      this.actor.attack(this.atkInterval, once); // game seconds: the actor's clock runs in game time
    }
    // an attack no wind-up started (a late batch, a lead too short for the clip) starts at its strike frame: that is when
    // an operator's facing is decided; one the look-ahead wound up turned with that wind-up already
    if (this.face && !wound) {
      this._holdAttack(null, once, this.atkInterval);
      this._faceTurn(target, area);
    }
    if (this.imp) this.imp.dirty = true;
  }

  /**
   * The sim says this unit's own attack interval changed (`b.ev` ['rate', id, seconds], #729): pace the clip over it from
   * the next swing. The sim's value is authoritative from here on, so measured gaps are no longer taken.
   * @param {number} seconds the sim's interval, in game seconds
   */
  setAtkInterval(seconds) {
    const v = Number(seconds);
    if (!Number.isFinite(v) || v <= 0) return;
    this.atkInterval = clampAtkInterval(v);
    this.atkKnown = true;
    if (this.actor) this.actor.interval = this.atkInterval;
    if (this.imp) this.imp.dirty = true;
  }

  /**
   * A spawn for a unit whose view already exists (#729): a 重生 / a second life reuses the object (render/app.js keeps
   * views by id), so the pacing state starts over from this spawn's info. Without it a previous life's ['rate', …] event
   * would hide the fresh spawn value — the one case where "an event outranks the spawn info" does not hold.
   * @param {{ atkInterval?: number } | null | undefined} info the spawn's UnitInfo
   */
  respawn(info) {
    if (info) this.info = info;
    this.atkSeen = false;
    this.atkKnown = Number.isFinite(Number(this.info && this.info.atkInterval)) && Number(this.info.atkInterval) > 0;
    this.atkInterval = startAtkInterval(this.info && this.info.atkInterval, this.atkInterval);
    this.lastAtk = -1;
    this._seededAtk = false;
    this._windUpAt = NaN;
    this._pendingAttack = null;
    this._lastTarget = null;
    this.face?.reset(this.dir);   // a new life faces its deploy direction again
    if (this.actor) this.actor.interval = this.atkInterval;
  }

  /**
   * Take over a prep piece as the battle unit it becomes (render/app.js enterBattle, takeOverPrepViews): the model and
   * its SpineActor stay, so the prep → battle switch costs no rebuild. The caller has matched the piece (same body,
   * plate and outfit) and already moved the view to the battle id; this applies the state the constructor derived from
   * the piece info. The view was standing, so it keeps full alpha (`fadeIn = 1`) and is marked seen: the first battle
   * snapshot neither fades it in nor treats it as a placeholder. `land()` no longer applies (this.prep is false).
   * @param {object} info the battle UnitInfo (render/app/info.js renderInfo)
   * @returns {boolean} whether the view was taken over
   */
  adoptBattle(info) {
    if (this.destroyed || !info || this.prep !== true || this.isEnemy) return false;
    this.prep = false;
    this.id = info.id;
    this.uid = info.uid ?? this.uid;
    this.info = { ...info };
    this.tier = clamp(Number(info.tier) || this.tier, 1, 6);
    this.golden = !!info.golden;
    this.isToken = info.kind === 'token';
    this.isBoss = false;
    this.flying = info.motion === 'FLY';
    if (typeof info.dir === 'string') this.setDir(info.dir);
    this.skillIndex = Number.isInteger(info.skillIndex) ? info.skillIndex : null;
    if (this.actor) this.actor.setSkillIndex(this.skillIndex ?? undefined);
    this.maxHp = Number(info.maxHp) || 1;
    this.hp = this.maxHp;
    this.ghostHp = this.hp;
    this.alive = true; this.dying = 0; this.dieT = 0; this.remove = false; this.down = null; this.consumedDur = 0;
    this.statuses.clear();
    this.flags = 0; this.anim = ANIM.IDLE;
    this.alpha = 1; this.fadeIn = 1;
    this.slide = null; this.zTarget = null; this.shadowZ = null; this.shadowZTarget = null;
    this.hover = 0; this.lift = 0; this.dimmed = false;
    this.lunge = 0; this.recoil = 0; this.strike = 0; this.flash = 0; this.shake = 0;
    this._tween = null; this._home = null; this._sig = null;
    this._showFacing = undefined;
    this._landUntil = 0;
    this._pendingDeployElapsed = null;
    this.sp = 0; this.spMax = 0; this.ammo = null; this.wolves = null; this.coins = null; this.energy = null;
    this.neg = 0; this.el = null; this.elFill = 0; this.elUntil = 0; this.elDur = 0;
    this._castSeen = false; this._castTarget = null; this._channelKey = null; this._channeling = false;
    this.unbalanceUntil = 0; this._unbalanceOn = false;
    this._seen = true;
    this._born = nowMs();
    this._unknown = false;
    this.setWorld(info.x, info.y, this.z);
    this.respawn(this.info);
    return true;
  }

  /**
   * Face this attack's target. An enemy turns when the target is not straight ahead (|dx| > 0.1); an operator keeps
   * its deploy direction (research 09 §1.2). The wind-up uses the same rule the moment its clip starts (上游 #869):
   * the strike used to be the first time the model turned, so a blocker redeployed behind a walking enemy was swung
   * at while the model still faced the old walk.
   */
  _faceAttack(target) {
    if (!target || !this.isEnemy) return;
    const dx = target.x - this.x;
    if (Math.abs(dx) > 0.1) this.visFacing = dx < 0 ? -1 : 1;
  }

  /**
   * Whether this attack plays the model's downward role (`Attack_Down`, the official `_downAnimKey`): the four-direction
   * rule of the facing turn says DOWN (a target straight below — sideways targets mirror instead). Solved before the
   * clip is chosen (SpineActor._attackClip), so no target (a cast, an enemy) clears it.
   * @param {{x:number,y:number}|null|undefined} target
   */
  _setAttackDown(target) {
    const a = this.actor;
    if (!a) return;
    let down = false;
    if (this.face && target && Number.isFinite(target.x) && Number.isFinite(target.y)) {
      down = facingDir(Number(target.x) - this.x, Number(target.y) - this.y, this.face.sign).dir === 'DOWN';
    }
    a.attackDown = down;
  }

  /**
   * The enemy this unit was just attacking, while it is still alive and close (the predicted wind-up keeps facing it —
   * for a blocker that is the enemy it blocks, which the sim also prefers). Null when there was none or it is gone.
   */
  _liveTarget() {
    const t = this._lastTarget;
    if (!t || t.destroyed || !t.alive || t.dying) return null;
    // in the unit's actual reach now: an enemy that merely walked near (the old 4-tile test) but left the range grid
    // kept the predicted wind-up going, so the attack clip looped after the enemy was gone (owner report, 2026-12-10)
    if (this.ctx.targetInReach) return this.ctx.targetInReach(this, t) ? t : null;
    return Math.abs(t.x - this.x) + Math.abs(t.y - this.y) <= 4 ? t : null;
  }

  /**
   * An operator's model turns toward the attack's target at the attack's start (render/facing.js; the official client's
   * FaceSwitcher): mirror left / right and, for a target above or below, Front ⇄ Back, over `FACING_TURN_S`. Held until
   * the next attack starts — nothing turns it back when the target dies or leaves. No turn for an area attack (the batch
   * hit more than one distinct target: `markAreaAttacks`), and none while stunned / frozen / asleep (the model cannot
   * start an attack then). An operator without a Back skeleton turns by its mirror alone (`canBack: false`).
   * @param {{x:number,y:number}|null|undefined} target the attack's target view
   * @param {boolean} area the attack hit more than one distinct target
   * @returns {boolean} whether the drawn model changed (a turn started)
   */
  _faceTurn(target, area) {
    const f = this.face;
    if (!f || this.destroyed || !this.alive) return false;
    const skillOn = this.statuses.has('skill');
    const firstCast = skillOn && !this._castSeen;
    // every attack start counts as a cast of the running skill, whether the model turns or not
    if (skillOn) this._castSeen = true;
    if (area || !target || this._heldFacing()) return false;
    const flags = this._faceMode(firstCast);
    const act = faceAction(flags);
    if (act === 'none') return false;
    if (act === 'deploy') return f.toDeploy();
    let aim = target;
    if (flags.firstCast && skillOn) {
      if (firstCast || !this._castTarget) this._castTarget = target;
      aim = this._castTarget;
    }
    return f.turn(Number(aim.x) - this.x, Number(aim.y) - this.y, { front: flags.front, canBack: this._hasBackModel() });
  }

  /**
   * The face-mode flags of the clip this attack plays (render/facing.js faceModeFor over render/faceModes.js): while a
   * skill runs, the skill's rows — the clip playing when it is that skill's, the skill role's clip names, then the
   * `Skill_<n>` names of the equipped slot —, then the attack clip's; otherwise the attack clip's. No row: Target.
   * @param {boolean} firstCast this is the running skill's first attack
   */
  _faceMode(firstCast) {
    const rows = this.faceRows;
    if (!rows) return faceModeFlags('Target');
    const a = this.actor;
    const clip = String((a && a.current) || '');
    const atk = a && typeof a._attackClip === 'function' ? a._attackClip() : null;
    const attack = atk && typeof atk.loop === 'string' ? atk.loop : 'Attack';
    const skillOn = this.statuses.has('skill');
    /** @type {string[]} */
    let candidates;
    if (skillOn) {
      // skillIndex is 0-based (S1 = 0); the clips count from 1 (Skill_1)
      const n = Number.isInteger(this.skillIndex) ? this.skillIndex + 1 : 0;
      const slot = (clip.match(/^skill_?(\d)/i) || [])[1];
      candidates = [];
      if (/^skill/i.test(clip) && (!n || !slot || Number(slot) === n)) candidates.push(clip);
      const sk = a && a.roles && a.roles.skill;
      if (sk && typeof sk === 'object') for (const k of ['loop', 'begin', 'end', 'idle']) if (typeof sk[k] === 'string' && sk[k]) candidates.push(sk[k]);
      if (n) candidates.push(`Skill_${n}_Loop`, `Skill_${n}`);
      candidates.push('Skill_Loop', 'Skill', attack, 'Attack');
    } else {
      candidates = [clip, attack, 'Attack'];
    }
    return faceModeFlags(faceModeFor(rows, candidates, skillOn ? 'skill' : 'attack', { firstCast })?.[1]);
  }

  /**
   * Remember the attack the model is playing (a Front ⇄ Back swap mid-swing continues it, `_resumeAttack`): `lead` = game
   * seconds to its strike frame (null = it started at the strike frame).
   */
  _holdAttack(lead, once, interval) {
    const a = this.actor;
    if (!a || a.mode !== 'attack') { this._pendingAttack = null; return; }
    const left = Number.isFinite(a.attackUntil) ? Math.max(0, a.attackUntil - a.clock) : 0;
    this._pendingAttack = { lead: lead == null ? 0 : Math.max(0, lead), strike: lead == null, once, interval, gone: 0, left, down: !!a.attackDown };
  }

  /**
   * A new model took over (a Front ⇄ Back swap) while an attack was playing: the swing goes on on it instead of the new
   * model standing idle. The swap is asynchronous (the model loads), so the turn's elapsed time decides where to resume.
   */
  _resumeAttack() {
    const pa = this._pendingAttack;
    const a = this.actor;
    if (!pa || !a || !this.alive || pa.gone >= pa.left) return;
    a.attackDown = !!pa.down;   // the swapped model continues the same downward swing
    if (pa.strike || pa.gone >= pa.lead) {
      a.attack(pa.interval, pa.once);
      const since = pa.strike ? pa.gone : pa.gone - pa.lead;
      if (since > 0) a.update(since);
    } else {
      // refused (the new skeleton's strike frame comes earlier than the lead left): the strike starts it (onAttack)
      a.windUp(pa.interval, pa.lead - pa.gone, pa.once);
    }
    if (this.imp) this.imp.dirty = true;
  }

  /**
   * An attack by this unit is `lead` game seconds ahead in the snapshot buffer: start the Spine attack wind-up now
   * so the strike frame lines up with the attack. True once started (then stop calling for that attack). `kind` = the
   * 'atk' projKind (a one-off cast winds up at the clip's own speed). `target` = that attack's view: the model faces
   * it as the clip starts, by the same rule as onAttack.
   */
  windUp(lead, kind, target = null, castSlot = null, interval = this.atkInterval, area = false) {
    if (!this.alive || !this.actor || !this.spineReady) return false;
    if (this.slide && (this.slide.live || this.slide.run)) return false;   // a displacement's 失衡 holds the attack
    this._attackForm(kind);
    // an attack-class skill cast in this attack's tick: wind its strike clip up instead of the normal attack clip
    this.actor.castStrike?.(this._strikeClip(castSlot));
    const once = !!PROJ[kind]?.once;
    const iv = clampAtkInterval(interval);
    this._setAttackDown(target);   // the clip this attack plays depends on the target's direction (Attack_Down)
    const ok = this.actor.windUp(iv, lead, once);
    if (!ok) this.actor.castStrike?.(null);
    else {
      this._faceAttack(target);
      // an operator's official facing is decided when the attack starts (an enemy's by _faceAttack above)
      if (this.face) {
        this._holdAttack(lead, once, iv);
        this._faceTurn(target, area);
      }
    }
    if (ok && this.imp) this.imp.dirty = true;
    return ok;
  }

  /**
   * The sim's `cast` event at render time `now` (render/app.js after setSkillSlot): a slot whose clip is `strike`
   * (an attack-class skill the sim casts in its attack's before hook) makes the next attack within STRIKE_WINDOW play
   * that clip in place of the attack clip. A cast in the attack's turn (`turnClip` > 0, no 'atk') plays its slot clip
   * once instead of an attack.
   */
  onCast(index, now, turnClip = null) {
    this._cast = this._strikeClip(index) ? { index, t: now } : null;
    if (turnClip != null) this._turnCast(index, turnClip);
  }

  /**
   * An attack-turn cast is `lead` game s ahead in the snapshot buffer (render/app/windup.js): wind its clip up so the
   * strike frame lands with the cast. True once started.
   */
  windUpCast(lead, index, clip) {
    if (!this.alive || !this.actor || !this.spineReady) return false;
    this._setAttackDown(null);
    const c = this._turnClip(index, clip);
    this.actor.castStrike?.(c);
    const ok = this.actor.windUp(this.atkInterval, lead, !!c);
    if (!ok) this.actor.castStrike?.(null);
    if (ok && this.imp) this.imp.dirty = true;
    return ok;
  }

  /** The `strike` clip of skill slot `index` in this unit's model (`anims.skills`), else null. */
  _strikeClip(index) {
    if (!Number.isInteger(index) || index < 0) return null;
    const c = this.actor?.entry?.anims?.skills?.[String(index)];
    if (c && c.strike) return c;
    const es = this.actor?.entry?.enemySkills?.skills?.[String(index)];
    if (es && es.strike && this.actor?.has?.(es.loop)) return es;
    const clip = this.actor?.entry?.strikeSlots?.[index];
    return clip ? { begin: null, loop: clip, end: null, strike: true, index } : null;
  }

  /** The strike clip of the cast this attack (at `now`) makes (every target's 'atk' of that tick); null otherwise. */
  _takeStrike(now) {
    const c = this._cast;
    if (c && now - c.t > STRIKE_WINDOW) this._cast = null;
    return c && now - c.t >= 0 && now - c.t <= STRIKE_WINDOW ? this._strikeClip(c.index) : null;
  }

  /** The clip of an attack-turn cast: `anims.skills[slot]`, else the primary skill; null when the ability names none. */
  _turnClip(index, clip) {
    if (!(clip > 0) || !this.actor) return null;
    const strike = this._strikeClip(index);
    if (strike) return strike;
    const an = this.actor.entry?.anims || {};
    const c = an.skills?.[String(index)] || an.skill;
    return c && this.actor.has?.(c.loop) ? c : null;
  }

  /** An attack-turn cast plays now: its clip once in place of the attack, or the normal attack when none is named. */
  _turnCast(index, clip) {
    if (!this.alive || !this.actor) return;
    this._pendingDeployElapsed = null;
    this._setAttackDown(null);
    const c = this._turnClip(index, clip);
    this.actor.castStrike?.(c);
    this.actor.attack(this.atkInterval, !!c);
    if (this.imp) this.imp.dirty = true;
  }

  /**
   * Start the next attack's wind-up from the attack's own RHYTHM (owner, 2026-10-16). The 'atk' event reaches the
   * renderer only ~0.1–0.2 game s ahead (`render/interp.js` delay), shorter than an operator's wind-up clip (澄闪's
   * `Attack_Start` is 0.33 game s), so the wind-up could never play; a unit attacking on its rhythm starts its attack
   * sequence `strikeSeq / ts` before the strike it predicts from `lastAtk + atkInterval`. The real 'atk' re-phases the
   * same sequence (SpineActor.attack), so the drawn strike still lands with the damage; a prediction nothing follows
   * (the unit stopped attacking) costs one swing — the trade the owner accepted.
   */
  _predictWindUp() {
    const a = this.actor;
    if (!a || !this.alive || this.destroyed || !this.spineReady) return;
    if (this.slide && (this.slide.live || this.slide.run)) return;    // a displacement's 失衡: no attack while it slides
    if (this.prep) return;                                           // a prep piece has no battle rhythm to predict
    if (!Number.isFinite(this.gameT) || !(this.atkInterval > 0) || !(this.lastAtk >= 0)) return;
    if (a.mode !== 'base') return;                                   // an attack / stun / die / form change runs on its own
    if (this.gameT - this.lastAtk > this.atkInterval * 1.6) return;  // the rhythm has gone stale (it stopped attacking)
    // the clip this attack will play depends on the target's direction (Attack_Down): the cached last target is free,
    // the full pick below can still change it and then waits one frame for the other clip's window
    this._setAttackDown(this._liveTarget());
    const seq = a.attackAhead ? a.attackAhead(this.atkInterval) : null;
    if (!seq) return;
    const next = this.lastAtk + this.atkInterval;                    // the strike it predicts
    if (this._windUpAt === next) return;                             // already started for this one
    if (!(this.gameT >= next - seq.strikeSeq / seq.ts)) return;      // not yet: the wind-up would be too early
    // nobody in reach: no ghost swing. On an operator the same target drives the turn: the enemy it was just hitting
    // while that one is still there (a blocker keeps its blocked enemy), else the nearest enemy of its rotated range.
    let target = null;
    if (!this.isEnemy) {
      target = this._liveTarget() || (this.ctx.nearestTarget ? this.ctx.nearestTarget(this) : null);
      if (this.ctx.nearestTarget ? !target : this.ctx.hasTarget && !this.ctx.hasTarget(this)) return;
      const down = a.attackDown;
      this._setAttackDown(target);
      if (a.attackDown !== down) return;   // another clip: its strike window differs — re-evaluate next frame
    }
    if (a.windUp(this.atkInterval, next - this.gameT)) {
      this._windUpAt = next;
      if (this.face) {
        this._holdAttack(next - this.gameT, false, this.atkInterval);
        this._faceTurn(target, false);
      }
      if (this._seededAtk) this._seededAtk = false;
      if (this.imp) this.imp.dirty = true;
    }
  }

  /**
   * A hit landed on this unit (fx numbers `damage`): flash, and a short pushback away from the attacker. The recoil is
   * presentation only — it never moves the tile the unit stands on, the HP bar or the sim's position — so it reads as
   * the blow's force without touching gameplay. A DoT / aura hit has no source and only flashes.
   * @param {UnitView|null} src the attacker's view
   * @param {number} amount the damage dealt (scales the push on a big hit)
   */
  onHit(src, amount) {
    this.flash = 1;
    // the pushback is a presentation accent, not official data; keep it off unless explicitly enabled
    if (this.ctx.settings?.spineImpactAccents !== true) return;
    if (!src || !Number.isFinite(src.x) || !Number.isFinite(src.y)) return;
    const dx = this.x - src.x, dy = this.y - src.y;
    const len = Math.hypot(dx, dy);
    if (len > 1e-6) { this.recoilDir.x = dx / len; this.recoilDir.y = dy / len; }
    else { this.recoilDir.x = this.visFacing; this.recoilDir.y = 0; }
    const share = this.maxHp > 0 ? Math.min(0.5, Math.max(0, Number(amount) || 0) / this.maxHp) : 0;
    this.recoil = 1;
    this.recoilK = (this.isEnemy ? 0.07 : 0.03) + (this.isEnemy ? 0.16 : 0.07) * share;
  }

  /**
   * A channeling skill (index root ability `Channeling*`: 伊芙利特 S3, 黄 S3, 泥岩 S3, 阿 S2, 大多数 channeling 持续技能)
   * keeps its loop at the clip's own speed: the official client does not stretch/compress it to the attack interval.
   * The actor then plays each attack clip once (`clipPerAttack`) instead of looping it at `seqDur / interval`.
   */
  _isChanneling() {
    if (this.info?.kind !== 'op' || this.isEnemy) return false;
    const idx = this.ctx.skillAttackIndex?.();
    const rec = this.ctx.lookupDef?.(this.info);
    if (!idx || !rec) return false;
    const slot = Number.isInteger(this.skillIndex) ? this.skillIndex
      : Number.isInteger(this.info?.skillIndex) ? this.info.skillIndex : 0;
    const key = `${this.info.spine || this.info.defId}|${slot}`;
    if (this._channelKey === key) return this._channeling;
    try {
      const p = planFor(idx, { info: this.info, rec });
      this._channeling = /^Channeling/i.test(String(p?.plan?.rootAbility || p?.plan?.rootClass || ''));
    } catch { this._channeling = false; }
    this._channelKey = key;
    return this._channeling;
  }

  setSkill(on) {
    // a new cast (or its end): its first attack is still to come (FirstCastTarget rows, _faceTurn)
    if (on !== this.statuses.has('skill')) { this._castSeen = false; this._castTarget = null; }
    if (on) this.statuses.add('skill'); else this.statuses.delete('skill');
    if (this.actor) {
      this.actor.setSkill(on);
      // channeling: keep the clip's own speed (no attack-interval compression)
      if (this.info?.kind === 'op' && !this.isEnemy) this.actor.clipPerAttack = !!on && this._isChanneling();
    }
    // a cast whose animation only the Front model has: turn that model round now, the Back one after the clip (or its
    // End) played out — _skillFacesFront / _faceHold
    if (this._skillFacesFront()) {
      const d = this._skillFaceDur(!on);
      if (d > 0) this._faceHold = Math.max(this._faceHold, d);
      this._modelDirty = true;
    }
  }

  /**
   * The skill slot an enemy casts (the sim's `cast` event; PR #275 by @xcdoge): its clip set swaps to that slot's skill
   * clip (`anims.skills`, a multi-skill boss's Skill_01..04), which the SKILL flag right after plays. The same slot again
   * or a non-slot changes nothing.
   */
  setSkillSlot(index) {
    if (!Number.isInteger(index) || index < 0 || index === this.skillIndex) return;
    this.skillIndex = index;
    if (this.actor) this.actor.setSkillIndex(index);
  }

  onDeploy() {
    this.fadeIn = 0;
    if (!this.alive) this.revive();
    this._pendingDeployElapsed = this.actor ? null : 0;
    if (this.actor) this.actor.deploy(this._deployScale());
  }

  /**
   * A prep piece lands (PR #416 by @Cromemadnd; see the header): its Start clip again — a model still loading continues it
   * by the time gone (onDeploy, 0.2.3) — and its landing sound, once. Refused (false) for anything but an idle prep piece
   * (a battle unit, one dying, lifted by a drag, or in another clip) and for a piece whose Start already plays: a second
   * trigger of the same landing — a purchase then a move, the round start's replay over a piece just put down — changes
   * nothing and sounds nothing. Refused in a hidden tab too: no frame shows it there, and the clip and the suspended audio
   * would only play it, stale, once the tab is back.
   * @returns {boolean} whether the Start clip started and the landing sound was asked for
   */
  land() {
    if (this.destroyed || !this.prep || this.isEnemy || !this.alive || this.dying > 0 || this.lift > 0) return false;
    if (globalThis.document?.hidden) return false;
    if (this.deploying()) return false;
    if (this.actor && this.actor.mode !== 'base') return false;
    this.onDeploy();
    this._landUntil = nowMs() + this._startDur() * 1000;
    try { this.ctx.audio?.deployCue?.({ def: this.info.spine || this.info.defId, defId: this.info.defId, kind: this.info.kind }, this.id); } catch { /* the sound never stops the landing */ }
    return true;
  }

  /**
   * Whether the Start clip plays now: on the model, owed to a model still loading (onDeploy), or a landing (land) cued less
   * than a clip ago — the last covers a model without a Start clip and a view without a model.
   */
  deploying() {
    if (this.actor && this.actor.deployElapsed() != null) return true;
    if (!this.actor && this._pendingDeployElapsed != null && this._pendingDeployElapsed < this._startDur()) return true;
    return nowMs() < this._landUntil;
  }

  /** Seconds of the Start clip of the model asked for (its manifest entry), START_CLIP_FALLBACK without one. */
  _startDur() {
    const e = this.entry;
    const name = e && e.anims && typeof e.anims.deploy === 'string' ? e.anims.deploy : null;
    const d = name && e.animations && Object.hasOwn(e.animations, name) ? Number(e.animations[name]) : NaN;
    return (Number.isFinite(d) && d > 0 ? d : START_CLIP_FALLBACK) / this._deployScale();
  }

  /**
   * Playback speed of the deploy (Start) clip. A content token may name `deployTimeScale` on its raw record
   * (M3's Start clip is 1.667 s); the clip, its mode window and the landing sound all use the same speed.
   */
  _deployScale() {
    const v = Number(this.ctx.lookupDef?.(this.info)?.raw?.deployTimeScale);
    return Number.isFinite(v) && v > 0 ? Math.min(3, v) : 1;
  }

  onStatus(key, on) {
    if (typeof key !== 'string') return;
    if (on) this.statuses.add(key); else this.statuses.delete(key);
  }

  /**
   * The unit was used up by its own effect (a sim fx `{ consumed: true, id }` — 香槟炸弹's blast, 多萝西's 共振装置, 望's
   * 棋子): its trigger IS its attack clip, so play that clip once as its end (SpineActor.trigger, render/spine.js). The
   * 'die' event of the same frame follows: die() lets the clip play out (consumedDur) instead of holding the idle a
   * Die-less skeleton would. False without an attack clip (nothing to play — the plain fade).
   */
  consume() {
    if (!this.alive || !this.actor || !this.spineReady) return false;
    const d = this.actor.trigger?.() || 0;
    if (!(d > 0)) return false;
    this.consumedDur = d;
    if (this.imp) this.imp.dirty = true;
    return true;
  }

  /**
   * The unit died: its Die clip plays, then it fades (unless it stays down, setDown). `instant`: it starts on the held
   * end of the clip — a unit that is already down (a field joined mid-battle, an operator entering 联防 knocked out).
   * An operator facing UP whose Back model has no Die clip (GitHub issue #25) falls with its Front model: the swap is
   * made by this frame's update (`_modelDirty` → _syncModel, after every event and snapshot of the frame, so a death
   * and a redeploy in one frame — a 突袭 jump, a 不屈 revive, a backlog after a hidden tab — load nothing); meanwhile the
   * Back model holds still (SpineActor.die), and the Front model's Die clip times the fade. The form it dies in
   * (`_dieForm`: a 傀儡师's 替身, which the sim resets right after the 'die' event) gives that model — and any built while
   * it lies down — its death clip, until it stands up again.
   */
  die(instant = false) {
    if (!this.alive) return;
    this._pendingDeployElapsed = null;
    this._pendingAttack = null;   // a swing does not continue into the fall / the redeploy
    this.alive = false;
    this._modelDirty = true;
    this._dieForm = this._formSpec();
    // a trap used up by its own effect (consume, the fx of the same frame): its attack clip is its end — a Die-less
    // skeleton would hold its idle at once otherwise, cutting the trigger animation off
    if (this.consumedDur > 0 && !instant) {
      const d = this.consumedDur;
      this.consumedDur = 0;
      const rate = this.ctx.animRate?.() || 1;
      this.dieT = 0;
      this.dying = clamp(d / rate, 0.35, 1.6) + 0.55;
      this.dieDur = this.dying;
      if (this.imp) this.imp.dirty = true;
      return;
    }
    let d = this.actor ? this.actor.die() : 0;
    if (this.actor && !d) d = this._fallDur();
    const rate = this.ctx.animRate?.() || 1;
    this.dieT = 0;
    this.dying = clamp(d / rate, 0.35, DIE_CLIP_MAX) + DIE_FADE_TAIL;
    this.dieDur = this.dying;
    if (instant) { this.dieT = 30; if (this.actor) this.actor.update(30); }
  }

  /** Seconds of the fall of the model the unit wants now (its manifest entry's Die clip), 0 without one. */
  _fallDur() {
    const a = this.ctx.assets;
    const id = this.info.spine || this.info.defId;
    return a && typeof a.spineEntry === 'function' && id ? dieClipDur(a.spineEntry(id, { back: this._wantsBack() })) : 0;
  }

  /** Standing again (a redeploy, a revive): an operator facing UP gets its Back model back (this frame's update). */
  revive() {
    this.alive = true;
    this._modelDirty = true;
    this.face?.reset(this.dir);   // stands up facing its deploy direction (a turn frozen by the fall is over)
    // a model built while it lay in a form's death pose (_dieForm) stands up on the unit's own clips
    if (this._dieForm && this.actor && !this._formSpec()) this.actor.setForm(null);
    this._dieForm = null;
    this.dying = 0; this.remove = false; this.alpha = 1;
    this.down = null;
    this.consumedDur = 0;
    this.hp = this.maxHp; this.ghostHp = this.hp;
    if (this.actor) this.actor.revive();
  }

  /**
   * Knocked-out state (b.snap `down` entry `[id, respawnAt, respawnTime, state, row?, col?]`, render/interp.js downAt)
   * or null; `t` = the render clock's game time. A living view is knocked down first (its Die clip plays; `instant`: a
   * view made for a unit that is already down — a field joined mid-battle — starts on the held end of the clip). While
   * down the view never fades: the Die clip's last frame stays on the tile the entry names (the view moves there when
   * it stands elsewhere: a body that went back to its home, a view built from the unit's deploy info) under the
   * redeploy ring. null on a view still down (it left for good) starts the fade; the redeploy itself comes through
   * onDeploy / revive.
   */
  setDown(d, t, instant = false) {
    if (Number.isFinite(t)) this.gameT = t;
    if (!d) {
      if (!this.down) return;
      this.down = null;
      if (!this.alive) { this.dying = DIE_FADE_TAIL; this.dieDur = DIE_FADE_TAIL; }
      return;
    }
    if (this.alive) this.die(instant);
    if (Number.isInteger(d[4]) && Number.isInteger(d[5]) && (this.x !== d[5] || this.y !== d[4])) {
      this.x = d[5]; this.y = d[4];
      this.z = this.zTarget = groundZ(this.ctx, this.x, this.y);
    }
    if (this.zTarget == null) this.z = this.zTarget = groundZ(this.ctx, this.x, this.y); // never synced: its tile top
    this.dying = 0; // no death fade while down
    const dn = this.down || (this.down = { until: 0, total: 0, state: DOWN_STATE.COUNTING });
    dn.until = Number(d[1]) || 0;
    dn.total = Math.max(0, Number(d[2]) || 0);
    dn.state = d[3] | 0;
  }

  // ---- per frame -------------------------------------------------------------------------------------------

  /** @param {number} dt real seconds @param {any} cam camera @param {number} t real clock */
  update(dt, cam, t) {
    if (this.destroyed) return;
    if (!this.alive && this.travel) { this.travel = null; this.actor?.setTravel?.(false); this.ctx.onTravel?.(this, false); }   // a knocked-out traveler falls where it is
    this._syncMotes(dt);
    if (this._pendingDeployElapsed != null) this._pendingDeployElapsed += dt * (this.ctx.animRate?.() || 1);
    // a displacement's slide (slideTo): held where it stood until the snapshot with the destination is shown, then
    // eased into the sampled position (sync keeps `lx, ly` current) under a constant deceleration
    if (this.slide) {
      const sl = this.slide;
      if (this.down) this.slide = null;   // a knocked-down view lies on its tile (setDown)
      else if (!sl.live) {
        this.x = sl.sx; this.y = sl.sy;
        // the destination's snapshot never shown (the unit left the snapshots, a stalled stream): it slides to the
        // destination the fx named
        if ((sl.wait += dt) > 0.5) sl.live = true;
      } else {
        if (!sl.run) {
          sl.run = true; sl.ox = sl.sx - sl.lx; sl.oy = sl.sy - sl.ly;
          this.interruptAttack();                      // the 失衡 begins now: the attack clip it stood for ends here
          this._startUnbalance(sl.unbalance);
        }
        const step = Math.min(dt, 0.1);                // a hidden tab's catch-up frame must not overshoot
        const v0 = sl.v;
        sl.v = Math.max(0, sl.v - sl.a * step);        // friction: the velocity decays every frame
        // the step's mean velocity — exact under a constant deceleration (the end-of-step speed fell ~D·dt/T short:
        // 9 % of a 0.18 s slide at 60 fps, then a jump onto the end)
        sl.done = Math.min(sl.D, sl.done + (v0 + sl.v) / 2 * step);
        sl.t += step;
        if (this.isEnemy && !sl.keepFacing) this.visFacing = sl.ux < 0 ? -1 : 1;
        const k = 1 - sl.done / sl.D;                  // the share of the way still to go
        this.x = sl.lx + sl.ox * k; this.y = sl.ly + sl.oy * k;
        // the clock or the spent velocity lands it on the sampled position
        if (sl.t >= sl.dur - 1e-9 || sl.done >= sl.D - 1e-9 || sl.v <= 1e-9) { this.x = sl.lx; this.y = sl.ly; this.slide = null; }
      }
    }
    if (this._unbalanceOn && this.gameT >= this.unbalanceUntil - 1e-9) {
      this._unbalanceOn = false;
      this.ctx.onFlagFx?.(this, 'unbalance', false);
    }
    const P = this.P;
    // the cast's clip still on screen: once it played out and the skill is off, the Back model comes back (_skillFacesFront)
    if (this._faceHold > 0) {
      // `?? 1`, never `|| 1`: animRate() === 0 means animations are paused, and the window must not tick then
      this._faceHold = Math.max(0, this._faceHold - dt * (this.ctx.animRate?.() ?? 1));
      if (!this._faceHold && !(this.flags & UF.SKILL)) this._modelDirty = true;
    }
    // the all-out's Front model window: once the sequence is over, the Back model returns on the next frame
    if (this._allOutHold > 0) {
      this._allOutHold = Math.max(0, this._allOutHold - dt * (this.ctx.animRate?.() ?? 1));
      if (!this._allOutHold) this._modelDirty = true;
    }
    // the model for the state the frame's events and snapshot left (Front ⇄ Back when it went down / stood up: die, revive)
    if (this._modelDirty) { this._modelDirty = false; this._syncModel(); }
    // a failed / timed-out model load is tried again once its wait is over (SPINE_RETRY_MS; frames only: never hidden)
    if (this._retryAt && nowMs() >= this._retryAt) { this._retryAt = 0; if (!this.actor && !this._spineBusy) this._loadSpine(true); }
    // a load begun in a hidden tab and still in flight SPINE_STUCK_MS after it came back: started again (GitHub #68)
    if (this._stuckAt && nowMs() >= this._stuckAt) {
      this._stuckAt = 0;
      if (!this.actor && this._spineBusy && this.entry) { this._spineHidden = false; this.ctx.assets?.spine?.restart?.(this.entry); }
    }
    if (this.zTarget != null && this.z !== this.zTarget) {
      const d = this.zTarget - this.z;
      this.z = Math.abs(d) < 1e-3 ? this.zTarget : this.z + d * Math.min(1, dt * 12);
    }
    if (this.shadowZTarget != null && this.shadowZ !== this.shadowZTarget) {
      const d = this.shadowZTarget - this.shadowZ;
      this.shadowZ = Math.abs(d) < 1e-3 ? this.shadowZTarget : this.shadowZ + d * Math.min(1, dt * 12);
    }
    // a flyer keeps its lift through the Die clip and drops only as it fades out: the client removes the fly offset in
    // CharacterAnimator.OnFinish, when the finish state ends; a knocked-down flyer lies on the ground
    const lifted = this.flying || this.liftoff;
    const hoverTo = lifted && (this.alive || (this.dying > DIE_FADE_TAIL && !this.down))
      ? (this.flying ? FLY_HOVER : this.liftoffHover) : 0;
    if (this.hover !== hoverTo) this.hover = Math.abs(hoverTo - this.hover) < 1e-3 ? hoverTo : this.hover + (hoverTo - this.hover) * Math.min(1, dt * 6);
    // S2's model-only glide: hold the offset while the skill runs, ease back afterwards. The tile (x, y) never moves.
    if (!(this.flags & UF.SKILL) && (this.glideTX !== 0 || this.glideTY !== 0)) {
      this.glideSX = this.glideX; this.glideSY = this.glideY;
      this.glideTX = 0; this.glideTY = 0; this.glideT = 0;
    }
    if (this.glideT < 1 && (this.glideX !== this.glideTX || this.glideY !== this.glideTY)) {
      this.glideT = Math.min(1, this.glideT + dt / Math.max(0.01, this.glideDur));
      const k = this.glideT * this.glideT * (3 - 2 * this.glideT);
      this.glideX = this.glideSX + (this.glideTX - this.glideSX) * k;
      this.glideY = this.glideSY + (this.glideTY - this.glideSY) * k;
      if (this.glideT >= 1) { this.glideX = this.glideTX; this.glideY = this.glideTY; }
    }
    if (this.travel && !this.travel.done) {
      const tr = this.travel;
      tr.t = Math.min(1, tr.t + dt / Math.max(0.01, tr.dur));
      const k = tr.t * tr.t * (3 - 2 * tr.t);
      this.x = tr.x0 + (tr.x1 - tr.x0) * k;
      this.y = tr.y0 + (tr.y1 - tr.y0) * k;
      if (tr.t >= 1) { this.x = tr.x1; this.y = tr.y1; tr.done = true; }
    }
    const p = cam.project(this.x + this.glideX, this.y + this.glideY, this.z + this.hover + this.lift, this.screen);
    this.placed = true;
    const s = p.s;
    // fades
    if (this.fadeIn < 1) this.fadeIn = Math.min(1, this.fadeIn + dt * 4);
    let alpha = this.fadeIn;
    if (this.down) {
      // knocked down: the Die clip ends and holds its last frame (the actor keeps its clock), no fade
      this.dieT += dt;
      alpha *= DOWN_LOOK.alpha;
    } else if (this.dying > 0) {
      this.dieT += dt;
      this.dying -= dt;
      const tail = DIE_FADE_TAIL;
      if (this.dying < tail) alpha *= Math.max(0, this.dying / tail);
      if (this.dying <= 0) { this.dying = 0; this.remove = true; alpha = 0; }
    }
    if (this.flags & (UF.STEALTH | UF.CAMOU)) alpha *= 0.45;
    if (this.dimmed) alpha *= 0.35;
    this.alpha = alpha;

    // body placement — the 0.12-tile jolt toward the target on an attack stands in for the avatar diamond's missing attack
    // clip; a Spine model plays its own and keeps its place (GitHub #61: every ranged attack shoved the model aside)
    const lungeK = this.lunge > 0 && !(this.actor && this.spineReady) ? Math.sin(this.lunge * Math.PI) * 0.12 : 0;
    this.lunge = Math.max(0, this.lunge - dt * 5);
    const lx = this.lungeDir.x * lungeK, ly = this.lungeDir.y * lungeK;
    // a blow pushes the model a few pixels away from its author (render only: tile, HP bar and sim position stay put)
    const recoilK = this.recoil > 0 ? Math.sin(this.recoil * Math.PI) * this.recoilK : 0;
    this.recoil = Math.max(0, this.recoil - dt * 8);
    const rx = this.recoilDir.x * recoilK, ry = this.recoilDir.y * recoilK;
    let bx = p.x, by = p.y;
    if (lungeK || recoilK) {
      const q = cam.project(this.x + lx + rx, this.y + ly + ry, this.z + this.hover + this.lift, LG_P);
      bx = q.x; by = q.y;
    }
    // the attacker's pose pop is a presentation accent (off by default); when enabled it settles inside ~0.12 s
    if (this.ctx.settings?.spineImpactAccents === true) {
      const punch = this.strike > 0 ? this.strike : 0;
      this.strike = Math.max(0, this.strike - dt * 8);
      this.body.scale.set(1 + 0.025 * punch, 1 - 0.015 * punch);
    } else {
      this.strike = 0;
      if (this.body.scale.x !== 1 || this.body.scale.y !== 1) this.body.scale.set(1, 1);
    }
    this.root.position.set(bx, by);
    this.root.alpha = alpha;
    this.root.zIndex = unitDepthKey(cam, this.x, this.y, this.lift);
    // off-screen: nothing to animate or draw (bounds / hit-testing still follow `screen`). Keep the timed effects
    // decaying so panning back does not replay an old hit flash / boss shake or a stale HP ghost.
    if (this._cull(bx, by, s, dt)) {
      this.flash = Math.max(0, this.flash - dt * 6);
      this.shake = Math.max(0, this.shake - dt);
      this.recoil = Math.max(0, this.recoil - dt * 8);
      this.strike = Math.max(0, this.strike - dt * 8);
      this.ghostHp = this.ghostHp < this.hp ? this.hp : Math.max(this.hp, this.ghostHp - this.maxHp * dt * 0.9);
      return;
    }
    // an operator's mirror is the facing turn's own curve (render/facing.js: drawSign passes edge-on mid-turn; the turn
    // also owes a Front ⇄ Back swap at its middle); an enemy keeps the eased sign (no one-frame cut)
    let flip;
    if (this.face) {
      const gdt = Math.max(0, dt) * (this.ctx.animRate?.() || 1);
      const pa = this._pendingAttack;
      if (pa && (pa.gone += gdt) >= pa.left) this._pendingAttack = null;
      if (this.face.turning && this.face.step(gdt)) this._modelDirty = true;  // the skeleton swap is due
      this._flipShown = this.visFacing;
      flip = this.modelFlip();
      // the official FaceSwitcher squeezes the model edge-on through the turn (never to zero: a 5 % sliver)
      if (this.face.turning) flip *= Math.max(0.05, this.face.drawScale());
    } else {
      const fTarget = this.visFacing;
      const fStep = FLIP_TWEEN_S > 0 ? dt / FLIP_TWEEN_S : 1;
      const fDiff = fTarget - this._flipShown;
      this._flipShown = Math.abs(fDiff) <= fStep ? fTarget : this._flipShown + Math.sign(fDiff) * fStep;
      flip = this.modelFlip();
    }
    // an attack's wind-up starts on the unit's own rhythm (only a drawn unit: a culled one is not animated at all)
    this._predictWindUp();

    // shadow (on a raised top it is drawn with that block row, else in the shadow layer under everything); an enemy
    // flyer's lies on the tile under it while its body hovers from the road (shadowZ, GitHub #277)
    const shz = this.shadowZ ?? this.z;
    placeOnGround(this.ctx, this.shadow, this.ctx.layers.shadow, this.y, shz);
    const sh = cam.project(this.x, this.y, shz, SH_P);
    this.shadow.position.set(sh.x, sh.y);
    const shw = s * (this.isBoss ? 1.6 : 0.95) / this.shadow.texture.width;
    this.shadow.scale.set(shw, shw * (this.shadow.texture === shadowTexture() ? 1 : 1.05));
    this.shadow.alpha = 0.5 * alpha * (this.lift > 0 ? 0.6 : 1);

    // model / fallback
    const spineShown = this.actor && this.spineReady;
    if (spineShown) {
      if (this.swapT < 1) this.swapT = Math.min(1, this.swapT + dt * 5);
      this.fallback.alpha = 1 - this.swapT;
      this.fallback.visible = this.swapT < 1;
      const sc = s * UNIT.modelScale * this.modelK;
      const flashK = this.flash > 0 ? this.flash : 0;
      let tint = this.baseTint;
      if (this.down) tint = DOWN_LOOK.tint;
      else if (this.flags & UF.FROZEN) tint = 0x9fd4ff;
      else if (this.flags & UF.COLD) tint = 0xcfe6ff;
      if (flashK > 0) tint = mixTint(tint, 0xff8a80, flashK * 0.8);
      let animDt = dt * (this.ctx.animRate?.() || 1);
      if (this._offDt > 0) { animDt += Math.min(0.5, this._offDt); this._offDt = 0; }
      let interval = this.ctx.impostorInterval ? this.ctx.impostorInterval() : 0;
      if (this.lodIdle) interval = Math.max(interval, 3);
      const lvl = this.ctx.loadLevel ? this.ctx.loadLevel() : 0;
      if (lvl > 0) {
        this._far = this._far ? s < 60 : s < 52;
        if (lvl >= 2 || this._far) interval = Math.max(interval, 2);
      }
      let clipFlip = false;
      if (this.actor.clipped) {
        const clip = this.ctx.clipAllowed ? this.ctx.clipAllowed() : true;
        const was = this.actor.clipOn;
        this.actor.setClipping(clip);
        clipFlip = was !== this.actor.clipOn;
        if (clip && this.ctx.impostors) interval = Math.max(1, interval);
      }
      // a pose that cannot change (a knocked-out operator lying in its held Die pose, a frozen model) is neither re-posed
      // nor redrawn — it would draw the same pixels again; the actor's clock still runs
      const held = !clipFlip && this.actor.poseHeld();
      // (an impostor needs its box: while its model's clips are still being measured the unit is drawn directly)
      if (interval > 0 && this.ctx.renderer && this._impBox()) {
        if (clipFlip && this.imp) this.imp.dirty = true;   // masks on / off: the slot is redrawn either way
        this._updateImpostor(sc, flip, tint, animDt, interval, held);
      } else {
        if (this.imp) this._leaveImpostor();
        this._drawDirect(sc, flip, tint, animDt, held);
      }
    }
    // the diamond is the floor of the draw path: while no model shows it must be up, whatever the view drew before
    // (a model that was dropped for a reload / a failed Front↔Back swap / a load that timed out). Without this the
    // sprite could stay hidden from the last cross-fade and the unit vanished with nothing but its HP bar (owner
    // report 2026-11-07: “兜底都不走了”).
    if (!spineShown) {
      this._ensurePicture();
      this.fallback.visible = true;
      this.fallback.alpha = 1;
      this.swapT = 0;
    }
    if (!spineShown || this.swapT < 1) {
      const size = s * UNIT.diamond * (this.isBoss ? 1.5 : 1);
      const bob = this.alive ? Math.sin(t * 2.4 + this.bob) * s * 0.03 : 0;
      this.fallback.scale.set(size / 160);
      this.fallback.position.set(0, -s * 0.08 + bob);
      this.fallback.tint = this.down ? DOWN_LOOK.tint : this.flash > 0 ? mixTint(0xffffff, 0xff8a80, this.flash) : (this.flags & UF.FROZEN ? 0x9fd4ff : 0xffffff);
      if (!this.alive) this.fallback.alpha = Math.max(0, this.fallback.alpha);
    }
    this.flash = Math.max(0, this.flash - dt * 6);

    // facing chevron on the ground, like the original's orange › (research 09 §1.2: prep and combat): own prep pieces
    // on the board (app.js sets _showFacing; bench pieces have none); battle / scouting allies whose dir is known
    const wedge = this._showFacing !== undefined ? this._showFacing && this.prep : this.hasDir && this.info.kind !== 'device';
    if (wedge && this.alive) {
      if (!this.facingArrow) {
        this.facingArrow = new P.Sprite(fxAtlas().tex.chevron);
        this.facingArrow.anchor.set(0.5);
        this.facingArrow.tint = 0xff9c33;
        this.ctx.layers.groundFx.addChild(this.facingArrow);
      }
      placeOnGround(this.ctx, this.facingArrow, this.ctx.layers.groundFx, this.y, this.z);
      // on the ground ring, 0.36 tile out along the deploy direction; rotated to the projected direction and
      // foreshortened along it (the chevron texture points right: local x = the pointing axis)
      const [sx, sy] = DIR_STEP[this.dir] || DIR_STEP.RIGHT;
      const c0 = cam.project(this.x, this.y, this.z + 0.01, FA_C);
      const fa = cam.project(this.x + 0.36 * sx, this.y + 0.36 * sy, this.z + 0.01, FA_P);
      const vx = fa.x - c0.x, vy = fa.y - c0.y;
      const len = Math.hypot(vx, vy) || 1;
      this.facingArrow.visible = this.lift <= 0;
      this.facingArrow.position.set(fa.x, fa.y);
      this.facingArrow.rotation = Math.atan2(vy, vx);
      const fs = (s * 0.22) / 64;
      const along = clamp(len / (s * 0.36 || 1), 0.35, 1.2);
      this.facingArrow.scale.set(fs * along, fs * (sy ? 1 : 0.8));
      this.facingArrow.alpha = 0.9 * alpha;
    } else if (this.facingArrow) this.facingArrow.visible = false;

    // elite glints (精锐): small golden sparkles drifting around the operator, each on its own phase
    if (this.auraSparks) {
      for (const k of this.auraSparks) {
        const a = 0.5 + 0.5 * Math.sin(t * 3.1 + k.ph);
        k.sp.alpha = a * a * 0.9;
        k.sp.position.set(k.sx * s + Math.sin(t * 1.3 + k.ph) * s * 0.05, k.sy * s + Math.cos(t * 1.1 + k.ph) * s * 0.04);
        k.sp.scale.set((s * 0.1) / 128);
      }
    }
    // keep the original short-circuit: many views never build an actor (prep chips, diamonds, tests), so the model
    // only counts when a spine is actually shown
    const actor = spineShown ? this.actor : null;
    const headTiles = this._headTiles = headTilesForUnit({
      isEnemy: this.isEnemy, isBoss: this.isBoss, spineShown,
      bounds: actor && actor.entry ? actor.entry.bounds : null,
      modelK: this.modelK, modelKY: this.modelKY,
    });
    this.screen.top = by - headTiles * s;
    this._updateHud(dt, s, bx, by - headTiles * s, alpha, t);
  }

  /**
   * Viewport culling: true (and everything hidden) while the unit's body lies outside the viewport with a margin.
   * Dying units are never culled (their fade must finish and remove the view).
   */
  _cull(bx, by, s, dt) {
    const vp = this.ctx.viewport ? this.ctx.viewport() : null;
    let off = false;
    if (vp && !(this.dying > 0) && !this.lift) {
      const m = s * 1.3;
      off = bx < -m || bx > vp.width + m || by < -m * 0.5 || by - s * 3.6 > vp.height;
    }
    if (off !== this.culled) {
      this.culled = off;
      this.root.visible = !off;
      this.hud.visible = !off;
      this.shadow.visible = !off;
      if (off) { if (this.facingArrow) this.facingArrow.visible = false; this.blockIcon.visible = false; }
    }
    if (off) this._offDt += dt * (this.ctx.animRate?.() || 1);
    return off;
  }

  _updateHud(dt, s, x, y, alpha, t) {
    const prep = this.prep;
    const showBars = !prep && this.alive && this.info.kind !== 'item';
    const damaged = this.hp < this.maxHp - 0.5;
    const showHp = showBars && (!this.isEnemy || damaged || this.isBoss) && !NO_HP_BAR.has(this.info.defId);
    const bw = clamp(s * (this.isBoss ? UNIT.bossBarWidth : UNIT.barWidth), 24, this.isBoss ? 260 : 96);
    const bh = clamp(s * (this.isBoss ? 0.12 : 0.075), 3, this.isBoss ? 12 : 7);
    // a knocked-down operator's HUD is its redeploy ring alone, drawn at full strength over the greyed model
    this.hud.alpha = this.down ? this.fadeIn : this.dying > 0 ? 0 : alpha;
    let sx = this.shake > 0 ? Math.sin(t * 90) * this.shake * 10 : 0;
    this.shake = Math.max(0, this.shake - dt);
    const x0 = x - bw / 2 + sx;
    let cy = y - 4;
    // HP
    this.hpBg.visible = this.hpFill.visible = this.hpGhost.visible = showHp;
    if (showHp) {
      const k = this.maxHp > 0 ? clamp(this.hp / this.maxHp, 0, 1) : 0;
      if (this.ghostHp < this.hp) this.ghostHp = this.hp;
      else this.ghostHp = Math.max(this.hp, this.ghostHp - this.maxHp * dt * 0.9);
      const g = this.maxHp > 0 ? clamp(this.ghostHp / this.maxHp, 0, 1) : 0;
      this.hpBg.position.set(x0 - 1, cy); this.hpBg.width = bw + 2; this.hpBg.height = bh + 2;
      this.hpGhost.position.set(x0, cy); this.hpGhost.width = bw * g; this.hpGhost.height = bh;
      this.hpFill.position.set(x0, cy); this.hpFill.width = bw * k; this.hpFill.height = bh;
      if (!this.isEnemy) this.hpFill.tint = k < 0.3 ? COLORS.hpAllyLow : COLORS.hpAlly;
    }
    // 业火 我执: her HP sits on the 1-HP floor and the damage past it fills a pool — the red bar over the drained green one
    const neg = showHp ? this.neg : 0;
    this.negFill.visible = neg > 0;
    if (neg > 0) { this.negFill.position.set(x0, cy); this.negFill.width = bw * neg; this.negFill.height = bh; }
    const shielded = showHp && (this.flags & UF.SHIELD);
    this.shieldBar.visible = !!shielded;
    if (shielded) { this.shieldBar.position.set(x0, cy - bh / 2 - 1); this.shieldBar.width = bw; this.shieldBar.height = Math.max(1.5, bh * 0.35); }
    // SP — or, while an ammo skill runs, its magazine: yellow cells, one per round, emptying from the right (b.snap `ammo`;
    // the SP bar's own fraction, ammoLeft / ammoMax, is the same width). Without an `ammo` row the bar is the plain SP bar.
    const ammo = !this.isEnemy ? this.ammo : null;
    const showSp = showBars && !this.isEnemy && (this.spMax > 0 || !!ammo);
    this.spBg.visible = this.spFill.visible = showSp;
    const spH = Math.max(2, bh * (ammo ? AMMO_BAR.height : 0.6));
    let ready = false;
    let sy = 0;
    if (showSp) {
      // 予愿 S2: a grey chant bar runs `chantTime` s (PRTS 备注 "吟唱期间不属于技能期间"), then the orange skill bar
      // starts full over the remaining duration. `sp` is the runtime timeLeft; `spMax` is the whole chant + skill.
      const chanting = !!this.chant && this.chantTime > 0;
      const active = !chanting && !!(this.flags & UF.SKILL);
      const activeMax = this.chantTime > 0 && this.spMax > this.chantTime ? this.spMax - this.chantTime : this.spMax;
      const k = ammo ? ammo[0] / ammo[1]
        : chanting ? clamp((this.sp - activeMax) / this.chantTime, 0, 1)
          : this.chantTime > 0 && (this.flags & UF.SKILL) ? clamp(this.sp / activeMax, 0, 1)
            : clamp(this.sp / this.spMax, 0, 1);
      ready = !active && !chanting && k >= 0.999;
      sy = cy + bh / 2 + spH / 2 + 1.5;
      this.spBg.position.set(x0 - 1, sy); this.spBg.width = bw + 2; this.spBg.height = spH + 2;
      this.spFill.position.set(x0, sy); this.spFill.width = bw * k; this.spFill.height = spH;
      this.spFill.tint = ammo ? COLORS.ammo : chanting ? COLORS.spChant : active ? COLORS.spActive : ready ? COLORS.spReady : COLORS.sp;
      this._spY = sy;
    }
    this._updateAmmoCuts(showSp && !!ammo, ammo, x0, sy, bw, spH);
    this.spGlow.visible = ready;
    if (ready) {
      const pulse = 0.55 + 0.35 * Math.sin(t * 6);
      this.spGlow.position.set(x0 + bw, this._spY);
      this.spGlow.scale.set((spH * 5) / 128);
      this.spGlow.alpha = pulse;
    }
    // tier chip (left of the bars in battle; above the head in prep)
    if (this.chip) {
      const cs = clamp(s * (prep ? 0.24 : 0.19), 11, 28) / 44;
      this.chip.scale.set(cs);
      this.chip.visible = this.alive;
      if (prep) this.chip.position.set(x, y - this.chip.height / 2 + 2);
      else this.chip.position.set(x0 - this.chip.width / 2 - 1, cy + (showSp ? spH / 2 : 0));
    }
    // status icons row above the bars
    // 狼影 pips under the bars (b.snap `wolves`), then the purses and the stored energies (b.snap `coins` / `energy`),
    // then the element gauge row under them (b.snap `elem`); redeploy ring above a knocked-down operator (b.snap `down`).
    // 设置「弹药数量」 (off by default) first puts the magazine's count right under the ammo bar, and the rows below move
    // down by its height
    let rowsTop = cy + bh / 2 + (showSp ? spH + 1.5 : 0);
    rowsTop += this._updateAmmoCount(showSp && !!ammo && this.ctx.settings?.ammoCount === true, x0 + bw / 2, rowsTop, s);
    const wolfH = this._updateWolfPips(showBars && !this.isEnemy && !!this.wolves, x0, rowsTop, s);
    const coinH = this._updateCoins(showBars && !this.isEnemy && !!this.coins, x0, rowsTop + wolfH, s);
    const energyH = this._updateEnergy(showBars && !this.isEnemy && !!this.energy, x0, rowsTop + wolfH + coinH, s);
    this._updateElementBar(showBars && !!this.el, x0, bw, rowsTop + wolfH + coinH + energyH + 1, spH, s, t);
    this._updateDownRing(!prep && !!this.down && !this.alive, x, this.screen.y - DOWN_LOOK.height * s, s, t);
    // blocked marker at the feet (enemies held by a blocker)
    const blocked = !prep && this.alive && this.isEnemy && (this.flags & UF.BLOCKED);
    this.blockIcon.visible = !!blocked;
    if (blocked) {
      const f = this.screen;
      this.blockIcon.position.set(f.x + (this.visFacing < 0 ? -1 : 1) * s * 0.34, SH_P.y - s * 0.04);
      this.blockIcon.scale.set(clamp(s * 0.22, 9, 22) / 32 * (this.visFacing < 0 ? -1 : 1), clamp(s * 0.22, 9, 22) / 32);
      this.blockIcon.alpha = 0.85 * alpha;
    }
    // count badge & item pips (prep)
    if (this.countText && this.countText.visible) {
      this.countText.scale.set(clamp(s / 90, 0.5, 1.2));
      this.countText.position.set(x + s * 0.32, this.screen.y - s * 0.12);
    }
    const pipSize = clamp(s * 0.26, 12, 30);
    for (let i = 0; i < this.itemPips.length; i++) {
      const pip = this.itemPips[i];
      pip.width = pip.height = pipSize;
      pip.position.set(
        this.screen.x + (pip._itemCol - (pip._itemColumns - 1) / 2) * (pipSize + 1),
        this.screen.y - s * 0.05 - (this._itemPipRows - 1 - pip._itemRow) * (pipSize + 2),
      );
      pip.visible = this.alive;
    }
  }

  /**
   * 设置「弹药数量」 (PR #552 by @IceCodeNew; off by default — the official HUD has no such number, the maintainer's decision
   * of 2026-10-13): the rounds left / the rounds in the magazine (b.snap `ammo`: the exact counts, 拉特兰's extra rounds
   * and refills included) centred at `x` under the ammo bar, its top at `top`, in the bar's yellow — readable even where the
   * cells are too narrow for their cuts. Built on first use, hidden otherwise (the skill over, the prep view, a death, an
   * older snapshot without the row). Returns the height it takes (0 while hidden) so the rows under the bars move down.
   */
  _updateAmmoCount(show, x, top, s) {
    let text = this.ammoText;
    if (!show) { if (text) text.visible = false; return 0; }
    if (!text) {
      text = this.ammoText = new this.P.Text('', { fontFamily: 'Bender, Oxanium, sans-serif', fontSize: 16, fontWeight: '700', fill: COLORS.ammo, stroke: '#0b0f0e', strokeThickness: 3 });
      text.anchor.set(0.5, 0);
      this.hud.addChild(text);
    }
    const label = `${this.ammo[0]}/${this.ammo[1]}`;
    if (text.text !== label) text.text = label;
    text.scale.set(clamp(s * 0.2, 10, 16) / 16);
    text.position.set(x, top + 3);
    text.visible = true;
    return text.height + 6;
  }

  /**
   * The thin dark separators between the ammo bar's cells (see _updateHud): one at every round boundary of the `n`-round
   * magazine across the bar `x0` … `x0 + bw` at height `y`, `h` tall; none while a cell would be under AMMO_BAR.minCell px
   * (the fill keeps its exact width). Sprites are built as the magazines need them and hidden when not in use.
   */
  _updateAmmoCuts(show, ammo, x0, y, bw, h) {
    const cuts = this.ammoCuts;
    const n = show ? ammo[1] : 0;
    const step = n > 1 ? bw / n : 0;
    const want = step >= AMMO_BAR.minCell ? n - 1 : 0;
    while (cuts.length < want) cuts.push(bar(this.P, this.hud, COLORS.hpBack, 0.9));
    for (let i = 0; i < cuts.length; i++) {
      const c = cuts[i];
      c.visible = i < want;
      if (c.visible) { c.position.set(x0 + (i + 1) * step - 0.5, y); c.width = 1; c.height = h; }
    }
  }

  /**
   * 伺夜's 狼群 count (b.snap `wolves`, [left, maximum]): a row of diamonds from `x0`, its top at `top`, one per 狼影 the
   * talent allows, the first `left` of them lit. Built on the first count, hidden without one. Returns the height the row
   * takes (0 while hidden) so the element gauge row can sit below it.
   */
  _updateWolfPips(show, x0, top, s) {
    let r = this._wolfPips;
    if (!show) { if (r) r.root.visible = false; return 0; }
    const P = this.P;
    const [left, max] = this.wolves;
    if (!r) {
      r = this._wolfPips = { root: new P.Container(), back: [], lit: [] };
      this.hud.addChild(r.root);
    }
    const mk = (list, color, alpha) => {
      const d = new P.Sprite(white());
      d.anchor.set(0.5); d.rotation = Math.PI / 4; d.tint = color; d.alpha = alpha;
      r.root.addChild(d);
      list.push(d);
    };
    while (r.lit.length < max) { mk(r.back, COLORS.hpBack, 0.85); mk(r.lit, COLORS.wolf, 1); }
    const d = clamp(s * WOLF_PIPS.size, WOLF_PIPS.min, WOLF_PIPS.max);   // a diamond's diagonal
    const side = d / Math.SQRT2;
    const cy = top + WOLF_PIPS.pad + d / 2 + 1;
    for (let i = 0; i < r.lit.length; i++) {
      const on = i < max;
      const b = r.back[i], l = r.lit[i];
      b.visible = l.visible = on;
      if (!on) continue;
      const cx = x0 + d / 2 + 1 + i * (d + 2 + WOLF_PIPS.gap);
      b.position.set(cx, cy); b.width = b.height = side + 2;
      l.position.set(cx, cy); l.width = l.height = side;
      l.alpha = i < left ? 1 : WOLF_PIPS.dim;
    }
    r.root.visible = true;
    return d + 2 + WOLF_PIPS.pad;
  }

  /** Coin icon and balance/cap, read from the current snapshot rather than transient FX. */
  _updateCoins(show, x, top, s) {
    let r = this.coinHud;
    if (!show) { if (r) r.root.visible = false; return 0; }
    if (!r) {
      const P = this.P, root = new P.Container(), icon = new P.Sprite(fxAtlas().tex.coin);
      icon.width = icon.height = 16;
      const text = new P.Text('', { fontFamily: 'Bender, Oxanium, sans-serif', fontSize: 16, fontWeight: '700', fill: '#ffd04a', stroke: '#0b0f0e', strokeThickness: 3 });
      text.position.set(19, -2); root.addChild(icon, text); this.hud.addChild(root);
      r = this.coinHud = { root, text, label: '' };
    }
    const label = `${this.coins[0]}/${this.coins[1]}`;
    if (r.label !== label) { r.label = label; r.text.text = label; }
    const size = clamp(s * 0.2, 10, 16);
    r.root.scale.set(size / 16); r.root.position.set(x, top + 3); r.root.visible = true;
    // Text includes font metrics and stroke beyond its nominal 16 px size; reserve the measured row so the next
    // elemental gauge cannot overlap it (especially with a substituted browser font).
    return Math.max(16, r.root.getLocalBounds?.().height || 24) * (size / 16) + 8;
  }

  /**
   * Energy orb and stored/cap of a 秘术师, read from the current snapshot (b.snap `energy`, snapshot.js mysticView):
   * the trait stores one attack's energy whenever the attack finds no target and empties the lot into the next one, so
   * the count sits in the same row stack as the purse above, in a violet of its own — no other HUD state uses one, and
   * the orb is told apart from 琳琅诗怀雅's coin at a glance. Zero is shown: it is a count, not an absent state.
   */
  _updateEnergy(show, x, top, s) {
    let r = this.energyHud;
    if (!show) { if (r) r.root.visible = false; return 0; }
    if (!r) {
      const P = this.P, root = new P.Container(), icon = new P.Sprite(fxAtlas().tex.orb);
      icon.width = icon.height = 16;
      icon.tint = COLORS.energy;
      const text = new P.Text('', { fontFamily: 'Bender, Oxanium, sans-serif', fontSize: 16, fontWeight: '700', fill: '#b07dff', stroke: '#0b0f0e', strokeThickness: 3 });
      text.position.set(19, -2); root.addChild(icon, text); this.hud.addChild(root);
      r = this.energyHud = { root, text, label: '' };
    }
    const label = `${this.energy[0]}/${this.energy[1]}`;
    if (r.label !== label) { r.label = label; r.text.text = label; }
    const size = clamp(s * 0.2, 10, 16);
    r.root.scale.set(size / 16); r.root.position.set(x, top + 3); r.root.visible = true;
    // Text includes font metrics and stroke beyond its nominal 16 px size; reserve the measured row so the next
    // elemental gauge cannot overlap it (especially with a substituted browser font).
    return Math.max(16, r.root.getLocalBounds?.().height || 24) * (size / 16) + 8;
  }

  /** True while the shown gauge is in its 爆发冷却 (b.snap `elem` carries the cooldown's end and length). */
  elementCooling() {
    return !!this.el && this.elDur > 0 && this.elUntil > 0;
  }

  /**
   * The share of the element bar drawn (0..1): the remaining 元素值 (1 − fill), or during a 爆发冷却 the part of the
   * cooldown already run (the bar refills to full, PRTS 元素 "元素条显示缓慢恢复至上限"). 0 without a gauge.
   */
  elementLeft() {
    if (!this.el) return 0;
    if (this.elementCooling()) return clamp(1 - (this.elUntil - this.gameT) / this.elDur, 0, 1);
    return clamp(1 - this.elFill, 0, 1);
  }

  /**
   * Element gauge row (see header) under the bars spanning x0 … x0 + bw, its top at `top`: the element's disc at the
   * left (operators with its glyph; enemies plain, × EL_BAR.enemy) and, beside it to the bars' right end, a bar of
   * `elementLeft()` on a dark track `h` px tall — white for the 元素值 left; in the element's colour while it refills
   * over a 爆发冷却, with the client's own overlays on the disc: the refill glow (`hint`) pulsing, the burst spread
   * (`pop`) once when the cooldown starts and the element-hit spread (`hit`) when the element value grows. Built on the
   * first gauge, hidden while there is none.
   */
  _updateElementBar(show, x0, bw, top, h, s, t = 0) {
    let r = this._elBar;
    if (!show) { if (r) r.root.visible = false; return; }
    const tex = hudRings(this.ctx.assets);
    if (!r) {
      const P = this.P;
      const root = new P.Container();
      const bg = bar(P, root, COLORS.hpBack, 0.85);
      const fill = bar(P, root, 0xffffff);
      const disc = new P.Sprite(tex.disc.burn);
      disc.anchor.set(0.5);
      root.addChild(disc);
      // the client's gauge overlays (render/textures.js ELEMENT_HUD_ART): the 爆发冷却 refill glow, the burst spread and
      // the element-hit spread — each a short animated pop on the disc
      const mk = (tx) => { const sp = new P.Sprite(tx); sp.anchor.set(0.5); sp.visible = false; root.addChild(sp); return sp; };
      const hint = mk(tex.hint), pop = mk(tex.pop), hit = mk(tex.hit);
      r = this._elBar = { root, disc, bg, fill, hint, pop, hit, popAt: -1e9, hitAt: -1e9, prevFill: NaN, cooling: false };
      this.hud.addChild(root);
    }
    const d = clamp(s * EL_BAR.icon, EL_BAR.min, EL_BAR.max) * (this.isEnemy ? EL_BAR.enemy : 1);
    const cy = top + EL_BAR.gap + d / 2;
    r.disc.texture = (this.isEnemy ? tex.discEnemy : tex.disc)[this.el] || tex.disc.burn;
    r.disc.width = r.disc.height = d / HUD_DISC;   // the disc fills HUD_DISC of its atlas cell
    r.disc.position.set(x0 + d / 2, cy);
    const bx = x0 + d + 2, w = Math.max(4, x0 + bw - bx);
    r.bg.position.set(bx - 1, cy); r.bg.width = w + 2; r.bg.height = h + 2;
    const k = this.elementLeft();
    r.fill.visible = k > 0;
    r.fill.position.set(bx, cy); r.fill.width = w * k; r.fill.height = h;
    const cooling = this.elementCooling();
    if (cooling) {
      r.fill.tint = (ELEMENT_RING[this.el] || ELEMENT_RING.burn).tint;
      r.disc.alpha = 1;
    } else {
      r.fill.tint = 0xffffff;
      r.disc.alpha = 1;
    }
    // the gauge overlays, all centred on the disc: the refill glow pulses while the 爆发冷却 runs; the burst spread
    // pops once when it starts; the hit spread when the element value grew (an element hit)
    const cx = x0 + d / 2, now = Math.max(this.gameT, Number.isFinite(t) ? t : 0);
    r.hint.position.set(cx, cy);
    r.hint.width = r.hint.height = d * 1.5;
    r.hint.visible = cooling;
    if (cooling) r.hint.alpha = EL_BAR.pulse + (1 - EL_BAR.pulse) * (0.5 + 0.5 * Math.cos(t * Math.PI * 2 * EL_BAR.pulseHz));
    if (cooling && !r.cooling) r.popAt = now;
    r.cooling = cooling;
    const fillNow = this.elFill;
    if (!cooling && Number.isFinite(r.prevFill) && fillNow > r.prevFill + 0.01 && now - r.hitAt > 0.2) r.hitAt = now;
    r.prevFill = fillNow;
    const pop = (sp, at, life, from, to) => {
      const a = now - at;
      if (!(a >= 0 && a < life)) { sp.visible = false; return; }
      const q = a / life;
      sp.visible = true;
      sp.width = sp.height = d * (from + (to - from) * q);
      sp.alpha = 1 - q;
    };
    pop(r.pop, r.popAt, 0.42, 0.9, 1.9);
    pop(r.hit, r.hitAt, 0.3, 1.2, 1.8);
    r.root.visible = true;
  }

  /**
   * Redeploy ring above a knocked-down operator (see header), centred on (cx, cy): a mint arc filling as its respawn
   * timer runs with the seconds left; a full pulsing amber ring with "DP" / red ring with "!" once it only waits.
   */
  _updateDownRing(show, cx, cy, s, t) {
    let r = this._downRing;
    if (!show) { if (r) r.root.visible = false; return; }
    const tex = hudRings(this.ctx.assets);
    if (!r) {
      const P = this.P;
      const root = new P.Container();
      const mk = (tx) => { const sp = new P.Sprite(tx); sp.anchor.set(0.5); root.addChild(sp); return sp; };
      const disc = mk(tex.downDisc), track = mk(tex.track), arc = mk(tex.arcs[0]);
      const text = mk(P.Texture.EMPTY);
      r = this._downRing = { root, disc, track, arc, text, label: null, res: 0 };
      this.hud.addChild(root);
    }
    const dn = this.down;
    const counting = dn.state === DOWN_STATE.COUNTING;
    const left = Math.max(0, dn.until - this.gameT);
    r.arc.texture = ringArc(counting ? (dn.total > 0 ? clamp(1 - left / dn.total, 0, 1) : 1) : 1);
    const color = DOWN_LOOK.ring[dn.state] ?? DOWN_LOOK.ring[DOWN_STATE.COUNTING];
    r.arc.tint = color;
    const label = counting ? String(Math.ceil(left - 1e-6)) : dn.state === DOWN_STATE.WAIT_DP ? 'DP' : '!';
    const res = this.ctx.renderer?.resolution || 1;
    if (r.label !== label || r.res !== res) {
      r.label = label;
      r.res = res;
      r.text.texture = downLabel(label, counting ? '#ffffff' : '#' + color.toString(16).padStart(6, '0'), res);
    }
    const d = clamp(s * DOWN_LOOK.size, 22, 52);
    const k = d / tex.size;
    r.disc.scale.set(k); r.track.scale.set(k); r.arc.scale.set(k);
    r.text.scale.set((d * (label.length > 2 ? 0.34 : 0.44)) / 32);
    r.root.position.set(cx, cy);
    r.root.alpha = counting ? 1 : 0.72 + 0.28 * Math.sin(t * 5);
    r.root.visible = true;
  }

  // ---- impostor mode (crowded fields, clipped skeletons): the skeleton is rendered into a slot of the shared
  // impostor atlas (render/impostor.js) every `interval` frames (staggered per unit; every frame for clipped
  // skeletons, whose stencil masks must stay out of the main pass) and shown as one sprite. Without a free atlas
  // slot the unit keeps a private RenderTexture (same visuals, one extra framebuffer switch).
  // The slot is sized from the unit's box (GitHub #542, `impostorBox`): every clip it can play, as measured once per
  // skeleton (spine.js clipBounds) — no pose it plays is cut, and the atlas clips every slot to itself. A clip too large
  // for the box (`over`) is drawn directly while it plays; the slot stays the unit's (_impBypass).

  /** The impostor box ({ x0, y0, w, h, over } in skeleton units), null while the model's clips are still measured. */
  _impBox() {
    if (this._box) return this._box;
    const a = this.actor;
    const names = this._clipNames();
    const rects = typeof a.clipBounds === 'function' ? a.clipBounds([...names.keys()]) : false;
    if (rects === null) return null;
    let box = null;
    const unmeasured = new Set();   // clips whose sampling threw (false): drawn directly while they play
    if (rects) {
      const idle = this._idleClip();
      const rect = (name) => (rects.has(name) ? rects.get(name) : null);
      const rest = [];
      for (const [name, once] of names) {
        if (rect(name) === false) unmeasured.add(name);
        if (name !== idle) rest.push([name, rect(name), once]);
      }
      box = impostorBox(idle && rect(idle) !== false ? rect(idle) : null, rest);
      if (box && idle && unmeasured.has(idle)) box.over.add(idle);
    }
    this._box = box || this._legacyBox(unmeasured);
    return this._box;
  }

  /**
   * The idle clip of the model's own roles (the impostor box's core), as SpineActor picks it: the role's, else 'Idle',
   * else the skeleton's first clip; null for a skeleton without clips.
   */
  _idleClip() {
    const a = this.actor, idle = a.entry && a.entry.anims ? a.entry.anims.idle : null;
    if (a.has(idle)) return idle;
    if (a.has('Idle')) return 'Idle';
    const first = a.names && a.names.values().next().value;
    return typeof first === 'string' ? first : null;
  }

  /**
   * The clips this view's model can play that its skeleton has (`playedClips` of its entry and FORMS, the actor's
   * fallbacks — its idle clip, 'Die' — included), name → one-off; a pen figure (lod idle) plays its idle clip only.
   */
  _clipNames() {
    const a = this.actor;
    if (this._clipsOf === a) return this._clips;
    const anims = (a.entry && a.entry.anims) || {};
    const idle = this._idleClip();
    const out = new Map();
    if (idle) out.set(idle, false);
    if (!this.lodIdle) {
      for (const [name, once] of playedClips(anims, FORMS[this.info.spine || this.info.defId] || null)) {
        if (a.has(name)) out.set(name, out.has(name) ? out.get(name) && once : once);
      }
      if (!anims.die && a.has('Die')) out.set('Die', false);
    }
    this._clipsOf = a;
    this._clips = out;
    return out;
  }

  /**
   * The box sized from the pose drawn now, for a runtime whose clips cannot be measured (the pre-#542 rule); `over` =
   * clips that could not be measured (drawn directly while they play).
   */
  _legacyBox(over = NO_CLIPS) {
    let b = null;
    try { b = this.actor.spine.getLocalBounds(); } catch { b = null; }
    let x0 = -220, y0 = -420, x1 = 220, y1 = 40;
    if (b && Number.isFinite(b.width) && b.width > 10 && b.height > 10) {
      const padX = Math.max(60, b.width * 0.3), padY = Math.max(50, b.height * 0.22);
      x0 = Math.min(b.x - padX, -140); x1 = Math.max(b.x + b.width + padX, 140);
      y0 = Math.min(b.y - padY, -260); y1 = Math.max(b.y + b.height + padY * 0.4, 30);
    }
    return { x0, y0, w: x1 - x0, h: y1 - y0, over: over && over.size ? over : NO_CLIPS };
  }

  /** Is a clip outside the box (`over`) on screen — the track's clip or one it is still mixing out of? */
  _impOver() {
    const over = this._box && this._box.over;
    if (!over || !over.size) return false;
    const tracks = this.actor.spine && this.actor.spine.state ? this.actor.spine.state.tracks : null;
    for (let e = tracks && tracks[0], d = 0; e && d < 4; e = e.mixingFrom, d++) if (e.animation && over.has(e.animation.name)) return true;
    return false;
  }

  /**
   * Draw the skeleton directly while a clip too large for the box plays (`on`), back to the impostor after it: the
   * skeleton leaves the atlas' parking lot for the body and the impostor sprite hides; the slot stays allocated, and is
   * redrawn on the way back.
   */
  _impBypass(on) {
    const imp = this.imp, sp = this.actor.spine, atlas = this.ctx.impostors || null;
    if (!imp || !!imp.bypass === on) return;
    imp.bypass = on;
    if (on) {
      if (atlas) atlas.unpark(sp);
      sp.visible = true;
      sp.position.set(0, 0);
      this.body.addChild(sp);
      imp.sprite.visible = false;
    } else {
      if (sp.parent === this.body) this.body.removeChild(sp);
      if (atlas) atlas.park(sp);
      imp.sprite.visible = true;
      imp.dirty = true;
      imp.acc = 0;
    }
  }

  /** Draw the skeleton itself this frame (no impostor, or bypassing it): posed by `animDt` unless `held` / `posed`. */
  _drawDirect(sc, flip, tint, animDt, held, posed = false) {
    const sp = this.actor.spine;
    sp.alpha = this.swapT;
    sp.scale.set(sc * flip, sc * this.modelKY);
    if (!posed) {
      if (held) this.actor.clock += animDt;
      else this.actor.update(animDt);
    }
    if (this._tint !== tint) { this._tint = tint; sp.tint = tint; }
  }

  _updateImpostor(sc, flip, tint, animDt, interval, held = false) {
    const P = this.P;
    const atlas = this.ctx.impostors || null;
    if (!this.imp) {
      const sprite = new P.Sprite(P.Texture.EMPTY);
      if (this.actor.spine.parent) this.actor.spine.parent.removeChild(this.actor.spine);
      if (atlas) atlas.park(this.actor.spine);
      this.body.addChild(sprite);
      this.imp = { sprite, slot: null, rt: null, sc: 0, acc: 0, phase: (Math.random() * 64) | 0, dirty: true, last: 0, bypass: false };
    }
    const imp = this.imp;
    // a clip too large for the box plays: drawn directly until it is over (then redrawn into the slot)
    if (this._impOver()) {
      this._impBypass(true);
      this._drawDirect(sc, flip, tint, animDt, held);
      return;
    }
    if (imp.bypass) this._impBypass(false);
    imp.acc += animDt;
    const frame = this.ctx.frameNo ? this.ctx.frameNo() : 0;
    // the view's slot in this frame's update order (app.js impostorSlot) spreads the refreshes evenly over the interval;
    // a context without slots keeps the random phase. A unit whose slot keeps moving with the frame (the units before it
    // culled on and off in step) is still refreshed after 2 intervals at the latest.
    const turn = this.ctx.impostorSlot ? this.ctx.impostorSlot() : imp.phase;
    const rescale = Math.abs(sc - imp.sc) > imp.sc * 0.12;
    // a held pose (SpineActor.poseHeld) keeps the image its slot already shows; only its clock moves on
    const still = held && !imp.dirty && !rescale;
    if (still) { this.actor.clock += imp.acc; imp.acc = 0; }
    const due = !still && (imp.dirty || interval <= 1 || (frame + turn) % interval === 0 || frame - imp.last >= 2 * interval || rescale);
    if (due) {
      this.actor.update(imp.acc);
      imp.acc = 0;
      imp.dirty = false;
      imp.last = frame;
      // the update reached a clip too large for the box (a queued clip began): this frame already draws it directly
      if (this._impOver()) {
        this._impBypass(true);
        this._drawDirect(sc, flip, tint, 0, held, true);
        return;
      }
      this._renderImpostor(sc, atlas);
    }
    const k = imp.sc > 0 ? sc / imp.sc : 1;
    imp.sprite.scale.set(k * flip, k);
    imp.sprite.alpha = this.swapT;
    imp.sprite.tint = tint;
  }

  _renderImpostor(sc, atlas) {
    const P = this.P, R = this.ctx.renderer, imp = this.imp;
    const yK = this.modelKY; // the vertical stretch is baked into the impostor (the flip is the sprite's)
    const box = this._impBox();
    const w = Math.max(8, Math.ceil(box.w * sc)), h = Math.max(8, Math.ceil(box.h * sc * yK));
    const sp = this.actor.spine;
    sp.alpha = 1;
    if (this._tint !== 0xffffff) { this._tint = 0xffffff; sp.tint = 0xffffff; }
    const ox = -box.x0 * sc, oy = -box.y0 * sc * yK;
    if (atlas) {
      let slot = imp.slot;
      const clip = !!(this.actor.clipped && this.actor.clipOn);
      if (!slot || w > slot.w || h > slot.h || w < slot.w * 0.6 || h < slot.h * 0.6 || slot.clip !== clip) {
        if (slot) atlas.free(slot);
        slot = imp.slot = atlas.alloc(w, h, { clip });
        if (slot && imp.rt) { imp.rt.destroy(true); imp.rt = null; }
      }
      if (slot) {
        atlas.draw(slot, sp, { a: sc, d: sc * yK, tx: ox, ty: oy });
        if (imp.sprite.texture !== slot.tex) imp.sprite.texture = slot.tex;
        imp.sprite.anchor.set(ox / slot.w, oy / slot.h);
        imp.sc = sc;
        return;
      }
    }
    // private render target (no atlas / atlas full)
    let rt = imp.rt;
    if (!rt || w > rt.width || h > rt.height || w < rt.width * 0.6 || h < rt.height * 0.6) {
      if (rt) rt.destroy(true);
      rt = imp.rt = P.RenderTexture.create({ width: Math.ceil(w / 8) * 8, height: Math.ceil(h / 8) * 8, resolution: R.resolution });
      imp.sprite.texture = rt;
    }
    const parent = sp.parent;
    sp.position.set(0, 0);
    sp.scale.set(1, 1);
    sp.visible = true;
    const m = this._m || (this._m = new P.Matrix());
    m.set(sc, 0, 0, sc * yK, ox, oy);
    try { R.render(sp, { renderTexture: rt, clear: true, transform: m }); } catch { /* lost context etc. */ }
    if (parent === atlas?.parked) sp.visible = false;
    imp.sprite.anchor.set(ox / rt.width, oy / rt.height);
    imp.sc = sc;
  }

  _leaveImpostor() {
    const imp = this.imp;
    this.imp = null;
    if (!imp) return;
    const atlas = this.ctx.impostors || null;
    if (imp.slot && atlas) atlas.free(imp.slot);
    imp.sprite.destroy();
    if (imp.rt) imp.rt.destroy(true);
    if (this.actor && this.actor.spine) {
      if (atlas) atlas.unpark(this.actor.spine);
      this.actor.spine.visible = true;
      this.actor.spine.position.set(0, 0);
      this.body.addChild(this.actor.spine);
    }
  }



  /** Canvas-space bounds (CSS px) of the body: 0.7 tile wide, from its head (UNIT.headroom; enemies: their model) down
   * to just below the feet — tooltips and overlays (view.pieceScreenRect), not picking (render/pick.js is by tile). */
  bounds() {
    const s = this.screen.s || 1;
    const h = (this._headTiles || UNIT.headroom) * s;
    const w = s * 0.7;
    return { x: this.screen.x - w / 2, y: this.screen.y - h, width: w, height: h + s * 0.1 };
  }

  setHover(on) { this.hovered = !!on; }

  destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    if (this.moteRing) { this.moteRing.destroy(); this.moteRing = null; }
    this._dropActor();
    this.shadow.destroy();
    this.blockIcon.destroy();
    if (this.facingArrow) this.facingArrow.destroy();
    this.hud.destroy({ children: true });
    this.root.destroy({ children: true });
  }
}

const SH_P = { x: 0, y: 0, s: 0, depth: 0 };
const FA_P = { x: 0, y: 0, s: 0, depth: 0 };
const FA_C = { x: 0, y: 0, s: 0, depth: 0 };
const LG_P = { x: 0, y: 0, s: 0, depth: 0 };

/**
 * Unit-layer zIndex of a unit / piece whose feet are at (x, y): farther rows first (so raised block rows, keyed by
 * tiles.rowDepthKey, hide units behind them); lifted (dragged) pieces on top; ties broken by column.
 */
export function unitDepthKey(cam, x, y, lift = 0) {
  // +40 (< one row of depth at the official 30° pitch, 100·sin 30° = 50): a lifted piece never ties with the unit one
  // row in front of it (a tie flickers with the column tie-break)
  return -cam.depthOf(x, y, 0) * 100 + (lift > 0 ? 40 : 0) + x * 0.001;
}

function mixTint(a, b, k) {
  const t = clamp(k, 0, 1);
  const ar = (a >> 16) & 255, ag = (a >> 8) & 255, ab = a & 255;
  const br = (b >> 16) & 255, bg = (b >> 8) & 255, bb = b & 255;
  return ((ar + (br - ar) * t) << 16) | ((ag + (bg - ag) * t) << 8) | ((ab + (bb - ab) * t) | 0);
}

/** Attack interval from data (bat × 100 / aspd), game seconds. */
function defaultInterval(ctx, info) {
  try {
    const rec = ctx.lookupDef ? ctx.lookupDef(info) : null;
    const st = rec?.stats;
    if (st && st.bat > 0) return clamp((st.bat * 100) / (st.aspd > 0 ? st.aspd : 100), 0.2, 6);
  } catch { /* ignore */ }
  return 1.2;
}

// =============================================================================================================

/**
 * Hand item: its shop icon, frameless (upstream #993), floating above its slot in a BENCH_ITEM.size box; the framed '?'
 * plate until the icon loads. While dragged (`lift` > 0) the box is centred on its ground point — the pointer
 * (render/app.js moveDragVisual); it drops on (and equips the unit on) the tile under the pointer.
 */
export class ItemView {
  constructor(ctx, info) {
    const P = ctx.P;
    this.ctx = ctx; this.P = P;
    this.info = { ...info };
    this.id = info.id; this.uid = info.uid ?? null;
    this.x = info.x || 0; this.y = info.y || 0; this.z = 0;
    this.alive = true; this.remove = false; this.lift = 0; this.dimmed = false;
    this.bob = Math.random() * 6;
    this.screen = { x: 0, y: 0, s: 1, top: 0 };
    this.placed = false;
    this.shadow = new P.Sprite(ctx.shadowTex || shadowTexture());
    this.shadow.anchor.set(0.5);
    ctx.layers.shadow.addChild(this.shadow);
    this.root = new P.Container();
    ctx.layers.units.addChild(this.root);
    this.plate = new P.Sprite(itemTexture(String(info.defId || 'item'), null, info.color || 0x9aa5a0));
    this.plate.anchor.set(0.5, 1);
    this.root.addChild(this.plate);
    this.bare = false; // the plate shows the frameless icon (itemIconTexture), not the framed '?' plate
    this.info.icon = null;
    this.setIcon(info.icon);
    this.hud = null;
  }
  /** Show the item's icon (an URL; the plain plate until it loads) — again when the asset manifest named it late. */
  setIcon(url) {
    if (this.destroyed || url === this.info.icon) return;
    this.info.icon = url;
    // Item ids are reused across official versions. Cache the resolved art, like equipped-item pips do.
    this._picture(url || 'none', null);
    if (!url) return;
    const a = this.ctx.assets;
    if (a?.image) a.image(url).then((img) => { if (!this.destroyed && img && this.info.icon === url) this._picture(url, img); }, () => {});
  }
  /** The loaded icon frameless (upstream #993: the official bench shows the bare picture), else the framed '?' plate. */
  _picture(url, img) {
    const color = this.info.color || 0x9aa5a0;
    this.bare = !!(img && img.width && img.height);
    this.plate.texture = this.bare ? itemIconTexture(url, img, color) : itemTexture(url, null, color);
  }
  setWorld(x, y, z = 0) { this.x = x; this.y = y; this.z = z; }
  /** A battle snapshot sample (syncBattle syncs every unit of the field): a hand item on a scouted prep board rides
   *  the units as kind 'item' (Match.prepFieldMeta) — follow its position, there is nothing else to animate. */
  sync(s) { this.x = s.x; this.y = s.y; }
  update(dt, cam, t) {
    const lifted = this.lift > 0;
    const p = cam.project(this.x, this.y, lifted ? this.z : this.z + this.lift + BENCH_ITEM.lift + Math.sin(t * 2 + this.bob) * 0.03, this.screen);
    this.placed = true;
    this.root.position.set(p.x, p.y);
    this.root.zIndex = unitDepthKey(cam, this.x, this.y, this.lift);
    const size = p.s * BENCH_ITEM.size;
    // a `size` px box: the icon's longer side (its texture has a glow margin around it), or the whole '?' plate
    this.plate.scale.set(size / (this.bare ? ITEM_ICON.art : 128));
    const margin = this.bare ? (ITEM_ICON.box - ITEM_ICON.art) / 2 / ITEM_ICON.box : 0;
    this.plate.anchor.set(0.5, lifted ? 0.5 : 1 - margin);
    this.root.alpha = this.dimmed ? 0.35 : 1;
    placeOnGround(this.ctx, this.shadow, this.ctx.layers.shadow, this.y, this.z);
    const sh = cam.project(this.x, this.y, this.z, SH_P);
    this.shadow.position.set(sh.x, sh.y);
    this.shadow.scale.set((p.s * 0.55) / this.shadow.texture.width);
    this.shadow.alpha = 0.35;
    this.screen.top = lifted ? p.y - size / 2 : p.y - size;
  }
  /** Canvas-space bounds (CSS px) of the plate (centred on the pointer while dragged). */
  bounds() {
    const w = (this.screen.s || 1) * BENCH_ITEM.size;
    return { x: this.screen.x - w / 2, y: this.lift > 0 ? this.screen.y - w / 2 : this.screen.y - w, width: w, height: w };
  }
  setHover() {}
  destroy() { if (this.destroyed) return; this.destroyed = true; this.shadow.destroy(); this.root.destroy({ children: true }); }
}

// =============================================================================================================

/**
 * Battle device unit (kind 'device': crates, “双眼皮” turrets, unknown stage devices): a textured 3D box (the tile
 * atlas, render/tiles.js BoxMesh; 阻隔工事 uses its own client model on the 3D board when installed), a turret head
 * that turns to its target and flashes on attack, HP bar once damaged, and a break-apart on death.
 */
const GENERIC_DEVICE = Object.freeze({ size: 0.7, height: 0.36, top: 'platformTop', side: 'forbidSide' });
export class DeviceView {
  constructor(ctx, info) {
    const P = ctx.P;
    this.ctx = ctx; this.P = P;
    this.info = { ...info };
    this.id = info.id; this.uid = null;
    this.isEnemy = false;
    this.spec = deviceBoxOf(info.defId) || GENERIC_DEVICE;
    this.turret = this.spec === DEVICE_BOX.turret;
    this.x = Number(info.x) || 0; this.y = Number(info.y) || 0; this.z = 0;
    this.hp = Number(info.maxHp) || 100; this.maxHp = this.hp;
    this.alive = true; this.remove = false; this.dying = 0; this.flags = 0;
    this.facing = info.facing === -1 ? -1 : 1;
    this.aim = this.facing > 0 ? 0 : Math.PI; this.aimTo = this.aim; this.fire = 0;
    this.screen = { x: 0, y: 0, s: 1, top: 0 };
    this.placed = false;
    this._headTiles = this.spec.height + 0.2;
    this.box = ctx.createBox ? ctx.createBox(this.spec) : null;
    this.gfx = new P.Graphics();       // fallback body (no tile field) and the turret head
    ctx.layers.units.addChild(this.gfx);
    this.hud = new P.Container();
    ctx.layers.bars.addChild(this.hud);
    this.hpBg = bar(P, this.hud, COLORS.hpBack, 0.85);
    this.hpFill = bar(P, this.hud, this.turret ? COLORS.hpAlly : 0xe0b877);
    this.camVersion = -1;
  }
  sync(s) {
    if (!s) return;
    this.x = s.x; this.y = s.y; this.z = groundZ(this.ctx, s.x, s.y);
    if (s.maxHp > 0) this.maxHp = s.maxHp;
    this.hp = clamp(s.hp, 0, this.maxHp); this.flags = s.flags | 0;
  }
  setWorld(x, y, z = 0) { this.x = x; this.y = y; this.z = z; }
  onAttack(target) {
    if (!this.alive) return;
    if (target) this.aimTo = Math.atan2(target.y - this.y, target.x - this.x);
    this.fire = 1;
  }
  windUp() { return false; }
  onHit() { this.shake = 0.2; }
  onDeploy() {}
  onStatus() {}
  setSkill() {}
  setFacing() {}
  die() { if (!this.alive) return; this.alive = false; this.dying = 0.45; this.ctx.fx?.crateBreak?.(this.x, this.y, this.z, this.turret ? 0x6c777d : null); }
  revive() { this.alive = true; this.dying = 0; this.remove = false; }
  update(dt, cam, t) {
    const shake = this.shake > 0 ? Math.sin(t * 80) * this.shake * 0.05 : 0;
    this.shake = Math.max(0, (this.shake || 0) - dt);
    const k = this.dying > 0 ? Math.max(0, this.dying / 0.45) : 1;
    if (this.dying > 0) { this.dying -= dt; if (this.dying <= 0) this.remove = true; }
    const zKey = rowDepthKey(cam, Math.round(this.y)) + ROW_KEY.devices;
    const spec = this.box?.spec || this.spec;
    this._headTiles = spec.height + 0.2;
    const size = spec.size * (0.6 + 0.4 * k), height = spec.height * k;
    const g = this.gfx;
    if (this.box) {
      this.box.update(cam, { x: this.x + shake, y: this.y, z: this.z, size, height, top: spec.top, side: spec.side, alpha: k });
      if (this.box.mesh) {
        if (!this.box.mesh.parent) this.ctx.layers.units.addChild(this.box.mesh);
        this.box.mesh.zIndex = zKey;
      }
    }
    const redraw = !this.box || this.turret || cam.version !== this.camVersion || shake || this.dying > 0 || this._lastShake;
    if (redraw) {
      this.camVersion = cam.version;
      this._lastShake = !!shake;
      g.clear();
      if (!this.box) drawCrate(g, cam, this.x + shake, this.y, this.z, size, height, 1);
      if (this.turret && height > 0.05) this._drawHead(g, cam, dt, height, k);
    }
    g.zIndex = zKey + 0.001;
    g.alpha = k;
    const p = cam.project(this.x, this.y, this.z + spec.height + 0.35, this.screen);
    this.placed = true;
    const show = this.alive && this.hp < this.maxHp - 0.5;
    this.hud.visible = show;
    if (show) {
      const bw = clamp(p.s * 0.7, 24, 90), bh = clamp(p.s * 0.06, 3, 6);
      this.hpBg.position.set(p.x - bw / 2 - 1, p.y); this.hpBg.width = bw + 2; this.hpBg.height = bh + 2;
      this.hpFill.position.set(p.x - bw / 2, p.y); this.hpFill.width = bw * clamp(this.hp / this.maxHp, 0, 1); this.hpFill.height = bh;
    }
    this.screen.top = p.y;
  }
  /** Turret head: a squat dome with a barrel aimed at the last target; muzzle flash on attack. */
  _drawHead(g, cam, dt, height, k) {
    let d = this.aimTo - this.aim;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    this.aim += d * Math.min(1, dt * 10);
    this.fire = Math.max(0, this.fire - dt * 5);
    const z = this.z + height;
    const c = cam.project(this.x, this.y, z + 0.08);
    const s = c.s;
    const ex = Math.cos(this.aim), ey = Math.sin(this.aim);
    const recoil = this.fire * 0.06;
    const tip = cam.project(this.x + ex * (0.42 - recoil), this.y + ey * (0.42 - recoil), z + 0.12);
    g.lineStyle(0);
    g.beginFill(0x1c2124, 0.95 * k); g.drawEllipse(c.x, c.y, s * 0.2, s * 0.13); g.endFill();
    g.lineStyle(Math.max(2, s * 0.07), 0x39444a, k);
    g.moveTo(c.x, c.y - s * 0.05); g.lineTo(tip.x, tip.y - s * 0.03);
    g.lineStyle(Math.max(1, s * 0.03), 0x9aa7ad, k);
    g.moveTo(c.x, c.y - s * 0.06); g.lineTo(tip.x, tip.y - s * 0.04);
    g.lineStyle(0);
    g.beginFill(0x4b565c, k); g.drawEllipse(c.x, c.y - s * 0.07, s * 0.14, s * 0.09); g.endFill();
    g.beginFill(this.fire > 0 ? 0xffd27a : 0xff5a4a, (0.6 + 0.4 * this.fire) * k); g.drawCircle(c.x, c.y - s * 0.09, s * 0.035); g.endFill();
    if (this.fire > 0.2) { g.beginFill(0xfff0c0, this.fire * 0.8 * k); g.drawCircle(tip.x, tip.y - s * 0.03, s * 0.08 * this.fire); g.endFill(); }
  }
  bounds() { const s = this.screen.s; return { x: this.screen.x - s * 0.45, y: this.screen.y, width: s * 0.9, height: s }; }
  hitTest(x, y) { const b = this.bounds(); return this.alive && x >= b.x && x <= b.x + b.width && y >= b.y && y <= b.y + b.height; }
  setHover() {}
  destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    if (this.box) this.box.destroy();
    this.gfx.destroy();
    this.hud.destroy({ children: true });
  }
}

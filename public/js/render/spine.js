// render/spine.js — Spine battle chibi wrapper + animation state machine (research 07 §5.4–5.5, ASSETS.md Roles).
//
// SpineActor owns one PIXI.spine.Spine built from cached skeleton data (assets.spine LRU; the instance never
// owns the atlas, so destroying it never frees shared textures). Animation roles come from the manifest
// (`anims`: idle, deploy, attack{begin,loop,end}, attackDown, skill{begin,loop,end,idle}, die, move, stun); a model the
// local client supplied for a version-only operator is resolved from its skeleton when it loads (spineRoles.js).
//
// Driving (units.js calls these; the sim is authoritative, the actor only visualises):
//   setBase('idle'|'move'|'stun')        the resting state from the snapshot anim code
//   attack(interval, once)                one attack happened now (b.ev 'atk'): consumes its wind-up or starts at
//                                         OnAttack, once; operator timeScale = loopDuration / interval;
//                                         an attack is a SEQUENCE — the clip's own `begin` (the wind-up, its own attack
//                                         clip's only), then `loop` (its strike at _hitTime), then `end` when the
//                                         window closes (spine.js _attackSeq / _playAttackAt); a clip without a
//                                         begin reads exactly as the loop alone did before;
//                                         `once` (a one-off cast, style.js PROJ[kind].once — 暴鸰's bomb drop): the
//                                         clip plays once at its own speed, then base; `clipPerAttack` (enemies,
//                                         GitHub #58): every attack plays the clip once — at its own speed, faster
//                                         only when the attacks come quicker than the clip —, then base (Move while
//                                         the sim walks it: it stands for that clip, server/sim/ai.js attackStand)
//   setSkill(on)                          skill begin, then — when the skill has an idle clip of its own (skill.idle,
//                                         not its loop) — that idle between attacks, its loop (the skill's attack clip)
//                                         only on attacks (community report #23: 折桠's S2 jump attack looped with no
//                                         enemy engaged); end on stop. A skill clip with NEITHER a Begin nor an own Idle
//                                         (德克萨斯 剑雨 and the other 58 instant skills: anims.skill {begin:null,
//                                         loop:'Skill', end:null}) plays that clip once for its own length: an instant
//                                         skill's flag is off again within the same 0.5 s window (sim skills.js), so
//                                         without this the actor fell through to its idle and played no skill clip at
//                                         all (player report).
//   deploy()                              'Start' once, then base
//   die()                                 die clip once (callers fade out afterwards); a skeleton without one holds its
//                                         idle clip's first frame (GitHub issue #25: the attack loop went on)
//   stunned (setBase('stun'))             stun clip, or the current track frozen at timeScale 0
//   setForm(roles, change, end)           another clip set of the skeleton (an enemy's mode, a 傀儡师's 替身), after a change clip
//                                         (no attack cuts the change clip short); `end` = { clip, in, roles? }: a
//                                         closing clip timed to end `in` s from now (a 重生's last clip ends with the
//                                         重生), landing in `roles`
//   update(dt)                            advances the skeleton (autoUpdate is off: one clock for everything); a
//                                         model frozen before it was ever posed (built while stunned without a stun
//                                         clip, or dead without a death or idle clip) shows its clip's first frame,
//                                         never its setup pose (GitHub #542: the impostor box covers the clips only)
//   poseHeld()                            true while the pose cannot change (render/units.js then neither re-poses nor
//                                         redraws the model, only advances `clock`)
//   clipBounds(names)                     skeleton-space bounds of those clips (sampled once per skeleton data, see
//                                         "clip bounds" below; render/units.js sizes the impostor box from them)
// Each attack plays its clip once, then the end clip (if any) and base — except the attacks of a skill
// with its own idle clip, which go straight back to that idle: the skill's end clip closes the skill, not each spell of
// attacks while it runs.

import { localSpineRoles } from './spineRoles.js';

const clampN = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

/**
 * Seconds of clip an attack's strike is always followed by (at the clip's own speed). The official client leaves the
 * attack state when the CLIP ends, so every attack shows its strike and a recovery; a model whose OnAttack frame sits at
 * (or near) the end of its loop would otherwise end the attack in the very frame it started — the flash-then-idle that
 * reads as a stutter (owner report 2026-10-27; reproduced in a live solo battle: `attack` and `attackEnd` in one frame,
 * the same track time).
 */
const MIN_ATTACK_TAIL = 0.15;

/**
 * Attack crossfades, REAL seconds. An attack must SNAP out of idle: the wind-up Begin clip is short (灰喉 0.167 clip s,
 * 得克萨斯 0.5), so the old 0.12 s fade swallowed the whole anticipation and the swing read as a soft drift (owner
 * feedback 2026-11-28: no official power, limp). The return to idle is a little longer so the recovery settles.
 */
const MIX_ATTACK = 0.04;
const MIX_ATTACK_END = 0.1;

/**
 * REAL seconds the strike frame is held before the clip runs on. The official skeletons bake their weight into the key
 * poses; a 2-frame contact hold at the OnAttack frame restores the impact the compressed 2x clip passes too quickly.
 * [ASSUMED] the official client's own pivot is inside the clip; this is a presentation-only accent (no sim effect).
 */
const CONTACT_HOLD = 0.03;


/** Longest wind-up compression (× the rhythm speed) when the look-ahead is shorter than the natural wind-up. */
export const MAX_WIND_SPEEDUP = 2.5;

/** Floor for the one-shot window of a skill clip with no Begin / own Idle (a very short clip still gets frames). */
const SKILL_CLIP_MIN = 0.2;

/**
 * Attack clip timing (pure). `loopDur` / `hit` are clip seconds (strike frame at `hit`), `interval` and `lead` game
 * seconds. The clip plays at `ts = loopDur / interval` (one loop per attack); started `lead` before the attack it
 * reaches the strike frame on time: from `start = hit − lead·ts` at `ts` when little of the wind-up is lost,
 * otherwise from (nearly) the beginning at up to MAX_WIND_SPEEDUP × ts (`tsWind`).
 * `minTs` is the official longest-stretch floor (1 / `_maxAnimScale`): 0.1 with no table, 0.5 for a 2x cap.
 * @returns {{ ts: number, tsWind: number, start: number }}
 */
export function windUpPlan(loopDur, hit, interval, lead, minTs = 0.1) {
  const ts = clampN(loopDur / Math.max(0.08, interval), Math.max(0.1, minTs), 4);
  const L = Math.max(0, lead);
  let start = Math.max(0, hit - L * ts), tsWind = ts;
  if (start > hit * 0.15 && L > 0) {
    tsWind = Math.min(ts * MAX_WIND_SPEEDUP, hit / L);
    start = Math.max(0, hit - L * tsWind);
  }
  return { ts, tsWind, start };
}

/** A clipping attachment (pixi-spine AttachmentType.Clipping = 6). */
const isClip = (a) => !!a && (a.type === 6 || a.constructor?.name === 'ClippingAttachment' || ('endSlot' in a && 'vertices' in a && !('uvs' in a)));

/** Whether any skin of the skeleton data has a clipping attachment. */
export function hasClipping(data) {
  try {
    for (const skin of data?.skins || []) {
      const list = typeof skin.getAttachments === 'function' ? skin.getAttachments() : [];
      for (const e of list) if (isClip(e && e.attachment)) return true;
    }
  } catch { /* unknown runtime shape: assume none */ }
  return false;
}

/**
 * PIXI texture of a named attachment of a slot in a pixi-spine skeleton (null without one). The region pixi-spine
 * prepared (`RegionAttachment.region.texture`, already rotated / trimmed to the atlas frame) is preferred; an atlas
 * region without one is cut out of its page's base texture.
 * @param {any} spineData pixi-spine skeleton data (`spine.spineData`)
 * @param {string} slotName slot name, e.g. 'C_Eff_Moire_B'
 * @param {string} attachmentName attachment name, e.g. 'C_Eff_Moire_B'
 * @param {any} [PIXI] the PIXI namespace (defaults to globalThis.PIXI)
 * @returns {any} a PIXI Texture, or null
 */
export function attachmentTexture(spineData, slotName, attachmentName, PIXI = globalThis.PIXI) {
  try {
    const i = spineData?.slots?.findIndex((s) => s.name === slotName) ?? -1;
    const skin = spineData?.skins?.[0];
    const att = i >= 0 && typeof skin?.getAttachment === 'function' ? skin.getAttachment(i, attachmentName) : null;
    const region = att?.region;
    if (!region || !PIXI?.Texture) return null;
    if (region.texture) return region.texture;              // pixi-spine's own cut (rotated regions included)
    const page = region.page;
    const base = page?.baseTexture;
    if (!base || region.rotate || !PIXI.Rectangle) return null;
    const w = base.width || page.width || 0, h = base.height || page.height || 0;
    if (!w || !h) return null;
    return new PIXI.Texture(base, new PIXI.Rectangle(Math.round(region.u * w), Math.round(region.v * h), region.width, region.height));
  } catch { return null; }
}

/**
 * Is (x, y) inside the polygon of `n` points `pts` (flat [x0, y0, x1, y1, …])? Ray casting (PR #384 by @Convey123).
 */
export function pointInPolygon(x, y, pts, n) {
  let inside = false;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = pts[i * 2], yi = pts[i * 2 + 1], xj = pts[j * 2], yj = pts[j * 2 + 1];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/**
 * The eyelid fallback's cut (SpineActor._eyeMaskFallback, GitHub #647): a covered slot is hidden when less than
 * CLIP_HIDE_SHARE of its drawn area lies inside the clip polygon, kept when at least CLIP_KEEP_SHARE does, and in
 * between its centre decides (the 0.2.2 rule, GitHub #177). [ASSUMED] both shares.
 */
const CLIP_HIDE_SHARE = 0.25, CLIP_KEEP_SHARE = 0.5;

/**
 * World geometry of what a slot draws, into `buf.v` (grown to fit): a vertex attachment's world vertices (a mesh), else
 * a region's quad — its attachment rectangle (width × height × scale, rotated, at x / y) through the bone, corners in
 * order. Returns the number of floats written, 0 when nothing is measurable. pixi-spine keeps a bone's world transform
 * in `bone.matrix` (a PIXI Matrix, whose b / c are spine's c / b); spine-ts's a…d / worldX / worldY are read only when
 * there is no matrix — 0.2.2 read those alone, undefined on pixi-spine's bones, so no region was ever measured.
 */
function drawnVerts(slot, att, buf) {
  const n = att.worldVerticesLength | 0;
  if (n >= 2 && typeof att.computeWorldVertices === 'function') {
    if (buf.v.length < n) buf.v = new Float32Array(n);
    att.computeWorldVertices(slot, 0, n, buf.v, 0, 2);
    return n;
  }
  const b = slot.bone;
  if (att.region === undefined || !b || !Number.isFinite(att.x) || !Number.isFinite(att.y) || !(att.width > 0) || !(att.height > 0)) return 0;
  const m = b.matrix;
  const a = m ? m.a : b.a, bb = m ? m.c : b.b, c = m ? m.b : b.c, d = m ? m.d : b.d, tx = m ? m.tx : b.worldX, ty = m ? m.ty : b.worldY;
  const hw = (att.width * (Number.isFinite(att.scaleX) ? att.scaleX : 1)) / 2, hh = (att.height * (Number.isFinite(att.scaleY) ? att.scaleY : 1)) / 2;
  const rad = ((att.rotation || 0) * Math.PI) / 180, cs = Math.cos(rad), sn = Math.sin(rad);
  const v = buf.v;
  for (let q = 0; q < 4; q++) {
    const px = q === 0 || q === 3 ? -hw : hw, py = q < 2 ? -hh : hh;
    const lx = px * cs - py * sn + att.x, ly = px * sn + py * cs + att.y;
    v[q * 2] = a * lx + bb * ly + tx; v[q * 2 + 1] = c * lx + d * ly + ty;
  }
  return 8;
}

/** Twice the signed area of the polygon of `n` points `p` (flat). */
function area2(p, n) {
  let s = 0;
  for (let i = 0, j = n - 1; i < n; j = i++) s += p[j * 2] * p[i * 2 + 1] - p[i * 2] * p[j * 2 + 1];
  return s;
}

/**
 * Area of the polygon `poly` (`pn` points) inside the convex polygon `win` (`wn` points): Sutherland–Hodgman with the
 * clip polygon as the subject, so a concave one is measured exactly (the bridge edges a concave subject leaves along the
 * window's border add no area). `buf.a` / `buf.b` are scratch buffers, grown to fit (each pass at most doubles the points).
 */
function clippedArea(poly, pn, win, wn, buf) {
  const w2 = area2(win, wn);
  if (!(Math.abs(w2) > 1e-9)) return 0;
  const sg = w2 > 0 ? 1 : -1, cap = pn * 2 * 2 ** wn;
  if (buf.a.length < cap) { buf.a = new Float64Array(cap); buf.b = new Float64Array(cap); }
  let src = buf.a, dst = buf.b, m = pn;
  for (let i = 0; i < pn * 2; i++) src[i] = poly[i];
  for (let e = 0; e < wn && m >= 3; e++) {
    const ax = win[e * 2], ay = win[e * 2 + 1], k = (e + 1) % wn, ex = win[k * 2] - ax, ey = win[k * 2 + 1] - ay;
    let o = 0;
    for (let i = 0; i < m; i++) {
      const j = i + 1 < m ? i + 1 : 0;
      const px = src[i * 2], py = src[i * 2 + 1], qx = src[j * 2], qy = src[j * 2 + 1];
      const dp = sg * (ex * (py - ay) - ey * (px - ax)), dq = sg * (ex * (qy - ay) - ey * (qx - ax));
      if (dp >= 0) { dst[o++] = px; dst[o++] = py; }
      if ((dp >= 0) !== (dq >= 0)) { const t = dp / (dp - dq); dst[o++] = px + (qx - px) * t; dst[o++] = py + (qy - py) * t; }
    }
    m = o >> 1;
    const s = src; src = dst; dst = s;
  }
  return m >= 3 ? Math.abs(area2(src, m)) / 2 : 0;
}

/**
 * Does the eyelid fallback hide covered slot `slot` (drawing `att`) under the clip polygon `poly` of `pn` (≥ 3) points?
 * By the share of its drawn area inside the polygon — what the stencil would keep: each mesh triangle (a region: its
 * quad) clips the polygon — and in the middle band (CLIP_HIDE_SHARE … CLIP_KEEP_SHARE), or when no area is measurable
 * (a path, a collapsed mesh), by its centre (mesh: the mean of its vertices; region: its quad's centre).
 */
function clipHides(slot, att, buf, poly, pn) {
  const n = drawnVerts(slot, att, buf);
  if (!n) return false;
  const v = buf.v, tri = att.triangles;
  let total = 0, inside = 0;
  if ((att.worldVerticesLength | 0) < 2) { total = Math.abs(area2(v, 4)) / 2; inside = clippedArea(poly, pn, v, 4, buf); }
  else if (tri && tri.length >= 3) {
    const w = buf.w;
    for (let k = 0; k + 2 < tri.length; k += 3) {
      const i0 = tri[k] * 2, i1 = tri[k + 1] * 2, i2 = tri[k + 2] * 2;
      if (i0 + 1 >= n || i1 + 1 >= n || i2 + 1 >= n) continue;
      w[0] = v[i0]; w[1] = v[i0 + 1]; w[2] = v[i1]; w[3] = v[i1 + 1]; w[4] = v[i2]; w[5] = v[i2 + 1];
      const a = Math.abs(area2(w, 3)) / 2;
      if (!(a > 0)) continue;
      total += a;
      inside += clippedArea(poly, pn, w, 3, buf);
    }
  }
  const share = total > 1e-6 ? inside / total : NaN;
  if (share < CLIP_HIDE_SHARE) return true;
  if (share >= CLIP_KEEP_SHARE) return false;
  let cx = 0, cy = 0;
  for (let k = 0; k < n; k += 2) { cx += v[k]; cy += v[k + 1]; }
  cx /= n >> 1; cy /= n >> 1;
  return Number.isFinite(cx) && Number.isFinite(cy) && !pointInPolygon(cx, cy, poly, pn);
}

// ---- clip bounds (GitHub #542) ------------------------------------------------------------------------------------
// What a skeleton can draw, in skeleton space (pixi-spine's y-down world; rects are [x0, y0, x1, y1]): each clip, sampled
// once per skeleton data and shared by every actor built from it (the setup pose is never shown: SpineActor.update poses
// even a model frozen before its first update at its clip's first frame). render/units.js sizes a unit's
// impostor slot from the clips the unit plays — a slot sized from the first pose drawn (plus a margin) cut 野鬃's idle
// flag and 浊心斯卡蒂's head in her S3 flight, and 598 of the roster's 681 skeletons play a clip that leaves a slot sized
// that way from their idle's first frame. A clip is posed on a scratch skeleton of the same runtime (never an actor's
// own) CLIP_SAMPLE_HZ times a second, at most CLIP_SAMPLE_MAX + 1 times (a longer clip is sampled more sparsely); every
// slot that is drawn (alpha > 0) counts — a region with its whole attachment rectangle (the atlas trim only makes the
// drawn sprite smaller), a mesh with its world vertices. (Skeleton.getBounds() cannot be used: pixi-spine never computes
// the RegionAttachment offsets it reads, its sprites do not need them.) Requests are queued; `stepClipBounds(ms)`, called
// by render/app.js once per frame, samples within that time budget: the clips a unit plays take ≈ 9 ms per skeleton on
// the current roster (53 ms at most), so a model is measured a few frames after it loads, long before a crowd needs its
// impostor. [ASSUMED] the rate, the cap and the budget (a pose between two samples is covered by the box's padding,
// units.js IMP_BOX, and anything past it is cut by the atlas slot's scissor, never left behind). A record is queued only
// while an actor uses its skeleton data: when the last one is destroyed (a model swap, a battlefield torn down) its pending
// clips and its scratch skeleton are dropped — nothing holds a skeleton the Spine store let go, and nothing stale is
// measured ahead of the next scene's models —, and a later actor queues what was never measured again. A clip whose
// sampling throws is recorded as not measurable (false): units.js draws it directly while it plays, never as empty.
export const CLIP_SAMPLE_HZ = 60;
export const CLIP_SAMPLE_MAX = 48;
export const CLIP_BOUNDS_BUDGET_MS = 2.5;
const ATT_REGION = 0, ATT_MESH = 2;      // pixi-spine AttachmentType
const boundsOf = new WeakMap();          // skeleton data → { data, Skeleton, skel, rects: Map<clip, rect|null|false>, todo, job, users, failed }
const boundsQueue = [];                  // records with clips still to sample, oldest request first
const nowMs = () => (globalThis.performance ? globalThis.performance.now() : Date.now());
const emptyRect = () => [Infinity, Infinity, -Infinity, -Infinity];
const rectOk = (r) => !!r && Number.isFinite(r[0]) && Number.isFinite(r[1]) && Number.isFinite(r[2]) && Number.isFinite(r[3]) && r[0] <= r[2] && r[1] <= r[3];

/** Grow `r` by everything `skel` draws in its current pose (see "clip bounds"); `buf.v` is a scratch vertex buffer. */
function poseRect(skel, r, buf) {
  const grow = (x, y) => { if (x < r[0]) r[0] = x; if (x > r[2]) r[2] = x; if (y < r[1]) r[1] = y; if (y > r[3]) r[3] = y; };
  for (const slot of skel.drawOrder) {
    const bone = slot.bone;
    if (!bone || bone.active === false) continue;
    const att = typeof slot.getAttachment === 'function' ? slot.getAttachment() : slot.attachment;
    if (!att || (slot.color ? slot.color.a : 1) * (att.color ? att.color.a : 1) <= 0.004) continue;
    if (att.type === ATT_MESH && typeof att.computeWorldVertices === 'function') {
      const n = att.worldVerticesLength | 0;
      if (n < 2) continue;
      if (buf.v.length < n) buf.v = new Float32Array(n);
      const v = buf.v;
      att.computeWorldVertices(slot, 0, n, v, 0, 2);
      for (let k = 0; k < n; k += 2) grow(v[k], v[k + 1]);
    } else if (att.type === ATT_REGION && bone.matrix) {
      // the attachment rectangle (width × height × scale, rotated, at x / y) through the bone (a PIXI matrix)
      const m = bone.matrix;
      const hw = (att.width * att.scaleX) / 2, hh = (att.height * att.scaleY) / 2;
      const rad = (att.rotation * Math.PI) / 180, c = Math.cos(rad), s = Math.sin(rad);
      for (let q = 0; q < 4; q++) {
        const px = q === 0 || q === 3 ? -hw : hw, py = q < 2 ? -hh : hh;
        const lx = px * c - py * s + att.x, ly = px * s + py * c + att.y;
        grow(m.a * lx + m.c * ly + m.tx, m.b * lx + m.d * ly + m.ty);
      }
    }
  }
  return r;
}

/** The scratch skeleton of a bounds record (made on demand, dropped once its queued clips are sampled). */
function scratchSkeleton(rec) {
  if (rec.skel) return rec.skel;
  const Skeleton = rec.Skeleton;
  if (typeof Skeleton !== 'function' || Skeleton === Object) throw new Error('no Spine runtime');
  const skel = new Skeleton(rec.data);
  if (!Array.isArray(skel.drawOrder) || typeof skel.setToSetupPose !== 'function' || typeof skel.updateWorldTransform !== 'function') throw new Error('no Spine runtime');
  rec.skel = skel;
  return skel;
}

/** The bounds record of skeleton data `data`; `failed` when this runtime cannot be posed here (tried at once). */
function boundsRecord(data, Skeleton) {
  let rec = boundsOf.get(data);
  if (rec) return rec;
  rec = { data, Skeleton, skel: null, rects: new Map(), todo: [], job: null, users: 0, failed: false, buf: { v: new Float32Array(256) } };
  try {
    const skel = scratchSkeleton(rec);
    skel.setToSetupPose();
    skel.updateWorldTransform();
  } catch {
    rec.failed = true;
    rec.skel = null;
  }
  boundsOf.set(data, rec);
  return rec;
}

/**
 * Start sampling clip `name`: { name, anim, d, n, i, r } (posed at t = d·i/n for i = 0…n; `r` grows), or null when the
 * skeleton has no such clip.
 */
function startClip(rec, name) {
  const anim = typeof rec.data.findAnimation === 'function' ? rec.data.findAnimation(name) : null;
  if (!anim || typeof anim.apply !== 'function') return null;
  const d = Number.isFinite(anim.duration) && anim.duration > 0 ? anim.duration : 0;
  const n = d > 0 ? Math.min(CLIP_SAMPLE_MAX, Math.max(1, Math.ceil(d * CLIP_SAMPLE_HZ))) : 0;
  scratchSkeleton(rec).setToSetupPose();
  return { name, anim, d, n, i: 0, r: emptyRect() };
}

/**
 * Queue clips `names` of skeleton data `data` (pixi-spine runtime class `Skeleton`) for sampling — those neither sampled
 * nor queued yet — and return its record (`rects`, `failed`).
 */
export function requestClipBounds(data, Skeleton, names) {
  const rec = boundsRecord(data, Skeleton);
  if (rec.failed) return rec;
  let added = false;
  for (const n of names) {
    if (typeof n === 'string' && !rec.rects.has(n) && !rec.todo.includes(n) && !(rec.job && rec.job.name === n)) { rec.todo.push(n); added = true; }
  }
  if (added && !boundsQueue.includes(rec)) boundsQueue.push(rec);
  else if (!boundsQueue.includes(rec)) rec.skel = null;   // nothing to sample: no scratch skeleton kept
  return rec;
}

/**
 * One actor more (+1, SpineActor.clipBounds) or less (−1, SpineActor.destroy) measures record `rec`; with none left, the
 * record leaves the queue with its pending clips (todo and the clip in progress) and its scratch skeleton — a later actor
 * queues what was never measured again (a todo left behind would read as queued and never be measured).
 */
function useBounds(rec, delta) {
  rec.users = Math.max(0, rec.users + delta);
  if (rec.users > 0) return;
  const i = boundsQueue.indexOf(rec);
  if (i >= 0) boundsQueue.splice(i, 1);
  rec.todo.length = 0;
  rec.job = null;
  rec.skel = null;
}

/**
 * Sample queued clips for up to `budgetMs` (render/app.js calls it once per frame): pose after pose, a clip resumed on the
 * next call when the budget runs out inside it; at least one pose per call.
 * @returns {number} clips finished
 */
export function stepClipBounds(budgetMs = CLIP_BOUNDS_BUDGET_MS) {
  if (!boundsQueue.length) return 0;
  const end = nowMs() + budgetMs;
  let finished = 0, posed = 0;
  while (boundsQueue.length) {
    const rec = boundsQueue[0];
    if (!rec.job) {
      const name = rec.todo.shift();
      if (name === undefined) { boundsQueue.shift(); rec.skel = null; continue; }
      let broken = false;
      try { rec.job = startClip(rec, name); } catch { rec.job = null; broken = true; }
      // no such clip: it never plays (null); a clip that could not be set up: not measurable (false)
      if (!rec.job) { rec.rects.set(name, broken ? false : null); finished++; continue; }
    }
    const j = rec.job;
    try {
      const skel = scratchSkeleton(rec);
      while (j.i <= j.n) {
        const t = j.n ? (j.d * j.i) / j.n : 0;
        j.anim.apply(skel, t, t, false, null, 1, 0, 0);   // MixBlend.setup, MixDirection.mixIn: the clip's own pose at t
        skel.updateWorldTransform();
        poseRect(skel, j.r, rec.buf);
        j.i++;
        posed++;
        if (nowMs() >= end) break;
      }
    } catch { j.i = j.n + 1; j.broken = true; }
    if (j.i > j.n) {
      // a pose that threw: the clip is not measurable (false) — drawn directly while it plays, not taken as empty
      rec.rects.set(j.name, j.broken ? false : rectOk(j.r) ? j.r : null);
      rec.job = null;
      finished++;
    }
    if (posed && nowMs() >= end) break;
  }
  return finished;
}

/** Clips still waiting to be sampled, the one in progress included (dev / tests). */
export function pendingClipBounds() { return boundsQueue.reduce((s, r) => s + r.todo.length + (r.job ? 1 : 0), 0); }

export class SpineActor {
  /**
   * @param {any} spineData PIXI.spine skeleton data
   * @param {object} entry manifest Spine entry (anims, animations, hits, bounds, pma)
   */
  constructor(spineData, entry, opts = {}) {
    const P = globalThis.PIXI;
    // Crossfades are authored in REAL seconds; Spine's mixDuration is in clip seconds, which run at the battle rate
    // (ctx.animRate, 2× by default). This function is the conversion — without it a 0.2 s transition was 0.1 s real at
    // 2× and read as a hard cut next to the official chibi flow.
    this.rate = typeof opts.rate === 'function' ? opts.rate : () => 1;
    // A local-client *operator* model (spine/char/<id>, a version-only character) carries only generic clip names in its
    // entry (assets.js localCharSpineEntry); the skeleton is parsed now, so resolve its real roles and OnAttack times
    // before anything plays (spineRoles.js). Enemies / tokens from the client already have their table.
    if (entry && entry.local && !entry.animations) {
      const local = localSpineRoles(spineData);
      if (local) entry = { ...entry, anims: local.anims, animations: local.animations, hits: local.hits };
    }
    this.entry = entry;
    this.roles = entry.anims || {};
    this.durations = entry.animations || {};
    // Official transition table (tools/assets/spine-mixes.json through fetch-assets -> entry.mix): values are CLIP
    // seconds. `null` = this model has no official table, so the renderer keeps its own real-second fallback.
    this.mixTable = entry.mix && typeof entry.mix === 'object' ? entry.mix : null;
    // official normal-attack pacing: _maxAnimScale is the longest STRETCH (slowdown), so timeScale >= 1/maxScale;
    // models without the table keep 1 (no stretch, the renderer's previous behaviour)
    this.maxAnimScale = Math.max(1, Number(entry.pacing?.maxScale) || 1);
    // official attack pre-delay: wait this long before starting the wind-up, then compress the wind-up enough to keep
    // the strike on the event (render/units.js passes only the remaining lead; the plan does the alignment).
    this.preDelay = Math.max(0, Number(entry.pacing?.preDelay) || 0);
    this.skillPreDelays = entry.skillPreDelays || null;   // official skill-attack _preDelay by clip name
    this.skillTimeModes = entry.skillTimeModes || null;   // official skill _timeMode by clip name (1/2 = own speed)
    // official per-clip base speeds (chararts _animations.speed): a clip's timeScale is multiplied by this, and its
    // duration/window is duration / speed
    this.animationSpeeds = entry.animationSpeeds || null;
    // Official normal attacks play their wind-up Begin only on the first attack of an engagement (_onlyPlayBeginAnimWhenFirstAttack).
    this.beginOnce = opts.beginOnce === true;
    this.beginUsed = false;
    this.travelClips = opts.travelClips || null;   // { move, return } official clips for a flying move (予愿 S3)
    this.travelOn = false;
    this.takeoffClips = null;
    this.takeoffAt = null; this.takeoffEndUntil = null; this.takeoffLoopUntil = null;
    this.lastAttackAt = -Infinity;
    // Presentation accents (contact hold / pose pop / recoil) are NOT official; they are opt-in for A/B comparison.
    this.impactAccents = typeof opts.impactAccents === 'function' ? opts.impactAccents : () => opts.impactAccents === true;
    this.spine = new P.spine.Spine(spineData);
    this.spine.autoUpdate = false;
    this.names = new Set((spineData.animations || []).map((a) => a.name));
    // official chararts _animations / _mixSettings can name an Attack_Begin / Attack_Start / Attack_Pre, an
    // Attack_End or a skill slot's begin/end that the generic resolver missed. Patch the entry once so _applyRoles
    // (the skill slot / Run cycle / forms) keeps the overrides too.
    this.officialAnims = this._patchedRoles(this.entry.anims || {});
    if (this.entry.fullRoles) {
      this.officialAnims = { ...this.officialAnims, ...this._filterRoles(this.entry.fullRoles) };
    }
    this.roles = this.officialAnims;
    /**
     * Clipping attachments render as stencil masks (≈1.5 ms of GPU each per frame on tiled GPUs): such skeletons
     * are drawn through the impostor atlas while clipping is on, and clipping is switched off when too many of them
     * share a field (app.js budget) — then _eyeMaskFallback hides what a closed eyelid would cut (GitHub #177).
     */
    this.clipped = hasClipping(spineData);
    this.clipOn = true;
    this._clipHidden = new Set(); // slot indexes the eyelid fallback hid in its last pass (_eyeMaskFallback)
    if (this.clipped) {
      const sp = this.spine;
      const orig = typeof sp.createGraphics === 'function' ? sp.createGraphics.bind(sp) : null;
      if (orig) sp.createGraphics = (slot, att) => { const g = orig(slot, att); if (!this.clipOn && slot.clippingContainer) { slot.clippingContainer.mask = null; g.renderable = false; } return g; };
    }
    // defaultMix is a fallback only (every _play resolves its own mix). With an official table it is that table's
    // default (clip seconds, 0 for most models); without one the renderer keeps its real-second idle fallback.
    try { this.spine.stateData.defaultMix = this.mixTable ? (Number(this.mixTable.default) || 0) : 0.18 * this.rate(); } catch { /* ignore */ }
    this.base = 'idle';
    this.mode = 'base';           // base | attack | skillBegin | deploy | die | stun | change
    this.endClip = null;          // setForm's closing clip, played as a change clip once the clock reaches endAt,
    this.endAt = 0;               // landing in endRoles (the next form's) when given
    this.endRoles = null;
    this.skillIndex = null;       // the skill slot whose clip `skill` plays (setSkillIndex), null = the manifest's primary
    this.runMode = false;         // move on the model's own Run cycle (setRunMode)
    this.formRoles = null;        // the clip set of the form in force (setForm), over the unit's own roles
    this.skillOn = false;
    this.skillClipOnce = false;    // skillBegin: the skill's own clip plays once (a clip with no Begin / own Idle)
    this.skillEndPending = false;  // … and the skill turned off inside it: play its End clip / base when it ends
    this.skillBeginPending = false; // a skill turned on during a stun: its Begin waits for the stun to end
    this.strike = null;            // an attack-class skill's strike clip (castStrike), used in place of the attack clip
    this.attackDown = false;       // the attack's target is below: play the model's Attack_Down role (official _downAnimKey)
    this.attackUntil = 0;
    this.hold = 0;               // CONTACT_HOLD left, in clip seconds: the strike pose is held for impact
    this.holdAt = null;          // clock time the strike of a whole-clip swing lands (the hold starts there)
    this.clock = 0;
    this.current = '';
    this.frozen = false;
    this.dead = false;
    this.interval = 1;
    /**
     * Enemies (render/units.js, GitHub #58): each attack plays the attack clip once — at its own speed, faster only when
     * the attacks come quicker than the clip — and then the resting state; the sim stands the enemy for exactly that
     * clip (server/sim/ai.js attackStand). Off (operators): retain rhythm scaling, but still play each attack once.
     */
    this.clipPerAttack = false;
    this.wound = false;           // wound up for the coming attack (windUp → attack)
    this._applied = false;        // an update has posed the skeleton since its clip last changed (poseHeld)
    this._posed = false;          // the skeleton was ever posed (a model frozen before that shows its clip's first frame)
    this._appliedTint = undefined; // the tint that update put on the slots (pixi-spine applies `tint` in update)
    this._play(this._idleName(), true);
  }

  /** Enable / disable the skeleton's clipping masks. */
  setClipping(on) {
    on = !!on;
    if (!this.clipped || on === this.clipOn) return;
    this.clipOn = on;
    if (on) this._showClipHidden();   // the stencil takes over from the eyelid fallback
    for (const slot of this.spine?.skeleton?.slots || []) {
      if (!slot.clippingContainer) continue;
      slot.clippingContainer.mask = on ? slot.currentGraphics || null : null;
      // PIXI makes a released mask renderable again: the clip polygon must never draw as a white shape
      if (slot.currentGraphics) slot.currentGraphics.renderable = false;
    }
  }

  /**
   * The equipped skill (DESIGN §16 loadout, UnitInfo.skillIndex): its own Spine clip when the model has one per skill
   * index (`anims.skills`), else the primary skill's clip.
   * @param {number|undefined} index 0-based skill index
   */
  setSkillIndex(index) {
    this.skillIndex = Number.isInteger(index) ? index : null;
    this._applyRoles();
  }

  /**
   * A fast mover walks on its model's own Run cycle (`anims.run`; PR #275 by @xcdoge): 猎狗pro (moveSpeed 1.9, 行动速度很快)
   * ships Move_Loop 0.80 s next to Run_Loop 0.53 s. Composes with setSkillIndex; a model without a Run cycle is unchanged.
   */
  setRunMode(on) {
    this.runMode = !!on;
    this._applyRoles();
  }

  /** A whole-role set with every clip checked against the skeleton (an override never points at a missing clip). */
  _filterRoles(roles) {
    const out = {};
    for (const [key, v] of Object.entries(roles)) {
      if (typeof v === 'string') {
        if (this.names.has(v)) out[key] = v;
      } else if (v && typeof v === 'object' && typeof v.loop === 'string') {
        if (!this.names.has(v.loop)) continue;
        if (v.begin && !this.names.has(v.begin)) continue;
        if (v.end && !this.names.has(v.end)) continue;
        out[key] = v;
      }
    }
    return out;
  }

  /** The manifest roles with the official Attack / skill-slot begin/end overrides the skeleton actually has. */
  _patchedRoles(anims) {
    const out = { ...anims };
    const roleOverride = this.entry?.roleOverride;
    if (roleOverride && out.attack) {
      const a = { ...out.attack };
      if (roleOverride.begin && this.names.has(roleOverride.begin)) a.begin = roleOverride.begin;
      if (roleOverride.loop && this.names.has(roleOverride.loop)) a.loop = roleOverride.loop;
      if (roleOverride.end && this.names.has(roleOverride.end)) a.end = roleOverride.end;
      out.attack = a;
    }
    const tr = this.entry?.transitionRoles;
    if (tr?.attack && out.attack) {
      const a = { ...out.attack };
      if (tr.attack.begin && this.names.has(tr.attack.begin)) a.begin = tr.attack.begin;
      if (tr.attack.end && this.names.has(tr.attack.end)) a.end = tr.attack.end;
      out.attack = a;
    }
    if (tr?.skills && out.skills) {
      const skills = { ...out.skills };
      for (const [slot, patch] of Object.entries(tr.skills)) {
        const c = skills[slot];
        if (!c || !patch) continue;
        const next = { ...c };
        if (patch.begin && this.names.has(patch.begin)) next.begin = patch.begin;
        if (patch.end && this.names.has(patch.end)) next.end = patch.end;
        skills[slot] = next;
      }
      out.skills = skills;
    }
    return out;
  }

  /** The unit's own roles (the manifest's, its skill slot's clip and the Run cycle applied) under the form in force. */
  _applyRoles() {
    const anims = this.officialAnims || this.entry?.anims || {};
    const slot = Number.isInteger(this.skillIndex) ? String(this.skillIndex) : null;
    const enemySlot = slot ? this.entry?.enemySkills?.skills?.[slot] : null;
    const manifestSlot = slot ? anims.skills?.[slot] : null;
    const chosen = (enemySlot && this.has(enemySlot.loop) ? enemySlot : null)
      || (manifestSlot && this.has(manifestSlot.loop) ? manifestSlot : null);
    const clip = chosen || null;
    const primary = this.entry?.enemySkills?.skill;
    const primaryClip = primary && this.has(primary.loop) ? primary : null;
    const run = this.runMode && anims.run ? anims.run : null;
    const base = clip || primaryClip || run ? { ...anims } : anims;
    if (clip) base.skill = clip;
    else if (primaryClip) base.skill = primaryClip;
    if (run) base.move = run;
    this.baseRoles = base;
    this.roles = this.formRoles ? { ...base, ...this.formRoles } : base;
  }

  /** The unit's own roles: the manifest's with its skill slot's clip (setSkillIndex) and Run cycle — what a form ends in. */
  _baseRoles() { return this.baseRoles || this.officialAnims || this.entry?.anims || {}; }

  /**
   * Another clip set of the same skeleton — an enemy's mode (render/units.js FORMS: 掠海漂移体's 爬行模式 plays its *_02
   * clips), a 傀儡师's 替身: `roles` override the unit's own roles (null = back to them — the equipped skill's clip
   * included); `change` = a transition clip played once first (also while stunned: the pose it ends in is the one a stun
   * then holds). `end` = { clip, in, roles? } (game s): a closing clip played the same way so that it ends `in` s from
   * now, landing in `roles` — a leader's 重生 ends on its last clip while the sim still holds it, and the next form
   * starts on its own clips.
   */
  setForm(roles, change = null, end = null) {
    const anims = this._baseRoles();
    this.formRoles = roles || null;   // kept over a later skill slot (_applyRoles)
    this.roles = roles ? { ...anims, ...roles } : anims;
    this.endClip = null;
    if (this.dead) return;
    if (end && this.has(end.clip) && end.in > 0) {
      this.endClip = end.clip;
      this.endAt = this.clock + Math.max(0, end.in - this.dur(end.clip));
      this.endRoles = end.roles || null;
    }
    if (change && this.has(change)) this._change(change);
    else if (this.mode === 'base') this._play(this._baseName(), true);
    else if (this.mode === 'stun' && this.has(this.roles.stun?.loop)) this._play(this.roles.stun.loop, true);
  }

  /**
   * Re-pose on the clip set in force right after an immediate form switch (render/units.js STEALTH_FORMS: 假想敌：骨刺's
   * stealth bit; PR #365): a running attack goes on in the new set's attack clip at the same point relative to its
   * strike frame (a pending wind-up still strikes at windUntil), a stun / the resting state restarts on the new set's
   * clip without a crossfade, and the skeleton is posed at once — also while a freeze holds it (`frozen`).
   */
  syncFormPose() {
    if (this.dead) return;
    if (this.mode === 'attack') {
      const track = this.spine.state.tracks[0];
      const clip = this._attackClip();
      if (!track || !clip) return;
      const dur = this.dur(clip.loop);
      const oldHit = this._hitTime(this.current, this.dur(this.current));
      const hit = this._hitTime(clip.loop, dur);
      const start = clampN(track.trackTime + hit - oldHit, 0, dur);
      const lead = this.wound && this.windUntil != null
        ? Math.max(0, this.windUntil - this.clock) : 0;
      const ts = lead > 0 ? Math.max(0, hit - start) / lead : track.timeScale;
      const tailTs = lead > 0 ? this.windTs : ts;
      this._play(clip.loop, track.loop, { start, timeScale: ts, mix: 0 });
      this.attackUntil = this.clock + lead +
        Math.max(0, dur - (lead > 0 ? hit : start)) / tailTs;
    } else if (this.mode === 'stun') {
      const name = this.has(this.roles.stun?.loop) ? this.roles.stun.loop : this._baseName();
      this._play(name, true, { mix: 0 });
    } else if (this.mode === 'base') {
      this._play(this._baseName(), true, { mix: 0 });
    } else {
      return;
    }
    // Apply the new attachments even when normal updates are frozen.
    this.spine.update(0);
    this._posed = true;
  }

  /** Play a form's transition clip once; attacks and the resting state wait for it (mode 'change'). */
  _change(clip) {
    if (this.mode !== 'change') this.stunWanted = this.mode === 'stun';
    this.frozen = false;
    this.mode = 'change';
    this._play(clip, false, { fallback: 0.12 });
    this.changeUntil = this.clock + this._clipDur(clip);
  }

  /**
   * 结城理's S.E.E.S. 总攻击: the official `Skill_AllOutAttack_Loop` → `Skill_AllOutAttack_End` sequence on the 本体.
   * These clips exist on the Front skeleton only; the Back model returns 0 and the caller keeps its normal pose.
   * Returns the sequence's game seconds (0 when the skeleton has no all-out clip).
   */
  playAllOut() {
    if (this.dead) return 0;
    const loop = 'Skill_AllOutAttack_Loop';
    const end = 'Skill_AllOutAttack_End';
    if (!this.has(end)) return 0;
    const first = this.has(loop) ? loop : end;
    this.stunWanted = false;
    this.frozen = false;
    this.mode = 'change';
    this._play(first, false, { fallback: 0.05 });
    let dur = this._clipDur(first);
    if (first === loop) {
      this._queue(end, false, 1, undefined, 0.05);
      dur += this._clipDur(end);
    }
    this.changeUntil = this.clock + dur;
    return dur;
  }

  has(name) { return !!name && this.names.has(name); }
  dur(name) { const d = this.durations[name]; return typeof d === 'number' && d > 0 ? d : this._durFromData(name); }

  _durFromData(name) {
    try { const a = this.spine.spineData.findAnimation(name); return a && a.duration > 0 ? a.duration : 1; } catch { return 1; }
  }

  _idleName() {
    const sk = this.roles.skill;
    // [ASSUMED] UPSTREAM-MERGES §13.10: the resting clip of a held skill is its loop. Idle here is the stand-up a stun
    // used to leave behind for the rest of the skill (白面鸮 S2).
    if (this._skillLoopHeld()) return sk.loop;
    if (this.skillOn && sk && this.has(sk.idle)) return sk.idle;
    return this.has(this.roles.idle) ? this.roles.idle : (this.has('Idle') ? 'Idle' : [...this.names][0]);
  }

  _baseName() {
    if (this.base === 'move') {
      const mv = this.roles.move;
      if (mv && this.has(mv.loop)) return mv.loop;
    }
    return this._idleName();
  }

  /** A transition in REAL seconds → Spine's clip seconds at the current battle rate. */
  _mix(seconds) { return Math.max(0, Number(seconds) || 0) * Math.max(0.1, Number(this.rate()) || 1); }

  /** The official base speed of a clip (chararts _animations.speed), 1 when absent. */
  _clipSpeed(name) { return (this.animationSpeeds && this.animationSpeeds[name]) || 1; }

  /** A clip's effective duration at its official base speed, in clip seconds at 1x. */
  _clipDur(name) { return this.dur(name) / this._clipSpeed(name); }

  /** The official _timeMode of this skill attack clip (0 FROM_ATTACK_SPEED, 1 FROM_ANIMATION, 2 SPECIFIED). */
  _attackTimeMode(clip) {
    // enemy skill slots carry their own field (from the prefab ability); operators use the per-clip table
    if (this.skillOn && clip && Number.isInteger(clip.timeMode) && clip.timeMode > 0) return clip.timeMode;
    if (this.skillOn && clip && this.skillTimeModes) {
      const v = this.skillTimeModes[clip.loop];
      if (Number.isInteger(v) && v > 0) return v;
    }
    return 0;
  }

  /** The official pre-delay for this attack clip: a skill's own while its skill is on, else the normal-attack one. */
  _attackPreDelay(clip) {
    if (this.skillOn && clip && Number.isFinite(clip.preDelay) && clip.preDelay > 0) return clip.preDelay;
    if (this.skillOn && clip && this.skillPreDelays) {
      const v = this.skillPreDelays[clip.loop];
      if (Number.isFinite(v) && v > 0) return v;
    }
    return this.preDelay;
  }

  /**
   * The official mix (`from -> to`) in CLIP seconds, or null when this model has no official table. The table's
   * `default` is the fallback for every pair it does not name (0 for most models: the official client hard-cuts).
   * An attack's End clip is not in the official table; the authored pair is loop -> target, so use it for end -> target.
   */
  _officialMix(from, to) {
    const t = this.mixTable;
    if (!t) return null;
    const pairs = t.pairs || {};
    const exact = pairs[`${from}->${to}`];
    if (Number.isFinite(exact)) return exact;
    const atk = this.roles.attack;
    if (atk && atk.end && atk.loop && from === atk.end) {
      const viaLoop = pairs[`${atk.loop}->${to}`];
      if (Number.isFinite(viaLoop)) return viaLoop;
    }
    return Number.isFinite(t.default) ? t.default : 0;
  }

  /** `undefined` = official table if present, else the real-second fallback; 0 = hard cut; a number = fallback seconds. */
  _transitionMix(name, mix, fallback) {
    if (mix !== undefined) return mix === 0 ? 0 : this._mix(mix);
    const official = this._officialMix(this.current, name);
    return official !== null ? official : this._mix(fallback);
  }

  _play(name, loop, { timeScale = 1, mix, track = 0, start = 0, fallback = 0.18 } = {}) {
    if (!this.has(name)) return false;
    const st = this.spine.state;
    const e = st.setAnimation(track, name, loop);
    if (e) {
      e.timeScale = timeScale * this._clipSpeed(name);
      e.mixDuration = this._transitionMix(name, mix, fallback);
      if (start) e.trackTime = start;
    }
    this.current = name;
    this._applied = false;
    return true;
  }

  _queue(name, loop, timeScale = 1, mix, fallback = 0.06) {
    if (!this.has(name)) return false;
    const e = this.spine.state.addAnimation(0, name, loop, 0);
    if (e) { e.timeScale = timeScale * this._clipSpeed(name); e.mixDuration = this._transitionMix(name, mix, fallback); }
    this._applied = false;
    return true;
  }

  /** Resting state from the snapshot. */
  setBase(base) {
    if (this.dead) return;
    const b = base === 'move' || base === 'stun' ? base : 'idle';
    // a mode change clip plays out first; the resting state it lands in is remembered
    if (this.mode === 'change') { this.stunWanted = b === 'stun'; if (b !== 'stun') this.base = b; return; }
    if (b === 'stun') { this._enterStun(); return; }
    if (this.mode === 'stun') this._leaveStun();
    if (b === this.base && this.mode !== 'stun') return;
    this.base = b;
    if (b === 'move') this._resetAttackBegin();     // moving ends the attack engagement; the next attack leads with Begin
    if (this.mode === 'base') this._play(this._baseName(), true);
  }

  _enterStun() {
    if (this.mode === 'stun') return;
    this._resetAttackBegin();
    this.mode = 'stun';
    const s = this.roles.stun;
    if (s && this.has(s.loop)) {
      if (this.has(s.begin)) { this._play(s.begin, false); this._queue(s.loop, true); }
      else this._play(s.loop, true);
    } else {
      this.frozen = true;
    }
  }

  _leaveStun() {
    this.frozen = false;
    this.mode = 'base';
    // a skill turned on during the stun: its Begin plays now, then the loop (Begin cannot play under a stun)
    if (this.skillBeginPending && this._skillLoopHeld()) {
      this.skillBeginPending = false;
      const sk = this.roles.skill;
      this.mode = 'skillBegin';
      this._play(sk.begin, false, { fallback: 0.08 });
      this.skillBeginUntil = this.clock + this._clipDur(sk.begin);
      if (this.has(sk.loop)) this._queue(sk.loop, sk.loops !== 0);
      return;
    }
    this.skillBeginPending = false;
    this._play(this._baseName(), true);
  }

  /**
   * The attack sequence of its clip: one attack is `begin` (the wind-up) → `loop` (the swing, its strike at
   * `_hitTime`) → `end` (the recovery, played when the attack window closes). `seqDur` / `strikeSeq` are the sequence
   * seconds of its end and of the strike; without a `begin` they are the loop's own (every formula below then reads as
   * it did before the wind-up existed).
   * @param {any} clip an attack clip ({ begin, loop, end })
   */
  /** The next normal attack starts a new engagement: its official Begin plays again. */
  _resetAttackBegin() { this.beginUsed = false; this.lastAttackAt = -Infinity; }

  _attackSeq(clip, out = null) {
    const loopDur = this._clipDur(clip.loop);
    const hit = this._hitTime(clip.loop, this.dur(clip.loop), clip) / this._clipSpeed(clip.loop);
    // the wind-up is the unit's OWN attack clip's begin — a skill's own Begin is the skill's activation (setSkill), not
    // a per-attack pose, so a skill-driven attack clip (clip !== roles.attack) adds none
    const begin = clip === this.roles.attack && !(this.beginOnce && this.beginUsed) && this.has(clip.begin) ? clip.begin : null;
    const bd = begin ? this._clipDur(begin) : 0;
    const o = out || { begin: null, bd: 0, loopDur: 0, hit: 0, seqDur: 0, strikeSeq: 0 };
    o.begin = begin; o.bd = bd; o.loopDur = loopDur; o.hit = hit;
    o.seqDur = bd + loopDur; o.strikeSeq = bd + hit;
    return o;
  }

  /**
   * Start an attack at `offset` clip seconds into its sequence (spine.js `windUp` / `attack`): the wind-up `begin`
   * plays from `offset` and the `loop` is queued after it, or — an offset past the begin (a wind-up shorter than it, a
   * late attack) — the `loop` starts inside itself.
   */
  _playAttackAt(offset, ts, loop, mix, clip = null, fallback = MIX_ATTACK) {
    const c = clip || this._attackClip();
    if (!c) return;
    const { begin, bd } = this._attackSeq(c);
    const o = Math.max(0, offset);
    if (begin && o < bd) {
      this.beginUsed = true;           // the official Begin is consumed by this engagement
      this._play(begin, false, { timeScale: ts, start: o * this._clipSpeed(begin), mix, fallback });
      this._queue(c.loop, loop, ts, 0);
    } else {
      const start = bd ? o - bd : o;
      this._play(c.loop, loop, { timeScale: ts, start: start * this._clipSpeed(c.loop), mix, fallback });
    }
  }

  /**
   * The wind-up a rhythmically attacking unit should already be in (render/units.js `_predictWindUp`): the sequence's
   * clip seconds (`seqDur`, `strikeSeq`) and the timeScale its attack runs at. Null when there is nothing to predict —
   * no attack clip, no wind-up `begin` (a skill's own Begin is the skill's activation, not a per-attack pose), or dead.
   */
  attackAhead(interval) {
    if (this.dead) return null;
    const clip = this._attackClip();
    if (!clip) return null;
    const o = this._attackSeq(clip, this._ahead || (this._ahead = { begin: null, bd: 0, loopDur: 0, hit: 0, seqDur: 0, strikeSeq: 0, ts: 1 }));
    // predict a strike in any attack clip: a model with no Attack_Begin still has a pre-strike wind-up inside its
    // Attack loop (upstream winds those up too); after the first attack an official Begin is spent (bd 0) and the loop's
    // own strike is predicted instead of giving up
    if (!(o.strikeSeq > 0)) return null;
    const iv = clampN(Number.isFinite(interval) && interval > 0 ? interval : this.interval, 0.08, 8);
    o.ts = this._attackTimeMode(clip) !== 0
      ? 1
      : this.clipPerAttack
        ? clampN(o.seqDur / iv, 1 / this.maxAnimScale, 4)
        : clampN(o.seqDur / iv, 0.1, 4);
    return o;
  }

  /**
   * An attack is due in `lead` game seconds (the renderer sees it ahead in the snapshot buffer): start the attack
   * clip from its wind-up so the strike frame lands when the attack event is rendered. Returns true once started;
   * false when it is still too early (call again next frame) or there is nothing to wind up.
   */
  windUp(interval, lead, once = false) {
    if (this.dead || this.mode === 'stun' || this.mode === 'die' || this.mode === 'change' || !(lead >= 0)) return false;
    // a new engagement after a gap is the first attack again (official begin-once is per continuous attack state)
    if (!once && this.beginOnce && this.beginUsed && Number.isFinite(interval) && interval > 0
      && this.clock - this.lastAttackAt > interval * 1.6) this.beginUsed = false;
    const clip = this._attackClip();
    if (!clip) return false;
    const single = once || this.clipPerAttack;
    // in rhythm: attack() re-phases; a clip-per-attack actor starts each attack's clip anew unless already wound up for it
    const playing = this.current === clip.loop || (this.has(clip.begin) && this.current === clip.begin);
    if (this.mode === 'attack' && playing && (!this.clipPerAttack || once || this.wound)) return false;
    const { seqDur, strikeSeq } = this._attackSeq(clip);
    // a one-off cast plays at the clip's own speed (one loop per clip length), whatever the attack rhythm
    const iv = once ? seqDur : clampN(Number.isFinite(interval) && interval > 0 ? interval : this.interval, 0.08, 8);
    // FROM_ANIMATION / SPECIFIED skills play at the clip's own speed, not the attack interval.
    const locked = this._attackTimeMode(clip) !== 0;
    // official pre-delay: the wind-up waits, then compresses into the remaining lead so the strike still lands on the
    // event. Cap it at 75% of the natural window so a large pre-delay never removes the wind-up entirely.
    const tsBase = locked ? 1 : this.clipPerAttack ? clampN(seqDur / iv, 1 / this.maxAnimScale, 4) : clampN(seqDur / iv, 0.1, 4);
    const window = strikeSeq / tsBase;
    const pre = once ? 0 : Math.min(this._attackPreDelay(clip), window * 0.75);
    if (pre > 0 && lead > window - pre) return false;
    // clip per attack: its own speed, sped up only when the attacks come quicker than the clip (the sequence, begin
    // included, is one attack). A non-zero timeMode is always its own speed.
    const plan = windUpPlan(seqDur, strikeSeq, locked ? seqDur : iv, lead, locked ? 1 : this.clipPerAttack ? 1 / this.maxAnimScale : 0.1);
    if (!(strikeSeq > 0) || lead * plan.ts > strikeSeq + 1e-6) return false;
    if (!once) this.interval = iv;
    this.mode = 'attack';
    // never a flash: the window always covers at least MIN_ATTACK_TAIL (see there)
    this.attackUntil = this.clock + Math.max(MIN_ATTACK_TAIL,
      lead + (single ? Math.max(0, seqDur - strikeSeq) / plan.ts : Math.max(0.45, iv * 1.4)));
    this._playAttackAt(plan.start, plan.tsWind, !single, undefined);
    this.windTs = plan.ts;
    this.windUntil = this.clock + lead;
    // official effects that start with the cast read how far into the clip the wind-up began and how long the cast
    // still runs, in game s at the clip's own speed (render/vfx/wiring.js castStart)
    const tsOff = clampN(seqDur / iv, 1, 4);
    this.windSkip = plan.start / tsOff;
    this.windCastLeft = lead + Math.max(0, seqDur - strikeSeq) / tsOff;
    this.wound = true;
    this.lastAttackAt = this.clock;
    return true;
  }

  /**
   * An attack happened now. `interval` = seconds between attacks (game time already scaled to real); `once` = a one-off
   * cast (no rhythm): the clip plays once at its own speed from its strike frame, then the resting state.
   */
  attack(interval, once = false) {
    if (this.dead || this.mode === 'stun' || this.mode === 'die' || this.mode === 'change') return;   // a form change plays out
    if (!once) this.interval = clampN(Number.isFinite(interval) && interval > 0 ? interval : this.interval, 0.08, 8);
    // a new engagement after a gap is the first attack again
    if (!once && this.beginOnce && this.beginUsed && this.clock - this.lastAttackAt > this.interval * 1.6) this.beginUsed = false;
    const clip = this._attackClip();
    if (!clip) return;
    const { hit, seqDur, strikeSeq } = this._attackSeq(clip);
    const per = this.clipPerAttack && !once;
    // a slow operator (its attack interval outlasts the clip) plays the clip ONCE at its own speed, then goes back to
    // its resting state — stretching one swing over the whole interval read as a slow-motion slide (feedback)
    const slowOp = !once && !per && seqDur < this.interval;
    const single = once || per || slowOp;
    // FROM_ANIMATION / SPECIFIED skills play at their own speed; otherwise the clip is paced over the attack interval.
    const locked = this._attackTimeMode(clip) !== 0;
    const ts = locked ? 1 : once || slowOp ? 1 : per ? clampN(seqDur / this.interval, 1 / this.maxAnimScale, 4) : clampN(seqDur / this.interval, 0.1, 4);
    // (a clip-per-attack actor still playing the previous attack's clip was not wound up for this one)
    const playing = this.current === clip.loop || (this.has(clip.begin) && this.current === clip.begin);
    const wasAttacking = this.mode === 'attack' && playing && (!(per || slowOp) || this.wound);
    // the swing after the strike (a clip whose OnAttack frame is the loop's last gets a floor: see MIN_ATTACK_TAIL)
    const tail = Math.max(0, seqDur - strikeSeq) / ts;
    this.mode = 'attack';
    this.attackUntil = this.clock + Math.max(tail, MIN_ATTACK_TAIL);
    this.windUntil = null;
    this.wound = false;
    // every swing holds its contact pose for CONTACT_HOLD: one that starts at the strike holds now, a whole clip that
    // starts from its wind-up schedules the hold for the frame its OnAttack lands
    this.hold = 0;
    this.holdAt = null;
    const whole = per && this.interval >= seqDur;
    let atStrike = wasAttacking;
    if (!wasAttacking) {
      // not wound up (no look-ahead, e.g. a batch that arrived late): the sim already resolved the hit, so show the
      // strike frame now — unless a clip-per-attack actor's rhythm leaves room for the whole clip (interval ≥ clip):
      // then the clip plays complete from its wind-up at its own speed, the strike a little late (重犯's iron ball
      // lifts before the slam; #246 by @TsangAsuna, accepted by the owner on 2026-10-07)
      if (whole) this.attackUntil = this.clock + seqDur / ts;
      // ...and a clip with no room left after its strike starts a little earlier, so the strike frame plus the floor
      // above are what plays (never a one-frame flash)
      const from = whole ? 0 : tail < MIN_ATTACK_TAIL ? Math.max(0, seqDur - MIN_ATTACK_TAIL * ts) : strikeSeq;
      atStrike = from >= strikeSeq - 1e-6;
      this._playAttackAt(from, ts, !single, undefined);
    } else if (single) {
      const e = this.spine.state.tracks[0];
      if (e) e.timeScale = ts * this._clipSpeed(e.animation?.name);
    } else {
      const e = this.spine.state.tracks[0];
      if (e) {
        const speed = this._clipSpeed(e.animation?.name);
        e.timeScale = ts * speed;
        // Preserve operator hit-phase correction when a coarse/batched update crossed windUntil.
        // This adjusts the prepared single clip; it does not start another visual swing. Track time is in clip
        // seconds, the effective `hit`/`loopDur` are at the clip's official speed.
        if (!once && !per) {
          const rawLoop = this.dur(clip.loop);
          const t = e.trackTime % rawLoop;
          let d = hit * speed - t;
          if (d > rawLoop / 2) d -= rawLoop; else if (d < -rawLoop / 2) d += rawLoop;
          e.trackTime += d * 0.8;
        }
      }
    }
    if (this.impactAccents() && !once && atStrike) this.hold = Math.max(this.hold, this._mix(CONTACT_HOLD));
    else if (this.impactAccents() && !once && whole) this.holdAt = this.clock + strikeSeq / ts;
    this.lastAttackAt = this.clock;
    if (clip === this.roles.attack && this.beginOnce) this.beginUsed = true;
  }

  /**
   * End the attack clip at once: a displacement's 失衡 (UNBALANCE) is a state-machine switch, and the states are
   * exclusive (PRTS 状态机; 失衡期间无法…发动攻击) — the swing / wind-up it stood for does not play on while the enemy
   * slides. A strike already past its damage frame stays landed (the sim's rule); only the animation is cut. No-op
   * outside an attack. Returns true when a swing was playing.
   */
  cancelAttack() {
    const was = this.mode === 'attack';
    if (this.dead || !was) return false;
    this.mode = 'base';
    this.wound = false;
    this.windUntil = null;
    this.attackUntil = 0;
    this.holdAt = null;
    this.hold = 0;
    this.strike = null;
    this._play(this._baseName(), true, { fallback: MIX_ATTACK_END });
    return true;
  }

  /**
   * A one-off trigger clip: a trap used up by its own effect (sim fx `{ consumed: true }`, render/app.js
   * UnitView.consume) plays its ATTACK clip once from the start at its own speed as its end — 望's 棋子, 香槟炸弹, 多萝西's
   * 共振装置: the piece has no normal attack (`noAttack`, no 'atk' event), the trigger IS its attack animation (its
   * OnAttack frame is the blast). Returns the clip's length (0 with no attack clip); the view stays on it that long
   * (units.js die does not cut it with the idle a Die-less skeleton would hold).
   */
  trigger() {
    if (this.dead || this.mode === 'change') return 0;
    const a = this.roles.attack;
    if (!a || !this.has(a.loop) || a.via === 'idle') return 0;   // via 'idle' = no attack clip of its own
    const { seqDur } = this._attackSeq(a);
    this.mode = 'attack';
    this.wound = false;
    this.hold = 0;
    this.holdAt = null;
    this.attackUntil = this.clock + seqDur;
    this._playAttackAt(0, 1, false, undefined, a);
    return seqDur;
  }

  /**
   * A duration skill whose visual is the skill's OWN sustained loop (初雪/薄绿's floating stance): it has a begin or an
   * idle clip and is not driven through the attack clip, so its loop holds for the whole skill. The per-attack
   * behaviour stays upstream's (v0.1.3, community report #23): `_attackClip` returns this loop, `windUp` bails when the
   * loop has no attack frame, and a skill with its own idle attacks with the loop and rests in that idle.
   */
  _sustainedSkill() {
    const sk = this.roles.skill;
    return !!(this.skillOn && sk && sk.via !== 'attack' && (this.has(sk.begin) || this.has(sk.idle))
      && this.has(sk.loop) && !this._skillIsBuffOnly());
  }

  /**
   * Begin / loop / end, and no idle of its own: the loop is the stance for the whole skill (UPSTREAM-MERGES §13.10).
   * A distinct skill.idle (折桠 Skill_2_Idle) is the stance between attacks, so the loop stays the attack clip.
   * via:'attack' (远牙: the role is the normal attack triple) is not a skill stance.
   */
  _skillLoopHeld() {
    const sk = this.roles.skill;
    if (!this.skillOn || !sk || sk.via === 'attack') return false;
    if (sk.loops === 0) return false;   // the prefab's `_animations.loop = 0`: a one-shot clip never holds
    if (!this.has(sk.begin) || !this.has(sk.loop) || !this.has(sk.end)) return false;
    if (sk.idle && sk.idle !== sk.loop && this.has(sk.idle)) return false;
    return true;
  }

  /** Skill_3_Begin → Skill_3, Skill_Start → Skill, Skill1_Loop → Skill1. */
  _skillPrefix() {
    const sk = this.roles.skill;
    const name = (sk && (sk.begin || sk.loop)) || '';
    return String(name).replace(/_(?:Begin|Start|Loop|End|Idle)$/i, '').replace(/(?:Begin|Start|Loop|End|Idle)$/i, '');
  }

  /**
   * This skill's own strike clip, which the resolver drops when a Loop exists (anim-roles skillFamily: loop =
   * P_Loop before P_Attack). 焰影苇草 S3 is Skill_3_Attack beside Skill_3_Begin/Loop/End.
   * [ASSUMED] (UPSTREAM-MERGES §13.10): no table says which clip an atk plays during a held loop. Only a same-prefix
   * `<prefix>_Attack` (or `<prefix>_Attack_*`, not Down / Begin / End / Idle) counts — not the normal Attack and
   * not another skill's Attack_2 (塞雷娅). A loop that itself contains OnAttack is not a separate clip: `_attackClip`
   * returns the skill role so the existing per-attack scale and strikePose path plays that loop.
   */
  _skillOwnAttack() {
    const sk = this.roles.skill;
    if (!sk || /attack/i.test(sk.loop || '')) return null;
    const prefix = this._skillPrefix();
    if (!prefix) return null;
    const used = new Set([sk.begin, sk.loop, sk.end, sk.idle]);
    const head = `${prefix}_Attack`;
    const re = new RegExp(`^${prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}_Attack(?:_|$)`, 'i');
    const hits = (this.entry && this.entry.hits) || {};
    const cands = [];
    for (const n of this.names) {
      if (used.has(n) || /down/i.test(n) || /_(?:begin|start|end|idle)(?:_|$)/i.test(n)) continue;
      if (!re.test(n)) continue;
      cands.push(n);
    }
    if (!cands.length) return null;
    if (cands.includes(head)) return head;
    cands.sort();
    const withHit = cands.find((n) => Array.isArray(hits[n]) && hits[n].length);
    return withHit || cands[0];
  }

  /**
   * An attack-class skill's strike clip (`UnitView.onCast`: `anims.skills[slot]` with `strike: true`) replaces the
   * normal attack clip for the next attack. null restores the normal attack. A clip the model lacks is ignored.
   */
  castStrike(clip) {
    this.strike = clip && this.has(clip.loop) ? clip : null;
  }

  _attackClip() {
    if (this.strike) return this.strike;
    const sk = this.roles.skill;
    const mode = this.skillOn ? this.skillAttackMode?.() : null;
    if (this.skillOn && !this._skillLoopHeld()) {
      // The official downward attack clip of a skill mode (prefab _downAnimKey, e.g. 云迹 Skill_Down_2_Loop,
      // 予愿安杰莉娜 Skill_Down_2_Loop; the AnimatorHooker's Attack_Down replacement).
      if ((mode?.down || this.attackDown) && mode?.downAnimKey && this.has(mode.downAnimKey)) {
        return mode.downAnimKey === sk?.loop ? sk : { begin: null, loop: mode.downAnimKey, end: null };
      }
      if (mode?.animKey === 'Attack') {
        const a = (mode.down || this.attackDown) && this.has(this.roles.attackDown?.loop) ? this.roles.attackDown : this.roles.attack;
        if (this.has(a?.loop)) return a;
      } else if (this.has(mode?.animKey)) {
        if (mode.animKey === sk?.loop) return sk; // keep a skill's own idle / End ownership
        return { begin: null, loop: mode.animKey, end: null };
      }
      // [ASSUMED] A cosmetic skeleton missing the official clip retains its own roles (§34.31).
    }
    if (this.skillOn && sk && this.has(sk.loop) && sk.via !== 'attack' && !this._skillIsBuffOnly()) {
      if (this._skillLoopHeld()) {
        // A dedicated strike clip (焰影苇草 Skill_3_Attack) wins. Otherwise a loop that itself has OnAttack is
        // the strike: return the skill role so windUp / attack scale it and strikePose is that frame. The attack
        // end already returns to the looping loop and skips End. A loop with no OnAttack stays put — returning
        // the normal attack would stand her up (白面鸮 S2). [ASSUMED] UPSTREAM-MERGES §13.10.
        const atk = this._skillOwnAttack();
        if (atk) return { begin: null, loop: atk, end: null };
        const hits = this.entry && this.entry.hits && this.entry.hits[sk.loop];
        if (Array.isArray(hits) && hits.length) return sk;
        return null;
      }
      // Without a verified mode mapping the skill clip stays the attack clip, as before §34.31: a lone clip without
      // OnAttack is not proof of a cast (the integrator kept unverified operators unchanged, with or without the index).
      return sk;
    }
    const a = this.attackDown && this.roles.attackDown && this.has(this.roles.attackDown.loop) ? this.roles.attackDown : this.roles.attack;
    if (a && this.has(a.loop)) return a;
    return null;
  }

  // Skill loops that are pure stances (no OnAttack in the loop) are still valid attack visuals during a skill;
  // only an idle-typed skill loop is treated as buff-only (a verified mode mapping wins first, §34.31).
  _skillIsBuffOnly() {
    const sk = this.roles.skill;
    return !!sk && sk.loop === this.roles.idle;
  }

  /**
   * The running skill's own idle clip when its attacks are its loop clip (anims skill.idle ≠ skill.loop: 折桠's
   * Skill_2_Idle beside the Skill_2_Loop jump attack, 史尔特尔's Skill_3_Idle, 耀骑士临光's Skill_3_Idle …): the pose
   * between its attacks. null otherwise — no skill on, no idle clip, or the loop is that idle (蕾缪安's S2 / S3).
   */
  _skillIdle() {
    const sk = this.roles.skill;
    if (!this.skillOn || !sk || sk.idle === sk.loop || !this.has(sk.idle)) return null;
    return this._attackClip() === sk ? sk.idle : null;
  }

  _hitTime(anim, dur, role = null) {
    const hits = this.entry.hits && this.entry.hits[anim];
    if (Array.isArray(hits) && hits.length && Number.isFinite(hits[0])) return clampN(hits[0], 0, dur);
    // an ability that does not wait for the animation's OnAttack event (waitForAttackEvent = 0) has no event
    // strike: its official wind-up delay is the best known strike when the skeleton names no hit.
    if (role && role.wait === 0 && Number.isFinite(role.preDelay) && role.preDelay > 0) return clampN(role.preDelay, 0, dur);
    return dur * 0.5;
  }

  /**
   * The pose the running attack's strike frame holds (render/units.js `UnitView.boneOffset`'s `strike`): `{ anim, time }`
   * for the attack clip in force at its first OnAttack (the manifest's hits), so a shot leaves the weapon where the clip
   * fires it — whatever frame the model was last posed in (安洁莉娜's staff swings 0.3 tile a frame, an impostor refresh
   * poses it between the wind-up and the strike) — read through bonePose on a scratch skeleton, the drawn model untouched.
   * null when no attack is playing (the caller then reads the pose as drawn).
   * @returns {{ anim: any, time: number }|null}
   */
  strikePose() {
    if (this.mode !== 'attack' || this.dead) return null;
    const tr = this.spine && this.spine.state ? this.spine.state.tracks[0] : null;
    const anim = tr && tr.animation;
    if (!anim || anim.name !== this.current) return null;
    const role = this.skillOn ? this.roles.skill : this.roles.attack;
    return { anim, time: this._hitTime(anim.name, this.dur(anim.name), role?.loop === anim.name ? role : null) };
  }

  /** Skill active flag changed. */
  setSkill(on) {
    on = !!on;
    if (on === this.skillOn || this.dead) return;
    this.skillOn = on;
    const sk = this.roles.skill;
    if (this.mode === 'stun' || this.mode === 'die') {
      // a held begin/loop/end skill turned on during a stun plays its Begin when the stun ends
      if (on && this.mode === 'stun' && this._skillLoopHeld()) this.skillBeginPending = true;
      if (!on) this.skillBeginPending = false;
      return;
    }
    // a skill that ends as the unit (re)deploys — 乌尔比安's 【返回】 is a 【移动】 (sim Battle.moveRedeploy) right before
    // his S3's 'skill' off event — lets the deploy clip play out (then the plain idle) instead of cutting it with the End
    if (!on && this.mode === 'deploy') return;
    if (!on) this._resetAttackBegin();      // the next normal attack after a skill leads with Begin again
    if (on && sk) {
      this.skillEndPending = false;
      this.skillClipOnce = false;
      if (this.has(sk.begin)) {
        this.mode = 'skillBegin';
        this._play(sk.begin, false, { fallback: 0.14 });
        this.skillBeginUntil = this.clock + this._clipDur(sk.begin);
        // then the skill's own idle until an attack plays its loop (community report #23); without one, the loop
        const next = this._skillIdle() || (this.has(sk.loop) ? sk.loop : null);
        if (next) this._queue(next, sk.loops !== 0, 1, undefined, 0.08);
      } else if (!this.has(sk.idle) && this.has(sk.loop) && sk.via !== 'attack' && sk.loop !== this.roles.attack?.loop && !this._skillIsBuffOnly()) {
        // No Begin and no own Idle: the skill's clip IS its animation (德克萨斯 剑雨 — anims.skill {begin:null,
        // loop:'Skill', end:null}, the 2.17 s clip; 58 instant skills in all). Play it once for its own length. An
        // instant skill turns the flag off inside the same tick (sim skills.js fires 'skill' 1 and 0 together and only
        // holds the anim code SKILL for 0.5 s), so this window is what keeps it on screen: the actor used to fall
        // through to the base clip and show no skill animation at all (player report).
        this.mode = 'skillBegin';
        this.skillClipOnce = true;
        this._play(sk.loop, false, { fallback: 0.14 });
        this.skillBeginUntil = this.clock + Math.max(SKILL_CLIP_MIN, this._clipDur(sk.loop));
      } else if (this.mode === 'base') this._play(this._baseName(), true);
    } else if (!on && sk) {
      // an instant skill switches off while its own one-shot clip runs: let the clip finish — the state machine plays
      // its End clip (or the base) when the window ends — instead of cutting it with End / base right now
      if (this.skillClipOnce && this.clock < this.skillBeginUntil) {
        this.skillEndPending = true;
        return;
      }
      this.skillClipOnce = false;
      if (this.has(sk.end)) {
        this.mode = 'skillEnd';
        this._play(sk.end, false, { fallback: 0.14 });
        this.skillEndUntil = this.clock + this._clipDur(sk.end);
      } else {
        this.mode = 'base';
        this._play(this._baseName(), true);
      }
    }
  }

  /**
   * A skill's official takeoff transition (予愿 S2: `Skill_2_Takeoff_Begin` then `Skill_2_Takeoff_Loop`), played when
   * the takeoff fx fires after its chant. The next attack / skill end takes the actor back through its normal modes.
   */
  setTakeoff(clips) {
    if (!clips || this.dead || !this.has(clips.begin)) return;
    this.takeoffClips = clips;
    this.mode = 'takeoffBegin';
    this._play(clips.begin, false, { fallback: 0.1 });
    this.takeoffAt = this.clock + this._clipDur(clips.begin);
    this.takeoffLoopUntil = null;
    this.takeoffEndUntil = null;
  }

  /**
   * A flying move's official clip (予愿 S3: `Skill_3_Move` outbound, `Skill_3_Restart_Begin` on the way back). The
   * view keeps its tile; only the body travels. `off` returns to the skill's own loop (or the base clip when the skill
   * has ended).
   */
  setTravel(on, kind = 'move') {
    if (!this.travelClips || this.dead) return;
    if (on) {
      const clip = kind === 'return' ? this.travelClips.return : this.travelClips.move;
      if (!clip || !this.has(clip)) return;
      this.travelOn = true;
      this.mode = 'travel';
      if (kind === 'return') {
        this._play(clip, false, { fallback: 0.1 });
        if (this.has(this.travelClips.move)) this._queue(this.travelClips.move, true, 1, undefined, 0.08);
      } else this._play(clip, true, { fallback: 0.1 });
      return;
    }
    if (!this.travelOn) return;
    this.travelOn = false;
    if (!this.skillOn) { this.mode = 'base'; this._play(this._baseName(), true); return; }
    const sk = this.roles.skill;
    const next = this._skillIdle() || (this.has(sk?.loop) ? sk.loop : null);
    if (next) { this.mode = 'skill'; this._play(next, true, { fallback: 0.15 }); }
  }

  deploy(timeScale = 1) {
    if (this.dead) return;
    this._resetAttackBegin();
    const d = this.roles.deploy;
    if (this.has(d) && d !== this.roles.idle) {
      this.mode = 'deploy';
      this._play(d, false, { mix: 0, timeScale });
      this.deployAt = this.clock;
      this.deployUntil = this.clock + this._clipDur(d) / timeScale;
    }
  }

  /** Seconds into the deploy clip while it plays, else null (a model swapped mid-deploy carries it over: units.js). */
  deployElapsed() {
    return this.mode === 'deploy' ? Math.max(0, this.clock - (this.deployAt || 0)) : null;
  }

  /** The skeleton's death clip, or null. */
  dieClip() {
    const d = this.roles.die || (this.has('Die') ? 'Die' : null);
    return d && this.has(d) ? d : null;
  }

  /**
   * Play the death clip; returns its duration (0 when there is none). A skeleton without one (131 of the 135 Back
   * models, GitHub issue #25; a few idle-only summons and enemies) stops whatever looped — an attack, a skill or the idle —
   * and holds the first frame of its idle clip (frozen when it has none either) [ASSUMED look]: a dead unit never goes on attacking. A
   * knocked-out operator shows its fall with the Front model instead (render/units.js _wantsBack).
   */
  die() {
    if (this.dead) return 0;
    this._resetAttackBegin();
    this.dead = true;
    this.frozen = false;
    this.mode = 'die';
    const d = this.dieClip();
    if (d) { this._play(d, false, { fallback: 0.05 }); return this._clipDur(d); }
    const idle = this.has(this.roles.idle) ? this.roles.idle : this.has('Idle') ? 'Idle' : null;
    if (idle) this._play(idle, false, { fallback: 0.1, timeScale: 0 });
    else this.frozen = true;
    return 0;
  }

  /**
   * True while an update would draw the same pixels: a frozen model, or a dead one whose only clip — track 0, not
   * looping, not mixing — has played out (the held end of a death clip; a skeleton without one holds its idle at
   * timeScale 0). Only once an update has posed the current clip and put the current tint on the slots (pixi-spine applies
   * `tint` in update: the grey of a knocked-out operator, a hit flash). Never while a form's closing clip or a wind-up is
   * pending: those act on the clock.
   */
  poseHeld() {
    if (!this._applied || this.spine.tint !== this._appliedTint || this.endClip || this.windUntil != null) return false;
    if (this.frozen) return true;
    if (this.mode !== 'die') return false;
    const tracks = this.spine.state.tracks;
    for (let i = 1; i < tracks.length; i++) if (tracks[i]) return false;
    const e = tracks[0];
    if (!e || e.loop || e.mixingFrom) return false;
    return e.timeScale === 0 || e.trackTime >= e.animationEnd - e.animationStart;
  }

  /** Revive (redeploy after death). */
  revive() {
    this.dead = false;
    this.frozen = false;
    this._resetAttackBegin();
    this.mode = 'base';
    this.skillOn = false;
    this._play(this._baseName(), true);
  }

  update(dt) {
    this.clock += dt;
    // a whole-clip swing reached its strike frame: hold the contact pose now
    if (this.holdAt != null && this.clock >= this.holdAt) {
      this.holdAt = null;
      this.hold = Math.max(this.hold, this._mix(CONTACT_HOLD));
    }
    if (this.endClip && this.clock >= this.endAt) {
      const clip = this.endClip;
      this.endClip = null;
      if (this.endRoles) { this.formRoles = this.endRoles; this.roles = { ...this._baseRoles(), ...this.endRoles }; }
      if (!this.dead) this._change(clip);
    }
    if (this.windUntil != null && this.clock >= this.windUntil) {
      // a compressed wind-up reached its strike frame: back to the rhythm speed (attack() also does it)
      this.windUntil = null;
      const e = this.spine.state.tracks[0];
      if (e && this.mode === 'attack') e.timeScale = this.windTs * this._clipSpeed(e.animation?.name);
    }
    switch (this.mode) {
      case 'attack':
        if (this.clock > this.attackUntil) {
          this.mode = 'base';
          this.wound = false;
          // a held begin/loop/end skill: the dedicated strike (if any) returns to the looping loop; End / Idle
          // would stand the operator up between heals/attacks
          if (this._skillLoopHeld() && this.has(this.roles.skill.loop)) {
            this.strike = null;
            this._play(this.roles.skill.loop, true, { fallback: 0.15 });
            break;
          }
          const clip = this._attackClip() || this.roles.attack;
          this.strike = null;   // a strike-slot attack is over
          // a skill with its own idle: back to that idle (its end clip is for the end of the skill, setSkill(false))
          const toSkillIdle = clip === this.roles.skill && !!this._skillIdle();
          if (clip && this.has(clip.end) && !toSkillIdle) { this._play(clip.end, false, { fallback: 0.1 }); this._queue(this._baseName(), true, 1, undefined, 0.1); }
          else this._play(this._baseName(), true, { fallback: MIX_ATTACK_END });
        }
        break;
      case 'skillBegin':
        if (this.clock >= this.skillBeginUntil) {
          const sk = this.roles.skill;
          const once = this.skillClipOnce;
          const pending = this.skillEndPending;
          this.skillClipOnce = false;
          this.skillEndPending = false;
          this.mode = 'base';
          if (pending && this.has(sk?.end)) {
            // the skill switched off inside its own clip: its End clip closes it now
            this.mode = 'skillEnd';
            this._play(sk.end, false, { fallback: 0.14 });
            this.skillEndUntil = this.clock + this._clipDur(sk.end);
          } else if (once || pending || !this.has(sk?.loop)) {
            // the one-shot clip is over (or the skill has no loop clip at all): rest. A Begin clip with a queued next
            // clip (the loop, or the skill's own idle) needs no play here — it is already on the track
            this._play(this._baseName(), true);
          }
        }
        break;
      case 'takeoffBegin':
        if (this.clock >= this.takeoffAt) {
          const c = this.takeoffClips;
          if (c?.loop && this.has(c.loop)) {
            this.mode = 'takeoffLoop';
            this._play(c.loop, true, { fallback: 0.1 });
            this.takeoffLoopUntil = this.clock + this._clipDur(c.loop);
          } else { this.mode = 'base'; this._play(this._baseName(), true); }
        }
        break;
      case 'takeoffLoop':
        if (this.takeoffLoopUntil != null && this.clock >= this.takeoffLoopUntil) {
          const c = this.takeoffClips;
          if (c?.end && this.has(c.end)) {
            this.mode = 'takeoffEnd';
            this._play(c.end, false, { fallback: 0.1 });
            this.takeoffEndUntil = this.clock + this._clipDur(c.end);
          } else { this.mode = 'base'; this._play(this._baseName(), true); }
        }
        break;
      case 'takeoffEnd':
        if (this.clock >= this.takeoffEndUntil) {
          const sk = this.roles.skill;
          const next = this._skillIdle() || (this.has(sk?.loop) ? sk.loop : null);
          this.mode = next ? 'skill' : 'base';
          this._play(next || this._baseName(), true, { fallback: 0.12 });
        }
        break;
      case 'skillEnd':
        if (this.clock >= this.skillEndUntil) { this.mode = 'base'; this._play(this._baseName(), true); }
        break;
      case 'deploy':
        if (this.clock >= this.deployUntil) { this.mode = 'base'; this._play(this._baseName(), true); }
        break;
      case 'change':
        if (this.clock >= this.changeUntil) {
          this.mode = 'base';
          if (this.stunWanted) { this.stunWanted = false; this._enterStun(); } else this._play(this._baseName(), true);
        }
        break;
      default: break;
    }
    if (this.mode !== 'attack') { this.holdAt = null; this.hold = 0; }   // no stale hold outside a swing
    // frozen (a stun without a stun clip, a death without a death or idle clip): the pose holds — but a model frozen before
    // it was ever posed (built while its unit is stunned or dead) is posed once at the current clip's first frame, never
    // left in its setup pose, which no clip shows and the impostor box does not cover (GitHub #542: 隐现's Back model
    // stands 900 units to the right of its feet in the setup pose)
    // the contact frame holds for CONTACT_HOLD: the pose is frozen, the clock above still runs so the attack window
    // (and the next wind-up) stay on the sim's rhythm
    let poseDt = dt;
    if (this.hold > 0 && !this.frozen) {
      const h = Math.min(poseDt, this.hold);
      this.hold -= h;
      poseDt -= h;
    }
    if (!this.frozen || !this._posed) {
      try {
        this.spine.update(this.frozen ? 0 : poseDt);
        this._posed = true;               // (a first update that threw is tried again: no setup pose left on screen)
      } catch { /* a broken skeleton must not stop the frame */ }
    }
    // the animation state may have advanced from a queued clip (Begin -> Loop / idle): the visible clip is current
    const active = this.spine && this.spine.state && this.spine.state.tracks && this.spine.state.tracks[0];
    if (this.mode !== 'attack' && active && active.animation && typeof active.animation.name === 'string') this.current = active.animation.name;
    if (this.clipped && !this.clipOn) this._eyeMaskFallback();
    this._applied = true;
    this._appliedTint = this.spine.tint;
  }

  /**
   * The eyelids without the stencil masks (GitHub #177; PR #384 by @Convey123, re-implemented). On this roster the
   * clipping attachments are eyelids: the polygon is the eye's opening and the eyeball / eye-white meshes drawn after
   * it are clipped to it, so a closing eye (a blink, a knock-down) is hidden by the mask, not by the art. The masks
   * are off on a crowded field or below high quality (render/app.js pickClipping), and the eyeballs showed through
   * the closed lids (佩佩, 仇白, 隐德来希, 琳琅诗怀雅 …). While they are off, every slot a clip covers — walked in draw
   * order from the clipping slot to its endSlot, with the attachments in force (any skin), as pixi-spine does — is
   * hidden for the frame when the clip would cut most of it (clipHides: less than a quarter of its drawn area inside the
   * polygon, or less than half with its centre outside; GitHub #647 — 纯烬艾雅法拉's eyeballs are regions, never measured
   * before, and her lids close to a slit through their centres) [ASSUMED: all or nothing per slot, an approximation of
   * the mask's cut]. pixi-spine shows every attached slot container again on each update.
   */
  _eyeMaskFallback() {
    const sp = this.spine, skel = sp && sp.skeleton, boxes = sp && sp.slotContainers;
    if (!skel || !Array.isArray(skel.drawOrder) || !boxes) return;
    this._showClipHidden();   // undo the last pass (a pixi-spine update re-shows them anyway; a frozen one does not)
    try {
      const buf = this._clipBuf || (this._clipBuf = { v: new Float32Array(64), poly: new Float32Array(16), w: new Float32Array(6), a: new Float64Array(256), b: new Float64Array(256) });
      let pn = -1, end = null;   // pn: points of the clip in force (−1: none; < 3: degenerate, hides nothing)
      for (const slot of skel.drawOrder) {
        const att = typeof slot.getAttachment === 'function' ? slot.getAttachment() : slot.attachment;
        if (isClip(att)) {
          const n = att.worldVerticesLength | 0;
          if (buf.poly.length < n) buf.poly = new Float32Array(n);
          if (n >= 6) att.computeWorldVertices(slot, 0, n, buf.poly, 0, 2);
          pn = n >> 1;
          end = att.endSlot && att.endSlot !== slot.data ? att.endSlot : null;
          continue;
        }
        if (pn < 0) continue;
        const box = boxes[slot.data.index];
        if (pn >= 3 && att && box && clipHides(slot, att, buf, buf.poly, pn)) {
          box.visible = false;
          this._clipHidden.add(slot.data.index);
        }
        if (end && slot.data === end) { pn = -1; end = null; }
      }
    } catch { /* an unknown runtime shape must never stop the frame */ }
  }

  /** Show the slot containers the fallback hid (those still drawing an attachment). */
  _showClipHidden() {
    if (!this._clipHidden.size) return;
    const slots = this.spine?.skeleton?.slots, boxes = this.spine?.slotContainers;
    for (const i of this._clipHidden) {
      const slot = slots && slots[i];
      if (boxes && boxes[i] && slot && (typeof slot.getAttachment === 'function' ? slot.getAttachment() : slot.attachment)) boxes[i].visible = true;
    }
    this._clipHidden.clear();
  }

  /**
   * Skeleton-space bounds of clips `names` ("clip bounds" above; render/units.js _impBox): a Map name → rect (null: draws
   * nothing / no such clip; false: its sampling threw, not measurable) once every clip is sampled; null while some still
   * wait — they are queued here and render/app.js samples them (stepClipBounds); false when this runtime cannot be posed
   * off-screen (a test double). The actor counts as a user of its skeleton's record until it is destroyed.
   * @param {string[]} names
   */
  clipBounds(names) {
    const sp = this.spine;
    const data = sp && sp.spineData;
    if (!data) return false;
    let rec = boundsOf.get(data);
    if (!rec || names.some((n) => !rec.rects.has(n))) rec = requestClipBounds(data, sp.skeleton && sp.skeleton.constructor, names);
    if (rec.failed) return false;
    if (this._bounds !== rec) {
      if (this._bounds) useBounds(this._bounds, -1);
      this._bounds = rec;
      useBounds(rec, 1);
    }
    const clips = new Map();
    for (const n of names) {
      if (!rec.rects.has(n)) return null;
      clips.set(n, rec.rects.get(n));
    }
    return clips;
  }

  /**
   * PIXI texture of a named attachment of a slot of this model (null without one) — the official effect art a kit
   * attaches at runtime: 魔王's three 「微尘」 live in the slots `C_Eff_Moire_B` / `B2` / `B3` (all sharing the region
   * `C_Eff_Moire_B`), but every animation leaves those slots empty, so render/motes.js draws them itself and needs the
   * region. The texture is cached per (slot, attachment).
   * @param {string} slotName e.g. 'C_Eff_Moire_B'
   * @param {string} attachmentName e.g. 'C_Eff_Moire_B'
   * @returns {any} a PIXI Texture, or null (no such slot / attachment, no region, no PIXI)
   */
  effectTexture(slotName, attachmentName) {
    const key = `${slotName}|${attachmentName}`;
    if (this._effectTex?.has(key)) return this._effectTex.get(key);
    const out = attachmentTexture(this.spine?.spineData, slotName, attachmentName, globalThis.PIXI);
    (this._effectTex || (this._effectTex = new Map())).set(key, out);
    return out;
  }

  /** Model height in skeleton units (setup-pose bounds, else a chibi default). */
  get height() {
    const b = this.entry.bounds;
    if (b && Number.isFinite(b.height) && b.height > 20) return Math.min(b.height, 900);
    return 380;
  }

  destroy() {
    if (this._bounds) { useBounds(this._bounds, -1); this._bounds = null; }   // the last user gone: its queue entry goes
    try { this.spine.destroy({ children: true, texture: false, baseTexture: false }); } catch { /* ignore */ }
    this.spine = null;
  }
}

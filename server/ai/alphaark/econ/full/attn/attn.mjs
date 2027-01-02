// The attention economy net (T3 / T4, econ/full/attn/model.py AttnNet, exported by attn/export.py) in JS, for running it in a
// JS match outside sh_env (2026-12-07; demo/upeval_ai.mjs plays the web remake with it). Two parts, each a line-for-line port
// of stronghold-rs, which trains and evaluates the net:
//   tokens(…)   src/econ/tokens.rs Game::tokens — one global token, one per operator (board in reading order, hand,
//               overflow), one per shop slot, one per main bond, one per item card; per candidate two pointers
//   forward(…)  src/econ/attn.rs AttnNet::forward — token embeddings → pre-norm transformer → value and candidate logits
// Checked against sh_env: the forward on sh_env's SH_TOK exports, the tokens on games replayed in JS.
// SH_MAP_FEAT=1 (2026-12-15, tokens.rs map_feat): the stage (global int 6), the coming fight's field's special-tile counts
// (global int 7–11) and the special tile under each board unit (unit float 23–31), from the match's stage data (m.stageId,
// gd.stage(id), m.deployFieldOf(ps)); mapTiles / tileFeats / tileCounts were checked against `sh_env map-tiles`.
// Every int column goes through the net's `off` table, so a net exported without the 'stage' / 'tilecnt' sections ignores them.
// Weights: `<net>` (f32 LE) + `<net>.json` {"kind": "attn", d, heads, layers, dyn, off, chess_off, item_off, tensors}.
// No static Node imports: the forward pass (buildAttn + forward) is pure JS and also runs in the host browser's Worker
// (public/js/ai/modelWorker.js). The file loaders and the tokenizer below use Node only when called on the server.
export const TI = 12, TF = 32;
const NTYPE = 5, EPS = 1e-5;
const TEMP_SIZE = 5;
const FIELD_R0 = 9, FIELD_R1 = 12, FIELD_C0 = 2, FIELD_C1 = 10;
const BOSSES = ['boss_1', 'boss_2', 'boss_3', 'boss_4', 'boss_6', 'boss_7', 'boss_11', 'boss_12', 'boss_13', 'boss_17'];
const HIDDEN = ['boss_8', 'boss_9', 'boss_10', 'boss_14', 'boss_15', 'boss_16'];   // 胄 铳 管 械 茧 鳍
const FAM = { boss_8: 'boss_1', boss_9: 'boss_2', boss_10: 'boss_3', boss_14: 'boss_11', boss_15: 'boss_12', boss_16: 'boss_13' };
const LEADER_PAIRS = ['1000/25', '1100/60', '700/50', '500/50', '1030/20', '800/40', '600/30', '800/30', '1000/10', '1200/30'];
const RULE_LEVEL = [1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 5, 5, 5, 5, 5, 5];
const DIR = { UP: 1, RIGHT: 2, DOWN: 3, LEFT: 4 };

// ------------------------------------------------------------------ SH_MAP_FEAT (tokens.rs STAGES / TERRAINS / map_tiles / tile_feats / tile_counts)
/** every act3autochess_m* stage (stages.json order): the global token's int column 6 = index + 1 (0 unknown) */
export const STAGES = ['act3autochess_m01', 'act3autochess_m02', 'act3autochess_m03', 'act3autochess_m04', 'act3autochess_m05',
  'act3autochess_m06', 'act3autochess_m09', 'act3autochess_m10', 'act3autochess_m11', 'act3autochess_m12'];
/**
 * act1/act2 (covenant) stages -> the existing STAGES slot whose map they share (tokens.rs STAGE_ALIASES):
 * the first six match by terrain/special tiles (act1 m04 = act3 m04 infection; act2 m01 blower airflow = m05;
 * act2 m02 mire = m06), the remaining two (smog / deepsea, absent from the regulation stages) take the next slots in
 * battlefield order. The regulation act3autochess_m* ids are matched exactly first and are unchanged; the model keeps
 * its 10-stage 'stage' embedding (no resize). */
export const STAGE_ALIASES = Object.freeze({
  act1autochess_m01: 'act3autochess_m01',
  act1autochess_m02: 'act3autochess_m02',
  act1autochess_m03: 'act3autochess_m03',
  act1autochess_m04: 'act3autochess_m04',
  act2autochess_m01: 'act3autochess_m05',
  act2autochess_m02: 'act3autochess_m06',
  act2autochess_m03: 'act3autochess_m09',
  act2autochess_m04: 'act3autochess_m10',
});
/** special floor ids 1–6 (sim grid tile.terrain); 7 another special floor; 8 (counts only) a blower's airflow */
export const TERRAINS = ['mire', 'smog', 'deepsea', 'infection', 'speedup', 'duelGrass'];
export const TILE_OTHER = 7, TILE_AIRFLOW = 8, CNT_CAP = 15, FIELDS = ['normal', 'bossL', 'bossR'];
const TERRAIN_BY_KEY = { tile_mire: 'mire', tile_smog: 'smog', tile_deepsea: 'deepsea', tile_deepwater: 'deepsea', tile_infection: 'infection', tile_speedup: 'speedup', tile_duel_grassland: 'duelGrass' };
// grid DEFAULT_LEGEND: a glyph's tile key and terrain when the legend has no entry for it
const GLYPH_KEY = { '#': 'tile_forbidden', X: 'tile_forbidden', r: 'tile_road', R: 'tile_road', f: 'tile_floor', p: 'tile_floor', h: 'tile_wall', b: 'tile_fence_bound',
  a: 'tile_achand', A: 'tile_achand', S: 'tile_start', E: 'tile_end', I: 'tile_telin', O: 'tile_telout', m: 'tile_mire', g: 'tile_smog', d: 'tile_deepsea',
  i: 'tile_infection', z: 'tile_speedup', w: 'tile_duel_grassland' };
const GLYPH_TERRAIN = { m: 'mire', g: 'smog', d: 'deepsea', i: 'infection', z: 'speedup', w: 'duelGrass' };
const KEY_SPECIAL = { tile_start: 'start', tile_end: 'end', tile_telin: 'telin', tile_telout: 'telout' };
const GLYPH_SPECIAL = { S: 'start', E: 'end', I: 'telin', O: 'telout' };
const PLAIN_TILES = new Set(['tile_forbidden', 'tile_road', 'tile_floor', 'tile_wall', 'tile_fence_bound', 'tile_achand', 'tile_acbag', 'tile_start', 'tile_end', 'tile_telin', 'tile_telout']);
const PLAIN_SPECIAL = new Set(['start', 'end', 'telin', 'telout']);
const S_ROWS = 19, S_COLS = 21, F_R0 = 9, F_R1 = 12, F_C0 = 2, F_C1 = 10;
const OPP = { UP: 'DOWN', DOWN: 'UP', LEFT: 'RIGHT', RIGHT: 'LEFT' };
export const stageCode = (id) => {
  if (!id) return 0;
  const i = STAGES.indexOf(id);
  if (i >= 0) return i + 1;
  if (!Object.hasOwn(STAGE_ALIASES, id)) return 0;
  const j = STAGES.indexOf(STAGE_ALIASES[id]);
  return j >= 0 ? j + 1 : 0;
};
const jsNum = (v) => { const x = typeof v === 'string' ? (v.trim() === '' ? NaN : Number(v)) : (typeof v === 'number' || typeof v === 'boolean' ? Number(v) : NaN); return Number.isFinite(x) ? x : 0; };
const str = (v) => (typeof v === 'string' ? v : null);
/** board.js fieldTile / boardTileOf (deploy field 'normal' | 'bossL' | 'bossR') */
const fieldTile = (field, r, c) => (field === 'bossL' || field === 'bossR' ? [r - 7, field === 'bossR' ? 20 - c : c] : [r, c]);
const boardTileOf = (field, r, c) => (field === 'bossL' || field === 'bossR' ? [r + 7, field === 'bossR' ? 20 - c : c] : [r, c]);
/** board.js buildDeployMap without overrides (stronghold-rs board.rs build_deploy_map): the deployable board tiles of `field` */
export function deployCells(stage, field) {
  const map = new Map();
  const rows = Array.isArray(stage?.rows) ? stage.rows : null, legend = stage?.tiles && typeof stage.tiles === 'object' ? stage.tiles : null;
  for (let r = F_R0; r <= F_R1; r++) for (let c = F_C0; c <= F_C1; c++) {
    const [sr, sc] = fieldTile(field, r, c);
    const line = rows && sr >= 0 && typeof rows[sr] === 'string' ? rows[sr] : null;
    let cls = null;
    if (line != null) {
      const g = sc >= 0 ? line[sc] : undefined, t = g !== undefined && legend ? legend[g] : undefined;
      if (t) {
        const b = str(t.buildable), h = str(t.height);
        if (h === 'LOW' && (b === 'ALL' || b === 'MELEE')) cls = 'melee';
        else if ((h === 'HIGH' && (b === 'ALL' || b === 'RANGED')) || (h === 'LOW' && b === 'RANGED')) cls = 'ranged';
      }
    } else if (!stage) cls = c === 9 ? null : 'melee';
    if (cls) map.set(`${r},${c}`, cls);
  }
  for (const dv of stage?.devices || []) {
    const pos = Array.isArray(dv?.pos) ? dv.pos : null;
    if (!pos) continue;
    const pr = jsNumRaw(pos[0]), pc = jsNumRaw(pos[1]);
    if (!Number.isFinite(pr) || !Number.isFinite(pc)) continue;
    const [r, c] = boardTileOf(field, Math.trunc(pr), Math.trunc(pc));
    if (!(r >= F_R0 && r <= F_R1 && c >= F_C0 && c <= F_C1) || !Number.isInteger(pr) || !Number.isInteger(pc)) continue;
    const active = typeof dv.active === 'boolean' ? dv.active : !dv.hidden;
    if (!active) continue;
    const k = `${r},${c}`;
    if (dv.role === 'crate' || dv.role === 'mound') map.delete(k);
    else if (dv.role === 'platform') map.set(k, 'ranged');
    else if (dv.role === 'waterPlatform') map.set(k, 'melee');
  }
  return map;
}
const jsNumRaw = (v) => (typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : typeof v === 'boolean' ? Number(v) : v == null ? NaN : NaN);
const mapCache = new WeakMap();
/**
 * One stage's special tiles by stage tile (r × 21 + c), every cell from the data: the kind (1–6 the battle grid's terrain, else
 * the legend entry's `special`; 7 another special, terrain or an unknown tile key; 0 none), the active blowers' airflow ({ dir, atk:
 * [equal, vertical, opposite] }, blower_s_character[…].atk; a later blower overwrites a tile), and per deploy field (FIELDS)
 * the count of each kind 1–8 on its deployable cells. `stage` = a stages.json entry (gd.stage(id)).
 */
export function mapTiles(stage) {
  if (!stage) return null;
  let mt = mapCache.get(stage);
  if (mt) return mt;
  const n = S_ROWS * S_COLS, kind = new Uint8Array(n), flow = new Array(n).fill(null);
  const legend = stage.tiles ?? stage.legend ?? {};
  const rows = Array.isArray(stage.rows) ? stage.rows.map((x) => (Array.isArray(x) ? x.map((y) => (typeof y === 'string' ? y : '')).join('') : typeof x === 'string' ? x : '')) : [];
  const tid = (t) => { const i = t ? TERRAINS.indexOf(t) : -1; return i >= 0 ? i + 1 : 0; };
  for (let r = 0; r < S_ROWS; r++) for (let c = 0; c < S_COLS; c++) {
    const g = rows[r]?.[c];
    if (g === undefined) continue;
    const e = legend[g] && typeof legend[g] === 'object' && !Array.isArray(legend[g]) ? legend[g] : null;
    const key = (e && (str(e.tileKey) ?? str(e.key) ?? str(e.tile))) || GLYPH_KEY[g] || 'tile_floor';
    const terrain = (e && str(e.terrain)) ?? TERRAIN_BY_KEY[key] ?? GLYPH_TERRAIN[g] ?? null;
    const special = (e && str(e.special)) ?? KEY_SPECIAL[key] ?? GLYPH_SPECIAL[g] ?? null;
    kind[r * S_COLS + c] = tid(terrain) || tid(special) || (special && !PLAIN_SPECIAL.has(special) ? TILE_OTHER : 0) || (terrain ? TILE_OTHER : 0) || (PLAIN_TILES.has(key) ? 0 : TILE_OTHER);
  }
  const spBb = stage.special?.blower?.bb ?? null;
  for (const dv of stage.devices || []) {
    if (!dv || dv.role !== 'blower') continue;
    const active = typeof dv.active === 'boolean' ? dv.active : !dv.hidden;
    if (!active) continue;
    const dir = String(typeof dv.dir === 'string' ? dv.dir : 'UP').toUpperCase();
    if (!OPP[dir]) continue;
    const bb = dv.skill?.bb ?? spBb ?? {};
    const atk = ['equal', 'vertical', 'opposite'].map((rel) => jsNum(bb[`blower_s_character[${rel}].atk`]));
    for (const p of dv.rangeTiles || []) {
      if (!Array.isArray(p) || typeof p[0] !== 'number' || typeof p[1] !== 'number' || !Number.isInteger(p[0]) || !Number.isInteger(p[1])) continue;
      if (p[0] < 0 || p[0] >= S_ROWS || p[1] < 0 || p[1] >= S_COLS) continue;
      flow[p[0] * S_COLS + p[1]] = { dir, atk };
    }
  }
  const counts = FIELDS.map((field) => {
    const cnt = new Array(8).fill(0);
    for (const k of deployCells(stage, field).keys()) {
      const [r, c] = k.split(',').map(Number), [sr, sc] = fieldTile(field, r, c);
      if (sr < 0 || sr >= S_ROWS || sc < 0 || sc >= S_COLS) continue;
      const t = sr * S_COLS + sc;
      if (kind[t]) cnt[kind[t] - 1] = Math.min(255, cnt[kind[t] - 1] + 1);
      if (flow[t]) cnt[TILE_AIRFLOW - 1] = Math.min(255, cnt[TILE_AIRFLOW - 1] + 1);
    }
    return cnt;
  });
  mt = { kind, flow, counts };
  mapCache.set(stage, mt);
  return mt;
}
/** unit float columns 23–31 (index 0 = column 23) of an operator on board tile (r, c) facing `dir`, deployed on `field`: 23–29
 * the kind one-hot (column 22 + kind), 30 airflow, 31 its ATK change for the facing (RIGHT when none) */
export function tileFeats(mt, field, r, c, dir) {
  const out = new Array(9).fill(0);
  if (!mt) return out;
  const [sr, sc] = fieldTile(field, r, c);
  if (sr < 0 || sr >= S_ROWS || sc < 0 || sc >= S_COLS) return out;
  const k = sr * S_COLS + sc, t = mt.kind[k];
  if (t > 0) out[t - 1] = 1;
  const f = mt.flow[k];
  if (f) {
    const ud = DIR[dir] ? dir : 'RIGHT';   // the battle's default facing
    out[7] = 1; out[8] = ud === f.dir ? f.atk[0] : ud === OPP[f.dir] ? f.atk[2] : f.atk[1];
  }
  return out;
}
/** global int columns 7–11 for `field`: every kind 1–8 with deployable cells there, in kind order, (kind − 1) × CNT_CAP + min(n, CNT_CAP) */
export function tileCounts(mt, field) {
  const out = [0, 0, 0, 0, 0];
  if (!mt) return out;
  const cnt = mt.counts[Math.max(0, FIELDS.indexOf(field))];
  let j = 0;
  for (let k = 0; k < 8 && j < 5; k++) if (cnt[k] > 0) out[j++] = k * CNT_CAP + Math.min(cnt[k], CNT_CAP);
  return out;
}

export function isAttn(path) {
  try { return JSON.parse(process.getBuiltinModule('node:fs').readFileSync(path + '.json', 'utf8')).kind === 'attn'; } catch { return false; }
}

// ------------------------------------------------------------------ numerics (as attn.rs)
const f32 = Math.fround;
/** the f16 rounding the training samples went through (tf.f16, cd.f16): the net sees the inputs it was trained on */
const h16 = typeof Math.f16round === 'function' ? Math.f16round : (() => {
  const F = new Float32Array(1), U = new Uint32Array(F.buffer);
  return (x) => {             // round to nearest even at f16 precision (normals, subnormals, overflow → ±inf)
    if (!Number.isFinite(x) || x === 0) return x;
    const a = Math.abs(x);
    if (a >= 65520) return x > 0 ? Infinity : -Infinity;
    if (a < 6.103515625e-5) { const q = 5.960464477539063e-8; return Math.sign(x) * Math.round(a / q) * q; }   // subnormal: even rounding via Math.round is half-up; ties are vanishingly rare here
    F[0] = x; const u = U[0], lsb = (u >>> 13) & 1, rest = u & 0x1fff;
    let v = u & ~0x1fff; if (rest > 0x1000 || (rest === 0x1000 && lsb)) v += 0x2000;
    U[0] = v >>> 0; return F[0];
  };
})();
const symlog = (x) => f32(Math.sign(x) * Math.log1p(Math.abs(x)));
/** 0.5 x (1 + erf(x / √2)), erf by Abramowitz–Stegun 7.1.28 (attn.rs gelu) */
function gelu(x) {
  const z = Math.abs(x * Math.SQRT1_2);
  const p = 1 + z * (0.0705230784 + z * (0.0422820123 + z * (0.0092705272 + z * (0.0001520143 + z * (0.0002765672 + z * 0.0000430638)))));
  const p2 = p * p, p4 = p2 * p2, p8 = p4 * p4, p16 = p8 * p8;
  const e = 1 - 1 / p16;
  return 0.5 * x * (1 + (x < 0 ? -e : e));
}

/**
 * Pack a linear layer's weights [o, i] row-major into 8-output panels: Wp[(b · i + k) · 8 + lane], and pad the bias to
 * the same 8-lane panels. `lin` then reads one contiguous 8-float weight vector per input k and keeps 8 independent
 * accumulators in order k = 0…i−1 per output — the exact same per-output f64 addition order as the naive triple loop,
 * so every stored f32 is bit-identical, while the loop runs several outputs at once from cache-hot data.
 */
function packLin(L) {
  if (L.Wp) return L;
  const { W, b, i, o } = L, nb = (o + 7) >> 3, Wp = new Float32Array(nb * 8 * i), Bp = new Float32Array(nb * 8);
  for (let j = 0; j < o; j++) {
    const wo = j * i, blk = j >> 3, lane = j & 7;
    if (b) Bp[blk * 8 + lane] = b[j];
    let p = blk * 8 * i + lane;
    for (let k = 0; k < i; k++, p += 8) Wp[p] = W[wo + k];
  }
  L.Wp = Wp; L.Bp = Bp; L.nb = nb;
  return L;
}
/** y (n × o) = x (n × i) Wᵀ + b, W stored [o, i] row-major; writes into dst at dOff with row stride dStride */
function lin(L, x, xOff, n, dst, dOff, dStride) {
  if (!L.Wp) packLin(L);
  const { Wp, Bp, i, o, nb } = L;
  for (let r = 0; r < n; r++) {
    const xo = xOff + r * i, yo = dOff + r * dStride;
    for (let b = 0; b < nb; b++) {
      const bo = b * 8, w0 = b * 8 * i;
      let s0 = Bp[bo], s1 = Bp[bo + 1], s2 = Bp[bo + 2], s3 = Bp[bo + 3];
      let s4 = Bp[bo + 4], s5 = Bp[bo + 5], s6 = Bp[bo + 6], s7 = Bp[bo + 7];
      const k4 = i - 3;
      let k = 0, p = w0, q = xo;
      for (; k < k4; k += 4, p += 32, q += 4) {
        let xv = x[q];     s0 += Wp[p] * xv;     s1 += Wp[p + 1] * xv; s2 += Wp[p + 2] * xv; s3 += Wp[p + 3] * xv;
        s4 += Wp[p + 4] * xv; s5 += Wp[p + 5] * xv; s6 += Wp[p + 6] * xv; s7 += Wp[p + 7] * xv;
        xv = x[q + 1];     s0 += Wp[p + 8] * xv;  s1 += Wp[p + 9] * xv;  s2 += Wp[p + 10] * xv; s3 += Wp[p + 11] * xv;
        s4 += Wp[p + 12] * xv; s5 += Wp[p + 13] * xv; s6 += Wp[p + 14] * xv; s7 += Wp[p + 15] * xv;
        xv = x[q + 2];     s0 += Wp[p + 16] * xv; s1 += Wp[p + 17] * xv; s2 += Wp[p + 18] * xv; s3 += Wp[p + 19] * xv;
        s4 += Wp[p + 20] * xv; s5 += Wp[p + 21] * xv; s6 += Wp[p + 22] * xv; s7 += Wp[p + 23] * xv;
        xv = x[q + 3];     s0 += Wp[p + 24] * xv; s1 += Wp[p + 25] * xv; s2 += Wp[p + 26] * xv; s3 += Wp[p + 27] * xv;
        s4 += Wp[p + 28] * xv; s5 += Wp[p + 29] * xv; s6 += Wp[p + 30] * xv; s7 += Wp[p + 31] * xv;
      }
      for (; k < i; k++, p += 8, q++) {
        const xv = x[q];
        s0 += Wp[p] * xv; s1 += Wp[p + 1] * xv; s2 += Wp[p + 2] * xv; s3 += Wp[p + 3] * xv;
        s4 += Wp[p + 4] * xv; s5 += Wp[p + 5] * xv; s6 += Wp[p + 6] * xv; s7 += Wp[p + 7] * xv;
      }
      const j = bo;
      if (j + 8 <= o) {
        dst[yo + j] = s0; dst[yo + j + 1] = s1; dst[yo + j + 2] = s2; dst[yo + j + 3] = s3;
        dst[yo + j + 4] = s4; dst[yo + j + 5] = s5; dst[yo + j + 6] = s6; dst[yo + j + 7] = s7;
      } else {
        const e = o - j;
        if (e > 0) dst[yo + j] = s0; if (e > 1) dst[yo + j + 1] = s1; if (e > 2) dst[yo + j + 2] = s2; if (e > 3) dst[yo + j + 3] = s3;
        if (e > 4) dst[yo + j + 4] = s4; if (e > 5) dst[yo + j + 5] = s5; if (e > 6) dst[yo + j + 6] = s6;
      }
    }
  }
}
/** layer norm; writes dst at dOff (may be the same buffer as x at xOff) */
function ln(L, x, xOff, n, dst, dOff) {
  const d = L.w.length, w = L.w, b = L.b;
  for (let r = 0; r < n; r++) {
    const o = xOff + r * d, y = dOff + r * d; let m = 0; for (let k = 0; k < d; k++) m += x[o + k]; m /= d;
    let v = 0; for (let k = 0; k < d; k++) { const t = x[o + k] - m; v += t * t; } v /= d;
    const s = 1 / Math.sqrt(v + EPS);
    for (let k = 0; k < d; k++) dst[y + k] = (x[o + k] - m) * s * w[k] + b[k];
  }
}
/**
 * multi-head attention of q (nq × d, projected, row stride qs) over k, v (nk × d, projected, row stride ks/vs).
 * `o` (nq × d, zeroed here) receives the sum; `s` is a Float64Array(nk) scratch.
 */
function mha(q, qs, qOff, k, ks, kOff, v, vs, vOff, nq, nk, d, heads, o, s) {
  const hd = d / heads, sc = 1 / Math.sqrt(hd);
  o.fill(0, 0, nq * d);
  for (let h = 0; h < heads; h++) {
    const ho = h * hd;
    for (let i = 0; i < nq; i++) {
      const qo = qOff + i * qs + ho, oo = i * d + ho; let mx = -Infinity;
      for (let j = 0; j < nk; j++) { const ko = kOff + j * ks + ho; let a = 0; for (let t = 0; t < hd; t++) a += q[qo + t] * k[ko + t]; a *= sc; s[j] = a; if (a > mx) mx = a; }
      let z = 0; for (let j = 0; j < nk; j++) { const e = Math.exp(s[j] - mx); s[j] = e; z += e; }
      for (let j = 0; j < nk; j++) { const p = s[j] / z, vo = vOff + j * vs + ho; for (let t = 0; t < hd; t++) o[oo + t] += p * v[vo + t]; }
    }
  }
}
/** reusable per-net scratch buffers (grown as needed); never returned to callers */
const SCRATCH = new WeakMap();
const grow = (s, key, n) => { const cur = s[key]; if (!cur || cur.length < n) s[key] = new Float32Array(n); return s[key]; };
const growF64 = (s, key, n) => { const cur = s[key]; if (!cur || cur.length < n) s[key] = new Float64Array(n); return s[key]; };
const scratchFor = (net) => { let s = SCRATCH.get(net); if (!s) { s = {}; SCRATCH.set(net, s); } return s; };

// ------------------------------------------------------------------ the net
/**
 * Build the net from its JSON spec and the packed float32 weights (`spec.tensors` in file order) — the same code the
 * server's loadAttn runs and the host browser's Worker runs on the served bytes.
 */
export function buildAttn(spec, f, path = '') {
  if (!spec || spec.kind !== 'attn') throw new Error(`${path || 'attn'}: not an attention net`);
  const T = {}; let off = 0;
  for (const [name, shape] of spec.tensors) { const n = Math.max(1, shape.reduce((a, b) => a * b, 1)); T[name] = { shape, d: f.subarray(off, off + n) }; off += n; }
  if (off !== f.length) throw new Error(`${path}: attn net size mismatch ${off} vs ${f.length}`);
  const g = (n) => { if (!T[n]) throw new Error(`attn net: no tensor ${n}`); return T[n]; };
  const L = (n) => { const w = g(`${n}.weight`); return packLin({ W: w.d, b: T[`${n}.bias`]?.d || null, o: w.shape[0], i: w.shape[1] }); };
  const N = (n) => ({ w: g(`${n}.weight`).d, b: g(`${n}.bias`).d });
  const d = spec.d;
  const xw = g('xattn.in_proj_weight').d, xb = g('xattn.in_proj_bias').d;
  const xpart = (p) => packLin({ W: xw.subarray(p * d * d, (p + 1) * d * d), b: xb.subarray(p * d, (p + 1) * d), o: d, i: d });
  const layers = [];
  for (let l = 0; l < spec.layers; l++) {
    const p = `enc.layers.${l}`, w = g(`${p}.self_attn.in_proj_weight`);
    layers.push({ ln1: N(`${p}.norm1`), qkv: packLin({ W: w.d, b: g(`${p}.self_attn.in_proj_bias`).d, o: w.shape[0], i: w.shape[1] }), out: L(`${p}.self_attn.out_proj`),
      ln2: N(`${p}.norm2`), f1: L(`${p}.linear1`), f2: L(`${p}.linear2`) });
  }
  return {
    path, spec, d, heads: spec.heads, dynW: spec.dyn, off: spec.off, chessOff: spec.chess_off, itemOff: spec.item_off,
    emb: g('emb.weight').d, temb: g('temb.weight').d, fproj: L('fproj'), layers, ln: N('ln'), v1: L('vhead.0'), v2: L('vhead.2'),
    ctemb: g('ctemb.weight').d, yemb: g('yemb.weight').d, la: L('la'), lb: L('lb'), li: L('li'), ldyn: L('ldyn'),
    q1: L('qmlp.0'), q2: L('qmlp.2'), qln: N('qln'), xq: xpart(0), xk: xpart(1), xv: xpart(2), xout: L('xattn.out_proj'),
    oln: N('out.0'), o1: L('out.1'), o2: L('out.3'),
    pool: T['pool_emb.weight']?.d || null,   // SH_POOL_FEAT's input (a co-op net; its teammate pathway tm_* is not run here: solo games have no teammates)
  };
}

/** Load a net from `<path>` (weights) and `<path>.json` (spec) — Node only. */
export function loadAttn(path) {
  const fs = process.getBuiltinModule('node:fs');
  const spec = JSON.parse(fs.readFileSync(path + '.json', 'utf8'));
  const buf = fs.readFileSync(path);
  return buildAttn(spec, new Float32Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength)), path);
}

/**
 * { logits: Float32Array(K), value } for one decision: tokens (`ti` n × TI ints, `tf` n × TF floats), per candidate two
 * pointers (`ptr` K × 2, −1 none) and the candidates ({t, A, B, I, Y, dyn} as cands.mjs makes them); `tp` (SH_POOL_FEAT, the
 * tokenizer's `tp`): the pool-copies input per token, read by a net with pool_emb.
 */
export function forward(net, ti, tf, ptr, cands, tp = null) {
  const { d } = net, n = ti.length / TI, sc = scratchFor(net);
  // Every intermediate lives in a reusable per-net scratch buffer (grown on demand); only the returned logits are fresh.
  const x = grow(sc, 'x', n * d), fin = grow(sc, 'fin', n * NTYPE * TF), fp = grow(sc, 'fp', n * d);
  const y = grow(sc, 'y', n * d), qkv = grow(sc, 'qkv', n * 3 * d), mo = grow(sc, 'mo', n * d), z = grow(sc, 'z', n * net.layers[0].f1.o);
  // ---- token embeddings
  x.fill(0, 0, n * d); fin.fill(0, 0, n * NTYPE * TF);
  for (let t = 0; t < n; t++) {
    const ty = Math.min(NTYPE - 1, ti[t * TI]), xo = t * d;
    for (let k = 0; k < d; k++) x[xo + k] += net.temb[ty * d + k];
    for (let c = 0; c < TI; c++) {
      const o = net.off[ty][c], v = ti[t * TI + c];
      if (o >= 0 && v > 0) { const eo = (o + v) * d; for (let k = 0; k < d; k++) x[xo + k] += net.emb[eo + k]; }
    }
    const fo = t * NTYPE * TF + ty * TF;
    for (let k = 0; k < TF; k++) fin[fo + k] = symlog(h16(tf[t * TF + k]));
  }
  lin(net.fproj, fin, 0, n, fp, 0, d);
  for (let k = 0; k < n * d; k++) x[k] += fp[k];
  if (net.pool && tp) for (let t = 0; t < n; t++) {   // SH_POOL_FEAT: p_t · pool_emb[type]
    const v = h16(tp[t]), ty = Math.min(NTYPE - 1, ti[t * TI]);
    if (v) for (let k = 0; k < d; k++) x[t * d + k] += v * net.pool[ty * d + k];
  }
  // ---- encoder (pre-norm)
  for (const l of net.layers) {
    ln(l.ln1, x, 0, n, y, 0);
    lin(l.qkv, y, 0, n, qkv, 0, 3 * d);
    mha(qkv, 3 * d, 0, qkv, 3 * d, d, qkv, 3 * d, 2 * d, n, n, d, net.heads, mo, growF64(sc, 'attS', n));
    lin(l.out, mo, 0, n, y, 0, d);
    for (let k = 0; k < n * d; k++) x[k] += y[k];
    ln(l.ln2, x, 0, n, y, 0);
    lin(l.f1, y, 0, n, z, 0, l.f1.o);
    for (let k = 0, zn = n * l.f1.o; k < zn; k++) z[k] = gelu(z[k]);
    lin(l.f2, z, 0, n, y, 0, d);
    for (let k = 0; k < n * d; k++) x[k] += y[k];
  }
  ln(net.ln, x, 0, n, x, 0);   // h in place (x is not read again as the residual stream)
  const h = x;
  // ---- value: global ⊕ mean of the units ⊕ units / 10
  const vin = grow(sc, 'vin', 2 * d + 1); vin.fill(0, 0, 2 * d + 1);
  for (let k = 0; k < d; k++) vin[k] = h[k];
  let nu = 0;
  for (let t = 0; t < n; t++) if (ti[t * TI] === 1) { nu++; for (let k = 0; k < d; k++) vin[d + k] += h[t * d + k]; }
  if (nu) for (let k = 0; k < d; k++) vin[d + k] /= nu;
  vin[2 * d] = nu / 10;
  const vh = grow(sc, 'vh', net.v1.o);
  lin(net.v1, vin, 0, 1, vh, 0, net.v1.o);
  for (let k = 0; k < net.v1.o; k++) vh[k] = gelu(vh[k]);
  const v2 = grow(sc, 'v2', 1);
  lin(net.v2, vh, 0, 1, v2, 0, 1);
  const value = v2[0];
  // ---- candidates
  const K = cands.length;
  if (!K) return { logits: new Float32Array(0), value };
  const dw = net.dynW;
  const ea = grow(sc, 'ea', K * d), eb = grow(sc, 'eb', K * d), ei = grow(sc, 'ei', K * d), dy = grow(sc, 'dy', K * dw);
  // erow: copy one embedding row when v > 0 (the buffers are zeroed once per call below)
  const eaN = K * d, ebN = K * d, eiN = K * d;
  ea.fill(0, 0, eaN); eb.fill(0, 0, ebN); ei.fill(0, 0, eiN);
  for (let j = 0; j < K; j++) {
    const c = cands[j], jd = j * d;
    const va = c.A || 0, vb = c.B || 0, vi = c.I || 0;
    if (va > 0) { const eo = (net.chessOff + va) * d; for (let k = 0; k < d; k++) ea[jd + k] = net.emb[eo + k]; }
    if (vb > 0) { const eo = (net.chessOff + vb) * d; for (let k = 0; k < d; k++) eb[jd + k] = net.emb[eo + k]; }
    if (vi > 0) { const eo = (net.itemOff + vi) * d; for (let k = 0; k < d; k++) ei[jd + k] = net.emb[eo + k]; }
    if (c.dyn.length < dw) throw new Error(`the candidates carry ${c.dyn.length} dyn features, the net reads ${dw} (ECON_MORPHFEAT=1?)`);
    const yo = j * dw;
    for (let k = 0; k < dw; k++) dy[yo + k] = symlog(h16(c.dyn[k]));
  }
  const q0 = grow(sc, 'q0', K * d), tb = grow(sc, 'tb', K * d), tii = grow(sc, 'tii', K * d), td = grow(sc, 'td', K * d);
  lin(net.la, ea, 0, K, q0, 0, d); lin(net.lb, eb, 0, K, tb, 0, d); lin(net.li, ei, 0, K, tii, 0, d); lin(net.ldyn, dy, 0, K, td, 0, d);
  const qin = grow(sc, 'qin', K * 4 * d); qin.fill(0, 0, K * 4 * d);
  for (let j = 0; j < K; j++) {
    const c = cands[j], r = j * 4 * d, jd = j * d;
    const ct = c.t * d, ye = (c.Y || 0) * d;
    for (let k = 0; k < d; k++) qin[r + k] = q0[jd + k] + tb[jd + k] + tii[jd + k] + td[jd + k] + net.ctemb[ct + k] + net.yemb[ye + k];
    for (let s = 0; s < 2; s++) {
      const p = ptr[j][s];
      if (p >= 0) { const po = p * d, dst = r + (1 + s) * d; for (let k = 0; k < d; k++) qin[dst + k] = h[po + k]; }
    }
    const o3 = r + 3 * d;
    for (let k = 0; k < d; k++) qin[o3 + k] = h[k];
  }
  const q1 = grow(sc, 'q1', K * net.q1.o);
  lin(net.q1, qin, 0, K, q1, 0, net.q1.o);
  for (let k = 0, qn = K * net.q1.o; k < qn; k++) q1[k] = gelu(q1[k]);
  const qpre = grow(sc, 'qpre', K * d), q = grow(sc, 'q', K * d);
  lin(net.q2, q1, 0, K, qpre, 0, d);
  ln(net.qln, qpre, 0, K, q, 0);
  const xq = grow(sc, 'xq', K * d), xk = grow(sc, 'xk', n * d), xv = grow(sc, 'xv', n * d), xmo = grow(sc, 'xmo', K * d), xa = grow(sc, 'xa', K * d);
  lin(net.xq, q, 0, K, xq, 0, d);
  lin(net.xk, h, 0, n, xk, 0, d);
  lin(net.xv, h, 0, n, xv, 0, d);
  mha(xq, d, 0, xk, d, 0, xv, d, 0, K, n, d, net.heads, xmo, growF64(sc, 'attS', n));
  lin(net.xout, xmo, 0, K, xa, 0, d);
  for (let k = 0; k < K * d; k++) q[k] += xa[k];
  const o1 = grow(sc, 'o1', K * net.o1.o);
  ln(net.oln, q, 0, K, q, 0);
  lin(net.o1, q, 0, K, o1, 0, net.o1.o);
  for (let k = 0, on = K * net.o1.o; k < on; k++) o1[k] = gelu(o1[k]);
  const logits = new Float32Array(K);
  lin(net.o2, o1, 0, K, logits, 0, 1);
  return { logits, value };
}

// ------------------------------------------------------------------ tokens (tokens.rs)
/**
 * makeTokenizer({ REPO, C }) → tokens(m, ps, ctx, st, phase, score, cands) = { ti: Int16Array, tf: Float32Array, ptr: [[a, b]…] }.
 * C = econ/full/cands.mjs (BONDS, vocab, tabLg), V its vocab (default C.vocab(), cached once the caller has built it); `st` the prep's counters {refreshes, buys, sells, steps}; `score` the prep's
 * last lineup score {total, dmg, surv, pen} (as encodeExtra takes it) or null.
 */
export async function makeTokenizer({ REPO, C, V: V0 = null }) {
  const { pathToFileURL } = await import('node:url');
  const { grantedBondsByMorph } = await import(pathToFileURL(`${REPO}/shared/plugins/rules.js`).href);
  const { boardOrder } = await import(pathToFileURL(`${REPO}/server/match/board.js`).href);
  const NP = await import(pathToFileURL(`${REPO}/server/match/nationalPlan.js`).href);
  const BONDS = C.BONDS, BI = new Map(BONDS.map((b, i) => [b, i]));
  const bondCode = (b) => (BI.has(b) ? BI.get(b) + 1 : 0);
  const z = (x) => (Number.isFinite(x) ? x : 0);
  const tabKey = (ps, gd, id) => { if (!id.includes('_diy')) return id; const rec = gd.chess(id); return `diy:${rec?.tier}:${ps.diyPickOf?.(id)?.charId || rec?.charId}:${gd.isGolden(id) ? 1 : 0}`; };
  const pieceBonds = (gd, p) => [...new Set([...(gd.chess(p.id)?.bonds || []), ...grantedBondsByMorph([...(p.items || [])], (id) => gd.item(id))])];

  return function tokens(m, ps, ctx, st, phase, score, cands) {
    const gd = ps.gd || m.gd, V = V0 || C.vocab();   // C.vocab(data) caches: the caller has built it by now
    // National plan features (act2): set by pickBand (botAlphaArk / teacher); only compute when the env asks for it,
    // so regulation models whose new columns stay zero keep reacting to their old inputs unchanged.
    let plan = ps._natPlan || null;
    if (!plan && process.env.ECON_NAT_PLAN === '1' && NP.nationalPlanData(gd)) plan = NP.ensureNationalPlan(m, ps);
    const ti = [], tf = [];
    const push = () => { const t = ti.length / TI; for (let k = 0; k < TI; k++) ti.push(0); for (let k = 0; k < TF; k++) tf.push(0); return [t * TI, t * TF, t]; };
    const setF = (of, arr) => { for (let k = 0; k < arr.length; k++) tf[of + k] = arr[k]; };
    const pieces = ps.allChess();
    const normal = new Map(), elite = new Set(); let healers = 0;
    for (const p of pieces) {
      const b = gd.baseIdOf(p.id);
      if (gd.isGolden(p.id)) elite.add(b); else normal.set(b, (normal.get(b) || 0) + 1);
      if (gd.chess(p.id)?.profession === 'MEDIC') healers++;
    }
    const nrm = (b) => normal.get(b) || 0;
    // ECON_MERGE_FEAT (stronghold-rs tokens.rs): an equippable 拟态物质-like item (整备区 or the equipment row; the overflow too
    // unless SH_ITEM_ROW) and the bases it would complete a merge for
    const MERGE_FEAT = process.env.ECON_MERGE_FEAT === '1';
    const MAP_FEAT = process.env.SH_MAP_FEAT === '1';   // the stage + the special tile under each board unit (tokens.rs map_feat)
    // SH_MAP_FEAT: the stage's special tiles on the field of the coming fight (Match.deployFieldOf: 'bossL' in the leader rounds);
    // m.mapFeatUnknown = true (a caller that does not know the map) → stage 0 and no tile inputs
    const stageId = MAP_FEAT && !m.mapFeatUnknown ? m.stageId : null;
    const mapT = stageId ? mapTiles(gd.stage?.(stageId) ?? m.stage) : null;
    const field = mapT ? (typeof m.deployFieldOf === 'function' ? m.deployFieldOf(ps) : 'normal') : 'normal';
    const isMimic = (id) => (gd.item(id)?.buffs || []).some((x) => x && x.key === 'use_equip_reward_same_tier');
    const mimicUids = MERGE_FEAT ? [...ps.hand.filter((p) => p && p.kind === 'item' && isMimic(p.id)),
      ...ps.temp.filter((p, i) => p && p.kind === 'item' && (i < TEMP_SIZE || process.env.SH_ITEM_ROW !== '1') && isMimic(p.id))].map((p) => p.uid) : [];
    const mergeByMimic = (b) => mimicUids.length > 0 && nrm(b) >= 2 && nrm(b) + 1 >= gd.mergeCount(b);
    const anyMimicMerge = mimicUids.length > 0 && [...normal.keys()].some(mergeByMimic);
    const boardBases = new Map();
    for (const [, p] of ps.board.entries()) if (p && p.kind === 'chess') { const b = gd.baseIdOf(p.id); boardBases.set(b, (boardBases.get(b) || 0) + 1); }
    const handFree = ps.hand.filter((x) => x == null).length;
    const r = m.round;
    const banned = new Set(m.bannedChess || []);
    // ---- global
    {
      const [oi, of] = push();
      ti[oi] = 0;
      const fam = m.bossId ? (FAM[m.bossId] || m.bossId) : null;
      ti[oi + 1] = fam && BOSSES.includes(fam) ? BOSSES.indexOf(fam) + 1 : 0;
      const li = LEADER_PAIRS.indexOf(ctx.pair); ti[oi + 2] = li >= 0 ? li + 1 : 11;
      ti[oi + 3] = Math.max(0, Math.min(16, r));
      ti[oi + 4] = { econ: 1, offer: 2, card: 3, diy: 4 }[phase] || 0;
      const hr = gd.hiddenRound;
      ti[oi + 5] = hr != null && r >= hr && HIDDEN.includes(m.hiddenBossId) ? HIDDEN.indexOf(m.hiddenBossId) + 1 : 0;
      if (MAP_FEAT) {   // SH_MAP_FEAT: the stage ('stage' section), the coming fight's field's special-tile counts (columns 7–11, 'tilecnt')
        ti[oi + 6] = stageCode(stageId);
        tileCounts(mapT, field).forEach((v, j) => { ti[oi + 7 + j] = v; });
      }
      const up = Math.max(0, ps.shop.upgradePrice);
      const t = score?.total ?? 0, dm = score?.dmg ?? 0, sv = score?.surv ?? 0, pn = score?.pen ?? 0;
      let itemsOn = 0; for (const [, p] of ps.board.entries()) if (p && p.kind === 'chess') itemsOn += p.items?.length || 0;
      const tempChess = ps.temp.slice(TEMP_SIZE).filter((p) => p && p.kind === 'chess').length;
      const cards = typeof ps.itemCards === 'function' ? ps.itemCards() : [...ps.hand, ...ps.temp].filter((p) => p && p.kind === 'item');
      const links = ps._econLinks ? ps._econLinks.size : 0;
      setF(of, [r / 14, ps.funds / 20, ps.lp / 40, ps.shop.level / 6, up / 15, ps.shop.freeRefreshes / 3,
        st.refreshes / 16, st.buys / 10, st.sells / 3, handFree / 10, ps.deployCap / 10, healers / 3,
        pieces.length / 18, ps.funds >= up ? 1 : 0, RULE_LEVEL[Math.max(0, Math.min(15, r))] / 6, st.steps / 40,
        ps.deployCount / Math.max(1, ps.deployCap), (ps.offers?.length || 0) / 2,
        z(t) / 50, z(dm) / 50, z(sv) / 10, z(pn) / 5, (ps.bounties?.length || 0) / 3, itemsOn / 10,
        ps.shop.frozen ? 1 : 0, cards.length / 6, tempChess / 5,
        ps.shop.level < (gd.maxShopLevel || 6) ? 1 : 0, links / 3, 1]);
      // ECON_OFFER_FEAT (columns 30 / 31): a reward offer waiting for room — its best open slot's tier, an operator completing a merge
      if (process.env.ECON_OFFER_FEAT === '1' && process.env.ECON_OFFER_WAIT === '1' && phase === 'econ') {
        const o = ps.offers?.[0], open = o ? (o.slots || []).filter((x) => x && !x.sold) : [];
        if (open.length && open.every((x) => ps.handSlot(x.kind) < 0)) {
          let best = 0, merge = false;
          for (const x of open) { const tt = x.kind === 'chess' ? gd.tierOf(x.id) : (gd.item(x.id)?.tier ?? 1); if (tt > best) best = tt; if (x.kind === 'chess' && ps.completesChessMerge(x.id)) merge = true; }
          tf[of + 30] = best / 6; tf[of + 31] = merge ? 1 : 0;
        }
      }
    }
    // ---- units: board (top row first, then column), hand, overflow
    const unitTok = new Map();
    const units = [];
    for (const { r: kr, c: kc, piece } of boardOrder(ps.board)) if (piece && piece.kind === 'chess') units.push([piece, 1, [kr, kc]]);
    for (const p of ps.hand) if (p && p.kind === 'chess') units.push([p, 2, null]);
    for (const p of ps.temp.slice(TEMP_SIZE)) if (p && p.kind === 'chess') units.push([p, 3, null]);
    const linkSrc = new Set(), linkTgt = new Set();
    if (ps._econLinks) for (const [s, t] of ps._econLinks) { linkSrc.add(s); linkTgt.add(t); }
    for (const [p, wh, key] of units) {
      const id = p.id, b = gd.baseIdOf(id), rec = gd.chess(id), items = p.items || [];
      const [oi, of, t] = push();
      unitTok.set(p.uid, t);
      ti[oi] = 1; ti[oi + 1] = V.chessIdx.get(id) || 0;
      for (let j = 0; j < Math.min(3, items.length); j++) ti[oi + 2 + j] = V.itemIdx.get(items[j].id) || 0;
      if (key && key[0] >= FIELD_R0 && key[0] <= FIELD_R1 && key[1] >= FIELD_C0 && key[1] <= FIELD_C1) ti[oi + 5] = 1 + (key[0] - FIELD_R0) * 9 + (key[1] - FIELD_C0);
      ti[oi + 6] = wh === 1 ? (DIR[p.dir] || 0) : 0;
      pieceBonds(gd, p).slice(0, 4).forEach((bd, j) => { ti[oi + 7 + j] = bondCode(bd); });
      ti[oi + 11] = wh;
      const sp = ps.sellPriceOf(p);
      const mc = Math.max(1, gd.mergeCount(b));
      const slots = typeof gd.equipSlots === 'function' ? gd.equipSlots(id) : 2;
      setF(of, [rec.isGolden ? 1 : 0, gd.tierOf(id) / 6, nrm(b) / 2, elite.has(b) ? 1 : 0,
        rec.profession === 'MEDIC' ? 1 : 0, items.length / 2, (r - p.boughtRound) / 14,
        banned.has(b) ? 1 : 0, z(sp) / 6, C.tabLg(tabKey(ps, gd, id), ctx.pair),
        rec.isDiy ? 1 : 0, (slots - items.length) / 3, nrm(b) / mc, (boardBases.get(b) || 0) / 2,
        wh === 1 ? 1 : 0, wh === 2 ? 1 : 0, wh === 3 ? 1 : 0,
        linkSrc.has(p.uid) ? 1 : 0, linkTgt.has(p.uid) ? 1 : 0,
        key ? (key[0] - FIELD_R0) / 3 : 0, key ? (key[1] - FIELD_C0) / 8 : 0, 1]);
      if (!rec.isGolden && mergeByMimic(b)) tf[of + 22] = 1;   // ECON_MERGE_FEAT
      // SH_MAP_FEAT (columns 23–31): the special tile under a board unit
      if (mapT && wh === 1 && key && key[0] >= FIELD_R0 && key[0] <= FIELD_R1 && key[1] >= FIELD_C0 && key[1] <= FIELD_C1) setF(of + 23, tileFeats(mapT, field, key[0], key[1], p.dir));
    }
    // ---- shop slots (sold and empty ones too)
    const shopTok = [];
    for (let k = 0; k < Math.min(8, ps.shop.slots.length); k++) {
      const s = ps.shop.slots[k];
      const [oi, of, t] = push();
      shopTok[k] = t;
      ti[oi] = 2; ti[oi + 5] = k + 1;
      if (!s) { tf[of + 15] = 1; continue; }
      const price = ps.priceOf(s);
      const fv = new Array(16).fill(0);
      fv[2] = price / 5; fv[3] = price <= ps.funds ? 1 : 0; fv[4] = s.frozen ? 1 : 0; fv[5] = s.sold ? 1 : 0;
      if (s.kind === 'chess') {
        const b = gd.baseIdOf(s.id), rec = gd.chess(s.id);
        ti[oi + 1] = V.chessIdx.get(s.id) || 0;
        (rec.bonds || []).slice(0, 4).forEach((bd, j) => { ti[oi + 7 + j] = bondCode(bd); });
        const tr = gd.tierOf(s.id);
        fv[0] = 1; fv[6] = tr / 6; fv[7] = nrm(b) / 2; fv[8] = elite.has(b) ? 1 : 0;
        fv[9] = rec.profession === 'MEDIC' ? 1 : 0; fv[10] = ps.completesChessMerge(s.id) ? 1 : 0;
        fv[11] = C.tabLg(tabKey(ps, gd, s.id), ctx.pair); fv[12] = banned.has(b) ? 1 : 0;
        // gfexec slotScore / 40 (RULE_W, no plan)
        const owned = elite.has(b) || nrm(b) > 0;
        let sc = 3 * tr;
        if (!elite.has(b)) { if (nrm(b) + 1 >= gd.mergeCount(b)) sc += 26; else if (nrm(b) >= 1) sc += 3; } else sc -= 20;
        if (rec.profession === 'MEDIC') sc += healers >= 1 ? -25 : (r >= 3 ? 8 : 0);
        for (const bd of rec.bonds || []) { const st2 = ps.bonds?.[bd]; if (st2 && st2.count > 0 && !owned) sc += 3; }
        fv[13] = sc / 40;
      } else { ti[oi + 2] = V.itemIdx.get(s.id) || 0; fv[1] = 1; }
      if (plan && s.kind === 'chess' && !s.sold) {
        const bs = gd.chess(s.id)?.bonds || [], b = gd.baseIdOf(s.id);
        const inP = !!plan.P && bs.includes(plan.P), inS = !!plan.S && bs.includes(plan.S);
        fv[16] = inP ? 1 : 0; fv[17] = inS ? 1 : 0; fv[18] = inP && !(normal.has(b) || elite.has(b)) ? 1 : 0;
      }
      fv[14] = 1;
      setF(of, fv);
    }
    // ---- main bonds: state now, greyed, the share of their operators still in the pool
    const off = new Set([...(m.disabledBonds || []), ...(m.staticInactiveBonds || [])]);
    const tot = new Array(BONDS.length).fill(0), live = new Array(BONDS.length).fill(0);
    for (const id of gd.visibleChess || []) {
      const rec = gd.chess(id); if (!rec || rec.isGolden) continue;
      const inPool = m.pool?.has ? m.pool.has(id) : true;
      for (const bn of rec.bonds || []) if (BI.has(bn)) { tot[BI.get(bn)]++; if (inPool) live[BI.get(bn)]++; }
    }
    BONDS.forEach((bn, i) => {
      const [oi, of] = push();
      ti[oi] = 3; ti[oi + 1] = i + 1;
      const known = !!gd.bond?.(bn), s = known ? ps.bonds?.[bn] : null;
      const count = s?.count || 0, active = !!s?.active, tier = s?.tier || 0, layers = s?.layers || 0;
      const th = known ? (gd.bond(bn).thresholds || []) : [];
      const next = th.find((x) => count < x);
      setF(of, [count / 6, active ? 1 : 0, tier / 2, Math.min(3, z(layers) / 100),
        known && off.has(bn) ? 1 : 0, tot[i] ? live[i] / tot[i] : 0,
        (th[0] ?? 0) / 6, next != null ? (next - count) / 6 : 0, next == null && th.length ? 1 : 0,
        s ? 0 : 1, 1]);
      if (plan) { if (plan.P === bn) tf[of + 11] = 1; if (plan.S === bn) tf[of + 12] = 1; }
    });
    // ---- item cards (hand, then the equipment row)
    const itemTok = new Map();
    const cards = [...ps.hand.filter((p) => p && p.kind === 'item').map((p) => [p, 2]), ...ps.temp.filter((p) => p && p.kind === 'item').map((p) => [p, 3])];
    for (const [p, wh] of cards) {
      const rec = gd.item(p.id);
      const [oi, of, t] = push();
      itemTok.set(p.uid, t);
      ti[oi] = 4; ti[oi + 1] = V.itemIdx.get(p.id) || 0; ti[oi + 11] = wh;
      const consume = typeof rec?.kind === 'string' && rec.kind.startsWith('consume_on_equip');
      setF(of, [rec?.itemType === 'EQUIP' ? 1 : 0, consume ? 1 : 0, rec?.isGolden ? 1 : 0,
        (rec?.tier ?? 1) / 6, z(ps.sellPriceOf(p)) / 6, wh === 3 ? 1 : 0, 1]);
      if (anyMimicMerge && mimicUids.includes(p.uid)) tf[of + 7] = 1;   // ECON_MERGE_FEAT
    }
    // ---- candidate pointers
    const ut = (u) => (unitTok.has(u) ? unitTok.get(u) : -1), it = (u) => (itemTok.has(u) ? itemTok.get(u) : -1);
    const ptr = cands.map((c) => {
      const a = c.act;
      switch (a.kind) {
        case 'buy': return [shopTok[a.idx] ?? -1, -1];
        case 'sell': { const t = ut(a.uid); return [t >= 0 ? t : it(a.uid), -1]; }
        case 'field': case 'bench': return [ut(a.uid), -1];
        case 'link': return [ut(a.source), ut(a.target)];
        case 'equip': return [ut(a.target), it(a.item)];
        default: return [-1, -1];
      }
    });
    // SH_POOL_FEAT (stronghold-rs tokens.rs pool_feat): the pool copies left per unit / shop operator, (cap − the seat's own copies) ÷ cap;
    // no teammates' copies: solo games
    let tp = null;
    if (process.env.SH_POOL_FEAT === '1') {
      const own = new Map();
      for (const p of pieces) { const b = gd.baseIdOf(p.id); own.set(b, (own.get(b) || 0) + (p.poolCopies || 0)); }
      const rem = (id) => { const b = gd.baseIdOf(id), cap = m.pool?.cap?.(b) ?? 0; return cap > 0 ? Math.max(0, Math.min(1, (cap - (own.get(b) || 0)) / cap)) : 0; };
      tp = new Float32Array(ti.length / TI);
      for (const [p] of units) tp[unitTok.get(p.uid)] = rem(p.id);
      for (let k = 0; k < Math.min(8, ps.shop.slots.length); k++) { const s = ps.shop.slots[k]; if (s && s.kind === 'chess' && !s.sold) tp[shopTok[k]] = rem(s.id); }
    }
    return { ti: Int16Array.from(ti), tf: Float32Array.from(tf), ptr, tp };
  };
}

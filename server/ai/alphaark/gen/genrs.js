// Pure-JS in-process placement generator: a port of training/engine/src/gen.rs (GenRs, scalar path) and
// training/engine/src/lpfeat.rs (layer potential) for export_gen_rs.py bundles (SHGENRS1-4).
// Reads the same POST body serve_gen.py accepts ({state, seed, mode?, K?, plans?}) and returns the same response shape.
// mode b: greedy layout; mode a + plans: greedy + K samples (numpy default_rng(seed) / PCG64, inverse CDF).
//
// Pure JS with no static Node import: the same module runs in the server's worker thread and in a browser Worker
// (the host browser's placement delegation, public/js/battle/genrsWorker.js). Pass bundle bytes in the browser; a
// path string still works in Node through process.getBuiltinModule.

const T = 24;
const NR = 19;
const NC = 21;
const G = NR * NC;
const GEO = 7;
const K_PAD = 0, K_BENCH = 1, K_FIELD = 2, K_TOKEN = 3;
const C_MELEE = 0, C_ANY = 1, C_HIGH = 2;
const T_MELEE = 1, T_RANGED = 2;
const DIRS = ['UP', 'RIGHT', 'DOWN', 'LEFT'];
const DVEC = [[1, 0], [0, 1], [-1, 0], [0, -1]];
const NEG = -1e9;
const SUMMON_ROWS = 64;
const KO = 16;
const O8 = [[-1, -1], [-1, 0], [-1, 1], [0, -1], [0, 1], [1, -1], [1, 0], [1, 1]];
const F1 = Math.fround;

// ---------------------------------------------------------------------------------------------------------------
// small helpers

const asF = (v) => (typeof v === 'number' ? v : undefined);
const truthy = (v) => {
  if (v === null || v === undefined) return false;
  if (typeof v === 'boolean') return v;
  if (typeof v === 'number') return v !== 0 && !Number.isNaN(v);
  if (typeof v === 'string') return v.length > 0;
  return true;
};
const pstr = (p, k) => (p && typeof p[k] === 'string' ? p[k] : undefined);
const truthyField = (p, k) => truthy(p ? p[k] : undefined);
const atOf = (p) => {
  const a = p ? p.at : undefined;
  return truthy(a) && typeof a === 'string' ? a : undefined;
};
const isKind = (p) => truthyField(p, 'kind');
const pdir = (p) => {
  const d = p ? p.d : undefined;
  return typeof d === 'string' && d.length > 0 ? d : 'RIGHT';
};
const recOf = (p) => {
  const r = p ? p.rec : undefined;
  return r && typeof r === 'object' && !Array.isArray(r) && Object.keys(r).length > 0 ? r : undefined;
};
function vstr(v) {
  if (typeof v === 'number') return String(v);
  if (typeof v === 'string') return v;
  if (v === null || v === undefined) return 'null';
  if (typeof v === 'boolean') return v ? 'true' : 'false';
  return String(v);
}
function uidStr(p) {
  if (!p || !('uid' in p)) return 'None';
  return vstr(p.uid);
}
function strs(v) {
  if (!Array.isArray(v)) return [];
  const out = [];
  for (const x of v) if (typeof x === 'string') out.push(x);
  return out;
}
function pairs(v) {
  if (!Array.isArray(v)) return [];
  const out = [];
  for (const x of v) {
    if (!Array.isArray(x)) continue;
    const a = asF(x[0]), b = asF(x[1]);
    if (a === undefined || b === undefined) continue;
    out.push([Math.trunc(a), Math.trunc(b)]);
  }
  return out;
}
function di(d) {
  const i = DIRS.indexOf(d);
  return i >= 0 ? i : undefined;
}
function tileIndex(k) {
  if (typeof k !== 'string') return undefined;
  const i = k.indexOf(',');
  if (i < 0) return undefined;
  const a = Number(k.slice(0, i).trim()), b = Number(k.slice(i + 1).trim());
  if (!Number.isInteger(a) || !Number.isInteger(b)) return undefined;
  return a * NC + b;
}
function rcOf(k) {
  if (typeof k !== 'string') return undefined;
  const i = k.indexOf(',');
  if (i < 0) return undefined;
  const a = Number(k.slice(0, i).trim()), b = Number(k.slice(i + 1).trim());
  if (!Number.isInteger(a) || !Number.isInteger(b)) return undefined;
  return [a, b];
}
const ediv = (a, b) => Math.floor(a / b);
const emod = (a, b) => ((a % b) + b) % b;
function tileKey(i) { return `${ediv(i, NC)},${emod(i, NC)}`; }
function rot(dr, dc, d) {
  if (d === 'UP') return [dc, -dr];
  if (d === 'LEFT') return [-dr, -dc];
  if (d === 'DOWN') return [-dc, dr];
  return [dr, dc];
}
function roundTiesEven(x) {
  const fl = Math.floor(x);
  const diff = x - fl;
  if (diff < 0.5) return fl;
  if (diff > 0.5) return fl + 1;
  return fl % 2 === 0 ? fl : fl + 1;
}
function pyNum(v) {
  if (typeof v !== 'number') {
    if (typeof v === 'boolean') return v ? 'true' : 'false';
    if (v === null || v === undefined) return 'null';
    return String(v);
  }
  if (Number.isInteger(v)) return String(v);
  if (v === 0) return '0.0';
  return String(v);
}

// float16 rounding (online.Batch route map stores float16)
const _f32 = new Float32Array(1);
const _u32 = new Uint32Array(_f32.buffer);
const _F16 = globalThis.Float16Array;
const _haveF16 = typeof _F16 !== 'undefined';
function toF16(x) {
  if (_haveF16) return new _F16([x])[0];
  const f = Math.fround(x);
  if (Number.isNaN(f) || !Number.isFinite(f)) return f;
  _f32[0] = f;
  const u = _u32[0];
  const sign = (u & 0x80000000) ? -1 : 1;
  const e = (u >>> 23) & 0xff, m = u & 0x7fffff;
  if (e === 0) return sign * 0;
  const exp = e - 127;
  if (exp > 15) return sign * Infinity;
  if (exp >= -14) {
    let mant = m >>> 13;
    const rem = m & 0x1fff;
    if (rem > 0x1000 || (rem === 0x1000 && (mant & 1))) {
      mant++;
      if (mant === 0x400) { mant = 0; if (exp + 1 > 15) return sign * Infinity; return sign * Math.pow(2, exp + 1); }
    }
    return sign * Math.pow(2, exp) * (1 + mant / 1024);
  }
  const shift = -14 - exp;
  if (shift > 11) return sign * 0;
  const full = 0x800000 | m;
  const sh = 13 + shift;
  let mant = full >>> sh;
  const rem = full & ((1 << sh) - 1), half = 1 << (sh - 1);
  if (rem > half || (rem === half && (mant & 1))) mant++;
  return sign * mant * Math.pow(2, -24);
}

// ---------------------------------------------------------------------------------------------------------------
// numerics (float32 math as torch / gen.rs's scalar ISA)

const _EXP_BUF = new ArrayBuffer(8), _EXP_F64 = new Float64Array(_EXP_BUF), _EXP_U32 = new Uint32Array(_EXP_BUF);
const _EXP_LE = new Uint8Array(new Uint16Array([1]).buffer)[0] === 1;
const _EXP_HI = _EXP_LE ? 1 : 0, _EXP_LO = _EXP_LE ? 0 : 1;
function expf(x) {
  const LOG2E = 1.4426950408889634, LN2_HI = 6.93147180369123816490e-01, LN2_LO = 1.90821492927058770002e-10;
  const MAGIC = 6755399441055744.0;
  let xd = x;
  if (xd < -200.0) xd = -200.0;
  if (xd > 100.0) xd = 100.0;
  const t = xd * LOG2E + MAGIC;
  const n = t - MAGIC;
  const r = (xd - n * LN2_HI) - n * LN2_LO;
  const p = 1.0 + r * (1.0 + r * (0.5 + r * (1.0 / 6.0 + r * (1.0 / 24.0 + r * (1.0 / 120.0 + r * (1.0 / 720.0 + r * (1.0 / 5040.0 + r * (1.0 / 40320.0 + r * (1.0 / 362880.0 + r * (1.0 / 3628800.0 + r * (1.0 / 39916800.0)))))))))));
  // 2^n built directly as an f64 exponent (same bits as Rust f64::from_bits(((ni + 1023) << 52) as u64))
  _EXP_U32[_EXP_HI] = (n + 1023) << 20;
  _EXP_U32[_EXP_LO] = 0;
  return F1(p * _EXP_F64[0]);
}
const INV_SQRT2 = Math.fround(1 / Math.SQRT2);
const GELU_P = 0.3275911, GELU_P1 = 0.254829592, GELU_P2 = -0.284496736, GELU_P3 = 1.421413741, GELU_P4 = -1.453152027, GELU_P5 = 1.061405429;
const fma = (a, b, c) => F1(a * b + c);
function gelu(v) {
  const x = F1(v * INV_SQRT2);
  let t = fma(GELU_P, Math.abs(x), 1.0);
  t = F1(1.0 / t);
  let r = fma(GELU_P5, t, GELU_P4);
  r = fma(r, t, GELU_P3);
  r = fma(r, t, GELU_P2);
  r = fma(r, t, GELU_P1);
  const e = expf(-F1(x * x));
  const y = fma(F1(-F1(e * t)), r, 1.0);
  _f32[0] = y; const yu = _u32[0];
  _f32[0] = x; const xu = _u32[0];
  _u32[0] = yu ^ (xu & 0x80000000); const erf = _f32[0];
  return F1(F1(v * 0.5) * F1(1.0 + erf));
}
function geluArr(v, len) {
  for (let i = 0; i < len; i++) v[i] = gelu(v[i]);
}
function layerNorm(x, rows, ln, y, yOff = 0) {
  const d = ln.g.length, g = ln.g, b = ln.b;
  for (let r = 0; r < rows; r++) {
    const xr = r * d;
    let s0 = 0, s1 = 0, s2 = 0, s3 = 0;
    for (let i = 0; i < d; i += 4) { s0 += x[xr + i]; s1 += x[xr + i + 1]; s2 += x[xr + i + 2]; s3 += x[xr + i + 3]; }
    const mean = (s0 + s1 + s2 + s3) / d;
    let q0 = 0, q1 = 0, q2 = 0, q3 = 0;
    for (let i = 0; i < d; i += 4) {
      let e = x[xr + i] - mean; q0 += e * e;
      e = x[xr + i + 1] - mean; q1 += e * e;
      e = x[xr + i + 2] - mean; q2 += e * e;
      e = x[xr + i + 3] - mean; q3 += e * e;
    }
    const varf = F1((q0 + q1 + q2 + q3) / d);
    const rstd = F1(1.0 / F1(Math.sqrt(F1(varf + 1e-5))));
    const bias = F1(-rstd * F1(mean));
    const yr = yOff + r * d;
    for (let j = 0; j < d; j++) y[yr + j] = F1(F1(x[xr + j] * rstd + bias) * g[j] + b[j]);
  }
}
function softmaxRow(s, off, len) {
  let m = s[off];
  for (let i = 1; i < len; i++) { const v = s[off + i]; if (v > m) m = v; }
  let sum = 0;
  for (let i = 0; i < len; i++) { const e = expf(F1(s[off + i] - m)); s[off + i] = e; sum += e; }
  const inv = 1.0 / sum;
  for (let i = 0; i < len; i++) s[off + i] = F1(s[off + i] * inv);
}
function logNorm(xs, start = 0, end = xs.length) {
  let m = -Infinity;
  for (let i = start; i < end; i++) { const v = xs[i]; if (v > m) m = v; }
  let sum = 0;
  for (let i = start; i < end; i++) sum += expf(F1(xs[i] - m));
  return [m, F1(Math.log(F1(sum)))];
}
function logsigmoid(x) {
  const a = F1(-Math.abs(x));
  const e = F1(Math.exp(a));
  const l = F1(Math.log1p(e));
  const m = x < 0 ? x : 0;
  return F1(m - l);
}

class Packed {
  constructor(k, o, np, data) { this.k = k; this.o = o; this.np = np; this.data = data; }
  static create(k, o) {
    const np = Math.floor(o / 16);
    return new Packed(k, o, np, new Float32Array(k * o));
  }
  static fillKxo(dst, w) {
    const k = dst.k, o = dst.o, np = dst.np, rem = o - np * 16, data = dst.data;
    let off = 0;
    for (let p = 0; p < np; p++) for (let kk = 0; kk < k; kk++) {
      const wb = kk * o + p * 16;
      for (let j = 0; j < 16; j++) data[off++] = w[wb + j];
    }
    for (let kk = 0; kk < k; kk++) {
      const wb = kk * o + np * 16;
      for (let j = 0; j < rem; j++) data[off++] = w[wb + j];
    }
    return dst;
  }
  static fromKxo(w, k, o) { return Packed.fillKxo(Packed.create(k, o), w); }
  static fromOxk(w, o, k) {
    const np = Math.floor(o / 16), rem = o - np * 16;
    const data = new Float32Array(k * o);
    let off = 0;
    for (let p = 0; p < np; p++) for (let kk = 0; kk < k; kk++) {
      const c0 = p * 16;
      for (let j = 0; j < 16; j++) data[off++] = w[(c0 + j) * k + kk];
    }
    for (let kk = 0; kk < k; kk++) {
      const c0 = np * 16;
      for (let j = 0; j < rem; j++) data[off++] = w[(c0 + j) * k + kk];
    }
    return new Packed(k, o, np, data);
  }
}

// Packed GEMM, 8 output columns x rows, row-block outer / column-group inner.
function gemm(x, rows, w, bias, y, yOff = 0) {
  const k = w.k, o = w.o, np = w.np, data = w.data, M = F1;
  for (let p = 0; p < np; p++) {
    const pbase = p * k * 16, obase = p * 16;
    let r = 0;
      for (; r + 3 < rows; r += 4) {
        const i0 = r * k, i1 = i0 + 1 * k, i2 = i0 + 2 * k, i3 = i0 + 3 * k;
        for (let q = 0; q < 2; q++) {
          const qb = pbase + q * 8, oc = obase + q * 8;
          const c0 = bias ? bias[oc + 0] : 0;
          const c1 = bias ? bias[oc + 1] : 0;
          const c2 = bias ? bias[oc + 2] : 0;
          const c3 = bias ? bias[oc + 3] : 0;
          const c4 = bias ? bias[oc + 4] : 0;
          const c5 = bias ? bias[oc + 5] : 0;
          const c6 = bias ? bias[oc + 6] : 0;
          const c7 = bias ? bias[oc + 7] : 0;
          let a0_0 = 0;
          let a0_1 = 0;
          let a0_2 = 0;
          let a0_3 = 0;
          let a0_4 = 0;
          let a0_5 = 0;
          let a0_6 = 0;
          let a0_7 = 0;
          let a1_0 = 0;
          let a1_1 = 0;
          let a1_2 = 0;
          let a1_3 = 0;
          let a1_4 = 0;
          let a1_5 = 0;
          let a1_6 = 0;
          let a1_7 = 0;
          let a2_0 = 0;
          let a2_1 = 0;
          let a2_2 = 0;
          let a2_3 = 0;
          let a2_4 = 0;
          let a2_5 = 0;
          let a2_6 = 0;
          let a2_7 = 0;
          let a3_0 = 0;
          let a3_1 = 0;
          let a3_2 = 0;
          let a3_3 = 0;
          let a3_4 = 0;
          let a3_5 = 0;
          let a3_6 = 0;
          let a3_7 = 0;
          for (let kk = 0; kk < k; kk++) {
            const wb = qb + kk * 16;
            const w0 = data[wb + 0];
            const w1 = data[wb + 1];
            const w2 = data[wb + 2];
            const w3 = data[wb + 3];
            const w4 = data[wb + 4];
            const w5 = data[wb + 5];
            const w6 = data[wb + 6];
            const w7 = data[wb + 7];
            const v0 = x[i0 + kk];
            const v1 = x[i1 + kk];
            const v2 = x[i2 + kk];
            const v3 = x[i3 + kk];
            a0_0 = M(v0 * w0 + a0_0);
            a0_1 = M(v0 * w1 + a0_1);
            a0_2 = M(v0 * w2 + a0_2);
            a0_3 = M(v0 * w3 + a0_3);
            a0_4 = M(v0 * w4 + a0_4);
            a0_5 = M(v0 * w5 + a0_5);
            a0_6 = M(v0 * w6 + a0_6);
            a0_7 = M(v0 * w7 + a0_7);
            a1_0 = M(v1 * w0 + a1_0);
            a1_1 = M(v1 * w1 + a1_1);
            a1_2 = M(v1 * w2 + a1_2);
            a1_3 = M(v1 * w3 + a1_3);
            a1_4 = M(v1 * w4 + a1_4);
            a1_5 = M(v1 * w5 + a1_5);
            a1_6 = M(v1 * w6 + a1_6);
            a1_7 = M(v1 * w7 + a1_7);
            a2_0 = M(v2 * w0 + a2_0);
            a2_1 = M(v2 * w1 + a2_1);
            a2_2 = M(v2 * w2 + a2_2);
            a2_3 = M(v2 * w3 + a2_3);
            a2_4 = M(v2 * w4 + a2_4);
            a2_5 = M(v2 * w5 + a2_5);
            a2_6 = M(v2 * w6 + a2_6);
            a2_7 = M(v2 * w7 + a2_7);
            a3_0 = M(v3 * w0 + a3_0);
            a3_1 = M(v3 * w1 + a3_1);
            a3_2 = M(v3 * w2 + a3_2);
            a3_3 = M(v3 * w3 + a3_3);
            a3_4 = M(v3 * w4 + a3_4);
            a3_5 = M(v3 * w5 + a3_5);
            a3_6 = M(v3 * w6 + a3_6);
            a3_7 = M(v3 * w7 + a3_7);
          }
          let yb = yOff + r * o + oc;
          if (bias) {
            y[yb + 0] = M(a0_0 + c0);
            y[yb + 1] = M(a0_1 + c1);
            y[yb + 2] = M(a0_2 + c2);
            y[yb + 3] = M(a0_3 + c3);
            y[yb + 4] = M(a0_4 + c4);
            y[yb + 5] = M(a0_5 + c5);
            y[yb + 6] = M(a0_6 + c6);
            y[yb + 7] = M(a0_7 + c7);
            yb += o;
            y[yb + 0] = M(a1_0 + c0);
            y[yb + 1] = M(a1_1 + c1);
            y[yb + 2] = M(a1_2 + c2);
            y[yb + 3] = M(a1_3 + c3);
            y[yb + 4] = M(a1_4 + c4);
            y[yb + 5] = M(a1_5 + c5);
            y[yb + 6] = M(a1_6 + c6);
            y[yb + 7] = M(a1_7 + c7);
            yb += o;
            y[yb + 0] = M(a2_0 + c0);
            y[yb + 1] = M(a2_1 + c1);
            y[yb + 2] = M(a2_2 + c2);
            y[yb + 3] = M(a2_3 + c3);
            y[yb + 4] = M(a2_4 + c4);
            y[yb + 5] = M(a2_5 + c5);
            y[yb + 6] = M(a2_6 + c6);
            y[yb + 7] = M(a2_7 + c7);
            yb += o;
            y[yb + 0] = M(a3_0 + c0);
            y[yb + 1] = M(a3_1 + c1);
            y[yb + 2] = M(a3_2 + c2);
            y[yb + 3] = M(a3_3 + c3);
            y[yb + 4] = M(a3_4 + c4);
            y[yb + 5] = M(a3_5 + c5);
            y[yb + 6] = M(a3_6 + c6);
            y[yb + 7] = M(a3_7 + c7);
          } else {
            y[yb + 0] = a0_0;
            y[yb + 1] = a0_1;
            y[yb + 2] = a0_2;
            y[yb + 3] = a0_3;
            y[yb + 4] = a0_4;
            y[yb + 5] = a0_5;
            y[yb + 6] = a0_6;
            y[yb + 7] = a0_7;
            yb += o;
            y[yb + 0] = a1_0;
            y[yb + 1] = a1_1;
            y[yb + 2] = a1_2;
            y[yb + 3] = a1_3;
            y[yb + 4] = a1_4;
            y[yb + 5] = a1_5;
            y[yb + 6] = a1_6;
            y[yb + 7] = a1_7;
            yb += o;
            y[yb + 0] = a2_0;
            y[yb + 1] = a2_1;
            y[yb + 2] = a2_2;
            y[yb + 3] = a2_3;
            y[yb + 4] = a2_4;
            y[yb + 5] = a2_5;
            y[yb + 6] = a2_6;
            y[yb + 7] = a2_7;
            yb += o;
            y[yb + 0] = a3_0;
            y[yb + 1] = a3_1;
            y[yb + 2] = a3_2;
            y[yb + 3] = a3_3;
            y[yb + 4] = a3_4;
            y[yb + 5] = a3_5;
            y[yb + 6] = a3_6;
            y[yb + 7] = a3_7;
          }
        }
      }
      for (; r + 2 < rows; r += 3) {
        const i0 = r * k, i1 = i0 + 1 * k, i2 = i0 + 2 * k;
        for (let q = 0; q < 2; q++) {
          const qb = pbase + q * 8, oc = obase + q * 8;
          const c0 = bias ? bias[oc + 0] : 0;
          const c1 = bias ? bias[oc + 1] : 0;
          const c2 = bias ? bias[oc + 2] : 0;
          const c3 = bias ? bias[oc + 3] : 0;
          const c4 = bias ? bias[oc + 4] : 0;
          const c5 = bias ? bias[oc + 5] : 0;
          const c6 = bias ? bias[oc + 6] : 0;
          const c7 = bias ? bias[oc + 7] : 0;
          let a0_0 = 0;
          let a0_1 = 0;
          let a0_2 = 0;
          let a0_3 = 0;
          let a0_4 = 0;
          let a0_5 = 0;
          let a0_6 = 0;
          let a0_7 = 0;
          let a1_0 = 0;
          let a1_1 = 0;
          let a1_2 = 0;
          let a1_3 = 0;
          let a1_4 = 0;
          let a1_5 = 0;
          let a1_6 = 0;
          let a1_7 = 0;
          let a2_0 = 0;
          let a2_1 = 0;
          let a2_2 = 0;
          let a2_3 = 0;
          let a2_4 = 0;
          let a2_5 = 0;
          let a2_6 = 0;
          let a2_7 = 0;
          for (let kk = 0; kk < k; kk++) {
            const wb = qb + kk * 16;
            const w0 = data[wb + 0];
            const w1 = data[wb + 1];
            const w2 = data[wb + 2];
            const w3 = data[wb + 3];
            const w4 = data[wb + 4];
            const w5 = data[wb + 5];
            const w6 = data[wb + 6];
            const w7 = data[wb + 7];
            const v0 = x[i0 + kk];
            const v1 = x[i1 + kk];
            const v2 = x[i2 + kk];
            a0_0 = M(v0 * w0 + a0_0);
            a0_1 = M(v0 * w1 + a0_1);
            a0_2 = M(v0 * w2 + a0_2);
            a0_3 = M(v0 * w3 + a0_3);
            a0_4 = M(v0 * w4 + a0_4);
            a0_5 = M(v0 * w5 + a0_5);
            a0_6 = M(v0 * w6 + a0_6);
            a0_7 = M(v0 * w7 + a0_7);
            a1_0 = M(v1 * w0 + a1_0);
            a1_1 = M(v1 * w1 + a1_1);
            a1_2 = M(v1 * w2 + a1_2);
            a1_3 = M(v1 * w3 + a1_3);
            a1_4 = M(v1 * w4 + a1_4);
            a1_5 = M(v1 * w5 + a1_5);
            a1_6 = M(v1 * w6 + a1_6);
            a1_7 = M(v1 * w7 + a1_7);
            a2_0 = M(v2 * w0 + a2_0);
            a2_1 = M(v2 * w1 + a2_1);
            a2_2 = M(v2 * w2 + a2_2);
            a2_3 = M(v2 * w3 + a2_3);
            a2_4 = M(v2 * w4 + a2_4);
            a2_5 = M(v2 * w5 + a2_5);
            a2_6 = M(v2 * w6 + a2_6);
            a2_7 = M(v2 * w7 + a2_7);
          }
          let yb = yOff + r * o + oc;
          if (bias) {
            y[yb + 0] = M(a0_0 + c0);
            y[yb + 1] = M(a0_1 + c1);
            y[yb + 2] = M(a0_2 + c2);
            y[yb + 3] = M(a0_3 + c3);
            y[yb + 4] = M(a0_4 + c4);
            y[yb + 5] = M(a0_5 + c5);
            y[yb + 6] = M(a0_6 + c6);
            y[yb + 7] = M(a0_7 + c7);
            yb += o;
            y[yb + 0] = M(a1_0 + c0);
            y[yb + 1] = M(a1_1 + c1);
            y[yb + 2] = M(a1_2 + c2);
            y[yb + 3] = M(a1_3 + c3);
            y[yb + 4] = M(a1_4 + c4);
            y[yb + 5] = M(a1_5 + c5);
            y[yb + 6] = M(a1_6 + c6);
            y[yb + 7] = M(a1_7 + c7);
            yb += o;
            y[yb + 0] = M(a2_0 + c0);
            y[yb + 1] = M(a2_1 + c1);
            y[yb + 2] = M(a2_2 + c2);
            y[yb + 3] = M(a2_3 + c3);
            y[yb + 4] = M(a2_4 + c4);
            y[yb + 5] = M(a2_5 + c5);
            y[yb + 6] = M(a2_6 + c6);
            y[yb + 7] = M(a2_7 + c7);
          } else {
            y[yb + 0] = a0_0;
            y[yb + 1] = a0_1;
            y[yb + 2] = a0_2;
            y[yb + 3] = a0_3;
            y[yb + 4] = a0_4;
            y[yb + 5] = a0_5;
            y[yb + 6] = a0_6;
            y[yb + 7] = a0_7;
            yb += o;
            y[yb + 0] = a1_0;
            y[yb + 1] = a1_1;
            y[yb + 2] = a1_2;
            y[yb + 3] = a1_3;
            y[yb + 4] = a1_4;
            y[yb + 5] = a1_5;
            y[yb + 6] = a1_6;
            y[yb + 7] = a1_7;
            yb += o;
            y[yb + 0] = a2_0;
            y[yb + 1] = a2_1;
            y[yb + 2] = a2_2;
            y[yb + 3] = a2_3;
            y[yb + 4] = a2_4;
            y[yb + 5] = a2_5;
            y[yb + 6] = a2_6;
            y[yb + 7] = a2_7;
          }
        }
      }
      for (; r + 1 < rows; r += 2) {
        const i0 = r * k, i1 = i0 + 1 * k;
        for (let q = 0; q < 2; q++) {
          const qb = pbase + q * 8, oc = obase + q * 8;
          const c0 = bias ? bias[oc + 0] : 0;
          const c1 = bias ? bias[oc + 1] : 0;
          const c2 = bias ? bias[oc + 2] : 0;
          const c3 = bias ? bias[oc + 3] : 0;
          const c4 = bias ? bias[oc + 4] : 0;
          const c5 = bias ? bias[oc + 5] : 0;
          const c6 = bias ? bias[oc + 6] : 0;
          const c7 = bias ? bias[oc + 7] : 0;
          let a0_0 = 0;
          let a0_1 = 0;
          let a0_2 = 0;
          let a0_3 = 0;
          let a0_4 = 0;
          let a0_5 = 0;
          let a0_6 = 0;
          let a0_7 = 0;
          let a1_0 = 0;
          let a1_1 = 0;
          let a1_2 = 0;
          let a1_3 = 0;
          let a1_4 = 0;
          let a1_5 = 0;
          let a1_6 = 0;
          let a1_7 = 0;
          for (let kk = 0; kk < k; kk++) {
            const wb = qb + kk * 16;
            const w0 = data[wb + 0];
            const w1 = data[wb + 1];
            const w2 = data[wb + 2];
            const w3 = data[wb + 3];
            const w4 = data[wb + 4];
            const w5 = data[wb + 5];
            const w6 = data[wb + 6];
            const w7 = data[wb + 7];
            const v0 = x[i0 + kk];
            const v1 = x[i1 + kk];
            a0_0 = M(v0 * w0 + a0_0);
            a0_1 = M(v0 * w1 + a0_1);
            a0_2 = M(v0 * w2 + a0_2);
            a0_3 = M(v0 * w3 + a0_3);
            a0_4 = M(v0 * w4 + a0_4);
            a0_5 = M(v0 * w5 + a0_5);
            a0_6 = M(v0 * w6 + a0_6);
            a0_7 = M(v0 * w7 + a0_7);
            a1_0 = M(v1 * w0 + a1_0);
            a1_1 = M(v1 * w1 + a1_1);
            a1_2 = M(v1 * w2 + a1_2);
            a1_3 = M(v1 * w3 + a1_3);
            a1_4 = M(v1 * w4 + a1_4);
            a1_5 = M(v1 * w5 + a1_5);
            a1_6 = M(v1 * w6 + a1_6);
            a1_7 = M(v1 * w7 + a1_7);
          }
          let yb = yOff + r * o + oc;
          if (bias) {
            y[yb + 0] = M(a0_0 + c0);
            y[yb + 1] = M(a0_1 + c1);
            y[yb + 2] = M(a0_2 + c2);
            y[yb + 3] = M(a0_3 + c3);
            y[yb + 4] = M(a0_4 + c4);
            y[yb + 5] = M(a0_5 + c5);
            y[yb + 6] = M(a0_6 + c6);
            y[yb + 7] = M(a0_7 + c7);
            yb += o;
            y[yb + 0] = M(a1_0 + c0);
            y[yb + 1] = M(a1_1 + c1);
            y[yb + 2] = M(a1_2 + c2);
            y[yb + 3] = M(a1_3 + c3);
            y[yb + 4] = M(a1_4 + c4);
            y[yb + 5] = M(a1_5 + c5);
            y[yb + 6] = M(a1_6 + c6);
            y[yb + 7] = M(a1_7 + c7);
          } else {
            y[yb + 0] = a0_0;
            y[yb + 1] = a0_1;
            y[yb + 2] = a0_2;
            y[yb + 3] = a0_3;
            y[yb + 4] = a0_4;
            y[yb + 5] = a0_5;
            y[yb + 6] = a0_6;
            y[yb + 7] = a0_7;
            yb += o;
            y[yb + 0] = a1_0;
            y[yb + 1] = a1_1;
            y[yb + 2] = a1_2;
            y[yb + 3] = a1_3;
            y[yb + 4] = a1_4;
            y[yb + 5] = a1_5;
            y[yb + 6] = a1_6;
            y[yb + 7] = a1_7;
          }
        }
      }
      for (; r < rows; r++) {
        const xb = r * k;
        for (let q = 0; q < 2; q++) {
          const qb = pbase + q * 8, oc = obase + q * 8;
          const c0 = bias ? bias[oc + 0] : 0;
          const c1 = bias ? bias[oc + 1] : 0;
          const c2 = bias ? bias[oc + 2] : 0;
          const c3 = bias ? bias[oc + 3] : 0;
          const c4 = bias ? bias[oc + 4] : 0;
          const c5 = bias ? bias[oc + 5] : 0;
          const c6 = bias ? bias[oc + 6] : 0;
          const c7 = bias ? bias[oc + 7] : 0;
          let a0 = 0;
          let a1 = 0;
          let a2 = 0;
          let a3 = 0;
          let a4 = 0;
          let a5 = 0;
          let a6 = 0;
          let a7 = 0;
          for (let kk = 0; kk < k; kk++) {
            const wb = qb + kk * 16;
            const xv = x[xb + kk];
            a0 = M(xv * data[wb + 0] + a0);
            a1 = M(xv * data[wb + 1] + a1);
            a2 = M(xv * data[wb + 2] + a2);
            a3 = M(xv * data[wb + 3] + a3);
            a4 = M(xv * data[wb + 4] + a4);
            a5 = M(xv * data[wb + 5] + a5);
            a6 = M(xv * data[wb + 6] + a6);
            a7 = M(xv * data[wb + 7] + a7);
          }
          const yb = yOff + r * o + oc;
          if (bias) {
            y[yb + 0] = M(a0 + c0);
            y[yb + 1] = M(a1 + c1);
            y[yb + 2] = M(a2 + c2);
            y[yb + 3] = M(a3 + c3);
            y[yb + 4] = M(a4 + c4);
            y[yb + 5] = M(a5 + c5);
            y[yb + 6] = M(a6 + c6);
            y[yb + 7] = M(a7 + c7);
          } else {
            y[yb + 0] = a0;
            y[yb + 1] = a1;
            y[yb + 2] = a2;
            y[yb + 3] = a3;
            y[yb + 4] = a4;
            y[yb + 5] = a5;
            y[yb + 6] = a6;
            y[yb + 7] = a7;
          }
        }
      }
  }
  gemmRem(x, rows, w, bias, y, yOff, np);
}

// The remaining o mod 16 output columns of a packed GEMM (e.g. the attention score matrix o = nn when nn is not a
// multiple of 16): same k-ascending f32 accumulation, blocks of 4 columns x 2 rows then scalar tail columns.
function gemmRem(x, rows, w, bias, y, yOff, np) {
  const k = w.k, o = w.o, data = w.data, M = F1;
  const rem = o - np * 16;
  if (rem === 0) return;
  const c0 = np * 16, wbase = c0 * k;
  let j = 0;
  for (; j + 3 < rem; j += 4) {
    const b0 = bias ? bias[c0 + j] : 0, b1 = bias ? bias[c0 + j + 1] : 0, b2 = bias ? bias[c0 + j + 2] : 0, b3 = bias ? bias[c0 + j + 3] : 0;
    let r = 0;
    for (; r + 1 < rows; r += 2) {
      const i0 = r * k, i1 = i0 + k;
      let a0 = 0, a1 = 0, a2 = 0, a3 = 0, d0 = 0, d1 = 0, d2 = 0, d3 = 0;
      let wb = wbase + j, x0 = i0, x1 = i1;
      for (let kk = 0; kk < k; kk++, wb += rem, x0++, x1++) {
        const w0 = data[wb], w1 = data[wb + 1], w2 = data[wb + 2], w3 = data[wb + 3];
        const v0 = x[x0], v1 = x[x1];
        a0 = M(v0 * w0 + a0); a1 = M(v0 * w1 + a1); a2 = M(v0 * w2 + a2); a3 = M(v0 * w3 + a3);
        d0 = M(v1 * w0 + d0); d1 = M(v1 * w1 + d1); d2 = M(v1 * w2 + d2); d3 = M(v1 * w3 + d3);
      }
      const yb0 = yOff + r * o + c0 + j, yb1 = yb0 + o;
      if (bias) {
        y[yb0] = M(a0 + b0); y[yb0 + 1] = M(a1 + b1); y[yb0 + 2] = M(a2 + b2); y[yb0 + 3] = M(a3 + b3);
        y[yb1] = M(d0 + b0); y[yb1 + 1] = M(d1 + b1); y[yb1 + 2] = M(d2 + b2); y[yb1 + 3] = M(d3 + b3);
      } else {
        y[yb0] = a0; y[yb0 + 1] = a1; y[yb0 + 2] = a2; y[yb0 + 3] = a3;
        y[yb1] = d0; y[yb1 + 1] = d1; y[yb1 + 2] = d2; y[yb1 + 3] = d3;
      }
    }
    if (r < rows) {
      let a0 = 0, a1 = 0, a2 = 0, a3 = 0;
      for (let kk = 0, wb = wbase + j, x0 = r * k; kk < k; kk++, wb += rem, x0++) {
        const v0 = x[x0], w0 = data[wb], w1 = data[wb + 1], w2 = data[wb + 2], w3 = data[wb + 3];
        a0 = M(v0 * w0 + a0); a1 = M(v0 * w1 + a1); a2 = M(v0 * w2 + a2); a3 = M(v0 * w3 + a3);
      }
      const yb = yOff + r * o + c0 + j;
      if (bias) { y[yb] = M(a0 + b0); y[yb + 1] = M(a1 + b1); y[yb + 2] = M(a2 + b2); y[yb + 3] = M(a3 + b3); }
      else { y[yb] = a0; y[yb + 1] = a1; y[yb + 2] = a2; y[yb + 3] = a3; }
    }
  }
  for (; j < rem; j++) {
    const bj = bias ? bias[c0 + j] : 0;
    for (let r = 0; r < rows; r++) {
      const xb = r * k;
      let a = 0;
      for (let kk = 0; kk < k; kk++) a = M(x[xb + kk] * data[wbase + kk * rem + j] + a);
      y[yOff + r * o + c0 + j] = bias ? M(a + bj) : a;
    }
  }
}

// Sparse-input variant of the packed GEMM for ReLU feed-forward activations (the encoder's linear2 input is ~88%
// exact zeros): each row's non-zero k indices are visited in ascending order, so every output accumulates the same
// non-zero terms in the same order as the dense kernel (adding an exact zero term is a no-op for a +0-seeded f32 sum),
// with 16 output columns per panel reusing each weight load.
const NZ_SCRATCH = new Int32Array(8192);
function gemmSparse(x, rows, w, bias, y, yOff = 0) {
  const k = w.k, o = w.o, np = w.np, data = w.data, M = F1;
  const nz = k <= NZ_SCRATCH.length ? NZ_SCRATCH : new Int32Array(k);
  const rem = o - np * 16, c0 = np * 16, wbase = c0 * k;
  for (let r = 0; r < rows; r++) {
    const xb = r * k;
    let n = 0;
    for (let kk = 0; kk < k; kk++) { const v = x[xb + kk]; if (v !== 0) nz[n++] = kk; }
    for (let p = 0; p < np; p++) {
      const pbase = p * k * 16, obase = p * 16;
      let a0 = 0, a1 = 0, a2 = 0, a3 = 0, a4 = 0, a5 = 0, a6 = 0, a7 = 0;
      let a8 = 0, a9 = 0, a10 = 0, a11 = 0, a12 = 0, a13 = 0, a14 = 0, a15 = 0;
      for (let z = 0; z < n; z++) {
        const kk = nz[z];
        const xv = x[xb + kk];
        const wb = pbase + kk * 16;
        a0 = M(xv * data[wb] + a0); a1 = M(xv * data[wb + 1] + a1); a2 = M(xv * data[wb + 2] + a2); a3 = M(xv * data[wb + 3] + a3);
        a4 = M(xv * data[wb + 4] + a4); a5 = M(xv * data[wb + 5] + a5); a6 = M(xv * data[wb + 6] + a6); a7 = M(xv * data[wb + 7] + a7);
        a8 = M(xv * data[wb + 8] + a8); a9 = M(xv * data[wb + 9] + a9); a10 = M(xv * data[wb + 10] + a10); a11 = M(xv * data[wb + 11] + a11);
        a12 = M(xv * data[wb + 12] + a12); a13 = M(xv * data[wb + 13] + a13); a14 = M(xv * data[wb + 14] + a14); a15 = M(xv * data[wb + 15] + a15);
      }
      const yb = yOff + r * o + obase;
      if (bias) {
        y[yb] = M(a0 + bias[obase]); y[yb + 1] = M(a1 + bias[obase + 1]); y[yb + 2] = M(a2 + bias[obase + 2]); y[yb + 3] = M(a3 + bias[obase + 3]);
        y[yb + 4] = M(a4 + bias[obase + 4]); y[yb + 5] = M(a5 + bias[obase + 5]); y[yb + 6] = M(a6 + bias[obase + 6]); y[yb + 7] = M(a7 + bias[obase + 7]);
        y[yb + 8] = M(a8 + bias[obase + 8]); y[yb + 9] = M(a9 + bias[obase + 9]); y[yb + 10] = M(a10 + bias[obase + 10]); y[yb + 11] = M(a11 + bias[obase + 11]);
        y[yb + 12] = M(a12 + bias[obase + 12]); y[yb + 13] = M(a13 + bias[obase + 13]); y[yb + 14] = M(a14 + bias[obase + 14]); y[yb + 15] = M(a15 + bias[obase + 15]);
      } else {
        y[yb] = a0; y[yb + 1] = a1; y[yb + 2] = a2; y[yb + 3] = a3; y[yb + 4] = a4; y[yb + 5] = a5; y[yb + 6] = a6; y[yb + 7] = a7;
        y[yb + 8] = a8; y[yb + 9] = a9; y[yb + 10] = a10; y[yb + 11] = a11; y[yb + 12] = a12; y[yb + 13] = a13; y[yb + 14] = a14; y[yb + 15] = a15;
      }
    }
    for (let j = 0; j < rem; j++) {
      let a = 0;
      for (let z = 0; z < n; z++) { const kk = nz[z]; a = M(x[xb + kk] * data[wbase + kk * rem + j] + a); }
      y[yOff + r * o + c0 + j] = bias ? M(a + bias[c0 + j]) : a;
    }
  }
}

// ---------------------------------------------------------------------------------------------------------------
// numpy default_rng(seed).random(): SeedSequence -> PCG64 (XSL-RR)

const U32 = (x) => x >>> 0;
const IMUL = Math.imul;
function seedSeq(entropy, nWords) {
  const INIT_A = 0x43b0d7e5, MULT_A = 0x931e8875, INIT_B = 0x8b51f9dd, MULT_B = 0x58f38ded;
  const MIX_L = 0xca01f9dd, MIX_R = 0x4973f715;
  let hc = INIT_A;
  const hash = (v) => {
    v = U32(v ^ hc);
    hc = U32(IMUL(hc, MULT_A));
    v = U32(IMUL(v, hc));
    return U32(v ^ (v >>> 16));
  };
  const mix = (x, y) => {
    const r = U32(IMUL(MIX_L, x) - IMUL(MIX_R, y));
    return U32(r ^ (r >>> 16));
  };
  const pool = [0, 0, 0, 0];
  for (let i = 0; i < 4; i++) pool[i] = hash(entropy[i] ?? 0);
  for (let s = 0; s < 4; s++) for (let dst = 0; dst < 4; dst++) if (s !== dst) {
    const h = hash(pool[s]);
    pool[dst] = mix(pool[dst], h);
  }
  for (let ei = 4; ei < entropy.length; ei++) for (let dst = 0; dst < 4; dst++) {
    const h = hash(entropy[ei]);
    pool[dst] = mix(pool[dst], h);
  }
  let hb = INIT_B;
  const out = [];
  for (let i = 0; i < nWords; i++) {
    let v = U32(pool[i % 4] ^ hb);
    hb = U32(IMUL(hb, MULT_B));
    v = U32(IMUL(v, hb));
    out.push(U32(v ^ (v >>> 16)));
  }
  return out;
}
const MASK128 = (1n << 128n) - 1n;
const MASK64 = (1n << 64n) - 1n;
const PCG_MULT = 0x2360ED051FC65DA44385DF649FCCF645n;
class Pcg64 {
  constructor(seed) {
    const w = seedSeq([U32(seed)], 8);
    const v = [];
    for (let i = 0; i < 4; i++) v.push(BigInt(w[2 * i]) | (BigInt(w[2 * i + 1]) << 32n));
    const s = (v[0] << 64n) | v[1];
    const inc = (v[2] << 64n) | v[3];
    this.state = 0n;
    this.inc = ((inc << 1n) | 1n) & MASK128;
    this.step();
    this.state = (this.state + s) & MASK128;
    this.step();
  }
  step() { this.state = (this.state * PCG_MULT + this.inc) & MASK128; }
  nextU64() {
    this.step();
    const s = this.state;
    const x = (((s >> 64n) ^ s) & MASK64);
    const r = Number((s >> 122n) & 0x3fn);
    return r === 0 ? x : (((x >> BigInt(r)) | (x << BigInt(64 - r))) & MASK64);
  }
  nextF64() {
    return Number(this.nextU64() >> 11n) * (1.0 / 9007199254740992.0);
  }
}
function invCdf(p, u) {
  const c = new Float32Array(p.length);
  let acc = 0;
  for (let i = 0; i < p.length; i++) { acc += p[i]; c[i] = acc; }
  const v = F1(Math.max(u, 1e-7) * c[c.length - 1]);
  let idx = -1;
  for (let i = 0; i < c.length; i++) if (c[i] >= v) { idx = i; break; }
  if (idx < 0) idx = p.length;
  return Math.min(idx, p.length - 1);
}

// ---------------------------------------------------------------------------------------------------------------
// layer potential (lpfeat.rs)

function lpParseTable(v) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error('lp table: not an object');
  const Tset = new Set(Object.keys(v.T || {}));
  const casts = new Map();
  for (const [f, m] of Object.entries(v.casts || {})) {
    const mm = new Map();
    for (const [k, a] of Object.entries(m)) {
      if (!Array.isArray(a)) throw new Error('lp table: casts pair');
      const x = asF(a[0]), y = asF(a[1]);
      if (x === undefined || y === undefined) throw new Error('lp table: casts value');
      mm.set(k, [x, y]);
    }
    casts.set(f, mm);
  }
  const rates = new Map();
  for (const [k, m] of Object.entries(v.rates || {})) {
    const mm = new Map();
    for (const [g, r] of Object.entries(m)) { const x = asF(r); if (x !== undefined) mm.set(g, x); }
    rates.set(k, mm);
  }
  const gar = new Map();
  for (const [gid, g] of Object.entries(v.gar || {})) {
    const s = g.sm && typeof g.sm === 'object' && !Array.isArray(g.sm) ? g.sm : null;
    const b = (x) => x === true;
    const o = (x) => (typeof x === 'string' && x.length > 0 ? x : null);
    gar.set(gid, {
      ib: b(g.ib), ab: b(g.ab), ex: asF(g.ex) ?? null, gr: o(g.gr), chk: o(g.chk), all: b(g.all), rowr: b(g.rowr), sf: b(g.sf),
      ev: o(g.ev) ?? '', n: asF(g.n) ?? 0.0, cap: asF(g.cap) ?? Infinity, bt: o(g.bt) ?? 'bond_by_id', bids: strs(g.bids), brid: o(g.brid),
      tmp: b(g.tmp), lvl: b(g.lvl),
      sm: s ? { glob: b(s.glob), rid: o(s.rid), need: strs(s.need), bySelf: b(s.self), flat: asF(s.flat) ?? null, fac: asF(s.fac) ?? null, excl: b(s.excl) } : null,
    });
  }
  const pieces = new Map();
  for (const [f, p] of Object.entries(v.pieces || {})) {
    pieces.set(f, { g: strs(p.g), gold: p.gold === true, tier: asF(p.tier) ?? 1.0, bonds: strs(p.bonds), hk: (typeof p.hk === 'number' ? p.hk : 0) & 0xff });
  }
  const items = new Map();
  for (const [k, r] of Object.entries(v.items || {})) items.set(k, [r.c === true, typeof r.b === 'string' && r.b.length > 0 ? r.b : null]);
  const grids = new Map();
  for (const [k, g] of Object.entries(v.grids || {})) {
    const out = [];
    if (Array.isArray(g)) for (const x of g) {
      if (!Array.isArray(x)) continue;
      if (!Number.isInteger(x[0]) || !Number.isInteger(x[1])) continue;
      out.push([x[0], x[1]]);
    }
    grids.set(k, out);
  }
  return { t: Tset, casts, rates, gar, pieces, items, grids, core: strs(v.core) };
}
const LPVEC = [[1, 0], [0, 1], [-1, 0], [0, -1]];
function lpRotate(dr, dc, d) {
  if (d === 0) return [dc, -dr];
  if (d === 3) return [-dr, -dc];
  if (d === 2) return [-dc, dr];
  return [dr, dc];
}
function lpHk(tab, form) { const p = tab.pieces.get(form); return p ? p.hk : 0; }
function lpCells(tab, rid, r, c, d) {
  const out = [];
  const g = tab.grids.get(rid);
  if (!g) return out;
  for (const [dr, dc] of g) {
    const [a, b] = lpRotate(dr, dc, d);
    const rr = r + a, cc = c + b;
    if (!out.some((x) => x[0] === rr && x[1] === cc)) out.push([rr, cc]);
  }
  return out;
}
function lpPieceBonds(tab, u) {
  const out = u.rec_bonds !== null ? u.rec_bonds.slice() : (tab.pieces.get(u.form)?.bonds ?? []).slice();
  if (u.items.length >= 2) {
    const recs = u.items.map((i) => tab.items.get(i) ?? [false, null]);
    if (recs.some((r) => r[0])) {
      const gb = [];
      for (const r of recs) { if (r[0]) continue; if (r[1] !== null && !gb.includes(r[1])) gb.push(r[1]); }
      for (const b of gb) if (!out.includes(b)) out.push(b);
    }
  }
  return out;
}
function lpIsMember(tab, o, bond, active) {
  if (o.bonds.includes(bond)) return true;
  return tab.core.includes(bond) && o.bonds.includes('maniShip') && active.has('maniShip');
}
function lpBuild(tab, ops, active) {
  for (const o of ops) { o.insts = []; o.extra = 0; }
  for (const o of ops) {
    for (const [gid, g] of o.g) {
      if (g.ab) o.insts.push({ gid, g, cap: g.cap });
      else if (g.ex !== null) o.extra += g.ex;
    }
  }
  const adds = [];
  const owned = new Set();
  for (let oi = 0; oi < ops.length; oi++) {
    const o = ops[oi];
    for (const [, g] of o.g) {
      if (g.gr === null) continue;
      const give = g.gr;
      const g2 = tab.gar.get(give);
      if (!g2 || !g2.ib) continue;
      const ok = (t) => (g.chk === null ? true : lpIsMember(tab, t, g.chk, active));
      const targets = [];
      if (g.all) { for (let t = 0; t < ops.length; t++) if (ok(ops[t])) targets.push(t); }
      else if (g.rowr) continue;
      else {
        if (g.sf && ok(o)) targets.push(oi);
        const [a, b] = LPVEC[o.dir];
        let f = -1;
        for (let t = ops.length - 1; t >= 0; t--) if (ops[t].r === o.r + a && ops[t].c === o.c + b) { f = t; break; }
        if (f >= 0 && ok(ops[f])) targets.push(f);
      }
      for (const t of targets) {
        const key = `${t}|${give}|${t !== oi ? oi : '-'}`;
        if (owned.has(key)) continue;
        owned.add(key);
        if (g2.ab) adds.push([t, { inst: { gid: give, g: g2, cap: g2.cap } }]);
        else if (g2.ex !== null) adds.push([t, { extra: g2.ex }]);
      }
    }
  }
  for (const [t, a] of adds) { if (a.inst) ops[t].insts.push(a.inst); else ops[t].extra += a.extra; }
  // cap raises (battle start, lineup order)
  for (let oi = 0; oi < ops.length; oi++) {
    const o = ops[oi];
    const orc = [o.r, o.c], odir = o.dir, obonds = o.bonds.slice(), gs = o.g.slice();
    for (const [, g] of gs) {
      const sm = g.sm;
      if (!sm) continue;
      if (!sm.glob && sm.rid === null) continue;
      let cs = null;
      if (!sm.glob) {
        cs = lpCells(tab, sm.rid, orc[0], orc[1], odir);
        if (sm.excl) cs = cs.filter((x) => !(x[0] === orc[0] && x[1] === orc[1]));
      }
      for (let ti = 0; ti < ops.length; ti++) {
        if (sm.bySelf && (ti === oi || !ops[ti].bonds.some((b) => obonds.includes(b)))) continue;
        if (sm.need.length && !sm.need.some((b) => lpIsMember(tab, ops[ti], b, active))) continue;
        if (cs && !cs.some((x) => x[0] === ops[ti].r && x[1] === ops[ti].c)) continue;
        for (const inst of ops[ti].insts) {
          if (!Number.isFinite(inst.cap)) continue;
          if (sm.flat !== null) inst.cap = inst.cap + sm.flat;
          else if (sm.fac !== null) inst.cap = Math.floor(inst.cap * (1.0 + sm.fac));
        }
      }
    }
  }
}
function lpNTargets(tab, oi, inst, ops, active) {
  const o = ops[oi], g = inst.g;
  const out = [];
  if (g.bt === 'bond_self') {
    for (const b of o.active) if (!out.includes(b)) out.push(b);
  } else if (g.bt === 'bond_allinrange') {
    const cs = lpCells(tab, g.brid ?? 'b-4', o.r, o.c, o.dir).filter((x) => !(x[0] === o.r && x[1] === o.c));
    for (let ti = 0; ti < ops.length; ti++) {
      const t = ops[ti];
      if (ti === oi || !cs.some((x) => x[0] === t.r && x[1] === t.c)) continue;
      for (const b of t.active) if (!out.includes(b)) out.push(b);
    }
  } else if (g.bt === 'bond_actived_maxstack') {
    return o.active.length === 0 ? 0 : 1;
  } else {
    for (const b of g.bids) if (active.has(b) && !out.includes(b)) out.push(b);
  }
  return out.length;
}
function lpPotential(tab, ops, active, tk, kind, suntOn) {
  lpBuild(tab, ops, active);
  let total = 0;
  const rt = tab.rates.get(kind);
  for (let oi = 0; oi < ops.length; oi++) {
    const o = ops[oi];
    for (const inst of o.insts) {
      const g = inst.g;
      const n = g.n * (g.lvl ? o.tier : 1.0);
      if (n <= 0) continue;
      const nt = lpNTargets(tab, oi, inst, ops, active);
      if (nt === 0) continue;
      let k = null;
      if (g.ev === 'gar_event_useskill') {
        const a = tab.casts.get(o.form)?.get(tk);
        k = a ? a[(o.gold && suntOn) ? 1 : 0] : 0.0;
      } else if (g.ev === 'gar_event_battlestart' || g.ev === 'gar_event_onstart') {
        k = 1.0;
      } else {
        const v = rt ? rt.get(inst.gid) : undefined;
        k = v === undefined ? null : v;
      }
      if (g.tmp) continue;
      const cap = inst.cap;
      let base = 0, events = 0;
      if (k !== null) {
        const nk = n * k;
        base = nk < cap ? nk : cap;
        if (Number.isFinite(cap)) { const c = Math.ceil(cap / n); events = c < k ? c : k; }
        else events = k;
      }
      const ex = o.extra * events;
      for (let i = 0; i < nt; i++) total += base + ex;
    }
  }
  return total;
}
function lpPairTable(tab, units, bonds, round, kind) {
  const p = units.length;
  const hk = units.map((u) => lpHk(tab, u.form));
  const v = new Array(p * p).fill(0);
  if (p < 2 || hk.every((k) => k === 0)) return [v, hk];
  const active = new Set();
  let sunt = 0;
  if (bonds && typeof bonds === 'object' && !Array.isArray(bonds)) {
    for (const [k, x] of Object.entries(bonds)) {
      const t = Array.isArray(x) ? asF(x[1]) : undefined;
      if (truthy(x) && t !== undefined && t > 0) active.add(k);
      if (k === 'suntShip') sunt = t ?? 0;
    }
  }
  const suntOn = sunt >= 2.0;
  let kk = `${kind}:${round}`;
  if (!tab.t.has(kk)) kk = (kind !== 'normal' && tab.t.has(kind)) ? kind : 'default';
  const tk = kk;
  const ops = units.map((u, i) => {
    const pc = tab.pieces.get(u.form);
    const pb = lpPieceBonds(tab, u);
    const activeB = pb.filter((b) => active.has(b));
    const g = [];
    if (pc) for (const gid of pc.g) { const gr = tab.gar.get(gid); if (gr) g.push([gid, gr]); }
    return {
      form: u.form, r: 0, c: 4 * i, dir: 1,
      tier: u.t !== null && u.t !== undefined ? u.t : (pc ? pc.tier : 1.0),
      gold: (pc ? pc.gold : false) || u.form.endsWith('_b'),
      g, bonds: pb, active: activeB, extra: 0, insts: [],
    };
  });
  const base = lpPotential(tab, ops, active, tk, kind, suntOn);
  for (let h = 0; h < p; h++) {
    const at = hk[h] === 1 ? [0, 4 * h + 1] : hk[h] === 2 ? [0, 4 * h - 1] : hk[h] === 3 ? [1, 4 * h] : null;
    if (!at) continue;
    for (let w = 0; w < p; w++) {
      if (w === h) continue;
      ops[w].r = at[0]; ops[w].c = at[1];
      v[h * p + w] = lpPotential(tab, ops, active, tk, kind, suntOn) - base;
      ops[w].r = 0; ops[w].c = 4 * w;
    }
  }
  return [v, hk];
}
function lpScaled(v, hk) {
  const p = hk.length;
  const out = new Float32Array(p * p);
  for (let h = 0; h < p; h++) {
    if (hk[h] === 0) continue;
    for (let w = 0; w < p; w++) {
      const x = v[h * p + w];
      out[h * p + w] = F1((x < 64.0 ? x : 64.0) / 16.0);
    }
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// the bundle

function terrainField(v) {
  if (!v || typeof v !== 'object') return null;
  if (!Array.isArray(v.stages) || !Array.isArray(v.cells)) return null;
  const names = strs(v.stages);
  const cells = v.cells;
  const rows = [];
  for (let i = 0; i < names.length; i++) {
    const row = new Uint8Array(G + 1);
    const cs = Array.isArray(cells[i]) ? cells[i] : [];
    for (const e of cs) {
      if (!Array.isArray(e)) continue;
      const j = asF(e[0]), id = asF(e[1]);
      if (j === undefined || id === undefined) continue;
      if (j < G) row[Math.trunc(j)] = Math.trunc(id) & 0xff;
    }
    rows.push(row);
  }
  return [names, rows];
}

export class GenRs {
  /** @param {string | Uint8Array | ArrayBuffer} src a bundle path (Node) or the bundle's bytes (browser or Node) */
  constructor(src) {
    let bytes, path;
    if (typeof src === 'string') {
      bytes = new Uint8Array(process.getBuiltinModule('node:fs').readFileSync(src));
      path = src;
    } else {
      bytes = src instanceof Uint8Array ? src : new Uint8Array(src);
      path = 'bytes';
    }
    const magic = String.fromCharCode(...bytes.subarray(0, 8));
    if (bytes.length < 16 || !['SHGENRS1', 'SHGENRS2', 'SHGENRS3', 'SHGENRS4'].includes(magic)) {
      throw new Error(`ECON_GEN_RS ${path}: not an export_gen_rs.py bundle`);
    }
    const hl = Number(new DataView(bytes.buffer, bytes.byteOffset + 8, 8).getBigUint64(0, true));
    const text = new TextDecoder('utf-8');
    let head;
    try { head = JSON.parse(text.decode(bytes.subarray(16, 16 + hl))); }
    catch (e) { throw new Error(`ECON_GEN_RS ${path}: header: ${e.message}`); }
    const blobBytes = bytes.subarray(16 + hl);
    const nf = Math.floor(blobBytes.length / 4);
    const ab = new ArrayBuffer(nf * 4);
    new Uint8Array(ab).set(blobBytes.subarray(0, nf * 4));
    const floats = new Float32Array(ab);
    this.path = path;
    const cfg = head.cfg;
    const u = (k) => {
      const x = cfg[k];
      if (typeof x !== 'number') throw new Error(`ECON_GEN_RS: cfg.${k}`);
      return Math.trunc(x);
    };
    const d = u('d'), heads = u('heads'), dh = u('dh'), fsDim = u('FS'), fg = u('FG'), fe = u('FE'), nb = u('NB'), nl = u('L');
    if ((cfg.cond_start || 0) !== 0) throw new Error('ECON_GEN_RS: cond_start generators are not ported');
    const tens = new Map();
    for (const t of head.tensors) tens.set(t[0], { shape: t[1], off: t[2] });
    const get = (name, shape) => {
      const t = tens.get(name);
      if (!t) throw new Error(`ECON_GEN_RS: no tensor ${name}`);
      if (t.shape.length !== shape.length || t.shape.some((x, i) => x !== shape[i])) throw new Error(`ECON_GEN_RS: ${name} shape`);
      let n = 1;
      for (const s of shape) n *= s;
      return floats.subarray(t.off, t.off + n);
    };
    const lin = (name, i, o) => ({ w: Packed.fromOxk(get(`${name}.weight`, [o, i]), o, i), b: get(`${name}.bias`, [o]), k: i, o });
    const ln = (name, n) => ({ g: get(`${name}.weight`, [n]), b: get(`${name}.bias`, [n]) });
    const layers = [];
    for (let l = 0; l < nl; l++) {
      const p = `enc.layers.${l}`;
      layers.push({
        ln1: ln(`${p}.norm1`, d),
        qkv: { w: Packed.fromOxk(get(`${p}.self_attn.in_proj_weight`, [3 * d, d]), 3 * d, d), b: get(`${p}.self_attn.in_proj_bias`, [3 * d]) },
        out: lin(`${p}.self_attn.out_proj`, d, d),
        ln2: ln(`${p}.norm2`, d),
        ff1: lin(`${p}.linear1`, d, 4 * d),
        ff2: lin(`${p}.linear2`, 4 * d, d),
      });
    }
    const pin = 32 + fsDim + 8 + 8 + 1 + 16 + 16 + 8 + GEO;
    const net = {
      d, heads, dh, fs: fsDim, fg, fe, nb,
      idemb: get('idemb.weight', [nb, 32]), kemb: get('kemb.weight', [4, 8]),
      remb: get('remb.weight', [NR + 1, 16]), cemb: get('cemb.weight', [NC + 1, 16]),
      demb: get('demb.weight', [5, 8]), clsemb: get('clsemb.weight', [3, 8]), pclsemb: get('pclsemb.weight', [3, 8]),
      semb: get('semb.weight', [16, 16]), bemb: get('bemb.weight', [20, 16]), typ: get('typ.weight', [3, d]),
      pieceIn0: lin('piece_in.0', pin, d), pieceIn1: lin('piece_in.2', d, d),
      tileIn0: lin('tile_in.0', 46, d), tileIn1: lin('tile_in.2', d, d),
      globIn0: lin('glob_in.0', fg + fe + 16 + 16 + 2, d), globIn1: lin('glob_in.2', d, d),
      layers, norm: ln('norm', d),
      ph0: lin('piece_head.0', 2 * d, d), ph2: lin('piece_head.2', d, 1),
      pu: lin('pu', d, dh), tv: lin('tv', d, dh), gg: lin('gg', GEO + 2, dh), dd: get('dd.weight', [4, dh]),
      fr: lin('fr', d, dh), bh: lin('bh', d, dh), gc: lin('gc', d, dh),
      phLn: ln('place_head.0', dh), ph2b: lin('place_head.2', dh, dh), ph4: lin('place_head.4', dh, 1),
      teremb: tens.has('teremb.weight') ? (() => {
        const s = tens.get('teremb.weight').shape;
        if (s.length !== 2 || s[1] !== d) throw new Error(`ECON_GEN_RS: teremb.weight shape ${JSON.stringify(s)}`);
        return get('teremb.weight', s);
      })() : null,
      lpg: tens.has('lpg.weight') ? Packed.fromOxk(get('lpg.weight', [dh, 2]), dh, 2) : null,
      lpp: tens.has('lpp.weight') ? Packed.fromOxk(get('lpp.weight', [d, 4]), d, 4) : null,
      sumemb: tens.has('sumemb.weight') ? get('sumemb.weight', [SUMMON_ROWS, d]) : null,
      gate: tens.has('gate.weight') ? lin('gate', 2 * d, 1) : null,
    };
    if ((net.sumemb !== null) !== (net.gate !== null)) throw new Error(`ECON_GEN_RS ${path}: sumemb.weight and gate go together`);
    if ((net.lpg !== null) !== (net.lpp !== null)) throw new Error(`ECON_GEN_RS ${path}: lpg.weight and lpp.weight go together`);
    const t = head.tab;
    const bond = strs(t.bond);
    const bi = new Map();
    bond.forEach((b, i) => { if (!bi.has(b)) bi.set(b, i); });
    const chess = new Map();
    for (const [cid, c] of Object.entries(t.chess)) {
      chess.set(cid, {
        sid: Math.trunc(c.sid), tier: asF(c.tier) ?? null, position: typeof c.position === 'string' ? c.position : null,
        hitfly: c.hitfly === true, bonds: strs(c.bonds), gk: (Array.isArray(c.gk) ? c.gk : []).map((x) => Math.trunc(asF(x) ?? 0)),
        rg: pairs(c.rg), pcls: Math.trunc(c.pcls) & 0xff,
      });
    }
    const stages = new Map();
    for (const [sid, st] of Object.entries(t.stages)) {
      const m = new Map();
      for (const [k, v] of Object.entries(st)) m.set(k, pairs(v));
      stages.set(sid, m);
    }
    const tabChess = new Map();
    for (const [cid, c] of Object.entries(t.tab_chess)) {
      tabChess.set(cid, { place: typeof c.place === 'string' ? c.place : 'all', tokens: strs(c.tokens), owner: pairs(c.owner) });
    }
    const basei = new Map(Object.entries(t.basei).map(([k, v]) => [k, Math.trunc(v)]));
    const eki = new Map(Object.entries(t.eki).map(([k, v]) => [k, Math.trunc(v)]));
    const stagesIdx = strs(t.stages_idx);
    const sti = new Map();
    stagesIdx.forEach((s, i) => { if (!sti.has(s)) sti.set(s, i); });
    let terrain = [];
    const tf = terrainField(t.terrain);
    if (tf) {
      const [names, rows] = tf;
      terrain = stagesIdx.map((s) => {
        const i = names.indexOf(s);
        return i >= 0 ? rows[i] : new Uint8Array(G + 1);
      });
    } else if (net.teremb !== null) {
      throw new Error(`ECON_GEN_RS ${path}: a terrain tensor without the terrain table`);
    }
    if (net.teremb !== null) {
      const n = Math.floor(net.teremb.length / d);
      for (const row of terrain) for (const x of row) if (x >= n) throw new Error(`ECON_GEN_RS ${path}: terrain ids past the embedding`);
    }
    let lp = null;
    if (t.lp && typeof t.lp === 'object' && net.lpg !== null) lp = lpParseTable(t.lp);
    else if (net.lpg !== null) throw new Error(`ECON_GEN_RS ${path}: lp weights without the lp table`);
    const sumrow = new Map();
    strs(t.sumids).forEach((k, i) => { if (i + 1 < SUMMON_ROWS) sumrow.set(k, i + 1); });
    const tokRange = new Map();
    if (t.tok_range && typeof t.tok_range === 'object') {
      for (const [k, v] of Object.entries(t.tok_range)) {
        const vars = new Map();
        if (v.v && typeof v.v === 'object') for (const [ok, ov] of Object.entries(v.v)) vars.set(ok, pairs(ov));
        tokRange.set(k, { g: pairs(v.g), v: vars });
      }
    }
    if (net.gate !== null && t.sumids === undefined) throw new Error(`ECON_GEN_RS ${path}: the summon phase without tab.sumids`);
    const nbond = bond.length;
    this.tab = {
      bi, nbond, ngk: Math.trunc(t.ngk), basei, eki, ne: Math.trunc(t.ne), sti,
      bosses: strs(t.bosses), chess, stages, tabChess,
      tabTokens: new Map(Object.entries(t.tab_tokens).map(([k, v]) => [k, typeof v === 'string' ? v : 'all'])),
      tokInside: new Set(strs(t.tok_inside)), tokOutside: new Set(strs(t.tok_outside)),
      adjToken: typeof t.adj_token === 'string' ? t.adj_token : '',
      log1p: Float32Array.from((Array.isArray(t.log1p) ? t.log1p : []).map((x) => F1(asF(x) ?? 0))),
      terrain, lp, sumrow, tokRange,
    };
    if (net.fs !== 8 + nbond + this.tab.ngk || net.fg !== 8 + 3 * nbond || net.fe !== this.tab.ne) {
      throw new Error('ECON_GEN_RS: the tables do not match the weights');
    }
    this.net = net;
    this.version = typeof t.version === 'string' ? t.version : '?';
    this.hasTerrain = net.teremb !== null;
    this.hasLp = net.lpg !== null;
    this.hasSummon = net.gate !== null;
    // Reusable per-instance scratch (worker: one instance, sequential requests). Buffers only grow to the largest
    // state seen; every step/request overwrites the slice it reads. Returned plans do not alias these buffers.
    this._ws = new Map();
    this._packed = new Map();
    this._pc = null;
  }
  projCache() {
    let pc = this._pc;
    if (!pc) {
      pc = this._pc = {
        first: true, pieceKey: new Int32Array(0), tileKey: new Int32Array(0),
        pieceX: new Float32Array(0), tileX: new Float32Array(0), tv: new Float32Array(0),
        pxRow: new Float32Array(0), txRow: new Float32Array(0), h1Row: new Float32Array(0),
      };
    }
    return pc;
  }
  buf(name, len) {
    let a = this._ws.get(name);
    if (!a || a.length < len) { a = new Float32Array(len); this._ws.set(name, a); }
    return a;
  }
  ibuf(name, len) {
    let a = this._ws.get(name);
    if (!a || a.length < len) { a = new Int32Array(len); this._ws.set(name, a); }
    return a;
  }
  packed(name, k, o) {
    let p = this._packed.get(name);
    if (!p || p.k !== k || p.o !== o) { p = Packed.create(k, o); this._packed.set(name, p); }
    return p;
  }

  // ---- table queries (online.py) ----
  pieceClass(p) {
    const tab = this.tab;
    const r = recOf(p);
    if (!r) {
      const c = tab.chess.get(pstr(p, 'id') ?? '');
      return c ? c.pcls : C_ANY;
    }
    const posRaw = typeof r.position === 'string' && r.position.length > 0 ? r.position : 'ALL';
    const pos = posRaw.toUpperCase();
    if (pos === 'MELEE' && r.placeOnRanged !== true) return C_MELEE;
    return C_ANY;
  }
  rangeOf(p) {
    const tab = this.tab;
    const r = recOf(p);
    if (r) { const g = pairs(r.rangeGrid); if (g.length) return g; }
    const c = tab.chess.get(pstr(p, 'id') ?? '');
    return c ? c.rg.slice() : [[0, 0]];
  }
  piecePlace(p) {
    const tab = this.tab;
    if (pstr(p, 'kind') === 'token') return tab.tabTokens.get(pstr(p, 'id') ?? '') ?? 'all';
    if (recOf(p)) return this.pieceClass(p) === C_MELEE ? 'melee' : 'all';
    const c = tab.tabChess.get(pstr(p, 'id') ?? '');
    return c ? c.place : 'all';
  }
  ownerCells(ownerId, tokenId, r, c, d) {
    const adj = [[0, 1], [1, 0], [0, -1], [-1, 0]];
    const grid = tokenId === this.tab.adjToken ? adj : (this.tab.tabChess.get(ownerId)?.owner ?? []);
    return grid.map(([dr, dc]) => { const [a, b] = rot(dr, dc, d); return [r + a, c + b]; });
  }
  tokenClass(tid) {
    const s = this.tab.tabTokens.get(tid);
    if (s === 'melee') return C_MELEE;
    if (s === 'high') return C_HIGH;
    return C_ANY;
  }
  tokenRange(tid, ownerId) {
    const e = this.tab.tokRange.get(tid);
    if (!e) return [[0, 0]];
    const alt = ownerId.endsWith('_b') ? ownerId.slice(0, -2) + '_a' : ownerId;
    for (const k of [ownerId, alt]) {
      const g = e.v.get(k);
      if (g && g.length) return g.slice();
    }
    return e.g.length ? e.g.slice() : [[0, 0]];
  }
  summonCopies(s) {
    const dm = new Set();
    if (Array.isArray(s.deployMap)) for (const e of s.deployMap) { if (Array.isArray(e) && typeof e[0] === 'string') dm.add(e[0]); }
    const field = [];
    if (Array.isArray(s.pieces)) for (const p of s.pieces) {
      if (isKind(p)) continue;
      const at = atOf(p);
      if (at !== undefined && dm.has(at)) field.push(uidStr(p));
    }
    const out = [];
    if (Array.isArray(s.summons)) for (const m of s.summons) {
      const ownUid = m && 'own' in m ? vstr(m.own) : '';
      if (!field.includes(ownUid) || (m && m.sim === false)) continue;
      const at = atOf(m) ?? null;
      if (at !== null && !dm.has(at)) continue;
      const nRaw = asF(m?.n);
      const n = nRaw !== undefined && nRaw !== 0 ? Math.trunc(nRaw) : 1;
      for (let j = 0; j < Math.max(n, 1); j++) {
        out.push({ uid: m ? m.uid : null, id: pstr(m, 'id') ?? '', own: m ? m.own : null, at, j });
      }
    }
    return out;
  }
  tokenOwners(pieces) {
    const tab = this.tab;
    const out = [];
    const field = [];
    for (let i = 0; i < pieces.length; i++) if (!isKind(pieces[i]) && atOf(pieces[i]) !== undefined) field.push(i);
    for (let ti = 0; ti < pieces.length; ti++) {
      const t = pieces[ti];
      if (pstr(t, 'kind') !== 'token' || atOf(t) === undefined) continue;
      const tid = pstr(t, 'id') ?? '';
      if (!tab.tokInside.has(tid) && !tab.tokOutside.has(tid)) continue;
      const cands = field.filter((i) => {
        const c = tab.tabChess.get(pstr(pieces[i], 'id') ?? '');
        return c ? c.tokens.includes(tid) : false;
      });
      if (cands.length === 0) { out.push([ti, [], 0]); continue; }
      if (cands.length === 1) { out.push([ti, cands, 1]); continue; }
      const [tr, tc] = rcOf(atOf(t)) ?? [-99, -99];
      const inside = tab.tokInside.has(tid);
      const fit = cands.filter((i) => {
        const p = pieces[i];
        const [pr, pc] = rcOf(atOf(p)) ?? [-99, -99];
        const cells = this.ownerCells(pstr(p, 'id') ?? '', tid, pr, pc, pdir(p));
        const hit = cells.some((x) => x[0] === tr && x[1] === tc);
        return hit === inside;
      });
      if (fit.length === 1) out.push([ti, fit, 2]); else out.push([ti, cands, 3]);
    }
    return out;
  }
  routeTiles(stage, r) {
    const s = r.s, e = r.e;
    if (!truthy(s) || !truthy(e)) return [];
    const gp = this.tab.stages.get(stage);
    if (!gp) throw new Error(`error KeyError('${stage}')`);
    const key = `${pyNum(s[0])},${pyNum(s[1])}->${pyNum(e[0])},${pyNum(e[1])}`;
    if (pstr(r, 'm') !== 'FLY') { const p = gp.get(key); if (p) return p.map((x) => [x[0], x[1]]); }
    const f = (v) => asF(v) ?? 0;
    const s0 = f(s[0]), s1 = f(s[1]), e0 = f(e[0]), e1 = f(e[1]);
    let n = Math.max(Math.abs(e0 - s0), Math.abs(e1 - s1));
    if (n === 0) n = 1;
    const cnt = Math.trunc(n);
    const out = [];
    for (let k = 0; k <= cnt; k++) {
      out.push([roundTiesEven(s0 + (e0 - s0) * k / n), roundTiesEven(s1 + (e1 - s1) * k / n)]);
    }
    return out;
  }

  feats(s, sm) {
    const tab = this.tab;
    if (!s || !Array.isArray(s.pieces)) throw new Error("error KeyError('pieces')");
    const orig = s.pieces;
    const smOn = sm && s.summons !== null && s.summons !== undefined;
    const cps = smOn ? this.summonCopies(s) : [];
    let enc;
    if (smOn) {
      enc = orig.filter((p) => atOf(p) !== undefined);
      cps.forEach((c, ci) => {
        if (c.at === null) enc.push({ uid: ['stack', c.uid, c.j], id: c.id, kind: 'token', at: null, _sm: ci });
      });
      for (const p of orig) if (atOf(p) === undefined) enc.push(p);
    } else enc = orig.slice();
    const sn = Math.min(enc.length, T);
    const pieces = enc.slice(0, sn);
    const fs = 8 + tab.nbond + tab.ngk;
    const posI = (p) => {
      const t = (typeof p === 'string' && p.length > 0 ? p : 'ALL').toUpperCase();
      return t === 'MELEE' ? 0 : t === 'RANGED' ? 1 : 2;
    };
    const sid = new Array(sn).fill(0);
    const sf = new Float32Array(sn * fs);
    for (let i = 0; i < sn; i++) {
      const p = pieces[i];
      const row = i * fs;
      if (isKind(p) && pstr(p, 'kind') !== 'chess') { sf[row] = 1.0; continue; }
      const id = pstr(p, 'id') ?? '';
      const c = tab.chess.get(id);
      const rec = recOf(p);
      sid[i] = c ? c.sid : (tab.basei.get(id) ?? 0);
      sf[row + 1] = F1(asF(p.e) ?? 0);
      const pt = asF(p.t), ct = c ? c.tier : null;
      const t = pt !== undefined && pt !== 0 ? pt : (ct !== null && ct !== 0 ? ct : 0);
      sf[row + 2] = F1(t / 6.0);
      sf[row + 3] = F1((Array.isArray(p.it) ? p.it.length : 0) / 3.0);
      let position, hitfly, bonds;
      if (rec) {
        position = typeof rec.position === 'string' ? rec.position : null;
        hitfly = truthyField(rec, 'canHitFly');
        bonds = strs(rec.bonds);
      } else if (c) { position = c.position; hitfly = c.hitfly; bonds = c.bonds; }
      else { position = null; hitfly = false; bonds = []; }
      sf[row + 4 + posI(position)] = 1.0;
      sf[row + 7] = hitfly ? 1.0 : 0.0;
      for (const b of bonds) { const j = tab.bi.get(b); if (j !== undefined) sf[row + 8 + j] = 1.0; }
      if (c) for (const j of c.gk) sf[row + 8 + tab.nbond + j] = 1.0;
    }
    const num = (k) => asF(s[k]) ?? 0;
    const gl = new Float32Array(8 + 3 * tab.nbond);
    gl[0] = F1(num('round') / 15.0);
    gl[1] = truthyField(s, 'boss') ? 1.0 : 0.0;
    gl[2] = F1(num('lp') / 30.0);
    gl[3] = F1(num('lvl') / 6.0);
    gl[4] = F1(num('cap') / 10.0);
    gl[5] = F1(num('actLayers') / 350.0);
    gl[6] = truthyField(s, 'hidden') ? 1.0 : 0.0;
    if (s.bonds && typeof s.bonds === 'object' && !Array.isArray(s.bonds)) {
      for (const [k, v] of Object.entries(s.bonds)) {
        const j = tab.bi.get(k);
        if (j === undefined) continue;
        const o = 8 + 3 * j;
        const f = (i) => (Array.isArray(v) ? asF(v[i]) ?? 0 : 0);
        gl[o] = F1(f(0) / 6.0); gl[o + 1] = F1(f(1) / 3.0); gl[o + 2] = F1(f(2) / 200.0);
      }
    }
    const ecnt = new Float32Array(tab.ne);
    const enemies = s.wave && typeof s.wave === 'object' ? s.wave.enemies : undefined;
    if (enemies && typeof enemies === 'object' && !Array.isArray(enemies)) {
      for (const [k, n] of Object.entries(enemies)) {
        const j = tab.eki.get(k);
        if (j !== undefined) ecnt[j] = F1(ecnt[j] + F1(asF(n) ?? 0));
      }
    }
    for (let i = 0; i < ecnt.length; i++) {
      const v = ecnt[i];
      if (v >= 0 && Number.isInteger(v) && v < tab.log1p.length) ecnt[i] = tab.log1p[v];
      else ecnt[i] = F1(Math.log1p(v));
    }
    const stageS = pstr(s, 'stage') ?? '';
    const stage = tab.sti.get(stageS) ?? 0;
    const bossIdS = pstr(s, 'bossId');
    const bidx = bossIdS !== undefined ? tab.bosses.indexOf(bossIdS) : -1;
    const bossid = bidx >= 0 ? bidx : 0;
    if (!Array.isArray(s.deployMap)) throw new Error("error KeyError('deployMap')");
    const dmap = [];
    for (const e of s.deployMap) {
      if (!Array.isArray(e) || typeof e[0] !== 'string') throw new Error('error bad deployMap');
      const ti = tileIndex(e[0]);
      if (ti === undefined) throw new Error('error bad deployMap');
      dmap.push([ti, e[1] === 'melee' ? T_MELEE : T_RANGED]);
    }
    dmap.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const tpos = new Map();
    dmap.forEach(([t], j) => { tpos.set(t, j); });
    const kind = new Array(sn).fill(K_PAD);
    const pcls = new Array(sn).fill(C_ANY);
    const rg = Array.from({ length: sn }, () => [[0, 0]]);
    const tok = new Array(sn).fill(-1), tokd = new Array(sn).fill(0);
    const ys = new Array(sn).fill(-1), ds = new Array(sn).fill(0);
    for (let i = sn; i < enc.length; i++) if (atOf(enc[i]) !== undefined) throw new Error('board piece past slot 24');
    const ssl = [];
    const smid = new Array(sn).fill(0);
    const rows = new Array(sn).fill(null);
    const idOfUid = (u) => {
      const us = vstr(u);
      for (const p of orig) if (uidStr(p) === us) return pstr(p, 'id') ?? '';
      return '';
    };
    for (let i = 0; i < sn; i++) {
      const p = pieces[i];
      const at = atOf(p);
      if (isKind(p)) {
        let ci;
        if (p._sm !== undefined && p._sm !== null) ci = Math.trunc(asF(p._sm) ?? 0);
        else {
          ci = cps.findIndex((c) => c.at !== null && vstr(c.uid) === uidStr(p));
          if (ci < 0) ci = undefined;
        }
        const tid = pstr(p, 'id') ?? '';
        if (smOn && pstr(p, 'kind') === 'token') smid[i] = tab.sumrow.get(tid) ?? 0;
        if (ci !== undefined) {
          kind[i] = K_TOKEN; pcls[i] = this.tokenClass(tid);
          rg[i] = this.tokenRange(tid, idOfUid(cps[ci].own));
          ssl.push([i, ci]); rows[i] = { t: 'sm', uid: cps[ci].uid };
          continue;
        }
        kind[i] = at !== undefined ? K_TOKEN : K_PAD;
        if (at !== undefined) {
          rows[i] = { t: 'fix', uid: p.uid, at, d: pdir(p) };
          const t = tileIndex(at);
          const j = t !== undefined ? tpos.get(t) : undefined;
          if (j !== undefined) { tok[i] = j; tokd[i] = di(pdir(p)) ?? 1; }
        }
        continue;
      }
      if (at === undefined) { kind[i] = K_BENCH; pcls[i] = this.pieceClass(p); rg[i] = this.rangeOf(p); continue; }
      pcls[i] = this.pieceClass(p); rg[i] = this.rangeOf(p);
      const t = tileIndex(at);
      const j = t !== undefined ? tpos.get(t) : undefined;
      if (j === undefined) { kind[i] = K_TOKEN; rows[i] = { t: 'fix', uid: p.uid, at, d: pdir(p) }; continue; }
      kind[i] = K_FIELD; rows[i] = { t: 'op', uid: p.uid };
      const tc = dmap[j][1];
      const legal = pcls[i] === C_MELEE ? tc === T_MELEE : pcls[i] === C_HIGH ? tc === T_RANGED : true;
      if (!legal) pcls[i] = C_ANY;
      ys[i] = j; ds[i] = di(pdir(p)) ?? 1;
    }
    let fsl = [];
    for (let i = 0; i < sn; i++) if (kind[i] === K_FIELD) fsl.push(i);
    if (fsl.length === 0) throw new Error('no operator on the board');
    const tiles = dmap.map((x) => x[0]);
    const tcls = dmap.map((x) => x[1]);
    const nt = tiles.length;
    const pn = fsl.length;
    const u2s = new Map();
    pieces.forEach((p, i) => { if (typeof p.uid === 'number' && Number.isInteger(p.uid)) u2s.set(p.uid, i); });
    const fq = (slot) => fsl.indexOf(slot);
    let xm = null;
    let prio = new Array(pn).fill(false), pinned = new Array(pn).fill(false);
    const owners = smOn ? [] : this.tokenOwners(enc);
    for (const [ti, own, how] of owners) {
      if (own.length === 0) continue;
      if (how === 3) {
        for (const o of own) {
          const u = enc[o]?.uid;
          const sl = typeof u === 'number' && Number.isInteger(u) ? u2s.get(u) : undefined;
          const q = sl !== undefined ? fq(sl) : -1;
          if (q >= 0) pinned[q] = true;
        }
        continue;
      }
      const o = enc[own[0]];
      const u = o?.uid;
      const sl = typeof u === 'number' && Number.isInteger(u) ? u2s.get(u) : undefined;
      const q = sl !== undefined ? fq(sl) : -1;
      if (q < 0) continue;
      prio[q] = true;
      if (xm === null) xm = new Array(pn * nt * 4).fill(true);
      const t = enc[ti];
      const [tr, tc] = rcOf(atOf(t)) ?? [-99, -99];
      const tid = pstr(t, 'id') ?? '';
      const inside = tab.tokInside.has(tid);
      for (let j = 0; j < nt; j++) {
        const r = ediv(tiles[j], NC), c = emod(tiles[j], NC);
        for (let d = 0; d < 4; d++) {
          const cells = this.ownerCells(pstr(o, 'id') ?? '', tid, r, c, DIRS[d]);
          const hit = cells.some((x) => x[0] === tr && x[1] === tc);
          if (hit !== inside) xm[(q * nt + j) * 4 + d] = false;
        }
      }
    }
    // route map -> float16
    const route = new Float32Array((G + 1) * 3);
    const routes = s.wave && Array.isArray(s.wave.routes) ? s.wave.routes : [];
    for (const r of routes) {
      if (!truthy(r) || (typeof r === 'object' && !Array.isArray(r) && Object.keys(r).length === 0)) continue;
      const tl = this.routeTiles(stageS, r);
      const l = Math.max(tl.length - 1, 1);
      const fly = pstr(r, 'm') === 'FLY';
      tl.forEach(([a, b], k) => {
        if (a < 0 || a >= NR || b < 0 || b >= NC) return;
        const i = (a * NC + b) * 3;
        if (fly) route[i + 2] = F1(route[i + 2] + 1.0);
        else {
          route[i] = F1(route[i] + 1.0);
          const v = k / l;
          if (v > route[i + 1]) route[i + 1] = F1(v);
        }
      });
    }
    for (let i = 0; i < route.length; i++) route[i] = toF16(route[i]);
    // layer potential
    let lpv = new Float32Array(0), lpk = [];
    if (tab.lp) {
      const units = fsl.map((i) => {
        const p = pieces[i];
        const pt = asF(p.t);
        return {
          form: pstr(p, 'id') ?? '',
          t: pt !== undefined && pt !== 0 ? pt : null,
          items: strs(p.it),
          rec_bonds: recOf(p) ? strs(recOf(p).bonds) : null,
        };
      });
      const round = truthyField(s, 'round') ? Math.trunc(asF(s.round) ?? 1.0) : 1;
      const kd = truthyField(s, 'hidden') ? 'hidden' : truthyField(s, 'boss') ? 'final' : 'normal';
      const [v, hk] = lpPairTable(tab.lp, units, s.bonds, round, kd);
      lpv = lpScaled(v, hk); lpk = hk;
    }
    let late = new Array(0), smOwn = [], smRule = [], smGrid = [];
    {
      const nop = fsl.length;
      const pt = nop + ssl.length;
      late = new Array(pt).fill(false); smOwn = new Array(pt).fill(-1); smRule = new Array(pt).fill(0); smGrid = Array.from({ length: pt }, () => []);
      if (smOn) {
        ssl.forEach(([, ci], k) => {
          const q = nop + k;
          const c = cps[ci];
          late[q] = true;
          const ownU = typeof c.own === 'number' && Number.isInteger(c.own) ? c.own : undefined;
          const sl = ownU !== undefined ? u2s.get(ownU) : undefined;
          let os = -1;
          if (sl !== undefined) os = fsl.slice(0, nop).indexOf(sl);
          if (os < 0) throw new Error('error summoner without a slot');
          smOwn[q] = os;
          smRule[q] = tab.tokInside.has(c.id) ? 1 : tab.tokOutside.has(c.id) ? 2 : 0;
          if (smRule[q] !== 0) {
            let g;
            if (c.id === tab.adjToken) g = [[0, 1], [1, 0], [0, -1], [-1, 0]];
            else g = (tab.tabChess.get(idOfUid(c.own))?.owner ?? []).map((x) => [x[0], x[1]]);
            smGrid[q] = g.slice(0, KO);
          }
        });
        fsl = fsl.concat(ssl.map((x) => x[0]));
        prio = new Array(pt).fill(false); pinned = new Array(pt).fill(false);
        if (lpk.length > 0) {
          const v2 = new Float32Array(pt * pt);
          for (let h = 0; h < nop; h++) for (let w = 0; w < nop; w++) v2[h * pt + w] = lpv[h * nop + w];
          lpv = v2;
          const hk2 = new Uint8Array(pt); hk2.set(lpk); lpk = hk2;
        }
      }
    }
    return {
      sn, sid, sf, kind, pcls, rg, tok, tokd, ys, ds, gl, ecnt, stage, bossid, tiles, tcls, route, fsl, xm, prio, pinned,
      lpv, lpk, smOn, pieces: enc, late, smOwn, smRule, smGrid, smid, rows,
    };
  }

  // ---- plan helpers ----
  sig(plan) {
    const v = plan.map((e) => `${vstr(e[0])}@${typeof e[1] === 'string' ? e[1] : ''}:${typeof e[2] === 'string' ? e[2] : ''}`);
    v.sort();
    return v.join(' ');
  }
  startOf(s) {
    const out = [];
    if (Array.isArray(s.pieces)) for (const p of s.pieces) {
      const at = atOf(p);
      if (at !== undefined) out.push([p.uid ?? null, at, pdir(p)]);
    }
    return out;
  }
  planOf(s, f, curT, curD) {
    const plan = [];
    if (f.smOn) {
      const late = [];
      for (let i = 0; i < f.rows.length; i++) {
        const r = f.rows[i];
        if (!r) continue;
        if (r.t === 'fix') { plan.push([r.uid, r.at, r.d]); continue; }
        const op = r.t === 'op';
        if (curT[i] < 0) { if (op) return null; continue; }
        const row = [r.uid, tileKey(f.tiles[curT[i]]), DIRS[curD[i]]];
        if (op) plan.push(row); else late.push(row);
      }
      for (const x of late) plan.push(x);
      return plan;
    }
    if (!Array.isArray(s.pieces)) return null;
    for (let i = 0; i < s.pieces.length; i++) {
      const p = s.pieces[i];
      const at = atOf(p);
      if (at === undefined) continue;
      if (i >= T || f.kind[i] !== K_FIELD) { plan.push([p.uid ?? null, at, pdir(p)]); continue; }
      if (curT[i] < 0) return null;
      plan.push([p.uid ?? null, tileKey(f.tiles[curT[i]]), DIRS[curD[i]]]);
    }
    return plan;
  }
  planLegal(s, plan) {
    if (s.summons !== null && s.summons !== undefined) return this.planLegalSm(s, plan);
    return this.planLegalPlain(s, plan);
  }
  planLegalPlain(s, plan) {
    const tab = this.tab;
    if (!Array.isArray(s.pieces)) return null;
    const pieces = s.pieces;
    const by = [];
    pieces.forEach((p, i) => { if (atOf(p) !== undefined) by.push([uidStr(p), i]); });
    const byi = (u) => { for (let k = by.length - 1; k >= 0; k--) if (by[k][0] === u) return by[k][1]; return undefined; };
    const dm = new Map();
    if (Array.isArray(s.deployMap)) for (const e of s.deployMap) {
      if (Array.isArray(e) && typeof e[0] === 'string' && typeof e[1] === 'string') dm.set(e[0], e[1]);
    }
    const seen = [], occ = [];
    let wh = [];
    for (const e of plan) {
      const u = vstr(e[0]);
      const k = typeof e[1] === 'string' ? e[1] : '';
      const d = typeof e[2] === 'string' ? e[2] : '';
      if (byi(u) === undefined) return `${u} not on the board`;
      if (seen.includes(u)) return `${u} twice`;
      if (occ.includes(k)) return `${k} taken twice`;
      if (di(d) === undefined) return `bad dir ${d}`;
      seen.push(u); occ.push(k);
      wh = wh.filter((x) => x[0] !== u); wh.push([u, k, d]);
    }
    const su = [...new Set(seen)].sort();
    const bu = [...new Set(by.map((x) => x[0]))].sort();
    if (su.length !== bu.length || su.some((x, i) => x !== bu[i])) return 'missing pieces';
    for (const [u, k] of wh) {
      const p = pieces[byi(u)];
      if (isKind(p) && pstr(p, 'kind') !== 'token') continue;
      const pl = this.piecePlace(p);
      const t = dm.get(k);
      if (t === undefined) return `${u} off the deploy map at ${k}`;
      if (pl === 'melee' && t !== 'melee') return `${u} melee on ${k}`;
      if (pl === 'high' && t === 'melee') return `${u} high on ${k}`;
    }
    const where = (p) => {
      const u = uidStr(p);
      const w = wh.find((x) => x[0] === u);
      if (!w) return undefined;
      const rc = rcOf(w[1]);
      if (!rc) return undefined;
      return [rc[0], rc[1], w[2]];
    };
    for (const [ti, own, how] of this.tokenOwners(pieces)) {
      if (how === 0) continue;
      const t = pieces[ti];
      const tid = pstr(t, 'id') ?? '';
      const wt = where(t);
      if (!wt) return null;
      const [tr, tc] = wt;
      const inside = tab.tokInside.has(tid);
      const okAny = own.some((o) => {
        const op = pieces[o];
        const w = where(op);
        if (!w) return false;
        const cells = this.ownerCells(pstr(op, 'id') ?? '', tid, w[0], w[1], w[2]);
        const hit = cells.some((x) => x[0] === tr && x[1] === tc);
        return hit === inside;
      });
      if (!okAny) return `summon ${uidStr(t)} out of its owner's range rule`;
    }
    return null;
  }
  planLegalSm(s, plan) {
    const tab = this.tab;
    if (!Array.isArray(s.pieces)) return null;
    const pieces = s.pieces;
    const board = [];
    for (const p of pieces) if (atOf(p) !== undefined) board.push([uidStr(p), p]);
    const bget = (u) => { for (let k = board.length - 1; k >= 0; k--) if (board[k][0] === u) return board[k][1]; return undefined; };
    if (!Array.isArray(s.deployMap)) return null;
    const dm = new Map();
    for (const e of s.deployMap) {
      if (Array.isArray(e) && typeof e[0] === 'string' && typeof e[1] === 'string') dm.set(e[0], e[1]);
    }
    const ops = board.filter((x) => !isKind(x[1])).map((x) => x[0]);
    if (!Array.isArray(s.summons)) return null;
    const sm = s.summons.map((m) => [(m && 'uid' in m) ? vstr(m.uid) : '', m]);
    const sget = (u) => { for (let k = sm.length - 1; k >= 0; k--) if (sm[k][0] === u) return sm[k][1]; return undefined; };
    const ownOf = (u) => {
      const m = sget(u);
      return m && 'own' in m ? vstr(m.own) : 'None';
    };
    const used = [];
    const occ = [];
    let wh = [];
    for (const e of plan) {
      const u = vstr(e[0]);
      const k = typeof e[1] === 'string' ? e[1] : '';
      const d = typeof e[2] === 'string' ? e[2] : '';
      const onP = bget(u);
      const on = onP !== undefined;
      const mu = sget(u);
      const muAt = mu !== undefined && atOf(mu) !== undefined;
      if (!on && !muAt) return `${u} not on the board`;
      const ui = used.find((x) => x[0] === u);
      const n = ui ? ui[1] : 0;
      if (on && n > 0) return `${u} twice`;
      if (!on) {
        const m = mu;
        if (!ops.includes(ownOf(u))) return `summon ${u} has no summoner on the board`;
        if (m && m.sim === false) return `summon ${u} cannot be fielded (no battle kit)`;
        const nv = asF(m?.n);
        const cnt = Math.trunc(nv !== undefined && nv !== 0 ? nv : 1.0);
        if (n >= cnt) return `summon stack ${u} has ${cnt} copies`;
      }
      if (occ.includes(k)) return `${k} taken twice`;
      if (di(d) === undefined) return `bad dir ${d}`;
      if (ui) ui[1] += 1; else used.push([u, 1]);
      occ.push(k);
      if (on) { wh = wh.filter((x) => x[0] !== u); wh.push([u, k, d]); }
    }
    for (const [u, p] of board) {
      if (used.some((x) => x[0] === u)) continue;
      if (pstr(p, 'kind') === 'token' && ops.includes(ownOf(u))) continue;
      return 'missing pieces';
    }
    for (const e of plan) {
      const u = vstr(e[0]);
      const k = typeof e[1] === 'string' ? e[1] : '';
      const mu = sget(u);
      const tok = { id: mu ? (pstr(mu, 'id') ?? '') : '', kind: 'token' };
      const p = bget(u) ?? tok;
      if (isKind(p) && pstr(p, 'kind') !== 'token') continue;
      const pl = this.piecePlace(p);
      const t = dm.get(k);
      if (t === undefined) return `${u} off the deploy map at ${k}`;
      if (pl === 'melee' && t !== 'melee') return `${u} melee on ${k}`;
      if (pl === 'high' && t === 'melee') return `${u} high on ${k}`;
      if (pstr(p, 'kind') !== 'token') continue;
      const tid = pstr(p, 'id') ?? '';
      const own = ownOf(u);
      const inside = tab.tokInside.has(tid), outside = tab.tokOutside.has(tid);
      const w = wh.find((x) => x[0] === own);
      if (!w || !(inside || outside)) continue;
      const rcW = rcOf(w[1]), rcK = rcOf(k);
      if (!rcW || !rcK) return null;
      const [r, c] = rcW, [tr, tc] = rcK;
      const o = bget(own);
      const oid = o ? (pstr(o, 'id') ?? '') : '';
      const cells = this.ownerCells(oid, tid, r, c, w[2]);
      const hit = cells.some((x) => x[0] === tr && x[1] === tc);
      if (hit !== inside) return `summon ${u} out of its owner's range rule`;
    }
    return null;
  }

  // ---- model ----
  ctx(f) {
    const net = this.net;
    const nt = f.tiles.length;
    const fpcls = f.fsl.map((s) => f.pcls[s]);
    const geo = new Float32Array(f.fsl.length * nt * 4 * GEO);
    for (let p = 0; p < f.fsl.length; p++) {
      const s = f.fsl[p];
      const off = f.rg[s];
      const n = off.length;
      for (let j = 0; j < nt; j++) {
        const tile = f.tiles[j];
        const tr = ediv(tile, NC), tc = emod(tile, NC);
        const sv = tile * 3;
        for (let d = 0; d < 4; d++) {
          let covG = 0, wsum = 0, prog = 0, covF = 0;
          for (const [dr, dc] of off) {
            let a, b;
            if (d === 0) { a = dc; b = -dr; } else if (d === 1) { a = dr; b = dc; } else if (d === 2) { a = -dc; b = dr; } else { a = -dr; b = -dc; }
            const rr = tr + a, cc = tc + b;
            if (rr < 0 || rr >= NR || cc < 0 || cc >= NC) continue;
            const v = (rr * NC + cc) * 3;
            if (f.route[v] > 0) { covG = F1(covG + 1.0); }
            wsum = F1(wsum + f.route[v]);
            if (f.route[v + 1] > prog) prog = f.route[v + 1];
            if (f.route[v + 2] > 0) covF = F1(covF + 1.0);
          }
          const g = ((p * nt + j) * 4 + d) * GEO;
          geo[g] = F1(covG / 8.0); geo[g + 1] = F1(wsum / 16.0); geo[g + 2] = prog; geo[g + 3] = F1(covF / 8.0);
          geo[g + 4] = f.route[sv] > 0 ? 1.0 : 0.0; geo[g + 5] = f.route[sv + 1]; geo[g + 6] = F1(n / 20.0);
        }
      }
    }
    const lut = new Int32Array(G + 1).fill(nt);
    for (let j = 0; j < nt; j++) lut[f.tiles[j]] = j;
    let ter = null;
    if (net.teremb !== null) {
      const row = this.tab.terrain[f.stage];
      ter = new Uint8Array(nt);
      for (let j = 0; j < nt; j++) ter[j] = row ? row[f.tiles[j]] : 0;
    }
    return { f, fpcls, geo, lut, ter };
  }

  step(c, curT, curD, pc) {
    const net = this.net, f = c.f;
    const d = net.d, sn = f.sn, nt = f.tiles.length, pn = f.fsl.length;
    const fsl = f.fsl;
    const placed = (s) => curT[s] >= 0;
    const pin = net.pieceIn0.k;
    const pFirst = pc.first;
    const nn = 1 + sn + nt;
    const x = this.buf('x', nn * d);
    const fillPieceRow = (arr, rowOff, s) => {
      const pl0 = placed(s);
      const r = pl0 ? ediv(f.tiles[curT[s]], NC) : NR;
      const cc = pl0 ? emod(f.tiles[curT[s]], NC) : NC;
      const dd = pl0 ? curD[s] : 4;
      let o = rowOff;
      arr.set(net.idemb.subarray(Math.min(f.sid[s], net.nb - 1) * 32, Math.min(f.sid[s], net.nb - 1) * 32 + 32), o); o += 32;
      arr.set(f.sf.subarray(s * net.fs, (s + 1) * net.fs), o); o += net.fs;
      arr.set(net.kemb.subarray(f.kind[s] * 8, f.kind[s] * 8 + 8), o); o += 8;
      arr.set(net.pclsemb.subarray(f.pcls[s] * 8, f.pcls[s] * 8 + 8), o); o += 8;
      arr[o++] = pl0 ? 1.0 : 0.0;
      arr.set(net.remb.subarray(r * 16, r * 16 + 16), o); o += 16;
      arr.set(net.cemb.subarray(cc * 16, cc * 16 + 16), o); o += 16;
      arr.set(net.demb.subarray(dd * 8, dd * 8 + 8), o); o += 8;
      const p = fsl.indexOf(s);
      if (p >= 0 && pl0) {
        const g = ((p * nt + curT[s]) * 4 + curD[s]) * GEO;
        arr.set(c.geo.subarray(g, g + GEO), o);
      }
    };
    const pieceKeyOf = (s) => (curT[s] >= 0 ? 1 + curT[s] * 4 + curD[s] : 0);
    if (pFirst) {
      const px = this.buf('px', sn * pin);
      px.fill(0, 0, sn * pin);
      for (let s = 0; s < sn; s++) fillPieceRow(px, s * pin, s);
      const h1 = this.buf('h1', Math.max(sn, nt) * d);
      gemm(px, sn, net.pieceIn0.w, net.pieceIn0.b, h1);
      geluArr(h1, sn * d);
      gemm(h1, sn, net.pieceIn1.w, net.pieceIn1.b, pc.pieceX, 0);
      if (f.smOn && net.sumemb !== null) {
        for (let s = 0; s < sn; s++) {
          const sm = f.smid[s];
          if (sm === 0) continue;
          const xb = s * d, sb = sm * d;
          for (let e = 0; e < d; e++) pc.pieceX[xb + e] = F1(pc.pieceX[xb + e] + net.sumemb[sb + e]);
        }
      }
      for (let s = 0; s < sn; s++) pc.pieceKey[s] = pieceKeyOf(s);
      x.set(pc.pieceX.subarray(0, sn * d), d);
    } else {
      const pr = pc.pxRow, h1r = pc.h1Row;
      for (let s = 0; s < sn; s++) {
        const key = pieceKeyOf(s);
        if (key === pc.pieceKey[s]) continue;
        pr.fill(0, 0, pin);
        fillPieceRow(pr, 0, s);
        gemm(pr, 1, net.pieceIn0.w, net.pieceIn0.b, h1r);
        geluArr(h1r, d);
        gemm(h1r, 1, net.pieceIn1.w, net.pieceIn1.b, pc.pieceX, s * d);
        if (f.smOn && net.sumemb !== null) {
          const sm = f.smid[s];
          if (sm !== 0) {
            const xb = s * d, sb = sm * d;
            for (let e = 0; e < d; e++) pc.pieceX[xb + e] = F1(pc.pieceX[xb + e] + net.sumemb[sb + e]);
          }
        }
        pc.pieceKey[s] = key;
      }
      x.set(pc.pieceX.subarray(0, sn * d), d);
    }
    const slotAt = this.ibuf('slotAt', nt);
    slotAt.fill(-1, 0, nt);
    for (let s = 0; s < sn; s++) if (placed(s)) slotAt[curT[s]] = s;

    // layer potential step
    const lpOn = net.lpp !== null && f.lpk.length === pn;
    let fsv = this.buf('fsv', lpOn ? sn * 4 : 0);
    let lppz = this.buf('lppz', lpOn ? sn * d : 0);
    const invSlot = new Array(sn);
    for (let s = 0; s < sn; s++) { const q = fsl.indexOf(s); invSlot[s] = q >= 0 ? q : pn; }
    const vv = (h, w) => (w < pn ? f.lpv[h * pn + w] : 0);
    const occAt = (rr, cc) => {
      if (rr < 0 || rr >= NR || cc < 0 || cc >= NC) return pn;
      const tj = c.lut[rr * NC + cc];
      if (tj >= nt) return pn;
      const s = slotAt[tj];
      return s === -1 ? pn : invSlot[s];
    };
    const gHold = (p, j, dd) => {
      const tile = f.tiles[j];
      const tr = ediv(tile, NC), tc = emod(tile, NC);
      const lk = f.lpk[p];
      if (lk === 1) return vv(p, occAt(tr + DVEC[dd][0], tc + DVEC[dd][1]));
      if (lk === 2) return vv(p, occAt(tr - DVEC[dd][0], tc - DVEC[dd][1]));
      if (lk === 3) {
        let a = vv(p, occAt(tr + O8[0][0], tc + O8[0][1]));
        for (let q = 1; q < 8; q++) a = F1(a + vv(p, occAt(tr + O8[q][0], tc + O8[q][1])));
        return a;
      }
      return 0;
    };
    const tgt = this.buf('tgt', lpOn ? pn * nt : 0);
    if (lpOn) {
      const reach = Array.from({ length: pn }, () => []);
      for (let h = 0; h < pn; h++) {
        const s = fsl[h];
        if (!placed(s) || f.lpk[h] === 0) continue;
        const b = f.tiles[curT[s]];
        const hr = ediv(b, NC), hc = emod(b, NC);
        const dd = Math.min(Math.max(curD[s], 0), 3);
        const dv = DVEC[dd];
        let cells;
        if (f.lpk[h] === 1) cells = [[hr + dv[0], hc + dv[1]]];
        else if (f.lpk[h] === 2) cells = [[hr - dv[0], hc - dv[1]]];
        else cells = O8.map((o) => [hr + o[0], hc + o[1]]);
        for (const [rr, cc] of cells) {
          if (rr < 0 || rr >= NR || cc < 0 || cc >= NC) continue;
          const tj = c.lut[rr * NC + cc];
          if (tj < nt) reach[h].push(tj);
        }
      }
      for (let p = 0; p < pn; p++) for (let j = 0; j < nt; j++) {
        let a = 0;
        for (let h = 0; h < pn; h++) if (reach[h].includes(j)) a = F1(a + vv(h, p));
        tgt[p * nt + j] = a;
      }
      for (let s = 0; s < sn; s++) {
        const p = invSlot[s];
        if (p >= pn) continue;
        let bh = 0, bt = 0;
        for (let q = 0; q < pn; q++) {
          const a = vv(p, q); if (a > bh) bh = a;
          const b2 = vv(q, p); if (b2 > bt) bt = b2;
        }
        let rh = 0, rt = 0;
        if (placed(s)) { const j = curT[s]; rh = gHold(p, j, curD[s]); rt = tgt[p * nt + j]; }
        fsv[s * 4] = bh; fsv[s * 4 + 1] = bt; fsv[s * 4 + 2] = rh; fsv[s * 4 + 3] = rt;
      }
      gemm(fsv, sn, net.lpp, null, lppz);
      for (let i = 0; i < sn * d; i++) x[d + i] = F1(x[d + i] + lppz[i]);
    }

    // tile tokens
    const occ = this.buf('occ', nt), into = this.buf('into', nt), back = this.buf('back', nt);
    occ.fill(0, 0, nt); into.fill(0, 0, nt); back.fill(0, 0, nt);
    for (let s = 0; s < sn; s++) {
      if (!placed(s)) continue;
      occ[curT[s]] = F1(occ[curT[s]] + 1.0);
      const b = f.tiles[curT[s]];
      const r = ediv(b, NC), cc = emod(b, NC), dd = curD[s];
      const dv = DVEC[Math.min(Math.max(dd, 0), 3)];
      const fb = (r + dv[0]) * NC + (cc + dv[1]);
      const bb = (r - dv[0]) * NC + (cc - dv[1]);
      for (let j = 0; j < nt; j++) {
        if (f.tiles[j] === fb) into[j] = F1(into[j] + 1.0);
        if (f.tiles[j] === bb) back[j] = F1(back[j] + 1.0);
      }
    }
    const tin = net.tileIn0.k;
    const fillTileRow = (arr, rowOff, j) => {
      const tile = f.tiles[j];
      const tr = ediv(tile, NC), tc = emod(tile, NC);
      const rt = tile * 3;
      arr.set(net.remb.subarray(tr * 16, tr * 16 + 16), rowOff);
      arr.set(net.cemb.subarray(tc * 16, tc * 16 + 16), rowOff + 16);
      arr.set(net.clsemb.subarray(f.tcls[j] * 8, f.tcls[j] * 8 + 8), rowOff + 32);
      arr[rowOff + 40] = F1(f.route[rt] / 8.0); arr[rowOff + 41] = f.route[rt + 1]; arr[rowOff + 42] = F1(f.route[rt + 2] / 8.0);
      arr[rowOff + 43] = occ[j]; arr[rowOff + 44] = into[j]; arr[rowOff + 45] = back[j];
    };
    const tileKeyOf = (j) => ((occ[j] | 0) | ((into[j] | 0) << 8) | ((back[j] | 0) << 16));
    if (pFirst) {
      const tx = this.buf('tx', nt * tin);
      for (let j = 0; j < nt; j++) fillTileRow(tx, j * tin, j);
      const h1 = this.buf('h1', Math.max(sn, nt) * d);
      gemm(tx, nt, net.tileIn0.w, net.tileIn0.b, h1);
      geluArr(h1, nt * d);
      gemm(h1, nt, net.tileIn1.w, net.tileIn1.b, pc.tileX, 0);
      if (net.teremb !== null) {
        for (let j = 0; j < nt; j++) {
          const xb = j * d, tb = c.ter[j] * d;
          for (let e = 0; e < d; e++) pc.tileX[xb + e] = F1(pc.tileX[xb + e] + net.teremb[tb + e]);
        }
      }
      for (let j = 0; j < nt; j++) pc.tileKey[j] = tileKeyOf(j);
      gemm(pc.tileX, nt, net.tv.w, net.tv.b, pc.tv);
      x.set(pc.tileX.subarray(0, nt * d), (1 + sn) * d);
    } else {
      const tr = pc.txRow, h1r = pc.h1Row;
      for (let j = 0; j < nt; j++) {
        const key = tileKeyOf(j);
        if (key === pc.tileKey[j]) continue;
        fillTileRow(tr, 0, j);
        gemm(tr, 1, net.tileIn0.w, net.tileIn0.b, h1r);
        geluArr(h1r, d);
        gemm(h1r, 1, net.tileIn1.w, net.tileIn1.b, pc.tileX, j * d);
        if (net.teremb !== null) {
          const xb = j * d, tb = c.ter[j] * d;
          for (let e = 0; e < d; e++) pc.tileX[xb + e] = F1(pc.tileX[xb + e] + net.teremb[tb + e]);
        }
        gemm(pc.tileX.subarray(j * d, (j + 1) * d), 1, net.tv.w, net.tv.b, pc.tv, j * net.dh);
        pc.tileKey[j] = key;
      }
      x.set(pc.tileX.subarray(0, nt * d), (1 + sn) * d);
    }
    pc.first = false;
    // global token
    {
      let npl = 0;
      for (let q = 0; q < pn; q++) if (placed(fsl[q])) npl++;
      const gx = this.buf('gx', f.gl.length + f.ecnt.length + 34);
      let o = 0;
      gx.set(f.gl, o); o += f.gl.length;
      gx.set(f.ecnt, o); o += f.ecnt.length;
      gx.set(net.semb.subarray(Math.min(f.stage, 15) * 16, Math.min(f.stage, 15) * 16 + 16), o); o += 16;
      gx.set(net.bemb.subarray(Math.min(f.bossid, 19) * 16, Math.min(f.bossid, 19) * 16 + 16), o); o += 16;
      gx[o++] = F1(pn / 10.0); gx[o++] = F1(npl / 10.0);
      const h1 = this.buf('h1', Math.max(sn, nt) * d);
      gemm(gx, 1, net.globIn0.w, net.globIn0.b, h1);
      geluArr(h1, d);
      gemm(h1, 1, net.globIn1.w, net.globIn1.b, x, 0);
    }
    for (let t = 0; t < nn; t++) {
      const ty = t === 0 ? 0 : t <= sn ? 1 : 2;
      const tb = ty * d, xb = t * d;
      for (let e = 0; e < d; e++) x[xb + e] = F1(x[xb + e] + net.typ[tb + e]);
    }
    // encoder
    const hd = d / net.heads, nh = net.heads;
    const invd = F1(1.0 / F1(Math.sqrt(hd)));
    const a = this.buf('a', nn * d);
    const qkv = this.buf('qkv', nn * 3 * d);
    const ctxv = this.buf('ctxv', nn * d);
    const oArr = this.buf('oArr', nn * d);
    const ff = this.buf('ff', nn * 4 * d);
    const qh = this.buf('qh', nn * hd);
    const sc = this.buf('sc', nn * nn), ch = this.buf('ch', nn * hd);
    const kp = this.packed('kp', hd, nn), vp = this.packed('vp', nn, hd);
    for (const l of net.layers) {
      layerNorm(x, nn, l.ln1, a);
      gemm(a, nn, l.qkv.w, l.qkv.b, qkv);
      for (let h = 0; h < nh; h++) {
        const hb = h * hd, hbK = d + hb, hbV = 2 * d + hb;
        for (let t = 0; t < nn; t++) {
          const base = t * 3 * d, qd = t * hd;
          for (let e = 0; e < hd; e++) qh[qd + e] = F1(qkv[base + hb + e] * invd);
        }
        // K^T and V packed straight from the QKV projection rows (no kt/vh transpose buffers, no Packed.fillKxo pass)
        {
          const kd = kp.data, np = kp.np, rem = nn - np * 16;
          let off = 0;
          for (let p = 0; p < np; p++) {
            for (let e = 0; e < hd; e++) {
              for (let j = 0; j < 16; j++) kd[off++] = qkv[(p * 16 + j) * 3 * d + hbK + e];
            }
          }
          for (let e = 0; e < hd; e++) for (let j = 0; j < rem; j++) kd[off++] = qkv[(np * 16 + j) * 3 * d + hbK + e];
        }
        gemm(qh, nn, kp, null, sc);
        for (let t = 0; t < nn; t++) softmaxRow(sc, t * nn, nn);
        {
          const vd = vp.data, np = vp.np, rem = hd - np * 16;
          let off = 0;
          for (let p = 0; p < np; p++) {
            for (let t = 0; t < nn; t++) {
              const src = t * 3 * d + hbV + p * 16;
              for (let j = 0; j < 16; j++) vd[off++] = qkv[src + j];
            }
          }
          for (let t = 0; t < nn; t++) { const src = t * 3 * d + hbV + np * 16; for (let j = 0; j < rem; j++) vd[off++] = qkv[src + j]; }
        }
        gemm(sc, nn, vp, null, ch);
        for (let t = 0; t < nn; t++) { const src = t * hd, dst = t * d + hb; for (let e = 0; e < hd; e++) ctxv[dst + e] = ch[src + e]; }
      }
      gemm(ctxv, nn, l.out.w, l.out.b, oArr);
      for (let i = 0; i < nn * d; i++) x[i] = F1(oArr[i] + x[i]);
      layerNorm(x, nn, l.ln2, a);
      gemm(a, nn, l.ff1.w, l.ff1.b, ff);
      for (let i = 0; i < nn * 4 * d; i++) if (ff[i] < 0) ff[i] = 0;
      gemmSparse(ff, nn, l.ff2.w, l.ff2.b, oArr);
      for (let i = 0; i < nn * d; i++) x[i] = F1(oArr[i] + x[i]);
    }
    const hOut = this.buf('hOut', nn * d);
    layerNorm(x, nn, net.norm, hOut);
    const hg = hOut.subarray(0, d);
    const hpOff = (s) => (1 + s) * d;

    // legality
    const free = new Uint8Array(nt);
    for (let j = 0; j < nt; j++) free[j] = occ[j] < 0.5 ? 1 : 0;
    const remaining = new Uint8Array(pn);
    for (let p = 0; p < pn; p++) remaining[p] = curT[fsl[p]] === -1 ? 1 : 0;
    const rmask = new Array(pn).fill(null);
    for (let p = 0; p < pn; p++) {
      if (!f.smOn || f.smRule[p] === 0) continue;
      const inr = new Uint8Array(nt);
      const os = fsl[f.smOwn[p]];
      if (placed(os)) {
        const b = f.tiles[curT[os]];
        const dn = DIRS[Math.min(Math.max(curD[os], 0), 3)];
        for (const [dr, dc] of f.smGrid[p]) {
          const [a2, b2] = rot(dr, dc, dn);
          const rr = ediv(b, NC) + a2, cc = emod(b, NC) + b2;
          if (rr < 0 || rr >= NR || cc < 0 || cc >= NC) continue;
          const tj = c.lut[rr * NC + cc];
          if (tj < nt) inr[tj] = 1;
        }
      }
      if (f.smRule[p] === 1) rmask[p] = inr;
      else { const m2 = new Uint8Array(nt); for (let j = 0; j < nt; j++) m2[j] = inr[j] ? 0 : 1; rmask[p] = m2; }
    }
    const legal = (p, j, dd) => {
      const pc = c.fpcls[p], tc = f.tcls[j];
      const comp = (pc === 1 && tc > 0) || (pc === 0 && tc === 1) || (pc === 2 && tc === 2);
      if (!comp || !free[j] || !remaining[p]) return false;
      if (rmask[p] !== null && !rmask[p][j]) return false;
      if (f.xm !== null && !f.xm[(p * nt + j) * 4 + dd]) return false;
      return true;
    };
    const has = new Uint8Array(pn);
    for (let p = 0; p < pn; p++) {
      if (!remaining[p]) continue;
      let h = false;
      for (let j = 0; j < nt && !h; j++) for (let dd = 0; dd < 4; dd++) if (legal(p, j, dd)) { h = true; break; }
      has[p] = h ? 1 : 0;
    }
    const sel = new Array(pn);
    for (let p = 0; p < pn; p++) sel[p] = !!remaining[p] && (has[p] === 1 || (f.smOn && f.late[p]));
    if (sel.some((s, p) => s && f.prio[p])) for (let p = 0; p < pn; p++) sel[p] = sel[p] && f.prio[p];
    if (f.smOn && sel.some((s, p) => s && !f.late[p])) for (let p = 0; p < pn; p++) sel[p] = sel[p] && !f.late[p];
    const sp = [];
    for (let p = 0; p < pn; p++) if (sel[p]) sp.push(p);
    if (sp.length === 0) {
      return { sel, lpp: new Array(pn).fill(NEG), rows: Array.from({ length: pn }, () => []) };
    }
    // piece head
    const plog = new Array(pn).fill(NEG);
    {
      const hin = this.buf('hin', sp.length * 2 * d);
      sp.forEach((p, q) => {
        const off = hpOff(fsl[p]);
        hin.set(hOut.subarray(off, off + d), q * 2 * d);
        hin.set(hg, q * 2 * d + d);
      });
      const h1 = this.buf('h1', Math.max(sn, nt, sp.length) * d);
      gemm(hin, sp.length, net.ph0.w, net.ph0.b, h1);
      geluArr(h1, sp.length * d);
      const out = this.buf('headOut', sp.length);
      gemm(h1, sp.length, net.ph2.w, net.ph2.b, out);
      sp.forEach((p, q) => { plog[p] = out[q]; });
    }
    const spl = sp.map((p) => plog[p]);
    const [pm, pz] = logNorm(spl);
    const lpp = new Array(pn);
    for (let p = 0; p < pn; p++) lpp[p] = sel[p] ? F1(F1(plog[p] - pm) - pz) : NEG;
    // place head
    const dh = net.dh;
    const pu = this.buf('pu', sp.length * dh);
    {
      const hin = this.buf('hin', sp.length * d);
      sp.forEach((p, q) => { const off = hpOff(fsl[p]); hin.set(hOut.subarray(off, off + d), q * d); });
      gemm(hin, sp.length, net.pu.w, net.pu.b, pu);
    }
    const tv = pc.tv;
    const gc = this.buf('gc', dh);
    gemm(hg, 1, net.gc.w, net.gc.b, gc);
    const frs = this.buf('frs', (sn + 1) * dh);
    const bhs = this.buf('bhs', (sn + 1) * dh);
    {
      const hs = hOut.subarray(d, (1 + sn) * d);
      gemm(hs, sn, net.fr.w, net.fr.b, frs, 0);
      gemm(hs, sn, net.bh.w, net.bh.b, bhs, 0);
      const z0 = this.buf('zeroD', d);
      z0.fill(0, 0, d);
      gemm(z0, 1, net.fr.w, net.fr.b, frs, sn * dh);
      gemm(z0, 1, net.bh.w, net.bh.b, bhs, sn * dh);
    }
    const nbSlot = (j, dd, sign) => {
      const tile = f.tiles[j];
      const rr = ediv(tile, NC) + sign * DVEC[dd][0], cc = emod(tile, NC) + sign * DVEC[dd][1];
      if (rr < 0 || rr >= NR || cc < 0 || cc >= NC) return sn;
      const tj = c.lut[rr * NC + cc];
      if (tj >= nt) return sn;
      const s = slotAt[tj];
      return s === -1 ? sn : s;
    };
    const maxEnt = pn * nt * 4;
    const entQ = this.ibuf('entQ', maxEnt), entTd = this.ibuf('entTd', maxEnt);
    const nbsF = this.ibuf('nbsF', maxEnt), nbsB = this.ibuf('nbsB', maxEnt);
    const gf = this.buf('gf', maxEnt * (GEO + 2));
    const lfr = lpOn ? this.buf('lfr', maxEnt * 2) : null;
    let nr = 0;
    for (let q = 0; q < sp.length; q++) {
      const p = sp[q];
      for (let j = 0; j < nt; j++) for (let dd = 0; dd < 4; dd++) {
        if (!legal(p, j, dd)) continue;
        const td = j * 4 + dd;
        entQ[nr] = q; entTd[nr] = td;
        const sf_ = nbSlot(j, dd, 1), sb = nbSlot(j, dd, -1);
        nbsF[nr] = sf_; nbsB[nr] = sb;
        const go = ((p * nt + j) * 4 + dd) * GEO;
        const gfi = nr * (GEO + 2);
        for (let e = 0; e < GEO; e++) gf[gfi + e] = c.geo[go + e];
        gf[gfi + GEO] = sf_ < sn ? 1.0 : 0.0;
        gf[gfi + GEO + 1] = sb < sn ? 1.0 : 0.0;
        if (lpOn) { lfr[nr * 2] = gHold(p, j, dd); lfr[nr * 2 + 1] = tgt[p * nt + j]; }
        nr++;
      }
    }
    const gg = this.buf('gg', nr * dh);
    gemm(gf, nr, net.gg.w, net.gg.b, gg);
    let lpgz = null;
    if (lpOn) {
      lpgz = this.buf('lpgz', nr * dh);
      gemm(lfr, nr, net.lpg, null, lpgz);
    }
    const z = this.buf('phZ', nr * dh);
    for (let i = 0; i < nr; i++) {
      const q = entQ[i], td = entTd[i];
      const j = td >> 2, dd = td & 3;
      const sf_ = nbsF[i], sb = nbsB[i];
      const zr = i * dh;
      for (let e = 0; e < dh; e++) {
        let v = F1(pu[q * dh + e] + tv[j * dh + e]);
        v = F1(v + gg[zr + e]);
        if (lpOn) v = F1(v + lpgz[zr + e]);
        v = F1(v + net.dd[dd * dh + e]);
        v = F1(v + F1(frs[sf_ * dh + e] + bhs[sb * dh + e]));
        z[zr + e] = F1(v + gc[e]);
      }
    }
    const zl = this.buf('phZl', nr * dh);
    layerNorm(z, nr, net.phLn, zl);
    geluArr(zl, nr * dh);
    const z2 = this.buf('phZ2', nr * dh);
    gemm(zl, nr, net.ph2b.w, net.ph2b.b, z2);
    geluArr(z2, nr * dh);
    const ll = this.buf('phLl', nr);
    gemm(z2, nr, net.ph4.w, net.ph4.b, ll);
    const rows = Array.from({ length: pn }, () => []);
    let i0 = 0;
    while (i0 < nr) {
      const q = entQ[i0];
      let i1 = i0;
      while (i1 < nr && entQ[i1] === q) i1++;
      const [m, lz] = logNorm(ll, i0, i1);
      const p = sp[q];
      for (let i = i0; i < i1; i++) rows[p].push([entTd[i], F1(F1(ll[i] - m) - lz)]);
      i0 = i1;
    }
    if (f.smOn && net.gate !== null) {
      const lp = sp.filter((p) => f.late[p]);
      if (lp.length) {
        const hin = this.buf('hin', lp.length * 2 * d);
        lp.forEach((p, q) => {
          const off = hpOff(fsl[p]);
          hin.set(hOut.subarray(off, off + d), q * 2 * d);
          hin.set(hg, q * 2 * d + d);
        });
        const out = this.buf('headOut', lp.length);
        gemm(hin, lp.length, net.gate.w, net.gate.b, out);
        lp.forEach((p, q) => {
          const g = out[q];
          const lgf = has[p] ? logsigmoid(g) : NEG;
          const lgs = has[p] ? logsigmoid(-g) : 0.0;
          for (const e of rows[p]) e[1] = F1(e[1] + lgf);
          rows[p].push([nt * 4, lgs]);
        });
      }
    }
    return { sel, lpp, rows };
  }

  decode(c, greedy, u) {
    const f = c.f;
    const sn = f.sn, pn = f.fsl.length;
    // per-decoding-sequence projection cache: the encoder's token inputs only change for the newly placed operator
    // (one piece token) and the tiles whose occupancy/front/back counts it touched (<= 3 tile tokens)
    const net = this.net, d = net.d, dh = net.dh, nt = f.tiles.length;
    const pc = this.projCache();
    pc.first = true;
    if (pc.pieceKey.length < sn) pc.pieceKey = new Int32Array(sn);
    if (pc.pieceX.length < sn * d) pc.pieceX = new Float32Array(sn * d);
    if (pc.tileKey.length < nt) pc.tileKey = new Int32Array(nt);
    if (pc.tileX.length < nt * d) pc.tileX = new Float32Array(nt * d);
    if (pc.tv.length < nt * dh) pc.tv = new Float32Array(nt * dh);
    if (pc.pxRow.length < net.pieceIn0.k) pc.pxRow = new Float32Array(net.pieceIn0.k);
    if (pc.txRow.length < net.tileIn0.k) pc.txRow = new Float32Array(net.tileIn0.k);
    if (pc.h1Row.length < d) pc.h1Row = new Float32Array(d);
    const curT = new Array(sn), curD = new Array(sn);
    for (let s = 0; s < sn; s++) {
      curT[s] = f.kind[s] === K_TOKEN ? f.tok[s] : -1;
      curD[s] = f.kind[s] === K_TOKEN ? f.tokd[s] : 0;
    }
    for (let q = 0; q < pn; q++) {
      const s = f.fsl[q];
      if (f.pinned[q]) { curT[s] = f.ys[s]; curD[s] = f.ds[s]; }
    }
    for (let k = 0; k < pn; k++) {
      const so = this.step(c, curT, curD, pc);
      if (!so.sel.some((x) => x)) break;
      let i, td;
      if (greedy) {
        let best = -Infinity, bi = 0, bt = 0;
        for (let p = 0; p < pn; p++) {
          if (!so.sel[p]) continue;
          for (const [td2, l] of so.rows[p]) {
            const v = F1(so.lpp[p] + l);
            if (v > best) { best = v; bi = p; bt = td2; }
          }
        }
        i = bi; td = bt;
      } else {
        const pw = new Array(pn).fill(0);
        for (let p = 0; p < pn; p++) if (so.sel[p]) pw[p] = expf(so.lpp[p]);
        i = invCdf(pw, u[k * 2]);
        const row = so.rows[i];
        const nt4 = f.tiles.length * 4 + (f.smOn ? 1 : 0);
        const tw = new Array(nt4).fill(0);
        for (const [td2, l] of row) tw[td2] = expf(l);
        td = invCdf(tw, u[k * 2 + 1]);
      }
      const s = f.fsl[i];
      if (td >= f.tiles.length * 4) { curT[s] = -2; curD[s] = 0; }
      else { curT[s] = Math.floor(td / 4); curD[s] = td % 4; }
    }
    return [curT, curD];
  }

  respond(req) {
    const t0 = performance.now();
    const s = req && req.state;
    const mode = (typeof req?.mode === 'string' && req.mode.length > 0) ? req.mode : 'b';
    const plansWanted = truthy(req?.plans);
    if (mode === 'a' && !plansWanted) throw new Error("mode a without plans needs serve_gen's v5r scorer");
    if (mode !== 'a' && mode !== 'b') throw new Error(`mode ${mode}`);
    const kf = asF(req?.K);
    const k = mode === 'a' ? (kf !== undefined ? Math.trunc(kf) : 16) : 0;
    const start = this.startOf(s);
    const reply = (plan, src, fb, nill, plans) => ({
      plan, src, changed: this.sig(plan) !== this.sig(start), mode, vStart: null, vPick: null, gain: null,
      fallback: fb, illegal: nill, ms: Math.round((performance.now() - t0) * 10) / 10, plans,
    });
    let f;
    try { f = this.feats(s, this.hasSummon); }
    catch (e) { return reply(start, 'start', `feats: ${e.message}`, 0, null); }
    const c = this.ctx(f);
    const pn = f.fsl.length;
    const rows = [{ greedy: true, u: new Array(pn * 2).fill(0.5) }];
    if (k > 0) {
      let seed = 0;
      const sf = asF(req.seed);
      if (sf !== undefined) {
        let n;
        if (Number.isNaN(sf)) n = 0;
        else if (!Number.isFinite(sf)) n = sf > 0 ? 2 ** 63 : -(2 ** 63);
        else n = Math.trunc(sf);
        // Rust: (x as i64 as u64 & 0xffff_ffff) as u32 — saturating float->i64, then the low 32 bits
        const big = n >= 2 ** 63 ? 9223372036854775807n : n <= -(2 ** 63) ? -9223372036854775808n : BigInt(n);
        seed = Number(BigInt.asUintN(32, big));
      }
      const rng = new Pcg64(seed);
      const all = new Array((1 + k) * pn * 2);
      for (let i = 0; i < all.length; i++) all[i] = F1(rng.nextF64());
      for (let q = 1; q <= k; q++) rows.push({ greedy: false, u: all.slice(q * pn * 2, (q + 1) * pn * 2) });
    }
    const props = [];
    for (const row of rows) {
      const [ct, cd] = this.decode(c, row.greedy, row.u);
      const plan = this.planOf(s, f, ct, cd);
      if (plan === null) { props.push({ plan: null, why: 'unplaced' }); continue; }
      const why = this.planLegal(s, plan);
      if (why === null) props.push({ plan, why: null });
      else props.push({ plan: null, why });
    }
    const nill = props.filter((x) => x.plan === null).length;
    if (mode === 'b') {
      if (props[0].plan !== null) return reply(props[0].plan, 'greedy', null, nill, null);
      return reply(start, 'start', `greedy ${props[0].why ?? ''}`, nill, null);
    }
    const cand = [start];
    const seen = new Set([this.sig(start)]);
    for (const pr of props) {
      if (pr.plan === null) continue;
      const sg = this.sig(pr.plan);
      if (seen.has(sg)) continue;
      seen.add(sg); cand.push(pr.plan);
    }
    const plan = props[0].plan !== null ? props[0].plan : start;
    const src = props[0].plan !== null ? 'greedy' : 'start';
    const firstWhy = props.find((x) => x.why !== null)?.why ?? '';
    const fb = (cand.length > 1 || nill === 0) ? null : `no legal proposal (${firstWhy})`;
    return reply(plan, src, fb, nill, cand);
  }
}

const _cache = new Map();
/** Load (once per path per process) and return the in-process generator for a .genrs bundle. */
export function loadGenRs(path) {
  const key = String(path);
  let g = _cache.get(key);
  if (!g) { g = new GenRs(key); _cache.set(key, g); }
  return g;
}
export function clearGenRsCache() { _cache.clear(); }
export const GENRS_CONST = { T, NR, NC, G, GEO };
export { Pcg64, invCdf };

// training/tools/act2-teacher.mjs — teacher (legacy rule bot) trajectory collector for the act2 (盟约) AlphaArk
// attention economy policy. It plays act2 matches on the fork-training staging snapshot (same layout as
// `training/tools/fork-training.mjs --version act2autochess`: <training>/.runs/fork-act2/{repo,generated,runs} + genrs),
// records every legacy prep decision that maps to a candidate of server/ai/alphaark/econ/full/cands.mjs, tokenizes the
// state with the vendored attention tokenizer (attn.mjs makeTokenizer + shared/alphaarkStandardView.js) and writes
// compact binary arrays under <out>/ (default <training>/.runs/fork-act2/teacher). act2_bc.py warm-starts
// econ-v0.3.1.pt on those arrays. The old tools/alphaark/act2-teacher.mjs path is a compatibility shim.
//
// Files written (all little-endian; same shapes / names as an sh_env SH_TOK run where they overlap):
//   tok.json     { TI:12, TF:32, T, N, K, DYN:92, ext:0, ban:0, diy:0, pool:0, net, env }
//   games.json   { N, K, DYN, mode, band, net, games:[{seed,start,kstart,n,k,rounds,stageId,bossId,core,real,unmatched,...}] }
// Stage features (SH_MAP_FEAT): act2 maps are act1autochess_m01..m04 + act2autochess_m01..m04, which are not in attn.mjs
// STAGES; attn.mjs STAGE_ALIASES maps them onto existing act3 slots 1..8 (same table as tokens.rs STAGE_ALIASES), so
// the global token's stage column (int 6) is non-zero for every active act2 stage without resizing the model.
//   tn.u8        tokens per step (N)
//   ti.i16       token int columns (T × 12)
//   tf.f16       token float columns (T × 32)
//   cp.i16       candidate pointers into the step's tokens (K × 2, −1 none)
//   kc.i32       candidates per step (N)
//   ct.u8        candidate type (K)             cA/cB/cI.u16  chess/item vocab ids (K)
//   cY.u8        bounty bucket (K)              cd.f16       candidate dyn features (K × DYN)
//   a.i16        the teacher's candidate index (N; hard BC label; 0 for single-candidate steps)
//   round.i16    match round (N)                phase.u8     0 econ, 1 offer, 2 card (N)
//   lg.f32       JS attention-net logits for sampled steps (K; 0 when eval == 0)
//   value.f32    JS attention-net value for sampled steps (N; 0 when eval == 0)
//   eval.u8      1 when the step's JS logits/value were computed (stride-sampled multi-candidate steps; parity check)
//
// Usage:
//   node training/tools/act2-teacher.mjs [--out DIR] [--games N] [--seed S0] [--jobs J] [--net-eval N]
//        [--alphaark DIR] [--out-root DIR] [--net PREFIX] [--refresh-tables] [--quiet]
// The staging repo must already exist (`node training/tools/fork-training.mjs prepare --version act2autochess`).
// The tracked act2 econ tables (training/tables/versions/act2autochess) are copied into the staging repo's
// server/ai/alphaark/econ/versions/act2autochess before the match modules load, so ECON_VERSION=act2autochess resolves
// them without touching the live checkout. Deterministic per seed: the collector consumes no match RNG itself.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { PROFILES } from './profiles.mjs';
import { VENDORED_ALPHAARK_ROOT, trainingLayout, versionTablesDir } from './fork-training.mjs';

export const TI = 12, TF = 32;
const ACT2_DYN = 92;
export const PHASE_CODES = Object.freeze({ econ: 0, offer: 1, card: 2 });
export const ACT2_TEACHER_ENV = Object.freeze({
  ECON_VERSION: 'act2autochess',
  ECON_MODE: 'mode_single_20',
  ECON_BAND: 'band_amiya',
  ECON_MORPHFEAT: '1',
  ECON_LINEUP14: '1',
  ECON_OFFER_WAIT: '1',
  ECON_OFFER_FEAT: '1',
  ECON_MERGE_FEAT: '1',
  ECON_NO_ITEM_SELL: '1',
  ECON_ITEM_DESTROY: '0',
  ECON_DIY: '0',
  ECON_POTENTIAL: '1',
  ECON_CULTIVATE: '6=3,*=0',
  ECON_PHI: '0',
  ECON_REAL: '1',
  ECON_REAL_RW: '1',
  ECON_COMP: '0',
  SH_ITEM_ROW: '1',
  SH_MAP_FEAT: '1',
  SH_POOL_FEAT: '0',
  SH_NO_AUTOSELL: '1',
  SH_DIY: '',
  PYTHONUTF8: '1',
});

/** phase name → phase.u8 code */
export function phaseCode(phase) {
  if (!Object.hasOwn(PHASE_CODES, phase)) throw new Error(`unknown phase: ${phase}`);
  return PHASE_CODES[phase];
}

/** Staging layout of `fork-training.mjs --version act2autochess` + the teacher output / staged act2 econ tables. */
export function act2TeacherPaths({ alphaarkRoot = VENDORED_ALPHAARK_ROOT, outRoot = null, out = null, net = null, tablesDir = null } = {}) {
  const ar = path.resolve(alphaarkRoot);
  const layout = trainingLayout(ar);
  const or = path.resolve(outRoot || path.join(layout.runs, 'fork-act2'));
  const repo = path.join(or, 'repo');
  return {
    alphaarkRoot: ar,
    outRoot: or,
    repo,
    generated: path.join(or, 'generated'),
    runs: path.join(or, 'runs'),
    tablesSrc: path.resolve(tablesDir || versionTablesDir(ar, PROFILES.act2autochess)),
    stagedEcon: path.join(repo, 'server', 'ai', 'alphaark', 'econ', 'versions', 'act2autochess'),
    net: path.resolve(net || path.join(layout.models, 'econ-v0.3.1')),
    teacherDir: path.resolve(out || path.join(or, 'teacher')),
  };
}

/** Copy the tracked act2 econ tables into the gitignored staging repo (ECON_VERSION=act2autochess reads them there). */
export function stageAct2EconTables(paths, { refresh = false } = {}) {
  const need = () => !fs.existsSync(path.join(paths.stagedEcon, 'full', 'vocab.json'));
  if (!need() && !refresh) return { staged: false, dir: paths.stagedEcon };
  if (!fs.existsSync(path.join(paths.tablesSrc, 'full', 'vocab.json'))) {
    throw new Error(`act2 econ tables not found at ${paths.tablesSrc} (expected full/vocab.json)`);
  }
  fs.mkdirSync(path.dirname(paths.stagedEcon), { recursive: true });
  fs.cpSync(paths.tablesSrc, paths.stagedEcon, { recursive: true, force: true });
  return { staged: true, dir: paths.stagedEcon };
}

/** The teacher's step counters: same fields the attention tokenizer reads from `st` (botAlphaArk's prep state). */
export function bumpStepStats(st, actKind, ok = true) {
  if (!ok) return st;
  st.steps = (st.steps || 0) + 1;
  if (actKind === 'refresh') st.refreshes = (st.refreshes || 0) + 1;
  else if (actKind === 'buy') st.buys = (st.buys || 0) + 1;
  else if (actKind === 'sell') st.sells = (st.sells || 0) + 1;
  return st;
}

/**
 * Pack one or more games' recorded steps into the flat typed arrays written to disk (see the header).
 * Each step: { ti: Int16Array, tf: Float32Array, ptr: [[a,b]…], cands: [{t,A,B,I,Y,dyn}…], a, round, phase,
 *              lg?: number[], value?: number, eval?: 0|1 }.
 * Pure: the collector and the unit test both call it.
 */
export function packTeacherSteps(steps, dyn) {
  const N = steps.length;
  let T = 0, K = 0;
  for (const s of steps) {
    const nTok = s.ti.length / TI;
    if (!Number.isInteger(nTok) || s.tf.length !== nTok * TF) throw new Error(`step token arrays misaligned: ti ${s.ti.length}, tf ${s.tf.length}`);
    if (nTok > 255) throw new Error(`step has ${nTok} tokens (tn.u8 holds at most 255)`);
    if (s.ptr.length !== s.cands.length) throw new Error(`step pointers ${s.ptr.length} != candidates ${s.cands.length}`);
    if (!Number.isInteger(s.a) || s.a < 0 || s.a >= s.cands.length) throw new Error(`step label ${s.a} out of range for ${s.cands.length} candidates`);
    T += nTok; K += s.cands.length;
  }
  const out = {
    tn: new Uint8Array(N), ti: new Int16Array(T * TI), tf: new Float32Array(T * TF),
    cp: new Int16Array(K * 2), kc: new Int32Array(N),
    ct: new Uint8Array(K), cA: new Uint16Array(K), cB: new Uint16Array(K), cI: new Uint16Array(K), cY: new Uint8Array(K),
    cd: new Float32Array(K * dyn),
    a: new Int16Array(N), round: new Int16Array(N), phase: new Uint8Array(N),
    lg: new Float32Array(K), value: new Float32Array(N), eval: new Uint8Array(N),
    N, K, T,
  };
  let t = 0, k = 0;
  for (let i = 0; i < N; i++) {
    const s = steps[i], nTok = s.ti.length / TI;
    out.tn[i] = nTok;
    out.ti.set(s.ti, t * TI);
    out.tf.set(s.tf, t * TF);
    out.a[i] = s.a; out.round[i] = s.round; out.phase[i] = phaseCode(s.phase);
    out.kc[i] = s.cands.length;
    out.value[i] = Number.isFinite(s.value) ? s.value : 0;
    out.eval[i] = s.eval ? 1 : 0;
    for (let j = 0; j < s.cands.length; j++) {
      const c = s.cands[j], q = k + j, p = s.ptr[j];
      if (!c || !c.dyn || c.dyn.length !== dyn) throw new Error(`candidate ${j} dyn width ${c?.dyn?.length} != ${dyn}`);
      if (p.length !== 2 || !Number.isInteger(p[0]) || !Number.isInteger(p[1]) || p[0] < -1 || p[1] < -1 || p[0] >= nTok || p[1] >= nTok) {
        throw new Error(`candidate ${j} bad pointers ${JSON.stringify(p)} (tokens ${nTok})`);
      }
      out.cp[q * 2] = p[0]; out.cp[q * 2 + 1] = p[1];
      out.ct[q] = c.t; out.cA[q] = c.A || 0; out.cB[q] = c.B || 0; out.cI[q] = c.I || 0; out.cY[q] = c.Y || 0;
      out.cd.set(c.dyn, q * dyn);
      out.lg[q] = s.lg && q - k < s.lg.length && Number.isFinite(s.lg[q - k]) ? s.lg[q - k] : 0;
    }
    t += nTok; k += s.cands.length;
  }
  return out;
}

/** Concatenate games' packed arrays in order (the worker pool returns one packed bundle per game). */
export function concatPacked(parts, dyn = ACT2_DYN) {
  if (!parts.length) {
    return packTeacherSteps([], dyn);
  }
  const keys = ['tn', 'ti', 'tf', 'cp', 'kc', 'ct', 'cA', 'cB', 'cI', 'cY', 'cd', 'a', 'round', 'phase', 'lg', 'value', 'eval'];
  let N = 0, K = 0, T = 0;
  for (const p of parts) { N += p.N; K += p.K; T += p.T; }
  const out = {
    tn: new Uint8Array(N), ti: new Int16Array(T * TI), tf: new Float32Array(T * TF), cp: new Int16Array(K * 2), kc: new Int32Array(N),
    ct: new Uint8Array(K), cA: new Uint16Array(K), cB: new Uint16Array(K), cI: new Uint16Array(K), cY: new Uint8Array(K),
    cd: new Float32Array(K * dyn),
    a: new Int16Array(N), round: new Int16Array(N), phase: new Uint8Array(N),
    lg: new Float32Array(K), value: new Float32Array(N), eval: new Uint8Array(N), N, K, T,
  };
  let n = 0, k = 0, t = 0, c = 0;
  for (const p of parts) {
    for (const key of keys) {
      if (key === 'tn' || key === 'kc' || key === 'a' || key === 'round' || key === 'phase' || key === 'value' || key === 'eval') {
        out[key].set(p[key], n);
      } else if (key === 'ti') out.ti.set(p.ti, t * TI);
      else if (key === 'tf') out.tf.set(p.tf, t * TF);
      else if (key === 'cp') out.cp.set(p.cp, k * 2);
      else if (key === 'cd') out.cd.set(p.cd, c);
      else out[key].set(p[key], k);
    }
    n += p.N; k += p.K; t += p.T; c += p.cd.length;
  }
  return out;
}

function parseArgs(argv) {
  const opts = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) continue;
    const eq = a.indexOf('=');
    const key = eq > 0 ? a.slice(2, eq) : a.slice(2);
    const val = eq > 0 ? a.slice(eq + 1) : (argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : true);
    opts[key] = val;
  }
  return opts;
}

function writeTyped(file, arr) {
  fs.writeFileSync(file, Buffer.from(arr.buffer, arr.byteOffset, arr.byteLength));
}
function writeF16(file, arr) {
  if (typeof globalThis.Float16Array !== 'function') throw new Error('Float16Array is not available in this Node.js runtime');
  const f = new globalThis.Float16Array(arr);
  fs.writeFileSync(file, Buffer.from(f.buffer, f.byteOffset, f.byteLength));
}

function filterModelCands(m, ps, phase, cands, itemKey) {
  const NO_ITEM_SELL = process.env.ECON_NO_ITEM_SELL === '1';
  if (NO_ITEM_SELL && phase === 'econ') cands = cands.filter((c) => !(c.act.kind === 'sell' && ps.find(c.act.uid)?.piece?.kind === 'item'));
  if (phase === 'econ' && cands.some((c) => c.act.kind === 'equip')) {
    cands = cands.filter((c) => {
      if (c.act.kind !== 'equip') return true;
      const piece = ps.find(c.act.item)?.piece; const rec = piece && (ps.gd || m.gd).item(piece.id);
      if (!rec || typeof rec.kind !== 'string' || !rec.kind.startsWith('consume_on_equip')) return true;
      return !!(m.registry && typeof m.registry.has === 'function' && m.registry.has('item:' + itemKey(rec.id)));
    });
  }
  return cands;
}

// ------------------------------------------------------------------------------------------ worker
if (!isMainThread) {
  const cfg = workerData.cfg;
  Object.assign(process.env, cfg.env);
  const R = (p) => pathToFileURL(path.join(cfg.repo, p)).href;
  const { Match } = await import(R('server/match/Match.js'));
  const { VirtualScheduler } = await import(R('server/match/scheduler.js'));
  const { getData } = await import(R('server/data.js'));
  const { checkLoadout } = await import(R('shared/protocol.js'));
  const { itemKey } = await import(R('server/match/gamedata.js'));
  const { defineBotStrategy, LEGACY_BOT } = await import(R('server/match/botStrategyContract.js'));
  const B = await import(R('server/match/bot.js'));
  const { runMatch } = await import(R('tools/ai/run-match.mjs'));
  const SV = await import(R('shared/alphaarkStandardView.js'));
  const C = await import(pathToFileURL(path.join(cfg.stagedEcon, '..', '..', 'full', 'cands.mjs')).href);
  const A = await import(pathToFileURL(path.join(cfg.stagedEcon, '..', '..', 'full', 'attn', 'attn.mjs')).href);
  const { scoreLineup } = await import(pathToFileURL(path.join(cfg.stagedEcon, '..', '..', 'score7.mjs')).href);

  const errors = [];
  const quiet = { info() {}, debug() {}, warn() {}, error(...a) { errors.push(a.map(String).join(' ')); } };
  const data = getData({ log: quiet });
  const MODE = cfg.mode, BAND = cfg.band;
  const V = C.vocab(data);
  if (!C.MORPH) throw new Error('act2-teacher: ECON_MORPHFEAT=1 is required (the attention net reads 92 dyn columns)');
  if (C.DYN !== 92) throw new Error(`act2-teacher: cands DYN is ${C.DYN}, expected 92`);
  const NET = A.loadAttn(cfg.netPath);
  if (!!NET.pool !== (process.env.SH_POOL_FEAT === '1')) throw new Error(`act2-teacher: net ${NET.pool ? 'reads' : 'has no'} pool_emb; SH_POOL_FEAT must be ${NET.pool ? 1 : 0}`);
  if (NET.dynW !== 92) throw new Error(`act2-teacher: net dyn width ${NET.dynW}, expected 92`);
  const TOK = await A.makeTokenizer({ REPO: cfg.repo, C, V });
  const LOADOUT = JSON.parse(fs.readFileSync(path.join(cfg.stagedEcon, 'loadout.json'), 'utf8'));

  const enemiesOf = (wave) => (wave?.spawns || []).reduce((s, sp) => s + (sp.count || 1), 0);
  const scoreNow = (m, ps) => scoreLineup(ps.gd || m.gd, ps, { round: m.round, enemies: enemiesOf(m.wave || m.bossGroupOf?.(ps)?.wave), bossId: m.bossId, breakdown: false });
  const scoreSafe = (m, ps, fallback) => { try { return scoreNow(m, ps); } catch { return fallback; } };

  const stageOf = (m, ps) => m.stage || (ps?.gd || m.gd)?.stage?.(m.stageId) || null;
  function regionOf(m, ps, field) {
    if (typeof m.stageRegionFor !== 'function') return null;
    if (field === 'normal') return m.stageRegionFor(ps, 'normal');
    const gd = ps?.gd || m.gd;
    const hidden = typeof gd?.hiddenRound === 'number' && m.round === gd.hiddenRound && m.round !== gd.bossRound;
    return m.stageRegionFor(ps, hidden ? 'hidden' : 'boss', field === 'bossR' ? 'R' : 'L');
  }
  function standardContext(m, ps) {
    const stage = stageOf(m, ps);
    const view = SV.standardStageView(stage);
    if (!view) return null;
    const field = typeof m.deployFieldOf === 'function' ? m.deployFieldOf(ps) : 'normal';
    const region = regionOf(m, ps, field);
    const tx = SV.standardBoardTransform(stage, { field, region });
    if (!tx) return null;
    return { stage, view, field, region, tx };
  }
  function tokensOf(m, ps, ctx, st, phase, score, cands) {
    const sc = standardContext(m, ps);
    if (!sc) return TOK(m, ps, ctx, st, phase, score, cands);
    const tv = SV.alphaarkTokenizerView({ m, ps, stage: sc.view, stageId: m.stageId, transform: sc.tx });
    return TOK(tv.m, tv.ps, ctx, st, phase, score, cands);
  }
  const offerBlocked = (ps) => {
    const o = ps.offers?.[0]; if (!o) return false;
    const open = (o.slots || []).filter((s) => s && !s.sold);
    return open.length > 0 && open.every((s) => ps.handSlot(s.kind) < 0);
  };
  const phaseOf = (m, ps) => (ps.offers?.length && !(process.env.ECON_OFFER_WAIT === '1' && offerBlocked(ps)) ? 'offer' : 'econ');

  async function collectOne(seed) {
    const S = {
      live: false, st: { refreshes: 0, buys: 0, sells: 0, steps: 0 }, lastScore: null, froze: false,
      fielded: new Set(), benched: new Set(), linked: new Set(), steps: [], unmatched: {}, unmatchedEx: null,
      wrapErrs: 0, firstErr: null,
    };
    const extraOf = () => ({ frozeThisPrep: S.froze, fielded: S.fielded, benched: S.benched, linked: S.linked });
    const pushStep = (m, ps, ctx, phase, cands, k) => {
      const tk = tokensOf(m, ps, ctx, S.st, phase, S.lastScore, cands);
      S.steps.push({
        ti: tk.ti, tf: tk.tf, ptr: tk.ptr,
        cands: cands.map((c) => ({ t: c.t, A: c.A || 0, B: c.B || 0, I: c.I || 0, Y: c.Y || 0, dyn: c.dyn })),
        a: k, round: m.round, phase, lg: null, value: 0, eval: 0,
      });
    };
    const noteUnmatched = (call, phase, m, ps) => {
      const key = `${call.kind}@${phase}`;
      S.unmatched[key] = (S.unmatched[key] || 0) + 1;
      if (!S.unmatchedEx) {
        const l = ps.find?.(call.uid); const it = call.item != null ? ps.find?.(call.item) : null;
        S.unmatchedEx = { key, round: m.round, area: l?.area, piece: l?.piece?.id, itemType: it ? (ps.gd || m.gd).item(it.piece?.id)?.itemType : undefined };
      }
    };
    const wrapTeacher = (m, ps) => {
      if (ps._act2TeacherWrapped) return; ps._act2TeacherWrapped = true;
      const hook = (name, toCall) => {
        const orig = ps[name].bind(ps);
        ps[name] = (...args) => {
          let pending = null;
          if (S.live) {
            try {
              const call = toCall(...args);
              if (call) {
                let phase = phaseOf(m, ps);
                const ctx = C.context(m, ps);
                let cands = filterModelCands(m, ps, phase, C.enumerate(m, ps, ctx, phase, extraOf()), itemKey);
                let k = C.matchCall(cands, call);
                if (k < 0 && phase !== 'offer' && call.kind === 'offer') {
                  const co = filterModelCands(m, ps, 'offer', C.enumerate(m, ps, ctx, 'offer', extraOf()), itemKey);
                  const k2 = C.matchCall(co, call);
                  if (k2 >= 0) { cands = co; k = k2; phase = 'offer'; }
                }
                if (k >= 0) pending = { m, ps, ctx, phase, cands, k };
                else noteUnmatched(call, phase, m, ps);
              }
            } catch (e) { S.wrapErrs++; if (!S.firstErr) S.firstErr = String(e?.stack || e).slice(0, 600); }
          }
          const r = orig(...args);
          if (pending && C.okR(r)) {
            const a = pending.cands[pending.k].act;
            pushStep(pending.m, pending.ps, pending.ctx, pending.phase, pending.cands, pending.k);
            bumpStepStats(S.st, a.kind, true);
            if (a.kind === 'freeze') S.froze = true;
            if (a.kind === 'field') S.fielded.add(a.uid);
            else if (a.kind === 'bench') S.benched.add(a.uid);
            else if (a.kind === 'link') S.linked.add(a.source);
            if (['field', 'bench', 'sell', 'equip', 'buy', 'offer'].includes(a.kind)) S.lastScore = scoreSafe(m, ps, S.lastScore);
          }
          return r;
        };
      };
      hook('buy', (i) => ({ kind: 'buy', idx: i }));
      hook('refresh', () => ({ kind: 'refresh' }));
      hook('levelUp', () => ({ kind: 'level' }));
      hook('freeze', () => ({ kind: 'freeze' }));
      hook('sell', (uid) => ({ kind: 'sell', uid }));
      hook('pickReward', (i) => ({ kind: 'offer', idx: i }));
      hook('equip', (item, target, rep) => (rep == null ? { kind: 'equip', item, target } : null));
      hook('move', (uid, to) => {
        const loc = ps.find(uid); if (!loc || loc.piece.kind !== 'chess') return null;
        if (loc.area === 'hand' && to?.area === 'board') return { kind: 'field', uid };
        if (loc.area === 'board' && to?.area === 'hand') return { kind: 'bench', uid };
        return null;
      });
    };

    const strategy = defineBotStrategy({
      id: 'act2-teacher', base: LEGACY_BOT,
      pickBand(m, ps) { return m.gd.bandIds().includes(BAND) && !m.bandTaken(BAND, ps.playerId) ? BAND : B.botPickBand(m, ps); },
      pickCard(m, ps, cards, available) {
        const killChance = (k) => { try { return B.bountyKillChance(m, ps, k); } catch { return 0.5; } };
        const ctx = C.context(m, ps);
        let cands = C.enumerate(m, ps, ctx, 'card', { cards, available, killChance });
        const pick = B.botPickCard(m, ps, cards, available);
        const k = cands.findIndex((c) => c.act.idx === pick);
        if (k >= 0) {
          try { pushStep(m, ps, ctx, 'card', cands, k); } catch (e) { S.wrapErrs++; if (!S.firstErr) S.firstErr = String(e?.stack || e).slice(0, 600); }
        }
        return pick;
      },
      *prepBegin(m, ps, o) {
        m.botRehearsal = 0;
        S.live = true;
        S.st = { refreshes: 0, buys: 0, sells: 0, steps: 0 };
        S.lastScore = scoreSafe(m, ps, null);
        S.froze = false; S.fielded = new Set(); S.benched = new Set(); S.linked = new Set();
        wrapTeacher(m, ps);
        return yield* B.botPrepBeginSteps(m, ps, o);
      },
      *prepEnd(m, ps, job) {
        if (S.live) {
          if (ps.alive) {
            try {
              const ctx = C.context(m, ps);
              let phase = phaseOf(m, ps);
              let cands = filterModelCands(m, ps, phase, C.enumerate(m, ps, ctx, phase, extraOf()), itemKey);
              let k = cands.findIndex((c) => c.act.kind === 'end' || c.act.kind === 'skipOffer');
              if (k < 0 && phase !== 'econ') {
                phase = 'econ';
                cands = filterModelCands(m, ps, 'econ', C.enumerate(m, ps, ctx, 'econ', extraOf()), itemKey);
                k = cands.findIndex((c) => c.act.kind === 'end');
              }
              if (k < 0) k = 0;
              pushStep(m, ps, ctx, phase, cands, k);
              bumpStepStats(S.st, cands[k].act.kind, true);
            } catch (e) { S.wrapErrs++; if (!S.firstErr) S.firstErr = String(e?.stack || e).slice(0, 600); }
          }
          S.live = false;
        }
        if (ps.alive) ps._botFaHunt = m.round;   // mirror the model env's ECON_NOHUNT=1 (no legacy FA item hunt)
        const ret = yield* B.botPrepEndSteps(m, ps, job);
        try { C.autoLinks(m, ps); } catch { /* links are a model-only feature */ }
        return ret;
      },
    });

    let summary = null;
    const m = new Match({
      roomCode: 'TEACH', mode: 'solo', difficulty: data.config.modes[MODE].difficulty, modeId: MODE,
      seats: [{ seat: 0, playerId: 'ai_0', name: 'AI-1', isBot: true, connected: true }],
      seed, data, log: quiet, scheduler: new VirtualScheduler(), botRehearsal: 0, botStrategy: strategy,
      send: () => true, broadcast: () => {}, onEnd: (s) => { summary = s; },
    });
    try {
      const ps = m.order[0];
      m.mapFeatUnknown = !SV.standardStageView(stageOf(m, ps));
      if (ps) {
        if (ps.autoPickPersonalChoice === undefined) m.autoPickPersonalChoice = () => {}
        try { m.autoPickPersonalChoice?.(ps, 'bot'); } catch { /* info check picks at phase entry */ }
        const res = checkLoadout(LOADOUT, (id) => (ps.gd || m.gd).chess(id));
        if (res && res.ok) ps.loadout = Object.freeze(Object.fromEntries(Object.entries(res.loadout).map(([id, e]) => [id, Object.freeze({ skill: e.skill, module: e.module ?? null })])));
        // ECON_POTENTIAL=1 / ECON_CULTIVATE=6=3,*=0, same as fork-training act2 env + botAlphaArk setup
        const rar = new Map();
        for (const r of Object.values(data.chess || {})) if (r && typeof r.charId === 'string' && Number.isInteger(r.rarity)) rar.set(r.charId, r.rarity);
        const dops = data.backups?.diy?.operators || {};
        for (const c of (data.backups?.diy?.ownedPool || [])) if (typeof c === 'string' && !rar.has(c)) rar.set(c, dops[c]?.rarity ?? null);
        const cult = { 6: 3, '*': 0 };
        ps.ops = Object.freeze(Object.fromEntries([...rar.keys()].sort().map((c) => {
          const e = { potential: 1 };
          const cv = cult[rar.get(c)] ?? cult['*']; if (Number.isInteger(cv)) e.cultivate = cv;
          return [c, Object.freeze(e)];
        })));
      }
      m.start();
      await runMatch(m, () => summary != null, { maxSteps: 5e6 });
    } finally {
      try { m.dispose(); } catch { /* ignore */ }
    }

    // sample the current net's logits/value on a few multi-candidate steps (Python parity check, not BC labels)
    const multi = [];
    for (let i = 0; i < S.steps.length; i++) if (S.steps[i].cands.length > 1) multi.push(i);
    const nEval = Math.min(cfg.netEval, multi.length);
    const evalIdx = [];
    for (let j = 0; j < nEval; j++) evalIdx.push(multi[Math.floor((j + 0.5) * multi.length / nEval)]);
    for (const i of evalIdx) {
      const s = S.steps[i];
      const { logits, value } = A.forward(NET, s.ti, s.tf, s.ptr, s.cands, null);
      s.lg = Array.from(logits); s.value = value; s.eval = 1;
    }

    const arrays = packTeacherSteps(S.steps, C.DYN);
    const ps = m.order[0];
    const gd = ps?.gd || m.gd;
    const unmatched = { ...S.unmatched };
    return {
      seed, arrays,
      game: {
        seed, band: ps?.bandId || null, rounds: m.round, stageId: m.stageId || null, bossId: m.bossId || null,
        core: m.coreBondPicked, n: arrays.N, k: arrays.K, t: arrays.T,
        real: summary ? { win: !!summary.victory, hid: !!summary.hiddenReached, hcl: !!summary.hiddenCleared } : null,
        dead: ps ? !ps.alive && m.round < (gd.bossRound ?? 14) : null,
        round: m.round, lp: ps?.lp, lvl: ps?.shop?.level, unmatched, unmatchedEx: S.unmatchedEx,
        wrapErrs: S.wrapErrs, firstErr: S.firstErr, errors: errors.splice(0),
      },
    };
  }

  parentPort.on('message', async (t) => {
    try { const res = await collectOne(t.seed); res.idx = t.idx; parentPort.postMessage({ ok: true, res }); }
    catch (e) { parentPort.postMessage({ ok: false, res: { seed: t.seed, idx: t.idx, err: String(e?.stack || e).slice(0, 1500) } }); }
  });
  parentPort.postMessage({ ready: true });
}

/** CLI entry point (also called by the tools/alphaark/act2-teacher.mjs compatibility shim). */
export async function runAct2TeacherCli(argv = process.argv.slice(2)) {
  const opts = parseArgs(argv);
  const version = 'act2autochess';
  const paths = act2TeacherPaths({ alphaarkRoot: opts.alphaark || process.env.ALPHAARK_ROOT || VENDORED_ALPHAARK_ROOT, outRoot: opts['out-root'] || null, out: opts.out || null, net: opts.net || null });
  if (!fs.existsSync(path.join(paths.repo, 'server', 'match', 'Match.js')) || !fs.existsSync(path.join(paths.repo, 'data', 'config.json'))) {
    throw new Error(`staging repo not prepared at ${paths.repo}; run "node training/tools/fork-training.mjs prepare --version ${version}" first`);
  }
  const tables = stageAct2EconTables(paths, { refresh: !!opts['refresh-tables'] });
  if (!opts.quiet) console.error(`[act2-teacher] staging econ tables: ${tables.staged ? 'copied' : 'present'} -> ${paths.stagedEcon}`);
  if (!fs.existsSync(paths.net + '.json') || !fs.existsSync(paths.net)) throw new Error(`net not found: ${paths.net}(.json)`);

  const games = Math.max(1, Number(opts.games ?? 4) || 4);
  const seed0 = Number(opts.seed ?? 9500000) || 9500000;
  const jobs = Math.max(1, Math.min(games, Number(opts.jobs ?? 1) || 1));
  const cfg = {
    repo: paths.repo, stagedEcon: paths.stagedEcon, netPath: paths.net, mode: 'mode_single_20', band: 'band_amiya',
    netEval: Math.max(0, Number(opts['net-eval'] ?? 32) || 0), env: { ...ACT2_TEACHER_ENV, SP_REPO: paths.repo },
  };
  fs.mkdirSync(paths.teacherDir, { recursive: true });
  const t0 = Date.now();
  const tasks = Array.from({ length: games }, (_, i) => ({ seed: seed0 + i }));
  const results = new Array(games).fill(null);
  let next = 0, done = 0, alive = 0, fatal = null;
  await new Promise((resolve) => {
    let settled = false;
    const finish = () => { if (!settled) { settled = true; resolve(); } };
    alive = Math.min(jobs, tasks.length);
    for (let w = 0; w < alive; w++) {
      const worker = new Worker(new URL(import.meta.url), { workerData: { cfg } });
      const feed = () => { if (next >= tasks.length) { worker.terminate(); if (--alive === 0) finish(); return; } const i = next++; worker.postMessage({ ...tasks[i], idx: i }); };
      worker.on('message', (msg) => {
        if (msg.ready) return feed();
        if (msg.ok) {
          const r = msg.res;
          results[r.idx] = r;
          done++;
          if (!opts.quiet) process.stderr.write(`[act2-teacher] ${done}/${tasks.length} seed ${r.seed}: steps ${r.arrays.N}, cands ${r.arrays.K}, tokens ${r.arrays.T}, rounds ${r.game.rounds}${r.game.real?.win ? ' win' : ''}\n`);
        } else {
          results[msg.res.idx] = { seed: msg.res.seed, err: msg.res.err, arrays: null, game: { seed: msg.res.seed, err: msg.res.err, n: 0, k: 0, t: 0 } };
          done++;
          if (!opts.quiet) process.stderr.write(`[act2-teacher] ${done}/${tasks.length} seed ${msg.res.seed}: ERROR ${msg.res.err.split('\n')[0]}\n`);
        }
        feed();
      });
      worker.on('error', (e) => { fatal = fatal || e; console.error('worker error', e); if (--alive === 0) finish(); });
    }
  });
  if (fatal) throw fatal;

  const ok = results.filter((r) => r && r.arrays);
  const packed = concatPacked(ok.map((r) => r.arrays), ACT2_DYN);
  const gameRows = [];
  let nOff = 0, kOff = 0;
  for (const r of results) {
    if (!r) continue;
    const g = r.game || { seed: r.seed, err: r.err };
    if (r.arrays) {
      gameRows.push({ ...g, start: nOff, kstart: kOff });
      nOff += r.arrays.N; kOff += r.arrays.K;
    } else gameRows.push({ ...g, start: nOff, kstart: kOff, n: 0, k: 0, t: 0 });
  }
  const outDir = paths.teacherDir;
  const files = {
    'tn.u8': packed.tn, 'ti.i16': packed.ti, 'cp.i16': packed.cp, 'kc.i32': packed.kc, 'ct.u8': packed.ct,
    'cA.u16': packed.cA, 'cB.u16': packed.cB, 'cI.u16': packed.cI, 'cY.u8': packed.cY,
    'a.i16': packed.a, 'round.i16': packed.round, 'phase.u8': packed.phase, 'lg.f32': packed.lg,
    'value.f32': packed.value, 'eval.u8': packed.eval,
  };
  for (const [name, arr] of Object.entries(files)) writeTyped(path.join(outDir, name), arr);
  writeF16(path.join(outDir, 'tf.f16'), packed.tf);
  writeF16(path.join(outDir, 'cd.f16'), packed.cd);
  const tok = {
    kind: 'act2-teacher', version, TI, TF, T: packed.T, N: packed.N, K: packed.K, DYN: ACT2_DYN, ext: 0, ban: 0, diy: 0, pool: 0,
    net: paths.net, env: cfg.env, wrote: 'teach', files: Object.keys(files).concat(['tf.f16', 'cd.f16']),
  };
  fs.writeFileSync(path.join(outDir, 'tok.json'), JSON.stringify(tok, null, 2));
  const gamesDoc = { N: packed.N, K: packed.K, DYN: tok.DYN, T: packed.T, mode: cfg.mode, band: cfg.band, version, net: paths.net, games: gameRows };
  fs.writeFileSync(path.join(outDir, 'games.json'), JSON.stringify(gamesDoc, null, 2));

  const hist = {};
  let multi = 0, k0 = 0;
  for (let i = 0; i < packed.N; i++) {
    const kc = packed.kc[i];
    if (kc > 1) multi++;
    const t = packed.ct[k0 + packed.a[i]];
    hist[t] = (hist[t] || 0) + 1;
    k0 += kc;
  }
  const unmatched = {};
  for (const g of gameRows) for (const [k, v] of Object.entries(g.unmatched || {})) unmatched[k] = (unmatched[k] || 0) + v;
  const summary = {
    out: outDir, version, games: tasks.length, errors: results.filter((r) => !r || !r.arrays).length,
    N: packed.N, multiSteps: multi, K: packed.K, T: packed.T, netEval: packed.eval.reduce((a, b) => a + b, 0),
    actionTypes: hist, unmatched, sec: Math.round((Date.now() - t0) / 1000),
  };
  console.log(JSON.stringify(summary));
}

if (isMainThread && process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await runAct2TeacherCli();

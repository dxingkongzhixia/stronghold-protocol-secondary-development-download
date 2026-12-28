#!/usr/bin/env node
// training/tools/act2-diagnose.mjs — outcome diagnosis of act2autochess eval games (read-only).
//
// The aligned gate reports hcClear / hiddenReach / faWin, but not WHERE the failures are. This tool reads eval-suite
// `games.json` (one or more runs) and breaks the same games down by stage:
//   * funnel: FA wins, hidden reach / conversion (hcClear / hiddenReach), alive-but-FA-fail, dead, FA win without hidden;
//   * hidden cores: actual `real.hcBoss` clear rate (per boss_8 / boss_9 / boss_10) and the counterfactual branch
//     outcomes the env records in `br.x` (each branch's own `real.hcl` from the same hidden-round start state);
//   * Final Assault failures: `real.faBoss` histogram, `faEndLp`, `faSec` / `faRem`, and the alive-fail round histogram;
//   * deaths: round histogram of `real.dead`;
//   * composition at round 14 (`real.l14`): total / main bond layers (max bond), the main bond distribution, board size,
//     golden count, equipped items, and the most frequent board operators; `lend` when present.
// Nothing here changes an env, a checkpoint or the registry.
//
// Usage:
//   node training/tools/act2-diagnose.mjs --run training/.runs/eval-suite/plan2-net199-500b [--run <other>] [--json]
//                                        [--top 8] [--out report.json]
// A --run is an eval-suite tag directory (its `<version>/seed-*-g*/games.json` are found), a seed directory, or a
// games.json file. Pure helpers are exported for tests.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { extractGames, gameRecord, summarizeGames } from './eval-suite.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const USAGE = 'usage: node training/tools/act2-diagnose.mjs --run <tagDir|seedDir|games.json> [--run ...] [--json] [--top N] [--out file]';

const num = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : (Number.isFinite(Number(v)) ? Number(v) : d));
const round = (v, d = 4) => (Number.isFinite(v) ? Math.round(v * 10 ** d) / 10 ** d : 0);
const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const median = (xs) => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const countBy = (xs) => {
  const m = {};
  for (const x of xs) {
    const k = x == null || x === '' ? 'none' : String(x);
    m[k] = (m[k] || 0) + 1;
  }
  return Object.fromEntries(Object.entries(m).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])));
};
const rate = (clear, total) => (total ? round(clear / total, 4) : null);

export function findGamesFiles(target) {
  const abs = path.resolve(target);
  if (!fs.existsSync(abs)) throw new Error(`run not found: ${target}`);
  if (fs.statSync(abs).isFile()) return [abs];
  const found = [];
  const walk = (dir, depth) => {
    const direct = path.join(dir, 'games.json');
    if (fs.existsSync(direct) && fs.statSync(direct).isFile()) { found.push(direct); return; }
    if (depth <= 0) return;
    for (const ent of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (ent.isDirectory()) walk(path.join(dir, ent.name), depth - 1);
    }
  };
  walk(abs, 4);
  return found;
}

/** Bond / board snapshot of one raw game (`real.l14`, falling back to `real.lend`). */
function compOf(real) {
  const snap = real?.l14 && typeof real.l14 === 'object' ? real.l14 : (real?.lend && typeof real.lend === 'object' ? real.lend : null);
  if (!snap) return null;
  const bonds = snap.bonds && typeof snap.bonds === 'object' ? snap.bonds : {};
  const layers = {};
  let totalLayers = 0, mainBond = null, mainLayers = 0, activeBonds = 0;
  for (const [id, v] of Object.entries(bonds)) {
    const lay = Array.isArray(v) ? num(v[2]) : num(v);
    layers[id] = lay;
    totalLayers += lay;
    if (lay > 0) activeBonds += 1;
    if (lay > mainLayers) { mainLayers = lay; mainBond = id; }
  }
  const board = Array.isArray(snap.board) ? snap.board : [];
  let golden = 0, items = 0;
  const ops = [];
  for (const row of board) {
    const id = Array.isArray(row) ? row[0] : row;
    if (typeof id !== 'string' || !id) continue;
    ops.push(id);
    if (/_b$/.test(id)) golden += 1;
    if (Array.isArray(row) && Array.isArray(row[1])) items += row[1].length;
  }
  return { snap: snap === real?.l14 ? 'l14' : 'lend', layers, totalLayers, mainBond, mainLayers, activeBonds, boardSize: ops.length, golden, items, ops };
}

/**
 * Full diagnosis of raw games (eval-suite games.json `games[]` entries). Aggregates every game; the funnel and the
 * `actual` hidden-core buckets use one game each, `branches` counts every `br.x` branch outcome recorded by the env.
 */
export function diagnoseGames(rawGames, { top = 8 } = {}) {
  const raw = extractGames(rawGames);
  const summary = summarizeGames(raw);
  const ok = raw.map((g) => ({ raw: g, rec: gameRecord(g) })).filter((x) => x.rec.ok && x.rec.dead !== null);
  const n = ok.length;
  const realOf = (x) => (x.raw.real && typeof x.raw.real === 'object' ? x.raw.real : {});
  const faWins = ok.filter((x) => x.rec.faWin);
  const hidden = ok.filter((x) => x.rec.hidden);
  const hcClear = hidden.filter((x) => x.rec.hcClear);
  const aliveFaFail = ok.filter((x) => !x.rec.faWin && !x.rec.dead);
  const dead = ok.filter((x) => x.rec.dead);
  const faWinNoHidden = faWins.filter((x) => !x.rec.hidden);
  const hiddenFail = hidden.filter((x) => !x.rec.hcClear);

  const bossBucket = (list, keyFn, testFn) => {
    const m = {};
    for (const x of list) {
      const b = keyFn(x);
      const k = b == null || b === '' ? 'none' : String(b);
      if (!m[k]) m[k] = { total: 0, clear: 0 };
      m[k].total += 1;
      if (testFn(x)) m[k].clear += 1;
    }
    return Object.fromEntries(Object.entries(m).sort((a, b) => a[0].localeCompare(b[0])).map(([k, v]) => [k, { ...v, rate: rate(v.clear, v.total) }]));
  };

  // Counterfactual hidden-core branches recorded by the env: br.x[] each holds its own `real`.
  const branches = {};
  let branchSegments = 0;
  for (const x of ok) {
    const xs = Array.isArray(x.raw.br?.x) ? x.raw.br.x : [];
    for (const seg of xs) {
      const b = seg?.hc;
      if (!b) continue;
      branchSegments += 1;
      const k = String(b);
      if (!branches[k]) branches[k] = { total: 0, clear: 0 };
      branches[k].total += 1;
      if (seg?.real?.hcl) branches[k].clear += 1;
    }
  }
  const branchesOut = Object.fromEntries(Object.entries(branches).sort((a, b) => a[0].localeCompare(b[0])).map(([k, v]) => [k, { ...v, rate: rate(v.clear, v.total) }]));

  const lpOf = (x) => (Array.isArray(realOf(x).lp) ? realOf(x).lp : []);
  const comps = ok.map((x) => ({ x, c: compOf(realOf(x)) })).filter((e) => e.c);
  const mainBondDist = countBy(comps.map((e) => e.c.mainBond));
  const bondLayers = {};
  const bondPresence = {};
  const opFreq = {};
  for (const { c } of comps) {
    for (const [k, v] of Object.entries(c.layers)) {
      bondLayers[k] = (bondLayers[k] || 0) + v;
      if (v > 0) bondPresence[k] = (bondPresence[k] || 0) + 1;
    }
    for (const op of c.ops) opFreq[op] = (opFreq[op] || 0) + 1;
  }
  const bonds = Object.entries(bondLayers)
    .map(([id, sum]) => ({ id, meanLayers: round(sum / comps.length, 2), presence: round((bondPresence[id] || 0) / comps.length, 4), meanLayersWhenPresent: bondPresence[id] ? round(sum / bondPresence[id], 2) : 0 }))
    .sort((a, b) => b.meanLayers - a.meanLayers || a.id.localeCompare(b.id))
    .slice(0, Math.max(1, top));
  const topOps = Object.entries(opFreq).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, Math.max(1, top))
    .map(([id, count]) => ({ id, presence: round(count / comps.length, 4) }));

  const aliveFailStats = aliveFaFail.length ? {
    roundsMean: round(mean(aliveFaFail.map((x) => x.rec.rounds)), 2),
    roundsMedian: round(median(aliveFaFail.map((x) => x.rec.rounds)), 2),
    faMean: round(mean(aliveFaFail.map((x) => x.rec.fa)), 4),
    faEndLpMean: round(mean(aliveFaFail.map((x) => num(realOf(x).faEndLp))), 2),
    faSecMean: round(mean(aliveFaFail.map((x) => num(realOf(x).faSec))), 1),
    faRemMean: round(mean(aliveFaFail.map((x) => num(realOf(x).faRem))), 4),
    hidSumMean: round(mean(aliveFaFail.map((x) => x.rec.hidSum)), 1),
    faBoss: bossBucket(aliveFaFail, (x) => realOf(x).faBoss, () => false),
  } : null;
  const aliveFailComps = aliveFaFail.map((x) => compOf(realOf(x))).filter(Boolean);

  return {
    games: n,
    summary,
    funnel: {
      faWin: round(faWins.length / (n || 1), 4),
      hiddenReach: round(hidden.length / (n || 1), 4),
      hiddenGivenFaWin: faWins.length ? round(hidden.length / faWins.length, 4) : null,
      hcClear: round(hcClear.length / (n || 1), 4),
      hiddenConversion: hidden.length ? round(hcClear.length / hidden.length, 4) : null,
      faWinNoHidden: { count: faWinNoHidden.length, rate: round(faWinNoHidden.length / (n || 1), 4) },
      aliveFaFail: { count: aliveFaFail.length, rate: round(aliveFaFail.length / (n || 1), 4) },
      dead: { count: dead.length, rate: round(dead.length / (n || 1), 4) },
    },
    hiddenCores: {
      actualHiddenReach: bossBucket(hidden, (x) => realOf(x).hcBoss, (x) => !!x.rec.hcClear),
      actualAllGames: bossBucket(ok, (x) => realOf(x).hcBoss, (x) => !!x.rec.hcClear),
      hiddenFailByBoss: bossBucket(hiddenFail, (x) => realOf(x).hcBoss, () => false),
      branches: { segments: branchSegments, byBoss: branchesOut },
    },
    finalAssault: {
      winBoss: bossBucket(faWins, (x) => realOf(x).faBoss, () => true),
      failBoss: bossBucket(ok.filter((x) => !x.rec.faWin), (x) => realOf(x).faBoss, () => false),
      aliveFail: aliveFailStats,
      aliveFailRounds: countBy(aliveFaFail.map((x) => x.rec.rounds)),
      aliveFailComp: aliveFailComps.length ? {
        totalLayers: round(mean(aliveFailComps.map((c) => c.totalLayers)), 2),
        mainLayers: round(mean(aliveFailComps.map((c) => c.mainLayers)), 2),
        boardSize: round(mean(aliveFailComps.map((c) => c.boardSize)), 2),
        golden: round(mean(aliveFailComps.map((c) => c.golden)), 2),
        items: round(mean(aliveFailComps.map((c) => c.items)), 2),
      } : null,
      deadRounds: countBy(dead.map((x) => x.rec.rounds)),
    },
    composition: comps.length ? {
      snap: countBy(comps.map((e) => e.c.snap)),
      totalLayers: round(mean(comps.map((e) => e.c.totalLayers)), 2),
      mainLayers: round(mean(comps.map((e) => e.c.mainLayers)), 2),
      activeBonds: round(mean(comps.map((e) => e.c.activeBonds)), 2),
      boardSize: round(mean(comps.map((e) => e.c.boardSize)), 2),
      golden: round(mean(comps.map((e) => e.c.golden)), 2),
      items: round(mean(comps.map((e) => e.c.items)), 2),
      mainBond: mainBondDist,
      bonds,
      topOps,
    } : null,
    lpCurve: (() => {
      const byRound = new Map();
      for (const x of ok) {
        for (const row of lpOf(x)) {
          if (!Array.isArray(row)) continue;
          const r = num(row[0]);
          if (!r) continue;
          if (!byRound.has(r)) byRound.set(r, []);
          byRound.get(r).push({ lp: num(row[1]), hid: num(row[5]) });
        }
      }
      return [...byRound.entries()].sort((a, b) => a[0] - b[0]).map(([r, xs]) => ({
        round: r, games: xs.length, lpMean: round(mean(xs.map((z) => z.lp)), 2), hidMean: round(mean(xs.map((z) => z.hid)), 1),
      }));
    })(),
  };
}

export function diagnoseRuns(targets, { top = 8 } = {}) {
  const files = [];
  for (const t of targets) for (const f of findGamesFiles(t)) if (!files.includes(f)) files.push(f);
  if (!files.length) throw new Error('no games.json found under the --run targets');
  const all = [];
  const perFile = [];
  for (const f of files) {
    const data = JSON.parse(fs.readFileSync(f, 'utf8'));
    const games = extractGames(data);
    all.push(...games);
    perFile.push({ file: path.relative(ROOT, f).replace(/\\/g, '/'), games: games.length });
  }
  return { runs: targets, files: perFile, ...diagnoseGames(all, { top }) };
}

function pct(v) { return v == null ? 'n/a' : `${(v * 100).toFixed(1)}%`; }
function fmtBucket(b) {
  return Object.entries(b || {}).map(([k, v]) => `${k}: ${v.clear}/${v.total} (${pct(v.rate)})`).join('  ') || '—';
}

/** Human-readable report (plain text; tests assert on diagnoseGames, not this layout). */
export function formatDiagnosis(d, { name = '' } = {}) {
  const L = [];
  const s = d.summary, f = d.funnel, h = d.hiddenCores, a = d.finalAssault, c = d.composition;
  L.push(`## ${name || d.runs?.join(', ') || 'act2 diagnosis'}`);
  L.push(`files: ${(d.files || []).map((x) => `${x.file} (${x.games})`).join(', ')}`);
  L.push(`games ${d.games} (errors ${s.errors ?? 0}) | R ${s.R} | hcClear ${pct(f.hcClear)} | hiddenReach ${pct(f.hiddenReach)} | FA win ${pct(f.faWin)} | dead ${pct(f.dead.rate)} | dmg ${s.dmg} | hidSum ${s.hidSum?.mean}`);
  L.push(`funnel: FA win ${pct(f.faWin)} -> hidden ${pct(f.hiddenGivenFaWin)} -> clear ${pct(f.hiddenConversion)}; FA win w/o hidden ${f.faWinNoHidden.count} (${pct(f.faWinNoHidden.rate)}); alive FA fail ${f.aliveFaFail.count} (${pct(f.aliveFaFail.rate)}); dead ${f.dead.count} (${pct(f.dead.rate)})`);
  L.push(`hidden actual (hidden-reach games): ${fmtBucket(h.actualHiddenReach)}`);
  L.push(`hidden branches (br.x counterfactual, ${h.branches.segments} segments): ${fmtBucket(h.branches.byBoss)}`);
  L.push(`FA fail bosses: ${fmtBucket(a.failBoss)}`);
  if (a.aliveFail) {
    L.push(`alive FA fail: rounds mean ${a.aliveFail.roundsMean} median ${a.aliveFail.roundsMedian}, fa ${a.aliveFail.faMean}, faEndLp ${a.aliveFail.faEndLpMean}, faSec ${a.aliveFail.faSecMean}, faRem ${a.aliveFail.faRemMean}, hidSum ${a.aliveFail.hidSumMean}; rounds ${JSON.stringify(a.aliveFailRounds)}`);
    if (a.aliveFailComp) L.push(`alive FA fail comp: layers ${a.aliveFailComp.totalLayers} (main ${a.aliveFailComp.mainLayers}), board ${a.aliveFailComp.boardSize}, golden ${a.aliveFailComp.golden}, items ${a.aliveFailComp.items}`);
  }
  L.push(`dead rounds: ${JSON.stringify(a.deadRounds)}`);
  if (c) {
    L.push(`composition (${JSON.stringify(c.snap)}): layers ${c.totalLayers} (main ${c.mainLayers}), active bonds ${c.activeBonds}, board ${c.boardSize}, golden ${c.golden}, items ${c.items}`);
    L.push(`main bond: ${Object.entries(c.mainBond).map(([k, v]) => `${k} ${v}`).join(', ')}`);
    L.push(`top bonds: ${c.bonds.map((b) => `${b.id} ${b.meanLayers} (${pct(b.presence)})`).join(', ')}`);
    L.push(`top ops: ${c.topOps.map((o) => `${o.id} ${pct(o.presence)}`).join(', ')}`);
  }
  const lp = d.lpCurve || [];
  if (lp.length) L.push(`lp curve: ${lp.map((r) => `r${r.round} lp${r.lpMean}/hid${r.hidMean}`).join(' ')}`);
  return L.join('\n');
}

function parseArgs(argv) {
  const o = { runs: [], json: false, top: 8, out: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--run' || a === '--from-run') o.runs.push(argv[++i]);
    else if (a === '--json') o.json = true;
    else if (a === '--top') o.top = Math.max(1, Number(argv[++i]) || 8);
    else if (a === '--out') o.out = argv[++i];
    else if (a === '--help' || a === '-h') { console.log(USAGE); process.exit(0); }
    else { console.error(`unknown option: ${a}\n${USAGE}`); process.exit(2); }
  }
  if (!o.runs.length || o.runs.some((x) => !x)) { console.error(USAGE); process.exit(2); }
  return o;
}

async function main() {
  const o = parseArgs(process.argv.slice(2));
  if (o.runs.length === 1) {
    const d = diagnoseRuns(o.runs, { top: o.top });
    const text = o.json ? JSON.stringify(d, null, 2) + '\n' : formatDiagnosis(d) + '\n';
    if (o.out) fs.writeFileSync(path.resolve(o.out), text, 'utf8');
    process.stdout.write(text);
    return;
  }
  const out = {};
  let text = o.json ? '' : '';
  for (const r of o.runs) {
    const d = diagnoseRuns([r], { top: o.top });
    out[r] = d;
    if (!o.json) text += formatDiagnosis(d) + '\n\n';
  }
  if (o.json) { const j = JSON.stringify(out, null, 2) + '\n'; if (o.out) fs.writeFileSync(path.resolve(o.out), j, 'utf8'); process.stdout.write(j); return; }
  if (o.out) fs.writeFileSync(path.resolve(o.out), text, 'utf8');
  process.stdout.write(text);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main().catch((e) => { console.error(e?.message || e); process.exit(1); });

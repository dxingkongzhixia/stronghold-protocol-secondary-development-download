// test/match/national-plan.test.js — act2 national-plan (P/S) + opening-band selection and the tokenizer's plan columns.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { NATION_ORDER, PAIRS, chooseNationalPlan, ensureNationalPlan, nationalPlanData } from '../../server/match/nationalPlan.js';
import { natSetup, NAT_POLICY } from '../../server/match/botNationalPolicy.js';
import { makeMatch } from './harness.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const ALL_BONDS = [...new Set([...NATION_ORDER, ...Object.values(PAIRS).flat()])];

/** Minimal world for nationalPlan / botNationalPolicy: one seat `ps`, optional teammates, a pool with one chess per live bond. */
function world({
  off = [], dead = [], visibleOnly = null, banned = [], known = ALL_BONDS, bands = [], bandBonds = {}, taken = {}, startLp = {},
  memberTiers = {}, others = [],
} = {}) {
  const bonds = {}, chess = {}, entries = new Map();
  for (const b of ALL_BONDS) bonds[b] = { thresholds: [2, 4, 6], visibleMembers: [] };
  for (const b of ALL_BONDS) {
    chess[`chess_${b}`] = { bonds: [b], tier: 1 };
    if (!dead.includes(b)) entries.set(`chess_${b}`, { left: 1 });
  }
  for (const [b, members] of Object.entries(memberTiers)) {
    for (const [id, tier] of members) {
      chess[id] = { bonds: [b], tier };
      entries.set(id, { left: 1 });
      bonds[b].visibleMembers.push(id);
    }
  }
  const visibleChess = visibleOnly ? visibleOnly.map((b) => `chess_${b}`) : [...entries.keys()];
  const gd = {
    bonds, chess, visibleChess, bondIds: known,
    bond: (id) => bonds[id] || null,
    chess: (id) => chess[id] || null,
    baseIdOf: (id) => id, isGolden: () => false, tierOf: (id) => chess[id]?.tier ?? 1, mergeCount: () => 3,
    bandIds: () => bands, bandAllowed: () => true, bandBondIds: (id) => bandBonds[id] || [], startLp: (id) => startLp[id] ?? 20,
    modeInactiveBonds: new Set(),
  };
  const ps = { playerId: 'p_0', gd, alive: true, allChess: () => [], shop: { level: 6 } };
  const qs = others.map((o, i) => ({ playerId: `p_${i + 1}`, gd, alive: true, allChess: () => [], shop: { level: 6 }, ...o }));
  const m = {
    gd, disabledBonds: new Set(off), staticInactiveBonds: new Set(), bannedChess: new Set(banned),
    pool: visibleOnly ? { has: (id) => visibleChess.includes(id) } : {
      entries,
      has: (id) => entries.get(id)?.left > 0,
    },
    alivePlayers: () => [ps, ...qs],
    bandTaken: (id, pid) => (taken[id] || []).includes(pid),
  };
  return { m, ps, gd };
}

test('nationalPlan: P skips teammates\' reserved bands/nations, S follows the community pair, band follows P', () => {
  const { m, ps } = world({
    others: [{ bandId: 'band_paganini', _natPlan: { P: 'victoriaShip' } }],
    bands: ['band_paganini', 'band_sciurus', 'band_ioleta', 'band_amiya'],
    bandBonds: { band_paganini: ['lateranoShip'], band_sciurus: ['kjeragShip'], band_ioleta: ['preciShip'] },
    taken: { band_paganini: ['p_1'] },
  });
  assert.deepEqual(chooseNationalPlan(m, ps), { P: 'kjeragShip', S: 'arcaneShip', band: 'band_sciurus' });
});

test('nationalPlan: inactive bonds are skipped, a dead pool bond is not live, and S skips an inactive pair bond', () => {
  const { m, ps } = world({ off: ['lateranoShip', 'arcaneShip'], dead: ['victoriaShip'], bands: ['band_ioleta'] });
  assert.deepEqual(chooseNationalPlan(m, ps), { P: 'kjeragShip', S: 'preciShip', band: 'band_ioleta' });
});

test('nationalPlan: without a pool, live bonds come from visibleChess minus bannedChess', () => {
  const { m, ps } = world({ visibleOnly: ['kjeragShip', 'preciShip'], banned: ['chess_lateranoShip'], bands: ['band_ioleta'] });
  const plan = chooseNationalPlan(m, ps);
  assert.equal(plan.P, 'kjeragShip');
  assert.equal(plan.S, 'arcaneShip');
});

test('nationalPlan: fallback bands skip bands tied to inactive bonds, then fall back to the highest starting LP', () => {
  const a = world({
    off: ['tieBond'], bands: ['band_ioleta', 'band_amedic', 'band_amiya'],
    bandBonds: { band_ioleta: ['tieBond'], band_amedic: ['preciShip'], band_amiya: ['soloShip'] },
  });
  assert.equal(chooseNationalPlan(a.m, a.ps).band, 'band_amedic');

  const b = world({
    bands: ['band_low', 'band_high'], bandBonds: { band_low: ['preciShip'], band_high: ['soloShip'] },
    startLp: { band_low: 20, band_high: 29 },
  });
  assert.equal(chooseNationalPlan(b.m, b.ps).band, 'band_high');
});

test('nationalPlan: ensureNationalPlan caches the seat plan and installs the legacy focus hint; nationalPlanData accepts raw and GameData', () => {
  const { m, ps } = world({ bands: ['band_ioleta'] });
  const plan = ensureNationalPlan(m, ps);
  assert.equal(ps._natPlan, plan);
  assert.deepEqual(ps._envPlanBonds, [{ id: plan.P, priority: 1 }]);
  m.disabledBonds = new Set(NATION_ORDER);
  assert.equal(ensureNationalPlan(m, ps), plan);

  const raw = { bonds: Object.fromEntries(NATION_ORDER.map((b) => [b, {}])) };
  assert.equal(nationalPlanData(raw), true);
  delete raw.bonds.egirShip;
  assert.equal(nationalPlanData(raw), false);
  assert.equal(nationalPlanData({ bond: (id) => (NATION_ORDER.includes(id) ? {} : null) }), true);
  assert.equal(nationalPlanData(null), false);
});

test('botNationalPolicy: natSetup caches P/S setup data, supports a forced nation, and exposes the procurement policy', () => {
  const { m, ps, gd } = world({
    bands: ['band_ioleta'],
    memberTiers: { lateranoShip: [['m1', 2], ['m2', 3], ['m3', 5], ['m4', 6]] },
  });
  const plan = natSetup(m, ps, 'sargonShip');
  assert.equal(plan.P, 'sargonShip');
  assert.equal(plan.S, 'preciShip');
  assert.equal(ps._nat, plan);
  assert.equal(plan.T2, gd.bond('sargonShip').thresholds[1]);
  assert.equal(plan.thS, gd.bond('preciShip').thresholds[1]);
  assert.equal(plan.lowTier, false);
  assert.deepEqual(ps._envPlanBonds, [{ id: 'sargonShip', priority: 1 }]);
  assert.equal(natSetup(m, ps), plan);
  assert.equal(NAT_POLICY.trade, true);
  assert.equal(NAT_POLICY.spendDown, true);
  assert.equal(typeof NAT_POLICY.target, 'function');
  assert.equal(typeof NAT_POLICY.buyBonus, 'function');
});

test('tokenizer: national-plan shop/bond columns are set from the seat plan and stay zero without plan features', async () => {
  const keys = ['ECON_VERSION', 'ECON_TABLES_DIR', 'SP_REPO', 'ECON_DIY', 'ECON_MORPHFEAT', 'SH_MAP_FEAT', 'ECON_NAT_PLAN'];
  const prev = Object.fromEntries(keys.map((k) => [k, process.env[k]]));
  Object.assign(process.env, {
    ECON_VERSION: 'act2autochess', ECON_TABLES_DIR: path.join(ROOT, 'training', 'tables', 'versions', 'act2autochess'),
    SP_REPO: ROOT, ECON_DIY: '0', ECON_MORPHFEAT: '1', SH_MAP_FEAT: '1',
  });
  delete process.env.ECON_NAT_PLAN;
  const h = makeMatch({ mode: 'solo', difficulty: 'NORMAL', fake: true });
  try {
    const C = await import(pathToFileURL(path.join(ROOT, 'server/ai/alphaark/econ/full/cands.mjs')).href);
    const A = await import(pathToFileURL(path.join(ROOT, 'server/ai/alphaark/econ/full/attn/attn.mjs')).href);
    h.start();
    h.drive(() => h.m.phase === 'PREP');
    const m = h.m, ps = h.ps('p_0');
    const V = C.vocab(m.data);
    const tok = await A.makeTokenizer({ REPO: ROOT, C, V });
    const st = { refreshes: 0, buys: 0, sells: 0, steps: 0 };
    const findToken = (out, pred) => {
      const n = out.ti.length / A.TI;
      for (let t = 0; t < n; t++) if (pred(out.ti.subarray(t * A.TI, (t + 1) * A.TI))) return t;
      return -1;
    };
    const shopK = ps.shop.slots.findIndex((s) => s && s.kind === 'chess' && !s.sold);
    assert.ok(shopK >= 0, 'a shop chess card is offered');
    const card = ps.shop.slots[shopK];
    const bonds = m.gd.chess(card.id).bonds;
    const P = bonds[0], S = bonds[1] || bonds[0];
    ps._natPlan = { P, S, band: 'band_amiya' };

    const out = tok(m, ps, { pair: 'x' }, st, 'econ', null, []);
    const shopT = findToken(out, (ti) => ti[0] === 2 && ti[5] === shopK + 1);
    assert.ok(shopT >= 0, 'shop token exists');
    const sf = out.tf.subarray(shopT * A.TF, (shopT + 1) * A.TF);
    const owned = ps.allChess().some((p) => m.gd.baseIdOf(p.id) === m.gd.baseIdOf(card.id));
    assert.equal(sf[16], 1, 'inP');
    assert.equal(sf[17], 1, 'inS');
    assert.equal(sf[18], owned ? 0 : 1, 'new P card');

    for (const [bond, col] of [[P, 11], [S, 12]]) {
      const bi = C.BONDS.indexOf(bond);
      assert.ok(bi >= 0, `bond ${bond} in vocabulary`);
      const bt = findToken(out, (ti) => ti[0] === 3 && ti[1] === bi + 1);
      assert.ok(bt >= 0, `bond token ${bond} exists`);
      assert.equal(out.tf[bt * A.TF + col], 1, `plan ${col === 11 ? 'P' : 'S'} bond column`);
    }

    // no plan and ECON_NAT_PLAN unset: the new columns stay zero
    ps._natPlan = null;
    delete process.env.ECON_NAT_PLAN;
    const out0 = tok(m, ps, { pair: 'x' }, st, 'econ', null, []);
    const n0 = out0.ti.length / A.TI;
    for (let t = 0; t < n0; t++) {
      const ti = out0.ti.subarray(t * A.TI, (t + 1) * A.TI), tf = out0.tf.subarray(t * A.TF, (t + 1) * A.TF);
      if (ti[0] === 2) { assert.equal(tf[16], 0); assert.equal(tf[17], 0); assert.equal(tf[18], 0); }
      if (ti[0] === 3) { assert.equal(tf[11], 0); assert.equal(tf[12], 0); }
    }

    // ECON_NAT_PLAN=1 makes the tokenizer pick and install the plan itself
    process.env.ECON_NAT_PLAN = '1';
    const out1 = tok(m, ps, { pair: 'x' }, st, 'econ', null, []);
    assert.ok(ps._natPlan?.P, 'lazy plan selected');
    const pIdx = C.BONDS.indexOf(ps._natPlan.P);
    const pt = findToken(out1, (ti) => ti[0] === 3 && ti[1] === pIdx + 1);
    assert.ok(pt >= 0);
    assert.equal(out1.tf[pt * A.TF + 11], 1);
  } finally {
    h.m.dispose?.();
    for (const k of keys) { if (prev[k] === undefined) delete process.env[k]; else process.env[k] = prev[k]; }
  }
});

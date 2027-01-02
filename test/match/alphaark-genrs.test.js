// test/match/alphaark-genrs.test.js — pure-JS in-process placement generator (server/ai/alphaark/gen/genrs.js):
// bundle loader/header, numpy default_rng(seed) parity, response format/legality/determinism, and the botAlphaArk
// in-process vs HTTP sidecar selection helper. Bundle-dependent tests skip cleanly when the gitignored .genrs is absent.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GenRs, Pcg64, loadGenRs, clearGenRsCache } from '../../server/ai/alphaark/gen/genrs.js';
import { GenClient, createGenClient } from '../../server/ai/alphaark/gen/genClient.js';
import { genRsPathOf } from '../../server/match/botAlphaArk.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '../..');
const BUNDLE = path.join(REPO, 'training', '.runs', 'fork-act2', 'genrs', 'placement-act2.genrs');
const FIXTURE = path.join(REPO, 'test', 'fixtures', 'alphaark-genrs-request.json');
const DIRS = ['UP', 'RIGHT', 'DOWN', 'LEFT'];

test('Pcg64 matches numpy default_rng(seed).random() streams', () => {
  const r = new Pcg64(12345);
  assert.deepEqual([0, 1, 2, 3].map(() => r.nextF64()), [0.22733602246716966, 0.31675833970975287, 0.7973654573327341, 0.6762546707509746]);
  const z = new Pcg64(0);
  assert.deepEqual([z.nextF64(), z.nextF64()], [0.6369616873214543, 0.2697867137638703]);
  // 0xFFFFFFFF / negative / large seeds reduce to the low 32 bits of the integer value
  assert.deepEqual([new Pcg64(0xffffffff).nextF64()], [new Pcg64(-1).nextF64()]);
});

test('genRsPathOf: SP_ALPHAARK_GEN_RS opts into in-process, unset keeps the HTTP sidecar path', () => {
  assert.equal(genRsPathOf({}, {}), null);
  assert.equal(genRsPathOf({ genPorts: [8850] }, {}), null);
  assert.equal(genRsPathOf({}, { SP_ALPHAARK_GEN_RS: '  C:/x/placement.genrs  ' }), 'C:/x/placement.genrs');
  assert.equal(genRsPathOf({}, { SP_ALPHAARK_GEN_RS: '' }), null);
  // explicit opts.genRs overrides the environment; null/'' disables even when the env var is set
  assert.equal(genRsPathOf({ genRs: 'C:/a.genrs', genPorts: [8850] }, { SP_ALPHAARK_GEN_RS: 'C:/b.genrs' }), 'C:/a.genrs');
  assert.equal(genRsPathOf({ genRs: null, genPorts: [8850] }, { SP_ALPHAARK_GEN_RS: 'C:/b.genrs' }), null);
  assert.equal(genRsPathOf({ genRs: '' }, { SP_ALPHAARK_GEN_RS: 'C:/b.genrs' }), null);
});

test('GenRs loader: SHGENRS header/tensors/tables and per-path cache', { skip: !fs.existsSync(BUNDLE) ? `bundle not present: ${BUNDLE}` : false }, () => {
  const bytes = fs.readFileSync(BUNDLE);
  const magic = bytes.subarray(0, 8).toString('latin1');
  assert.match(magic, /^SHGENRS[1-4]$/);
  const hl = Number(bytes.readBigUInt64LE(8));
  const head = JSON.parse(bytes.subarray(16, 16 + hl).toString('utf8'));
  clearGenRsCache();
  const g = loadGenRs(BUNDLE);
  assert.equal(loadGenRs(BUNDLE), g, 'cached per path');
  assert.equal(g.version, head.tab.version);
  assert.equal(g.net.d, head.cfg.d);
  assert.equal(g.net.heads, head.cfg.heads);
  assert.equal(g.net.dh, head.cfg.dh);
  assert.equal(g.net.nb, head.cfg.NB);
  assert.equal(g.net.fs, head.cfg.FS);
  assert.equal(g.net.fg, head.cfg.FG);
  assert.equal(g.net.fe, head.cfg.FE);
  assert.equal(g.net.layers.length, head.cfg.L);
  assert.equal(g.tab.nbond, head.tab.bond.length);
  assert.equal(g.tab.ngk, head.tab.ngk);
  assert.equal(g.tab.ne, head.tab.ne);
  assert.equal(g.tab.chess.size, Object.keys(head.tab.chess).length);
  assert.equal(g.tab.stages.size, Object.keys(head.tab.stages).length);
  assert.equal(g.tab.terrain.length, head.tab.stages_idx.length);
  assert.equal(g.hasTerrain, head.tensors.some((t) => t[0] === 'teremb.weight'));
  assert.equal(g.hasLp, head.tensors.some((t) => t[0] === 'lpg.weight'));
  assert.equal(g.hasSummon, head.tensors.some((t) => t[0] === 'sumemb.weight'));
  assert.equal(g.tab.sumrow.size, Math.min(head.tab.sumids.length, 63));
  assert.throws(() => loadGenRs(path.join(REPO, 'test', 'fixtures', 'alphaark-genrs-request.json')), /not an export_gen_rs\.py bundle/);
});

test('GenRs respond mode b: fixture plan matches serve_gen.py, legal format, deterministic', { skip: !fs.existsSync(BUNDLE) ? `bundle not present: ${BUNDLE}` : false }, () => {
  const fx = JSON.parse(fs.readFileSync(FIXTURE, 'utf8'));
  const g = loadGenRs(BUNDLE);
  const r1 = g.respond(structuredClone(fx.request));
  assert.deepEqual(r1.plan, fx.expected.plan);
  assert.equal(r1.src, fx.expected.src);
  assert.equal(r1.changed, fx.expected.changed);
  assert.equal(r1.fallback, fx.expected.fallback);
  assert.equal(r1.illegal, fx.expected.illegal);
  assert.equal(r1.mode, 'b');
  assert.equal(r1.gain, null);
  assert.equal(r1.vStart, null);
  assert.equal(r1.vPick, null);
  assert.equal(typeof r1.ms, 'number');
  // format + legality: every board piece once, one per tile, valid dir, all on the deploy map
  const st = fx.request.state;
  assert.ok(Array.isArray(r1.plan));
  const board = st.pieces.filter((p) => p.at);
  assert.equal(r1.plan.length, board.length);
  const dm = new Map(st.deployMap);
  const seenU = new Set(), seenK = new Set();
  for (const e of r1.plan) {
    assert.ok(Array.isArray(e) && e.length === 3, 'entry triple');
    const [u, k, d] = e;
    assert.equal(typeof u, 'number');
    assert.match(k, /^\d+,\d+$/);
    assert.ok(DIRS.includes(d), `dir ${d}`);
    assert.ok(dm.has(k), `tile ${k} on deploy map`);
    assert.ok(!seenU.has(u), `uid ${u} once`);
    assert.ok(!seenK.has(k), `tile ${k} once`);
    seenU.add(u); seenK.add(k);
  }
  const sig = (p) => p.map((e) => `${e[0]}@${e[1]}:${e[2]}`).sort().join(' ');
  assert.equal(sig(r1.plan), sig(fx.expected.plan));
  // determinism: same request / seed twice
  const r2 = g.respond(structuredClone(fx.request));
  assert.deepEqual(r2.plan, r1.plan);
  assert.equal(r2.src, r1.src);
  // request object is not mutated
  assert.deepEqual(JSON.parse(JSON.stringify(fx.request)), fx.request);
});

test('GenRs respond mode a + plans: PCG64 sampling reproduces the Python reference legal proposals', { skip: !fs.existsSync(BUNDLE) ? `bundle not present: ${BUNDLE}` : false }, () => {
  const fx = JSON.parse(fs.readFileSync(FIXTURE, 'utf8'));
  const g = loadGenRs(BUNDLE);
  const body = { ...structuredClone(fx.request), mode: 'a', K: 16, plans: true };
  const r1 = g.respond(structuredClone(body));
  const sig = (p) => p.map((e) => `${e[0]}@${e[1]}:${e[2]}`).sort().join(' ');
  assert.deepEqual((r1.plans || []).map(sig).sort(), (fx.expectedASampledPlans || []).map(sig).sort());
  assert.equal(r1.mode, 'a');
  assert.ok(r1.plan && DIRS.includes(r1.plan[0][2]));
  // same seed -> identical proposals; every proposal is legal-shaped
  const r2 = g.respond(structuredClone(body));
  assert.deepEqual(r2.plans, r1.plans);
  for (const p of r1.plans) {
    assert.ok(Array.isArray(p));
    const uids = p.map((e) => e[0]);
    assert.equal(new Set(uids).size, uids.length);
  }
  // mode a without "plans" is the v5r pick, which this port does not serve (same error as the Rust port)
  assert.throws(() => g.respond({ ...structuredClone(fx.request), mode: 'a' }), /v5r scorer/);
});

test('GenClient worker: request() matches respond(), queues sequentially, propagates errors, dispose rejects', { skip: !fs.existsSync(BUNDLE) ? `bundle not present: ${BUNDLE}` : false }, async () => {
  const fx = JSON.parse(fs.readFileSync(FIXTURE, 'utf8'));
  const g = loadGenRs(BUNDLE);
  const expected = g.respond(structuredClone(fx.request));
  const pick = (r) => ({ plan: r.plan, src: r.src, changed: r.changed, mode: r.mode, fallback: r.fallback, illegal: r.illegal, gain: r.gain, plans: r.plans });
  const client = createGenClient(BUNDLE);
  try {
    // two overlapping requests: handled sequentially by one worker, identical response semantics (ms is timing only)
    const [a, b] = await Promise.all([client.request(structuredClone(fx.request)), client.request(structuredClone(fx.request))]);
    assert.deepEqual(pick(a), pick(expected));
    assert.deepEqual(pick(b), pick(expected));
    assert.equal(typeof a.ms, 'number');
    // respond() throws on mode a without plans -> the promise rejects with that error, and the worker keeps serving
    await assert.rejects(client.request({ ...structuredClone(fx.request), mode: 'a' }), /v5r scorer/);
    const c = await client.request(structuredClone(fx.request));
    assert.deepEqual(pick(c), pick(expected));
  } finally { await client.dispose(); }
  await assert.rejects(client.request(structuredClone(fx.request)), /disposed/);
});

test('GenClient worker: a bad bundle and an in-flight dispose reject instead of hanging', async () => {
  const bad = new GenClient(path.join(REPO, 'test', 'fixtures', 'alphaark-genrs-request.json'));
  try {
    await assert.rejects(bad.request({ state: {} }), /not an export_gen_rs\.py bundle/);
  } finally { await bad.dispose(); }
  const fx = JSON.parse(fs.readFileSync(FIXTURE, 'utf8'));
  const inflight = new GenClient(BUNDLE);
  const p = inflight.request(structuredClone(fx.request));
  const disposed = inflight.dispose();
  await assert.rejects(p, /disposed/);
  await disposed;
});

test('GenRs built from bundle bytes (the browser Worker path, /alphaark/gen/genrs.js) answers exactly like the file loader', { skip: !fs.existsSync(BUNDLE) ? `bundle not present: ${BUNDLE}` : false }, () => {
  const fx = JSON.parse(fs.readFileSync(FIXTURE, 'utf8'));
  const fromFile = new GenRs(BUNDLE);
  const fromBytes = new GenRs(new Uint8Array(fs.readFileSync(BUNDLE)));
  // an ArrayBuffer slice with a non-zero byteOffset (what a Worker receives after a postMessage) reads the same header
  const padded = new Uint8Array(fs.readFileSync(BUNDLE).length + 7);
  padded.set(fs.readFileSync(BUNDLE), 7);
  const fromSliced = new GenRs(padded.subarray(7));
  const strip = (r) => { const { ms, ...rest } = r; return rest; };
  const a = strip(fromFile.respond(structuredClone(fx.request)));
  const b = strip(fromBytes.respond(structuredClone(fx.request)));
  const c = strip(fromSliced.respond(structuredClone(fx.request)));
  assert.deepEqual(b, a);
  assert.equal(b.plan.length, a.plan.length);
  assert.deepEqual(c, a);
});

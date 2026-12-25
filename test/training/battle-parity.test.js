import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  ALL_VERSIONS,
  BOUNDARIES,
  CORPUS_PRESETS,
  SCHEMA,
  SIM_CHECK_ENV_KEYS,
  SIM_CHECK_ENV_MODES,
  buildScenarioPlan,
  buildSimCheckEnv,
  countFields,
  diffFullState,
  formatBattleParityReport,
  parseBattleParityArgs,
  parseFullStateDump,
  parseSimCheckDetailLines,
  parseSimCheckOutput,
  resolveBattleArtifacts,
  resolveVersionId,
  resolveVersionSpec,
  runBattleParity,
  stageForScenario,
  summarizeSimCheckEnv,
  valuesEqual,
} from '../../training/parity/battle-parity.mjs';

test('parseBattleParityArgs parses defaults, multi-version and options', () => {
  const d = parseBattleParityArgs([]);
  assert.deepEqual(d.versions, ['act2autochess']);
  assert.equal(d.max, 2);
  assert.equal(d.seed, 20261224);
  assert.equal(d.envMode, 'both');
  assert.equal(d.keep, false);
  assert.equal(d.json, false);
  assert.equal(d.out, null);
  assert.equal(d.dryRun, false);

  const o = parseBattleParityArgs([
    '--version', 'act2autochess,act3autochess@V3_1_1', '--version', 'act3autochess@V3_1',
    '--max', '3', '--seed', '7', '--env-mode', 'eval', '--keep', '--json', '--out', 'report.json', '--dry-run',
    '--repo', 'r', '--engine', 'e', '--runs', 'x', '--data', 'd',
  ]);
  assert.deepEqual(o.versions, ['act2autochess', 'act3autochess@V3_1_1', 'act3autochess@V3_1']);
  assert.equal(o.max, 3);
  assert.equal(o.seed, 7);
  assert.equal(o.envMode, 'eval');
  assert.deepEqual(SIM_CHECK_ENV_MODES, ['both', 'plain', 'eval']);
  assert.equal(parseBattleParityArgs(['--env-mode', 'plain']).envMode, 'plain');
  assert.equal(parseBattleParityArgs(['--env-mode', 'both']).envMode, 'both');
  assert.throws(() => parseBattleParityArgs(['--env-mode', 'rust']), /--env-mode must be one of/);
  assert.throws(() => parseBattleParityArgs(['--env-mode']), /missing value/);
  assert.equal(o.keep, true);
  assert.equal(o.json, true);
  assert.equal(o.out, 'report.json');
  assert.equal(o.dryRun, true);
  assert.equal(o.repoRoot, 'r');
  assert.equal(o.engineDir, 'e');
  assert.equal(o.runsRoot, 'x');
  assert.equal(o.dataRoot, 'd');

  assert.equal(parseBattleParityArgs(['--help']).help, true);
  assert.equal(d.corpus, null);
  assert.throws(() => parseBattleParityArgs(['--max', '0']), /positive integer/);
  assert.throws(() => parseBattleParityArgs(['--max', 'x']), /positive integer/);
  assert.throws(() => parseBattleParityArgs(['--seed', '-1']), /non-negative integer/);
  assert.throws(() => parseBattleParityArgs(['--version']), /missing value/);
  assert.throws(() => parseBattleParityArgs(['--corpus', 'nope']), /unknown corpus/);
  assert.throws(() => parseBattleParityArgs(['--corpus', 'broad', '--corpus', 'default']), /more than once/);
  assert.throws(() => parseBattleParityArgs(['--bogus']), /unknown option/);
});

test('parseBattleParityArgs expands corpus presets and all-versions alias with explicit overrides', () => {
  assert.deepEqual(CORPUS_PRESETS.broad.versions, ALL_VERSIONS);
  assert.equal(CORPUS_PRESETS.broad.max, 3);
  const broad = parseBattleParityArgs(['--corpus', 'broad']);
  assert.equal(broad.corpus, 'broad');
  assert.deepEqual(broad.versions, ['act2autochess', 'act3autochess@V3_1', 'act3autochess@V3_1_1']);
  assert.equal(broad.max, 3);
  assert.equal(broad.seed, 20261224);

  const dflt = parseBattleParityArgs(['--corpus', 'default']);
  assert.equal(dflt.corpus, 'default');
  assert.deepEqual(dflt.versions, ['act2autochess']);
  assert.equal(dflt.max, 2);

  const all = parseBattleParityArgs(['--version', 'all,v3_1', '--max', '1', '--seed', '5']);
  assert.deepEqual(all.versions, ['act2autochess', 'act3autochess@V3_1', 'act3autochess@V3_1_1']);
  assert.equal(all.max, 1);
  assert.equal(all.seed, 5);

  const overridden = parseBattleParityArgs(['--corpus', 'broad', '--version', 'act2', '--max', '1']);
  assert.equal(overridden.corpus, 'broad');
  assert.deepEqual(overridden.versions, ['act2autochess']);
  assert.equal(overridden.max, 1);
});

test('stageForScenario rotates normal stages deterministically and wraps', () => {
  const stages = ['m02', 'm03', 'm04'];
  assert.deepEqual([0, 1, 2, 3, 4].map((i) => stageForScenario(stages, i)), ['m02', 'm03', 'm04', 'm02', 'm03']);
  assert.equal(stageForScenario(stages, -1), 'm04');
  assert.equal(stageForScenario(['only'], 7), 'only');
  assert.equal(stageForScenario([], 0), null);
  assert.equal(stageForScenario(null, 0), null);
});

test('version aliases resolve to canonical ids and templates', () => {
  assert.equal(resolveVersionId('act2'), 'act2autochess');
  assert.equal(resolveVersionId('covenant'), 'act2autochess');
  assert.equal(resolveVersionId('V3_1'), 'act3autochess@V3_1');
  assert.equal(resolveVersionId('v3_1_1'), 'act3autochess@V3_1_1');
  assert.equal(resolveVersionId('nope'), null);
  assert.equal(resolveVersionSpec('act2').short, 'act2');
  assert.equal(resolveVersionSpec('nope'), null);
});

test('buildScenarioPlan is deterministic and uses sorted staged loadout windows', () => {
  const loadout = {
    chess_b: { skill: 1, module: 'mod_b' },
    chess_a: { skill: 0, module: 'none' },
    chess_d: { skill: 2, module: 'mod_d' },
    chess_c: { skill: 1, module: 'mod_c' },
    chess_e: { skill: 0, module: 'mod_e' },
  };
  const p1 = buildScenarioPlan({ version: 'act2autochess', max: 3, seed: 100, loadout });
  const p2 = buildScenarioPlan({ version: 'act2autochess', max: 3, seed: 100, loadout });
  assert.equal(JSON.stringify(p1), JSON.stringify(p2));
  assert.deepEqual(p1.map((s) => s.id), ['bp-act2-0', 'bp-act2-1', 'bp-act2-2']);
  assert.deepEqual(p1.map((s) => s.seed), [100, 101, 102]);
  assert.deepEqual(p1[0].lineup.map((u) => u.chessId), ['chess_a', 'chess_b', 'chess_c', 'chess_d']);
  assert.equal(p1[0].lineup[0].moduleId, null);
  assert.deepEqual(p1[0].lineup.map((u) => u.skillIndex), [0, 1, 1, 2]);
  assert.deepEqual(p1[1].lineup.map((u) => u.chessId), ['chess_d', 'chess_e', 'chess_a', 'chess_b']);
  assert.equal(buildScenarioPlan({ version: 'act2autochess', max: 2, seed: 0, loadout }).map((s) => s.seed).join(','), '1,2');
  assert.deepEqual(buildScenarioPlan({ version: 'act2autochess', loadout: {} }), []);
  assert.throws(() => buildScenarioPlan({ version: 'unknown', loadout }), /unknown version/);
});

test('parseSimCheckDetailLines extracts unit fields and counts', () => {
  const d = parseSimCheckDetailLines('unit 3 hp: js 10 rust 9 | unit 3 buffs: js [["a",1,2]] rust [["a",1,1]] | unit count js 8 rust 7 | (no JS checkpoint at 5; next one at 30)');
  assert.equal(d.fields.length, 3);
  assert.deepEqual(d.fields[0], { unitId: 3, field: 'hp', js: 10, rust: 9 });
  assert.equal(d.fields[1].field, 'buffs');
  assert.deepEqual(d.fields[1].js, [['a', 1, 2]]);
  assert.deepEqual(d.fields[2], { unitId: null, field: 'unitCount', js: 8, rust: 7 });
  assert.deepEqual(d.fieldCounts, { buffs: 1, hp: 1, unitCount: 1 });
  assert.deepEqual(d.notes, ['(no JS checkpoint at 5; next one at 30)']);
  assert.deepEqual(parseSimCheckDetailLines(''), { fields: [], fieldCounts: {}, notes: [] });
  assert.deepEqual(countFields([{ field: 'b' }, { field: 'a' }, { field: 'b' }]), { a: 1, b: 2 });
});

test('parseSimCheckOutput parses identical, different, panic, skipped and summaries', () => {
  const out = [
    'ref-act2:0 r1: identical (965 ticks)',
    'ref-act2:1 r1: first difference at tick Some(901) (ticks js 965 rust 965) (no JS checkpoint at 901; next one at 930)',
    'ref-act2:2 r1: first difference at tick Some(12) (ticks js 20 rust 20) unit 3 hp: js 10 rust 9 | unit 3 buffs: js [["a",1,2]] rust [["a",1,1]]',
    'ref-act2:3 r1: panicked: simdata: no def for chess_x',
    'ref-act2:4 r1: JS battle has 2 handler errors — skipped',
    '1 identical, 4 different',
    '   1× simdata: no def for chess_x',
  ].join('\n');
  const p = parseSimCheckOutput(out);
  assert.equal(p.ok, 1);
  assert.equal(p.different, 4);
  assert.equal(p.lines.length, 5);
  assert.equal(p.lines[0].status, 'identical');
  assert.equal(p.lines[0].ticks, 965);
  assert.equal(p.lines[1].status, 'different');
  assert.equal(p.lines[1].firstDifferenceTick, 901);
  assert.equal(p.lines[1].jsTicks, 965);
  assert.equal(p.lines[1].rustTicks, 965);
  assert.deepEqual(p.lines[1].fields, []);
  assert.deepEqual(p.lines[1].notes, ['(no JS checkpoint at 901; next one at 930)']);
  assert.equal(p.lines[2].firstDifferenceTick, 12);
  assert.equal(p.lines[2].fields.length, 2);
  assert.deepEqual(p.lines[2].fieldCounts, { buffs: 1, hp: 1 });
  assert.equal(p.lines[3].status, 'panicked');
  assert.equal(p.lines[3].message, 'simdata: no def for chess_x');
  assert.equal(p.lines[4].status, 'skipped');
  assert.equal(p.lines[4].handlerErrors, 2);
  assert.deepEqual(p.panics, [{ count: 1, message: 'simdata: no def for chess_x' }]);
  assert.equal(parseSimCheckOutput('0 identical, 0 different').summary.different, 0);
});

test('parseFullStateDump and diffFullState compare units, fields and buffs', () => {
  const jsState = [
    [1, 'op', 'chess_a', 1, 1, 3, 9, 100, 0, [['a', 1, 2]]],
    [2, 'enemy', 'enemy_x', 1, 1, 5.5, 9, 50, null, []],
  ];
  const rustState = [
    [1, 'op', 'chess_a', 1, 1, 3, 9, 100, 0, [['a', 1, 2]]],
    [2, 'enemy', 'enemy_x', 1, 1, 5.5, 9, 49, null, []],
  ];
  const stdout = [
    'some log line',
    JSON.stringify(jsState),
    'line 0 r1: first difference ...',
    '0 identical, 1 different',
  ].join('\n');
  const parsed = parseFullStateDump(stdout);
  assert.equal(JSON.stringify(parsed), JSON.stringify(jsState));
  assert.equal(parseFullStateDump('no json here'), null);
  assert.deepEqual(parseFullStateDump('[]'), []);

  const same = diffFullState(jsState, JSON.parse(JSON.stringify(jsState).replace('100', '100.0')));
  assert.equal(same.equal, true);
  assert.deepEqual(same.details, []);
  assert.deepEqual(same.fieldCounts, {});

  const d = diffFullState(jsState, rustState);
  assert.equal(d.equal, false);
  assert.equal(d.detailCount, 1);
  assert.deepEqual(d.fieldCounts, { hp: 1 });
  assert.deepEqual(d.details[0], { unitId: 2, field: 'hp', js: 50, rust: 49 });

  const buffDiff = diffFullState(
    [[1, 'op', 'x', 1, 1, 3, 9, 100, 0, [['a', 1, 2], ['b', 1, 1]]]],
    [[1, 'op', 'x', 1, 1, 3, 9, 100, 0, [['a', 1, 2]]]],
  );
  assert.equal(buffDiff.equal, false);
  assert.deepEqual(buffDiff.fieldCounts, { buffs: 1 });

  const countDiff = diffFullState(jsState, rustState.slice(0, 1));
  assert.equal(countDiff.fieldCounts.unitCount, 1);
  assert.equal(countDiff.detailCount, 1);

  assert.equal(valuesEqual(1, 1.0), true);
  assert.equal(valuesEqual(NaN, NaN), true);
  assert.equal(valuesEqual([1, { a: 2 }], [1, { a: 2 }]), true);
  assert.equal(valuesEqual([1], [1, 2]), false);
});

test('formatBattleParityReport separates mismatches from capability gaps and boundaries', () => {
  const report = {
    schema: SCHEMA,
    dryRun: false,
    seedBase: 7,
    maxPerVersion: 1,
    summary: { versions: 1, planned: 1, executed: 1, identical: 0, mismatched: 1, panicked: 0, skipped: 0, jsErrors: 0, blockers: 0, capabilityGaps: 1, ok: false, dryRun: false },
    versions: [{
      version: 'act2autochess',
      status: 'mismatch',
      counts: { planned: 1, executed: 1, identical: 0, mismatched: 1, panicked: 0, skipped: 0, jsErrors: 0 },
      artifacts: { stagingDir: 'training/.runs/fork-act2', simdata: 'training/.runs/fork-act2/generated/simdata.json', simdataSha256: 'abcdef0123456789', tables: 'training/.runs/fork-act2/generated/tables.json', loadoutSha: '1234567890abcdef', loadoutEntries: 3, jsRepo: 'training/.runs/fork-act2/repo', jsRepoKind: 'staging', simCheck: 'training/engine/target/release/sim_check.exe', simCheckPresent: true },
      plan: [],
      scenarios: [{
        id: 'bp-act2-0', seed: 7, stageId: 'act1autochess_m02', waveId: 'act1autochess_01', ticks: 10, rustTicks: 10,
        status: 'mismatch', firstDifferenceTick: 5, fields: [{ unitId: 2, field: 'hp', js: 50, rust: 49 }], note: 'detail', jsErrors: 0,
      }],
      mismatches: [{ id: 'bp-act2-0', firstDifferenceTick: 5, jsTicks: 10, rustTicks: 10, note: 'detail' }],
      fieldCounts: { hp: 1 },
      capabilityGaps: [{ kind: 'todo', id: 'staging-repo-fallback', version: 'act2autochess', message: 'fallback note' }],
    }],
    boundaries: BOUNDARIES,
  };
  const text = formatBattleParityReport(report);
  assert.match(text, /Battle parity \(training-battle-parity\/1\)/);
  assert.match(text, /Summary: versions=1 planned=1 executed=1 identical=0 mismatched=1/);
  assert.match(text, /\[mismatch\] bp-act2-0/);
  assert.match(text, /field unit 2 hp: js=50 rust=49/);
  assert.match(text, /Mismatches \(1\):/);
  assert.match(text, /Capability gaps \(unsupported\/todo\/missing, not field mismatches\):/);
  assert.match(text, /\[todo\] staging-repo-fallback: fallback note/);
  assert.match(text, /Boundaries \(todo\/unsupported, tracked separately from mismatches\):/);
});

test('runBattleParity dry-run reports a plan and missing prerequisites as separate gaps', (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-bp-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const tablesFile = path.join(tmp, 'training/.runs/fork-act2/generated/tables_v3_1_1.json');
  fs.mkdirSync(path.dirname(tablesFile), { recursive: true });
  fs.writeFileSync(tablesFile, JSON.stringify({ loadoutSha: 'sha1', loadout: { chess_b: { skill: 1, module: 'm' }, chess_a: { skill: 0, module: null } } }));
  const r1 = runBattleParity({ repoRoot: tmp, versions: ['act2autochess'], max: 1, seed: 9, dryRun: true });
  const r2 = runBattleParity({ repoRoot: tmp, versions: ['act2'], max: 1, seed: 9, dryRun: true });
  assert.equal(JSON.stringify(r1), JSON.stringify(r2));
  assert.equal(r1.schema, SCHEMA);
  assert.equal(r1.dryRun, true);
  assert.equal(r1.envMode, 'both');
  assert.equal(r1.summary.envMode, 'both');
  assert.equal(r1.summary.planned, 1);
  assert.equal(r1.summary.executed, 0);
  assert.equal(r1.summary.blockers > 0, true);
  assert.equal(r1.summary.ok, true);
  const v = r1.versions[0];
  assert.equal(v.version, 'act2autochess');
  assert.equal(v.status, 'blocked');
  assert.equal(v.plan.length, 1);
  assert.deepEqual(v.plan[0].lineup.map((u) => u.chessId), ['chess_a', 'chess_b']);
  assert.equal(v.capabilityGaps.some((g) => g.kind === 'missing-prerequisite'), true);
  assert.equal(v.mismatches.length, 0);
  assert.equal(v.capabilityGaps.some((g) => g.kind === 'missing-prerequisite' && g.id === 'simCheck'), true);
  assert.equal(JSON.stringify(r1).includes('sp-battle-parity-'), false);
});

test('runBattleParity broad corpus dry-run plans all three versions deterministically', (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-bp-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const tables = {
    loadoutSha: 'sha1',
    loadout: { chess_c: { skill: 2 }, chess_a: { skill: 0 }, chess_b: { skill: 1 }, chess_d: { skill: 0 } },
  };
  for (const rel of [
    'training/.runs/fork-act2/generated/tables_v3_1_1.json',
    'training/.runs/fork-v3_1/generated/tables_v3_1.json',
    'training/.runs/fork-v3_1_1/generated/tables_v3_1_1.json',
  ]) {
    const file = path.join(tmp, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(tables));
  }
  const r1 = runBattleParity({ repoRoot: tmp, corpus: 'broad', seed: 9, dryRun: true });
  const r2 = runBattleParity({ repoRoot: tmp, corpus: 'broad', seed: 9, dryRun: true });
  assert.equal(JSON.stringify(r1), JSON.stringify(r2));
  assert.equal(r1.corpus, 'broad');
  assert.equal(r1.maxPerVersion, 3);
  assert.deepEqual(r1.versions.map((v) => v.version), ['act2autochess', 'act3autochess@V3_1', 'act3autochess@V3_1_1']);
  assert.deepEqual(r1.versions.map((v) => v.plan.length), [3, 3, 3]);
  assert.deepEqual(r1.versions[0].plan.map((p) => p.id), ['bp-act2-0', 'bp-act2-1', 'bp-act2-2']);
  assert.deepEqual(r1.versions[1].plan.map((p) => p.id), ['bp-v3_1-0', 'bp-v3_1-1', 'bp-v3_1-2']);
  assert.deepEqual(r1.versions[2].plan.map((p) => p.id), ['bp-v3_1_1-0', 'bp-v3_1_1-1', 'bp-v3_1_1-2']);
  assert.deepEqual(r1.versions[0].plan[0].lineup.map((u) => u.chessId), ['chess_a', 'chess_b', 'chess_c', 'chess_d']);
  assert.equal(r1.summary.planned, 9);
  assert.equal(r1.summary.executed, 0);
  assert.equal(r1.summary.ok, true);
  assert.equal(r1.summary.blockers > 0, true);
  assert.equal(formatBattleParityReport(r1).includes('corpus=broad'), true);

  const narrowed = runBattleParity({ repoRoot: tmp, corpus: 'broad', versions: ['act2autochess'], max: 1, seed: 9, dryRun: true });
  assert.equal(narrowed.maxPerVersion, 1);
  assert.deepEqual(narrowed.versions.map((v) => v.version), ['act2autochess']);
  assert.equal(narrowed.summary.planned, 1);
});

test('sim_check env uses the fork eval env (evalMode: true) and disables Rust-only real fixes', () => {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
  for (const version of ALL_VERSIONS) {
    const artifacts = resolveBattleArtifacts({ repoRoot: root, version });
    const env = buildSimCheckEnv(artifacts, 'eval');
    assert.equal(env.SH_REAL_FIXES, '', `${version}: Rust-only real fixes are off`);
    assert.equal(env.SH_ENEMY_BUFFS, '', `${version}: fork enemyScale table instead of recorded buffs`);
    assert.equal(env.ECON_MODE, 'mode_single_20');
    assert.equal(env.SH_LITE, '1');
    assert.equal(env.SH_CORE_CHOICE, 'model');
    assert.equal(env.ECON_VERSION, artifacts.spec.econVersion);
    assert.equal(env.SH_ITEM_ROW, version === 'act2autochess' ? '0' : '1');
    const summary = summarizeSimCheckEnv(env);
    assert.deepEqual(Object.keys(summary), [...SIM_CHECK_ENV_KEYS]);
    assert.equal(summary.SH_REAL_FIXES, '');
  }
  const artifacts = resolveBattleArtifacts({ repoRoot: root, version: 'act3autochess@V3_1_1' });
  const plain = buildSimCheckEnv(artifacts, 'plain');
  assert.deepEqual(plain, { ...process.env });
  assert.throws(() => buildSimCheckEnv(artifacts, 'bogus'), /unknown sim_check env mode/);
  const src = fs.readFileSync(path.join(root, 'training', 'parity', 'battle-parity.mjs'), 'utf8');
  assert.match(src, /alphaarkForkEnv\(P, \{ evalMode: true \}\)/);
  assert.match(src, /buildSimCheckEnv\(artifacts, mode\)/);
  assert.match(src, /'--env-mode'/);
});

test('Rust rule sources mirror the diagnosed fork JS semantics', () => {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
  const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
  const k4 = read('training/engine/src/sim/content/kits/batch_c/k4.rs');
  assert.match(k4, /BuffSpec::new\(&format!\("cetsyr:tie:\{\}", b2\.units\[unit\]\.id\)\)/);
  assert.match(k4, /bs\.duration = Some\(unmov\); bs\.refresh = Some\(Refresh::Replace\); bs\.source = Some\(unit\);/);
  const t6 = read('training/engine/src/sim/content/kits/batch_d/t6.rs');
  assert.doesNotMatch(t6, /qiubai_(?:talent_1|e_002_t)\[damage\]/);
  assert.doesNotMatch(t6, /install_lord_arts_addition\(bt, unit, mod_arts\)/);
  assert.match(t6, /let trait_ = Some\(ProfileOv \{\s*after_hit: Some\(Rc::new\(move \|bt: &mut Battle, unit: UId, target: Option<UId>/);
  assert.match(t6, /tags: vec!\["module"\.into\(\)\]/);
  assert.match(t6, /tags: vec!\["talent"\.into\(\)\]/);
  const prof = read('training/engine/src/sim/professions.rs');
  assert.match(prof, /if p\.sub\.as_deref\(\) == Some\("funnel"\) && p\.attack == "ranged" \{ p\.projectile = "drone"\.into\(\); \}/);
});

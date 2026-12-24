import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  buildManifest,
  countPrefixes,
  coverage,
  formatSummary,
  parseArgs,
  parseEnemyKitArms,
  parseKitDispatchArms,
  parseSubProfileArms,
  parseTodoComments,
  parseTodoMarkers,
  parseTokenKitArms,
  stagePrefixOf,
} from '../../training/parity/capability-manifest.mjs';
import { formatParityReport, parityCheck, parseParityArgs } from '../../training/parity/parity-check.mjs';

function write(root, rel, content) {
  const file = path.join(root, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, typeof content === 'string' ? content : JSON.stringify(content, null, 2));
}

test('parseKitDispatchArms reads match key arms and ignores fallbacks', () => {
  const src = [
    'pub fn kit_for(b: &mut Battle, u: UId, key: &str) -> Kit {',
    '    match key {',
    '        "char_b" => b_kit(b, u),',
    '        "char_a" => a_kit(b, u),',
    '        "char_c" => c_kit(b, u),',
    '        k => fallback(b, u, k),',
    '    }',
    '}',
    'fn other() {',
    '    match key { "not_an_arm" => 1, _ => 0 }',
    '}',
  ].join('\n');
  assert.deepEqual(parseKitDispatchArms(src), ['char_a', 'char_b', 'char_c']);
  assert.deepEqual(parseKitDispatchArms('pub fn nope() {}'), []);
});

test('parseEnemyKitArms ignores nested matches inside an arm body', () => {
  const src = [
    'pub fn kit_for(_b: &mut Battle, _e: UId, key: &str, ab: &Rc<RefCell<EnemyAb>>) -> Vec<Ability> {',
    '    let ts = |k: &str| ab.borrow().t_s.get(k).cloned();',
    '    match key {',
    '        "enemy_b" | "enemy_a" => vec![ability(|form| {',
    '            let mods = match form { "fuchou" => 1, "shushi" => 2, _ => 3 };',
    '            mods',
    '        })],',
    '        "enemy_c" => {',
    '            match x { "inside" => 1, _ => 0 };',
    '            vec![]',
    '        }',
    '        _ => todo!("enemy kit {}", key),',
    '    }',
    '}',
  ].join('\n');
  assert.deepEqual(parseEnemyKitArms(src), ['enemy_a', 'enemy_b', 'enemy_c']);
});

test('parseTokenKitArms separates names and literal token-id guards', () => {
  const src = [
    'pub fn token_kit(b: &mut Battle, u: UId) -> Kit {',
    '    match name.as_str() {',
    '        "healDrone" => heal_drone(b, u),',
    '        "reserveMedic" | "touch" => misc(b, u),',
    '        _ if id == "token_10000_silent_healrb" => heal_drone(b, u),',
    '        "otherName" => {',
    '            let local = match kind { "nested" => 1, _ => 0 };',
    '            local',
    '        }',
    '        o => todo!("token kit {}", o),',
    '    }',
    '}',
    'fn heal_drone() {}',
  ].join('\n');
  const out = parseTokenKitArms(src);
  assert.deepEqual(out.names, ['healDrone', 'otherName', 'reserveMedic', 'touch']);
  assert.deepEqual(out.ids, ['token_10000_silent_healrb']);
});

test('parseSubProfileArms handles multiline OR arms and empty catchalls', () => {
  const src = [
    'pub fn resolve_profile() {',
    '    match def.sub_prof.as_deref().unwrap_or("") {',
    '        "centurion" | "crusher" => p.hit_all = true,',
    '        "closerange" | "corecaster"',
    '            | "guardian" | "" => {}',
    '        "watchman" => p.heal = true,',
    '        s if !ok(s) => {}',
    '        s => todo!("SUB profile {}", s),',
    '    }',
    '}',
  ].join('\n');
  assert.deepEqual(parseSubProfileArms(src), ['centurion', 'closerange', 'corecaster', 'crusher', 'guardian', 'watchman']);
});

test('todo parsers report line numbers, messages and comment notes', () => {
  const src = [
    '//! module note. Todo: unimplemented reader',
    'fn a() { todo!("reader {}", k); }',
    'fn b() { unimplemented!(); }',
    '// todo: later',
  ].join('\n');
  assert.deepEqual(parseTodoMarkers(src, 'x.rs'), [
    { file: 'x.rs', line: 2, kind: 'todo!', message: 'reader {}' },
    { file: 'x.rs', line: 3, kind: 'unimplemented!', message: '' },
  ]);
  assert.deepEqual(parseTodoComments(src), [
    { line: 1, text: 'module note. Todo: unimplemented reader' },
    { line: 4, text: 'todo: later' },
  ]);
});

test('prefix counting and coverage comparison are deterministic', () => {
  assert.deepEqual(countPrefixes(['act2autochess_m01', 'act1autochess_m01', 'act3autochess_m01', 'x']), { act1: 1, act2: 1, act3: 1, other: 1 });
  assert.equal(stagePrefixOf('act3autochess_escaped_single'), 'act3');
  assert.equal(stagePrefixOf('misc'), 'other');
  assert.deepEqual(coverage(['b', 'a', 'a', 'missing'], ['a', 'b', 'unused', 'unused']), {
    total: 3,
    covered: 2,
    missing: ['missing'],
    unused: ['unused'],
  });
});

test('manifest and parity-check work on a tiny fixture tree', (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-parity-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

  write(tmp, 'training/engine/src/version.rs', 'pub const BASE_VERSION: &str = "act3autochess@V3_1";\n');
  write(tmp, 'training/engine/src/sim/professions.rs', [
    'pub fn resolve_profile() {',
    '    match def.sub_prof.as_deref().unwrap_or("") {',
    '        "foo" => {}',
    '        s => todo!("SUB profile {}", s),',
    '    }',
    '}',
  ].join('\n'));
  write(tmp, 'training/engine/src/sim/content/tokens.rs', [
    'pub fn token_kit() {',
    '    match name.as_str() {',
    '        "tok" => kit(),',
    '        _ if id == "token_ghost" => kit(),',
    '        o => todo!("token kit {}", o),',
    '    }',
    '}',
  ].join('\n'));
  write(tmp, 'training/engine/src/sim/content/ekits.rs', [
    'pub fn kit_for(_b: &mut Battle, _e: UId, key: &str) -> Vec<Ability> {',
    '    match key {',
    '        "enemy_ok" => vec![],',
    '        _ => todo!("enemy kit {}", key),',
    '    }',
    '}',
  ].join('\n'));
  write(tmp, 'training/engine/src/sim/content/kits/mod.rs', [
    'pub fn kit_for(b: &mut Battle, u: UId, key: &str) -> Kit {',
    '    match key {',
    '        "char_a" => a(b, u),',
    '        k => fallback(k),',
    '    }',
    '}',
  ].join('\n'));
  write(tmp, 'training/engine/src/sim/content/kits/batch_a.rs', [
    'pub fn kit_for(b: &mut Battle, u: UId, key: &str) -> Option<Kit> {',
    '    Some(match key {',
    '        "char_b" => Some(b_kit(b, u)),',
    '        _ => return None,',
    '    })',
    '}',
  ].join('\n'));
  for (const name of ['batch_b', 'batch_c', 'batch_d', 'batch_e', 'batch_f', 'batch_g', 'fork_custom', 'wisdel']) {
    write(tmp, `training/engine/src/sim/content/kits/${name}.rs`, '// empty fixture\n');
  }
  write(tmp, 'training/engine/src/sim/content/items.rs', '//! Todo: one item behaviour is not ported\n');
  write(tmp, 'training/engine/src/sim/content/bonds.rs', '// all bonds ported\n');
  write(tmp, 'training/engine/src/sim/content/garrisons.rs', 'fn a() { todo!("garrison reader {}", k); }\n// no-op keys; every other installer is a todo.\n');

  write(tmp, 'data/config.json', { season: 'act2autochess', modes: { m1: {}, m2: {} } });
  write(tmp, 'data/stages.json', { act1autochess_m01: {}, act2autochess_m01: {} });
  write(tmp, 'data/waves.json', { act1autochess_01: {}, act2autochess_01: {} });
  write(tmp, 'data/items.json', { i1: {}, i2: {} });
  write(tmp, 'data/bonds.json', { b1: {} });
  write(tmp, 'data/garrisons.json', { g1: {}, g2: {}, g3: {} });
  write(tmp, 'data/bands.json', {});
  write(tmp, 'data/effects.json', { e1: {} });
  write(tmp, 'data/versions/act3autochess-v3_1/config.json', { season: 'act3autochess', version: { id: 'act3autochess@V3_1', family: 'regulation' }, modes: { m1: {} } });
  write(tmp, 'data/versions/act3autochess-v3_1/stages.json', { act3autochess_m01: {} });
  write(tmp, 'data/versions/act3autochess-v3_1/waves.json', { act3autochess_01: {}, act1autochess_tr01: {} });
  write(tmp, 'data/versions/act3autochess-v3_1_1/config.json', { season: 'act3autochess', version: { id: 'act3autochess@V3_1_1', family: 'regulation' }, modes: { m1: {}, m2: {}, m3: {} } });
  write(tmp, 'data/versions/act3autochess-v3_1_1/stages.json', { act3autochess_m01: {} });
  write(tmp, 'data/versions/act3autochess-v3_1_1/waves.json', { act3autochess_01: {} });

  write(tmp, 'training/profiles/act3autochess-v3_1_1.json', { schema: 1, trainingProfile: 'vanilla:act3autochess@V3_1_1', diy: true, tablesTag: 'v3_1_1', tablesDir: 'tables/versions/v3_1_1', aliases: ['V3_1_1'] });
  write(tmp, 'training/tables/versions/v3_1_1/loadout.json', {});

  const sim = (kitKeys, opts) => ({
    loadoutSha: 'abc123',
    potential: 1,
    chess: {
      'chess_a|default': { id: 'chess_a', kitKey: kitKeys[0] },
      'chess_a|1|': { id: 'chess_a', kitKey: kitKeys[0] },
      'chess_b|default': { id: 'chess_b', kitKey: kitKeys[1] },
    },
    tokens: { token_x: { id: 'token_x' } },
    enemies: { enemy_ok: { hasKit: true }, enemy_missing: { hasKit: true }, enemy_plain: { hasKit: false } },
    stages: { stage: {} },
    game: {
      tokenKitIds: ['token_x', 'token_missing', 'token_ghost'],
      jsTables: { subProfessions: ['foo', 'bar_missing'], tokenIds: { tok: 'token_x' } },
      waves: {},
    },
    diy: opts.diy ? { d: {} } : {},
    diyTokens: {},
    standIns: {},
  });
  write(tmp, 'training/.runs/fork-act2/generated/simdata_v3_1_1_diy_p1.json', sim(['char_a', 'char_missing'], { diy: false }));
  write(tmp, 'training/.runs/fork-v3_1/generated/simdata_v3_1_diy_p1.json', sim(['char_a', 'char_b'], { diy: true }));
  // V3_1_1 staging intentionally absent: exercises the raw-data fallback path.
  write(tmp, 'training/.runs/fork-v3_1_1/generated/diy_pool.json', {});

  const opts = { repoRoot: tmp };
  const m1 = buildManifest(opts);
  const m2 = buildManifest(opts);
  assert.equal(JSON.stringify(m1), JSON.stringify(m2));
  assert.equal(m1.schema, 'training-parity-capability/1');
  assert.deepEqual(m1.summary.versionKeys, ['act2autochess', 'act3autochess@V3_1', 'act3autochess@V3_1_1']);
  assert.equal(m1.rust.dispatch.kitKeyCount, 2);
  assert.equal(m1.rust.dispatch.perFileCounts.mod, 1);
  assert.equal(m1.rust.dispatch.perFileCounts.batch_a, 1);
  assert.deepEqual(m1.rust.tokenKits.names, ['tok']);
  assert.deepEqual(m1.rust.tokenKits.ids, ['token_ghost']);
  assert.deepEqual(m1.rust.subProfessions.explicit, ['foo']);
  assert.deepEqual(m1.rust.markers.counts, { kits: 0, professions: 1, tokens: 1, ekits: 1, items: 0, bonds: 0, garrisons: 1, other: 0 });
  assert.equal(m1.rust.markers.commentNoteCounts.items, 1);
  assert.equal(m1.rust.markers.commentNoteCounts.garrisons, 1);

  const act2 = m1.versions.act2autochess;
  assert.equal(act2.simdata.available, true);
  assert.equal(act2.simdata.source, 'staging');
  assert.deepEqual(act2.capabilities.chessKitKeys.missing, ['char_missing']);
  assert.deepEqual(act2.capabilities.chessKitKeys.unused, ['char_b']);
  assert.deepEqual(act2.capabilities.subProfessions.missing, ['bar_missing']);
  assert.deepEqual(act2.capabilities.tokenKitIds.missing, ['token_missing']);
  assert.deepEqual(act2.capabilities.enemyKits.missing, ['enemy_missing']);
  assert.deepEqual(act2.content, { items: 2, bonds: 1, garrisons: 3, bands: 0, effects: 1 });
  assert.deepEqual(act2.stages.byPrefix, { act1: 1, act2: 1, act3: 0, other: 0 });
  assert.deepEqual(act2.waves.byPrefix, { act1: 1, act2: 1, act3: 0, other: 0 });
  assert.equal(act2.profile.family, 'covenant');
  assert.equal(act2.profile.diy, false);

  const v311 = m1.versions['act3autochess@V3_1_1'];
  assert.equal(v311.simdata.available, false);
  assert.equal(v311.simdata.source, 'raw-data-fallback');
  assert.equal(v311.profile.econTablesPresent, true);
  assert.equal(v311.profile.econTablesPath, 'training/tables/versions/v3_1_1');
  assert.equal(v311.profile.trainingProfile, 'vanilla:act3autochess@V3_1_1');
  assert.deepEqual(v311.profile.aliases, ['V3_1_1']);
  assert.equal(v311.capabilities.enemyKits.available, false);
  assert.deepEqual(v311.capabilities.enemyKits.missing, []);
  assert.deepEqual(v311.stages.byPrefix, { act1: 0, act2: 0, act3: 1, other: 0 });
  assert.deepEqual(m1.summary.missing.chessKitKeys.act2autochess, ['char_missing']);
  assert.deepEqual(m1.summary.missing.tokenKitIds['act3autochess@V3_1'], ['token_missing']);

  const summary = formatSummary(m1);
  assert.match(summary, /Training parity capability manifest/);
  assert.match(summary, /act3autochess@V3_1_1/);

  const report = parityCheck({ repoRoot: tmp, version: 'act2autochess', manifest: m1 });
  assert.equal(report.schema, 'training-parity-check/1');
  assert.equal(report.dryRun, true);
  assert.equal(report.readyForRealParity, false);
  assert.equal(report.stagingReady, false);
  assert.ok(report.staticGapCount > 0);
  assert.equal(report.parity.tokenKitIds.missing.length, 1);
  assert.ok(report.needed.some((line) => line.includes('token_missing')));
  assert.ok(report.needed.some((line) => line.includes('bar_missing')));
  assert.match(formatParityReport(report), /Capability gaps:/);

  assert.equal(parseArgs(['--json', 'out.json', '--no-summary']).json, 'out.json');
  assert.equal(parseArgs(['--json', 'out.json']).summary, true);
  assert.throws(() => parseArgs(['--bogus']), /unknown option/);
  assert.equal(parseParityArgs(['--version', 'v3_1', '--json']).version, 'v3_1');
  assert.equal(parseParityArgs(['--strict']).strict, true);
});

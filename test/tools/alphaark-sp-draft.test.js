// act2 SP draft (mode_single_20): choices schedule alias + JS/Rust draft parity.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DATA } from '../match/harness.js';
import { GameData } from '../../server/match/gamedata.js';
import { generateDraft } from '../../server/match/choices.js';
import { createRng } from '../../server/sim/rng.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

function mode20Data({ aliasSchedule }) {
  const config = structuredClone(DATA.config);
  config.modes.mode_single_20 = { ...structuredClone(config.modes.mode_single_abyss), modeId: 'mode_single_20' };
  const choices = structuredClone(DATA.choices);
  if (aliasSchedule) choices.schedule.mode_single_20 = structuredClone(choices.schedule.mode_single_abyss);
  return { ...DATA, config, choices };
}

test('mode_single_20 SP drafts follow the mode_single_abyss schedule (rounds 3/9/11) with or without the choices alias', () => {
  assert.ok(DATA.choices.schedule.mode_single_abyss, 'act2 data carries mode_single_abyss schedule');
  assert.ok(DATA.choices.schedule.mode_single_abyss.rounds['3'] && DATA.choices.schedule.mode_single_abyss.rounds['9'] && DATA.choices.schedule.mode_single_abyss.rounds['11']);
  const gdAbyss = new GameData(DATA, 'mode_single_abyss');
  const gdAliased = new GameData(mode20Data({ aliasSchedule: true }), 'mode_single_20');
  const gdFallback = new GameData(mode20Data({ aliasSchedule: false }), 'mode_single_20');
  const opts = { stageId: 'act2autochess_m01', bondAvailable: () => true, itemAvailable: () => true };
  for (const round of [3, 9, 11]) {
    for (let seed = 1; seed <= 12; seed++) {
      const expected = generateDraft(gdAbyss, createRng(seed), round, opts);
      assert.ok(expected && expected.cards.length > 0, `r${round} draft`);
      assert.deepEqual(generateDraft(gdAliased, createRng(seed), round, opts), expected, `aliased schedule r${round} seed ${seed}`);
      assert.deepEqual(generateDraft(gdFallback, createRng(seed), round, opts), expected, `fallback schedule r${round} seed ${seed}`);
    }
  }
  // R3/R9 are bounty drafts (not the generic supply fallback)
  assert.equal(generateDraft(gdAliased, createRng(1), 3, opts).family, 'bounty');
  assert.equal(generateDraft(gdAliased, createRng(1), 9, opts).family, 'bounty');
});

test('Rust choices::generate_draft mirrors the mode_single_20 -> mode_single_abyss schedule fallback', () => {
  const rs = fs.readFileSync(path.join(ROOT, 'training', 'engine', 'src', 'choices.rs'), 'utf8');
  const at = rs.indexOf('pub fn generate_draft');
  assert.ok(at > 0);
  const block = rs.slice(at, at + 900);
  assert.match(block, /d\.mode_id\s*==\s*"mode_single_20"/, 'Rust aliases mode_single_20');
  assert.match(block, /"mode_single_abyss"/, 'Rust falls back to the act2 mode_single_abyss schedule');
  const js = fs.readFileSync(path.join(ROOT, 'server', 'match', 'choices.js'), 'utf8');
  assert.match(js, /gd\.modeId === 'mode_single_20'[\s\S]{0,120}schedule\.mode_single_abyss/, 'JS scheduleFor has the same fallback');
});

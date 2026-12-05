// test/ui/audio-version.test.js — a version's own BGM (VERSION_BGM): 规程's official season theme, the round's
// battle track (V3_1 and V3_1_1 name different banks), the per-boss 最终攻势 / 隐秘核心 tracks, and the default
// 盟约 keys staying untouched. Every referenced recording is a committed file under public/assets/audio/bgm.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { bgmKeyFor, combatTrackFor, hubLobbyKey, resolveBgm, VERSION_BGM } from '../../public/js/audio.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const V31 = 'act3autochess@V3_1';
const V311 = 'act3autochess@V3_1_1';
const loop = (stem) => `/assets/audio/bgm/${stem}_loop.mp3`;
const intro = (stem) => `/assets/audio/bgm/${stem}_intro.mp3`;
const track = (stem, withIntro = false) => (withIntro ? { intro: intro(stem), loop: loop(stem) } : { intro: null, loop: loop(stem) });
const resolve = (key) => resolveBgm(null, key);

test('规程 phases use the version’s own tracks; 盟约 keeps the default keys', () => {
  for (const [version, combat] of [[V31, ['m_bat2_act16main', 'm_bat_chernobog']], [V311, ['m_bat_sandbox_2_boss', 'm_bat_act28side']]]) {
    const pub = (phase, extra = {}) => ({ phase, version, ...extra });
    for (const phase of ['INFO_CHECK', 'BAND_DRAFT', 'CUSTOM_CHECK', 'BATTLE_CHECK', 'RESULT', 'PREP']) {
      assert.equal(bgmKeyFor('game', pub(phase)), `ver:${version}:theme`, `${version} ${phase}`);
      assert.equal(resolve(`ver:${version}:theme`).loop, loop('m_sys_act3autochess'));
    }
    assert.equal(bgmKeyFor('game', pub('COMBAT', { round: 7 }), combatTrackFor(7)), `ver:${version}:combat:1`);
    assert.equal(resolve(`ver:${version}:combat:1`).loop, loop(combat[1]));
    assert.equal(bgmKeyFor('game', pub('COMBAT', { round: 8 }), combatTrackFor(8)), `ver:${version}:combat:0`);
    assert.equal(resolve(`ver:${version}:combat:0`).loop, loop(combat[0]));
    assert.equal(bgmKeyFor('game', pub('UNITE')), `ver:${version}:unite`);
  }
  // V3_1_1's 作战 / 联防 banks are the local client's 2026 update, not V3_1's
  assert.equal(resolve(`ver:${V311}:combat:1`).loop, loop('m_bat_act28side'));
  assert.equal(resolve(`ver:${V311}:unite`).loop, loop('m_bat_act12side_01'));
  // the default 盟约 data keeps its own keys
  assert.equal(bgmKeyFor('game', { phase: 'PREP' }), 'prep');
  assert.equal(bgmKeyFor('game', { phase: 'COMBAT' }, 1), 'combat:1');
  assert.equal(bgmKeyFor('game', { phase: 'FINAL_ASSAULT', bossId: 'boss_1' }), 'boss:boss_1');
});

test('规程 boss tracks follow the official per-level bgm (V3_1) / the season’s two boss themes (V3_1_1)', () => {
  const boss = (version, id) => resolve(bgmKeyFor('game', { phase: 'FINAL_ASSAULT', version, bossId: id }));
  const hidden = (version, id) => resolve(bgmKeyFor('game', { phase: 'HIDDEN_CORE', version, hiddenBossId: id }));
  assert.deepEqual(boss(V31, 'boss_1'), track('m_bat_ancestor'));
  assert.deepEqual(boss(V31, 'boss_4'), track('m_bat_abyssalhunters', true));
  assert.deepEqual(boss(V31, 'boss_6'), track('m_bat_vtlionk', true));
  assert.deepEqual(boss(V31, 'boss_7'), track('m_bat_rouge3boss1', true));
  assert.deepEqual(boss(V31, 'boss_11'), track('m_boss1_act3autochess'));
  assert.deepEqual(hidden(V31, 'boss_8'), track('m_bat_prtsstage1', true));
  assert.deepEqual(hidden(V31, 'boss_14'), track('m_boss2_act3autochess'));
  for (const id of ['boss_1', 'boss_4', 'boss_11', 'boss_17']) assert.deepEqual(boss(V311, id), track('m_boss1_act3autochess'));
  for (const id of ['boss_8', 'boss_14', 'boss_16']) assert.deepEqual(hidden(V311, id), track('m_boss2_act3autochess'));
});

test('the Hub, title and room keys use the version’s theme; the player’s own pick still wins in the Hub', () => {
  assert.equal(hubLobbyKey('', V31), `ver:${V31}:theme`);
  assert.equal(hubLobbyKey('', V311), `ver:${V311}:theme`);
  assert.equal(hubLobbyKey('music_bg_default', V311), 'lobby:music_bg_default');
  assert.equal(hubLobbyKey('', null), 'lobby');
  assert.equal(bgmKeyFor('title', null, null, V311), `ver:${V311}:theme`);
  assert.equal(bgmKeyFor('room', null, null, V31), `ver:${V31}:theme`);
  assert.equal(bgmKeyFor('title', null), 'lobby', 'no version keeps the default');
});

test('every track VERSION_BGM names is a committed recording', () => {
  const seen = new Set();
  const add = (t) => { if (t) { seen.add(t.loop); if (t.intro) seen.add(t.intro); } };
  for (const pack of Object.values(VERSION_BGM)) {
    add(pack.theme);
    add(pack.unite);
    for (const t of pack.combat || []) add(t);
    for (const map of [pack.boss, pack.hidden]) for (const t of Object.values(map || {})) add(t);
  }
  for (const url of seen) {
    assert.match(url, /^\/assets\/audio\/bgm\/[a-z0-9_]+\.mp3$/);
    assert.ok(existsSync(path.join(ROOT, 'public', url)), url);
  }
  assert.ok(seen.size >= 12, `tracks: ${seen.size}`);
});

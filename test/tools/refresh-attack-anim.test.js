// tools/refresh-attack-anim.mjs: enemy `attackAnim` is derived from the committed asset manifest (the attack role,
// its duration and first OnAttack hit). build-data.mjs owns the full build, but its default-season gamedata cache is
// not on every machine; this tool re-derives only that field. The data test in test/sim/feedback2-enemy-attack-stand
// checks the same invariant; this pins the tool and the two role fixes that needed it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { attackAnimOf } from '../../tools/refresh-attack-anim.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const manifest = JSON.parse(readFileSync(path.join(ROOT, 'data/assets.json'), 'utf8'));

test('attackAnim follows the manifest attack role (clip, duration, OnAttack hit)', () => {
  assert.deepEqual(attackAnimOf(manifest, 'enemy_1001_bigbo'), { clip: 'Attack2', dur: 1.9, hit: 0.733 });
  assert.deepEqual(attackAnimOf(manifest, 'enemy_9007_acelem'), { clip: 'Parasitic', dur: 1.2 });
  assert.deepEqual(attackAnimOf(manifest, 'enemy_10044_wintun'), { clip: 'Attack', dur: 1.467, hit: 0.7 });
  assert.equal(attackAnimOf(manifest, 'enemy_10040_cnvbln'), null, 'an Idle stand-in / no clip has no attackAnim');
});

test('data/enemies.json attackAnim is fresh', () => {
  execFileSync(process.execPath, ['tools/refresh-attack-anim.mjs', '--check'], { cwd: ROOT, stdio: 'pipe' });
});

test('data/enemies.json keeps build-data compact bytes (no trailing newline)', () => {
  // data.test.js byte-compares a real offline rebuild; this pins the same format without needing .cache/gamedata.
  const bytes = readFileSync(path.join(ROOT, 'data/enemies.json'));
  const enemies = JSON.parse(bytes.toString('utf8'));
  assert.ok(bytes.equals(Buffer.from(JSON.stringify(enemies))), 'data/enemies.json must be compact JSON exactly as build-data writes it');
});

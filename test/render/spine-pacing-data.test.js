// The generated official normal-attack pacing table (public/js/render/spinePacing.js from
// tools/assets/spine-attacks.json): maxScale is the client's _maxAnimScale, the longest STRETCH (slowdown).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SPINE_PACING, spinePacingFor } from '../../public/js/render/spinePacing.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const assets = JSON.parse(readFileSync(path.join(ROOT, 'data/assets.json'), 'utf8'));
const source = JSON.parse(readFileSync(path.join(ROOT, 'tools/assets/spine-attacks.json'), 'utf8'));

test('the pacing table is the client extraction, limited to default operators', () => {
  assert.equal(Object.keys(SPINE_PACING).length, 176);
  assert.deepEqual(Object.keys(source.models).sort(), Object.keys(SPINE_PACING).sort());
  for (const id of Object.keys(SPINE_PACING)) assert.ok(assets.chars[id], id);
  assert.equal(SPINE_PACING.char_017_huang.maxScale, 2);
  assert.equal(spinePacingFor('char_003_kalts').maxScale, 1);
  assert.equal(spinePacingFor('char_1012_skadi2'), null, 'no charpack table: the renderer keeps 1x');
  assert.equal(Object.values(SPINE_PACING).filter((p) => p.maxScale > 1).length, 18);
});

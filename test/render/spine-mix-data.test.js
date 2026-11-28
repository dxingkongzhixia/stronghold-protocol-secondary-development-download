// The generated official Spine mix table (public/js/render/spineMix.js from tools/assets/spine-mixes.json).
// These are the values read from the client's chararts SkeletonDataAssets; keep them out of hand-written render code.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SPINE_MIXES, OFFICIAL_SPINE_MIX, spineMixFor } from '../../public/js/render/spineMix.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const assets = JSON.parse(readFileSync(path.join(ROOT, 'data/assets.json'), 'utf8'));
const source = JSON.parse(readFileSync(path.join(ROOT, 'tools/assets/spine-mixes.json'), 'utf8'));

test('the generated table covers every default operator the client has a table for', () => {
  const ids = Object.keys(assets.chars);
  assert.ok(ids.length >= 221);
  const missing = ids.filter((id) => !OFFICIAL_SPINE_MIX.has(id));
  assert.deepEqual(missing.sort(), ['char_1012_skadi2', 'char_4228_closur']);
  assert.equal(OFFICIAL_SPINE_MIX.size, 219);
  assert.equal(Object.keys(source.models).length, 219);
});

test('authored mixes are clip seconds, and every other operator hard-cuts', () => {
  assert.equal(Object.keys(SPINE_MIXES).length, 24);
  assert.equal(SPINE_MIXES.char_102_texas.front.pairs['Idle->Attack_Loop'], 0.2);
  assert.equal(SPINE_MIXES.char_103_angel.front.pairs['Idle->Attack'], 0.2);
  assert.equal(SPINE_MIXES.char_107_liskam.front.pairs['Idle->Attack_Loop'], 0.1);
  assert.equal(SPINE_MIXES.char_134_ifrit.front.pairs['Skill_2_Loop->Idle'], 0.2);
  assert.deepEqual(spineMixFor('char_017_huang', false), { default: 0, pairs: {} });
  assert.equal(spineMixFor('char_1012_skadi2', false), null, 'no client table: renderer fallback');
  assert.equal(spineMixFor('char_102_texas', false).pairs['Attack_Loop->Idle'], 0.2);
  assert.equal(spineMixFor('char_102_texas', true).pairs['Attack_Loop->Idle'], 0.2);
});

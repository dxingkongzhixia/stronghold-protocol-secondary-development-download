// test/render/vfx-act3-roster.test.js — every operator the 规程 roster can field has official-effect data in the committed
// local client index (units, attack/skill prefabs and their files). A roster change or a partial fx extraction shows up
// here before it becomes a "this operator has no official effect" report.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const INDEX = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/assets/local/fx/index.json'), 'utf8'));
// Both 规程 builds: V3_1_1's new operators (镜匠 / 截云) are version-only, so a V3_1-only roster would miss them.
const CHESS = ['data/versions/act3autochess-v3_1/chess.json', 'data/versions/act3autochess-v3_1_1/chess.json']
  .map((rel) => JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8')));
const PREFABS = INDEX.prefabs || {};
const FX_ROOT = path.join(ROOT, 'public/assets/local/fx');

/** Unique visible act3 operators and the skill ids their chess records use. */
export function act3Operators() {
  const out = new Map();
  const list = CHESS.flatMap((chess) => (Array.isArray(chess) ? chess : Object.values(chess)));
  for (const c of list) {
    if (!c || c.isHidden || c.isDiy || !c.charId) continue;
    const e = out.get(c.charId) || { name: c.name, charId: c.charId, skills: new Set() };
    e.name = c.name;
    for (const s of c.skills || []) if (s?.skillId) e.skills.add(s.skillId);
    if (c.skill?.skillId) e.skills.add(c.skill.skillId);
    out.set(c.charId, e);
  }
  return out;
}

/** Prefab keys a record references (attack cast rows, projectiles, skill effects, refs). */
export function prefabKeysOf(value, out = new Set()) {
  if (typeof value === 'string') { if (PREFABS[value]) out.add(value); }
  else if (Array.isArray(value)) for (const v of value) prefabKeysOf(v, out);
  else if (value && typeof value === 'object') for (const v of Object.values(value)) prefabKeysOf(v, out);
  return out;
}

test('every 规程 operator has an official-effect unit entry, attack/skill prefabs and their files', () => {
  const ops = act3Operators();
  assert.ok(ops.size >= 100, `the roster has ${ops.size} unique charIds`);
  const missing = [];
  for (const [charId, op] of ops) {
    const unit = INDEX.units?.[charId];
    if (!unit) { missing.push(`${op.name} ${charId}: no index unit`); continue; }
    const keys = prefabKeysOf(unit.modes || []);
    for (const sid of op.skills) {
      const skill = unit.skills?.[sid] || INDEX.skills?.[sid] || INDEX.skills?.[sid.replace(/\[\d+\]$/, '')];
      if (skill) prefabKeysOf(skill, keys);
    }
    if (!keys.size) { missing.push(`${op.name} ${charId}: no official attack/skill prefab`); continue; }
    for (const k of keys) {
      const file = PREFABS[k]?.file || `prefabs/${k}.json`;
      if (!fs.existsSync(path.join(FX_ROOT, file))) missing.push(`${op.name} ${charId}: missing file for ${k}`);
    }
  }
  assert.deepEqual(missing, [], missing.slice(0, 30).join('\n'));
});

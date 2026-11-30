// The generated enemy prefab tables: tools/assets/spine-enemy-tables.mjs turns the committed official extraction
// (tools/assets/spine-enemy-prefabs.json: Graphic animKey -> clip, ability keys) plus the local fx index into the
// runtime skill slots (spineEnemySkillsAuto.js) and whole-role fixes (spineEnemyRoleFixes.js). These tests pin that
// the files on disk are current and that every generated clip exists in the enemy's own skeleton.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { SPINE_ENEMY_SKILLS_AUTO } from '../../public/js/render/spineEnemySkillsAuto.js';
import { SPINE_ENEMY_ROLE_FIXES } from '../../public/js/render/spineEnemyRoleFixes.js';
import { SPINE_ENEMY_PACING } from '../../public/js/render/spineEnemyPacing.js';
import { SPINE_ENEMY_ANIMATION_SPEEDS } from '../../public/js/render/spineEnemyAnimationSpeeds.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const assets = JSON.parse(readFileSync(path.join(ROOT, 'data/assets.json'), 'utf8')).enemies;
const enemies = JSON.parse(readFileSync(path.join(ROOT, 'data/enemies.json'), 'utf8'));

const spineOf = (id) => (assets[id] || assets[enemies[id]?.spine || ''] || {}).spine;

test('the generated tables are up to date', () => {
  execFileSync(process.execPath, ['tools/assets/spine-enemy-tables.mjs', '--check'], { cwd: ROOT, stdio: 'pipe' });
});

test('every auto skill clip exists in the enemy skeleton', () => {
  for (const [id, entry] of Object.entries(SPINE_ENEMY_SKILLS_AUTO)) {
    assert.ok(enemies[id], `${id} is not an enemy`);
    const spine = spineOf(id);
    assert.ok(spine, `${id} has no spine entry`);
    for (const [slot, role] of Object.entries(entry.skills)) {
      assert.ok(spine.animations[role.loop] !== undefined, `${id} slot ${slot}: ${role.loop} is not a clip`);
      assert.equal(role.index, Number(slot));
    }
    assert.deepEqual(entry.skill, entry.skills[String(entry.skill.index)]);
  }
});

test('every role fix names a real enemy and an existing clip', () => {
  for (const [id, roles] of Object.entries(SPINE_ENEMY_ROLE_FIXES)) {
    assert.ok(enemies[id], `${id} is not an enemy`);
    const spine = spineOf(id);
    assert.ok(spine, `${id} has no spine entry`);
    for (const [name, role] of Object.entries(roles)) {
      for (const clip of [role.begin, role.loop, role.end]) {
        if (clip != null) assert.ok(spine.animations[clip] !== undefined, `${id} ${name}: ${clip} is not a clip`);
      }
    }
  }
});

test('the official enemy pacing and clip speeds are generated', () => {
  assert.ok(Math.abs(SPINE_ENEMY_PACING.enemy_1001_bigbo.maxScale - 1.1) < 1e-6);
  assert.equal(SPINE_ENEMY_PACING.enemy_2004_balloon.wait, 0, '喷气人 does not wait for an OnAttack event');
  assert.ok(Math.abs(SPINE_ENEMY_PACING.enemy_2004_balloon.preDelay - 0.63) < 1e-6);
  assert.ok(Math.abs(SPINE_ENEMY_PACING.enemy_1501_demonk.preDelay - 1.134) < 1e-6);
  assert.ok(Math.abs(SPINE_ENEMY_ANIMATION_SPEEDS.enemy_1001_bigbo.Move_Loop - 0.45) < 1e-6);
  assert.ok(Math.abs(SPINE_ENEMY_ANIMATION_SPEEDS.enemy_1000_gopro_2.Run_Loop - 1.2) < 1e-6);
  for (const [id, table] of Object.entries(SPINE_ENEMY_PACING)) {
    const spine = spineOf(id);
    assert.ok(spine, `${id} has no spine entry`);
    if (table.maxScale !== undefined) assert.ok(table.maxScale > 1, `${id} maxScale`);
  }
  for (const [id, table] of Object.entries(SPINE_ENEMY_ANIMATION_SPEEDS)) {
    const spine = spineOf(id);
    assert.ok(spine, `${id} has no spine entry`);
    for (const [clip, speed] of Object.entries(table)) {
      assert.ok(speed > 0 && speed !== 1, `${id} ${clip}`);
      assert.ok(spine.animations[clip] !== undefined, `${id} ${clip} is not a clip`);
    }
  }
});

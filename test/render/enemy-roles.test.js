// Whole-enemy role overrides from the upstream PREFAB_SPINE_ROLES: the prisoners' grey *3 collar set replaces the
// name-resolved red set (public/js/render/spineEnemyRoles.js).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { installFakePixi } from './fakepixi.js';
import { SpineActor } from '../../public/js/render/spine.js';
import { spineEntry } from '../../public/js/assets.js';
import { SPINE_ENEMY_ROLES, enemyRolesFor } from '../../public/js/render/spineEnemyRoles.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const assets = JSON.parse(readFileSync(path.join(ROOT, 'data/assets.json'), 'utf8'));

let fake;
before(() => { fake = installFakePixi(); });
after(() => fake.restore());

function actor(id, roles = enemyRolesFor(id)) {
  const entry = spineEntry(assets, id, { back: false });
  entry.fullRoles = roles;
  const data = { animations: Object.keys(entry.animations || {}).map((name) => ({ name })) };
  return new SpineActor(data, entry);
}

test('the prisoner prefab starts on the grey *3 role set', () => {
  assert.equal(Object.keys(SPINE_ENEMY_ROLES).length, 2);
  const a = actor('enemy_1116_liprr');
  assert.equal(a.roles.idle, 'Idle3');
  assert.equal(a.roles.deploy, 'Idle3');
  assert.equal(a.roles.attack.loop, 'Attack3');
  assert.equal(a.roles.skill.loop, 'Attack3');
  assert.equal(a.roles.skill.via, 'attack');
  assert.equal(a.roles.die, 'Die3');
  assert.equal(a.roles.move.loop, 'Move3');
});

test('a whole-role override never points at a missing clip', () => {
  const a = actor('enemy_1116_liprr', { idle: 'Missing', attack: { begin: null, loop: 'Attack3', end: null }, die: 'Die3' });
  assert.notEqual(a.roles.idle, 'Missing');
  assert.equal(a.roles.attack.loop, 'Attack3');
});

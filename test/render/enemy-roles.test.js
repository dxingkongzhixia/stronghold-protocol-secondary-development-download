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
  assert.equal(SPINE_ENEMY_ROLES.enemy_1116_liprr, SPINE_ENEMY_ROLES.enemy_1116_liprr_2);
  const a = actor('enemy_1116_liprr');
  assert.equal(a.roles.idle, 'Idle3');
  assert.equal(a.roles.deploy, 'Idle3');
  assert.equal(a.roles.attack.loop, 'Attack3');
  assert.equal(a.roles.skill.loop, 'Attack3');
  assert.equal(a.roles.skill.via, 'attack');
  assert.equal(a.roles.die, 'Die3');
  assert.equal(a.roles.move.loop, 'Move3');
});

test('the official prefab move clip replaces the name-resolved one', () => {
  assert.equal(enemyRolesFor('enemy_1500_skulsr').move.loop, 'Move_02');
  const sk = actor('enemy_1500_skulsr');
  assert.equal(sk.roles.move.loop, 'Move_02');
  // stationary prefabs (未装配刀片, 盐风主教昆图斯 …) walk on Idle: their skeletons have no Move clip.
  assert.equal(enemyRolesFor('enemy_10028_vtswd').move.loop, 'Idle');
  assert.equal(actor('enemy_10028_vtswd').roles.move.loop, 'Idle');
});

test('the prefab normal-attack clip replaces the name-resolved one', () => {
  const bigbo = spineEntry(assets, 'enemy_1001_bigbo', { back: false });
  assert.equal(bigbo.anims.attack.loop, 'Attack2');
  const acelem = spineEntry(assets, 'enemy_9007_acelem', { back: false });
  assert.equal(acelem.anims.attack.loop, 'Parasitic');
  // 咸鳞汁推荐者's prefab only defines B_Attack in mode M2; its base M1 keeps the name-resolved Attack.
  assert.equal(spineEntry(assets, 'enemy_10044_wintun', { back: false }).anims.attack.loop, 'Attack');
  assert.equal(enemyRolesFor('enemy_10044_wintun'), null);
});

test('a whole-role override never points at a missing clip', () => {
  const a = actor('enemy_1116_liprr', { idle: 'Missing', attack: { begin: null, loop: 'Attack3', end: null }, die: 'Die3' });
  assert.notEqual(a.roles.idle, 'Missing');
  assert.equal(a.roles.attack.loop, 'Attack3');
});

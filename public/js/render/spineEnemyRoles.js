// Enemy role overrides that replace the whole clip set, not just a skill slot.
//  * Generated (spineEnemyRoleFixes.js): the official battle prefab's `Move` animKey -> its clip (碎骨 moves on
//    Move_02, not the name resolver's Move_01; stationary prefabs walk on Idle). Purely visual: the sim never reads
//    the move clip, so this does not touch data/enemies.json or golden.
//  * Hand-written: the prisoners (enemy_1116_liprr / _2) have three collar states — red Idle/Move/Attack, orange *2
//    and grey *3; their prefab starts on the grey *3 set (community report 2026-10-06), while the name resolver takes
//    the red set. Hand-written entries win over the generated ones.
import { SPINE_ENEMY_ROLE_FIXES } from './spineEnemyRoleFixes.js';

const clip = (loop, via = null) => ({ begin: null, loop, end: null, ...(via ? { via } : {}) });

const PRISONER_GREY_3 = Object.freeze({
  idle: 'Idle3',
  deploy: 'Idle3',
  attack: clip('Attack3'),
  skill: { ...clip('Attack3', 'attack'), index: 0, idle: null },
  die: 'Die3',
  move: clip('Move3'),
});

export const SPINE_ENEMY_ROLES = Object.freeze({
  ...SPINE_ENEMY_ROLE_FIXES,
  enemy_1116_liprr: PRISONER_GREY_3,
  enemy_1116_liprr_2: PRISONER_GREY_3,
});

/** A whole-role override for an enemy, or null. */
export function enemyRolesFor(id) {
  return SPINE_ENEMY_ROLES[id] || null;
}

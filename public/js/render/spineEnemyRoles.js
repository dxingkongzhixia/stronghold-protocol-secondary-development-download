// Enemy role overrides from the upstream mainline's PREFAB_SPINE_ROLES that replace the whole clip set, not just a
// skill slot. The prisoners (enemy_1116_liprr / _2) have three collar states: red Idle/Move/Attack, orange *2 and grey
// *3; the prefab starts on the grey *3 set (community report 2026-10-06), while the name resolver takes the red set.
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
  enemy_1116_liprr: PRISONER_GREY_3,
  enemy_1116_liprr_2: PRISONER_GREY_3,
});

/** A whole-role override for an enemy, or null. */
export function enemyRolesFor(id) {
  return SPINE_ENEMY_ROLES[id] || null;
}

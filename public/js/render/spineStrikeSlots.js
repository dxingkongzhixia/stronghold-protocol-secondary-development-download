// Attack-class skill slots whose attack plays the slot's own clip in place of the normal attack clip (the upstream
// mainline's `strike: true` roles; tools/assets/spine.mjs PREFAB_SPINE_ROLES). The manifest has no `skills` map for these
// enemies, so the renderer carries the three official entries here. Clips are skeleton clip names.
export const SPINE_STRIKE_SLOTS = Object.freeze({
  // 杰斯顿·威廉姆斯 WARDEN_SKILLS: C1_Skill / C2_Skill
  enemy_1516_jakill: Object.freeze({ 0: 'C1_Skill', 1: 'C2_Skill' }),
  enemy_9019_actrpb: Object.freeze({ 0: 'Skill_b' }),
  enemy_9020_actrpc: Object.freeze({ 0: 'Skill_c' }),
});

/** All strike slots of an enemy (no index), one slot's clip (an index), or null. */
export function strikeSlotFor(id, index) {
  const slots = SPINE_STRIKE_SLOTS[id];
  if (!slots) return null;
  return Number.isInteger(index) ? slots[index] || null : slots;
}

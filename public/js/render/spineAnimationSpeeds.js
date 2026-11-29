// Generated from tools/assets/spine-animation-speeds.json (official chararts _animations per-clip speed multipliers).
// Do not hand-edit. A clip timeScale is multiplied by this; its duration/window is duration / speed.
export const SPINE_ANIMATION_SPEEDS = Object.freeze({"char_017_huang":{"Skill_2_Begin":1.75,"Skill_2_Down_Begin":1.75},"char_173_slchan":{"Skill_End":2,"Skill_Start":2},"char_350_surtr":{"Skill_3_Loop":1.3},"char_358_lisa":{"Skill2":1.3}});

/** The official per-clip speed table of an operator, or null. */
export function spineAnimationSpeedsFor(id) {
  return SPINE_ANIMATION_SPEEDS[id] || null;
}

/** The official base speed of a clip for an operator, or 1. */
export function spineAnimationSpeedFor(id, clip) {
  const m = SPINE_ANIMATION_SPEEDS[id];
  return m && clip ? m[clip] || 1 : 1;
}

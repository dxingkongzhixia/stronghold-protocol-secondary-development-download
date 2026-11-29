// Generated from tools/assets/spine-skill-predelays.json (official charpack skill-attack _preDelay by clip).
// Do not hand-edit. Used only when the equipped skill is on and its attack clip is this clip.
export const SPINE_SKILL_PRE_DELAYS = Object.freeze({"char_1043_leizi2":{"Skill_1_End":0.1,"Skill_2_End":0.133,"Skill_3_End":0.133,"Skill_1_Begin":0.133},"char_107_liskam":{"Skill":0.333},"char_196_sunbr":{"Skill":0.533},"char_4027_heyak":{"Skill_3_Loop":0.5},"char_4202_haruka":{"Skill_3_Loop_A":0.2}});

/** The official per-clip skill pre-delay table of an operator, or null. */
export function spineSkillPreDelaysFor(id) {
  return SPINE_SKILL_PRE_DELAYS[id] || null;
}

/** The official pre-delay of a skill attack clip for an operator, or 0. */
export function spineSkillPreDelayFor(id, clip) {
  const m = SPINE_SKILL_PRE_DELAYS[id];
  return m && clip ? m[clip] || 0 : 0;
}

// Generated from tools/assets/spine-skill-timemodes.json (official charpack skill _timeMode by clip).
// Do not hand-edit. 0 (FROM_ATTACK_SPEED) is omitted; 1 = FROM_ANIMATION, 2 = SPECIFIED.
export const SPINE_SKILL_TIME_MODES = Object.freeze({"char_1015_aglna2":{"Skill_1_Begin":1,"Skill_1_End":1,"Skill_2_End":1,"Skill_3_Begin":1,"Skill_3_End":1},"char_1016_agoat2":{"Skill_3_End":1},"char_1032_excu2":{"Skill_3_End":1},"char_1033_swire2":{"Skill_3_End":1},"char_1041_angel2":{"Skill_1_Close":1},"char_1043_leizi2":{"Skill_1_Begin":2,"Skill_1_End":1,"Skill_2_Begin":1,"Skill_2_End":1,"Skill_3_Begin":1,"Skill_3_End":1},"char_1052_kalts2":{"Skill_3_Restart_Begin":1,"Skill_3_Restart_End":1},"char_1502_crosly":{"Skill_2_End":1},"char_2012_typhon":{"Skill_3_Begin":1},"char_4133_logos":{"Skill_3_End":1},"char_4191_tippi":{"Skill_2_Begin":1,"Skill_2_End":1,"Skill_Begin":1,"Skill_End":1},"char_4193_lemuen":{"Skill_3_End":1},"char_4217_makoto":{"Skill_AllOutAttack_End":1}});

/** The official _timeMode of a skill clip for an operator, or 0. */
export function spineSkillTimeModeFor(id, clip) {
  const m = SPINE_SKILL_TIME_MODES[id];
  return m && clip ? m[clip] || 0 : 0;
}

/** The per-clip map of an operator, or null. */
export function spineSkillTimeModesFor(id) {
  return SPINE_SKILL_TIME_MODES[id] || null;
}

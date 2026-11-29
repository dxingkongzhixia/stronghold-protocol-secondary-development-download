// Generated from tools/assets/spine-transition-roles.json (official chararts _mixSettings transition clips that fill
// missing or differing Attack / skill-slot begin/end roles). Do not hand-edit.
export const SPINE_TRANSITION_ROLES = Object.freeze({"char_1046_sbell2":{"attack":{"end":"Skill_2_End","begin":"Skill_2_Begin"}},"char_2012_typhon":{"skills":{"1":{"begin":"Skill_2_1_Begin","end":"Skill_2_1_End"}}},"char_344_beewax":{"attack":{"end":"Skill_End"}},"char_388_mint":{"attack":{"end":"Skill_1_End"}},"char_4064_mlynar":{"attack":{"end":"Skill_1_End"}},"char_4098_vvana":{"skills":{"2":{"end":"Skill_3_End_A"}}},"char_4121_zuole":{"attack":{"end":"Attack_End"}},"char_4133_logos":{"skills":{"0":{"end":"Skill_1_End"}}},"char_426_billro":{"attack":{"end":"Skill_End"}},"char_486_takila":{"attack":{"end":"Skill_1_End"},"skills":{"1":{"end":"Skill_1_End"}}}});

/** Official transition-clip roles missing from the manifest, or null. */
export function spineTransitionRolesFor(id) {
  return SPINE_TRANSITION_ROLES[id] || null;
}

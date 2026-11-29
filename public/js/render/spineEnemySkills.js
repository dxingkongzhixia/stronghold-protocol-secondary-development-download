// Enemy skill slots from the upstream mainline's PREFAB_SPINE_ROLES (tools/assets/spine.mjs, origin/master): the
// official battle prefab's skill index -> clip. The web skeletons cannot resolve these by name (Skill_n does not mean
// slot n-1), so the renderer carries the explicit table. A slot with `strike: true` is an attack-class skill: its cast
// makes the next attack play that clip (UnitView.castStrike / onCast), not a normal skill window.
const clip = (index, loop, extra = null) => ({ begin: null, loop, end: null, index, idle: null, ...extra });
const slots = (list) => Object.fromEntries(list.map(([i, name, extra]) => [i, clip(i, name, extra)]));

export const SPINE_ENEMY_SKILLS = Object.freeze({
  // 皇帝的内卫 (enm_pfb_28.ab): skills 1 Skill_1, 2 Skill_3, 3 (the _2 form) Revive
  enemy_9013_acstmk: { skills: slots([[0, 'Skill_1'], [1, 'Skill_3'], [2, 'Revive']]) },
  // 盐风主教昆图斯 (enm_pfb_18.ab): Tidewater / Rockfall / SummonTentac / Doom across the forms
  enemy_1521_dslily: {
    skill: clip(0, 'Skill_02'),
    skills: slots([[0, 'Skill_02'], [1, 'Skill_01'], [2, 'Skill_03'], [3, 'Skill_02'], [4, 'Skill_01'], [5, 'Skill_03'],
      [6, 'Skill_02'], [7, 'Skill_01'], [8, 'Skill_03'], [9, 'Skill_04']]),
  },
  // 无胄盟刺客 / 青金 (enm_pfb_29.ab): equip / store / Suicide
  enemy_9032_aclionk: { skills: slots([[0, 'Skill_1'], [1, 'Skill_2'], [2, 'Skill_2'], [3, 'Skill_1'], [4, 'Skill_3']]) },
  // 泥岩 (RefreshShield Skill_2, occupy Skill_1)
  enemy_1511_mdrock: { skill: clip(0, 'Skill_2'), skills: slots([[0, 'Skill_2'], [1, 'Skill_1']]) },
  // 「自在」 (CrossAttack Skill_01_02; ShieldBurst Skill_02 Begin/Loop/End in both forms)
  enemy_1517_xi: {
    skill: clip(0, 'Skill_01_02'),
    skills: {
      0: clip(0, 'Skill_01_02'),
      1: { begin: 'Skill_02_Begin', loop: 'Skill_02_Loop', end: 'Skill_02_End', index: 1, idle: null },
      2: { begin: 'Skill_02_Begin', loop: 'Skill_02_Loop', end: 'Skill_02_End', index: 2, idle: null },
    },
  },
  // 斩胄之剑 (Launch_Begin) / 破胄之锤 (Back_End)
  enemy_9014_acstma: { skill: clip(0, 'Launch_Begin'), skills: slots([[0, 'Launch_Begin'], [1, 'Back_End']]) },
  enemy_9015_acstmb: { skill: clip(0, 'Launch_Begin'), skills: slots([[0, 'Launch_Begin'], [1, 'Back_End']]) },
  // 「最后的骑士」 (A_Skill2 / B_Skill2, the two forms; Blink keeps the attack role)
  enemy_1525_blkswb: {
    skills: slots([[0, 'A_Skill2'], [1, 'A_Attack', { via: 'attack' }], [2, 'B_Skill2'], [3, 'B_Attack', { via: 'attack' }]]),
  },
  // 杰斯顿·威廉姆斯: ironsandstorm C1_Skill, armorpiercing C2_Skill (attack-class, strike)
  enemy_1516_jakill: { skills: slots([[0, 'C1_Skill', { strike: true }], [1, 'C2_Skill', { strike: true }]]) },
  enemy_9019_actrpb: { skills: slots([[0, 'Skill_b', { strike: true }]]) },
  enemy_9020_actrpc: { skills: slots([[0, 'Skill_c', { strike: true }]]) },
  // 岁相尾巴 (enemy_2123_dyjsww): Blink / Punishment / GlobalDoom / the tail's own attack
  enemy_2123_dyjsww: {
    skill: clip(0, 'Idle_A', { via: 'attack' }),
    skills: slots([[0, 'Idle_A', { via: 'attack' }], [1, 'Skill_B'], [2, 'Skill_B'], [3, 'Skill_A'], [4, 'Skill_2_A']]),
  },
});

/** Enemy skill slots/primary skill from the official prefab table, or null. */
export function enemySkillsFor(id) {
  return SPINE_ENEMY_SKILLS[id] || null;
}

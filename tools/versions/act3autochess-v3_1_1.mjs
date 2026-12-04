// tools/versions/act3autochess-v3_1_1.mjs — 规程·序列Ⅰ (act3autochess V3_1_1) build profile
// (tools/versions/profiles.mjs). The official 2026-12-02 update of the regulation season: the same
// season tables, one sub-version later (activity.AUTOCHESS.act3autochess.V3_1_1). Our own V3_1 profile
// (tools/versions/act3autochess-v3_1.mjs) is the base; upstream mainline dev@7adea300b names the same
// section and gamedata pin. Layout, tables and the measured income curve are the season's own.
export default {
  id: 'act3autochess@V3_1_1',
  season: 'act3autochess',
  // one entry per sub-version: activity.AUTOCHESS.act3autochess.V3_1_1
  section: ['AUTOCHESS', 'act3autochess', 'V3_1_1'],
  // the same 36×55 native atlases / road-only templates as V3_1 (tools/versions/layouts.mjs)
  layout: 'regulation',
  // this sub-version's native stages/waves (the shared act3-native input plus the 2026-12-02 deltas: the
  // h07_08/h08_04 enemy_1111 spawns, the patrol routes, the bgm ids and m09/m12's weight)
  native: 'act3-native-v3_1_1',
  // Kengxxiao/ArknightsGameData 9a712102 (2026-12-02, Client 2.8.01, data 26-11-27-15-06-12), the pin the
  // upstream mainline uses for this sub-version
  pins: { default: '9a71210244df6a1db918b9637a43418c4727a5fd' },
  // the season's measured draft tables (tools/versions/tables/act3autochess-v3_1.mjs) — V3_1_1 keeps V3_1's
  // shop / tactic / bounty drafts
  tables: 'act3autochess-v3_1',
  // base chess ids whose 进阶通讯 may recruit their own normal form above the shop level (凯尔希?)
  recruitTierExempt: Object.freeze(['chess_char_5_22_a']),
  // the season's income curve (measured on official recordings, round 84): R1–R8 4–11, R9+ 11; 独立模拟's own
  // min(5 + round, 11). Unchanged by the 12-02 update.
  economy: Object.freeze({
    incomeBase: 3,
    incomeCap: 11,
    modeIncome: Object.freeze({ mode_single_funny: Object.freeze({ base: 5, cap: 11 }) }),
  }),
};

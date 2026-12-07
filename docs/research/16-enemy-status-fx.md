# 16 · Enemy official effects and status officialization (2026-12-07)

Scope: the next layer after the operators' official effects — **enemy** skill / talent effects and the status
effects this sim carries as snapshot **flags** or as **elemental damage**. It closes every enemy skill row the
extractor's role rules could not place, drives 隐匿 from the official `common_stealth` prefab, and gives elemental
damage the client's own `common_*damage_hit` / `common_waterElementExplosion` effects.

Sources: the local client's extracted effects (`public/assets/local/fx/index.json`, `DESIGN §33`), the coverage
report `node tools/vfx-skill-coverage.mjs`, and the official rules (PRTS 游戏数据基础 / 元素 / 异常效果; the
client's `common.ab` + `buff.ab` prefabs).

## 1. Audit before this batch

`node tools/vfx-skill-coverage.mjs` (client 26-11-13-06-34-18, index v3):

| layer | covered | gap |
|---|---:|---|
| enemy skills with a drivable plan | 86 / 126 (68.3 %) | 14 unmapped effect keys, 5 targets-only, 4 mode-only, 28 without effects, 3 skills not in the index |
| enemy own attack rows | 295 / 350 units | 55 units with no attack row (mostly modes whose `attack` is null, `combat` only, or no effects) |
| enemy talents / abilities with a bound effect | 181 / 262 bindings | 31 unmapped, 25 no-effects, 11 no trigger signal, 9 targets-only, 5 toggle without signal |
| status loops | `generic.status` already maps stun / freeze / cold / sleep / burn / silence / slow / sluggish / fear / levitate / bind / stealth / shield / … | 隐匿 had **no buff status event** (the sim keeps it as a flag), so `common_stealth` never played |

The 14 enemy skill keys the index could not place were all real rows of an enemy skill — buff-template or
non-attack-emitter rows whose event the client never sees. They were `trigger` (ON_OUTPUT_MODIFIER /
ON_APPLIED_MODIFIER), `tick` (ON_BUFF_TRIGGER) or `hit-no-attack` (an emitter of a non-attack ability).

## 2. This batch

### 2.1 Every enemy skill row gets a client placement (`EFFECT_USE_OVERRIDES`)

`public/js/render/vfx/skills.js` now carries an explicit, per-key table (the keys are unique in the index) that says
where the row's effect belongs on the client's signals:

| prefab key | owner skill / row | placement |
|---|---|---|
| `enemy_wdrrl_skill_hit_01`, `enemy_wdrrl_skill_hit_rangre_01` | `enemy_1320_wdrrl_2 aoeattack`, buff `enemy_wdrrl[AOE_attack]` ON_OUTPUT_MODIFIER | each hit's target |
| `mcmstr_skill_01_hit`, `map_tree_brust_02_start` | `enemy_1512_mcmstr cuttree` (SpawnTokenOnTileAbility, no attack) | the cast (owner) [ASSUMED: no tile signal] |
| `dekght_2_skill_01_range` | `enemy_1513_dekght_2 tripleattack`, `enemy_dekght_2[aoe]` ON_BUFF_TRIGGER | each attacked target, held for the skill |
| `enemy_dslily_skill_04_range` | `enemy_1521_dslily doom`, `dslily_doom[effect]` LIMITED 3.2 s | owner loop for the skill |
| `enemy_wlfmster_a_skill_end_start_03` | `enemy_1535_wlfmster fearcage`, damage-record ON_APPLIED_MODIFIER | owner loop for the skill |
| `enemy_acloon_skill_hit` | `enemy_9012_acloon skill_2`, `acloon_s_2` loop / ON_BUFF_TRIGGER | each attacked target, held for the skill |
| `enemy_acstma_dizzy_loop` | `enemy_9014_acstma` / `enemy_9015_acstmb 1` | owner loop for the skill |
| `enemy_achunt_chain_hit` | `enemy_9017_achunt_2 3`, `achunt_line_damage` ON_BUFF_TRIGGER | each hit's target |
| `enemy_xdpeng_die_01` | `enemy_10141_xdpeng_2 switch`, AnimatedActionToOwnerAbility one-shot | the cast (owner) |
| `enemy_xdelk_skill_hit_01` | `enemy_10144_xdelk_2 skill`, AnimatedActionToTargetAbility hit | each hit's target |
| `enemy_xdelk_buff_03` | the same skill's cast-target buff (looping) | each attacked target, held for the skill |

The plan lists they join (`eachHit` / `start` / `loop` / `targets`) and their placement are the client's own signals:
the skill's cast, each attack's hit, or the skill window. `test/render/vfx-skills.test.js` locks every override to
its list. Coverage after: **87 enemy skills with a plan, 0 unmapped enemy keys** (the remaining 39 unplanned are
`no-effects`, `mode-only`, `targets-only` or the 3 skills absent from the index — nothing to draw).

### 2.2 隐匿 plays the official `common_stealth` loop

The sim keeps 隐匿 as a buff **flag** (`content/enemies/archetypes.js` `stealth()`; a block / 反隐 adds a
`stealthOff` buff, the base flag stays), so no `['status', id, 'stealth', on]` event exists. `UnitView.sync` now
watches the snapshot's `UF.STEALTH` bit for enemies and calls the same status wiring (`ctx.onFlagStatus` →
`wiring.status(v, 'stealth', on)`). The bit turns off when the enemy is blocked or revealed, exactly when the official
loop stops. Allies are excluded: their bit also means 迷彩, whose own official prefabs (`common_buff_micai_*`) are a
later batch.

Tests: `test/render/unitview.test.js` — an enemy's stealth bit starts / stops `stealth`; an ally's does not.

### 2.3 Elemental damage uses the client's element effects

`tools/local-extract/fx.py` `FX_GENERIC` gained two maps, and the keys were extracted from the local client
(`--only fx --fx-keys`, client 26-11-27):

| element | gauge fill | burst |
|---|---|---|
| 灼燃 `burn` | `common_firedamage_hit` | `common_firedamage_hit` |
| 侵蚀 `erosion` | `common_waterdamage_hit` | `common_waterElementExplosion` |
| 神经 `neural` | `common_darkdamage_hit` | `common_darkdamage_hit` |
| 凋亡 `apoptosis` | `common_maniadamage_hit` | `common_maniadamage_hit` |
| legacy `necrosis` | `common_maniadamage_hit` | `common_maniadamage_hit` |

The client binds them in `render/vfx/wiring.js`: `damage(v, element, …)` plays the element hit on the unit and
returns true, so `render/app.js` suppresses the procedural spark through `NO_SPARK` and keeps only the number;
`simFx('burst', …)` plays the burst key (or the element hit as a fallback). When the keys are missing (no local
extraction / older index) the code returns false and the procedural hit stays — the same fallback rule as the rest of
the official layer.

Note: the partial `--fx-keys` extraction of this client build leaves most non-default **shader names** null in the new
prefabs (the base `common_invisible` was reverted for exactly this regression). The effects still render through
`materials.js`'s family fallback, but a full `--fx-set used` extraction on a machine with the complete shader bundles
should be used before judging their exact blend. Track it as an extraction-environment issue, not a runtime one.

### 2.4 冰冻 / other statuses

`generic.status.freeze` is already the official `buff_autochess_frozen`; the sim's `applyStatus('freeze')` emits the
status event and the wiring plays it. `test/render/vfx-element.test.js` now guards the generic keys (`freeze`,
`stealth`) and the prefab presence against an accidental remap.

## 3. Verification

- `node tools/vfx-skill-coverage.mjs`: enemy skills **87 planned / 0 unmapped**; the 14 keys are all placed.
- `node --test test/render/vfx-*.test.js test/render/new6-fx-alignment.test.js test/render/unitview.test.js`:
  all pass (381 tests at this point).
- New: `test/render/vfx-element.test.js` (element hit / burst and the generic-status guard), the
  `EFFECT_USE_OVERRIDES` case in `test/render/vfx-skills.test.js`, the stealth-flag case in
  `test/render/unitview.test.js`.

## 4. Next batches (not in this one)

1. **Enemy own attack rows** 295 / 350: list the 55 units without one, separate `combat`-only / no-effect rows from
   real gaps, and add the missing `attack.cast/hit` rows.
2. **Enemy talents** 181 / 262 bindings: bind the 11 `no-trigger-signal` ones on the kit's own `fx` (the
   `ENEMY_FX_BINDINGS` mechanism), and decide the 31 unmapped / 25 no-effects rows.
3. **3 skills absent from the index**: `enemy_1174_duholy` / `_2` `flame`, `enemy_9023_acdums` `skill` — the
   extractor's name-to-prefab lookup misses them; add the alias / `--fx-keys` entries.
4. **迷彩**: split it from 隐匿 (a separate `UF` bit or a status event), map `common_buff_micai_01..03`, and keep
   the ally's see-through alpha; do not reuse `common_stealth`.
5. **Element gauge HUD**: the bar/disc is still procedural (`render/textures.js` `hudRings`, documented as no
   battle-HUD sprites in the extraction); extract the client's gauge sprites if available, else keep the drawn
   fallback.
6. **Element burst per element**: only `common_waterElementExplosion` exists in the effects bundles; find the other
   elements' burst prefabs (client `common.ab` / `pkgrps`) or confirm water is the shared one.

## 5. File map

- `public/js/render/vfx/skills.js` — `EFFECT_USE_OVERRIDES`, `place`
- `public/js/render/vfx/wiring.js` — `ELEMENT_TYPES`, `damage`, `simFx('burst')`
- `public/js/render/units.js` — stealth flag → `ctx.onFlagStatus` in `sync`
- `public/js/render/app.js` — `ctx.onFlagStatus`
- `tools/local-extract/fx.py` — `FX_GENERIC.element` / `elementBurst`
- `public/assets/local/fx/{index.json,prefabs/common_*damage*,tex/…}` — the extracted official prefabs
- `test/render/vfx-element.test.js`, `test/render/vfx-skills.test.js`, `test/render/unitview.test.js`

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
`stealth`, `camou`) and the prefab presence against an accidental remap.

### 2.5 Enemy death bursts (same day, fourth batch)

Five enemy talents carry their own death effect that the index records as an `unmapped` conditional row (the
client cannot derive an ON_OWNER_KILLED / die action from a buff event). `ENEMY_DEATH_FX` plays them beside the generic
/ mode death effect at the unit:

| unit | effect |
|---|---|
| `enemy_1251_lysyta` / `_2` | `enemy_lysyta_die` |
| `enemy_1252_lysytb_2` | `enemy_lysytb_die` |
| `enemy_1407_hummbd` | `enemy_hummbd_die_02` |
| `enemy_10138_xdsnow` | `enemy_xdsnow_die_01` |
| `enemy_10156_mncrer` | `enemy_mncrer_die_start` |

`wiring.death` plays them after the generic / override death effect; `test/render/vfx-deathfx.test.js` locks the
table and the fallback for a unit outside it. The static coverage tool still lists the five rows as `unmapped` (it
does not know the table); the runtime draws them.

### 2.6 Enemy talents / abilities with no `when` but a mode (third batch, same day)

The extractor leaves `when` null for a general ability that has no `Mode`/`Talent.when` field. The client refused to
bind those, so a passive aura stayed dark (`no-trigger-signal`). `TALENT_WHEN_OVERRIDES` names the entries whose plan
really has a start / loop / range and makes them **passive**, which is what the official general ability is: its start
plays when its mode turns on and its loops last while the mode does. Eight bindings turn on:

| unit | binding | effect |
|---|---|---|
| `enemy_1050_lslime` | `a:RangeDamageAbility#0` | the heat slime's damage aura |
| `enemy_1535_wlfmster` | `a:FearAura#0` | the fear aura's buff loop |
| `enemy_10065_ftzlc` | `t:boom#0` (mode OnFire) | the burning loop |
| `enemy_9010_acpupp` | `a:anim_trigger#0` (mode Prop) | the transform's start |
| `enemy_1525_blkswb` | `t:ClearSp#0` (mode Reborn) | the reborn start rows |
| `enemy_1121_lifbos` / `_2` | `a:LibertyOthersAbility#0` (mode L) | the open start |
| `enemy_1516_jakill` | `a:LibertyOthersAbility#0` (mode R) | the open start |

Coverage: enemy talent bindings **181 → 189**; `no-trigger-signal` **11 → 3** (the three `enemy_9023_acdums` common
abilities are its modes' attacks, not a passive state and stay unbound). `test/render/vfx-talents.test.js` locks the
override and the still-unbound case.

### 2.7 迷彩 is split from 隐匿 (same day, second batch)

`UF.STEALTH` used to mean both 隐匿 and 迷彩 (`snapshot.js flagsOf`), so the official `common_stealth` loop played for
either. They are different states in the client: 迷彩 has its own `common_buff_micai_01..03` prefabs, and it is not
隐匿 for the talents that read the stealth flag. The snapshot now has a separate **`UF.CAMOU`** bit (1024);
`common_buff_micai_01` is the loop played (the full variant of the three extracted; `[ASSUMED]`, 02 / 03 are the
smaller variants). The client shows the same see-through alpha and status icon for both, and `wiring.status` starts /
stops the official loop from the flag bit like 隐匿.

Tests: `test/sim/snapshot-flags.test.js` (the two bits), `test/render/unitview.test.js` (an ally's 迷彩 bit drives
`camou`), `test/render/vfx-element.test.js` (the generic table). Changing the snapshot bit moves the `.snaps` hashes of
scenarios with a camou operator; `test/golden/{roster,bonds,diy}.json` were regenerated in their own commit — gameplay
numbers, event counts and kills are unchanged (only the snapshot hash chain).

### 2.8 Passive talent loops recorded as conditional rows (fifth batch, same day)

Several passive talents' loop effects are exported as `unmapped` conditional buff-template rows: the effect is a
`PassiveBuffAbility._buffs → template` action at an event the client never sees, but the talent's buff is in force for
its whole life. `TALENT_LOOP_OVERRIDES` moves those loops into the plan (hold `skill`, so a passive plays while
standing and a toggle while its checker holds), removing the `unmapped` row:

| unit | binding | loop |
|---|---|---|
| `enemy_2005_axetro` | `t:AtkUp#0` | `axetro_buff_01_start` |
| `enemy_2010_csdcr` | `t:AttackSpeedUp#0` | `enemy_csder_buff_01`, `enemy_csder_buff_02` |
| `enemy_10087_hlchgr` | `t:AttributeStorage#0` | `enemy_hlchgr_buff_01` |
| `enemy_10122_uacann_2` | `a:Passive#0` | `enemy_uacann_buff_01` |
| `enemy_10124_uashld_2` | `a:Passive#0` | `enemy_uashld_buff_01` |
| `enemy_1299_ymkilr` / `_2` | `t:Invisible#0` | `enemy_ymkilr_buff_02` |

`enemy_csder_buff_01_range_01` stays a one-shot range trigger and remains `unmapped`; effects tied to a short state
(unbalance, a shield, a skill end) are deliberately not in the table. Enemy talent bindings **189 → 194**; `unmapped`
**31 → 26** (the extra loop rows on already-bound toggle bindings are fixed too). `test/render/vfx-talents.test.js`
locks the conditional-row promotion.

### 2.9 Damage / birth / shield signals (sixth batch, same day)

Three more enemy talents have a clear client signal but no drivable plan row; each gets a small explicit table:

| table | unit | effect | signal |
|---|---|---|---|
| `ENEMY_DAMAGE_FX` | `enemy_1430_lrrook` | `enemy_irrook_hit_01` | taking HP damage (`wiring.damage`) |
| `ENEMY_BIRTH_FX` | `enemy_10081_mpplai` | `enemy_mpplai_brith_01` | birth (`wiring.spawned`) |
| `ENEMY_FLAG_FX` | `enemy_1387_winshd` | `enemy_winshd_buff_01` / `_02` | `UF.SHIELD` (shield loops) |

`UnitView.sync` calls `ctx.onFlagFx(v, 'shield', on)` on the snapshot bit; `wiring.flagFx` starts / stops the loops
like a status loop. Tests: `test/render/vfx-enemyfx.test.js` (damage / birth / shield, table contents) and the shield
case in `test/render/unitview.test.js`.

### 2.10 Unbalance / move / stealth loops (seventh batch, same day)

The same `ENEMY_FLAG_FX` table now covers three more client states:

| state signal | unit | loop |
|---|---|---|
| `unbalance` (the `displace` fx's `dur` game seconds) | `enemy_1328_cbjedi` | `weedy_skill_03_buff` |
| `move` (the snapshot's `ANIM.MOVE`) | `enemy_10043_sailor` | `enemy_sailor_move` |
| `move` | `enemy_1158_divman` | `enemy_divman_2_buff` |
| `stealth` (beside `common_stealth`) | `enemy_1283_sgkill` / `_2` | `enemy_sgkill_eye_02` |

`UnitView.slideTo` stores the fx's `dur`; when the slide starts, `_startUnbalance` opens the state for that many game
seconds (a longer running window is kept), and `update` closes it. The MOVE and stealth bits go through the same
`ctx.onFlagFx` hook; `wiring.flagFx` starts / stops the loops. Tests: the three cases in `unitview.test.js` and the
table in `vfx-enemyfx.test.js`.

### 2.11 Per-kit `officialKey`: vts equipment and duphlx aura (eighth batch, same day)

Following the research note §2/§6, two families now use the kit's own moment instead of a client predicate:

- **vts equipment** (`server/sim/content/bosses.js` `animate`): the existing `sword` / `vest` / `equip` fx carry
  `officialKey` / `officialId` for `enemy_vtswd_buff_01` / `enemy_vtshld_buff_01` / `enemy_vtwand_buff_01`, played on
  the boss (`officialId = e2.id`) by `wiring.simFx`'s existing `officialKey` path (now reads `officialId` first).
- **深池方阵** `enemy_1169_duphlx` / `_2` `auraDefup`: the buff is applied to the owner (`kitPhalanx` `auraBuff`), so
  `TALENT_LOOP_OVERRIDES` plays `enemy_duphx_2_buff` as a passive loop on the owner.

Enemy talent bindings **194 → 196**; `targets-only` **9 → 7**; the vts three are runtime-covered by the kit fx (the
static coverage still lists them as `targets-only`). Test: the `officialId` case in `vfx-enemyfx.test.js`.

### 2.12 AdvancedCompoundToggleChecker: the fields the client can decide (ninth batch, same day)

From the research note §1, `toggleOn` now decides the fields a client view has a signal for:

- `_disableWhenMoving` → `ANIM.MOVE`
- `_disableWhenAttack` / `_disableWhenInAttackState` → `ANIM.ATTACK`
- `_disableWhenInCombatState` → `UF.BLOCKED` or `ANIM.ATTACK` [ASSUMED: the client's COMBAT state]
- `_disableWhenTakeDamage` → the view's hit flash
- `_disableWhenBlocked` keeps its restore delay

`_disableWhenOutputHeal` / `_disableWhenAppliedModifier` / `_disableWhenAppliedDamageModifier` still return `null` (no
signal); `RangeTileToggleChecker` stays blocked. Effect: `enemy_9008_acbunn`'s `talent` binding is now bindable
(enemy bindings **196 → 197**, `toggle-no-signal` **5 → 4**). Tests: the combat / take-damage cases in
`vfx-talents.test.js`.

### 2.13 Shader names restored, acelem loop, magmot swim, spnaxe heal (tenth batch, same day)

- **Shader names** — `fx.find_bundle` (research 17 §4): 50 prefabs re-extracted, 40,049 materials now carry their
  shader and pass state instead of `null` (the 隐匿 / 迷彩 / element family among them).
- **acelem** (`enemy_9007_acelem`): `EXTRA_STATUS_LOOPS['ab:parasite']` plays `enemy_acelem_buff` on the parasitised
  operator while the visible `ab:parasite` buff holds (the client's `PassiveAttachmentAbility` row).
- **magmot** (`enemy_1162_magmot`): `ENEMY_FLAG_FX.move` → `enemy_magmot_move_01` (the Swim locomotion loop).
- **spnaxe_2** (`enemy_1364_spnaxe_2`): the heal in `otherDeath` plays `enemy_spnaxe_heal` through `b.fx('official')`.

### 2.14 Element HUD icons and the hashed bundle names in extract.py (same day)

- The battle HUD's element readout is a new opt-in-free job `arts/ui/[uc]battlecommon.ab` → `ui/battlecommon`, keeping
  only `sprite_ep_*` (9 sprites). `render/textures.js` now draws the client's own glyphs in the element discs
  (`ELEMENT_HUD_ICON`, `ensureElementIcons`), redrawing the atlas in place when they arrive; the drawn glyphs remain the
  fallback. Test: `test/render/downring.test.js` (the map and the shipped files).
- The same hashed-name fix as `fx.find_bundle` now covers the general extractor: `bundles.find_bundle` is shared by
  `fx.py`, `extract.py` (`export_bundle`, the enemy icon packs), `operators.py` and `season_entry.py`, so a packaged
  `<name>.<hash>.ab` is found from its logical name (before this, every such job silently logged `skip (missing)`).
- `expected.mjs` / `setup-local-freshness` expect **176** groups now (`ui/battlecommon` added).

### 2.15 Regulation enemies' buff signals (same day)

Three 规程 kits now expose the buff the client's aura/template loops hang on (all act3-only, so the default league's
digests do not move):

- `enemy_9036_acweb` `Bundling`: the bind buff carries `status: 'reg:acwebBind'`; `EXTRA_STATUS_LOOPS` plays
  `enemy_acweb_02` / `enemy_acweb_01` on the bound operator (removed with the bind).
- `enemy_1363_spnshd_2` `enemy_spnshd_atk_speed`: `reg:spnshdSlow` carries its own status; `enemy_spnshd_debuff` loops
  on the slowed operator for the 5 s.
- `enemy_1309_mhboar_2` `Crash`: the collision plays `enemy_mhboar_hit_02` on the unit it hits (`b.fx('official')`);
  the live kit is `REGULATION_EXTRA_KITS` (it is spread after `REGULATION_KITS`, so `regulation.js`'s copy is unused).

Left out, with the reason: `enemy_1226_dklord`'s `GlobalAuraAbility` buffs the *allies* (the sim's `reg:lord` is the
lord's own ATK buff — a per-tick visible buff on every ally would be a new mechanic), `enemy_2123_dyjsww`'s
`ReturnToDust` buffs the units it turns to dust (they leave the board the same tick), and `enemy_1363_spnshd_2`'s
`BmbcarBuff` aura has no counterpart in this mode (the kit comment says so).

Golden: the act3 corpus (`test/golden/act3autochess-v3_1`) moves — `roster-024` status 22 → 38, another scenario
173 → 191, and two `official` fx; the default corpus is untouched. `vfx-enemyfx.test.js` pins the two new status
mappings.

### 2.16 The gauge's official overlays (same day)

`ui/battlecommon` also ships the element gauge's own art, now used by `render/units.js` `_updateElementBar`:

- the disc rim is the client's ring (`slider_ep_back`, enemies `slider_ep_back_enemy`);
- while a 爆发冷却 refills, `sprite_ep_break_hint` pulses on the disc (it replaces the old alpha pulse of the disc
  itself — the test now pins `disc.alpha === 1` and the hint's pulse);
- the burst starting pops `sprite_ep_break_spread`, and an element-value gain pops `sprite_ep_hit_spread`
  (throttled 0.2 s), both a short scale/fade on the disc;
- the white 元素值 bar stays drawn (PRTS: "并以白条显示剩余的元素值" — the client's sprites are a *radial* battle-HUD
  gauge, not a bar), now in the element's tint during the refill.

The three overlays live in the spare cells of the atlas' enemy-disc row; the extraction's keep pattern covers
`^(sprite_ep_|slider_ep_)`.

**2026-12-15 反推修正（官方圆形表盘）**：从客户端 `arts/ui/[uc]battlecommon.ab` 读出 `char_ep_slider` / `trap_ep_slider` / `enemy_ep_slider` 及其三个 `ep_slider` 组件（脚本 -8147713565934443933）。`_text` 为 null，bundle 无 Text 对象：官方元素表盘**没有**数字或倒计时文本；`_elementDatas` 给出五元素官方色与图标（神经 0,1,.847 / 侵蚀 .239,.631,1 / 灼燃 1,.286,.004 / 凋亡 .278 灰 / 狂躁 .937,.169,.8；敌方较暗，凋亡爆发色 .110 灰）。表盘结构为 `ep_back` 暗底（54/51 px）、`ep_center_color` 元素色中心（`sprite_ep_color` / `slider_ep_color_enemy`）、`ep_icon`（干员 14 px，敌人无图标）、`fill_area/fill` Radial360 环（`slider_ep_fill` / `slider_ep_fill_enemy`，顶部起顺时针），角色/陷阱用 `ep_hit_spread`，敌人用 `ep_break_spread` + 子 `ep_break_hint`。此前按 PRTS 文字保留的横向白条与官方战内表盘不符，现实现已改为 `textures.js` 重画 60 px 表盘与官方弧帧（`HUD_DISC=60/64`）、`units.js` 圆形径向 `_updateElementBar`（普通白环、爆发冷却元素色回满环、官方 hit/pop/hint overlay）；非侵蚀爆条另叠加各元素专属程序化视觉，侵蚀保留官方 `common_waterElementExplosion`。

### 2.17 More talent signals: shared enemies and the regulation soul orbs (same day)

| unit | talent | signal |
|---|---|---|
| `enemy_10116_ymgtop` (水遁忍者) | `RotateEffect` | an inert `reg:ymgSpin` buff for the spin's duration (removed on 失衡) → `enemy_ymgtop_skill_01_buff_01` |
| `enemy_1513_dekght` / `_2` | `TriggerRage` | `ab:rage`'s status → `dekght_buff_04_start` |
| `enemy_1439_dslntf` / `_2` | `0` (first-damage combat state) | `ab:combat`'s status → `enemy_dslntf_buff_03` |
| `enemy_9035_acspider` / `_2` | `Evade` | `reg:evade`'s status → `enemy_acspider_buff_mask_01` |
| `enemy_1431_lrmzrd` / `_2` | `Effect` (orbiting orbs) | `reg:zrdSoul1…3`, one inert buff per orb → `enemy_common_soul_01…03` |

The first three are **shared** enemies (they are in `data/enemies.json`, the default league's own records), the last two
are regulation-only. No stat, flag or damage changes: `status` on an existing buff and three inert buffs, so the
golden digests move only in `events.status` (default roster +4/+6/+8, act3 +6/+16…) — the default corpus is
regenerated with that note, not a gameplay change.

Still open: `enemy_9040_accrit` (its crit buff row has no clean moment), `enemy_10123_uareap` (no kit), and the three
left from §2.15 (dklord / dyjsww / spnshd's bomb-car aura).

### 2.18 Engineering debt cleared with this batch (same day)

- **Hashed bundle names everywhere**: `scenes.py`'s scene dependencies and `regulation_scenes.py`'s `STAGE_DEPS` now go
  through `bundles.find_bundle` too (the last two extractor paths that still joined a logical name onto the AB root; a
  missing dependency is logged and skipped instead of failing the scene).
- **Dead kit removed**: `regulation.js` carried a second `kitMhboar` (and the `blockWeight` import) that
  `REGULATION_EXTRA_KITS` always overrode; the effective copy is the extra one (which the mhboar crash fx from §2.15
  uses). `KITS` still has `enemy_1309_mhboar_2`.
- **Real-browser check of the gauge**: `RENDER_E2E=1 node --test test/render/elembar.browser.test.js` passes (3/3) with
  the new overlays; the demo page requests all nine `ui/battlecommon` sprites (HTTP 200), the atlas' overlay cells fill
  once they arrive, and `test/e2e/out/elembar-cooldown.png` shows the refill glow on the disc.

### 2.19 The whitelisted buff event, audited before building it (same day)

The planned `['buff', id, key, on]` whitelist event was to cover the four remaining `toggle-no-signal` rows. Reading
their checkers first showed it would cover **none** of them:

- `enemy_1288_duskls` / `_2` and `enemy_1292_duskld` `aura`: `RangeTileToggleChecker` — still the unserialised range /
  tile object (research 17 §1), not a buff.
- `enemy_10162_mnctpt` `Attack`: `FilterBuffToggleChecker` on `trap_pirene_func[enemy][real]` — the Pirene illusion
  field, which no 规程 field has (the kit's own comment says the 入戏 branch is out of scope), so the talent is never
  active and the official effect correctly never plays.

So the event has no enemy customer today. What was built instead, and why it was needed:

- **`SpRatioToggleChecker`** (`talents.js` `toggleOn`): the unit's SP ratio within `[minSpRatio, maxSpRatio]`, from the
  view's own SP; `bindable`'s probe now carries an SP gauge so the checker counts as decidable. 极光
  (`char_422_aurora`, an act3 / plugin operator not in the default roster) is the first user: its `[0, 1]` record is
  "always in Default mode", its `aurora_buff_01` loop now plays.
- **A guard for the client tables** (`new6-fx-alignment.test.js`): after the effect-set refresh, `oxi_skill_03_trail_01`
  / `_hit_01` (黍's S3 wave / blast, named only by `FX_BINDINGS`) were missing from the new index — a full `--fx-set
  used` run exports what the plans reference, and the client's own binding tables are not in that set. The two keys were
  added with `--fx-keys`; the new test fails if any key the client tables name is absent from the index (prefabs or
  projectiles).

With no enemy customer, the buff event stays unbuilt; the operator-side gap (§2.2: 84 / 207 bindings) is where the
remaining work is, and its rows can be solved with the same per-kit / status techniques the enemy pass used.

### 2.20 Operator side, first pass (same day)

The client's tables now cover two operator talents whose loop the index only recorded on `targets`:

- `char_1020_reed2` `t:1#0` → `reed2_debuff_01` — the same key also loops on the owner through 苇草's
  `PassiveBuffAbility`; `applyLoopOverrides` now strips the key from `plan.targets` as well as `unmapped` before adding
  the owner loop.
- `char_1052_kalts2` `a:Aura#2` → `common_block_01` (凯尔希's barrier ring, an owner row recorded beside the targets
  one).

Operator bindings **84 → 86**, `targets-only` 24 → 22 (with §2.19's `SpRatioToggleChecker`, 极光's `aurora_buff_01`
loop also starts). All client-side: no sim event, no golden change.

**The `attack` rows were investigated**: the five `when: 'attack'` bindings (克洛丝, 淬羽赫默
S1–S3, 芬) are `ProbReplaceNextAtkTalent` attack abilities — the client plays their cast / hit rows on the sim's
`extraAttack` event (`talentfx.fx`), not on every attack. Our kits implemented those procs as damage maths without
emitting `extraAttack`, so the missing piece is a sim event per kit, with the usual golden update.

Follow-up (same day): 寒芒克洛丝's crit now emits `battle.fx('extraAttack', …)` beside its `crit` (her 中的 replaces the
shot), and 淬羽赫默 already did; `talents.js` keeps `EXTRA_ATTACK_UNITS` so `bindable` counts those `when: 'attack'`
bindings as drawn (operator bindings **86 → 91**). Only 芬's row is still open — its talent node has no mode and its rows
are named after S2, so whether S2 replaces her attack needs a client-data check first. Golden: default `bonds` /
`fields` / `roster` move in `events.fx` only (`extraAttack` counts).

### 2.21 Operator `targets-only`, the status-carrying half (same day)

Six rows already have a sim moment; the only missing piece was the status key that the client's loop table keys on:

- 奥斯塔 `char_346_aosta` `t:1#0` / `t:1#1` → `aosta_bleed_buff`: the bleed buff on an unblocked enemy carries
  `status: 'aostaBleed'`.
- 伊桑 `char_355_ethan` `t:1#0`–`#2` → `ethan_attack_01_buff`: his poison carries `status: 'ethanPoison'`.
- 蓝毒 `char_129_bluep` `t:1#0` → `buff_poison`: her poison uses the generic `status: 'poison'` (was a visible buff with
  a per-source key, so the client showed no poison loop and an odd HUD icon).

Audited as **already drawn** (no code): 拉普兰德's `silence` (the trait's `onHitStatus`) → `buff_silence`; 山's
`weaken` (her kit's `status: 'weaken'`) → `buff_weak`.

The two new keys are in `EXTRA_STATUS_LOOPS` (`aostaBleed`, `ethanPoison`); the static coverage counters do not see
runtime status loops (same as the enemy tables), so only the drawn rows change. No golden scenario contains these three
operators, so the corpus is unchanged.

### 2.22 Ally auras — attempted, reverted (same day)

The next `targets-only` candidates were the ally auras (新约能天使 铳弹协约, 缇缇 精力充沛, 幽灵鲨 深海猎手 HP): the loop
belongs on the *allies* the aura buffs. Two attempts, both reverted:

1. **`status` on the aura buff** changed real gameplay — the doll-switch clean-up (`professions.js`, "切换时会清除自身
   一切 Buff") removes every status-bearing buff, so 幽灵鲨's HP aura vanished on each switch; the golden digests moved in
   `atk` / `dmg` / `die`.
2. **`fxOnly`** (a new buff field the clean-up and an enemy rebirth cleanse skip) fixed the mechanics but broke
   `test/content/kits_alt_t5.test.js`: 归溟幽灵鲨's PUM-Y substitute HP expects the switch to clear the aura (`1.23`)
   and the next aura tick to re-apply it, so a surviving buff reads `1.43`.

Reverted in `84e581527` (the whole batch, golden included). Ally auras need the deferred **buff-visibility wire event**
(research 17 §2, option 2) — a client signal that never touches the buff — rather than a status on the mechanic buff.

### 2.23 Ally auras, solved as a display-only snapshot list (same day)

The solution is a **snapshot view**, not an event and not a buff field: `shared/constants.js` `FX_BUFF_KEYS` lists the
buff keys whose official effect is a client loop; `snapshot.js` `fxBuffView(u)` returns the ones a unit carries (sorted,
deduplicated, `null` without any) and `battle/events.js` rides them as `snap.fxbuffs = [[id, key…]]`. The client parses
it (`interp.js` → `sample().buffs`), diffs it per unit (`units.js` sync → `ctx.onBuffFx`), and `app.js` routes that to
`wiring.status(v, key, on)`, so the loops come from the existing `EXTRA_STATUS_LOOPS` table keyed by the **buff key**
(`angel2:covenant`, `ghost2:abyss`, `titi:vigor`).

Why this shape: the buff is untouched (the doll-switch clean-up keeps its meaning — `kits_alt_t5` still passes), a client
joining mid-battle gets the list with its first snapshot, and the list costs one array entry per aura-carrying unit. Tests:
`fxBuffView`, the interp parsing, the UnitView diff, and "every `FX_BUFF_KEYS` key has a table entry with extracted
prefabs". Golden does not move (no scenario samples one of those buffs).

### 2.24 深池暗影领主's global aura, the first enemy user of the snapshot list (same day)

`enemy_1226_dklord` / `_2` `t:aura#0` is a `GlobalAuraAbility`: the client loops `enemy_dklord_buff_01` / `_02` on the
**other enemies**. The sim's own aura is the lord's `reg:lord` ATK (counting nearby reborn creatures), not a buff on
others — so the visual rides the display-only list instead of inventing a mechanic: `kitDklord` refreshes an inert
`dklord:aura` buff on every other living enemy (0.5 s interval, 0.9 s life), the key joins `FX_BUFF_KEYS`, and
`EXTRA_STATUS_LOOPS['dklord:aura']` plays both prefabs on each carrier. [ASSUMED] "global" = every other enemy on the
field.

Same mechanism as §2.23, so nothing in the sim's stats moves; no golden scenario samples this buff (16/16). This is the
pattern for the remaining aura-family rows (`akkord`, `angel2`, `pasngr`, …) too.

### 2.25 Per-source DoTs: prefix entries in the display list (same day)

Two operator rows hang on a buff whose key carries its source (`texas2:drizzleDot:<id>`, `udflow:dot:<id>`), which an
exact whitelist cannot match. A `FX_BUFF_KEYS` entry ending with `:` is now a **prefix**: `fxBuffView` matches
`key.startsWith(entry)` and the snapshot carries the *entry* (`udflow:dot:`), which is the client table's key — so
缄默德克萨斯's S1 hit DoT (`texas2_skill_01_hit_buff`) and 深巡's talent DoT (`udflow_debuff_01`) loop on every affected
enemy while they last. Sorted/deduplicated like the exact keys; the guard test checks the table and the prefabs for both.

### 2.26 Two more prefix users: `char_4245_alga`'s aura and 异客's mark (same day)

- `char_4245_alga` `t:1#0` / `t:1#1` → `alga_buff`: the kit's `alga:aura:<id>` on the allies it buffs.
- 异客 `char_472_pasngr` `t:1#0` → `pasngr_beidong_buff_01`: the 机理分析 mark, the kit's `pasngr:enhance:<id>` on the
  enemy it hits (HP ≥ 80 %), refreshed while the talent's damage bonus applies.

Both ride the display list through their prefixes; nothing else changes, golden 16/16.

### 2.27 Operator `unmapped` audit: 111 rows (same day)

`talentBindings`'s `unmapped` rows for operators, counted by the index's reason:

| class | rows | verdict |
|---|---:|---|
| `conditional` (a buff template's own condition) | 91 | the client cannot evaluate it; needs a sim moment per kit |
| `tick` (a periodic effect) | 5 | 1 done below; the rest have no buff carrier in the sim |
| `hit-no-attack` | 3 | no attack row to hang on (弩/延迟类) |
| `after-end` | 1 | 流明's heal-end effect, no sim end event |
| `other` | 3 | resistance rows the index cannot classify |
| `tiles` / `path` | 2 | 戴菲恩's range/tile effects (no range object) |
| **already a generic status** | **6** | drawn today: 古米 `buff_stun`, 阿罗玛 `common_levitate_01`, 灵知 `buff_cold`, `char_340_shwaz` `buff_defdown` ×3 |
| **total** | **111** (56 units) | |

Implemented from it: 阿罗玛's mark now plays `aroma_skill_02_hit_02` through `b.fx('official')` at the moment she marks
an enemy (the client row is a one-shot under an aura's tick; a loop would repeat it wrongly). The golden moves in
`events.fx` only (`official` +3 in one scenario).

For the `conditional` rows the path is the one the enemy pass used: find the kit's buff/event for the talent (the
`alga:aura:` / `pasngr:enhance:` pattern), add it to `FX_BUFF_KEYS` (or emit `officialKey` at the moment), then the
table. The rows listed here are the work queue; no blanket `when: null` rule.

### 2.28 Summons: the 8 open rows are all kit work (same day)

| token | rows | why it is not just a table entry |
|---|---:|---|
| `token_10005_mgllan_drone1/2/3` | 3 | the drone copies an operator; the sim has no S3 buff on it (`token_mgllan_skill_03_buff_02`) |
| `token_10030_mlyss_wtrman` | 5 | the `_c1_to_c0` / `_c2_to_c0` / `_c3_to_c0` rows are stage transitions; the sim tracks stolen stats, not the c-tiers |
| `token_10026_bgsnow_subbow` | 1 | the subbow's DEF-down talent is not implemented (the sim's only `defDown` is an enemy kit) |
| `token_10020_ling_soul3` | 2 | 令's souls are not modelled (their reborn start / die effects have no moment) |
| `token_10017_skadi2_dedant` | 1 | the conditional aura from §2.15 (targets-only, no buff in the sim) |

No table-only win exists in the batch; these are kit tickets.

### 2.29 Two more display-list users: 琳琅诗怀雅's module stacks and 焰尾's evade (same day)

- 琳琅诗怀雅 `char_1033_swire2` `a:Trait#1` → `swire2_buff_01_start` / `_02`: the kit's `trait:swire2_module` stack
  buff (MER-Y, up to 5).
- 焰尾 `char_420_flamtl` `t:1#0` → `flamtl_buff_01` (loop) — the kit's `flamtl:evade` state — and its one-shot
  `flamtl_flash_01` plays through `b.fx('official')` at the cast that grants it.

Both prefabs loop except the flash, which is why that one is a `officialKey` play instead of a snapshot entry.

### 2.30 The `conditional` queue (91 rows): two sure pairs, the rest need kit semantics (same day)

The queue is 54 units; for each the client key is a buff template's own visual on a specific node. Pairing them with the
kit's buffs by name gives candidates, but most stay ambiguous — e.g. 夕's `dusk_buff_03_*` are her S3 realm effects while
the kit's `dusk:realm` is the kill-stack talent; 号角's `horn_buff_01_start_front` is the fortress talent while
`horn:overload` is the S3 state. Wiring those would put the wrong art on the wrong moment, so they stay open until the
kit's own record names the same thing.

Two pairs are exact (same talent/node, and the prefab loops):

- 信仰搅拌机 `char_4194_rmixer` `t:1#0` → `rmixer_buff_01`: the kit's `rmixer:t1` (扫尘迎风雪 stacks, 10 s × 3).
- 莎草 `char_4139_papyrs` `t:1#0` → `papyrs_skill1_buff_01`: the shield her heal grants **while skill 1 is active**; an
  inert `papyrs:s1` marker rides the shield (the shield buff itself is untouched, so the cleanse rules stay theirs).

PRTS also settled a few candidates that stay **open**, which is worth recording so nobody re-tries them blind:

- 引星棘刺 `char_1039_thorn2` `t:1#0/#1` → `thorn2_weapon_buff_05`: `t:1` is 心相 (ATK +10 %, longer alchemy units), an
  alchemy-weapon visual; the kit's only ASPD aura `thorn2:vision` is **视界** (talent 2), so the two do not correspond.
- 蕾缪安 `char_4193_lemuen` `t:2#0` → `lemuen_talent_buff_02`: his talent 2 is 逃犯引渡手续 (extradition marks), while
  the client key reads as a generic talent-2 buff; the kit's `lemuen:extradition` may or may not be its carrier and the
  node does not say, so it stays.

The rest of the queue is a per-kit reading job with the notes in this section; no blanket mapping.

### 2.31 PRTS-verified pairs from the queue (same day)

Checked against PRTS (and the local `data/chess.json` for the operator names), four more rows are exact:

- 烛煌 `char_1040_blaze2` `t:2#0` → `blaze2_revive_buff`: 绝处重燃 — on a lethal hit she goes **倒地** with a shield,
  cannot attack or be healed, regenerates, then revives; the kit's `blaze2:downed` is that form.
- 妮芙 `char_4146_nymph` `t:2#0` → `nymph_talent_buff_02`: 窥心钥 — +2 % ATK per apoptosis burst in her range, ×10; the
  kit's `nymph:key` stack buff.
- 异客 `char_472_pasngr` `t:2#0` → `pasngr_beidong_buff_02`: 孤卒 — +8 % ATK while the 4 surrounding tiles hold no
  enemy; the kit's `pasngr:lone` (the PRTS check also corrected the operator's name: `pasngr` is 异客, not 远牙).
- 阿斯卡纶 `char_4132_ascln` `t:1#0` → `ascln_buff_01`: 噬光残影 — ASPD +8, +6 more with a high tile adjacent; the kit's
  `talent:ascln_shadow` (+ the `_high` variant).

The knock-down check also settled the `resist` status: the engine applies it (寒檀's born buff and other resistance
sources) and `common_ resistance_01` is its loop, so one `EXTRA_STATUS_LOOPS` entry covers every carrier.

### 2.32 Two more queue pairs: 焰影苇草's scorch and 卡涅利安's S3 state (same day)

- 焰影苇草 `char_1020_reed2` `t:1#1` → `reed2_debuff_01`: the kit's `reed2:scorch` — the burn debuff its attacks leave
  on an enemy (visible, `refresh: 'extend'`); the loop runs on the burning enemy while it holds. (The talent's own owner
  row already rides `TALENT_LOOP_OVERRIDES`, §2.20 — the client carries both rows, so both play.)
- 卡涅利安 `char_426_billro` `a:Trait#0` → `billro_skill_03_buff_03_01` / `_02`: the kit's `billro:s3atk`, which exists
  only while S3 runs (added on start, removed on end) — the S3 attack state's loop.

Checked and left open: 号角's `horn_buff_01_start_front` (its `horn:fortress` is an **ally** aura for TANKs, the client
key reads as a front-facing start effect); 玛恩纳's `mlynar_attack_01_buff_l_01…03` (three ramp tiers whose thresholds the
data does not pin, so `trait:libratorRamp` cannot pick one without a guess); 羽毛笔's `crow_attack_buff_02/03` (its
`talent:crow` is one stack buff, the two keys read as variants the node does not distinguish).

### 2.33 The skill plan's `conditional` rows: 号角's two overload states, 信仰搅拌机's 免死 loop, 予愿's S3 wings (same day)

The other half of the queue is the **skill plan**'s conditional rows (`vfx-skill-coverage --list`: 83 unmapped keys in
the operator group, 47 of them `conditional`). A row is `conditional` when the client creates a buff inside a skill /
talent template on a condition the extractor cannot evaluate (`[eff_cond]`, `[overload_mark]`, …). Four are exact
because the kit already has the state and the prefab is the buff template's own loop:

- 号角 `char_4039_horn` `skchr_horn_3` → `horn_skill_03_buff_02_03_front` / `_back`: `horn_s_3[overload_start]` creates
  the pair when 过载 starts. The two prefabs are **layer halves**, not facing variants (both `_mountPointType` 5), so
  both play; the kit's `horn:overload` buff is that state.
- 号角 `skchr_horn_2` → `horn_skill_02_buff_03_front` / `_back`: the same pair from `horn_s_2[overload_mark]` (the second
  half of the ammo). New display marker `horn:s2over` at the kit's overload transition, removed with the skill.
- 信仰搅拌机 `char_4194_rmixer` `skchr_rmixer_2` → `rmixer_skill_02_start_02`: `ON_BEFORE_TRY_SET_HP_ZERO` creates it
  once, with the skill buff's INFINITY life — a loop from the first blocked lethal hit to the end of S2. New display
  marker `rmixer:s2guard` at the guard, removed on S2 end.
- 予愿安洁莉娜 `char_1015_aglna2` `skchr_aglna2_3` → `aglna2_skill_03_buff_left_01` / `_right_01`: the two wing layers of
  `aglna2_s_3[mode]`; its range ring and weapon glow were already placed as the skill's own loop rows. New display marker
  `aglna2:s3` around the S3 ammo skill (the renderer plays the side of the model's facing — `FACING_LOOPS`, §2.35).

Checked and left open (so nobody re-tries them blind):

- 菲莱 `skchr_philae_2` `philae_skill_02_buff_02` / `_start_02`: both ride `philae_s_2` on `ON_APPLYING_MODIFIER`
  (`buff_01`, the main stance loop, is already placed); the kit's only near state is `skill:philae_rage`, the ATK buff
  after element damage — a different moment.
- 至简 `skchr_malist_2` `malist_skill_2_buff` / `_weapon` and 灵知 `skchr_gnosis_2` `gnosis_skill_02_buff_01/02`: the
  `[eff_cond]` condition is not in the extraction, and neither kit carries a charge-ready state buff (both S2s are
  charge skills, so "full charges" is plausible but not evidence).
- 跃跃 `skchr_caper_1` `caper_skill_01_buff`, 魔王 `skchr_cetsyr_2` `cetsyr_skill_02_tie`, 阿斯卡纶 S2 `ascln_buff_01`,
  耀骑士临光 S3 `nearl2_buff_01_start`, 余 S3 `yu_skill3_annex_02`, 至简 / 灵知 S2 `[eff_cond]`: these were the open rows of
  this pass; §2.35 reads their client buff templates and resolves all but 魔王 S2 (a missing S2 kit mode — see there).

### 2.34 The 补位 / 自选 operators' conditional rows: 贝洛内, 淬羽赫默, 赤刃明霄陈, 老鲤 (same day)

The skill plan also covers `data/backups.json`'s 补位 / 自选 units (their `op-*.js` kits). Four more rows are exact
because the kit's own state is the buff the client's template creates:

- 贝洛内 `char_4037_demetr` (S1's MultiMeleeAttack rows) → `demetr_buff_01`: the 【手段】DEF-down mark talent 1 puts on
  every enemy it hits (`talent:demetr:means`, one buff per enemy refreshed by each hit, `def_dec_duration`).
- 淬羽赫默 `char_1031_slent2` S3 → `slent2_skill_03_buff_02`: the client's `AuraAbility` creates it on an ally's
  `ON_BEFORE_TRY_SET_HP_ZERO`; the kit's `slent2:grave` (S3's 免死, `grave_duration`) is that ally's buff.
- 赤刃明霄陈 `char_1050_chen3` S3's 归鞘 → `chen3_skill_02_buff_01` / `chen3_skill_02_f_buff_02`: the client's
  `chen3_s2[respawn_buff]` (the front key carries the back one through `refs`); the kit's `skill:chen3:respawn` is the
  6 s ATK / dodge state after the revive.
- 老鲤 `char_322_lmlee` S2 → `lmlee_skill_02_debuff_hit` at each hit: the client's `lmlee_s_2[paper]` buff fires it on
  `ON_TAKE_DAMAGE`, which is exactly the kit's damage counter on the mark; played as a one-shot through
  `battle.fx('official', { officialKey })` at the marked enemy.

Checked and left open: 司霆惊蛰 S1's three `leizi2_skill_01_buff_01…03` (a 0.5 s burst's left / front / right loops on a
0.1 s trigger, no single moment to hang them on); Mon3tr S1's `monstr_skill_01_buff` (`monstr_s_1[ready]` is the waiting
重构体's ready state, which the kit has no status for); 假日威龙陈 S2's `chen2_skill_02_buff_01_*` (the `[eff_cond]`
pattern again, and her record's S2 state has no marker buff).

While checking the corpus, `roster-033` (act3 v3.1) was found stale from §2.21's `status: 'ethanPoison'` (伊桑's poison
loop, added without an act3 regeneration): the digest's `events.status` 5 → 9. It is regenerated in its own commit
(`test(golden): act3 roster-033 …`); the 老鲤 rows move `roster-020`'s `events.fx` (`official` +2) in theirs.

### 2.35 Reading the buff templates themselves: the `conditional` queue decoded (same day)

The conditions the extractor could not evaluate are **in the client data**: every buff template in
`config/buff_template_holder.ab` has an `eventToActions` graph whose `SerializedState` is a JSON node tree. A small
UnityPy dump (the same `AssetEnv` the extractor uses) prints it, and the nodes are self-describing:
`CompareCharSkillAvailableCnt` (stored charges, `_condType` EQUALS/GE/LE and `_count`), `CheckBlocked`, `IsElementDamage`,
`CheckContainsCardBuff` (`_key`), `CheckFaceLOrR`, `CreateBuff` (`buffKey` + `overrideEffectKey`), `CreateEffect`. Every
remaining operator row was re-read that way, and **three families** came out:

**Stored-charge visuals** (`CompareCharSkillAvailableCnt`; one layer per level):

| unit | row (client) | condition | sim marker → prefabs |
|---|---|---|---|
| 灵知 S2 | `gnosis_s_2[eff_cond]` | charges **= 1** → `gnosis_skill_02_buff_01`; **≥ 2** → `_02` | `gnosis:s2c1` / `gnosis:s2c2` |
| 流明 S2 | `lumen_s_2[eff_cond]` | **= 1** → `lumen_skill_02_buff`; **≥ 2** → `_02` | `lumen:s2c1` / `lumen:s2c2` |
| 至简 S2 | `malist_s_2[eff_cond]` | any charge (`CheckCharSkillAvailable`) → weapon + body | `malist:s2ready` → both |
| 假日威龙陈 S2 | `chen2_s_2[eff_cond]` | skill on: base always, full with the 蓄力 mark; off: ≥1 base, ≥2 full | `chen2:s2half` / `chen2:s2full` |
| Mon3tr S1 | `monstr_s_1[ready]` | **≥ 1** | `monstr:s1c` |
| 司霆惊蛰 S1 | `leizi2_s_1[effect_controller]` | cumulative: ≥1 → `_01`, ≥2 → `_02`, ≥3 → `_03` | `leizi2:s1c1/c2/c3` |

**A kit state that already existed**:

- 菲莱 S2 `philae_s_2[atk]`: `ON_APPLYING_MODIFIER` + `IsElementDamage` → loop `philae_skill_02_buff_02` and intro
  `philae_skill_02_start_02`. The kit's `skill:philae_rage` is exactly the ATK bonus after element damage; the intro is
  now played at that moment, the loop rides the display list.
- 止颂 S2 `lessng_s2[eff_manager]`: `CheckBlocked` → `lessng_skill_02_buff_2` while he blocks, marker `lessng:s2block`.
- 浊心斯卡蒂 S1 `skadi2_s_1[protect]`: `ON_TAKE_DAMAGE` → `skadi2_skill_01_hit` on her (the transferred share) and
  `skadi2_skill_01_hit_02` on the ally; the kit's transfer plays both as one-shots.
- 赤刃明霄陈 `chen3_s2[respawn_buff]`: `ON_OWNER_LOCATE` creates both `chen3_skill_02_buff_01` and `_f_buff_02` (§2.34).
- 耀骑士临光 S3 `nearl2_s_3[effect]`: `CheckContainsCardBuff` `nearl2_t_1` → `nearl2_buff_01_start` (node `ComboEffect`):
  PRTS 备注 "携带三技能在场时，若最新部署的干员（包括耀骑士自身）属于卡西米尔阵营时，剑身则会散发光辉" — the kit's
  deploy-order tracker gives the marker `nearl2:s3combo` while S3 runs and the latest deployed operator is 卡西米尔 (her
  own deployment included).
- 余 S3 `yu_s_3[ally]`: the raw node tree (the earlier summary stopped at `SwitchDirection`) shows
  `FilterDamageModifer` (MAGICAL) + the source/target row/col comparison → `ApplyElementDamage` (FIRE,
  `ep_damage_ratio`) + `CreateEffect yu_skill3_annex_02` on the enemy: exactly the kit's wall-burn `damaged` branch, which
  now plays the spark.
- 予愿安洁莉娜 S3 `aglna2_s_3[mode]`: `CheckFaceLOrR` → **one** wing. The renderer now picks it: `FACING_LOOPS`
  (`skills.js`) names the pair, `wiring.status` chooses by `settledFacing`, and `UnitView.sync` re-reports the buffs when
  the settled facing changes (the client re-checks on every trigger the same way).
- 跃跃 S1 `caper_s_1[effect_trigger]`: the `_buffs` blackboard carries `sp_ratio` = 1.0, so the `FilterByTargetSpRatio`
  row is "SP full" — the ready glow `caper_skill_01_buff` (`caper:s1ready`).
- 阿斯卡纶 S2 `ascln_s_2[enemy]`: the slow mark the kit puts on a hit enemy (its `ascln:gift:<source>` buff) wears
  `ascln_buff_01` (prefix entry), and the client's `ON_OWNER_KILLED` spark `ascln_skill_02_death_01` now plays at the
  marked enemy that dies, next to the kit's 第一天赋 spread.

**The last one** (the hidden tier-5 file had misled the first pass):

- 魔王 S2 `cetsyr_s_2`: the row is `ON_OUTPUT_DAMAGE` → CreateBuff `cetsyr_s_2[unmoveable]` (effect
  `cetsyr_skill_02_tie`, life `unmoveable_duration` 3 s) — the 束缚 mark on an enemy a 微尘 hits. The skill **is
  reachable**: the 干员配置 screen picks every chess's skill (DESIGN §16, the official rule "开始游戏前…可以调整干员携带的
  技能和模组"). The tier-4 kit (`chess_char_4_25-cetsyr.js`) already implements S2 (6 motes at `outside_radius` 2, 220 %
  true damage, 3 s bind, the `inspire` aura at 65 % of her ATK); the **tier-5** file (`chess_char_5_09`) is the hidden
  record's older variant, which is what made the earlier note say "S2 missing". The bound enemy now wears the marker
  `cetsyr:tie:<source>` (prefix) for the same 3 s, which plays `cetsyr_skill_02_tie`.
- 黑 `shwaz_t_1` → `buff_defdown` and 冻河 `tocka_s1` are already the generic statuses (§2.21 / §2.33).

No operator `conditional` row remains open.

The charge markers are inert display buffs (`FX_BUFF_KEYS` → `snap.fxbuffs`); they change no number, and only the
one-shots move the golden corpora (`events.fx`: default `roster-006/008/029/031/035/037` and `fields boss-boss_5-pair`,
act3 v3.1 `roster-046`).

### 2.36 The last enemy mechanism gaps: springs, echoes, dust — and two dead ends (same day)

- **碎铳之簧 a/b/c** (`enemy_9018_actrpa` / `_9019_actrpb` / `_9020_actrpc`, `bosses.js` `kitSpring`): the client's
  `actrpa_t_1` / `actrpb_t_1` / `actrpc_t_1` are INFINITY loops on the shielded owner — the kit's `boss:springShield`
  is exactly that state, so a display marker `boss:springFx:<kind>` (`arts` / `element` / `hits`) is added with the
  shield and removed on its break/drop; the three loops (`enemy_actrpa_shield` / `enemy_actrpb_shield` /
  `enemy_actrpc_shield`) ride the snapshot list. 9018 alone has the `ON_TAKE_DAMAGE` spark `enemy_actrpa_shield_hit`
  (played in `hitIn` while the shield is up).
- **MoveToHunter** (9018 / 9020; 9019 has no second talent): the mode is the kit's dash — every operator first trampled
  takes the aura's physical hit, so `enemy_actrpa_skill_a_hit` now plays on that unit (`actrpa_s_1[damage]` /
  `actrpc_s_1[damage]` create the effect on the buff owner).
- **“余音”** (`enemy_9023_acdums`, `bosses.js` `setEchoForm`): `acdums_t_1`'s `ON_TAKE_DAMAGE` → `enemy_acdums_switch`.
  The kit switches the form after the strike count (or 断弦之奏 flipping gold to dark), which is the moment; the birth
  form takes a `{ silent: true }` so no switch effect plays at spawn.
- **后兽** (`enemy_2123_dyjsww`, `regulation-bosses.js` `kitTail`): `ReturnToDust`'s aura buffs the units it turns to
  dust; they leave the board the same tick, so the loop row has no carrier — the hit effect
  `enemy_dyjsww_c1_talent_02_range_01` plays at the leaked unit's position, which is the visible part.

Two are **dead content in this mode**, now recorded instead of "unknown":

- **投石车** (`enemy_10162_mnctpt`): its talent toggles on `trap_pirene_func[enemy][real]`, and no 规程 field has the
  pirene trap (`regulation.js`'s own note). There is no state to open the toggle, so `enemy_mnctpt_buff` cannot play.
- **萨卡兹骸骨卫士长** (`enemy_1363_spnshd_2`): `BmbcarBuff` is an `AuraAbility` whose buff carries only the loop
  `enemy_spnshd_debuff_2` and an abnormal flag (13) with the audio signal `bmbcar_unmovable`; the aura's carrier (the
  anti-witchcraft bomb car) exists nowhere in this mode's data — `bmbcar` appears only in the extracted effect name. No
  sim moment, no art to hang it on.

Golden: the new one-shots move the default `fields` (six scenarios) and act3 v3.1 `roster-011/059` + two `fields`
scenarios; reverting only `bosses.js` / `regulation-bosses.js` makes both corpora match again (attributed), regenerated in
their own commit. The shield loops are display list entries (inert buffs), so they change no number.

### 2.37 Element burst sounds: the client's own `ep_break_*_audio` banks (same day)

The client's element gauge has an official burst sound per element, carried by buff signals rather than by the effect
prefab (the `common_*damage_hit` prefabs have no audio node at all):

| element | client bank | file |
|---|---|---|
| 灼燃 `burn` | `battle.ON_BUFF_START.ep_break_fire_audio` | `Battle/b_char/b_char_fireharm` |
| 侵蚀 `erosion` | `battle.ON_BUFF_START.ep_break_water_audio` | `b_char_waterharm` |
| 神经 `neural` | `battle.ON_BUFF_START.ep_break_sanity_audio` | `b_char_energyharm` |
| 凋亡 `apoptosis` / 坏死 `necrosis` | `battle.ON_BUFF_START.ep_break_dark_audio` | `b_char_darkharm` |
| 狂躁 `anger` (no sim gauge) | `battle.ON_BUFF_START.ep_break_anger_audio` | `b_char_angerharm` |

`tools/assets/audio.mjs` now lists them as `BATTLE_SFX` cues (`elementBurn` / `elementWater` / `elementDark` /
`elementSanity` / `elementAnger`), and `public/js/audio.js` maps the sim's `fx('burst', { element })` to the cue
(`ELEMENT_BREAK_CUE`; `necrosis` borrows 凋亡's, being the engine's legacy gauge). The clips are the client's own; the CN
client's `audio/sound_beta_2` tree has no `battle` bundle for them, so they were fetched from the plan's AA2 alternative
(`ArknightsAssets2`), and `data/assets.json` was extended **additively** (the same five leaves + `stats.files` +5 /
`stats.bytes` +79,257, `hash` recomputed with `contentHash`): the full `fetch-assets` run keeps the current manifest
because 85 unrelated leaves (new operators' avatars / illustrations / some voices) have no file upstream — the shrink
guard refuses, and the element cues were merged into the otherwise unchanged manifest instead. Files that the aborted run
had downloaded but the manifest does not reference were removed again. The **gauge fill** (element hit) itself has no
official cue in `audio_data.json` (only the burst does), so it stays silent.

### 2.38 官方化尾巴恢复：洛洛 / 夕 的层数视觉、琳琅诗怀雅复活、寒芒克洛斯暴击 (2026-12-09)

Owner resumed the officialisation tail (docs/research/18-tech-debt.md §0). Four TD-2 rows now have their client signal,
re-read from `config/buff_template_holder.ab` (UnityPy `_templates`, the §2.35 method):

| unit | client row | template evidence | sim |
|---|---|---|---|
| 洛洛 `rockr_t_1` | `rockr_buff_01` | `CreateBuff rockr_t_1[atk]` (ATK modifier, INFINITY, **no fx**) → `FilterByBuffStackCount` (`_stackCountKey = max_stack_cnt`, EQUALS) → `CreateBuff rockr_t_1[effect_1]` (`fx = rockr_buff_01`, INFINITY, derived) | `rockr:rock` keeps the ATK stacks; a new inert marker `rockr:max` exists only at the cap → `EXTRA_STATUS_LOOPS['rockr:max'] = ['rockr_buff_01']` |
| 夕 `dusk_t_1` | `dusk_buff_03_start` / `_02` | `CreateBuff dusk_t_1[atk]` (fx `dusk_buff_03_start`, INFINITY) → `FilterByBuffStackCount` (`max_stack_cnt`, EQUALS) → `CreateBuff dusk_t_1[effect]` (fx `dusk_buff_03_start_02`, INFINITY) | kit's 化境 `dusk:realm` stacks → base loop; marker `dusk:realmMax` at the cap → the `_02` layer |
| 琳琅诗怀雅 `swire2_t_2` | `swire2_buff_02_start` | event 82 (`ConsumeTrySetHpZeroModifier`) → `CreateBuff swire2_t_2[heal][eff_buff]` (fx `swire2_buff_02_start`, LIMITED) | 破财消灾's paid save plays `fx('official', { officialKey: 'swire2_buff_02_start' })` beside the generic revive |
| 寒芒克洛斯 `kroos2_t_1[critical]` | `kroos2_attack_hit_02` | event 14 → `Dice` + `AtkScaleUp` → `CreateBuff stun` + `CreateBuff kroos_t_1[critical_effect]` on the **target** (fx `kroos2_attack_hit_02`, LIMITED) | 中的's crit branch plays the same official key on the target; the attack rows keep riding TalentFx's `extraAttack` |

The two loops ride the existing display whitelist (`shared/constants.js` `FX_BUFF_KEYS` + `skills.js` `EXTRA_STATUS_LOOPS`),
the markers carry no modifiers and no persistence (both talents reset on redeploy). The two one-shots are sim `official`
events, so the golden moved only `events.fx` / `fx.official` (roster 3 scenarios, bonds 4): attributed with
`npm run golden:attrib -- --paths server/sim` (baseline matched with the change reverted; HEAD corpus mismatched with it),
then regenerated in its own commit. `public/js/render/fx/official.js` was rebuilt (the new keys are now referenced).

## 3. Verification

- `node tools/vfx-skill-coverage.mjs`: enemy skills **87 planned / 0 unmapped**; the 14 keys are all placed.
- `node --test test/render/vfx-*.test.js test/render/new6-fx-alignment.test.js test/render/unitview.test.js`:
  all pass (381 tests at this point).
- New: `test/render/vfx-element.test.js` (element hit / burst and the generic-status guard), the
  `EFFECT_USE_OVERRIDES` case in `test/render/vfx-skills.test.js`, the stealth-flag case in
  `test/render/unitview.test.js`, and `test/sim/snapshot-flags.test.js` + the camou case in `unitview.test.js` for
  §2.5. The camouflage snapshot bit moved only `.snaps` in `test/golden/{roster,bonds,diy}.json` (regenerated
  separately).

## 4. Next batches (not in this one)

1. **Enemy own attack rows** 295 / 350: an audit of `data/enemies.json` × `index.units` finds 105 with attack rows, **122 combat-only** (their blocked melee blow already plays the mode's `combat` — no gap), and **22 with neither**. Of those 22, most are specials with no normal attack or whose hit is a skill/talent already bound; the real remaining candidates need the per-unit pass, not a blanket fallback.
2. **Enemy talents** 197 / 262 bindings: the §2.6 pass binds eight `no-trigger-signal` entries (181 → 189, 11 → 3),
   §2.8 binds six more passive loop bindings (189 → 194, `unmapped` 31 → 26), §2.11 adds the duphlx aura (194 → 196)
   and the vts equipment kit fx, §2.12 binds acbunn's combat toggle (196 → 197); the 26 `unmapped` / 25 `no-effects` /
   7 `targets-only` / 4 `toggle-no-signal` remain. Explicit runtime tables / kit fx now play 17 of the otherwise-undrawn
   rows (14 tables + 3 vts). The next step is per-unit signal work (a kit `fx` or a status the client sees), not a
   blanket `when:null` rule.
3. **3 skills absent from the index**: `enemy_1174_duholy` / `_2` `flame`, `enemy_9023_acdums` `skill` — audited: the units have no skill nodes in the index (their data lists a skill the prefab does not carry). The visuals are already owned by other entries: duholy's `flame` is the passive `refracting` talent loop `enemy_dushdo_2_buff_01` (`talent:passive`), and acdums' skill is its common abilities (`enemy_acdums_a_skill_start`, `_b_skill_start`, `_a_skill_start_2`). No missing effect; the coverage tool's `enemy-skill` label is a data/prefab classification difference. Keep as a note rather than an extraction.
4. ~~**迷彩**: split it from 隐匿 (a separate `UF` bit or a status event), map `common_buff_micai_01..03`, and keep
   the ally's see-through alpha; do not reuse `common_stealth`.~~ **Done in §2.7** (`UF.CAMOU` + `common_buff_micai_01`).
5. **Element gauge HUD**: the bar/disc is still procedural (`render/textures.js` `hudRings`, documented as no
   battle-HUD sprites in the extraction); extract the client's gauge sprites if available, else keep the drawn
   fallback.
6. **Element burst per element**: only `common_waterElementExplosion` exists in the effects bundles; find the other
   elements' burst prefabs (client `common.ab` / `pkgrps`) or confirm water is the shared one.

## 5. File map

- `public/js/render/vfx/skills.js` — `EFFECT_USE_OVERRIDES`, `place`
- `public/js/render/vfx/talents.js` — `TALENT_WHEN_OVERRIDES` (no-`when` general abilities in their modes), `TALENT_LOOP_OVERRIDES`, `AdvancedCompoundToggleChecker` fields
- `public/js/render/vfx/wiring.js` — `ELEMENT_TYPES`, `ENEMY_DEATH_FX`, `ENEMY_DAMAGE_FX`, `ENEMY_BIRTH_FX`, `ENEMY_FLAG_FX`, `damage`, `spawned`, `flagFx`, `simFx('burst')`, `death`
- `public/js/render/units.js` — stealth flag → `ctx.onFlagStatus` in `sync`; camou bit → the same; the see-through alpha
- `public/js/render/app.js` — `ctx.onFlagStatus`
- `shared/constants.js` — `UF.CAMOU`
- `server/sim/content/bosses.js` — vts equipment `officialKey` / `officialId`
- `server/sim/snapshot.js` — `flagsOf` splits 隐匿 / 迷彩
- `public/js/render/style.js` — the camou status icon
- `tools/local-extract/fx.py` — `FX_GENERIC.element` / `elementBurst`, `status.camou`
- `public/assets/local/fx/{index.json,prefabs/common_*damage*,tex/…}` — the extracted official prefabs
- `test/render/vfx-element.test.js`, `test/render/vfx-skills.test.js`, `test/render/vfx-talents.test.js`, `test/render/vfx-deathfx.test.js`, `test/render/vfx-enemyfx.test.js`, `test/render/unitview.test.js`

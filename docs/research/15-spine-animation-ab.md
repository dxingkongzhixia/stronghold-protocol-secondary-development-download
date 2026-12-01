# 15 · 官方 Spine 动画转场与攻击节奏（从客户端 AB 直接读取）

Owner question (2026-11-28): "你是按官方的改的？" — the answer is now split into what is read from the client
[DATA], what is inferred from field names / public mechanics notes [STRONG], and what is **not** official
(presentation accents). This note records the extraction so the numbers can be checked and re-run.

## 0. TL;DR

1. **Official transitions are mostly hard cuts.** 197 of 221 default operators have `defaultMix = 0` and no custom
   pair. Only **24** have authored `from → to` mixes, in **clip seconds** (0.1 / 0.2 / 0.333).
2. **`SkeletonGraphic.timeScale = 1.0`** on every inspected battle graphic; the battle **Front / Back** models point
   at `char_<id>_SkeletonData`, which is the asset that carries the mixed pairs. The extra `Spine` object points at
   `build_<id>_SkeletonData`, which has no custom pairs.
3. **Normal attacks are `_timeMode = 0`** (FROM_ATTACK_SPEED) in all 629 extracted normal-attack abilities;
   `_preDelay = 0` in 625. `_maxAnimScale` is the maximum **stretch / slowdown** (1.0, 2.0, …), not a speed-up cap;
   the public mechanics note gives the speed-up floor as **0.1×**.
4. **`_onlyPlayBeginAnimWhenFirstAttack = 1` in 98 of 107** begin-animation configs. Official normal attacks lead
   with `Attack_Begin` only on the first attack of an engagement; later attacks start at the loop.
5. The renderer now uses the 219 extracted default-operator tables (`public/js/render/spineMix.js`) and plays the
   normal-attack Begin only on the first attack. The non-official impact accents (contact hold / pose pop / recoil)
   are **off by default** (`settings.spineImpactAccents`, hidden A/B switch).

## 1. Method [DATA]

Source: a local Windows client bundle tree
`.cache/client-bundles/<client>+<res>/Windows/chararts/*.ab` and `.../charpack/*.ab`.
The bundles use the LZ4AK variant; `tools/local-extract/aklz4.py` registers the decoder, then UnityPy 1.25.4 reads
the objects.

For an operator `charId`:

- Load `chararts/<charId>.ab`.
- Find the `SkeletonGraphic` components (`m_Script.m_PathID = 175525945580115722`) on the `Front` and `Back`
  GameObjects.
- Resolve each `skeletonDataAsset` PPtr to its `SkeletonDataAsset` (`defaultMix`, `fromAnimation`, `toAnimation`,
  `duration`).
- Record the values only for the Front / Back asset; do not use the `build_*` asset behind the `Spine` object
  (it has no authored pairs).

The same bundles' `charpack/<charId>.ab` hold the ability components: `_timeMode`, `_preDelay`, `_maxAnimScale`,
`_minAnimScale`, `_beginAnim`, `_oneshotAnim`, `_endAnim`, `_onlyPlayBeginAnimWhenFirstAttack`,
`_recalculatePlaybackSpeed`, `_convertCastEndToAttachFinish`.

The output is `tools/assets/spine-mixes.json` (source data, 219 models) and the generated
`public/js/render/spineMix.js` (runtime table). The runtime imports the generated module directly; `data/assets.json`
is untouched, so a machine without the client bundles still builds and runs.

The enemy battle prefabs (`battle/enm_pfb_*.ab`, container `/enemies/<id>.prefab`) are read the same way: the
`Graphic` MonoBehaviour's `_animations` (animKey → clip, loop, speed, ignoreMissing) and `_mixSettings`, the `Spine`
object's starting `_animationName`, every ability component (`_animKey`, `_endAnimKey`, `_timeMode`, `_maxAnimScale`)
with its prefab path (`…/Body/Attack` or `Combat`, `…/Skill[s]/<key>`, including the children of a selectable group),
and the `_default` / `_down` / `_up` animation overrides (beginAnim / loopAnim / endAnim) that name the clip for an
ability whose own `_animKey` is empty. `tools/local-extract/enemy_prefab_anim.py` writes
`tools/assets/spine-enemy-prefabs.json` (243 prefabs); `tools/assets/spine-enemy-tables.mjs` turns it into the
runtime tables in §7.1.

## 2. Mix table [DATA]

| Measure | Value |
|---|---|
| Default operators in `data/assets.json` | 221 |
| Extracted mix tables | 219 |
| No client table (renderer fallback) | `char_1012_skadi2`, `char_4228_closur` |
| `defaultMix = 0`, no pairs | 197 / 221 |
| Authored mixes | 24 / 221 |
| All `SkeletonDataAsset` values (including skins) | 1363 × 0.0, 7 × 0.1, 2 × 0.2 |
| All `SkeletonGraphic.timeScale` | 1.0 (1372) |
| Assets with any `from`/`to` pair | 58 |

Representative authored pairs:

| operator | pair | clip seconds |
|---|---|---|
| `char_102_texas` 得克萨斯 | `Idle -> Attack_Loop`, `Attack_Loop -> Idle` | 0.2 |
| `char_103_angel` 能天使 | `Idle -> Attack`, `Attack -> Idle` | 0.2 |
| `char_107_liskam` 临光 | `Idle -> Attack_Loop`, `Attack_Loop -> Idle` | 0.1 |
| `char_1013_chen2` 陈2 | `Skill_Loop/Skill_1_Loop -> Idle/Attack` | 0.1 |
| `char_134_ifrit` 伊芙利特 | `Skill_2_Loop -> Idle` (Front also `Skill_Down_2_Loop`) | 0.2 |
| `char_1015_aglna2` 安洁莉娜2 | `Skill_3_Loop ↔ Skill_3_Move` | 0.1 / 0.2 |
| `char_1023_ghost2` 幽灵鲨2 | `Idle_B ↔ Die_B` | 0.2 |
| `char_128_plosis` 白面鸮 | `Idle -> Skill_Loop` 0.2, `Skill_Loop -> Idle` 0.333 | 0.2 / 0.333 |

The values are **clip seconds**. In the 2× battle the clip clock runs twice as fast, so a 0.2 clip mix is 0.1 real
seconds — the renderer must not multiply these values by the battle rate.

## 3. Normal-attack ability fields [DATA]

629 normal-attack abilities (`_animKey = 'Attack'`):

| Field | Distribution |
|---|---|
| `_timeMode` | 629 × 0 (FROM_ATTACK_SPEED) |
| `_preDelay` | 625 × 0; 2 × 0.2, 1 × 0.5, 1 × 0.533 |
| `_maxAnimScale` | 1.0 ×424, -1 ×124, 2.0 ×41, 1.1 ×27, 1.5 ×6, 1.2 ×4, 1.3 ×3 |
| `_minAnimScale` (only some abilities carry it) | -1 ×107, 1.0 ×1 |
| `_beginAnim` configs | 107, of which `_onlyPlayBeginAnimWhenFirstAttack = 1`: 98 |
| `_beginAnim` names | `Attack_Begin` ×67, `Attack_Pre` ×2, `Attack_Start` ×2, the rest skill/reload begins |
| `_oneshotAnim` names | `Attack_Loop` ×43, `Attack` ×19, `Attack_A/B/C` ×11, the rest skill loops |
| `_endAnim` | empty ×106, `Skill_End` ×1 |
| `_recalculatePlaybackSpeed` (cast abilities) | 0 ×1241, 1 ×2 |
| `_convertCastEndToAttachFinish` | 0 ×1216, 1 ×27 |
| `_preDelayFactor` | 0 ×1241, 1.16 ×2 |

`_maxAnimScale` is the maximum **stretch** (slower than 1×) for a slow attack; the public mechanics note says a
FROM_ATTACK_SPEED animation may stretch up to `maxAnimScale` and shrink down to **0.1×**. It is not an upper
speed-up cap. `-1` is a “not set / class default” value in this dump and is not treated as a number.

## 4. What the renderer now does

- `public/js/render/spineMix.js`: the 219-model official table. A model in `OFFICIAL_SPINE_MIX` with no
  `SPINE_MIXES` entry is `{ default: 0, pairs: {} }` — a hard cut.
- `SpineActor._officialMix(from, to)`: exact pair in clip seconds, else `default`. An attack's `End` clip is not in
  the table; `Attack_End -> Idle` falls back to the authored `Attack_Loop -> Idle` pair so Texas / Liskarm keep their
  official fade.
- `SpineActor.beginOnce` (operators): `Attack_Begin` plays on the first attack of an engagement. Later attacks skip
  it; `attackAhead` still predicts the loop's strike. A model with **no** Begin also predicts its loop's pre-strike
  wind-up (upstream's look-ahead does this; the old code gave up), so the strike frame lands on the event and a
  `preDelay` can be honoured. Moving, a stun, a skill ending, a redeploy / death / revive, or a stale gap
  (`> 1.6 × interval`) starts a new engagement.
- `public/js/render/spinePacing.js`: the extracted `_maxAnimScale` of 176 default operators (18 above 1). `SpineActor`
  keeps `timeScale >= 1 / maxScale`, so a slow attack stretches up to the official cap; the `attackAhead` rhythm uses
  the same floor. A model without the table keeps `maxScale = 1` (no stretch). `preDelay` now makes the wind-up wait
  (capped at 75% of its natural window) before compressing into the remaining lead, so the strike still lands on the
  `atk` event. `public/js/render/spineSkillPreDelays.js` carries the five operators whose **skill attack** clip has its
  own `_preDelay` (`char_107_liskam`, `char_196_sunbr`, `char_4027_heyak`, `char_4202_haruka`, and `char_1043_leizi2`'s
  begin/end values, which are not attack loops); while the skill is on, its attack uses that clip's delay instead of
  the normal-attack one. `public/js/render/spineSkillTimeModes.js` carries the 13 operators' non-zero `_timeMode` clips
  (1 FROM_ANIMATION, 2 SPECIFIED): a non-zero skill attack clip plays at its own speed (`timeScale = 1`) instead of
  being paced over the attack interval. On this roster all 13 entries are Begin/End clips, so the current attack
  loops keep FROM_ATTACK_SPEED pacing; the path is ready for a team slot whose loop carries a non-zero mode.
- `public/js/render/spineRoleData.js`: the official `chararts/DefaultSkin._animations` Attack role mapping
  (`Attack_Begin` / `Attack_Start` / `Attack_Pre` -> `Attack` / `Attack_Loop` -> `Attack_End`), 193 default operators,
  26 with an explicit begin or end. `SpineActor` applies an override only when the skeleton has the clip, fixing
  models the generic resolver missed (斯卡蒂 `Attack_Begin`/`Attack_End`, 陈 `Attack_Pre`, 左乐, 临光2 …).
  The same bundles' `_mixSettings` are **transition clips** (source -> target plays `mixAnimName`), not crossfade
  durations. `public/js/render/spineTransitionRoles.js` fills the 10 models where a rule names an Attack / skill-slot
  begin or end that `data/assets.json` lacks or differs (e.g. `char_1046_sbell2` uses `Skill_2_Begin`/`Skill_2_End`
  as its attack; `char_344_beewax`, `char_388_mint`, `char_4064_mlynar`, `char_426_billro`, `char_486_takila` attack
  ends; `char_2012_typhon`, `char_4098_vvana`, `char_4133_logos` skill ends; `char_486_takila` skill 1 end). The
  explicit state machine still plays them; the full generic transition-clip dispatcher is not needed yet. A rule is
  applied only when the skeleton actually has the named clip (`char_322_lmlee`'s `Skill_End` is not in its skeleton,
  so its `Skill_3_End` stays).
- Models with no table (the two missing operators, enemies, tokens, local-client models, skins) keep the renderer's
  previous real-second fallback. This is why the change is data-driven rather than a global switch.
- `public/js/render/spineStrikeSlots.js`: the three upstream attack-class skill slots (`enemy_1516_jakill`
  `C1_Skill`/`C2_Skill`, `enemy_9019_actrpb` `Skill_b`, `enemy_9020_actrpc` `Skill_c`). `UnitView._strikeClip` reads
  them when `entry.anims.skills` has no slot, and the cast look-ahead / `onAttack` play them in place of the attack.
- `public/js/render/spineEnemySkills.js`: the upstream `PREFAB_SPINE_ROLES` enemy table (12 battle prefabs), used
  before the manifest's name-resolved slots. It fixes cases where `Skill_n` does not mean slot n-1 (泥岩 slot 0
  `Skill_2` / slot 1 `Skill_1`, 昆图斯' ten Tidewater/Rockfall/SummonTentac/Doom slots, 「自在」's two ShieldBurst
  forms, etc.) and carries the strike flags. Slots whose clip the skeleton lacks are ignored in `_applyRoles`.
- `public/js/render/spineEnemySkillsAuto.js` (74 enemies, 106 slots): for the rest, `data/enemies.json`
  `skills[slot].prefabKey` -> `public/assets/local/fx/index.json` `units[id].skills[key].abilities[0].animKey`
  -> the official battle prefab's `_animations` clip (the first pass treated the animKey as a clip name, which missed
  6 models / 10 slots and played no clip where the key names none, e.g. `Skill` -> `1to2`; the fx index's mode
  choice is kept, and a selectable group's child names the clip when the group node has no `animKey`). A skill whose
  ability has **no** `_animKey` but carries the prefab's `_default` animation override (or sub-abilities with
  `_Begin` / `_Loop` / `_End` names, e.g. `BuildBridge`) gets the full official `begin / loop / end` triple
  (16 slots: 重弩突袭者 / 萨卡兹王庭军精锐术师 `Skill_Begin/Loop/End`, 乌顶巨角卢鲁 `Skill_Begin/Skill_Idle/Skill_End`,
  扎罗's A/B sets). Each slot also carries the matched ability's official `_timeMode` (62/106 non-zero: 1 own
  speed, 2 specified, 3 an unlabelled mode treated as own speed), `_preDelay` (7 slots, e.g. 萨卡兹王庭军精锐术师
  0.6 s, 复核洋流使者 2 s), `wait` (13 slots where `_waitForAttackEvent = 0`) and `loops` (the prefab's
  `_animations.loop`: 16 held triples are 1, 90 loop-only one-shots are 0). The hardcoded
  upstream entries above win where present (they add `via` / `strike` / extra slots the auto pass cannot know); the
  auto table fills the remaining enemy prefabs instead of falling back to the manifest's name-resolved slot.
  Source `tools/assets/spine-enemy-skills-auto.json`; regenerate with `node tools/assets/spine-enemy-tables.mjs`.
- `public/js/render/spineEnemyRoleFixes.js` (7 models): the battle prefab's `Move` animKey -> its clip, which the
  name resolver cannot read (碎骨 `Move_01` -> `Move_02`; six stationary prefabs map `Move` -> `Idle`). The same
  generator writes it; hand-written entries in `spineEnemyRoles.js` win. Purely visual: the sim never reads the move
  clip, so no `data/enemies.json` or golden change.
- `public/js/render/spineEnemyPacing.js` (21 models): 19 prefabs' normal-attack `_maxAnimScale` (all 1.1) so a slow
  enemy attack may stretch like an operator, plus the normal-attack `_preDelay` of 喷气人 (0.63 s, with
  `_waitForAttackEvent = 0`) and 萨卡兹百夫长 (1.134 s); a model absent here keeps 1× / no pre-delay. Enemy normal attacks
  are `clipPerAttack`, so the renderer speeds a clip up for a faster interval and only slows it to this cap.
- `public/js/render/spineEnemyAnimationSpeeds.js` (32 models / 32 clips): the prefab `_animations.speed` per clip
  (大鲍勃 `Move_Loop` 0.45, 猎狗pro `Run_Loop` 1.2, 弑君者 `Move` 1.833 …), assigned like the operators' table so
  `_clipSpeed` scales the track and every window uses `duration / speed`.
- `public/js/render/spineEnemyRoles.js`: the prisoners' whole role set (`enemy_1116_liprr` / `_2`): the prefab starts
  on the grey `Idle3` / `Attack3` / `Die3` / `Move3` collar set, not the name-resolved red set. A whole-role override
  is filtered clip by clip; a missing clip leaves the manifest role in place.
- `public/js/render/spineAnimationSpeeds.js`: the official `_animations.speed` multipliers (4 default operators, 6
  clips: `char_017_huang` `Skill_2_Begin` 1.75, `char_173_slchan` `Skill_Start`/`Skill_End` 2,
  `char_350_surtr` `Skill_3_Loop` 1.3, `char_358_lisa` `Skill2` 1.3).
  `SpineActor._play`/`_queue` multiply the clip timeScale by it and use `duration / speed` for every window
  (attack sequence, skill begin/end, deploy, change, die).
- `settings.spineImpactAccents` (default false) gates the non-official contact hold / pose pop / recoil.
- `public/js/render/facing.js` (ported from mainline `dev@3af8a386d`, 2026-12-01): an operator's **model** turns toward
  the target of an attack when that attack starts, and holds that facing until the next one. Official rules: the
  `FaceSwitcher` mirror (right / left) and the Front ⇄ Back skeleton for a target above / below, over
  `FACING_TURN_S = 0.15` game s; `MapUtil.ParseDirection` + `_CalculateLOrRDirection` (dead zone |dx| ≤ 0.2 tile,
  too-close 0.25, horizontal addon 0.25). No turn for an area attack (`markAreaAttacks`: one source hitting more than
  one distinct target in a batch) and none while stunned / frozen / asleep. `UnitView.visFacing` is a getter now
  (`face.drawSign()` for an operator, the stored ±1 for an enemy), so every enemy walk / slide / knockback write keeps
  working; the turn's mid-way skeleton swap goes through `_facesUp` → `_wantsBack` → `_syncModel`, and `_holdAttack` /
  `_resumeAttack` continue the swing on the new skeleton. Our fork has no mainline equivalent of the attack-rhythm
  prediction, so `_predictWindUp` turns toward the nearest enemy of the range box (the same scan `ctx.hasTarget` seeds
  the first attack with) and `onAttack` corrects the turn at the strike.
  The scan is the unit's **rotated range grid** (`render/targetPick.js` over `ui/facing.js` `rangeTiles`, the rule the
  battle uses: `[dRow, dCol]` relative to facing RIGHT) plus, for a blocker, the four tiles it blocks (the sim's
  targeting priority 1 — 强攻手's range grid is only the tile it stands on). The predicted wind-up prefers the enemy the
  unit was last attacking while that one is alive and close (`UnitView._liveTarget`), so a melee operator keeps facing
  the enemy it blocks instead of a nearer-looking one in another lane.
- `public/js/render/faceModes.js` (**generated** by `tools/local-extract/face_modes.py` from this installation's client,
  `charpack/char_*.ab` ability components: `_faceToTarget` / `_faceToDefault` / `_faceToFront` /
  `_faceToFirstCastTarget` / `_forceFaceToDirection` / `_checkFaceToFirstCastTargetDownAttack`, plus `_animKey`,
  `_upAnimKey`, `_downAnimKey`, `_escapeTime`): **111 operators / 470 rows**, all-Target operators omitted. The client
  version used (2026-10-20, manifest V079) reproduces the mainline's table for 108 of its 109 operators (the one
  difference is a 3-decimal rounding) and adds `char_4170_hdbell` and `char_4246_dminon`. `kind` comes from the
  prefab's `Modes/<Default|S*|…>` root (`Default` → attack, `S*` → skill, other roots → other). `UnitView._faceMode`
  picks the row of the running clip (`faceModeFor`): `none` keeps the facing, `Default` returns to the deployed facing,
  `Front` mirrors only, `FirstCastTarget` holds the skill's first target; `ForceToDirection` / `CheckDownAttack` name
  `up` / `down` clips and are not played by themselves. A normal attack whose target is straight **below** (the
  four-direction rule: DOWN) plays the model's `attackDown` role (`Attack_Down`, the official `_downAnimKey`;
  `shared/animRoles.js` resolves it, local-client models through `render/spineRoles.js`) instead of the normal `Attack`
  — sideways targets mirror, upward targets use the Back skeleton. `escapeTime` is carried but not read — the facing is
  held until the next attack starts. Regenerate after a client update; the file is data, not hand-edited.

## 5. Evidence levels and open gaps

**[DATA]** the numbers in §2 and §3; Front/Back → `char_*_SkeletonData` PPtrs; `timeScale` 1.0.

**[STRONG]** the runtime uses these tables as-is: the Front/Back graphics reference the mixed asset, and
`SkeletonDataAsset.defaultMix` is the Spine runtime's `AnimationStateData.DefaultMix` input. The field names
`_onlyPlayBeginAnimWhenFirstAttack`, `_timeMode`, `_preDelay`, `_maxAnimScale` match the public mechanics note
("FROM_ATTACK_SPEED, stretch up to maxAnimScale, shrink to 0.1, channeling loops at default speed").

**[NOT VERIFIED]** the `CharacterAnimator` code path that consumes the ability fields was not disassembled here, so
we cannot exclude a runtime override of `defaultMix`. The exact reset condition for “first attack” is inferred
(engagement ends on move / stun / skill end / stale gap), not read from code. `Attack_End` usage for normal attacks
is also inferred; the official `_endAnim` is empty for 106/107 begin configs. Two operators have no extractable
Front/Back table and keep the fallback. The `_maxAnimScale` table covers 176 of 221 default operators (the other 45
have no charpack normal-attack component on this client and keep 1×); `_preDelay` is applied to the wind-up wait,
including a skill's own attack delay while its skill is on; a non-zero `timeMode` skill attack plays at its own
speed (the current 13 entries are Begin/End clips, so no attack loop changes on this roster).

**[NOT OFFICIAL]** the previous 0.18 s idle / 0.04 s attack guesses, the 0.03 s contact hold, the 2.5 % pose pop and
the hit recoil. They remain opt-in only.

## 6. Upstream mainline (`origin/master`)

The mainline project (`sganggs/Stronghold-Protocol`) does **not** use the client's mix table: its `spine.js` sets
`stateData.defaultMix = 0.12` clip seconds and passes fixed mixes (`0.06`, `0.08`, `0.12`, `0.15`) at call sites. It
also does not implement `_onlyPlayBeginAnimWhenFirstAttack`; its `windUp` / `attack` play the attack loop only.

What upstream has **more complete** than us before this change:

- `SpineActor.strikePose()` — the attack clip's first `OnAttack` frame (we already had this).
- `SpineActor.castStrike(clip)` + `_attackClip()`'s `strike` override — an attack-class skill's slot clip (`strike:
  true` in the resolved roles) replaces the normal attack clip.
- `UnitView.onCast` / `_takeStrike` (STRIKE_WINDOW 0.25 game s) / `_turnClip` / `_turnCast` / `windUpCast`.
- `UnitView.windUp(lead, kind, castSlot, interval, target)` and `render/app/windup.js` (a module, not the inline
  look-ahead): reads a tick's `cast` and `rate` events, winds an attack-turn cast's own clip, and passes the last
  attack interval.
- `SpineActor.skillBeginPending`: a held begin/loop/end skill turned on during a stun plays Begin when the stun ends.
- `windSkip` / `windCastLeft`: the official cast effects that start with the wind-up read how far into the clip it
  began and how long the cast still runs.

This change ports those missing pieces (`render/app/windup.js`, `castStrike`, `onCast`, `windUpCast`,
`skillBeginPending`, `windSkip` / `windCastLeft`). Our official mix table and begin-once remain ours: they are
stronger evidence than upstream's fixed values, and the two mechanisms compose.

The **data** side is now carried by `spineStrikeSlots.js` and the fuller `spineEnemySkills.js` (12 upstream enemy
prefabs). Their manifests either have no `anims.skills` map or resolve the numbered names wrongly, so the renderer
supplies the official slots; a `cast` in the attack's tick or turn now plays the slot clip through `castStrike` /
`onCast` / `windUpCast`, and a normal skill cast swaps the actor's role set to the slot's begin/loop/end.

## 7. 后续工作（当前版本并不完善）

这轮不是“完成态”：它把能从当前客户端 bundle 直接取证的主要层接上了，但仍有明确缺口。下面按优先级记录。

### 7.1 已完成 / 已有数据

| 层 | 覆盖 |
|---|---|
| 官方 mix 表（`spineMix.js`） | 219 个默认干员；197 个默认硬切，24 个有 pair |
| 攻击角色覆盖（`spineRoleData.js`） | 193 个干员；26 个显式 begin/end |
| `_mixSettings` 缺角色（`spineTransitionRoles.js`） | 10 个模型 |
| 攻击/形态倍速（`spineAnimationSpeeds.js`） | 4 个干员、6 个 clip |
| 普攻 `_preDelay`（`spinePacing.js`） | 4 个干员 |
| 技能攻击 `_preDelay`（`spineSkillPreDelays.js`） | 5 个干员（雷子的 begin/end 不用于攻击循环） |
| 技能 `_timeMode`（`spineSkillTimeModes.js`） | 13 个 clip；当前全部是 Begin/End，没有攻击循环 |
| 敌方技能槽（`spineEnemySkills.js`） | 12 个上游手工 prefab |
| 敌方 prefab 原始表（`tools/assets/spine-enemy-prefabs.json`） | 243 个 prefab 的 `Graphic._animations`（animKey → clip / loop / speed / ignoreMissing）、起始 clip、mode 列表、每个 ability 的 `_animKey` / `_endAnimKey` / `_timeMode` / `_preDelay` / `_maxAnimScale` / `_waitForAttackEvent` 以及能力动画覆盖 `_default` / `_down` / `_up`（beginAnim / loopAnim / endAnim）；`tools/local-extract/enemy_prefab_anim.py` 抽取，`tools/assets/spine-enemy-tables.mjs` 生成 |
| 敌方技能槽自动补齐（`spineEnemySkillsAuto.js`） | 74 个敌人、106 个槽位；animKey 先按官方表映射成 clip（`Skill` → `1to2` / `Die_3`），组的子 ability 补齐（`store` → `Skill_2`），16 个槽位用官方 `begin / loop / end` 覆盖（`BuildBridge` 的 PreBuild/Building/Builded 合成三段、扎罗 A/B 套）；每个槽位带官方 `_timeMode`（62/106 非 0）、`_preDelay`（7 个）、`_waitForAttackEvent`（13 个为 0）和 `_animations.loop`（16 个 held=1 / 90 个 one-shot=0） |
| 敌方普攻节奏（`spineEnemyPacing.js`） | 21 个条目：19 个 `_maxAnimScale = 1.1`；喷气人 `wait=0` + `preDelay 0.63`、萨卡兹百夫长 `preDelay 1.134` |
| 敌方逐 clip 倍速（`spineEnemyAnimationSpeeds.js`） | 32 个敌人条目 / 32 个 clip（大鲍勃 `Move_Loop` 0.45、猎狗pro `Run_Loop` 1.2、弑君者 `Move` 1.833 …） |
| 敌方整套角色（`spineEnemyRoles.js`） | 囚犯 `enemy_1116_liprr` / `_2` 的灰色 `*3` 套；`spineEnemyRoleFixes.js` 另补 7 个 prefab 的 `Move` clip（碎骨 `Move_02`，6 个静止模型走 `Idle`） |
| 敌方普攻角色（`PREFAB_SPINE_ROLES`） | 大鲍勃 `Attack` → `Attack2`、假想敌：淤困 `Idle` → `Parasitic`；`data/enemies.json` 的 `attackAnim` 由 `tools/refresh-attack-anim.mjs` 离线重导 |

### 7.2 明确未完成 / 有风险

1. **敌方技能覆盖：9 个有技能列表的敌人仍没有自动槽位**
   审计口径：`data/enemies.json` 249 个敌人，83 个带技能列表（126 个槽位）；自动表覆盖 74 个敌人 / 106 个槽位。
   其中 16 个槽位来自 prefab 的能力动画覆盖（`_default` 的三段，或 `BuildBridge` 这种子 ability 的
   `_Begin` / `_Loop` / `_End` 组合）。剩 9 个（深池伙友卫队 ×2 的 `Flame`、弑君者 `blink`、喷气人
   `TakeOff`、假想敌：再生 `BornAnim`、炎佑 `Skill` / `Skill_2`、刺胄之弹 `Boom`、假想敌：铳 `1`、
   裂管之音/断弦之音 `Skill`）的 ability 没有 `_animKey` 也没有动画覆盖，继续走 manifest 的名字解析是安全的。
   另有 7 个敌人的部分槽位（“自在”的 `CrossAttackMark*`、锏的 `Blink*`、假想敌：铳的 `1` / `3` 等）是纯
   buff / 标记 / 朝向，本来就不播独立 clip。不要再按“190 个敌人”估算——249 − 59 只是总数差，166 个敌人
   根本没有技能列表。

2. **自动槽位不推断 `strike` / `via`；`waitForAttackEvent` 已采但没有官方 wind-up 定义**
   自动表只填 `loop`，不猜 `strike`。目前只有上游手写的 3 个 strike 条目。其他 `RangedAttack` /
   `MultiMeleeAttack` 是否应在攻击 tick 直接播技能 clip，需要逐 prefab 验证；不能按 class 一刀切。
   `_waitForAttackEvent` 已落盘：296 个普攻 ability 里 295 个为 1，唯一 0 是喷气人（`preDelay 0.63`，骨架
   hit 0.7，相差 0.07 s）；106 个自动技能槽里 13 个为 0（主要是变形/出生 clip）。`_hitTime` 在 `wait=0`
   且骨架没有 hit 时用 `preDelay` 兜底。弹道时序已核对：sim 在 `atk`（发射）后 `addProjectile`，伤害在命中时
   结算；客户端 `atk` 播攻击/发射、`dmg` 画命中，`test/sim/feedback1d-bombd.test.js` 已钉住“OnAttack 释放 +
   飞行后命中”。所以这一层不需要改时序，而是保持“视觉发射/命中对齐 sim 事件”；真正未知的只是 wait=0 且无
   hit 时官方的 wind-up 精确长度。

3. **`_mixSettings` 通用调度器仍未实现**
   现在只补了 10 个缺失/不同的 begin/end。真正的通用调度器会和现有 `setSkill`、`beginOnce`、`Attack_End`
   重复播放；另一个已知规则 `char_322_lmlee Skill_3_Loop -> Skill_End` 的 clip 在 skeleton 里不存在，必须保留
   现有 `Skill_3_End`。要做只能做成默认关闭的 A/B。

4. **`timeMode` 的敌方循环已接，语义仍有一项未知**
   干员的 13 个非零项全是 Begin/End，运行时已支持“非零则原速播”。敌方技能表现在带 62/106 个非零
   `_timeMode`（1 = FROM_ANIMATION，2 = SPECIFIED，3 = 未标注的枚举），渲染器按“非零 → 原速”处理；但
   `timeMode=3` 的真实语义没有公开资料，且 `attackAhead` / `windUp` / `attackUntil` 在敌方技能循环上的边界
   还需要实际对局验证。

5. **`preDelay` 已接敌方技能，干员技能 Begin/End 仍未接**
   敌方表带 7 个 `_preDelay`（萨卡兹王庭军精锐术师 0.6 s、复核洋流使者 2 s、怒火獠牙 1.17 s 等），已通过
   slot 的 `preDelay` 进入 `_attackPreDelay`。干员技能 Begin/End 的 `_preDelay`（主要雷子）没有接；官方
   `_preDelay` 有时就是 Begin clip 的长度，直接延迟会错位，需要逐技能确认后再做。

6. **`Attack_End` 的推断需要修正**
   敌方 296 个普攻 ability 的 `_endAnimKey` 有 **276 个 `Idle`**，但敌方 manifest 的 `attack.end` 本来就是
   null（251 个敌人全是 null），攻击窗口结束即回 `Idle`，所以这一层已经和官方一致，不需要“把 Attack_End
   改成 Idle”。干员的 26 个显式 `_animations` Attack_End 是资产数据里的正式序列；真正未确认的是 ability 的
   `_endAnimKey` 是否应在动画结束前截断它——这需要反编译 `CharacterAnimator` 或逐模型录像，不能只凭字段推断。

7. **`_animations.loop` 已接，`ignoreMissing` 未应用**
   `speed` 已应用（干员 6 个 clip + 敌方 32 个 clip）。技能槽现在带官方 `_animations.loop`：16 个
   begin/loop/end 三段槽的 loop 都是 1，按 held loop 播；90 个 loop-only 槽都是 0，按 one-shot 播，
   `_skillLoopHeld` 不会进入 held 路径。`ignoreMissing` 仍未单独接（缺失 clip 仍由 `has()` 过滤）。

8. **旧版 / 本地模型 / 皮肤没有官方表**
   `spineMix`、`pacing`、`roleOverride`、`enemySkills` 只对默认 web 模型生效；本地客户端模型、皮肤、旧版模型
   仍走各自的 fallback。需要按内容集/皮肤补数据，不能全局套默认 roster。

9. **没有官方运行时覆盖的证据**
   `CharacterAnimator` 是否在运行时覆盖 `defaultMix` / `timeScale` 仍未反编译确认；当前结论是“资产数据 + 公开
   机制说明”的强推断，不是 1:1 代码复刻。

10. **视觉回归是手动的**
    golden 只覆盖模拟；动画手感仍靠实际对局/录像。没有自动的“官方逐帧对比”基线，后续每次调参都需要 owner
    实际看。

11. **普攻 clip：大鲍勃 / 假想敌：淤困已接，咸鳞汁推荐者留待形态**
    已应用：大鲍勃 `Attack` → `Attack2`（1.9 s / hit 0.733）、假想敌：淤困 `Idle` → `Parasitic`（1.2 s）。
    角色由 `PREFAB_SPINE_ROLES` 重建，`data/enemies.json` 的 `attackAnim` 由
    `tools/refresh-attack-anim.mjs` 离线重导（build-data 的默认季 gamedata 缓存不完整）；规程版本数据
    `data/versions/act3autochess-v3_1/enemies.json` 也随同一 manifest 用 pinned gamedata 重建
    （`test/data-versions.test.js` 逐字节验证）。golden 变化已归因（回退改动 → 0 diff）并重算。未应用：咸鳞汁推荐者 `Attack` → `B_Attack` —— prefab 只有 M2 模式定义
    `B_Attack`，M1 基础形态没有攻击 ability，直接覆盖基础角色会错，等有模式切换数据再做。另 5 个双 body
    偏差由 `via: attackAny` 覆盖；6 个 `Die` 候选（杰斯顿 `C1_Die` → `C2_Die`、「萨米的意志」
    `B_Die` → `A_revive_1`、再生 `A_Die` → `B_Die` 等）是形态相关，不能直接覆盖。

### 7.3 建议顺序

1. ~~**敌方 prefab 全量审计**~~（2026-11-30）：243 个 prefab 的 `_animations` / ability / 动画覆盖表已落盘，
   技能槽与 `Move` 已接入（74 / 83 个敌人，106 / 126 个槽位）；剩 9 个无 `_animKey`/覆盖的敌人保持回退。
   普攻 / 死亡的整角色候选见 §7.2-11。
2. ~~**`waitForAttackEvent` 与弹道时序**~~（2026-11-30）：敌方字段已落盘并进技能槽 / 普攻 pacing；296 个
   普攻里 295 个 wait=1，唯一 0 的喷气人 `preDelay 0.63` 与骨架 hit 0.7 只差 0.07 s；sim 的 `atk` 是发射、
   伤害在弹道命中，客户端 `atk` 播攻击/发射、`dmg` 画命中，`feedback1d-bombd` 已钉住。剩余未知是
   “wait=0 且无 hit”时官方 wind-up 的精确长度（目前用 preDelay 兜底）。
3. ~~**普攻 clip 数据批**~~（2026-11-30）：大鲍勃 `Attack2` / 假想敌：淤困 `Parasitic` 已接，`attackAnim`
   由 `refresh-attack-anim` 重导，golden 已归因重算；咸鳞汁推荐者需要 M1/M2 形态数据，暂缓。
4. **strike 扩展**：只对 sim 在攻击 `before` hook 里 cast 的 ability 推断 `strike`，逐 prefab 验证，不按 class 批处理。
5. **`_mixSettings` A/B 调度器**：默认关闭，只接管现有显式路径没覆盖的 source→target；用测试保证不重复播放。
6. ~~**`_animations.loop`**~~（2026-11-30）：技能槽带官方 loop 标志；16 个 held 三段槽全是 `loop=1`、90 个
   loop-only 槽全是 `loop=0`，`_skillLoopHeld` 已用 `loops === 0` 拦住 one-shot。`ignoreMissing` 仍未单独接。
7. **`timeMode=3` 与敌方技能边界**：等内容集/对局出现可观测差异时，确认 3 的真实语义，并验证
   `attackAhead` / `windUp` / `attackUntil`。
8. **视觉基线**：录一段官方/本地的同干员/同敌人攻击，做人工帧对比，至少覆盖有 begin/end、无 begin、channeling 三类。

### 7.4 验收口径

每次改动画层都应至少满足：

- `npm test` 全绿、`npm run test:golden` 16/16；
- 新增数据表有“数据一致性 + 缺失 clip 回退”测试；
- 生成的敌方表用 `node tools/assets/spine-enemy-tables.mjs --check` 无漂移（`test/render/enemy-prefab-tables.test.js`）；
- 不改变 `data/assets.json` 的默认数据（除非单独的数据提交并说明）；
- 不改变盟约默认数据/golden；
- 本地运行树同步后 `healthz` 200；
- owner 实际对局确认起手/命中/收尾，而不是只看单测。

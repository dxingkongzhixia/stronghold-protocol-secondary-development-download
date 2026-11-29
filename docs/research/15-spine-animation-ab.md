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
- `public/js/render/spineEnemySkillsAuto.js` (59 enemies, 82 slots): for the rest, `data/enemies.json`
  `skills[slot].prefabKey` -> `public/assets/local/fx/index.json` `units[id].skills[key].abilities[0].animKey`. The
  hardcoded upstream entries above win where present (they add `via` / `strike` / extra slots the auto pass cannot know);
  the auto table fills the remaining enemy prefabs instead of falling back to the manifest's name-resolved slot.
- `public/js/render/spineEnemyRoles.js`: the prisoners' whole role set (`enemy_1116_liprr` / `_2`): the prefab starts
  on the grey `Idle3` / `Attack3` / `Die3` / `Move3` collar set, not the name-resolved red set. A whole-role override
  is filtered clip by clip; a missing clip leaves the manifest role in place.
- `public/js/render/spineAnimationSpeeds.js`: the official `_animations.speed` multipliers (4 default operators, 6
  clips: `char_017_huang` `Skill_2_Begin` 1.75, `char_173_slchan` `Skill_Start`/`Skill_End` 2,
  `char_350_surtr` `Skill_3_Loop` 1.3, `char_358_lisa` `Skill2` 1.3).
  `SpineActor._play`/`_queue` multiply the clip timeScale by it and use `duration / speed` for every window
  (attack sequence, skill begin/end, deploy, change, die).
- `settings.spineImpactAccents` (default false) gates the non-official contact hold / pose pop / recoil.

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

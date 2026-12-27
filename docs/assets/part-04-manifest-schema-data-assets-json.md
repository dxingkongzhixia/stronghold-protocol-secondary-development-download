# ASSETS — Manifest schema (`data/assets.json`)

Part of [ASSETS.md](../ASSETS.md)

## Manifest schema (`data/assets.json`)

All paths are URL paths relative to the site root, for example `/assets/char/avatar/char_002_amiya.png` — in the committed file; a server hands them out with a content-hash segment ("The committed manifest and the served manifests" below). **Only entries whose files exist on disk are emitted.** When a key is missing, the client should use its fallback (research 07 §5.6).

```js
{
  version: 1,                       // schema version
  hash: 'a1b2c3d4e5f6',             // content hash (cache busting)
  generator: 'tools/fetch-assets.mjs',
  stats: { files, bytes, chars, charsWithBack, enemies, enemiesWithSpine, tokens, tokensWithSpine,
           spineModels, bonds, items, bands, skills, modules, ui, sfxUnits, voiceChars, voiceJpChars },
  chars:   { [charId]: { avatar, avatarE2?, portrait, portraitE2?, illust?, spine: { front: Spine, back?: Spine } } },
  enemies: { [enemyId]: { icon, spine?: Spine, spineAliasOf?: enemyId,
                          spineLocal?: { group, skel, atlas, textures, …Spine } } },
                          // spineLocal: an optional local-client model; file names in a data/local-assets.json group,
                          // not URLs, and always emitted (independent of the disk) — "Enemy aliases" below
  tokens:  { [tokenId]: { owner: charId|null, avatar?, spine?: Spine, spineVariant?: string,
                          spineLocal?: { group, skel, atlas, textures, …Spine } } },
                          // spineLocal: as for enemies — "Token models from the local client" below
  bonds:   { [bondId]: url },       // white glyphs; tint in CSS/canvas
  items:   { [trapId]: url },
  bands:   { [bandId]: url },
  skills:  { [iconId]: url },       // iconId = skill_table iconId ?? skillId
  skillsById: { [skillId]: iconId },
  modules: { [typeIcon]: url },     // module type icon (uniequip typeIcon, e.g. 'sol-x'): public/js/screens/loadout.js
                                    // moduleIconOf after the local-client art
  ui:      { ['group/key']: url },  // e.g. 'hudPanel/icon_hp', 'shopCard/frame_lv1', 'loading/loading_ac_core';
                                    // 'emoticon/basic/pic_happy_battle', 'guide/autochess_home_1': the data/local-assets.json
                                    // group + name of the same picture (the client takes the local one first)
  prof:    { icon: {caster…warrior}, large: {…}, battlecard: {…, token}, sub: {[subProfessionId]: url} },
  audio: {
    bgm:     { lobby, prep, combat, combatAlts?: [{ intro?, loop }, …], unite?: { intro?, loop }, boss: { intro?, loop } },
             // intro then crossfade to loop (1 s); combatAlts = the 开战 tracks of the mode's own act, chosen by the
             // round, not drawn: [0] = m_bat_kazimierz2_1 骑士之日 (rounds 8–13), [1] = m_bat_kazimierz2_2 无畏者
             // (rounds 1–7) — audio.js combatTrackFor / bgmKeyFor 'combat:<i>', the same on every client;
             // `unite` = 联防's own track — the official escaped_single / escaped_multi levels declare
             // `bgmEvent = corrosion` (卡西米尔 act13d5d0), so the rescue phase does not reuse the 作战's track
             // (audio.js bgmKeyFor 'unite', falling back to `bgm.combat` for a manifest that lacks it)
    bossBgm: { [bossId]: { intro?, loop } },                   // per-boss track of its R14/R15 level
    // 规程's own tracks are not manifest entries: public/js/audio.js VERSION_BGM names audio/bgm/{file}.mp3
    // directly, per version (V3_1 and V3_1_1 name different battle banks), resolved by the 'ver:<version>:<slot>' keys
    lobbyMusic: { [musicId]: { name, group, intro?, loop } },
                           // 主界面音乐 picker (tools/assets/lobby-music.mjs; UI-HUB.md): the official 音乐鉴赏
                           // `musics[]` ids. `name` = the official Chinese title, `group` = theme|event|collab|contract
                           // (the picker's tabs). The client's save is a setting (settings.lobbyMusic, localStorage);
                           // resolveBgm ('lobby:<id>') falls back to `bgm.lobby` when the manifest lacks the pick
    voice:   { [charId]: { start, faceEnemy, select, place, skill1…skill4,
                           resultFour, resultThree, resultTwo, resultLose } },
                           // 干员战斗语音: an operator's official battle lines (charword_table.json placeType → slot,
                           // tools/assets/audio.mjs VOICE_SLOTS); a slot with several lines is an array and the client
                           // draws one (public/js/audio.js voice); a slot whose lines are all missing on disk is left
                           // out (an operator with none has no entry), never an empty array. Only these twelve ever play (DESIGN §21.30): the
                           // prep-only slots 干员报到 / 编入队伍 / 任命队长 are left out of the plan by default —
                           // nothing requests them and they cost ≈730 files per dub per run (2026-11-07) — and `--voice-all` adds
                           // them (audio.mjs VOICE_PREP_SLOTS) for the complete official set
    voiceJp: { [charId]: { …the same slots } },
                           // the Japanese dub (audio.voiceJp, the owner's request of 2026-10-08 「全套的日配语音」): the
                           // same slots and file names as `voice`, under audio/voice/jp/ (Voices from the local JP
                           // client, else ArknightsAssets2 voice/). The 设置 → 语音语言 switch picks `voiceJp` (日本語,
                           // the default) or `voice` (中文, not tied to the interface language); a JP line the manifest
                           // or the host lacks falls back to the Chinese line of the same name (audio.js voiceLine)
    sfx: {
      ui:     { click, back, confirm, tab, pick, drop, error, buy, sell, income, refresh, freeze, levelup,
                merge, equip, itemMerge, bondUp, artPlace, ready, timer, draft, yourTurn, yourTurnCircle,
                target, broadcast, danger, emote, roundStart, rest, battleStart, battleStartBoss,
                bossRoundTeam, bossRoundSingle, bossRoundSecret, killBoss, killBossAll, killBossNormal,
                defenceStart, defenceUnite, battleOverReduce, battleOverNoReduce, battleOverNormal, goFirst,
                disconnect, settlementSucceed, settlementFail, settlementTeam, settlementBossSign,
                goodEvaluation, load, start, matchSucceed, matchFail, matchCancel, joinRoom },
      battle: { deploy, tokenDeploy, charDie, enemyDie, enemyDieHeavy, enemyHit, heal, leak, win, lose, killCoin },
      units:  { [charId|tokenId|enemyId]: { attack?, hit?, skill?, skills?: {[skillIndex]: url}, attacks?: {[skillIndex]: url}, hits?: {[skillIndex]: url}, die?, born?,
                attackMix?: {[skillIndex]: {p?, vol?}}, hitMix?: {[skillIndex]: {p?, vol?}},
                mix?: { [attack|hit|die|born]: { p?, vol? } },
                pools?: { [attack|hit]: bankId }, attackPools?: {[skillIndex]: bankId}, hitPools?: {[skillIndex]: bankId} } },
      pools: { [bankId]: { maxSoundAllowed, popOldest,
                sounds: { [pathUnderSoundBeta2]: { minPitch, maxPitch, delay } } } }
    }
  },
  // units' mix (tools/assets/audio.mjs bankMix; community report #30): the official bank of a role's sound — `p` = the weight
  // of its sounds that have a file over all weights (an empty asset is a chance of silence: 猎狗pro / 深池侦察犬 0.2), `vol` =
  // the played file's volume (妖怪 0.7); only values other than 1. public/js/audio.js plays the role with chance p at its
  // base gain × min(1, vol)
  // units' attack / hit (tools/assets/audio.mjs pickUnitSfx): operators get normal-mode banks only — the plain
  // `attack` / `combat` ability first, never a bank holding a skill-mode file (`_d` / `_h` / `_s`; the normal attack's end
  // in `_n`) — with their own projectile banks (ON_PROJECTILE_BORN / _HIT.projectile_chr_<name>) as fallbacks
  // (DESIGN §18.4: 纯烬艾雅法拉's S3 impact used to be her `hit`); an operator with such a plain bank (its default mode is
  // the unsuffixed ability) never takes a numbered variant `attack.N` — a skill mode's, whatever its file name (银灰's S3
  // swing p_atk_silver_n, community report of 2026-10-06); one that numbers its default mode (`attack.0` …) keeps the
  // numbered order; enemies and tokens take the first attack-like bank
// When a unit entry has a `pools.attack` / `pools.hit` but no role URL (newer operators such as 云迹 `char_4165_ctrail`
// whose manifest was built while the picker still skipped `attack.0`), public/js/audio.js `poolSfxUrl` plays the first
// sound of that official bank. The bank is still the official file; it is not a generic fallback.
  fonts: { css: '/fonts/fonts.css', faces: { [name]: { family, weight, woff2?, original } } }
}
```

Per-skill cast / swing / impact (tools/assets/plan.mjs, 2026-11-07): a skill's own banks are named by **skill id** —
`battle.ON_SKILL_START.<skillId>` (the manual cast stinger), `ON_ABILITY_START.<skillId>` (an AUTO skill's start
sound; also the fallback when the manual stinger's file is absent), `ON_ABILITY_ON.<skillId>` (the skill-mode swing) and
`ON_ABILITY_HIT.<skillId>` (its impact). The impact also falls back to the skill's own projectile bank
`ON_PROJECTILE_HIT.projectile_<name>_s<slot>` (`projectile_chr_tocka_s2`). The mode letter (`_d` / `_h` / `_s`) stays the
fallback for banks not named by skill id. The `skills` map is written whenever at least one skill has a cast sound (the
client's `AudioManager.unit()` reads `skills[index]`, never the legacy `skill`).

The 2026-11-07 sweep (owner reports: 冻河, then every operator) compared all 221 operators against the official banks and
the files on disk: 341 files were missing. 328 were extracted from the local CN client with
`tools/local-extract/sfx.py` and 13 (including the `battle/b_char/*` stingers, absent from the client's `sound_beta_2`
bundle) were fetched from the ArknightsAssets2 web mirror through `gh-proxy`. The result is 0 missing entries / skill
sounds / files; `battle/b_char/b_char_rylntbw_s` is the S3 stinger of 冻河 when the mirror has it, and S3 falls back to
`ON_ABILITY_START` (`p_skill_rylntbw_s`) only if that download is absent.

Attack/hit pool metadata is generated by `tools/assets/audio.mjs indexAudio().poolOf` → `tools/assets/plan.mjs`
from `excel/audio_data.json soundFXBanks` (GitHub #680, UPSTREAM-MERGES §13.10). Bank aliases retain the canonical bank id;
different banks sharing a file remain separate. `sounds` keys are lower-case paths under `sound_beta_2`, with `.mp3`,
not download URLs; the actual selected alternative supplies its pitch range and delay (seconds). Only
`data/assets.json` grows; no game media is added. The client uses the selected normal/mode reference, draws the
pitch in that range and schedules the delay on Web Audio's clock. Limits/takeover and the retained [ASSUMED]
remake anti-spam rules are specified in [design/client.md](../design/client.md#skill-mode-sound-and-delayed-models-2817-2822).

### The `Spine` object

```js
{
  skel, atlas, textures: [url],       // load with PIXI.Assets.load(skel); atlas/png sit next to it
  pma: boolean,                       // true for enemies (atlas already carries `pma: true`)
  anims: Roles,                       // resolved roles, below
  animations: { [name]: seconds },    // every animation with its duration
  events: [name],                     // e.g. ['OnAttack', 'OnStart']
  hits: { [animName]: [seconds] },    // OnAttack event times (apply damage / spawn projectile)
  bounds: { x, y, width, height } | null  // skeleton AABB (setup pose, skeleton units)
}
```

The enemies' attack clip lengths are also a data input: `tools/build-data.mjs` copies each enemy model's
`anims.attack.loop` length and first `hits` time into data/enemies.json `attackAnim` (the sim stands an unblocked
ranged enemy for that clip, GitHub #58, and strikes every enemy attack at that frame, 0.2.0; docs/DATA.md §9) — rebuild the data after a manifest change that touches them.

### The `Roles` object

```js
Clip      = { begin: string|null, loop: string, end: string|null, via?: 'combat'|'attackAny'|'skill'|'idle'|'attack' }
SkillClip = Clip & { index: number /* 0-based skill index */, idle: string|null /* Skill_n_Idle */ }
Roles = {
  idle: string, deploy: string,
  attack: Clip,            // play begin once, loop per attack, end when stopping; `via:'idle'` ⇒ add a flash
  attackDown: Clip|null,   // _Down variants (target below the unit)
  skill: SkillClip|null,   // for the chess's default skill (primary index)
  skills?: { [index]: SkillClip },   // when the char is used with several default skills (backups); an enemy: every
                           //   numbered skill clip (Skill_01..04 of 盐风主教昆图斯 — the slot a sim `cast` event names, PR #275)
  die: string|null,        // null ⇒ a Back model gives way to the Front model's Die (DESIGN §22.1); any other
                           //   skeleton holds its idle's first frame while it fades out
  move: Clip|null,         // enemies: Move_Begin|Move_Start + Move_Loop|Move + Move_End → Run_*
  run?: Clip,              // the model's own Run cycle (Run_Begin/Loop/End): an enemy faster than moveSpeed 1 moves on it
  stun: Clip|null          // Stun | Stun_1 | Dizzy_Loop (+ *_Begin / *_End); null ⇒ freeze the track (timeScale 0)
}
```

`via` marks a fallback:

| `via` | The attack is actually… |
|---|---|
| `combat` | `Combat` |
| `attackAny` | a numbered attack such as `Attack_01`, possibly framed by `Attack_Begin`/`Attack_End` (`char_1045_svash2`) |
| `skill` | `Skill_1_Loop` (pure supporters) |
| `idle` | `Idle` (no attack animation at all) |

On a skill clip, `via: 'attack'` means the model has no skill animation, so the attack clip is reused.
A skill clip may also come from directional-only animations when a model has no undirected ones: for example `Skill_Right_Loop` (`char_279_excu`) or `Skill_Loop_Up` (the Back model of `char_431_ashlok`).

The resolver's full precedence list is in the header of `tools/assets/anim-roles.mjs`.

The manifest roles describe a unit's first form. Units whose skeleton holds another form's clip set get it from
`public/js/render/units.js FORMS` (keyed by Spine id, switched by the `form` of the sim's 'phase' / 'ember' / 'revive'
/ 'telegraph' / 'stone' / 'liberate' / 'substitute' / 'swap' / 'dollEnd' fx — `shared/protocol.js fxForm`; no client stage drops these fx: the runner keeps them through
catch-up frames and hidden tabs (`keepsState`), the game screen's pre-entry buffer (`keepEarly`) and the render engine's
event queue (`render/interp.js isCosmeticEvent`) too — or, for a view built mid-battle, UnitInfo `form`, which `render/app/info.js renderInfo` passes to the view; a
`change` clip plays once first, an `end` clip is timed from the fx's `dur` to finish as that state ends, keeping the
current form's death clip until the next form's fx). A blocked or revealed 隐匿 enemy is drawn solid: the sim sends the
stealth bit only while its 隐匿 is on — and 假想敌：骨刺 changes model with that bit, not with an fx (`STEALTH_FORMS`, GitHub
#296, PR #365): the manifest's `*_A` (the three-headed snake) while the bit is on, its `*_B` set (form `revealed`) the
moment it is blocked or revealed, `*_A` again when its 隐匿 is back; no change clip, a running attack, stun or freeze
pose carried over (`render/spine.js syncFormPose`). The forms:
- 掠海漂移体's crawl (`Change`, then `*_02`);
- 假想敌：骨刺 (`*_A` / `*_B`, above);
- 转译基底·α's three forms (`A_Die_B` / `_C` / `_D`, 2 s each, then `B_*` 寻仇者, `C_*` 幽灵, `D_*` 特战术师);
- the 深池逐火 embers (`Die`, then `Idle_2` / `Move_2` / `Die_2`; `Revive` ends as it stands up) and 假想敌：再生's puppet
  (`A_Die`, then `B_*`; `B_Revive`);
- the leaders' 重生: 锏 (`Revive1`, `Revive2` held, `Revive3`, then `B_*`), 扎罗 (`A_revive_1` / `_2` / `_3`, then `B_*`),
  “复仇者” (`Revive_Begin` / `_Loop` / `_End`), 杰斯顿 (`C1_Die`, then `C2_*`);
- 守墓石像 (the statue on `Sleep` [ASSUMED by name], then the flyer's `*_2`).
- the 孤岛风云 prisoners, as their official prefabs' modes: confined on the manifest's grey set, `warning` (mode R, the
  warning before the last confined attack) on the blinking orange set, `liberty` (【解放】) on the red set — 普通囚犯 /
  老练囚犯 `Idle3` → `Idle2` → `Idle`, 强壮囚犯 `Idle` → `Idle2` → `Idle3`, 拳师囚犯 / 重犯 / 传奇重犯 `*_grey` → `*_orange` →
  `*_red` (Move / Attack / Die alike; no change clip).
- the 傀儡师 operators' <替身> (form `doll` of the sim's 'substitute' / 'swap' / 'dollEnd' fx, DESIGN §22.11; the `*_B`
  clips draw the 替身's own slots and hide the 本体's): 归溟幽灵鲨 `Start_B` (it fades in), `Idle_B`, `Die_B` over its last
  second (it breaks apart and fades), `Die_B_2` when it is knocked out (it collapses), and the 本体 back on `Start_2` (a
  form's `leave` clip); 风丸 `Start_B`, `Idle_B` / `Attack_B` / `Die_B`, the 本体 back on `Start`. Facing up, 归溟幽灵鲨's
  Back skeleton has only `Idle_B` and `Start_2`, 风丸's `Start_B`, `Idle_B` and `Attack_B`: the missing clips are skipped.
  Neither Back skeleton has the 替身's death clip, so a 替身 knocked out lies on the Front model (like every knocked-out
  operator facing up, DESIGN §22.1) with its `Die_B_2` / `Die_B`: the view keeps the form it died in for that model and
  for one rebuilt while it lies down, although the sim resets the form right after the knock-out.

Not mapped (clip names ambiguous): “自在”, “巨大的丑东西”, 主角阵营角色 and “余音” (`*_A` / `*_B`: which of its two forms is A
is not known) keep their manifest clips.

Other renderer rules from research 07 §5.4–5.5:
- **Choosing the model:** Front when the unit faces right or down; Front mirrored when facing left; Back when facing up — while it stands: a dead or knocked-out operator falls and lies with the Front model unless its Back skeleton has a Die clip of its own (205 of the 211 Back skeletons today have none; 131 of 135 when this was written; DESIGN §22.1, GitHub issue #25). A cast follows the same reasoning when the skill's animation exists only on the Front skeleton (the Back model's role for it is `via: 'attack'`, borrowed from the attack triple): the Front model is shown while the skill runs and until its clip ends (8 of this fork's operators, 德克萨斯 S2 剑雨 among them; GitHub issue #786; [ASSUMED] the official client's choice).
- **Attack speed:** set the attack `timeScale` to `duration / attackInterval`.
- **Model size:** every skeleton is drawn at one `UNIT.modelScale` (render/style.js, 320 skeleton units per tile), which stands for the official standard. The official client also scales each enemy model in its battle prefab: the Graphic / FaceSwitcher / Spine transforms multiply to 0.27 for most enemies and for the operators' battle skins, but not for all of them. For example, 威龙 is 0.16, 妖怪 0.20 and 青铜镜 0.6. The skeletons themselves carry no such scale, because every enemy SkeletonDataAsset uses 0.01. So an enemy is drawn × data/enemies.json `modelScale` (its prefab's product ÷ 0.27, see docs/DATA.md; user playtest #6: 威龙 used to be drawn 1.35× a 妖怪 instead of 1.08×), and its HP bar sits on that model: at its setup-pose bounds' height × the same factors, or, for a skeleton without bounds, at the chibi headroom × `modelScale` (bosses 2.2 tiles). `tools/local-extract/enemy_scales.py` reads the products from a local client, and `tools/build-data.mjs MODEL_SCALES` keeps them. Two prefab quirks on top (PR #211 by @xcdoge; the owner's decision of 2026-10-06; docs/research/12 §3.1): the two 帝国炮火先兆者 are stretched vertically (`modelScaleY` 1.263: their Graphic scale is (0.19, 0.24, 0.24)) and 木制瑞印 is mirrored (`mirrorX`: a negative Graphic X scale) — `tools/local-extract/enemy_model_offsets.py` reads them, `tools/build-data.mjs MODEL_STRETCH_Y` / `MIRRORED_PREFABS` keep them.
- **Flying units** hover `FLY_HOVER` = 1.3 tiles up (render/units.js; the client's single fly offset 0.35 in its character space, whose unit is the standard prefab scale 0.27 — docs/research/12) — an enemy flyer above the road whatever tile it crosses (a high-ground or forbidden block under it is no step, GitHub #277), an operator or summon above its tile: the body, its HP bar, damage numbers and hits ride the lift, the shadow stays on the ground tile (the block top under an enemy flyer crossing one), on the 2D and the 3D board alike (one camera drives both).
- **起飞 units** (巡空者 / 守望者) are not `motion: FLY`: the snapshot's `UF.LIFTOFF` bit and `UnitInfo.liftoffHeight` (the official character-space `height_offset` 0.8 via the prefab HeightController for 云迹 / 蒂比 / 予愿安洁莉娜) lift the model by `0.8 / 0.27 ≈ 2.96` tiles while the skill runs (the same prefab scale as the flyer 0.35 → 1.3); the tile, block mode and targeting stay on the ground (PRTS 行动方式 "起飞后单位的行动方式依旧是地面"). The body, HP bar and effects ride the lift, and it eases back to the tile on landing.
- **Enemy aliases:** `enemies[id].spineAliasOf` means the model belongs to another enemy. Two cases:
  - `_2` variants whose official prefab is the base one (鸭爵, 高普尼克, 流泪小子, 圆仔, 假想敌：胄, 假想敌：铳): the base model, as in the game.
  - an enemy whose own model no dump carries: 灼热源石虫 / 炽焰源石虫 (`enemy_1305_mhslim` / `_2`) use the plain 源石虫 on
    the web (`plan.mjs ENEMY_SPINE_ALIAS`). The reason is upstream: isHarryh/Ark-Models *indexes* `1305_mhslim` /
    `1305_mhslim_2` but with an **empty `assetList`** — registered, never uploaded — so `arkModel()` finds no files for
    them and the alias chain drops to `enemy_1007_slime`, a different enemy rather than a variant of it, which is why
    the renderer tints that alias toward the slug's own colours. The official prefab draws the slug's OWN skeleton: its
    Graphic / FaceSwitcher / Spine points at that slug's `enemy_1305_mhslim[_2]_SkeletonData` (audited with UnityPy:
    `C_Body_*` / `C_Rock_*` regions, not the plain slug's `Body` / `Thorn_*`), so the intended look is each slug's own
    model, and the extraction below is what the game is meant to show; the plain-slug alias is only the fallback for a
    client without the local art. Their official skeletons exist in the client's
    enemy art bundles (`refs/arts/enm_art_*.ab`); the *mobile* build also ships them as
    `enemy_spine/<enemyId>/<enemyId>.{skel,atlas,png}` (straight-alpha pages: no `pma: true` line), but its only public
    mirror is a community wiki rather than a GitHub dump, so it is deliberately **not** an asset source — a third-party
    site is not added to `sources.mjs` for two models, and the tinted alias stays the web model until a GitHub dump
    carries them. The same official model from the local client is the optional **overlay**,
    `enemies[id].spineLocal` = `{ group, skel, atlas, textures, pma, anims, animations, events, hits, bounds }` (file
    names in the `data/local-assets.json` group `spine/enemy/{enemyId}`; the rest as a `spine` entry):
    - `tools/local-extract/extract.py` writes the model to `public/assets/local/spine/enemy/{enemyId}/` (page textures
      with their `[alpha]` texture merged in: premultiplied RGB + A like Ark-Models; the atlas gets `size:` and
      `pma: true`) and lists its files in `data/local-assets.json`.
    - The metadata comes from the committed `tools/assets/local-enemy-spines.json` (`fetch-assets --local-spines`
      parses the extracted models into it), never from the disk: `data/assets.json` is byte-identical with or without
      the extraction, it has no `/assets/local/` URL, and setup / doctor / the manifest tests never miss these files.
    - The client (`assets.js spineEntry`, with `assets.local()`, which `createFieldView` awaits with the manifest) draws
      the official model when the local manifest lists every file of it; otherwise, or when it fails to load
      (`UnitView`: the entry's `fallback`), the web alias, tinted toward the slug's own lava colours
      (`render/units.js ALIAS_TINT`: 灼热 orange, 炽焰 red-orange; research 07 §5.6 "a hue shift", [ASSUMED] look) so a
      source install without the extraction still tells them from the plain 源石虫. The two models are committed
      (`public/assets/local/spine/enemy/enemy_1305_mhslim[_2]/`, listed by `data/local-assets.committed.json` via
      `node tools/local-extract/committed-manifest.mjs`), so a clone without a per-machine `data/local-assets.json`
      still draws them — see `.gitignore` / the committed manifest. A release bundle carries the
      models only when it is zipped from a checkout where the extraction ran with the `spine/enemy` job (an extraction
      made with 0.1.0 lacks it: `node tools/setup.mjs --local` again, then check that `data/local-assets.json` lists
      `spine/enemy/enemy_1305_mhslim` and `spine/enemy/enemy_1305_mhslim_2`).
    User feedback after 0.1.0 (D3: "所有特殊源石虫的模型全表现为普通源石虫"): the ELEMENT faction spawns up to ten of them a
    round. A 2026-10-03 audit of every enemy of `data/enemies.json` (249) against the client's battle prefabs (the
    skeleton each prefab's Spine renderer draws) found no other enemy drawn with another enemy's model; 伊利昂的木驮兽
    (`enemy_10159_mntrjn`) starts on its `Full` skin (five passengers) in the game and is drawn with the `default` one.
- **Inline-def units** (2026-11-20): 后兽's 古雕伥 (`trap_258_rgcssm`, a trap whose battle Spine lives in the
  token packs) and the 亢角兽 it spits (`enemy_1303_mhshep_2`, an ISW-DF enemy) are spawned with inline defs
  (`server/sim/content/traps.js`) and named by no data file. Their client models are extracted like the others
  (`ENEMY_SPINES` / `TOKEN_SPINES` with `--only spine/enemy` / `spine/token`); the trap is read from the token packs
  but listed in `TOKEN_ENEMY_SPINES`, so it is written under
  `spine/enemy/trap_258_rgcssm/` (the enemy model finder accepts `trap_*`) so `data/assets.json
  enemies[trap_258_rgcssm].spineLocal` resolves, and `tools/fetch-assets.mjs` plans both as `INLINE_DEF_UNITS`.
  Their extraction is also what added `enemy_1303_mhshep_2`'s SFX pool to the manifest.
  The trap has **no unit avatar / portrait / device icon** in the client packs (its `character_table` record is TRAP;
  `arts/charavatars`, `charportraits`, `ahub_enemy_icons`, the item packs and all 307 `arts/ui` bundles carry none). Its
  only UI art is the close-mouth skill icon `skill_icon_sktok_rgcssm` (`spritepack/skill_icons_3.ab`), committed as
  `public/assets/enemy/icon/trap_258_rgcssm.png` and emitted as `enemies.trap_258_rgcssm.icon` (a literal in
  `tools/assets/plan.mjs` `LITERAL_ENEMY_ICONS`), so the trap's detail card and the HUD close button have a picture.
- **Token models from the local client** (0.2.0): no dump carries the battle Spine of most 自选 summons (fetch-assets:
  "missing skel"), nor of 凯瑟琳's 爬行号·防护单元 and 凛御银灰's 风雪之眼, so they were drawn as the avatar diamond. The
  local client has them in its battle token packs (`pkgrps/btl_pfb_tokens_*.ab`, the Windows build carries all of them;
  the iOS build lacks `btl_pfb_tokens_0` and has ASTC pages), the same overlay as the enemies above:
  - `tools/local-extract/extract.py TOKEN_SPINES` (41 ids, including 莫菲丝's 卡尔顿 `token_10073_morphs_ghost`;
    `--only spine/token`) reads each token's battle prefab
    (`dyn/battle/prefabs/[uc]tokens/<id>.prefab`), takes the skeleton of its Front renderer — a directional token has
    Front / Back (/ Down) renderers, each with its own skeleton of the same name; the web tokens use Front too — and
    writes it to `public/assets/local/spine/token/{tokenId}/` like an enemy model (skeleton, sized `pma: true` atlas,
    premultiplied pages: the older tokens' `[alpha]` texture merged in, the newer RGBA pages kept with their own alpha).
  - `tokens[id].spineLocal` = `{ group: 'spine/token/{tokenId}', skel, atlas, textures, pma, anims, … }` from the
    committed `tools/assets/local-token-spines.json` (`fetch-assets --local-spines`), never from the disk;
    `assets.js spineEntry` draws the model when `data/local-assets.json` lists every file of it, else (or when it fails
    to load) the avatar diamond as before. The models are drawn like the web tokens: one `UNIT.modelScale`, no
    per-prefab factor (the official prefabs scale most tokens by the standard 0.27; W's 此面向敌 0.4, 令's “清平” 0.25 and
    “弦惊” 0.3, 傀影's 镜中虚影 0.26, 风雪之眼 and 淬羽赫默's 夜灯 0.25 — like the web tokens' 医疗探机 / 诅咒娃娃 0.4 and
    香槟炸弹 0.25).
  - Clip names the resolver cannot read are mapped in `tools/assets/spine.mjs LOCAL_SPINE_ROLES`: 电弧's 戴乌
    (`C_Skill1_*`, beside a 0 s `C_Default` pose), 酒神's 本能的召唤 (`Loop` / `End`) and 白铁's 多功能平台 (`End` as it
    goes) [ASSUMED: by the clip names], and 凯尔希·思衡托's 战术锚点, whose Start / Idle / Die clips hide its only
    attachment: it stays on its `Default` pose (a white anchor mark) [ASSUMED].
  - Not extracted: the tokens whose prefab draws nothing (an `EmptyAnimator` instead of a Spine renderer; no avatar in
    either install's asset index either): 乌尔比安's 从不混淆的方向, 圣聆初雪's 保护目标（冻结状态）, 酒神's 迷狂牢笼, 贝洛内's
    牵绊 and 予愿安洁莉娜's “一会儿见！” — the last three keep the token fallback picture (`tokenAvatarUrl`: no avatar, no
    owner in the manifest → the 召唤物 battle-card icon).

### Other fallbacks

- **Emotes and 玩法说明 pages** (`public/js/data.js artUrls / nextArtUrl`, `ui/guide.js guideStage`): the local-client picture (`data/local-assets.json`) first, then the mirror copy (`ui['emoticon/…']`, `ui['guide/…']`), each tried in turn when one fails to load; when none is left — none listed, or every copy failed (for example data/assets.json lists the downloaded pages but the files are not on disk yet: a `git pull` and restart without setup) — the neutral emote glyph, and for a page the official tips text (`config.tips`). The rest of the local-client art (the 3D board, the official HUD sprites, module type icons, the two enemy models and the 41 token models above) is not downloaded: the client looks it up in `data/local-assets.json` only (most of the HUD sprites are on the mirror too, DESIGN §22.5); docs/DEPLOY.md §6 lists what falls back without it.
- **Tokens:**
  - Without an avatar, use `chars[owner].avatar` with a 召唤物 badge, or `prof.battlecard.token` — except 圣聆初雪's 保护目标（冻结状态） (PRTS 无头像; the frozen gate), drawn as a procedural ice diamond (`render/units.js ICE_TOKENS`).
  - Without a Spine (and without its local-client model, "Token models from the local client"), draw the avatar sprite with a bob tween.
  - `spineVariant` names the skin-variant model that stands in for the missing default model.
- **Enemies without a spine** (for example `enemy_9016_acstmr`): draw `icon` in a diamond. Enemies with no manifest entry at all (`enemy_5601_entlec` 心烛): draw a procedural glyph.
- **Battle effects** (projectiles per kind, hit sparks and slashes, skill bursts and auras, 蕾缪安's lock reticles and shells, 回环射手 boomerangs — DESIGN §17.3) have **two tiers**, resolved at render time per client:
  - The **procedural tier** is drawn at run time (`public/js/render/textures.js`, the FX atlas) and is always available — the sim's `arrow` covers gun snipers too, so it is not tied to any one client. Every kind has one (`FX_KINDS` `a` + `c` + `r`, `render/fx/kinds.js`). It is the guaranteed fallback: no download, no local client, no network.
  - The **local-art tier** is optional: a kind's `local` spec (`{ group, layers: [{ name, scale? }], tint?, dur? }`) names pictures of the local client (`data/local-assets.json`, group + name). `render/fx/localart.js` resolves them and `render/fx/simfx.js` draws them **as in-place ground fields at the anchor, size-capped to about one body** (the layer set's drawn radii `r × layer.scale` are scaled down together so the largest is at most `LOCAL_FX_MAX_R` = 1.1 tiles, preserving the authored ratios; `render/fx/localart.js` / `render/fx/simfx.js` `_fxLocal`) **instead of** the procedural archetype only when the client has every layer listed AND loaded; otherwise — art not extracted, manifest/join not loaded yet, a load failure — the procedural tier is drawn. A listed layer still loading is prefetched, so a later event uses the official art; a layer the manifest does not list is not fetched at all. Never a blank frame, and the fallback never depends on the network. **Two switches opt the tier off:** `settings.localFx === false` at run time (like a quality tier, on by default; no mandatory user setting), and the source-level one-line kill switch `LOCAL_ART_ENABLED` in `render/fx/localart.js` (default `true`; set it to `false` and `fxLocalFor` / `fxLocalSource` return null, so **every** operator falls back to procedural — generated table and hand-wired kinds alike).
  - A kind **shared by many operators** (`aoe`, `strike`, `champagneBomb`, `takeoff`, …) attributes its layers to the event (`render/fx/localart.js` `fxLocalFor`, `render/fx/simfx.js` `_fxLocalOp`): `local.bySkill: { <extra.skill>: local }` for an explicit label and `local.byOp: { <spine|defId>: local }` for the emitting operator (the caster `src` first — a `strike` is anchored on its victim — else the anchor `id`, so a token's kind keys its token id). A `byOp` / `bySkill` entry merges over the base and may inherit `group` / `tint` / `dur`; a non-listed caster keeps the procedural tier and is never fetched.
  - **The season roster's generated table** (0.2.0; narrowed again after the "many operators paint a big flat picture" report): when a kind carries no layers of its own (or marks itself `official: true`), `fxLocalFor` falls back to `render/fx/official.js` `FX_OFFICIAL` — generated by `tools/build-fx-official.mjs` from `data/chess.json` (the visible roster), the kits' emitted fx kinds and the committed manifest. Each operator maps to its own effect bundle's signature Texture2D layers for **the kinds their kit actually emits**, so a registered operator's official art supersedes the procedural archetype without editing any kit or kind, and an operator whose kit emits nothing (or whose art is not extractable) is absent from the table and keeps the procedural tier. Four restrictions keep a bad pick off the board: (a) **only soft in-place effect pictures** — the `flow` / `ray` / `glow` / `ring` / `star` / `light` / `smoke` / `aura` / `halo` families (`EFFECT_TEX`); walls, decals, patterns and object / prop / icon-looking textures (`char_*`, `special_object_*`, `bg_*`, `pattern_*`, `water_*`, …) are **never** a layer, and a bundle with no qualifying picture gets no entry (procedural stays); (b) **no animation grid** (a `flipbook*` / sprite-sheet / atlas / sequence image packs many small frames, so one layer would show a whole sheet of images — `SHEET`); (c) **only AREA / SELF kinds** whose archetype is `blast` / `zone` / `healAoe` / `wave` (an area happens at a spot) or `buff` / `shield` / `shatter` / `summon` / `vanish` / `lift` / `sleep` / `heal` / `down` / `counter` / `dodge` / `dp` / `coin` / `sp` (it happens on the unit) — the per-attack / impact family (`crit` / `strike` / `slash` / `beam` / `bolt`, `IMPACT_KINDS`) and the per-target / instant / unit-attached archetypes (`volley` / `shell` / `move` / `blink` / `mark` / `reticle` / `flame` / `wall` / `chill` / `telegraph`) are drawn procedurally, because a ground field on them just litters the board during combat (`KIND_ARCH`); (d) every drawn layer is **size-capped to about one body** at run time (see the local-art bullet). An operator whose usable textures are all sheets, whose bundle has no qualifying effect picture, or whose kit emits only denied kinds is therefore absent and keeps the procedural tier. Re-run the generator after an extraction or a roster change; an operator may be pinned by hand in `tools/local-extract/fx-official-overrides.json` (created on demand). Our 20 `CUSTOM_CHESS` operators are **skipped before the pin lookup** (`identifier ≥ 900`, see the custom-operators bullet below), so they are absent from the table on purpose.
  - **The normal-attack impact is procedural — not taken from the official client (0.2.0 revision).** An earlier design gave every operator a shared `hit` kind drawn from their one signature Texture2D as a ground field at the victim; it was **removed as visibly wrong**. The official per-attack hit is *not* a per-operator texture: the projectile prefabs (`battle/prefabs/[uc]projectiles.ab`, 2,858 prefab objects) name a particle-system effect prefab in `_effectsWhenHit` (the generic `common_hit_01` / `common_heal_hit_01`, or `<op>_hit_01` / `<op>_attack_*_hit`), which resolves to a cluster of `ParticleSystem`s, materials and transforms in the operator's `battle/prefabs/effects/<stem>.ab`. Drawing the operator's largest bundle texture as a ground field put the wrong art at the wrong anchor and scale (e.g. 银灰's 512² `svrash_02` flow art smeared ~2.4 tiles across the floor under the victim, 隐现's `flipbook_215` bullet sheet as a ground band), so the normal-attack impact (`render/fx/projectiles.js` `_impact`, `render/fx/numbers.js` `damage`) is the procedural hit (glow + burst / crescent slash) for **the whole roster** — a correct procedural effect beats a wrong official one. The `hit` kind and `fxOfficialHit` / `OFFICIAL_HIT_KINDS` are gone, and no roster operator's normal attack consults the manifest. **Our custom operators are no exception any more (owner, 2026-10-16):** the fork's hand-authored `FX_HITS` was dropped; our 20 `CUSTOM_CHESS` operators take the official battle effects like every other operator and fall back to this same procedural hit (see `docs/OUR-FEATURES.md` §2). Faithful per-attack impacts for **every** operator — retiring the procedural hit — are a **planned future task**: a Unity particle-system importer for the `effects/*.ab` prefabs plus a per-operator projectile→`_effectsWhenHit` mapping (both readable with the existing UnityPy venv; see `docs/OUR-FEATURES.md` §1).
  - The colour order is the project's usual **local → mirror → neutral** (assets.js): the official picture first, then the procedural drawing (fx kinds have no mirrored web copy). This is the same per-client graceful degradation as the models and emotes (owner's analogy: Minecraft shader settings) — a friend joining without the local art sees the procedural effect.
  - **Applied:** `battle/prefabs/effects/kalts2.ab` carries its own Texture2D (38, extractable with UnityPy — `tools/local-extract/extract.py` job `fx/kalts2`, MATCHMAKING §35.9); the S2 bursts **are** ground fields in the official prefab. Since 2026-10-16 our operators carry **no local art** (owner): `FX_KINDS.kalts2Heal` / `kalts2Damage` draw their procedural green / red orbs and the official battle effects (`render/vfx/**`) stand for the burst. The 驭械术师 浮游单元 (the funnel `drone` pod, `PROJ.drone`) **stays procedural**: its textures live in unresolvable external CABs and no standalone sprite/spine ships in the client (`render/textures.js` `drone`).
  - **Adding a new effect:** write/keep its procedural archetype first (always present), then, only if official art is obtainable, add a `local` spec naming the extracted layers — never a `local`-only kind.
  - The S1 医疗单元 bundle `kalts2_skill_02_*` also has `indicator_*` / `start_*` / `trail_*` / `buff_01` prefabs; their textures are in the same `fx/kalts2` group for future kinds.
  - **The whole season roster** (0.2.0): `tools/local-extract/extract.py` reads the visible chess from `data/chess.json` and extracts **every** official operator's per-operator effect bundle `battle/prefabs/effects/<stem>.ab` into `fx/<stem>` (Texture2D only; `EFFECT_FX_BUNDLES`, still overridable with `FX_BUNDLES`). 119 of the 120 operators carry a bundle in the CN client (1,736 textures, ≈ 67 MB); 能天使 `char_103_angel` ships no `angel.ab` here, and 砾 / 石棉 / 白雪 / 花 / 亚叶 have an empty / art-less bundle — those keep the procedural tier. Our 20 `CUSTOM_CHESS` operators are **excluded** from the table and from every kind's local art (owner, 2026-10-16): they use the official battle effects and fall back to the procedural archetype, exactly like the roster. The generated table covers the roster (50 operators — those whose kit emits an attributable skill fx kind and whose bundle has a non-sheet single-frame effect). Five entries left it in the sheet / impact fix: `char_373_lionhd` (its whole `fx/lionhd` bundle is the one `flipbook_86` animation grid) and the four whose kit emits only impact kinds (`char_294_ayer` 'strike'; `char_145_prove` / `char_4100_caper` / `char_264_f12yin` 'crit') — all keep the procedural tier. The 2026-10 **size / texture / kind narrowing** then took the table from 86 to 50: it dropped every operator whose bundle has no soft effect picture (walls / decals / patterns / object-looking textures — e.g. `char_102_texas`'s `jian_01`, `char_196_sunbr`'s `meat_01`, `char_2027_wang`'s `char_wang_05`), and every operator whose kit emits only denied kinds (`char_126_shotst`, `char_4145_ulpia`, `char_264_f12yin`); an operator with a qualifying picture but no in-place kind is absent just the same. Their procedural tiers stay. Normal attacks are **not** in the table: their impact is procedural (see the "normal-attack impact" bullet above) — 克莱门莎's included (our custom operators carry no table entry at all any more).
  - **A clone gets the tier without extracting:** the art under `public/assets/local/**` is committed (.gitignore), but the per-machine `data/local-assets.json` is not. `tools/local-extract/committed-manifest.mjs` writes `data/local-assets.committed.json` (the same keys) and `server/http/static.js` serves it in place of an absent per-machine manifest, so a fresh clone's fx official tier, 3D board, local enemy/token spines and UI icons resolve.
  - **The served manifest is the UNION of the two — a partial per-machine file silently drops only what it alone carries.** `/data/local-assets.json` is answered with `data/local-assets.committed.json` **plus** the per-machine `data/local-assets.json` (`server/http/static.js`), so the committed art (tokens, enemies, UI, maps, meshes, fx) resolves on every machine whether or not that machine extracted anything. The committed manifest also lists the battlefield **scenes** now, under the `scene` / `bin` keys the 3D board asks for, so a machine whose own file is partial (e.g. replaced by an extraction that ran only one set) still gets every scene the repository ships: the scene tests (`test/render/board3d-scene.test.js`) and the token canary `test/render/token-wang-stone.test.js:48` still read the machine file **directly** and can go red for art only that file carries, while the client draws the committed art through the union (verified 2026-10-16: with the laptop's file cut back to its 12 scene groups, 望's 棋子 still resolved to `/assets/local/spine/token/token_10064_wang_stone1/…` through the union). Add the missing groups with the extractor (`tools/local-extract/extract.py --only spine/token`, `--only spine/enemy`, …) — it **merges** into the existing manifest (`merge_manifest`: a `--only` run keeps every other group) and writes each group's own `kind` / fields. Copying groups in by hand only works for the **spine** ones (the committed `TextAsset` / `Texture2D` entries match what the extractor writes); its `mesh/*`, `map/*`, `ui/*`, `emoticon/*` groups carry another `kind` vocabulary (`materials` / `prefab` / `webp`, from `tools/local-extract/committed-manifest.mjs`'s lowercase rule) and this file must carry **no** `fx/*` group at all (that file list is `data/local-fx.json`) — merging those makes `test/local-extract*.test.js` / `board3d-extract` / `emotes` fail. Do **not** point `committed-manifest.mjs` at `data/local-assets.json` either: it writes the repository's own groups, and a machine file carries per-machine extras and the extractor's kinds; the scene key rule handles `scene.json` / `scene.bin` correctly now, but the machine file stays the union's other half. A partial machine file used to lose its scenes from the client too; the committed scenes close that gap.
- **Spine memory** (`public/js/assets.js`): skeletons are refcounted in an LRU with an idle budget (`SPINE_IDLE_BYTES`, 48 MB) and a 15 s grace; eviction runs `SPINE_EVICT_DELAY_MS` (1 s) after a release, the "no scene on screen" budget (0 bytes) applies after `SPINE_QUIET_DELAY_MS` (3 s) with nothing referenced, and a skeleton whose unload is still in flight is never handed out again — a new load waits for the unload (DESIGN §17.1; it used to leave operators invisible after a battle → prep switch).

### Looking up `data/chess.json` asset ids

`data/chess.json` stores asset **ids** in `chess[*].assets` (docs/DATA.md). They map onto this manifest as follows (checked for all 298 chess that carry `assets` among 306 records — the 8 DIY filler ids have none, 2026-12-12; every other record):

| `assets` field | Example id | Manifest URL |
|---|---|---|
| `avatar` | `char_498_inside` / `char_498_inside_2` | `chars[id].avatar` / `chars[id minus "_2"].avatarE2` |
| `portrait` | `char_498_inside_1` / `char_498_inside_2` | `chars[id minus "_1"].portrait` / `chars[id minus "_2"].portraitE2` |
| `spine` | `char_498_inside` | `chars[id].spine.front` (and `.back`) |
| `skillIcon` | `skchr_inside_2` | `skills[id]` (the id is the skill's `iconId`) |
| `subProfIcon` | `sub_fastshot_icon` | `prof.sub[id minus "sub_" and "_icon"]` |
- **Missing unit SFX:** use `audio.sfx.battle.enemyHit` or a WebAudio blip (research 07 §6.4).
- **Bond icons:** if the real glyph ever fails, the stored file is the nation camp logo.

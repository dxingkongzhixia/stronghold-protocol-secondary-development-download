# ASSETS — What is downloaded

Part of [ASSETS.md](../ASSETS.md)

## What is downloaded

| Class | Source | Local path (under `public/assets/`) |
|---|---|---|
| Operator avatars, 180×180. Base, plus E2 when it exists. | yuanyan3060/ArknightsGameResource `avatar/` | `char/avatar/{charId}.png`, `char/avatar/{charId}_2.png` |
| Operator half-body portraits, 180×360 | yuanyan `portrait/` | `char/portrait/{charId}_1.png`, `_2.png` |
| Operator full-body illustrations, the seat card's 立绘 (owner 2026-10-24). E0/E1 first, E2 fallback; cropped to a head-and-torso 3:5 window, resized to 1100 px high and encoded as WebP. A dump miss is a normal fallback to `portraitE2`. | Aceship/Arknight-Images `characters/{charId}_1.png` / `_2.png` (jsDelivr first, then the GitHub proxy; `tools/illust.mjs`) | `char/illust/{charId}.webp` |
| Skill icons: every skill index of every planned operator (DESIGN §16 loadouts, 自选 picks) | yuanyan `skill/` | `skill/{iconId sanitized}.png` |
| Module type icons: the `typeIcon` of every module of `data/chess.json` and `data/backups.json` (the 干员调配 / 自选 module tiles when the local-client art lacks them) | AA2 `cn` `arts/ui/uniequiptype/{typeIcon}.png` (else its lower-case name: `WAH-Y` → `wah-y.png`) | `module/{typeIcon in lower case}.png` — one file per type: the official data spells one DEC X module `dec-X` and the others `dec-x`, and paths that differ only in case are one file on Windows / macOS and in a release zip |
| Enemy icons | yuanyan `enemy/`. Fallbacks: the handbook id, then the base id. | `enemy/icon/{enemyId}.png` |
| Token avatars | yuanyan `avatar/` | `token/avatar/{tokenId}.png` |
| Bond icons (the real autochess glyphs) | ArknightsAssets2 `cn` `ui/autochess/[uc]autochesscommon/arts/bondicon/`. Fallback: the camp logo. | `bond/{bondId}.png` |
| Shop item icons | AA2 `…/arts/shopitemicon/` | `item/{trapId}.png` |
| Band (strategy) icons | AA2 `…/arts/bandicon/` | `band/{bandId}.png` |
| Profession, sub-profession and battle-card icons | AA2 `arts/profession_hub`, `arts/ui/subprofessionicon`, `ui_battle_new/battlecard` | `prof/icon_{p}.png`, `prof/large_{p}.png`, `prof/battlecard_{p}.png`, `prof/sub/{subProfessionId}.png` |
| UI sprites (see below) | AA2 `ui/autochess/**`, `arts/**`, `activity/[uc]act2autochess/**`, `battle/[pack]common/sprites` | `ui/{group}/{key}.png` |
| The 36 battle emotes and the 19 玩法说明 (tutorial) pages, which `tools/local-extract` also extracts (GitHub issue #42: without the local client a server showed default emote icons) | AA2 `cn` `ui/emoticon/theme/[uc]{themeId}/icon/{picId}.png` (`shared/constants.js EMOTE_CATALOG`) and `arts/guidebookpages/[pack]autochess/{key}.png` (1024², shown at 16:9 like the local copies) | `ui/emoticon/{dir}/{picId}.png`, `ui/guide/{key}.png` |
| Operator battle Spine (Front, Back) | fexli/ArknightsResource `spine/{id}/{id}/{Front,Back}/` | `spine/op/{charId}/{front,back}/{stem}.{skel,atlas,png}` |
| Token Spine | fexli: the default model, or else the first skin variant (`spine/{tokenId}/{variant}/Spine/`) | `spine/token/{tokenId}/{stem}.*` |
| Enemy Spine (PC build, premultiplied alpha) | isHarryh/Ark-Models `models_enemies/{key}/`, file names from `models_data.json` | `spine/enemy/{enemyId}/{stem}.*` |
| Enemy Spine that no dump carries (灼热源石虫 / 炽焰源石虫) | the local client only (`tools/local-extract/extract.py ENEMY_SPINES`, optional); never downloaded and never required: an overlay of the web alias (`enemies[id].spineLocal`) | `local/spine/enemy/{enemyId}/{stem}.*` (listed in `data/local-assets.json`) |
| Token Spine that no dump carries (40 summons: most 自选 summons, 凯瑟琳's 爬行号·防护单元, 凛御银灰's 风雪之眼, 乌尔比安's 从不混淆的方向) | the local client only (`tools/local-extract/extract.py TOKEN_SPINES`, optional); never downloaded and never required: an overlay (`tokens[id].spineLocal`; without it the avatar diamond) | `local/spine/token/{tokenId}/{stem}.*` (listed in `data/local-assets.json`) |
| Official trap models: 射击台 and 阻隔工事 (`trap_1105_accrate` = renderer `crate`, #663) | `arts/maps/common/trap/trap_110.ab`, `tools/local-extract/extract.py --only mesh/trap_110`; only `trap_1106_achplat`, its materials and textures (battle prefab scale 0.01, X rotation −90°). The crate mesh (`trap_1105_accrate`) is not in the committed extraction. Texture copies use lossy WebP quality 95. Without the crate mesh or texture the 3D board keeps `s_common_box_01` + atlas (procedural box if that mesh is absent); 2D keeps its atlas crops | `local/mesh/trap_110/{trap_1106_achplat,trap_1105_accrate}.obj`, `TX_*.png` / `.webp`, `materials.json`, `prefab.json` (listed in `data/local-assets.json`) |
| Official battlefield scenes (one per battlefield: meshes, lightmaps, albedo + normal / roughness / emission maps; load.js `loadScenePack`) | the scene bundles `scenes/activities/<season>/level_<stage>/…` (`tools/local-extract/extract.py --only scene`, optional). The client carries them only while the season runs; off season `tools/local-extract/fetch_scenes.py` downloads the bundles of the in-season version `26-04-13-12-31-42_e9b560` from the official CDN into `.cache/official-scenes/` (33 bundles, 22,801,308 bytes compressed on the Android list, md5-checked), and the materials / textures still come from the local client's theme bundles. Beside each albedo the material's normal, metallic-gloss and emission maps are exported too (`tools/local-extract/derived.py` rebuilds the RGB normal `_rgb` from Unity's two-channel BC5 / DXT5nm packing and the roughness `_rough` from the gloss A), and `render/board3d/materials.js` `sceneMaterial` shades the board with them: albedo × `_Color` × the lightmap and the key light, the normal map, a roughness sheen and the emission. Each battlefield theme is then graded by `render/board3d/theme.js` — a global default row plus a per-theme override (`exposure` = the renderer's tonemap exposure, `ambient` = the neutral probe fill, `sun` = the key-light gain, `tint` / `saturate` = the finish; the sand row also carries an `apron` = a soft band of the scene's own sand texture blending out from the field, `scene.js` `_buildApron`, its inner edge held a `gap` clear of the last playable row — the earlier raised ring/lane `platforms` was a wrong read of the official and is gone; the sand row's `platforms` now authors the official's **localised raised blocks** (the field's left-middle terrace + the corner blocks, flat-topped sandstone boxes shaded by the scene's own key light, `scene.js` `_buildPlatforms`), `CONTENT-AUTHORING.md` §8.3); a scene's standing props (rocks / crates / cacti) are split out of its merged terrain by triangle-connected component (`load.js` `splitSceneProps`), each becoming its own mesh so it casts a crisp realtime shadow on the ground, while the terrain keeps its baked lightmap shadow and does not re-cast it; the theme comes from the scene doc's albedo-texture family (`THEME_MARKERS`), never from taste. `_HG_VERTEX_COLOR_BLEND_ON` is deliberately NOT applied (the material's `_Color2` is a dark red-brown; blending the field's vertex colours to it red-shifted the board away from the official's pale sandstone). The extracted files live under `public/assets/local/scene/` — **tracked since 2026-10-14**, so the repository stores the extracted files (the original bundles are not stored); keep a copy aside before reverting the 3D-scenes merge (`docs/UPSTREAM-MERGES.md`). A full release zip includes them when the packaging machine extracted them (`npm run package` prints a `battlefield scenes` line); a lite zip and a source install fetch and extract them with `node tools/setup.mjs --scenes`. Without a scene the 3D board draws its procedural metal tiles | `local/scene/{stageId}/scene.json`, `scene.bin`, `lm{i}.*`; `local/scene/tex/{texture}.*` (listed in `data/local-assets.json`) |
| BGM | AA2 `voice` branch `audio/sound_beta_2/music/**` (大厅/休整期 `act1autochess`, 开战 `act13side/m_bat_kazimierz2_{1,2}` — 骑士之日 / 无畏者; the 开战 track follows the round: `_2` 无畏者 rounds 1–7, `_1` 骑士之日 from round 8). 规程's per-version tracks are `public/js/audio.js` `VERSION_BGM` (theme `m_sys_act3autochess`; 开战 / 联防 / 领袖战 from that version's `waves.json` `bgm`: V3_1 `chernobog` / `act3mainss_bat2` / `corrosion` / per-boss, V3_1_1 `act28side1` / `sandbox_2_bossbattle` / `m_bat_act12side_01` / `act3autochess_boss` + `hideBoss`) | `audio/bgm/{file}.mp3` |
| 主界面音乐 (Hub 音乐, owner 2026-10-25) | AA2 `voice` `audio/sound_beta_2/music/**`, resolved from the official `excel/audio_data.json` → `musics[]` catalogue by the ids in `tools/assets/lobby-music.mjs` (name / bank / intro / loop; `bankAlias` followed like the BGM banks). `node tools/lobby-music.mjs` downloads the 24 主界面 / 活动 / 联动 / 危机合约 themes; `fetch-assets` plans the same leaves | `audio/music/<musicId>_{intro,loop}.mp3` |
| SFX (UI, battle, per unit) | AA2 `voice` `audio/sound_beta_2/**`, mapped from `audio_data.json` banks | `audio/sfx/{same sub-path}.mp3` |
| 干员战斗语音 (中文) | AA2 `voice` `audio/sound_beta_2/voice_cn/{charId}/cn_nn.mp3` — the lines `charword_table.json` lists (`placeType` = when the game plays one, `voiceAsset` = the path); the local **CN** client's `voice_cn/` bundles when a machine has it (`tools/local-extract/extract-voice.py --dub cn`); `--voice-lang=jp\|en\|kr` takes the same file names from `voice/`, `voice_en/`, `voice_kr/` | `audio/voice/{lang}/{charId}/{cn_nn}.mp3` |
| 干员战斗语音 (日本語, `audio.voiceJp`) | the same lines from ArknightsAssets2 `voice/` (`voice/{charId}/cn_nn.mp3`, the JP dub); the local JP client's `voice/` bundles when a machine has it (`tools/local-extract/extract-voice.py --dub jp`) | `audio/voice/jp/{charId}/{cn_nn}.mp3` |
| Fonts: Bender Regular and Light, Novecento Wide | TimWangZi/The-font-of-Arknights | `public/fonts/*.{otf,ttf,woff2}`, `public/fonts/fonts.css` |
| 统计页官方模板（标题六边形遮罩、计数辉光、纪录图标、盟约/策略框、成员与成就阶级、标题栏、数字/标签字体） | `web.hycdn.cn` `arknights/webview/act1autochess.*.css`（内嵌 base64 图）+ 同站 `assets/img`、`assets/fonts`；单独跑 `node tools/fetch-stats-assets.mjs`（`tools/assets/stats-template.mjs` 定义 37 个任务，CSS 缓存在 `.cache/stats-template-*.css`） | `ui/statistics/{title-mask.svg,count-glow.png,record-*.png,member-tier-*.png,achievement-*.png,heading-*.png,*-frame.png,number-font.woff2,label-font.woff2,fonts.css}`，文件在 `public/assets/ui/statistics/`；`data/assets.json` 尚未登记（页面走降级样式）；页面读不到时按缺省样式降级 |

The operator avatars, operator portraits, skill icons and the enemy/token icons (the `yuanyan` rows) all come from
**yuanyan3060/ArknightsGameResource** — the one dump GitCode mirrors. `--asset-source=gitcode` fetches them through
`https://raw.gitcode.com/gh_mirrors/ar/ArknightsGameResource/raw/main/…` when direct GitHub is blocked and the gh-proxy
prefix is not wanted (`docs/DEVELOPMENT.md` §9, "Mirror selection"). It is a read-only anonymous mirror; the file is
byte-identical to the GitHub raw copy (`avatar/char_377_gdglow.png`, 58,987 B, checked 2026-10-08).

The **full-body seat art** (`chars[charId].illust`, owner 2026-10-24) comes from **Aceship/Arknight-Images**
`characters/{charId}_1.png` (E0/E1 first; `_2`, whose E2 art often carries a huge effect, is the fallback).
`node tools/illust.mjs` downloads it through jsDelivr (the GitHub proxy and direct raw are fallbacks), crops a
head-and-torso 3:5 window around the character's alpha box, resizes it to 1100 px high and encodes WebP with Pillow,
then updates the manifest's `illust` entries and its hash. `fetch-assets` plans the same leaf
(`char/illust/<charId>.webp`), converts the newly downloaded PNG in place and drops a file Pillow could not encode —
the card then falls back to `portraitE2` / `portrait`. The core skin catalogue's own `illust` files are separate
(`docs/SKINS.md`).

The **主界面音乐** library (owner 2026-10-25) is the official game's own 主界面 music list: `tools/assets/lobby-music.mjs`
names the 24 catalogue ids (主题 / 活动 / 联动 / 危机合约), `tools/assets/audio.mjs` `indexAudio().music(id)` resolves each id's
bank — following `bankAlias`, like the BGM banks — to its intro / loop under AA2 `voice` `sound_beta_2/music/`.
`node tools/lobby-music.mjs` downloads `<id>_{intro,loop}.mp3` through gh-proxy (curl, like `tools/illust.mjs` uses its
own sources) into `public/assets/audio/music/`, verifies the MP3 frame, writes `audio.lobbyMusic` and updates the
manifest hash; `--offline` only rewrites the manifest from files on disk. The plan declares the same leaves, so a later
`node tools/fetch-assets.mjs` keeps them. The default Hub theme is the mode's own `bgm.lobby` and is not duplicated here.

### Music pack (optional, not committed)

The PC client's `Arknights_Data/StreamingAssets/AB/Windows/audio/sound_beta_2/music/<act>/<stem>.ab` holds the whole
official 音乐鉴赏 catalogue as one Unity AssetBundle per recording (client-specific LZ4AK compression; `aklz4.py`
registers the decoder). `tools/local-extract/music.py` extracts all **218 unique recordings / 241 catalogue entries**
(8.4 h, 349 intro+loop AudioClips, 44.1 kHz stereo PCM), loudness-normalises each to **-14 LUFS / -1 dBTP**
(`ffmpeg loudnorm`, the owner's 2026-10-25 音量 report) and encodes MP3 160 kbps into `var/music/`:

```
py -3.14 tools/local-extract/music.py --game "<client>/Arknights_Data/StreamingAssets/AB/Windows" \
  --out "<run tree>/var/music"
```

It writes `var/music/index.json` (`{ entries: { [id]: { name, group, intro?, loop } } }`, group = theme / event /
collab / contract / rogue / sandbox / story / other) and is resumable (`--only=…`, `--force`). Empty official names
(the act29side camp variants, internal story/activity themes, ED sizes) are filled from
`tools/assets/music-titles.json` — PRTS's 音乐鉴赏 titles plus the camp variants — so the picker never shows a raw
`music_…` id. The pack is **not in the repository** (~580 MB, and the repo is already ~1 GB); `var/` is git-ignored. `server/index.js` serves it at
`/music/index.json` and `/music/<id>_{intro,loop}.mp3`; `public/js/ui/musicLibrary.js` merges it over the committed
`audio.lobbyMusic` for the picker (pack wins for the same id). Without the pack the Hub keeps the 24 committed tracks.

**Deploying the pack:** upload `var/music/` beside the code (it is excluded from the usual `tar` — docs/AI-WORKFLOW.md
(d)). The app server serves it at `/music/`; `audio.js` treats that route as server-local (it does not try the art
relay/CDN first) — add a `/music/` route to the relay only if you also point the client there.
`py -3.14 -m pip install --user UnityPy lz4 imageio-ffmpeg` are the optional local-extract requirements.

The Hub's **剧情背景** theme (owner 2026-10-25) uses 54 story CGs from the owner's folder. `tools/assets/hub-story.py
--src <folder>` resizes them to ≤1920 px, encodes WebP q85 (~7.7 MB total) into `public/assets/ui/hub/story/story-NN.webp`
and writes the list `public/js/ui/hub/storyImages.js`; the settings dialog offers one tile, and clicking it opens a
chooser with the source image names. The chooser's thumbnails load through an `IntersectionObserver` (only the visible
rows), and the chosen file is stored in the backdrop preference. These files are deliberately **not in
`data/assets.json`** — the boot art preloader would fetch all of them otherwise (`docs/UI-HUB.md`).

The `stem` of a Spine model is the upstream file name. Two examples: `char_107_liskam` has the stem `char_107_liskarm`, and `enemy_9032_aclionk` uses `enemy_1559_vtlionk`. The skel and atlas of a model always share one stem. pixi-spine locates the atlas by swapping the extension, so this matters.

### Id scope

- **Operators:** all 138 pool charIds from `activity_table` (`charShopChessDatas[*].charId ∪ backupCharId`), including hidden chess and backup operators; plus every unit of `data/backups.json` research 07 does not list — the 65 自选 owned-6★ picks (2026-12-12) (`diy.ownedPool`, DATA.md §18; the collab operators are not in the data, and 焰狐龙梓兰's entries left the manifest when she left the pool in 0.2.0) — planned from 07's URL patterns (`tools/assets/plan.mjs patternOperator`, `tools/fetch-assets.mjs dataExtras`): avatar and portrait (E0–E1 and E2), the default-skin battle Spine Front / Back, the icon and skill sound of each skill, the sub-profession icon. 221 operators in all (211 with a Back model; 2026-11-07).
- **Tokens:** the 23 pool tokens and the 34 summons of the 自选 picks (`data/backups.json tokens`) as extra tokens today (2026-12-12; 57 distinct, 57 entries in the manifest): their avatars; no dump carries the battle Spine of the 自选 summons (upstream has at most skin variants, which the default locations miss), so the web manifest has no model for them — 41 tokens have the official model as an optional local-client overlay ("Token models from the local client"); the rest (mostly the 自选 summons) have no model in the game at all.
- **Enemies:** 253 ids with icons; the manifest has 352 enemy records (249 in `data/enemies.json`; 心烛 has no assets). The set is the union of:
  - the 07 enemy list;
  - every enemy in the `act1autochess_*` wave, boss and 联防 levels that act2 modes use (from `05-maps.json`; the tutorial is excluded);
  - the bosses (`boss_1..10`);
  - the closure of their summons (`randomEnemyAttribute` spawns and blackboard `enemy_key` references);
  - every key of `data/enemies.json` (built by `tools/build-data.mjs`, when present), which adds for example the enemies swapped in by 机变 effects;
  - the bosses' handbook/model ids, such as `enemy_1559_vtlionk`;
  - enemy units spawned by operator kits (research 03 skills/talents). For example, 隐德来希's default S3 summons 心烛 `enemy_5601_entlec` through the talent key `take_extra_enemy_key`. 心烛 has no icon and no Spine in any dump, so it has no manifest entry: it is reported as a miss, and the client must draw a glyph.
- **Extra tokens:** any `token_*` key of `data/tokens.json` that research does not list gets the default avatar and Spine locations.
  - The non-token summons in that file (`enemy_9012_acloon` 炎佑, `char_605_cmedic`, `char_613_acmedc`) are found under `enemies` and `chars`.
- **Skill icons:** every skill index of every planned operator (the default one first; DESIGN §16 loadouts, the 自选 picks' three skills): 548 icons (2026-11-07).
- **UI:**
  - every group from `07-assets.json → autochessUi`: rarity, elite and chess-level sprites, the shop panel and cards, HUD, bond board, equip slot, round dialog, band choose, settlement, prepare backdrop;
  - `arts` (rarity stars, elite icons, the camp logos of pool nations, the loading illustrations used by the act2 modes, battle common sprites, act2 entry backdrops and season logo, item rarity frames);
  - extras (`tools/assets/plan.mjs UI_EXTRAS`): mode choice art, battle-ready backdrops, battle UI (speed, pause, HP slider, attack range, boss avatar frame, skill ready), `empty_skill`, the 机变 panel and cards, the equip-replace dialog, the bond detail dialog, the prep-ready panel, stage-info titles, the 36 battle emotes (`emoticon/{dir}/{picId}`) and the 19 玩法说明 pages (`guide/{key}`) — these two keyed by the group and name of `data/local-assets.json`.

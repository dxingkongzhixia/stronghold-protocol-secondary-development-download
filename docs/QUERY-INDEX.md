# QUERY-INDEX — where to find what

<!-- doc: role=entry status=current -->

A **lookup table** for an agent or a newcomer: start from the question you have, land on the owning
document or code file. The authoritative docs are still the ones linked here; this file only points.

Orientation first: [`AGENTS.md`](../AGENTS.md) / [`AI-AGENT.md`](AI-AGENT.md) (AI agent),
[`DEVELOPER.md`](DEVELOPER.md) (human) → [`docs/README.md`](README.md) (documentation system) →
[`docs/RULES.md`](RULES.md) (rules) → [`docs/PROJECT-STATE.md`](PROJECT-STATE.md) (where are we now).

> **Pinned vs free docs.** `test/docs/docs-consistency.test.js` pins exact wording in `DESIGN` / `design/` /
> `history/` / `SIM.md` / `META.md` / `DATA.md` / `README.md` / `DEPLOY.md` / `PLAYING.md`;
> `test/docs/docs-paths.test.js` checks every path and link in `ARCHITECTURE.md` and `CONTRIBUTING.md`;
> `test/docs/docs-mojibake.test.js` checks encoding for every `.md`. Reorganise freely only in the
> **free** docs (`AI-AGENT`, `DEVELOPER`, `RULES`, `PLUGIN-DEV-GUIDE`, `HANDOVER`, `PROJECT-STATE`,
> `MATCHMAKING`, `OUR-FEATURES`, `UPSTREAM-MERGES`, `AI-WORKFLOW`, `TESTING`, `MOBILE-UI`,
> `BOT-STRATEGIES`, `EXTERNAL-AI`, `AI-STRATEGY`, `PLUGIN-BUILD`, `keel/*`, this file, `AGENTS.md`).

## 1. Orientation and current state

| question | file |
|---|---|
| What is this project? How do I run it? What can players do? | [`README.md`](../README.md) |
| Why is the mainline reference-only now? Where is our positioning stated? | [`PROJECT-STATE.md`](PROJECT-STATE.md) §10 · [`../README.md`](../README.md)「与主线的关系」 |
| Which documents exist, which are authoritative, and which should I read first? | [`docs/README.md`](README.md) |
| Two documents disagree — which one wins? Which doc owns this topic? | [`docs/README.md`](README.md) §4 (same topic, who wins) and §5 (authority order) |
| I am adding or moving a doc — where must I register it? | [`docs/README.md`](README.md) §7.3 |
| How do I run tests / where does a new test go / can I move golden / what are the CI jobs? | [`docs/TESTING.md`](TESTING.md) |
| Why is the first load slow / how many requests and bytes / what are the FPS and bot-CPU budgets? | [`docs/PERFORMANCE.md`](PERFORMANCE.md) |
| A test is red — is it me or a known flake? | [`docs/TESTING.md`](TESTING.md) §7 (known flakes) and §9 (triage) |
| What is the test-system optimization plan / what is left to do? | [`docs/TESTING-PLAN.md`](TESTING-PLAN.md) |
| I just inherited this — where do I even start? | [`docs/DEVELOPER.md`](DEVELOPER.md) (human) / [`docs/AI-AGENT.md`](AI-AGENT.md) (AI) |
| Which documents belong to a module, and in what order do I read them? | [`docs/MODULE-INDEX.md`](MODULE-INDEX.md)（模块 → 权威·实现·测试·代码；真人链 / AI 链） |
| Where are the game rules, and which document wins? | [`docs/RULES.md`](RULES.md) → [`docs/DESIGN.md`](DESIGN.md) |
| I want to develop a plugin — where do I start? | [`docs/PLUGIN-DEV-GUIDE.md`](PLUGIN-DEV-GUIDE.md) |
| How do I fetch official data, extract local-client art/audio, or record where it came from? | [`docs/TOOLKIT.md`](TOOLKIT.md)（工具集：来源表、客户端探测、provenance） |
| What is deployed right now, which switches, which backups, known issues? | [`docs/PROJECT-STATE.md`](PROJECT-STATE.md) |
| Why does opening a plugin room take a while / spike the CPU? How do the build caches work? | [`docs/PLUGIN-BUILD.md`](PLUGIN-BUILD.md) |
| A plugin stopped loading after an update (manifest 2 / Keel) | [`docs/PLUGINS.md`](PLUGINS.md) §3, [`docs/PLUGIN-BUILD.md`](PLUGIN-BUILD.md) §4 |
| Which file implements feature X? | [`docs/ARCHITECTURE.md`](ARCHITECTURE.md), [`docs/DEVELOPMENT.md`](DEVELOPMENT.md), [`docs/DEV-GUIDE-ZH.md`](DEV-GUIDE-ZH.md) |
| What changed in each release? | [`CHANGELOG.md`](../CHANGELOG.md) |
| How do I contribute? | [`CONTRIBUTING.md`](../CONTRIBUTING.md) |

## 2. "Which file implements X?" — code map

| area | entry points |
|---|---|
| server process / HTTP / WebSocket | `server/index.js`, `server/http/` (`routes.js`, `static.js`, `websocket.js`, `buildTag.js`) |
| sessions and the wire | `server/net.js`, `shared/protocol.js` |
| lobby, rooms, seats, reconnect, boot gate | `server/lobby.js`, `server/bootgate.js` |
| matchmaking (野排) | `server/matchmaker.js` |
| match / meta engine (rounds, economy, views) | `server/match/` (`Match.js`, `match/`, `player/`, `unite.js`, `board.js`, `choices.js`, `waves.js`, `finalAssault.js`) |
| battle engine (units, buffs, damage, skills) | `server/sim/` (`Battle.js`, `battle/`, `units.js`, `buffs.js`, `damage.js`, `skills.js`, `targeting.js`, `professions.js`, `content/`) |
| fork-only persistence (accounts, community, stats) | `server/db.mjs`, `server/auth.js`, `server/community.js`, `server/stats.js`, `server/admin.js` |
| account profile: default seat artwork + uploaded avatars | `accounts.art` / `accounts.avatar` (schema v6, `server/db.mjs`), `server/auth.js` (`setArt` / `setAvatar`), `server/lobby.js` (`setArt` / `accountSetArt` / `applyProfile`), `POST /api/account/avatar` + `GET /avatar/<file>` in `server/index.js`, `public/js/ui/artPicker.js`, `public/js/ui/account.js` (`ProfilePanel`), `public/js/screens/room.js` (seat art) |
| shared constants + wire contract | `shared/constants.js` (incl. `APP_VERSION`), `shared/protocol.js`, `shared/stats.js` |
| browser client (screens) | `public/js/main.js`, `public/js/store.js`, `public/js/screens/` |
| browser UI widgets | `public/js/ui/` |
| **main interface switch (classic lobby / Hub)** | [`docs/UI-HUB.md`](UI-HUB.md) · `server/uiMode.js` · `public/js/screens/hub/` · `public/css/screens/hub.css` |
| **手机端（横屏 ≥640×360）：视觉 / 触屏 / 安全区 / 画质 / 验收** | [`docs/MOBILE-UI.md`](MOBILE-UI.md)（清单与验收）· `public/css/devices.css` · `public/js/ui/{device,screenFit}.js` · `public/js/render/app.js`（DPR/质量档）· `npm run check:mobile`（`tools/mobile-audit.mjs`、`public/dev/mobile-audit.{html,js}`、`test/mobile/*`） |
| plugin system review / risks / verification gaps | [`docs/PLUGIN-REVIEW.md`](PLUGIN-REVIEW.md) |
| **Keel（龙骨）插件系统（上手 / 功能 / 架构 / 流程 / 排错 / 模块权限）** | [`docs/keel/QUICKSTART.md`](keel/QUICKSTART.md) · [`docs/keel/FEATURES.md`](keel/FEATURES.md) · [`docs/keel/ARCHITECTURE.md`](keel/ARCHITECTURE.md) · [`docs/keel/MODULES.md`](keel/MODULES.md) · [`docs/keel/WORKFLOW.md`](keel/WORKFLOW.md) · [`docs/keel/DEBUGGING.md`](keel/DEBUGGING.md) · [`docs/keel/README.md`](keel/README.md) · `shared/keel/` · `tools/keel.mjs` |
| **which Keel module / capability should I use?** | [`docs/keel/MODULES.md`](keel/MODULES.md)（七种模块、31 个能力、hooks、模板覆盖、已知差异） · `shared/keel/manifest.js` · `shared/keel/contracts.js` |
| **plugin development guide (workflow, classes, testing, packaging)** | [`docs/PLUGIN-DEV-GUIDE.md`](PLUGIN-DEV-GUIDE.md) |
| plugin content authoring (records, bonds, bands, enemies) | [`docs/CONTENT-AUTHORING.md`](CONTENT-AUTHORING.md), [`docs/PLUGINS.md`](PLUGINS.md) §10 |
| plugin DSL (skills / talents / prep) | [`docs/PLUGIN-DSL.md`](PLUGIN-DSL.md) |
| **PRTS「源代码」玩法插件（已上线：Boss/拟态/凯尔希 band，fork 独有）** | [`docs/PRTS-SOURCE-CODE.md`](PRTS-SOURCE-CODE.md) |
| PRTS 插件 B–E 计划（未做部分） | [`docs/PRTS-SOURCE-CODE-REMAINING.md`](PRTS-SOURCE-CODE-REMAINING.md) |
| 评估过但暂不实现的大功能（先看这里再提新需求） | [`docs/FUTURE-FEATURES.md`](FUTURE-FEATURES.md) |
| **AI 机器人训练 / 布局先验** | [`docs/DEPLOY.md`](DEPLOY.md)（Bot rehearsal / training）, `server/match/botPrior.js`, `tools/train-bot.mjs`, `training/tools/{fork-data,fork-training}.mjs`, `training/`（内置 Rust/Python 训练栈）, `server/training/` |
| **攻击动画节奏（#729：模拟器给真实攻击间隔）** | [`docs/SIM.md`](SIM.md) §9 · `server/sim/snapshot.js` (`atkInterval`), `server/sim/battle/{events,lifecycle}.js` (`['rate', …]`), `public/js/render/attackRate.js`, `public/js/render/units.js` (`setAtkInterval` / `respawn`) |
| **触发型效果 / 场(domain) / 施法窗口 / 离场快照 / 弹道记录 / 伤判守卫**（上游新干员的设计，自研实现） | [`docs/SIM.md`](SIM.md) §7.2.1 · `server/sim/battle/{triggers,domains}.js`, `server/sim/content/kits/shared/{triggerEffect,castWindow,leave,shotRecord}.js`, `DamageInfo.guarded`；样例 `kits/ops/op-{tocka,dminon,oxi}.js` |
| **AI 策略注册表 / 内置策略 / 每座位覆盖 / AlphaArk 经济 AI** | [`docs/BOT-STRATEGIES.md`](BOT-STRATEGIES.md) · `server/match/{botStrategies,botStrategyContract,botPrep,botAdaptive,botIoleta,botIoletaPolicy,botAlphaArk}.js` · `server/ai/alphaark/econ/`, `shared/{itemRules,diyBring}.js`, `tools/botbench.mjs --bot alpha-ark`, `training/tools/{fork-data,fork-training}.mjs`, `training/`（内置训练栈，权重外置/CC BY-NC）· `SP_BOT_STRATEGY(_SEATS)`, `SP_ALPHAARK_NET`/`UPEVAL_NET`, `ALPHAARK_ROOT`/`ALPHAARK_PYTHON`/`ALPHAARK_FORK_OUT` |
| **外部 AI 顾问（sp-ai/1）/ LLM 适配器（开发专用）** | [`docs/EXTERNAL-AI.md`](EXTERNAL-AI.md) · `server/match/{externalAI,externalConfig,llmGate,llmRelease,aiDigest,aiPlan,aiEconomy}.js`, `server/ai/`, `tools/ai/` |
| **Agent 席位（AI 通过房间邀请接管 bot，生产接入）** | [`docs/AGENT-SEATS.md`](AGENT-SEATS.md) · `server/lobby.js` (`inviteAgent` / `claimAgentSeat` / `agentInviteFor` / `agentStats`), `shared/protocol.js` (`room.agentInvite` / `agent.claim` / `agent.invite`), `server/net.js` (`Session.agent`), `server/match/match/watch.js` (`takeOver`), `server/admin.js`（AI 席位页）, `tools/agent/`（规则/LLM 客户端、knowledge 检索、gamedata 元数据）, `shared/protocol.js` (`agent.coach` / `agent.directive`), `test/match/agent-seat.test.js`, `test/e2e/agent-seat.e2e.mjs`, `test/server/agent-llm.test.js` |
| **示例顾问的打法 / 经济基准（不改变规则）** | [`docs/AI-STRATEGY.md`](AI-STRATEGY.md) · `server/ai/{playbook,strategy,strategy-community,cycles}.js` |
| plugin / Forge system, content sets, studio | `server/plugins/`, `shared/plugins/`, `schemas/`, `server/studio/`, `public/studio/`, `public/js/ui/{pluginPanel,pluginTabs,pluginSettings,pluginTag,notices}.js` |
| built-in 阵营加强 plugins (self-made shop operators, off by default) | `server/plugins/builtin.js`, `shared/plugins/category.js`, `data/builtin/faction-*.json` (generated by `tools/build-data.mjs` `splitCustomShop`), `server/plugins/registry.js` |
| main-interface plugin preview (personal, browse plugin content outside a room) | `public/js/ui/previewPlugins.js`, `GET /plugins/preview` in `server/http/static.js`, `public/js/content.js` (`ui.previewCs`), Hub/classic lobby entries |
| test console / `SP_TEST_MODE` | `public/js/ui/{testConsole,testDock,testAudit}.js`, `server/lobby.js` (`room.test`), `server/match/match/testCommands.js`, `shared/testMode.js` |
| operator skins | `shared/protocol.js` (`room.skins`), `server/match/{PlayerState,player/basics,player/views}.js`, `public/js/ui/{skins,skinPicker}.js`, `public/js/render/{app,units}.js`, `docs/SKINS.md` |
| extract official outfits from a local client into a plugin | `tools/local-extract/skins.py`, `tools/local-extract/spine-webp.py`, `docs/SKINS.md` (Extracting official outfits locally) |
| operator full-body seat art (default 立绘, WebP) | `tools/illust.mjs`, `tools/assets/illust.mjs` (resize + encode), `data/assets.json` `chars[].illust`, `docs/ASSETS.md` |
| 主界面音乐 (Hub music picker: official lobby themes, per-browser pick; optional 218-track local pack) | `public/js/ui/musicPicker.js`, `public/js/ui/musicLibrary.js`, `public/js/audio.js` (`lobby:<id>`, `setLobbyTrack`, `setMusicLibrary`), `settings.lobbyMusic`, `tools/lobby-music.mjs`, `tools/assets/lobby-music.mjs`, `tools/local-extract/music.py`, `var/music/index.json` + `/music/…`, `data/assets.json` `audio.lobbyMusic`, `docs/UI-HUB.md` · `docs/ASSETS.md` "Music pack" |
| 2D (PixiJS) + 3D (three.js) rendering | `public/js/render/`, `public/js/render/board3d/`, `public/js/render/fx/`, `public/js/render/vfx/` (official battle effects) |
| client networking / preload | `public/js/net.js`, `public/js/preload.js`, `public/js/assets.js` |
| 潜能 / 练度 per-operator settings (0.2.2) | `shared/potential.js`, `shared/loadoutRecord.js`, `server/match/player/{basics,diy}.js`, `public/js/ui/loadoutModel.js` |
| content-hashed asset index (0.2.6) | `server/http/assetIndex.js`, `server/assetindex.js`, `shared/assetPaths.js` |

## 3. Game rules (the design document)

- **Rules entry**: [`docs/RULES.md`](RULES.md) — authority order, topic table, core numbers, change flow.
- Index: [`docs/DESIGN.md`](DESIGN.md).
- **Current rules**: [`docs/design/`](design/) — `overview.md`, `engine.md`, `match.md`, `client.md`,
  `network.md`, `geometry-time.md`, and `vfx-format.md` (the official battle-FX format: prefabs / particle
  systems / the importer and the runtime viewer).
- **Per-release revisions and the evidence**: [`docs/history/`](history/).
- Rules cited anywhere as `DESIGN §N` are checked against these headings (`docs-paths.test.js`):
  **do not renumber or retitle a section**.
- Player-facing rules guide (中文): [`docs/PLAYING.md`](PLAYING.md).
- **Co-op rescue (`分血救援`)**: [`docs/MATCHMAKING.md`](MATCHMAKING.md) §50 · code `shared/constants.js` (`REVIVE`), `server/match/player/round.js` (`down`/`revive`), `server/match/match/{settle,intents}.js` · UI `public/js/ui/teamPanel.js`, `public/js/screens/game.js` · test `test/match/revive.test.js`.
- **左侧策略介绍 / 同盟盟约速查（战斗 HUD 浮窗）**: 点左侧队伍栏任意头像（含自己，单排也可用）展开，三列 = 盟约 / 场上干员 / 策略方块；点策略方块弹出官方样式策略说明（再点浮窗外收起）；自己的干员在 `m.private.boardOps` 缺失时由 `boardOpsFromPieces(m.private.board)` 兜底，空列为官方 `icon_noinfo` 空态，支持 Esc 收起与行列入场动效 · code `shared/protocol.js` (`g.peek` / `m.peek`), `server/match/match/peek.js`, `server/match/match/views.js` (`_boardOps`), `server/match/player/views.js` (`privateView.boardOps`), `server/match/gamedata.js` (`fusedItemIds`) · UI `public/js/ui/teamPanel.js`, `public/js/screens/game.js`, `public/css/screens/game.css`, `public/js/ui/{gameActions,watchBonds}.js`, `public/js/{main,store}.js` · test `test/match/peek.test.js`, `test/match/teammate-flyout.test.js`, `test/ui/team-flyout.test.js`.
- **右侧策略查看（战斗 HUD 官方化）**: 右上 `autochess_skill_panel` 同款圆盘策略图标（`dc_skill_band_active/passive/locked` 环态）+ `bg_skill_bottom`/`ic_skill_detail`「查看」按钮；点开右侧 `autochess_hud_skill_detail_dialog` 同款 `bg_skill_detail` 详情面板（策略名 + 富文本描述 + 官方滚动条），点外部/Esc/再次点击/切换阶段回合关闭；`game.js` 自用或侦察队友的策略。UI `public/js/ui/bandViewer.js`, `public/js/screens/game.js`, `public/css/screens/game.css` · test `test/ui/band-viewer.test.js`。
- **本局禁用干员（官方分组展示）**: 简报禁用干员按置灰盟约分组（`prefab_auto_chess_stage_info_chess_banned_*`）：官方标题条、盟约禁用面板 + 分隔线、右侧全彩大头像（官方亮白粗框 + 均匀浅灰头像底、去掉 `img_chess_banned_mask` 遮罩（避免透明头像底出现半灰半白）+ 右上按 prefab 裁切贴边的暗红三角禁用角标 + 左下阶级标，7 个/行），面板为官方中性炭黑细竖纹底（`rgba(13,13,14,.94)`），多盟约归属重复列出、标题总数去重；`ui/matchInfo.js BannedByBond` / `BannedThumb`，`screens/briefing.js` 传 `banned="byBond"` · CSS `briefing.css` `.reg-ban__*`/`.uthumb--banned` · test `test/ui/match-info.test.js`.
- **房间就绪状态（官方剪影条）**: `screens/room.js` 房主/队友操作按钮（`room-action`）统一用客户端 `btn_confirm` 擦除对勾得到的 272×84 `confirm_btn_bg.png` 官方底图 + 动态图标（房主：等待中沙漏 / 全部就绪开始模拟对勾；队友：准备就绪沙漏 / 已就绪对勾）；`.ready-count` 用方括号 + `img_player_bg.png`/`img_player_confirmed.png` 全体入座成员（含 AI）剪影 + `img_ready_bg.png`「已就绪」牌，`screens/room.css`；对应 `prefab_auto_chess_prepare_page panel_bottom`。
- **策略选择（官方化布局）**: `screens/bandDraft.js` 加 `draft--official`；**选择方式与选中效果保持上一版**（立绘 + 名称 + 初始生命值卡牌、薄荷绿四角括号 + SELECTED + 三角箭头），顶栏与简报共用官方胶囊（`group_game_info`：`img_title_mode_*` + `btn_detail.png` 本局信息；`img_return.png`、吉祥物、标题胶囊、薄荷绿「请选择策略」（左侧 `youturn_finger` 手指循环动画）、绿色倒计时 + 下方「跳过选择」药丸按钮（`draft-skip`，跳过选择/无法跳过，详情栏不再放跳过）；去掉玩法说明）；底图 `bkg.png` + `img_bkg_dec_left_upper/right_lower`；中栏按官方分 `[ 泛用型策略 ]` / `[ 盟约型策略 ]` 两节标题（`img_group_title_icon_temp_bond.png`）与 `team_list_icon_back.png` 斜纹卡面（全宽三列百分比 23.4% / 1fr / 20.5%，gap .14rem；卡牌 5 列 × 8.1vw 固定官方尺寸、右侧留白以水印/扫描线填充）；左栏按 `panel_player` + `prefab_auto_chess_band_choose_player_card_item` 重建：半透明深青渐变底 + `player_list_back_dec.png` 品牌标（2.2rem）、`player_list_dec_back.png` 单层雷达 95%/opacity .92/青绿着色、`img_screen_line_repeat.png` 低透明扫描线、右侧 `team_list_left_side.png`/`connect_line.png` 竖线连接装饰；仅 1 人时（`draft--solo` 或 `.draft-order.is-lone`）成员条垂直居中放大到 4.02rem×1.36rem、多人 3.72rem×1.26rem；无账号头像时回退官方默认头像 `avatar_def_01..15.png`（座位 0 用 `avatar_def_01` 罗德岛塔徽）；成员条为左侧官方四色渐变名片（`.74rem` 方白框头像 + 白名（仅名字，不显示 `#编号`；`.25rem`，lone `.28rem`）+ 下方 `.38×.4rem` 官方 `trophy_level1..8_icon.png` 段位奖杯，由 `playerAwardLevel` 绑定：显式奖杯字段 > 奖杯数经 `config.trophies.medals` 换算 > 本地席位 localStorage 统计实时订阅 > 其他玩家按 `playerId` 稳定散列）+ 右侧 1.11rem 策略框（已选 `player_card_team_frame.png` + 立绘 + `btn_check_player_team.png` 放大镜 + `player_card_ready.png` 对勾；当前 `player_card_selecting.png` + `shallow_main.png` 沙漏（2.4s 线性旋转动画，减少动态效果时停用）+ 决策中；等待灰框 + `player_card_waiting.png`）+ 当前行整行 `select_doc_bg.png` 青绿框与 `team_list_selected_arrow.png` 左箭头；；中栏用 `img_screen_line_repeat.png` 扫描线 + 大号水印 + 极淡网格，卡牌直接用官方带全息效果立绘（无二次滤镜/叠加层，细浅灰框+深色底；名称/生命值只在详情栏）；右栏 20.5% 用 `team_info_back.png`/`team_icon_frame.png`/`team_hp_back.png`/`team_intro_title.png`/`confirm_choose_band.png`（高 .86rem、`.44rem` 黑色粗体居中）/`btn_comfirm_disable.png`（20px 九宫格 `border-image` + 灰色大字）；`band` 优先从 `allowedBands` 网格数组解析（`bands.find(...) || gd.band(sel)`），任意可选泛用/盟约卡都稳定显示详情与确认底图，仅队友已选卡置灰并显示「队友已选」/`img_slider_bkg.png`。证据：outer bundle `bandchoose/` prefab（`auto_chess_band_choose_state`、`prefab_auto_chess_band_item`、`prefab_auto_chess_band_choose_player_card_item`、`prefab_auto_chess_choose_band_title`）+ 官方截图 `ScreenShot_2026-12-17_231252_465.png` + PRTS wiki/官方公告（策略分泛用型/盟约型）。CSS `draft.css` `.draft--official` · test `test/ui/bandDraft.test.js`、`test/ui/match-info.test.js`
- **战场地图预览（简报）**: BATTLEFIELD 行下的 `prefab_auto_chess_stage_info_map_preview` 同款地图卡片（`bg_map` 边框 + `img_check` 放大镜），点击打开官方深色大图 Modal（`img_group_title` 标题条、分段页签、`bg_map` 画框、方向键切换），可切换常规场地 / 联防场地 / 最终领袖场地；act3 原始场景 id 通过 `stageLabel` 显示为 `战场#NN`；预览图来自本地客户端 `arts/ui/stage/mappreviews`（act3 30 张，committed manifest 6067 项）· UI `public/js/ui/stageMap.js`, `public/js/ui/matchEnemies.js`, `public/js/screens/lobbyData.js`, `public/css/screens/briefing.css` · test `test/ui/stage-map.test.js`, `test/client/client-static/screen.test.js`.
- **确认本局信息简报（官方两栏布局）**: 背景按 `prefab_auto_chess_prepare_page_bkg` 用 `bkg.png` 网格/十字/罗德岛线稿打底，并按 prefab 坐标叠 `img_bkg_dec_left_upper.png` 左上岩峰与 `img_bkg_dec_right_lower.png` 右下岩影（右栏半透明透出）；顶栏 `StepHeader` 在简报页关闭 GuideButton（`showGuide=false`），用 `img_return` 返回键（ping 在返回键下方）、`img_title_mode_*` 模式图标底图、`char_spine_outer` 吉祥物（`lead` 槽）、深色标题气泡；自定义「干员调配」`LoadoutButton` 与「重刷本局」`SetupReroll` 放在顶栏右侧、官方倒计时之前（`right` 槽；INFO_CHECK 所有模式统一 50 秒服务端倒计时（含单人/单人类），全员确认立即进入下一阶段，超时自动进入 BAND_DRAFT「选择策略」；重刷投票暂停期间所有玩家仍能看到 `rerollVote.remainingMs` 冻结倒计时）；底栏为 `[ ]` 括弧人形 pips + `img_ready_bg` `已就绪` 胶囊 + `btn_confirm` 宽幅 `准备就绪` 按钮；左栏盟约/禁用干员（点亮在前、置灰在后），右栏地图/敌方领袖/特训敌人。UI `public/js/screens/briefing.js`, `public/js/ui/matchChrome.js`, `public/css/screens/briefing.css` · test `test/ui/match-info.test.js`.
- **官方 prefab 顶栏素材 / 镜像**: `tools/local-extract/committed-manifest.mjs` 按提取器约定把 `themes/<id>` 全部文件收在同一组（含 `prefabs.json` 与 `sprites/…`，JSON 为 `TextAsset`）；`public/js/ui/prefab/view.js` 的 `packFileUrl` 接受 `assetMirror` 镜像后的绝对 URL。测试 `test/ui/official-theme.test.js`。
- **观战休整期准备棋盘（场景切换）**: 观战/被淘汰跟随玩家时，战斗与休整准备棋盘共用 `fieldId = n:<playerId>`（`server/match/match/combat.js`、`match/views.js prepFieldMeta`），休整期观战走 `watchingOther` 路径（`game.js` `showPrep && !watchingOther` 为 false）调用 `view.enterBattle({ ...field, prep:true, units })`；`public/js/render/app.js` `enterBattle` 的“同 fieldId/同 kind”早退条件现同时要求 prep 标志一致（`(meta.prep === true) === (battleMeta.prep === true)`），因此战斗↔观战休整棋盘切换会重新构建视图、清除旧 `ofx`/`wiring` 官方特效并按 prep 视图渲染（跳过官方特效），修复观战休整期残留官方天赋/技能光环（如凯尔希·思衡托的绿白网点条纹）。测试：`test/ui/prep-frames.test.js`、`test/render/fieldview.browser.test.js`。

- **自选编队（CUSTOM_CHECK，官方自选编队界面）**: `screens/custom.js` + `css/screens/game-panels.css`（`.custom--official`）按官方截图 `3/3 确定自选编队` 1:1 重建：复用 `.draft--official` 的 `StepHeader`（`终极模拟` 难度标 + `本局信息` 弹窗 + mascot + 倒计时）与左侧成员面板（奖杯绑定、本人当前行青绿框 + 左箭头、`customReady` 就绪对勾、`交流` 药丸）；主舞台暗色扫描线面板分 Tier V/VI 两段：`slotRecord`/`defaultPick` 渲染立绘/职业/技能/星级/V-VI 角标/1·60/技能与装备槽/✦ 徽记，`priv.diyBanned` 驱动官方 `ban.png` 减号 + `本局禁用` 遮罩，选中金/橙描边 + 对勾，右侧彩色 `diy_choose_level_icon_{5_c,6_c}.png` / 空档灰色 `_g` 大号 V/VI 徽章 + `used/2` 药丸，空档 `empty.png` + `尚不存在{tier}阶自选编队`；底部说明 `*阵容不完整的盟约难以在模拟中激活`、`img_player_list_frame.png` 括号 + 就绪剪影 + `已就绪`、官方 `btn_confirm.png` `准备就绪` CTA。证据：官方截图 + outer prefab `auto_chess_diy_choose_state` / `char_view` / `level_view` / `prepare_page`；mock `game-mock.js` 的 `CUSTOM_CHECK` 变体 + `g.custom` / `g.customReady`；服务端 `server/match/match/views.js` 公开 `players[].customReady`（仅 CUSTOM_CHECK）；i18n 四语言新增键；CSS `game-panels.css` · test `test/ui/custom.test.js`。

- **选策略「请选择策略」提示（官方主题 prefab）**: 轮到我方时的提示由旧程序绘制青色横带改为官方 `ac_n_initial` prefab `banner/effect_choose_self_select`（clip `panel_your_turn_show` 1.3333s，`PrefabView` scale 1.44，文本节点 2 = 请选择策略，sprite `square_1`/`square_2`/`plus`/`bottom`/`bg_circle`）；`prefetchPrefabPack` 在草稿阶段预热主题包；`css/screens/protocol-boot.css` 仅保留居中覆盖层与 `.pf*` 局部样式及 reduced-motion 隐藏 · UI `public/js/ui/turnBanner.js`, `public/js/screens/bandDraft.js`, `public/js/ui/prefab/view.js`, `public/css/screens/protocol-boot.css` · test `test/ui/protocol-boot.e2e.test.js`, `test/ui/bandDraft.test.js`.
- **战斗进入界面（协议启动，官方规程版）**: `screens/game.js` 的 BATTLE_CHECK 在 `bootArtReady()` 后挂载 `ui/protocolBoot.js` 的 `ProtocolBoot`（按官方 `autochess_battle_ready_state` 1:1）：左上玩家名卡、右上 `pub.bossId` 领袖与 `pub.factions` 特训敌人列表；中央按 prefab 几何直接用官方 `rhodes` 俯视蓝图的高清派生 `rhodes_hd.png`（2× Lanczos+锐化，`rotate(58.3deg)`、519×868.5、中心 (992.55,509.4)，同盒低透明叠加 `rhodes_outline_hd.png`，去除重滤镜投影，不再 mask 剪影）+ 全屏暗蓝 `bg_terrain` 等高线 + 外环 `bg_ring_slice` / 内环 `bg_ring` + `bg_deco3`/`bg_deco2` 与 3 个 `.pboot__burst` + 4 个十字；斜体薄荷「协议启动！」+ 官方 `title_deco.png` 牌匾 + 右下「正在连接…」。`preloadBootArt` 预加载 16 张官方图并载入 `data.get('local')`；`onBootArtReady` 通知 `game.js`（晚到补挂并清回退 banner）与 `bandDraft.js`。**Spine 干员/小怪/Boss 模型与后台预热暂时移除**（用户要求简化），`ProtocolBoot` 不再创建 PIXI canvas；`BOOT_ART` 含 `rhodes_hd.png`/`rhodes_outline_hd.png` 共 16 项；CSS `screens/protocol-boot.css`（保留 `.tbanner`，末尾 official middle 块与 reduced-motion 覆盖）；测试 `test/ui/protocol-boot.test.js`（3 项）与 `test/ui/protocol-boot.e2e.test.js`（6 项 headless Chrome）。
- **游戏内顶栏「查看」→ 官方本局信息弹窗**: 局内顶栏左上放大镜（`game.js` 的 `TopBar` `drawer='info'`）不再打开旧的 `EnemyDrawer` 紧凑「本局信息」页，而是打开官方 `MatchInfoDialog`（左列 `MatchEnemies` 敌方情报、右列 `MatchInfo banned="byBond"` 官方盟约与分组禁用干员）；弹窗底部 `info.status` 放 `match-info-enemies`（敌方情报）与 `match-info-equip`（有装备区时的装备报告）按钮，点击切换为辅助抽屉 `EnemyDrawer`（仅保留敌方情报 `EnemiesTab` 与装备报告 `EquipmentTab`，旧 `InfoTab` 删除）；CSS `draft.css` 新增 `.minfo-dlg__tools`；测试 `test/ui/match-info.test.js`、`test/ui/teammate-band.test.js`、`test/ui/mock.e2e.test.js`、`test/ui/match-info.e2e.test.js`、`test/ui/real.e2e.test.js`。
- **本局信息弹窗（MatchInfoDialog）右侧面板官方化**: 按客户端 prefab `auto_chess_stage_info_{temp,perm}_bond_title` / `bond_item` / `chess_banned_*` 与官方截图：弹窗内 `MatchInfo` 传 `banned="byBond"`；核心/附加盟约标题栏用 `img_group_title.png`（右侧 RHODES ISLAND 水印）+ `img_title_icon_temp_bond/perm_bond` + `img_bond_title_tip_bkg.png` 副标（无 CORE/ADD-ON BONDS），面板暗色竖条纹；盟约圆徽用官方 `img_bond_bkg.png`（启用）/`img_bond_banned_bkg.png`（灰化）；所有缺员盟约（含灰化/启用缺员）统一使用官方 prefab `panel_banned > img_banned_icon` 的 `img_bond_banned.png` 灰双人剪影角标（按 prefab 位置 (29,47)/38px 相对圆徽定位，弹窗与主简报一致；移除自绘红底数字角标 `brief-bond__ban` 并隐藏旧 `BondDisc` 的 `.bond__ban`）；盟约行为 8 列等宽网格铺满面板，圆徽按 prefab 110:131 比例放大（`--disc` 1.15rem，光晕与邻近圆徽自然重叠）、名称上移紧贴圆底（负 margin-top）、行距收紧到与列距一致（不再 flex-wrap 左对齐留下空白，也不再小圆徽配大间隔）；本局禁用干员改用官方分组列表 `BannedByBond`（左灰化盟约列固定为 `max(1.34rem,84px) × max(1.25rem,78px)` 并 `align-self:center`，圆徽底图不随分组行高拉伸，图标/名称/禁用角标跨组对齐；右 `BannedThumb` 大图：`img_chess_banned_mask.png` 遮罩、`img_chess_banned.png` 红角标、阶级角标），标题栏官方水印条 + 红色总数；左列 5.1rem 贴近官方比例。CSS `screens/draft.css` 末尾覆盖块；测试 `test/ui/match-info.test.js`（14 项）。

- **同盟选择策略倒计时（单人真人房间）**: 同盟房间无论真人数（包括只有一名玩家 + AI 队友）在 `BAND_DRAFT` 均计时：`server/match/match/phases.js` `untimed = this.isSolo`（仅独立模拟不限时），每回合 `BAND_TURN_SECONDS` 50 秒，`m.public.deadline = draft.turnDeadline`，超时自动选高亮/默认策略，跳过机制保留；`server/match/audit.js` 按 `isSolo` 校验，`Match.js` / `infra.js` 注释与 `docs/PLAYING.md` / `docs/DEV-GUIDE-ZH.md` / `docs/design/match.md` / `docs/meta/part-01-s1.md` 同步；mock 的 `pub.draft` 补 `turnSeconds: 50`；测试 `test/match/draft.test.js`、`test/ui/bandDraft.test.js`。

- **商店不可购买置灰减淡（官方单层 disable_color）**: 官方 `ac_n_initial` 的 `disable_color.webp` 本身是 RGBA(91,91,91,153)；此前 CSS 还叠了 `rgba(91,91,91,.6)` 底色（合成近 84% 灰）并额外压暗立绘/道具/职业图标，导致比原版深很多。现 `css/screens/game-shop.css` 禁用罩 `::after` 只用 `url(...disable_color.webp) center / 100% 100% no-repeat`；禁用态 `.scard__art` 滤镜恢复启用态 `saturate(.95) brightness(.96) contrast(1.03)`、`.scard__itemart { filter: none; }`、`.scard__prof` 恢复 `invert(.86)`/`opacity: 1`；`test/ui/playtest5-ui.test.js` 同步断言不含叠加的 rgba 底色。
- **冻结商店中不可购买卡片只灰一半修复**: 禁购灰罩与冻结冰罩共用 `.scard::after`，`.shopbar .scard.is-frozen::after` 的固定 `height: .66rem` 漏到 `.is-disabled` 卡片上，导致官方 `disable_color.webp` 只铺顶部一条。修复：`.shopbar .scard.is-disabled:not(.scard--sold)::after` 补 `height: auto` 并收窄冻结规则为 `.is-frozen:not(.is-disabled)::after`；`test/ui/playtest5-ui.test.js` 回归断言。
- **协议页难度选择选中态照抄上游**: 上游主线 `screens/lobby.js` `DifficultyCard` 的 `StampRing`（两笔手绘圈 SVG，`viewBox 0 0 120 100`）+ `pcard__tick` + `pcard__ok`「已选定」已原样移植到 `screens/hub/lobby.js` `ProtocolCard`；`css/screens/hub.css` 恢复上游选中规则：`.pcard.is-on` `translateX(calc(-0.44 * var(--ui-unit, 1rem)))` + `#8f9496` 边、`.pcard__glow` 70% 强调色、`.pcard__stamp` 右侧垂直居中 `rotate(-6deg)` 章位、`.pcard__ring` 绝对定位手绘圈、`.pcard__tick` 46% 白底勾选块、`.pcard__ok`「已选定」不换行；`test/ui/hub-backdrop.test.js` 守卫。
- **mod 房间内改皮肤误报「这台服务器不接受皮肤选择」修复**: `ui/loadoutSync.js` `installSkinsSync` 把房间 `room.skins` 的 `ROOM_STARTED`/`WRONG_PHASE` 显示为「本机保存」；根因是插件/版本房运行在 match host worker 时 `room.match` 为 `server/match/host/proxy.js` 的 `MatchProxy`，缺少 `setSkins` 转发导致 `server/lobby.js` `skins()` 总走 `typeof room.match.setSkins !== 'function'` 返回 `ROOM_STARTED`（皮肤其实已存 session/seat，下局生效）。修复：`MatchProxy.setSkins(playerId, skins)` 通过 `_request('setSkins', ...)` 发给 worker 的 `Match.setSkins`，`entry.js` fallback 对缺失实现返回 `ROOM_STARTED`；`Lobby.skins()` 等待异步应答 `Promise.resolve(r).then(matchAnswer, () => fail(INTERNAL))`，与 `loadout()` 一致。测试 `test/server/lobby-skins.test.js`（异步对局应答）、`test/plugins/host-ipc.test.js`（代理转发）。
- **插件持久缓存、全量后台预下载与中转下载**: `public/js/pluginCache.js` 为 `/cs/<16hex>/**`、`/vs/<16hex>/**`、`/p/<id>/<hash8>/**` 建内容寻址持久缓存（Cache Storage `sp-plugins-v1`，无 Cache Storage 的旧纯 HTTP 入口回退 IndexedDB `sp-plugin-cache`），localStorage 元数据按组 LRU、默认上限 2 GiB；`cacheRead` 重算 SHA-256/长度，损坏即删；`pluginCandidates` 优先 `/asset-mirrors.json` `fullSources`（中转 `relay.strongholdprotocolcsym.top:56148`），同源服务器兜底，所有来源都验证后落盘。`content.js` 的 `fetchVisualDoc`/`fetchChecked` 先读持久缓存（`parse:'bytes'` 也支持），`shared/sha256.js` 回退纯 JS 时分片让出主线程。`pluginPrefetch.js` 按 `/plugins/prefetch.json`（目录全部外观集 + 服务端 `contents.known()` 内容集）6 路异步一次性预下载外观 overlay、`/p/` 素材、内容集数据/bounds/i18n，启动后空闲执行一次；`ui/pluginCacheSection.js` 在设置页显示后端/占用/2 GiB 上限/状态，提供自动预下载开关、立即预下载、清除缓存。`tools/relay/sp-relay.nginx.conf` 增加 `sp_plugins` 代理缓存（`/cs/` `/vs/` `/p/` 90 天 immutable，`/plugins/{index,prefetch}.json` no-cache，CORS、GET/HEAD）。测试 `test/ui/plugin-cache.test.js`、`test/plugins/preview.test.js`、`test/tools/i18n*.test.js`。
- **mod 房间重复进入不重复校验插件内容**: `public/js/content.js` `installContent` 以 `vs` 缓存最近 4 份已校验的房间/大厅默认外观 overlay（`roomDocs`，进行中请求共享、失败即删不缓存，离开房间再进同一 mod 房间同步复用、不再重新下载/校验 `/vs/<16>/overlay.json`）；`installContentSet` 的 `checked` 页内缓存由 2 套增至 4 套，命中时在 `load` 里直接同步 `apply`（不清空 `held`、不切 `loading`，`apply` 同时写入 `cs`）；服务端 `Session.checkedCs`（`server/net.js`）在 `room.contentReady {cs}` 成功时记录、`onDisconnect`/失败/拒绝同意时清除，`server/lobby.js` `markChecked` 用于 `create`/`join`/`spectate`/`takeOver`/`releaseSeat`：同一在线页面对已校验的同 `cs` 房间入座即 `ready`，减少重进时「插件内容载入中」闪烁；断线重连或换内容集仍重新校验。测试 `test/ui/plugins-client.test.js`、`test/ui/plugins-content.test.js`、`test/server/lobby-plugins.test.js`。
- **商店资金不足置灰与 LEVEL 罗马数字**: `public/css/screens/game-shop.css` 官方覆盖块（1–252 行不动）新增 `.shopbar .scard.is-disabled:not(.scard--sold)::after`，以客户端 `ac_n_initial` 已提取的 `sprites/disable_color.webp`（官方 `disable_matte` 的 155×187 灰罩 RGBA 91,91,91,153）盖住整张不可购买卡片（z-index 5，高于 `.scard__top` z4、低于冻结锁 z6 与确认条 z7），已售/空槽不加灰；`public/js/ui/shopBar.js` 导出 `romanLevel(n)`，LEVEL 卡 `lvcard__num` 改用罗马数字（1→I … 6→VI）；`test/ui/playtest5-ui.test.js` 同步断言。
- **选策略提示官方特效层与 60fps 采样**: 逆向客户端 prefab：官方「请选择策略」含 3 个 `m_wipe_circle` 双溶解圆环（`root_circle/circle1-3`，官方 `img_uifx_circle` + `img_uifx_basicmask_07` 烘焙为 `sprites/uifx_ring.webp`）和 2 个 `m_add` 加色辉光（`glow_behind`/`glow_front`，官方 `img_uifx_basicglow_01` 存 `sprites/uifx_basicglow.webp`）；`public/js/ui/prefab/view.js` 新增 `artStyle` / `PrefabView art` / `keepZero` 绘制外置特效与零 alpha 起始图形，`public/js/ui/prefab/player.js` 支持 `fps` 采样与材质乘色 `mul`；`public/js/ui/turnBanner.js` 用 `turnBannerArt` 注入特效、`preloadTurnBanner` 在草稿阶段预载并解码素材，提示按 60fps 播放 `panel_your_turn_show`。测试 `test/ui/protocol-boot.test.js`、`test/ui/protocol-boot.e2e.test.js`。

- **房间插件内容载入优化与外观插件误报修复**: `public/js/data.js` 新增 `peek(name)` 只读快照（不触发下载）；`public/js/content.js` `loadContentSet` 对未改动的 `/data/` 基础文件复用 data.js 已就绪或进行中的请求（避免同一文件 plain + `?v=` 下载两遍），任务按大小降序、并行 6 路，bounds 与数据并行、索引 `priority:'high'`；`shared/plugins/visual.js` `prepareVisualDoc` 跳过 `at:['fx',id]` + `effects` 特效写入（由 `public/js/render/vfx/pluginLibrary.js` `preparePluginFx` 负责），不计入 droppedCount，修复房间启用带特效的外观插件时误弹「部分外观插件素材无法使用，相应位置显示原版素材」。测试 `test/ui/plugins-content.test.js`、`test/plugins/visual.test.js`、`test/client/client-static/data.test.js`。
- **局前步骤上限 3 步 / 自选编队按玩家进入**: `ui/gameLogic/phases.js` 的 `preGameSteps(config)` 改为 `min(3, enterSteps.length)`，页头不再显示 1/4：1/3 确认本局信息 → 2/3 选择策略 → 3/3 确定自选编队，协议启动加载屏不编号（`custom.js` 直接用 `preGameSteps`）；服务端 `phases.js` `finishBandDraft` 仅在 `gd.customStep` 存在且任一存活玩家有自选编队槽位（`customSlotsOf(ps).length > 0`）时进入 `CUSTOM_CHECK`，否则直接 `BATTLE_CHECK`；无自选槽位的玩家与 AI 自动就绪（`maybeFinishCustom`），所以默认盟约/规程没人配置自选干员时不再出现空的自选界面。测试 `test/ui/custom.test.js`、`test/versions/versions-custom.test.js`。
- **自选编队盟约启用 / 就绪区剪影**: 默认盟约 `data/config.json` 的 `timers.enterSteps` 现含 `CUSTOM_CHECK`（30s、hint 10、选择自编），由 `tools/build-data.mjs` 重建注入（不手改 data；是否进入由任一玩家是否有自选编队决定）；`custom.js` 就绪区按房间人数（solo 1 / 满房 4，`roomCount = clamp(1..4, players.length || custom.total)`）渲染 `custom__sil` 剪影（前 `readyN` 个 `.is-on`），CSS 放大提亮修复上一版单人剪影过小过暗不可见；测试 `test/ui/custom.test.js`、`test/versions/versions-custom.test.js`。
- **休整期商店栏（按官方 prefab 与实机参考重构）**: 按客户端变体皮肤 AB `ac_n_initial` 的 `prefabs/shop/panel_shop_main.prefab` / `autochess_shop_card_item.prefab` + battle AB 的 `autochess_shop_bond_item` / `autochess_shop_cost_item` / `autochess_main_money_item` 几何（1920×1080 基准）与官方素材重做：根全宽 286px 贴底、内容右对齐到 x=1736（右侧 192px 资金栏 + 升级卡 112×190 + 卡槽 155×187 间距 7px）；`game-shop.css` 254 行起官方覆盖块（旧 1-252 行基础规则保留）用 `frame_matte`/`frame`/`frame_glow`/`icon`/`level`/`deco_up`/`deco_down`/`repeat_line`/`stripe_line`/`upgrade_disable`/`upgrade_max` 重建 LEVEL 升级卡，用 `bg_black`+`frame_lv1/2/3` 重建干员卡（立绘右贴、竖排盟约 154×58、底部职业图标+名同行、隐藏技能小图标与副职业文案）、道具卡（`deco_item` 93px 居中图、无描述）、已售斜纹槽与 `bg_empty.png` 官方 `[ NO INFO ]` 空槽；资金栏用 `bg_close` + 顶部 `bg_money` 金边资金徽章 +「当前资金」+ 底部 `icon_x`/`close_text_shadow` 大 ×「收起」；工具栏 168×72 官方 `frozen_bg_normal`/`frozen_bg_unselect`/`refresh_bg_normal`/`bg_lock` 胶囊按钮（`frozen_icon*`/`refresh_icon*` 随状态切换，刷新价徽悬浮按钮上方）与右对齐剩余人数暗条。`public/js/ui/shopBar.js` 重构卡片/升级卡/资金栏 DOM（`.scard__clip`、`.lvcard__glyph`、`.funds__collapse-x`、`.scard__class--item`）；保留两段确认、D/R/F、冻结/解冻、刷新、收起、奖励/道具/自选/补位/合并提示与折叠 `.shopbar-tab`。Puppeteer 1920×1080 实测几何与 prefab 一致、console 0；测试 `test/ui/playtest5-ui.test.js`（官方素材/尺寸 token 守卫）等定向 105 pass。复检修正：禁用/满级升级卡只用官方烘焙底板 `upgrade_disable.png`/`upgrade_max.png` 并隐藏自绘 LEVEL/frame/glyph 叠加；盟约列表底对齐紧贴名字行；提取 `arts/profession_no_shadow_hub` 的 8 个方形职业图标到 `public/assets/ui/prof/` 替换宽图压扁图标；`当前资金` 加入 en/ja/ko/zh-TW；`收起` 垂直居中、`bg_close` 减淡压暗、工具按钮字重 500。按官方实机截图再对齐：干员/道具卡底部改青绿渐变页脚（顶部亮青细线 + `STRONGHOLD PROTOCOL` 微字）承载白色方形职业图标与干员名（`.scard__class` 页脚、`.scard__prof` 22px 增白、`.scard__name` 19px 粗体）；立绘 `top: 0` 保留头顶留白；`.scard__water` 改为首个盟约图标的大号灰色水印；盟约列表无底条、字号 .165rem 白字；卡片/刷新价徽金边 `#f0b428` 深底亮黄字 `#ffd24a`，禁用/满级升级卡价徽转银灰 `#c7ccd0/#3b4043/#f3f5f6` 且隐藏小键帽；资金栏隐藏「当前资金」文字、收起按钮改横排青色「收起 ✕」；`当前资金` 已登记 en/ja/ko/zh-TW 翻译包。按实机反馈再修（2026-12-19）：`.shopbar` 加 `transform: scale(1.2); transform-origin: 100% 100%` 整体放大（1920×957/rem 88.6 实测升级卡 119×202、卡 165×199、资金栏 204×227 CSS，对齐官方 2559×1440 截图卡≈166 CSS）；新增 `public/js/ui/shopChibi.js` 通过 `PIXI.Assets.load` 加载 `public/assets/local/ui/shop/trap_1096_acshopup/` 的客户端官方 Spine `trap_1096_acshopup`（来自 `ac_n_initial` 变体 AB、prefab `fold_mask_spine`，Idle 循环 `timeScale=.5`）挂到资金栏 `.funds__chibi`（174×196，位于 `bg_money` 下方、收起按钮下层），收起/展开销毁重建，PIXI/WebGL 失败静默；页脚 `STRONGHOLD PROTOCOL` 不再用 CSS 文字，改用客户端 Texture2D `dec_stronghold_protocol.png`（`[uc]autochessbattle`，192×24，落在 `public/assets/local/ui/shop/`，CSS mask 着色 `#5fe8cc`，宽 .50rem）并改左强右弱 teal 横向渐变；测试 `test/ui/playtest5-ui.test.js` 增补放大、Spine 素材/脚本、decal 与收起按钮断言。再按反馈修正刷新/冻结按钮与价格徽章：按钮/图标/锁定底改用当前赛季 `ac_n_initial` `btnsmall` 新版素材（`frozen_bg_normal` 167×72、`frozen_bg_unselect`、`refresh_bg_normal` 168×72、`bg_lock`、`frozen_icon*`/`refresh_icon*` 31×31），价徽改用 battle AB Texture2D `cost_bg_1`/`cost_bg_2`（48×40）作 `.shopbar .hex` 背景（去掉自绘 clip-path；`.is-poor`/`.hex--dark`/禁用/满级用灰版），FREE 用 `cost_free.png`，`bg_money`/`icon_x` 也换新，均存 `public/assets/local/ui/shop/skin/`；工具按钮 1.68×.58rem、图标绝对左置、文字右偏居中、显示下方 keycap（F/R）；`shopBar.js` 用 `skinUrl()` 取素材。最后按官方实机截图全面对齐（2026-12-19 18:01 反馈）：`.shopbar__tools` 上移至 bottom 2.36rem，剩余可放置角色改右对齐半透明暗条（无左绿线、字号 .185rem）；冻结/刷新按钮字重改 500（Medium），keycap 放大为深灰底 `rgba(56,59,58,.96)`+2px 浅灰边+白字 `.20rem` 高 .30rem，仍显示本项目快捷键 F/R；价徽 `.shopbar .hex` 放大至 .48×.40rem 并加金色 drop-shadow 微光，卡片价徽凸出减至 top -.11rem、升级卡 -.16rem；启用 LEVEL 卡底色对齐 prefab `#0f7463`（`#12806c→#0f7463→#0b5c50`）；干员/道具卡页脚加高至 .60rem、名字 .23rem/职业图标 .25rem、STRONGHOLD decal .54rem，右下新增客户端贴图 `frame_bottomtxt.png`（`frame_lv2_bottomtxt`，`ac_s_closur`，132×8 = AUTO CHESS SYSTEM）mask 微字；水印缩至 .74rem/`invert(.45)`/opacity .30，盟约字号 .18rem；资金栏「收起 ✕」上移 bottom .36rem 并新增官方 A 键帽（`.funds__key`，居中 bottom .07rem），`game.js` 支持按 A 在 PREP/SP_DRAFT/ROUND_START 切换收起（未占用重映射快捷键且无弹窗时）；`test/ui/playtest5-ui.test.js` 断言同步。按钮/整体比例修正（2026-12-19 18:20 实测）：官方按钮贴图 167×72 含透明边，实际亮色板块约 145×57；此前把 `.toolbtn` 压成 1.68×.58rem 导致纵横比与显示大小失真，现改回 prefab 原尺寸 1.68×.72rem（top .04rem，背景 100% 100% 不再压扁）、图标左距 .27rem，工具区 bottom 2.48rem，整套 `.shopbar` 缩放由 1.2 调为 1.37，使真实浏览器视口（rem≈90.7）下卡框 257 物理 px、冻结按钮可见板 242×81 物理 px 与官方 2559×1440 截图一致；上文 1.2× / .58rem / .19rem / 2.36rem 旧数值以本段为准。悬停暗化修复（2026-12-19 18:28）：实机反馈冻结按钮悬停时变暗蓝灰底、深色字几乎看不清，根因是旧基础规则 `.toolbtn:hover:not(:disabled)`（特异度 0,3,0）高于 `.shopbar .toolbtn--ice`，用 `background` 简写把 skin 背景图清成 none 并铺 `color-mix` 深色底；官方覆盖块新增同特异度选择器 `.shopbar .toolbtn--ice:hover/active:not(:disabled)`、`.shopbar .toolbtn--ice.is-on:hover/active`、`.shopbar .toolbtn--amber:hover/active` 分别重新声明 `frozen_bg_normal`/`frozen_bg_unselect`/`refresh_bg_normal` 背景与文字色，悬停/按下均保持官方亮蓝/金黄按钮；puppeteer hover 实测背景图与文字色正常，`test/ui/playtest5-ui.test.js` 增补对应断言。按钮键帽与文字居中微调（2026-12-19 18:35）：工具按钮盒恢复 168×72 后，`.toolbtn` 改为 `padding: 0 0 .18rem .54rem`、图标 `left:.19rem; top:37.5%`（对应 prefab 中 bg 相对 hotspot y=-9/72、icon x=-41），使图标与文字垂直居中在按钮可见色板上，不再偏右下；`.toolbtn kbd` 与 `.funds__key` 缩小为 min-width .34rem、height .24rem、1.5px 边框、字 .16rem，资金栏「收起✕」下移至 bottom .29rem 紧贴 A 键帽；`test/ui/playtest5-ui.test.js` 断言同步。快捷键位置与按钮下移（2026-12-19 18:40）：F/R 键帽改为紧贴按钮可见色板底缘（按钮贴图实色板止于 52/72，`.toolbtn kbd` 由 `top: calc(100% + .02rem)` 改为 `top: calc(100% - .23rem)`，水平仍以按钮中心 `left:50%; translateX(-50%)` 居中，像官方一样挂在按钮正下方），`.shopbar__tools` 由 `bottom: 2.48rem` 下移到 `2.15rem`，使键帽底部正好位于卡片价徽上方并贴近商店主体；`test/ui/playtest5-ui.test.js` 断言同步。小人位置按官方修正（2026-12-19 18:44 反馈）：官方 prefab `panel_shop_main > fold_mask_spine > spine` 的 MonoBehaviour 带 `initialFlipX=1`，据此 `shopChibi.js` 默认水平翻转（`spine.scale.set(-s, s)`，纸在左/握拳手在右），不再像镜像；并按官方 184422 实机把角色放大定位到 `s = 0.48 * u`、中心 `96.7*u`、底部 `234.2*u`（prefab 盒 174×196）；`.funds__chibi` 高度改 2.24rem，`.funds` 加 `overflow:hidden` 让腿部像官方一样被资金栏底边裁切；资金栏「收起 ✕」字号缩至 `.21rem`（最小 12px）、X 图标 `.21rem` 对齐官方比例；`test/ui/playtest5-ui.test.js` 断言同步。总金额数字居中修正（2026-12-19 18:51 反馈）：`.shopbar .funds__hex` 改为 `display: block; padding: 0`，`.shopbar .funds__num` 绝对定位于 `left: 62%; top: 50%; translate(-50%,-50%)`（官方 1731/1844 实机截图中数字中心位于 bg_money 金边牌约 62% 处、而非贴右边缘），字号 `.21rem`/最小 12px、金色 `#ffc21a` + 微光，匹配官方数字高度与配色；两/三位数均在金边牌空白区居中不越界。总金额徽章去突兀感（2026-12-19 19:05 反馈）：按官方 1844/1905 截图实测，徽章可见区 149×48 物理 px（我们此前 143×46），官方数字用客户端 Novecentowide-Medium、颜色 #ffba00、无金色外发光；`.funds__hex` 调为 left .45rem / 1.02×.40rem 并保持资金栏顶部水平居中，`.funds__num` 改 `'Novecento Wide', var(--font-num)` font-weight 500、`max(calc(.236*var(--t)),13px)`、#ffba00、仅黑色文字阴影（去掉金色 glow）；Bender 700 数字偏粗偏亮是突兀主因；`playtest5-ui` 断言同步。总金额数字垂直居中修正（2026-12-19 19:15 反馈）：实测 `bg_money.png`（120×47）底部带透明边/阴影（不透明区 y0..42，金边 y1..36），金边视觉中心约在 CSS 盒的 42% 而非 50%；`.funds__num` 的 `top: 50%` 把字形压到金边下沿（字墨中心 rely .604，官方 1844/1905 为 .53-.57）。现将 `top` 改为 `42%`（水平仍 62%：官方数字中心在右侧数字槽约 63%，实测字墨中心 relx .637 对齐官方 .631），DSF1.333 复测 rely .553、无 console 错误，视觉与官方一致；`playtest5-ui` 断言同步。LEVEL 升级卡改用当前赛季 ac_n_initial 客户端素材并重做（2026-12-19 19:24 反馈）：升级相关素材拷入 `public/assets/local/ui/shop/upgrade/`（frame/frame_matte/frame_glow/level 45×10/stripe_line 112×188/upgrade_disable 112×189/upgrade_max 111×189/deco_up/deco_down/icon/check_* 共 14 张；旧 `public/assets/ui/shopPanel` 版为 111×175 且 level.png 75×73 不是 LEVEL 字条）；`game-shop.css` 重写 `.shopbar .lvcard` 覆盖块：启用态青绿底 `#17796a` + repeat_line + 新 stripe_line、deco_up top .27rem/deco_down bottom .07rem、frame 栈 top .365rem（frame_matte/frame/frame_glow 14px 九宫格）、glyph 居中、LEVEL 改用 `upgrade/level.png` 45×10 背景条（不再用 CSS 文字）、数字改 Novecento Wide 700 于 top .415rem、label top 1.25rem 高 .30rem 高字重、键帽居中底部 .12rem（显示实际快捷键 D）；禁用/满级用新版整卡 `upgrade_disable.png`/`upgrade_max.png`，隐藏 frame/glyph/LEVEL 叠加，仅保留 prefab 位置数字（top .78rem 灰白）与升级文案，价徽 `cost_bg_2` 灰版并修 `.hex__fill { color: inherit }` 使数字随状态变色，全商店价徽数字改 Novecento Wide 500；armed 确认态用 check_grad/check_frame/check_arrow/check_frame_fill；`test/ui/playtest5-ui.test.js` 断言同步新 upgrade 路径/字号/位置。修复数字整体右下偏移与升级键帽深色文字（2026-12-19 19:37 反馈）：根因是 `cost_bg_1/2` 48×40 图的可见金环中心不在盒中心（46.9% x / 43.8% y），而 Novecento Wide 数字墨迹在 1em 行盒中偏低（4× 实测文字中心 50% / 53.6%），叠加后所有价徽数字显得贴右下——`.shopbar .hex__value` 加 `position:relative; left:-.015rem; top:-.038rem` 把字墨对到金环中心；`.shopbar .funds__num` 改 `top:38%`、字号 `.20rem`（实测金徽数字居中、墨高分比 48% 对齐官方 46%）；`.shopbar .lvcard__num` 改官方薄荷色 `#64f5d8`、字号 `.50rem`（最小 30px），`.lvcard__label` 改 `#a3fbe9`；旧基础规则 `.lvcard__key` 的 `!important` 把键帽字/底/边覆盖成深色透明，现 `.shopbar .lvcard__key` 用 `!important` 以更高特异度恢复官方深灰底+浅灰边+白字；`playtest5-ui` 断言同步。干员购买卡对齐官方（2026-12-19 19:48/19:54 反馈）：干员立绘改用客户端官方蒙版 `mask_char`（`ac_n_initial` 变体 AB `arts/shop/card/mask_char` 155×187，亮度转 alpha 存 `public/assets/local/ui/shop/skin/mask_char.png`）叠加在整张 1.55×1.87rem 卡面（`-webkit-mask-size:1.55rem 1.87rem; position:-.525rem 0`），立绘只在右上区域羽化显示、四边柔和渐隐并比原来明显缩小；禁用态立绘改 `saturate(.78) brightness(.84)` 不再压成灰黑；资金不足卡片点击不再进入 armed 状态、不再绘制「无法购买/资金不足」红条覆盖下半卡（`tapCard`/`tapLevel` 遇到 reason 直接 `onRefuse` toast，`ArmedTag` 仅保留确认购买/确认选择），`visual-contract.e2e` 同步断言只 toast 且无 `.is-armed`/`.scard__confirm.is-no`；`.shopbar` 布局宽度改 `calc(100% / 1.37)` 使 1.37× 变换盒子不出视口。干员卡拒绝提示纠偏（2026-12-19 19:58 用户纠错）：此前把「无法购买/资金不足」整条删除并改为点击直接 toast 属误改，已恢复官方两段确认——资金不足卡片第一击仍 arm 并弹出单行「无法购买」拒绝条（保留红色拒绝态与 aria-label「，无法购买」），第二击才通过 onRefuse toast 原因；按「资金不足可以删掉的，腾地方」只删确认条内 `<small>资金不足</small>` 副行（`.scard__confirm.is-no` padding .11rem/.10rem、b 字号 .20rem，底边居中单行，不再占两行遮挡卡片下半），升级卡第一击 arm/第二击拒绝逻辑同步恢复原样；立绘 mask_char 羽化缩小保留。干员卡头像恢复初始版本（2026-12-19 20:06 用户反馈）：撤销 mask_char 大羽化立绘实验并删除 `public/assets/local/ui/shop/skin/mask_char.png`，`.shopbar .scard__art` 改回初始小头像显示——180×360 半身像按 .80×1.20rem 置于卡右上（right -.02rem; top .10rem），`object-fit:cover; object-position:top center` 取头肩，`radial-gradient(ellipse 56% 52% at 50% 42%, #000 52%, transparent 100%)` 四边椭圆羽化融入暗底，禁用态保留 `saturate(.78) brightness(.84)`；保留单行「无法购买」两击拒绝（第二击 toast 原因）与 `.shopbar width calc(100%/1.37)` 等。；卡片页脚高度按官方实机截图修正（2026-12-19 20:13 反馈）：官方青绿页脚带高 72 物理 px / 卡宽 257 px ≈ 卡宽 28%，此前 `.scard__class` 高 .60rem（约占卡高三分之一）明显过厚；改为 `.scard__class { height: .44rem; padding: 0 .07rem .045rem .06rem; }`，`.scard__bonds` bottom .67→.51rem，`.scard__name` .23→.19rem，decal `::before` .54×.07→.50×.06rem top .045rem、`::after` .48×.04→.46×.035rem bottom .04rem；头像/单行拒绝条/官方 LEVEL 等其它样式保持不变；playtest5-ui 断言同步。；字体全面对标官方（2026-12-19 20:31 反馈）：按客户端 prefab 字体表统一商店字体——`NotoSansHans-Medium`（干员/道具名 16、盟约 14、冻结/刷新 19、剩余可放置角色前缀 18）、`SourceHanSansCN-Heavy`（升级/确认升级/收起 20、确认购买/无法购买 19，900 字重）、`Novecentowide-Bold`（升级卡等级数字 50，真实 700）、`Novecentowide-Medium`（价徽 20、资金 22，真实 500）、`Novecentowide-Normal`（剩余人数 18，400）；此前 Novecento Wide 仅自托管 Normal(400) 导致 500/700 靠浏览器合成、剩余人数/免费次数数字误用 Bender。新增 `public/fonts/shop-fonts.css`（`game-shop.css` 顶部 @import），自托管 Noto Sans SC 500/900 的 6 组 unicode-range 子集 `shop-cjk-{500,900}-{0..5}.woff2`（SIL OFL）与真实 `novecento-wide-medium.woff2`/`novecento-wide-bold.woff2`；`game-shop.css` 官方覆盖块按 prefab 设计字号换算（名 .165rem、盟约 .145rem、按钮 .196rem、价徽 .205rem、升级文字 .205rem、收起 .205rem/900、剩余人数 .185rem+Novecento 400、免费次数 NotoSansHans-Medium 500）并显式绑定官方字体族，`test/ui/playtest5-ui.test.js` 断言同步；CDP 实测所有商店文字均使用自托管字体（isCustomFont:true）且平台字体名与官方字重对应。；价徽数字重新居中（2026-12-19 21:35 反馈）：换成真实 Novecentowide-Medium 后字墨基线/行盒与旧 Normal 不同，沿用旧补偿 `left:-.015rem; top:-.038rem` 使价徽数字（含资金不足时的灰版 cost_bg_2）整体偏上；现改为 `left:-.010rem; top:-.016rem`，4× 元素截图实测数字字墨中心（.491,.452）与徽章牌面中心重合，playtest5-ui 断言同步。；再修正垂直偏移（用户 21:45 反馈偏左上）：`top` 去掉负补偿改为 `0`（`left:-.010rem; top:0`），实测数字字墨中心回到徽章视觉中心（x≈.491/y≈.491，对应 cost_bg 牌面 bbox 中心 .48/.49），俯视 1920×957 mock 价徽数字居中不偏左上；playtest5-ui 断言同步。；确认条去掉「再次点击」副行（2026-12-19 21:40 反馈）：`ArmedTag` 正常确认分支只保留单行「确认购买/确认选择」（`shopBar.js` 去掉 `<small>再次点击</small>`），`.scard__confirm` padding 改 `.11rem 0 .10rem`、`b` 字号 `.195rem` 与拒绝条一致单行紧凑，不再遮挡卡片下半（armed 条高 64.6/240.6 CSS≈27%）；`test/ui/playtest5-ui.test.js` 源码断言同步为无 `<small>` 的单行确认条。；本局信息禁用盟约圆盘改为官方白/浅灰环+白图标（2026-12-19 21:45 反馈）：官方禁用盟约（prefab `auto_chess_stage_info_bond_item > panel_banned`）是灰白发光环 + 深灰芯 + 0.79 灰白图标，此前 `img_bond_banned_bkg.png` 原图低亮度且图标为 `brightness(0) opacity(.5)` 黑图标，在暗底上几乎不可见；`draft.css` 弹窗覆盖块对 `.bond.is-disabled .bond__core` 加 `filter: grayscale(1) brightness(1.55) contrast(1.32); opacity:1`，`.bond.is-disabled .bond__icon` 改 `filter: brightness(0) invert(.79); opacity:1`，禁用名称 `.is-disabled .bond__name` 提亮至 `rgba(255,255,255,.72)`；`test/ui/match-info.test.js` 增补对应 CSS 断言。；禁用盟约圆盘白色再减淡（2026-12-19 21:49 反馈）：前版 `brightness(1.55) contrast(1.32)` + `invert(.79)` 使环/图标白到 249 过亮；改为 `.bond.is-disabled .bond__core { filter: grayscale(1) brightness(1.18) contrast(1.08); opacity:1 }`、`.bond.is-disabled .bond__icon { filter: brightness(0) invert(.62); opacity:1 }`、名称 `rgba(255,255,255,.68)`；元素截图亮度分布 max≈217 / p99≈191，接近官方禁用盘（max 217 / p99≈201），白色更柔和；`test/ui/match-info.test.js` 断言同步。；商店文字白色按官方实机减淡（2026-12-19 21:55 反馈）：按官方 19:24 实机截图采样，禁用/普通盟约文字约 #b6bfbc（170-184）、卡名与页脚名约 #d7dcda（215-220）、「升级」文字为 #7bf9df，此前 #e9f0ed/#f6faf8/#a3fbe9 偏纯白；`game-shop.css` 将 `.scard__bond` color 改 `#b6bfbc`、`.scard__name`/`.scard__class` color 改 `#d7dcda`、`.lvcard__label` color 改 `#7bf9df`、`.shopbar__remain` color 改 `#d4dad7`；`test/ui/playtest5-ui.test.js` 断言同步并新增色值守卫。；商店文字继续减淡（2026-12-19 22:18 反馈仍突兀）：`.scard__bond` color `#b6bfbc→#98a29e`、text-shadow 由双层 .95/.8 简化为单层 rgba(0,0,0,.8)；`.scard__name`/`.scard__class` color `#d7dcda→#b4bcb9`、name text-shadow .95→.75；`.shopbar__remain` color `#d4dad7→#bdc6c3`；`test/ui/playtest5-ui.test.js` 断言同步。；页脚职业图标改为纯图形（2026-12-19 22:21 反馈白块突兀）：客户端 `icon_profession_*` 原始贴图是白底圆角块+透明镂空图形（alpha 主体 255、图形 0），此前直接叠加 `brightness(0) invert(.94)` 渲染成显眼白方块；现从 `arts/profession_no_shadow_hub.7733fa.ab` 重新提取 76×80 贴图并以镂空区域生成 alpha（外圈/方块透明、仅符号本体为白色，透明背景），存回 `public/assets/ui/prof/icon_profession_*.png`；`.scard__prof` filter 改 `brightness(0) invert(.86)`，新增 `.scard.is-disabled .scard__prof { filter: brightness(0) invert(.68); opacity:.9 }` 让资金不足卡页脚图标同步变灰变淡；`test/ui/playtest5-ui.test.js` 断言同步。

## 4. Engines (deep reference)

| engine | doc |
|---|---|
| battle simulator (`server/sim`) — units, buffs, damage, hooks, skills, professions | [`docs/SIM.md`](SIM.md) |
| match/meta (`server/match`) — flow, effect registry, 联防, views, assumptions | [`docs/META.md`](META.md) |

## 5. Data and content authoring

| subject | doc / file |
|---|---|
| every `data/*.json` field and how it is generated | [`docs/DATA.md`](DATA.md) |
| the generator (incl. `CUSTOM_CHESS`, the 20 shop entries: 8 self-designed + 12 official records) | `tools/build-data.mjs` |
| add a **custom operator** end-to-end (中文) | [`docs/NEW-OPERATOR.md`](NEW-OPERATOR.md) |
| **audit / officialize an already-fielded operator** (mechanics, FX, animation, audio) | [`docs/OPERATOR-OFFICIALIZATION.md`](OPERATOR-OFFICIALIZATION.md) |
| **officialize / audit a 3D map tile / crate / deep-water decal / official scene** | [`docs/3D-MAP-OFFICIALIZATION.md`](3D-MAP-OFFICIALIZATION.md) |
| author a **bond / strategy (band) / bounty enemy / 3D theme** | [`docs/CONTENT-AUTHORING.md`](CONTENT-AUTHORING.md) |
| draw a **strategy card / avatar** in the community generator's style | [`docs/CONTENT-AUTHORING.md`](CONTENT-AUTHORING.md) §3.4 → `tools/card-avatar.ps1` (web: <https://kurumiwww.github.io/stronghold-protocol-avatar/>) |
| **玻利瓦尔国家盟约**（初设：成员 / 战功机制 / 实现清单） | [`docs/BOND-BOLIVAR.md`](BOND-BOLIVAR.md) |
| operator kits — contract and registration | `server/sim/content/kits/README.md`, `server/sim/content/kits/index.js` |
| 望's 棋子（相连激活 / 跟子 / S3 弹药与「不断下棋子」） | [`docs/MATCHMAKING.md`](MATCHMAKING.md) §30（§30.5 范围、§30.6 S3 每次 3 枚跟子）、`server/sim/content/kits/ops/chess_char_2027_wang-wang.js`、`server/sim/content/tokens.js`（`wangStone`）、`test/content/feedback-wang.test.js` |
| difficulty model (official numbers, no custom tuning) | [`docs/BALANCE.md`](BALANCE.md) |

## 6. Client / rendering

| subject | doc / file |
|---|---|
| client architecture | [`docs/design/client.md`](design/client.md) |
| 3D board (official scenes, 高台, props, shadows) | `public/js/render/board3d/`, [`docs/CONTENT-AUTHORING.md`](CONTENT-AUTHORING.md) §8, [`docs/3D-MAP-OFFICIALIZATION.md`](3D-MAP-OFFICIALIZATION.md) |
| battle FX — **官方特效优先**（运行时 + 提取 + dev 查看器），**然后是**本项目的两层兜底（白名单 / 开关 / 尺寸上限） | [`docs/ASSETS.md`](ASSETS.md)「Battle effects」+「The committed manifest…」, [`docs/HANDOVER.md`](HANDOVER.md) §6, [`docs/OUR-FEATURES.md`](OUR-FEATURES.md) §2, [`docs/UPSTREAM-MERGES.md`](UPSTREAM-MERGES.md) §0；代码 `public/js/render/vfx/**`（`wiring.js` / `skillfx.js` / `talentfx.js` / `funnelfx.js` / `flight.js` + `effect.js` / `library.js`）、`public/js/render/fx/**`、`tools/local-extract/fx.py`、`data/local-fx.json`、`public/dev/fx-viewer.html`、`test/render/vfx-*.test.js` |
| 敌人特效 / 隐匿 / 元素损伤的官方化进度、覆盖缺口与下一批 | [`docs/research/16-enemy-status-fx.md`](research/16-enemy-status-fx.md)（`EFFECT_USE_OVERRIDES`、`FX_GENERIC.element` / `elementBurst`、flag 驱动的 `common_stealth`） |
| 剩余敌人特效 / 状态项的资料与方案（checker 字段、targets-only、元素 HUD / 爆条、shader 提取） | [`docs/research/17-remaining-fx-research.md`](research/17-remaining-fx-research.md) |
| 当前**技术债清单**（干员/敌人天赋行、召唤物 kit、状态图标、逐效果音效、资产清单、归因工具） | [`docs/research/18-tech-debt.md`](research/18-tech-debt.md) |
| 看一个技能**实际跑起来**（改动 kit 后：触发 / 波次 / 伤害 / 官方特效） | 管理员侧栏「沙盒」或 `http://localhost:3000/admin/sandbox?token=<var/admin-token.txt>`；`public/dev/sandbox.html` + `sandbox.js`（客户端同一份 `/sim` + 真实战场渲染器），[`docs/CONTENT-AUTHORING.md`](CONTENT-AUTHORING.md) §5 第 8 条 |
| picking / dragging / facing wheel | `public/js/render/pick.js`, `public/js/render/drag.js`, `public/js/ui/facingWheel.js` |
| Spine clip bounds / impostor sizing (#542) | `public/js/render/spine.js` (`clipBounds`, `CLIP_SAMPLE_*`, `stepClipBounds`), `public/js/render/units.js` |
| statistics page (统计页改版: overview / 称号六边形 / 单局纪录 / 最常用盟约与策略) | `public/js/screens/stats.js`, `public/js/ui/stats.js`, `public/js/ui/titleHexagon.js`, `public/js/ui/playerName.js`, `public/css/screens/stats.css`; schema `shared/stats.js` (record v2) |
| 成就统计 (achievements: card + panel, seven groups, 战果纪录, 盟约 / 策略 records) | `public/js/ui/achievements.js`, `public/js/ui/achievementModel.js`, `public/css/screens/achievements.css`; entries in `public/js/screens/lobby.js` and `screens/hub/lobby.js`; records from `ui/stats.js` + `ui/statsSync.js` (`stats.list`) |
| official statistics template art (37 files + fonts) | `public/assets/ui/statistics/`, `tools/fetch-stats-assets.mjs`, `tools/assets/stats-template.mjs`, `data/assets.json` (`ui['statistics/*']`) |
| 特殊 UI 版本（ark-proto 访问终端 / PRTS gate 静态快照） | [`docs/SPECIAL-UI.md`](SPECIAL-UI.md), `docs/special-ui/ark-proto-gate/` |
| local interface theme packs (spTheme/1: colours, image slots, 9-slice, character/voice, Spine, zip) | [`docs/examples/theme-pack/README.md`](examples/theme-pack/README.md); `shared/themePack.js`, `public/js/themePacks.js`, `public/js/zip.js`, `public/js/ui/themeCharacter.js`, `public/css/theme-pack.css`; settings `public/js/ui/settings.js`; official pack extractor `tools/local-extract/autochess_themes.py` |
| official `{showtag_value_N}` live numbers | `server/match/showTags.js`, `shared/garrisonUpgrades.js`, `public/js/ui/showTags.js`, `server/match/player/views.js` (pieceView), `public/js/ui/gameComponents.js` (RichText) |
| 官方地块特效（MAP09 隐匿地块 `mapeff_079_dikuai_01`、活性源石 `map_promote_01`） | `public/js/render/app.js` (`syncTileFx`), `public/js/render/board3d/layout.js` (`terrain.duelGrass` / `terrain.infection`), `public/js/render/style.js` (`w` / `i`), `tools/local-extract/fx.py` (`FX_GENERIC['tile']`) |
| per-character voice overrides (语音语言) | `public/js/voicePrefs.js` |
| 文字大小 (text-size) and 弹药数量 (ammo count) settings | `public/js/ui/gameLogic/settings.js`, `public/css/theme.css` (`--t`), `public/js/render/app.js` (`ammoCount`) |
| device slabs on official scenes (#569) | `public/js/render/board3d/scene.js` (`M.raised`) |

## 7. Networking and protocol

| subject | doc / file |
|---|---|
| the wire contract (normative) | [`shared/protocol.js`](../shared/protocol.js), [`docs/design/network.md`](design/network.md) |
| server HTTP/WS plumbing | [`docs/ARCHITECTURE.md`](ARCHITECTURE.md), `server/http/` |
| server-side re-simulation / verification | `SP_VERIFY` (see [`docs/PROJECT-STATE.md`](PROJECT-STATE.md) §6) |

## 8. Accounts, matchmaking and the community surface (fork-only)

The decision record for all of this is [`docs/MATCHMAKING.md`](MATCHMAKING.md) §0–§50 (the file opens with a 目录). Code:
`server/auth.js`, `server/db.mjs` (schema v6), `server/matchmaker.js`, `server/community.js`,
`server/stats.js`, `server/admin.js`; client `public/js/screens/lobby.js`, `rooms.js`, `stats.js`,
`public/js/ui/community.js`, `stats.js`, `chat.js`.

- **公开房间目录**：`public/js/screens/rooms.js` 请求 `GET /online/api?all=1`（`server/index.js` → `server/admin.js buildPublicSnapshot({ all: true })`）——目录列**全部**公开房；主界面两排小列表仍用默认上限（12 / 4）并自己 `slice` 到 3 / 4。决策在 [`MATCHMAKING.md`](MATCHMAKING.md) §36.4。

> **Trap:** the room **text chat is never persisted** — do not add a `chat` table.

## 9. Assets, audio and i18n

| subject | doc |
|---|---|
| asset sources, layout, manifest, licensing | [`docs/ASSETS.md`](ASSETS.md) |
| browser asset chain: **relay first**, then the CDN mirrors, then this server (Service Worker, or IndexedDB on the plain-HTTP site) | [`docs/ASSETS.md`](ASSETS.md) "Local asset cache & CDN mirror download chain" + "Without a Service Worker" · [`docs/OUR-FEATURES.md`](OUR-FEATURES.md) §10 · [`docs/DEVELOPMENT.md`](DEVELOPMENT.md) §9.2 |
| the art relay (`https://relay.strongholdprotocolcsym.top:56148`): what it serves, its nginx config, how to deploy it | [`docs/ASSETS.md`](ASSETS.md) "The relay" · `tools/relay/sp-relay.nginx.conf` · [`docs/AI-WORKFLOW.md`](AI-WORKFLOW.md) (c) |
| battlefield scenes (extracted official bundles, **committed** since 2026-10-14) | [`docs/ASSETS.md`](ASSETS.md) · [`docs/HANDOVER.md`](HANDOVER.md) §8 · [`docs/CONTENT-AUTHORING.md`](CONTENT-AUTHORING.md) §8.3 |
| languages: UI strings, game texts, server messages, adding a language | [`docs/I18N.md`](I18N.md) |
| content-pack format | [`docs/PACKS.md`](PACKS.md) |
| local-client extraction (official art/voice/Spine) | `tools/local-extract/`, [`docs/ASSETS.md`](ASSETS.md) |
| 3D map official assets (crate / deep-water tile overlay / tile FX) | [`docs/3D-MAP-OFFICIALIZATION.md`](3D-MAP-OFFICIALIZATION.md) + [`docs/TOOLKIT.md`](TOOLKIT.md) |

## 9.1 Plugin development and operations

| subject | doc |
|---|---|
| no-code / studio plugin workflow | [`docs/PLUGIN-GUIDE.md`](PLUGIN-GUIDE.md) |
| developer workflow (manifest, categories, debug, pack) | [`docs/PLUGIN-DEV-GUIDE.md`](PLUGIN-DEV-GUIDE.md) |
| complete plugin specification | [`docs/PLUGINS.md`](PLUGINS.md) |
| script SDK | [`docs/PLUGIN-API.md`](PLUGIN-API.md) |
| data-plugin DSL | [`docs/PLUGIN-DSL.md`](PLUGIN-DSL.md) |
| Forge pack authoring / compatibility | [`docs/FORGE-PLUGIN-DEV-GUIDE.md`](FORGE-PLUGIN-DEV-GUIDE.md) · [`docs/FORGE-COMPATIBILITY.md`](FORGE-COMPATIBILITY.md) |
| marketplace / upload / signature | [`docs/PLUGIN-MARKET.md`](PLUGIN-MARKET.md) · [`docs/PLUGIN-SUPPLY-CHAIN.md`](PLUGIN-SUPPLY-CHAIN.md) |
| architecture, risks, trusted isolation | [`docs/PLUGIN-REVIEW.md`](PLUGIN-REVIEW.md) · [`docs/PLUGIN-RISKS.md`](PLUGIN-RISKS.md) · [`docs/TRUSTED-DEPLOY.md`](TRUSTED-DEPLOY.md) |
| current plugin gaps / roadmap | [`docs/PLUGIN-BACKLOG.md`](PLUGIN-BACKLOG.md) · [`docs/PLUGIN-PLATFORM-PLAN.md`](PLUGIN-PLATFORM-PLAN.md) |
| AI authoring rules inside `plugins/` | [`plugins/AGENTS.md`](../plugins/AGENTS.md) |
| **read the documentation chain in the admin page** | `/admin/docs` (same token/cookie as `/admin`; source: [`docs/README.md`](README.md)) |

## 10. Build, test and tooling

| subject | command / doc |
|---|---|
| rebuild `data/*.json` deterministically | `node tools/build-data.mjs --offline` |
| the whole test suite (run in this checkout) | `npm test` (not bare `node --test`; that also runs `test/fixtures/**`) |
| golden corpus | `node tools/golden.mjs`, `test/golden/README.md` |
| kit coverage | `node tools/kit-coverage.mjs --missing` |
| i18n completeness | `node tools/i18n.mjs check en --strict` |
| environment diagnosis | `node tools/doctor.mjs` |
| local CI mirror | `npm run ci` (`tools/ci.mjs`) |
| is the delivery chain + cache-first still right? | `node tools/check-delivery.mjs [--live]`, [`docs/ASSETS.md`](ASSETS.md) |
| the art relay (address, ssh, routes, how to deploy it) | `node tools/push-assets-relay.mjs` (`npm run push:relay`), [`docs/ASSETS.md`](ASSETS.md) "The relay" |
| change the relay / mirror addresses (no deploy, no restart) | the operations page (`/admin`) → **来源配置**, `GET/POST /admin/api/origins`, [`docs/MATCHMAKING.md`](MATCHMAKING.md) §12.3, `server/mirrors.js` |
| is the relay throttled? which origin would a client install right now? | the operations page → **测速**, `GET /admin/api/speed`, [`docs/MATCHMAKING.md`](MATCHMAKING.md) §12.2, `server/speed.js` |
| what the operations page (`/admin`) covers | accounts / rooms / online / notices / reports / 插件与内容 / 测速 / 来源配置; 插件与内容 has second-level 商城插件 / 本机插件 / 服务策略 / 诊断与内容 / 运行指标 / 版本锁, [`docs/MATCHMAKING.md`](MATCHMAKING.md) §12, [`docs/PLUGIN-MARKET.md`](PLUGIN-MARKET.md) |
| plugin marketplace / admin plugin management | `server/market.js`, `server/plugins/lock.js`, `server/admin.js`, `server/index.js` (`/market/api/*`, `/admin/api/market`, `/admin/api/market/import`, `/admin/api/market/keys`, `/admin/api/plugins/stats`, `/admin/api/plugins/lock`, `/admin/api/plugins/ai`), `public/market/**`, `public/js/market.js`, [`docs/PLUGIN-MARKET.md`](PLUGIN-MARKET.md) |
| plugin downloads / relay / mirrors | `var/plugin-market/mirrors.json`, `tools/push-plugin-market.mjs`, `public/js/market.js`, [`docs/PLUGIN-MARKET.md`](PLUGIN-MARKET.md) |
| reverse-inspect client bundles / audit 3D map assets | `node tools/toolkit.mjs run inspect-bundle -- --find autochess` · `node tools/toolkit.mjs run board3d-audit -- --json` |
| plugin signatures / key registry | `var/plugin-market/keys.json`, `server/market.js` (`verifySignature`, `publicKeys`, `setSignaturePolicy`), `/admin/api/market/keys`, [`docs/PLUGIN-MARKET.md`](PLUGIN-MARKET.md) |
| plugin compatibility (this fork vs mainline 0.3.x) | `shared/plugins/manifest.js` (`appVersionCompatible`, `PLUGIN_COMPAT_APP`, `PLUGIN_COMPAT_CLASSES`), [`docs/PLUGIN-REVIEW.md`](PLUGIN-REVIEW.md) §7 |
| plugin ordering / related bindings / import | `server/market.js` (`move`, `related`, `upload`), `/admin/api/market` `move` + `edit.related`, `/admin/api/market/import`, [`docs/PLUGIN-MARKET.md`](PLUGIN-MARKET.md) |
| where the art origins are written down (the only place) | `public/asset-mirrors.json`, [`docs/ASSETS.md`](ASSETS.md) "sources", `public/js/assetMirror.js` |
| where is the project / how do I take it over | [`docs/DEVELOPER.md`](DEVELOPER.md), [`docs/PROJECT-STATE.md`](PROJECT-STATE.md) §2 |
| is there new upstream work, and what will it conflict with | `node tools/check-upstream.mjs` (`npm run check:upstream`), [`docs/UPSTREAM-MERGES.md`](UPSTREAM-MERGES.md) §0 |
| which upstream work is still unmerged, why, and what to watch when porting it | [`docs/UPSTREAM-DEV-TRIAGE.md`](UPSTREAM-DEV-TRIAGE.md) |
| how the official 规程 season is restored (scope, sources, phases, acceptance) | [`docs/UPSTREAM-REGULATION.md`](UPSTREAM-REGULATION.md) |
| release packaging | `tools/package.mjs`, `docs/WINDOWS.md` |

- **A match that does not end** (no enemies, a phase that hangs): `/admin/api/state` lists each room's `phase / round / deadline / fields[{ mode, done, authority }]`; a silent client field is taken over after `FIELD_SILENCE_MS` (12 s) — [`docs/META.md`](META.md) §1.3b, `server/match/match/clientCombat.js`.

## 11. Ops: publish, deploy, backups

| subject | doc |
|---|---|
| the operating contract (research → change → merge → push → deploy) | [`docs/AI-WORKFLOW.md`](AI-WORKFLOW.md) |
| publish helper (this checkout → github → gitee snapshot) | `tools/push-gitee.mjs` |
| **publish order (owner, 2026-10-14): the ART RELAY first, then the two mirrors** | `node tools/push-assets-relay.mjs` then `node tools/push-gitee.mjs`, [`docs/AI-WORKFLOW.md`](AI-WORKFLOW.md) (c) |
| deploy guide (firewall, autostart, reverse proxy, Docker) | [`docs/DEPLOY.md`](DEPLOY.md) |
| **our** production runbook (notice-first) | [`docs/AI-WORKFLOW.md`](AI-WORKFLOW.md) (d) |
| external server directory we are listed on | [`docs/RELAY.md`](RELAY.md) |

## 12. History: decisions, merges, releases

| subject | doc |
|---|---|
| **our** decisions §0–§50 (目录 at the top of the file) | [`docs/MATCHMAKING.md`](MATCHMAKING.md) |
| upstream merge **history** + never-merge list (§0) | [`docs/UPSTREAM-MERGES.md`](UPSTREAM-MERGES.md) |
| **plugin stack / Worker hosting — how it landed, fork adaptations, tests** (merged 2026-10-19, `2e37b1407`) | [`docs/UPSTREAM-MERGES.md`](UPSTREAM-MERGES.md) §13.10 (tail) · [`docs/PROJECT-STATE.md`](PROJECT-STATE.md) §10.1 · [`docs/PLUGINS.md`](PLUGINS.md) |
| fork-only mechanisms that must survive a merge | [`docs/OUR-FEATURES.md`](OUR-FEATURES.md) |
| release notes | [`CHANGELOG.md`](../CHANGELOG.md) |

## 13. Research (official data, machine-readable)

Start at [`docs/research/00-INDEX.md`](research/00-INDEX.md). The `.md` files are the readable
notes; the matching `.json` files are the machine-readable companions (not read by `build-data`).

## 14. Search recipes

```powershell
# run from the repository root
git grep -n "MATCHMAKING.md §" -- docs public server shared   # where a decision is cited
git grep -n "DESIGN §" -- server public shared                 # rules cited in code
git grep -n "OUR-FEATURES"                                     # fork-only mechanism pointers
git log -S "<symbol>" --all                                    # when a symbol changed
node tools/kit-coverage.mjs --missing                          # is any kit missing?
```

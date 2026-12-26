# 规程（卫戍协议·规程 序列Ⅰ）还原清单 / Regulation port plan

<!-- doc: role=decision status=current -->

> 目标版本：官方 **卫戍协议·规程【序列Ⅰ】**（`act3autochess` `V3_1`，2026-11-08 开放）。
> owner 决定（2026-11-15）：**路线 A 版本共存**——默认仍是盟约（`act2autochess`），规程作为一个可选官方版本。
> 本文件是执行清单；进度与状态以 §6 的勾选与提交号为准。相关：`UPSTREAM-DEV-TRIAGE.md` §10（总台账）、
> `UPSTREAM-MERGES.md`（历史合并日志）、`OUR-FEATURES.md`（必须保留的 fork 特性）。

## 0.0 2026-11-20 进度摘要（先看这里）

- **已完成**：10 张规程战场、规程 roster / 装备 / 商店 / band / bond / 模式数据；18 名新增干员的模型/头像/立绘；
  官方 prefab 索引 5516 与 172 张贴图；规程 fx 映射；规程 boss（械/冲击之械/量变之械/茧/淤困之茧/鳍/矩兽/后兽/古雕伥/亢角兽）
  与新增小怪、15 名干员的机制已按 PRTS 逐条核对并修正（2026-11-20，详见
  [`HANDOFF-2026-11-19.md`](archive/HANDOFF-2026-11-19.md) §7）；MAP09 隐匿地块官方 FX；`{showtag_value_N}` 动态数字。
- **未完成 / 延后**：后兽【返璞】的 `dyjsww_summon` 分支内容；恶尘源石虫的活性源石风暴/污染控制器；冲击之械砸地
  官方 FX 绑定；械 `WithArmor` formMode；`fx.py` 重抽合并 5516；`变约` 指令体系（本树指令模型不同）；主题包的完整
  官方 prefab HUD 布局（目前只做颜色/图片别名/语音/Spine 兼容）与 12 个语音触发接线。详见 handoff §1–§6、§7.6。
- **上游参考**：`sganggs/Stronghold-Protocol` tip `55f528e9f`（2026-11-15，0.4.0 发布 + CI）；本树 commit 历史与上游
  分叉，`tools/check-upstream.mjs` 的「1579 commits」是自 0.2.6 起的累计差，不是本次待办。

## 0. 「还原官方版本」的定义

- **数值与规则**以官方 gamedata 为唯一来源（pin 见 §1）；不做「近似」「平衡性调整」。
- **表现**用本仓已提取的官方素材重建（本地客户端 → `tools/local-extract`），布局按官方截图/录屏复刻；
  不追求把官方客户端资源原样搬进仓库（版权与仓库政策，见 `NOTICE.md` / `docs/ASSETS.md`）。
- **联机**用本仓大厅（1–4 人），实现官方的 联防 / 领袖合血 / 机变轮流，而不是接官方服务器。
- **不在范围（可后补）**：活动奖励/功勋兑换/蚀刻章/成就六维、官方账号进度、序列Ⅱ。

### 0.1 两版本隔离（基本规则）

**默认盟约（`act2autochess`）与规程（`act3autochess`）是两个有实质差异的版本，必须隔离、互不影响。**
owner 2026-11-15 明确：这不是“尽量兼容”，而是本 fork 的基本规则。

- 默认房间的数据、规则、数值、UI、golden 不因规程工作而改变；`build-data --offline` 的默认产物必须逐字节不变。
- 规程专属内容只能由**版本数据**（该版本 `bands.json` / `bonds.json` / `choices.json` / `config.version` 等）
  或**该版本才存在的 band / 机变 / 干员 id** 触发；默认房间拿不到这些 id，因此天然不生效。
- 共享代码（`server/sim/content/**`、`server/match/**`）可以复用**实现/工具函数**，但新增行为必须带版本或 band 条件；
  不允许把规程行为写成无条件分支，也不允许借“复用”改默认盟约的盟约 6 名效果、层数、经济或战斗数值。
- **地图系统同样隔离**（owner 2026-11-24）：36×55 多区域 atlas 只由规程 stage 的 `layout: 'multiRegion'` +
  `regions` 触发；盟约 stage 没有这些字段，渲染、模拟、相机与部署必须继续走原来的 19×21 路径。禁止把 region /
  atlas 逻辑默认套到盟约，也不得因此改盟约数据或 act1/act2 golden。共享的 `stageRegions.js` /
  `act3BattleGeometry.js` / `act3Routes.js` 在非规程 stage 上必须是惰性的（`isMultiRegionStage` 为 false）。
- 若某项规程效果需要改默认路径才能实现，按 stop-and-ask 处理：先报告差异，再决定是否复制一份版本内实现。
- 回归口径：默认 golden 9/9、默认数据零 diff、`test/match/**` 全绿（规程改动前后对比）；规程自身另有
  `test/versions/data-versions.test.js` 与版本内容测试。

## 1. 权威来源

| 来源 | 用途 | 版本/位置 |
|---|---|---|
| 官方 gamedata（Kengxxiao/ArknightsGameData 镜像） | 16 张玩法表的唯一数值来源 | pin **`6f63c14e`**（CN 79.2.0，change 127796，2026-11-05）；`tools/versions/act3autochess-v3_1.mjs` |
| 主线 `origin/dev` | 实现参考（构建适配、规则、UI、测试），只读 | 目标钉 **`e31e7bbae`**（2026-11-14） |
| PRTS「卫戍协议·规程」 | 规则/模式/难度/地图/干员名单/曲目核对 | <https://prts.wiki/w/卫戍协议·规程>（2026-11-14 版） |
| 本地官方客户端 | 官方素材、关卡预制体、主题、音效 | `D:\本地网络游戏中心\B站鹰角启动器\Arknights bilibili\games\Arknights`（下载清单 2026-11-06） |
| 本仓提取工具 | 从本地客户端提取 | `tools/local-extract/{extract.py,fx.py,scenes.py,music.py,sfx.py,autochess_themes.py}` |

> 主线 dev 的原话与本仓 `docs/research/` 的对照：上游在 `docs/research/regulation-*` 记录了 MAP09 隐匿地块、
> Boss 受击区、萨卡兹亡语、核心盟约禁用等实测；这些是我们核对官方行为的第二来源。

## 2. 官方范围（核对表）

| 项 | 官方 | 数据/代码落点 |
|---|---|---|
| 模式 | 入门 `AC-TR-1`、标准 `AC-MP-1`、险境 `AC-MP-2`、绝境 `AC-MP-3`、终极 `AC-MP-4`、极速 `AC-TB-1`、规程等级 `AC-SP-1…20` | `config.modes`（26 条；`mode_single_1..20` 的 difficulty 依次 FUNNY/HARD/ABYSS…，以数据为准） |
| 轮次 | 标准 14 回合；极速 9 回合；第 14 回合最终领袖，第 15 回合隐秘核心（条件触发） | `config.modes[*].rounds / lastRound / bossRound / hiddenRound` |
| 难度 | 标准 100 %/+8、险境 120 %/+13、绝境 135 %/+19、终极 150 %/+20；认证效率与解锁链 | `config.modes[*].enemyScale / unlockText` |
| 战场 | 10 张（PRTS #01–#06、#09–#12；数据 `m01..m06,m09..m12`），每张 3 个 sub-level | `stages.json`（12 条含非战场条目）、本地关卡 prefab |
| 干员 | 6 阶名单；本季 155 个商店棋子（310 条含精锐），其中 37 个有 kit、10 个自选位无 kit | `chess.json` / `kits/ops/*` |
| 自选 | Ⅴ/Ⅵ 阶各 0–2（至多 4）；联合在开局选；核心盟约被禁则该干员不可选 | `server/match/match/phases.js` 的 `CUSTOM_CHECK`（≤2/阶）、`backups.json` |
| 核心盟约 | 个人模拟把核心盟约分两组，选一组；未选一组的干员离场；联合禁用半数核心 | `config.version.family === 'regulation'`、`config.bans` |
| 盟约 | 26（含 5 组核心 + 通用） | `bonds.json` |
| 策略 | 61，含**主动策略（指令：点击/拖放、每回合次数/资金/冷却）**与**变换策略** | `bands.json`、`server/sim/content/bands/{meta,battle,marks}.js` |
| 装备 | 116；独立 5 格装备区（`equipHand`）；容量按 `equipSlotNum`（Ironhide 4/6） | `items.json`、`shared/plugins/rules.js`、`gamedata.equipSlotsOf` |
| 机变 | 9 张表（个人 3 选 1；联合 4 人轮流 6 选，各自 16 s，首位 +14 s） | `choices.json`、`tools/versions/tables/*` |
| 敌人 | 15 个 archetype（SP19–SP33）、77 个模型 | `enemies.json`、`data/assets.json`、本地 Spine |
| 音乐 | *Kernel Overflow*、*Restore*、*BOSSEns Inexorabile*、*BOSSSystematic Violation* | `audio` 版本音乐（§4 缺口） |
| 主题 | 终端主题「规程」+ 界面主题包 | `ui_zone_home_theme_act3autochess.ab`、`shared/uiTheme.js` |
| 隐秘核心 | 规程等级 5+/险境+，通过第 14 回合且满足条件进入；不影响通关判定 | `config.hiddenCore`、`regulation-bosses.js` |
| 联机 | 联防（非完美作战者的敌人进入 1–2 名完美者阵地，不叠盟约层）；领袖轮合血、超时扣血 | `server/match/*`、`lobby` |

## 3. 本地素材清单（官方客户端 2026-11-06）

| 官方 bundle（相对 `games/Arknights/Arknights_Data`） | 大小 | 内容 | 提取 |
|---|---|---|---|
| `PersistentData/Bundles/activity/[uc]act3autochess.ab` | 11.4 MB | 规程活动 UI/预制体/背景 | `extract.py`（UI/activity） |
| `PersistentData/Bundles/ui/autochess/[uc]autochesscommon.ab` | 4.9 MB | 卫戍协议通用 UI（HUD、简报、商店） | `extract.py` |
| `PersistentData/Bundles/ui/autochess/[uc]autochessouter.ab` | 19.8 MB | 外层界面（编队、大厅、结算） | `extract.py` |
| `PersistentData/Bundles/battle/prefabs/[uc]{skills,equips,globalbuffs,projectiles,dynamicabilities,tiles}.ab` | 0.06–1.9 MB | 技能/装备/全局 buff/弹道/动态能力/地块预制体 | `fx.py` / `extract.py` |
| `PersistentData/Bundles/pkgrps/btl_pfb_fx_enemy_{2,4,7,8,17..20}.ab` | 3.3–5.2 MB | 敌人特效 | `fx.py` |
| `PersistentData/Bundles/spritepack/ui_zone_home_theme_act3autochess.ab` | 0.6 MB | 终端主题 | `autochess_themes.py` |
| `PersistentData/HGDownload/26-11-06-…/` | 30 个文件 | **m01–m06、m09–m12 关卡 prefab（每张 3 个 sub-level）** | 关卡/场景解析 |
| `PersistentData/Bundles/refs/` + `anon/*.bin` | 57 MB + 55 MB | 敌人/干员模型与贴图（按需下载的匿名包） | `extract.py ENEMY_SPINES` / `TOKEN_SPINES` |
| `PersistentData/Bundles/chararts/char_4245_alga.ab` 等 | 0.2–8 MB | 新干员立绘（本机仅 4 个新干员） | `operators.py` / `fetch-assets` |
| `StreamingAssets/AB/Windows/audio/sound_beta_2/music/` | 全量音乐 | **规程 4 首未在本机缓存**（需客户端内播放一次后重扫，或用社区 dump） | `music.py` |

> 提取只在 owner 的机器上运行，产物进 `public/assets/`（不进 git），由 `tools/push-assets-relay.mjs` 发布；
> 客户端反作弊/加密不绕过，沿既有 `aklz4.py` 流程。

### 3.1 试提取结果（2026-11-15，只写 `%TEMP%`，未动仓库）

**通过**（`tools/local-extract/.venv-extract` + `aklz4.py`，本机直接读取）：

| 目标 | 结果 |
|---|---|
| `ui/autochess/[uc]autochesscommon.ab`（下载目录，规程期） | **254 sprites / 7.4 MiB**（基础包同文件为 173 / 3.9 MiB） |
| `[uc]autochessouter.ab`（下载目录） | **881 sprites / 20.7 MiB**（基础包 873 / 18.3 MiB） |
| `[uc]autochessbattle.ab` | 只在**基础包**里（343 sprites / 4.1 MiB）；下载目录没有 → 提取需合并两个根 |
| `[uc]act3autochess.ab` | 解码成功：751 MonoBehaviour / 659 GameObject / 175 Texture2D / 168 Sprite（入口 UI、徽章、logo） |
| `spritepack/ui_zone_home_theme_act3autochess.ab` | 1 张 1024×858 Sprite，已导出预览 |
| `pkgrps/btl_pfb_fx_enemy_17.ab` | 解码成功：2547 ParticleSystem / 129 Mesh / 52 Texture2D（规程敌人特效） |
| 关卡 `.dat`（HGDownload，30 个） | **是 ZIP 容器**；解出内层 `level_act3autochess_*.ab` 后 UnityPy 可读：210 GameObject / 197 Mesh / 199 MeshRenderer / 1 Light / 1 Camera |

**已落地（2026-11-15，单提交）**：

- `tools/local-extract/import_scenes.py`：把客户端 `PersistentData/HGDownload/<version>/*.dat` 里的 bundle 解到
  `--scenes` 目录（`--match act3autochess` 只导规程的 30 个关卡预制体）。
- `tools/local-extract/regulation_scenes.py`：主线参考移植——规程一张图是 **3 个 piece 预制体**（sub_01/02/03），
  按 `PIECE_SHIFT` 拼到 19×21 棋盘，处理水片、背景地面、lightmap 2×2 图集与 `HIDDEN@1/2/3` 分组。
- `extract.py`：`--only scene/act3autochess_m01` 走 `regulation_ids` + `export_regulation`；这些组**不进**
  `expected_local_groups`（客户端没有时仍是金属棋盘）。
- **m01 实跑通过**：24 chunks / 105 901 顶点 / 3 张 lightmap 合成 2048²，输出 `scene.json`（version 1）、
  `scene.bin` 4.0 MB、`lm0.png|webp`、`scene/tex/*` 共 15 文件。黑边统计（lightmap 修复前后）与 4 个分组均正常。
- **10 张全部导入（`ba97bfb67`）**：m01–m06、m09–m12 → `public/assets/local/scene/act3autochess_*`，
  每组 4 文件（`scene.json` v1 / `scene.bin` / `lm0.png` / `lm0.webp`），共 **111.5 MiB**（m05 14.5、m10 21.2、m12 21.4 较大）；
  chunk 数 12–24、顶点 105 901–395 490。新增共享贴图 34 个（icewild / church_tower / wild 等）；
  22 个既有主题贴图按当前客户端重导（逐像素比对：`TX_AutochessSand_N` 完全一致，albedo 均值差 < 0.4 级，
  属解码/版本差异，非画面变化）。`scene/tex` 总计 222.9 MiB。

- **统一两个 AB 根（`bundles.py`）**：`--game` 接受安装目录 / `Arknights_Data` / AB 根；按 `hot_update_list.json`
  + `persistent_res_list.json` 把 `PersistentData/Bundles` 的下载包覆盖到打包客户端之上，在
  `.cache/client-bundles/<打包版本>+<热更版本>/` 建一棵硬链接树（Windows 下加载中的文件无法删除，故缓存复用）。
  本机实测：`26-10-20… + 26-11-06…；1388 downloaded, 13355 packaged, 1016 unavailable`。
- **规程 activity / 主题任务（`EXTRA_JOBS`）**：`activity/[uc]act3autochess.ab` → `ui/activity/act3autochess`
  （270 文件 / 14.0 MiB：入口 UI、赛季前后景、徽章、logo），`spritepack/ui_zone_home_theme_act3autochess.ab` →
  `theme/act3autochess`（1 张 1024×858 / 0.9 MiB）。它们是 **opt-in**（只在 `--only` 点名时跑），不进
  `expected_local_groups`。敌人特效不需要任务表条目：`fx.py` 的 `pkgrps/btl_pfb_fx_*.ab` 已经按 glob 扫描。
- **规程敌人模型**：上游资产的 98 个 `spineLocal` 规程敌人**全部提取**（98/98）→ `public/assets/local/spine/enemy/*`，
  **294 文件 / 14.6 MiB**。`ENEMY_SPINES` 由 2 扩到 98，`expected_local_groups` 172 组；`--enemy-spines <ids|@file>`
  可按需覆盖。`_2`/`_3` 变体没有独立骨架，`export_enemy_spines` 复用基座模型（`enemy_9029_acfnc_2` / `enemy_9037_aceel_2`
  写的是 `enemy_9029_acfnc.*` / `enemy_9037_aceel.*`，与上游元数据一致）。
- **规程音乐**：客户端索引里有 `audio/sound_beta_2/music/act3autochess/{m_sys,m_boss1,m_boss2}.ab`，从 Windows CDN
  （`https://ak.hycdn.cn/assetbundle/official/Windows/assets/<version>/`）取回后用 `music.py` 的编码链（-14 LUFS）
  写入 `var/music`：**Kernel Overflow / Ens Inexorabile / Systematic Violation**，3 首 / 8.1 MiB，`index.json` 已写。
  第 4 首 **Restore**（2024《卫戍协议》关卡 BGM）不在当前热更索引里，取官方 **Monster Siren** 的 WAV
  （`/api/song/461136`，sourceUrl）编码后同样入 `var/music`；四首共 **10.6 MiB**。

**仍需处理**（P4）：

- [x] 关卡 `.dat` 解 zip（`import_scenes.py`）；规程三段场景表（`regulation_scenes.py`，10 张图）
- [x] 统一两个 AB 根（`bundles.py` + `--game` 安装目录 + `.cache` 硬链接树）
- [x] 规程 activity / 主题的 opt-in 任务（`EXTRA_JOBS`；enemy-fx 走 `fx.py` 的 glob，无需条目）
- [x] 规程敌人模型：**98/98** 全部提取（`spine/enemy/*`，14.6 MiB），`ENEMY_SPINES` 扩到 98；`_2` 变体复用基座骨架
- [x] 规程音乐 4 首（Kernel Overflow / Restore / Ens Inexorabile / Systematic Violation）已入 `var/music`；
      Restore 走官方 Monster Siren 源（`/api/song/461136`）

## 4. 与我们的差距（概览）

> 2026-11-15 同步：按当前代码与 `UPSTREAM-BANDS.md` 的实际状态重写；下方 §5 才是逐项清单。

| 层 | 现状 | 还差 |
|---|---|---|
| 版本系统 | 注册表、版本数据托管、`/cs/`、大厅版本字段、客户端加载、`kind:'version'` 对局宿主、房间版本投票、通用 profile 加载器已完成（P0 全部） | 无 |
| 规程数据 | 16 文件 / 6.4 MiB 已落地，`--version` 重建逐字节通过；enemies 343 = 上游；模板预设（阿米娅·医疗）取 `char_patch_table` 的完整形态；tuning（称号规则）与 `spineLocal` 输入已显式化 | — |
| 规则/内容 | 40/40 干员套件、4/4 新盟约、96/96 敌人、141/141 garrison、band B1–B7（含指令替换）、个人核心盟约二选一 + 核心优先禁用 + 5 格装备区 + 隐秘核心端到端（服务端）、26 个模式、一个难度端到端可玩、全部 act3 地图规则、寻宝人（含机器人）、#932 暴躁铁皮、#925 装备池、#944 组合装备、#943 莱塔尼亚（召唤/追击/出生格索敌/乐部二连击）、`recruitTierExempt` 通讯机例外、装备研究按 trapId 索引、隐秘核心/领袖/联防复核 | 无（P2 完成） |
| UI | 版本下拉、加载、20 级服务端选择、房间等级选择器、简报核心盟约二选一、装备区（棋盘 row 8 五格 + 选择干员，2026-11-18 取代悬浮抽屉）、band 技能按钮/目标选择、装备报告 tab 已有 | 无（P3 完成） |
| 素材 | 场景/主题/敌人特效、按版本并集规划（敌人/召唤/干员/模块类型均已接进 `fetch-assets`）、98 个本地敌人 Spine、音乐、主题；首包约 2.6 MB gzip | 无（P4 完成） |
| golden/测试 | 默认 golden 6 文件全匹配；规程 golden 304 场景（含 10 地图 × 4 模式矩阵）（`test/golden/act3autochess-v3_1/`）由 `--version` 在本树重建 | 无（P5 完成） |
| 冲突面 | 14 条 never-merge 路径已审计，fork 面由测试守卫 | 上游新提交按 `check-upstream.mjs` 手工移植（P6） |

### 未做清单（2026-11-16）

状态：🔴 未开始 · 🟡 部分完成 · ⛔ 阻塞 · ⏸ 等许可 · ⚪ 不适用

| 阶段 | 未做项 | 状态 |
|---|---|---|
| P2 | 对局侧修复 #925 #932 #934 #937 #939 #943 #944 #947 #946 | ✅ 全部完成；#946 为阶段横幅去重 + 机变单入口（#930 N/A） |
| P2 | `recruitTierExempt` 招募例外 | ✅ 版本档案标记 + 通讯机例外 + `SharedPool` 仅绕过 maxTier |
| P6 | 14 条 §0 never-merge 路径逐块重写 | ✅ 审计与守卫完成；上游新提交按 check-upstream 手工移植 |
| P6 | 保留 fork 特性（自定义干员、VFX、插件内容集、admin、i18n 等） | ✅ `test/versions/versions-never-merge.test.js` 锁定 |
| 部署 | 生产部署 | ✅ 2026-11-16 23:45，build `6e06ed134215`，`SP_VERSIONS=all`（默认盟约 / 规程可选） |

以下各节以 `[ ]` 标出的条目即上表对应的未做项；`[x]` 为已完成。本轮会话的完整交接（环境、命令、已提交项、坑）见 [`HANDOFF-2026-11-16.md`](archive/HANDOFF-2026-11-16.md)。

### 规程的敌人预览栏 / 版本干员攻击（2026-11-17）

- **预览栏（2026-11-18 修正；2026-11-25 起按原生区域取景）**：3 期规程的敌人预览栏就是官方 19×21 网格里的 rows 14–18、cols 7–13（`PEN_RECT`，来自关卡的 `sub_03` rows 7–11）：rows 14/17 为 `f`，15/18 为 `Sffffff`（左缘两个 `tile_start`），16 为 `ppppppp`（`previewNotAlloed`，不可部署）。原生 36×55 数据下改由 `render/pen.js` 的 `nativePenRect` 从 region 的 `source.origin` 取预览区（`sub_01`：rows +1..+5、cols +12..+18；`sub_03`：rows +7..+11、cols +7..+13），不再套 19×21 的 rows 14–18。2026-11-17 的“装备行右侧侧栏 + 棋盘外 cols 21–27”方案已全部回退：`tools/versions/layouts.mjs` 的 `STAGE_ROWS` 恢复 `{ r, piece: 3, from: r - 7 }`，row 8 只从 sub_01 取 cols 0–11（5 个装备格），不再写 `options.configBlackBoard.enemy_place_rect`；`data/versions/act3autochess-v3_1/stages.json` 由 pinned 缓存 `.cache/gamedata@6f63c14e` 重建，10 张图的 `rows[8]`、`rows[14–18]`、`config`、`tiles.p` 与主线逐字段一致（`test/render/regulation-full-board.test.js` 锁定）。
- **战场 / 相机（2026-11-18 修正；2026-11-25 被下方原生多区域地图取代）**：3 期的双半场（cols 0–20）是**联防**地图，休整期和普通战斗只显示自己的半场。2026-11-25 起规程改用官方原生 36×55 区域数据，prep / normal / unite / boss 都由 `regions` 取景（见「规程原生 36×55 多区域地图与场景」）；盟约仍走原来的 19×21 `boardArea` / `restView` / 相机逻辑。
- **装备区（2026-11-18，方案 A）**：5 格装备区按官方放在 row 8、cols 4–8 的 `tile_acbag` 上，但改由棋盘渲染：`render/app.js` 的 `setPrep` 接受 `equip`（`m.private.equipHand`）并按 temp 行几何画在 row 8 的 5 个格子上（`temp` 队列的棋子只占装备空出的格子），空槽由 `ui/equipRow.js` 的 `EquipRow` 画虚框；点装备弹 `EquipPicker`（选择干员 → `g.equip`）。`m.private.equipHand` 里的道具同时进入 `placementContext`（按 temp 槽位索引），所以也能像盟约一样直接拖到干员身上装备。道具图标先查 `data/assets.json` 的 `items`，没有则回退本地客户端清单 `item/<iconId>`（`data/local-assets.json`），3 期独有装备才有图。`ui/equipArea.js` 悬浮层已删除；盟约不传 `equip`，temp 行行为不变。服务端数据层（`equipHand`、`area:'equip'`）未改。
- **场景（2026-11-18，历史记录；2026-11-25 起被下方原生子场景取代）**：当时按「本机没有官方客户端 AB 与 `tools/local-extract/.venv-extract`」处理，所以 10 张 act3 场景改用主线仓库已提交的 `scene.json` / `scene.bin`（9 张的 `lm0.png` 与主线逐字节相同，故保留本仓库的 lossless WebP；m12 的光照图随场景一起替换并按 lossless 重编），`data/local-assets.committed.json` 重新生成。**2026-11-18 复核：这个前提是错的** —— 客户端在 `D:\本地网络游戏中心\B站鹰角启动器\Arknights bilibili\games\Arknights\Arknights_Data\StreamingAssets\AB\Windows`（13,598 个 bundle，`scenes/` 4,975 个文件），`.venv-extract` 也在；`--only scene` 可以全量重抽复核（另见 §4 待办里客户端 AB 不含 gamedata 的说明）。`tools/local-extract/regulation_scenes.py` 里为“棋盘外侧栏”加的逻辑（`SIDE_PEN` / `SIDE_PEN_DX` / `SIDE_PEN_RECT` / `SIDE_PEN_DZ` / `_in_side_pen` / `_overlaps_pen` / `_boss_pen_row` 及其分支）已删除，之后有客户端时可全量重抽复核。
- **动画**：版本专属干员的 Spine 来自本地客户端 `spine/char/<id>/<face>`，`data/assets.json` 没有它们的 charpack 角色表。`shared/animRoles.js`（原 `tools/assets/anim-roles.mjs`，纯函数，浏览器与工具共用）在骨架解析后按真实 clip 名解析 idle / attack / 每个技能槽 / die，`render/spineRoles.js` 从 EventTimeline 的 `OnAttack` 事件取命中帧；本地模型的技能攻击读 charpack mode 的 `attack.animKey`（`skillAttack.js` 的 `localModel`），空 key 按官方攻击动画器显示普通攻击。
- **特效**：`python tools/local-extract/extract.py --only fx --fx-units <ids>`（Windows：`.venv-extract\Scripts\python.exe`） 只爬这些单位的 charpack，并把它们引用的特效/投射物/技能合并进已有 fx 索引（不动其它单位）；`fx.py game_data` 现在合并 `data/versions/<slug>/{chess,backups,enemies,tokens}.json` 与各 `.cache/gamedata*/excel`，版本干员的技能和天赋 prefab 才能被找到。40 个 3 期干员的攻击/技能特效因此进入 `public/assets/local/fx/**` 与 `data/local-fx.json`。
- **隔离**：以上全部是版本数据或本地客户端素材的增量；默认盟约的 `data/assets.json`、golden 与 act1/act2 场景保持原样。

### 规程原生 36×55 多区域地图与场景（2026-11-25）

owner 2026-11-24 的决定：规程直接采用 wsxy-source 的原生 36×55 多区域实现，不再套用盟约的 19×21 拼接图。

- **数据**：10 张规程 stage（`m01..m06`、`m09..m12`）的 `size` 为 `[36,55]`，带 `layout: 'multiRegion'`、`regions`、`overviewRect` / `battleRects`。盟约 stage 没有这些字段，继续走原来的 19×21 数据。
- **区域解析**：`shared/stageRegions.js`（`isMultiRegionStage` / `resolveStageRegion` / `stageBattleRect`）、`shared/act3BattleGeometry.js`（boss / hidden / unite 的 arena）、`shared/act3Routes.js` 只在 `layout === 'multiRegion'` 时生效；`public/js/stageGeometry.js` 把 region 换算成 `GEO` 兼容的交互几何。
- **服务端 / 模拟**：`server/match/**` 的部署图、手牌 / temp 槽、战斗与 boss / 联防波次投影都按 `regionId` / `ownerSlot` / `side` 取区域；`m.field` 携带 `regionId` 与该区域的 `rect`。
- **相机 / 渲染**：`render/app.js` 的 `activeRegion` / `regionCameraRect` / `regionInventoryRect`、`render/app/view.js` 的 `restView`、`render/pen.js` 的 `nativePenRect`、`ui/gameLogic/camera.js` 的 `prepCamera` 都只在原生 stage 上启用；盟约没有 `multiRegion`，不会进入这些分支。
- **寻路 / 路线**：原生场的 `Grid` 是 36×55，`ai.js` / `fear.js` 的 flow-field tile key 必须用 `grid.cols`，不能再用盟约的 `COLS=21`；否则路线链指向别的格子，地面敌人会直线穿墙。路线本身由 `shared/act3Routes.js` 按 region 的蓝门锚点投影（红门 → 蓝门），只由原生 stage 数据触发。
  - 2026-12-01 修复：`server/match/board.js legalTiles()` 原来固定遍历盟约的 `FIELD`（9–12 × 2–10），规程原生 region 的部署矩形（如 4–43）会得到 **0 个合法格**，bot 买了棋子却永远放不下去；现在按 `map.field` 遍历。`server/sim/battle/spawns.js` 在原生场上把**落在墙上的投影 checkpoint 丢掉**（`compileRoute` 的可选 passable）；否则 escape 模板的 5×17 checkpoint 落到原生 arena 的墙上，`findPath` 退回 `ignoreObstacles`，地面敌人就直线穿墙。测试：`test/match/board.test.js`、`test/sim/pathing-native.test.js`、`test/versions/versions-match.test.js`。
- **取景 / 顶部条**：原生 region 较小（11×6），`render/app.js` 的 native 取景在同一镜头与俯角上放大到 `zoom 1.2`（盟约仍为 1）。顶部 `BONDS` 条（`screens/game.js` 的 `gm__bonds`）两种模式都显示：`d36c07b78` 曾在原生 stage 上隐藏它以避开空条，但 owner 2026-12-02 报告规程里已激活的盟约完全不可见，现恢复显示（它只是覆盖层，不影响放大后的取景）。
- **手牌 / 装备 / 临时整备区**：region 的 hand / temp 行是 row 0 / row 1（cols 0–9 / 4–8），不是盟约的 row 7 / 8。`render/drag.js` 的 `pieceTile` / `tileSlot` / `isLegal` / `dragStandTile` 都接受当前区域的 `stageGeometry`，`render/app.js` 的 `slotWorld` 与拖拽控制器用 `currentGeometry()`；`ui/equipRow.js` / `ui/underframe.js` 通过 `view.prepSlots()` 取当前行的位置；`ui/gameLogic/placement.js` 的 temp 目标也按区域几何判断。盟约传入的 geometry 仍是 19×21，行为不变。
- **场景**：每张规程地图的官方场景由 3 个 baked prefab（`<stageId>_sub_01` / `_sub_02` / `_sub_03`）在 `regions` 声明的原点处组合成 7 个实例（4 个单人角、2 个双人半场、1 个 boss 场）。`render/board3d/act3SceneTransforms.js` 负责实例、原点平移与区域可见性；`render/board3d/load.js` 的 `loadScenePack(assets, stageId, stage)` 组合 prefab；`render/board3d/scene.js` 用 `instanceRects` 只画与当前 `area` 相交的实例；`render/app.js` 调用时传入当前 stage。原生 stage 不会再加载升级前按 19×21 提交的同名单场景。
- **素材**：30 个 `<stageId>_sub_0n` 目录（约 79 MB）在 `public/assets/local/scene/`，组名写进 `data/local-assets.committed.json`；贴图继续共用 `scene/tex`。
- **官方特效 / 语音 / 立绘**：`test/render/vfx-act3-roster.test.js` 遍历规程 141 个可见干员：每个都在本地客户端 `public/assets/local/fx/index.json` 有 unit、攻击 / 技能 prefab 且文件齐全。规程新增干员的本地模型 / 头像 / 立绘 / 中文与日文战斗语音从本机客户端补齐（其中 8 个补了语音，盟约·辅助干员没有官方语音包）；`data/assets.json` 的 `audio.voice` / `audio.voiceJp` 与 `stats` 同步。`fx/<stem>` 的软贴图层按 `FX_OFFICIAL` 的“仅可归属的原地效果”规则生成，未列出的干员仍由 prefab 计划播放攻击 / 技能特效。
- **测试**：`test/render/board3d-scene.test.js` 覆盖 3 个 prefab 组合成 7 个实例、原点平移、光照图页与“旧单场景不加载”；`test/render/stage-regions.test.js` 锁定盟约不受影响。

### 规程 V3_1_1（序列Ⅰ·下篇，2026-12-02 更新）

官方 2026-12-02 的规程季中更新（客户端 2.8.01，数据 `26-11-27`）。主线的 `dev@7adea300b` 把它作为独立版本接入；本树以**我们自己的 V3_1 版本为主**，参考上游的 section / pin / 新内容清单构建。

- **注册与构建**：新增注册表项 `act3autochess@V3_1_1`（`shared/versions.js`，目录 `data/versions/act3autochess-v3_1_1/`，标签「规程·序列Ⅰ·下篇」）与 profile `tools/versions/act3autochess-v3_1_1.mjs`：section `AUTOCHESS.act3autochess.V3_1_1`，gamedata pin **`9a712102`**（Kengxxiao，2026-12-02，2.8.01），layout / tables / 经济沿用 V3_1。
- **数据**：16 个文件由 `build-data.mjs --version act3autochess@V3_1_1` 生成（chess / bonds 26 / bands 61 / enemies / stages / waves …）。12-02 的官方数据把 h07_08 / h08_04 的 `enemy_10196_ubba_2` 换成了 `enemy_1111_ucommd_2`（含 `maxHp: 24000` 的波次 override）；本版本用下面的专属原生波次输入保留新 spawn，因此两条模板不再丢敌人。可见非 DIY 干员期望值按版本区分（V3_1_1 = 142）。
- **原生地图 / 波次**：V3_1_1 的 profile 新增 `native: 'act3-native-v3_1_1'`，`build-data.mjs` 在规程版本下优先读取该目录的 `stages.json` / `waves.json`（未指定时仍是共享的 `act3-native`）。相对于共享的 V3_1 时代输入，2026-12-02 的差异是：4 张模板的 `enemy_10196_ubba_2` → `enemy_1111_ucommd_2`；10 张模板的巡逻路线（`enemy_9017_achunt(_2)` / `enemy_9037_aceel(_2)` / `enemy_2124_dyjsfg`）缩短，其中两处补 `rangeRadius: 0.8` 的 override；50 张模板的 `bgm` 改为官方新值；`m09` / `m12` 的 `weight` 50 → 10。共享 `act3-native` 不改，V3_1 完全隔离。
- **联网核对（2026-12-03）**：gamedata pin `9a712102` 的 HEAD 日期 / 客户端版本 / 数据版本与 profile 一致；主线 `dev@7adea300b` 的 section、pin 相同；`ver-caledo.js` / `ver-bdhkgt.js` 与主线 **git blob sha 完全相同**；构建规模与主线一致（chess 312 / 可见 284、enemies 342 同 id 集、stages 12、bonds 26、bands 61、backups 3、waves 50）；新干员与既有干员的数值差异方式与现有 V3_1 相同，属于本树的既有口径，不是 V3_1_1 引入。
- **内容**：新干员 镜匠 `char_4169_caledo`（tier1 本源铁卫）、截云 `char_4078_bdhkgt`（tier2 炮手）、诗怀雅 `char_308_swire`（tier3 教官）与 DIY 6★ 莫菲丝 `char_4152_morphs`；敌人 `enemy_1111_ucommd_2` / `enemy_1401_pogpro_2`。镜匠 / 截云的版本套件移植自上游（`ver-caledo.js` / `ver-bdhkgt.js`）；莫菲丝的 `ver-morphs.js` 已完成并进入 V3_1_1 的 `diy.ownedPool`；美术已抽。
- **素材**：本地客户端已更新到 `26-11-22` + 热更 `26-11-27`，2.8 的 bundle 变成 hash 后缀名（`char_x.<6hex>.ab`）。`extract.py --only plugin-art --char-art …` 抽了镜匠 / 截云 / 莫菲丝的头像、立绘、Front/Back Spine；`--only spine/enemy` / `--only enemy/icon` 抽了两个新敌人（图标 pack 用 glob 匹配 hash 名）；7 个新技能图标从 `spritepack/skill_icons_*.ab` 按 `skill_icon_` 前缀剥离后写入 `skill/<id>/<id>.png`。`data/local-assets.committed.json` 由 `committed-manifest.mjs` 重生成（802 组），gaps 审计两个版本均为 0。
- **golden**：`test/golden/act3autochess-v3_1_1/`（roster 102 / bonds 52 / fields 34 / matches 21 / standins 13 / diy 82），已按 12-02 的新 spawn / 路线 / weight 重算。
- **状态**：数据、golden、套件、素材、i18n 已完成；**尚未上线**（部署会新增一个官方版本入口与大包美术，需 owner 决定）。

### 规程敌人机制核对（PRTS，2026-11-18）

按 PRTS 敌人页核对 3 期新增敌人，本轮修正：

| 敌人 | PRTS 规则 | 之前 | 现在 |
|---|---|---|---|
| 假想敌：械 | 生命值首次低于 **50%**：击倒全部冲击之械并召唤两个，进入护甲形态（横坐标不同的伤害 -50%）；每次造成伤害在目标 3×3 内最近可通行地块召唤量变之械 | 20% 才触发、只召唤 1 个、无护甲、只落在目标格、2 s 节流 | 50% 触发、护甲 -50%、左右各一个；3×3 最近格；补【洪流攻势】每 25 s 四格召唤 |
| 矩兽 【非命】 | 生命值首次低于 **50%**：阻挡 +1、攻击 +50%、移速 200% | 40% | 50% |
| 矩兽 【兼爱】 | 退场时击倒场上敌人（**后兽除外**），对全体我方造成攻击力 **100%** 物理 | 击倒全部（含后兽），伤害 ×2 | 保留后兽，伤害 ×1 |
| 假想敌：茧 | 【淤困捕食】初始 15 s / 冷却 25 s；酸雨【悲惨之雨】只属于**隐秘核心**强化版 | 18 s 固定；50% 血就下酸雨（基础版也有） | 15 s 首发、25 s 冷却；酸雨只在 `_2` |
| 假想敌：鳍 | 【鳍盾】未被阻挡时物理/法术 -40%；被阻挡时转为【鳍刺】，下一次攻击 ×150%；【离子环波】初始/冷却 24 s、半径 1.5、攻击力 125% + 40% 神经 | 减伤 50%、被阻挡并受击才转、环波 12 s ×100% 半径 2 | 按 PRTS 全部修正 |
| 假想敌：影役 | 周围 1.8 内**干员**阻挡数 -1（不可叠加） | 光环作用在**敌人**身上 | 改为 `allyAura`，干员阻挡 -1 |
| 假想敌：镜波 | 折射；被击倒时向 1.2 内法抗最低的干员发射弹道，法抗 +10（可叠加、无限持续） | 未实现（只有通用折射） | 新增 `kitAcrefd` |
| 假想敌：镜眼 | 折射；受到法术伤害时使伤害来源攻速 -50，持续 3 s | 未实现 | 新增 `kitAcrefm` |

仍未对齐（已知、记录在案）：

- 械 / 茧的普通攻击是脚本化的（不走引擎的前摇/挥击动画）；伤害、索敌与触发沿用官方数值。
- 后兽的 `SummonBranchEnemy`：技能已接（CD 170 / 初始 5，仅第二形态），按关卡 `branches[branch_id]` 生成；`act3` 数据没有 `dyjsww_summon` 分支（后兽不在任何 act3 关卡），所以当前施放后不生成敌人。关卡数据补上 `branches` 即生效。
- 茧【淤困捕食】已改为每侧随机 2 个（普通 2/4，隐秘核心 3/6，按技能黑框）；普通攻击仍是每侧生命值最高的 3 个（PRTS）。
- 隐秘核心强化版（`_2`）已随主线补上酸雨、毒与跳跃/雷暴；仍以主线实现为准，未逐条复核其推演。

**2026-11-19 第二轮补全（管 / 弦 / 余音 / 铳 / 械 / 后兽）**：

| 单位 | PRTS 规则 | 之前 | 现在 |
|---|---|---|---|
| 假想敌：管 | 普通攻击为三连击，每击对目标 1.8 内所有我方造成 100% 法术（无视迷彩）；生命值 <50% 时获得 10% 物理/法术闪避；【裂管之奏】主范围 1.8，每个受影响单位 0.8 内再附加一次 25% 凋亡 | 普通攻击只触发一次余音的 10% 脉冲；无闪避；裂管之奏主范围取 0.8 | 按 PRTS：三连击、闪避、1.8 + 0.8 凋亡 |
| 假想敌：弦 | 普通攻击以目标为中心 3.0 范围 100% 法术；【断弦之奏】3.0 范围 + 25% 凋亡并转为暗色 | 普通攻击只触发余音脉冲；技能范围取 1.6 | 按 PRTS |
| “余音” | 受击回复 SP，满 12 时全场所有余音一同【合奏】并清空所有 SP；【暗色的喟叹】移速 +20% | 单个余音每 5 s 自动合奏；暗色移速 ×0.8 | 按 PRTS（合奏由受击充能、全体触发） |
| 假想敌：铳 | 死亡时强制击杀全场其他铳 / 碎铳之簧；冲锋目标退场后停止追踪且不算到达；【盲信之誓】多条锁链伤害不叠加；每次攻击前判定，首次攻击至少 1 层攻速 | 无死亡联动；追固定坐标；锁链叠加；首击 0 层 | 按 PRTS |
| 假想敌：械 | 【洪流攻势】左右半场各选阻挡最高者，各自上/右/下/左四格召唤量变之械（不可通行则跳过）；命中召唤落在目标 3×3 最近的空格；护甲形态下无来源伤害也 -50% | 单体目标重复召唤、落在同一格；召唤在目标格；无来源伤害不减 | 按 PRTS |
| 后兽 | 【不争】扣 50 生命后强制撤退全场干员，0.2 s 后击杀自身；【并济】锁定 3 行内最近干员，1.5 范围；【时移】同向敌人移速 +200% | 只扣生命并立即退场；并济 1 行 / 1.25；+100% | 按 PRTS |

- [x] **古雕伥 / 亢角兽（2026-11-19 接上）**：`trap_258_rgcssm` 是客户端 `character_table.json` 的**装置**（40 000 HP / 200 DEF / 30 RES / 嘲讽 -1 / 阻挡 0），不在 act3 的 `enemies.json` 里；按 `server/sim/content/traps.js` 用内联 def 生成（不写进版本表，避免污染 343 个敌人的计数）。已接：四格光环（外部物理/法术 -75%、内部 +50 攻速 / +50% 移速 / 【无视雕伥减伤】）、后兽【并济】在目标 8 格随机可通行地块部署 1 级古雕伥、【无为】进入第二形态时激活全场古雕伥、激活后每 **20 s** 吐一只 **亢角兽**（`enemy_1303_mhshep_2`，内联 def，休憩→受击临战）。伤害管线的「古雕伥交叉区」判定在 `sim/damage.js`，用 `battle.trapZones` 的格子集合，不叠加。
- [x] **古雕伥闭嘴（2026-11-19 接上）**：玩家的反制——战斗 HUD 在场上存在**已激活**古雕伥、且 DP ≥ 20 时显示「古雕伥 · 闭嘴 20」按钮；点击走 `Battle.closeTrap`（`server/sim/battle/traps.js` → `content/traps.js`），扣 20 DP、闭嘴 150 s（期间不吐怪），结束时**立刻吐一只**再恢复 20 s 循环；每场每座限一次（技能 SP 不自然回复）。快照 `snap.traps` 带 `[id, active, closed, used]`，`snapHud` 转给 HUD；仅本地战场可操作（观战/队友战场不显示按钮）。20 / 150 / 一次都取自客户端 `sktok_rgcssm` 黑框。
- [x] **古雕伥 / 亢角兽 模型（2026-11-20）**：从本地客户端抽出并接上——`trap_258_rgcssm` 在 `pkgrps/btl_pfb_tokens_4.ab`（装置 Spine，3 文件），写到 `public/assets/local/spine/enemy/trap_258_rgcssm/`；`enemy_1303_mhshep_2` 在 `refs/arts/enm_art_12.ab`（3 文件 + 图标），写到 `public/assets/local/spine/enemy/enemy_1303_mhshep_2/`。`data/assets.json` 的 `enemies[...].spineLocal` 已生成，`fetch-assets.mjs` 的 `INLINE_DEF_UNITS` 保证以后重生成时不会丢；两者的 Spine 解析由 `test/local-spine-roles` / `versions-assets` 覆盖。古雕伥没有单位头像/立绘/装置图标（`charavatars`、`charportraits`、`ahub_enemy_icons`、物品图标、307 个 `arts/ui` 都没有），唯一 UI 图是闭嘴技能图标 `skill_icon_sktok_rgcssm`（`spritepack/skill_icons_3.ab`），已落到 `public/assets/enemy/icon/trap_258_rgcssm.png` 并作为 `enemies.trap_258_rgcssm.icon` 写进清单。
- 说明：古雕伥天赋 `TriggerSummon` 的黑框写 `interval: 15`，闭嘴技能黑框写 `talent@interval: 20`；按 PRTS 描述与技能黑框取 **20 s**（15 视为未使用的默认值）。

> 规程 boss 主体（械 / 冲击之械 / 量变之械 / 茧 / 淤困之茧 / 鳍 / 矩兽 / 后兽）已改为移植主线
> `server/sim/content/regulation-bosses.js`（原样拷贝 + 三处本地适配：`loseHp`、护甲/减伤只作用于物理与法术、
> 兼爱伤害按 PRTS 100%），本仓库只在其上补了“械全场普攻”“茧按左右半场分组”两个 PRTS 差异。

**素材**：这些 boss 的 Spine 模型两仓库本来就有；官方特效 prefab / 贴图 / 网格原本缺失，2026-11-18 已从主线
`public/assets/local/fx/**` 拷贝全部缺项（1301 个文件，约 20 MB），并把主线 `data/local-fx.json` 作为本机特效索引
（该文件按设计不进 git）。特效能否播放还取决于本仓库 `public/js/render/fx/official.js` 的「sim 事件 → prefab」
映射表，见下方待办。

### 规程普通敌人核对（PRTS，2026-11-18 第一批）

3 期独有普通/精英敌人 89 个，其中 57 个没有手写 kit、走 `enemies/procedural.js`。逐个核对 PRTS 能力条与官方
blackboard 后，先处理了这几类：

| 敌人 | PRTS | 之前 | 现在 |
|---|---|---|---|
| 冰爆源石虫·α | 死亡爆炸半径 0.65、攻击力 100% 物理 + 寒冷 10 s | `boom.*` 小写组未被识别，误用普通源石虫的 kit | 识别 `boom` 组与 `boom.freeze`，按 0.65 半径爆 + 寒冷 |
| 开天汽水瓶 | 飞行单位，逐渐流失生命并加速 | 无 kit | `kitNscola`（每 0.5 s 扣 120 血、移速 +0.3，25 s 上限） |
| 遮天面包机 | 飞行单位，未被阻挡时持续对周围溅射 | 无 kit | `kitNsbomb`（2.5 s、半径 1、攻击力 200%） |

**顺带修了一个通用问题**：`procedural.js` 的“同签名复用”原来只比天赋组名（`boom`），不同敌人会共用错 kit；现在
同时比较 blackboard 的键集合，33 个“签名复用”降到 15 个，其余改走各自的数据驱动的通用处理。

待办（已核对、未实现）：

- [x] 萨卡兹子裔链术师 / 组长：攻击带 30% **凋亡损伤**，在 4 个目标间跳跃（每次 ×0.85）；首次倒下重生为**大君之赐**
- [x] 萨卡兹子裔轰击者 / 毁击者：延时炮弹（半径 1.1）范围物理；首次倒下重生为**大君之触**
- [x] 残党乐团管乐家 / 巫王乐团管乐家：未被阻挡时攻击力增长、攻击后清零；沉郁变奏下攻击眩晕
- [x] 萨卡兹骸骨卫士长（`BmbcarBuff` + `Summon`）、注能魂灵法骸、蕴核饲育者、变异巨岩蛛等
      —— 2026-11-18 直接移植主线 `server/sim/content/enemies/regulation.js`（共 35 个 kit），本仓库原有的
      20 个手写 kit 保留在 `regulation-extra.js`（合并后按 key 取并集，主线优先）
- [x] **狂暴凶豕兽**（`enemy_1309_mhboar_2`，`enemies/regulation-extra.js kitMhboar`）：占用 2 阻挡（`blockWeight` 2）；每 0.1 s 检测，未受阻且未被阻挡时开始冲撞；0.5 碰撞光环只选低地单位，每次冲撞每单位受一次 当前移速×800 物理；开始 3 s 后每 0.333 s +33.3% 移速（最多 35 层，停止解除）；第一次普攻追加 当前移速×600，造成后停止；晕眩/冻结/浮空/束缚停止并重置。
- [x] **恶尘源石虫**（`enemy_1424_lrboom`，`kitLrboom`）：死亡 1 s 后半径 1.3、攻击力 350%、来源无效的物理爆炸；与活性源石风暴距离 ≤ 其半径 + 0.3 时立刻死亡并给风暴 +1 层增幅（可沉默）；其他死亡生成源石污染区（可沉默；act3 无十四章控制器，区域按 0 伤害标记）。

### 规程新增干员核对（2026-11-18，两遍过完）

3 期独有干员 15 名（其余 31 条 chess 记录是金色版本与 12 个「甄选干员」DIY 槽位）：

`瑰盐` `真理` `铸铁` `星源` `安哲拉` `凯瑟琳` `盟约·辅助干员` `风丸` `至简` `奥尔佳` `青枳` `寒檀` `焰尾` `冻河` `阿米娅(医疗)`

- 每名都有手写 kit（`server/sim/content/kits/ops/`，按 charId 键），没有落到通用兜底。
- 第一遍对照官方 `chess.json` 的天赋/技能描述（与 PRTS 同源）逐条读 kit：**焰尾**（S1 闪避下次物理、S2 双段 180% + 0.5 s 眩晕 + 友方 40% 物理闪避、S3 逐点回费 / +45% 攻击 / 阻挡 +1 / 60% 双闪、天赋「前锋剑术」二连击打所有阻挡）与 **安哲拉**（天赋按队伍深海猎人 +12 攻速、S2 停手血线 / 移速 -20%）数值与机制一致。
- 4 处 `[ASSUMED]` 的收尾（2026-11-18）：
  - [x] 安哲拉：`编入队伍` = **已部署**的干员（天赋是光环，整备区不在场）；目标全部低于半血时停手、没有兜底目标（PRTS「普通攻击不再以生命值低于50%的敌人为目标」）。
  - [ ] 寒檀：S2 冰锥从攻击到落下的时间（客户端 start 预制体是 8 s 的冰场，不是冰锥；没有别的数据可对，仍按 0.3 s 视觉值）。
  - [x] 风丸：`替身` 存活时长 = 技能持续（数据 20 s；`onEnd` 撤退替身）。
  - [x] 盟约·辅助干员：三种损伤按 PRTS「攻击同时附带…」在同一次伤害上同时施加。

- [x] 其余 13 名干员逐条复核（2026-11-18 第二遍，全部 15 名看完）。发现并修正的**实际缺口**：

  | 干员 | 问题 | 处理 |
  |---|---|---|
  | 真理 | S2「攻击范围扩大」没接技能 `rangeGrid`（棋盘仍是本体 12 格） | `ver-glassb.js` 用 `targeting.rangeGrid`（实测 12 → 21 格） |
  | 铸铁 | S2「攻击距离缩短」没接 `rangeGrid`（数据为 `[[0,0]]`） | `ver-sidero.js` 用 `targeting.rangeGrid` |
  | 奥尔佳 | S2「攻击距离延长」没接 `rangeGrid`；「天赋效果提升至1.4倍」没实现；「优先攻击攻击力最高的精英/领袖」没实现 | `ver-alga.js`：`targeting.rangeGrid`、S2 期间天赋光环 ×`talent_scale`、`beforeAttack` 把范围内最高攻精英/领袖换到首位（阻挡目标仍优先） |
  | 冻河 | S3「范围内技力比例最高的另一名干员」错用全场 `alliesFor` | `op-tocka.js` 改用 `alliesInGrid`，并只选干员（`kind === 'op'`） |
  | 瑰盐 | S1 没有手写 spec（当前记录选 S2，但换技能会掉通用兜底） | `chess_char_4_08-rosesa.js` 补 S1（下次治疗 150% 攻击力） |
  | 寒檀 / 焰尾 / 凯瑟琳 | kit 注释里的旧数值（15% / 22% / 11%） | 校正为 18% / 25% / 8% |

  其余 10 名逐条对照官方黑框与 kit 数值/机制，一致：瑰盐 T0/S2、星源 T0/S1/S2、安哲拉 T0/S1/S2（含 `lowestDef` 索敌）、凯瑟琳 T0/S1/S2（装置 6%/s 在 `tokens.js`）、盟约·辅助 T0/S1、风丸 T0/S1/S2、至简 T0/S1/S2、青枳 T0/S1/S2、焰尾 T0/S1/S2/S3、阿米娅 T0/S1/S2。

- 规程 golden 已归因后重算：默认 golden 只有 `diy` 变（冻河 S3 的目标范围）；规程为 `roster` / `bonds` / `fields` / `matches`。
- [x] 官方 prefab 列表（2026-11-18）：本机 `public/assets/local/fx/index.json` 已与上游官方索引合并（本树 5111 + 主线 405 = **5516** 个 prefab，与 `fx/prefabs/` 文件一一对应）；`data/local-fx.json`（gitignore，本机）由合并后的索引重建（11011 项：5516 prefab / 3950 贴图 / 1495 网格），`test/tools/local-extract-fx.test.js` 34/34。主线索引里 `enemy_9027_acfnca` 的 `HitPoint` 在脚底（y=-0.78），当时去掉了该点；2026-11-18 已查清并补回（见下方待办同名条目）。
- [x] **官方特效映射表**（2026-11-18）：新增 `public/js/render/vfx/regulation-fx.js`，与 `render/vfx/skills.js` 的 `FX_BINDINGS` / `FX_COVER` / `ENEMY_FX_BINDINGS` 合并。覆盖 械 / 冲击之械 / 后兽 / 茧 / 鳍 / 链术师 / 轰击者 / 15 名新增干员：
  - `REGULATION_FX_ROSTER`：这 8 类敌人（含 `_2`）在官方索引里实际使用的 prefab 键（普通攻击 / 技能 / 天赋 / 投射物），由 `test/render/vfx-regulation.test.js` 对着提交的 `fx/index.json` 钉住；
  - `REGULATION_FX_BINDINGS`：后兽的 `phase[form2]` 计时器切形态不是 `castSlot`，绑到官方切换片段 `enemy_dyjsww_die_01`；
  - `REGULATION_SKILL_BINDINGS`：风丸 S2 召唤 `<替身>` 绑到 `kazema_skill_02_start`（token 没有 `startEffect`，技能计划也没有 start 行）；
  - `REGULATION_FX_COVER`：瑰盐 S2 `saltWard`、凯瑟琳 S2 `overclock`、焰尾 S1/S2 `dp`、S2 `aoe`、S3 `flame` —— 这些技能的计划已经播放官方 loop / start，程序化提示不再重复。
  - 其余单位（械 / 冲击之械 / 茧 / 鳍 / 链术师 / 轰击者 / 大多数新增干员）的普通攻击、技能、天赋已经由索引计划自动播放，不需要额外表项。

### 新增干员素材与官方特效核对（2026-11-18 晚）

- **8 名版本干员在本机根本没有模型 / 头像 / 立绘**：瑰盐、凯瑟琳、盟约·辅助干员、风丸、至简、寒檀、焰尾、冻河。它们的 charpack 只在 11-13 的热更包里（安装包是 10-20），`data/assets.json` 又没有版本干员的 charpack 表，所以画面里是回退形态。用
  `extract.py --only plugin-art --char-art <ids>` 从 `.cache/client-bundles/26-10-20…+26-11-13…` 抽出
  `spine/char/<id>/{front,back}`（各 3 个文件）+ `char/avatar/<id>` + `char/portrait/<id>`。fx-viewer 里
  `modelInfo()` 为 `loaded: true, bones: true`，瑰盐截图正常；另 7 名同批抽出。
- **官方特效本来就接线了**：15 名干员的 **30 个技能位**逐个在 `dev/fx-viewer.html?skilldemo=<charId>&sid=<skillId>` 里跑
  （`liveKeys()` 采样 4.6 s），**每一个都播出了官方 prefab**，例如 寒檀 S2 → `sntlla_skill_02_buff_01` / `_buff_02_right`、
  冻河 S3 → 7 个 `tocka_skill_03_*`、焰尾 S2 → `flamtl_skill_02_start_01/02` + `_range_01` + `_hit_01`。
- **「索引里有、demo 里没看到」的 key 全部复核过**，三类结论：
  1. **demo 参数问题，不是缺**：星源 S1、至简 S2 的投射物 key（`halo_skill_01_hit/_trail`、`malist_skill_hit/_hit_2/_trail`）
     只是 `skilldemo` 默认按近战（`kind=none`）跑；带 `&kind=bolt` 后全部播出。奥尔佳 S1 的 `hit_2` 同样要 `&hits=2`
     （`MultiHitUberEffectEmitter` 的第二个命中组）。
  2. **已补绑定**：寒檀 S2 的官方冰场 `sntlla_skill_02_start_01`（`projectile_chr_sntlla_s2` 的 `_effectsWhenReached`）
     → kit 的 `iceSpike` 落点；冻河 S1 的两个标记 loop `tocka_skill_01_buff_02` / `_buff_01`
     （`EmptyAnimatedAbility._activeBuffs on: targets`）→ kit 的 `mark`；冻河 S2 的 `tocka_skill_02_hit_01`（投射物命中）
     + `tocka_skill_02_buff_02`（`CreateBuffAllowAll` 的 loop）→ kit 新增的 `allyMark`（S2 落在友军身上的那个标记）。
     另修了 **后兽 4 个键的大小写**：索引里键是小写（`enemy_dyjsww_c1_*`），但单位计划里抄的是节点原名
     `enemy_dyjsww_C1_*`，查表必然 miss、这几条永远不会播 —— 已在 `index.json` 改成小写，并加守卫测试
     （`vfx-regulation`：规程单位的引用不允许「只差大小写」）。提取器重抽仍会写出原名，记在待办里。
  3. **仍按设计不播**（记录在案，不硬绑）：至简 S2 的 `malist_skill_2_buff` / `_buff_weapon` 是 `eff_cond` 条件 buff，
     奥尔佳 S1 的 `start_02` / `start_03` 是 `MultiHitUberEffectEmitter` 的多段施放（计划只放第一段）。
- **fx-viewer 只跑渲染侧**：kit 自己 `battle.fx(...)` 的（`iceSpike` / `saltWard` / `overclock` / `mark` / `allyMark` …）
  在里面根本不会触发，只能在 sim（沙盒 / 真实对局）里验；渲染侧的绑定由 `test/render/vfx-regulation.test.js` 钉住。
  冻河 S2 的 `allyMark` 改了 sim 的事件流，golden 已归因（只动 `events.fx` 与 `fx.allyMark` 两个字段）后重算。

### 大厅的版本切换与规程季界面（2026-11-18）

- **切换器**：`public/js/ui/versionChip.js`，放在大厅（hub）顶栏 `.topbar__right` 的第一位（登录/注册左边）。它只列出
  `welcome.versions`（`store.versions`，服务器 `SP_VERSIONS=all` 才有两项）；当前项 = 本机偏好
  （`sp.pref.lobby.version`）→ 服务器默认。选中即写入偏好并 `location.reload()` —— `versions.js` 的 `hubVersion()`
  在启动时决定大厅的数据集与季外观（与主线 `ui/versionPicker.js` 的 chip 同一职责；主线是热切，本树走重载，保持一条加载路径）。
  只启用一个版本时显示为静态标签。
- **规程的季外观**：`public/js/ui/regulationBackdrop.js` —— `.lobby-hub[data-season="act3autochess"]` 下用官方赛季背景
  （`ui/season/act3autochess/entry/sprites/bkg_season_on` / `bg_season_on` / `bg_front_season_on`，本机客户端已抽出）
  叠加绘制的放射光（120 s 旋转，`prefers-reduced-motion` 下静止）与扫描线，中央标题改为「卫戍协议：规程」。
  背景层来自主线 `ui/regulationBackdrop.js`；它的开场影片（`ui/regulationFilm.js` + `RegulationStill`）**暂未移植**，
  所以标题页仍用这套图层而不是影片最后一帧。
- **专属音乐**：`audio.js` 的 `hubLobbyKey(track, version)` —— 玩家自己选的大厅音乐优先，否则用大厅版本的季主题曲
  （`VERSION_BGM['act3autochess@V3_1'].theme = m_sys_act3autochess`，Kernel Overflow）；音乐包缺失时
  `resolveBgm` 回退到提交的 `lobby` 轨，未开音乐包的部署也能播。
- 样式在 `public/css/screens/hub.css`（`.hub-reg*`、`.ver-chip*`、`.ver-pick*`；字号走 `--ui-unit` 约定）。
- **开场动画**：`public/js/ui/regulationFilm.js` —— 规程的大厅第一次出现时播客户端的赛季入场
  （`panel_act3autochess_on_entry` + `autochess_entry_season_on` 3.17 s，卡片闪烁用 `autochess_season_on_entry_loop`），
  播完淡出到大厅；每会话一次（`sessionStorage`）。属主线 `ui/regulationFilm.js` 的移植，但**自带一个小播放器**
  并复用本 fork 已有的 prefab 引擎（`public/js/ui/prefab/{layout,anim,player,view}.js`，规程 film 正在使用）：RectTransform 的
  anchors/pivot/sizeDelta/anchoredPosition、Unity AnimationCurve（三次 Hermite，无限斜率按住左键值）、图片用 CSS 背景。
  不支持 layout group / 文本 / 九宫格（这套开场不靠它们）。rAF 驱动，所以**标签页必须在前台**才会播。
- **内容跟着版本走**：`content.js` 的 `sync()` 在大厅（没有房间时）用 `hubVersion()` 取大厅版本，把该版本的**数据整集**
  铺到 `data`（`loadVersionSet` + `data.setContent`，服务端 `welcome.versions[].cs`），所以干员调配 / S.W.E.E.P. 报告 /
  图鉴读到的就是规程的名册与数值（规程 310 条 chess，含冻河等版本干员；默认盟约 306 条）。房间里仍以**房间版本**为准；
  插件预览集（`ui.previewCs`）在大厅优先于版本集，和以前一样。


**镜波修正**：主线把「被击倒后使周围法抗最低的**敌人**法抗 +10」理解为对**敌方单位**生效（`reg:res`），
本仓库此前误加到我方干员身上，现改用主线实现；镜眼（受到法术伤害使来源攻速 -50）同样改用主线版本。


### AlphaArk 经济策略接入（2026-12-20）

- 参考 AlphaArk（GPL-3.0-or-later，权重 CC BY-NC 4.0，外部权重不入库；署名见 `THIRD-PARTY-NOTICES.md`）接入规程 V3_1_1 单人 20 模式：`server/match/botAlphaArk.js` 的异步工厂 `makeAlphaArkBot` 不在静态 `BOT_STRATEGIES` 注册表里，由 `tools/botbench.mjs --bot alpha-ark --version act3autochess@V3_1_1 --mode-id mode_single_20` 或 `Match` 的 `botStrategy` 对象启用。
- 纯 JS 推理与查表文件放在 `server/ai/alphaark/econ/`；纯规则辅助在 `shared/itemRules.js`、`shared/diyBring.js`。仅由规程 V3_1_1 数据与模式触发，不改默认盟约数据/黄金结果。
- 本 fork 兼容钩子：`gamedata.js` 的 `diyBringLimits` / `equipSlots`，`player/pieces.js` 的 `handSlot` / `itemCards` / `sellPriceOf`，`player/diy.js` 的 `setDiy(..., { allowBot })`；选组、选择自编在适配器内按本 fork 的 `coreBondGroups` / `CUSTOM_CHECK` 流程结算。`cands.mjs` 的候选生成与连线落位按 `ps.deployMap()` 的原生 36×55 多区域坐标取范围；地图特征在原生地图行格式尚未对齐前由适配器置为未知（零特征）。
- **房间自动接入与三版本模型（2026-12-27）**：`server/match/botAlphaArk.js` 新增按官方版本选择对齐模型（`training/models/aligned/act2autochess`、`act3autochess-v3_1`、`act3autochess-v3_1_1`，外部权重不入库）、`prepareAlphaArkBot` / `alphaArkForData` / `attachAlphaArkToMatch` 与 `SP_ALPHAARK_AUTO` 开关。默认主进程加载盟约 act2 模型，V3_1 / V3_1_1 的版本 match host 各自加载本版本模型；`lobby.js` 与 `host/entry.js` 把 `alpha-ark` 策略挂到房间 AI 座位并逐个调用 `setup(m, ps)`；权重缺失或加载失败自动回退 legacy。V3_1 使用 `server/ai/alphaark/econ/versions/v3_1` 本地化表并按该版本数据过滤 DIY 池（与训练侧 `stageDiyPool` 一致）。测试：`test/match/alphaark-adapter.test.js`、`test/versions/versions-host.test.js`、`test/server/bot-strategy-startup.test.js`。
- **原生 36×55 地图进攻/阻挡修复（2026-12-27）**：引擎 tile key 跨度原为旧版 19×21（`ROWS=19, COLS=21`），在规程原生 36×55 多区域地图上截断了第 20 列之后的射程键与阻挡扫描，导致 V3_1 / V3_1_1 的右侧区域、联防中央区域和首领/隐秘核心区域里的干员不攻击、不阻挡（盟约 act2 为 19×21 不受影响）。现 `server/sim/constants.js` 的引擎键跨度改为最大地图 36×55，`grid.js` 的网格宽高仍按关卡实际尺寸（旧 19×21 / 原生 36×55），并同步修正 `board.js` / `finalAssault.js` / `players.js` 的旧版镜像列宽和 `regulation-bosses.js` 的边界判定；新增回归测试 `test/sim/pathing-native.test.js`（第 20 列右侧阻挡并攻击）。
- 训练与评估沿用 AlphaArk 的 Rust `sh_env` + Python PPO 链（本机 `D:\DOTK\alpha-ark`，数据为上游补丁版 V3_1_1，和本 fork 的原生多区域数据仍有差异）；fork 侧效果用 `botbench` 对照。
- **分叉版自建训练链路（2026-12-20）**：`training/tools/fork-data.mjs` + `training/tools/fork-training.mjs` 在暂存副本里把本 fork 规程 V3_1_1 原生 36×55 多区域 `stages`/`waves` 转换为标准 19×21 布局与标准波次（`sub_01`/`sub_02`/`sub_03` 图块拼合、部署格/装置/地图字符重映射、波次模板偏移、数字 motion 转字符串、`groundPaths` 重算；不改 `data/`），用暂存仓里的本 fork 服务端代码生成 `tables`/`diy`/`simdata`，并把 fork 独有的 `chess_char_1027_greyy2_a` / `chess_char_4231_clemnt_a` 映射为 Rust 已实现的 `char_1027_greyy2` / `char_4231_clemnt`，丢弃 Rust 未实现的 4 个副职业、5 个 token kit 与 11 个敌人 kit 标志。命令 `node training/tools/fork-training.mjs prepare|smoke|eval|train`，默认产物在 `<alphaark>/.runs/fork-v3_1_1`（`--out` / `ALPHAARK_FORK_OUT` 可覆盖），`ALPHAARK_ROOT` / `ALPHAARK_PYTHON` 可选。fork 暂存数据 smoke 1 局 0 错误。环境保真修正：`SH_ENEMY_BUFFS` 留空让 Rust `sh_env` 读 fork `config.json` 的 `mode_single_20.enemyScale`（不套用 AlphaArk 官方实机增益表）；`SH_HC_BRANCH` 只在 `eval` 全六分支时设置，训练保持单隐藏核心；`SH_REAL_FIXES='all,-bossclock,-poolextra'` 保留 fork 的 2× Boss 倒计时与 500000 血池（不叠加 +1%）。修正后 100 局基线（种子 9700000 贪心）FA 94.0%、隐藏核心到达 78.0%、隐藏核心通过 73.0%、阵亡 1.0%、均伤 189.6、0 错误、约 21s（原用实机增益表时为 77.0/64.0/54.0、阵亡 17.0%、均伤 167.9）。自 `econ-v0.3.1.pt` 起 14 轮×128 局 CPU PPO（先 8 轮，后以修正环境续训 6 轮，约 15.6 分钟，0 rollout 错误，产物 `D:/DOTK/alpha-ark/runs/fork-v3_1_1/runs/ppo-local-02/cur`）：种子 9700000 为 FA 91.0%/隐藏核心到达 83.0%/通过 77.0%/阵亡 1.0%/均伤 192.9；种子 9200000 为 FA 95.0%/到达 84.0%/通过 76.0%/阵亡 0/均伤 184.4（基线 95.0/70.0/68.0、阵亡 0、均伤 182.3），隐藏核心阶段提升；不改默认盟约数据/黄金结果。
- **本地化与 GPU 训练（2026-12-21）**：`SH_LOADOUT` 改用本仓 vendored `server/ai/alphaark/econ/versions/v3_1_1/loadout.json`；暂存仓生成 `generated/diy_pool.json`，`stageDiyPool` 从 fork 三选池滤掉 AlphaArk Rust 未实现 kit 的 `char_1035_wisdel`（保留 2 项），消除本地化后 38-40 局 `operator kit char_1035_wisdel` 崩溃；训练默认启用官方课程（`SH_HC_BRANCH='random:2'`、`SH_STAGE_W='m09:5,m12:5,m04:2'`、`SH_ETYPE_W='REBORN:3,FLY:2,TIMES:2,INVISIBLE:1.5'`、`SH_ITEM_W='chess_item_5_03_e_a:3'`、`ECON_TRAIN_ONLY`），`eval` 剥离课程并恢复全六隐藏核心；有 CUDA 时默认 `ECON_GPU_ROLL=1`/`ECON_BF16=1`。本机 RTX 4060（torch 2.14.1+cu130）续训 8 轮×256 局共 30 轮（约 6 分钟，0 rollout 错误，GPU 更新 5-6s/轮）：种子 9700000 由 0.94/0.78/0.73、阵亡 0.01、均伤 189.6 → 0.95/0.83/0.75、阵亡 0.01、均伤 183.5；种子 9200000 由 0.95/0.70/0.68、阵亡 0、均伤 182.3 → 0.93/0.90/0.81、阵亡 0.01、均伤 188.3（隐藏核心到达/通过继续提升，FA 基本持平）；不改默认盟约数据/黄金结果。
- **训练栈内置、奖励与插件边界（2026-12-21）**：AlphaArk 训练栈（Rust `engine/src` + `engine/tools`、`training/econ` 含 `versions/v3_1_1`、`training/train`、LICENSE/NOTICE/env.sh 等）vendored 到本仓 `training/`（代码 GPL-3.0-or-later，说明见 `training/README.md`）；模型权重 `econ-v0.3.1*` / `placement-v0.2.0*`（CC BY-NC 4.0）与 `engine/target`、`.runs`、`data` 不入库。`training/tools/fork-training.mjs` 默认使用内置根目录，奖励默认采用 fork 记录配置 `FORK_REWARD`（`ECON_REAL_SURV=3`、`ECON_REAL_FA=15`、`ECON_REAL_HC=15`、线性时间奖励 `ECON_REAL_TB_FA/HC=0.5`，环境变量可覆盖）；运行环境写入 `ALPHAARK_PROFILE=vanilla:act3autochess@V3_1_1`，对带插件内容集的 `--content-set` / `--cs` / `--keel` / `--plugin` 明确抛出 `PLUGIN_UNSUPPORTED_FOR_RUST`（当前 Rust 训练环境仅覆盖 vanilla V3_1_1，插件 profile 需另建内容集暂存、vocab/规则映射与能力清单）。同时修复本 fork JS 对规程波次数字 motion 的处理：新增 `shared/waveMotion.js`（0=WALK、1=FLY、2=E_NUM），统一 `normalizeRoute` / `routeByMotion` / `groundPaths` / `battle/tiles` / `studio/console` / `bot.js`，并以 `test/sim/wave-motion.test.js` 校验。内置栈与新奖励 16 轮×256 局 RTX 4060 GPU PPO（约 11.9 分钟，0 错误，产物 `training/.runs/fork-v3_1_1/runs/ppo-local-04/cur`）：种子 9700000 由基线 0.94/0.78/0.73、阵亡 0.01、均伤 189.6 → 0.93/0.81/0.71、阵亡 0.02、均伤 211.9；种子 9200000 由 0.95/0.70/0.68、阵亡 0、均伤 182.3 → 0.96/0.84/0.74、阵亡 0、均伤 232.9（隐藏核心到达与均伤提升，种子 9200000 隐藏核心通过 +6 点）；不改默认盟约数据/黄金结果。GPU 优先默认（2026-12-21 调整）：训练环境默认 `ECON_OVERLAP=1`、`ECON_EPOCHS=3`、`ECON_UPD_FRAC=0.5`、`ECON_GPU_ROLL=1`、`ECON_BF16=1`，`train` 默认 12 轮 × 512 局（`--iters/--games/--jobs` 可覆盖），让 CUDA 更新与下一轮 CPU rollout 重叠并提高每次 rollout 的梯度利用率。按该策略续训 8 轮×512 局（local-04 共 24 轮，约 10.7 分钟，0 错误）后：种子 9700000 0.94/0.87/0.75、阵亡 0.01、均伤 226.3；种子 9200000 0.97/0.90/0.82、阵亡 0.01、均伤 250.7（相对基线的隐藏核心到达 +9/+20、通过 +2/+14 点，均伤 +19%/+38%）；不改默认盟约数据/黄金结果。
- **后续方向（2026-12-21 记录）**：后续针对本项目 bot 做专门训练——以本 fork 的规程 V3_1_1 数据与规则为准，用 `training/tools/fork-training.mjs prepare|smoke|eval|train` 在 fork 暂存环境做长程、更大批量的专门 PPO 训练与评估（保持 `SH_ENEMY_BUFFS=''`、`SH_REAL_FIXES='all,-bossclock,-poolextra'`，`SH_HC_BRANCH` 仅评估启用）；评测同时用 fork `eval` 与 `botbench --bot alpha-ark --version act3autochess@V3_1_1 --mode-id mode_single_20`；优先补齐暂存归一化缺口（kitKey 别名、副职业/token kit/敌人 kit 支持），并推进站位生成器在 fork 数据上的细调与插件内容集档位。
- **四个重点问题收口（2026-12-21）**：①`fork-training.mjs placement` 接入 GPU 站位 RL（vendored `rl_gen.py`，Windows 使用 `--tmp` + `sys.executable` 导出）；②`trainingPlugins` 支持 data-only 内容插件在 V3_1_1 扁平 base 上合成（`prts-kaltsit` prepare/smoke 通过；`prts-source-code` 仍引用盟约 `act1autochess_h07_01*` 被拒），脚本/未知插件报 `PLUGIN_UNSUPPORTED_FOR_RUST`；③Rust 引擎补齐维什戴尔、两个 fork 定制 kit（`chess_char_1027_greyy2_a`/`chess_char_4231_clemnt_a`）、11 个敌人 kit、5 个 token kit、4 个副职业，暂存删除所有过滤/别名改写，完整 3 项 DIY 池可用（smoke `errors=0`、`diy5=2`）；④新增 `shared/alphaarkStandardView.js` 为 `botAlphaArk` 提供原生 36×55 与标准 19×21 双向视图，服务端地图特征与站位 sidecar 坐标对齐（`mapFeatUnknown=false`、sidecar 计划回映原生），不改默认盟约数据/黄金结果。

- **三版本训练（2026-12-21；2026-12-22 更新）**：`training/tools/fork-training.mjs` 支持 `--version`；V3_1_1 新 GPU 模型 0.94/0.84/0.77（均伤 182.0）与 0.95/0.88/0.83（均伤 195.7），最佳仍为 `ppo-local-02/cur`（0.94/0.87/0.75、均伤 226.3 与 0.97/0.90/0.82、均伤 250.7）。V3_1 启用 2 项 DIY 池与 V3_1 标记 placement genrs（`placement-v0.2.0.pt` 重导出；rl_gen 保留 lptab/sumids），本地化 24×512 PPO `ppo-fork-v3_1c/cur`：种子 9700000 0.8511/0.45/0.35、阵亡 0.08、均伤 49.8；种子 9200000 0.8893/0.47/0.37、阵亡 0.06、均伤 49.3。盟约新增移植 46/51 旧 kitKey（batch_f/）、炮台/驻军/副职业与盟约专用本地化 tables（`ECON_TABLES_DIR` → `training/trainer/econ/versions/act2autochess/`）；保留 600/612 干员、44 炮台、3 敌人 kit、全部驻军；0 错误，24×256 PPO `ppo-fork-act2d/cur`：种子 9700000 阵亡 0.44、FA 进度 12.4%、FA 胜 0%、隐藏核心 0%、均伤 11.6；种子 9200000 阵亡 0.50、FA 进度 10.3%、FA 胜 1%、隐藏核心 0%、均伤 10.6（仍弱，剩 5 个旧 kitKey 通用回退、16 个空 kit 占位、仅 5 条本地化 loadout）。 盟约优先处理（2026-12-22）：版本专用课程（`SH_STAGE_W=act2autochess_m02:5,act2autochess_m03:5,act2autochess_m04:2`、`SH_ETYPE_W=REFLECTION:3,FLY:2,TIMES:2,INVISIBLE:1.5`、`SH_ITEM_W=chess_item_5_05_e_a:3`、`SH_HC_BRANCH=random:2`，评估用 3 个盟约隐藏核心 `boss_8/9/10`）、`ECON_DATA_DIR`；站位生成器导出/安装 `<out>/genrs/placement-act2.genrs`（tag `act3autochess@V3_1`）；`build_act2_econ.mjs` 改为脚本相对路径，loadout 112 条（显式默认 105 + 重映射 7，`checkLoadout` 归一化 7 个非默认选项）；移除部分技能过滤后暂存保留 612/612 干员定义；Rust 补齐 batch_g 5 个旧 kit、healDrone/silent_healrb token、kalts2 治疗触发与 fartth 驻军选目标。新管线 0 错误 100 局结果：旧 act2d 权重配合新管线种子 9700000 FA 19.2%/阵亡 28%/均伤 11.86/R1.916，种子 9200000 FA 20.9%/阵亡 30%/均伤 11.57/R2.086；新 act2e 权重种子 9700000 FA 18.8%/阵亡 28%，种子 9200000 FA 14.9%/阵亡 38%（当前 best 为 act2d 权重 + 新管线）；隐藏核心仍 0%，剩 16 个 null-kitKey 占位、5 个旧不可见干员未入 loadout、宽泛非默认技能/模组回退有限，继续本地化与长程训练。 盟约数据清理与站位细调（2026-12-22 晚）：暂存剔除 8 个 `isDiy` 占位记录（16 个 null-kitKey 定义）后保留 298 干员 / 596 定义，教程权重调整为 `SH_STAGE_W=act2autochess_m01:1,m02:4,m03:4,m04:3`、`SH_ETYPE_W=REFLECTION:3,FLY:2,TIMES:2,INVISIBLE:1.5,ELEMENT:1,DOT:1`，loadout 112 条全部位于 310/116 词表内（5 个隐藏旧干员不在池中）；回归评估 `ppo-fork-act2d/cur` 种子 9700000 FA 19.14%/阵亡 28%/均伤 11.864、种子 9200000 FA 20.86%/阵亡 30%/均伤 11.571，均 0 错误。站位 RL 细调 `placement-act2-opt` 40 轮/12,000 场/2.4 分钟，held-out −0.0017 好于初值 −0.0093，但双种子平均 FA 20.01%→19.39%、阵亡 29.0%→30.0%，故保留原 `placement-act2.genrs`。剩余：隐藏核心仍 0%、5 个隐藏旧干员未入池、部分非默认技能/模组触发 Rust todo、act2 仍在 opt-level 1 快速版 `sh_env` 上运行。 盟约长程续训（ppo-fork-act2d，resume iter24→28，新管线/新站位 genrs/新 loadout/课程，0 错误）后：种子 9700000 阵亡 0.28→0.21、FA 进度 0.192→0.242、均伤 11.86→12.80、R 1.916→2.415；种子 9200000 阵亡 0.30→0.25、FA 进度 0.209→0.227（FA 胜 1%）、均伤 11.57→12.50、R 2.086→2.272；隐藏核心仍 0%，仍需教师/BC、补齐技能与站位长期重训。 盟约继续长程 PPO 到 iter55（ppo-fork-act2d，共 56×256 局，0 错误，新管线/站位 genrs/loadout/课程）后：种子 9700000 阵亡 0.21→0.11、FA 进度 0.242→0.383、均伤 12.80→15.90、R 2.415→3.825（FA 胜 3%）；种子 9200000 阵亡 0.25→0.11、FA 进度 0.227→0.413、均伤 12.50→16.62、R 2.272→4.154（FA 胜 4%，首次触及隐藏核心 1%、核心进度 0.28%）；隐藏核心仍未通关，下一步教师/BC 初始化、继续补技能/模组与盟约/装备效果、站位长期重训和更长训练/多 seed 评估。 盟约下一轮改进（2026-12-23）：新增 `FORK_REWARD_ACT2`（SURV3/FA20/HC25，逆时时间奖励 T0=120、FA/HC 上限 30/50）与 `ACT2_CURRICULA`（`SH_HC_BRANCH=random:3` 覆盖 3 个盟约隐藏核心；其他课程沿用），保留真实存在的 `ECON_BAND=band_amiya`；Rust 补齐 items 通用 buff/behavior、bonds 全部 core/add-on 效果与 spawnToken 统计、非默认技能/模组（gnosis/thorn2/dusk、mlyss/agoat2/halo2、k4 等）；从 `ppo-fork-act2d/state.pt` iter55 续训 12×256（`ppo-fork-act2g`，0 错误）：100 局贪心种子 9700000 阵亡 0.11→0.09、FA 进度 0.3825→0.4326、FA 胜 5%、均伤 15.90→18.37、R 3.825→4.326；种子 9200000 阵亡 0.11→0.10、FA 进度 0.4126→0.4563、FA 胜 5%、均伤 16.62→18.01、R 4.154→4.563；1000 局贪心评估 R12.36、阵亡 0.089、FA 胜 4.5%、隐藏核心到达 0.9%、均伤 17.68；新最佳为 `training/.runs/fork-act2/runs/ppo-fork-act2g/cur`，隐藏核心仍未通关，瓶颈是隐藏门槛 hidden_layer_sum>350（胜局 273–348）与长程训练/站位重训。 盟约逻辑优化（2026-12-23）：`real_reward.py` 增加隐藏核心门槛稠密奖励（`ECON_REAL_HID_GATE=350`、`ECON_REAL_HID_GATE_W=10`，仅 `FORK_REWARD_ACT2` 默认开启）：FA 获胜但未触发隐藏核心时按 `min(1, hidSum/350)` 给进度奖励，触发隐藏核心后改由 HC 项接管；其他版本默认关闭保持原奖励。 加入隐藏核心门槛奖励（`ECON_REAL_HID_GATE=350`、`ECON_REAL_HID_GATE_W=10`，FA 胜但未触发隐藏核心时按 hidSum/350 线性加奖）后续训 8×256 至 iter75（`ppo-fork-act2h/cur`，0 错误）：种子 9700000 阵亡 0.09→0.08、FA 进度 0.4326→0.4796、FA 胜 5%→8%、隐藏核心到达 0→1%（HC 进度 0.59%）、均伤 18.37→18.62、R 4.326→4.855；种子 9200000 阵亡 0.10→0.07、FA 进度 0.4563→0.4882、FA 胜 5%→7%、隐藏核心到达 1%（HC 进度 0.94%）、均伤 18.01→19.69、R 4.563→4.975。 教师/BC 预热管线（2026-12-23）：新增 `training/tools/act2-teacher.mjs`（用 fork 规则 bot 在 act2 暂存环境采样 32 局 0 错误，3397 步/95811 候选，记录未匹配调用）与 `training/trainer/econ/full/attn/act2_bc.py`（冻结价值头做策略交叉熵 BC，4 轮 train acc 0.907/val 0.820/test 0.848，导出 `training/.runs/fork-act2/bc/bc`）及单测 `test/tools/alphaark-act2-teacher.test.js`（5 项）。 BC 预热初版结果：`act2-teacher.mjs` 32 局（种子 9510000）采集 3397 个多候选步骤/95811 候选，0 错误；`act2_bc.py` 4 epoch 监督训练（train/val/test 2421/588/388，test acc 84.8%，JS↔PyTorch logit 误差 1.8e-5）导出 `bc/bc`；但独立 BC 权重 100 局评估种子 9700000/9200000 均阵亡 1.0、均伤 1.32/1.19（旧教师 3/4 局第 8–10 回合阵亡、缺少后期 FA 状态且未训价值头），暂不作为 PPO 初始化；继续采集更强/后期状态并保留 act2h 为当前最佳。 盟约 act2i 长程续训（ppo-fork-act2h→act2i，76→92 轮×512 局，SURV=1、HID_GATE_W=20、隐藏课程/新站位 genrs、0 错误）双种子 100 局结果：种子 9700000 阵亡 0.08→0.02、FA 进度 0.480→0.594、FA 胜率 8%→10%、隐藏核心到达 1%→2%、核心进度 0.59%→0.81%、均伤 18.62→20.92、R 4.855→6.026；种子 9200000 阵亡 0.07→0.04、FA 进度 0.488→0.577、FA 胜率 7%→15%、隐藏核心到达 1%→6%、核心进度 0.94%→2.18%、均伤 19.69→22.47、R 4.975→5.984；隐藏核心仍未通关，当前最佳 `training/.runs/fork-act2/runs/ppo-fork-act2i/cur`。 盟约 JS/特征对齐：`server/ai/alphaark/econ/full/attn/attn.mjs` 与 Rust `econ/tokens.rs` 新增 act2 关卡别名（act1autochess_m01–m04→act3autochess_m01–m04，act2autochess_m01–m04→m05/m06/m09/m10），不再落 0；`botAlphaArk.js` 新增 `alphaArkProfile` 自动识别盟约数据（默认顶层数据）：`ECON_VERSION=act2autochess`、`ECON_DIY=0`、`ECON_TABLES_DIR=training/trainer/econ/versions/act2autochess`、band 用 `band_amiya`，跳过 DIY/核心组模型选择；`shared/alphaarkStandardView.js` 对 act1/act2 波次与 19×21 关卡做恒等视图；`botbench.mjs` 对盟约把 `mode_single_20` 映射到 `mode_single_abyss`；新增 `test/match/alphaark-act2.test.js`。1 seed 盟约 botbench（`SP_ALPHAARK_NET=...ppo-fork-act2i/cur`）0 错误、band_amiya 约 5–6s；5 个隐藏旧干员确认不在盟约普通池（4 个仅 DIY/1 个仅插件），loadout 保持不含它们。 盟约再续训 act2j（ppo-fork-act2d 状态 92→104 轮，512 局/轮，隐藏门槛权重 30、生命权重 1、HC 权重 30，0 错误，最终 `training/.runs/fork-act2/runs/ppo-fork-act2j/cur`）：种子 9700000 阵亡 0.02→0.05、FA 进度 0.5945→0.6633、FA 胜率 10%→24%、隐藏核心到达 2%→8%、隐藏核心首次通关 1%、核心进度 0.81%→4.4%、均伤 20.92→24.32、R 6.026→7.072；种子 9200000 阵亡 0.04→0.03、FA 进度 0.5766→0.6415、FA 胜率 15%→24%、隐藏核心到达 6%→8%、核心进度 2.18%→3.64%、均伤 22.47→23.97、R 5.984→6.779（0 错误、gen fallback 0）；盟约 act2 已接入 JS bot/botbench（`botAlphaArk` act2 档案、`band_amiya`、本地化表、`mode_single_abyss` 映射）并可用 `ppo-fork-act2i/cur` 跑原生 `botbench --bot alpha-ark --version act2autochess`；下一步继续长程训练/站位重训/教师与后期数据。 盟约 act2k 续训（ppo-fork-act2j→k，92→104→116 轮×512 局，SURV=1、HID_GATE_W=30、HC=30，0 错误，最佳 `training/.runs/fork-act2/runs/ppo-fork-act2k/cur`）：种子 9700000 阵亡 5%、FA 进度 66.3%→69.0%、FA 胜 24%→20%、隐藏核心到达 8%→9%、隐藏核心通关 1%、均伤 24.32→24.58、R 7.07→7.34；种子 9200000 阵亡 3%→7%、FA 进度 64.2%→66.2%、FA 胜 24%→22%、隐藏核心到达 8%→7%、核心进度 3.6%→4.2%、均伤 23.97→25.23、R 6.78→7.04；仍待站位重训与更好教师/BC。 盟约 act2l（ppo-fork-act2k→act2l，116→128 轮×512 局，SURV=1、HID_GATE_W=40、HC=35，重建含 act2 stage aliases 的 opt1 sh_env，0 错误，最佳 `training/.runs/fork-act2/runs/ppo-fork-act2l/cur`）：种子 9700000 阵亡 5%→2%、FA 进度 66.2%→73.2%、FA 胜 20%→31%、隐藏核心到达 9%、核心进度 4.5%、均伤 24.58→25.04、R 7.34→7.77；种子 9200000 阵亡 7%→6%、FA 进度 66.2%→69.3%、FA 胜 22%→33%、隐藏核心到达 7%→16%、隐藏核心通关 0%→2%、核心进度 4.2%→8.6%、均伤 25.23→25.29、R 7.04→7.79；全部 0 错误、0 站位回退。 代码层奖励增强（2026-12-24，暂未开训）：`real_reward.py` 隐藏门槛塑形新增 `ECON_REAL_HID_GATE_MODE=linear|power|hinge`、`ECON_REAL_HID_GATE_POWER=2`、`ECON_REAL_HID_GATE_KNEE=0.75`（hinge 在门槛前 75% 区间线性付 25%，最后 25% 区间付 75%，更集中推动胜局越过 350 层门槛）；act2 默认档案更新为 `SURV=1、FA=20、HC=35、HID_GATE=350、HID_GATE_W=40、MODE=hinge、KNEE=0.75`（其他版本档案不变，调用方 env 仍可覆盖）。 盟约 act2m（新隐藏门槛 hinge/40 奖励、HC35、SURV1，128→140 轮×512 局，0 错误，`training/.runs/fork-act2/runs/ppo-fork-act2m/cur`）：种子 9700000 阵亡 3%、FA 进度 71.0%、FA 胜 33%、隐藏核心到达 11%、隐藏核心通关 2%、核心进度 7.2%、均伤 25.63、R 7.82；种子 9200000 阵亡 5%、FA 进度 76.2%、FA 胜 45%、隐藏到达 15%、隐藏核心通关 4%、核心进度 9.2%、均伤 27.52、R 8.53（隐藏到达/通关与 FA 胜率继续提升，当前最佳）。 盟约 act2n 续训（act2m→n，iters 140→152 ×512 局，hinge 奖励 SURV1/FA20/HC35/HID_GATE_W40，0 错误，最佳 `training/.runs/fork-act2/runs/ppo-fork-act2n/cur`）：种子 9700000 阵亡 3%→8%、FA 进度 71.0%→74.0%、FA 胜 33%→36%、隐藏核心到达 11%→17%、隐藏核心通关 2%→1%、核心进度 7.2%→10.7%、均伤 25.63→26.44、R 7.82→8.47；种子 9200000 阵亡 5%→4%、FA 进度 76.2%→77.3%、FA 胜 45%→42%、隐藏核心到达 15%→21%、隐藏核心通关 4%→6%、核心进度 9.2%→14.5%、均伤 27.52→27.82、R 8.53→9.18；隐藏核心表现继续提升，最佳模型更新为 act2n。 盟约 act2o（152→164 轮×512 局，hinge 奖励 SURV1/FA20/HC35/HID_GATE_W40，0 错误，最佳 `training/.runs/fork-act2/runs/ppo-fork-act2o/cur`）：种子 9700000 阵亡 8%→3%、FA 进度 74.0%→82.9%、FA 胜 36%→45%、隐藏核心到达 17%→22%、隐藏核心通关 1%→4%、核心进度 10.7%→13.0%、均伤 26.44→28.22、R 8.47→9.585；种子 9200000 阵亡 4%→3%、FA 进度 77.3%→79.3%、FA 胜 42%→45%、隐藏核心到达 21%→27%、隐藏核心通关 6%→8%、核心进度 14.5%→15.2%、均伤 27.82→29.44、R 9.181→9.445。 目录已整合为独立顶层训练系统 `training/`（`engine/` Rust 模拟器、`trainer/` Python 训练代码、`tools/` 统一入口、`tables/` 本地化经济表、`profiles/` 版本配置、`models/` 外部权重不入库、`parity/` 能力清单/一致性审计；旧 `training/alphaark` 与 `tools/alphaark` 保留兼容转发），并新增 Phase 1 `training/parity/capability-manifest.mjs`、`parity-check.mjs`（能力缺口审计：每版本 tokenKitIds 缺 10 个、bearer 副职业与少量 kit/token/enemy/garrison todo 仍待补）。 Phase 2 工具落地（2026-12-24）：新增 `training/tools/eval-suite.mjs`、`training/eval/{README.md,registry.json}`（多 seed 配对评估/注册/比较/bootstrap/McNemar/选择排序，登记三版本基线 V3_1_1 hcClear .80 hidden .86 faWin .945 R17.84、V3_1 .36/.46/.805/R12.69、act2 .06/.245/.45/R9.52）；新增 `training/tools/placement-gate.mjs`（clean export/verify/compare/gate/backup install），act2 干净导出 NB226 对比现装 NB229 在 act2o 双种子 100 局评估 hidden clear/reach/FA progress 略降（+0.1409 vs +.1437 hc 进度 info），gate FAIL 保持原 genrs；`act2-teacher.mjs`/`act2_bc.py` v2 支持网络自博弈教师（`--teacher net`）、阶段匹配修复/nonModel 计数、价值头与塑形回报训练（`--value-coef` 默认 0.5、`--value-scale`、`--min-round/--wins-only/--oversample-late`），10+6 项测试通过；`fork-training.mjs` placement 候选不再自动覆盖已装 genrs，`--install-if-better` 才过 gate 安装。 能力缺口补齐（2026-12-24）：`training/engine/src/sim/content/tokens.rs` 移植 10 个原缺失 token kit（vodfox_doll/beewax_oblisk/rosmon_shield/swire2_gdtrap/ulpia_block/angel2_target/svash2_eagle1-3/sbell2_icetgt，26 个 token 名称 + 16 个 token id 分派），`professions.rs` 移植 `bearer` 副职业；capability-manifest 三版本 tokenKitIds 27/27、subProfessions 68/68、chess kitKeys 与 enemy hasKit 全部覆盖、缺失 0；`cargo check --offline --bin sh_env` 通过，发布二进制 `training/engine/target/release/sh_env.exe` 待下轮快速 opt1 重建后生效。 教师/BC v2 验证（2026-12-24）：用 `act2o cur` 作为 `--teacher net` 自博弈采集 300 局（seed 9600000，0 errors，46174 步、lateSteps 18877、winGames 8，unmatched/nonModel 均 0；JS staging 自博弈仅 8/300 FA 胜，远低于 Rust 评估 45%，提示 JS↔Rust parity 差异）；BC v2（min_round 10、oversample-late 1.5、value-coef 0.5/value-scale 0.1）独立评估种子 9700000/9200000 R 8.29/8.21、FA 胜 35%/34%、隐藏核心到达 13%/13%、通关 2%/1%、阵亡 5%/3%；以 BC 权重 `--init` 跑 6 轮 PPO warm-start（`ppo-fork-act2bc`）后评估 R 9.11/8.40、阵亡 3%/7%、FA 胜 35%/36%、隐藏到达 21%/15%、隐藏通关 9%/4%，虽从旧 BC 100% 阵亡恢复到可玩且单 seed 隐藏通关 9%，但整体仍低于 act2o（R 9.59/9.45、FA 胜 45%/45%、隐藏到达 22%/27%、通关 4%/8%），暂不采用为默认初始化；已重建 fast opt1 `sh_env.exe` 含新增 token/ bearer 规则并通过 10 局 smoke（0 errors）。 500 局×双种子配对门控（2026-12-25，`training/.runs/eval-suite/gate-act2o-500`，`training/eval/registry.json` 已登记 `gate-act2o-500`，0 错误/fallback0）：种子 9700000 R 9.3815、均伤 27.82、阵亡 3%、FA 胜 42%、隐藏到达 21%、隐藏通关 5.6%、FA 进度 80.3%、核心进度 13.5%、hidSum 均值 302.8；种子 9200000 R 9.1263、均伤 28.05、阵亡 2.4%、FA 胜 42%、隐藏到达 20%、隐藏通关 5.6%；合并 1000 局 R 9.254、均伤 27.94、阵亡 2.7%、FA 胜 42%、隐藏到达 20.5%、隐藏通关 5.6%、FA 进度 79.6%、核心进度 12.9%，作为 act2o 可靠基线（此前 100 局高估了 FA 胜率与隐藏通关）。 Phase 2 对拍（2026-12-25）：新增 `training/parity/battle-parity.mjs`（JS `simrun/synth_ref` vs Rust `sim_check` 固定种子战斗对拍 + full-state 字段差异，dry-run 三版本规划 6 局 0 阻塞、capabilityGaps 0）；小样本实跑 4 局 1 局完全一致、3 局有差异（act2 两局首个差异在 buff 集合：JS 有 `cetsyr:tie:4`/Rust 有 `qiubai_talent_1[damage]`；V3_1_1 一局 `qiubai_talent_1[damage]`），V3_1 单局 817 tick 一致；已新增 `test/training/battle-parity.test.js` 与 15 项 parity 测试通过。 盟约 act2p（2026-12-25，164→176 轮×512 局，hinge 奖励，0 错误，`training/.runs/fork-act2/runs/ppo-fork-act2p/cur`）：2×500 局配对 gate（`gate-act2p-500` vs `gate-act2o-500`，合并 1000 局，0 错误/0 fallback）阵亡 2.7%→2.4%、FA 胜率 42.0%→48.2%（McNemar p=0.0008）、FA 进度 79.6%→82.65%（CI +1.3~+4.7pp）、隐藏核心到达 20.5%→22.1%、隐藏核心通关 5.6%→6.2%（CI 含 0）、核心进度 12.9%→14.6%、均伤 27.94→29.70（CI +0.89~+2.63）、R 9.254→9.722（CI +0.18~+0.77）；无回退且 FA/均伤/R 显著提升，gate 通过，登记 registry 并成为当前最佳盟约候选。 盟约 act2p 冻结留出种子验证与对拍修复（2026-12-25）：`holdout-act2p-500`（种子 9600000，500 局贪心，0 错误）均伤 30.99、R 9.90、阵亡 3.4%、FA 胜 48.4%、隐藏核心到达 24.0%、隐藏核心通关 10.0%；与 9700000/9200000 两个 500 局 gate 合并登记到 `training/eval/registry.json`（`gate-act2p-500`，三 seed 共 1500 局，hcClear 7.47%、hiddenReach 22.73%、faWin 48.27%、dead 2.73%、R 9.78）。JS↔Rust battle parity broad（三版本各 3 局共 9 局）修复 `cetsyr` tie buff、`qiubai` after_hit 顺序与 `funnel` ranged 弹道速度后，重编 opt1 `sh_env.exe`/`sim_check.exe`（2026-12-25 19:23，BUILD_EXIT=0），`--corpus broad` 结果 9/9 identical、0 mismatch、0 capGap、ok=true。 对齐收口（2026-12-25）：Rust 训练引擎与 fork Node 主引擎完成对齐并 5 种子全流程对拍通过：Rust 实现数据驱动 equipHand=false（act2 装备共用 10 格手牌/temp deadline/Ready 规则）、tuning.json boost 难度层（R5+ 敌人 1.3× HP/ATK、领袖池与攻防 1.4×）、候选阅读顺序与 scoreLineup 对齐、act2 装备 effect key（16 prep+2 战斗，仅 2 个 onArt 不可达）、garrison requireActiveOf、tier4 SP 光环、boss_3/boss_6/boss_1/boss_7 及 attack/profession 细节、SERVER_PREP_START→RoundStart、refresh 保留 shop.frozen、layerGainsEnabled 按数据；env 层 SH_REAL_FIXES=''（25 项逐 flag 审计均为 Rust 独有/近似或 inert）、SH_DEV_FIXES 仅保留 fork JS 原生一致的五项 haruka,mirror,mephis,jieyun,ursus、关闭 SH_OFFER_LOCK/SH_COCOON_FIX/SH_LIVE_LAYERS、SH_ITEM_ROW 按版本数据；staging prepare 刷新+11 关键文件哈希校验、SP draft mode_single_20→mode_single_20/abyss 别名、网络教师默认 sh_gen+genrs 布局、teacher real schema 完整字段与隐藏核心分支 br 对齐、parity 工具改为 plain+eval 双环境；诊断脚本 training/parity/diag-net-gap.mjs：act2o seeds 9700000–9700004 全部 token 流/候选/动作逐步一致且 real 结果完全一致（fa .7078/.2512/.8569/.4839/0），隐藏分支 smoke 两条 extra 分支 27/27 一致。对齐后新基线（旧模型在旧 env 训练，2×100 局）：act2p dead18% FA胜28.5% hidden19% hcClear0.5% R6.269 dmg28.96；act2o dead18% FA胜19.5% hidden10% hcClear1% R5.636 dmg28.54；V3_1 hidden40% faWin80% hcClear29.5% R11.953；V3_1_1 hidden78.5% faWin91.5% hcClear65% R16.551；旧 registry 条目标记 legacy，act2 旧规则下训练的模型需在新环境重训；placement RL 候选基于旧 env 未安装。 对齐复验补记（2026-12-25）：act2p 5 种子（9700000–9700004）同样全流一致且 real 结果完全一致（212/212、173/173、188/188、200/200、153/153）；追加修复 SERVER_FRONT_SAME_EFFECT_PREP_START（白面鸮复制空弦驻军）、sunbr 古米治疗加成、boss_10 ab:hitShield 计数器语义、titi S3 asleep 插入顺序确定性（消除 HashMap 随机迭代），最终 opt1 二进制于 22:56 重建。 GPU rollout 推理优化（2026-12-25）：发现 PPO 每迭代约 180s 的 rollout 策略前向仍在 CPU，GPU 仅做约 18s update；为 infer_server/ppo_attn/Rust remote.rs 增加 Windows loopback TCP endpoint 传输（Unix 保持 AF_UNIX），默认 `ECON_INFER=1` / `ECON_INFER_EVAL=1`（env 可关）。act2-align1 实测 jobs8 CPU rollout 169–184s/iter（总 182–218s）→ GPU 推理 jobs12 roll 46s / jobs24 roll 34s / jobs32 roll 32s（总约 50s，GPU 服务端在 32s rollout 内约 30s 持续忙碌，batch 4.5，约 3.6–4.4× 提速）；act2-align1 已用 GPU 推理从 iter178 续训；注意 `--jobs 32` 在 16 线程 CPU 上会打满 CPU（且不要与全量测试并行），日常推荐 `--jobs 12`（roll ~46s，GPU 约 51%+ 仍持续工作且留出 CPU 余量），测试/更新时可按需用 24/32。 训练子系统项目文档（独立目录，不并入 docs/INDEX）：[training/docs/README.md](../training/docs/README.md)（ARCHITECTURE / ENGINE / TRAINING / EVALUATION / OPERATIONS / STATUS）。 对齐后首个重训 `act2-align1`（176→200，GPU 推理 jobs12，0 错误）：2×100 对齐评估 hcClear 2.5%、hidden 20.5%、FA 胜 36.5%、FA 进度 62.0%、阵亡 15%、均伤 32.28、R 7.14，全面优于 aligned act2p（0.5%/19.0%/28.5%/.5575/18%/28.96/6.27）。 三版本对齐重训首批结果（2026-12-26，2×100 对齐评估）：V3_1_1 align1 hcClear 74.0% / hidden 89.0% / FA胜94.5% / dead1.0% / R17.67；V3_1 align1 hcClear 52.0% / hidden 65.0% / FA胜85.5% / dead4.5% / R14.98；act2 align1 hcClear 2.5% / hidden 20.5% / FA胜36.5% / dead15.0% / R7.14；三版本较各自对齐基线均提升，act2 仍是最大短板。 盟约对齐继续优化（2026-12-26）：act2-align2 2×100 达 hcClear 3.5% / hidden 23.5% / FA胜37.0% / dead14% / dmg36.37 / R7.78；定位并修复隐藏门槛奖励悬崖（原仅 FA 胜且未进隐藏核心才给门槛塑形，跨过 350 反而丢掉约 37 bonus；改为 FA 胜即按 hidSum 塑形，隐藏到达保留满额并叠加 HC 奖励），act2-align3（iter240→280，jobs16 GPU 推理）2×100 提升至 hcClear 7.0% / hidden 42.5%（+19pp, p<0.0001）/ FA胜48.5%（+11.5pp, p=.0059）/ FA进度71.8% / HC进度20.8% / dead13.5% / dmg40.80 / R9.26（+1.48, CI[0.61,2.34]）。 盟约 act2-align4（320 轮，隐藏门槛连续奖励）2×500 局 gate：hcClear 6.8%、hiddenReach 42.6%、FA胜50.6%、FA进度75.3%、HC进度21.3%、dead10.9%、dmg45.12、R9.656；相对 align3 500局配对：hcClear +2.0pp CI[0.1,4.0]、hiddenReach +6.4pp p=.0006、FA胜+5.3pp p=.0050、R +.69 CI[.31,1.09]，已登记并继续 align5（320→360）。 盟约 align5（360 轮）2×500 gate：hcClear 7.6%、hiddenReach 46.2%、FA胜53.3%、FA进度77.1%、dead10.8%、dmg47.86、R10.022；较 align4 500局：hcClear+0.8pp(不显著)、hiddenReach+3.6pp(p=.0575)、dmg+2.74、R+.37(CI跨0)，单靠 PPO 开始放缓；现进入 FA/隐藏核心可靠性与 placement/奖励/教师优化。 盟约 align6（400 轮，奖励 SURV3/HC50/TB_HC_MAX70）2×500 gate：hcClear 8.4%、hiddenReach 48.8%、FA胜57.8%、FA进度78.2%、HC进度25.9%、dead9.8%、dmg50.37、R10.408；较 align5 500局配对：FA胜+4.5pp CI[1.0,7.9] p=.0122、HC进度+2.78pp CI正、dmg+2.51 CI正（隐藏通关/到达CI跨0），奖励调整有效；继续 align7（400→440）。 盟约 align7（440 轮）2×500 gate：hcClear 9.2%、hiddenReach 52.3%、FA胜57.7%、FA进度80.0%、HC进度27.8%、dead 8.0%、dmg53.86、R10.779；较 align6 500局：hiddenReach+3.5pp(p=.0694)、dead-1.8pp、dmg+3.49 CI正、R+.37 CI[-.03,.77]，继续 align8（440→480）。 盟约 align8（480 轮）2×500 gate：hcClear 12.7%（较 align7 +3.5pp CI[0.9,6.0] p=.0087 显著）、hiddenReach 52.8%、FA胜58.4%、FA进度80.1%、dead10.3%（较 align7 +2.3pp 显著变差）、dmg53.76、R11.134；以 hcClear 排序为新最佳，但存活存在权衡。已按计划启动 align8 网络的对齐环境 placement generator 重训 placement-act2-align8-rl（60 轮，B24/K8/seeds6，leader-frac.4/K10/seeds10，inverse leader w.5/t0 120/lam.5，lowlp0，holdout 384/192/16；候选不自动安装）。 盟约对齐 placement generator 已重训并安装（placement-act2-align8-rl，60轮，2×500 gate通过；旧 NB229 备份 placement-act2.backup-20261226-155433.genrs）：align8+新genrs 2×500 达 hcClear 15.6%、hiddenReach 55.4%、FA胜61.5%、FA进度81.6%、dead 8.1%、dmg55.24、R11.519（较旧genrs：hcClear+2.9pp、hidden+2.6pp、FA胜+3.1pp、dead-2.2pp）；已登记 aligned-act2-align8-placement2-500，并启动 align9（480→520）。 盟约 align9（520 轮，新 placement genrs）2×500 gate：hcClear 18.0%、hiddenReach 59.0%、FA胜65.2%、FA进度84.0%、HC进度37.1%、dead7.2%、dmg57.65、R12.107、median12.252；较 align8+新genrs 500局：FA胜+3.7pp p=.045、FA进度+.0235 CI正、HC进度+3.52pp CI正、dmg+2.42 CI正、R+.588 CI[.18,1.01]；已登记并继续 align10（520→560）。 盟约 align10（560 轮，新 placement genrs）2×500 gate：hcClear 19.1%、hiddenReach 60.5%、FA胜65.1%、FA进度83.2%、dead 8.8%、dmg58.91、R12.201；较 align9：hcClear+1.1pp(不显著)、hiddenReach+1.5pp(不显著)、FA进度-0.75pp、dead+1.6pp(趋势变差)、R+.09(不显著)，再次进入平台；已启动 align11（560→600）受控实验提高 FA 奖励 FA=30/TB_FA_MAX=45（SURV3/HC50/TB_HC_MAX70不变），针对 FA 未完成与后期阵亡。 盟约 align11（FA奖励实验 FA30/TB_FA_MAX45）2×500回退：hcClear 15.4%、hiddenReach 57.2%、FA胜62.8%、R11.753，明显低于 align10（19.1%/60.5%/65.1%/12.201），实验不采纳并回退 align10 奖励配置（SURV3/FA20/HC50/TB_HC_MAX70）；下一步用 align10 网络继续精修对齐 placement generator（从 placement-act2-align8-rl/cur.pt 续训）并再过 gate。 placement 精修 placement-act2-align10-rl 通过2×500 gate并安装（旧版备份 placement-act2.backup-20261226-190007.genrs；新基线 aligned-act2-align10-placement3-500：hcClear19.5%、hidden61.6%、FA胜67.3%、FA进度83.9%、dead8.1%、dmg60.53、R12.333）；已启动 align12（560→600，align10奖励配置SURV3/FA20/HC50/TB_HC_MAX70 + 新genrs）。 盟约 align12（600 轮，精修 placement）2×500 gate：hcClear 20.9%、hiddenReach 60.0%、FA胜64.9%、FA进度83.4%、dead 7.7%、dmg61.26、R12.324；较 align10+精修placement（hc19.5/hidden61.6/FA胜67.3/R12.333）：hcClear+1.4pp(不显著)、hidden-1.6pp、FA胜-2.4pp、R持平，进入平台/权衡；align12 按 hcClear 排序第一，align10-placement3 更均衡；暂停继续 PPO，下一步转向隐藏核心 teacher/BC 或 FA 阵容/课程。 盟约 teacher/BC v2 对齐实验：align12 网络采 240 局 teacher（53,772 步、隐藏分支段 258、0 错误），修复 TeacherData 对隐藏分支段支持后训练 BC v2（8 epochs，val acc 82.5%，value loss 7.68 过拟合）；BC 独立 2×100 仅 hcClear 18.5%、hidden 54.0%、FA胜57.5%、dead10.5%、R11.268，低于 align10-placement3/align12，不采纳；已启动 align13 低学习率（ECON_LR=1e-5）600→640 续训实验。 三版本当前对齐环境 2×500 局对比（2026-12-27，训练已暂停）：V3_1_1 最佳 `ppo-fork-v3_1_1-align1/cur` hcClear 74.1%、hidden 85.9%、FA胜93.8%、均伤197.29、R17.640；V3_1 最佳 `ppo-fork-v3_1-align1/cur` hcClear 56.0%、hidden 66.5%、FA胜89.0%、均伤64.81、R15.514；盟约 act2 最佳 `ppo-fork-act2-align13/cur`（低学习率 1e-5 续训 600→640）hcClear 21.4%、hidden 60.4%、FA胜66.7%、dead 7.7%、均伤57.93、R12.565（配对 vs align12：隐藏/FA 胜率小幅不显著提升、均伤显著回落 -3.33；均衡备选 align10+精修 placement hcClear 19.5%/hidden 61.6%/FA胜67.3%/均伤60.53/R12.333）；三版本均登记于 `training/eval/registry.json`，训练已按要求暂停。

- **后续改进计划（2026-12-22 记录）**：V3_1_1 以 `ppo-local-02/cur`（种子 9700000 0.94/0.87/0.75 均伤 226.3、种子 9200000 0.97/0.90/0.82 均伤 250.7）为当前最佳并接入原生 `botbench` 对照；V3_1 做 GPU 站位 `placement --version act3autochess@V3_1` 细调与 32–64 轮×512 局续训、500–1000 局多 seed 评估；盟约 act2 移植剩余 52 个旧 kitKey 专用 kit 并重建赛季一经济/loadout/站位 genrs 后长程训练；不改默认盟约数据/黄金结果，暂不部署。

### 待办（后续做）

已完成的机制（保留记录）：

- [x] 后兽 `SummonBranchEnemy`（分支增援）**机制**：`kitTail` 已接（CD 170 / 初始 5 / 仅第二形态），按关卡 `branches[branch_id]` 生成。
- [x] act3 boss 官方特效映射：`public/js/render/vfx/regulation-fx.js`（械 / 冲击之械 / 后兽 / 茧 / 鳍 等；见 §4 的映射表条目）。
- [x] 茧【淤困捕食】改为每侧随机 2 个（普通 2/4，隐秘核心 3/6，按技能黑框；普通攻击仍每侧血最高 3 个）。
- [x] **`enemy_9027_acfnca` 的 `HitPoint` 正确值**（2026-11-18 查清，客户端重抽）：上游的 `0,-0.779112,-0.303` **不是坏点**，是从客户端抽出来的真值——该 prefab 的根 `HitPoint` 局部仍是标准 `(0, 1.8, 0)`，差别全在它的 `Graphic` 节点被摆在 `y = -1.2`（其余敌人都是 `-0.2`）。本树渲染只取 `Graphic` 的 −30° 倾角、从不取它的位移（`render/vfx/mounts.js` 的 `graphicRotation`），所以按 prefab 原样合成会让该单位所有锚点比我们画出来的模型低一格。`fx.py` 的 `skin_points` 现在会把「比常规摆放低半格以上」的 `Graphic` 位移扣掉（位移换成 `(0,-0.2,-0.06)`，旋转与缩放保留），重抽后该单位的三点 = `HitPoint (0, 0.220888, -0.303)`、`HeadPoint (0, 0.735307, -0.6)`、`SpecialPoint0 (0, 1, 0)`；`index.json` 只改了这一处（其余 5563 个 prefab、679 个 skin、685 个 unit 逐键比对不变），`test/tools/local-extract-fx.test.js` 34/34、`test/render/vfx-{regulation,origins,orient,skillfx}.test.js` 68/68。

- [x] **碎铳之簧的再生沉默**（2026-11-21 移植，上游 round 84）：9019 / 9020 的 `regenerate_duration` 期间带 `silence`（`boss:springRegen`，`flags.silence`），护盾重新升起时清掉攻击叠层与旧沉默；9018（法术屏障）两者皆无。`server/sim/content/bosses.js` `kitSpring`，`test/content/hidden-gun-pursuit.test.js`。
- [x] **护卫敌人能力**（2026-11-21 移植，上游 round 84 `79159319b`）：`enemy/regulation.js` 新增 `kitDthrow`（4 s 延迟引爆高爆弹）、`kitSpnshd`（受击给来源 −40 攻速 5 s）、`kitDfello`（按目标阻挡数提升攻击倍率 + 220 % 治疗）、`kitDsuply`（补给车光环）、`kitGunsho`（三连直击弹）、`kitBoomer`（仅一次四向炸弹）、`kitMhboar`（冲撞额外伤害）、`kitMnctur`、`kitDsdivi`（沿路线召唤），以及 `kitRebornCreation`（重生造物标记 + 补给车光环的凋亡附伤）；`test/sim/regulation-escort.test.js` 与 `enemies_bosses` 的版本专属清单同步。补给车的光环在本树由数据技能 `ab:dsuply` 提供，凋亡附伤读该车的 `aura.ep_damage_ratio`。

仍未处理（2026-11-18 记录）：

- [ ] **后兽【返璞】的分支内容**：`dyjsww_summon` 是 ISW-DF 末狩关卡的 `branches`，本机 `.cache/gamedata` 只有 act3 关卡（`level_autochess_enemy_data.json` 的 branches 只有 `dragon`；act3 关卡本体有 `acsgnt` / `acfnca` / `left_acfncb` / `summon_enemy` / `boss_summon_enemy` / `dslily_dstnta` 等分支，没有 `dyjsww`），没有 ISW-DF 关卡。**客户端也帮不上**：`hot_update_list.json` 里 `gamedata` / `excel` 各出现 0 次、没有 `levels/` 的 bundle，关卡与表只在 gamedata 镜像里。拿到关卡 JSON 后放进 `stages.json` 的 `branches` 即可生效。
- [ ] **恶尘源石虫 `DetectStorm` 的可测内容**：十四章的 `活性源石风暴`（特殊敌人）与 `源石污染区` 的隐藏控制器装置不在 act3 数据里；补这两个单位/装置后才能验证「靠近立刻死亡 + 风暴 +1 增幅」和污染区的 50/100/200 真实伤害。已核：`enemy_8019_pollut`（源石污染区，3 个等级）在 `levels/enemydata/enemy_database.json` 里有完整属性，可以直接建单位；但 `活性源石风暴` 在 2,234 个敌人里没有任何条目（它是第十四章的场地图装置，表在缺失的 trap / token 表里）。
- [x] **寒檀 S2 冰锥下落时间**（2026-11-18 查清，客户端 `battle/prefabs/[uc]skills.ab`）：官方 S2 的冰锥是投射物 `projectile_chr_sntlla_s2`（`AttachToTarget`，`_delayAfterReached` 1、`_delayTime` **0.6**、`_forceReachedWhenTimeup` 1、`_lifeTime` 1；`EffectBehaviour` 的 `_effectsWhenReached` 是 `sntlla_skill_02_start_01`（8 s 冰场）、`_effectsWhenHit` 是 `sntlla_attack_hit_02`），所以从攻击到落下/命中是 **0.6 s**，不是原来的 0.3 s 视觉值。`chess_char_5_21-sntlla.js` 的 `ICICLE_DELAY` 已改 0.6（`kits_t5` 51/51）。命中时点后移，golden 归因后重算：**只回退这一处 → 两套语料全等**；重算后默认 `roster` 2 / `bonds` 2 / `fields` 5、规程 `roster` 2 / `bonds` 2 / `fields` 4 / `matches` 3（共 20 个场景，`matches` / `standins` / `diy` 其余不动）。
- [ ] **冲击之械的砸地与 falldown 官方特效**：prefab `enemy_acfnca_skill_02_start_01` / `enemy_acfnca_move_01` 在索引里，但 `kitArmor` 的砸地/落地是直接结算伤害，没有 `castSlot`/`fx` 事件；需要给 kit 加事件并接 `ENEMY_FX_BINDINGS`。
- [ ] **械的 `WithArmor` 形态**：`talents.js formModes` 对该单位返回空，客户端不会切 mode；攻击行与 Default 相同，视觉差异小，但严格说没对齐。
- [ ] **`tools/local-extract/fx.py` 重抽**：提交的索引是合并后的 5516 个 prefab（本树 5111 + 主线 405），当前提取器只产出 5111；以后重抽会把 405 个上游 prefab 丢掉，需要改提取器或固化合并步骤。2026-11-18 顺带查出并补齐了两处机器侧清单不一致（都在 `public/assets/local/fx/`，提取器产物、不是 `data/` 生成物）：`textures.json` 只有 3778 项而 `tex/` 下有 3950 个文件（合并进来的 172 项贴图没登记，含 3 项本次新抽的），按文件补登记后 3950；本机 `data/local-fx.json`（gitignore）原先停在合并前的 5111，已按索引重建为 11011 项（5516 prefab / 3950 贴图 / 1495 网格）。
- [ ] **push**：本地 `master` 尚未推到 `origin` / `gitee`（需要凭据与明确授权）。
- [ ] **清理**：主线 `localhost:3001` 服务仍在跑；之前拷进 `D:\DOTK\Stronghold-Protocol\public\dev\` 的对比文件未删；本机 `data/local-fx.json` 按设计不入库（换机器需重新生成）。

回归：`node --test test/versions/versions-bosses.test.js test/versions/versions-cocoon.test.js test/content/enemies_bosses/ test/versions/versions-enemies-official.test.js test/versions/versions-enemies-procedural.test.js test/render/vfx-regulation.test.js`（含新增的 50% 阈值、护甲形态、影役光环、镜波/镜眼、狂暴凶豕兽、恶尘源石虫用例）。

## 5. 合并清单

### P0 版本宿主（5–8 人日）
- [x] **P0.1** 注册表 `shared/versions.js`（默认 + `act3autochess@V3_1`）、`server/data.js` 的 `versionDataDir/getVersionData/resetVersionData`、`test/versions/versions.test.js` — `f39e2cb91`
- [x] **P0.2** `versionsFrom`（`SP_VERSIONS`/`SP_VERSION_DEFAULT`/`SP_MAX_VERSION_HOSTS`，未知 id 丢弃、默认不可用回退）；`server/versions.js` 的 `createVersionSets`（每版本 `cs`、目录、索引、bounds、可用性）；`/data/versions/<slug>/` 只在启用时提供（默认 `/data/` 明确 404）、`/cs/<cs16>/index.json` 与 `/bounds/official.json`；`/healthz.versions`（仅启用非默认版本时）；启动日志。测试：`test/versions/version-sets.test.js`、`test/server/http-versions.test.js`
- [x] **P0.3** `lobby` 版本字段（`room.version`、`room.state.version`、`welcome.versions`）；`room.create { version }` 与 `VERSION_UNKNOWN`/`VERSION_UNSUPPORTED`（未启用、数据不可用、该模式未提供、版本房开关玩法插件）；房间数据与对局走该版本（`dataFor`、`versionHosts`）；`server/match/host/` 的 `kind: 'version'`（`version-crash`/`version-hang`/`version-start`，每版本 `officialBounds` 由 host 安装）；`/healthz.versions.hosts`。测试：`test/server/lobby-versions.test.js`、`test/versions/versions-host.test.js`
- [x] **P0.3b** `room.proposeVersion` 版本投票：房主提议；房间只有一名在场真人时立即切换，否则在场真人投票（同意/拒绝/房主取消），最后一人同意即切换；`room.state.versionVote` 下发目标/投票人/已同意/过期时间；拒绝或超时后 5 s 才能再次提议；切换时重解析房间的装饰插件（玩法插件只属于默认盟约，丢弃并警告）、难度回退到目标版本提供的档位、**协议模式跟随**（新版本有同名 mode 就保留，否则按难度映射到该版本的模式，例如 盟约 NORMAL → 规程等级5）、非房主取消准备并清空 loadout/自选/内容确认。协议 `room.proposeVersion` / `room.versionVote` / `room.cancelVersionVote`；客户端房间页版本切换与投票条。测试 `test/server/lobby-versions.test.js`
- [x] **P0.4** `public/js/versions.js`（`welcome.versions` 清洗、浏览器偏好 `sp.pref.lobby.version`、服务器默认回退）；`content.js` 的 `loadVersionSet` 按 `/cs/<cs16>/index.json` 下载并校验该版本 15 个数据文件与 bounds，`installContentSet` 在房间内换上该版本数据、离开还原；`simContent` 带 `version`。**建房页的版本选择器已按 owner 要求移除（2026-11-17，经典大厅与 Hub 协议页都不再显示）**：建房一律用服务器默认版本，进入房间后用 P0.3b 的版本切换/投票换到规程；`room.create { version }` 协议仍保留给测试与 agent。测试：`test/ui/versions.test.js`；浏览器 smoke：Hub 协议页建房 → 房间内切到规程 → `__SP_CONTENT__.state()` 为 ready
- [x] **P0.5** `tools/versions/*` 通用 profile 加载器：`profiles.mjs`（`loadProfile` / `pinGroupOf` / `pinnedShaOf`）、每个版本的 profile（`act2autochess.mjs`、`act3autochess-v3_1.mjs`）、`sources.mjs`（镜像基址）与 `adapters.mjs`（当前 pin 无需 adapter）；`tools/build-data.mjs` 的 section 路径与 `layout: 'regulation'` 改由 profile 驱动，不再按版本 id 硬编码。测试 `test/versions/versions-profiles.test.js`

### P1 规程数据（3–5 人日）
- [x] **pin 缓存**：`.cache/gamedata@6f63c14e/`（9 张 excel 表 + 61 个 level 文件，PowerShell 从 `raw.githubusercontent.com/.../6f63c14e/` 取；Node 的 TLS 在本机被中间证书挡住，构建器下载不可用）。第 9 张是 `char_patch_table.json`：模板干员（阿米娅·医疗）的 character 记录不在 `character_table` 里
- [x] **`--version` 骨架**：`tools/build-data.mjs --version act3autochess@V3_1` 从注册表取 season / 输出目录，按 `activity.AUTOCHESS.act3autochess.V3_1` 定位 section、`autoChessData` 取共享表；默认构建 `--offline` 仍逐字节不变（当时的 298 chess / 23 bonds / 361 effects，exit 0）
- [x] **版本专有表**：`tools/versions/tables/act3autochess-v3_1.mjs`（bountyDrafts / shopDraft / tacticDraft，145 行，按 15 场联合录屏实测）已接入；`stock` 按上游规则在版本构建中留空（无按名库存覆盖）；版本构建的总额度上限 7 MB
- [x] **构建干净通过**：15 文件 / **6.46 MiB**，写入 `data/versions/act3autochess-v3_1/`；`test/versions/data-versions.test.js`（pin 缓存缺失时跳过）验证「重建逐字节相同」与计数
- [x] **`layout: 'regulation'`**：移植 `tools/versions/layouts.mjs`，10 张 stage 由 5×9/6×21/13×21 三段 piece 拼回 **19×21**（`composeRegulationStage`）；round 模板走 `placeRegulationTemplate`
- [x] **计数与上游一致**：chess **310**、bonds 26、bands 61、items 116、choices 9、garrisons 334、tokens 34、stages 12、effects 465、bosses 16、waves 50、factions 5、visible 141；modes 26、hiddenCore {350,1200}
- [x] **版本化 gating**：版本构建跳过 fork 的自定义干员/阵营、版本 stock 留空、act2 专有 pool 丢弃、模式里缺失的盟约剔除、DIY 池里缺召唤变体的「王」剔除、模板预设（`backup.tmplId`，阿米娅·医疗）在构建时应用（见下条）
- [x] **enemies 343 = 上游**：参照 `enemy_database` 补两个没有任何 act3 表/波次引用的条目 `enemy_2017_csphts` / `enemy_2123_dyjsww`（版本表 `enemyExtras`，仅本版本；`STATS_ONLY` 数据形态）。默认数据不变；`test/versions/versions-enemies-procedural.test.js` 覆盖 98 个新增敌人
- [x] **`backup.tmplId` 的完整形态**：官方 `charShopChessDatas` 的模板行（`chess_char_5_26`：`charId` 阿米娅 + `tmplId` char_1037_amiya3，医疗形态）在构建时应用——`char_patch_table.patchChars` 提供模板角色记录（skills / phases / `uniequip_00x_amiya3`），行的 `charId` / `backupCharId` 改为模板、`tmplId` 置空，stats / trait / skill / talents / range / 模块 / 美术全部取模板；套件随之改为 `ver-amiya3.js`（S1 哀恸共情、S2 慈悲愿景、天赋诚挚期许）。默认盟约没有模板行，因此不加载该表、数据逐字节不变。测试 `test/versions/versions-templated.test.js`、`test/content/kits_ver_act3.test.js`；规程 golden 归因后重算（roster / bonds / fields）
- [x] **隐藏输入显式化**：① `data/assets.json` 的 `spineLocal` 片段——`tools/fetch-assets.mjs` 把版本并集（`tools/assets/versions.mjs presentationUnion`）的敌人/召唤 ID 并入计划，本机抽取的 98 个敌人模型因此进入共享 manifest；`tools/assets/local-enemy-spines.json` 从抽取结果重建（96 → 98，含 79 个规程敌人）；② 版本构建设 `tuning.json`（结果称号规则；**不含**盟约专用的 `boost` 层，规程数值按官方）；③ `docs/research/*` 不再静默：版本构建先找 `docs/research/versions/<slug>/`，缺失时在报告里 `[ASSUMED]` 警告。测试 `test/versions/data-versions.test.js`、`test/versions/versions-assets.test.js`

### P2 规则与内容（8–12 人日）
- [x] **跨版本套件键控**：`KIT_CHAR_IDS`（145 个 tier kit key → charId）、`TIER_KIT_KEYS_BY_CHAR`、`officialKitKey`（默认数据与插件内容集仍按 chess id；版本数据按 charId，避免复用 id 跑到别人的套件）；规程 310 个 chess 中 3 个同 id 同干员、203 个按 charId 解析，40 名新干员列入 `PENDING_KIT_CHARS`。测试 `test/versions/versions-keying.test.js`；默认 golden 全量不变
- [x] **一个可玩难度的对局验证**：把规程数据集安装为进程数据后，1 人 + 3 AI 走完 INFO 确认、选队/招募、准备、一场战斗、结算，到达第 2 回合准备；0 引擎错误、invariants 通过。测试 `test/versions/versions-match.test.js`
- [x] **40 名规程干员套件**：按 `PENDING_KIT_CHARS` 逐批编写并移除（现为空）。batch 1 极光 / 安哲拉 / 伊桑 / 星源（移植 mainline），batch 2–9 本树实现：慕斯、灰喉、拜松、卡达、摆渡人、夏栎、霜叶、烈夏、真理、铸铁、陨星、杰克、蓝毒、星极、海沫、吉星、复奏、奥尔加、阿米娅、青枳、芬、奥斯汀、䌷、车尔尼、暴躁铁皮、云迹、乌啾、风絮、水灯心、罗比菈塔、褐果、折光、Miss.Christine、渡桥、旅骨、乌有。测试 `test/content/kits_ver_act3.test.js`（40 套件全部技能手写 + 数值断言）、`test/versions/versions-keying.test.js`
- [x] **新盟约（batch 1）**：`bonds/regulation.js` 的「聚合」与「伊比利亚」——聚合按成员攻击范围每秒回血/元素并给 3 人减伤；伊比利亚每次伤害叠 10 层 10 秒法术 DoT，6 人翻倍、减速、20% 弹射 300% 攻击力。伊比利亚自己的 DoT/弹射（`bond:iberia` tag）不再触发本盟约（曾导致 6 人弹射递归到 hook 深度上限，规程 golden `coop2-HARD-4` 记录到该缺陷）。测试 `test/versions/versions-bonds.test.js`
- [x] **新盟约（batch 2）**：「乌萨斯」成员 ATK/HP 加成、击杀叠 2（6 人 4）层、6 人受伤按比例转 10 秒生命流失与阻挡期间每秒法术伤害；「莱塔尼亚」成员与召唤物 ATK 加成、敌人死亡召唤「小节」（6 人上限 20 + 30% 改为「乐部」并给成员攻速 +20）、我方干员死亡额外召唤。测试同 `test/versions/versions-bonds.test.js`（4 个新盟约共 4 项）
- [x] **boss_11–17**：`enemy_9029_acfnc` / `_2`（械：攻击召唤量变之械、20% 血召唤冲击之械）、`enemy_9035_acspider` / `_2`（蛛：每 25% 血获得 50% 双闪+迷彩、50% 血酸雨、周期缚网）、`enemy_9037_aceel` / `_2`（电：攻击附带神经损伤、未阻挡护盾、被阻挡消耗并强化下一击、离子环波）、`enemy_2124_dyjsfg`（矩兽：阻挡/停止时 35% 减伤否则 90%、2.5s 践踏、40% 血过载、死亡清场+全体物理伤害）。测试 `test/versions/versions-bosses.test.js`；部分细节（跳跃/方向减伤/天气雷击）为近似
- [x] **程序化敌人覆盖**：`enemies/procedural.js` 对无手写套件的版本敌人生效（仅版本数据；默认数据/插件内容集保持原查找，golden 不变）。96 个规程新增敌人：**23** 个按天赋签名复用已有套件、**40** 个由通用天赋组处理器覆盖（减伤/增攻/闪避/流血中毒/死亡爆炸/践踏/巨体/被动/暴击/首击/射击叠层/减速/束缚/召唤/过载/移速/光环/吸血）、**7** 个 boss 已单独实现；合计 **70/96**。测试 `test/versions/versions-enemies-procedural.test.js`（全部 96 个生成+运行 0 错误，覆盖集合钉住）
- [x] **官方敌人机制（26 个）**：`enemies/regulation.js` 手写套件覆盖剩余全部 26 个（重生的锋盔学徒、死亡爆炸+寒冷的冰原卫法、三种寻路者弹药、补给车光环、乐团双姿态、投石机首击、掷弹兵轻量、推进者受阻挡强化、漂游蟹神经损伤、雪山双姿态/冻结破除、量变之械首击双倍、影役阻挡光环、丛生首击禁疗、食人花吞噬、帕拉杜利斯冲锋、搏命养家者警戒/减伤）。测试 `test/versions/versions-enemies-official.test.js`；部分细节（吞噬/冲锋/双姿态切换节奏）为近似
- [x] **规程敌人 96/96 覆盖**：23 个签名复用 + 40 个通用天赋组 + 7 个 boss + 26 个官方套件；`test/versions/versions-enemies-procedural.test.js` 的覆盖集合现为零未覆盖
- [x] **规程 garrison（141 个）**：131 个复用现有 `SERVER_ADD_BOND` / `GAIN_BUFF` / `SERVER_GAIN_EQUIP` 等类型处理器；新增 5 类 prep handler（自身出售价 +N 上限、免费刷新升级上限、场上携带装备干员加层、战斗结束存活干员加层、临时层转换占位）并补 `piece.sellBonus` 到出售结算。测试 `test/versions/versions-garrisons.test.js`（全覆盖 + 4 项行为）
- [x] **规程 band 元数据**：`buildBands` 从官方 `activity_table` 的 `skillInfoDataDict` / `effectInfoDataDict` 写入 `bands.json`（44 个新 band：ACTIVE 25 / PASSIVE 13 / NONE 6；目标 COMMON_CHESS 11 / NO_TARGET 10 / SHOP_SLOT 2 / MAP_TILE 2；可用 ROUND_RESET 17 / ALL_LIMIT 3 / DEFAULT 22 / COOLDOWN 2；含 cost / unlockType / HUD）。默认数据 `bands.json` 逐字节不变。测试 `test/versions/versions-bands.test.js`
- [x] **规程 band 的可用模式**（修复）：官方 act3 用 `bandDataListDict[].inactiveModeIdList`（不在哪些模式提供）而不是允许列表；版本构建曾把它写成空的 `modeTypeList`，`bandAllowed` 视为「任何模式都不可用」→ 规程选队一个策略都选不了。现版本数据写 `modeTypeList: ['SINGLE','MULTI']` + `inactiveModeIds`，`GameData.bandAllowed` 按 `modeId` 排除（极速 31 个、单机等级 60 个、联机 61 个）；默认数据无该字段。测试 `test/versions/versions-bands.test.js`
- [x] **规程 band handlers**：**B1–B7 完成**。B1 被动 5 个；B2 `g.bandSkill` intent + 经济类 10 个；B3 选干员 7 个 + 4 个战斗标记 + 官方解锁链（`skill.stages`）+ 伊比利亚；B4 地块/商店格 4 个 + 玩家级标记；B5 无 key 技能 4 个 + 准备期被动 5 个；B6 7 个 `auto_chess_effect_replace`（5 个复用现有盟约 6 名实现、维多利亚借装备、阿戈尔整备区召唤）；B7 `band_random` 追随者们（每次休整期 2 个随机指令二选一替换，`g.bandSkillChoose`，只替换指令不换策略/被动）。测试 `test/versions/versions-bands-skills.test.js`、`test/content/bands_marks.test.js`、`test/content/bands_replace.test.js`、`test/versions/versions-band-egir.test.js`、`test/versions/versions-band-instructions.test.js`
- [x] **[汇总]** **其余规程内容**：下方 189–195 的具体条目（装备/盟约规则、hidden core、地图/指令/寻宝与 top-3 统计）均已完成；141 个 garrison 与 54 个 band effect 已完成。
- [x] **26 个官方模式**：`config.modes` 的 26 个模式（入门 / 极速 / 规程等级 1–20 / 四档多人）全部由数据驱动；每模式有完整回合表（模板、boss/hidden 回合、spRounds、enemyScale、stage 池），`test/versions/versions-modes.test.js` 校验全部 26 个并用 4 个代表模式跑到 PREP。大厅把 4 个难度映射到规程等级 1 / 5 / 9 / 15（`officialModeId`）；20 级单独选择器留 P3 UI
- [x] 核心盟约二选一（个人）**服务端完成**：`g.coreBond`、两组随机核心盟约、落选组进禁用并重建池/自选库存（`Match.coreBondGroups` / `phases.applyCoreBondChoice`，默认盟约无变化；选择器 UI 随 P3）
- [x] 核心优先禁用（规程）：`GameData.bondsExclude` 按官方多人录像（BV1hmWL6fEmQ；研究文件未随仓库保留）——有核心盟约时只看核心，全部核心灰才禁用；无核心时才看附加盟约。初雪（谢拉格灰 + 协防亮）因此离场，多核心留任一、无核心随附加；`pool` / `coreBond` 重建 / 自选库存 / 具名奖励共用。默认盟约保持原「全部盟约联合」判定。测试 `test/versions/versions-corebond.test.js`
- [x] 自选无特质、按阵营分盟约：`shared/diy.js` 的自选记录取槽位身份（`garrisonIds: []`）与干员的派生盟约（`backups.diy.operators[charId].bonds`），非盟约表原样复制；Ⅴ/Ⅵ 各 0–2 由 CUSTOM_CHECK 实现。测试 `test/data/diy.test.js`（默认数据）与 `test/versions/versions-custom.test.js`（规程）
- [x] 装备区（服务端）：独立 5 格 `equipHand`（`economy.equipHandSize` = 官方 `constData.maxDeckEquipmentChessCnt`），购买/获得进装备区、从装备区装备、装备区参与合并；默认盟约仍与手牌共用（`equipHandSize` 缺省 0）。测试 `test/versions/versions-equipment.test.js`；UI 随 P3
- [x] 每干员装备容量：版本构建写入官方 `charChessDataDict[].equipSlotNum`（非 2 时）到 `chess.json equipSlots`，`GameData.equipSlotsOf` 覆盖 `equipPerChess`（Ironhide 4 / 6，其余 2）；装备/替换、invariant、bot 与装备区 UI 均按干员容量；`shared/standIn.js IDENTITY_FIELDS` 携带该字段。测试 `test/versions/versions-equipment.test.js`
- [x] 招募例外 `recruitTierExempt`：不是 gamedata 字段，而是版本档案标记（`tools/versions/act3autochess-v3_1.mjs` 只写 `chess_char_5_22_a`）。构建给普通/精锐两条记录写 `recruitTierExempt: true`；`effectsMeta.rollChess` 的 `tierExemptChess` 只放行「有标记、隐藏、非精锐、非自选、不在普通库存、未被禁」的那一条，`SharedPool._eligible` 只让它绕过 `maxTier`、保留真实阶级。`equip_destory_first_bond_char`（简易通讯机）已实现，寻呼模块不继承。测试 `test/match/ironhide-items.test.js`、`test/versions/data-versions.test.js`
- [x] 隐秘核心端到端：规程 solo NORMAL+（⟨等级5⟩+）/ co-op HARD+（⟨险境⟩+），Σ 激活层数 > 350/1200 且 team LP > 1，R14 胜利后进入 R15；未通过不影响通关。测试 `test/versions/versions-hidden-core.test.js`；阈值 350/1200 仍 `[ASSUMED]`
- [x] 隐秘核心/领袖/联防复核：Hidden Core 350 / 1200、R14、solo NORMAL+ / co-op HARD+ 与上游一致；领袖共享血池（`bossHpScale.perPlayer`）与超时 150 s 后 1 LP/s；联防 `layerGainsEnabled: false`（`fields.js` 拒绝战斗内加层），HP/SP/位置继承与漏怪满血。测试 `test/versions/versions-config-rules.test.js`，行为覆盖 `test/versions/versions-hidden-core.test.js`、`test/versions/versions-boss-top.test.js`、`test/match/finalAssault.test.js`
- [x] 地图规则：MAP09 双方隐匿地块（`tile_duel_grassland`：双方地面单位获得隐匿、被阻挡显形、解除阻挡立即恢复——官方 `enemyStealthRestoreSec` 0 即「草丛秒数」、离开清除；`tiles.v.tileKey: 'tile_duel_grassland'`）；m12 加速地块（`tile_speedup` +25 ASPD / ×1.5 移速）；Boss 受击区（7 个 act3 首领的 `hitArea` 已随数据生成）；茧隐匿索敌与「淤困之茧」捆绑（Net 只选可选中目标、茧捆绑一格并自损 4 %/s）；萨卡兹亡语（子裔寄生者周围击杀召唤大君之赐）与延迟召唤（自助出餐终端按技能 CD 召唤）；莱塔尼亚召唤改为**友方 token**（小节/乐部，可阻挡地面敌人并自损）。测试 `test/versions/versions-map-rules.test.js`、`test/versions/versions-cocoon.test.js`、`test/versions/versions-enemies-official.test.js`、`test/versions/versions-bonds.test.js`
- [x] 指令（主动策略）：服务端 `g.bandSkill`、客户端点击/拖放与目标选择、每回合次数/资金/冷却显示、追随者们的指令替换（B7）；变换策略仍待核对
- [x] **领袖战 top-3 伤害统计**：`config.bossDamageStats`（官方 30/60/100 阈值）存在时，`m.public.bossHp.top` 下发共享领袖血池的前三名（玩家、伤害、占最大生命百分比），顶栏领袖胶囊显示；测试 `test/versions/versions-boss-top.test.js`
- [x] 寻宝人：band 侧「模拟宝藏」（触碰永久消失、存活给钱、所在格无法部署、休整期只读可见、客户端放置预览、身体重叠判定）与机器人使用（`botTreasureTile` 选路线外可部署格，`botPrepEndSteps` 在准备就绪前发 `g.bandSkill`）。测试 `test/versions/versions-treasure.test.js`、`test/content/bands_marks.test.js`、`test/match/bot-treasure.test.js`；装备报告 tab 已由 P3 完成
- [x] **组合装备（#944）**：获得另一半即合成，包括穿在干员身上的搭档；成品未装备，回到装备区。休整期结束的发放（`deferMerge`）只收下这一半并标 `pendingFusion`，下个准备期开始 `checkItemMerges({ releaseDeferred: true })` 再合成，开战前不会卸下搭档；商店购买、奖励领取与画卷复制走同一路径。一次 `onMerge`、两个组件各一次 `onDestroy`（reason `fuse`），没有 `onEquip`。测试 `test/match/item-fusion.test.js`
- [x] **装备研究按 `trapId` 索引**（与上游一致）：赛季复用物品 id 时不再串味——规程 5_05 是「天马之盔」而不是 act2 的「拟态物质」，5_08「佣兵名牌」不再套用突变细胞规则；商店排除与规则表改按效果 id 查找。测试 `test/versions/data-versions.test.js`
- [x] **#943 莱塔尼亚**：任意敌方单位被 `killed` 即按 `summon_prob_*` 召一只小节；六名不同成员时按 `big_prob_*` 改为乐部、自身干员被击倒额外召一次、上限 20（否则 10），只数该玩家自己的存活召唤。召唤物是**不占 `_occ` 的移动 token**：可以叠在干员/倒地身体上，`relocate` 直接拒绝，`blocking.js` 在出现过追击召唤物的战斗里按坐标扫描它们；`content/bonds/lethania.js` 按四向地面路径追击最近可选敌人，小节优先攻击出生格上的敌人（`birthCellTargets` / `birthLocalTargets`，局部集空后永久退出），空场时回到出生格中心；乐部每三次攻击后的下一次攻击命中两次。测试 `test/versions/versions-bonds.test.js`
- [x] **对局侧修复**：#932 暴躁铁皮（S1 清除异常并免疫、攻击范围内的友方、崩裂之击 1.7 格）；#934 极光/忍冬 与 #937 白铁 核对后与上游等价；#925 装备池；#939 MAP09 隐匿；#947 萨卡兹死亡替换；#946 阶段横幅去重（`phaseBanner` 对休整/作战/机变返回 `null`，机变只留 `轮到你选` 圆盘，单人也提示）。测试 `test/content/kits_ver_act3.test.js`、`test/versions/data-versions.test.js`、`test/versions/versions-bonds.test.js`、`test/ui/gameLogic.test.js`、`test/ui/turn-popup.test.js`

### P3 UI / 主题（8–12 人日）
- [x] 规程等级 1–20 的**服务端选择**：`room.setMode { modeId }` 接受版本自己的模式（`config.modes`，如 `mode_single_7`），同步房间难度与 `content.modeId`；测试 `test/server/lobby-versions.test.js`
- [x] ~~房间**等级选择器 UI**（`screens/room.js` VersionLevelPicker，含 极速模拟 + 等级1–20 / 联机四档）~~ —— owner 2026-11-18 明确要求删除（联机四档与难度 tab 重复）：房间栏不再放「选择模拟协议」下拉，协议模式由难度档位映射（服务端 `room.setMode` 保留）。简报**核心盟约二选一 UI**（`screens/briefing.js` CoreBondChoice，`g.coreBond`）保留；测试 `test/server/lobby-versions.test.js`
- [x] **装备区 5 格 UI**（`public/js/ui/equipRow.js`：`m.private.equipHand` 抽屉、点击装备 → 选有空栏的场上/手牌干员 → `g.equip`）；测试 `test/ui/equip-area.test.js`
- [x] **band 技能按钮与目标选择 UI**（`ui/bandSkill.js`：`m.private.bandSkill` 的名称/消耗/剩余次数/冷却，`NO_TARGET` 直发、`COMMON_CHESS`/`SHOP_SLOT` 目标列表、`MAP_TILE` 行列选择 → `g.bandSkill`；服务端视图 `views.js bandSkillView` 走官方阶段链与实时价格）；测试 `test/versions/versions-band-skill-view.test.js`、`test/ui/band-skill.test.js`
- [x] **指令替换 UI（追随者们）**：休整期显示本次 2 个候选指令（效果名 + 策略名），点选发 `g.bandSkillChoose`；`m.private.bandChoice` 下发候选与已选，策略与被动不变；测试 `test/versions/versions-band-instructions.test.js`
- [x] **装备报告 tab**：本局信息抽屉新增第三页（仅 `economy.equipHandSize > 0` 的版本），先列装备区，再按场上 → 手牌 → 临时整备区列出每名干员已装备的装备与官方效果文本；`ui/enemyDrawer.js equipmentReport`；测试 `test/ui/equipment-report.test.js`
- [x] **选择自编（CUSTOM_CHECK）**：`config.timers.enterSteps` 含该步骤且**任一存活玩家**有自己的自选编队槽位时，选完策略后进入 30 s 的选择界面（没人配置自选时直接跳到协议启动；无自选槽位的玩家与 AI 自动就绪）；玩家从自己的自选编队中带 **5阶/6阶各至多 2 名**（`g.custom`），确认（`g.customReady`）后应用 `setDiy` + 重建自选库存，再进入协议启动；超时按当前选择；默认盟约（act2autochess）与规程均由 `tools/build-data.mjs` 在 `enterSteps` 中保留该步骤（30s、hint 10、选择自编），运行时按玩家自选判定是否进入；局前步骤页头最多 3 步（`preGameSteps` = `min(3, enterSteps.length)`，协议启动不编号）。测试 `test/versions/versions-custom.test.js`、`test/ui/custom.test.js`
- [x] **规程 HUD**：顶栏的版本标记（`ui/hud.js versionMarkModel`：只返回 `{label}`（「规程·序列Ⅰ」）；模式名是单独的 `DifficultyTag`；默认盟约显示「第二期下半」）；加上既有的策略条、指令按钮、装备区抽屉；左上放大镜改开官方 `MatchInfoDialog` 本局信息弹窗（`MatchEnemies` + `MatchInfo banned="byBond"`），弹窗底部按钮再切到敌方情报/装备报告辅助抽屉（旧 `EnemyDrawer` 紧凑本局信息页移除）。测试 `test/ui/hud-version.test.js`、`test/ui/match-info.test.js`
- [x] **左侧策略介绍 / 同盟盟约速查（两版本共用，官方化）**：点队伍栏头像（含自己）展开官方三列浮窗（盟约 / 场上干员 / 策略方块），策略方块点击弹出 `STRATEGY // 我的策略` 或 `{玩家} 的策略` 说明（策略名 + 效果名 + 富文本描述），点浮窗外收起；自己的干员在 `m.private.boardOps` 缺失时由 `boardOpsFromPieces(m.private.board)` 兜底，空列为官方 `icon_noinfo` 空态，支持 Esc 收起。服务端 `g.peek` / `m.peek` 按观众回其他座位在场干员 + `m.private.boardOps` 回自己在场干员。代码 `server/match/match/{peek,views,intents,messaging,platform}.js`、`server/match/player/views.js`、`server/match/gamedata.js`、`public/js/ui/{teamPanel,gameActions,watchBonds}.js`、`public/js/screens/game.js`、`public/css/screens/game.css`；测试 `test/match/peek.test.js`、`test/match/teammate-flyout.test.js`、`test/ui/team-flyout.test.js`
- [x] **右侧策略查看（两版本共用，官方化）**：照客户端 `autochess_skill_panel` 在右上（下移 234 单位）画 `bg_skill_bottom` + `ic_skill_detail`「查看」底板与 `bg_skill_band` 圆盘策略图标（`dc_skill_band_active/passive/locked` 环态）；点击打开 `autochess_hud_skill_detail_dialog` 同款右侧详情面板（`bg_skill_detail` 九宫格，`SourceHanSansCN-Heavy` 标题 + 1px 分隔线 + `NotoSansHans-Medium` 描述、`dc_skill_detail_scrollbar` 滚动条），点外部 / Esc / 再次点击 / 切换阶段回合关闭；`game.js` 支持自己与侦察队友的策略。代码 `public/js/ui/bandViewer.js`、`public/js/screens/game.js`、`public/css/screens/game.css`；测试 `test/ui/band-viewer.test.js`
- [x] **战斗进入（协议启动）官方中层素材**：按客户端 prefab `autochess_battle_ready_state` 几何重写中间场景：官方 `rhodes` 俯视蓝图经 2× Lanczos+锐化派生 `rhodes_hd.png`/`rhodes_outline_hd.png` 直接渲染（`rotate(58.3deg)`、519×868.5、同盒低透明叠加，移除重滤镜投影，不再用 CSS mask 剪影）+ 全屏暗蓝 `bg_terrain` 等高线 + `bg_ring_slice`/`bg_ring` 双环 + `bg_deco3`/`bg_deco2` 与节点 + 官方 `title_deco.png` 牌匾（之前误用模式选择的 `training_rhodes_island` 等 23 张提取层已移除，`battleReady/` 7 张，`BOOT_ART` 16 项）；**Spine 干员/小怪/Boss 模型与 `warmBootSpines` 预热按用户要求暂时移除**，加载界面只保留官方背景/名卡/标题。测试 `test/ui/protocol-boot.test.js`（3 项）、`test/ui/protocol-boot.e2e.test.js`（6 项）与 Puppeteer 单人/多人截图。
- [x] **商店不可购买置灰减淡**：不可购买卡片只保留官方 `disable_color.webp` 单层灰罩（去掉叠加的 `rgba(91,91,91,.6)` 底色与立绘/道具/图标额外压暗，禁用态滤镜恢复与启用态一致）；测试 `test/ui/playtest5-ui.test.js`。
- [x] **冻结商店中不可购买卡片只灰一半修复**：`.shopbar .scard.is-frozen::after` 的 `height: .66rem` 漏到 `.is-disabled` 卡片上导致官方灰罩只铺顶部一条；禁购灰罩补 `height: auto`，冻结冰罩收窄为 `:not(.is-disabled)`；测试 `test/ui/playtest5-ui.test.js`。
- [x] **商店装备槽左移与卡面排版/立绘放大**：装备槽移到升级卡之后、干员卡之前；底栏职业角标/名字居中对齐；立绘放大至 `1.06rem × 1.46rem` 并改更大掩罩；测试 `test/ui/playtest5-ui.test.js`。
- [x] **风笛 S2/S3 官方特效覆盖**：`render/vfx/skills.js` `FX_COVER` 新增 `skchr_bpipe_2:['charge']`、`skchr_bpipe_3:['buff']`，由官方 `bpipe_skill_02_start/_hit` 与 `bpipe_skill_03_buff/_buff_02` prefab 代替程序橙色 charge / 通用 buff；测试 `test/render/vfx-procedural.test.js`。
- [x] **准备就绪按钮官方化**：`ui/hud.js` `ReadyToggle` 接入 `RegReadyFace` 渲染官方 `panel_prep_ready`（含青绿标准/灰色取消两态、框光动画、按键底座），保留 `.readybtn` 交互与 aria；无 pack 回退旧样式；测试 `test/ui/visual-contract.e2e.test.js`。
- [x] **冻结卡片冰霜层与结算阵容快照**：`.scard__ice` 独立图层（z6）绘 `ice_matte.png`+`icon_ice.png`，取消 `:not(.is-disabled)` 限制，禁购冻结卡同时显示灰色 disable 盖层与冰霜；`PlayerState.finalLineup` + `PlayerRound.snapshotLineup()` 在淘汰清空前保存阵容，`buildResult` 输出它，修复结算页 NO INFO / 首字母占位；测试 `test/ui/playtest5-ui.test.js`、`test/match/results.test.js`。
- [x] **模拟中断去除手绘面板**：`endPlateOf` 不再为最终攻势失败/全员淘汰返回 `abort`，改由官方回合结算弹窗与官方结算页承接；测试 `test/ui/boss-plates.test.js` 与 `test/ui/boss-plates.e2e.test.js`。
- [x] **盟约战斗中切看队友与头像双击直切**：`server/match/match/watch.js _watchClient` 仅在规程限制自己战斗期间切换，盟约允许战斗中切到队友实时战场并返回；`public/js/battle/observe.js` 同步；`public/js/ui/teamPanel.js` 新增 `avatarDblClickWatches`，双击队友或自己头像直接切换（自己在观战时返回）；测试 `test/match/observe.test.js`、`test/match/clientCombat.test.js`、`test/match/watch-bonds.test.js`、`test/ui/prep-dblclick.test.js`。
- [x] **空弦护盾方图特效修复**：`tools/local-extract/fx-official-overrides.json` 钉住 `char_332_archet` 仅用 `archet_glow`，重生成 `public/js/render/fx/official.js` 移除全不透明黑底的 `ray_70` 方格文理；测试 `test/render/fx-local.test.js`。
- [x] **3D 地板旧缓存修复**：`/data/local-assets.json` 改由 `assetViews` 合并 committed+per-machine 清单并输出内容哈希 URL（场景/光照图/地板贴图不再被无哈希清单固定在旧缓存）；`board3d/load.js` 新增 `urlHashOf` / `sceneCacheKey` 使 IndexedDB 场景缓存随哈希变化；测试 `test/server/short-routes.test.js`、`test/render/board3d-scene.test.js`。
- [x] **协议页难度选择选中态照抄上游**：把上游主线 `DifficultyCard` 的 `StampRing` 手绘圈 + 白底勾选块 + 「已选定」章和对应 `lobby.css` 选中规则原样移植到 Hub `ProtocolCard` / `hub.css`（左移卡片、强调色光晕、-6° 章位弹入）；测试 `test/ui/hub-backdrop.test.js`。
- [x] **mod 房间对局中改皮肤实时生效**：`MatchProxy` 新增 `setSkins` 转发（`server/match/host/proxy.js`），worker `entry.js` fallback 对缺失实现返回 `ROOM_STARTED`；`Lobby.skins()` 等待 Promise 应答（失败 INTERNAL），修复插件/版本房每次改皮肤都误弹「这台服务器不接受皮肤选择，只有本机保存」。测试：`test/server/lobby-skins.test.js`、`test/plugins/host-ipc.test.js`。
- [x] **插件持久缓存、全量后台预下载与中转下载**：`pluginCache.js` 按 `cs:`/`vs:`/`p:` 分组持久缓存校验字节（HTTPS/localhost 用 Cache Storage `sp-plugins-v1`，旧纯 HTTP 用 IndexedDB `sp-plugin-cache`），LRU 上限 2 GiB，读出重算 SHA-256，损坏删除重下；`pluginCandidates` 中转（`/asset-mirrors.json` `fullSources`）优先、同源兜底，全部验证后落盘；`content.js` `fetchVisualDoc`/`fetchChecked` 接入本地缓存与候选源，`sha256.js` 无 SubtleCrypto 时分片让出主线程；`pluginPrefetch.js` 按 `/plugins/prefetch.json`（目录外观集 + 服务端 `contents.known()` 内容集）6 路后台预下载全部解析/素材并写入 `pluginPrefetch` store；`ui/pluginCacheSection.js` 设置页管理界面（后端、占用、上限、状态、自动预下载开关、立即预下载、清除）；`tools/relay/sp-relay.nginx.conf` 增加代理缓存 `/cs/` `/vs/` `/p/`（90 天 immutable）与 `/plugins/{index,prefetch}.json`（no-cache）。测试 `plugin-cache.test.js`、`preview.test.js`。
- [x] **mod 房间重进复用已校验内容**：`content.js` 新增 `roomDocs`（`vs` → 已校验房间/默认外观 overlay，最近 4 份，进行中共享、失败不缓存），`installContent` 离开再进同一 mod 房间直接复用，不再每次 `no-cache` 重下并 `checkVisualDoc`；`checked` 页内内容集缓存 2→4 套且命中时同步 `apply`（无 `loading` 闪烁，`apply` 写 `cs`）；服务端 `Session.checkedCs` + `lobby.markChecked` 让同一在线页面重进/旁观/接管同 `cs` 的 mod 房间座位直接 `ready`，断线、失败、拒绝同意后清除重新校验。测试 `plugins-client.test.js`、`plugins-content.test.js`、`lobby-plugins.test.js`。
- [x] **商店不可购买置灰与 LEVEL 罗马数字**：按官方客户端 `autochess_shop_card_item` prefab 的 `disable_matte`（`Sprite:disable_color`，155×187，贴在卡片最上层），在 `css/screens/game-shop.css` 官方覆盖块为 `.scard.is-disabled:not(.scard--sold)` 加 `::after` 灰色罩层（`themes/ac_n_initial/sprites/disable_color.webp`，RGBA 91,91,91,153，z-index 5，确认条与冻结锁仍在其上；价格徽章资金不足继续用 `cost_bg_2`）；`ui/shopBar.js` 新增 `romanLevel(n)`，LEVEL 卡数字改为官方罗马数字 I–VI；`playtest5-ui.test.js` 覆盖。
- [x] **休整期商店栏官方化（按 prefab 实测几何重构）**：对照客户端变体皮肤 AB `ac_n_initial` 的 `prefabs/shop/panel_shop_main.prefab`、`autochess_shop_card_item.prefab` + battle AB 的 `autochess_shop_bond_item` / `autochess_shop_cost_item` / `autochess_main_money_item` 与网上官方实机截图，重写 `screens/game-shop.css` 官方覆盖块（保留 1-252 行旧规则）并重构 `ui/shopBar.js` DOM：根全宽 286px 贴底、整体右对齐到 x=1736；LEVEL 升级卡 112×190（`frame_matte`/`frame`/`frame_glow`/`icon`/`level` 小牌/`deco_up`/`deco_down`/`repeat_line`/`stripe_line`，满级/禁用用 `upgrade_max`/`upgrade_disable`，顶部居中凸出价徽）；干员/道具卡 155×187（`bg_black`+`frame_lv1/2/3`、立绘右贴、左上 26px 阶数徽 `img_chess_level_N`、顶部凸出价徽、竖排盟约 154×58、底部职业图标 24px+名同行；隐藏 `.scard__skill` 与 `.scard__sub` 但保留 DOM，道具卡 `deco_item`+93px 居中图且无描述）；已售槽仅深黑斜纹+文案，空槽用 `bg_empty.png` 官方 `[ NO INFO ]`；冻结底条 `ice_matte`+`icon_ice`；右侧资金栏 192×213 `bg_close` + 顶部 99×39 `bg_money` 横向金边资金徽章（数字右对齐）+「当前资金」+ 底部 `icon_x`/`close_text_shadow` 大 × 与「收起」竖排；工具栏 330×76、冻结/刷新 168×72 官方胶囊（`frozen_bg_normal`/`frozen_bg_unselect`/`refresh_bg_normal`/`bg_lock`，图标随状态切换 `frozen_icon*`/`refresh_icon*`，刷新价徽悬浮上方）与右对齐剩余人数暗条；保留两段确认、D/R/F、冻结/解冻、刷新、收起、奖励/道具/自选/补位/合并提示与折叠 `.shopbar-tab`。Puppeteer 1920×1080 实测与 prefab 几何一致、console 0；测试 `test/ui/playtest5-ui.test.js` 官方素材/尺寸 token 守卫等定向 105 pass。复检修正：禁用/满级升级卡改用官方烘焙底板 `upgrade_disable.png`/`upgrade_max.png`（隐藏自绘 frame/glyph/LEVEL 叠加，仅保留大数字与标签）；盟约列表 `justify-content: flex-end` 紧贴名字行；自客户端 AB `arts/profession_no_shadow_hub` 提取 8 个方形白色职业图标至 `public/assets/ui/prof/icon_profession_*.png`（`shopBar.js` `profGlyphUrl`）替换原先被压扁的宽图；`当前资金` 进 en/ja/ko/zh-TW 翻译包；`收起` 垂直居中并留底距、`bg_close` 减淡压暗、工具按钮字重 500；再按官方实机截图对齐：干员/道具卡底部青绿渐变页脚（顶部亮青细线 + `STRONGHOLD PROTOCOL` 微字，`.scard__class`）内白色方形职业图标 + 干员名（`.scard__prof` 22px、`.scard__name` 19px 粗体）；立绘 `top: 0` 保留头顶留白；`.scard__water` 用首个盟约图标的大号灰色水印；盟约列表无底条、字号 .165rem 白字；卡片/刷新价徽金边深底亮黄字，禁用/满级升级卡价徽银灰且隐藏键帽；资金栏隐藏「当前资金」文字、收起改横排青色「收起 ✕」；`当前资金` 在 en/ja/ko/zh-TW 翻译包登记。按实机反馈再修（2026-12-19）：`.shopbar` 加 `transform: scale(1.2); transform-origin: 100% 100%` 整体放大（rem=88.6 实测升级卡 119×202、卡 165×199、资金栏 204×227 CSS，对齐官方实机截图卡≈166 CSS）；新增 `public/js/ui/shopChibi.js`（`PIXI.Assets.load` 加载官方 Spine 3.8 数据，Idle 循环 `timeScale=.5`）把 `ac_n_initial` 变体 AB 的 `trap_1096_acshopup`（`panel_shop_main` 节点 `fold_mask_spine`，三件套 `public/assets/local/ui/shop/trap_1096_acshopup/`）挂到资金栏 `.funds__chibi`（174×196），收起/展开时销毁重建、加载失败静默；页脚 `STRONGHOLD PROTOCOL` 徽记改用客户端 Texture2D `dec_stronghold_protocol.png`（`[uc]autochessbattle`，192×24，`public/assets/local/ui/shop/`，mask 着色）并改左强右弱 teal 横向渐变；测试 `test/ui/playtest5-ui.test.js`。再按反馈修正刷新/冻结按钮与价格徽章：工具按钮与图标改用 `ac_n_initial` 变体 AB `btnsmall` 新版素材（167×72 蓝/168×72 金平面按钮、`bg_lock`、31×31 黑方块 `frozen_icon*`/`refresh_icon*`），价徽改用 battle AB `cost_bg_1.png`/`cost_bg_2.png`（1:1 客户端 48×40 贴图作 `.shopbar .hex` 背景、去除自绘六边形），FREE/免费刷新用 `cost_free.png`，`bg_money`/`icon_x` 同批换新，14 张素材存 `public/assets/local/ui/shop/skin/`；工具按钮 1.68×.58rem、图标左置 .19rem、文字居中偏右、恢复下方 keycap（复用玩家快捷键 F/R）；`shopBar.js` 新增 `skinUrl()`。最后按官方实机截图全面对齐（2026-12-19 18:01 反馈）：`.shopbar__tools` 上移至 bottom 2.36rem，剩余可放置角色改右对齐半透明暗条（无左绿线、字号 .185rem）；冻结/刷新按钮字重改 500（Medium），keycap 放大为深灰底 `rgba(56,59,58,.96)`+2px 浅灰边+白字 `.20rem` 高 .30rem，仍显示本项目快捷键 F/R；价徽 `.shopbar .hex` 放大至 .48×.40rem 并加金色 drop-shadow 微光，卡片价徽凸出减至 top -.11rem、升级卡 -.16rem；启用 LEVEL 卡底色对齐 prefab `#0f7463`（`#12806c→#0f7463→#0b5c50`）；干员/道具卡页脚加高至 .60rem、名字 .23rem/职业图标 .25rem、STRONGHOLD decal .54rem，右下新增客户端贴图 `frame_bottomtxt.png`（`frame_lv2_bottomtxt`，`ac_s_closur`，132×8 = AUTO CHESS SYSTEM）mask 微字；水印缩至 .74rem/`invert(.45)`/opacity .30，盟约字号 .18rem；资金栏「收起 ✕」上移 bottom .36rem 并新增官方 A 键帽（`.funds__key`，居中 bottom .07rem），`game.js` 支持按 A 在 PREP/SP_DRAFT/ROUND_START 切换收起（未占用重映射快捷键且无弹窗时）；`test/ui/playtest5-ui.test.js` 断言同步。按钮/整体比例修正（2026-12-19 18:20 实测）：官方按钮贴图 167×72 含透明边，实际亮色板块约 145×57；此前把 `.toolbtn` 压成 1.68×.58rem 导致纵横比与显示大小失真，现改回 prefab 原尺寸 1.68×.72rem（top .04rem，背景 100% 100% 不再压扁）、图标左距 .27rem，工具区 bottom 2.48rem，整套 `.shopbar` 缩放由 1.2 调为 1.37，使真实浏览器视口（rem≈90.7）下卡框 257 物理 px、冻结按钮可见板 242×81 物理 px 与官方 2559×1440 截图一致；上文 1.2× / .58rem / .19rem / 2.36rem 旧数值以本段为准。悬停暗化修复（2026-12-19 18:28）：实机反馈冻结按钮悬停时变暗蓝灰底、深色字几乎看不清，根因是旧基础规则 `.toolbtn:hover:not(:disabled)`（特异度 0,3,0）高于 `.shopbar .toolbtn--ice`，用 `background` 简写把 skin 背景图清成 none 并铺 `color-mix` 深色底；官方覆盖块新增同特异度选择器 `.shopbar .toolbtn--ice:hover/active:not(:disabled)`、`.shopbar .toolbtn--ice.is-on:hover/active`、`.shopbar .toolbtn--amber:hover/active` 分别重新声明 `frozen_bg_normal`/`frozen_bg_unselect`/`refresh_bg_normal` 背景与文字色，悬停/按下均保持官方亮蓝/金黄按钮；puppeteer hover 实测背景图与文字色正常，`test/ui/playtest5-ui.test.js` 增补对应断言。按钮键帽与文字居中微调（2026-12-19 18:35）：工具按钮盒恢复 168×72 后，`.toolbtn` 改为 `padding: 0 0 .18rem .54rem`、图标 `left:.19rem; top:37.5%`（对应 prefab 中 bg 相对 hotspot y=-9/72、icon x=-41），使图标与文字垂直居中在按钮可见色板上，不再偏右下；`.toolbtn kbd` 与 `.funds__key` 缩小为 min-width .34rem、height .24rem、1.5px 边框、字 .16rem，资金栏「收起✕」下移至 bottom .29rem 紧贴 A 键帽；`test/ui/playtest5-ui.test.js` 断言同步。快捷键位置与按钮下移（2026-12-19 18:40）：F/R 键帽改为紧贴按钮可见色板底缘（按钮贴图实色板止于 52/72，`.toolbtn kbd` 由 `top: calc(100% + .02rem)` 改为 `top: calc(100% - .23rem)`，水平仍以按钮中心 `left:50%; translateX(-50%)` 居中，像官方一样挂在按钮正下方），`.shopbar__tools` 由 `bottom: 2.48rem` 下移到 `2.15rem`，使键帽底部正好位于卡片价徽上方并贴近商店主体；`test/ui/playtest5-ui.test.js` 断言同步。小人位置按官方修正（2026-12-19 18:44 反馈）：官方 prefab `panel_shop_main > fold_mask_spine > spine` 的 MonoBehaviour 带 `initialFlipX=1`，据此 `shopChibi.js` 默认水平翻转（`spine.scale.set(-s, s)`，纸在左/握拳手在右），不再像镜像；并按官方 184422 实机把角色放大定位到 `s = 0.48 * u`、中心 `96.7*u`、底部 `234.2*u`（prefab 盒 174×196）；`.funds__chibi` 高度改 2.24rem，`.funds` 加 `overflow:hidden` 让腿部像官方一样被资金栏底边裁切；资金栏「收起 ✕」字号缩至 `.21rem`（最小 12px）、X 图标 `.21rem` 对齐官方比例；`test/ui/playtest5-ui.test.js` 断言同步。总金额数字居中修正（2026-12-19 18:51 反馈）：`.shopbar .funds__hex` 改为 `display: block; padding: 0`，`.shopbar .funds__num` 绝对定位于 `left: 62%; top: 50%; translate(-50%,-50%)`（官方 1731/1844 实机截图中数字中心位于 bg_money 金边牌约 62% 处、而非贴右边缘），字号 `.21rem`/最小 12px、金色 `#ffc21a` + 微光，匹配官方数字高度与配色；两/三位数均在金边牌空白区居中不越界。总金额徽章去突兀感（2026-12-19 19:05 反馈）：按官方 1844/1905 截图实测，徽章可见区 149×48 物理 px（我们此前 143×46），官方数字用客户端 Novecentowide-Medium、颜色 #ffba00、无金色外发光；`.funds__hex` 调为 left .45rem / 1.02×.40rem 并保持资金栏顶部水平居中，`.funds__num` 改 `'Novecento Wide', var(--font-num)` font-weight 500、`max(calc(.236*var(--t)),13px)`、#ffba00、仅黑色文字阴影（去掉金色 glow）；Bender 700 数字偏粗偏亮是突兀主因；`playtest5-ui` 断言同步。总金额数字垂直居中修正（2026-12-19 19:15 反馈）：实测 `bg_money.png`（120×47）底部带透明边/阴影（不透明区 y0..42，金边 y1..36），金边视觉中心约在 CSS 盒的 42% 而非 50%；`.funds__num` 的 `top: 50%` 把字形压到金边下沿（字墨中心 rely .604，官方 1844/1905 为 .53-.57）。现将 `top` 改为 `42%`（水平仍 62%：官方数字中心在右侧数字槽约 63%，实测字墨中心 relx .637 对齐官方 .631），DSF1.333 复测 rely .553、无 console 错误，视觉与官方一致；`playtest5-ui` 断言同步。LEVEL 升级卡改用当前赛季 ac_n_initial 客户端素材并重做（2026-12-19 19:24 反馈）：升级相关素材拷入 `public/assets/local/ui/shop/upgrade/`（frame/frame_matte/frame_glow/level 45×10/stripe_line 112×188/upgrade_disable 112×189/upgrade_max 111×189/deco_up/deco_down/icon/check_* 共 14 张；旧 `public/assets/ui/shopPanel` 版为 111×175 且 level.png 75×73 不是 LEVEL 字条）；`game-shop.css` 重写 `.shopbar .lvcard` 覆盖块：启用态青绿底 `#17796a` + repeat_line + 新 stripe_line、deco_up top .27rem/deco_down bottom .07rem、frame 栈 top .365rem（frame_matte/frame/frame_glow 14px 九宫格）、glyph 居中、LEVEL 改用 `upgrade/level.png` 45×10 背景条（不再用 CSS 文字）、数字改 Novecento Wide 700 于 top .415rem、label top 1.25rem 高 .30rem 高字重、键帽居中底部 .12rem（显示实际快捷键 D）；禁用/满级用新版整卡 `upgrade_disable.png`/`upgrade_max.png`，隐藏 frame/glyph/LEVEL 叠加，仅保留 prefab 位置数字（top .78rem 灰白）与升级文案，价徽 `cost_bg_2` 灰版并修 `.hex__fill { color: inherit }` 使数字随状态变色，全商店价徽数字改 Novecento Wide 500；armed 确认态用 check_grad/check_frame/check_arrow/check_frame_fill；`test/ui/playtest5-ui.test.js` 断言同步新 upgrade 路径/字号/位置。修复数字整体右下偏移与升级键帽深色文字（2026-12-19 19:37 反馈）：根因是 `cost_bg_1/2` 48×40 图的可见金环中心不在盒中心（46.9% x / 43.8% y），而 Novecento Wide 数字墨迹在 1em 行盒中偏低（4× 实测文字中心 50% / 53.6%），叠加后所有价徽数字显得贴右下——`.shopbar .hex__value` 加 `position:relative; left:-.015rem; top:-.038rem` 把字墨对到金环中心；`.shopbar .funds__num` 改 `top:38%`、字号 `.20rem`（实测金徽数字居中、墨高分比 48% 对齐官方 46%）；`.shopbar .lvcard__num` 改官方薄荷色 `#64f5d8`、字号 `.50rem`（最小 30px），`.lvcard__label` 改 `#a3fbe9`；旧基础规则 `.lvcard__key` 的 `!important` 把键帽字/底/边覆盖成深色透明，现 `.shopbar .lvcard__key` 用 `!important` 以更高特异度恢复官方深灰底+浅灰边+白字；`playtest5-ui` 断言同步。干员购买卡对齐官方（2026-12-19 19:48/19:54 反馈）：干员立绘改用客户端官方蒙版 `mask_char`（`ac_n_initial` 变体 AB `arts/shop/card/mask_char` 155×187，亮度转 alpha 存 `public/assets/local/ui/shop/skin/mask_char.png`）叠加在整张 1.55×1.87rem 卡面（`-webkit-mask-size:1.55rem 1.87rem; position:-.525rem 0`），立绘只在右上区域羽化显示、四边柔和渐隐并比原来明显缩小；禁用态立绘改 `saturate(.78) brightness(.84)` 不再压成灰黑；资金不足卡片点击不再进入 armed 状态、不再绘制「无法购买/资金不足」红条覆盖下半卡（`tapCard`/`tapLevel` 遇到 reason 直接 `onRefuse` toast，`ArmedTag` 仅保留确认购买/确认选择），`visual-contract.e2e` 同步断言只 toast 且无 `.is-armed`/`.scard__confirm.is-no`；`.shopbar` 布局宽度改 `calc(100% / 1.37)` 使 1.37× 变换盒子不出视口。干员卡拒绝提示纠偏（2026-12-19 19:58 用户纠错）：此前把「无法购买/资金不足」整条删除并改为点击直接 toast 属误改，已恢复官方两段确认——资金不足卡片第一击仍 arm 并弹出单行「无法购买」拒绝条（保留红色拒绝态与 aria-label「，无法购买」），第二击才通过 onRefuse toast 原因；按「资金不足可以删掉的，腾地方」只删确认条内 `<small>资金不足</small>` 副行（`.scard__confirm.is-no` padding .11rem/.10rem、b 字号 .20rem，底边居中单行，不再占两行遮挡卡片下半），升级卡第一击 arm/第二击拒绝逻辑同步恢复原样；立绘 mask_char 羽化缩小保留。干员卡头像恢复初始版本（2026-12-19 20:06 用户反馈）：撤销 mask_char 大羽化立绘实验并删除 `public/assets/local/ui/shop/skin/mask_char.png`，`.shopbar .scard__art` 改回初始小头像显示——180×360 半身像按 .80×1.20rem 置于卡右上（right -.02rem; top .10rem），`object-fit:cover; object-position:top center` 取头肩，`radial-gradient(ellipse 56% 52% at 50% 42%, #000 52%, transparent 100%)` 四边椭圆羽化融入暗底，禁用态保留 `saturate(.78) brightness(.84)`；保留单行「无法购买」两击拒绝（第二击 toast 原因）与 `.shopbar width calc(100%/1.37)` 等。；卡片页脚高度按官方实机截图修正（2026-12-19 20:13 反馈）：官方青绿页脚带高 72 物理 px / 卡宽 257 px ≈ 卡宽 28%，此前 `.scard__class` 高 .60rem（约占卡高三分之一）明显过厚；改为 `.scard__class { height: .44rem; padding: 0 .07rem .045rem .06rem; }`，`.scard__bonds` bottom .67→.51rem，`.scard__name` .23→.19rem，decal `::before` .54×.07→.50×.06rem top .045rem、`::after` .48×.04→.46×.035rem bottom .04rem；头像/单行拒绝条/官方 LEVEL 等其它样式保持不变；playtest5-ui 断言同步。；字体全面对标官方（2026-12-19 20:31 反馈）：按客户端 prefab 字体表统一商店字体——`NotoSansHans-Medium`（干员/道具名 16、盟约 14、冻结/刷新 19、剩余可放置角色前缀 18）、`SourceHanSansCN-Heavy`（升级/确认升级/收起 20、确认购买/无法购买 19，900 字重）、`Novecentowide-Bold`（升级卡等级数字 50，真实 700）、`Novecentowide-Medium`（价徽 20、资金 22，真实 500）、`Novecentowide-Normal`（剩余人数 18，400）；此前 Novecento Wide 仅自托管 Normal(400) 导致 500/700 靠浏览器合成、剩余人数/免费次数数字误用 Bender。新增 `public/fonts/shop-fonts.css`（`game-shop.css` 顶部 @import），自托管 Noto Sans SC 500/900 的 6 组 unicode-range 子集 `shop-cjk-{500,900}-{0..5}.woff2`（SIL OFL）与真实 `novecento-wide-medium.woff2`/`novecento-wide-bold.woff2`；`game-shop.css` 官方覆盖块按 prefab 设计字号换算（名 .165rem、盟约 .145rem、按钮 .196rem、价徽 .205rem、升级文字 .205rem、收起 .205rem/900、剩余人数 .185rem+Novecento 400、免费次数 NotoSansHans-Medium 500）并显式绑定官方字体族，`test/ui/playtest5-ui.test.js` 断言同步；CDP 实测所有商店文字均使用自托管字体（isCustomFont:true）且平台字体名与官方字重对应。；价徽数字重新居中（2026-12-19 21:35 反馈）：换成真实 Novecentowide-Medium 后字墨基线/行盒与旧 Normal 不同，沿用旧补偿 `left:-.015rem; top:-.038rem` 使价徽数字（含资金不足时的灰版 cost_bg_2）整体偏上；现改为 `left:-.010rem; top:-.016rem`，4× 元素截图实测数字字墨中心（.491,.452）与徽章牌面中心重合，playtest5-ui 断言同步。；再修正垂直偏移（用户 21:45 反馈偏左上）：`top` 去掉负补偿改为 `0`（`left:-.010rem; top:0`），实测数字字墨中心回到徽章视觉中心（x≈.491/y≈.491，对应 cost_bg 牌面 bbox 中心 .48/.49），俯视 1920×957 mock 价徽数字居中不偏左上；playtest5-ui 断言同步。；确认条去掉「再次点击」副行（2026-12-19 21:40 反馈）：`ArmedTag` 正常确认分支只保留单行「确认购买/确认选择」（`shopBar.js` 去掉 `<small>再次点击</small>`），`.scard__confirm` padding 改 `.11rem 0 .10rem`、`b` 字号 `.195rem` 与拒绝条一致单行紧凑，不再遮挡卡片下半（armed 条高 64.6/240.6 CSS≈27%）；`test/ui/playtest5-ui.test.js` 源码断言同步为无 `<small>` 的单行确认条。；本局信息禁用盟约圆盘改为官方白/浅灰环+白图标（2026-12-19 21:45 反馈）：官方禁用盟约（prefab `auto_chess_stage_info_bond_item > panel_banned`）是灰白发光环 + 深灰芯 + 0.79 灰白图标，此前 `img_bond_banned_bkg.png` 原图低亮度且图标为 `brightness(0) opacity(.5)` 黑图标，在暗底上几乎不可见；`draft.css` 弹窗覆盖块对 `.bond.is-disabled .bond__core` 加 `filter: grayscale(1) brightness(1.55) contrast(1.32); opacity:1`，`.bond.is-disabled .bond__icon` 改 `filter: brightness(0) invert(.79); opacity:1`，禁用名称 `.is-disabled .bond__name` 提亮至 `rgba(255,255,255,.72)`；`test/ui/match-info.test.js` 增补对应 CSS 断言。；禁用盟约圆盘白色再减淡（2026-12-19 21:49 反馈）：前版 `brightness(1.55) contrast(1.32)` + `invert(.79)` 使环/图标白到 249 过亮；改为 `.bond.is-disabled .bond__core { filter: grayscale(1) brightness(1.18) contrast(1.08); opacity:1 }`、`.bond.is-disabled .bond__icon { filter: brightness(0) invert(.62); opacity:1 }`、名称 `rgba(255,255,255,.68)`；元素截图亮度分布 max≈217 / p99≈191，接近官方禁用盘（max 217 / p99≈201），白色更柔和；`test/ui/match-info.test.js` 断言同步。；商店文字白色按官方实机减淡（2026-12-19 21:55 反馈）：按官方 19:24 实机截图采样，禁用/普通盟约文字约 #b6bfbc（170-184）、卡名与页脚名约 #d7dcda（215-220）、「升级」文字为 #7bf9df，此前 #e9f0ed/#f6faf8/#a3fbe9 偏纯白；`game-shop.css` 将 `.scard__bond` color 改 `#b6bfbc`、`.scard__name`/`.scard__class` color 改 `#d7dcda`、`.lvcard__label` color 改 `#7bf9df`、`.shopbar__remain` color 改 `#d4dad7`；`test/ui/playtest5-ui.test.js` 断言同步并新增色值守卫。；商店文字继续减淡（2026-12-19 22:18 反馈仍突兀）：`.scard__bond` color `#b6bfbc→#98a29e`、text-shadow 由双层 .95/.8 简化为单层 rgba(0,0,0,.8)；`.scard__name`/`.scard__class` color `#d7dcda→#b4bcb9`、name text-shadow .95→.75；`.shopbar__remain` color `#d4dad7→#bdc6c3`；`test/ui/playtest5-ui.test.js` 断言同步。；页脚职业图标改为纯图形（2026-12-19 22:21 反馈白块突兀）：客户端 `icon_profession_*` 原始贴图是白底圆角块+透明镂空图形（alpha 主体 255、图形 0），此前直接叠加 `brightness(0) invert(.94)` 渲染成显眼白方块；现从 `arts/profession_no_shadow_hub.7733fa.ab` 重新提取 76×80 贴图并以镂空区域生成 alpha（外圈/方块透明、仅符号本体为白色，透明背景），存回 `public/assets/ui/prof/icon_profession_*.png`；`.scard__prof` filter 改 `brightness(0) invert(.86)`，新增 `.scard.is-disabled .scard__prof { filter: brightness(0) invert(.68); opacity:.9 }` 让资金不足卡页脚图标同步变灰变淡；`test/ui/playtest5-ui.test.js` 断言同步。
- [x] **本局信息弹窗右侧面板官方化**：按 prefab `auto_chess_stage_info_*` 与官方截图，弹窗内 `MatchInfo` 用 `banned="byBond"`：盟约标题栏 `img_group_title.png` 水印条 + `img_title_icon_temp/perm_bond` + `img_bond_title_tip_bkg` 副标，圆徽 `img_bond_bkg`/`img_bond_banned_bkg`，所有缺员盟约（含灰化/启用缺员）统一使用官方 prefab `panel_banned > img_banned_icon` 的 `img_bond_banned` 灰双人剪影角标（按 prefab 位置 (29,47)/38px 贴圆徽右上；移除自绘红底数字角标 `brief-bond__ban` 与旧 `.bond__ban`），盟约行 8 列等宽铺满面板，圆徽按 prefab 110:131 比例放大、名称紧贴圆底、行距与列距一致；禁用干员用官方分组列表（左侧灰化盟约列固定尺寸并垂直居中，圆徽底图不随分组行高拉伸；右侧 `BannedThumb` 大图、红角标、阶级角标），暗色竖条纹面板；CSS `screens/draft.css` 末尾覆盖块；测试 `test/ui/match-info.test.js`（14 项）。
- [x] **房间插件内容载入优化与特效写入误报修复**：`data.js` 新增 `peek(name)` 只读快照；`content.js` `loadContentSet` 复用 data.js 已就绪/进行中的 `/data/` 基础文件加载（消除 plain 与 `?v=` 重复下载）、按字节大小降序 6 路并行、bounds 与数据并行、索引 `priority:'high'`；`shared/plugins/visual.js` `prepareVisualDoc` 跳过 `at:['fx',id]` + `effects` 特效写入（由 `preparePluginFx` 校验应用，不占 cosmetic op 配额、不计 droppedCount），修复带特效的外观插件必定误弹「部分外观插件素材无法使用」。测试 `test/ui/plugins-content.test.js`、`test/plugins/visual.test.js`、`test/client/client-static/data.test.js`
- [x] **选策略提示官方特效层与 60fps 采样**：逆向 `ac_n_initial` AB 确认官方 prefab 还绘制 3 个 `m_wipe_circle` 双溶解圆环（`root_circle/circle1-3`，由官方 `img_uifx_circle` + `img_uifx_basicmask_07` 烘焙 `uifx_ring.webp`）与 `glow_behind`/`glow_front` 两层 `m_add` 加色辉光（官方 `img_uifx_basicglow_01` 存 `uifx_basicglow.webp`）；`PrefabView` 新增 `art` 外置特效映射、`artStyle` 与零 alpha 起始图形创建（`keepZero`），`prefab/player.js` 支持 `fps`（提示用 60fps Hermite 采样）与材质乘色 `mul`；`ui/turnBanner.js` 新增 `turnBannerArt`/`preloadTurnBanner`，`bandDraft.js` 在草稿阶段提前解码所有提示 sprite。测试 `test/ui/protocol-boot.test.js`、`test/ui/protocol-boot.e2e.test.js`

- [x] **选策略「请选择策略」提示官方化**：`ui/turnBanner.js` 改用 `ac_n_initial` 主题 prefab `banner/effect_choose_self_select`（clip `panel_your_turn_show`，`PrefabView` scale 1.44，文本节点 2 = 请选择策略）替换旧程序绘制宽横带；`screens/bandDraft.js` 草稿阶段用 `prefetchPrefabPack` 预热主题包；`css/screens/protocol-boot.css` 改为居中覆盖层 + `.pf*` 局部规则，保留 reduced-motion 隐藏。测试 `test/ui/protocol-boot.e2e.test.js`、`test/ui/bandDraft.test.js`

- [x] **双栏简报**：INFO_CHECK 已是左「敌方情报」+ 右「核心盟约二选一 / 本局信息」两栏（`screens/briefing.js` + `ui/matchInfo.js`）；规程仅追加核心盟约二选一。
- [x] **领袖战徽章**：最终攻势 / 隐秘核心的领袖徽章与血条在顶栏（`ui/hud.js PhaseCapsule`，领袖图标 + 共享血池），结算页的领袖/隐秘核心勋章与评语在 `screens/result.js`。
- [x] **官方主题包 + 提取器（已按 owner 要求退役，2026-11-17）**：主题机制仍在（`shared/uiTheme.js` / `public/js/uiTheme.js` / `public/css/ui-theme.css` / `tools/theme-template.mjs --check`），但注册表为空：规程改用**盟约的 mint/green 外观**，不再替换色板或给房间页加主题图。曾登记过的 `act3autochess` 主题图仍留在 `public/assets/local/theme/act3autochess/` 作为未来版本的参考包。测试 `test/ui/ui-theme.test.js`
- [x] **每版本音乐**：`public/js/audio.js VERSION_BGM` 把规程的 `var/music` 包映射到阶段（主题 `m_sys_act3autochess` / 作战 `m_bat2_act16main`·`m_bat_chernobog` / 领袖 Ens Inexorabile / 隐秘核心 Systematic Violation）；`m.public.version` 选择版本，缺包时按 `resolveBgm` 回落到默认大厅曲。测试 `test/ui/audio-version.test.js`
- [x] **3D 简报图（静态降级，随主题退役）**：曾用官方入口图 `stage_act_entry_act3autochess.png` 作简报背景、赛季徽记作水印；2026-11-17 起规程统一用盟约简报外观，入口图仍保留在 `public/assets/local/ui/activity/act3autochess/`。不做实时 3D，避免与 §0 的 `board3d` 冲突

### P4 素材（3–5 人日）
- [x] 关卡 `.dat` 先解 zip；规程三段场景导出（`import_scenes.py` + `regulation_scenes.py`，m01 实跑通过；见 §3.1）
- [x] 合并两个 AB 根（`bundles.py`：`--game` 安装目录 + 硬链接缓存树，实测 1388 下载 / 13355 打包）
- [x] act3 的 activity / 主题 opt-in 任务（`EXTRA_JOBS`，270 + 1 文件）；enemy-fx 已由 `fx.py` 的 glob 覆盖
- [x] **按版本素材并集规划**：`tools/assets/versions.mjs` 读取各版本 `chess/backups/tokens/enemies/items/bands/bonds/bosses/stages`，按美术身份并集（干员 216 / 敌人 343 / 策略 61 / 盟约 26 / 装备 70 / 召唤 57 / 模块类型 133），并对照 web manifest 与本地客户端 manifest 报告缺口；`--check` / `--json` / `--junctions`。测试 `test/versions/versions-assets-plan.test.js`
- [x] 规程 4 首音乐：已从本地客户端 / Monster Siren 入 `var/music`（Kernel Overflow / Restore / Ens Inexorabile / Systematic Violation），客户端由 `VERSION_BGM` 使用
- [x] **本地客户端素材补全**：从本机 B 服客户端抽取 Amiya 基础形态 avatar/portrait/Spine、阿米娅·医疗的 avatar/portrait/Spine 与 `skchr_amiya3_1/_2` 技能图标、**96 个规程敌人图标**（含热更 `spritepack/icon_enemies_6.ab` 的 17 个 act3 专属图标，`extract.py --only enemy/icon`）、**44 个策略图标 / 4 个盟约图标 / 47 个装备图标 / 75 个技能图标**（`public/assets/local/{enemy/icon,band,bond,item,skill}`，经 `data/local-assets.committed.json` 登记；`ui/assetUrls.js` 的 enemy/band/bond/item/skill/avatar/portrait 解析回落本地，客户端只带 E2 图的形态回落 E2）；40/40 规程套件干员、98/98 敌人 Spine、10/10 战场场景、主题均已覆盖；另用 `tools/local-extract/illust.py` 从 `chararts/*.ab` 补了 **40 张规程专属干员的座次立绘**（`public/assets/local/char/illust/<charId>/<charId>.webp`，`seatArtUrl` 在 web manifest 无该干员时回落本地立绘/头像）；`assets.js spineEntry` 对 `data/assets.json` 没有 `chars` 记录的版本专属干员回落本地 `spine/char/<charId>/front|back` 模型（`localCharSpineEntry`），否则这些新干员在棋盘上没有 Spine。`enemy_9036_acweb` 是投射物/标记，客户端没有也不应要图鉴图标（`NO_ICON`）。测试 `test/versions/versions-assets.test.js`、`test/versions/versions-assets-plan.test.js`、`test/ui/assetUrls.test.js`、`test/ui/localArt.test.js`
- [x] **版本并集的干员 / 图标下载计划**：`tools/fetch-assets.mjs` 的 `versionOperatorExtras` 把版本并集的干员（charId、技能图标）并入 `extraOperators`，`moduleTypes` 并入模块类型；敌人与召唤此前已接入。离线运行时 39 个规程干员的 SFX 单元进入 manifest（共享音效已存在），头像/Spine/立绘优先用本地客户端素材（40 张立绘已抽，见上一条）。测试 `test/versions/versions-assets-plan.test.js`
- [x] 中继发布：`node tools/push-assets-relay.mjs` 已把含规程素材的树部署到 relay（每次发布先于 gitee/github）
- [x] **手机端首包评估**：`tools/first-paint.mjs` 统计冷启动首包（`index.html` + 全部样式表 + `main.js` 的静态模块图 + 启动 manifest + 字体 + 图标），按 gzip 计：**约 7.2 MB 原始 / 2.6 MB gzip**；弱网 400 kbit/s ≈ 54 s，4G 1600 kbit/s ≈ 13 s。测试 `test/client/first-paint.test.js`。后续若需缩首包，优先拆 `main.js` 的静态图（当前 211 个模块）与按屏懒加载 CSS

### P5 golden / 测试 / CI（3–5 人日）
- [x] 按版本分目录 golden（`test/golden/act3autochess-v3_1/*.json`）+ `tools/golden.mjs --version <id>` + `tools/versions/runtime.mjs`；默认 6 文件不动（`npm run golden` 仍逐项匹配）
- [x] 规程 golden 在**我们树**上生成：304 个场景（roster 102 = 62 干员/负载 + 40 地图矩阵 / bonds 52 / fields 34 / matches 21 / standins 13 / diy 82），0 引擎错误；`test/data/golden-versions.test.js` 校验文件并重算 fast 子集
- [x] **地图矩阵**：10 张普通地图 × 4 个代表模式（等级5 / 等级20 / 险境 / 终极），每张地图跑该模式的真实第 7 回合波次（`map-<stage>-<mode>`，roster 家族内；两张联防地图在 fields 家族覆盖）；默认语料不受影响
- [x] `ci-shards.json` 配重：新的规程 golden 测试按 23 s 计入（4 个分片 426.8 s / imbalance 1.00）
- [x] `test/ui` 规程套件：`test/ui/regulation-ui.test.js` 用真实规程对局帧串起房间等级、简报核心盟约、追随者们指令、band 技能模型与装备报告，并断言默认盟约没有这些版本模型

### P6 冲突适配（3–5 人日）
- [x] **never-merge 守卫**：`test/versions/versions-never-merge.test.js` 逐条锁定 §0 的 fork 面（#149 收起、本局禁用只禁“提供”、最近的同盟、下载完整素材/素材包、英/韩/本土配音、潜能 1/未精英化默认、难度 boost 层、#488 免费授予不卡库存、自造克莱门莎、board3d 主题/apron、标题页无素材包）；`test/versions/versions-isolation.test.js` 锁定两版本的数据隔离（默认无版本块、规程模式/策略/敌人/模板只在版本数据）。
- [x] **逐块审计 14 条 §0 路径**（不整块合并；在 pin `e31e7bbae` 上各路径的版本行为已由本树实现与测试覆盖，此后上游新提交由 `check-upstream.mjs` 标记后手工移植）：
  | 路径 | 本树现状 | 覆盖 / 后续 |
  |---|---|---|
  | `public/js/screens/game.js` | 规程 UI / 等级选择器 / 自编已接；#149 与 deployFold 已移除 | `test/ui/regulation-ui.test.js`、`never-merge` 守卫 |
  | `server/match/Match.js` | 版本宿主、核心盟约二选一、宝藏标记 | `test/versions/versions-match.test.js`、`versions-corebond` |
  | `server/match/gamedata.js` | officialBounds + boost 层 + `bondsExclude` | `test/versions/versions-config-rules.test.js`、`versions-bonds` |
  | `server/match/bondsMeta.js` | 只禁“提供”，激活仍生效 | `test/versions/versions-bonds.test.js`、`never-merge` 守卫 |
  | `server/match/match/spDraft.js` | 版本 pools / 奖励池 | `test/versions/versions-custom.test.js`、`versions-assets-plan` |
  | `data/assets.json` | 自有素材链 + 版本并集 | `test/versions/versions-assets.test.js` |
  | `public/js/audio.js` | 版本 BGM；仅中/日配音 | `test/ui/audio-version.test.js`、`never-merge` 守卫 |
  | `public/js/render/board3d/*` | 本分支 own（theme/apron） | `test/render/board3d-*`、`never-merge` 守卫 |
  | `assetDownload/assetPack.js` | 按 owner 决定不存在 | `never-merge` 守卫 |
  | `public/js/screens/title.js` | 无“下载完整素材/导入素材包” | `never-merge` 守卫 |
- [x] 保留：予愿安洁莉娜/自定义干员、`grounded`/`groundbind`、B4 固定穿透公式、65 批 VFX、插件内容集、admin/DIAGNOSTICS、i18n 四语言、潜能/练度默认（`test/versions/versions-never-merge.test.js` 锁定）

## 6. 还原度验收

| 维度 | 怎么核 | 通过标准 |
|---|---|---|
| 数值 | `test/data-versions`：离线重建 16 表 | 与 pin 逐字节一致 |
| 模式 | 26 条模式可创建；解锁链与 PRTS §2 一致 | 名称/代码/难度/回合数/效率全对 |
| 地图 | 10 张战场，布局/出怪点/敌人分组对照本地关卡 prefab + 上游 research | 每张 1 场标准/险境各跑通 |
| 干员 | 名单/等阶/技能/模组/自选；40 kits 对照官方技能文本 | 技能行为测试 + 录屏抽查 |
| 盟约/策略/装备 | 26/61/116 与官方文本、层数、触发 | 上游对应测试 + PRTS 对照 |
| 联机 | 联防、合血、双组领袖、机变轮流 | 4 人 e2e 场景 |
| 表现 | HUD/简报/商店/主题/音乐对照官方截图/录屏 | 人工抽查清单 |
| 回归 | 默认盟约版本 golden 不变 | 275 场景全等 |

## 7. 风险 / 开放问题

- **音乐与部分模型未缓存**：本地客户端只缓存了已播放/进入过的内容；规程 4 首曲目、部分新干员与敌人模型需要客户端内触发下载后重扫，或用社区 dump。
- **官方仍在更新**：序列Ⅰ 已进入修订期、序列Ⅱ 将开；本清单钉 `e31e7bbae` + pin `6f63c14e`，不追流水。
- **未公开数值**：装备池权重、部分禁用组合、隐秘核心血量是 [ASSUMED]；标注来源与日期，按录屏复核。
- **版权**：素材不进 git、不复制官方文本长段；代码 GPL，素材仅本地/中继用于非商业同人。

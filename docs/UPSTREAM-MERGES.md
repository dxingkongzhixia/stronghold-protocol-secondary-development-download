# Upstream merge log (`UPSTREAM-MERGES`)

<!-- doc: role=history status=history -->

Who this is for: **the next person who merges the mainline (主线项目)** and **anyone auditing what we took from
`sganggs/Stronghold-Protocol`**. This is the chronological record of every upstream batch folded into our fork:
what came in, what we deliberately left out, how conflicts were resolved, how the golden corpus moved, and the
local commits it produced.

> **Status (2026-11-07):** this log is **history**. The owner decided the mainline is **reference only** — we no
> longer merge it as a work item; an upstream idea or fix is ported as a normal change in our tree. §0 (never-merge)
> remains absolute for any port.
>
> **Navigation.** The **never-merge list** is §0; the per-batch records follow chronologically (§1 …). The historical merge procedure is in [`docs/AI-WORKFLOW.md`](AI-WORKFLOW.md) (b). See also [`docs/QUERY-INDEX.md`](QUERY-INDEX.md).

Read this together with:

| Read this | For |
|---|---|
| [`docs/AI-WORKFLOW.md`](AI-WORKFLOW.md) | the merge **procedure**, the golden-attribution rule, the GitHub/Gitee push, the deploy order |
| [`docs/OUR-FEATURES.md`](OUR-FEATURES.md) | what is **ours and must survive** a merge (and the §7 lobby-community surface) |
| [`docs/MATCHMAKING.md`](MATCHMAKING.md) §22 / §33–§38 | the **decision record** (the blacklist §22, the feedback5 merge §33, the fix log §35, the community surface §36/§38) |

Conventions used below:

- **Upstream commits** are authored `sganggs <sganggs@users.noreply.github.com>`; **our commits** are authored
  `merge <merge@local>` (the store `_merge-scratch`, currently branch `prts-plugin`; historically `ours`). The upstream object database is present in
  the store even when a commit is unreachable from a ref, so an upstream hash can be inspected with
  `git show <hash>`.
- The git store `_merge-scratch` is the single source of truth; the working project `Stronghold-Protocol` has no
  `.git` and is a byte-for-byte mirror. See [`docs/OUR-FEATURES.md`](OUR-FEATURES.md) §6.
- **Never** `git checkout --theirs/--ours` on a source file. Resolve hunk-by-hunk, keeping both sides. When a
  block genuinely conflicts on the same line, **take our behaviour** and fold in the upstream improvement.

---

## 目录

> 导航用；每节正文才是准的（按标题里的编号 grep 更快）。

- 0. 永不合并 — the never-merge list
- 账号与统计：与主线的设计差异（本分支独有，非上游合并）
- 标题画面：公告 / 关于本服务器 / 添加到桌面（本分支独有，灵感来自另一部署）
- 1. feedback5 — the full upstream merge (2026-10-07)
- 2. feedback6 — selective (2026-10-07)
- 3. 0.3.0 — our own feature release (2026-10-08/09, not upstream)
- 4. feedback7 — the R22 batch (2026-10-09/10)
- 5. Group A — the post-0.3.0 upstream combat fixes (2026-10-09/10)
- 6. Group C — the R23 stream (2026-10-10)
- 7. Pending: the displacement-slide + 失衡 port (`port-r22-slide`)
- 8. 0.2.3 PWA install icons + manifest (mint rook) — the 添加到桌面 button's missing half (2026-10-11)
- 9. 0.2.5 official battlefield scenes on the 3D board (2026-10-12)
- 10. 0.2.5 — the 驭械术师 funnel/drone hit fixes (upstream `e0f37718` / `a451ddcf`, ported) (2026-10-12)
- 11. v0.2.6 — the **whole-branch** merge (2026-10-14)
- 12. How to add the next batch to this log
- 12.1 v0.3.0 分批并入计划（2026-10-16 起，进行中）
- 官方特效：待修清单（2026-10-16 夜，owner 报障 → 交下一会话）
- 13. v0.3.0 / v0.3.1 续并准备（2026-10-17）

## 0. 永不合并 — the never-merge list

These upstream commits/features are **excluded by the owner** and must not be merged (or, if re-applied, must be
reverted):

> **2026-10-18 owner decision — the plugin cluster is back in scope; merged 2026-10-19.** The plugin / Forge
> system, the studio battle sandbox / test console, Worker hosting, the plugin operators' official art and **operator
> skins** are **no longer blacklisted** and are now part of `ours` (`plugin-stack-tip` → `2e37b1407`; see §13.10 and
> `docs/PROJECT-STATE.md` §10.1). The plugin-serving docs (`docs/PLUGINS.md`, `plugins/`) and the
> `/plugins/index.json` + `/cs/<cs16>/index.json` routes are expected in this tree. Every **other** row of this list
> still stands.

| Item | Upstream evidence | Why never |
|---|---|---|
| **#149 盟约收起 (foldable bond bar)** | upstream `game.js` `bondsCollapsed` / `bonds-toggle` / `gm__bond-list` / `match-bond-strip` | The bond strip stays **permanently shown and centred**. Blacklisted in `docs/MATCHMAKING.md` §22. Self-check must stay empty: `grep -rn "bondsCollapsed\|bonds-toggle\|gm__bond-list\|match-bond-strip" public/js server`. |
| **本局禁用盟约被强制失效 (a 本局禁用 bond forced inert even when its members activate it)** | upstream `server/match/bondsMeta.js` `computeBonds`' `if (gd.modeInactiveBonds.has(id)) continue;` (`01a44cd2`, the initial import — still at `upstreamm/master` `1db8e510`); the 本局禁用 UI `b4fa21a0` + `695ece26` (feedback1b WG) and `offBondCounts` / grey discs `c0cc1d61` (feedback3 WH). Carried unchanged by feedback5 `e3bd9de7`, Group A `6bdd0800`, R22 `177bad63`, R23 `8d20f50f`. | **The owner's rule (2026-10-11): the ban only stops a bond being OFFERED** (pool / strategy draft / bots). It must NOT make an otherwise-active bond inert — 「被 ban 的盟约即使被激活也无法生效」 is the bug. `computeBonds` counts every bond, so a 本局禁用 bond whose members reach its threshold is `active` and **takes effect**; one below its threshold stays inert (its layers still ride into the battle, §27). The dialog still reads 本局禁用 while it is inactive. Not the §22 bond-collapse family (that is the foldable bar). Self-check: in `server/match/bondsMeta.js` `computeBonds` the **only** ban-related line must be `if (!gd.modeInactiveBonds.has(id)) continue;` (skip a banned *candidate*); the inverted `if (gd.modeInactiveBonds.has(id)) continue;` must never appear, and `PlayerState.battleBonds` must not force `active: false`. |
| **最近的同盟 (recent-alliance chips)** | our own removed feature | We removed it (commit `6d27d583`, 2026-10-07) and it must not come back. **2026-11-07 审核：代码与测试仍无命中**（`public/js` / `shared` / `server` / `test` 干净）。4 个语言包曾在 v0.2.6 整支合并（`aec85c5d69`）时带回 **2 条死 msgid**（`最近的同盟`、`填入密钥（不会直接加入）`），**已于 2026-11-07 删除**；`向同伴索取 {ROOM_CODE_LEN} 位同盟密钥…` 已被新的 hub 大厅重新使用，**保留**。Self-check: `grep -rn "recentRooms\|rememberRoom" public shared server test` 应为空。 |
| **Upstream 克莱门莎 (Clementia)** | `2e122873` *0.2.3: add Clementia and Shu/Ulpianus modules (#437)*, `0b0ce4fb` *Update expanded roster checks and register Clementia impact visuals*, `ba5b998a` *0.2.3: Clementia S2 releases a dead, hidden, uncarriable or pathless rider at once* | **We keep OUR `char_4231_clemnt`** (the self-made 6★ 本源近卫, `docs/MATCHMAKING.md` §37, `CUSTOM_CHESS`). Upstream's Clementia is a different, official-data operator; taking it would collide with ours. |
| **R21P 满潜 / R22-LOADOUT (per-operator 潜能 / 练度)** — **SUPERSEDED 2026-10-14; default changed 2026-10-15** | `806a0477` / merge `b05845f5` (R21P: 潜能 6); `7e09c63d`, `ec0a2fc6`, `96d9441f`, `7a0937e3`, `519f04e2`, `dc336f24`, `8e2b981e`, `4f8f5d2a`, `9f36db32`, `4d63e9d5`, `66297106` (R22-LOADOUT); **re-introduced by the whole-branch v0.2.6 merge** (§11) | **Owner's decision 2026-10-14: the fork now KEEPS the 潜能 / 练度 subsystem.** The v0.2.6 whole-branch merge re-introduced it and reverting it back out would have cost more than adapting, so the fork adapted instead. **The runtime default is 潜能 1 / 未精英化 since 2026-10-15** (owner: 「所有干员的默认潜能 1 / 未精英化」 — the official baseline for an operator the player does not own; 满潜 (潜能 6) / 精英2 Lv.60 was the default 2026-10-08 → 2026-10-15; the data itself is still BUILT at full potential). **This row no longer means "never merge"** — it now means **do not revert the feature back out**, and the earlier R21P / R22 exclusion (owner, 2026-10-08) is withdrawn. Self-check: `shared/potential.js`, `public/js/ui/loadoutModel.js` and `public/js/screens/cultivation.js` exist and the loadout / potential tests pass (`test/full-potential.test.js`, `test/match/loadout.test.js`, `test/match/potential.test.js`, `test/ui/potential-ui.test.js`, `test/ui/loadout.test.js`). |
| **设置 → 问题反馈 / DIAGNOSTICS (copy local diagnostics)** — **不再是黑名单项（owner 2026-11-07 决定保留）** | upstream `3f884412` (our R22 port `2ef6339b`, §4) — the settings section that copies local diagnostics for a GitHub issue | 曾在 `60e9eab8`（2026-10-11）下架；2026-10-14 的 v0.2.6 整支合并（`aec85c5d69`）把它带了回来。**owner 2026-11-07 决定保留**，它与「bug提交」分工不同：bug提交 把结构化报告写进 SQLite / 管理页，诊断信息把本机错误日志与设备信息复制到剪贴板、贴进 GitHub issue。**后续合并不得再把它删掉。** 自检（反向）：`grep -n "ISSUES_URL\|set-diag" public/js/ui/settings.js` 应有命中（`<${DiagSection} />` 就在动作行里渲染）。 |
| **上游的 设置 按钮位置 (top-bar placement)** | upstream `911e4bff` (`a9a1592a`) — the 设置 button of the lobby / room top bar, placed left of 玩法说明 (#238) | **We move 设置 next to the 档案 account chip** instead (the top bar's right-hand group; in the room, beside the invite key). Upstream's middle placement must not be restored by a later merge. |
| **上游道具牌库把「白给装备」也卡库存 (`6bfc08270c`)** | upstream `6bfc08270c` *0.2.4-dev: round-29 community fixes and the official shared card pool* — `server/match/player/acquire.js` `acquireItem` adds `if (!this.m.itemPool.canGain(itemId)) { … '装备库存不足，未获得该装备'; return null; }` with **no `requirePool` escape**, and `server/match/effectsMeta.js` `grantItem` forwards only `source` / `toTemp` / `deferMerge`, so the `requirePool: false` the callers already pass (`server/sim/content/bands/meta.js` 变形者集群 R5/10/15; `server/sim/content/garrisons/meta.js` `H.SERVER_GAIN_EQUIP` — 缪尔赛思's `<获得时>` `garrison_76_a/b`) is dropped; GitHub issue **#488** (saltwmc, 2026-10-11): the trait and the strategy stop paying 变形同构体 once the 3-copy item stock is out (投资人 ×2 exhausts it sooner). | **A `<获得时>` / strategy grant is not a shop purchase — the official text has no stock premise.** Our `acquireItem` does **not** refuse a grant on stock: the only `canGain` gate is `if (this.m.test === true …)` (a test-only warning), and the shortage is merely recorded (`pool.owe`) for the displayed-item accounting — so 缪尔赛思's trait and 变形者集群 pay 变形同构体 every time (the trait's total can pass the upstream cap 3). The `requirePool` flag is now **forwarded**: `effectsMeta.grantItem` passes `requirePool: opts.requirePool !== false` into `acquireItem`, and the trait / strategy grants (`server/match/builtinMeta.js`, 3 call sites) pass `requirePool: false`. If the shared card pool is ever merged in, this forwarding is what keeps the grants un-gated. Self-check: `grep -n "canGain" server/match/player/acquire.js` ⇒ only inside `if (this.m.test === true …)`; `grep -rn "requirePool" server/match` ⇒ `grantItem` forwards it and `builtinMeta.js` passes `false`; `node --test test/content/garrisons_meta.test.js` (#488). Mirrored in [`docs/MATCHMAKING.md`](MATCHMAKING.md) §39.2. |
| **上游把「满潜 6 / 精英2 Lv60」当默认值** | `shared/potential.js` 的 `POTENTIAL_DEFAULT` / `CULTIVATE_DEFAULT`（主线 R21P / R22-LOADOUT 的一部分；v0.2.6 整支合并 `aec85c5d` 曾带入） | **Owner 2026-10-15**: the fork's DEFAULT is **潜能 1 / 未精英化** — the official baseline for an operator the player does not own ([`docs/MATCHMAKING.md`](MATCHMAKING.md) §45). Keeping 满潜 / 满练度 made every owned operator **15–17 % stronger** in ATK (+10 % DEF / HP, −2 cost, −4 s redeploy) than that baseline — 「敌人变脆」. A merge must not restore a full-potential default; the per-operator 干员调配 setting still raises both. Self-check: `grep -n 'POTENTIAL_DEFAULT = ' shared/potential.js` ⇒ `POTENTIAL_MIN`; `grep -n 'CULTIVATE_DEFAULT = ' shared/potential.js` ⇒ `0`; `shared/loadoutRecord.js` must not return the raw record for a DEFAULT loadout (only 潜能 6 skips the composition) |
| **上游对 3D 战场的实现（board3d：光照 rig / 材质层 / 高台）** | upstream `public/js/render/board3d/{scene,materials,load}.js`（v0.3.0：一个全战场共用的 `LIGHTING` 常量、trap 高台的官方模型、材质层重写） | **实现方式不同，本分支保留自己的**：按战场分级的 `theme.js`（exposure / ambient / sun / tint / 可选 `gain`）+ apron（环绕沙地）+ 地面/道具拆分 `splitSceneProps`；高台（platforms）我们**故意关闭**（不做平面假模型）。因此 `public/js/render/board3d/` **整块归本分支所有**：上游在其中的新提交**不整块合并**，需要时**手工移植**（如 `#569` 那次的设备板修复） |
| **上游的敌人 / 领袖数值层（`gamedata.enemyScale` / `waves.js` / `bossRounds.js`）** | upstream `server/match/gamedata.js` `enemyScale(r)` = 纯 PRTS 表、`bossHpMul()` = 1；`server/match/waves.js` 的 boss / part spawn 与 `server/match/match/bossRounds.js` 的 boss field flags 都直接用同一个 scale | **Owner 2026-10-16**：本分支在官方表**之上**刻意加了一层难度（敌人第 5 回合起 生命 / 攻击 ×1.3；领袖 血池 ×1.4 + 攻击 / 防御 / 法抗 ×1.4，部件与战中召唤物同档；8 个正式模式，入门协议不动），见 [`docs/MATCHMAKING.md`](MATCHMAKING.md) §47 / [`docs/BALANCE.md`](BALANCE.md) §8。上游这几个文件在合并时**会抹掉这一层**，一律以我们为准（`data/tuning.json` 的 `boost` 块是唯一真相，改数值只改它）。Self-check: `grep -n 'enemyBoost\|bossBoost\|bossEnemyScale' server/match/gamedata.js`（三处都在）；`node tools/balance.mjs --mode multi --difficulty HARD --boss-only` 的池子应含 ×1.4；`node --test test/match/boost.test.js` |
| **上游的多语言配音（英语 / 韩语 / 本土语言，`8eb7f701` + `d93d6d30`）** | upstream `public/js/audio.js` 的语音语言表、`public/js/ui/settings.js` 与 `public/js/audio.js` 的选项、以及 `data/assets.json` 的 `audio.voiceEn`（182 名）/ `audio.voiceKr`（182）/ `audio.voiceNative` 三套清单 | **Owner 2026-10-16：「配音只保留日语和中文，其他的不要了」** —— 本分支只提供 **中文 / 日本語** 两套（日语默认，见 [`docs/OUR-FEATURES.md`](OUR-FEATURES.md) 「The Japanese voice dub」）。上游那三套配音**不合并**（素材也不上中继）。Self-check: `grep -c "voiceEn\|voiceKr\|voiceNative" public/js/audio.js data/assets.json` 两处都应为 0；`data/assets.json` 的 `audio` 只有 `voice` / `voiceJp` |
| **上游的部署时自动收起 + 镜头拉近（PR #646 / GitHub #602）** | upstream `fafa23b5` + `a374a1c3` + `fc241089`（我们批次 2 的 `f29d0333`）：`public/js/ui/gameLogic/camera.js` 的 `deployFoldsShop`、`public/js/screens/game.js` 的 `deployFold` / `barCollapsed` 与镜头 effect 的 `if (deployFold)` 分支、`public/js/render/app/tune.js` 的 `FOLD_CAMERA_MS` 拾取飞行 | **Owner 2026-10-17：「去打boss前界面部署有个缩放的功能…去掉」。** 拿起棋子 / 打开方向轮盘时**不再**自动收起商店、也不再移镜头 —— 收起/展开只由玩家自己点（`foldCamera` 的常规路径保留）。批次 2 的**敌方 pen** 与**每帧重判拖拽**不属于缩放，保留。Self-check: `grep -rn "deployFoldsShop\|deployFold" public test` 必须为空；`game.js` 里 `const shopFolded = showShop && (pen ? penRef.current.collapsed : collapsed);`、镜头 effect 只有 `foldCamera` 一条路径 |
| **上游的标题页「下载完整素材 / 导入素材包」（PR #628）** | upstream `aa8d4fc1`（标题页「下载完整素材」）+ `a196abd2`（并入「完整素材下载」与**本地素材包导入**：按服务端清单做哈希校验、存 Cache Storage、只对带内容哈希的 URL 由 Service Worker 供给）+ `ae916ca2`（`导入素材包` 与 `下载完整素材` 并列，`package.mjs --assets`）；代码 `public/js/assetDownload.js`、`public/js/assetPack.js`（749 行）、`public/js/ui/assetDownload.js`、标题页的两个按钮、i18n 文案与 `tools/package.mjs --assets` | **Owner 2026-10-17：不采纳。** 我们的素材链已经是「**自有中继 → CDN 镜像 → 游戏服务器兜底**」（客户端按实测速度选源，SW / IndexedDB 缓存），**不需要玩家额外提供资源**；再加一条「下载一份完整素材 / 导入素材包」只会多一条要解释、要校验、要维护的分发路径，并与我们自己的缓存层重叠。Self-check: `grep -rn --exclude=check-upstream.mjs "assetPack\|assetDownload\|下载完整素材\|导入素材包" public/js public/i18n server tools` 必须为空（`public/js/assetCache.js` 是**我们自己的**缓存层，不在此列） |

> **给上游的 PR 分支是中间产物，不进本分支。** 把本分支的优势提给主线时，是在一个**基于主线**的临时分支上重做的（如 `board3d-lighting`，即 PR `sganggs/Stronghold-Protocol#658`）：它**只用于向上游提交**，**不要合并进我们自己的 `master`** —— 它按上游的实现方式裁剪过，与我们这边的实现不同（见上表 board3d 行）。

> **2026-11-23 — round-84 port decisions (owner).** Two §0 waivers, each limited to its own port:
> 1. **盐坨子炮（salt cannon）**：该移植可以恢复上游 `public/js/render/board3d/scene.js` 的实现（炮台场景道具/光照）；
>    其余 board3d 改动仍不整块合并，board3d 仍归本分支所有。
> 2. **时装自带语音（outfit voice lines）**：只移植「一件时装可以带自己的语音」这一功能；语音语言仍只有
>    **中文 / 日本語**，上面「上游的多语言配音」一行不重新打开。


The self-checks for the §22 blacklist are in [`docs/OUR-FEATURES.md`](OUR-FEATURES.md) §5 and run after every merge.

**Machine-readable projection.** `node tools/check-upstream.mjs` fetches the mainline and says whether any new upstream
commit lands on this surface: it flags every path we **deleted** relative to the mainline, plus `NEVER_MERGE_WATCH` in
[`tools/check-upstream.mjs`](../tools/check-upstream.mjs) — the rows above that live *inside* a file we still keep
(#149 收起 in `public/js/screens/game.js`, the 本局禁用 rule in `server/match/bondsMeta.js`, 克莱门莎's kit, the
R21P/R22-LOADOUT files, the item-stock gate). **This table stays the authority**: when
a row is added here, add its upstream path there too.

---

## 账号与统计：与主线的设计差异（本分支独有，非上游合并）

This note sits beside §0 because it is the fork's other standing divergence from upstream: it is not a single merge
record but the **two features the fork adds outside the mainline** — a server-side account system and server-side match
statistics — with the rationale and a recommendation for upstream. Read it with [`docs/OUR-FEATURES.md`](OUR-FEATURES.md)
§8 (the fork-only surface to keep), [`docs/MATCHMAKING.md`](MATCHMAKING.md) §2 (accounts) / §40 (statistics) and
[`docs/DEVELOPMENT.md`](DEVELOPMENT.md) §13 (the schema).

> **提交摘要（可粘贴到上游 PR / issue）** 本分支在主线之外引入了**服务端账号体系**（`server/auth.js` +
> `server/db.mjs`，SQLite `var/accounts.db`：登录 / 注册、角色与权限、会话令牌、账号与游客区分），并把**对局统计从
> 浏览器本地迁移到服务端** —— 客户端把一条**已规范化**的记录（沿用主线的 `normalizeRecord` schema、**不改字段**）经
> `stats.submit` 提交，服务端写入新增的 `match_stats` 表（`user_version 5`），**归属键**为登录账号的 account id（游客
> 用其会话 / 游客身份），因此**同一身份跨设备可见**；上限**沿用主线规则、数值取主线的 2 倍**（2000 / 60 / 1.6M ←
> 1000 / 30 / 800k），`localStorage` 退化为服务端不可用时的离线兜底。主线「纯本机、零上传、零服务端负担、隐私面最小」
> 的设计更轻，本分支用**服务端持久化换长期留存、跨设备、玩家互看与后续数据分析**，因此把隐私收敛为「只暴露游戏内
> 已公开字段」（不含账号 id / 邮箱 / 令牌 / 游客密钥），并保留离线兜底与账号级删除。**建议**：若主线愿意采纳，做成
> **可选后端** —— 无账号或服务端不可用时自动回落到主线现有的 localStorage 方案，两侧共用同一记录 schema，零成本兼容。

**这是本分支的偏离，不是上游。** The account system and server-backed statistics are **our fork's additions**;
mainline ships neither (its statistics page is the local, browser-only PR #323). They must survive a merge —
[`docs/OUR-FEATURES.md`](OUR-FEATURES.md) §8 lists every file.

**账号（服务端）。** 本分支在主线之外引入了一套**服务端账号体系**：`server/auth.js`（`AuthService`）+
`server/db.mjs`（`node:sqlite`，`var/accounts.db`），提供**登录 / 注册、角色与权限、会话令牌、账号与游客的区分**；
野排等需要身份的功能**以账号为前提**（主线是纯本机、无账号的）。

**对局统计（服务端）。** 并把**对局统计从浏览器本地迁移到服务端**：

- 每次本地玩家参与的对局结束后，客户端把一条**已规范化**的记录经 `stats.submit` 提交；该记录**沿用主线的
  `normalizeRecord` schema，不改字段**（`shared/stats.js`）。
- 服务端写入新增的 `match_stats` 表（`server/db.mjs`，`user_version 5`，索引 `(owner, ended_at DESC)`）。
- **归属键（owner）**为登录账号的 account id、游客则用其**会话 / 游客身份**，因此**同一身份跨设备可见**（登录后本地
  积压补传、归入账号）。
- 支持 `stats.list`（自己的记录）、`stats.clear`、`stats.view`（在「在线玩家」中查看他人**仅游戏内已公开字段**的记录）。
- `localStorage` 退化为**服务端不可用时的离线兜底**；重复提交按记录自身的 id / seed+start 去重。
- 数量上限**沿用主线规则、但数值取主线的 2 倍**（2000 / 60 / 1.6M ← 1000 / 30 / 800k），服务端按**同一套裁剪**执行，
  不只依赖客户端。

详见 [`docs/MATCHMAKING.md`](MATCHMAKING.md) §40（schema、owner、上限、隐私）与 [`docs/DEVELOPMENT.md`](DEVELOPMENT.md)
§13（`server/db.mjs` schema v5）。

**设计取舍。** 主线「纯本机、零上传、零服务端负担、隐私面最小」的设计更轻；本分支用**服务端持久化换长期留存、
跨设备、玩家互看与后续数据分析**，因此把隐私收敛为「**只暴露游戏内已公开字段**」（不含账号 id / 邮箱 / 令牌 /
游客密钥），并保留离线兜底与账号级删除。

**给上游的建议。** 若主线愿意采纳，做成**可选后端** —— 无账号或服务端不可用时自动回落到主线现有的 localStorage
方案，两侧**共用同一记录 schema**，零成本兼容。

---

## 标题画面：公告 / 关于本服务器 / 添加到桌面（本分支独有，灵感来自另一部署）

**这是本分支的偏离，不是上游。** 标题画面的三处小入口是本分支自己加的，灵感来自另一个部署（`wei.linxia.dev`
的 0.2.4 构建）的截图；数据与文案都接**我们自己的实现**，没有抄它的**资源预载（PRELOAD）**面板：

- **公告 banner + 公告 入口** —— 接**我们自己的通知存储**：`server/community.js` 持久化「更新日志」里
  `source: 'notice'` 的条目（管理端 `POST /admin/api/notify` → `lobby.broadcastNotice` → `recordNotice` 追加
  `0.2.N`）。标题页顶部横幅显示**最新一条**公告；`知道了` 关闭后把该条目的 id 写进 `loadPref`/`savePref`
  （键 `noticeSeen`），同一条不再打扰、有新公告再出现；`GET /community/api/changelog` 取不到（离线 / 还没有公告）
  时横幅隐藏。登录框下方的「公告」入口打开**同一份**「更新日志」浮层（`ui/community.js` `ChangelogOverlay`，标题
  改为「公告」）——**不是第二个 store**；与 `ui/notice.js` 的实时 `sys.notice` 条、房间文字聊天无关。文件：
  `public/js/ui/announce.js`；`public/js/screens/title.js`（挂载）；`public/js/ui/community.js`（`title` 参数）。
- **关于本服务器** —— 只写我们自己的项目事实（`README.md` §一「二次开发版的下载 / 镜像库」、Gitee 仓库、
  `shared/constants.js` 的版本 / 模式、`/healthz` 的构建号与在线人数、页脚同款的素材版权声明），并明确本部署
  **仅支持网页版（桌面浏览器）、手机端可能存在兼容问题**（标题画面入口下方也有一句同样的提示）。文件：
  `public/js/ui/about.js`。
- **添加到桌面** —— 接浏览器自己的安装提示（`beforeinstallprompt` → `prompt()`）；已安装 / 独立窗口 / 没有提示时
  隐藏（优雅空操作），iOS 等无提示的浏览器给一句手动「添加到主屏幕」的说明。**安装资格已补齐**：上游 0.2.3 的
  安装图标与 `public/manifest.json`（`upstreamm/master` 的 `90421254`、`9ec84f36`）已合入本源（见 §8），因此
  Chromium / Edge 112+ 会真正触发安装提示、按钮才可能显示。安装本身**不需要 service worker**（Chrome 108 /
  Edge 112 起不再要求），所以上游的 `public/js/pwa.js` 未合并——我们已有 `public/js/ui/install.js`；本分支后来
  （0.4.0）为**可选的美术资源缓存**才注册 `public/sw.js`（见 [`docs/OUR-FEATURES.md`](OUR-FEATURES.md) §10），
  与安装无关。文件：`public/js/ui/install.js`。

**不要把**这三处 UI 与上游的**资源预载（PRELOAD）**混为一谈：后者（`res-pill` / 「预载资源管理」/ ZIP 导入导出，
依赖 Service Worker + Cache Storage）**不属于本分支**；我们自己的 `public/js/preload.js` 只是**启动时的图片预热**，
与它无关。（上游 0.2.3 的 manifest / `public/icons/` 现在已合并，见 §8。）

---

## 1. feedback5 — the full upstream merge (2026-10-07)

**What it was.** The big upstream drop: `origin/master` at **`1303321` (v0.2.0)**, **383 commits / 848 files** —
v0.2.0 itself (补位 / 自选编队 / i18n / custom hotkeys / lite package), the four new languages (English, 日本語,
한국어, 繁體中文), the R19A–R19G community-fix stream and the CB1–CB5 community-report stream, plus the Boss and
asset work.

**Result.** Merge commit **`e3bd9de7`** (`merge upstream feedback5 (383 commits) …`), parents = our pre-merge
`1557a5a` + upstream `1303321`. Resolved block-by-block; no whole-file side was taken.

**Kept (our side):**

- **All six custom operators** at the time (阿斯卡纶 / 结城理 / 予愿安洁莉娜 / 澄闪 / 娜仁图亚 / 望) — data, kit,
  art, voice, tests, count assertions.
- **Option A — the shop chess win on a name clash**: upstream ships the same five names as *自选* (`ops/op-*.js`);
  upstream's five duplicate files were dropped, keeping our shop chess.
- **Our bond strip** (banned members hidden / counted, not upstream's "show + disable badge").
- **The §22 blacklist** (see §0) — #149 excluded, 最近的同盟 removed for good.

**Structural moves (upstream refactors we carried our changes into):**

- `kits/tier{1..6}.js` → one file per operator `kits/ops/chess_char_<…>-<codename>.js` + `kits/index.js`
  (`KIT_FILES` / `STANDIN_KIT_FILES` / `OPERATOR_KIT_FILES`); shared helpers in `kits/shared/tierN.js`.
- `docs/DESIGN.md` became an **index**; current rules in `docs/design/*.md`, revisions in `docs/history/*.md`.
- Broad split of `server/sim/Battle.js`, `server/match/Match.js` / `PlayerState.js`, `server/index.js` into thin
  façades + method modules.

**Conflicts and how they were resolved.** Kits (ours landed in the new per-operator files and `KIT_FILES`); the
bond strip; the i18n sweep (our new/kept Chinese strings wrapped in `t()`, module-level tables kept `N_()`);
the local-client token Spines (our extractor added 39 tokens / 117 files).

**Golden.** Regenerated on the merged tree; the merge commit's record (see §33) and the subsequent CB/R19 streams
enumerate every moved scenario.

**Verification.** `_merge-scratch` full `node --test`: **5110 / 5102 pass / 0 fail / 8 skip**;
`node tools/kit-coverage.mjs` **301/301 skills, 118/118 chess**; `node tools/build-data.mjs --offline` clean. The
working project passes the same except the two `git ls-files` suites (`docs-paths`, `package`) that need a `.git`.

**Local commits.** `e3bd9de7` (the merge) and the post-merge fixes `d2def363` → `7ef2607d` (docs §33, remove
最近的同盟, 望 棋子 auto-placement, funnel drones, 结城理 formats, 澄闪 浮游单元, kalts2, the unite arena, the
two-tier battle-fx system, the asset sources, the local-art pipeline, `push-gitee.mjs`, `ARMOR`/review fixes).

Full write-up: [`docs/MATCHMAKING.md`](MATCHMAKING.md) §33.

---

## 2. feedback6 — selective (2026-10-07)

**What it was.** Upstream's feedback6 line, released as **v0.2.1 (`c2a2ef77`)**. The upstream R21 stream is a set
of community rules (R21A…R21P + `fb6-diy-esc` + `fb6-small-fixes`). We took a **selective** subset.

**Taken (upstream hash = the commit as it sits in our history):**

| Upstream commit | Rule | Our golden move | Local commit |
|---|---|---|---|
| `322cd877` R21A | a 突袭 member may land on a teammate's half when both halves of a field are taken (two-helper 联防 and the Final Assault / Hidden Core pair); a lone helper's empty half, a solo boss field's other half and the hand/temp rows stay closed | 8 scenarios (boss pair fields + `coop4-ABYSS-7`) | `322cd877` |
| `11b05091` R21E | 外勤医疗 Touch casts 恳切福音 on an injured ally inside its 5‑2, and the Touch card is an operator card | `roster-041`, `coop2-NORMAL-14-standins` | `11b05091` |
| `dd3cb3c4` R21E | an operator's 凋亡 burst drains the official 技力 (stored charges included) | 5 (fields + `diy-058/059`) | `dd3cb3c4` |
| `6a081266` R21E | a refresh runs the 刷新时 特质 of the chess that stood on the board / in the hand when it happened | unchanged | `6a081266` |
| `8ae8c4e4` R21H | the round's enemy effects reach the 频次 器物 and the leaders' mid-fight summons | 74 | `8ae8c4e4` |
| `c44f2ad6` R21D | a consume-on-equip item on a full carrier opens the replace dialog and replaces the picked item first | 10 matches | `c44f2ad6` |

**Skipped (not taken at that time):**

- **R21B** (联防 on the round's battlefield) — **ours already did this** (`14b58ec1` / `1fa045bf` / `9ddce457`,
  `docs/MATCHMAKING.md` §35.4 reverts upstream #41's escaped map).
- **R21C** (自选 picks in bond member lists), **R21F** (enemy flyer hover), **R21G** (held control messages),
  **`fb6-diy-esc`** (Esc in the 自选 picker), **`fb6-small-fixes`** — not part of the selective set (where the
  behaviour was wanted it is present in `ours` by another route or arrived later).
- **R21P 满潜** — not merged **in this batch**; **superseded by the v0.2.6 whole-branch merge (§11): the fork keeps it (§0)**.

**Conflicts.** The R21E Touch card reads our `tokens.json` record; every golden was regenerated on the merged
tree and the R21 streams' moves were kept. Local: `8fa90abb` (feedback6 selective: regenerate the golden corpus
for R21A / R21E×3 / R21H / R21D).

**Our own version bump** at this stage: the fork went from the merged `0.2.0` toward its own `0.3.0` (the next
section). Upstream's own release tags `v0.2.1`/`v0.2.2`/`v0.2.3` exist in the store as upstream objects; our fork
does not bump to them.

---

## 3. 0.3.0 — our own feature release (2026-10-08/09, not upstream)

0.3.0 is **ours**, not an upstream merge — but it sits between the merge batches and is the state the next batches
were applied on top of. It brought the lobby community (更新日志 / bug提交 / 公开房间), the 8th custom operator
**克莱门莎** (`char_4231_clemnt`), room text chat (等待室 + 局内 临时气泡), the 凯尔希·思衡托 S2 特效 fix, the
official battle-fx art (two-tier system for the whole roster + our operators), and it bumped `APP_VERSION` to
`0.3.0`. This work is 0.3.0/**deployed** and is documented in [`CHANGELOG.md`](../CHANGELOG.md) 0.3.0 and
[`docs/MATCHMAKING.md`](MATCHMAKING.md) §36–§38 + [`docs/OUR-FEATURES.md`](OUR-FEATURES.md) §1–§7.

---

## 4. feedback7 — the R22 batch (2026-10-09/10)

**What it was.** The large feedback7 stream, upstream HEAD **`62eb1134` (feedback7 v0.2.2)**, later **`1db8e510`
(0.2.3, also `upstreamm/master`)**. The full ordered upstream commit list is preserved at
`D:\DOTK\_merge-attrib\all-fb7.txt` (138 commits); the per-commit triage is in
`D:\DOTK\_merge-attrib\apply-log.txt` and the area index in `order.txt` / `take-order.txt`. Areas:
`G-TOOLS`, `G-UI`, `G-SMALL`, `stats`, `UIBACK`, `R22-GHSIM`, `R22-OSIM`, `R22-RENDER`, `R22-HUD`,
`R22-FIELDS`, `R22-LATE`, `R22-VOICES`, `dober`, `R22-E2EFIX`, `R22-UNBAL`, `R22-LOADOUT`.

**Method (the selective cherry-pick).** Each upstream commit was **cherry-picked onto `ours` with its author and
subject preserved**, then adapted to the fork where our tree differs. The triage marks are:

- `OK` — cherry-picked as-is (source applied; goldens later).
- `OKg` — cherry-picked and marked **"golden ours"**: the commit moves golden scenarios, so the golden corpus was
  regenerated in **our** combine commit (attribution first, see below).
- `SKIP` — not applied; the reason is one of: **ours already has it** (a fork implementation with the same
  behaviour — we do not take upstream's file), **the hunk lives in a file our fork rewrote** (`render/units.js`,
  `skills.js`, a kit, a test), **doc-only leftover** (the code is already ours), or **excluded by the owner**
  (LOADOUT, the dobermann extras). `SKIP-ALREADY` / `EMPTY` mean the behaviour/diff was already present.

**Golden attribution.** No golden file was hand-edited. For a moving commit, the change was reverted alone →
`node tools/golden.mjs` shows **zero** diff; restored → the diff is exactly the expected scenarios. The combined
regenerations are our commits **`eeae4210`** (R22 source changes: roster 21, bonds 14, fields 15, matches 12,
standins 2, diy 8 move) and **`177bad63`** (re-based onto Group A, combined corpus). The rule is
[`docs/AI-WORKFLOW.md`](AI-WORKFLOW.md) (b).

**Taken — by area** (upstream hash → ours; the rule in one line; `→` = our re-implementation under our author):

*G-TOOLS / G-UI / G-SMALL / stats / UIBACK*

| Upstream | Ours | Rule |
|---|---|---|
| `51c53de1` | `a202a59a` | listen on `::` so one socket serves IPv6 and IPv4 (#291) |
| `c36320fe` | `eb9b4092` | GitHub issue templates (#300) |
| `e8ba0912` | `c48adc99` | battle performance bench under `public/dev` (#198) |
| `1f147a28` | `74357012` | `tools/ci.mjs` + `npm run ci` (#367) |
| `a2a3f524` | `252c499d` | `SP_VERIFY` re-runs slices inside the 8 ms budget (#352) |
| `5f0a06cc` | `99afe008` | retreat with a full bench counts the summon stack's slot (#361) |
| `bc22f9cb` | `808b476e` | Enter on the equip-replace dialog keeps native behaviour (#358) |
| `59525390` | `286b9adb` | clear the 调度中心 upgrade confirm for the level after D (#356) |
| `246622be` | `baf4a344` | spectator prep view updates after a 机变 pick (#349) |
| `8597b66d` | `cddc8669` | boot build tag includes sim / shared / data (#351) |
| `e2503c7f` | `1b7b9385` | import dialog traps keyboard focus (#341) |
| `063408e4` | `095a3a5e` | `build-data --refresh` fails instead of falling back (#350) |
| `d07d97dc` | `c9c5879f` | selling a summoner counts the slots its stacks free (#309) |
| `5662b7ef` | `19eab0c7` | out-of-order language-pack responses (#304) |
| `25bcdff3` | `fab2adab` | reselecting the same operator keeps its draft skill/module (#306) |
| `7c307d86` | `25f5fa3b` | a reconnect token cannot be claimed twice (#299) |
| `b5c29b53` | `1fffc8ff` | asset downloads honour `HTTP(S)_PROXY` (#289) |
| `fd791a66` | `7572dbdb` | co-op rooms can make AI teammates draft last (#368) |
| `073507ec` | `fed6ee97` | double-click a teammate avatar in prep to open their field (#374) |
| `3f884412` | `2ef6339b` | settings can copy local diagnostics (#321) |
| `438a6b52` | `e33a8838` | the local statistics page (PR #323, as submitted) |
| `51e0e60b` | `ecf2d1d0` | a match left right away stays in history but does not count; bounded storage; tabs |
| `df540b62` | `a0d2e884` | a stage device explains itself on a tap (#228 / PR #229) |
| `911e4bff` | `a9a1592a` | a 设置 button in the lobby / room top bar (#238) |
| `7fb41f4f` | `73de8b8d` | 准备就绪 folds the shop bar (#138) |
| `d7c665db` | `e071de72` | the 观战席 capsule + host removes a spectator (PR #120) |
| `b4bc89ad` | `d8ce0214` | the top-bar capsule counts resolved = killed + leaked (PR #308) |
| `4bb0c11e` | `7f54f647` | a 调度中心 upgrade opens the new shop slot EMPTY (#332 / PR #333) |
| `f632e0b0` | `24c074bc` | `docs/design/client.md` names the new screen pieces |
| `1a880699` | `d0af4e5a` | a finished 联防 / boss-pair field publishes its own resolved (our capsule-progress fix) |

*R22-GHSIM / R22-OSIM / R22-RENDER / R22-HUD / R22-FIELDS / R22-LATE / dober*

| Upstream | Ours | Rule |
|---|---|---|
| `3356b340` | `e8c7bb30` | ≥3 overlapping 同名效果取最高 resume strongest-first (#342 / PR #348) |
| `5a50f7b5` | `a898e5a0` | REA-Y「攻击范围内存在N名…」 applied by the engine (#293) |
| `a0cd6826` | `56e9de88` | 异客 S3 雷暴 covers the 13-tile diamond at the target's tile (#322 / PR #329) |
| `b2510524` | `b8f598ce` | 歌蕾蒂娅 S3's skill-end net pulls within 1 tile (tornado keeps 1.5) (#324 / PR #329) |
| `ca671f2f` | `7672a38f` | 大帝 加急调度 stacks without a cap (#328 / PR #329) |
| `bfef34ff` | `b3c561ba` | 假想敌：骨刺 changes model with its 隐匿 (render) (#296 / PR #365) |
| `c250ff66` | `77c18a03` | 假想敌：骨刺 targets as PRTS writes (sim) (#296 / PR #365) |
| `4bd154e3` | `2549d8af` | a 速射手 blocking a ground enemy shoots a flyer first (#220, owner) |
| `895653fc` | `4cb35fd5` | 帝国炮火先兆者 shells hit the impact tile + 8 around (#364) |
| `38d4c3e4` | `85a2e8ae` | 饵·【文火慢炖】 skips noStack bonds (owner) |
| `6d6fbe92` | `b27dc27b` | 伊内丝 S3 restarts on a 突袭 landing |
| `42caca3b` | `d583d719` | 引星棘刺 alchemy units restore HP as 生命回复速度 |
| `977215e1` | `1fe6956d` | PRTS 不可对空 effects spare the flying 炎佑 |
| `dd23572b` | `b2701903` | 琳琅诗怀雅's 香槟炸弹 never shows an HP bar |
| `1e78648a` | `f8ad9834` | closed eyes stay closed without the stencil masks (GitHub #177) |
| `6326dd4d` | `c1a56290` | a late-seen attack plays its whole clip (#246) |
| `8a64edc9` | `4781a863` | an enemy out its attack recovery is drawn standing (PR #381, supersedes #307/#314) |
| `8ae891f1` | *(n/a)* | HP-bar ammo cells: the sim/snapshot part is ours; the doc hunk was skipped — see skipped below |
| `030d0a29` | `fee27b1c` | a renderer that loses the 12 s race no longer mounts late (PR #302) |
| `3484178e` | `2be8fd90` | an early skill cue is held and sounds once (PR #292) |
| `bc11c0d6` | `58d56357` | cached-atlas refreshes take turns from the update order (#327 / PR #334) |
| `16df0bf4` | `ef5d6675` | every shop card draws its own slot's frost (#354) |
| `ffa538c3` | `0e277b34` | 赤刃明霄陈 S3's sword wave is drawn along its path (PR #382, owner item 12) |
| `a87cc1e9` | `96ae10db` | boss-field portals teleport (route-end → far exit → that side's door) (#336 / PR #337) |
| `f14b3a06` | `c8b2ee6a` | 耀骑士临光's 卡西米尔 redeploy reduction floors at 0 (#370) |
| `8d896e40` | `67e40844` | the path tie-break never wades into more 深水区 (#375) |
| `1205336a` | `ee95372e` | a route ending on a corner portal stays hidden 3 s (review of #337) |
| `48a2d37e` | `34365c87` | 突袭 members jump to 隐匿 ground enemies (owner, GitHub #316) |
| `19c7b268` | `fcef8d87` | a 画卷 copy that completes a merge copies the target's equipment |
| `1a67ecc3` | `3af24d3f` | 引星棘刺 S1: two alchemy units add their DEF on one ally |
| `7c56335c` | `4bff9b26` | 谢拉格's 盟约寒风 blows a blizzard up the field (PR #386, owner) |
| `03688c82` | `dc1294ec` | 度算浪波 breaks an HP-ratio tie by the latest deployment |
| `ac423184` | `eec49a10` | a 画卷's copied items arrive unequipped |
| `2df1cf15` | `a41a2e76` | a watched teammate's bond popup counts their bench (#385 / PR #387) |
| `0ca2a9c2` | `45a8cc7f` | an open detail card draws its field unit's current attack range (#281) |
| `05eb2b80` | `eb98158d` | the Final Assault / Hidden Core pay a 战术特训 perfect-battle card (PR #353) |
| `66a228c6` | `f09499f1` | a boss field's perfect payout needs the client result to agree with its `b.progress` |

*R22-VOICES (the JP dub) and the UNBAL slide*

| Upstream | Ours | Rule |
|---|---|---|
| `cb8865d9` | `cb2e3ed9` | a tap on an operator says its 选中干员 line in every phase (owner) |
| `ddf8c39e` | `b398cc46` + `af981bd7` | **the Japanese voice dub** as a second tree beside the Chinese one (`audio.voiceJp`, 设置 → 语音语言 中文 / 日本語, CN fallback; full zip ships both) — our packaging (one switch, `FULL_ZIP_JP_VOICE`) differs from upstream's, so re-implemented |
| `bcee737f` | `af981bd7` | voices review fixes (a 选中 tap no longer restarts the battle-voice gap; the second card says its 选中 line; measured JP size) |
| `2669b6ab` | `20ae5ac2` + `5f78eb63` | a pushed / pulled enemy **slides** to where the sim put it; a dying flyer keeps its lift; a long Die clip plays whole (PR #380) |
| `7a33bc7e` | `453a4e81` | a unit killed on the step of its push lies where the sim put it (Grok review) |
| `cdf2bd5c` | `6e71870d` | the official **失衡 (UNBALANCE)**: no walking / normal attack for the push's 位移时间 or the pull's window (idea PR #392, re-implemented from the sources) |
| `1db84d79` | `c59aab17` | 失衡 review fixes (pulled 静态刚体 held for the window, 弧光锋卫 bleeds, no skill/blink/scripted move, route APPEAR / 逐火 重生 ends it) |
| `a0043d42` | `5616d9b7` | **Preserve enemy facing through push and pull slides** (#418, #427) — re-applied on the R22 slide stack |

*Adaptations, goldens and data (ours):* `9947a64a` (`portalPickup` uses our `Math.hypot`, no `detmath.js`),
`5fa3ae2d` (adapt the strongest-status overlap test + README suite count), `eeae4210` and `177bad63` (goldens),
`2cab8b6b` (**rebuild `data/enemies.json`** — a one-line drift left by the cache merge when 克莱门莎 was added;
the offline rebuild reproduces `data/` byte-for-byte again).

**Ours on top of the statistics page (PR #323 — not an upstream merge).** The local statistics page (`438a6b52` /
`e33a8838`, rows above) later grew a **server-backed** store: `shared/stats.js`, `server/stats.js` on a new
`match_stats` table (schema v5), the `stats.submit` / `list` / `clear` / `view` protocol, the per-owner sync and the
online-player `stats.view`. That layer is entirely ours (caps = 2× the mainline) and must survive a merge — see
`docs/MATCHMAKING.md` §40 and `docs/OUR-FEATURES.md` §8.

**Skipped — the explicit list (upstream hash + why):**

| Upstream | Why skipped (the files it would have touched) |
|---|---|
| `ffa538c3` | already ours — `SKIP-ALREADY` (Group A's `0e277b34` drew the sword qi) |
| `8a64edc9` | `EMPTY` — already applied under another commit |
| `2669b6ab` | our `render/units.js`, `test/render/unitview.test.js`, `test/sim/displace-fx.test.js` differ — ported by hand (`20ae5ac2`/`5f78eb63`) |
| `ddf8c39e` | `README.md`, `data/assets.json`, `docs/DEPLOY.md`, `tools/package.mjs` differ — re-implemented (`b398cc46`) |
| `f2aec39e` | our `server/sim/content/bosses.js` differs — the Hidden-Core 链 change was not taken |
| `7e8b435f` | our `chess_char_4_01-rmixer.js` differs |
| `6326dd4d` | our `test/render/feedback2-enemy-attack-clip.test.js` differs |
| `8ae891f1` | our `interp.js` / `battle/events.js` / `op_hsgma2.test.js` differ — the HP-bar readout is ours |
| `030d0a29` / `bc11c0d6` | doc-only leftovers (`docs/design/client.md`); the code is ours |
| `bfef34ff` | our `render/units.js` differs — ported by hand (`b3c561ba`) |
| `5a045731` | 望's `op-wang.js` / `op_wang.test.js` differ |
| `5f98baec` / `e733171b` | our `chess_char_3_04-swire2.js` (琳琅诗怀雅) / `tokens.js` differ |
| `4128965a` / `db29acf9` | our `skills.js` differs (the #298 instant-skill cycle) |
| `bcee737f` | our `detailPanel.js` / `feedback7-voices.test.js` / `tools/package.mjs` differ — re-implemented (`af981bd7`) |
| `7a33bc7e` | our `render/units.js` differs — ported by hand (`453a4e81`) |
| `69d791f9` | our `skills.js` / `queries.js` differ (白铁 铁钳号) |
| `2df1cf15` / `0ca2a9c2` | doc-only leftovers (`docs/PLAYING.md`); the code is ours |
| `a1bc37ed` | our `public/js/ui/gameLogic.js` differs (Enter during facing selection) |
| `cdf2bd5c` / `1db84d79` | our `displacement.js` / render / goldens differ — ported by hand (`6e71870d`/`c59aab17`) |
| `b972c1fc` / `267a826b` / `917e8924` | our `screens/diy.js` and the loadout e2e tests differ |
| `56a7b918` / `e6321457` / `1ab12763` | **excluded by the owner** (教练 personal choice; the bots' zero-range heavy-guard placement; their docs) |

**R22-LOADOUT (excluded from this batch, §0; re-adopted later).** `7e09c63d`, `ec0a2fc6`, `96d9441f`, `7a0937e3`, `519f04e2`, `dc336f24`,
`8e2b981e`, `4f8f5d2a`, `9f36db32`, `4d63e9d5`, `66297106` — the per-operator 潜能 / 练度 loadout screen; the
owner excluded it here and it was not applied **in this batch**. **Superseded:** the whole-branch **v0.2.6** merge (§11)
brought it in and the owner chose to keep it (2026-10-14, §0).

**Local commits produced:** the ~50 cherry-picks listed above plus the goldens/adaptations/data commits, ending
`177bad63`, then the slide + UNBAL stack `20ae5ac2`→`c59aab17` and `b3c561ba`/`b398cc46`/`af981bd7`/`2cab8b6b`.

---

## 5. Group A — the post-0.3.0 upstream combat fixes (2026-10-09/10)

**What it was.** A small upstream stream on top of our pre-Group-A tip `a4e11922`
(tag `backup-pre-groupA`). Upstream HEAD ~ the tip of this stream. The commits are authored `sganggs` and were
applied **linearly** (no merge commit), then adapted.

**Taken (upstream = local hash here; they were applied as-is):**

| Commit | Rule |
|---|---|
| `a181b462` | 修复赤刃明霄陈三技能对空自动开启并核实社区反馈 (chen3 S3 air + community combat) |
| `09d74ee3` | charged guardian heals act without enemies; mixed S2 triggers fixed (#406) |
| `bffd06c9` | source-owned Lemuen (蕾缪安) detection and wanted-skill triggers (#428) |
| `a0043d42` | preserve enemy facing through push and pull slides (#418, #427) |
| `5f9e0d51` | count Fartooth (远牙) granted layers on doll swaps (#415, #429) |
| `fe2d1bff` | correct community-reported combat and strategy draft behaviour |
| `2e793db3` | clipboard fallback selection inside dialogs (#433) |
| `ddea1542` | report missing asset leaves + opt-in strict mode (#421) |
| `42fe3279` | Korean wording + default contribution template (#414, #432) |
| `e6f72273` | clean up browser test pipes; scope deliberate outage errors |

**Our adaptations (authored `merge`):** `a36b475e` (restore the rear-player 蕾缪安 S3 lock/ammo regression onto
our test file), `6bdd0800` (**golden: regenerate for Group A gameplay** — chen3 S3 air, guardian heals, Lemuen
wanted, doll-swap layers, community combat/draft), `ce11e4fc` (adapt the Group A regressions to our fork).

**Conflicts.** Where upstream's test/doc files differ from ours (the Lemuen regression, the combat/draft tests,
the docs), the upstream behaviour was kept and the fork's files adapted. Golden re-baselined once on the combined
corpus.

**Note.** The facing fix (`a0043d42`) appears twice in the graph: as the Group A cherry-pick and again as
`5616d9b7` on the R22 slide stack (the R22 RENDER/UNBAL work re-applied it on top of the slide). Both are in
`ours`.

---

## 6. Group C — the R23 stream (2026-10-10)

**What it was.** The final upstream feedback7 additions after v0.2.2, the **R23** stream (plus our adaptations).
Built on the `groupc` branch, rebased to `groupc-rb` = `ours` HEAD.

**Taken (upstream, authored `sganggs`; the same commits appear on `groupc` as `8cbf0ee4` / `de121460` /
`bfbe07e9` / `b4adce31`):**

| Commit (`ours`) | Rule |
|---|---|
| `ddaef46f` R23-TOAST | 拟态物质 / 简易通讯机 / 寻呼模块 that grant nothing say why (`{who}：卡池中已没有{name}` / `{who}：没有可获得的同盟约干员`); the item is still destroyed; en / ja / ko / zh-TW; golden unchanged (GitHub #401, owner OK) |
| `10a7f68d` R23-TICK | an attack interval or a time-SP cost of a whole number of frames takes exactly that many — 1 s = 30 frames, not 31 (PR #402); **golden: every family moves** |
| `4dde652e` R23-TICK | the docs for the whole-frame rule: `docs/SIM.md` §2 / §7.1, `docs/design/geometry-time.md` §4, §27.61 in the DESIGN index + the intro area map |
| `d366dcc0` R23-DRAGSNAP | a dragged operator stands on the tile under the pointer while it is a legal target (`render/drag.js` `dragStandTile`), held under the pointer elsewhere; pick / highlight / tileHover / wheel / drop stay the pointer's tile (the owner's 2026-10-09 recording; report in PR #403, not merged); golden unchanged |

**Our adaptations (authored `merge`):** `cd4887ed` (adapt the 顶栏胶囊 resolved test to our
`teammateProgress`), `8d20f50f` (regenerate the golden corpus for the applied R23 source, rebased onto `ours`),
`f26a4837` (adapt the doc / data tests to our fork and **regenerate the stale `data/enemies.json`** — the one-line
drift is now gone and `node tools/build-data.mjs --offline` reproduces `data/` byte-for-byte).

**Golden.** Every family moved with R23-TICK (commit `10a7f68d`), then was regenerated in `8d20f50f`; compare
`roster 49`, `bonds 46`, `fields 22`, `matches 18`, `standins 10`, `diy 138`.

**Verification.** The isolated-worktree full suite at HEAD `f26a4837`: **5806 tests / 5795 pass / 0 fail /
11 skipped** (see the report in `docs/PROJECT-STATE.md` §9).

**Deliberate divergence — SUPERSEDED 2026-11-07（owner 决定保留）。** The 设置 → **问题反馈 / DIAGNOSTICS** section that
upstream's `3f884412` added (our R22 port `2ef6339b`, §4 above) was dropped in `60e9eab8`: it looked like a duplicate of
our own bug-report entry point (the 设置 dialog's 「bug提交」). The 2026-10-14 v0.2.6 whole-branch merge (`aec85c5d69`)
brought it back, and the **owner decided on 2026-11-07 to keep it** — the two are complementary: 「bug提交」 submits a
structured report into SQLite / the admin page, while 诊断信息 copies this browser's error log and device details to the
clipboard for a GitHub issue. `public/js/diag.js` feeds both. **The section is no longer on the 永不合并 list (§0)**;
the upstream 设置-button placement below still is.

**Divergence (2026-10-11) — the 设置 button's position.** Upstream `911e4bff` put the 设置 button left of 玩法说明 in the
lobby / room top bar; we keep 设置 in the top bar's right-hand group instead — in the lobby immediately before the 档案
account chip (right of 登录 / 注册), in the room beside the invite key — so the merge must not restore upstream's middle
placement (§0). Lobby right group, left→right: 统计 · 干员调配 · 登录 / 注册 (guests only) · 设置 · 档案 chip.

**Divergence (2026-10-12) — 玩法说明 / 资料库 are NOT in the 设置 dialog; bug提交 still is.** The lobby's top bar keeps 公开房间 · 更新日志
(and the room keeps its other controls). The 设置 dialog's action row now carries only the player **bug提交** entry beside 完成:
`public/js/ui/settings.js` `set-bug` → `openBugReport` (the `ui/community.js` `BugReportHost`, mounted once by `main.js`,
`css .bug-host` above `--z-modal`, opens above the modal and still submits through `bug.report` + the image upload). The
2026-10-11 玩法说明 (`set-guide`) and 资料库 (`set-codex`) actions were **removed on 2026-10-12**: the codex has its own
lobby top-bar entry (`codex-entry`) and the guide stays reachable in-match (the gear / step-head `GuideButton`,
`ui/matchChrome.js`). A later merge must not move the bug提交 entry back onto a top bar nor drop it, and must not
re-introduce the removed 玩法说明 / 资料库 settings actions. (The in-match gear / step-head 玩法说明 buttons stay as they are.)
The **title screen's** own 玩法说明 button (`.title-guide`, in the callsign console's 已连接服务器 · ping row, next to the
settings gear) was **removed** earlier — the title reaches the guide through the in-match triggers now, and the connection
row carries only the status dot / text / ping · 设置 · 全屏.

**Divergence (2026-10-11) — a 本局禁用 bond is banned from being OFFERED, not from taking effect.** Upstream's
`computeBonds` skips `gd.modeInactiveBonds` (`01a44cd2`; the 本局禁用 UI `b4fa21a0` / `695ece26` / `c0cc1d61`, all
carried unchanged by our merges) so a bond the mode never offers could never activate — and upstream's `battleBonds`
(the 0.1.3 §27 fix) even handed such a bond to the battle as an INACTIVE entry. The owner's decision of 2026-10-11
(「被 ban 的盟约即使被激活也无法生效」): **the ban only governs the offer** (the pool, the strategy draft, the bots);
`computeBonds` now counts every bond, so a banned bond whose members reach its threshold is `active` and its effect
applies, while one below its threshold stays inert (its layers still ride into the battle, §27). `bondList` still marks
an inactive one `off: true` (grey 本局禁用 disc) and the dialog says 本局禁用 until it is activated. Blacklisted in
§0; self-check: no `modeInactiveBonds.has(id)) continue` in `computeBonds`, and `battleBonds` forces no `active: false`.

---

## 7. Pending: the displacement-slide + 失衡 port (`port-r22-slide`)

The branch **`port-r22-slide`** (worktree `D:\DOTK\_merge-wt`) was created to hold the R22 **push/pull slide +
失衡 (UNBALANCE)** port while it was resolved by hand (the upstream commits `2669b6ab` (slide), `7a33bc7e`
(dying-view anchor), `cdf2bd5c` (UNBAL) and `1db84d79` (UNBAL review) all `SKIP` in the batch — see §4).

**Status at HEAD `f26a4837`:** the branch is an **ancestor of `ours`** — `git rev-list --count
port-r22-slide..ours` = 40 and `git log ours..port-r22-slide` is empty. Its tip `b3c561ba` and the whole slide +
失衡 stack (`20ae5ac2` → `5f78eb63` → `453a4e81` → `6e71870d` → `c59aab17` → `5616d9b7`) are **already integrated**
in `ours`, so **nothing remains to merge from it**. Do not delete or touch it (per the owner); it is kept as the
staging branch of record for that port.

> If a future instruction says the slide/UNBAL port is still pending, re-check this: at `f26a4837` it is in.
> The branch's own tree is 40 commits behind and is **not** a source of truth.

---

## 8. 0.2.3 PWA install icons + manifest (mint rook) — the 添加到桌面 button's missing half (2026-10-11)

**Why.** Our title screen's 添加到桌面 install button (`public/js/ui/install.js`) was a graceful no-op because our
tree shipped no `public/manifest.json` and no icons, so no browser fired `beforeinstallprompt`. The 0.2.3 install-icon
work had never been merged (it rode in the skipped 0.2.3 batch).

**What came in** (taken verbatim — `git checkout upstreamm/master -- public/manifest.json public/icons`, verified
byte-identical blob hashes):

| Path | Notes |
|---|---|
| `public/manifest.json` | `name 卫戍协议：盟约` / `short_name 卫戍协议` / `start_url`+`scope` `/` / `display fullscreen` / `orientation landscape-primary`; `any` and `maskable` 192 + 512 PNG icons |
| `public/icons/app.svg` | the 512-square mint-rook master (owner's pick, refines the 0.2.x castle) |
| `public/icons/app-192.png` `app-512.png` | `purpose: any` |
| `public/icons/app-maskable-192.png` `app-maskable-512.png` | `purpose: maskable` (mark inside the W3C safe circle; `tools/export-app-icons.py` `MASK_SCALE = 0.875`) |
| `public/icons/favicon-16/32/48.png` `favicon.ico` `apple-touch-icon.png` | favicon + Apple touch (the ICO keeps its transparent 1-bit mask) |

Upstream commits: `90421254` *重绘系列通用安装图标…manifest sizes, maskable and favicons re-exported* and `9ec84f36`
*the install icon keeps the 0.2.x mint rook (the owner's choice)…*. Their tooling (`tools/export-app-icons.py`,
the PWA section of `tools/assets/manifest.mjs`) is **not** needed here — the binaries are committed — so only the
assets were taken. `public/index.html` now links the manifest and the icon set (replacing our inline data-URI
favicon).

**No worker is needed for the install.** Upstream ships none — its `public/js/pwa.js` states it explicitly — and Chrome
108 (Android) / 112 (desktop) dropped the fetch-handler requirement, so `beforeinstallprompt` fires without a worker
in current Chromium. At merge time we added none (a worker only for the install would risk the stale-`index.html`
class of bug and cost a startup per navigation, for a game already served over the LAN). Upstream's `public/js/pwa.js`
is **not** merged (we already have `public/js/ui/install.js`). **Later (0.4.0)** the fork added an **opt-in local asset
cache** that DOES ship and register `public/sw.js` — only when the player chooses 缓存到本地, and never for the install
([`docs/OUR-FEATURES.md`](OUR-FEATURES.md) §10). (Chromium on iOS and Firefox never fire the event; iOS gets the
manual hint, Firefox silently hides the button.)

**Stale-`index.html` guard.** `public/js/ui/ensureManifest.js` re-links `/manifest.json` at boot (its boot call is in
`public/js/main.js`), like `ui/ensureStylesheet.js`, so a served `index.html` that predates this merge cannot keep the
button hidden. The source of truth is still the `<link>` in `public/index.html`.

**Guards.** New `test/ui/pwa-assets.test.js` (the manifest is installable, every named icon exists, decodes to its
declared size, is opaque with a real mark, and the maskable ones stay inside the safe circle; the favicon / Apple tags
resolve to real files of the declared size). `test/ui/ensure-manifest.test.js` covers the re-link; the updated
`test/ui/title-surfaces.test.js` asserts the manifest + icons are present and linked (the install needs no worker; our opt-in `public/sw.js` asset-cache worker is a separate surface).

---

## 9. 0.2.5 official battlefield scenes on the 3D board (2026-10-12)

**Extraction on this machine (2026-10-12).** The owner's standing rule is the local client first: the **CN** Bilibili
client (`D:\...\Arknights_Data\StreamingAssets\AB\Windows`) has the autochess bundles but is **off-season** (no
`scenes/activities/act1autochess`), so the scene bundles came from the CDN (`fetch_scenes.py`) while the materials /
textures still came from the client. `node tools/setup.mjs --scenes` alone finds no client here (the owner's install
sits under a custom path, `D:\<local network games>\...`), so the run was
`node tools/setup.mjs --scenes --game "<CN AB root>"`. Result: **33/33 bundles**, **11/11 stages**.
`public/assets/local/scene/` = **92 files, 64,423,310 bytes** (`scene/<stageId>/{scene.json,scene.bin,lm<i>.png,lm<i>.webp}`
for the 11 stages; `scene/tex/` = 30 files); `.cache/official-scenes/26-04-13-12-31-42_e9b560/` = the 33 bundles
(**29,714,076 bytes** on disk; the list's 22,801,308 is the CDN-compressed size). Stages: `act1autochess_m01`-`m07`
and `act2autochess_m01`-`m04`. Backup at
`C:\Users\31273\AppData\Local\Temp\opencode\sp-scenes-backup-20261012.zip` (**67,603,003 bytes**; `scene\` +
`official-scenes\`) - restore in runbook (d) below. `data/local-assets.json` now lists all 12 `scene/...` groups
(`sceneListed` needs group `scene/<stageId>` with a `scene` and a `bin` entry); at the time the files stayed
git-ignored (`git ls-files` showed 0) — **superseded 2026-10-14: the owner committed them** so the CDN mirrors can
serve them (see ASSETS.md and HANDOVER §8).

**Why.** Upstream 0.2.5 renders the official battlefield scene on the 3D board (PR #532 / #533 by @andrew05060414),
falling back to our procedural metal board when a scene is absent. Our fork already had the 3D board
(`public/js/render/board3d/`), so this is an additive client feature plus a local extraction tool step.

**What came in** (each `cherry-pick -x`, adapted; author and subject preserved; the local commits carry the upstream
hash in their `(cherry picked from commit …)` trailer):

| Upstream | Status | What it is |
|---|---|---|
| `d482fbb8` | taken (`-x`) | the full ported feature: `load.js` `loadScenePack` / `parseSceneChunks` / `sceneGroupRects` / `sceneListed` / `sceneGroup`; `materials.js` `sceneMaterial` / `sceneWaterMaterial` / `sceneBlend` / `SCENE_LIGHT`; `scene.js` `setScenePack` / `_sceneResources` / `_disposeScene` / `_buildScene` / `sceneGroupVisible`; `app.js` `useOfficialScene`; the extractor `tools/local-extract/{scenes.py,fetch_scenes.py}` + `extract.py --only scene`; `tools/setup.mjs --scenes`; `tools/package.mjs` full-zip scenes; `tools/doctor.mjs`; `test/render/board3d-scene.test.js`, `test/scene-assets.test.js` |
| `3bb7fef7` | taken (`-x`) | `load.js` `mergeSceneChunks` / `sceneMaterialKey` and the `scene.js _buildScene` bucketing (chunks sharing a material / lightmap page become one mesh — draw calls back in budget), plus the boss-round real-server test reading the actual seat pairing (`test/ui/playtest2.real.e2e.test.js`) |
| `1fe81947` | **subsumed — no separate commit** | the raw #532 PR by @andrew05060414. Its whole content is contained in `d482fbb8` (the ported #533): `git diff 1fe81947 d482fbb8 -- public/js/render/board3d/ public/js/render/app.js tools/local-extract/` shows only refinements on `d482fbb8`'s side (a `load.js` reformat, the `c.lightmap >= 0` guard, the `sceneWater` array, the DXT5nm normal-map comment) and `app.js` is identical — so taking `d482fbb8` carries it. |

**Adapted to this fork** (ours wins where they differ):

- `load.js`: kept our `resetBoardPack()` (our fork never had the `threeFailures` retry state) and added
  `sceneCache.clear()`; the scene loader is otherwise upstream's.
- `scene.js` / `materials.js`: kept our `environmentMap` PMREM `__rt` disposal (`envRT`, which upstream lacks) —
  the merged files carry both the scene code and our `envRT` handling.
- `CHANGELOG.md`: our 0.4.0 section kept; one scene bullet added under 新功能. **Correction (2026-10-16):** this note
  used to claim upstream's history docs are not imported — the fork **does** carry them (`docs/history/0.2.5.md` is
  byte-identical to upstream's, 0.2.6 differs only by our own additions). Only the *in-progress* release doc had been
  dropped; since 2026-10-16 `docs/history/0.3.0.md` is carried too (our §32) — see the §32/§33 entry at the end.
- `docs/DESIGN.md`, `docs/DEPLOY.md`, `docs/ASSETS.md`, `docs/design/client.md`, `tools/package.mjs`, `tools/setup.mjs`:
  resolved to our docs and our JP-voice `held` logic, plus the scene row / paragraphs / `SCENE_ART_PREFIX` /
  `scenes` plan field. The stale `§30.17` citation in `docs/design/client.md` (our DESIGN stops at §29) was
  repointed at `docs/ASSETS.md`.
- `test/scene-assets.test.js`: fixed the Windows path (`fileURLToPath`; upstream used `new URL(...).pathname`, which
  yields `D:\D:\…`) and asserted our `.gitignore` invariant (`public/assets/local/scene/` ignored, since this fork
  otherwise tracks `public/assets/**`).
- `test/ui/playtest2.real.e2e.test.js`: upstream's fix reads `m.public.bossPairs`; our server publishes none, so
  `assignedBossSide` recomputes the pair from the alive players in seat order (the rule `prepCamera` already uses).
  Opt-in real-server E2E only.

**Nothing official is committed.** The bundles and the extracted files stay out of the tree: `.gitignore` now lists
`public/assets/local/scene/` explicitly (this fork otherwise tracks `public/assets/**`) and `.cache/` already covers
`.cache/official-scenes/`. `tools/package.mjs` ships the extracted scenes in the **full** zip when the packaging
machine extracted them (`SCENE_ART_PREFIX`; the `battlefield scenes` summary line) and never in the lite zip.
`node tools/setup.mjs --scenes` fetches (`fetch_scenes.py`: 33 bundles, 22,801,308 bytes compressed on the Android
list, md5-checked) and extracts (`extract.py --only scene`) on the machine. The client falls back to the metal board
whenever `data/local-assets.json` lists no `scene/<stageId>` — or a load fails, or `version` is unknown.

**Where they live / size.** Extracted: `public/assets/local/scene/<stageId>/{scene.json,scene.bin,lm<i>}` and
`public/assets/local/scene/tex/<texture>`; downloaded bundles: `.cache/official-scenes/<version>/`. In this
environment the scenes **are** extracted and cached (`data/local-assets.json` lists the `scene/...` groups and
`node tools/doctor.mjs` reports the 3D board usable); both live under git-ignored paths. Because they are
git-ignored, a `git revert` / `reset --hard` does not delete them; still copy them aside before a re-clone or
`git clean -x` (runbook below).

**Golden: unchanged.** The scenes are render-only — the 3D board is a client view over the same sim — so `test/golden/*`
is byte-identical (both `-x` messages say "golden: unchanged"; `node tools/golden.mjs` reports no movement).

**Restore point (the backup).** Annotated tag **`backup/pre-3d-scenes`** on commit
**`fc06debda36da1f7c735ed10be04d9ddf7625bdd`** (the pre-merge `ours` HEAD), pushed to GitHub and Gitee (remote tag object
`3d5a475afac546895812b4f220faa109254ec8f4`). A standalone bundle of the tag + `refs/heads/ours` is at
`C:\Users\31273\AppData\Local\Temp\opencode\sp-backup-pre-3d-scenes.bundle` (582,104,649 bytes, `git bundle verify`
okay).

### Runbook — revert the 3D scenes at any time

PowerShell, copy-paste. `$SP = D:\DOTK\Stronghold-Protocol`, `$STORE = D:\DOTK\_merge-scratch`.

**(a) Revert only the 3D-scene change (preferred — keeps the other concurrent merges).** Revert the two `-x`
commits; git adds a revert commit each, history stays linear and the other agents' work is untouched.

```powershell
$STORE = 'D:\DOTK\_merge-scratch'
git -C $STORE fetch gitee
git -C $STORE checkout ours
git -C $STORE pull --ff-only gitee master                      # the latest ours
$scene1 = git -C $STORE log --format=%H --grep 'cherry picked from commit d482fbb8' -1
$scene2 = git -C $STORE log --format=%H --grep 'cherry picked from commit 3bb7fef7' -1
git -C $STORE revert --no-edit $scene2 $scene1                 # newest first
# a conflict here just means later work touched the same files — resolve keeping the later work
```

**(b) Reset to the tag and re-apply the later work** (heavier; only if (a) conflicts badly). Keep the current tip so
nothing is lost, reset to the restore point, then re-apply the batches merged after it.

```powershell
$STORE = 'D:\DOTK\_merge-scratch'
git -C $STORE branch backup/ours-before-scenes-revert-$(Get-Date -Format yyyyMMddHHmm) ours
git -C $STORE reset --hard backup/pre-3d-scenes
git -C $STORE log --oneline --first-parent backup/ours-before-scenes-revert-* ^backup/pre-3d-scenes
# cherry-pick / merge the listed commits back, then publish with (c).
```

**(c) Publish the revert to the remotes (GitHub primary + Gitee) and restore the dev tree.** The store is the source of truth; the one-way helper
pushes it and mirrors it into `Stronghold-Protocol` (it never copies the dev tree back).

```powershell
$env:GIT_USERNAME = 'marseille1'; $env:GIT_PASSWORD = '<token>'   # the Gitee PAT, never committed
node $SP\tools\push-gitee.mjs --dry-run                           # what would move
node $SP\tools\push-gitee.mjs                                     # push HEAD:refs/heads/master + mirror
```

**(d) Keep / restore the extracted scenes without re-extracting.** They are **committed since 2026-10-14**, so a
revert or `reset --hard` onto an older commit *does* drop them (before that they were git-ignored and survived).
If they are removed, restore a copy or re-extract:

```powershell
robocopy $SP\public\assets\local\scene C:\Users\31273\AppData\Local\Temp\opencode\sp-scenes-backup /E
robocopy C:\Users\31273\AppData\Local\Temp\opencode\sp-scenes-backup $SP\public\assets\local\scene /E
# or from scratch (needs the client / network):
Set-Location $SP; python tools\local-extract\fetch_scenes.py; python tools\local-extract\extract.py --only scene
```

**Backup taken 2026-10-12** (the extracted scenes + the downloaded bundles):
`C:\Users\31273\AppData\Local\Temp\opencode\sp-scenes-backup-20261012.zip` (67,603,003 bytes) packs `scene\` (the 92
files) and `official-scenes\` (the 33 bundles). Unpack it and copy each part back over the tree:

```powershell
Expand-Archive C:\Users\31273\AppData\Local\Temp\opencode\sp-scenes-backup-20261012.zip -DestinationPath $env:TEMP\sp-scenes-restore -Force
robocopy $env:TEMP\sp-scenes-restore\scene $SP\public\assets\local\scene /E
robocopy $env:TEMP\sp-scenes-restore\official-scenes $SP\.cache\official-scenes /E
```

**(e) Last resort — restore the whole pre-merge tree from the bundle** (offline, no Gitee):

```powershell
git clone C:\Users\31273\AppData\Local\Temp\opencode\sp-backup-pre-3d-scenes.bundle D:\DOTK\_restore-pre-scenes -b ours
# then compare / cherry-pick back whatever work is needed.
```

---

## 10. 0.2.5 — the 驭械术师 funnel/drone hit fixes (upstream `e0f37718` / `a451ddcf`, ported) (2026-10-12)

**What it was.** The 0.2.5-dev funnel/drone commit and its review fix, cherry-picked and adapted where our tree
differs. The hit-tile rounding (#520) and the #523 外勤医疗 initial aggro were **already in `ours`** from the
concurrent low-risk batch, so this batch does not carry them (see the coordination note below).

| Upstream | Rule | Ours |
|---|---|---|
| `e0f37718` (PRs #537/#536/#535/#520/#518) | the 驭械术师 unreleased drones are ADDITIONS beside the caster's own hit (`funnelMul`/`funnelBodyHits`, `ai.js resolveHit`); a redeploy resets the drone ramp and the per-target map (`professions.js installFunnel`); 洛洛 S2 releases its drone into an independent skill tick that keeps the lock until a kill or the skill ends; bots softly avoid a living teammate's opening factions until that teammate is eliminated (PR #518) | taken: `ai.js`, `professions.js`, the funnel kits, `server/match/bot.js`. Dropped: `op-gdglow.js` (we keep `chess_char_377_gdglow-gdglow.js`), the 0.2.5 history/CHANGELOG docs, the #475 tests (ours never had them), and the PR #520 hit-tile part (`ours` already has it — see below) |
| `a451ddcf` (review fix) | attached drones (`funnelBodyHits !== 0`) keep the own hit for a skill that only buffs/retargets the attack; only a drone-only skill (`funnelBodyHits: 0`) skips it (耶拉 S2 both forms, 荒芜拉普兰德 S1) | taken (耶拉's two forms use the shared `kjeraRelease`; 荒芜拉普兰德 S2 is the drone-only case) |
| `f1ea116f` | golden matches recomputed on the merged tree | subsumed by our golden regeneration (below) |
| `37e0fffb` (#523) | the 外勤医疗 reserve medic takes the initial aggro order before the ordinary battle-start deployment | **not taken here — already in `ours`** via the low-risk batch (commit `3a91fb32`); the instruction was to take it only if the other agent had not, and the two branches raced |

**PR #520 (hit tiles) and PR #518 (bot).** The hit-tile round-half-to-even + `FIELD_EDGE_INSET` landed in `ours` from
the low-risk batch (`8994d163`, `roundHalfEven` defined and exported in `body.js`). This batch's own port (a minimal
`server/sim/detmath.js`) was dropped on the rebase — one implementation stays. The PR #518 bot change **is** taken
here: `ours` had only the crude hard-exclude (`4e904de3`, IceCodeNew's original PR commit, reserve → weight 0); the
ported `e0f37718` version makes it a **soft** reserve (`SOFT_BAND_RESERVE` = 0.25, the reservation lifts when the
teammate is eliminated), which supersedes it.

**Our funnel rules kept (deliberate divergence from upstream).** Upstream's 澄闪 (`op-gdglow.js`) is a fully custom
`dealDamage` drone model. Ours (`chess_char_377_gdglow-gdglow.js`, §31 / OUR-FEATURES §35.2) rides the shared
`funnel` profession: `attack.hits` is the drone count and every drone locks the ONE target (`funnelTarget` /
`funnelScale`), each at the full ramp-scaled ATK — the fix only adds the caster's own hit beside them. The own hit
stays on the normal attack and S1/S2; S3 澄净闪耀 停止攻击, so its spec sets `funnelBodyHits: 0` (drone-only, the ramp
inside the hits; `attack.hits` = 3 for +2 drones). `docs/SIM.md` (the `funnel` row) and `docs/design/engine.md`
carry this fork adaptation. `public/js/render/fx/official.js` is regenerated (the ported 洛洛 S2/`drone` fx made
`char_4040_rockr`'s table entry stale; generated file, `tools/build-fx-official.mjs`).

**Golden.** Attribution first: reverting only the non-golden source of the source commit and re-running `node
tools/golden.mjs --update` reproduces the pre-merge golden byte-for-byte (an empty `git diff 3f38337f -- test/golden`).
Moved: **roster 17 / bonds 14 / fields 2 / matches 15** (standins and diy unchanged — they field stand-in kits and
owned 6★ DIY picks, not the funnel's shop chess). The funnel/#518 changes moved the 补位 scenario's whole trajectory,
so `tools/golden.mjs` re-chooses its not-owned set (pieces with a 补位 prototype) to keep `test/golden-standins.test.js`
meaningful. Local commits: `cc35f164` (source) → `2661d8d2` (golden) → `881a80c0` (docs), on `3f38337f`.

---
## 11. v0.2.6 — the **whole-branch** merge (2026-10-14)

**What it was.** The first **whole-branch** merge since feedback5 (§1): `git merge origin/master`, not a commit-by-commit
cherry-pick. Upstream mainline **v0.2.6** = `488db49f`; the merge base is **v0.2.0** `1303321`, so the range brings the
**374 upstream commits** of the 0.2.1 – 0.2.6 line (the feedback6 / feedback7 tail included) on top of `ours` `417b1e97`.
Done in the throwaway worktree `_merge-v026` (branch `merge/v026`); **190 conflicts**, each resolved hunk-by-hunk keeping
both sides (never `--ours` / `--theirs` on a source file).

**Local commits.** `aec85c5d` (the merge; conflicts resolved, tests not yet green) → `c849a632` → `656fada6` →
`6a463e73` → `d2f4b411` (the adaptation) → `5e8207c8` (all gates green). The docs commits sit on top of those.

**Adopted upstream (kept and working).**

| Upstream | What we took |
|---|---|
| 潜能 / 练度 (0.2.2 …; `0ced21d3` fb7-loadout, `96d9441f` R22-LOADOUT) | the per-operator 潜能 (1–6) + 练度 (未精英化 / 精英1 / 精英2 / 精英2 Lv.60) set in 干员调配, **defaults 潜能 1 / 未精英化 since 2026-10-15** (满潜 6 / 精英2 Lv.60 before that) — **kept by the owner**, see the decision note below. Code: `shared/potential.js`, `shared/loadoutRecord.js`, `public/js/ui/loadoutModel.js`, `public/js/screens/cultivation.js` |
| 文字大小 (text-size scaling) | the 设置 rows plus the `calc(NN * var(--t))` rollout (254 declarations across 10 CSS files; a few test-pinned plain selectors stay literal) |
| 弹药数量 (#552) | the optional 「剩余 / 总」 ammo read-out under a yellow bar |
| Spine clip bounds / impostor sizing (#542) | `public/js/render/spine.js` (`clipBounds`, `CLIP_SAMPLE_*`) |
| Device slabs on the official scenes (#569) | `public/js/render/board3d/scene.js` (`M.raised`) |
| Deploy replay + landing sound (#416) | the per-round deploy replay and its landing SFX |
| Content-hashed asset URLs / brotli / traffic counters (0.2.6) | `server/http/{assetIndex,files,traffic}.js`; [`docs/ASSETS.md`](ASSETS.md) |
| Per-character voice dubs | `public/js/voicePrefs.js` (设置 → 语音语言) |

The rest of the range is the remainder of the 0.2.1 – 0.2.6 rules / UI **not** already carried by our R22 (§4) / R23 (§6)
cherry-picks; where our file already had the change, ours stayed.

**Kept from the fork (kept out of the merge).**

- The economy / card-pool rules, including **#488**: upstream's item-stock gate in `acquireItem` is removed again and the
  item-cap invariant allows the overdraw, so a `<获得时>` / strategy grant stays free ([`docs/MATCHMAKING.md`](MATCHMAKING.md) §39.2).
- `pool_equip_rockr` — our four 维式重锤 as `items`, not upstream's `weighted`.
- `public/js/render/spine.js` `windUp` (ours), alongside the new clip bounds.
- `tools/package.mjs` and the no-update-zip packaging (ours) — `test/update-package.test.js` went with it.
- `server/sim/content/kits/shared/summoner.js` `tokenStat` keys on `owner.def.tokenOwner ?? owner.defId` (our token variants).
- `server/match/builtinMeta.js` 拟态物质 grants with `requirePool:false`; `public/js/ui/gameLogic/settings.js` re-exports
  `VOICE_LANGS` from `voicePrefs.js` (the doubled definition).
- **Upstream 克莱门莎 (`op-clemnt.js`) is not taken** (§0): the kit file is absent while our
  `chess_char_4231_clemnt-clemnt.js` + `test/content/clemnt.test.js` stay.

**Upstream tests deliberately dropped (12).** Tests for content / features we do not carry, plus two audio tests:
`test/content/{community-round30,echo-counter-023,item-damage-procs,new-modules-023,skill-trigger-followup}.test.js`,
`test/match/{community-round30,leaver-isolation-ws,runner-pending}.test.js`, `test/ui/feedback6-diy-bond-members.test.js`,
`test/update-package.test.js`, and the two SFX tests (`test/feedback6-leizi2-attack-sfx.test.js`,
`test/feedback7-chen3-s3-sfx.test.js` — the mode-attack SFX are **pending regeneration** from the local client, so pinning
them now would pin the wrong audio).

**Golden.** The merge moves the corpus (**7 files**: roster, bonds, fields, matches, standins, diy + README) — upstream's
rule changes and the fork's full-potential composition both shift it; it was regenerated with the merged engine inside the
adaptation commits (`node tools/golden.mjs --update`, never hand-edited).

**The 潜能 / 练度 decision (owner, 2026-10-14).** The loadout subsystem was excluded in the R22 batch (§4,
[`docs/MATCHMAKING.md`](MATCHMAKING.md) §39.2), but the whole-branch merge re-introduced it and the owner chose to **keep
and adapt** it (reverting it back out would have cost more than adapting the tests); the fork content tests moved from
potential-0 to full-potential numbers then, and **moved back to the 潜能 1 / 未精英化 default on 2026-10-15** (owner's
decision, §39.2). The §0 R21P / R22-LOADOUT rows now read as *kept*, not *excluded*.

**Verification.** The full suite in the store at `5e8207c8`: **6600 tests / 6579 pass / 0 fail / 21 skipped**
(measured at *that* commit; the tree has moved on since — see `docs/PROJECT-STATE.md` §3 for the current
numbers, 6669 / 6654 / 0 / 15 on the desktop store);
`build-data --offline` leaves `data/` byte-identical; `kit-coverage --missing` 307/307 skills · 120/120 chess;
`i18n check en --strict` **1454/1454**; `doctor` exit 0; `eslint .` 0 errors; `check:imports` / `typecheck` pass; the three
docs guards 34 pass / 0 fail.

---

## 12. How to add the next batch to this log

1. Fetch upstream; write the ordered commit list (`git log --oneline <base>..<head>`) to a scratch note (the
   `_merge-attrib/all-fb7.txt` pattern).
2. Triage each commit into an area; mark `OK` / `OKg` / `SKIP` and the skip reason (already-ours / our file
   differs / doc-only / owner-excluded). Record it (`apply-log.txt` pattern).
3. Cherry-pick the `OK` set onto `ours`, **preserving the author and subject**, adapting to the fork.
4. Golden: attribute first, then regenerate in a dedicated commit (never hand-edit; never loosen a guard).
5. Update this file (a new `## N.` section), [`docs/MATCHMAKING.md`](MATCHMAKING.md) for any non-obvious rule, and
   [`CHANGELOG.md`](../CHANGELOG.md) for the release.
6. Full `node --test` in the store, then publish with the one-way helper (`node tools/push-gitee.mjs`) and mirror
   the working project. See [`docs/AI-WORKFLOW.md`](AI-WORKFLOW.md) (b)/(c).
---

## 12. v0.3.0 分批并入计划

> **进度（2026-10-16）**：B1 第 1 条 **已并入** —— `c983ce7d` 秘术师储存的攻击能量（血条下方 orb + 当前/上限，纯显示、golden 不变）。随附的 `571577ae`（改成**设置项、默认关**）**暂缓**：它依赖上游 0.3.0 的设置体系（`public/js/ui/settings.js` / `ui/gameLogic/settings.js` / 四份 i18n / CHANGELOG 全部冲突），而我们的 `ammo` / `wolves` / `neg` 这类血条读数本来就没有开关 —— 等设置体系对齐后再手植（相当于一个小功能：新增开关 + 渲染门控 + i18n）。下一条：`ea4fe48c` 作战统计（再接 `fbc3f522` 里 Worker 局隐藏的那部分）。（进行中，owner 2026-10-16）

`c24e17ee` (0.3.0) 相对我们的基线 `488db49f` (v0.2.6)：**390 个提交 / 807 个文件 / +111,918 − 9,489 行**，其中 **174 个文件我们也改过**（预测冲突）、**§0 命中 18 处**。数据面几乎未动（`data/` 仅 2 行）。先合并低风险批次（owner 2026-10-16）。

**方法**：在基于我们 `master` 的合并 worktree 里**逐条 `git cherry-pick`**（对上游的 merge 提交用 `-m 1`，或挑其内层提交）→ 冲突按「两边都保留」逐块解→ **每批一次** `node --test` + `node tools/build-data.mjs --offline`（零漂移）→ golden 变动就**单独一个提交**重算（AI-WORKFLOW 的叒因规则）→ 每批推一次。**每批前后都跑** `node tools/check-upstream.mjs` 看 §0 面。

### 批次 B1 — 低风险（体验 / 小规则修正）

| 内容 | 上游提交 | 碰到我们的 |
|---|---|---|
| 作战统计（局内伤害/治疗/DPS）可选默认关 | `ea4fe48c`（+ 后续 `fbc3f522` 改成 opt-in 并在 Worker 局隐藏） | `public/js/**` |
| 秘术师能量条可选默认关 | `c983ce7d`（+ `571577ae` 默认值决定） | `server/sim/snapshot.js` |
| 射程按敌人 0.1 碰撞箱判定 | `5bf337a5` | `server/sim/**` |
| 已出现的装备库存被拿空后仍可买（欠账）、凯瑟琳定向投放可刷突变细胞 | `72ebd9f3`（+ `f2af6107`） | `server/match/**` |
| 攻击追击（出手时在范围内就打完）、投石机三连击改 3 次独立攻击、野鬃推动方向 | `9f228439` | `server/sim/**` |
| 枯朽之种自毁改为速度 10 的弹道 | `a93a5d16`（golden `25685636`） | `server/sim/content/**` + golden |
| 假想敌：镜膜 首次被沉默后永久失去生命加成 | `1a701241` | `server/sim/content/bosses.js` |
| 维多利亚未激活攒到 25 层 → 激活那一刻立即发锤（远见/奇迹同规则） | `16567bbe`（+ `422b8091` 文案） | `server/sim/content/**` |
| 伊利昂的木驮兽 / 「越长尘」载客 | `18cb28fe` / `d19dd600` | `server/sim/**` |
| 风丸替身形态可对空（S2 召唤的替身仍不能）+ 队列奖励不消失 | `e54ac351` | `server/sim/**` |

（Q/X 撤退出售、W 悬停购买、暇息期预览区、拖拽镜头、临时整备区排队等在上游的 **round-44 / round-46 整合提交**里（如 `25705cdf`），需单独拆，并入 B1 后段）

### 批次 B2 — 中等（规则 + 配音）

| 内容 | 上游提交 | 备注 |
|---|---|---|
| 同盟自选玩家私人库存随公共卡池翻倍（#650：5 阶 16 / 6 阶 10） | `843ccb57`（合并行 `25705cdf`） | `server/match/gamedata.js`（**我们刚改过它——务必保留 §8 的 boost 层**） |
| 英语 / 韩语 / 本土配音，设置选语音 + 本土开关 + 逐人试听 | `8eb7f701`（+ `d93d6d30` data/assets.json + `f22b7129`） | `data/assets.json`、`public/js/**`；**需要对应的语音素材** |

### 批次 B3 — 大块（各自单独评估，不轻易并）

- **插件系统 + 工作台**（`plugins/`、`shared/plugins/`、`server/plugins/`、`server/studio/`、`public/studio/`、CSP、`SP_PLUGINS`/`SP_PLUGIN_SCRIPTS`、Docker）——纯新增但面大
  - **owner 2026-10-16 决定：暂缓（服务器不需要它）。** 现状核实：这 5 个目录我们**一个文件都没有**（上游合计 126 个文件），`server|shared/plugins/identity.js` 维持删除。这一轮并官方特效时它还**两次试图溜进来** ✗：`settings.js` 的上游 hunk 带了 `content.js` / `pluginTag.js` / `uiPlugins.js` / `shared/plugins/*` 的 import（都是**未使用**，已拆掉）✓；`server/http/static.js` 用 `git apply --3way` 时把**整个插件 HTTP 文档**（`/plugins/`、`/cs/`、`/vs/`、`/p/`）拖了进来（已回退手改）✗。
  - 若日后要并：单独一轮 + 单独分支；`SP_PLUGINS` 默认关；**先只并服务端 + 只读 `plugins/`**，工坊（studio）最后上；需要**显式改 §0**（re-add `server|shared/plugins/*`）；与我们的「本地 → 镜像 → 中继」素材链对齐是最贵的一块（`content.js` 会重写每屏读的 art manifest）。验收线：无插件时**逐字节不变**。
  - **更轻的替代**：我们已有 `packs/`（内容 / 语言包，`docs/PACKS.md`）+ kit 约定 + `tools/package.mjs` —— 想让朋友之间分享内容，**扩展 packs 比并插件系统便宜一个数量级**。
，且与我们的 8 名自造干员、客户端资源链相邻，**建议整块作为一次专项**。
- **官方战斗特效**（`tools/local-extract/fx.py`、`shared/`的 fx 运行时、`public/js/render/vfx/*`、设置「官方特效」）——**与我们自己的双层特效系统（OUR-FEATURES §2）直接重叠**，逐项决定，不整块合并。
- **统计页改版**（`946f9fb8`）——与我们自己的社区统计重叠（PROJECT-STATE §5），逐项取舍。
- **资料下载/导入 + 素材包**（`aa8d4fc1`、`5bc36c48`）——与我们的中继 + 镜像 + SW 链重叠，不整块合并。
- **机器人改进**（`a2e67454` 等）——与我们已合并的 feedback6/7 体系并行，需重新校准。

### 手植项目（owner 2026-10-16 点名：向官方学）

- **流动水面**：上游在 `public/js/render/board3d/`（`load.js` 加载 `TX_water_normal` / `TX_Caustics256` / `T_noise_clouds_01`；`scene.js` 的 `sceneWaterMaterial` 不受 lightmap；`layout.js` 区分「水面」与「动态水格平台 waterPlatform」）。**这块是 §0，我们不整块并**：用我们自己的 `theme.js`/`scene.js` 做一个**水波动材质**（法线贴图滚动 + 焦散动画），纹理走我们自己的 `tools/local-extract/` 提取。
- **回合开始的部署回放**：上游 `public/js/render/app.js` 的 `view.replayDeploys(uids)` + `DEPLOY_REPLAY_MS`（按部署顺序逐个回放入场）、`fx.deploy` 闪光、`UnitView.land` → `audio.deployCue`。`public/js/render/app.js` **不在 §0**，可直接学/手植。
### 两个手植项的核对结论（2026-10-16）

- **② 回合开始的部署回放：我们早就有了。** `public/js/render/app/tune.js` 的 `DEPLOY_REPLAY_MS = 50` 与上游**逐字相同**；`render/app.js replayDeploys`、`ui/gameLogic/phases.js deployOrder` / `roundStartReplay`、`screens/game.js` 的接线、`render/units.js land()` + `LAND_VOICES` / `warmLandings` / `audio deployCue` **全部在位**。所以「官方的部署动画更好看」指的**不是回放**，而是**部署时的官方粒子 / 特效** —— 那属于上游的「官方特效」子系统（B3；它的覆盖范围里就含「部署」）。要它得拉 B3 的那个切片，不是一条能单独手植的小改动。
- **① 流动水面：材质其实一直在动，缺的是「按每张图自己的水材质参数」。** `board3d/materials.js` 的深海水材质与上游**旧版逐行相同**（`uTime` + 两层滚动法线 `n1`/`n2` + 焦散 `uCaustics`），`board3d/scene.js:881-882` **每帧都在写 `uTime`**（`['water','mire','infection','smog']` + `this.official` 时的 `this.sceneWater`），官方水贴图（`[ucp]TX_water_normal` / `TX_Caustics256` / `T_noise_clouds_01`）本地提取里也都在。上游 0.3.0 真正新增的是**每张图自己的水参数**：`materials.js` 里带 `uTiling` / `uWaterSpeed` / `uNormalTiling` / `uFlowSpeed` / `uCausticsTiling` 的 `WATER_TUNING` 版本 + `applyWaterMaterial` / `sceneWaterInfo`，参数来自提取出的 `public/assets/local/scene/<map>/scene.json`。**这是 §0 手植**（board3d 归我们）：把我们那份旧材质升级成「按图取参」即可，不需要动别处。
### 卡住的并入项（2026-10-16 续）

- **商店库存欠账 + 凯瑟琳定向投放可刷突变细胞**（`72ebd9f3`，#624 / #631）**暂停待决**：它的核心是给 `acquireItem` 加 `requirePool` / `itemPool.debt`（道具库存池记账），而那正是 §0「上游道具牌库把「白给装备」也卡库存」那一条的表面（我们的模型是 `acquireItem` **不做池子检查**，`invariants.js` 里写着 "the fork's model, GitHub #488"）。同时它还改了**生成数据** `data/choices.json`（不能手改，得从构建器走）。两者都不是能机械合并的东西 —— 需要 owner 定：是否改成上游的「库存池 + 欠账」模型（那会动到 §0 的立场），还是只取「已出现的装备仍可购买」这一半。
- - **打磨石投石机三连击**（`31a172e2`）—— **已落地（2026-10-16）**。真正的原因是我自己第一次解冲突时只保留了 `passengers.js` 那一行 import、**丢掉了上游的 `boundedCount` / `PLUGIN_TIMES_MAX` 导入**，于是 `catapultVolley` 抛 `ReferenceError`、一颗石头也落不下来（探针给出 `b.errors[0] = boundedCount is not defined`）。而那两个工具属**上游插件系统**（`shared/plugins/limits.js` 71 行 / `officialBounds.js` 335 / `steps.js` 41），本分支没有插件、该上限对官方数据恒等，所以**内联**成 `Math.max(1, Math.floor(T(ab, "Attack.attack@times") ?? 1))`。模拟侧（`ai.js` 的 `deferHit` 消费端、`unique` 形态钩子、`catapultVolley` / `catapultStone` / `catapultSplash`）与上游 tip **逐字相同**，不是它们的问题；golden 另一个提交重算。
- **射程按敌人 0.1 碰撞箱**（`5bf337a5`）：200+ 行的碰撞 / 几何重构，父提交不是我们基线 —— 按单独一轮处理。

- **已按 A 落地（2026-10-16）**：商店里**已显示**的装备卡与装备奖励（机变卡、定向投放 / 见者有份）**不再因共享库存耗尽而拒绝** —— 删掉了 `player/economy.js` 的购买拒绝、`player/prep.js` 的奖励拒绝、`match/spDraft.js` `spCardAvailable` 的池子判定与 `match/views.js` 对 机变卡的置灰，**不引入任何欠账记账**（盘子可以超发 —— 本分支的 `invariants.js` 本来就允许，GitHub #488）；**不改 §0 立场**。生成侧的过滤（`spDraft` 的 `itemAvailable`、`pool.js` 的 `shopItemsByTier`）保留 —— **之后的刷新仍然不会出现空库存的装备**。测试：`test/match/shared-stock.test.js` 改写了原先钉住拒绝的两条、新增一条专测本规则。golden 未受影响。**#631（凯瑟琳【定向投放】可刷突变细胞）仍单独待办** —— 它只是 `data/choices.json` 的白名单，而 `data/` 是生成物，得从 `tools/build-data.mjs` 走 + 离线重建。

- **凯瑟琳【定向投放】刷突变细胞（#631）已落地（2026-10-16）**：机制按上游原样移植 —— `server/match/match/spDraft.js` 的 `rollItemId` 认池子的 `also` 列表（追加进该池子自己的抽取；不在 `shopItemsByTier` 里，所以商店装备格依旧不出售；它没有上限，所以总抽得到），构建器里写上 `pool_equip_kathe.also = ['chess_item_5_08_e_a']`。
  **数据的重建方式要留意**：本机的 `.cache/gamedata` 几乎为空，而取数地址是 `master`（没钉版本）—— 联网重建会把官方新版本的漂移一并带进来（实测：`chess.json` / `backups.json` / `enemies.json` / `tokens.json` 四个无关文件也变了）。所以只**保留了构建器自己写出的 `data/choices.json`**（差异仅一处 `also`），四个漂移文件已撤回；测试人员可在**缓存与数据同版本**的机器上跑 `node tools/build-data.mjs --offline` 复核：应为**零差异**。

- **多语言配音（英语 / 韩语 / 本土语言，`8eb7f701` + `d93d6d30`）—— 卡在素材，待单独一轮。** 我们现有日语 `audio.voiceJp`（默认）+ 中文 `audio.voice` 两套（设置「语音语言」二选一）；上游这一条加 **`audio.voiceEn`（182 名）/ `audio.voiceKr`（182）/ `audio.voiceNative`** 三套，代码在 `public/js/audio.js` + 设置 UI（另加逐人试听），清单在 `data/assets.json`（`d93d6d30` 只动了这一个文件）。**本机没有可提取的语音源**（`public/assets/local/audio`、`.cache/official-voice` 均不存在）—— 得先从官方客户端提取（或拿维护者的完整素材包）并**先推中继**，然后才能落代码 + 清单；否则设置里会多出“能选却没声音”的选项。

- **① 流动水面 —— 收尾已完成（2026-10-16）**：模块里抽出 `waterParamValues(info)` 与 `applyWaterParams(material, info)`，`waterMaterial`（棋盘水格）与 `sceneWaterMaterial`（场景水面）**共用同一套取参**；`scene.js` 在拿到那张图的水材质记录后，把它应用给棋盘的水格（上游 0.3.0：「棋盘上的水格和场景的水面用同一种水」）。**没有记录时逐像素不变**（棋盘水的焦散色调按默认倍率保持原样）；新增测试 `test/render/board3d-scene.test.js`（默认 → 按图 → 清空）。

### 射程按敌人 0.1 碰撞箱（`5bf337a5`）—— **已落地（2026-10-16）**

- 核心**全部自动合并**：`constants.js` 新增 `ENEMY_COLLIDER_RADIUS = 0.1`；`body.js` 新增 `colliderKeys` 与 `bodyInRange`（点状敌人用 0.1 半径的圆与范围格相交；巨型单位与同盟仍用 `bodyKeys` 的格子）；`battle/queries.js` 的范围桶改走 `bodyInRange`（格子判定一侧保留 `bodyInKeys`）；`Battle.js`、`battle/blocking.js`、`content/bonds/addon/battle.js` 与 11 个 kit 的 `bodyInKeys → bodyInRange` 调用点。
- 上游的 `shared/plugins/steps.js` 依赖（`op-ifrit.js` 的一行 import）在本分支**未被使用**，已丢弃（同投石机那次的内联思路）。
- **那 4 条红不是射程造成的**：用干净 worktree 二分，锁定本会话的 **`5c650a9b`（攻击追完 / attack commitment）** —— 它的**父提交**上 `pathing` 连跑三次全绿，它自己连跑三次全红；把它的两个文件（`ai.js` + `lifecycle.js`）**一起**退回即转绿（单独退任一个仍红 ⇒ 改动横跨两文件）。这也解释了乌尔比安 S3「移动/返回」那条。
- **真正的解药是上游紧接着的对补提交 `6aaaebbf`**（"the full-suite fixes after the round-40 merges — **a locked enemy swing still strikes its blocker whatever its range**"，正是箱子的症状），已作为 `b0adce4f` 并入 → `test/sim` **912/912 全绿**。随后射程本体完整并入（`5d75096a` + golden `5553b729`）→ `test/sim` **918/918**。
- **方法学（已写进本文件顶部流程）**：主树里的「逐文件回退」骗过我两次（同批的测试文件把它盖掉）—— **worktree 二分才是权威**；并且**任何 sim 改动都要跑全量 `test/sim`**，这次逮到的恰好是唯一没跑的那条。
- 同批补回的**文档半片**：`docs/design/engine.md` 的 Engine helpers 与 `docs/SIM.md` 的 helper 表都补回 `keepDir`（野鬃那次漏掉的文档侧）—— 守卫 `` `battle.push(e, force, { …, keepDir })` `` 因此转绿。

### #631 的另外半片（测试与文档）—— 已补齐（2026-10-16）

- 我先前只搬了 `72ebd9f3` 的**机制与数据**（`spDraft.js` 的 `also` + `build-data.mjs` + `data/choices.json`），**漏了它同批的测试与文档** → 全量套件里 `test/match/pool.test.js`（effect-only 物品不得进商店池）与 `test/match/feedback5-cathy-pool.test.js` 两条红。
- 已补：两条测试改为「凯瑟琳的池子可刷突变细胞、其余商店池与商店格子仍然不可」；`test/content/bands.test.js` 与 `test/ui/feedback1-offers.test.js` 的同一断言同步；`docs/PLAYING.md` 的「突变细胞只来自昆图斯的策略」→「…来自昆图斯的策略，也会出现在凯瑟琳【定向投放】里（调度中心仍不出售）」，并同步 `test/docs-consistency.test.js` 的守卫。
- `72ebd9f3` 的**另一半仍然不并**：共享库存欠账（#624，`itemPool.debt`、`player/acquire|economy|items|prep`、`invariants.js`、`test/match/shared-stock.test.js`）—— 那是 §0「上游道具牌库把白给装备也卡库存」的正题，我们按**方案 A** 自行处理（已显示的卡不再因共享库存耗尽而拒绝）。
- 提醒：`b0adce4f` 里 `test/local-extract.test.js` 的两处期望属于 **`33bf08d0`（射击台用官方模型）**，我们不并它；已把那两处退回，等 `33bf08d0` 自己那一轮一并进来。

### 官方战斗特效（上游 0.3.0 / `ffd6d250` 一带，2026-10-16 → **已并入 master 并上线**）

**目标（owner 2026-10-16）**：并上游 0.3.0 的官方战斗特效（`tools/local-extract/fx.py` + `public/js/render/vfx/**` + 设置「官方特效」），**把我们自研的双层特效降为兜底**，不是二选一。

> **状态（2026-10-16 夜补记）**：这一批**已在 `master` 上**（不是分支了）——客户端接线（`app.js` / `units.js` / `spine.js` / `ui/settings.js` + i18n）全部完成、全量套件转绿、并入 master 并部署（本文件后面「官方特效：待修清单」§0 记了随后的还原度修复）。原「分支 `fx-official`」的措辞仅保留在下面的过程记录里。

**落地过程（当时在 `fx-official` 分支做，随后并入 master）**：

1. **设计文档 §32 + §33 一并携带**（`3cc1a732`）：按 owner 决定开始携带 `docs/history/0.3.0.md`（我们的 §32）；`docs/design/vfx-format.md`（§33）随之落地 —— §32 的正文自己就引用 §33，两者必须同时。`test/docs-paths.test.js` 里我先前加的 `ABSENT` 豁免表**已撤掉**，守卫恢复满强度。
2. **提取器**（`a6be3f02` → `74d0c116`）：`fx.py` + `extract.py --only fx --fx-set used` ✓，后一条把它**追平到上游 HEAD**（清单拆成 `data/local-fx.json` ✓、`index.json` v3 ✓、四个骨骼影响 ✓）。**第一代（Phase 1a）会把清单写进 `local-assets.json` 而不写 `local-fx.json`，与稍后的运行时对不上** —— 这是升级的原因。
3. **运行时**：`public/js/render/vfx/**` 26 个文件 / 625 KB + 19 个 vfx 测试 + `tools/vfx-skill-coverage.mjs`，**整取上游 HEAD**（`8e543cfb`）。好消息：`vfx/` 自身**自洽**（不 import 我们的模块，是别人 import 它）。
4. **sim 侧管道**（`78eed2bc` + golden `c2d0aa36`）：`castSlot` / `cast` 事件、`layerView`/`chargeView` 进快照、`bubble`/`billro` 的 fx 载荷字段。**变化横跨两文件/多文件时单独退一个无效** ✓；这次改动让 golden 漂移，已**先归因**（只退 `server/sim` → 摘要**零漂移** ✓）再**单独重算** ✓。
5. **设置模型**（`d175e8aa`）：`officialFx`（auto/off/lite/full）+ `OFFICIAL_FX_MODES`，与我们**只保留日/中语音**的设置并存。
6. **`fx/numbers.js`**（`77a84592`）：加上游的 `o.noSpark`（官方特效画了这次打击时不再画火光/斩击）。**更正（2026-10-16 夜）**：当时「保住我们自研干员手绘的身位打击（`render/fx/hits.js`）」已被 owner 撤销——`hits.js` 整体删除，自研干员与全名册一样：有官方特效走官方，否则走**程序化**（见本文件 §0 与 OUR-FEATURES §2）。
7. **服务端**（`a3c204bc`）：`data/local-fx.json` 作为**独立清单**分发（`VIEW_MANIFESTS` + `UNLOADED_DATA` + 缺文件时回空清单、永不 404 ✓）。

**素材（本机实测）**：`--only fx --fx-set used` → **3,565 prefabs / 3,143 textures / 1,113 meshes / 12,659 个文件 / 231.5 MB / 244 秒** ✓。上游**自己也把 fx 素材放进仓库**（只忽略 per-machine 的 `data/local-fx.json` ✓），中继是裸仓库、push 即部署 ✓ ⇒ 「先推中继」= 素材进 git ✓。少数 trail prefab 报 `AttributeError`（上游提取器的毛病，非致命）。

**方法学（重要，已两次踩中）**：
- **不要整取上游文件、也不要用 `git apply --3way` 整块应用** —— 上游的 hunk 里混着与特效无关的改动，还有**删掉我们自研功能**的地方 ✗。实测：`server/http/static.js` 用 `--3way` 把**整个插件系统（DESIGN §32）**的文档带进来（那个系统我们根本没并、模块还删了）✗，只能回退手改。
- **可靠做法**：`git diff HEAD <上游> -- 文件`（正向）→ 关键词过滤只留特效 hunk → 逐条人工确认 → 应用。工具留在临时目录（`_fxapply.py`，含 `--check` 预演）。**混合 hunk（上游删我们东西的）必须手改** ✓。
- **提取器测试要跑在仓库自己的 `.venv` 里**（`fx.py` 里那段 helper 用了 Python 3.12 的 f-string 语法；系统 `python` 是 3.8 ✗）—— 两个提取器测试已改成优先用 `.venv/Scripts/python.exe` ✓。

**客户端接线（已全部完成，2026-10-16）**：`public/js/render/app.js`（**逐 hunk 手并**：56 hunk / 25 像 fx，混着我们自己的 `projSpeed`、`mysticEnergy` 等 ✗）、`units.js`、`spine.js`、`ui/settings.js`（「官方特效：自动 / 关闭 / 精简 / 完整」，只有本机提取过才显示）+ i18n 词条（`public/i18n/en.json` 的「官方特效」，中文为源串）✓ —— 随后全量套件转绿 → **并入 `master`** ✓ → 已上线 ✓。

**收尾清单（2026-10-16 夜复核，全部已结）**：

- 已做完：运行时 ✓、sim 管道 + golden（先归因零漂移 ✓、单独重算 ✓）、设置模型 + 设置界面 + i18n ✓、提取器升级 ✓、服务端分发 `local-fx.json` ✓、素材 ✓、`units.js` 骨骼挂点 ✓、**`app.js` 挂载 ✓**（上游本来就是「官方接管则跳过、否则走我们的」⇒ 自研干员自动保留兜底 ✓，无需补丁 ✓）。
- **原「剩余 3 处测试期望」已全部转绿**：① `test/render/board3d-extract.test.js` 的 WebP 名单（`mesh/trap_110/TX_trap_1106_achplat`，mode `lossy`）✓；② `test/render/board3d-scene.test.js` 的同一性断言改为**比行为**（新版把 `derive_normal_rg` 换了实现）✓；③ `test/render/token-wang-stone.test.js` 的望棋子模型 ✓ —— 本机 `data/local-assets.json` 补回 `spine/token/*` 组后转绿（并集语义与踩坑见 [`docs/ASSETS.md`](ASSETS.md)「The committed manifest and the served manifests」）。
- **未做 → 已做**：`public/js/ui/settings.js` 的「官方特效」行与 i18n 词条 ✓（见上）。
- **部署注意（仍然有效）**：`data/local-fx.json`（9,243 条 / 1.23 MB）按设计是 per-machine + gitignored ✓；**另一台机器没有它就看不到官方特效**（服务端回空清单、客户端静默回兜底，不报错）。部署时在那台跑一次提取，或把这份清单带上去 ✓（已写进 [`docs/DEPLOY.md`](DEPLOY.md) 与 HANDOVER §9）。
- **两个 `.venv` 依赖**：`test/local-extract*.test.js`、`test/render/board3d-*.test.js` 都改成**优先用仓库 `.venv`** ✓（新版 helper 用了 Python 3.12 的 f-string 语法，系统 `python` 是 3.8 ✗）。

**并入 master 之后的当日收尾（2026-10-16，全部在 `master` 上）**：

| 提交 | 内容 |
|---|---|
| `7f3ae642` | `SpineActor.strikePose()`（出手帧挂点）+ `app.js` `NO_SPARK`（半个 hunk 的两个代表）+ dev `fx-viewer` 画干员模型与实时骨骼 |
| `b28cc60e` `102e4418` `05a9fd58` | 逐人官方特效 QA：B1（术士/狙击）、B2（近卫/重装/先锋）、B3（辅助/医疗/特种/召唤物）、B4（105 个敌人 + 7 个 boss / 19 技能），结论：有官方数据的一律被官方层接管、特效落在各自挂点 |
| `7b185854` | **自研干员全面改用官方特效**：删 `render/fx/hits.js`（`FX_HITS`）、`FX_OFFICIAL` 跳过 `CUSTOM_CHESS`（`identifier ≥ 900`）、清理各 kind 的 `local.byOp` 手写层；澄闪普攻钉成官方 `Attack_Start→Attack→Attack_End`、结城理 `Die→Stun`、S3 的 P1→P2 拆成 `ChangeBegin/ChangeEnd`；新增离线工具 `tools/refresh-anim-roles.mjs` + `test/asset-anim-roles.test.js` |
| `dd2d60b3` | 一次攻击按 `begin → loop → end` 三段时序播放（`SpineActor._attackSeq` / `_playAttackAt`）+ `test/render/attack-begin.test.js` |
| `0cb74a2b` | **按攻击节奏提前起手**：渲染只提前 ~0.1–0.2 游戏秒看到 `atk`，短于起手剪影 ⇒ `UnitView._predictWindUp` 在 `lastAtk + atkInterval` 前 `strikeSeq/ts` 起手 + `test/render/attack-rhythm.test.js` |
| `7f0b598e` | **回环射手的回收动画**：`wiring._fly` 支持 `AdvancedMovement.comeBack`（命中后飞回射手挂点，`delayAfterReached` / `comeBackSpeedScale`） |
| `ae43f70a` | **护盾循环跟着护盾结束**：`LOOP_BUFF_BOUND` + `TalentFx.status`（原「破盾就停」的闸测的是天赋下标，对干员从不生效） |
| `f6618c32` | 文档：本机 `data/local-assets.json` 的并集语义与踩坑（见 ASSETS） |
| `df3b1897` | 记录 owner 2026-10-16 对两条护盾报障的决定：**保持官方现状，不再顺手修** |
| `879ea5ad` + `ea5ccf2f` | **望 S3 每次落子额外至多 3 枚跟子**（官方 S3 文案；此前做成「整局 3 枚」）+ golden 归因后重新生成 |




### 设计文档：§32 与 §33 一并落地（2026-10-16）

- 上游把 0.3.0 的修订史写成 `docs/history/0.3.0.md`（**§32**）、把官方特效的格式写成 `docs/design/vfx-format.md`（**§33**）。我们此前删掉 0.3.0.md ✗，于是合并内容里成千条 `§32.14.*` / `§33.*` 引用全部悬空，守卫只能靠豁免兜 ✗。
- **决定（owner 2026-10-16「开始携带 0.3.0.md」）**：**携带 `docs/history/0.3.0.md` = 我们的 §32** ✓ —— 与我们一向携带 0.2.3–0.2.6 的做法一致 ✓。§33 必须**同时**落地（§32 的正文自己就引用 §33 ✓），`docs/DESIGN.md` 索引补 `| §32 |` 与 `| §33 |` 两行，`test/docs-paths.test.js` 里那张 `ABSENT` 豁免表**撤掉** —— 守卫恢复满强度 ✓（§32 的修订史里没有 `DESIGN §N` 形式的引用 ✓，不会连带引爆更多）。
- 后续 0.3.0 的文档更新照此办理：该文件是**上游的修订史**，冲突时**以上游为准** ✓；我们的自研说明只写在 `docs/MATCHMAKING.md` 与 `docs/OUR-FEATURES.md` ✓。

---

## 官方特效：待修清单（2026-10-16 夜，owner 报障 → 交下一会话）

> **状态**：官方特效已上线（`master` = `6cc99417`，盒子 build `db7299140227`）；线上**无 outage**（客户端已回退 + `gpu` 修复已上线）。**本清单是剩下的"还原度缺陷"**，不影响可玩性。

### 0. 复核结论（2026-10-16 夜，第二会话）—— §2 的「提取侧」判断**已证伪**，真因在运行时，已修

一份逐项复核（本机 `master`，`node --test test/render/…` + 浏览器实测）：

- **§2 的「`follow` 恒无」不成立。** `public/assets/local/fx/index.json`（v3，与 `HEAD` blob 哈希一致）里 **4,557 个 prefab 摘要中 4,169 条带 `spawn`、866 条带 `follow`**（取值 0–18：`SPECIAL_0` 472、`SPECIAL_1` 162、`MUZZLE` 65、`HIT` 8 …）。`fx.py` 的 `prefab_anchor` 与客户端数据（`FollowMountPoint` / `_mountPointType`）一致，**提取没有丢**。文中的 "4,169 spawn / 0 follow" 只有前半句对得上。
- **`follow` 从第一次提取起就在**：`e6676f11`（首次提取）与 `df8b1de6`（补天赋表）两个 blob 都带 866 条 `follow`；文档 `c2394421` 提交时产物已是这样，所以那不是「待修」的提取问题。**不必重跑提取。**
- **真的缺陷：`SpineActor.strikePose()` 缺失。** `public/js/render/units.js` 的 `boneOffset` 用 `typeof a.strikePose === 'function' ? a.strikePose() : null` 读「攻击剪影的出手帧（strike frame）」——但全仓库**没有任何地方定义 `strikePose`**，所以该分支恒为 `null`，`strike=true` 时永远退回到「模型当前姿态」而不是 OnAttack 那一帧。上游 `docs/history/0.3.0.md` §32.14.36 明确要求 `SpineActor.strikePose`（「a shot leaves where the clip fires whatever frame the model was last posed in」）——我们的移植**漏了这个方法**。`test/render/vfx-origins.test.js:433` 用桩 `strikePose()` 把它遮住了，所以测试一直绿。
  - 已补：`public/js/render/spine.js` 的 `SpineActor.strikePose()`（`mode === 'attack'` 时返回当前攻击剪影 `{ anim, time: entry.hits[<clip>][0] }`，否则 `null`）+ `test/render/vfx-strike-pose.test.js`（真 `SpineActor`，风起 / 攻击 / 技能 / 死亡四态）。
  - 影响面：`_fly` 的出手点、`playOn`/`_casts` 的 `strike` 施法/枪口特效都用它——修好后出手点落在「剪影出手那一帧」的挂点上（上游 0.3.0 的 灰毫 / 安洁莉娜 案例）。
- **dev 查看器本身会误导**：`dev/fx-viewer.html` 的 `?attack=` / `?skilldemo=` **从不画干员模型**，`wiring.pose(v)` 的 fake view 也没有 `boneOffset`，于是所有特效都按**皮肤静态点**摆放、在空场里「悬空」——看起来就像「不从法杖出 / 凭空生成」。已修：查看器现在会加载并绘制该干员的 Spine，把 `UnitView.prototype.boneOffset` 接到 fake view 上（含 `strikePose` 的出手帧），并按 `?attack=` 的节奏驱动攻击剪影。**默认开启**，`&model=0` 关闭；两个 headless 浏览器套件（`vfx-skills` / `vfx-funnels`）在 URL 里显式加了 `&model=0` 以保持旧的静态点行为。
- **另一处「半个 hunk」：`app.js` 的 `NO_SPARK` 未定义（已修）。** 官方特效接管伤害 / 治疗时，`public/js/render/app.js` 的 `dmg` / `heal` 事件分支会读 `NO_SPARK`（`fx/numbers.js` 的 `o.noSpark`：官方已画了这次打击，就不要自研的火光 / 斩击），但 `3222d54c`（挂载 `app.js`）那次**只带了引用、丢了定义** —— 这是 `npm run lint` 的 **2 个 error**，也是上一会话 `gpu is not defined` 的同型病（§6.1）。已在 `app.js` 顶部补 `const NO_SPARK = Object.freeze({ noSpark: true })`；`npx eslint .` 现在 **0 error**。（它只在官方特效开启、且有 dmg / heal 事件时触发；`npm run ci` 的 lint 步本该拦住它。）
- **B1（术士 / 狙击）逐人实测**：33 名有官方特效的术士 / 狙击跑 `?attack=` 定点采样，**每一条弹道首帧都落在某个挂点（muzzle / SPECIAL_n）0.03–0.71 格内**（多数 ≤0.36），**没有半空生成**。**§1 的两条症状在本机、当前树上都复现不出来**；`野鬃 S2`（`char_496_wildmn`）的 buff 特效也只在脚下一个紧凑爆点。

- **自研干员的特效：全面改用官方特效，自研的抛弃（owner 2026-10-16）**。8 名自研干员（阿斯卡纶 / 结城理 / 予愿安洁莉娜 / 澄闪 / 娜仁图亚 / 凯尔希·思衡托 / 克莱门莎 / 望）本就是官方角色、官方 prefab 齐全，官方层（`render/vfx/**`）已覆盖其攻击与技能。**删掉了 fork 的自研兜底**：`public/js/render/fx/hits.js`（`FX_HITS` 手绘普攻打击，7 名）整体移除（调用点 `numbers.js` / `projectiles.js` / `system.js` / `fx.js` 一并清），8 名干员从 `FX_OFFICIAL` 移除（`tools/build-fx-official.mjs` 按 `identifier ≥ 900` 跳过 `CUSTOM_CHESS`；表 56 → 50），并删掉 `aoe` / `strike` / `takeoff` / `champagneBomb` / `kalts2Heal` / `kalts2Damage` 里给自研干员的 `local.byOp` 手写层。**无官方特效时统一回退程序化原型**（与官方名册一致）。文档：OUR-FEATURES §2、ASSETS / DEVELOPMENT / HANDOVER / AI-WORKFLOW、MATCHMAKING §35.12「后续」均已更新。

**给下一会话**：§2 的表格与 §3 的「重跑提取」步骤**作废**；真问题已按上文修掉。若在**盒子 / 桌面 store** 上仍看到「弹道悬空」，先确认那台机器的 `master` 是否含本修复，再按 §5 的环境注意项排查（`data/local-fx.json` 是 per-machine）。

---

## 14. 0.3.2 战斗修正批 A（2026-10-27）

> Owner 选定 A 批第 1–12 项，逐条摘、每项独立提交（代码与 golden 分开）。A 批第 13 项（攻击剪辑节奏 #729）于 **2026-10-29 单独自实现并并入**（见下表第 13 行）；第 14–16 项（敌方攻击回合机制）**不在本批**；0.3.2 的版本系统、结算内核、AI/LLM、图片时装等仍未并入（见 §0 与 `docs/PROJECT-STATE.md`）。
>
> **未并入项的完整台账、每项的适配要点与建议顺序见 [`UPSTREAM-DEV-TRIAGE.md`](UPSTREAM-DEV-TRIAGE.md)（2026-10-27 重写）。**

| # | 上游提交 | 内容 | 本分支提交 |
|---|---|---|---|
| 1 | `5f3a74928` | 血珀每秒流失 10% 最大生命、可死亡、不计击杀 | `bfe3e6728` + golden `cb56ff622` |
| 2 | `3f23fbab9` | 心虚设计师被阻挡时面向阻挡者（`snap.face`） | `a7c497f3d` + golden `98d3b6ad8` |
| 3 | `0a5e90663` | 瑕光 S3 有可攻击目标即开启（DEFAULT） | `a94b57bfa` + golden `29f18a8e7` |
| 4 | `9a437361f` | 银灰 S3 对纯空中波次开启 | `7021d1eb8` + golden `3325045f2` |
| 5 | `2165fc0f4` | 鸭爵每回合一次抽取，四名玩家共享 | `fc5ae44d1` + golden `a32041e9c` |
| 6 | `be5661157` | 隐秘核心重新抽取配对与半场 | `86c35905f` + golden `daf4fd4a6` |
| 7 | `3eed0147a` | 策略「进入休整期时」奖励改在备战开始 | `3203ae057`（golden 不变） |
| 8 | `d239290c2` | 淤困附着闪现到阻挡格心、自缚、清路线 | `103dd81ef` + golden `219b32dba` |
| 9 | `199fde688` | 变形同构体授予的自选干员盟约行显示其干员 | `37df2bfa5`（显示层，golden 不变） |
| 10 | `23dff6646` | 脚本探针超时信息提示 `SP_SCRIPT_PROBE_MS` | `0208eeeed` |
| 11 | `63804026b` | bot 按信仰搅拌机 S3 自身双侧范围规划 | `cf8696907` + golden `a45e847f3` |
| 12 | `706a35a01` + `6898da6ea` | 火力电台：每轮一次目标、0.1 s 间隔、半径 1.3 | `56cc594ba` + golden `cc4a08b8f` |
| 13 | `21f1a66a2`（评审 `978ee99f2` `2a7e4ea07` `2607a35a7` `bebab7b54`） | **#729 攻击剪辑按模拟间隔**：`UnitInfo.atkInterval` + `['rate', id, seconds]`；渲染器按模拟值给动画定时，不再从面板猜、也不再慢慢追 | 2026-10-29 自实现（协议同上游，客户端简化）+ golden 单独提交 |

> **#729 的本分支取舍**：① 有权威值时**直接采纳**，两条实测间隔路径（8% 跳变 / 25% 漂移）只在“没有权威值”的旧路径保留，比上游少一层状态（不需要 `rateSeen` 之类的“事件已说话”标记）；② 显示上限用 **10 s**（上游 6 s），慢 Boss 的动画不再被钳快；③ `UnitInfo` 与事件双通道、`respawn()` 重新播种、显示钳制照旧。golden 只新增 `events.rate` 计数（已按“只回退该改动 → 零差异”归因），伤害/时序/经济零变化。

### 本分支适配（没有整文件取上游）

- **#869**：本分支的 `interp.js` 没有 0.3.2 的 `motes` 读数（四星特蕾西娅光环未并入），冲突处只加 `face`；`snap.face` 仍只读、只影响表现。
- **#839**：抽取改为 `ctx.seedFor('duck:<round>')` 后**同一回合重复调用结果不变**。`test/match/feedback1-ducklord.test.js` 的 `optsWith` 改为按 seed 变化；双半场用例不再要求「每个半场都有替换」（共享抽取 + 候选 ≤3 的半场可以为 0）。
- **#851**：娜仁图亚仍按本分支规则（装备阶 ≤ 商店等级），只改结算时点；`reviewLimits` / `feedback1-offers` 中直接调用 `onRoundStart` 的用例改到 `onPrepStart`；`choices.test.js` 的「列装」计数只看 I 阶物品（昆图斯 R3 备战奖励现在落在机变之后）。
- **#846**：本分支的 `UnitThumb` 是 `Img` 实现，测试改读渲染出的字形；保留本分支的「禁用成员不列出」筛选与 `onMember` 的 `diy` 参数。
- **#847**：上游改的是 `test/studio/review.test.js`（本分支没有），改为在 `test/plugins/script-review.test.js` 钉住新的超时提示文本。
- **注释引用**：本分支没有 0.3.2 的历史文档，上游 0.3.2 的 35.26–35.28 / 35.106 注释引用一律改成 GitHub issue 编号（`52c48d6b2`），避免文档门禁悬空。

### 顺带修复（与本批相关）

- `eb839b73f`：`#851` 的两个直接 `onRoundStart` 测试。
- `5eb85b1d9`：`PLUGIN_BUSY` 的症状表跟随错误目录（10-26 批量留下的文档漂移），并把「本服线上 `maxSets` 128」放回表前正文。
- `3ff979408`：`choices.test.js` 的列装计数按 I 阶物品。

### 验收

- `npm test`：**8498 项 / 8458 通过 / 0 失败 / 40 跳过，11.3 min**（2026-10-27 笔记本实测）。
- `node tools/golden.mjs`：roster 49 / bonds 46 / fields 22 / matches 21 / standins 11 / diy 129 **全匹配**；每次 golden 变更都做过「撤掉本项 → 零差异」归因。
- `npx eslint .` 0 error；`typecheck` / `check:imports` 通过；docs 守卫 **35/35**。

---

## 15. 魔王的「微尘」光环（#576，2026-10-27）

> 上游 `6dd16c67a` / 合并 `c9480045d`（PR #576）。本批只取这一个外观功能；它是“模拟只给枚数、客户端自己画位置”的范例，和 §14 的战斗修正分开记录。

| 层 | 文件 | 做什么 |
|---|---|---|
| 模拟 | `server/sim/content/kits/ops/chess_char_4_25-cetsyr.js` | 已有 `unit.mem.motes`（每枚的可用时间）；新增一行 `unit.moteRing = () => [可用枚数, S2 宽半径 ? 1 : 0]` |
| 快照 | `server/sim/snapshot.js` | 新增 `moteView(u)`（能力探测 + clamp 到 9）与 `MOTE_MAX` |
| 快照 | `server/sim/battle/events.js` | `snap.motes = [[id, count, wide]]`，只在非空时下发；**放在循环外**（上游写在循环体内，能工作但不整洁） |
| 解析 | `public/js/render/interp.js` | `normalizeSnapshot` 解析成 Map，`sample().motes = { n, wide } \| null`；缺表即清空 |
| 渲染 | `public/js/render/motes.js` | 新增：`moteOffsets()` 均分圆周 + `MoteRing` 精灵池（增删、旋转、懒取贴图） |
| 渲染 | `public/js/render/spine.js` | 新增 `attachmentTexture()` / `SpineActor.effectTexture()`，从她图集的 `C_Eff_Moire_B` 区域取图并缓存 |
| 渲染 | `public/js/render/units.js` | 新增 `_syncMotes(dt)`：挂在 `actor.spine` 里继承缩放/朝向/alpha；无模型或状态消失即拆 |

**本分支适配**

- `interp.js` 已有 #869 的 `face`，`motes` 与它并列添加；`units.js` 的 `UnitView` 结构（`this.P` / `spineReady` / `actor.spine`）与上游一致，`_syncMotes` 基本原样。
- 套件是 fork 版，但变量名（`baseCnt` / `S2` / `skillActive` / `unit.mem.motes`）与上游一致，只加一行。
- 测试：`test/render/motes.test.js` 直接使用本分支的 `test/render/fakepixi.js`；`test/sim/hud-readouts.test.js` 的三条服务端用例干净应用。

**验收**

- `test/render/motes.test.js` 7/7；`test/sim/hud-readouts.test.js` 12/12。
- `npm test`：**8510 项 / 8470 通过 / 0 失败 / 40 跳过，11.2 min**。
- `node tools/golden.mjs`：六个家族全匹配（只加只读展示字段，9 元组与 golden 不变）。
- `npx eslint .` 0 error；`typecheck` / `check:imports` 通过。

### 0.1 运行时补齐：回环射手的回程（owner 报障 2026-10-16 夜）

- **症状**：回环射手（跃跃 `char_4100_caper` / 娜仁图亚 `char_4138_narant`）的**攻击物没有回收动画** —— 飞出去就没回来。
- **根源**：官方 projectile 的 `movement` 是 `AdvancedMovement` 且 **`comeBack: 1`**（`speed` 15、`comeBackSpeedScale` 0.25 ⇒ 回旋 3.75，与 PRTS「投掷 15 / 回旋 3.75」一致、`delayAfterReached` 0.01），而 `render/vfx/wiring.js` 的 `_fly` 只画了去程（`flight.dur` 一到就 `finish`）。官方开着时**官方层接管**了这次攻击，程序化回环（`fx/projectiles.js _stepBoomerang`，自带回程）就不再画 ⇒ 去程有、回程没有。
- **修**：`_fly` 认出 `movement.comeBack === 1` 时，命中之后（`delayAfterReached` 起）把飞行特效**飞回射手当前挂点**，速度 `speed × comeBackSpeedScale`，回到手上才 `stop`；命中仍落在目标（`dur`）。`test/render/vfx-origins.test.js` 新增一条（去程 → 命中不停 → 回程靠近 → 收回）。

### 0.2 护盾动画：循环要跟着护盾一起结束（owner 报障 2026-10-16 夜）

- **症状**：owner 报「有护盾的干员在没开技能的时候护盾动画显示了」，点名 **卡涅利安 `char_426_billro`** 和 **空弦 `char_332_archet`**，并说明是「刚部署 / 准备阶段」就看到。
- **先查清了「是谁画的」**（`public/assets/local/fx/index.json` + sim 事件实测）：

  | 干员 | 部署时画护盾的东西 | 官方数据怎么说的 |
  |---|---|---|
  | 卡涅利安 | 官方 prefab 循环 `billro_beidong_buff_03`（prefab 节点名里就有 **`hudun_01`（护盾）**），由 `Modes/Default/Trait_Eff` 与 `Modes/S1_Enhance/Trait_Eff` 的 `PassiveBuffAbility` 播 | **这是阵法术师「特性」的守卫外观**，官方就是在**技能未开启**（Default 模式）时播；我们的 sim 同态（`professions.js installPhalanx` 的 `trait:phalanxGuard` 只在技能关闭时挂着），**与官方一致，未改** |
  | 空弦 | 天赋 2（铁弦）的循环 `archet_buff_01_start` + sim 自己的 `fx('shield')`（本地美术层 `FX_OFFICIAL` 的 `archet_glow` / `ray_70`） | 铁弦是「**部署时**获得 1 层护盾」的天赋 ⇒ 部署时就有护盾**是官方的**；但护盾被一次伤害吃掉后，循环**必须跟着停** |

- **真缺陷**：官方 prefab 里「`PassiveBuffAbility` 的循环跟着它建的 buff 走」，而我们的提取看不见结束那个 buff 的脚本，于是这些模板都是 `life: { type: 'INFINITY' }` —— 循环会一直播到干员倒下。运行时本来有一道「护盾破了就停」的闸（`talentfx._inForce`：`U.broken && /shield|barrier/i.test(b.key)`），但它测的是 **binding 的 key**，在真实索引里那是**天赋下标**（空弦是 `'2'`）或能力名（卡涅利安是 `'Default'`），于是这道闸对干员**从不生效**（它其实是给敌人的 `Shield` 天赋写的）。**空弦的护盾特效因此在护盾被吃掉后仍然一直显示** —— 这才是「没护盾了还有护盾动画」的真身。sim 侧的信号是齐的：吃完那次伤害会发 `['status', id, 'talent:archet_shield', 0]` + `['fx','shieldBreak',…]`（本机实测）。
- **修**：新增一张显式小表 `talents.js` **`LOOP_BUFF_BOUND`**（单位 → binding key → sim 的 buff/状态名），binding 上带 `follow`；`talentfx.status(v,key,on)` 记录 sim 的状态事件，`_inForce` 见到 `follow` 且该状态报过就以它为准（循环跟着 buff 起落；没报过的回放视图仍走「站着就播」的官方规则，不回归）。表里目前只有空弦这一条（名册里唯一「可消耗护盾 + 官方循环」的组合）。`test/render/vfx-buff-layers.test.js` + `test/render/vfx-skills.test.js`（对真索引的 pin）各加一条。
- **owner 决定（2026-10-16）**：卡涅利安与空弦这两条**保持现状，不管了**（卡涅利安是官方行为——阵法术师特性守卫，技能关着才播；空弦部署时 sim 多发的那次自研 `fx('shield')` 也不动）。**别再"顺手修"这两处**；要改必须由 owner 重新点名。

### 1. 症状（owner 实测，本机 `localhost:3000/dev/fx-viewer.html` 可复现）

- **术士的普攻弹道不从法杖出，而是"半空直接生成"** ✗。
- **野鬃的技能特效疑似"铺满整行"** ✗（未真机确认，属同一类待查）。
- owner 要求：**所有干员（含自造）逐个真机对照官方** —— 见第 4 节的批次计划。

### 2. ~~已定案：缺陷在**提取侧**（行号级证据）~~ —— **已证伪，见上 §0**

| 事实 | 证据 |
|---|---|
| 上游提取器**会**输出跟随挂点 | `tools/local-extract/fx.py:1081` `spawn, follow = prefab_anchor(nodes)`；`:1084` `**({'follow': follow} if follow is not None else {})` —— **只在非 None 时写入** |
| 我们的产物里 `spawn` 有、**`follow` 恒无** | `public/assets/local/fx/index.json`（v3，517 单元 / 4,557 prefab 摘要）：带 `spawn` 的 **4,169** 条，带 **`follow` 的 0 条** ✗ |
| 弹道行为里**没有**跟随类 | `index.projectiles['projectile_chr_gdglow'].behaviours` = `SimpleProjectile` / `EffectBehaviour` / `AdvancedMovement`；全 542 条的 top 行为里**没有** FollowMountPoint 类 ✗ |
| 运行时靠它挂到骨骼 | `public/js/render/vfx/wiring.js:484` `const pos = P.fmp ? mountPoint(skin, P.fmp.mount, pose) : spawnPoint(skin, P.spawn, pose);` ⇒ 没有 `follow` ⇒ `P.fmp` 恒空 ⇒ 弹道走默认点 = **半空** |

**数据侧本身是好的**（可用于排除怀疑）：`index.units['char_377_gdglow'].modes[0].attack` 带
`projectileKey: "projectile_chr_gdglow"`、`mount: "MUZZLE"`（**字符串**）、`node: "Modes/Default/Body/Attack"`、`cast: [{directionType, effects:["gdglow_attack_start_01"], …}]` —— 施法/命中位置正确 ✓。

### 3. ~~下一步（一条命令就能定案）~~ —— **已作废（前提不成立）；真因与修复见上 §0**

1. 读 `tools/local-extract/fx.py` 的 **`def prefab_anchor`**，看它判定"跟随挂点"用的**行为类名 / 字段名**；
2. 二选一（都不会碰其它系统）：
   - **类名/字段与客户端版本不符** → 改 `fx.py` → 重跑提取；
   - **我们这次提取落了这一项** → 补齐后重跑提取。
3. 重跑：`.venv\Scripts\python.exe tools/local-extract/extract.py --only fx --fx-set used --game "D:\明日方舟\Hypergryph Launcher\games\Arknights\Arknights_Data\StreamingAssets\AB\Windows" --out <临时目录>/public/assets/local --manifest <临时目录>/data/local-assets.json`（≈5 分钟），再只替换 `public/assets/local/fx/{index.json,textures.json,tex,prefabs,mesh}`（**保留**自研的 119 个 `<stem>/` 目录）与 `data/local-fx.json`；
4. **验收**：`npm run ci`（**含 `tsc --checkJs`** —— 上次 `gpu is not defined` 就是它本该抓到的 ✗）+ `test/render/vfx-*.test.js` + 真机对照；
5. 部署见 `docs/AI-WORKFLOW.md` (d)（**公告 → 等 30 s → 增量 → 重启 → 验证 build 变化**）。

### 4. 逐人真机对照（owner 要求，含自造干员）

用本机查看器（`node server/index.js` 后开）：

- `http://localhost:3000/dev/fx-viewer.html?attack=<charId>` —— **普攻/弹道起点**演示；
- `?skilldemo=<charId>&s=<技能位>` —— **技能特效**演示；
- `?unit=<charId>` —— 画出该干员的**挂点标记**（`mounts.js` 的 `POINT_NAMES`：`muzzle: Muzzle/MuzzlePoint/muzzle`）；
- 逐帧取证：`window.__fx = { play, step, render, stats, skillDemo, setTier, keys }`（`tools.browser.evaluate({ tabID, script })` 驱动，注意这套运行时**没有定时器**，不要 `setTimeout`）。
- **查看器现在会画出干员模型**（2026-10-16 夜）：加载该干员的 Spine，把 `UnitView.boneOffset` 接到演示用的 view 上、并按演示节奏驱动攻击剪影，于是特效按**实时骨骼 / 出手帧**摆放（此前只按皮肤静态点摆、场上没有模型 ⇒ 看起来「凭空出现」）。默认开启；`&model=0` 关掉（headless 浏览器套件用它保持旧的静态点行为）。新增只读探针：`__fx.modelInfo()`、`__fx.demoViews()`、`__fx.loadUnitModel(id)`。

批次：**B1 术士/狙击 → B2 近卫/重装/先锋 → B3 辅助/医疗/特种/召唤物（含望的棋子）→ B4 敌人/BOSS**；每批产出"干员 / 看到的问题 / 对照官方结论 / 截图"清单。自造干员（`char_377_gdglow` 澄闪、`char_1015_aglna2`、`char_1052_kalts2`、`char_4132_ascln`、`char_4138_narant` 娜仁图亚、`token_10064_wang_stone1` 望的棋子 …）**必查** ✓。

**B1 进度（2026-10-16 夜）**：33 名有官方特效的**术士 / 狙击**逐一跑 `?attack=` 定点采样，**每一条弹道的首帧都落在某个挂点（muzzle / SPECIAL_n）0.03–0.71 格内**（多数 ≤0.36），**没有半空生成**；官方特效对这些干员**全部接管**（未回退到自研）。仍未做：需要 owner 在**真机 / 官方录像**前逐人核对「好不好看 / 对不对味」（本会话只能核对几何与接管与否）。

**B2 进度（2026-10-16 夜）**：**近卫 / 重装 / 先锋 47 名**逐一跑 `?attack=`（近战用 `kind=none`）定点采样 —— **全部官方接管**，`*_attack_*_start` / `*_weapon*` 的**武器 / 出手特效都落在挂点 0–0.3 格**，命中的 hit 特效落在目标身上；**没有几何异常**。技能侧再跑 **123 组（干员 × 技能）**：**没有一组是空的**（都播出官方特效）；两组只出通用效果 —— **古米**（`char_196_sunbr`，`common_hit_01`）与**蛇屠箱 S2**（`char_150_snakek`，`common_ignite_defense` + `common_empty` + `common_hit_01`）；一组（**斯卡蒂** 三个技能）有特效离双方都 >1.5 格，看图是她的大剑光/命中（宽幅斩击）。**没有武器特效的几名**（古米 / 塞雷娅 / 艾丝黛尔 / 蛇屠箱 / 玛恩纳）已按官方数据核对：它们的攻击能力**只有 hit 行**，或 cast 就是 `common_empty`（官方本来就不画）——**不是缺失**。

**B3 进度（2026-10-16 夜）**：**辅助 / 医疗 / 特种 40 名** + **召唤物（token）57 个**。干员：`?attack=` 采样（医疗 / 远程用 `arrow`，近战用 `none`）**全部官方接管**，武器 / 出手特效 0–0.34 格挂点、命中在目标；**104 组技能全绿**（0 空 / 0 只出通用 / 0 越位）。召唤物：**57 个 token 没有任何缺失的 prefab 键**（17 个「无声明键」的靠宿主技能 / 装置驱动，如 凛御银灰的三只鹰、米诺斯装置，属正常）；有真实攻击的 **32 个**逐一跑攻击采样，**全部接管**——带弹道的（麦哲伦无人机 2/3、温蒂炮、令 S2 魂、凛冬子弓、雷达站 2/3）都从 **muzzle** 飞出、命中在目标，近战 token 的出手在 s0–s3 挂点。**望的棋子 `token_10064_wang_stone1`** 有声明键且无缺失，其自身特效走 kit（`wangStoneBlast`，`test/render/token-wang-stone.test.js`，本机因缺该模型骨架而跳过）。

**B4 进度（2026-10-16 夜）**：**敌人 249 个中 105 个有攻击能力**，逐一跑 `?attack=`（远程 / 有弹道用 `arrow`，近战用 `none`）—— **0 空**（每个至少播出官方命中）；出手 / 弹道特效落在挂点 0–0.34 格、命中在目标；14 个「只出 `common_*`」的正是官方的**共享箭头 / 法术轨迹 + 通用敌人命中**（隐形弩手、术师等），属正常。**BOSS 7 个唯一（`data/bosses.json` 的 10 条）** 共跑 **19 组技能**（每个最多 4 个）—— **0 空**；被判「远离双方」的是 **昆图斯** 与 **阿利斯泰尔** 的**大范围 / 全场技能**（左右手起手、range、召唤），符合 BOSS 特技的预期，不是错位。**B4 无几何缺陷。**

**QA 结论（B1–B4 全跑完）**：四个批次合计 **约 165 名干员 / 召唤物 × 攻击 + 约 350 组技能**（外加 105 个敌人 + 7 个 BOSS），**没有发现任何「特效不在挂点上 / 弹道半空 / 该有的特效缺失」的几何缺陷** —— 官方特效层对**全部**有官方数据的单位**接管**（未回退自研），出手 / 武器特效稳定落在 muzzle / SPECIAL_n（0–0.34 格）、命中落在目标、范围 / 大范围技能落点符合预期。**需要 owner 做的**只剩「好不好看 / 对不对味」的观感核对（真机 / 官方录像）；`dev/fx-viewer.html` 现在能画模型 + 实时骨骼，可直接逐人比对。

### 5. 环境与坑（新会话直接可用）

- **Python**：用仓库自己的 `.venv`（3.12 + UnityPy 1.25.4 / lz4 / Pillow ✓）；系统 `python` 是 **3.8** ✗，跑新版 helper 会 `SyntaxError` ✗。四个提取类测试已改成优先用 `.venv` ✓。
- **官方表**（天赋链接需要）：`.cache/gamedata/excel/{character_table,battle_equip_table,uniequip_table}.json` ✓ 已下好 ✓（直连 github 会挂 ✗ → 走 `https://gh-proxy.com/https://raw.githubusercontent.com/Kengxxiao/ArknightsGameData/master/zh_CN/gamedata/…` ✓ 并**设超时** ✓）。有了它们才会出现 `talents of N units`（先前是 `0` ✗）。
- **中文请求体**：**不要过 PowerShell 管道** ✗（会变 `?` ✗）→ 一律写文件 + `curl -H 'Content-Type: application/json' --data-binary @文件` ✓（公告那次就是这么栽的 ✗）。
- **部署前**：**必须 `npm run ci`**（typecheck 能抓住"未声明变量"这类 ✗ —— 上次线上 `gpu is not defined` 就是它本该拦下的 ✗）；`public/js` 是静态文件 ✓ 可单独热更（无需重启 ✓）。
- **盒子**：`ssh -p 45217 root@183.66.27.19` ✓（**密码认证** ✗ → 非交互需 `SSH_ASKPASS` + `SSH_ASKPASS_REQUIRE=force` ✓）；部署树 `/www/wwwroot/Stronghold-Protocol` ✓（**无 `.git`** ✗ → 只能 tar/scp ✓）；`data/local-fx.json` 是 **per-machine** ✓，不上传则服务端回空清单 → 客户端**看不到官方特效** ✗。
- **远端**：`github` 走**本地代理 127.0.0.1** ✗ —— 代理没开时只推 `gitee`（`git push gitee HEAD:refs/heads/master` ✓）；`relay` 用 `node tools/push-assets-relay.mjs` ✓（**素材先推中继** ✓）。

### 6. 两条方法学（本次踩过的）

1. **部分 hunk = 线上事故** ✗：并上游文件时只应用了一半（带了用它的行、丢了声明它的行 ✗）→ ES 模块严格模式直接抛错 ✗ → 整站挂掉 ✓。**任何并进来的 `public/js` 文件都要过 `npm run ci`** ✓。
2. **改 sim/com 之前先量、改完跑全量** ✓：`test/sim` 全量 + golden 先归因（只退自己的改动 → 零漂移 ✓）再单独重算 ✓。

---

## 13. v0.3.0 / v0.3.1 续并准备（2026-10-17）

> **状态：准备完成，尚未开始并入。** 本节记录基线、缺口盘点、批次顺序与验收线；并入时在下面逐批补结果（格式同 §11）。

**基线与目标**

| 项 | 值 |
|---|---|
| 我们的 `ours`（起点） | `9fa6629a`（比上游基线多 **483** 个提交） |
| 上次折叠的上游基线 | `488db49f` = v0.2.6（§11） |
| 本次拉到的上游 tip | **`6ab24682`**（`v0.3.0` tag + `0.3.1` 的 CI 修复） |
| 规模 | **406 个上游提交 / 813 个文件**；`git merge-tree --write-tree` 试合并 → **122 个冲突文件**；`check-upstream` 的 §0 命中 **20 处** |

**主题盘点（406 个提交按主题）**

| 主题 | 数量 | 处置 |
|---|---|---|
| 插件系统 / 工作台（`plugins/`、`server/studio/`、`public/studio/`、`shared/plugins/*`、DSL） | 116 | **不并**（§12 B3；owner 2026-10-16：服务器不需要）。并后核对这三块目录仍为 **0 文件** |
| vfx / 官方特效 | 57 | 多数已手植（「官方特效：待修清单」§0）；只对**增量**逐条核，见下方验收线 |
| 社区 PR 合并（`0.3.0: merge PR #…`） | 42 | **主体**，按 P1–P4 分批 |
| tests / fix / feat / CI / docs | 80 | 跟随所属批次；纯 CI 的 5 条按需（我们的测试与上游已分叉） |
| other（版本收尾、CHANGELOG、round 44/46 整合） | 111 | 逐条看；**整合提交必须拆**成单项再挑 |

**候选批次（每一项都要先核「我们是否已有」）**

- **P1 界面 / 操作**（风险最低、离 §0 最远，先做）：`#629` 悬停热键（Q/X 作用于悬停单位、W 买悬停商品）· `#630` 备战席溢出（15 格之外隐藏排队）· `#646` 部署折叠（拿起棋子折叠镜头 + 方向指示）· `#637` 单独联防助战单位的镜头 · `#618` 作战统计（opt-in，默认关）· `#622` 主浏览器机器人排练（opt-in）
- **P2 画面**：`#640` 闸门方块（官方 Particles shader；脉冲用 clip 自己的曲线）· `#636`/`#633` 秘术师能量条（**已并入** `c983ce7d`）· 其余 vfx 增量逐条对照「待修清单」§0
- **P3 规则 / 模拟**（golden 变动单独提交）：§12 B1 的剩余条目 —— 枯朽之种自毁改弹道 `a93a5d16`、攻击追击 `9f228439`、维多利亚 25 层 `16567bbe`、伊利昂木驮兽 `18cb28fe`/`d19dd600`、风丸替身对空 `e54ac351`、假想敌镜膜 `1a701241`。已落地的不再动；未落地的单独 cherry-pick
- **P4 服务端 / HTTP**（放最后）：`#649` HEAD 忽略 Range（RFC 9110）· `#654` assets-env-proxy 测试接受 Node 26 的 absolute-form
- **不并**：§0 的 20 处命中全部；英语 / 韩语 / 本土配音；道具库存池 + 欠账模型；`public/js/render/board3d/**`（整块归我们）；统计页改版；素材下载 / 导入包（与我们的中继 + SW 链重叠 —— 只挑「标题页全素材下载」里与我们的链**兼容**的那一半）

**「术士特效必须从法杖发射」——本次合并的硬验收线（owner 2026-10-17 重申）**

记录见「官方特效：待修清单」§0：真因是 **`SpineActor.strikePose()` 缺失**（`boneOffset` 读「出手帧」恒为 `null`）+ dev 查看器不画模型；修好后 B1 的 33 名术士 / 狙击逐人实测，弹道首帧落在 `MUZZLE` / `SPECIAL_n` **0.03–0.71 格**内（多数 ≤0.36），无「半空生成」。

合并时以下文件的**上游 hunk 一律先看我们的实现**，不许整块覆盖：

| 文件 | 必须保留的东西 |
|---|---|
| `public/js/render/spine.js` | `SpineActor.strikePose()`（`mode === 'attack'` → 当前攻击剪影的出手帧） |
| `public/js/render/vfx/wiring.js` | `_fly` 的 mount 点（`MUZZLE` / `SPECIAL_n` / `follow`）、`comeBack === 1` 的回程、`_casts` 的 strike 施法点 |
| `public/js/render/vfx/talents.js` | `LOOP_BUFF_BOUND`（循环跟着 sim 的 buff 起落） |
| `public/js/render/units.js` | `boneOffset` 经 `strikePose()` 取出手帧 |
| `public/js/render/app.js` | `NO_SPARK`（官方已画打击时不再叠自研火光 / 斩击） |
| `public/js/render/fx/**` | 程序化 + 官方两层分工；`hits.js` / `FX_HITS` 与自研 `local.byOp` 层**不得回来** |

每批并入后跑：`node --test test/render/vfx-*.test.js test/render/fx-local.test.js`，并用 `dev/fx-viewer.html?attack=char_377_gdglow&model=1` 手看术士普攻**从法杖出**（`&model=0` 关闭，headless 套件用它）。

**方法**（同 §12）：基于 `ours` 建 `merge-031` 分支 → 逐条 `git cherry-pick`（merge 提交 `-m 1`）→ 冲突**两边都保留**逐块解（**绝不** `--ours/--theirs`）→ 每批 `node --test` 全量 + `node tools/build-data.mjs --offline`（零漂移）→ golden 变动**单独一个提交** → 每批 `git push`（美术没动就跳过中继）→ 批前批后 `node tools/check-upstream.mjs`。

**每批验收线**

- 全量 `node --test` 绿（当前基线：**7078 / 7064 通过 / 0 失败 / 14 跳过**）
- §0 自检全空（`docs/OUR-FEATURES.md` §5 的命令逐条跑）
- 默认值不回归：`POTENTIAL_DEFAULT = POTENTIAL_MIN`、`CULTIVATE_DEFAULT = 0`、`data/tuning.json` 的 `boost` 三处仍在
- 数据可复现：`node tools/build-data.mjs --offline` **零差异**
- 术士 / 狙击弹道「从法杖出」验收线（上一节）

**下一步**：P1 → P3 → P2 → P4。

### 13.1 批次 1（低风险）— 已并入（2026-10-17）

先在 `merge-031` 分支上逐条应用，四条都过全量后并回 `ours`：

| 上游 | 内容 | 落点 / 备注 |
|---|---|---|
| `#649` (`d7069e01`) | HEAD 忽略 `Range`（RFC 9110 §14.2）：状态 / 长度 / 编码 / ETag 按完整表示返回，也不再被 Range 逼成 identity | `server/http/files.js` 1 行（`req.method === 'GET' ? req.headers.range : undefined`）+ `test/lobby.test.js` 的 Range 用例补 4 条断言（HEAD 带 Range → 200、无 `Content-Range`、`Content-Length` / `ETag` 与普通 HEAD 相同；文本资源仍按 gzip 选编码） |
| `#654` (`6d263fbc`) | assets-env-proxy 测试同时接受 Node 26 的 absolute-form 代理跳转与 CONNECT 隧道 | `test/assets-env-proxy.test.js` 原样应用（本机 Node 24 仍走 CONNECT，属前向兼容）；8/8 ✓ |
| `#637` (`c2f3c5e9`) | 单独联防助战的镜头：只有一侧有玩家时开局就框在那一半，🌓 胶囊留在那一半（GitHub #635） | `public/js/battle/observe.js` 新增 `loneHalf()` 干净应用；`public/js/screens/game.js` 冲突 1 处 —— **上游 hunk 自带 `import '../ui/pluginFrame.js'`（插件系统）**，按 §12 B3 丢弃，只取 `loneHalf` |
| `#629` (`7144acf9`) | 悬停热键：Q/X 作用于**鼠标指向**的单位、W 买**鼠标指向**的商品；旁观 / 已淘汰 / 看别人棋盘 / AI 托管时备战快捷键失效 | 9 个文件干净应用；`gameLogic/settings.js` 冲突 1 处（JSDoc 联合类型）—— **保留我们的 `voiceLang: 'cn'|'jp'`、不加 `voiceNative` / `combatMetrics`（§0）**，只加 `buy`。i18n：4 条新 msgid 按上游对应语言补进 `en/ja/ko/zh-TW`（`en --strict` 1477/1477 ✓）；README 的套件计数 6717 → 6721（`docs-consistency` 会把关）|

**验收**：全量 `node --test` **7082 / 7068 通过 / 0 失败 / 14 跳过** ✓；`npm run typecheck` 无错 ✓；`npx eslint` 0 error ✓；`i18n check en --strict` 100 % ✓；`docs-consistency` / `package`（tracked tree）全绿 ✓。

**下一批**：`#646`（部署折叠，纯客户端但面大）、`#618` / `#622`（opt-in，碰 `settings.js`）；`#630`（备战席溢出）**降到 P3** —— 它改 `player/acquire.js`，与 §0「道具库存池」相邻。

### 13.2 批次 2 — 部署折叠（PR #646 / GitHub #602，2026-10-17）

三个上游提交（`fafa23b5` 基础折叠、`a374a1c3` round 44 的 UI + 休整期 pen、`fc241089` 跟随修正）的**代码与配套测试**一起并入；`merge-tree` 里唯一冲突是 `render/app.js` 顶部的**接口注释**（我们那行过时、缺 `mysticEnergy` / `officialFx` / `pen`），取上游那版。

| 行为 | 实现 |
|---|---|
| ~~**拿起棋子 → 商店收起 + 镜头拉近**~~（**2026-10-17 已按 owner 要求拆除**，见下） | `ui/gameLogic/camera.js` 的 `foldCamera` 去掉「拖拽中不做」的门（原来 `busy` 直接返回 null），改为拾取 / 方向轮盘打开即折叠，放下后回到玩家**自己**的折叠状态；`render/app/tune.js` 的折叠飞行时长 |
| **休整期的敌方 pen（两道红门）** | `render/app/view.js` 的 `showsPen` / `penShown` / `flightView` + `boardArea` / `fieldRows`；pen 随战斗开始消失，下一次备战随镜头带回 |
| **镜头飞行期间每帧重判拖拽** | `render/drag.js` 的 `refresh`：手指不动时被拖的棋子 / 落点不会从手指下滑走；从 pen 返回的机位**不记得**折叠的 350 ms 飞行 |
| 用户手册 | `docs/PLAYING.md` §4 补一句（拿起自动折叠、放下复原、官方倾斜我们不做）|

**测试**：上游新增的 `test/ui/issue602-deploy-fold.test.js` + 两个 `issue5-fold-camera` / `drag` 的更新、以及 `playtest2*`（pen 归属）与 `fieldview` / `playtest5-maps`（blower 视图）的配套改动一并取；e2e 文件同时更新（opt-in）。

> **2026-10-17 撤回（owner）**：**「拿起棋子 → 商店收起 + 镜头拉近」已整块拆除** —— owner：「打 boss 前界面部署有个缩放的功能…去掉」。本次删除 `deployFoldsShop`、`game.js` 的 `deployFold` / `barCollapsed` 折叠与镜头 effect 的拾取分支、以及 `issue602-*` 两个套件；`docs/PLAYING.md` §4 的说明改为「商店栏与镜头保持原样」；`§0` 与 `tools/check-upstream.mjs` 的 `NEVER_MERGE_WATCH` 已登记（`ui/gameLogic/camera.js`）。**pen** 与**每帧重判拖拽**保留（不属于缩放）。

**验收**：全量 `node --test` **7094 / 7080 通过 / 0 失败 / 14 跳过** ✓；`npm run typecheck` 无错 ✓；`npx eslint` 0 error ✓；`i18n check en --strict` 100 % ✓。README 的套件计数随注册用例 → 6740。

> **踩坑留档**：这次一开始只取了 `public/js`，撤掉了同提交里的 `test/render/{playtest5-maps,fieldview.browser}.test.js` 等**与代码配套的视图测试** → 三条 blower 用例立刻变红（视图签名/行归属变了）。**合并上游 UI 提交时，配套测试要和代码同批取**，不能只挑 `public/js`。

### 13.3 批次 3 + 盘点（2026-10-17）

**已并**（代码与测试同批；golden 单独提交）：

| 上游 | 内容 | 备注 |
|---|---|---|
| `#615` (`e5d3a25d`) | 公开状态（public-state）的间隔从**真正广播的那一刻**起算，而不是从调用开始 | `server/match/match/messaging.js` 3 行 + `test/match/connection.test.js` |
| `#614` (`dbcc64f5`) | 突袭的落点窗口按**敌人身体**判定，而不是按位置取整后的格子（假想敌：镜膜的 hitArea dx 1 时，对手半场第 12 列的落点会丢） | `server/sim/content/bonds/addon/battle.js` + 新 `test/sim/raid-body-window.test.js`；**golden 变了 1 个场景 → 已归因**（只退这一处 → 语料零差异）→ `715a5d72` 单独重算 |

**已跳过 / 押后**（记档）：

- `#618` 作战统计 —— **早就有**（`f29a41ee`「B1.2: the local combat meter」，含 `battle/metrics.js`、`ui/combatMetrics*.js`、`combatMetrics` 设置项）。误应用后已 `reset --hard` 撤销。
- `#622` 宿主浏览器代为彩排（`SP_BOT_REHEARSAL=host`）—— **押后**：默认关的实验特性，要动**线上协议**（`shared/protocol.js` +16）、重写 `server/match/bot.js`（184 行）、并依赖我们没有的 `public/js/battle/simLoader.js`。等真的需要把机器人彩排移出服务器时再单独做。
- 插件系统 / 工作台（119 个提交）—— §12 B3 不并。
- 统计页改版（约 150 个「other」提交，来自另一份 fork：称号 / 六边形 / 最常用策略…）—— 与我们**服务端统计**重叠（§40、MATCHMAKING §2），不整块并；只按需挑单项。
- vfx 增量（62 个提交）—— 主体已手植（「官方特效」§0）；**round 46 的审计修复**（`e92880c0` fix-hits 的 `wiring.js` +255、`4d10df08` fix-plans、`aa1c847c` 固定旋转挂点）**还没并**，因为直击我们的法杖挂点代码 → 单独一批、逐 hunk 做，并跑法杖验收线。

**剩余候选**（下一批）：round 46 vfx 审计修复（`wiring.js` / `skillfx.js` / `skills.js` / `mounts.js`）、`#647` 闭眼贴图（region eyeballs）、`#640` 闸门方块、`#630` 备战席溢出（§0 相邻）、`#628` 标题页全素材下载（与我们的链只挑兼容的一半）。

**round 46 的 vfx 审计批 —— 核对结论：已经在我们的树里（2026-10-17 复核，无需再并）**

- `e92880c0` fix-hits（R3/R4/R9/R12/R14/R15/R16）：我们的 `wiring.js` 已有 `ARRIVAL_WINDOW = 0.35`、`pendingHit` 表、`_inAir(id, time, claim)` 与 `_arrive` ✓。
- `4d10df08` fix-plans（R7/R8/R13，"official shot's hit is claimed before a skill's kit hit"）：我们的 `_airHit` 已有 `this.skills.seen(v, false, …)` 的认领顺序 ✓。
- `aa1c847c` 固定旋转挂点：`public/js/render/vfx/mounts.js` 与上游该提交**逐字节相同** ✓。
- 事实上我们的 `skillfx.js` / `skills.js` 比 `aa1c847c` **更新**（带 `FX_COVER` / `COVER_AFTER_S` / `coverOf` / `BOUND_BY_SKILL` —— 那是 round 46 更后面的 fix-procedural R10/R11），说明当时的特效移植用的是更靠后的上游状态。
- **留档原因**：这次差点再把它们并一遍（`git apply` 在 `wiring.js` 上撞出 4 处冲突，全是我们的吊环回程 / strike 出手点 / 技能认领，属于"我们已有"）。下一会话别再重复。

### 13.4 批次 4 — 闭眼贴图（GitHub #647，2026-10-17）

`43a5b571` 的**代码 `spine.js` 干净应用**（0 冲突）—— 眼皮兜底从「槽位整体隐藏」改成**按槽位落在裁剪多边形内的绘制面积占比**判定（< 1/4，或其中心在外部且 < 1/2 时隐藏）；区域的测量改走 **pixi-spine 的 `bone.matrix`**（此前从未测量过，所以区域型眼球贴图会一直显示）；完全在**凹形裁剪内**的槽位保留（予愿安洁莉娜的武器光）。附带修复：纯烬艾雅法拉的眨眼 / S3、佩佩倒地 0.10 s。

- 测试：`test/render/eyemask.test.js` 16/16（含新增的合成骨架、她的骨架、佩佩倒地）+ 新增 `test/render/eyemask.browser.test.js`（`RENDER_E2E=1` 时对真 stencil 做浏览器校验）。
- **保护区核对**：`spine.js` 的 `strikePose()` 原样保留（合并后仍在 L836），法杖验收线 48/48 ✓（`vfx-origins` + `vfx-strike-pose` + `fx-local`）。
- `npm run typecheck` 无错 ✓；`npx eslint` 0 problem ✓；README 套件计数 → 6752。

### 13.5 批次 5 — 闸门方块（PR #640 / GitHub #639，2026-10-17）

`429339b9` + `f654f200` 的 `materials.js` / `scene.js` 两段**干净应用**（0 冲突；`board3d` 虽是 §0 归我们，但闸门这一段是原样继承上游的）。对照客户端 `Particles` shader 还原：

| 项 | 旧（我们之前） | 现在（官方） |
|---|---|---|
| 颜色 | 三个材质**白 tint** | `GATE_TINT`：起点门**红 `[1,0,0]`**（α 0.134↔0.229）、终点门**蓝 `[0,0.0897,1]`**（α 0.16↔0.097）、alpha 部件白（α 1） |
| shader | `c = texel.rgb * uTint`，`uPulse` 手调 | `c = 2·uTint·texel.rgb`、`a = clamp(2·uAlpha·texel.a, 0, 1)`（官方 2× 约定） |
| 色彩空间 | sRGB 采样 + `colorspace_fragment` | 闸门贴图**线性**（`srgb: false`），不再二次转换 |
| 脉冲 | 余弦 0.134↔0.229 × `GATE_GAIN 0.6` ÷0.18；终点门 `phase 0.5`；alpha 门钉死 0.9 | clip 自己的 `_TintColor.a` 曲线（**smoothstep** `x²(3−2x)`，2 s 循环），**每块材质各用各的曲线**，`GATE_GAIN` 删除 |

---

## 19. 2026-11-23 — round 84 移植评估与分批计划（owner 决策：按功能对齐）

**背景**：2026-11-22 从主线 `dev` 拉到 64 个 round-84 提交（11-20 ~ 11-22，`6870c725b..18e7600ee`）。
前两批实践后，确认「逐条照搬上游提交」不是正确策略：

- 我们的 `units.js`、board3d、座位卡 / 账号、`BondDisc`（自绘 SVG，不是 `bondBoardIcon/*` sprite）、
  版本选择器（已删）都与上游不同，直接套 diff 的返工大于写适配。
- 约一半的提交依赖我们没有的前置：官方 `bondInfoDict.descInfos`（新 gamedata）、盐坨子炮 / MAP10 的数据与模型、
  每个官方时期的完整 roster。
- 规则类改动的成本主要在 golden 归属，不在代码。

**策略（取代早先的「64 条全量移植」）**：目标是**玩家可感知的规则、内容、表现与上游一致**；实现方式、UI 细节、
工具链保持本分支自己的。64 条收敛为 **9 个功能项 + 1 个数据批次 + 1 份差异记录**。

### 19.1 分层

| 层 | 内容 | 前置 | 预估 |
|---|---|---|---|
| **A 立即做** | §37.339 奖励 offer 过期（进行中）· §37.340 激活亮盘画整环（适配 SVG）· #143 帝国炮火先兆者官方炮弹（可选） | 无 | 1–3 天 |
| **B 功能级重写** | #730 干员转向攻击目标（纯显示）· #734 时装自带语音（只做功能，语言仍中/日）· #776 皮肤 / 图库提取（改写成 Keel / `tools/skins.mjs`）· #567 `build-data --gamedata-commit` | 无 / 需适配 | 1–2 周 |
| **C 数据 + 美术批次** | §37.341 规程羁绊阶段数字 · 盐坨子炮 + MAP10 + 新敌人（#985 / #986 / §37.324 / §37.332） | **新 gamedata + 官方模型**；board3d 豁免见下 | 1–2 周 |
| **D 不移植（记录差异）** | #877 跨时期名片干员 · #991 leader-round 图层测试 · #994 / §37.336 sprite 亮盘修正 | — | — |

### 19.2 D 层为什么不移植

- **#877 跨时期名片干员**：与「两版本隔离」以及本分支的账号 / 座位卡 / 皮肤体系冲突。若以后要做，另做轻量版
  （只借名字 / 头像），不是移植。
- **#991 / §37.333 leader-round 图层**：这是给上游 `addTempLayers` 的回归测试；本分支没有该函数，前提不成立。
  真发现图层问题单独修，不搬测试。
- **#994 / §37.336 盟约亮盘与确认图标**：上游修的是 sprite 盘（`bondBoardIcon/1_1`、`is-full`）；本分支 `BondDisc`
  是自绘 SVG，无落点。§37.340 的「激活画整环」思想可以适配（A 层），但不是同一套代码。

### 19.3 已完成（本计划前 / 计划内）

| 上游 | 本地提交 | 说明 |
|---|---|---|
| #995 | `ec9198d5d` | 同盟模拟记住「AI 队友最后选择」 |
| #993 / #992 | `01f480f63` | 备战席无边框图标；Docker 带 CHANGELOG / LICENSE / NOTICE |
| #990 / §37.338 | `bcec7b9c0` | 规程英文游戏文本 + 版本 i18n（index / welcome / overlay / 设置署名 / 工具） |

### 19.4 owner 决策（2026-11-23）

1. **盐坨子炮**：该移植可以恢复上游 `public/js/render/board3d/scene.js` 的实现（炮台场景道具 / 光照）；其余
   board3d 改动仍不整块合并。
2. **时装自带语音**：只移植「一件时装可以带自己的语音」；语音语言仍只有 **中文 / 日本語**，§0 的多语言配音行不重开。

### 19.5 执行顺序

1. A 层：收尾 §37.339 → §37.340 →（可选）#143
2. B 层：#730 → #734 → #776 / #567（按 owner 优先级）
3. C 层：先 #567，再拉新 gamedata、`build-data`、审查数据差异、全量 golden，然后 §37.341 + 盐坨子炮
4. D 层：本表即为差异记录；不产生代码

> 部署仍按 [`AI-WORKFLOW.md`](AI-WORKFLOW.md)：默认先不上线，owner 明确点头才部署。

- 测试：`test/render/board3d.test.js` 19/19（新增：起始门 `rgb == [1,0,0]`「不是白的」、`gatePulse(0/1, end.alpha) == 0.16/0.097`、`uAlpha` 会动）。
- 纯视觉：不碰 sim / 数据 / golden；`img.gate` 用本地提取的 `map/fx` 合并图集 ✓。
- `npm run typecheck` 无错 ✓；`npx eslint` 0 error ✓；全量 **7106 / 7091 通过 / 0 失败 / 15 跳过** ✓。

### 13.6 批次 6 — 备战席溢出（PR #630，owner 更正 2026-10-14，2026-10-17）

11 个服务端/客户端文件**全部干净应用**（0 冲突）；golden **零变化**（AI 对局没触到 15 格上限）。

| 规则 | 改前（我们） | 改后（官方 / owner 更正） |
|---|---|---|
| 被动溢出（合成精锐、战斗奖励、退回装备、召唤物） | 手牌 10 + 临时 5 都满时：精锐**丢弃**（退回卡池）、装备**销毁**、召唤物**留在场上** | 进入**可扩展的临时队列**（5 个可见 + 隐藏的按到达顺序），**永不丢弃**；隐藏项照常参与合成 / 库存 / 断线重连 / 截止结算 |
| 卖带装备的干员 | 没位置 → **拒绝**（`HAND_FULL`） | **允许卖**，装备排队 |
| 手牌满时购买 / 领奖励 | 拒绝 | **不变**（仍拒绝） |
| 临时区有东西时准备就绪 | 拒绝 | **不变** |

- 新测试：上游的 `test/match/bench-overflow.test.js`（9 条）+ `test/ui/bench-overflow.e2e.test.js`（`SP_E2E`）；其中一条专测**插件 DSL**（`registerDslMeta`，我们没有插件系统）→ 改写成语义等价的**普通脚本 meta 处理器**用例。
- 文档：`docs/PLAYING.md` §位置上限 / 装备合成两处按新规则改写（不再「满了两件都销毁」）。
- `npm run typecheck` ✓、`npx eslint` 0 error ✓；全量 **7115 / 7099 通过 / 0 失败 / 15 跳过** ✓（README 计数 → 6762）。

### 13.7 批次 7 — 宿主浏览器彩排（PR #622）+ 训练数据记录器（P1，2026-10-17）

**并入**（`b2fa46dc`）：

- 协议三帧：`S b.rehearsal { taskId, playerId, cap, specs }` / `C b.rehearsalResult { taskId, choice|error }` / `S b.rehearsalCancel`；`choice` 只接受 0–7（服务端自己的候选下标，客户端造不出阵型）。
- 服务端：`MatchRehearsal`（`botRehearsalDelegate`、`botRehearsalDelegateMs` 3 s）、`createDelegatedRehearsalJob`、`server/sim/rehearsal.js` 的共享 `RehearsalRun` / `RehearsalScore`，候选改「分离棋盘 + 正常输入（含开场效果与层数增益）」。
- 客户端：`public/js/battle/rehearsal.js`（同源 module Worker、队列、取消、断线/离开清理）+ `rehearsalWorker.js`（只 import 同源 `/sim/`，无 `blob:`/`eval`）+ `main.js` 接线。
- **丢掉的**：上游的 **content-set / 插件**分支（`requireCs`、`installContent`、`installContentSet`、`b.result.cs`）—— 我们没插件；**`simLoader.js`**（我们的 worker 直接 import `/sim/rehearsal.js`，不需要它）。插件守卫保留（在我们这里恒为假）。
- 测试：上游 `test/sim/rehearsal.test.js`、`test/match/rehearsal-{client,delegate}.test.js`、`rehearsal-worker.browser.test.js` + `simClient.js`/`harness.js` 配套；删掉「插件房不委托」那条（不适用）。**37/37** ✓。
- **golden**：彩排的候选战斗改成正常输入 → AI 布局变化 → `matches.json` 重算，**单独提交** `f8928034`（归因：只源于彩排路径；其余套件不变）。

**训练记录器（P1）**：

- `server/training/store.js`：**独立** `var/training.db`（不吃账号库）、`bot_training` 表、批量事务、**磁盘保护**（剩余 < 2 GB 停止采样）、`SP_TRAINING=off` 关闭；**懒打开**（没有机器人彩排就不建文件，测试零污染）。
- `server/training/record.js`：一行 = 一次**服务端**彩排（`{mode,difficulty,stage,round,seat,seed,state:{funds,level,bonds,board,hand,temp},candidates:[{i,layout,leaks,kills,score}],chosen,source}`；**不含玩家标识**）；`RehearsalScore` 现在额外保留每候选 `results`（标签）。
- **采样门**：委托开着时，按 `(seed, round, seat)` 确定性抽取 `SP_TRAINING_SAMPLE`（默认 **0.25**）的备战**留在服务端**跑（拿标签），其余照常委托 —— 浏览器只回下标，**其分数不可信**，所以训练标签只来自服务端。
- 测试：`test/match/training-record.test.js` **6/6**（行构造、哈希稳定性、抽样确定性、`SP_TRAINING_SAMPLE` 解析、store 批量/计数/磁盘保护）。

**P2（下一步，尚未做）**：`tools/bot-training.mjs`（导出 / 归档 / manifest）+ `tools/train-bot.mjs --auto`（夜间，子进程 `nice`）+ `server/match/botPrior.js`（mtime 热加载，按回合生效）+ `/healthz` 的 `prior` 与计数器 + cron（默认不装）。设计见与 owner 的讨论：SQLite 主存 + 月归档（6 GB 闸）、先验只用于**排序/剪枝**、绝不进 `server/sim`。

### 13.8 批次 7 的 P2 — 自动训练 + 先验（2026-10-17）

| 部件 | 内容 |
|---|---|
| `tools/bot-training.mjs` | `export`（把 14 天前的行写成 `var/training/archives/YYYY-MM.jsonl.gz`，sha256 + 行数记入 `manifest.json`，**校验后才删行**）· `prune`（12 个月 / 6 GB 上限，最旧先删）· `report` |
| `tools/train-bot.mjs` | 读 `var/training.db` → 按 `(stage\|round)` × **布局族**（3×5 带网格签名 `planFamily`）拟合 `{n, mean}` → **按 seed 留出 1/5 对局**回测（top-1 一致率、regret）→ 达标才**原子发布** `server/match/botPrior.json`（旧的留 `.prev`）并写 `var/training/report-YYYY-MM-DD.json`；`--auto` 先跑 export/prune，**有人对局时自动跳过**（cron 4:30 + 5:30 重试） |
| `server/match/botPrior.js` | 加载/校验（`schemaVersion`）/ **每回合 mtime 热加载**（无需重启）；`rankPlans` 只决定**哪些候选进入 `botRehearsal` 的模拟名额**，**永远保留启发式第一名**，没有数据 → 原顺序；`SP_BOT_PRIOR=off` 关闭 |
| 接线 | `bot.js` 在 `createRehearsalSteps` 里 `reloadPrior()` + `rankPlans()`；`server/index.js` 启动时 `configurePrior`；`/healthz` 增 `prior: { enabled, loaded, version, samples, rankCalls, applied, fallbacks, lastError }` |
| 记录器补充 | 每候选多记一个 `family`（训练键）；`SP_TRAINING=on` 才写库（默认关，测试零污染），`SP_TRAINING_SAMPLE` 默认 0.25 的备战留在服务端跑以取可信标签 |
| 测试 | `test/match/bot-prior.test.js` **5/5**（族签名、排序规则、缺失/非法回退、`SP_BOT_PRIOR=off`）；`package` 对 `botPrior.json`（机器本地、gitignored）加豁免 |
| 运维 | `tools/install-training-cron.sh`（幂等安装 4:30/5:30）；`.gitignore` 忽略 `botPrior.json` / `.prev`；`DEPLOY.md` 记 env 与流程 |

**红线不变**：先验只参与**候选排序/剪枝**，绝不进 `server/sim`；golden 与确定性不受影响（且 rehearsal=0 的用例完全不受影响）。

### 13.9 批次 8 — 统计页改版（PR #509，2026-10-17）

| 层 | 内容 |
|---|---|
| 数据 | 击杀归属 `creditedKills`：召唤物/陷阱的击倒记在主人头上（`sim/battle/lifecycle` → `spec.creditedKillsOf` → `match/settle` + `bossRounds` → `PlayerState` → `match/results` → 记录），**不进** `resultDigest`；golden 中立 |
| schema **v2** | 每行 `creditedKills`（0…1e9 的整数，否则丢弃）、`STATS_VERSION = 2` + `MIGRATIONS[1]`（老记录**不猜**击杀）；`aggregateStats.maxima`（资金 / 晋升 / **实际击杀**，**quit 局不参与**）；`fitToBudget` 对**激活盟约层数最高**的一局不压缩（保留阵容与装备），压缩行留 `usedBondIds`（幂等） |
| 视图模型 | `ui/stats.js`：`highestBondRecord` / `usedBondIdsOf` / `strategyBadgeIds` / `trophyMedalOf` / `bondMemberChess`（纯函数，读共享 schema） |
| 页面 | `screens/stats.js`：`Section` / `Overview`（Dr. 代号、奖杯、独立/联合四指标、六边形称号、`BondAchievement` 峰值盟约、`MatchRecords` 单局纪录、成就干员）/ `Bands` 增最常用盟约与策略徽章 / `History` 的 `statsBodyState` 原样保留（仍读服务器）；`title.js` 的奖杯展示移到统计页 |
| 新模块 | `ui/playerName.js`（`sanitizeName` / `isValidName` / `stripLoneSurrogates`，标题页与导入共用）、`ui/titleHexagon.js`（20 扇区六边形） |
| 素材 | **官方页面素材已接入**（`tools/fetch-stats-assets.mjs` + `tools/assets/stats-template.mjs`，与上游同一提交）：37 件写入 `public/assets/ui/statistics/`（标题六边形遮罩/计数辉光、纪录图标、盟约/策略框、成员与成就阶级 1–6、精英 0–2、标题栏、字体 CSS + `NovecentoWide` 数字字体 + `SourceHanSans` 标签字体），并登记进 `data/assets.json` 的 `ui['statistics/*']`；`validate('font')` 同时接受 woff2（上游同款修正）。**取不到也不影响页面**：组件按缺省样式降级 |
| 弃用 | 插件时代的 `ModdedSwitch`（modded 记录本分支没有）；`#628` 仍黑名单 |
| i18n | 26 条 msgid × 4 语言包（取自上游同一提交） |
| 测试 | 上游 4 套件（`bond-achievement` / `bond-members` / `strategy-badges` / `match-records`）**8/8**；`test/ui/stats` 等 52/52；全量 **7182 / 7167 / 0 / 15** |

### 13.10 上游 0.3.1 出现 — 待 triage（2026-10-18）

`node tools/check-upstream.mjs`：tip **`d905c146`**（0.3.1 发布 + 其后的文档补记），相对我们**多 606 个提交**（我们领先 523）。0.3.1 的主体是**插件 / Forge 体系**（W1–W5、U1–U6、studio、skins、test console），按 §12 B3 与 §0 **整块不并**；真正需要 triage 的是其中不依赖插件的那部分：

| 取（不依赖插件） | 上游提交 |
|---|---|
| **isomerpoi 拆分的 7 个 UI PR**（官方观感）：#695 选择策略、#696 大厅只读 S.W.E.E.P. 战报、#698 结算页官方流程（雷达入场 / 个人战报）、#699 设置「文字大小」四个滑条、#703 局内顶栏与回合提示、#704 开局 / 盟约提示、#705 官方「最终攻势」「作战结束」plates | `a1ea1608` `c0114432` `1139ea0b` `f16fd3d9` `4eabcf65` `9805f422` `c1c0f358`，合并 `07f650af` |
| **联御只计「逃出的那一波」**（运行时场上新增的召唤 / 分裂不再算作漏怪）— GitHub #675 | `62dc8ff5`（修复 `212a796e`） |
| **凯瑟琳：突破细则每名玩家每局至多一次** — #677 | `7fd26064`（修复 `83ccfcd7`） |
| **攻击 / 命中音效按官方音频池**（每 bank 上限、popOldest）— #680 | `5b2a0833`（修复 `6170049b`） |
| **场景提取器丢弃完全重复的 renderer** — #684 | `a853f5a8` |
| **补给箱用客户端自己的模型 `trap_1105_accrate`** — #663 | `8ff2dbbd` |
| **#658 的 salvage：场景 normal / gloss / emission 贴图改用无损 WebP** | `1e4d2761`（+ `b7b18aa7` 的 emission 修复） |
| **官方特效审计 R18–R21 与低置信项**（token 技能归属、幻影层数、换血命中、部署起始特效 …） | `b47b2a81`（`5209873f` `2cd8ac7b` `2ee48b8c` `d6f7ef70`） |
| **特效朝向 / 停留区域 / 报告的特效修正**（comeBack 飞行、地面特效贴地、敌方滞留区域 …） | `e7bad52b`、`94ca50a`、`06e49fa7`（`d719962d` 的 sim 修复一并看） |
| **assets-env-proxy 测试两段精确首跳** — #670 | `043d7959` |
| 数据刷新：`data/assets.json` 新增 4 个官方攻击 / 命中音频池 | `98d6947b4` |
| 测试基建：`npm test` 只跑测试文件、CI 时限 40 分钟、若干 Windows 等待放宽 | `f153510f` `28802702` 等 |

| 不取（黑名单 / 开发向） | 内容 |
|---|---|
| **插件 / Forge 全体系** | `docs/PLUGINS.md`（+883）、`PLUGIN-API` / `PLUGIN-DSL` / `PLUGIN-GUIDE`、`plugins/`、`public/studio/**`、W1–W5（主题变量、规则开关、Forge 面板兼容层、交互窗口、新记录类型、特效借用）、U1–U6（记录格式扩展）、Forge 真包导入与端到端、`SP_TEST_MODE` 测试控制台 |
| **skins（#685 / #686）** | 外观插件用的按干员皮肤层 — 依赖插件体系 |
| **0.3.1 版本元数据** | `package.json` / `APP_VERSION` / README 徽章 / DESIGN 版本行（我们已是 0.4.0），`CHANGELOG` 的 0.3.1 段（只作参考） |

**下一步**：按上表顺序分批 cherry-pick（UI 的 7 个 PR 面最大，单独一批、配套测试同批取；#675 / #677 先做，它们直接影响规则），每批过后跑全量 + `check-upstream --strict` 当门禁。

**批次 ①（规则两条）— 已并入 `f4849b5a9`**：

- **#675**（`fc9323c3` 作者 Misyra + 复核 `212a796e`）：联御只计「逃出的那一波」——运行时新增的分裂 / 召唤在 sim 出生时打 `uniteRuntime`，`uniteSurvivors` 与 HUD 的 N 都不再读它；客户端上报的 `uniteRuntime` 泄漏必须花掉 offspring 预算，否则拒收并服务端重算。**golden 零差异**。
- **#677**（`f8bca717` + 复核 `83ccfcd7`）：凯瑟琳的「突破细则」每名玩家每局至多一次——成功领取才记 `band:cathy:cellTaken`，排队的凯瑟琳 offer 一并移除该格；`rollItems` / `rollItemId` / `rollPool` 增加 `exclude`，先过滤再抽样（不会把 offer 抽少）。
  **本分支的两处适配**：① 上游的 `effectRef` 继承用例删掉——本分支 `data/bands.json` **没有** 任何 `effectRef`（0/40），sim 也没有 `bandEffectId`，直接比较 band id；② 上游测试里依赖 0.3.1 测试控制台（`testReplay` / `g.test`）的那一条删掉，其余 11 条保留。
  **踩坑**：`docs/design/network.md` 一开始整份取了上游 → 引入本分支不存在的 `DESIGN 34.8` 引用，`docs-paths` 立刻变红；已改回我们的版本、只手工补 #675 那一句。

验收：全量 `node --test` **7213 / 7197 通过 / 1 失败（`test/sim/robustness` 的性能基线，单跑 35/35，属负载抖动）**；golden 全部匹配；`docs-*` 34/34；README 计数 6847。三端已推（中继 `71568046c..f4849b5a9`）。


**批次 ②（官方特效审计 R18–R21）— 已并入**：

- `5209873f` **R18**：token 的技能记录取自它主人的变体（例如某干员的 aura 在场期间循环）；`2cd8ac7b` **R19**：幻影的 buff 绑定施法行按「幻影数量」播放；`2ee48b8c` **R20**：换血类 S1 的命中打在被她换血的队友身上；`d6f7ef70` **R21**：随单位出现的技能在部署时播放自己的 start 特效。
- 同批跟进：`ce457b3a`（token 的变体记录取第一个主人 = 基础棋子，[ASSUMED]）、`a9b092fa`（被动技能部署 0.5 s 窗口内，已有官方特效却没有可画的东西时不再补程序化爆发）、`43d05cbb`（R18 其余 token 对 sim token 定义的核对 + 被动 token 技能模式的测试）。
- 只改 `public/js/render/vfx/{skills,skillfx,wiring}.js` 与两个测试文件；`docs/design/vfx-format.md` / `CHANGELOG` / history **一律取我们的**（`history/0.3.1.md` 不收）。
- 验收：全部 **vfx 套件 251/251**（含 `vfx-strike-pose` 法杖挂点红线、`vfx-skill-fixes`、`vfx-hits`）、`vfx-audit031` + `vfx-procedural` 26/26；**golden 全部匹配**（fields 22 场景不变）；全量 `node --test` **7227 / 7210**，两条失败均为已知抖动（README 计数已更新；`test/sim/robustness` 性能基线单跑 35/35）。


**批次 ③（isomerpoi 的 7 个 UI PR）— 进行中**：

- **已并入 part 1**：`f16fd3d9`（#699「异形屏适配」四个滑条：50 = 不变、每步 2 px、±100 px，移动整个界面；只存本机）+ `51043f91`（± 按钮进 44 px 触控区）+ `7661d2a6`（机变卡文字 line-height 1.3 / 8 行 + 底部留白）；`a1ea1608`（#695 战略选择官方观感：标题栏 / 卡片 / 白色确认框，「已选 / 当前」标记改到队伍栏头像上，去掉独立顺序列表）。
  **本分支适配**：队伍栏签名保留 `chat` / `onShareHp` 并加 `spMarks`；队伍列保留 `gm__teamcol` 包装与观战席 `SpecDock`；`.title-guide` 触控钩子**不再加入**（本分支标题页无「玩法说明」入口，`title-surfaces` 测试钉住）；卡片正文只有一条 **1.3 / 8 行** 规则（较新的 `7661d2a6` 覆盖 #695 的 1.5 / 7 行）。
  验收：`test/ui` **947 / 943 通过 / 0 失败**（4 跳过）；i18n **1520/1520**。
- **已并入 part 2**：`33a8403ee`（#696 大厅只读 **S.W.E.E.P. 战报**：`screens/sweep.js` + `sweep.css`，盟约 / 策略 / 敌方三页，敌方页可开图鉴；`tools/build-data.mjs` 从 `enemy_handbook_table` 的 `levelInfoList` 生成 `factions.json` 的 **`handbookLevels`**（10 档 E…SS））。
  **本分支适配**：`lobby.js` **手工接线**（import / `sweepOpen` / 顶栏按钮 / 弹窗挂载），公开房间 / 社区 / 统计大厅一行未动；`index.html` 同时保留 `codex.css` 与 `sweep.css`；上游测试 `test/ui/sweep.test.js` 5/5 同批并入。验收：全量 **7247 / 7232 / 0 失败 / 15 跳过**，golden 全匹配。
- **已并入 part 3**：`1139ea0b`（#698 结算页官方流程：雷达入场、个人战报页（战果 / 回合 / 领袖 / 阵容 / 盟约 / 奖章盘 / LV 条与每日目标，均按官方表在本机计算）、队伍页；新增 `screens/settle.js` + `settle.css`，`data/config.json` 增加 `rewards.milestones`（60 级）与 `rewards.daily`）。
  **本分支适配**：`ResultScreen` 移到 `screens/settle.js`、`ResultView` 增 `content` / `slot`；`ui/stats.js` **取我们的**（schema 仍在 `shared/stats.js`），只补 `isModdedRecord`；**`shared/stats.js` 的 `compactRecord` 增 `reward` / `trophies`**（LV 条与奖章盘要按所有保留记录求和）；插件标记（`pluginTag.js`）**替换为本地惰性实现**（本分支无玩法插件，§0）；
  上游 `test/ui/settle.test.js` 5/5 与改写的 `stats.test.js` 同批并入。验收：`test/ui` **960 / 956 / 0 失败**，全量 **7257 / 7240**（2 条已知抖动：README 计数已更新、性能基线单跑 35/35），golden 全匹配，i18n en **1562/1562**。
- **已并入 part 4**：`4eabcf65`（#703 局内顶栏与回合提示：官方**回合开始牌**、阶段胶囊场景、观战 / 已淘汰席位的变体；新增 `ui/matchPopups.js` + `match-popups.css`，`capsule-motion` / `match-popups` / `text-scale` 套件同批）。
- **已并入 part 5**：`9805f422`（#704 开局与盟约提示：战斗检查后官方 **protocol-boot** 画面（美术就位时，否则回落到 #703 的回合牌 / 横幅）、回合弹窗场景、机变选人开场；新增 `ui/protocolBoot.js` / `turnBanner.js` / `turnPopup.js`）。
- **已并入 part 6**：`c1c0f358`（#705 官方**最终攻势 / 作战结束**牌、服务器 RESULT 前暂停里的终局牌、自己 LP 归零而队伍继续时的 **downed 对话框**；新增 `ui/bossPlates.js` / `downedPlate.js` + `boss-plates.css`）+ `9a4fd3f0`（e2e：被淘汰的观战者在 watch-bonds 里先应答官方 downed 对话框）。
  **本分支适配**：`game.css` **两侧都保留**（我们的 `SpecDock` / `gm__teamcol` 与上游的 `.downm` 面板）；官方终局牌以 `bossPlateArtReady()` 为门（缺美术走我们的横幅）；分血救援的按钮 / 横幅与 downed 对话框共存。
  验收：`test/ui` **991 / 987 / 0 失败**；全量 **7300 / 7284**（仅性能基线抖动，单跑 35/35），golden 全匹配，i18n en **1577/1577**。
- **批次 ③ 完成**：7 个 UI PR（#695 / #696 / #698 / #699 / #703 / #704 / #705）全部并入并各自适配；`07f650af`（旧 #643 的汇总合并）内容已由上面各 PR 覆盖，不再单独 cherry-pick；`2858360f`（#698 测试模式计数）依赖 0.3.1 的测试控制台，**不收**。

**批次 ④（内容 / 工具链）— 进行中**：

- **已并入**：`8ff2dbbd`（#663 官方 **阻隔工事 / 射击台** 模型上 3D 棋盘：`clientCrateGeometry` + `platformGeometry` + `trapMaterial`；缺美术时仍回落到 atlas 箱 / 布局板）。
  **本分支适配**：`materials.js` 只**插入** `trapMaterial`，我们自己的水面 / 主题调色栈（`waterParamValues` / `applyWaterParams` / `sceneWaterMaterial` 的 theme gain）原样保留 —— 上游同一文件里的水面重构（glossMap / lightEncoding / reflection）不属于本条；`board3d-extract` 的「每个包槽都在 manifest 里」检查在**本机抽取早于包表**时改为 skip 并提示重抽（`data/local-assets.json` 是 git-ignored 的本机文件）。
- **已并入**：`bed6cbc80`（setup / doctor **抽取新鲜度**：`tools/local-extract/expected.mjs` + `test/setup-local-freshness.test.js`，过期 / 残缺抽取会提示重跑一次）。
  **本分支适配**：该提交的 `tools/package.mjs` 含插件簇与 update-zip 重写，**取我们的**；其余（`extract.py` / `fx.py` / `setup.mjs` / `doctor.mjs` / 测试）同批并入。
- **已并入**：`5b2a0833`（#680 攻击 / 命中音效跟随**官方音频池**：每池 `maxSoundAllowed` / `popOldest` 与文件级 `minPitch` / `maxPitch` / `delay`，来自 `audio_data.json soundFXBanks`）。
  **本分支适配**：`audio.js` 头部说明取我们的（两支配音），`_play` / `_playPool` / `unit()` 走上游池路径；**无插件的 `again` 回退**去掉；`data/assets.json` 用**逐单元合并**（复制 `audio.sfx.pools` 与每单位 `pools` / `attackPools` / `hitPools`）而不是整表重生成，保住本分支的 `UNIT_SFX_OVERRIDES` 与 `ui.statistics/*`，并重算 `hash`；数据测试允许我们的 override 引用**无池**（回落 160 / 45 ms 闸门），上游「插件文件回退」用例删除。
- **已并入（成对）**：`1e4d2761`（#658 场景**数据图与自发光**：法线 / 金属光泽走**无损** WebP，自发光图导出，光照页改为 **gamma**（`lightEncoding`），反射图集 `env`）+ `b7b18aa7e`（#658 复查：自发光也走无损，场景记录版本 → 3）+ `a853f5a8`（#684 抽取器**丢弃完全重复的渲染器**，保留正常烘焙的那份；场景记录版本 → 4）。
  **本分支适配**：`scenes.py` / `setup.mjs` / `expected.mjs` / 测试取上游；**渲染器不整文件替换** —— `materials.js` 只把 gamma 光照页与 `glossMap`（旧 `metalGlossMap` 仍兼容）**接进我们自己的 `sceneMaterial`**（主题调色、阴影、sheen 全保留），`scene.js` 增加 `images.data`（线性）纹理与 `lightEncoding` 传递，`load.js` 保留本分支的 **IndexedDB 读穿缓存**与 **scene 路由 / 镜像链**，并恢复 `splitSceneProps`（上游新 loader 不含）。上游的 `sceneEnvTexture` / 水面重构 / `WATER_DEFAULTS` 等**不取**（我们的水面栈与主题已替代）。
  **重抽已完成**：用本机 B 站客户端（`…\Arknights bilibili\games\Arknights\Arknights_Data\StreamingAssets\AB\Windows`）跑 `extract.py --only scene`，**11 个战场**全部按版本 4 重抽（去重日志：m04 掉 2 个、m06 掉 1 个、m02 掉 1 个等），记录带 `lightEncoding: gamma`、`glossMap` / `emissionMap`、`env`；`data/local-assets.json` 3426 条目。旧的 v1 场景仍可加载（渲染器双字段兼容）。
  验收：`test/render` **1002 / 990**、场景 / 抽取 / 新鲜度套件 77/77；全量 **7359 / 7338 / 0 失败 / 20 跳过**（仅性能基线抖动），golden 全匹配，i18n en 100%，文档门禁 34/34。
- 验收：`test/render` **1000 / 991**；音频池 25/25；抽取新鲜度 19/19；全量 **7340 / 7322 / 0 失败 / 17 跳过**（性能基线抖动单跑 35/35），golden 全匹配，i18n en 100%。

- **已并入（部分）**：`54e55c85`（#700 **范围预览改读构建期旗标**：`passiveRange` / `rangeExpand` / `modeOnly` 写进 `data/chess.json` 与 `backups.json`，`shared/loadoutRecord.js` 不再匹配中文原文；同提交的 **#701 工作室插件 id** 与 **#693 issue 模板** 属插件簇 / 仓库模板，**不收**）。
  **本分支适配**：`skillCarriesOwnRange` 保留 `PASSIVE` + 「攻击范围扩大」的**回退**，`tools/build-data.mjs` 对自定义干员（如予愿安洁莉娜 S1「极速送达」）也写 `passiveRange`；上游新增的 `test/match/range-locale.test.js` 2/2、我们的 `test/ui/feedback1e-range.test.js` 同步通过；`docs/DATA.md` / `docs/I18N.md` / i18n 包 / `.github` 模板取我们的。
  验收：全量 **7342 / 7324 / 0 失败 / 17 跳过**（仅性能基线抖动），golden 全匹配，i18n en **1577/1577**。

**下一批**：④ 剩余 `#680` 已完成、`#684` / `#658` 暂缓 → 其余 0.3.1 小修（`#700` 已并入，`#701` 插件不收），然后回到 `#628` 之外的风险清单。

**批次 ⑤（插件兼容 — 2026-10-18 业主决定解除黑名单）**：

上游的插件 / Forge 体系、studio 战斗沙箱 / 测试控制台、插件干员的官方美术**重新纳入**（§0 顶部已记录）。按上游顺序分阶段：

| 阶段 | 上游 | 内容 | 状态 |
|---|---|---|---|
| **P0** | `c57c78bfe`（`ca0768ddb` + `cefe7e89a`） | **内容身份 `cs`**：`shared/sha256.js`、`shared/plugins/{identity,manifest}.js`、`server/plugins/{identity,registry}.js`、`/plugins/index.json`、`/cs/<cs16>/index.json`、`tools/plugin.mjs`、`plugins/README.md`、`docs/PLUGINS.md`、P0 测试 | ✅ 已并入 |
| P1a | `83b89cf1f`（P1a 全套 + 3 轮复查） | 外观插件：房间视觉集（`/vs/`）、客户端 `content.js`、模板、e2e | ✅ 已并入 |
| **P1b** | `fc768aa8`（复查 `5a1e0e95` / `36d65d1c` / `051ecce6` **暂缓**，见下） | **数据插件**：数据补丁 `shared/plugins/patch.js`、紧凑记录 `records.js`、`validate.js` 把引用检查从 build-data 抽出 + 整集校验、`server/plugins/contentSet.js`（`buildContentSet` / `contentSetFiles`，按 `cs` 缓存）、`kitOf` 分派（扩展 / DSL 桩 / JSON SkillSpec / kitRef / 官方 kit / generic）、`effectRef`、模式级覆盖、内容模板与 records schema | ✅ 已并入 |
| P1c / P2 / P4 | `0fcc54976` `f3735da16` `d8ce4cf1f` `4f82d2f83` `c1e7edaaf` `00a822ba3` `7dc4c8465` `ba352f1e3` | 内容集（`room.setMode` / `room.contentReady`、房间内容集、客户端 `/cs/` 下载）、DSL-lite kit、沙箱 UI 插件 | ✅ 已并入 |
| W1–W5 | `be7f89b71` `872c2a6a5` `05463f7c8` `d02a6a17c` `cbb65b8a1` | 主题变量 / 规则开关 / 新记录类型 / Forge 面板兼容层 / 特效借用 | ⏳ |
| U1–U6 + Forge | `0f869563b` `42f9c2812` 等 | 记录格式扩展、Forge 真包导入与 e2e | ⏳ |
| skins / 插件美术 | `58206c0b5` `a449310ac` | 每干员皮肤层、名单外插件干员的官方美术 | ⏳ |
| studio / 控制台 | `ff1a6fd65` `1777936c2` `86dc30ff8` `7e50d4401` `4decf3ef9` `00faf3361` `b697a32b5` | studio 战斗沙箱、`SP_TEST_MODE` 测试控制台及其浏览器修复 | ⏳ |

> **本表是 2026-10-18 的时点快照，不是现状。** 它下面的正文继续记录 W1-lite / W1 UI / U-Forge / skins / studio 的逐批并入（§0 顶部：2026-10-18 owner 解除黑名单，2026-10-19 整栈并入 `2e37b1407`）。核对当前树：`public/studio/` 与 `server/testMode.js`（`SP_TEST_MODE`）**都在**；`plugins/_locked` 与 `plugins/_replaced` 是运行 `tools/plugin.mjs lock` / 回滚时才创建的目录，默认不存在是正常的。

**P0 本分支适配**：`server/index.js` 保留我们的账号 / 社区 / 统计 / 训练 / 管理页，加入 `content = computeVanillaContent(...)` 与 `createPluginRegistry`（`packs` 仍导出）；`server/lobby.js` 的房间/状态/构造器同时带 `public`/`role` 与 `content`；`shared/protocol.js` 的 `b.result` 取上游带 `cs` 的版本并保留我们的 `b.rehearsalResult`；`store.js` 增 `content`；`routes.js` 健康报告加 `content`；`static.js` 同时服务资产索引与 `/plugins` / `/cs`；`websocket.js` 的 Lobby 同时拿账号/社区/统计与 `content`；`APP_VERSION` 仍 `0.4.0`；`docs/design/network.md` **新增 §8.4 内容身份**（`PACKS.md` / `PLUGINS.md` 引用的 `DESIGN 8.4` 现在有对应章节）。
验收：插件 P0 套件 38/38（1 skip）、`/healthz` + `/plugins/index.json` + `/cs/<cs16>/index.json` 冒烟通过；全量 **7398 / 7376**（两条心跳失败为并行负载抖动，单跑 `test/lobby.test.js` 74/74；性能基线抖动同前），golden 全匹配，文档门禁 34/34。

**P1a 已并入 `83b89cf1f`（+ 三轮复查）**：外观插件 —— 房间视觉集 `vs`（`/vs/<vs16>/overlay.json`、`/p/<id>/<hash8>/<path>`）、客户端 `content.js` / `cosmetics.js`、`ui/pluginTag.js` / `pluginPanel.js`、`plugins/_template/cosmetic/`、`server/plugins/visualSet.js`、`shared/plugins/{visual,order}.js`、`room.setPlugins`（host）与 `net` 的 heavy 限流、插件文件逐条 fallback、BGM/语音/音效随视觉集刷新。

**本分支适配**：`ui/stats.js` **仍取我们的**（schema 在 `shared/stats.js`），把 `vs` 移植进去（`vsOf`、`normalizeRecord.vs`、id 哈希忽略 `vs`、`COMPACT_FRAME` 加 `vs`、`buildRecord(ctx.vs)`）；`assets.js` 保留我们的 **LRU 图片缓存**，只接上游的 `failed()` 外观层失败上报；`title.js` 仍从 `ui/playerName.js` 导入名字清洗（不取上游内置的那份），并接 `installedCount` 的插件计数；`settings.js` 同时保留我们的「美术缓存 / 屏幕适配」与上游的「外观插件 / 诊断」分组；`room.js` 保留「野排模拟」标题并加 `PluginTag`；`main.js` 接 `installContent` / `cosmetics`；模板 `app` 范围放宽到 `>=0.3.0 <0.5.0`（我们是 0.4.0）。
验收：插件套件 **71 / 68（3 skip）**、`stats` 46/46、`tool` 5/5；全量 **7497 / 7473 / 0 失败 / 23 跳过**（仅性能基线抖动），golden 全匹配，i18n en **1617/1617**（补齐 36 条），文档门禁 34/34。

**P1b 已并入 `fc768aa8`（数据插件 / 内容集）**：`shared/plugins/{patch,records,validate}.js`、`server/plugins/contentSet.js`（`buildContentSet` / `contentSetFiles`，按 `cs` 缓存）、`kitOf` 的扩展分派（DSL 桩 / JSON SkillSpec / `kitRef` / 官方 kit / generic）、`effectRef`（物品与策略）、模式级覆盖、`plugins/_template/content/` 与 records schema、DESIGN 32.5 / PLUGINS 10。
**本分支适配**：
- `tools/build-data.mjs` **保留我们的整套校验**（自定义干员、DIY、触发偏差等），只把 `validateAll` 的入参补齐为全部文件键；`shared/plugins/validate.js` 仍是上游的整集校验，新增 `skipStandIn` 钩子并在 `backup.charId == null` 时跳过 —— 我们 8 个自定义干员没有官方 stand-in，否则整集校验会误报 16 条。
- 插件 `app` 范围统一放宽到 `>=0.3.0 <0.5.0`（我们 0.4.0）：模板、`plugins/README.md`、测试夹具与 manifest 测试的「不兼容」探针改成 `0.6.1`。
- `test/plugins/contentBattle.test.js` 的 `fs.cpSync` 过滤在 Windows 用正则匹配两种分隔符 —— 上游的 `src.endsWith('/nodeData.js')` 在 Windows 不生效，会把 `nodeData.js` 复制进浏览器式运行目录并**把测试挂死**；修好后 7/7。
- `validate.js` 的一条构建期报错加 `i18n-ignore`（数据校验消息，非玩家文本）。
验收：`build-data --offline` **data/ 字节不变**；插件套件 **123 / 120（3 skip）**；全量 **7535 / 7511 / 0 失败 / 23 跳过**（仅性能基线抖动），golden 全匹配，i18n en **1617/1617**，文档门禁 34/34。

**P1b 复查三连（`5a1e0e95` / `36d65d1c` / `051ecce6`）**：
- **`5a1e0e95` 已并入**（`5a1e0e95` 的边界：生成 / 时长 / 卡牌授予、插件干员的潜力校验、lobby/protocol 接线）。我们的弹射车接 `boundedCount`，练度默认仍是 1 / 0；上游「合成命中数」用例与我们的 PRTS 精确实现不符，标 skip。**golden 不变**。
- **`36d65d1c` 已并入**（黑板值按官方上限；Cathy 的 `timesOf` 保留 #677 的一次性额度；无潜力曲线的干员隐藏潜力控件）。**golden 不变**。
- **`051ecce6` 部分并入**：只取 **`shared/plugins/{steps,textNumber,textPatterns,limits,officialBounds}.js`** + `contentSet` / `runner` 接线（插件侧的边界与文本计数）。**`server/sim/**` / `server/match/**` 的改写不取** —— 把官方数据也改走 `textFinite` / `textCount` 后 **golden 的伤害数值变了**（DIY T6 等），按 `AGENTS.md §6` 不能夹带；本分支保留自己的 sim 与弹射车实现。`loopCaps` 的 kit 用例（含 1e16 循环）因此不适用，连同「每个 while 都要标注 loop-cap」的扫描一起标 skip（8 条，理由写进测试）；文本计数与内容集快照的用例保留。
验收：插件套件 **160 / 148（12 skip）**、`potential` 5/5 + 8/8、`loadout-rows` 9/9（按 `potentialOn` 的新写法更新）；全量 **7561 / 7528 / 0 失败 / 32 跳过**（仅性能基线抖动），**golden 全匹配**，i18n en **1617/1617**，文档门禁 34/34。

**P1c 步骤 1–3 已并入（计划 B：不搬 Worker 托管）**：
- `0fcc54976`：协议 `room.setMode { modeId }` / `room.contentReady { cs, ok? }`、`PLUGIN_INCOMPATIBLE` / `PLUGIN_BUSY` / `CONTENT_NOT_READY` 错误码、`server/data.js` / `net.js` 的接线。
- `f3735da16` + `d8ce4cf1f`：`server/plugins/contentSets.js`（用 P1b 的 `buildContentSet` / `contentSetFiles`，按 `cs` 缓存）、`roomSets.js`（房间持有、`maxSets` / `PLUGIN_BUSY`）、`policy.js`（业主 `plugins/config.json`：`hosts` / `fixed` / `off`、`default`、`allow`、`classes`），`/cs/<cs16>/` 服务内容集的数据文件，`/healthz` 的 `content.sets` 计数。
- **本分支适配**：`server/index.js` 只建 `policy` + `contents`，**不建 match hosts**（我们的对局在浏览器模拟）；`createSessionStack` 仍传 `visual`（`room.setPlugins` 保持 P1a 行为），**房间暂时仍是 vanilla** —— 房间级内容选择（`roomSets` 接进 lobby）是下一步。
- **下一步（步骤 4）**：`4f82d2f83` 的 lobby 部分 —— `room.setPlugins` 接受内容插件（房间自己的 `cs`、`vanilla:false`、`PLUGIN_BUSY`）、`seats[].content` 的 loading/ready/failed、`room.ready`/`room.start` 等所有页面校验（`CONTENT_NOT_READY`）、`room.setMode`、开局时把设置按房间数据过滤、`Match` 用房间内容集的 `data` 并带 `opts.cs` / `requireCs` / `vs`；**不要**它的 host/serial 队列部分。客户端 `content.js` 下载 `/cs/`（`c1e7edaaf` + `00a822ba3`）同批。
验收：全量 **7561 / 7529 / 0 失败 / 32 跳过**，golden 全匹配，i18n en **1620/1620**，文档门禁 34/34。

**P1c 步骤 4–5 已并入（计划 B 完成）**：
- `4f82d2f83`（lobby）：`room.setPlugins` 接受内容插件（房间自己的 `cs`、`vanilla:false`、`PLUGIN_BUSY`、`holdContent` / `releaseContent`）、`seats[].content`（loading / ready / failed）与 `room.contentReady`、`ready` / `start` 等所有页面校验（`CONTENT_NOT_READY`）、`room.setMode`、开局把 loadout / 名单 / DIY 按房间数据过滤、`Match` 用房间内容集的 `data` 并带 `opts.cs` / `requireCs` / `vs`。**不取**它的 match host worker 与 serial 队列（我们的对局在浏览器模拟），`hosts` 恒为 null，`hosts.close()` 钩子移除。
- `c1e7edaaf` + `00a822ba3`（客户端）：`content.js` 下载并校验内容集（`/cs/<cs16>/index.json` + 每个数据文件，**先 sha256 后解码**）、`data.js` 的 `setContent`、`runner.js` 带 `spec.cs` 且另一内容不得成为当局权威、房间页的座位内容状态 / 就绪 / 插件模式、插件标签与面板的内容标记、统计记录带内容集（`contentOf` / `aggregateStats { modded }`，概览默认不计，`withModded` 开关**暂缓**）。
  **本轮修的两个真问题**：① `cs` 的组成含内容集的 **i18n 哈希**，服务端 `hashInput` 与页面重算都补上（否则页面永远拒绝房间的内容集）；② 我们的 runner **预加载** vanilla sim，测试按「最后一次加载」断言。
- 验收：内容集套件 **13 / 12（1 skip：中途重连路径，runner 预加载差异，已注明）**；全量 **7574 / 7540 / 0 失败 / 33 跳过**（唯一失败为已知性能基线抖动，单跑 35/35），**golden 全匹配**，i18n en **1638/1638**，文档门禁 34/34。
- **仍未做**：P1c 的 **DSL-lite（P2）**、**沙箱 UI 插件（P4）**，以及 `withModded` 的统计概览开关；W1–W5 / U-Forge / skins / studio / 控制台仍在其后。

**P2（DSL-lite）已并入** `7dc4c8465`：`server/sim/content/dsl/{vocab,validate,compile,budget}.js`（**闭合词表**、结构校验、把声明式 spec 编译成 Kit、**每场每插件动作预算**）、`server/match/dslMeta.js`（备战侧最小实现）、`schemas/dsl.schema.json`、`docs/PLUGIN-DSL.md` 与两个测试套件。
**本分支适配**：P1b 在 `dsl/compile.js` 留的**桩**被真编译器替换（`kitOf` 的既有分派现在直达它），`contentBattle` 里「空 spec」的断言从桩的 `PLUGIN_DSL_UNAVAILABLE` 改为编译器的 `PLUGIN_DSL_VERSION`。
验收：`dsl` 10/10、`contentBattle` 7/7；全量 **7584 / 7548 / 0 失败 / 33 跳过**（唯一失败为已知性能基线抖动，单跑 35/35），**golden 全匹配**，i18n en 100%，文档 34/34。

**P4（沙箱 UI 插件）已并入** `ba352f1e3`：`shared/plugins/ui.js`（消息契约 / 意图拦截 / 槽位表 / 配额）、`public/js/ui/pluginFrame.js`（沙箱 iframe：CSP、来源校验、限流、存储配额）、插件面板的推荐与开关、设置页的 UI 插件组、`server/http/files.js` 的附加响应头、注册表把 `ui` 类从 `planned` 改为 **loaded**（客户端框架文件按目录哈希、计入目录 `vs`）、`screens/{game,result,stats}` 的插件槽位。
**本分支适配**：内容插件自己的美术继续走外观分支（`registry.js` 的 cosmetic 分支加 `content && parts.assets`）；我们游戏/结算/统计页的槽位守卫保留；UI 意图拦截的 `isIntentType` 扩展到本分支的 `auth.*` / `mm.*` / `bug.*` / `boot.*` / `stats.*` 前缀；`content` 的类状态与 `planned` 断言更新为 `loaded`。
验收：插件套件 **160 / 148（12 skip）**、`ui` / `plugin-frame` 12/12；全量 **7600 / 7566 / 0 失败 / 33 跳过**（仅性能基线抖动，单跑 35/35），**golden 全匹配**，i18n en **1647/1647**，文档 34/34。

**插件栈至此：P0 / P1a / P1b（含复查）/ P1c / P2 / P4 全部并入。** 接下来是 W1–W5（主题变量 / 规则开关 / 新记录 / Forge 面板层 / 特效借用）、U-Forge（记录格式扩展 + 真包导入）、skins / 插件干员美术、studio / 测试控制台。

**W1 / W5 的结构性发现（2026-10-18，暂缓）**：在 0.3.1 的合并图上，每个特性合并的**第二父提交已包含后续/相邻特性** —— 例如 W5（`cbb65b8a1`）的 diff 会带进 `server/studio/*`、`public/studio/js/*`、`server/plugins/pack.js`、`overlay.schema.json`、`PLUGIN-API/GUIDE`；W1（`be7f89b71`）的 `contentData.js` 又引用 W5 才有的 `fxRecords.js` / `public/js/render/vfx/pluginFormat.js`。所以**逐特性 cherry-pick 无法隔离**。可选两条路：
1. **状态合并（推荐）**：一次性取 tip（`d905c146`）的插件系统文件（`registry` / `contentData` / `contentSet(s)` / `manifest` / `theme` / `notices` / `errors` / `surface` / `forgeImport` / `fxRecords` / `pack` + schemas / docs / tests + studio / 控制台），再把本分支的三处补丁重放（内容插件美术走外观分支、`cs` 的 i18n 哈希、UI 意图前缀 auth/mm/bug/boot/stats），全量 + golden 验收。
2. 按上游拓扑顺序连同 studio / 控制台一起并（大爆炸）。
当前仓库保持绿色：`a4bdc6a95`（P0–P4），全量 7600/7566、golden 全匹配、i18n 1647/1647。

**状态合并试跑结论（2026-10-18，已回退）**：把 tip 的 `shared/plugins/**` + `server/plugins/**` + `schemas/**` 整体取过来后，服务端启动链是
`registry → artReferences → trusted → contentData → fxAssets → fxRecords → scriptPreflight → server/match/host/childHost.js`。
也就是说：**上层插件特性（W1–W5 / Forge / studio）建立在 match host（Worker 托管）之上**，而我们在 P1c 选了计划 B（不搬 host）。所以「状态合并」并不能绕开架构，实际只有两条路：
- **A**：补上 match host 架构（`server/match/host/*`、`Match`/lobby/net 的托管路径、客户端 `runner` 的 host 分支），再并 W1–W5 / Forge / studio；
- **B**：停在 P0–P4（外观 / 数据+内容集 / DSL / UI 沙箱，均已可用），不再向上并。
这两条是**架构级**选择，需要业主拍板；不是文件级合并。

**W1-lite 已并入（计划 C，`9dd5b6...`）**：取 tip 的纯模块 `shared/plugins/{theme,notices}.js` + `public/js/themeVars.js`；`shared/plugins/manifest.js` 接受 `theme`（设计令牌，需 `theme` 权限，仅 cosmetic / trusted）与 `notices`（纯文本公告），校验后进入 **manifest 与目录条目**；客户端 `content.js` 在目录加载和「个人插件开关」变化时，把**已启用的个人外观插件**的令牌用 `applyThemeProperties` 写到 `<html>`（CSP 不变，关掉即移除）。
**本分支适配**：`manifest.test.js` 的令牌样例从 `--accent` / `--bg` 改为本项目的 `--gold` / `--bg-0`；三处 上游 34.14 引用改指 `UPSTREAM-MERGES §13.10`。
验收：新测试 `theme-notices-local` 4/4，插件套件 **164 / 152（12 skip）**，客户端插件套件 30/29；全量 **7606 / 7571 / 0 失败 / 33 跳过**（仅性能基线抖动，单跑 35/35），**golden 全匹配**，i18n en 100%，文档 34/34。
**仍未做**：公告的**客户端 UI**（列表 / 已读 / 标题页与大厅入口）以及**房间主题**（房间内容集里的主题令牌）；两者都不需要 Worker 托管。

**W1 UI + 房间主题已并入（`05fb1687b`）**：`ui/notices.js`（tip 的 `NoticesButton`：`collectNotices` / `noticeView` / `readSeen` / `markSeen`，纯文本、不回服务器）接到**标题页**与**大厅**顶栏；`content.js` 的页面主题从**个人外观插件 + 房间外观插件**（`room.state.content.plugins`）一起解析，带缓存键，房间变化即重算。
验收：客户端插件套件 30/29，i18n en 1648/1648，全量 7608/7573（docs 修复后 0 失败）。

**计划 A 第 1 步（Worker 托管骨架）已并入**：取 tip 的 `server/match/host/{index,proxy,entry,childHost,ipc}.js` 与 `shared/plugins/{scriptCheck,scriptLoad}.js`；`server/index.js` 创建 `createMatchHosts` 并传给会话栈、退出时 `hosts.close()`；`websocket.js` 把 `hosts` 交给 Lobby（lobby 早已有 `hosts.create` / `queuedRoom` / `serial` / `queueEvent` 路径）。
**当前是「装了但未通电」**：tip 的 host 需要更新版的 content-set API（`contents.get` / `dataBytes` / `set.scripts` / `set.offers`），我们的 P1c 版还没有；`index.js` 以 `typeof contents.get === 'function'` 为门，**不满足时 hosts 为 null，玩法插件房间仍按计划 B 在本进程跑**，不会回归。
验收：`host-ipc` 3/3；全量 **7612 / 7579 / 0 失败 / 33 跳过**，**golden 全匹配**，i18n 1651/1651，文档 34/34。
**下一步（A 第 2 步）**：把 `contentSets.js` 升级到 tip 版（`get` / `dataBytes` / `scripts` / `offers` / `bounds`），接通 hosts，跑 tip 的 `plugin-host` 测试（watchdog / OOM / 复核接管）。

**A 第 2 步试跑结论（2026-10-19，已回退）**：把 tip 的 `server/plugins/**` + `shared/plugins/**` + `schemas/**` + `server/sim/content/dsl/**` + `public/js/render/vfx/plugin{Format,Library,Player,Validate}.js` 整体取过来后，**服务端能正常启动**（`/healthz` / `/plugins/index.json` / `/cs/…` 全 200），说明 host 骨架 + tip 插件栈在运行时是自洽的。但 tip 的 `test/plugins/**`（与那套代码配套）大量失败：它同时依赖 tip 的 `docs/plugin-catalog.example.json`、`test/helpers/**`、studio/检查工具与**重新基线过的数据/夹具**。也就是说，**接通 host = 整套插件栈迁移**（代码 + 测试 + 夹具 + 文档 + studio），不是「改一个 contentSets」。
因此保持 `0f42bcc92` 的绿色状态（host 骨架在、门开着但未通电，玩法插件房间仍在本进程跑）。下一次要开**独立分支**做整套迁移：tip 插件代码 + 对应测试/夹具/文档 + 我们的五处补丁（内容插件美术走外观分支、`cs` 的 i18n 哈希、UI 意图前缀、房间主题、宿主门），再全量 + golden + 数据重基线。

**A 第 2 步整套迁移（WIP 分支 `plugin-stack-tip`，2026-10-19）**：

按上面的结论开了**独立分支** `plugin-stack-tip`（基线 `ours@d47f4d4c0`），一次性取 tip（`d905c146`）的整块：

| 路径 | 内容 |
|---|---|
| `server/plugins/**` | registry / identity / contentData / contentSet(s) / roomSets / policy / forgeImport / offers / kits / trusted / scripts … |
| `shared/plugins/**` | manifest / theme / notices / errors / surface / rules / catalog / sdk / sandbox / scriptCheck / scriptLoad … |
| `schemas/**` | 记录 / DSL / overlay / pack 等全部 JSON Schema |
| `server/sim/content/dsl/**` | DSL-lite 编译器（替换我们 P2 的同名模块） |
| `server/studio/**`、`shared/studio/**`、`public/studio/**` | studio 战斗沙箱（tip 插件测试的硬依赖：`templates/*` 反向 import `public/studio/js/gameplayModel.js`） |
| `tools/plugin.mjs`、`tools/assets/official-tables.mjs`、`plugins/**`、`docs/PLUGIN-*.md`、`docs/PLUGINS.md`、`docs/plugin-catalog.example.json` | 插件 CLI / 模板 / 文档示例 |
| `test/plugins/**`、`test/helpers/**` | tip 配套测试与夹具（host 测试的基准） |
| `public/js/render/vfx/plugin{Format,Library,Player,Validate}.js` | 特效借用所需的客户端模块 |

**已重放的本分支补丁**（都记在提交 `c2010b355` 里）：
1. 插件 `app` 范围 `>=0.3.0 <0.4.0` → `>=0.3.0 <0.5.0`（我们 0.4.0）：`test/helpers/contentFixtures.js`、`plugins/_template/{content,cosmetic}/plugin.json`、`plugins/README.md`、`docs/plugin-catalog.example.json`；
2. `shared/plugins/validate.js` 的 **自定义干员 stand-in 跳过**（`skipStandIn` 选项 + `backup.charId == null` 直接跳过）——8 名自造干员没有官方替身，否则整集校验误报 16 条；
3. `shared/constants.js` 补 8 个新拒绝码 + 对应 `ERR_TEXT`：`PLUGIN_SCRIPT_CONFLICT` / `PLUGIN_SCRIPT_OVERRIDE` / `PLUGIN_SCRIPT_CHECK` / `PLUGIN_SCRIPTS_DISABLED` / `PLUGIN_TRUST_PIN` / `PLUGIN_TRUST_PUBLIC` / `PLUGIN_CONSENT` / `PLUGIN_RULE_CONFLICT`（`errors.test.js` 要求码表、拒绝集合与文案三处一致）。

**验证（WIP 分支上）**：
- 服务端**正常启动**：`/healthz`、`/plugins/index.json`、`/cs/<cs16>/index.json` 全 200（tip 的 `contentSets` 带 `get` / `dataBytes`，`server/index.js` 里原来的 host 门自动满足）。
- `build-data --offline` 仍**不改 `data/`**。
- 插件测试子集（contentSet / contentSets / registry / manifest / catalog / surface / errors / rules / order / patch / records）**92 / 102 通过**（1 skip）。

**剩余 9 条 = 尚未接完的相邻特性，不是 host 本身的问题**：

| 失败测试 | 归属 / 要做什么 |
|---|---|
| `rules-only manifests load…`、`shopBias filters…`、`the isolated match host takes prep rules…`、`Forge behaviour becomes rules…`、`Forge omitted options…` | **W2 规则开关**：`shared/plugins/rules.js` 已取，但 `contentSets` / `roomSets` / `Match` / host 的 `prepRules` / `offers` 接线未做 |
| `STUDIO_ROUTES and the routes api() dispatches are the same set` | **studio HTTP 路由**：`server/http/routes.js` / `static.js` 还没有 `/studio` 端点 |
| `the document table and buildSurface are the same rows` | `docs/PLUGIN-API.md` 等文档表与 `buildSurface()` 不一致 |
| `checked-in schema equals the runtime schema…` | `schemas/records.schema.json` 需按运行时重生成 |
| `a MELEE compact form copies placeOnRanged onto the chess and the ?form` | 记录层的 `placeOnRanged` 紧凑形态（我们的数据 / 记录路径） |

**状态**：分支**只在本机**（`c2010b355`，未推送），**不合并**；`ours` 仍是 `d47f4d4c0`，全量 **7612 / 7579 / 0 失败 / 33 跳过**、golden 全匹配、i18n en 1651/1651、文档 34/34。

**明天从这里继续**（按顺序，每步跑对应测试）：
1. 接 **W2 规则**（`prepRules` 进内容集 / 房间 / `Match` / host，`shopBias`），解 5 条；
2. 接 **studio 路由**（`STUDIO_ROUTES` → `routes.js` / `static.js`），解 1 条；
3. 重生成 `schemas/records.schema.json` + 对齐 `PLUGIN-API` / `PLUGIN-GUIDE` 的表，解 2 条；
4. 补 `placeOnRanged` 的紧凑记录路径，解 1 条；
5. 跑 tip 的 `plugin-host`（watchdog / OOM / `SP_VERIFY=all`）与全量 `node --test`、`golden`、`eslint`、`i18n check en --strict`、文档门禁；
6. 若数据/夹具需要重基线：**先归因**（只回退本条 → 零差异）再单独提交重生成；
7. 全绿后合入 `ours`，按中继 → gitee → github 推送（**上线仍等 owner 明确许可**）。

**A/B 落实（2026-10-19，`plugin-stack-tip`）**：共享接线（`server/index.js`、`http/routes` / `static`、`shared/constants.js`、`package.json` 的 `ses` / `acorn`、`public/i18n/en.json`）已接；W2 规则 / offers、studio 路由、records schema、`placeOnRanged`、测试控制台的 `g.test` 与 consent 门、operator traits、脚本 / 受信任运行时均按上游原版接线，3 个 fork 补丁（app 范围、`skipStandIn`、8 个拒绝码）已重放。

**fork 适配（不取或改测试）**：
- 上游 7 个官方 `op-*` kit 已以 **`diy.officialPool`** 的双角色方式接入（同 charId：自造商店走 `chess_char_*` kit，官方自选走 `op-*` kit）；Forge 对这类干员的官方技能绑定改回官方 `op-*` kit，`diy.ownedPool` 仍为 65 人，详见 `docs/MATCHMAKING.md` §34.5。
- `loopCaps` 的 11 条 1e16 / loop-cap 用例 skip：本分支保留自己的 sim，不取上游 `textCount` / `textFinite` 的引擎改写。
- `operator-traits` 的 DIY 自造干员用例 skip：没有官方 backups 替身。
- Windows 无符号链接权限的安装 / Forge / 脚本用例 skip。
- 本机旧场景提取的 11 条 scene 用例 skip（`--scenes` 重抽后可跑）；`decode_rgbm` / 提取器版本断言按当前提取器修正。

**验收**：`test/plugins` **513 / 494 通过 / 19 跳过 / 0 失败**；`test/match` **860/860**；`test/ui` **1041 通过 / 7 跳过 / 0 失败**；golden **全匹配**；`build-data --offline` 不改 `data/`；完整 `npm run ci` **全部通过**（test / smoke / lint / imports / typecheck）。


**官方 0.3.1 自选池与自造干员兼容（2026-10-19）**：`data/backups.json` 增加 `diy.officialPool`（7 个同 charId 的自造商店干员），官方 `op-*` kit 进入 `OPERATOR_KIT_FILES`；自造 `chess_char_*` kit 与官方 `op-*` kit 按 key 分离，互不覆盖。`diy.ownedPool` 仍为 65 人，`diyPool` 5/6 阶变为 87/81。详见 `docs/MATCHMAKING.md` §34.5。

**0.3.1 / 0.3.2 全量追平收尾（2026-10-19，`plugin-stack-tip`）**：#670、#675 / #677、isomerpoi 的 7 个 UI PR、#680 / #684 / #658 / #663 / #700 已完成；本轮补上官方特效 root / 朝向 / 持续区域 / 报告特效 / 余 S3 火墙、统计 `withModded` 开关、0.3.2 的 setup / local-extract 修复，以及插件干员官方美术的发现、提取与本地合并。全量 CI **8181 / 8145 通过 / 0 失败**。0.3.1 / 0.3.2 的版本元数据仍不取（本分支保持 0.4.0），§0 的 never-merge 项继续不取。

**上游复查（2026-10-20）**：`origin/master` 从 `d905c146` 前进到 **`c9d804f47`**（8 个提交，0.3.2 的 Windows / CI 修复：#728、#739、#743、#744 及三个测试提交）。逐条核对后**全部已在本分支**：`ce0aff59c` 即 #728（`test/setup-assets.test.js` 73 行同款、`tools/setup.mjs` 的 `!st.isFile() || !st.size`）；local-extract 的 `PY` 回退与 `replace('\\\\','/')`、`fx.py` 的 Python 3.8 `.format`、operator-traits 的 `fileURLToPath`、skins 的路径分隔（我们使用 `replaceAll('\\','/')`）都已适配。**master 无需再取**。

`origin/dev` 领先 **34 个提交**（0.3.2 预发布），17 个与本地不等价。**本轮已取 3 个**：

| 上游 | 内容 | 本地提交 |
|---|---|---|
| `ea2548c4b` + `9e57431a` + `38a1eb84` | #561 战略选人时可查看本局敌人信息（`ui/matchEnemies.js`，briefing / matchInfo 共用） | `1c55157a7` |
| `a26ffab3f` | #782 野鬃 S2 把身后的敌人径向推开（`PUSH_TILES_EFFECT`，约 0.09 格 @ weight 1） | `1b58cdd7b` + golden `e6aafeeff`（归因：只回退该改动 → 零差异）+ 注释 `c2f91f2a9` |
| `60d182c3d` | 7 组技能剪辑改播普通攻击（德克萨斯 S1/S2、伺夜 S1/S2、归溟幽灵鲨 S1、焰影苇草 S2、耀骑士临光 S2） | `c38adb532`：只取 `skillAttack.js` 的映射与 `skill-attack-mode.test.js` 的一处更新；新测试改为**角色选择**断言（不依赖 0.3.2 的 `spine.js` 攻击序列重构） |

**不取（owner 决定，2026-10-20）**：

| 上游 | 内容 | 原因 |
|---|---|---|
| `77b91081c` | picture-only outfits 可穿戴（37 个文件） | **完全没必要**：Spine 模型制作门槛不高，外观插件应当带模型；本分支的 274 套官方时装也全部有模型。取下只会增加 20 多个 UI 接触点，收益为零 |

**暂不合并（owner 决定，2026-10-20）**：

| 上游 | 内容 | 原因 |
|---|---|---|
| `4908a73b2` / `ba3f86bd8` / `868cd6e07` | 第三方 AI / 外部顾问模式 | **暂不合并**：不准备投入额外费用强化 AI，短期用不上。协议、传输、知识包、回退与运营台方案已评估并记录，将来需要时按「顾问版 MVP」再做（见本轮讨论） |

**暂缓**（记录原因，未整支合并）：

| 上游 | 内容 | 原因 |
|---|---|---|
| `84fbd1cb9` | 盟约剩余时间（默认关） | settings / i18n / detailPanel 冲突，收益小 |
| `ca185d064` | #725 素材下载计数 | 依赖 #628 的整包下载（§0 黑名单），本分支没有该功能 |

验收：`npm test` **8231 / 8189 通过 / 0 失败 / 42 跳过**；golden 全匹配。`check-upstream.mjs` 的远端名是 `origin`（不是默认的 `upstream`），用 `node tools/check-upstream.mjs --no-fetch --upstream origin`。

---

## 16. dev 2026-11-04 A 批：缇缇封护 / 起手朝向 / 同 id 道具 / 移动清损伤（2026-11-04）

上游 `upstream/dev` 在 `17155c3cb` → `47ffc2615` 之间新增 72 个提交，triage 见
[`UPSTREAM-DEV-TRIAGE.md`](UPSTREAM-DEV-TRIAGE.md) §9。本批取其中 A 的全部六项：

| 项 | 上游 | 我们的提交 | 内容 | 验收 |
|---|---|---|---|---|
| **A2** #906 | `8668a9cd2` | `69246801b` | 缇缇 S2「封护」同生命比例时改判给**最后部署**的干员（`b.deploySeq - a.deploySeq`，与引星棘刺 S1 同口径） | `test/content/kits_alt_t5.test.js` 62 pass |
| **A6** #869 | `dba4d1bea` | `68db3d913` | 敌人**起手就面向目标**（`UnitView._faceAttack`, `windUp(lead, kind, target)`；纯显示） | `test/render/windup-facing.test.js` |
| **A1** #902 | `4505fb6f0` | `18fbf37b4` | 同一干员身上**第二件同 id 道具也生效**（每份拷贝独立 `item:<id>#n`；借出的仍 `@lend`） | `test/content/items.test.js`（双源石溶剂 / 双维式重锤） |
| **A3** #903 | `7da8ff209` | `b7c97e050` | **【移动】按真实再部署**：清空五种元素计量并移除元素爆发的锁定；其他 buff 保留（DESIGN §22.3） | `test/sim/feedback3-ulpia-move.test.js` |
| **A4** #903 | `fbc83fd7a` | `522503bcf` | 乌尔比安 S3 的**【移动】必定执行**：锚点落自身格、或落点及后一格都不可部署时就地完成（仍算一次再部署；无标记 → 无【返回】） | `test/sim/feedback3-ulpia-move.test.js`（挡怪 / 无合法落点两例） |
| **A5** #904 | `8540e5699` + `aa471815c` | 本节 | **持续施法只冻结行走**：`ai.js` 从 `ab:channel` 读取（不是 `noMove`），路线 WAIT / 传送 / 离场 / 恐惧照常；沉默、眩晕（含冻结 / 沉睡 / 浮空）或目标倒下结束引导，**冷却从结束起算**（狂欢乐手 10 s 短于 10.5 s 引导） | `test/content/enemies_bosses.test.js` 280 pass（引导 / 打断 / 恐惧 / 两种施法者各一例） |

**golden 归因**：只回退本批代码 → 存档零差异（A1/A2/A3/A6 与 A4 各验一次；A5 再单独验一次）；
实际变化：A2/A3 → `roster-038`、`fields` 的 `boss-boss_3-solo` / `hidden-boss_9-solo`（`f4b6757c1`）；
A4 → `roster` / `bonds` / `fields` 各若干（`a115c672c`）；A5 → `roster-010/018/023/043`、
`bond-investShip-high`、`solo-HARD-9-boosted`、`diy-038/058/074`（`94a242336`）。

---

## 17. dev 2026-11-04 B 批：终局卖备战席换伤害道具（上游 B4 `bfd2a9209`，2026-11-04）

上游在终极（Final Assault）备战做了「最后一阵」的经济收尾：排练后的阵容定下后，备战席不再战斗、留下的资金在备战结束
时作废，于是**卖掉备战席 → 刷新买伤害道具 → 给收益最高的干员**。我们移植了它，并把估值做成纯函数（triage §9.2 的 B2）：

| 项 | 上游 | 我们的提交 | 内容 | 验收 |
|---|---|---|---|---|
| **B2**（fa-items 部分） | `bfd2a9209` | `server/match/bot.js`（`faItemMods` / `faItemTarget`） | 从道具 buff 的 `bbStr.key` 读**战斗真正读的键**：`attr_common_global_buff` 的 atk / attack_speed、`magic_penetrate_global_buff`、双模机械臂的弱点伤害、`COUNTING` 的 attack_speed 叠到 `max_buff_cnt`（有限加速器）；条件型效果不计，`periodic_damage`（源石溶剂）直接排除 | `test/match/fa-items.test.js` |
| **B4** | `bfd2a9209` | `feat(bot)` 提交 | boss 排练按 **piece uid** 记每个干员对领袖的伤害 → 布局落板后卖席（保留：手牌计数盟约成员 / 带道具的棋子 / 有循环特质的棋子）→ 刷新买 `faItemMods` 命中的道具，装备给「排练队长伤害 × 相对 DPS 提升」最高者；提前拿到的伤害道具等到布局后再装；`坎诺特` 留利息（`fundsReserve`）；满手不买不刷；AI 托管 / 有 advisor plan 的席位不参与 | `test/match/fa-items.test.js` 5 pass |

**golden 归因**：只回退 `server/match/bot.js` 的这批改动 → 存档零差异（已验证）；实际变化 = `matches.json`
14 个场景（`29cd7327e`）。`test/match/bosshp.test.js` 的「双方都开奥术」种子表因此顺延到加 6（商店随机流被终局刷新移动）。
（2026-11-21：该种子表已去掉——这条用例改为直接构造双人 boss field 的前置条件，见 `bosshp.test.js` 的注释。）

**未做**：B2 的 `band-strength` 一张表是上游 bot 的 80 局实测，我们的 bot 已分叉，照抄无意义；它只服务 B3（终极按
bot 强度给乐队加权）。**owner 2026-11-04 决定 B3 暂时不合**，等以后用自己的 bot 重新实测再议。

---

## 18. 上游新干员的设计借鉴（2026-11-04，自研实现）

不是 cherry-pick：上游 2026-11 的新干员（冻河 `4ccab83dd`、国度 `4cd22a655`、塔露拉 `b61ef3697` 及其后续修正）我们
11-01 已有简化移植；这一轮把她们背后的**六个设计模式**抽成我们自己的引擎/内容原语，按我们的结构实现（数值与触发细节
以我们的数据与引擎为准）：

| # | 设计（上游做法） | 我们的实现 | 测试 |
|---|---|---|---|
| 1 | 触发型效果**一个 (来源, 种类) 一份**，不同种类/不同施法者共存，可转移 | `server/sim/battle/triggers.js`：`data.kind` 入 key，`refresh:'independent'` 允许同 key 多实例；`ownerTrigger/consumeTrigger/transferTrigger` 带 kind；佩德罗改用 `triggerOf(target, unit, 'pedro:s1')` | `test/sim/borrowed-designs.test.js` 第 1 条 |
| 2 | **施法窗口**：目标技能“可开启”时，其 MANUAL 技能按 AUTO 处理（无 3 s 操作冷却） | `constants.CAST_AUTO_BUFF` + `skills.js _opCooling`；`kits/shared/castWindow.js`；冻河 S2 的 `canOpen`（SP 满 + 能行动 + 未沉默 + 有敌人或可治疗目标） | 同上第 3、4 条 |
| 3 | **离场快照**：离场时缓存攻击力/场，击倒延迟 0.7 s、撤退立即结算 | `kits/shared/leave.js`（`kill` 阶段捕获，`death` 结算；计时器不归离场单位所有）；国度 T2 接入 | 同上第 6 条 |
| 4 | **弹道记录**：出手时决定这一发做什么，命中时按记录结算 | `attack` 事件带 `attackId`；`kits/shared/shotRecord.js`；冻河 T2 改为发射时消耗强化、命中时取记录（并修掉原先 `onHitOn` 误用——它监听的是“打在她身上”而不是“她打出”） | 同上第 5、9 条 |
| 5 | **场（domain）**：按格子的区域，多个施法者共用并集，离开即消失 | `server/sim/battle/domains.js`（`setDomain/domainTiles/domainHas/unitOnDomain`，死后惰性清理）；国度 T1/T2/S1/S2/S3 全部改为读并集 | 同上第 2 条 |
| 6 | **伤判守卫**：触发技能的那一次伤害在闪避/庇护之前结算，当次不吃新护盾 | `DamageInfo.guarded`（一次性标记）；塔露拉 S2 的 `hit` 钩子按 `damage_remaining_scale` 降低触发实例，技能仍由 TAKE_DAMAGE 在 `damaged` 阶段开启 | 同上第 8 条 |

**为何没有照抄数值/客户端**：三个干员的数值本来就在我们的 `data/`（11-01 已入库）；上游的强度表/版本化模块属于它们
的数据体系，不适用。这一轮只借“结构”，没有引入新的美术资源。

**golden 归因**：只回退这一批代码 → 存档零差异（已验证）；实际变化 = `diy` 4 个场景（冻河/国度/塔露拉的 DIY 阵容），
语料 `f7e68fc9f`。

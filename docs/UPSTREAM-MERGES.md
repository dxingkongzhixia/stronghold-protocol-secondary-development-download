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
  `merge <merge@local>` (this checkout, branch `prts-plugin`; historically `ours`). The upstream object database is
  present in the repository even when a commit is unreachable from a ref, so an upstream hash can be inspected with
  `git show <hash>`.
- This checkout is the single source of truth; there is no second tree (the old `_merge-scratch` store retired on
  2026-12-11). See [`docs/OUR-FEATURES.md`](OUR-FEATURES.md) §6.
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
- 3. 0.3.0 — our own feature release (feature-complete 2026-10-08/09; released 2026-10-14, not upstream)
- 4. feedback7 — the R22 batch (2026-10-09/10)
- 5. Group A — the post-0.3.0 upstream combat fixes (2026-10-09/10)
- 6. Group C — the R23 stream (2026-10-10)
- 7. Pending: the displacement-slide + 失衡 port (`port-r22-slide`)
- 8. 0.2.3 PWA install icons + manifest (mint rook) — the 添加到桌面 button's missing half (2026-10-11)
- 9. 0.2.5 official battlefield scenes on the 3D board (2026-10-12)
- 10. 0.2.5 — the 驭械术师 funnel/drone hit fixes (upstream `e0f37718` / `a451ddcf`, ported) (2026-10-12)
- 11. v0.2.6 — the **whole-branch** merge (2026-10-14)
- 12. v0.3.0 分批并入计划
- 官方特效：待修清单（2026-10-16 夜，owner 报障 → 交下一会话）
- 13. v0.3.0 / v0.3.1 续并准备（2026-10-17）
- 14. 0.3.2 战斗修正批 A（2026-10-27）
- 15. 魔王的「微尘」光环（#576，2026-10-27）
- 16. dev 2026-11-04 A 批：缇缇封护 / 起手朝向 / 同 id 道具 / 移动清损伤（2026-11-04）
- 17. dev 2026-11-04 B 批：终局卖备战席换伤害道具（上游 B4 `bfd2a9209`，2026-11-04）
- 18. 上游新干员的设计借鉴（2026-11-04，自研实现）
- 19. 2026-11-23 — round 84 移植评估与分批计划（owner 决策：按功能对齐）
- 附录：How to add the next batch to this log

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
| **最近的同盟 (recent-alliance chips)** | our own removed feature | We removed it (commit `6d27d583`, 2026-10-07) and it must not come back. **2026-11-07 审核：代码与测试仍无命中**（`public/js` / `shared` / `server` / `test` 干净）。4 个语言包曾在 v0.2.6 整支合并（`aec85c5d69`）时带回 **2 条死 msgid**（`最近的同盟`、`填入密钥（不会直接加入）`），**已于 2026-11-07 删除**；`向同伴索取 {ROOM_CODE_LEN} 位同盟密钥…` 已被新的 hub 大厅重新使用，**保留**。Self-check: `grep -rn "recentRooms\|rememberRoom" public shared server` 应为空（`test/versions/versions-never-merge.test.js` 的守卫文本除外）。 |
| **Upstream 克莱门莎 (Clementia)** | `2e122873` *0.2.3: add Clementia and Shu/Ulpianus modules (#437)*, `0b0ce4fb` *Update expanded roster checks and register Clementia impact visuals*, `ba5b998a` *0.2.3: Clementia S2 releases a dead, hidden, uncarriable or pathless rider at once* | **We keep OUR `char_4231_clemnt`** (the self-made 6★ 本源近卫, `docs/MATCHMAKING.md` §37, `CUSTOM_CHESS`). Upstream's Clementia is a different, official-data operator; taking its kit wholesale would collide with ours. The official-data role is separately allowed in `diy.officialPool` (`char_4231_clemnt`, `op-clemnt.js`), see §11. |
| **R21P 满潜 / R22-LOADOUT (per-operator 潜能 / 练度)** — **SUPERSEDED 2026-10-14; default changed 2026-10-15** | `806a0477` / merge `b05845f5` (R21P: 潜能 6); `7e09c63d`, `ec0a2fc6`, `96d9441f`, `7a0937e3`, `519f04e2`, `dc336f24`, `8e2b981e`, `4f8f5d2a`, `9f36db32`, `4d63e9d5`, `66297106` (R22-LOADOUT); **re-introduced by the whole-branch v0.2.6 merge** (§11) | **Owner's decision 2026-10-14: the fork now KEEPS the 潜能 / 练度 subsystem.** The v0.2.6 whole-branch merge re-introduced it and reverting it back out would have cost more than adapting, so the fork adapted instead. **The runtime default is 潜能 1 / 未精英化 since 2026-10-15** (owner: 「所有干员的默认潜能 1 / 未精英化」 — the official baseline for an operator the player does not own; 满潜 (潜能 6) / 精英2 Lv.60 was the default 2026-10-08 → 2026-10-15; the data itself is still BUILT at full potential). **This row no longer means "never merge"** — it now means **do not revert the feature back out**, and the earlier R21P / R22 exclusion (owner, 2026-10-08) is withdrawn. Self-check: `shared/potential.js`, `public/js/ui/loadoutModel.js` and `public/js/screens/cultivation.js` exist and the loadout / potential tests pass (`test/data/full-potential.test.js`, `test/match/loadout.test.js`, `test/match/potential.test.js`, `test/ui/potential-ui.test.js`, `test/ui/loadout.test.js`). |
| **设置 → 问题反馈 / DIAGNOSTICS (copy local diagnostics)** — **不再是黑名单项（owner 2026-11-07 决定保留）** | upstream `3f884412` (our R22 port `2ef6339b`, §4) — the settings section that copies local diagnostics for a GitHub issue | 曾在 `60e9eab8`（2026-10-11）下架；2026-10-14 的 v0.2.6 整支合并（`aec85c5d69`）把它带了回来。**owner 2026-11-07 决定保留**，它与「bug提交」分工不同：bug提交 把结构化报告写进 SQLite / 管理页，诊断信息把本机错误日志与设备信息复制到剪贴板、贴进 GitHub issue。**后续合并不得再把它删掉。** 自检（反向）：`grep -n "ISSUES_URL\|set-diag" public/js/ui/settings.js` 应有命中（`<${DiagSection} />` 就在动作行里渲染）。 |
| **上游的 设置 按钮位置 (top-bar placement)** | upstream `911e4bff` (`a9a1592a`) — the 设置 button of the lobby / room top bar, placed left of 玩法说明 (#238) | **We move 设置 next to the 档案 account chip** instead (the top bar's right-hand group; in the room, beside the invite key). Upstream's middle placement must not be restored by a later merge. |
| **上游道具牌库把「白给装备」也卡库存 (`6bfc08270c`)** | upstream `6bfc08270c` *0.2.4-dev: round-29 community fixes and the official shared card pool* — `server/match/player/acquire.js` `acquireItem` adds `if (!this.m.itemPool.canGain(itemId)) { … '装备库存不足，未获得该装备'; return null; }` with **no `requirePool` escape**, and `server/match/effectsMeta.js` `grantItem` forwards only `source` / `toTemp` / `deferMerge`, so the `requirePool: false` the callers already pass (`server/sim/content/bands/meta.js` 变形者集群 R5/10/15; `server/sim/content/garrisons/meta.js` `H.SERVER_GAIN_EQUIP` — 缪尔赛思's `<获得时>` `garrison_76_a/b`) is dropped; GitHub issue **#488** (saltwmc, 2026-10-11): the trait and the strategy stop paying 变形同构体 once the 3-copy item stock is out (投资人 ×2 exhausts it sooner). | **A `<获得时>` / strategy grant is not a shop purchase — the official text has no stock premise.** Our `acquireItem` does **not** refuse a grant on stock: the only `canGain` gate is `if (this.m.test === true …)` (a test-only warning), and the shortage is merely recorded (`pool.owe`) for the displayed-item accounting — so 缪尔赛思's trait and 变形者集群 pay 变形同构体 every time (the trait's total can pass the upstream cap 3). The `requirePool` flag is now **forwarded**: `effectsMeta.grantItem` passes `requirePool: opts.requirePool !== false` into `acquireItem`, and the trait / strategy grants (`server/match/builtinMeta.js`, 3 call sites) pass `requirePool: false`. If the shared card pool is ever merged in, this forwarding is what keeps the grants un-gated. Self-check: `grep -n "canGain" server/match/player/acquire.js` ⇒ 4 hits; the only refusal gate is inside `if (this.m.test === true …)`; `grep -rn "requirePool" server/match` ⇒ `grantItem` forwards it and `builtinMeta.js` passes `false`; `node --test test/content/garrisons_meta.test.js` (#488). Mirrored in [`docs/MATCHMAKING.md`](MATCHMAKING.md) §39.2. |
| **上游把「满潜 6 / 精英2 Lv60」当默认值** | `shared/potential.js` 的 `POTENTIAL_DEFAULT` / `CULTIVATE_DEFAULT`（主线 R21P / R22-LOADOUT 的一部分；v0.2.6 整支合并 `aec85c5d` 曾带入） | **Owner 2026-10-15**: the fork's DEFAULT is **潜能 1 / 未精英化** — the official baseline for an operator the player does not own ([`docs/MATCHMAKING.md`](MATCHMAKING.md) §45). Keeping 满潜 / 满练度 made every owned operator **15–17 % stronger** in ATK (+10 % DEF / HP, −2 cost, −4 s redeploy) than that baseline — 「敌人变脆」. A merge must not restore a full-potential default; the per-operator 干员调配 setting still raises both. Self-check: `grep -n 'POTENTIAL_DEFAULT = ' shared/potential.js` ⇒ `POTENTIAL_MIN`; `grep -n 'CULTIVATE_DEFAULT = ' shared/potential.js` ⇒ `0`; `shared/loadoutRecord.js` must not return the raw record for a DEFAULT loadout (only 潜能 6 skips the composition) |
| **上游对 3D 战场的实现（board3d：光照 rig / 材质层 / 高台）** | upstream `public/js/render/board3d/{scene,materials,load}.js`（v0.3.0：一个全战场共用的 `LIGHTING` 常量、trap 高台的官方模型、材质层重写） | **实现方式不同，本分支保留自己的**：按战场分级的 `theme.js`（exposure / ambient / sun / tint / 可选 `gain`）+ apron（环绕沙地）+ 地面/道具拆分 `splitSceneProps`；高台（platforms）我们**故意关闭**（不做平面假模型）。因此 `public/js/render/board3d/` **整块归本分支所有**：上游在其中的新提交**不整块合并**，需要时**手工移植**（如 `#569` 那次的设备板修复） |
| **上游的敌人 / 领袖数值层（`gamedata.enemyScale` / `waves.js` / `bossRounds.js`）** | upstream `server/match/gamedata.js` `enemyScale(r)` = 纯 PRTS 表、`bossHpMul()` = 1；`server/match/waves.js` 的 boss / part spawn 与 `server/match/match/bossRounds.js` 的 boss field flags 都直接用同一个 scale | **Owner 2026-10-16**：本分支在官方表**之上**刻意加了一层难度（敌人第 5 回合起 生命 / 攻击 ×1.3；领袖 血池 ×1.4 + 攻击 / 防御 / 法抗 ×1.4，部件与战中召唤物同档；8 个正式模式，入门协议不动），见 [`docs/MATCHMAKING.md`](MATCHMAKING.md) §47 / [`docs/BALANCE.md`](BALANCE.md) §8。上游这几个文件在合并时**会抹掉这一层**，一律以我们为准（`data/tuning.json` 的 `boost` 块是唯一真相，改数值只改它）。Self-check: `grep -n 'enemyBoost\|bossBoost\|bossEnemyScale' server/match/gamedata.js`（三处都在）；`node tools/balance.mjs --mode multi --difficulty HARD --boss-only` 的池子应含 ×1.4；`node --test test/match/boost.test.js` |
| **上游的多语言配音（英语 / 韩语 / 本土语言，`8eb7f701` + `d93d6d30`）** | upstream `public/js/audio.js` 的语音语言表、`public/js/ui/settings.js` 与 `public/js/audio.js` 的选项、以及 `data/assets.json` 的 `audio.voiceEn`（182 名）/ `audio.voiceKr`（182）/ `audio.voiceNative` 三套清单 | **Owner 2026-10-16：「配音只保留日语和中文，其他的不要了」** —— 本分支只提供 **中文 / 日本語** 两套（日语默认，见 [`docs/OUR-FEATURES.md`](OUR-FEATURES.md) 「The Japanese voice dub」）。上游那三套配音**不合并**（素材也不上中继）。Self-check: `grep -c "voiceEn\|voiceKr\|voiceNative" public/js/audio.js data/assets.json` 两处都应为 0；`data/assets.json` 的 `audio` 只有 `voice` / `voiceJp` |
| **上游的部署时自动收起 + 镜头拉近（PR #646 / GitHub #602）** | upstream `fafa23b5` + `a374a1c3` + `fc241089`（我们批次 2 的 `f29d0333`）：`public/js/ui/gameLogic/camera.js` 的 `deployFoldsShop`、`public/js/screens/game.js` 的 `deployFold` / `barCollapsed` 与镜头 effect 的 `if (deployFold)` 分支、`public/js/render/app/tune.js` 的 `FOLD_CAMERA_MS` 拾取飞行 | **Owner 2026-10-17：「去打boss前界面部署有个缩放的功能…去掉」。** 拿起棋子 / 打开方向轮盘时**不再**自动收起商店、也不再移镜头 —— 收起/展开只由玩家自己点（`foldCamera` 的常规路径保留）。批次 2 的**敌方 pen** 与**每帧重判拖拽**不属于缩放，保留。Self-check: `grep -rn "deployFoldsShop\|deployFold" public` 必须为空（`test/versions/versions-never-merge.test.js` / `test/ui/issue5-fold-camera.test.js` 的守卫文本除外）；`game.js` 里 `const shopFolded = showShop && (pen ? penRef.current.collapsed : collapsed);`、镜头 effect 只有 `foldCamera` 一条路径 |
| **上游的标题页「下载完整素材 / 导入素材包」（PR #628）** | upstream `aa8d4fc1`（标题页「下载完整素材」）+ `a196abd2`（并入「完整素材下载」与**本地素材包导入**：按服务端清单做哈希校验、存 Cache Storage、只对带内容哈希的 URL 由 Service Worker 供给）+ `ae916ca2`（`导入素材包` 与 `下载完整素材` 并列，`package.mjs --assets`）；代码 `public/js/assetDownload.js`、`public/js/assetPack.js`（749 行）、`public/js/ui/assetDownload.js`、标题页的两个按钮、i18n 文案与 `tools/package.mjs --assets` | **Owner 2026-10-17：不采纳。** 我们的素材链已经是「**自有中继 → CDN 镜像 → 游戏服务器兜底**」（客户端按实测速度选源，SW / IndexedDB 缓存），**不需要玩家额外提供资源**；再加一条「下载一份完整素材 / 导入素材包」只会多一条要解释、要校验、要维护的分发路径，并与我们自己的缓存层重叠。Self-check: `grep -rn --exclude=check-upstream.mjs "assetPack\|assetDownload\|下载完整素材\|导入素材包" public/js public/i18n server tools` 必须为空（`public/js/assetCache.js` 是**我们自己的**缓存层，不在此列） |

> **给上游的 PR 分支是中间产物，不进本分支。** 把本分支的优势提给主线时，是在一个**基于主线**的临时分支上重做的（如 `board3d-lighting`，即 PR `sganggs/Stronghold-Protocol#658`）：它**只用于向上游提交**，**不要合并进我们自己的 `master`** —— 它按上游的实现方式裁剪过，与我们这边的实现不同（见上表 board3d 行）。

> **2026-11-23 — round-84 port decisions (owner).** Two §0 waivers, each limited to its own port:
> 1. **盐坨子炮（salt cannon）**：该移植可以恢复上游 `public/js/render/board3d/scene.js` 的实现（炮台场景道具/光照）；
>    其余 board3d 改动仍不整块合并，board3d 仍归本分支所有。
> 2. **时装自带语音（outfit voice lines）**：只移植「一件时装可以带自己的语音」这一功能；语音语言仍只有
>    **中文 / 日本語**，上面「上游的多语言配音」一行不重新打开。


The §22 blacklist probes are in [`docs/OUR-FEATURES.md`](OUR-FEATURES.md) §5; use them after every merge; the `requirePool` probe matches the current tree.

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
[`docs/OUR-FEATURES.md`](OUR-FEATURES.md) §8 lists the statistics files; the account system is in [`docs/MATCHMAKING.md`](MATCHMAKING.md) §2 and `docs/DEVELOPMENT.md` §13.

**账号（服务端）。** 本分支在主线之外引入了一套**服务端账号体系**：`server/auth.js`（`AuthService`）+
`server/db.mjs`（`node:sqlite`，`var/accounts.db`），提供**登录 / 注册、角色与权限、会话令牌、账号与游客的区分**；
野排等需要身份的功能**以账号为前提**（主线是纯本机、无账号的）。

**对局统计（服务端）。** 并把**对局统计从浏览器本地迁移到服务端**：

- 每次本地玩家参与的对局结束后，客户端把一条**已规范化**的记录经 `stats.submit` 提交；该记录**沿用主线的
  `normalizeRecord` schema，不改字段**（`shared/stats.js`）。
- 服务端写入新增的 `match_stats` 表（`server/db.mjs`，`user_version 5`，索引 `(account_id|guest_id, ended_at DESC, id DESC)`）。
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
  `0.4.N`）。标题页顶部横幅显示**最新一条**公告；`知道了` 关闭后把该条目的 id 写进 `loadPref`/`savePref`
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
  Edge 112 起不再要求），上游的 `public/js/pwa.js` 后来随整支并入（`public/js/ui/device.js` 导入 `pwaInstall`）；我们此前已有 `public/js/ui/install.js`；本分支后来
  （0.4.0）为**可选的美术资源缓存**才注册 `public/sw.js`（见 [`docs/OUR-FEATURES.md`](OUR-FEATURES.md) §10），
  与安装无关。文件：`public/js/ui/install.js`。

**不要把**这三处 UI 与上游的**资源预载（PRELOAD）**混为一谈：后者（`res-pill` / 「预载资源管理」/ ZIP 导入导出，
依赖 Service Worker + Cache Storage）**不属于本分支**；我们自己的 `public/js/preload.js` 只是**启动时的图片预热**，
与它无关。（上游 0.2.3 的 manifest / `public/icons/` 现在已合并，见 §8。）

---


## 分册 / Parts

> 本页保留导言与 §0（若有）；正文按章节分册，编号不变，引用仍写作 `UPSTREAM-MERGES §N`。

| 章节 | 文件 |
|---|---|
| §1 · §2 · §3 | [part-01-s1-s3.md](upstream-merges/part-01-s1-s3.md) |
| §4 · §5 · §6 | [part-02-s4-s6.md](upstream-merges/part-02-s4-s6.md) |
| §7 · §8 · §9 | [part-03-s7-s9.md](upstream-merges/part-03-s7-s9.md) |
| §10 · §11 | [part-04-s10-s11.md](upstream-merges/part-04-s10-s11.md) |
| §12 · §13 · §14 · §15 | [part-05-s12-s15.md](upstream-merges/part-05-s12-s15.md) |
| §16 · §17 · §18 · §19 | [part-06-s16-s19.md](upstream-merges/part-06-s16-s19.md) |

## How to add the next batch to this log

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

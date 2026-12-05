# 任务记录：规程主动盟约拖动 + 顶栏视觉（2026-12-04 暂停 → 12-05 已实现）

<!-- doc: role=plan status=plan -->

> 状态：**已实现并通过回归；已 stage，未 commit / 未 push / 未部署**（部署需 owner 同意）。
> 版本隔离是硬规则：默认盟约（`act2autochess`，`covenant`）不得因本功能改动数据、golden 或行为；
> 主动盟约只属于规程（`act3autochess@V3_1` / `@V3_1_1`，`regulation`）。见
> [`UPSTREAM-REGULATION.md`](../UPSTREAM-REGULATION.md) §0.1。

## 12-05 更新（本轮结果）

- **拖动已浏览器实测**：规程 V3_1_1、`大嘴莫布 · 全场聚焦`（COMMON_CHESS、cost 1）。
  拖动出现橙色 chevron 箭头；有效目标薄荷高亮；悬停目标格橙色；松手命中后技能生效，按钮变为 `×0` 并禁用。
- **顶栏已移植**：`ui/prefab/hud.js` + `themes/ac_n_initial` / `ac_n_iron` + `shared/uiTheme.js` 的
  `OFFICIAL_THEMES`；`ui/hud.js TopBar` 在盟约与规程共用，`group_hud` 用 `0.9×` 比例（约 459×61px @1920，
  接近按钮高度），顶部盟约条下移到 .9rem。休整期 / 战斗期分别显示官方 resting / battle 状态。
- **版本隔离**：`game.js` 的 `BandSkill` 渲染额外加 `versionById(pub?.version)?.family === 'regulation'` 守卫。
- **新增测试**：`test/ui/band-aim.test.js`（aimPath / insidePoly）、`test/ui/official-theme.test.js`
  （officialThemeById / officialAssetUrl，含 `/assets/~<hash>/…` 路径）+ `test/ui/band-skill.test.js` 的
  默认盟约 0 ACTIVE、V3_1 25、V3_1_1 26 与 family 断言。
- **回归**：`npm run test:fast` 183/183；`npm test` 9732 tests / 9646 pass / 0 fail / 86 skipped；
  `npm run test:golden` 16/16；`npx eslint .` 0 error；`npm run typecheck`、`npm run check:imports` 通过；
  docs 测试通过。`tools/build-data.mjs --offline` 因本机缺 `excel/activity_table.json` 缓存而无法运行
  （环境既有问题，golden 已单独通过）。
- **部署注意**：客户端读的是 git-ignored 的 `data/local-assets.json`（`server/http/assetViews.js`），
  本机这份已加入 `themes/ac_n_initial` / `ac_n_iron`；部署时必须连同它一起复制，或按 DEPLOY/AI-WORKFLOW
  从本地客户端重新生成，否则 `/data/local-assets.json` 里没有主题组，顶栏会回退到手绘版本。
- **提交范围（已 stage）**：`ui/bandAim.js`、`ui/bandSkill.js`、`ui/hud.js`、`ui/prefab/hud.js`、
  `screens/game.js`、`game.css`、`shared/uiTheme.js`、`public/i18n/{en,ja,ko,zh-TW}.json`、
  `data/local-assets.committed.json`、`public/assets/local/themes/*`、三个测试、本记录、`docs/TEST-INVENTORY.md`。
- **下一步**：本地 commit `6f8c87981` + 编码修复 `d455f1313`（已完成）；push / 部署需 owner 确认后再做
  （`tools/push-assets-relay.mjs` → `tools/push-gitee.mjs` → 静态部署）。
  上线后再用默认盟约与规程各开一局确认顶栏共享、默认盟约没有 `BandSkill`。

## 0. 一句话目标

1. **主动盟约**：保留我们已有的官方 `bandSkill`（`shared/bandSkill.js` + `g.bandSkill` + `ui/bandSkill.js`），
   只把主线的**拖拽箭头 / 悬停橙色目标 / 拖到目标激活**交互移植过来（纯客户端，不换服务端）。
2. **顶栏**：改成主线那套官方 prefab HUD 的**视觉/模式**，但**高度和占地保持现在的**；盟约与规程**共用**同一套顶栏。

## 1. 当前工作区（未提交）

运行树 / 仓库：`D:\DOTK\stronghold-protocol-secondary-development-download`（单树，`.git` 在根，分支 `master`）。
主线只读参考：`D:\DOTK\Stronghold-Protocol`。

```text
 M public/css/screens/game.css
 M public/js/screens/game.js
 M public/js/ui/bandSkill.js
?? public/js/ui/bandAim.js
```

- 初次 `git status` 还会看到这份记录本身 `docs/research/2026-12-04-band-drag-and-topbar.md`（新增）。
- 只做过 `npx eslint`（0 error，4 个既有 warning）与 `npm run typecheck`（通过）。
- **尚未浏览器实测**，尚未跑 `test:fast` / render / `npm test`，尚未 commit/push/deploy。

### 1.1 已写的代码

- `public/js/ui/bandAim.js`（新）
  - `AIM_STEP`、`aimPath(sx,sy,tx,ty)`：从按钮中心到指针的二次曲线，上拱，最多 160px，间距 26px，附带每点角度。
  - `aimLayer()`：`document.body` 上的固定层 `.cmd-aim`，用本地客户端 `ui/battle/fx_arrow` 做 mask；没有图时回退 CSS chevron。
  - `drawAim(el, from, to, on)`：画/清 chevron；`on` = 悬停有效目标（橙色）。
  - `insidePoly(x,y,poly)`：点在格子四角多边形内。
- `public/js/ui/bandSkill.js`
  - 新增 `view` prop；pointer 拖拽（`setPointerCapture` + `requestAnimationFrame` 节流）。
  - `COMMON_CHESS`：拖动时高亮所有有效棋子格（薄荷），悬停目标格橙色；落点用 `view.pieceAtClientPoint`。
  - `SHOP_SLOT`：给 `[data-shop-slot]` 加 `.is-command-target` / `.is-command-hover`；落点用 `elementFromPoint`。
  - `MAP_TILE`：拖动时按 `view.tileScreen(row,col).poly` 找格；仍保留原点击选择面板。
  - `NO_TARGET` 仍点击瞬发；`COMMON_CHESS` / `SHOP_SLOT` / `MAP_TILE` 原先的点击面板保留。
  - 拖拽落空 → toast「请拖到高亮的有效目标」。
- `public/js/screens/game.js`
  - `<BandSkill ... />` 增加 `view=${view}`。
- `public/css/screens/game.css`
  - 追加 `.cmd-aim` / `.cmd-aim__c` / `.is-command-target` / `.is-command-hover` 等 9 行样式。

## 2. 已核对的事实（省下次重新查）

### 2.1 版本与数据（已验证）

| 版本 | bands | 带 `skill` | ACTIVE | family |
|---|---:|---:|---:|---|
| 默认盟约 `data/bands.json` | 40 | **0** | **0** | `covenant` |
| 规程 `act3autochess@V3_1` | 61 | 61 | **25** | `regulation` |
| 规程 `act3autochess@V3_1_1` | 61 | 61 | **26** | `regulation` |

- `BandSkill` 本身只在 `priv.bandSkill` / `priv.bandChoice` 存在时渲染 → 默认盟约天然不显示。
- 仍建议在 `game.js` 再加一层 `versionById(pub?.version)?.family === 'regulation'` 守卫（防御未来数据误触）。
  `public/js/screens/game.js` 目前没有 import `versionById`；`pub.version` 已经在第 197 行用于 `useUiTheme`。

### 2.2 渲染 API（已确认存在）

`public/js/render/app.js`：
- `highlightTiles(tiles, style)`，style 可为 `{ color, fill, line, group }`；`highlightTiles([], style)` 清除该 group。
- `pieceAtClientPoint(x, y)`。
- `tileScreen(row, col)` → `{ x, y, s, poly: [[x,y]×4] }`。

本地资产：`ui/battle/fx_arrow` 存在于 `data/local-assets.json`（`/assets/local/ui/battle/fx_arrow.png`，110×72）。

### 2.3 主线顶栏 = 官方 prefab HUD，不是纯 CSS

- 主线 `public/js/ui/hud.js` 用：
  `usePrefabPack(data.get('local')?.groups, settings?.uiTheme)` +
  `RegHudBand` / `RegCountdown` / `RegReadyFace` / `packHud` / `cornerOffset`（来自 `ui/prefab/hud.js`）。
- 主线 `ui/prefab/hud.js` 207 行，依赖 `ui/prefab/view.js`、`ui/prefab/layout.js`；
  我们的 fork 这两个文件与主线**同大小且导出齐全**（`PrefabView` / `buildPose` / `layoutPrefab` / `scriptRef` 都在），
  所以 `prefab/hud.js` 可以直接拷。
- 主线 `group_hud` 官方尺寸 **510×68**（`prefabs.json`），`OFFICIAL_SCALE = 1.44` → 渲染约 **7.344rem × 0.9792rem**。
  尺寸来回试过：`0.765×` owner 反馈太小；`1.44×` 又太大、挡住棋盘；最终 **`0.9×`**（约 459×61px @1920，
  接近按钮高度），顶部盟约条 `.gm__bonds` 下移到 **.9rem**，避免被顶栏压住。
- 主线 prefab 顶栏的配套 CSS 在 `public/css/screens/game-reghud.css` 约 395–440 行：
  `.pf*` 基础类、`.gtop__band--pf`、`.gtop--pf .gtop__plus`、`.gtop__frame::before/after`、
  `.gtop__clock--pf`、`.pfclock`、`.readybtn--pf`、`.readywrap--pf`、`.gtop--pf ~ .gm__bonds` 等。
  我们的 fork **完全没有这些类**，需要移植（并保持 `.gtop__center` 现有高度）。
- 主线顶栏结构（center）：`gtop__frame`（包 `CheckBtn`）→ `gtop__plus` → `gtop__band`（prefab）→
  `gtop__plus` → `gtop__frame`。`RegHudBand` 负责回合 / LP / 战况 / 胶囊；左右 `CheckBtn` 仍是客户端按钮。
- 主线在 `prefabPackUrl` 里默认**排除** `themes/ac_n_initial`（除非 `includeDefault: true`），默认 `uiTheme` 空 =
  内置手绘 HUD。截图对应的是安装了官方主题包后的样子；我们要把 `ac_n_initial` 作为**固定顶栏皮肤**用，
  调用时传 `{ includeDefault: true }`，不引入完整主题设置系统。

### 2.4 主题包现状

- 主线有 `public/assets/local/themes/ac_n_initial`（225 文件，约 2.97 MB）与 `ac_n_iron`（185 文件，约 3.26 MB）。
- 我们的 fork **没有** `public/assets/local/themes/`，`data/local-assets.json` 的 688 个 group 里也没有 `themes/*`。
- 我们的 `shared/uiTheme.js` 是**空壳**：`officialThemeById()` 返回 `null`、`themeCharacterKey()` 返回 `null`、
  `UI_THEMES = {}`。因此 `usePrefabPack(..., 'ac_n_initial')` 现在必然拿不到 pack。
  最小改法：在 `shared/uiTheme.js` 增加 `OFFICIAL_THEMES`（至少 `ac_n_initial`，可选 `ac_n_iron`）与
  `officialThemeById()`；不要因此改变默认盟约的任何数据/UI。
- 主线 `data/local-assets.json` 的 `themes/ac_n_initial` 条目结构：`background.webp` / `layout.json` /
  `prefabs.json` / `preview.webp` / `spine/...`，每项 `{ path: '/assets/local/themes/...', kind: '...' }`。
  可以按主线条目合并进我们的 `data/local-assets.json` 与 `data/local-assets.committed.json`，并同步 `count`。

## 3. 下次继续的顺序

1. **浏览器实测 bandSkill 拖动**（本地 `http://localhost:3000`，规程 V3_1_1 房间，拿到一个 `COMMON_CHESS` ACTIVE band）：
   - 拖动出现箭头；有效目标薄荷高亮；悬停橙色；放开命中/落空 toast；点击仍能开面板。
   - 默认盟约（`act2autochess`）确认完全不渲染 `BandSkill`。
   - 发现问题先修 `bandSkill.js` / `bandAim.js`。
2. **移植 prefab 顶栏**：
   - 拷 `D:\DOTK\Stronghold-Protocol\public\js\ui\prefab\hud.js` 到 fork 同路径。
   - 拷 `themes/ac_n_initial`（并按需 `ac_n_iron`）到 `public/assets/local/themes/`。
   - 合并 `data/local-assets.json` / `data/local-assets.committed.json` 的 theme group。
   - 在 `shared/uiTheme.js` 补 `OFFICIAL_THEMES` + `officialThemeById()`。
   - 在 `public/js/ui/hud.js` 的 `TopBar` 接入 `usePrefabPack(..., 'ac_n_initial', { includeDefault: true })`、
     `packHud`、`RegHudBand`、`RegCountdown`、`RegReadyFace`、`cornerOffset`；采用主线 center 结构，
     但 band 用 `0.9×`（接近按钮高度，而非主线的 1.44× 大横幅），顶部盟约条下移到 .9rem；盟约/规程共用。
   - 拷 `game-reghud.css` 的 `.pf*` 与 `.gtop--pf*` 规则；不要再引入主线完整主题设置。
3. **版本隔离测试**：
   - 默认盟约：`data/bands.json` 0 个 ACTIVE；`BandSkill` 不渲染。
   - 规程 V3_1 / V3_1_1：ACTIVE 数 25 / 26。
   - `bandAim.js` 纯函数单测（`aimPath` / `insidePoly`）。
   - 如加 `versionById(...).family === 'regulation'` 守卫，再测默认盟约即使误带 `bandSkill` 也不渲染。
4. **回归**：`npm run test:fast`、render 测试、`npm test`、`npx eslint . && npm run typecheck && npm run check:imports`。
5. **提交/推送/部署**（需用户明确同意）：`tools/push-assets-relay.mjs` → `tools/push-gitee.mjs -m "..."`；
   静态部署仍需按 runbook。当前生产 build `17033f43dbe4`，默认 `act2autochess`，启用 act2 + V3_1 + V3_1_1。

## 规程休整期相机（2026-12-05）

官方本地客户端 `level_act3autochess_m01.json` 的 `options.configBlackBoard` 是 **null**。但我们的 3D 提取只
覆盖己方 6×11 区域：把 focus 扩到 19×21，或直接接官方 `left_shop` 相机，都会让场景横向拉伸变扁（owner 反馈
「地图直接扁了」）。

最终：保留 `regionCameraRect(..., true)` 的 **6×11 场景 focus**，native prep 等比放大到 **1.45×**（原 1.2）。
1920 下 tile 约 **118px**，战场更大、不变形，右侧敌方区域在画面边缘可见；placement / 交互仍是完整 6×11
区域。`test/render/stage-regions.test.js` 只保留原有的区域几何断言。

## 4. 本地服务

- fork：`http://localhost:3000`（build `25d54f682363`，含 V3_1_1 + 高 DPI 修复）；
- 主线：`http://localhost:3001`（build `98914bc3f7aa`，仅作视觉对比）。
- 改了客户端模块后需要硬刷新 3000。

## 5. 主线参考位置

- `D:\DOTK\Stronghold-Protocol\public\js\ui\bandCommand.js`（拖拽参考，226 行）
- `D:\DOTK\Stronghold-Protocol\public\js\ui\prefab\hud.js`（207 行，顶栏/倒计时/准备按钮）
- `D:\DOTK\Stronghold-Protocol\public\css\screens\game-reghud.css`（`.pf*` / `.gtop--pf*`）
- `D:\DOTK\Stronghold-Protocol\shared\uiTheme.js`（`OFFICIAL_THEMES` / `officialThemeById`）
- `D:\DOTK\Stronghold-Protocol\data\local-assets.json`（theme group 条目）

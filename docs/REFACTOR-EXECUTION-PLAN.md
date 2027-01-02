# 重构执行计划

<!-- doc: role=plan status=current -->

更新时间：2027-01-02

## 已完成

- 配置边界：`matchHostMaxFrom()` 已集中到 `server/http/config.js`。
- 房间生命周期：大厅计时器和房间销毁资源清理已统一。
- 对局消息：发送资格判断已抽取为内部辅助函数。
- 测试与工具边界：运行时、内存、插件基准共用开发专用基准辅助模块。
- 内容生命周期：房间内容替换统一通过 `replaceContent()` 管理持有和释放。
- E2E 入口：标题页资源模式、Hub 创建流程、briefing 和敌情入口已更新到当前 UI。
- 版本投票协调：投票定时器和状态清理已统一到 `clearVersionVote()`。

## 执行顺序

1. 完成真实浏览器 E2E 适配，双人和单人流程都能运行到规定回合或结算。
2. 整理 `server/lobby.js` 的版本投票协调逻辑，保持投票时序和协议不变。
3. 运行大厅、版本、插件、golden、类型和导入专项测试。大厅、版本、插件、golden 和类型检查通过。
4. 评估 `lobby.js`、渲染入口和 AI 协调器的进一步拆分，只实施边界清晰且有明确收益的部分。
5. 运行完整验收门禁并整理基线失败清单。

## 最终门禁记录（2027-01-02）

- golden `16/16` 通过（默认、V3_1、V3_1_1）；归因见下方「golden 归因」。
- AlphaArk / GenRs / teacher / staging `45/45` 通过。
- 大厅、版本、插件、计时器和状态同步 `49/49` 通过。
- 完整 `npm test` 通过：`10212` 用例，`10137` 通过，`0` 失败，`75` 跳过。
- 浏览器 smoke 全部通过：29 个套件。
- `npm run typecheck`、`npm run check:imports`、`npm run docs:check`、`npm run complexity:check`、`git diff --check` 均通过。
- 本轮修复的既有失败：UI 选择器与时序（turn-popup、visual-contract、refresh-tap、match-info、boss-plates、feedback1-tactic）、pathing/token/verification/spectator/range/stand-in 测试期望、skip/sleep 预算补齐、`docs/TEST-INVENTORY.md` 重新生成、`port: 0` 分配到 WHATWG 禁用端口导致 `fetch` 失败的 `isFetchBadPort()` 重试。
- 已知环境偶发：Windows 下 `test/plugins/forgePanel.test.js` 在整套并发运行时曾出现一次临时目录写入 `EPERM`，单独运行 `15/15` 通过。

### golden 归因

在 `HEAD`（`8d48d14b0`，不含工作树改动）的临时 worktree 中运行 `node tools/golden.mjs --update` 以及 `--version act3autochess@V3_1 --update`、`--version act3autochess@V3_1_1 --update`，生成结果与工作树中的 `test/golden/**` 逐字节一致。结论：golden 变化全部来自已提交代码相对旧 golden 的补齐，与工作树重构无关；golden 已单独提交为 `c7753709c`。

## 第五阶段评估（2027-01-02）

评估方法：用 acorn 解析每个大文件的函数/方法起止行，统计行数与最大函数；结合模块职责与现有测试覆盖判断是否值得拆分。

| 文件 | 行数 | 函数数 | 最大函数（行） | 结论 |
|---|---:|---:|---|---|
| `server/lobby.js` | 3324 | 257 | `startMatch` 112、`Room` 构造 95、`Lobby` 构造 73 | 不再拆。已无 ≥150 行函数；剩余耦合是 `Room`/`Lobby` 共享状态（房间表、计时器、`room.state`、重连/房主迁移/内容生命周期），继续拆需要传递宽状态面，风险高、收益低。后续只在改动涉及处抽取纯辅助函数（本轮已抽取计时器/内容生命周期/版本投票）。 |
| `server/match/bot.js` | 2861 | 373 | `buyLoopSteps` 146、`planLayoutSteps` 117、`fieldModel` 103 | 不再拆。逻辑已按步骤函数分解（经济、布局、装备、回合），无 ≥150 行函数。 |
| `server/plugins/forgeImport.js` | 3394 | 274 | `planForgeImport` 1725、`planForgeArt` 187、`mapChessPair` 170、`importForge` 161 | 后续候选 #1。`planForgeImport` 是仓库内最大的单函数，建议单独任务：先补计划阶段的特征测试（固定输入 → 计划快照），再按「校验 → 素材/面板 → kits → 产出计划」阶段拆分，保持产出计划不变。本轮不做。 |
| `server/admin.js` | 2776 | 49 | `buildSnapshot` 139、`buildPublicSnapshot` 105 | 不再拆。主体是内联 HTML 模板，拆分收益低。 |
| `server/ai/alphaark/gen/genrs.js` | 2618 | 194 | `step` 470、`gemm` 458、`feats` 268 | 不动。手写数值内核，已在 `tools/complexity-budget.json` 登记，回归测试覆盖。 |
| `public/js/render/app.js` | 2750 | 285 | `createFieldView` 255、`handleEvent` 191、`setPrep` 141 | 暂缓。闭包工厂共享状态，纯几何/拾取/拖拽/预热等已拆到同目录小模块；剩余大函数强依赖闭包状态。若后续改动触及，只做同文件内具名内部函数拆分。 |
| `public/js/render/units.js` | 3438 | 186 | `UnitView.update` 292、`constructor` 177、`_acquireSpine` 147、`_updateHud` 110 | 暂缓。渲染热路径，拆分风险高且无行为收益；仅在渲染专项需要时处理。 |
| `public/js/screens/game.js` | 2124 | 301 | `MatchScreen` 1882 | 后续候选 #2。单函数闭包承载整个对局屏幕，拆分需要先引入组件边界；对局 UI 有 E2E 覆盖，可作为独立任务评估。 |
| `tools/build-data.mjs` | 5617 | 479 | `buildChess` 254、`buildConfig` 246、`buildChoices` 223、`main` 201、`validateAll` 194 | 暂缓。开发期数据构建工具，按构建器拆文件可行但收益主要在可读性；须保持 `node tools/build-data.mjs --offline` 输出逐字节不变。 |

总体决定：第五阶段「大型协调器拆分」以评估结论收口，本轮不再做结构性拆分。后续只在前述候选被具体需求触及时，按「先特征测试、再小步拆分、每步跑对应门禁」的方式推进；不改变协议、规则、生成数据和战斗结果。

## 每步门禁

- `npm run typecheck`
- `npm run check:imports`
- 相关专项测试
- `git diff --check`

## 保持不变

- 网络协议格式
- 游戏规则、生成数据和战斗结果
- `room.state` 字段
- reconnect token
- 房主迁移和 AI 接管时序
- room queue 的同步 / 异步行为

## 后续批次（2027-01-02）：共享边界与 C 类修复

- 纯插件 FX 格式规则移到 `shared/pluginFxFormat.js`；`public/js/render/vfx/pluginFormat.js` 保留原路径再导出和 `pluginFxSurface()` 锚点，服务端 `server/plugins/`、`server/studio/presentationData.js` 改从 `shared/` 引用。
- `tools/check-imports.mjs` 增加 `shared/` 区域（禁止 Node 内置/包、`public/`、`server/`（`server/sim/*` 记 note）、越出 `shared/`）。
- 修复 `SessionRegistry.evictOne()` 的 `pendingResult` 丢失风险、`Lobby.create()` 在全局 `maxRooms` 满员时误拒“从自己的唯一房间重建”、`Room.auto` 显式初始化。
- 复核确认迟到 `b.result` 与 hosted match 的 `hostId` / `clientsOnly` 已在代码中处理；`server/sim/content/support/index.js → server/data.js` 维持白名单 note。
- 本轮仍不拆分 `forgeImport.planForgeImport` 与 `MatchScreen`：候选排序保持上一节结论，需要先补特征测试再动手。

## 候选落地（2027-01-02）：`planForgeImport` 计划阶段同文件拆分

- 候选 #1 `forgeImport.js` 已执行：把 `planForgeImport` 内部的 8 个计划函数（`planForgeArt`、`applyForgeRecords`、`planForgeScripts`、`planForgeTranslations`、`planForgePanels`、`finalizeForgeArt`、`planForgeRoles`、`planForgeDroppedArt`）提升为同文件模块级函数，每个函数显式接收调用时构造的上下文对象（只传原本实际用到的闭包变量），产出计划与导入行为不变。
- 唯一被重新赋值的闭包变量 `themeVars` 改为 `planForgePanels()` 的返回值（`{ panels, manualPanels, themeVars }`），调用方解构，不再保留外层可变变量。
- `planForgeImport` 自身由约 1725 行降至约 1030 行；拆分出的函数最大为 `planForgeArt`（约 186 行），均在复杂度预算 300 行以内，未新增预算豁免。
- 验证：`test/plugins/forgeImport.test.js` + `forgeImport-skin.test.js` 47 用例（46 通过，1 跳过）；`test/plugins/*.test.js` 445 用例（430 通过，15 跳过，0 失败）；`eslint server/plugins/forgeImport.js` 通过。
- 候选 #2 `public/js/screens/game.js` 的 `MatchScreen` 复核后暂缓：内部 94 个具名/匿名函数中只有 `onKey`（约 96 行）较大，其余是状态钩子与 React 风格事件处理；主体是巨型 JSX 返回和跨 50+ 状态变量的闭包，按行拆分需要先设计组件边界与 UI 回归基线，收益不足以抵风险。本次不动。
- 后续若继续：`planForgeImport` 剩余部分可按「校验 → 素材/面板 → kits → 产出计划」继续分段；`MatchScreen` 以组件边界为方向单独评估。

## 拆分后的浏览器 smoke 复验（2027-01-02）

- 拆分后完整 smoke 首跑 27/29：`match-info.e2e.test.js` 与 `deploy-replay.e2e.test.js` 失败，均为测试时序而非运行时代码问题。
- `match-info.e2e.test.js` 在每个测试结束时关闭自己的浏览器（`closePlayer`），避免空闲 draft 页面拖慢后续双人测试导致 50 秒策略轮超时；`openDialog()` 仅在对话框未打开时重按，最多 3 次、每次等待 8 秒。
- `deploy-replay.e2e.test.js` 把买入、等待买入落地记录、确认仍在 Start 动画片段内、发送移动合并到一次 `page.evaluate` 中，消除 Node↔浏览器往返超过 1 秒带来的假失败。
- 结果：`npm run test:browser:smoke` 29/29 通过（约 386 秒）；类型、导入、复杂度、文档和 diff 检查通过。
- 完整 `npm test` 复查发现 `test/plugins/sandbox-host.test.js` 的 4 人机沙箱子进程对局在本机约 92.8 秒，略超原 90 秒超时；运行正常、错误数 0，放宽到 180 秒并单独复验通过。

## 启动路径优化（2027-01-02）：studio 惰性加载

- `server/index.js` 不再静态导入 `server/studio/index.js`。新增 `createLazyStudio(options)` 惰性门面：`handles` 同步使用 `server/studio/paths.js` 的 `isStudioPath`；`handle` / `activate` 在首次调用时 `import('./studio/index.js')` 并创建真正的 studio；`loaded` / `active` / `key` / `pageUrl()` 在加载前返回未启用状态；`close()` 对未加载的 studio 是安全的空操作。
- 其他入口（`server/http/routes.js` 的 `/studio/` 路由、启动失败清理、`close()`、返回对象上的 `studio`）不需要改动；管理页、测试和插件路径不直接依赖 `srv.studio` 的内部字段。
- 测量（Windows x64, Node 24）：冷进程 `import('./server/index.js')` 约 799 → 787 ms；在 `server/sim/content/index.js` 已加载后导入 studio 模块约 114 → 24 ms；`npm run baseline:runtime` 默认 `startupMs` `[383,254,252]` → `[367,239,239]`（波动范围内的小幅改善）；`npm run baseline:memory` 默认 RSS 约 283.1 → 272.4 MB、堆 84.2 → 83.3 MB。`server/sim/content/index.js` 由 `server/match/effectsMeta.js`、`server/plugins/contentSet.js`、`server/sim/Battle.js` 等正常服务端路径加载，不受本次改动影响。
- 是否继续：收益约 10–25 ms 启动与数 MB 常驻内存，改动面小、有回归测试，保留；后续启动优化不再追加大范围延迟加载。
- 暂缓：AlphaArk 异步预热。原因见 `docs/REFACTOR-PLAN.md`「AI 与训练启动侦察」最新一条：同步开局契约和首局默认 AI 行为不能为了启动时间改变。
- 回归测试：`test/studio/lazy-load.test.js` 3 个用例（启动不加载 studio、普通请求不加载、首个 `/studio/` 请求加载并返回页面、未加载 `close()` 安全、`studio: false` 返回 404）；相关 studio / admin / lobby 插件与静态路由测试 85/85 通过。

## 基线失败单独记录

- 现有 UI、pathing、文档索引和测试预算失败不与本次重构混合处理。
- `genrs.js` 复杂度超预算单独评估。
- 浏览器渲染器不可用时区分 DOM fallback 与业务流程失败。

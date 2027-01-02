# 重构与运行优化交接文档

<!-- doc: role=reference status=current -->

更新时间：2027-01-01

## 当前目标

在不改变游戏规则、网络协议、生成数据、战斗结果和用户功能的前提下，降低维护复杂度，改善开发工具和轻型服务器的可观测性。

服务器主要负责控制平面，包括房间、经济、回合、WebSocket、状态同步和必要的服务端回退。普通战斗模拟、机器人房主浏览器演练以及 Pixi / Spine / Three.js 渲染主要由游玩者浏览器承担。

## 已完成

- 新增 `tools/runtime-baseline.mjs`
- 新增 `tools/runtime-memory-baseline.mjs`
- 新增 `tools/plugin-baseline.mjs`
- 新增 `tools/controlplane-loadbench.mjs`
- 新增 npm 命令 `baseline:runtime`、`baseline:memory`、`baseline:plugins`、`baseline:controlplane`
- 插件与内容集合专项测试 `22/22` 通过
- AlphaArk 模型准备增加同版本并发去重，专项测试 `16/16` 通过
- 新增 `SP_MATCH_HOST_MAX=1..6`，默认仍为 `6`
- `matchHostMaxFrom()` 已提取到 `server/http/config.js` 并增加专项测试
- WebSocket、state delta、重连、限速、异常连接和房间生命周期测试均通过

## 重要验证结果

- 状态同步和 WebSocket 测试 `86/86`
- 客户端网络和重连测试 `27/27`
- 异常连接测试 `31/31`
- 插件与内容集合测试 `22/22`
- 服务器控制平面压力工具支持多房间、多连接、ready、start、INFO_CHECK、token 恢复和 `/healthz` 指标采集

## 当前计划

1. 配置边界，已完成第一项 `matchHostMaxFrom()`。
2. 房间生命周期辅助逻辑。
3. 对局消息辅助逻辑。
4. 测试和工具边界。
5. 大型协调器拆分评估。

## 下一步

从 `server/lobby.js` 开始，只整理不涉及协议格式的辅助逻辑：grace timer 清理、agent timer 清理、resync timer 清理和房间销毁时的统一资源释放。

不要直接改变 room.state 字段、reconnect token、房主迁移、AI 接管时序或 room queue 的同步 / 异步行为。

每次改动后运行 `npm run typecheck`、`npm run check:imports`、相关 lobby 测试和 `git diff --check`。

## 工作区状态

当前没有部署或更新生产服务器。换会话后先查看 `git status --short`、本文件和 `docs/REFACTOR-PLAN.md`。只修改自己的路径，不要重置或覆盖其他未提交改动。

## 本轮执行进度（2027-01-01）

- 已完成配置边界、房间生命周期、对局消息、内容生命周期、版本投票、测试工具边界整理。
- 已更新真实浏览器 E2E 的标题页、Hub、briefing、敌情、资源模式和当前 UI 选择器。
- Golden 已按当前原始代码库重新生成，默认版本、V3_1、V3_1_1 的 golden 测试通过 `16/16`。
- AlphaArk / GenRs / teacher / staging 专项测试通过 `45/45`。
- 大厅、版本、插件、计时器和状态同步专项测试通过 `49/49`。
- 完整 `npm test` 最近一次通过 `10136`，失败 `0`，跳过 `75`。
- `npm run typecheck`、`npm run check:imports`、`npm run docs:check`、`npm run complexity:check` 和 `git diff --check` 已通过。
- `genrs.js` 的 `gemm` 与 `step` 是手写数值内核，复杂度预算已在 `tools/complexity-budget.json` 中明确登记，相关回归测试通过。
- pathing、token、verification、spectator、range、stand-in、skip/sleep budget 相关失败已处理。

## 浏览器 smoke 当前状态

- `refresh-tap.e2e.test.js`、`settings-entry.e2e.test.js`、`feedback1-gaps.e2e.test.js`、`visual-contract.e2e.test.js`、`boss-plates.e2e.test.js`、`deploy-replay.e2e.test.js` 单独运行已通过过。
- 完整 `npm run test:browser:smoke` 最近一次仍有并行运行不稳定项，曾出现 `match-info.e2e.test.js`、`deploy-replay.e2e.test.js`、`turn-popup.e2e.test.js`、`visual-contract.e2e.test.js` 失败。
- 这些失败主要来自完整 smoke 运行时的时序、资源竞争或旧选择器。`match-info.e2e.test.js` 已继续更新 `.brief__right .brief-banned` 和移动端 `getComputedStyle` 处理。
- `turn-popup`、`deploy-replay`、`visual-contract` 单独运行可通过，完整 smoke 仍需再跑一次确认。

## 下一会话第一步

1. 查看 `git status --short` 和本文件。
2. 运行 `npm run test:browser:smoke`，记录最终失败套件。
3. 若仍失败，逐个单独运行失败套件，优先修复测试时序和旧选择器，不改变正式运行路径。
4. smoke 全部通过后运行 `npm test`、`npm run docs:check`、`npm run typecheck` 和 `git diff --check`，然后更新本文件的最终状态。

## 最终状态（2027-01-02）

- `npm run test:browser:smoke` 已全部通过：29 个套件（日志确认 `ok (29 suites)`）。
- 仅修复测试时序与旧选择器，未改变正式运行路径：
  - `test/ui/turn-popup.e2e.test.js`：等待弹窗文本、图片解码完成和点击计数，不再在 `waitForSelector` 后立即取样。
  - `test/ui/visual-contract.e2e.test.js`：新增 `waitMeanColor()` 轮询就绪态颜色（边框精灵异步绘制）。
  - `test/ui/refresh-tap.e2e.test.js`：用 `waitForFunction` 等待 `__REFRESHES__` 递增，替换固定 sleep。
  - `test/ui/match-info.e2e.test.js`：禁用干员按集合比较（简报/弹窗按羁绊分组会重复）；归一化资源 URL 的 `/~hash/` 段；`.minfo-dlg .modal__body` 允许 `overflow-y: auto` 滚动；移除已废弃的 `.brief-bond__ban` 徽标断言（27400fc35 已改为 `.brief-bond__lack` 角标）；改用 `.minfo-dlg .reg-ban__groups` 判断滚入视口；移动端外部点击先等惯性滚动稳定再点击；忽略关闭弹窗时图片 `ERR_ABORTED`；过滤 `boot.claim` 意图。
  - `test/ui/boss-plates.e2e.test.js`：等待 `.bpl__done` 图片解码完成后再统计。
  - `test/ui/feedback1-tactic.e2e.test.js`：点击后等待 `is-armed` 与 `picks.p1` 状态，不再固定 sleep。
- 修复全量测试中的临时端口偶发失败：`server/http/config.js` 新增 `isFetchBadPort()`（WHATWG 禁用端口表），`server/index.js` 的 `startServer()` 在 `port: 0` 分配到 Node `fetch` 拒绝的端口时关闭并重试（最多 20 次）；`test/versions/version-sets.test.js` 增加对应专项测试。
- `docs/TEST-INVENTORY.md` 已用 `npm run test:inventory` 重新生成（1138 文件）。
- 最终验证：
  - 完整 `npm test` 通过：`10212` 用例，`10137` 通过，`0` 失败，`75` 跳过。
  - `npm run typecheck`、`npm run check:imports`、`npm run docs:check`、`git diff --check` 均通过。
- 已知环境偶发（与改动无关）：Windows 下 `test/plugins/forgePanel.test.js` 在整套并发运行时曾出现一次临时目录写入 `EPERM`（`PLUGIN_FORGE_ZIP: the import could not be written`），单独运行 `15/15` 通过，随后整套重跑通过。
- 未部署、未推送、未改动生产环境。

## 收口与第五阶段评估（2027-01-02）

- 工作树已按逻辑拆分为本地提交（未推送）：
  - `c7753709c` Regenerate default and regulation golden corpora for the current engine
  - `83213c353` Centralize lobby timer cleanup, content lifecycle, messaging and host config helpers
  - `813dd5401` Add runtime, memory, plugin and control-plane baseline tools
  - `8e05ed19d` Adapt tests and browser smoke to current UI, timings and budgets
  - 文档提交：本文件、`docs/REFACTOR-PLAN.md`、`docs/REFACTOR-EXECUTION-PLAN.md`、`docs/INDEX.md`、`docs/TEST-INVENTORY.md`
- golden 归因证据：在 `HEAD`（`8d48d14b0`，不含任何工作树改动）的临时 worktree 中重新运行 `node tools/golden.mjs --update`、`--version act3autochess@V3_1 --update`、`--version act3autochess@V3_1_1 --update`，生成结果与工作树中的 `test/golden/**` 逐字节一致。golden 变化全部是已提交代码相对旧 golden 的补齐，与工作树重构无关。`HEAD` 上 golden 测试本身失败（默认语料 3 个失败），预算测试也失败（skip 46 > 44，sleep 530 > 527），对应测试修改同样是补齐已提交改动。
- 第五阶段评估：本轮不再拆分大型协调器，结论与候选排序见 `docs/REFACTOR-EXECUTION-PLAN.md`「第五阶段评估（2027-01-02）」。
- 未部署、未推送、未改动生产环境；`docs/REFACTOR-PLAN.md` 中的服务器与性能基线数据保持不变。

## 边界加固与 C 类修复（2027-01-02）

- 插件 FX 格式规则抽取到 `shared/pluginFxFormat.js`：`public/js/render/vfx/pluginFormat.js` 继续从原路径再导出（`pluginFxSurface()` 的锚点字符串不变，surface 稳定测试通过），`public/js/render/vfx/*` 和 `public/studio/js/*` 的引用不需要改；`server/plugins/contentData.js`、`server/plugins/fxAssets.js`、`server/plugins/fxRecords.js`、`server/studio/presentationData.js` 改为直接引用 `shared/pluginFxFormat.js`，服务端不再反向依赖 `public/js`。
- `tools/check-imports.mjs` 新增 `shared/` 扫描（`shared-node` / `shared-client` / `shared-server` / `shared-escape`）。同时修正 `findSpecifiers()`：字符串 / 模板字面量里的 `import` 文本、模块自己声明的 `require` 助手不再误报，`data:` 导入跳过；`shared/plugins/sandbox.js → server/sim/detmath.js` 作为允许的 note 记录。`test/tools/check-imports.test.js` 补充共享模块正反例和仓库扫描断言，`docs/ARCHITECTURE.md` 导入边界说明同步更新。
- C 类行为项修复：
  - `SessionRegistry.evictOne()` 优先淘汰没有 `pendingResult` 的空闲会话，只有没有其他候选时才淘汰仍待重放结算的会话（`server/net.js`，`test/server/lobby/units.test.js` 新增用例）。
  - `Lobby.create()` 判断全局 `maxRooms` 时扣除创建者即将离开且会随之销毁的单人房间，与 `maxRoomsPerAddr` 的 `leaving` 语义一致（`server/lobby.js`，`test/server/lobby/limits.test.js` 新增全局上限用例）。
  - `Room` 构造时显式初始化 `auto = false`，手工房不再依赖 `undefined`。
- 复核后确认已修复、无需再改：对局结束后迟到的 `b.result` / `b.progress` 已返回 ok（`server/match/match/platform.js`，`test/match/clientCombat-review.test.js` 覆盖）；hosted match 已转发 `hostId` / `clientsOnly`（`server/lobby.js`）。
- 保留：`server/sim/content/support/index.js → server/data.js` 继续作为白名单 note；`server/sim/nodeData.js` 的 3 条 `sim-node` 仍在 violations 列表中（`--strict` 会失败，默认退出码 0），与之前一致。
- 门禁见本轮最终验证记录；未部署、未推送。

## planForgeImport 同文件拆分（2027-01-02）

- 按第五阶段候选 #1，把 `server/plugins/forgeImport.js` 中 `planForgeImport` 内部的 8 个计划函数提升为同文件模块级函数，上下文通过显式对象参数传入：`planForgeArt`、`applyForgeRecords`、`planForgeScripts`、`planForgeTranslations`、`planForgePanels`、`finalizeForgeArt`、`planForgeRoles`、`planForgeDroppedArt`。
- `themeVars` 由 `planForgePanels()` 返回 `{ panels, manualPanels, themeVars }`，调用方解构；导入产出计划、校验、记录与提示行为不变，公开 API 不变。
- 候选 #2 `MatchScreen` 复核后暂缓（见 `docs/REFACTOR-EXECUTION-PLAN.md`「候选落地」），本次未改动。
- 验证：`forgeImport` 两个专项测试 47 用例（46 通过，1 跳过）、`test/plugins/*.test.js` 445 用例（430 通过，15 跳过，0 失败）、`eslint server/plugins/forgeImport.js` 通过；完整门禁记录见下。
- 未部署、未推送、未改动生产环境。

## 浏览器 smoke 复验与测试稳定性修复（2027-01-02）

- 拆分后首次完整 `npm run test:browser:smoke`：27/29 通过，失败 `match-info.e2e.test.js` 与 `deploy-replay.e2e.test.js`，两者单独运行也先失败、诊断后均是测试时序问题，未改正式运行路径。
- `match-info.e2e.test.js`：单人测试结束后浏览器一直留到文件结束，空闲的 draft 页面持续渲染，拖慢后续双人测试的 CDP 操作，导致 50 秒策略轮超时而自动选择。新增 `closePlayer()`，单人测试和双人测试都在测试结束时立即关闭各自的 Chrome；`openDialog()` 改为仅在对话框确实未打开时重按，等待可见时间 8 秒、最多 3 次尝试。单人/双人全套用时约 46 秒，连续多次通过。
- `deploy-replay.e2e.test.js`：`g.buy` 与 `g.move` 之间的 Node↔浏览器往返在高负载下可超过 1 秒 Start 动画片段，移动时角色已可再次落地，从而出现第二个落地音效。改为在页面内一次完成买入、等待买入落地记录、计算合法格子、确认 `view.deploying()` 为真后立刻发送 `g.move`，并据此断言只播放一次落地音效。
- 复验：`npm run test:browser:smoke` 29/29 通过（约 386 秒）；`typecheck`、`check:imports`、`complexity:check`、`docs:check`、`eslint`（改动测试）、`git diff --check` 通过。
- 完整 `npm test` 复验时 `test/plugins/sandbox-host.test.js` 的「SES 子进程完整 4 人机对局」在本机实测约 92.8 秒，略超原 90 秒超时；该用例本身正常结束、错误数为 0。把该用例超时放宽到 180 秒（与 `lobby/limits.test.js` 同类放宽一致），单独运行通过，再跑完整 `npm test` 确认。
- 未部署、未推送。


## 启动路径优化：studio 惰性加载（2027-01-02）

- `server/index.js` 的 studio 改为 `createLazyStudio()` 惰性门面：启动时只加载 `server/studio/paths.js` 做同步路径判断，`server/studio/index.js` 及其模板 / Forge 导入 / 预览编辑 / 控制台依赖在第一次 `/studio/` 请求或 `activate()` 时才动态导入；新增 `loaded` 只读属性用于验证。
- 加载前 `active=false`、`key=null`、`pageUrl()=null`，`close()` 为安全空操作；`studio: false` 行为不变。
- 测量：冷进程导入 `server/index.js` 约 799 → 787 ms；内容模块已加载后导入 studio 约 114 → 24 ms；`npm run baseline:runtime` 默认 `startupMs` `[383,254,252]` → `[367,239,239]`；`npm run baseline:memory` 默认 RSS 约 283.1 → 272.4 MB、堆 84.2 → 83.3 MB。收益有限但改动面小，保留。
- AlphaArk 异步预热暂缓：`alphaArkForData()` 与 `Lobby.startMatch()` 是同步契约，等待未完成准备会改变开局时序，纯后台预热会让首局回退 legacy 改变默认 AI 行为；保留启动时等待现状，原因记录在 `docs/REFACTOR-PLAN.md`。
- 回归测试：新增 `test/studio/lazy-load.test.js`（3 个用例）；studio / admin / lobby 插件与静态路由专项 85/85 通过。
- 未部署、未推送。

## AlphaArk 底层 bot 接入评估（2027-01-02）

- 接入链路、版本 profile、决策面、底座耦合、风险与结论已记录到 `docs/REFACTOR-EXECUTION-PLAN.md` 的「AlphaArk 底层 bot 接入评估（2027-01-02）」一节。
- 要点：`alpha-ark` 以策略对象注入（不在 `BOT_STRATEGIES` 注册表内），默认版本在主进程启动时准备、其它版本在各自 host 内准备，缺权重回退 legacy；一个数据版本一个进程通过 `process.env` 的 `ECON_VERSION` 等实现，是隐性契约。
- AlphaArk 专项测试 `25/25` 通过；本轮未改动运行时代码。

## AlphaArk 站位生成托管到房主浏览器（2027-01-02，一期）

- 方案：站位生成器（`GenRS`）托管到房主浏览器 Worker，服务器只保留对局状态与校验；协议、入口与回退见 `docs/BOT-STRATEGIES.md` §9 与 `docs/REFACTOR-EXECUTION-PLAN.md` 同名一节。
- 服务端：`server/match/match/genrs.js`（`MatchGenRs`）、`shared/protocol.js`（`b.genrs` / `b.genrsCancel` / `b.genrsResult`）、`server/match/Match.js`、`match/platform.js`、`match/intents.js`、`match/prep.js`、`match/rehearsal.js`、`botAlphaArk.js`（`prepEnd` 优先托管，失败回退本地 Worker）、`server/index.js` + `server/http/static.js`（`/alphaark/gen/`、`/alphaark/placement.genrs`）、`server/lobby.js`（`botGenRs`）。
- 服务端回退保证：超时（默认 8000 ms）、`error: true`、结果不可用、房主变更、prep 结束或对局销毁都解析为 `null` 并让服务器自己的 Node Worker 跑同一请求；托管结果经 `sanitizeGenRsResult()` 与 `genCheck()` 双重校验。
- 浏览器：`public/js/battle/genrs.js` + `genrsWorker.js`，`public/js/main.js` 接入；`server/ai/alphaark/gen/genrs.js` 去掉静态 Node import，可在浏览器 Worker 里用字节构造 `GenRs`。
- 二期（`pickBand` / `pickCard` / `prepBegin` 经济决策托管）只有设计稿：`docs/ALPHAARK-HOST-STRATEGY-DESIGN.md`，未改经济策略。
- 验证：新增 `test/match/genrs-delegate.test.js`、`test/match/genrs-client.test.js`、`test/server/genrs-static.test.js`、`test/match/alphaark-genrs-delegate.test.js`、`test/sim/genrs-worker.browser.test.js`；真实 Chrome 用例（`SIM_E2E=1`）通过，浏览器 plan 与 Node 一致。
- 未部署、未推送。

## AlphaArk 策略模型推理托管到房主浏览器（2027-01-02）

- 在站位托管（§9）之上，把 AlphaArk 注意力网络的全部正常路径前向（经济循环每步、个人悬赏选择、策略抽卡）委托给房主浏览器 Worker：S2C `b.model`、C2S `b.modelResult`、S2C `b.modelCancel`（`server/match/match/model.js` `MatchModel`）。
- 服务器只发送张量 + 候选特征（约 5 KB/次），收回 `logits` / `value` 后自行 softmax/argmax 并应用动作；`sanitizeModelResult()` 校验候选数一致与有限数。超时 4000 ms、`error: true`、无效回复、房主变更、prep 结束/对局销毁都立即回退服务器网络；连续 2 次失败后本局熔断。
- `server/ai/alphaark/econ/full/attn/attn.mjs` 去掉静态 Node import 并导出 `buildAttn(spec, f32)`；`static.js` 提供 `/alphaark/econ/` 与 `/alphaark/model/<slug>.<tag>.{bin,json}`；`lobby.startMatch` + `host/proxy.js` `wireOptions` 让进程内与 hosted 房间都携带 `botModel` / `botGenRs`。
- 浏览器：`public/js/ai/model.js` + `modelWorker.js`，`main.js` 接入并在离开对局页/掉线清理。
- 持久缓存：`model.js` 与 `genrs.js` 在内存之外使用 Cache Storage（`sp-alphaark-v1`）按带 tag 的 URL 缓存权重/放置包，重开页面或每开新一局都不再重复下载；替换文件后 tag 变化自动失效。真实 Chrome 用例验证第二个页面零网络请求。
- 仍由服务器网络：制度的 `coreValue` / `diyChoice` 同步钩子；`pickBand` 本身是规则选择无前向。
- 验证：`test/match/model-delegate.test.js`、`test/match/model-client.test.js`、`test/match/alphaark-model-delegate.test.js`、`test/sim/model-worker.browser.test.js`、`test/server/genrs-static.test.js`。
- 未部署、未推送。

## 本地真机验证（2027-01-02）

- 环境：`SP_REAL_E2E=1`、`SP_BOT_REHEARSAL=host`、`SP_ALPHAARK_REHEARSAL=0`、`SP_ALPHAARK_GEN_RS=<repo>\training\.runs\fork-act2\genrs\placement-act2.genrs`，默认版本模型权重已安装（`/alphaark/model/` 自动提供）。
- `test/ui/real.e2e.test.js`：solo 两回合通过（95.6 s）；co-op 双人 + AI（`SP_REAL_ROUNDS=2`）通过（219.9 s），期间房主浏览器承担 AI 座位的前向与放置请求。
- 测试侧修正（仅测试代码）：co-op 循环里刷新动作的触发条件从第 3 回合改为第 2 回合（`refresh()` 在资金不足时返回 false，短回合运行也能覆盖）；`deployFromHand` 拖动后方向轮在负载下未弹出时，重新取点再拖一次并等 6 s。
- 浏览器 Worker + 持久缓存：`test/sim/model-worker.browser.test.js`、`test/sim/genrs-worker.browser.test.js`（`SIM_E2E=1`）通过，第二页面零网络请求。
- 未部署、未推送。

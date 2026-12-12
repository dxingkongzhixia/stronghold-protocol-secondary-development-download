# 测试系统（TESTING）

<!-- doc: role=ops status=current -->

> **唯一入口**。测试的分层、命令、门禁、golden 规则、浏览器约定、CI 与不稳定项都在这里；其它文档只做指针
> （`AI-AGENT.md` 是速查，`README.md` 是索引）。
>
> 一句话：**代码 + 测试是最终事实**。文档只描述系统，不写死数量——文件/用例的清单一律由
> [`TEST-INVENTORY.md`](TEST-INVENTORY.md)（自动生成）给出。

## 0. 更新策略（代码变，测试必须跟着变）

测试不是一次性的快照，而是**代码的契约**。一次改动包含三件事：改代码、改/加测试、必要时改文档——**同一个提交**，
不允许“先红着，回头再说”。

| 情形 | 必须怎么做 |
|---|---|
| 行为 / 数值 / 规则变了 | 先写一个**会失败**的回归（红），再改代码到绿；断言写清期望与实际 |
| 只改实现、行为不变 | 测试**不许动**；动了就是行为变了，回到上一行 |
| 数据/文案/UI 结构变了 | 同一次改动更新对应断言；**不要**为了变绿而放宽断言或跳过 |
| 功能删除 | 同一提交删除它的测试；不允许留下永久 skip |
| 临时跳过 | `{ skip: '<原因>（issue #N）' }`——原因与工单号必须写出来，且要有恢复条件；带原因的 skip 受 `test/tools/skip-budget.test.js` 的 44 条预算约束（只降不升） |
| 移动 golden | 先归因（§6），代码与 golden 分两个提交 |
| 新增/拆分/改名测试文件 | 跑 `npm run test:inventory` 重新生成清单（否则 `npm test` 会红） |
| 函数变大 | 单函数**自有逻辑行**（扣除嵌套函数、注释和空行）超过 **300** 视为超预算：不得新增、不得变大；`npm run complexity:check` 对照 `tools/complexity-budget.json`，存量大函数只许缩小 |
| 改了文档 | 跑 `npm run docs:check`；涉及命令/路径的，守卫测试会核对 |
| 浏览器 UI 改动 | 同步 `data-testid` / 角色 / aria 的契约（§5），并跑 smoke；深水区跑 `test:e2e:assets` |

**选择器契约**：浏览器用例只依赖 `data-testid`、ARIA 角色/`aria-label`、以及**用户可见文案**。不要拿布局类名
（`.gm__gear`、`.x.y`）当契约——它们会随着样式重排改变，这正是过去一批 e2e 失效的原因。产品侧改名/删除
`data-testid` 时，同一次改动更新用例；新增交互入口时优先给它一个 testid。

**动态来源**：`docs/INDEX.md`（文档 front-matter）与 `docs/TEST-INVENTORY.md`（测试清单）都是生成的；
`docs:check` / `npm test` 会拒绝过期版本。命令、工具路径、版本号由 `test/docs/docs-facts.test.js` 对照真实文件校验。

## 1. 分层

| 层 | 入口 | 跑什么 | 何时必须 |
|---|---|---|---|
| **单元 / 集成** | `npm test` | 引擎单步、整局虚拟时间、假 PIXI、插件/工坊纯函数 | 每次改动 |
| **快速档** | `npm run test:fast` | `test/fast.list`：文档、i18n、经济、版本数据、golden fast 子集（≤2 分钟） | 本地循环 |
| **golden 语料** | `npm run test:golden` | 固定场景的确定性摘要（默认 + 规程；CI 跑完整语料） | 碰玩法/数值/kit/bot |
| **浏览器 smoke** | `npm run test:browser:smoke` | mock 页面：协议启动、快捷键、设置入口、异形屏适配、标题/安装、一局交互 | 碰 `public/**` / `server/http` |
| **素材 e2e** | `npm run test:e2e:assets` | 真服务器 + 素材：standin / spectator / teammate-loadout / leftovers / watch-bonds | 碰联机/观战/配装 |
| **native room** | `SP_NATIVE_E2E=1 npm run test:e2e:assets -- --native` | 多浏览器原生房间（3–8 分钟/文件） | 碰 native 房间 / 委托 |
| **文档守卫** | `node --test test/docs/*.test.js` + `npm run docs:check` | 链接、编码、路径、措辞、front-matter、索引、测试清单 | 碰任意 `docs/` |

CI 只守前三层 + smoke（§8）；素材与 native 是本地/夜间通道，不阻塞发布。

## 2. 改了什么 → 必跑什么

| 改动 | 最小集合 |
|---|---|
| `server/sim/**`、`shared/**`、规则/数值/kit | `npm run test:fast` → 相关 `test/sim|content` → `npm run test:golden`（移动则归因） |
| `server/match/**`、bot、经济 | `test:fast` + `test/match/*` + golden（对局族） |
| `public/js/**`、`public/css/**`、`public/dev/**` | `test:fast` + `npm run test:browser:smoke`；深水区 `test:e2e:assets` |
| `server/http/**`、CSP、静态资源 | `test:fast` + `npm run test:browser:smoke` + 相关 `test/plugins/csp.test.js` |
| `docs/**` | `npm run docs:check` + `node --test test/docs/*.test.js` |
| CI / 工具 / 打包 | `node --test test/tools/ci.test.js test/tools/package*.test.js` + `npm run test:inventory` |
| 任意提交前 | `npm test`（本地 6 seeds；发布前 `MATCH_SEEDS=20 npm test`） |

## 3. 命令

| 目的 | 命令 |
|---|---|
| 全量 | `npm test`（**不含 golden 语料**；`--test-timeout=600000` 兜底挂起；本地 full-match **6 seeds**） |
| 发布前全量 | `MATCH_SEEDS=20 npm test` |
| 快速档 | `npm run test:fast`（≤2 分钟） |
| 覆盖率趋势 | `npm run coverage`（只统计 `server/sim` + `shared`；约 4–6 分钟，**只作趋势，不设门槛**） |
| 单个 CI 分片 | `npm run test:shard -- 2`（1..4，与 `ci-shards.json` 同一张权重表） |
| 单文件 / 单条 | `node --test test/match/bot.test.js` · `node --test --test-name-pattern="bench shed" test/match/bot-smarter.test.js` |
| golden | `npm run test:golden` · `npm run golden` · `node tools/golden.mjs --update`（先归因） |
| golden 归因 | `npm run golden:attrib -- --paths server/sim` |
| 浏览器 smoke | `npm run test:browser:smoke`（29 组，两组并行后各 ≤5 分钟，**不需要素材**）· 分组：`-- --group pre\|match` |
| 素材 e2e | `npm run test:e2e:assets`（需 `public/assets` + Chrome；`-- --native` 加三条 native） |

> 性能帧预算单独用 `RENDER_PERF=1`（`RENDER_E2E=1` 只跑功能渲染；本机/CI 性能阈值不同，不要混在一起）。
>
> **浏览器二进制**：`CHROME_PATH` → `.cache/browsers/` → 系统 Chrome/Edge → PATH；`npm run setup:chrome` 可把 `chrome-headless-shell` 下到缓存（git-ignored，不入库）。浏览器测试一律 `domcontentloaded` + 显式等待，不用 `networkidle0`；`test/tools/sleep-budget.test.js` 冻结 `test/ui` + `test/e2e` 的 `sleep()` 上限（527，只减不增）。
| 挂起监视 | `npm run test:guard -- -- node --test --test-force-exit <file>`（整轮超时硬停 + 进程表，exit 3） |
| 文档守卫 | `node --test test/docs/docs-links.test.js test/docs/docs-consistency.test.js test/docs/docs-paths.test.js test/docs/docs-mojibake.test.js test/docs/docs-facts.test.js` |
| 生成型文档 | `npm run docs:index`（`INDEX` + `TEST-INVENTORY`）；`npm run docs:check` 校验 |
| 手机矩阵 | `npm run check:mobile` |
| Lint / 类型 / 导入 | `npm run lint`（0 error，warning 预算 **180**，只降不升）· `npm run typecheck` · `npm run check:imports` |
| 复杂度预算 | `npm run complexity`（报告）· `npm run complexity:check`（超过 300 逻辑行的新函数/变大 → 红；存量见 `tools/complexity-budget.json`） |
| 数据重建 | `node tools/build-data.mjs --offline`（必须零 diff） |
| 上游侦察 | `node tools/check-upstream.mjs` |

为什么 `--test-concurrency=4`：默认按核数并行时，几十个 CPU 密集整局模拟互相抢核，lobby/心跳/限流会超时。
本地想更稳可用 `--test-concurrency=1`；浏览器套件**默认顺序跑**（多页面 headless 会互相抢）。

覆盖率的用法：看末尾 `all files` 的 line / branch 百分比与**新模块是否 0%**；不追求数字好看，也不为覆盖写无意义断言。

## 4. 写测试的约定

- `node:test` + `node:assert/strict`；一个文件一个主题；文件头注释写**为什么**（问题/报告号）。
- 用现成夹具，不要自己搭局：
  - `test/match/harness.js` → `makeMatch()`（整局、虚拟时间、`h.run()` / `h.toPrep()`）
  - `test/helpers/battleHarness.js` → `makeBattle()`
  - `test/render/fakepixi.js` → `installFakePixi()` / `fakeViewCtx()`
  - `test/mobile/matrix.mjs` → `VIEWPORTS` / `MIN_VIEWPORT` / `SAFE_AREA`
  - `test/studio/` → 工坊纯函数（gate / key / PNG 校验 / 目标索引）
- **确定性**：随机只从 `m.rng*` / 固定 seed；不 `sleep`、不读系统时间、不依赖文件 mtime。
- **外部资源缺失自己 skip**：素材、Chrome、`var/` 缺失用 `skip`（带原因），不是失败。
- **断言可诊断**：写清期望与实际（`round ${r}: ${x} fights as its pick`）。
- **静态计数不进断言**：数量类结论由生成清单或运行时读取，不写死在测试/文档里。

## 5. 浏览器 e2e 约定

- 页面 URL 带 `?e2e=1`（`public/js/e2eMode.js` 关掉**入口动画**与首个**美术资源**弹窗）；开局用
  `test/helpers/appBoot.mjs`（`openApp` / `createRoom` / `openSettings`），端口用
  `test/helpers/browserServer.mjs` 的 `startBrowserServer()`（Chrome 禁用端口会重试）。
- **场地视图异步挂载**：拖拽 / `piecePoint` / 画布点击前先 `waitForSelector('.gm canvas, .gm .ff-piece')`。
- **渲染模式**：CI 无 GPU 用 SwiftShader；本机默认硬件（`CI=1` 或 `SP_GL=swiftshader` 才强制软件渲染）。
  观战复制体可能是 **DOM fallback**（没有 canvas）：画布点单位的断言按渲染模式跳过并记录，不要假装绿。
- **打开 mock 页**：新用例用 `test/helpers/mockPage.mjs` 的 `openMock(page, { base, query })`（`domcontentloaded` + 显式
  readiness），**不要再写 `networkidle0`**；需要本地供图时用 `localMirrors(page)`。存量随碰随改（`docs/TESTING-PLAN.md` 2.1）。
- **e2e 归属**：每个 `test/ui/*.e2e.test.js` 必须属于且只属于一条 lane（smoke / assets / native / local），
  由 `tools/e2e-lanes.mjs` 登记、`test/ui/e2e-lanes.test.js` 把关；新文件没有归属会红。
- **视觉契约**：颜色断言只用计算样式，或**同一元素两个状态之间的均值色变化**（`test/ui/visual-contract.e2e.test.js`）；
  不做全图像素比对，截图（`test/e2e/out/`）只作证据。
- **配装视图**：产品默认 `deck`；测试在 `localStorage['sp.pref.loadout.view'] = 'list'` 下使用列表选择器
  （`Client` / `appBoot` 已默认写入）。
- **名字带“博士”前缀**：`pub.players[].name` 是 `博士凯尔希`；断言用后缀匹配，不要写死短名。
- 素材 e2e 用 `npm run test:e2e:assets`（每文件 600s 单测超时 + 25 分钟硬停）；`native-room` 用 `SP_NATIVE_E2E=1`。

## 6. golden 规则（硬约束）

1. 任何移动 `test/golden/*.json` 的改动必须**归因**：只回退该项 → 零差异。
2. 归因成立后，**代码与 golden 分两个提交**；golden 提交信息写清原因与受影响的族。
3. 禁止手改 golden 输出；禁止为了变绿放宽断言或跳过用例。
4. 纯显示层的事件计数也算移动，同样归因。
5. 自动归因：`npm run golden:attrib -- --paths <你的改动>`（保存 diff → 只回退你的路径 + 保留 HEAD 金标 → 基线必须
   匹配 → 恢复你的路径但**仍用 HEAD 金标** → 必须失配，证明 diff 确由你的改动移动 → 最后把重算后的金标放回工作区）。

## 7. 不稳定项（先按环境排查，别误判成回归）

| 现象 | 原因 | 处置 |
|---|---|---|
| `visualSet` 的压缩缓存 ctime | Windows 时间戳粒度 | 复跑 |
| `robustness` 偶发超时 | 性能基线受负载影响 | 单跑确认 |
| `fetch` 撞 “bad port” | `port: 0` 落到 undici 禁用端口 | 用 `test/helpers/localFetch.js` |
| 浏览器套件 skipped | 无 Chrome / 无素材 | 设 `RENDER_E2E=1` 并准备素材；smoke 是常开子集 |
| 多个 headless 页面互相抢 | 并发渲染/CPU | 浏览器套件 `--test-concurrency=1` |
| `ERR_UNSAFE_PORT` | `port: 0` 落到 Chrome 黑名单（5060/5061/6000…） | 用 `startBrowserServer()` |
| 一个 Chrome 70%+ CPU | 曾强制 SwiftShader（软件 WebGL，约 5 核） | 本机走硬件；仅 CI/`SP_GL=swiftshader` 用软件 |
| 点击落在遮罩上 | 入口动画 / 美术资源弹窗 | `?e2e=1` + `appBoot` |
| 测试“还在跑”其实挂起 | 单测死循环 / 泄漏的 server/browser | `--test-timeout=600000`；整轮用 `test:guard`（exit 3 需人工看） |
| CI 上 `test/**` 大面积 skip | CI 显式 `SP_E2E=0` / `RENDER_E2E=0` | 预期行为，见 §8 |
| 浏览器套件 `networkidle0` 导航超时 | 页面预热 ~140 MiB 美术并探测远程镜像；冷缓存 / 断网时网络迟迟不空闲 | 改成 `domcontentloaded` + 显式 `waitForSelector`（见 `screen-fit.e2e.test.js`），不要靠「网络空闲」 |
| 美术资源等不到（`/hudPanel/trans_*` 等） | 客户端先探 `/asset-mirrors.json` 里的远程镜像，每个 15 s；离线 / 冷中继时本地回退来不及 | 测试里把 `/asset-mirrors.json` 应答成 `{ sources: [], fullSources: [] }`，强制本地服务器供图 |
| 拦截导航后大厅一直 `reconnecting` | DevTools 合成的 HTML 文档没有真实响应头，Chrome 的 Local Network Access 检查会拦 `/ws`（`ERR_BLOCKED_BY_LOCAL_NETWORK_ACCESS_CHECKS`） | 不要用 `req.respond` 伪造页面；需要「坏 HTML」时测 `ui/ensureStylesheet.js` 这类纯函数 |

### 7.1 浏览器套件分诊（2026-11-23）

按「30 分钟修不好就删 / 裁」清理长期红、又不在 CI 的用例。**修掉的**：`feedback1-secret-shop` / `feedback1-tactic`
（`networkidle0`），以及此前的 `screen-fit` / `mock.e2e` 的 emote/exit（同因）。

**删 / 裁的**（连同重加条件）：

| 用例 | 处理 | 原因 |
|---|---|---|
| `emotes.e2e` 的 in-match 气泡 | 删除该条（UI kit 用例保留） | mock 的 `variant=emote` 只在启动时 `store.set` 一次 emote，气泡 3 s 过期；冷缓存下对局页挂载晚于 3 s，`.team__bubble` 永远等不到（30 s 超时） |
| `capsule-motion.e2e` | 删除文件（静态侧 `test/ui/capsule-motion.test.js` 保留） | 三条用例都读 `/hudPanel/trans_*` 资源条目；远程镜像探测离线时先超时（5×15 s），场景看起来永远没加载 |
| `inspect-range.e2e` | 删除文件 | 注入真实 COMBAT 快照后点击单位：`.dpanel` 出现，但 `.ff-tile.is-range` 不再出现；需产品侧确认 COMBAT 下是否还应高亮攻击范围 |
| `text-scale.e2e` | **已修复并恢复**（in-match 部分） | 真问题曾抓在 **145 → 164 px**（特大字号下商店栏被 funds 与 remain 的行高撑高）。修复：`game-shop.css` 给 `.funds` 固定 `2.24rem`、`.shopbar__remain` 固定行盒；`test/ui/text-scale.e2e.test.js` 已回 CI（match 组），旧 CSS 下会红。大厅/弹窗那半未恢复（冷启动进大厅要标题流程，mock 页不建模） |

重加条件：气泡类 → mock 每 ≤1.5 s 重发或延长 TTL；美术类 → 先强制本地供图（上一行）；行为类 → 产品确认后按新契约重写。

**skip 预算**：`test/tools/skip-budget.test.js` 统计**带原因的** skip 标记（`skip: '…'` / `t.skip(`，不含
`skip: !ENABLED` 这类环境门），2026-11-23 为 **44**，只降不升；加一条 skip 必须同时删一条或下调预算。

**第二轮分诊（2026-11-23，32 个未归属）**：`match-info` / `round30-tools` 进 smoke；其余登记在
[`tools/e2e-lanes.mjs`](../tools/e2e-lanes.mjs) 的 `LOCAL_ONLY`（真服务器 + 美术、慢、或需要产品结论），由
`test/ui/e2e-lanes.test.js` 把关。

**第三轮分诊（2026-11-23，8 个本地红）**：全部是**旧 UI 契约漂移**，不是线上功能故障。按 30 分钟法则删除；
重加条件都是「按当前选择器 / 文案 / 注入方式重写，并走 `openMock()`」。

| 用例 | 删除原因 | 重加条件 |
|---|---|---|
| `bond-audio` | 大厅模式卡 `.mode-card 独立模拟` 已不可点（大厅改版） | 按当前模式卡重写 |
| `community-controls` | `[data-tab="diy"]` 不存在（社区页签改版） | 按当前页签重写 |
| `i18n` | 语言切换钉死旧文案「开始」，现为「进入作战」 | 文案改为 key 断言，覆盖五种语言 |
| `modal` | 共享 Modal 键盘边界的等待条件 5 s 超时 | 按当前 Modal 结构重写 |
| `playtest2` | >5 分钟挂起（mock 注入与当前 harness 不符） | 改为驱动 mock 状态（`__MOCK__.mutate`） |
| `playtest5-ui` | 「844×390: bench 0 89% free」布局断言失败（整备区改版） | 按当前整备区几何重写 |
| `playtest6-ui` | `networkidle0` 导航超时（本轮未改用 `domcontentloaded`） | 用 `openMock()` 重写 |
| `stats-overlay-css` | `.st .st-tab` 不存在（统计页改版） | 按当前统计页重写 |

`inspect-range` 不是删除而是**重写**：原用例把真实战斗快照注入 PREP mock 页，而 harness 现在会覆盖 `match.public`
并丢弃 prep 期间的战斗快照，屏幕停在 PREP；改用 mock 自带的 COMBAT 阶段后通过（范围数学仍由静态
`test/ui/inspect-range.test.js` 覆盖）。

### 7.2 覆盖率基线（趋势，不设门槛）

`npm run coverage` 只跑 `test/sim` + `test/content`，报告过滤 `server/sim` + `shared`；
`test/sim/robustness.test.js` 被排除——它的预算是墙钟毫秒，插桩后必然失真（实测 0.62 vs 0.55 ms/tick），
`--keep-perf` 可强制包含。

| 日期 | line | branch | funcs |
|---|---:|---:|---:|
| 2026-11-23 | **87.51%** | **84.26%** | **87.99%** |

用法：只对比趋势，**新模块 0% 是最有用的信号**；不设门槛、不为覆盖写无意义断言（`TESTING-PLAN.md` WS3）。

## 8. CI（`.github/workflows/ci.yml`）

| job | 跑什么 | 说明 |
|---|---|---|
| `test`（ubuntu + windows） | `node tools/ci-shards.mjs --run <n>`（4 片，不含 golden 语料）+ 服务器冒烟 | `CI=1`、`SP_E2E=0`、`RENDER_E2E=0`、`MATCH_SEEDS=20` |
| `golden` | `npm run test:golden` + `npm run golden` + 规程语料 | 完整语料；漏重算在这里红 |
| `tooling` | `npm run lint`（预算 180）+ `npm run complexity:check`（函数 300 行预算）+ `check:imports` + `typecheck` | 不跑游戏 |
| `node 24 (guards)` | CI 布线 + 文档/打包门禁 | 轻量通道 |
| `mobile-audit` | `npm run check:mobile` | 截图作 artifact |
| `browser-smoke-pre` | `npm run test:browser:smoke -- --group pre` | 预游戏 + 大厅 + 本局信息 + 统计 7 组，并行 job；截图 artifact |
| `browser-smoke-match` | `npm run test:browser:smoke -- --group match` | 局内 21 组 + 视觉契约，并行 job；截图 artifact |

**夜间素材 lane**：`.github/workflows/nightly.yml` 每周一 02:00（北京）跑 `npm run test:e2e:assets`（真服务器 + 720 MB
美术，5 个联机套件），上传 `test/e2e/out`；失败自动开一个 issue（已存在就不再开）。手动入口：Actions →
**Nightly asset e2e** → Run workflow。这段不在 PR 阻塞链里（`docs/TESTING-PLAN.md` WS1.3）。

## 9. 新增测试放在哪

| 改了什么 | 放哪 | 参考 |
|---|---|---|
| 规则 / 数值 / kit / 敌人 | `test/content/` 或 `test/sim/` | `test/content/kits_alt_t5.test.js` |
| 对局 / 经济 / bot | `test/match/` | `test/match/bot.test.js`、`test/match/harness.js` |
| 渲染 / HUD / 插值 | `test/render/`（纯逻辑）或 `*.browser.test.js` | `test/render/attack-rate.test.js` |
| 插件 / Keel / 内容集 | `test/plugins/`、`test/keel/` | `test/plugins/manifest.test.js` |
| 工坊后端 | `test/studio/` | `test/studio/gate.test.js` |
| 手机 / 响应式 | `test/mobile/` + `public/dev/mobile-audit.html` | `docs/MOBILE-UI.md` §7 |
| 文档 | `test/docs-*.test.js`（一般只改内容） | `docs/README.md` §7 |

新增/拆分文件后：`npm run test:inventory`，再按 §2 跑最小集合。

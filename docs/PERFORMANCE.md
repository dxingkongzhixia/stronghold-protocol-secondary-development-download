# 性能与加载（PERFORMANCE）

<!-- doc: role=ops status=current -->

> **唯一入口**：首屏/重复访问/运行时帧率/服务端 bot CPU/启动与内存的**基线、目标、方案与度量方法**都在这里。
> 代码行为、规则与 golden 不在本文范围；性能改动不得改变它们。
>
> 基线日期：**2026-11-22**。数字或方案变化时更新 §1 / §9；度量方法见 §7。

## 0. 规则

1. **先量再改**：同一台机器、同一命令、同一场景下对比；记录原始 JSON，不凭感觉。
2. **性能改动不改行为**：golden、数据产物、sim 结果、bot 胜率都不因优化而变；必须变的先单独讨论。
3. **每一阶段都过门禁**：`npm test` + `npm run test:browser:smoke`；渲染改动再加 `RENDER_E2E=1` 的截图/帧率对比。
4. **不做未授权的上线**：本文只描述方案；部署仍按 `AI-WORKFLOW.md`，需要 owner 明确点头。
5. **预算优先于“感觉快”**：新增性能回退测试后，超过预算要修代码或降级，不是改预算。

---

## 1. 基线（2026-11-22，本机实测）

### 1.1 方法与环境

| 项 | 值 |
|---|---|
| 客户端首屏 | 本地服务器 + headless Chrome + CDP 网络节流；清空缓存；1280×720 / DPR 1 |
| 网络场景 | LAN；以及 20 Mbps 下行 / 5 Mbps 上行 / 50 ms RTT（HTTP/1.1 模拟） |
| 生产协议 | 已确认 **ALPN h2**；文本响应 brotli 正常 |
| 静态依赖图 | acorn 递归解析 `public/js/main.js` 的静态 import（不含动态 import） |
| 运行时 | `node tools/perfbench.mjs`（headless Chrome，CPU 1×/4×/6×） |
| 服务端 | `node tools/botbench.mjs`；真实启动计时到 `/healthz` 200 |

### 1.2 首屏

| 指标 | 值 |
|---|---|
| `main.js` 静态依赖图 | **224 个模块**，3.0 MiB raw / **914 KiB br** |
| `index.html` 引用 CSS | 25 个文件，736 KiB raw / 148 KiB br |
| 首屏请求（到可操作） | **250 个**（216 JS + 26 CSS） |
| 首屏传输 | **1.46 MB** |
| FCP / 可操作（LAN） | 268 ms / **522 ms** |
| FCP / 可操作（20 Mbps、50 ms、h1） | 516 ms / **4.3 s** |

**白屏首帧（2026-12-10）**：`index.html` 的外链 CSS 要等网络往返，之前刷新会先出现约 0.25–0.5 s 的纯白页。现在 `<head>` 内联一段关键样式（`html/body` 深色底 + `.boot` 深色启动页、六边形/标题的占位尺寸），样式表到达后照常覆盖；刷新首帧直接是深色启动页，不再闪白。见 `public/index.html`。

可延迟模块的独占成本（静态 import 改动态 import 后首屏可省下）：

| 模块 | 独占模块数 | raw | br |
|---|---:|---:|---:|
| `public/js/screens/game.js` | 49 | 608 KiB | 185 KiB |
| `public/js/screens/loadout.js` | 7 | 110 KiB | 32 KiB |
| `public/js/audio.js` | 3 | 101 KiB | 28 KiB |
| `public/js/battle/runner.js` | 4 | 86 KiB | 25 KiB |
| `public/js/ui/codex.js` | 2 | 78 KiB | 19 KiB |
| `public/js/content.js` | 2 | 58 KiB | 15 KiB |
| `public/js/ui/allianceScene.js` | 1 | 56 KiB | 16 KiB |
| `public/js/screens/stats.js` | 1 | 39 KiB | 11 KiB |

> 只把对局界面与它独占的 49 个模块改成按需加载，首屏就少 **49 个请求 / 608 KiB raw / 185 KiB br**。

### 1.3 首访美术预热

`public/js/main.js` 的 `preloadArt()` 当前使用 `collectArtUrls(manifest, 'all')`：

| 范围 | 图片数 | 体积 |
|---|---:|---:|
| `all`（当前预热） | 2521 | **138.9 MiB** |
| `boot`（仅图标/头像） | 1494 | 50.9 MiB |
| 其中角色头像 | 425 | 24.7 MiB |
| 其中敌人图标 | 253 | 10.6 MiB |

首屏不显示这 678 张头像/敌人图标，却全部进入后台预热。当前有 boot gate + CDN 镜像兜底，但移动网络/流量敏感用户仍然承担 139 MiB 的后台下载。

### 1.4 重复访问

| 指标 | 值 |
|---|---|
| 第二次打开（缓存已存在） | 仍然 **250 个请求** |
| 第二次传输 | 仍然 **1.43 MB** |
| 原因 | `server/http/files.js` 对 `.html/.js/.mjs/.css` 返回 `Cache-Control: no-store` |

`public/js/ui/buildGuard.js` 已负责“部署后旧页面”的提示/刷新，因此这里有优化空间；但这是既有设计取舍，改动前必须做 A/B（§3.3）。

### 1.5 客户端运行时（`tools/perfbench.mjs`）

| 场景 | fps | p95 | 备注 |
|---|---:|---:|---|
| 1× CPU，普通战（19 单位） | 118–144 | 7 ms | 高端桌面 |
| 4× CPU，普通战 | 40 | 41.6 ms | 11.5% 帧 >33 ms |
| 4× CPU，2 人联防（冷样本） | 18 | 83 ms | 含场景加载长任务 |
| 4× CPU，2 人联防（预热后） | 37.7 | 41.7 ms | 20.6% 帧 >33 ms |
| 6× CPU + low，普通/联防 | 15.9 / 19.3 | 118 / 69 ms | 低端近似 |

预热后的 CPU profile：

| 区域 | 占比 |
|---|---:|
| `frameBody`（Pixi 渲染前的 JS） | **41.7%** |
| Pixi render | 27.0% |
| `units.js` update | **17.4%** |
| Spine pose | 11.1% |
| sim | 3.9% |
| three.js board | 2.2% |

**结论：瓶颈是渲染/视图更新，不是 sim。** 冷样本中的长任务主要来自 3D 场景/纹理加载。

### 1.6 服务端 bot 与启动

| 指标 | solo | coop4 |
|---|---:|---:|
| bot 准备 CPU p50 / p95 | 266 / 532 ms | 171 / 344 ms |
| 其中 rehearsal p50 | 123 ms | 115 ms |
| heuristics p50 | 51 ms | 18 ms |
| 每局 bot 准备总 CPU | 3.55 s | 6.68 s |

| 启动指标 | 值 |
|---|---|
| 启动到 `/healthz` 200 | **1.54–1.60 s** |
| RSS（启动后） | 222–277 MB |

Match 已把 rehearsal 切成时间片，不会让单个回调跑完整场战斗；高并发时仍是 CPU 压力。

### 1.7 数据与素材

| 项 | 值 |
|---|---|
| `GAME_FILES`（16 个数据文件） | 7.49 MiB raw / **420 KiB br** |
| `data/assets.json` | 1.82 MiB raw / 96.5 KiB br（本地）；生产视图 br 约 248 KiB |
| `chess.json` / `backups.json` | 各约 2.1 MiB raw / 100 KiB br |
| 素材总量 | 1.53 GB（32,641 文件） |
| PNG 总量 | **519.8 MB**（头像/敌人图标是主要首访项） |
| WebP 总量 | 141.9 MB |
| MP3 总量 | 328.1 MB（首访不加载） |
| Spine `.skel` | 195.3 MB |

### 1.8 已确认不需要改的

| 项 | 结论 |
|---|---|
| 生产 HTTP/2 | **已启用**（ALPN h2）；不需要为了模块数量再上 h2 |
| 文本压缩 | 请求带 `Accept-Encoding` 时 br/gzip 正常；图片不压缩是正确的 |
| WebSocket 压缩 | permessage-deflate + context takeover 已做；实测 3,339 KiB → 284 KiB |
| 服务端启动 | 1.55 s 可接受，排在 P2 |

---

## 2. 目标与预算

| 层 | 目标 | 当前 |
|---|---|---|
| 首屏请求（冷） | ≤ 210；P1 后 ≤ 25 | 250 |
| 首屏传输（冷） | ≤ 1.3 MB；P1 后 ≤ 0.9 MB | 1.46 MB |
| 4G/50 ms 可操作（h1） | ≤ 3.5 s；P1 后 ≤ 2.5 s | 4.3 s |
| 重复访问传输 | ≤ 50 KB（304/缓存） | 1.43 MB |
| 首访后台美术流量 | ≤ 20 MB（默认） | 139 MiB |
| 4× CPU，普通/联防 | p95 ≤ 33 ms | 41.6 / 41.7 ms |
| 6× CPU + low | p95 ≤ 50 ms | 118 / 69 ms |
| bot 准备 CPU p95 | ≤ 250 ms 或 worker 化 | 344–532 ms |
| 空闲启动 RSS | < 300 MB；4 房 soak 无持续增长 | 222–277 MB |

---

## 3. P0：低成本、先做（预计 2–3 天）

### 3.1 按路由拆分客户端代码

**做什么**

- `public/js/main.js` 中静态导入的以下模块改为按需 `import()`：
  - `screens/game.js`（含对局界面与 `battle/runner.js`）
  - `screens/loadout.js` / `screens/loadoutDeck.js`（干员调配）
  - `ui/codex.js`、`screens/stats.js`（图鉴/统计）
  - `ui/allianceScene.js`、`content.js`（按房间内容/场景）
- 进入房间时预取 `screens/game.js` + `battle/runner.js`（`requestIdleCallback`，不阻塞房间界面）。
- 保持 `audio.js`、`screens/title.js` 静态（标题音乐/首屏需要）。

**预期**

- 首屏模块 224 → 约 150–170；请求 250 → 约 190–210。
- 首屏传输约 1.2–1.3 MB；4G/h1 可操作约 3.5–3.8 s。
- 生产 h2 下请求数收益较小，但解析/执行 CPU 明显下降。

**验收**

- `node tools/perfbench.mjs` 的 4×/6× 无回归。
- 进入对局无额外等待感（进房预取生效）。
- `npm run test:browser:smoke` 通过。

### 3.2 合并 CSS

**做什么**

- 新增构建步骤（计划 `tools/build-css.mjs`），按 `index.html` 的现有顺序合并：
  - `public/css/app.css`：基础 + 首屏
  - `public/css/app-game.css`：对局相关，进房加载
- 首屏只保留 1–2 个 `<link>`；开发模式仍可直接引用源文件。
- 需要时把关键首屏 CSS 内联到 `index.html`。

**预期**

- CSS 请求 26 → 2；传输字节基本不变（148 KiB br），减少 24 个 RTT/请求。
- FCP 小幅下降。

**验收**

- 首屏、房间、对局、结算的视觉回归（截图）。
- 样式顺序不变（合并顺序 = 原 `<link>` 顺序）。

### 3.3 缓存策略 A/B：`no-store` → `no-cache`

**做什么**

- 将 `server/http/files.js` 中 `.js/.mjs/.css/.html` 的 `Cache-Control` 从 `no-store` 改为 `no-cache`（保留 ETag/Last-Modified 重新验证）。
- A/B 指标：
  - 第二次访问的 304 数量、传输量、可操作时间；
  - `buildGuard` 在部署后是否仍能触发刷新；
  - 同一次页面加载中是否出现新旧模块混用。
- 若不接受 `no-cache`，改用 §4.2 的 Service Worker（按 build tag 缓存）或 §4.1 的 hash bundle。

**预期**

- 第二次传输 **1.43 MB → 约 5–20 KB**。
- LAN 重复访问可操作 0.66 s → 约 0.4 s；生产 h2 下接近瞬时。

**风险**

- 这是对现有“每次取最新代码”策略的改动；必须用真实部署 + `buildGuard` 验证。保留可快速回退的开关。

### 3.4 收窄首访美术预热

**做什么**

- `preloadArt()` 默认只预热标题/大厅当前可见的图片；头像、敌人图标按需加载。
- 进入房间时预热本局可能用到的干员/敌人图标。
- 保留“玩家选择缓存到本地”时的全量后台缓存（这是明确的选择）。

**预期**

- 默认首访后台流量 139 MiB → **约 10–20 MB**。
- 移动网络下不再与 JS/数据抢带宽；首屏时间基本不变。

**风险**

- 依赖“预热过才不闪图”的界面需要占位图/渐显；复用 `installImageFallback`。

---

## 4. P1：结构性优化（预计 3–5 天）

### 4.1 生产构建 bundle + content hash

- 以 `public/js/main.js` 为入口，使用 esbuild（devDependency，计划）：
  - `--bundle --splitting --format=esm --minify`
  - 输出 `public/dist/<entry>.<hash>.js` + 按路由 chunk
- 生产 `index.html` 引用 hash 入口；开发/测试继续用原生模块。
- 构建时 alias `preact` / `htm`；插件与内容集的运行时动态模块保持 URL 加载。
- hash 产物配 `Cache-Control: immutable`。

**预期**

- 首屏请求 ≤ 25；JS 传输约 0.6–0.8 MB。
- 4G/h1 可操作约 2–2.5 s；生产 h2 约 1.2–1.8 s。
- 重复访问接近 0 请求。

**风险**

- 构建/调试复杂度、source map、动态 import/插件 UI 兼容；必须保留“不 bundle”的开发开关。

### 4.2 Service Worker 缓存 App Shell（可选替代 bundle）

- 现有 `public/sw.js` 只缓存 `/assets|/fonts`（`/vendor` 不带内容哈希，留给服务器的 `no-cache` 重新验证）。
- 扩展到 `/js|/css|/shared|/sim|/data`，缓存名带 `/healthz` 的 build tag：
  - 新 build → 新 cache；旧 cache 在 activate 时删除。
  - cache-first + 后台更新。
- 收益接近 bundle 的“重复访问”部分，但首次仍需下载全部模块。

### 4.3 数据拆分

- `GAME_FILES` 7.49 MiB raw / 420 KiB br，其中 `chess.json`、`backups.json` 各 2.1 MiB。
- 拆为索引 + 详情：
  - `chess.index.json`（商店/列表/基础字段）
  - `chess.details/<id>.json`（详情面板首次打开时取）
  - `backups` 同理。
- 首屏只加载 `config` / `assets`；进房 warm 索引；详情按需。

**预期**

- 进入对局的数据传输下降 40–60%；首屏影响有限（P1 后段）。

**验收**

- `node tools/build-data.mjs --offline` 不改 `data/`；golden 与数据守卫全绿。

---

## 5. P2：运行时与服务端（预计 1–2 周）

### 5.1 客户端渲染（最高运行时优先级）

目标：4× CPU 普通/联防 p95 ≤ 33 ms；6× CPU + low p95 ≤ 50 ms；预热后无 >100 ms 长任务。

按 profile 下手：

1. **`units.js` update（17.4%）**
   - 离屏/被遮挡单位跳过视图更新；远处单位降低动画/血条刷新频率。
   - 合并同帧的 transform / 文本更新。
2. **Spine pose（11.1%）**
   - 非焦点、远处单位以 30 Hz 更新 Spine；扩大 impostor 适用面。
   - 检查 `pickImpostorInterval` 在 loadLevel 3 是否足够激进。
3. **`frameBody`（41.7%）**
   - 找出每帧重复计算的静态几何/排序/可见性，移到状态变化时。
   - 低质量下更早降级粒子/官方特效。
4. **自适应降级**
   - 评估 `adaptLoad` 在 loadLevel 2/3 更早降 renderScale、关闭阴影/官方特效的阈值。
5. **对局加载抖动**
   - 冷样本 783–1702 ms 长任务主要来自 3D 场景/纹理；分帧/分块加载，先画 2D 地块再替换。

**验收**

- `node tools/perfbench.mjs` 固定 4×/6× 两组，p95 回归 >10% 红。
- `RENDER_E2E=1` + 截图对比，画面不变。

### 5.2 服务端 bot CPU

现状：rehearsal 占大头（p50 115–123 ms），heuristics 只占 18–51 ms。

选项（按收益/风险排序）：

1. **Worker 线程**：bot rehearsal 放 worker pool，主线程只收结果；工程量大但最彻底。
2. **rehearsal 结果复用**：相同 board/shop/round 状态复用；需要完备的状态键。
3. **降低默认 rehearsal 数**：行为/强度会变，必须 owner 同意，并用 `node tools/botbench.mjs --compare old.json new.json` 对比胜率/回合数。
4. **更细的时间片**：降低单片预算，减少对 10 Hz `m.public` 的抖动。

**目标**：单次 bot prep p95 < 250 ms；4 人房并发时主线程无 >50 ms timer 延迟。

### 5.3 启动与内存

- 1.55 s 启动可接受；若要 <1 s：
  - 延迟加载非启动路径（`server/studio`、`server/plugins/forgeImport` 等）。
  - 数据文件按需读取。
- 加 soak：4 个 coop4 房间跑 30 分钟，记录 RSS / 事件循环延迟 / bot 队列。
- 目标：空闲 <300 MB；4 房 <450 MB；无持续增长。

### 5.4 备战 → 战斗的敌人模型预热（2026-12-09 已做）

**现象**：休整期结束、下一局战斗开始时，新一波敌人的模型要等到开战后才下载/解析，画面先出占位、随后才“长出来”，观感是这一局加载卡而慢。

**实测**（本机 headless Chrome + 真服务器、独立模拟两回合，注入 PerformanceObserver / rAF 采样；`m.private.nextEnemies` 在备战期已经给出下回合阵容）：开战 2 s 后 `assets.spine.stats()` 仍是 `ready 0 / loading 5 / failed 2`——五只敌人的骨架全部在开战瞬间才开始加载，其中两只还失败重试。备战期的棋子只引用了自己的模型，LRU 里没有任何敌方骨架。

**改法**：`public/js/render/app.js` 的 `setPrep` 拿到 `nextEnemies` 后调用新增的 `warmEnemySpines()`：按 `assets.spineEntry(enemyKey)` 解析出模型，`assets.spine.acquire()` → `release()` 只做预热（不画、不碰模拟），骨架留在 LRU 空闲预算（`SPINE_IDLE_BYTES` 48 MB，远大于一回合的模型）。**一次只预热一个**、间隔 150 ms：一次性并发解析 5 个曾在备战期造成 447 ms 长任务，串行后长任务消失。同一阵容不重复预热（签名去重）。

**效果**：开战 2 s 时 `ready 5/5`（第二回合 `9/9`），`loading 0`、`failed 0`；开战前后无 ≥80 ms 长任务、无 ≥80 ms rAF 间隙（改前实测备战期有 447 ms 长任务 + 488 ms 掉帧，改后为 0）。

**后续（2026-12-10，现场录屏复核）**：预热只解决了“敌方模型后到”，切换本身还有一次**整场重建**——`enterBattle` → `clearViews()` 把备战棋子全部销毁，战斗首帧再创建；新视图的 `fadeIn` 从 0 开始（`units.js`：0→1 用 0.25 s），所以录屏里 7.15 s 整场空、7.35 s 干员半透明、7.5 s 才实心。修法：`enterBattle` 记录备战期已在场的单位 uid（`carriedFadeIds`），战斗首帧为这些单位直接置 `fadeIn = 1`（不再整场淡入）；之后真正加入的单位（购买/召唤）仍正常淡入。动画/部署 clip 不变。

**同日修正**：第一版直接拿备战 `piece.uid` 去比战斗视图 id，但战斗 id 是模拟自己的序号（`players.js`：`id: ++_idSeq`，`uid` 才是棋子 uid），所以全都没匹配上；另外客户端会先收到一个 `meta.units` 为空的 `enterBattle`、随后才收到带单位的那个，早先的 `prepPieces` 已被清空。最终实现抽到 `prepWarm.js` 的纯函数 `carriedBattleIds(prepUids, units)`：按 `uid` 配对、产出战斗 id；`carriedUids` 跨两次 `enterBattle` 保留到真正映射成功。`test/render/prep-warm.test.js` 覆盖 id≠uid、无匹配、空列表。（该函数随后被 2026-12-11 的“视图接管”取代，已删除。）

**第二次尝试（已放弃）**：曾把备战棋子视图保留到战斗模型就绪（`retiredViews`），但本地迭代显示：当战斗的 `meta.units` 晚到/为空时，替身会在 1 s 后消失，反而更糟；最终没有采用，代码回到 `clearViews()`。

**最终修正（同日 14:xx，现场录屏 142144 复核）**：官方客户端在开战时**没有**任何部署/转场特效——查了本地客户端的 fx 索引（无 `battle_start` / `combat_start` 类转场 prefab）和 HUD 资源（只有 `hudPanel/bg_battle`、`roundStartDialog/*`，即回合开始横幅），所以开战应是“直接切换 + 作战开始横幅”。我们闪的根因在模拟的初始事件：`Battle._deploy` 给每个初始单位发 `deploy` 事件，渲染层把它当成新部署——`UnitView.onDeploy()` 把 `fadeIn` 重置为 0（于是又淡入一次），`fx.deploy` 再播一次落地光柱。修法：第一帧战斗快照记下初始单位 id（`startDeployIds`，1.5 s 窗口），这些单位的 `deploy` 事件只保留官方部署天赋（`wiring.deploy`），跳过 `onDeploy` 与 `fx.deploy`；第一帧的所有视图直接 `fadeIn = 1`。之后购买/召唤/再部署仍正常播出。实现细节：初始单位的 `spawn` 事件和 `deploy` 事件在同一批、且 `spawn` 先到，所以除第一帧快照外，也要在 `spawn` 里把“开战窗口内的己方单位”记进 `startDeployIds`——只靠 `syncBattle` 的第一帧标记已经太晚。

**同批**：业主指出顶栏“闪电”按钮（TD-5 的「生效中的效果」入口）不在需求内，已从 HUD 移除；`ui/buffDialog.js` 保留但暂无入口。

**视图接管（2026-12-11，替换“整场重建”）**：`enterBattle` 不再先 `clearViews()` 再为每个战斗单位新建视图。新增 `render/app/info.js#takeOverPrepViews`：仅对**真实战斗**（非侦察 `prep` 板）、**自己棋盘上**、`uid` 与身体 / 星级 / 时装都匹配的棋子，从 `views` 取下 `p:<uid>` 视图；`UnitView.adoptBattle(info)` 把同一个视图改挂到战斗单位 id（模型和 SpineActor 不重建），补齐 `maxHp / dir / skillIndex / atkInterval` 等战斗状态，保持 `fadeIn = 1` 并标 `_seen`（首帧不再淡入、也不会被当作占位）。其余视图仍照旧销毁重建；侦察板、队友单位（各玩家 `uid` 会重复）、飞行 / 形态单位一律不接管。收益：开战不再有一帧内构造十几个 SpineActor 的卡顿；慢客户端即使先收到 `units` 为空的 meta，带单位的 meta 仍会走既有的补齐重建路径，干员不会消失。`test/render/prep-adopt.test.js` 覆盖接管与所有拒绝条件。
**购买干员卡顿 / 商店模型预热（2026-12-27 实测与修正）**：真实服务器（本地 `server/index.js` + 无头 Chrome，RTX 4060 D3D11）逐段计时：`g.buy` 服务端 `Match.handle` 0.2–0.7 ms、`m.private` 约 1.8 KB，排除服务端；模型已在 Spine LRU 时，确认购买（第二下）整帧 17 ms、无 >50 ms 长任务，`SpineActor` 由缓存骨架构造约 0.4–1.2 ms——热路径本身不慢。卡顿来自**冷模型**：原先 `warmShopSpines` 在商店变化后等 350 ms 才开始、每 150 ms 才预热下一个（4 个模型最后一个 800 ms、含奖励 5 个 950 ms 才起步），刷新后立刻确认（第一下选中、第二下购买）必然撞上首次下载 / 解析骨架 / 上传贴图 / 编译着色器那一帧；此外预热只按 `data.chess(id)` 的默认模型取键，**补位（stand-in）、自选（DIY）和已选皮肤**画的是另一套骨架，这些购买每次都冷加载；同一商店在长备战里被 LRU 淘汰后也不会再预热。修正：`render/prepWarm.js` 增加 `shopSpineOffers`（按商店卡实际展示的记录解析补位 / 自选，并带玩家皮肤）与 `createShopWarm`（商店变化 60 ms 后起步、每 60 ms 一个，旧列表的待执行步骤立即失效；同一列表只在 LRU 丢掉模型且无在途加载时重热；诊断/销毁时 `dispose`），`render/app.js` 的 `warmShopSpines` 改用它；`warmPreviewSpines` 透传 `{ skin }` 并按骨架去重。实测真实对局第一回合：旧预热 4 个商店模型到 1.81 s 才全部就绪，新预热第 4 个 1.36 s 就绪（且同时加载了刚买下的第 5 个模型），刷新后的起步等待由 350 ms 降到 60 ms。`test/render/prep-warm.test.js` 覆盖新解析、皮肤透传、时序 / 取代旧预热 / 淘汰重热 / dispose。

### 5.5 对局流程卡顿专项（2026-12-31 审计，2027-01-01 实施）

**现象**：生产对局中人类玩家明显感到卡顿（购买/操作延迟、团战帧感差）。四路只读审计（客户端渲染/UI、网络/协议、服务端对局热路径、生产负载）后按“不改变玩法/输出”逐项减负：

- **服务端 bot 热路径**：AlphaArk economy attn 前向重写（8 输出打包权重面板、WeakMap 复用 scratch、去掉 QKV 拆分、末层 LN 原地；`server/ai/alphaark/econ/full/attn/attn.mjs` 与训练侧副本保持一致，golden 逐位一致，p50 1.59–1.69×）；`prepBegin` 每个 economy step 都 `yield` 而不是每 6 步，避免 72–535 ms 主线程阻塞；`prepEnd` 改走 `createRehearsalSteps` 的 8 ms 切片 job（`prep.js#settleJob`）并透传 `botRehearsalDelegate`，不再一次性同步跑 6 场排练；`formationRelations` 预计算，路由不再每次分配；无观察者时 `_notifyPrepScouts` 直接返回。
- **网络与协议**：`m.private` 加入 delta 通道白名单，减少整帧重发；`_sendPrivate` 复用已编码字符串；HTML/JS/CSS 从 `no-store` 改为 `no-cache`（保留 ETag/304 与部署后刷新守卫）。
- **客户端**：`render/app.js` 缓存 host 尺寸、拖拽目标签名去重、tile 特效空跑早退；`tiles.js` 高亮相同则跳过重绘；`screens/game.js` 面板盒用 ResizeObserver/useLayoutEffect 替代 render 期布局读取，战斗快照 5 Hz 合并处理并缩小 `match.battle` 订阅（新增 `screens/game/battleView.js`）；`standInTags` 批量读 rect；prefab `view.js`/`hud.js` 用 WeakMap 缓存索引；`Countdown` 同一秒不重绘；`data.js` overlay 列表记忆化。
- **可观测性**：新增 `server/perf/loopMonitor.js`（`monitorEventLoopDelay` 10 ms，5 s 滚动窗口）；`/healthz` 增加 `perf.loop`/`perf.heap`；match host 心跳附带 `perf.maxMs/p99Ms`，超过 `SP_PERF_LAG_WARN_MS`（默认 100 ms）告警；bot 侧 `SP_PERF_LOG=1` 输出 `rehearseMs`。

**本地实测**：服务端+网络目标测试 77/77；客户端定向 37/37、23 文件 281 测试（277 pass / 4 skip）、宽渲染 UI 2660 测试仅 3 个既有无关失败，`RENDER_E2E` 31 项 0 fail，tsc 0 error，eslint 0 error。`coop4:FUNNY` alpha-ark botbench 改动前后 leaks 相同、errors 0、14 轮，整局墙钟 38.2 s（原 71.9 s），bot prep CPU 39.8 s（原 72.35 s）。`solo:ABYSS` seed 101（genrs）14 preps、13 轮、24 leaks、errors 0、墙钟 22.4 s。

**已部署（2027-01-01 00:55，代码 `85d943247`，build `2996b573b9e4`）**：生产已上线本次对局流程卡顿专项 + 房主浏览器排练下放 + 后台实时开关（`server.sh` 写入 `export SP_BOT_REHEARSAL=host`，`GET /admin/api/bot-rehearsal` 返回 `{ok:true,mode:"auto",enabled:true}`）；旧 pid 925394 → 931125，健康检查/日志正常；详见 `docs/DEPLOYS.md`。本地验证与改动见上。

**2027-01-01 房主浏览器排练下放（通用版，开关 `SP_BOT_REHEARSAL`）**：修复 hosted 房间（内容集/版本房）此前未转发 `hostId` 与 `setHost`、导致房主浏览器排练永远收不到任务的问题；lobby 统一解析 `SP_BOT_REHEARSAL=host|on|1|true|yes` / `off|server|...`（默认关）并显式随 `botRehearsalDelegate` 下发所有 Match；`requireCs` 不再一刀切阻止排练，只含数据的房间内容集由房主页面已校验的数据在 Worker 里模拟（带 `cs`/`vs`），含脚本/native 或页面未加载时客户端立即回 `error` 由服务端接管。开关关闭即完全回到服务端排练；本地验证见 `test/match/alphaark-rehearsal-delegate.test.js`、`test/match/rehearsal-client.test.js`、`test/server/test-mode.test.js`、`test/sim/rehearsal-worker.browser.test.js`。**后台独立开关**：`/admin`「界面」→「Bot 彩排下放」通过 `GET|POST /admin/api/bot-rehearsal` 读写 `var/bot-rehearsal.json`（`auto`/`on`/`off`），优先级高于 `SP_BOT_REHEARSAL`，对新开对局即时生效、无需重启；说明见 `docs/DEPLOY.md`「Bot rehearsal delegation switch」与 `test/server/bot-rehearsal-mode.test.js`。

---

## 6. P3：素材层（收益大、周期长）

- 头像/敌人图标 PNG（425 + 253 张，约 35 MiB）转 WebP/AVIF；目标 -50% 以上。
- 头像提供 1x/2x DPR 变体，按设备像素比选择。
- 检查大图（场景 `scene.bin`、`lm*.png`，单张 5 MB 级）是否可按需/分块。
- 音频 328 MB MP3 首访不加载；已有 `/media` 路由，保持按需。

---

## 7. 度量与门禁

### 7.1 现有工具

| 命令 | 用途 |
|---|---|
| `node tools/perfbench.mjs` | 真实战斗帧时间（1×/4×/6× CPU，可 `--profile`） |
| `node tools/botbench.mjs` | bot 准备 CPU、决策时间、胜率/回合数 |
| `npm run test:browser:smoke` | 首屏 + 一场 mock 对局的浏览器 smoke |
| `RENDER_E2E=1 node --test test/render/battle-perf.browser.test.js` | battle-perf 页的浏览器断言 |
| `npm run complexity:check` | 函数复杂度预算（与性能无关，但防止热路径函数失控） |

### 7.2 计划新增

- `tools/loadbench.mjs`：本地服务器 + Puppeteer + CDP，输出 cold LAN / cold 4G / repeat / cache 四组 JSON。
  - 指标：请求数、encoded/transfer、FCP、可操作时间、按类型分组。
- 提交 `test/e2e/out/perf/baseline.json`，作为 perfbench/botbench/loadbench 的对比基线。
- CI：先做 nightly/手动 job（机器差异大），稳定后再考虑 PR 必跑；PR 阶段可只跑 smoke。

### 7.3 记录格式

每次优化提交附：

```text
场景 / 机器 / 命令
before: fps p95, 请求数, 传输, 可操作 ms
after:  同上
结论：保留 / 回退 / 继续
```

---

## 8. 明确暂缓

| 项 | 原因 |
|---|---|
| HTTP/2 | 生产已启用 ALPN h2 |
| WebSocket 压缩 | 已做 context takeover，收益已拿到 |
| sim 算法 | profile 仅 3.9% |
| 服务端启动 <1 s | 1.55 s 可接受，排 P2 后 |
| 全量素材转 WebP | 先做“不预加载”更划算 |

---

## 9. 进度

- [ ] P0-1 按路由拆分客户端代码
- [ ] P0-2 合并 CSS（首屏 1–2 个文件）
- [~] P0-3 缓存策略 A/B（`no-cache` + ETag；代码已改并单测，待上线 A/B）
- [ ] P0-4 收窄首访美术预热
- [ ] P1-1 生产 bundle + content hash
- [ ] P1-2 Service Worker App Shell（可选）
- [ ] P1-3 数据索引/详情拆分
- [ ] P2-1 渲染热路径（4×/6× 帧率）
- [ ] P2-2 bot rehearsal worker/缓存
- [ ] P2-3 启动与内存 soak
- [ ] P3 图片格式/DPR/大图按需

## 10. 更新记录

| 日期 | 内容 |
|---|---|
| 2026-11-22 | 建立基线（首屏 250 请求 / 1.46 MB；重复访问 1.43 MB；4× 联防 p95 41.7 ms），写入 P0–P3 方案与验收 |
| 2027-01-01 | 对局流程卡顿专项（§5.5）：economy attn 1.6×、bot prep 切片与排练 job、`m.private` delta、静态缓存 `no-cache`、客户端渲染/快照减负、事件循环与 host 延迟遥测；房主浏览器排练下放（hosted + 数据内容集）+ `/admin` 实时开关；本地验证完成并于 2027-01-01 00:55 上线（代码 `85d943247`，build `2996b573b9e4`） |

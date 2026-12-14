# AI Agent 项目开发手册

<!-- doc: role=guide status=current -->

> **适用对象**：在本仓库执行任务的 AI 代理。根目录 [`../AGENTS.md`](../AGENTS.md) 会被 OpenCode 自动加载，是**硬规则入口**；本文件是展开版的操作手册。
> **最后核对**：2026-10-25（以代码与测试为准；发现过期直接改本文件）。

---

## 0. 接到任务后的前三个动作

1. **确认仓库**（单树：检出目录本身就是 git 仓库与运行树，`.git` 在根）：

   ```powershell
   git rev-parse --abbrev-ref HEAD   # 本地 prts-plugin，跟踪 github/master
   ```

2. **确认唯一真相**：**GitHub `master` 为准**（owner，2026-12-11）。本地 `prts-plugin` 跟踪它；`gitee` 只是代码快照，不是同步源。提交、合并、推送都在当前检出里完成。
3. **找到归属文档与测试**：先用 [`QUERY-INDEX.md`](QUERY-INDEX.md)，再看 [`ARCHITECTURE.md`](ARCHITECTURE.md) 和对应模块的头部注释。**不要先读完整套 3 MB 文档**。

---

## 1. 不可违反的规则

| # | 规则 |
|---|---|
| 1 | **不部署、不重启生产、不改环境变量 / 管理令牌 / 防火墙**，除非 owner 明确同意。默认“先不上线”。 |
| 2 | 提交在当前检出里做（单树，没有第二棵镜像树）；推送以 `github/master` 为准。 |
| 3 | **绝不手改 `data/*.json`**；改 `tools/build-data.mjs` 后离线重建。 |
| 4 | Golden 语料有变化时，先在**只回退自己改动**的情况下确认归因，再单独提交重新生成；不手改 golden，不放宽引擎守卫。 |
| 5 | 不删除、不回退 [`OUR-FEATURES.md`](OUR-FEATURES.md) 的 fork 机制；不重新加入 [`UPSTREAM-MERGES.md`](UPSTREAM-MERGES.md) §0 的 never-merge 项。 |
| 6 | 只 `git add -- <自己的路径>`；工作区可能还有别人未提交的改动。 |
| 7 | commit message 一行，说清改了什么；不加 `Co-Authored-By` / `Generated with` 尾注。 |
| 8 | 文档是改动的一部分：行为、状态、命令变了就更新归属文档。 |
| 9 | 不把任何 token、密码、私钥写进仓库。 |
| 10 | 中文 Markdown / JSON 用 UTF-8 **无 BOM** 写入；不要用 PowerShell `Set-Content -Encoding utf8`。 |
| 11 | **主线仅作参考**（owner 2026-11-07）：不整支合并、不把追上游当工作项；上游改动只在需要时按本分支架构自研移植，并配我们的测试与文档。 |

---

## 2. 唯一布局（单树）

> **检出目录就是仓库，也是运行树**：`.git` 在根，`node server/index.js` 在这里跑，提交、合并、推送都在这里。
> 旧的桌面双树（`D:\DOTK\Stronghold-Protocol` + `_merge-scratch` 镜像）已于 2026-12-11 退役；没有 junction，也没有镜像步骤。

| 路径 | 角色 |
|---|---|
| `D:\DOTK\stronghold-protocol-secondary-development-download` | **仓库 + 运行树**（`.git` 在根） |
| `public/assets`、`public/fonts`、`public/vendor` | 仓库里跟踪的普通目录（素材不再用 junction 共享） |
| `.cache/`、`var/` | 本机缓存 / 运行时数据，git-ignored |

- 本地分支 `prts-plugin` 跟踪 `github/master`；`gitee` 只是代码快照（1 GB 限制，不含 `public/assets`）。
- 推送：`node tools/push-gitee.mjs`（提交已 stage 的路径 → github 主仓 → gitee 代码快照）；没有“镜像回第二棵树”这一步。
- 本地部署临时文件放 `%TEMP%`，完成后删除；远端暂存 `/root/sp-stage-*` 也删除，`/root/sp-backup-*` 保留。

---

## 3. 标准工作循环

```text
理解请求 / 复现
  → 找归属文档 + 代码 + 现有测试
  → 最小改动（先改代码，再改测试）
  → 针对性测试 → 相关套件 → 必要门禁
  → 更新文档 / 状态
  → 在当前检出 stage + commit
  → push（relay → GitHub → Gitee）
  → 汇报：改了什么、怎么验证、还有什么风险
```

### 3.1 找代码

| 要改的东西 | 入口 |
|---|---|
| 服务器 / HTTP / WebSocket / 会话 | `server/index.js`、`server/net.js`、`server/lobby.js`、`server/http/` |
| 对局、回合、经济、盟约 | `server/match/`（`Match.js` + `match/` + `player/` 方法模块） |
| 战斗模拟、伤害、buff、技能 | `server/sim/`（`Battle.js` + `battle/`、`skills.js`、`damage.js`、`content/kits/`） |
| 浏览器客户端 | `public/js/`（`screens/`、`ui/`、`render/`、`battle/`） |
| 协议 | `shared/protocol.js`（**规范**） |
| 生成数据 | `data/*.json` + `tools/build-data.mjs`（**不要手改**） |
| 插件平台 | `server/plugins/`、`shared/plugins/`、`plugins/_template/` |
| 资源 | `public/assets/`、`tools/assets/`、`docs/ASSETS.md` |

### 3.2 先写测试还是先改代码

- **规则 / 引擎改动**：优先加一个能失败的最小测试，再修到通过。
- **纯 UI / 文案**：先改，再用浏览器或现有 UI 测试确认。
- **数据 / 内容**：先确定数据来源与生成脚本，再重建并跑内容测试。
- **插件**：先 `check --strict`，再 `test`，最后 `pack`。

---

## 4. 命令速查

```powershell
# 运行
node server/index.js                 # http://localhost:3000
npm run dev                          # --watch
npm run start

# 健康 / 管理
# GET /healthz
# http://localhost:3000/admin?token=<var/admin-token.txt>
# http://localhost:3000/admin/docs

# 测试
npm test                             # 完整套件（必须用 npm test，不要裸 node --test）
node --test test/match/<name>.test.js   # 单文件
node --test --test-name-pattern="..." test/<name>.test.js

# 数据 / 内容
node tools/build-data.mjs --offline  # 必须让 data/ 逐字节不变
node tools/kit-coverage.mjs --missing
node tools/golden.mjs
node tools/golden.mjs --update       # 仅归因后，单独提交

# 质量门禁
npx eslint .
npm run check:imports
npm run typecheck
node tools/i18n.mjs check en --strict
node tools/doctor.mjs
node tools/check-upstream.mjs         # 上游侦察（仅参考，不是合并门禁）
node tools/check-delivery.mjs --live

# 插件
node tools/plugin.mjs list
node tools/plugin.mjs check <id> --strict --json
node tools/plugin.mjs test <id>
node tools/plugin.mjs pack <id> --zip

# 文档门禁
node --test test/docs/docs-links.test.js test/docs/docs-consistency.test.js test/docs/docs-paths.test.js test/docs/docs-mojibake.test.js
```

**浏览器 / E2E 默认关闭**：`SP_E2E=1`、`SP_REAL_E2E=1`、`RENDER_E2E=1`、`SIM_E2E=1`。`test/docs/docs-paths.test.js` 与 `test/tools/package.test.js` 依赖 `git ls-files`，必须在带 `.git` 的本检出里跑。

---

## 5. 任务配方

### 5.1 改一条游戏规则

1. 在 [`RULES.md`](RULES.md) 找主题对应的规范文件（`docs/design/*`、`SIM.md`、`META.md`、`DATA.md`）。
2. 在代码里找唯一实现点；不要同时改客户端和服务器两份规则。
3. 加/改测试；若影响固定种子对局，按 golden 纪律处理。
4. 更新规范文档（**当前规则**写进 `docs/design/`，历史只追加 `docs/history/`）。
5. 相关门禁：单测 → `npm test` → `node tools/build-data.mjs --offline`（若碰数据）→ golden。

### 5.2 改战斗 / 技能

- 归一化、伤害、buff、目标选择在 `server/sim/`；内容在 `server/sim/content/`。
- 技能 kit 的字段与官方数据在 `docs/SIM.md`、`docs/DATA.md`、`docs/design/engine.md`。
- 新干员端到端配方：[`NEW-OPERATOR.md`](NEW-OPERATOR.md)。
- **已上场干员的审计 / 官方化**（机制、FX、动画、音频）：[`OPERATOR-OFFICIALIZATION.md`](OPERATOR-OFFICIALIZATION.md)（先判生效套件，再一次一个干员）。
- 必跑：`node tools/kit-coverage.mjs --missing` + 对应 `test/sim/**` / `test/content/**` + golden。

### 5.3 改大厅 / 对局 / 账号 / 通知

- 平台层：`server/lobby.js`、`server/match/`、`server/admin.js`。
- 决策记录在 [`MATCHMAKING.md`](MATCHMAKING.md)（§0–§50），改动前先搜有没有既有决策。
- 前端：`public/js/screens/`、`public/js/ui/`。
- 必跑：`test/server/lobby/`、`test/match/**`、`test/server/admin.test.js`，以及受影响的 UI 测试。

### 5.4 改 UI / 渲染

- 组件与屏幕：`public/js/ui/`、`public/js/screens/`；CSS 在 `public/css/`。
- 渲染：`public/js/render/`；3D 棋盘在 `public/js/render/board3d/`。
- 文案必须走 `t()`；4 个 `public/i18n/*.json` 包（en / ja / ko / zh-TW）+ 中文源保持完整：`node tools/i18n.mjs check en --strict`。
- 若改 Hub / 主界面，看 [`UI-HUB.md`](UI-HUB.md)。

### 5.5 加 / 改内容数据

- 只改 `tools/build-data.mjs` 与源表，然后 `node tools/build-data.mjs --offline`。
- 不手改 `data/chess.json` 等生成文件。
- 内容作者的完整配方：[`CONTENT-AUTHORING.md`](CONTENT-AUTHORING.md)、[`NEW-OPERATOR.md`](NEW-OPERATOR.md)。

### 5.6 插件

- 先读 [`PLUGIN-DEV-GUIDE.md`](PLUGIN-DEV-GUIDE.md)；完整规范是 [`PLUGINS.md`](PLUGINS.md)。
- 在 `plugins/` 内工作时，同时遵守 [`../plugins/AGENTS.md`](../plugins/AGENTS.md)。
- 不提交服务器自己的 `plugins/*`（仓库只跟踪 README / AGENTS / 模板）。

### 5.7 只改文档

- 先看 [`README.md`](README.md)（文档系统）与本文件。
- 新增/移动文档时同步：`docs/README.md`、`docs/QUERY-INDEX.md`、根 `README.md`、`AGENTS.md`。
- 跑四个 docs 守卫。

---

## 6. 测试与门禁

> 完整说明（目录、golden 归因、CI 七个 job、已知不稳定项、失败排查）见 [`TESTING.md`](TESTING.md)；下表是速查。

| 层级 | 命令 | 何时必须 |
|---|---|---|
| 单测 | `node --test <file>` | 每次改动 |
| 相关套件 | `node --test "test/<area>/**/*.test.js"` | 改到该领域 |
| 全量 | `npm test` | 合并 / 发布前；大改后 |
| 数据重建 | `node tools/build-data.mjs --offline` | 碰 `tools/build-data.mjs` / 数据 |
| Kit 覆盖 | `node tools/kit-coverage.mjs --missing` | 碰 sim / 干员 |
| Golden | `node tools/golden.mjs` | 碰玩法 / 数值 |
| i18n | `node tools/i18n.mjs check en --strict` | 碰 UI 文案 |
| Lint / 类型 / 导入 | `npx eslint .`、`npm run typecheck`、`npm run check:imports` | 发布前 |
| 文档 | 四个 docs 测试 | 碰文档 |
| 上游参考 | `node tools/check-upstream.mjs` | 需要评估上游时（非门禁） |

已知基线：`test/sim/robustness.test.js` 有性能波动。`npm test` 固定 `--test-concurrency=4`（2026-10-25）：`node --test` 默认按核数并行，16 核机器上几十个 CPU 密集的 match 模拟互相抢核，lobby / 心跳 / 限流类用例会超时（整轮也更慢：10.4 min → 7.8 min，9797 项（9721 通过 / 76 跳过））。单跑某个套件想更稳可以再加 `--test-concurrency=1`。不要为了让套件变绿而放宽断言。

---

## 7. 文档同步矩阵

| 改动 | 必须同步 |
|---|---|
| 游戏规则 / 数值 / 机制 | `docs/design/*`（当前规则）、相关测试；必要时 `SIM.md` / `META.md` / `DATA.md` |
| 干员官方化修复 / 审计 | `docs/OPERATOR-OFFICIALIZATION.md`（流程与陷阱）、对应 kit、`test/content/`、render FX/Spine/audio 测试 |
| 3D 地图官方化 / 审计 | `docs/3D-MAP-OFFICIALIZATION.md`（流程与陷阱）、对应场景/材质/渲染测试 |
| 游玩方式 / 玩家可见行为 | `PLAYING.md`、`README.md`、`CHANGELOG.md` |
| 服务器 / 协议 / 数据流 | `ARCHITECTURE.md`、`docs/design/network.md`、`shared/protocol.js` 注释 |
| 数据字段 / 生成 | `DATA.md`、`tools/build-data.mjs` |
| 素材 / 提取 | `ASSETS.md` |
| 测试（新增套件 / golden / CI / 排红灯） | `TESTING.md`（唯一入口）、`test/**`、`.github/workflows/ci.yml` |
| 性能 / 加载 / 帧率 / 启动 / bot CPU | `PERFORMANCE.md`（唯一入口）；基线、预算与实施进度都在那里 |
| 插件 | `PLUGIN-DEV-GUIDE.md` / `PLUGINS.md` / `PLUGIN-API.md` / `PLUGIN-DSL.md`（按改动层级） |
| 插件内容集构建（性能 / 缓存 / 子进程 / 构建失败） | `PLUGIN-BUILD.md`（唯一归属）、`PLUGINS.md` §11、`DEPLOY.md` 的环境变量表 |
| AI 座位 / bot 策略 / 每座位覆盖 / 外部 AI 与 LLM | `BOT-STRATEGIES.md`（注册表与内置策略）、`AGENT-SEATS.md`（Agent 席位：邀请接管 bot，生产接入）、`EXTERNAL-AI.md`（sp-ai/1、传输、安全边界，开发专用）、`AI-STRATEGY.md`（示例顾问打法，不改规则） |
| 手机端 / 触屏 / 安全区 / 响应式 | `MOBILE-UI.md`（计划与验收）、`public/css/devices.css` 注释、`test/mobile/*`、`npm run check:mobile` |
| 部署 / 环境变量 | `DEPLOY.md`、`PROJECT-STATE.md`、`AI-WORKFLOW.md` |
| 当前版本 / 部署状态 | `PROJECT-STATE.md`、`CHANGELOG.md` |
| 新文档 / 移动文档 | `docs/README.md` §2/§4 与 §7.3 的登记清单：`QUERY-INDEX.md`、根 `AGENTS.md` §3、`AI-AGENT.md` §7、`archive/HANDOVER-2026-10.md`（归档参考） |

**权威顺序**：代码 + 测试 > 规范文档（`PLUGINS` / `DESIGN` / `SIM` / `META` / `DATA` / `PROTOCOL`）> 当前状态 > 历史 > 草案。历史文档不能覆盖当前行为。

---

## 8. 提交、推送与部署

### 8.1 提交

```powershell
git add -- <only your paths>
git diff --cached --check
git commit -m "type(scope): what changed"
```

### 8.2 推送顺序

1. **资源中继**（若改了 `public/assets` 等）：`node tools/push-assets-relay.mjs`
2. **GitHub 主仓库**
3. **Gitee 镜像**
4. **源码中继**（如本次会话使用）

GitHub 直连偶尔超时；可用已解析 IP 的 `git -c http.curloptResolve=...` 方式重试，不要把 IP 写进配置。

### 8.3 生产部署

**先问 owner。** 未经明确同意，不部署、不重启、不改生产环境。获准后按 [`AI-WORKFLOW.md`](AI-WORKFLOW.md) (d) 的顺序：

1. 发一条签名 `d星空之下` 的通知（普通通知即可，除非本次更新需要进更新日志）；
2. 备份；
3. 上传 delta（含 `var/music/` 等不入库资源，如适用）；
4. 只有 `server/**` / `shared/**` 变了才重启；
5. 验证 `/healthz`、`/music/index.json`、`/avatar/<file>` 等。

---

## 9. 常见陷阱

| 陷阱 | 说明 |
|---|---|
| 在没有 `.git` 的副本里提交 | 那种副本不是仓库；提交会失败或写到别处。始终在当前检出里操作 |
| 忘记同步 | 只改了一棵副本，本地 `:3000` 仍是旧代码；本项目只有一棵树，改完即生效 |
| 手改 `data/*.json` | 下次 `build-data` 会覆盖；必须改生成脚本 |
| 忽略了 build 缓存 | `/healthz` 的 `build` 在进程内缓存；只上传不重启会停留在旧值 |
| 裸跑 `node --test` | 会把 `test/fixtures/**/*.js` 当测试；用 `npm test` |
| 在无 `.git` 的副本里跑 docs 测试 | `docs-paths` / `package` 会假失败；在仓库根跑 |
| PowerShell 写中文 | `Set-Content -Encoding utf8` 会加 BOM；用 UTF-8 无 BOM |
| CRLF | 仓库以 LF 为准；编辑时保留原有行尾，提交前 `git diff --check` |
| 插件目录 | `plugins/*` 被 git 忽略（README / AGENTS / 模板除外）；不要提交服务器自己的插件 |
| i18n | 新增中文文案必须同时补 `public/i18n/*.json`，否则门禁失败 |
| 测试波动 | 性能 / 心跳类用例偶发失败；单跑确认，不要放宽断言 |

---

## 10. 结束前检查清单

- [ ] 改动只碰必要文件，没有覆盖别人的未提交工作
- [ ] 加了能防回归的测试（规则 / 引擎改动必须有）
- [ ] 针对性测试 + 相关套件通过
- [ ] 数据没有手改；需要时 `build-data --offline` 无 diff
- [ ] 文档已同步（见 §7）
- [ ] `git diff --cached --check` 干净
- [ ] commit 一行、信息准确
- [ ] 推送 GitHub / Gitee（及中继），本地与 `github/master` 一致
- [ ] 汇报里写清：改了什么、怎么验证、剩余风险、是否部署

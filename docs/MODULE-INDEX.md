# 模块文档链索引 / Module documentation chains

<!-- doc: role=entry status=current -->

> 按**模块**找资料，而不是按文档名。先选身份链（§1 真人 / §2 AI），再用 §3 的模块表落到具体文档、测试和代码。
> 权威顺序与“同题多文档以谁为准”见 [`README.md`](README.md) §4–§5；本页只做索引，不定义行为。

## 1. 真人开发者链

```text
DEVELOPER.md（上手 / 跑起来）
  → PROJECT-STATE.md（现在是什么状态）
  → ARCHITECTURE.md（代码地图）
  → §3 里该模块的「权威 → 实现 → 测试 → 代码」
  → 发布：AI-WORKFLOW.md (c)(d) + TESTING.md §6（golden）
```

## 2. AI 代理链

```text
AGENTS.md（硬规则）
  → AI-AGENT.md（操作手册：循环、陷阱、收尾清单）
  → QUERY-INDEX.md（问题 → 文档）或本页 §3（模块 → 链）
  → TESTING.md §2（改了什么 → 必跑什么）
  → 改完：AI-AGENT.md §10 清单
```

## 3. 模块 → 文档链

| 模块 | 权威 / 规范 | 实现 / 指南 | 测试 | 代码入口 |
|---|---|---|---|---|
| **服务器 / HTTP / WebSocket / 会话** | [`ARCHITECTURE.md`](ARCHITECTURE.md) · `shared/protocol.js` | [`DEVELOPMENT.md`](DEVELOPMENT.md) · [`META.md`](META.md)（视图/协议部分） | `test/lobby*.test.js` · `test/server/short-routes.test.js` · `test/client/client-static/` · `test/client-identity-*.test.js` | `server/index.js` · `server/http/` · `server/net.js` |
| **大厅 / 房间 / 座位 / 重连 / 启动闸门** | [`ARCHITECTURE.md`](ARCHITECTURE.md) · [`META.md`](META.md) | [`DEVELOPER.md`](DEVELOPER.md) · [`PLAYING.md`](PLAYING.md)（规则视角） | `test/lobby*.test.js` · `test/server/bootgate.test.js` · `test/server/auth.test.js` | `server/lobby.js` · `server/bootgate.js` |
| **对局 / 回合 / 经济 / 盟约 / 野排** | [`META.md`](META.md) · [`DESIGN.md`](DESIGN.md) → [`design/`](design/) · [`MATCHMAKING.md`](MATCHMAKING.md)（决策记录） | [`BALANCE.md`](BALANCE.md) · [`OUR-FEATURES.md`](OUR-FEATURES.md) | `test/match/`（含 `harness.js`） · `test/server/matchmaker.test.js` · `test/lobby-*.test.js` | `server/match/` · `server/matchmaker.js` |
| **战斗模拟（单位 / buff / 伤害 / 技能）** | [`SIM.md`](SIM.md) · [`DESIGN.md`](DESIGN.md) → [`design/`](design/) | [`DATA.md`](DATA.md) · [`CONTENT-AUTHORING.md`](CONTENT-AUTHORING.md) | `test/sim/` · `test/content/` · golden（§6） | `server/sim/` |
| **内容与生成数据（干员 / 敌人 / boss / 地图）** | [`DATA.md`](DATA.md) · [`DESIGN.md`](DESIGN.md) | [`CONTENT-AUTHORING.md`](CONTENT-AUTHORING.md) · [`NEW-OPERATOR.md`](NEW-OPERATOR.md) · [`OPERATOR-OFFICIALIZATION.md`](OPERATOR-OFFICIALIZATION.md)（已上场干员审计/官方化） · [`3D-MAP-OFFICIALIZATION.md`](3D-MAP-OFFICIALIZATION.md)（3D 地图/场景/地块官方化） · [`research/`](research/) | `test/data/` · `test/content/` · `test/versions/` | `tools/build-data.mjs` · `data/` · `server/sim/content/` |
| **浏览器客户端（屏幕 / UI / 状态）** | [`ARCHITECTURE.md`](ARCHITECTURE.md) · [`UI-HUB.md`](UI-HUB.md) | [`DEVELOPMENT.md`](DEVELOPMENT.md) · [`SPECIAL-UI.md`](SPECIAL-UI.md) | `test/ui/`（纯逻辑与 e2e） · `test/client/client-static/` | `public/js/` |
| **渲染 / 特效 / 动画** | [`ASSETS.md`](ASSETS.md)（Battle effects） · [`SIM.md`](SIM.md) §9 | [`PERFORMANCE.md`](PERFORMANCE.md) · [`OPERATOR-OFFICIALIZATION.md`](OPERATOR-OFFICIALIZATION.md) §5–§6 · [`3D-MAP-OFFICIALIZATION.md`](3D-MAP-OFFICIALIZATION.md) | `test/render/` · `test/render/fx-*.test.js` | `public/js/render/` |
| **手机 / 响应式 / 触屏** | [`MOBILE-UI.md`](MOBILE-UI.md) | `public/css/devices.css` · `public/dev/mobile-audit.html` | `test/mobile/` · `npm run check:mobile` | `public/js/ui/device.js` · `public/css/devices.css` |
| **素材 / 皮肤 / 音频 / 本地提取** | [`ASSETS.md`](ASSETS.md) · [`SKINS.md`](SKINS.md) | [`RELAY.md`](RELAY.md) | `test/assets*.test.js` · `test/data/skins.test.js` · `test/local-extract*.test.js` | `tools/fetch-assets.mjs` · `tools/local-extract/` · `data/assets.json` |
| **插件 / Keel** | [`keel/FEATURES.md`](keel/FEATURES.md) · [`keel/MANIFEST-V3.md`](keel/MANIFEST-V3.md) · [`keel/CONTRACTS.md`](keel/CONTRACTS.md) · [`keel/RUNTIME.md`](keel/RUNTIME.md) | [`keel/QUICKSTART.md`](keel/QUICKSTART.md) · [`PLUGIN-DEV-GUIDE.md`](PLUGIN-DEV-GUIDE.md) · [`PLUGIN-GUIDE.md`](PLUGIN-GUIDE.md)（不写代码） | `test/plugins/` · `test/keel/` · `test/plugin-*.test.js` | `server/plugins/` · `shared/keel/` · `plugins/_template/` |
| **插件 v2 兼容参考** | [`PLUGINS.md`](PLUGINS.md) · [`PLUGIN-API.md`](PLUGIN-API.md) · [`PLUGIN-DSL.md`](PLUGIN-DSL.md) | [`keel/COMPAT-V2.md`](keel/COMPAT-V2.md) | `test/plugins/` | `server/plugins/` · `shared/plugins/` |
| **AI 座位 / 机器人 / 外部 AI** | [`BOT-STRATEGIES.md`](BOT-STRATEGIES.md) · [`AGENT-SEATS.md`](AGENT-SEATS.md) · [`EXTERNAL-AI.md`](EXTERNAL-AI.md) | [`AI-STRATEGY.md`](AI-STRATEGY.md) | `test/match/bot*.test.js` · `test/server/agent-llm.test.js` · `test/server/bot-strategy-startup.test.js` | `server/match/bot*.js` · `server/ai/` |
| **账号 / 社区 / 统计 / 管理页** | [`PROJECT-STATE.md`](PROJECT-STATE.md) · [`ARCHITECTURE.md`](ARCHITECTURE.md) | [`DEVELOPER.md`](DEVELOPER.md) | `test/server/auth.test.js` · `test/server/community.test.js` · `test/server/server-stats.test.js` · `test/admin*.test.js` | `server/db.mjs` · `server/auth.js` · `server/community.js` · `server/stats.js` · `server/admin.js` |
| **i18n / 文案** | [`I18N.md`](I18N.md) | [`PACKS.md`](PACKS.md) | `test/i18n*.test.js` · `node tools/i18n.mjs check en --strict` | `public/i18n/` · `data/i18n/` · `tools/i18n.mjs` |
| **测试系统 / CI / golden** | [`TESTING.md`](TESTING.md) · [`TESTING-PLAN.md`](TESTING-PLAN.md) | [`TEST-INVENTORY.md`](TEST-INVENTORY.md)（生成） | `test/ci*.test.js` · `test/tools/skip-budget.test.js` · `test/docs-*.test.js` | `tools/run-tests.mjs` · `test/` · `.github/workflows/` |
| **发布 / 部署 / 运维 / 回滚** | [`AI-WORKFLOW.md`](AI-WORKFLOW.md) (c)(d) · [`DEPLOY.md`](DEPLOY.md) | [`PROJECT-STATE.md`](PROJECT-STATE.md) · [`DEPLOYS.md`](DEPLOYS.md) · [`RELAY.md`](RELAY.md) · [`WINDOWS.md`](WINDOWS.md) | `test/tools/push-gitee.test.js` · `test/tools/push-assets-relay.test.js` · `test/tools/check-delivery.test.js` | `tools/push-gitee.mjs` · `tools/push-assets-relay.mjs` · `scripts/` |
| **性能 / 首屏 / 帧率** | [`PERFORMANCE.md`](PERFORMANCE.md) | [`TESTING.md`](TESTING.md) §3（覆盖率/基准） | `test/tools/perfbench.test.js` · `test/client/first-paint.test.js` · `test/client/speed.test.js` | `public/js/main.js` · `public/js/render/` · `server/speed.js` |
| **文档系统本身** | [`README.md`](README.md) · 本页 | [`QUERY-INDEX.md`](QUERY-INDEX.md) · [`INDEX.md`](INDEX.md)（生成） | `test/docs/docs-links.test.js` · `test/docs/docs-consistency.test.js` · `test/docs/docs-paths.test.js` · `test/docs/docs-mojibake.test.js` · `test/docs/docs-facts.test.js` | `tools/docs-index.mjs` · `tools/test-inventory.mjs` |
| **上游对照 / 永不合清单** | [`UPSTREAM-MERGES.md`](UPSTREAM-MERGES.md) §0 · [`UPSTREAM-REGULATION.md`](UPSTREAM-REGULATION.md) | [`UPSTREAM-DEV-TRIAGE.md`](UPSTREAM-DEV-TRIAGE.md) · `../upstream-Stronghold-Protocol/`（本地克隆） | `test/versions/versions-never-merge.test.js` · `test/tools/check-upstream.test.js` | `tools/check-upstream.mjs` |
| **工具链 / 数据来源 / 本地客户端** | [`TOOLKIT.md`](TOOLKIT.md) · [`DATA.md`](DATA.md)（build-data provenance） | [`ASSETS.md`](ASSETS.md) · [`DEVELOPMENT.md`](DEVELOPMENT.md) | `test/tools/toolkit.test.js` · `test/data/data.test.js` | `tools/toolkit.mjs` · `tools/toolkit/registry.json` · `tools/local-extract/` · `tools/fetch-assets.mjs` · `tools/build-data.mjs` |

## 4. 维护

- 新增模块或移动归属文档时，改本页 §3，并按 [`README.md`](README.md) §7.3 登记（`QUERY-INDEX`、`AGENTS.md` §3）。
- 本页是自由文档（`test/docs/docs-consistency.test.js` 不钉措辞）；路径与链接由 `docs-links` / `docs-paths` 校验。

# AlphaArk 策略决策托管到房主浏览器：状态机拆分设计（二期）

<!-- doc: role=plan status=current -->

更新时间：2027-01-02

状态：**M1 已按「模型前向托管」落地**（见下方「实施进展」与 `docs/BOT-STRATEGIES.md` §10）；原「动作提案」式状态机拆分
仍未实施，作为后续 M2/M3 的方向保留。一期（站位生成 `GenRS` 托管到房主浏览器 Worker）已实施，见
[`docs/BOT-STRATEGIES.md`](BOT-STRATEGIES.md) §9。

## 实施进展（2027-01-02）：模型计算全部交给房主

- 已落地：`b.model` / `b.modelResult` / `b.modelCancel`（`MatchModel`）把注意力网络的每次前向（`prepBegin` 经济循环、
  个人悬赏选择、策略抽卡）交给房主浏览器 Worker。服务器只发送张量 + 候选特征，收回 `logits`/`value`，自己 softmax/argmax
  并把动作应用到自己的状态。超时（4000 ms）、`error: true`、无效回复、房主变更、prep 结束/对局销毁都立即回退服务器网络；
  连续 2 次失败熔断本局托管。默认版本与插件/版本 match host 房间都可用（`lobby.startMatch` 下发 `botModel` / `botGenRs`，
  `wireOptions` 放行）。
- 仍由服务器网络计算：制度的 `coreValue` / `diyChoice`（同步生命周期钩子，每局仅数次前向）；未安装权重时全部前向。
- 仍由服务器执行：规则与状态（候选枚举 `C.enumerate`、`C.apply`、正规化、超时与阶段时序）。原设计的「动作提案」方案
  （浏览器跑完整经济决策）需要浏览器可运行的规则引擎镜像，复杂度高，已降级为后续可选项。
- 性能样本：单次经济决策的张量负载约 5 KB（约 33 个 token、8 个候选），一局数十到数百次前向，带宽可接受。
- 测试与细节见 `docs/BOT-STRATEGIES.md` §10。

## 目标

在保持游戏规则、对局状态权威在服务器的前提下，把 AlphaArk 机器人**经济与选择决策的计算**（`pickBand`、`pickCard`、
`prepBegin` 经济循环）也放到房主浏览器 Worker 里执行，服务器只负责：

1. 下发该 bot 座位当前可用的观测（observation）；
2. 接收并校验一组**候选动作**（符合现有 `Match.handle` 语义的意图序列）；
3. 应用或回退（超时、非法、房主离开、浏览器不能运行时由服务器自己的 Node Worker 计算同一份观测）。

不改变的部分：房间/经济/回合归属，`room.state` 字段，reconnect token，房主迁移与 AI 接管时序，sync/async 行为，
随机数来源（仍由服务器种子派生并随观测下发），以及现有 `b.genrs` 站位托管。

## 现状与耦合点

- `pickBand` / `pickCard`（`server/match/botAlphaArk.js`）：读取 `m` 与 `ps` 的完整可写对象，直接调用
  `bandDraft` / `spDraft` 相关方法；`pickCard` 用枚举候选 + attention 前向打分。
- `prepBegin`（经济循环）：最多 160 步，每步直接调用 `B.*` 的商店/购买/出售/升级方法，并依赖
  `ECON_POTENTIAL` / `ECON_CULTIVATE` 表与 `loadout.json`、`chooseCoreGroup` / `diyChoice` 等 fork 规则。
- 模块级 `ensureAlphaArkEnv(profile)` 改写 `process.env`（`ECON_VERSION` 等），隐含「一个数据版本一个进程」；
  econ 模块在 import 时按 `ECON_VERSION` 选择表。
- 模型权重与 econ 表在 `training/models/aligned/<version>`（gitignored，CC BY-NC 4.0），浏览器侧需要新增加载路径。

## 拆分原则

**服务器仍是唯一写入 `m` / `ps` 的地方。** 托管方只产出「动作提案」，不持有也不直接修改对局对象：

- 观测（S2C `b.alpha.decision`）：`{ taskId, playerId, kind: 'band' | 'card' | 'prep', state, legal, seed }`，
  `state` 是序列化后的只读快照（经济、商店、手牌、棋盘、羁绊、装备候选、已做选择），`legal` 是该阶段允许的动作
  集合（服务器枚举，相当于把 `pickCard` 的候选枚举搬到协议里）；`seed` 由服务器派生，重放一致。
- 提案（C2S `b.alpha.actions`）：`{ taskId, actions: [...] }`，每条动作是**已有玩家意图的受限子集**（例如
  `g.buy`、`g.sell`、`g.move`、`g.ready`、`g.bandPick`、`g.choice` 等，仅限当前 bot 座位、当前阶段）；
  服务器先做与人类玩家相同的 `validateC2S` + 阶段校验，再按顺序应用；任何一条非法即整批丢弃并回退到 Node Worker。
- 服务器端保留一份等价的「本地执行器」：把同一份 `state` 交给 Node 里的 AlphaArk 决策函数，产生同样的动作序列，
  用于校验（抽样重算）、超时回退与单测。浏览器与服务器跑同一份 `server/ai/alphaark/econ/*`（打包成 `/_alphaark/econ/`
  这样的只读 ESM 模块 + 权重/表静态资源，参见一期 `genrs.js` 的字节加载方式）。

## 状态机边界

| 阶段 | 决策方 | 托管任务 | 回退 | 说明 |
|---|---|---|---|---|
| `BAND_DRAFT` | AlphaArk | `kind: 'band'` | Node 本地 `pickBand` | 一次决策，候选为服务器枚举的 band 列表 |
| `SP_DRAFT` | AlphaArk | `kind: 'card'` | Node 本地 `pickCard` | 需要 attention 前向；服务器提供候选卡片特征 |
| `PREP` 经济循环 | AlphaArk | `kind: 'prep'`（流式） | Node 本地 `prepBegin` | 每轮最多 160 步；可按 `botSliceMs` 切成若干批次，每批 `actions` 应用后再发下一段观测 |
| `PREP` 站位/演练 | AlphaArk | 已有 `b.genrs` + `b.rehearsal` | 现有回退 | 本期不动 |

流式约定：批与批之间服务器把新的观测发回托管方（类似 `b.genrs`），托管方用 `taskId` + `seq` 关联；`prep` 结束时
托管方发 `actions: [{ t: 'g.ready' }]` 或明确的 `done: true`。prep 被服务器提前结束时发 `b.alpha.cancel { taskId }`。

## 时序与超时

- 沿用 `MatchGenRs` / `MatchRehearsal` 的模式：任务挂在 `m._alphaTasks`，计时 `this.later(this.scaled(ms), …)`；
  宿主变更、座位离开、prep 结束、对局 dispose 都调用 `_alphaHostChanged()` / `_cancelAlphaTasks()`，把等待解析为
  `null` 并通知 Node 回退。
- 默认超时：`band` / 单次 `card` 8 s，`prep` 每批 8 s，总时长受 prep 现有截止时间约束。
- 托管方返回任何非法、越权、重复或过期的动作 → 立即回退（不计入错误日志以外的状态）。

## 浏览器侧结构（草案）

- `public/js/ai/alphaWorker.js`：动态 `import('/alphaark/econ/index.js')` + 表/权重字节（同 `genrsWorker.js`）；
  持有按 `tag` 缓存的模型，收到决策任务后返回动作提案。
- `public/js/ai/alpha.js`（`installAlphaDecisions({ net })`）：按 `url+tag` 缓存模型包，队列上限与 `genrs.js` 一致，
  离屏/掉线清理，接入 `public/js/main.js`（与 `rehearsal` / `genrs` 并列）。
- 静态资源：`/alphaark/econ/`（仅 `.js`）、`/alphaark/models/<version>.<tag>.bin` + `meta.json`，与放置包同样
  `immutable` + tag 缓存、`SP_ALPHAARK_GEN_RS` 式的显式开关，默认关闭直到基准通过。

## 版本与环境隔离

当前的 `process.env` 单版本契约不能直接搬到浏览器（一个页面可能先后进入不同版本房间）。设计要求：
- 浏览器端按 `version` 显式传参构造 econ 环境，不读写全局 `process.env`；
- 服务器端保持现有 `ensureAlphaArkEnv`，Node 回退路径不变；
- 版本房（match host）默认不开托管，若要开启须连同版本 host 的模型准备一起设计。

## 验收与门禁

1. 单元：同一观测下浏览器提案与 Node 本地决策产生**完全相同的动作序列**（种子、版本、模式矩阵覆盖）；
2. 服务器：非法动作整批拒绝并回退、超时/房主变更/prep 结束取消、迟到回复忽略、统计（`alphaStats`）；
3. 协议：`b.alpha.*` 的 C2S 形状测试与「只能提出当前座位当前阶段动作」的白盒测试；
4. 浏览器：真实 Chrome Worker 的 `SIM_E2E=1` 用例，返回与 Node 相同的动作序列；
5. 回归：默认 `legacy` 策略、`SP_ALPHAARK_AUTO=0`、`SP_BOT_STRATEGY=alpha-ark` 回退行为不变；golden 零漂移。

## 分期

- **M0（已完成）**：站位生成 `b.genrs` 托管 + 回退 + 静态资源 + 测试。
- **M1**：`band` / `card` 决策托管（无流式），先在默认版本房间灰度，`SP_ALPHAARK_HOST_DECISIONS=off|on`。
- **M2**：`prep` 经济循环流式托管，补齐批次观测与动作校验。
- **M3**：基准（`baseline:memory`、房间启动与控制平面负载）与默认开关决策；版本房是否接入另行评估。

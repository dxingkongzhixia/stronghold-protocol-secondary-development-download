# Bot 策略（注册表、内置策略、每座位覆盖）

<!-- doc: role=reference status=current -->

> 代码：`server/match/botStrategies.js`（注册表）、`botStrategyContract.js`（契约）、
> `bot.js`（内置 `legacy` 实现 + 备战生成器）、`botPrep.js`、`botFormationCandidates.js`、
> `botAdaptive.js`、`botIoleta.js`、`botIoletaPolicy.js`、`botAlphaArk.js`（AlphaArk 经济策略工厂）。
> 外部 AI 见 [`EXTERNAL-AI.md`](EXTERNAL-AI.md)；打法与顾问见 [`AI-STRATEGY.md`](AI-STRATEGY.md)。

## 1. 为什么有策略层

AI 座位原本直接调用 `bot.js` 里的函数。现在这些调用点统一走**策略对象**（`match.bot` / `match.botFor(ps)`），
于是可以：

- 不改对局代码就替换/组合打法（`ioleta`、`adaptive`）；
- 把某个座位的决策交给外部进程（`external`）；
- 在测试日志里记录“这局用的是哪个策略”，离线重放时复现同一局。

**默认不变**：不设置任何变量时 `legacy` 就是原先的 bot，函数引用与行为完全一致。

## 2. 契约

一个策略是一个**冻结对象**，最多五个必需钩子（外加 `id` 和可选的 `decide`）：

| 钩子 | 签名 | 缺失时 |
|---|---|---|
| `pickBand` | `(m, ps) => bandId` | 继承 `legacy` |
| `pickCard` | `(m, ps, cards, available) => idx` | 继承 `legacy` |
| `prepBegin` | `(m, ps, opts) => Iterator`（**同步**生成器） | 继承 `legacy` |
| `prepEnd` | `(m, ps, job) => Iterator` | 继承 `legacy` |
| `bountyKillChance` | `(m, ps, card) => number` | 继承 `legacy` |
| `decide`（可选） | `(m, ps, {kind, valid, complete, fallback}) => boolean` | 不参与异步决策 |

规则：

- **同步生成器**：`prepBegin`/`prepEnd` 必须返回同步迭代器。返回 Promise / async generator 会被拒绝并记录
  `Bot prep hooks must return a synchronous iterator`，随后走清理并让座位 Ready——绝不在虚拟调度器里空转。
- **`decide` 返回 `true`** 表示“我异步接管，稍后调用 `fallback()` 或完成状态”；返回 `false`/不存在时，
  调用方立刻执行内置实现。外部 AI 就是靠这个钩子接入乐队、机变、备战与插件 offer 的。
- **不可变**：策略对象与其注册表都 `Object.freeze`；派生用 `defineBotStrategy({ base })`，不修改基对象。
- 钩子只允许使用**玩家可见**的信息（自己的状态、商店、公共池剩余、队友羁绊条、本回合敌人预览）。

## 3. 内置策略

| ID | 内容 | 备注 |
|---|---|---|
| `legacy` | 原始 bot（`bot.js`） | 默认；未设置或空字符串都解析为它 |
| `ioleta` | Russell 式采购（`botIoletaPolicy`） | 站位仍用 `legacy` |
| `adaptive` | 几何候选站位搜索 | 采购与选乐队仍用 `legacy` |
| `ioleta-adaptive` | 上面两者组合（组合恰好一次） | `adaptive` 的站位 + `ioleta` 的采购 |
| `external` | 外部 AI 宿主（sp-ai/1） | **只在允许的构建里注册**；发布版会自动映射回 `legacy` |

注册表顺序固定为 `legacy, external, ioleta, adaptive, ioleta-adaptive`（`external` 缺失时依次顺延）。

```js
import { BOT_STRATEGIES, getBotStrategy } from './server/match/botStrategies.js';
getBotStrategy();          // legacy
getBotStrategy('ioleta');  // 冻结的策略对象
getBotStrategy('typo');    // throw: Unknown bot strategy: typo; available: legacy, ioleta, ...
```

### AlphaArk 经济策略（`alpha-ark`，按房间版本自动切换模型，异步工厂，不在静态注册表）
**盟约（act2autochess）策略与站位（Plan A，2026-12-27）**：`server/match/nationalPlan.js` 选择主国家 P + 副职业 S 计划与开局 band（`server/match/botNationalPolicy.js` 提供 NAT_POLICY 国民路线教师）；`band_ioleta` 已接入 Rust 模拟。plan 特征（商店 16/17/18、羁绊 11/12）由 `ECON_NAT_PLAN=1` 控制；`SP_ALPHAARK_PLAN=0` 关闭计划，`SP_ALPHAARK_PLAN_BAND=1` 启用国家 band，`UPEVAL_BAND` 固定 band，默认 band 保持 `band_amiya`。act2 布局在 `prepEnd` 生成候选布局池并用服务端排练/模拟选优（`SP_ALPHAARK_REHEARSAL` 默认 6，0–8），保留 genrs 默认布局回退。新训练 run：`ppo-fork-act2-plan1`（从 align13 state 继续 40 iters，LR 1e-5，band_amiya，plan 特征开启）完成，`net_023` 导出 `export-023`，`plan1-net023-500`（key `aeb1b26c769b…`，2×500）hcClear 25.0% vs align13 21.4%（+3.6pp，p=0.0248），hidden 62.4%，FA win 68.1%，R 12.716。随后 `ppo-fork-act2-plan2`（从 `plan1/net_023.pt` 续训 200 iters ×512 局，jobs 16，LR 1e-5，band_amiya，plan 特征开启，2026-12-27 完成，0 errors）最佳 `net_199` 导出 `export-199`，eval-suite `plan2-net199-500b`（key `c9c5c8e8668a…`，2×500）hcClear 31.8% vs `plan1-net023-500` 25.0%（+6.8pp，p=0.0001），hidden 69.2% vs 62.4%（p=0.0001），FA win 73.4% vs 68.1%（p=0.0016），dmg 61.31 vs 57.79，R 13.815 vs 12.716，registry 第 1；holdout seed 9600000（500 局）hcClear 35.6% vs `plan1-net023` 30.0%，hidden 65.0% vs 64.4%，FA win 69.2% 持平，dmg 59.52 vs 58.58，R 13.681 vs 13.273；已上线（2026-12-27 20:43，生产模型 export-199，pid 855803，build d3809eceb8d4）。

**玩家房间默认接入（2026-12-27）**：启动时 `server/index.js` 为默认盟约数据加载 `training/models/aligned/act2autochess`；`V3_1` / `V3_1_1` 房间在各自的官方版本 match host 子进程里加载 `act3autochess-v3_1` / `act3autochess-v3_1_1`（一个进程一个数据版本）。`server/lobby.js`（默认版本进程内房间）与 `server/match/host/entry.js`（版本/插件 host）把准备好的 `alpha-ark` 策略挂到该局所有 AI 座位，并在构造后对每个 bot 座位调用 `setup(m, ps)`。`SP_ALPHAARK_AUTO=0` 或显式 `SP_BOT_STRATEGY=legacy` 可强制回退 legacy；`SP_BOT_STRATEGY=alpha-ark` 强制启用（该模式下默认房间也要求对齐权重，缺失时回退 legacy 并打印日志）；权重缺失或加载失败一律回退 legacy，不让房间开不起来。对局模型覆盖：`SP_ALPHAARK_NET_ACT2` / `SP_ALPHAARK_NET_V3_1` / `SP_ALPHAARK_NET_V3_1_1`，其次 `SP_ALPHAARK_NET` / `UPEVAL_NET`。

`server/match/botAlphaArk.js` 导出 `async makeAlphaArkBot({ data, model, genPorts?, genMode?, genK?, coreChoice?,
potential?, cultivate? })`，返回 `{ strategy, setup, stateOf, net, diyPool }`。它不属于 `BOT_STRATEGIES` 静态注册表
（`Object.keys(BOT_STRATEGIES)` 保持 `legacy, external, ioleta, adaptive, ioleta-adaptive`），而是把返回的 `strategy`
对象直接传给 `new Match({ botStrategy, ... })`，并在开局对每个 AI 座位调用一次 `setup(m, ps)`（选核心盟约组、
自选编配、`ps.ops`/`ps.loadout`）。`tools/botbench.mjs --bot alpha-ark` 已封装整套调用：

```bash
node tools/botbench.mjs --bot alpha-ark --version act3autochess@V3_1_1 --mode-id mode_single_20 \
  --configs solo:ABYSS --seeds 10 --json alphaark.json
```

- 策略/候选/注意力前向的纯 JS 模块与 V3_1_1 表 vendored 在 `server/ai/alphaark/econ/`，物品与自选辅助规则在
  `shared/itemRules.js`、`shared/diyBring.js`（GPL-3.0-or-later，出处与许可见 [`THIRD-PARTY-NOTICES.md`](../THIRD-PARTY-NOTICES.md)）。
- **权重不入库**：玩家房间按版本默认读取 `training/models/aligned/{act2autochess,act3autochess-v3_1,act3autochess-v3_1_1}`（路径前缀，实际文件为无扩展名的 f32 权重 + `.json`；本地外部权重，gitignored，CC BY-NC 4.0）；`tools/botbench.mjs --bot alpha-ark` 未设模型时仍回落到 `D:/DOTK/alpha-ark/models/econ-v0.3.1`。可用 `SP_ALPHAARK_NET_<VERSION>` / `SP_ALPHAARK_NET` / `UPEVAL_NET` 覆盖。`SP_POOL_FEAT` 必须与模型的
  `pool_emb` 一致（当前 v0.3.1 为 `0`）；`ECON_POTENTIAL` / `ECON_CULTIVATE` 控制 `potential`/`cultivate` 默认值。
- **站位侧车**：默认用本仓 `legacy` 的 `planLayoutSteps`；设置 `UPEVAL_GEN_PORTS` 或 `SP_ALPHAARK_GEN_PORTS`
  （逗号分隔端口）后调用 AlphaArk `training/train/gen/serve_gen.py` 的 `POST /`，返回的 `plan` 通过本仓
  `PlayerState.move` 校验并落位（`coreChoice` 默认 `model`，可用 `UPEVAL_CORE=off` 关闭）。
- **本仓适配**：核心盟约组按模型估值在 `ensureCoreBond` 前选组；`CUSTOM_CHECK` 通过 `DIYS.bring` 写入 `ps.diy`
  （`setDiy(..., { allowBot: true })`）；本仓规程原生 36x55 多区域地图与上游 19x21 训练布局不同，`setup()` 会设
  `m.mapFeatUnknown = true`，地图输入保持零行；`cands.mjs` 的 `field`/`placeLinks` 落在 `ps.deployMap()` 的边界内。
- **训练/评估环境**：AlphaArk 训练栈（Rust `sh_env` 源码、生成器、`training/econ/full/attn/ppo_attn.py`、`training/train/gen/serve_gen.py` 等）已 vendored 到 `training/`（GPL-3.0-or-later，见 `training/README.md`）；权重（`econ-v0.3.1*`、`placement-v0.2.0*`，CC BY-NC 4.0）不入库，默认从 `training/models/` 读取（忽略），可用 `ALPHAARK_ROOT` / `--alphaark` 覆盖，仅推理时更新 `SP_ALPHAARK_NET` 指向的前缀即可。
- **分叉版自建训练链路**：`training/tools/fork-data.mjs` 把规程原生 36×55 多区域关卡/波次转换成 AlphaArk Rust
  `sh_env` 可读的 19×21 标准布局（`sub_01`/`sub_02`/`sub_03` 图块拼合、部署格/装置/地图字符重映射、波次模板偏移与
  数字 motion 转字符串、`groundPaths` 重算；不改 `data/`）；`training/tools/fork-training.mjs` 建立暂存仓并用本仓
  服务端代码生成 `tables`/`diy`/`simdata`，再把 fork 特有的 `chess_char_1027_greyy2_a` / `chess_char_4231_clemnt_a`
  映射到 Rust 已实现的 `char_1027_greyy2` / `char_4231_clemnt`，丢弃 Rust 未实现的 4 个副职业、5 个 token kit 与
  11 个敌人 kit 标志。命令：`node training/tools/fork-training.mjs prepare|smoke|eval|train`；默认产物在
  `<alphaark>/.runs/fork-v3_1_1`（`--out` / `ALPHAARK_FORK_OUT` 可改；不要放本仓检出目录下，Windows 沙箱下 `sh_env`
  无法在那里创建输出文件）。`train --python <python>` 调 `ppo_attn.py`（`ALPHAARK_PYTHON` 可改，默认从
  `econ-v0.3.1.pt` 起、run 目录 `<out>/runs/<run>`），`ALPHAARK_ROOT` 指向 AlphaArk 仓库。
  **保真开关**：`SH_ENEMY_BUFFS` 留空，Rust 读取 fork `config.json` 的 `mode_single_20.enemyScale`（不套 AlphaArk 官方
  实机增益表）；`SH_HC_BRANCH` 仅在 `eval`（全六隐藏核心）设置，训练按单隐藏核心；`SH_REAL_FIXES='all,-bossclock,-poolextra'`
  保留 fork 的 2× Boss 倒计时与 500000 血池（不叠加 +1%）。修正后 100 局贪心基线（种子 9700000）FA/隐藏核心到达/
  隐藏核心通过 0.94/0.78/0.73、阵亡 0.01、均伤 189.6、0 错误（修正前 0.77/0.64/0.54、阵亡 0.17、均伤 167.9）。
  自 `econ-v0.3.1.pt` 起 14 轮×128 局 CPU PPO（先 8 轮，后以修正环境续训 6 轮，约 15.6 分钟，0 rollout
  错误，产物 `<out>/runs/ppo-local-02/cur`）：种子 9700000 由 0.94/0.78/0.73、阵亡 0.01、均伤 189.6 →
  0.91/0.83/0.77、阵亡 0.01、均伤 192.9；种子 9200000 由 0.95/0.70/0.68、阵亡 0、均伤 182.3 →
  0.95/0.84/0.76、阵亡 0、均伤 184.4（隐藏核心到达/通过提升，FA 持平或小降）。
  **本地化与 GPU**：`SH_LOADOUT` 指向本仓 vendored `server/ai/alphaark/econ/versions/v3_1_1/loadout.json`；`ECON_DIY_POOL`
  指向暂存生成的 `generated/diy_pool.json`（`stageDiyPool` 从 fork 三选池滤掉 Rust 尚未实现 kit 的 `char_1035_wisdel`，保留
  莫菲丝/赤刃明霄陈 2 项）。训练默认启用 AlphaArk 官方课程开关（`SH_HC_BRANCH='random:2'`、`SH_STAGE_W='m09:5,m12:5,m04:2'`、
  `SH_ETYPE_W='REBORN:3,FLY:2,TIMES:2,INVISIBLE:1.5'`、`SH_ITEM_W='chess_item_5_03_e_a:3'`、`ECON_TRAIN_ONLY` 列出这四项），
  `eval` 自动剥离并恢复全六隐藏核心；有 CUDA 时默认 `ECON_GPU_ROLL=1`/`ECON_BF16=1`。RTX 4060 + torch 2.14.1+cu130
  下 30 轮（最后 8 轮×256 局，约 6 分钟，GPU 更新 5-6s/轮 vs CPU 45-90s，0 错误，产物 `<out>/runs/ppo-local-02/cur`）：种子
  9700000 由 0.94/0.78/0.73、阵亡 0.01、均伤 189.6 → 0.95/0.83/0.75、阵亡 0.01、均伤 183.5；种子 9200000 由
  0.95/0.70/0.68、阵亡 0、均伤 182.3 → 0.93/0.90/0.81、阵亡 0.01、均伤 188.3（隐藏核心到达/通过继续提升，FA 基本持平）。
  **内置与收口（2026-12-21）**：`fork-training.mjs` 默认 `ALPHAARK_ROOT` 指向本仓 `training/alphaark`（可用 `ALPHAARK_ROOT` / `--alphaark` 覆盖），权重、`engine/target`、`.runs`、`data` 不入库；奖励默认按 fork 记录写入 `FORK_REWARD`（`ECON_REAL_SURV=3`、`ECON_REAL_FA=15`、`ECON_REAL_HC=15`，线性时间奖励 `ECON_REAL_TB_FA/HC=0.5`，环境变量可覆盖）；环境带 `ALPHAARK_PROFILE=vanilla:act3autochess@V3_1_1`，含插件内容集的 `--content-set` / `--cs` / `--keel` / `--plugin` 会明确拒绝 `PLUGIN_UNSUPPORTED_FOR_RUST`（当前 Rust 训练环境只覆盖 vanilla V3_1_1；插件 profile 需另建内容集暂存与 vocab/规则映射）。模拟保真同时修正 fork JS 对数字波次 motion 的处理：新增 `shared/waveMotion.js`（0=WALK、1=FLY、2=E_NUM），`normalizeRoute` / `routeByMotion` / `groundPaths` / `battle/tiles` / `studio/console` / `bot.js` 统一使用，`test/sim/wave-motion.test.js` 覆盖；原「已知差异」不再存在。
- **后续训练计划（2026-12-22 记录）**：V3_1_1 当前最佳模型为 `training/.runs/fork-v3_1_1/runs/ppo-local-02/cur`（24 轮，种子 9700000 0.94/0.87/0.75、均伤 226.3；种子 9200000 0.97/0.90/0.82、均伤 250.7），新 `ppo-fork-v3_1_1/cur` 亦可用；下一步把最佳 V3_1_1 权重接入 `SP_ALPHAARK_NET` 并用原生 `botbench --bot alpha-ark --version act3autochess@V3_1_1 --mode-id mode_single_20` 做服务端对照。V3_1 已有本地化表与 0 错误模型，但偏弱（0.35/0.09/0.07 与 0.47/0.14/0.14），下一步在 V3_1 暂存上做 `placement --version act3autochess@V3_1` GPU 站位细调并延长 PPO（32–64 轮×512 局、双种子 500–1000 局评估）。盟约 act2 已补齐赛季一 Rust 内容并可 0 错误训练，但仍弱（阵亡 0.71/0.69、FA 约 6%、隐藏核心 0），下一步优先移植剩余 52 个旧 kitKey 的专用 kit、按赛季一数据重建经济/loadout/站位（placement genrs），再长程训练；暂不部署。
- **内置栈与新奖励首训（2026-12-21）**：`training/.runs/fork-v3_1_1/runs/ppo-local-04/cur`（16 轮×256 局，RTX 4060，约 11.9 分钟，0 rollout 错误，`FORK_REWARD`）：种子 9700000 由基线 0.94/0.78/0.73、阵亡 0.01、均伤 189.6 → 0.93/0.81/0.71、阵亡 0.02、均伤 211.9；种子 9200000 由 0.95/0.70/0.68、阵亡 0、均伤 182.3 → 0.96/0.84/0.74、阵亡 0、均伤 232.9（隐藏核心到达/均伤提升，种子 9200000 隐藏核心通过 +6 点）。
- **四个重点问题收口（2026-12-21）**：①位置生成器新增 GPU RL 入口 `fork-training.mjs placement`（调用 vendored `training/train/gen/rl_gen.py`，Windows 下传 `--tmp` 并把导出子进程 `python` 改为 `sys.executable`）；②插件内容集档位：`trainingPlugins` 仅允许 data-only 插件（`plugin.keel.json` 模块仅 content/asset），在 V3_1_1 扁平 base 上调用 `server/plugins/contentSet.js` 合成并写回暂存版本数据（`stages`/`waves` 再走标准 19×21 转换）；`prts-kaltsit` 可 prepare/smoke（tables 314 chess/35 tokens、simdata 628 chess/99 tokens），`prts-source-code` 因仍引用盟约波次 `act1autochess_h07_01*` 被明确拒绝，非 data-only/未知插件抛 `PLUGIN_UNSUPPORTED_FOR_RUST`；③Rust 内容缺口补齐：新 `wisdel.rs`（维什戴尔 + 魂灵之影）、`fork_custom.rs`（`chess_char_1027_greyy2_a`、`chess_char_4231_clemnt_a`）、11 个敌人 kit、5 个 token kit、4 个副职业，`sh_env.exe` 已重建；暂存不再丢内容，完整 3 项 DIY 池（含维什戴尔）可跑，smoke `errors=0`、`diy5=2`，`normalizeSimdata` 保持无改写（测试 23 项通过）；④服务端对齐：新增 `shared/alphaarkStandardView.js`（原生 36×55 → 标准 19×21 的 stage/wave/tokenizer 视图与反向落位映射），`botAlphaArk.js` 喂给模型的棋盘/部署图/波次改为标准视图、`mapFeatUnknown=false`、sidecar 计划映射回原生后校验/落位，新增 `test/match/alphaark-standard-view.test.js`。
- **GPU 优先默认（2026-12-21 调整）**：训练环境默认 `ECON_OVERLAP=1`、`ECON_EPOCHS=3`、`ECON_UPD_FRAC=0.5`、`ECON_GPU_ROLL=1`、`ECON_BF16=1`；`train` 默认 12 轮 × 512 局（`--iters/--games/--jobs` 可覆盖），让 CUDA 更新与下一轮 CPU rollout 重叠并提高每次 rollout 的梯度利用率；CPU 或显存不足时可用环境变量调回。按该策略续训 8 轮×512 局（local-04 共 24 轮，约 10.7 分钟，0 错误）后：种子 9700000 0.94/0.87/0.75、阵亡 0.01、均伤 226.3；种子 9200000 0.97/0.90/0.82、阵亡 0.01、均伤 250.7（相对基线的隐藏核心到达 +9/+20、通过 +2/+14 点，均伤 +19%/+38%）。

- **三版本训练（2026-12-21；2026-12-22 更新）**：`training/tools/fork-training.mjs` 支持 `--version`（`act2autochess` / `act3autochess@V3_1` / `act3autochess@V3_1_1`），各版本独立暂存、生成、训练与输出。V3_1_1 新 GPU 模型 `training/.runs/fork-v3_1_1/runs/ppo-fork-v3_1_1/cur`（12 轮×256 局，0 错误）：种子 9700000 为 0.94/0.84/0.77、均伤 182.0；种子 9200000 为 0.95/0.88/0.83、均伤 195.7（当前最佳仍为 `ppo-local-02/cur`：24 轮×512 局后 0.94/0.87/0.75、均伤 226.3 与 0.97/0.90/0.82、均伤 250.7）。V3_1 已修复两处环境接线：启用 2 项 DIY 池（赤刃明霄陈/维什戴尔）与 V3_1 标记的 placement genrs（`<out>/genrs/placement-v3_1.genrs`，由 placement-v0.2.0.pt 重导出；GPU 站位细调保持中性或略降，暂用重导出权重）；`rl_gen.py` 保存/恢复 `lptab`/`sumids` 元数据。V3_1 本地化 PPO `training/.runs/fork-v3_1/runs/ppo-fork-v3_1c/cur`（24 轮×512 局，0 错误）：种子 9700000 为 0.8511/0.45/0.35、阵亡 0.08、均伤 49.8；种子 9200000 为 0.8893/0.47/0.37、阵亡 0.06、均伤 49.3（较旧 0.35/0.09/0.07 与 0.47/0.14/0.14 大幅提升，隐藏核心通过仍低于 V3_1_1）。盟约 act2：Rust 新移植 46/51 个旧 kitKey（`kits/batch_f/`，另有 `batch_e.rs` 22 干员、`devices.rs` 炮台、`garrisons.rs` 驻军、`fortress`/`geek` 副职业、3 敌人 kit），并生成盟约专用本地化 tables（`training/trainer/econ/versions/act2autochess/`，经 `ECON_TABLES_DIR` 覆盖读取；含 cycle_dps2/zones/rates/loadout/full/vocab）；`prepare` 保留 600/612 干员定义、44 炮台、3 敌人 kit、全部驻军（仅过滤 billro/fartth/f12yin 3 个部分技能基础与 5 个旧 kitKey 通用回退）；评估与 24×256 PPO（`training/.runs/fork-act2/runs/ppo-fork-act2d/cur`）0 错误：种子 9700000 阵亡 0.44、FA 进度 12.4%、FA 胜 0%、隐藏核心 0%、均伤 11.6；种子 9200000 阵亡 0.50、FA 进度 10.3%、FA 胜 1%、隐藏核心 0%、均伤 10.6（仍弱，剩 5 个旧 kitKey 通用回退 + 16 个空 kit 占位 + 仅 5 条有效本地化 loadout，需继续本地化与长程训练）。 盟约优先处理（2026-12-22）：版本专用课程（`SH_STAGE_W=act2autochess_m02:5,act2autochess_m03:5,act2autochess_m04:2`、`SH_ETYPE_W=REFLECTION:3,FLY:2,TIMES:2,INVISIBLE:1.5`、`SH_ITEM_W=chess_item_5_05_e_a:3`、`SH_HC_BRANCH=random:2`，评估用 3 个盟约隐藏核心 `boss_8/9/10`）、`ECON_DATA_DIR`；站位生成器导出/安装 `<out>/genrs/placement-act2.genrs`（tag `act3autochess@V3_1`）；`build_act2_econ.mjs` 改为脚本相对路径，loadout 112 条（显式默认 105 + 重映射 7，`checkLoadout` 归一化 7 个非默认选项）；移除部分技能过滤后暂存保留 612/612 干员定义；Rust 补齐 batch_g 5 个旧 kit、healDrone/silent_healrb token、kalts2 治疗触发与 fartth 驻军选目标。新管线 0 错误 100 局结果：旧 act2d 权重配合新管线种子 9700000 FA 19.2%/阵亡 28%/均伤 11.86/R1.916，种子 9200000 FA 20.9%/阵亡 30%/均伤 11.57/R2.086；新 act2e 权重种子 9700000 FA 18.8%/阵亡 28%，种子 9200000 FA 14.9%/阵亡 38%（当前 best 为 act2d 权重 + 新管线）；隐藏核心仍 0%，剩 16 个 null-kitKey 占位、5 个旧不可见干员未入 loadout、宽泛非默认技能/模组回退有限，继续本地化与长程训练。 盟约数据清理与站位细调（2026-12-22 晚）：暂存剔除 8 个 `isDiy` 占位记录（16 个 null-kitKey 定义）后保留 298 干员 / 596 定义，教程权重调整为 `SH_STAGE_W=act2autochess_m01:1,m02:4,m03:4,m04:3`、`SH_ETYPE_W=REFLECTION:3,FLY:2,TIMES:2,INVISIBLE:1.5,ELEMENT:1,DOT:1`，loadout 112 条全部位于 310/116 词表内（5 个隐藏旧干员不在池中）；回归评估 `ppo-fork-act2d/cur` 种子 9700000 FA 19.14%/阵亡 28%/均伤 11.864、种子 9200000 FA 20.86%/阵亡 30%/均伤 11.571，均 0 错误。站位 RL 细调 `placement-act2-opt` 40 轮/12,000 场/2.4 分钟，held-out −0.0017 好于初值 −0.0093，但双种子平均 FA 20.01%→19.39%、阵亡 29.0%→30.0%，故保留原 `placement-act2.genrs`。剩余：隐藏核心仍 0%、5 个隐藏旧干员未入池、部分非默认技能/模组触发 Rust todo、act2 仍在 opt-level 1 快速版 `sh_env` 上运行。 盟约长程续训（ppo-fork-act2d，resume iter24→28，新管线/新站位 genrs/新 loadout/课程，0 错误）后：种子 9700000 阵亡 0.28→0.21、FA 进度 0.192→0.242、均伤 11.86→12.80、R 1.916→2.415；种子 9200000 阵亡 0.30→0.25、FA 进度 0.209→0.227（FA 胜 1%）、均伤 11.57→12.50、R 2.086→2.272；隐藏核心仍 0%，仍需教师/BC、补齐技能与站位长期重训。 盟约继续长程 PPO 到 iter55（ppo-fork-act2d，共 56×256 局，0 错误，新管线/站位 genrs/loadout/课程）后：种子 9700000 阵亡 0.21→0.11、FA 进度 0.242→0.383、均伤 12.80→15.90、R 2.415→3.825（FA 胜 3%）；种子 9200000 阵亡 0.25→0.11、FA 进度 0.227→0.413、均伤 12.50→16.62、R 2.272→4.154（FA 胜 4%，首次触及隐藏核心 1%、核心进度 0.28%）；隐藏核心仍未通关，下一步教师/BC 初始化、继续补技能/模组与盟约/装备效果、站位长期重训和更长训练/多 seed 评估。 盟约下一轮改进（2026-12-23）：新增 `FORK_REWARD_ACT2`（SURV3/FA20/HC25，逆时时间奖励 T0=120、FA/HC 上限 30/50）与 `ACT2_CURRICULA`（`SH_HC_BRANCH=random:3` 覆盖 3 个盟约隐藏核心；其他课程沿用），保留真实存在的 `ECON_BAND=band_amiya`；Rust 补齐 items 通用 buff/behavior、bonds 全部 core/add-on 效果与 spawnToken 统计、非默认技能/模组（gnosis/thorn2/dusk、mlyss/agoat2/halo2、k4 等）；从 `ppo-fork-act2d/state.pt` iter55 续训 12×256（`ppo-fork-act2g`，0 错误）：100 局贪心种子 9700000 阵亡 0.11→0.09、FA 进度 0.3825→0.4326、FA 胜 5%、均伤 15.90→18.37、R 3.825→4.326；种子 9200000 阵亡 0.11→0.10、FA 进度 0.4126→0.4563、FA 胜 5%、均伤 16.62→18.01、R 4.154→4.563；1000 局贪心评估 R12.36、阵亡 0.089、FA 胜 4.5%、隐藏核心到达 0.9%、均伤 17.68；新最佳为 `training/.runs/fork-act2/runs/ppo-fork-act2g/cur`，隐藏核心仍未通关，瓶颈是隐藏门槛 hidden_layer_sum>350（胜局 273–348）与长程训练/站位重训。 盟约逻辑优化（2026-12-23）：`real_reward.py` 增加隐藏核心门槛稠密奖励（`ECON_REAL_HID_GATE=350`、`ECON_REAL_HID_GATE_W=10`，仅 `FORK_REWARD_ACT2` 默认开启）：FA 获胜但未触发隐藏核心时按 `min(1, hidSum/350)` 给进度奖励，触发隐藏核心后改由 HC 项接管；其他版本默认关闭保持原奖励。 加入隐藏核心门槛奖励（`ECON_REAL_HID_GATE=350`、`ECON_REAL_HID_GATE_W=10`，FA 胜但未触发隐藏核心时按 hidSum/350 线性加奖）后续训 8×256 至 iter75（`ppo-fork-act2h/cur`，0 错误）：种子 9700000 阵亡 0.09→0.08、FA 进度 0.4326→0.4796、FA 胜 5%→8%、隐藏核心到达 0→1%（HC 进度 0.59%）、均伤 18.37→18.62、R 4.326→4.855；种子 9200000 阵亡 0.10→0.07、FA 进度 0.4563→0.4882、FA 胜 5%→7%、隐藏核心到达 1%（HC 进度 0.94%）、均伤 18.01→19.69、R 4.563→4.975。 教师/BC 预热管线（2026-12-23）：新增 `training/tools/act2-teacher.mjs`（用 fork 规则 bot 在 act2 暂存环境采样 32 局 0 错误，3397 步/95811 候选，记录未匹配调用）与 `training/trainer/econ/full/attn/act2_bc.py`（冻结价值头做策略交叉熵 BC，4 轮 train acc 0.907/val 0.820/test 0.848，导出 `training/.runs/fork-act2/bc/bc`）及单测 `test/tools/alphaark-act2-teacher.test.js`（5 项）。 BC 预热初版结果：`act2-teacher.mjs` 32 局（种子 9510000）采集 3397 个多候选步骤/95811 候选，0 错误；`act2_bc.py` 4 epoch 监督训练（train/val/test 2421/588/388，test acc 84.8%，JS↔PyTorch logit 误差 1.8e-5）导出 `bc/bc`；但独立 BC 权重 100 局评估种子 9700000/9200000 均阵亡 1.0、均伤 1.32/1.19（旧教师 3/4 局第 8–10 回合阵亡、缺少后期 FA 状态且未训价值头），暂不作为 PPO 初始化；继续采集更强/后期状态并保留 act2h 为当前最佳。 盟约 act2i 长程续训（ppo-fork-act2h→act2i，76→92 轮×512 局，SURV=1、HID_GATE_W=20、隐藏课程/新站位 genrs、0 错误）双种子 100 局结果：种子 9700000 阵亡 0.08→0.02、FA 进度 0.480→0.594、FA 胜率 8%→10%、隐藏核心到达 1%→2%、核心进度 0.59%→0.81%、均伤 18.62→20.92、R 4.855→6.026；种子 9200000 阵亡 0.07→0.04、FA 进度 0.488→0.577、FA 胜率 7%→15%、隐藏核心到达 1%→6%、核心进度 0.94%→2.18%、均伤 19.69→22.47、R 4.975→5.984；隐藏核心仍未通关，当前最佳 `training/.runs/fork-act2/runs/ppo-fork-act2i/cur`。 盟约 JS/特征对齐：`server/ai/alphaark/econ/full/attn/attn.mjs` 与 Rust `econ/tokens.rs` 新增 act2 关卡别名（act1autochess_m01–m04→act3autochess_m01–m04，act2autochess_m01–m04→m05/m06/m09/m10），不再落 0；`botAlphaArk.js` 新增 `alphaArkProfile` 自动识别盟约数据（默认顶层数据）：`ECON_VERSION=act2autochess`、`ECON_DIY=0`、`ECON_TABLES_DIR=training/trainer/econ/versions/act2autochess`、band 用 `band_amiya`，跳过 DIY/核心组模型选择；`shared/alphaarkStandardView.js` 对 act1/act2 波次与 19×21 关卡做恒等视图；`botbench.mjs` 对盟约把 `mode_single_20` 映射到 `mode_single_abyss`；新增 `test/match/alphaark-act2.test.js`。1 seed 盟约 botbench（`SP_ALPHAARK_NET=...ppo-fork-act2i/cur`）0 错误、band_amiya 约 5–6s；5 个隐藏旧干员确认不在盟约普通池（4 个仅 DIY/1 个仅插件），loadout 保持不含它们。 盟约再续训 act2j（ppo-fork-act2d 状态 92→104 轮，512 局/轮，隐藏门槛权重 30、生命权重 1、HC 权重 30，0 错误，最终 `training/.runs/fork-act2/runs/ppo-fork-act2j/cur`）：种子 9700000 阵亡 0.02→0.05、FA 进度 0.5945→0.6633、FA 胜率 10%→24%、隐藏核心到达 2%→8%、隐藏核心首次通关 1%、核心进度 0.81%→4.4%、均伤 20.92→24.32、R 6.026→7.072；种子 9200000 阵亡 0.04→0.03、FA 进度 0.5766→0.6415、FA 胜率 15%→24%、隐藏核心到达 6%→8%、核心进度 2.18%→3.64%、均伤 22.47→23.97、R 5.984→6.779（0 错误、gen fallback 0）；盟约 act2 已接入 JS bot/botbench（`botAlphaArk` act2 档案、`band_amiya`、本地化表、`mode_single_abyss` 映射）并可用 `ppo-fork-act2i/cur` 跑原生 `botbench --bot alpha-ark --version act2autochess`；下一步继续长程训练/站位重训/教师与后期数据。 盟约 act2k 续训（ppo-fork-act2j→k，92→104→116 轮×512 局，SURV=1、HID_GATE_W=30、HC=30，0 错误，最佳 `training/.runs/fork-act2/runs/ppo-fork-act2k/cur`）：种子 9700000 阵亡 5%、FA 进度 66.3%→69.0%、FA 胜 24%→20%、隐藏核心到达 8%→9%、隐藏核心通关 1%、均伤 24.32→24.58、R 7.07→7.34；种子 9200000 阵亡 3%→7%、FA 进度 64.2%→66.2%、FA 胜 24%→22%、隐藏核心到达 8%→7%、核心进度 3.6%→4.2%、均伤 23.97→25.23、R 6.78→7.04；仍待站位重训与更好教师/BC。 盟约 act2l（ppo-fork-act2k→act2l，116→128 轮×512 局，SURV=1、HID_GATE_W=40、HC=35，重建含 act2 stage aliases 的 opt1 sh_env，0 错误，最佳 `training/.runs/fork-act2/runs/ppo-fork-act2l/cur`）：种子 9700000 阵亡 5%→2%、FA 进度 66.2%→73.2%、FA 胜 20%→31%、隐藏核心到达 9%、核心进度 4.5%、均伤 24.58→25.04、R 7.34→7.77；种子 9200000 阵亡 7%→6%、FA 进度 66.2%→69.3%、FA 胜 22%→33%、隐藏核心到达 7%→16%、隐藏核心通关 0%→2%、核心进度 4.2%→8.6%、均伤 25.23→25.29、R 7.04→7.79；全部 0 错误、0 站位回退。 代码层奖励增强（2026-12-24，暂未开训）：`real_reward.py` 隐藏门槛塑形新增 `ECON_REAL_HID_GATE_MODE=linear|power|hinge`、`ECON_REAL_HID_GATE_POWER=2`、`ECON_REAL_HID_GATE_KNEE=0.75`（hinge 在门槛前 75% 区间线性付 25%，最后 25% 区间付 75%，更集中推动胜局越过 350 层门槛）；act2 默认档案更新为 `SURV=1、FA=20、HC=35、HID_GATE=350、HID_GATE_W=40、MODE=hinge、KNEE=0.75`（其他版本档案不变，调用方 env 仍可覆盖）。 盟约 act2m（新隐藏门槛 hinge/40 奖励、HC35、SURV1，128→140 轮×512 局，0 错误，`training/.runs/fork-act2/runs/ppo-fork-act2m/cur`）：种子 9700000 阵亡 3%、FA 进度 71.0%、FA 胜 33%、隐藏核心到达 11%、隐藏核心通关 2%、核心进度 7.2%、均伤 25.63、R 7.82；种子 9200000 阵亡 5%、FA 进度 76.2%、FA 胜 45%、隐藏到达 15%、隐藏核心通关 4%、核心进度 9.2%、均伤 27.52、R 8.53（隐藏到达/通关与 FA 胜率继续提升，当前最佳）。 盟约 act2n 续训（act2m→n，iters 140→152 ×512 局，hinge 奖励 SURV1/FA20/HC35/HID_GATE_W40，0 错误，最佳 `training/.runs/fork-act2/runs/ppo-fork-act2n/cur`）：种子 9700000 阵亡 3%→8%、FA 进度 71.0%→74.0%、FA 胜 33%→36%、隐藏核心到达 11%→17%、隐藏核心通关 2%→1%、核心进度 7.2%→10.7%、均伤 25.63→26.44、R 7.82→8.47；种子 9200000 阵亡 5%→4%、FA 进度 76.2%→77.3%、FA 胜 45%→42%、隐藏核心到达 15%→21%、隐藏核心通关 4%→6%、核心进度 9.2%→14.5%、均伤 27.52→27.82、R 8.53→9.18；隐藏核心表现继续提升，最佳模型更新为 act2n。 盟约 act2o（152→164 轮×512 局，hinge 奖励 SURV1/FA20/HC35/HID_GATE_W40，0 错误，最佳 `training/.runs/fork-act2/runs/ppo-fork-act2o/cur`）：种子 9700000 阵亡 8%→3%、FA 进度 74.0%→82.9%、FA 胜 36%→45%、隐藏核心到达 17%→22%、隐藏核心通关 1%→4%、核心进度 10.7%→13.0%、均伤 26.44→28.22、R 8.47→9.585；种子 9200000 阵亡 4%→3%、FA 进度 77.3%→79.3%、FA 胜 42%→45%、隐藏核心到达 21%→27%、隐藏核心通关 6%→8%、核心进度 14.5%→15.2%、均伤 27.82→29.44、R 9.181→9.445。 目录已整合为独立顶层训练系统 `training/`（`engine/` Rust 模拟器、`trainer/` Python 训练代码、`tools/` 统一入口、`tables/` 本地化经济表、`profiles/` 版本配置、`models/` 外部权重不入库、`parity/` 能力清单/一致性审计；旧 `training/alphaark` 与 `tools/alphaark` 保留兼容转发），并新增 Phase 1 `training/parity/capability-manifest.mjs`、`parity-check.mjs`（能力缺口审计：每版本 tokenKitIds 缺 10 个、bearer 副职业与少量 kit/token/enemy/garrison todo 仍待补）。 Phase 2 工具落地（2026-12-24）：新增 `training/tools/eval-suite.mjs`、`training/eval/{README.md,registry.json}`（多 seed 配对评估/注册/比较/bootstrap/McNemar/选择排序，登记三版本基线 V3_1_1 hcClear .80 hidden .86 faWin .945 R17.84、V3_1 .36/.46/.805/R12.69、act2 .06/.245/.45/R9.52）；新增 `training/tools/placement-gate.mjs`（clean export/verify/compare/gate/backup install），act2 干净导出 NB226 对比现装 NB229 在 act2o 双种子 100 局评估 hidden clear/reach/FA progress 略降（+0.1409 vs +.1437 hc 进度 info），gate FAIL 保持原 genrs；`act2-teacher.mjs`/`act2_bc.py` v2 支持网络自博弈教师（`--teacher net`）、阶段匹配修复/nonModel 计数、价值头与塑形回报训练（`--value-coef` 默认 0.5、`--value-scale`、`--min-round/--wins-only/--oversample-late`），10+6 项测试通过；`fork-training.mjs` placement 候选不再自动覆盖已装 genrs，`--install-if-better` 才过 gate 安装。 能力缺口补齐（2026-12-24）：`training/engine/src/sim/content/tokens.rs` 移植 10 个原缺失 token kit（vodfox_doll/beewax_oblisk/rosmon_shield/swire2_gdtrap/ulpia_block/angel2_target/svash2_eagle1-3/sbell2_icetgt，26 个 token 名称 + 16 个 token id 分派），`professions.rs` 移植 `bearer` 副职业；capability-manifest 三版本 tokenKitIds 27/27、subProfessions 68/68、chess kitKeys 与 enemy hasKit 全部覆盖、缺失 0；`cargo check --offline --bin sh_env` 通过，发布二进制 `training/engine/target/release/sh_env.exe` 待下轮快速 opt1 重建后生效。 教师/BC v2 验证（2026-12-24）：用 `act2o cur` 作为 `--teacher net` 自博弈采集 300 局（seed 9600000，0 errors，46174 步、lateSteps 18877、winGames 8，unmatched/nonModel 均 0；JS staging 自博弈仅 8/300 FA 胜，远低于 Rust 评估 45%，提示 JS↔Rust parity 差异）；BC v2（min_round 10、oversample-late 1.5、value-coef 0.5/value-scale 0.1）独立评估种子 9700000/9200000 R 8.29/8.21、FA 胜 35%/34%、隐藏核心到达 13%/13%、通关 2%/1%、阵亡 5%/3%；以 BC 权重 `--init` 跑 6 轮 PPO warm-start（`ppo-fork-act2bc`）后评估 R 9.11/8.40、阵亡 3%/7%、FA 胜 35%/36%、隐藏到达 21%/15%、隐藏通关 9%/4%，虽从旧 BC 100% 阵亡恢复到可玩且单 seed 隐藏通关 9%，但整体仍低于 act2o（R 9.59/9.45、FA 胜 45%/45%、隐藏到达 22%/27%、通关 4%/8%），暂不采用为默认初始化；已重建 fast opt1 `sh_env.exe` 含新增 token/ bearer 规则并通过 10 局 smoke（0 errors）。 500 局×双种子配对门控（2026-12-25，`training/.runs/eval-suite/gate-act2o-500`，`training/eval/registry.json` 已登记 `gate-act2o-500`，0 错误/fallback0）：种子 9700000 R 9.3815、均伤 27.82、阵亡 3%、FA 胜 42%、隐藏到达 21%、隐藏通关 5.6%、FA 进度 80.3%、核心进度 13.5%、hidSum 均值 302.8；种子 9200000 R 9.1263、均伤 28.05、阵亡 2.4%、FA 胜 42%、隐藏到达 20%、隐藏通关 5.6%；合并 1000 局 R 9.254、均伤 27.94、阵亡 2.7%、FA 胜 42%、隐藏到达 20.5%、隐藏通关 5.6%、FA 进度 79.6%、核心进度 12.9%，作为 act2o 可靠基线（此前 100 局高估了 FA 胜率与隐藏通关）。 Phase 2 对拍（2026-12-25）：新增 `training/parity/battle-parity.mjs`（JS `simrun/synth_ref` vs Rust `sim_check` 固定种子战斗对拍 + full-state 字段差异，dry-run 三版本规划 6 局 0 阻塞、capabilityGaps 0）；小样本实跑 4 局 1 局完全一致、3 局有差异（act2 两局首个差异在 buff 集合：JS 有 `cetsyr:tie:4`/Rust 有 `qiubai_talent_1[damage]`；V3_1_1 一局 `qiubai_talent_1[damage]`），V3_1 单局 817 tick 一致；已新增 `test/training/battle-parity.test.js` 与 15 项 parity 测试通过。 盟约 act2p（2026-12-25，164→176 轮×512 局，hinge 奖励，0 错误，`training/.runs/fork-act2/runs/ppo-fork-act2p/cur`）：2×500 局配对 gate（`gate-act2p-500` vs `gate-act2o-500`，合并 1000 局，0 错误/0 fallback）阵亡 2.7%→2.4%、FA 胜率 42.0%→48.2%（McNemar p=0.0008）、FA 进度 79.6%→82.65%（CI +1.3~+4.7pp）、隐藏核心到达 20.5%→22.1%、隐藏核心通关 5.6%→6.2%（CI 含 0）、核心进度 12.9%→14.6%、均伤 27.94→29.70（CI +0.89~+2.63）、R 9.254→9.722（CI +0.18~+0.77）；无回退且 FA/均伤/R 显著提升，gate 通过，登记 registry 并成为当前最佳盟约候选。 盟约 act2p 冻结留出种子验证与对拍修复（2026-12-25）：`holdout-act2p-500`（种子 9600000，500 局贪心，0 错误）均伤 30.99、R 9.90、阵亡 3.4%、FA 胜 48.4%、隐藏核心到达 24.0%、隐藏核心通关 10.0%；与 9700000/9200000 两个 500 局 gate 合并登记到 `training/eval/registry.json`（`gate-act2p-500`，三 seed 共 1500 局，hcClear 7.47%、hiddenReach 22.73%、faWin 48.27%、dead 2.73%、R 9.78）。JS↔Rust battle parity broad（三版本各 3 局共 9 局）修复 `cetsyr` tie buff、`qiubai` after_hit 顺序与 `funnel` ranged 弹道速度后，重编 opt1 `sh_env.exe`/`sim_check.exe`（2026-12-25 19:23，BUILD_EXIT=0），`--corpus broad` 结果 9/9 identical、0 mismatch、0 capGap、ok=true。 对齐收口（2026-12-25）：Rust 训练引擎与 fork Node 主引擎完成对齐并 5 种子全流程对拍通过：Rust 实现数据驱动 equipHand=false（act2 装备共用 10 格手牌/temp deadline/Ready 规则）、tuning.json boost 难度层（R5+ 敌人 1.3× HP/ATK、领袖池与攻防 1.4×）、候选阅读顺序与 scoreLineup 对齐、act2 装备 effect key（16 prep+2 战斗，仅 2 个 onArt 不可达）、garrison requireActiveOf、tier4 SP 光环、boss_3/boss_6/boss_1/boss_7 及 attack/profession 细节、SERVER_PREP_START→RoundStart、refresh 保留 shop.frozen、layerGainsEnabled 按数据；env 层 SH_REAL_FIXES=''（25 项逐 flag 审计均为 Rust 独有/近似或 inert）、SH_DEV_FIXES 仅保留 fork JS 原生一致的五项 haruka,mirror,mephis,jieyun,ursus、关闭 SH_OFFER_LOCK/SH_COCOON_FIX/SH_LIVE_LAYERS、SH_ITEM_ROW 按版本数据；staging prepare 刷新+11 关键文件哈希校验、SP draft mode_single_20→mode_single_20/abyss 别名、网络教师默认 sh_gen+genrs 布局、teacher real schema 完整字段与隐藏核心分支 br 对齐、parity 工具改为 plain+eval 双环境；诊断脚本 training/parity/diag-net-gap.mjs：act2o seeds 9700000–9700004 全部 token 流/候选/动作逐步一致且 real 结果完全一致（fa .7078/.2512/.8569/.4839/0），隐藏分支 smoke 两条 extra 分支 27/27 一致。对齐后新基线（旧模型在旧 env 训练，2×100 局）：act2p dead18% FA胜28.5% hidden19% hcClear0.5% R6.269 dmg28.96；act2o dead18% FA胜19.5% hidden10% hcClear1% R5.636 dmg28.54；V3_1 hidden40% faWin80% hcClear29.5% R11.953；V3_1_1 hidden78.5% faWin91.5% hcClear65% R16.551；旧 registry 条目标记 legacy，act2 旧规则下训练的模型需在新环境重训；placement RL 候选基于旧 env 未安装。 对齐复验补记（2026-12-25）：act2p 5 种子（9700000–9700004）同样全流一致且 real 结果完全一致（212/212、173/173、188/188、200/200、153/153）；追加修复 SERVER_FRONT_SAME_EFFECT_PREP_START（白面鸮复制空弦驻军）、sunbr 古米治疗加成、boss_10 ab:hitShield 计数器语义、titi S3 asleep 插入顺序确定性（消除 HashMap 随机迭代），最终 opt1 二进制于 22:56 重建。 GPU rollout 推理优化（2026-12-25）：发现 PPO 每迭代约 180s 的 rollout 策略前向仍在 CPU，GPU 仅做约 18s update；为 infer_server/ppo_attn/Rust remote.rs 增加 Windows loopback TCP endpoint 传输（Unix 保持 AF_UNIX），默认 `ECON_INFER=1` / `ECON_INFER_EVAL=1`（env 可关）。act2-align1 实测 jobs8 CPU rollout 169–184s/iter（总 182–218s）→ GPU 推理 jobs12 roll 46s / jobs24 roll 34s / jobs32 roll 32s（总约 50s，GPU 服务端在 32s rollout 内约 30s 持续忙碌，batch 4.5，约 3.6–4.4× 提速）；act2-align1 已用 GPU 推理从 iter178 续训；注意 `--jobs 32` 在 16 线程 CPU 上会打满 CPU（且不要与全量测试并行），日常推荐 `--jobs 12`（roll ~46s，GPU 约 51%+ 仍持续工作且留出 CPU 余量），测试/更新时可按需用 24/32。 训练子系统项目文档（独立目录，不并入 docs/INDEX）：[training/docs/README.md](../training/docs/README.md)（ARCHITECTURE / ENGINE / TRAINING / EVALUATION / OPERATIONS / STATUS）。 对齐后首个重训 `act2-align1`（176→200，GPU 推理 jobs12，0 错误）：2×100 对齐评估 hcClear 2.5%、hidden 20.5%、FA 胜 36.5%、FA 进度 62.0%、阵亡 15%、均伤 32.28、R 7.14，全面优于 aligned act2p（0.5%/19.0%/28.5%/.5575/18%/28.96/6.27）。 三版本对齐重训首批结果（2026-12-26，2×100 对齐评估）：V3_1_1 align1 hcClear 74.0% / hidden 89.0% / FA胜94.5% / dead1.0% / R17.67；V3_1 align1 hcClear 52.0% / hidden 65.0% / FA胜85.5% / dead4.5% / R14.98；act2 align1 hcClear 2.5% / hidden 20.5% / FA胜36.5% / dead15.0% / R7.14；三版本较各自对齐基线均提升，act2 仍是最大短板。 盟约对齐继续优化（2026-12-26）：act2-align2 2×100 达 hcClear 3.5% / hidden 23.5% / FA胜37.0% / dead14% / dmg36.37 / R7.78；定位并修复隐藏门槛奖励悬崖（原仅 FA 胜且未进隐藏核心才给门槛塑形，跨过 350 反而丢掉约 37 bonus；改为 FA 胜即按 hidSum 塑形，隐藏到达保留满额并叠加 HC 奖励），act2-align3（iter240→280，jobs16 GPU 推理）2×100 提升至 hcClear 7.0% / hidden 42.5%（+19pp, p<0.0001）/ FA胜48.5%（+11.5pp, p=.0059）/ FA进度71.8% / HC进度20.8% / dead13.5% / dmg40.80 / R9.26（+1.48, CI[0.61,2.34]）。 盟约 act2-align4（320 轮，隐藏门槛连续奖励）2×500 局 gate：hcClear 6.8%、hiddenReach 42.6%、FA胜50.6%、FA进度75.3%、HC进度21.3%、dead10.9%、dmg45.12、R9.656；相对 align3 500局配对：hcClear +2.0pp CI[0.1,4.0]、hiddenReach +6.4pp p=.0006、FA胜+5.3pp p=.0050、R +.69 CI[.31,1.09]，已登记并继续 align5（320→360）。 盟约 align5（360 轮）2×500 gate：hcClear 7.6%、hiddenReach 46.2%、FA胜53.3%、FA进度77.1%、dead10.8%、dmg47.86、R10.022；较 align4 500局：hcClear+0.8pp(不显著)、hiddenReach+3.6pp(p=.0575)、dmg+2.74、R+.37(CI跨0)，单靠 PPO 开始放缓；现进入 FA/隐藏核心可靠性与 placement/奖励/教师优化。 盟约 align6（400 轮，奖励 SURV3/HC50/TB_HC_MAX70）2×500 gate：hcClear 8.4%、hiddenReach 48.8%、FA胜57.8%、FA进度78.2%、HC进度25.9%、dead9.8%、dmg50.37、R10.408；较 align5 500局配对：FA胜+4.5pp CI[1.0,7.9] p=.0122、HC进度+2.78pp CI正、dmg+2.51 CI正（隐藏通关/到达CI跨0），奖励调整有效；继续 align7（400→440）。 盟约 align7（440 轮）2×500 gate：hcClear 9.2%、hiddenReach 52.3%、FA胜57.7%、FA进度80.0%、HC进度27.8%、dead 8.0%、dmg53.86、R10.779；较 align6 500局：hiddenReach+3.5pp(p=.0694)、dead-1.8pp、dmg+3.49 CI正、R+.37 CI[-.03,.77]，继续 align8（440→480）。 盟约 align8（480 轮）2×500 gate：hcClear 12.7%（较 align7 +3.5pp CI[0.9,6.0] p=.0087 显著）、hiddenReach 52.8%、FA胜58.4%、FA进度80.1%、dead10.3%（较 align7 +2.3pp 显著变差）、dmg53.76、R11.134；以 hcClear 排序为新最佳，但存活存在权衡。已按计划启动 align8 网络的对齐环境 placement generator 重训 placement-act2-align8-rl（60 轮，B24/K8/seeds6，leader-frac.4/K10/seeds10，inverse leader w.5/t0 120/lam.5，lowlp0，holdout 384/192/16；候选不自动安装）。 盟约对齐 placement generator 已重训并安装（placement-act2-align8-rl，60轮，2×500 gate通过；旧 NB229 备份 placement-act2.backup-20261226-155433.genrs）：align8+新genrs 2×500 达 hcClear 15.6%、hiddenReach 55.4%、FA胜61.5%、FA进度81.6%、dead 8.1%、dmg55.24、R11.519（较旧genrs：hcClear+2.9pp、hidden+2.6pp、FA胜+3.1pp、dead-2.2pp）；已登记 aligned-act2-align8-placement2-500，并启动 align9（480→520）。 盟约 align9（520 轮，新 placement genrs）2×500 gate：hcClear 18.0%、hiddenReach 59.0%、FA胜65.2%、FA进度84.0%、HC进度37.1%、dead7.2%、dmg57.65、R12.107、median12.252；较 align8+新genrs 500局：FA胜+3.7pp p=.045、FA进度+.0235 CI正、HC进度+3.52pp CI正、dmg+2.42 CI正、R+.588 CI[.18,1.01]；已登记并继续 align10（520→560）。 盟约 align10（560 轮，新 placement genrs）2×500 gate：hcClear 19.1%、hiddenReach 60.5%、FA胜65.1%、FA进度83.2%、dead 8.8%、dmg58.91、R12.201；较 align9：hcClear+1.1pp(不显著)、hiddenReach+1.5pp(不显著)、FA进度-0.75pp、dead+1.6pp(趋势变差)、R+.09(不显著)，再次进入平台；已启动 align11（560→600）受控实验提高 FA 奖励 FA=30/TB_FA_MAX=45（SURV3/HC50/TB_HC_MAX70不变），针对 FA 未完成与后期阵亡。 盟约 align11（FA奖励实验 FA30/TB_FA_MAX45）2×500回退：hcClear 15.4%、hiddenReach 57.2%、FA胜62.8%、R11.753，明显低于 align10（19.1%/60.5%/65.1%/12.201），实验不采纳并回退 align10 奖励配置（SURV3/FA20/HC50/TB_HC_MAX70）；下一步用 align10 网络继续精修对齐 placement generator（从 placement-act2-align8-rl/cur.pt 续训）并再过 gate。 placement 精修 placement-act2-align10-rl 通过2×500 gate并安装（旧版备份 placement-act2.backup-20261226-190007.genrs；新基线 aligned-act2-align10-placement3-500：hcClear19.5%、hidden61.6%、FA胜67.3%、FA进度83.9%、dead8.1%、dmg60.53、R12.333）；已启动 align12（560→600，align10奖励配置SURV3/FA20/HC50/TB_HC_MAX70 + 新genrs）。 盟约 align12（600 轮，精修 placement）2×500 gate：hcClear 20.9%、hiddenReach 60.0%、FA胜64.9%、FA进度83.4%、dead 7.7%、dmg61.26、R12.324；较 align10+精修placement（hc19.5/hidden61.6/FA胜67.3/R12.333）：hcClear+1.4pp(不显著)、hidden-1.6pp、FA胜-2.4pp、R持平，进入平台/权衡；align12 按 hcClear 排序第一，align10-placement3 更均衡；暂停继续 PPO，下一步转向隐藏核心 teacher/BC 或 FA 阵容/课程。 盟约 teacher/BC v2 对齐实验：align12 网络采 240 局 teacher（53,772 步、隐藏分支段 258、0 错误），修复 TeacherData 对隐藏分支段支持后训练 BC v2（8 epochs，val acc 82.5%，value loss 7.68 过拟合）；BC 独立 2×100 仅 hcClear 18.5%、hidden 54.0%、FA胜57.5%、dead10.5%、R11.268，低于 align10-placement3/align12，不采纳；已启动 align13 低学习率（ECON_LR=1e-5）600→640 续训实验。 三版本当前对齐环境 2×500 局对比（2026-12-27，训练已暂停）：V3_1_1 最佳 `ppo-fork-v3_1_1-align1/cur` hcClear 74.1%、hidden 85.9%、FA胜93.8%、均伤197.29、R17.640；V3_1 最佳 `ppo-fork-v3_1-align1/cur` hcClear 56.0%、hidden 66.5%、FA胜89.0%、均伤64.81、R15.514；盟约 act2 最佳 `ppo-fork-act2-align13/cur`（低学习率 1e-5 续训 600→640）hcClear 21.4%、hidden 60.4%、FA胜66.7%、dead 7.7%、均伤57.93、R12.565（配对 vs align12：隐藏/FA 胜率小幅不显著提升、均伤显著回落 -3.33；均衡备选 align10+精修 placement hcClear 19.5%/hidden 61.6%/FA胜67.3%/均伤60.53/R12.333）；三版本均登记于 `training/eval/registry.json`，训练已按要求暂停。

## 4. 选择策略

```bash
# 所有 AI 座位
SP_BOT_STRATEGY=ioleta

# 每座位覆盖（座位 0–3）；未列出的座位用 SP_BOT_STRATEGY
SP_BOT_STRATEGY_SEATS='1:ioleta,3:adaptive'
```

代码里也可以直接传：

```js
new Match({ botStrategy: 'adaptive', botStrategySeats: { 2: 'ioleta' }, ... });
```

- 启动时校验：非法 ID、越界座位、重复座位、`external` 座位缺少传输配置 → **加载数据/监听端口之前**抛错。
- `SP_BOT_STRATEGY` 未设/为空：玩家房间在相应版本对齐权重存在时自动使用 `alpha-ark`（各自版本模型），否则回退 `legacy`；直接 `new Match()` 且未传策略对象时仍为 `legacy`。显式 `SP_BOT_STRATEGY=legacy` 强制 legacy；`external` 在不含外部宿主的构建里映射为 `legacy`（并打印一行提示）。

## 5. 备战是分片执行的

一个 AI 座位的准备回合分三段，每段都在**独立的调度回调**里跑，并且每段按 `botSliceMs` 墙钟预算切片：

1. **经济 + 默认阵型**（`prepBegin`：买、卖、升级、摆默认阵型）；
2. **阵型演练**（`rehearsal`：用真实模拟比较候选阵型；可委派给房主浏览器，也可用服务器自己的池）；
3. **收尾**（`prepEnd`：应用选中的阵型、整理临时区、Ready）。

这样 4 个 bot 的比赛不会一次性阻塞事件循环；测试重放按日志记录的**步数**切片，而不是墙钟，所以在任何机器上
都复现同一局。

## 6. 测试日志与重放

`test-input` 日志的 `init.options` 会记录：

```json
{ "botStrategy": "legacy", "botStrategySeats": { "1": "adaptive" }, "externalAI": { "...": "配置形态" } }
```

- 没有座位覆盖时**不写** `botStrategySeats`（旧日志形状不变）；
- 旧日志没有 `botStrategy`：重放时按 `legacy` 处理；
- 重放**不读环境变量**、不连外网；未知策略 ID 会让重放直接报错，而不是静默降级。

## 7. 新增一个策略

```js
// server/match/myBot.js
import { defineBotStrategy } from './botStrategyContract.js';
import { LEGACY_BOT } from './botStrategyContract.js';

export const MY_BOT = defineBotStrategy({
  id: 'my-bot',
  base: LEGACY_BOT,                     // 其余钩子继承
  pickBand: (m, ps) => m.gd.bandIds()[0],
  *prepBegin(m, ps, opts) { yield* LEGACY_BOT.prepBegin(m, ps, opts); },
});
```

然后在 `botStrategies.js` 的 `createBotRegistry([...])` 里登记，并补测试：

- `test/match/bot-strategies.test.js`（契约、注册表、日志）；
- `test/match/bot-strategy-seats.test.js`（每座位覆盖）；
- `test/match/bot.test.js` / `bot-prior.test.js`（行为回归）。

> 改内置 `legacy` 的行为会影响 `test/golden/matches.json`：必须按“先归因（只回退该改动 → 零差异）→
> 单独提交重新生成”的流程处理。

## 8. 测试矩阵

| 文件 | 覆盖 |
|---|---|
| `test/match/bot-strategies.test.js` | 默认即原函数、日志/重放、非法注册、异步迭代器拒绝 |
| `test/match/bot-strategy-seats.test.js` | 每座位覆盖、日志记录、重放不读环境 |
| `test/match/bot-strategies-scenarios.test.js` | 各策略在真实对局中的行为边界 |
| `test/server/bot-strategy-startup.test.js` | 启动校验（策略 ID / 座位 / 外部传输）与真实房间 |
| `test/match/bot.test.js`、`bot-prior.test.js`、`bot-smarter.test.js` | 内置 bot 的经济、站位、演练、托管的回归 |
| `test/match/alphaark-adapter.test.js` | AlphaArk 帮助规则（`shared/itemRules.js`、`shared/diyBring.js`）、GameData/PlayerPieces 兼容方法与工厂导出 |
| `test/tools/alphaark-fork-data.test.js` | fork 原生关卡/波次转标准 19×21、暂存数据复制、`normalizeSimdata` 归一化与训练环境变量 |

## 9. AlphaArk 站位生成托管到房主浏览器（Placement on the host，2027-01-02）

站位生成器（`GenRS`，`server/ai/alphaark/gen/genrs.js`）是对当轮标准站位快照的纯计算：输入 `{ state, seed, mode?, K? }`，
输出 `plan: [[uid, standardKey, dir], ...]`。既然房主浏览器已经在承担机器人演练（§14 的 `b.rehearsal`），站位请求也交给它，
服务器只保留对局状态和校验：

- **何时托管**：匹配开启 `botRehearsalDelegate`（`SP_BOT_REHEARSAL=host` 或管理端开关）、本进程默认版本房间、
  服务端配置了放置包（`SP_ALPHAARK_GEN_RS` 或 `startServer({ genrsBundle })`，并已生成 `genrsBundle { path, url, tag }`）。
  插件房和版本房（match host 内）不托管，继续在服务器自己的 Node Worker 里跑。
- **协议**：S2C `b.genrs { taskId, playerId, url, tag, body }`（`url` 默认 `/alphaark/placement.genrs`，`tag` 为
  大小 + mtime 标签）；房主浏览器用 C2S `b.genrsResult { taskId, result }` 回答（`result` 即生成器响应）或
  `{ taskId, error: true }`；服务器放弃任务时发 `b.genrsCancel { taskId }`。
- **服务端校验**（`server/match/match/genrs.js` `MatchGenRs`）：只接受该任务执行者（当前房主）的回复；`validateC2S`
  只做形状检查（`result` 为普通对象、最多 16 个键、`plan` 为最多 256 项的数组），`sanitizeGenRsResult()` 只保留
  `plan` 的 `[uid, key, dir]` 字符串/整数项以及有界的 `gain` / `src` / `mode`，随后由 `botAlphaArk.js` 的
  `genCheck()` 按棋盘逐项校验合法性（棋子归属、唯一格、方向、非棋子不可移动）。任何一项不通过都不改变结果。
- **回退**：超时（默认 8000 ms，`botGenRsMs` 可覆盖）、`error: true`、结果不可用、房主迁移/离开、prep 结束或对局销毁，
  都会把等待中的 Promise 解析为 `null`，`botAlphaArk.js` 立即用服务器自己的 Worker（`getGenClient()`）跑同一个请求。
  统计在 `m.genRsStats { delegated, answered, takeovers }`。
- **静态资源**：`/alphaark/gen/` 只提供浏览器安全的 `genrs.js`（`worker.js`、`genClient.js` 仍为私有）；
  `/alphaark/placement.genrs` 在配置了放置包时提供文件本体（ETag 带 tag，`immutable` 缓存，支持 304）。
- **浏览器端**：`public/js/battle/genrs.js`（`installGenrs({ net })`，在 `public/js/main.js` 接入，离开对局页或掉线时
  `clear()`）按 `url+tag` 只下载一次放置包，交给模块 Worker `public/js/battle/genrsWorker.js`；Worker 动态
  `import('/alphaark/gen/genrs.js')` 构造 `GenRs(bytes)` 并回答任务。浏览器无法运行时立即回 `error: true`。
- **持久缓存**：放置包按 `?v=<tag>` 作为 URL，`genrs.js` 先用 Cache Storage（`sp-alphaark-v1`）命中，再退回网络并写回
  （HTTP 响应同时是 `immutable` + ETag）；同页多局复用内存副本，重开页面/浏览器由 Cache Storage 直接命中，**不会每开
  一局或每次加载重新下载**；替换放置包后 tag 变化即成为新 URL，旧条目自然不再被读取。
- **测试**：`test/match/genrs-delegate.test.js`（协议、校验、超时、房主变更、取消）、`test/match/genrs-client.test.js`
  （页面端队列、缓存、取消、离线清理）、`test/server/genrs-static.test.js`（静态资源与打包缓存头）、
  `test/match/alphaark-genrs-delegate.test.js`（真实 AlphaArk 准备 + 托管计划生效）、
  `test/sim/genrs-worker.browser.test.js`（真实 Chrome Worker 返回与 Node 相同的 plan）、
  `test/match/alphaark-genrs.test.js`（字节输入与文件加载结果一致）。

## 10. AlphaArk 策略模型推理托管到房主浏览器（2027-01-02，已实施）

站位之外，**注意力网络的所有前向计算**（`A.forward`）也可以由房主浏览器承担：服务器只做规则相关的候选枚举、
从 logits 取最大项（softmax 概率）和把动作应用到自己的对局状态；网络权重与前向代码都不再由服务器在正常路径上执行。

- **何时托管**：`botRehearsalDelegate` 开启（`SP_BOT_REHEARSAL=host` / 管理端开关）、房主为已连接的人类玩家、且本房间
  对应的数据版本有已安装的模型权重（`alphaArkModelBundles()`）。进程内默认版本房间与插件/版本 match host 房间都会在
  `lobby.startMatch` 的 `opts` 里拿到 `botModel { url, jsonUrl, tag }` 与 `botGenRs { url, tag }`（`wireOptions` 放行）。
- **协议**：S2C `b.model { taskId, playerId, kind, url, jsonUrl, tag, input }`，`input` 为 `ti` / `tf` / `tp`（base64 的
  Int16/Float32 数组）、`ptr`（`[[a,b],…]`）与 `cands`（`[t,A,B,I,Y,dynBase64]`）；房主用 C2S
  `b.modelResult { taskId, logits, value }` 或 `{ taskId, error: true }` 回答；服务器放弃任务时发 `b.modelCancel { taskId }`。
- **服务端校验**（`server/match/match/model.js` `MatchModel`）：只接受任务执行者的回复；`sanitizeModelResult()` 要求
  `logits` 与候选数等长、每一项和 `value` 都是有限数；服务器自己做 softmax/argmax 并应用动作，回复不能改变候选或状态。
- **回退与熔断**：超时（默认 4000 ms，`botModelMs` 可覆盖）、`error: true`、无效回复、房主变更/离开、prep 结束或对局销毁，
  都把等待解析为 `null`，`botAlphaArk.js` 立刻用服务器自己的网络跑同一组张量。**连续 2 次失败**（`MODEL_FAIL_LIMIT`）后
  本局熔断（`_modelTripped`），不再向房主发前向请求，已等待的任务立即释放；统计在 `m.modelStats { delegated, answered, takeovers }`。
- **托管范围**（`botAlphaArk.js`）：`chooseGen()` 覆盖 `prepBegin` 经济循环的每一步与个人悬赏选择（`autoPickPersonal`）；
  `decide()` 的 `card` 钩子覆盖策略抽卡（`spDraft.scheduleSpBot` 的异步 `decide`，答案经 `g.choice` 应用，失败回退
  `pickCard`）。`pickBand` 是规则选择、无前向；制度的 `coreValue` / `diyChoice` 仍是同步生命周期钩子，暂由服务器网络计算。
- **静态资源**：`/alphaark/econ/`（仅 `.mjs`，浏览器 Worker 动态 import `full/attn/attn.mjs`，`attn.mjs` 已去掉静态 Node
  import，`buildAttn(spec, f32)` / `forward` 纯 JS）；`/alphaark/model/<版本slug>.<tag>.bin` 与 `.json`（`alphaArkModelBundles()`
  按已安装权重生成，ETag 含 tag、immutable、支持 304）。
- **浏览器端**：`public/js/ai/model.js`（`installModel({ net })`，`main.js` 与 `rehearsal` / `genrs` 并列接入，离开对局页或
  掉线清理）按 `url+jsonUrl+tag` 每页只取一次权重与 spec；Worker `public/js/ai/modelWorker.js` 调
  `buildAttn` + `forward` 返回 `logits` / `value`。
- **持久缓存**：权重与 spec 的 URL 带大小+mtime 的 tag；`model.js` 先查 Cache Storage（`sp-alphaark-v1`），未命中才
  `fetch` 并写回（服务端响应为 `immutable` + ETag）。同页多局复用内存副本，重开页面/浏览器后直接命中缓存，不会每局重复下载；
  模型文件更新后 tag 变化即新 URL。`test/match/model-client.test.js` 与真实 Chrome 的 `test/sim/model-worker.browser.test.js`
  （第二个页面零 `/alphaark/model/` 网络请求）均覆盖。
- **测试**：`test/match/model-delegate.test.js`（协议、校验、超时、熔断、房主变更、取消）、
  `test/match/model-client.test.js`（页面端队列、缓存、取消、离线清理）、`test/match/alphaark-model-delegate.test.js`
  （真实 AlphaArk：回答的房主打出与纯服务器完全相同的对局；`error: true` 房主两次后熔断且结果相同）、
  `test/sim/model-worker.browser.test.js`（真实 Chrome Worker 返回与 Node 一致的 logits）、
  `test/server/genrs-static.test.js`（`/alphaark/econ/` 与 `/alphaark/model/` 静态资源）。

## 11. 下一阶段：完整经济决策迁到浏览器

把经济循环的候选枚举与动作应用也搬到房主浏览器的设计见
[`docs/ALPHAARK-HOST-STRATEGY-DESIGN.md`](ALPHAARK-HOST-STRATEGY-DESIGN.md)。当前实现是把**模型计算**全部交给房主，
规则状态与候选枚举仍在服务器；进一步拆分的条件与里程碑见该文档。

# act2autochess（盟约）后续训练与评估完备计划（2026-12-28）

<!-- doc: role=plan status=current -->

> 起点：`prts-plugin` @ `1c4ba43de`，act2 生产模型 `plan2-net199`（`training/.runs/fork-act2/runs/ppo-fork-act2-plan2/export-199`，
> registry 旧基线 `plan2-net199-500b`，2026-12-27 上线）。本文回答“盟约训练方向是否错了、200 轮大训为什么不理想、
> 接下来怎么练”，并把计划拆成有验收门的阶段。训练/评估改动**不随本次上线**。

## 1. 结论先行

**方向没有错，但主线选错了杠杆。** plan1（40 轮）+ plan2（200 轮）在**对齐环境、固定 gate** 上是实打实的提升
（hcClear 25.0%→31.8%，hiddenReach 62.4%→69.2%，FA win 68.1%→73.4%，配对 1000 局 p≤0.0016），说明 PPO + 对齐环境 +
Plan A 特征有效。但增益已递减，200 轮后的成绩被三件事卡住，而不是“再多跑几百轮 PPO”能解决：

1. **第一瓶颈已经变成隐藏核心转化率**：plan2 的 1000 局里，FA 胜 734 局，其中 692 局（94.3%）到达隐藏核心，
   只有 318 局通关——**隐藏核心转化率 46.0%**（boss_8 38.5% / boss_9 54.6% / boss_10 47.0%，按实际 `real.hcBoss`）。
   V3_1 为 84.2%，V3_1_1 为 86.3%（同样的 boss_8/9/10 在 V3_1_1 是 98.7%/100%/100%），AlphaArk v0.3.2 六隐藏平均 98.1%。
   **act2 打的是 V3_1_1 眼里最容易的三个隐藏 Boss，却只有约一半通关**——差距不在 Boss 难度表，而在 act2 的构筑强度/经济/站位。
2. **Final Assault 活着失败 194 局（19.4%）**：全部是 `faEndLp=0`、`dead=false`、`round=14`，平均只打到 FA 进度 0.702；
   另外 72 局（7.2%）阵亡，集中在 11–13 轮（15/18/22 局）。plan1 活着 FA 失败 243 局（24.3%）。这是除隐藏核心外的第二大失分池。
3. **构筑“摊薄”而不是“叠层”**：plan2 的 14 轮快照（`real.l14`）平均总层数 445.7、**主盟约层数 164.1**、激活盟约 9.0 个、
   出装 4.6 件；V3_1_1 总层数 554.8、21 主盟约 195.0、激活 7.4 个、出装 2.8 件；V3_1 主盟约 194.9。plan2 主盟约 67% 是
   `preciShip`（精准）、21% `skillfulShip`（灵巧）、3% `arcaneShip`（奥术）——与 V3_1_1 的盟约分布同构，但**主副层数都低**。
   dmg 61.3 vs V3_1_1 197.3，说明不是“没选对盟约”，而是叠层/装备效率与羁绊规模不足；同时出装 4.6 件高于 V3_1_1，需排查
   装备是否挤占了叠层/经济（金币、商店等级）节奏。

**外部交叉对比（2026-12-28 调研）**：
- PRTS《卫戍协议：盟约 下半》：隐秘核心条件为独立模拟「已激活盟约总层数 > 350 且剩余生命 > 1」；终极模拟敌人不降属性，
  机变阶段在第 3/9/11 轮（本仓库 act2 数据 `enemyScale`/`bossHpScale`/`hiddenRound`/`bossRound`/`lastRound` 与 V3_1_1
  `mode_single_20` **逐字段一致**；差异只在内容：act2 7 个 FA Boss/7 个隐藏权重里的 boss_8/9/10、7 张地图、盟约池与无 DIY/装备栏）。
- AlphaArk v0.3.2（Rust 引擎，PPO 每轮 1 万局，6 隐藏分支全打）：6 隐藏平均 98.1%、FA 98.7%；**v0.3.1→v0.3.2 只续训经济网
  77 轮×1 万局 +0.38pp（噪声内），v0.3.1 相比 v0.3.0 的主要提升来自新站位生成器 placement-v0.2.0**。技能/模组人工固定，模型不选。
- Stardust-minus/Stronghold-RL：BC→PPO→ABYSS 课程（60M 步）→联机；普通回合站位选择器 c9 + Boss 回合 xboss-v3 **额外 +0.13~+0.20 胜率**；强调 fresh seeds 确认与避免选型偏差。
- jiyideshenke/alpha-ark-cond：单条件网络覆盖 60 策略×5 技能/模组×10 核心盟约组，平均 R 17.529→18.168，但 10/60 band、3/10 盟约组显著回退，每条件约 100 局训练且候选 `net_239` 被配对检验淘汰 → 条件扩展必须逐条件验证，不能先铺大网。
- 通用 RL：势函数/课程可加速中后期目标（Generals.io）；课程+自适应熵+种群自博弈有效（Pommerman）。

## 2. 当前对照数据（2×500 对齐 gate，seeds 9700000/9200000，`training/eval/act2-diagnosis-2026-12-28.txt`）

| 指标 | plan1-net023 | **plan2-net199** | align13 | V3_1-align1 | V3_1_1-align1 |
|---|---:|---:|---:|---:|---:|
| hcClear | 25.0% | **31.8%** | 21.4% | 56.0% | 74.1% |
| hiddenReach | 62.4% | **69.2%** | 60.4% | 66.5% | 85.9% |
| hiddenGivenFaWin | 91.6% | **94.3%** | 90.5% | 74.7% | 91.6% |
| **hiddenConversion** | 40.1% | **46.0%** | 35.4% | 84.2% | 86.3% |
| FA win | 68.1% | **73.4%** | 66.7% | 89.0% | 93.8% |
| alive FA fail | 243 (24.3%) | **194 (19.4%)** | 256 (25.6%) | 83 (8.3%) | 58 (5.8%) |
| dead | 76 (7.6%) | **72 (7.2%)** | 77 (7.7%) | 27 (2.7%) | 4 (0.4%) |
| FA 胜未进隐藏 | 57 | **42** | 63 | 225 | 79 |
| dmg | 57.79 | **61.31** | 57.93 | 64.81 | 197.29 |
| R（修正后 profile） | — | **13.8149** | 12.565 | 15.514 | 17.640 |
| 隐藏实际通关 boss_8 / 9 / 10 | 33.5 / 50.8 / 37.5% | **38.5 / 54.6 / 47.0%** | 31.7 / 44.3 / 31.9% | 99.2 / 98.2 / 100% | 98.7 / 100 / 100% |
| 隐藏反事实分支（br.x）boss_8 / 9 / 10 | 32.5 / 49.4 / 39.9% | **40.1 / 58.9 / 43.4%** | 31.0 / 42.3 / 38.9% | 95.4 / 98.4 / 100% | 99.3 / 100 / 99.9% |
| 14 轮总层数 / 主盟约层 | 431.6 / 159.1 | **445.7 / 164.1** | 431.3 / 160.1 | 466.3 / 194.9 | 554.8 / 195.0 |
| 出装件数 | 4.54 | **4.60** | 4.21 | 2.60 | 2.82 |

补充事实：
- 不可比因素：act2 只从对齐 base（hcClear 0–2.5%）起步累计约 704 轮×512 局；V3_1_1-align1 是从旧强权重接上只跑 24 轮，
  且 V3_1/V3_1_1 有 DIY/装备栏（`equipHand`）动作空间、6 个隐藏 Boss、不同的地图/Boss 池。因此**不能直接拿 31.8% 对比 74.1%
  来断言“方向错了”**；但 act2 自身隐藏转化/FA 活着失败/叠层效率三项是可独立改进的真实差距。
- 训练/评估配置漂移：plan1/plan2/align6..13 实际用 `ECON_REAL_SURV=3, ECON_REAL_HC=50, ECON_REAL_TB_HC_MAX=70` 覆盖，
  而 `training/profiles/act2autochess.json` 仍写 `SURV1/HC35/TB_HC_MAX50` → 不带 env 覆盖的续训会悄悄把奖励换回旧档。
- 评估噪声：100 局贪心评估 hcClear 在 0.24–0.36 跳动却用于选 ckpt；需要固定 gate + fresh seeds 确认 + 分层诊断。
- 生产/评估站位口径不同：生产 bot（`server/match/botAlphaArk.js`）默认 `SP_ALPHAARK_REHEARSAL=6` 个布局排练；
  eval-suite 用静态 `placement-act2.genrs`（`SP_ALPHAARK_REHEARSAL` 不参与 Rust 评估）。同一模型线上/线下成绩不能直接混比。
- 兼容性核对（2026-12-28）：act2 `training/tables/versions/act2autochess/loadout.json` 112 条基础干员全部有技能+模组，且与
  V3_1_1 同名干员的技能/模组选择一致（空弦 S1、水月 S1、魔王 S2、塞雷娅 S3、仇白 S1、荒芜拉普兰德 S2 等 6 处与数据默认不同，
  但与 V3_1_1 loadout 相同）；act2 `enemyScale`/`bossHpScale`/`hiddenRound`/`bossRound`/`lastRound` 与 V3_1_1 等级 20 相同；
  act2 只移植了 `band_amiya`/`band_ioleta` 两个策略且训练锁 `band_amiya`；act2 无 DIY、`equipHand=false`、`SH_ITEM_ROW=0`。

## 3. 路线图（一句话）

**先把尺子校准并修奖励漂移（Phase 0）→ 小步受控三组 A/B 验证“奖励转向隐藏转化/LR/探索”是否还有 PPO 空间（Phase 1）→
把主战场转到站位生成器（尤其隐藏核心/Boss 回合）与 Boss 站位选择器（Phase 2）→ 杠杆验证后再扩条件/动作空间/规模（Phase 3）。**

### Phase 0 —— 校准尺子与修漂移（2026-12-28 已开始，全部通过才进 Phase 1）

| 项 | 动作 | 状态 / 验收 |
|---|---|---|
| 0.1 奖励配置漂移 | 把 `training/profiles/act2autochess.json` 的 `rewardProfile` 改为实际训练值：`ECON_REAL_SURV=3, ECON_REAL_FA=20, ECON_REAL_HC=50, ECON_REAL_TB_MODE=inverse, ECON_REAL_TB_T0=120, ECON_REAL_TB_FA_MAX=30, ECON_REAL_TB_HC_MAX=70, ECON_REAL_HID_GATE=350, ECON_REAL_HID_GATE_W=40, ECON_REAL_HID_GATE_MODE=hinge, ECON_REAL_HID_GATE_KNEE=0.75`；`test/tools/alphaark-fork-data.test.js` 钉死数值 | **已完成**（不再需要让训练命令手动带 reward env 覆盖） |
| 0.2 基线重登记 | 修 profile 后用 plan2-net199 重跑 2×500，注册 `plan2-net199-500b-fixed`（key `dace4e2f7387…`，envHash `ec5c11412f88…`，tag `plan2-net199-500-rewardfix`）。与旧 `plan2-net199-500b`（key `c9c5c8e8668a`）配对 1000 局逐指标 diff=0（旧评估实际运行时已带 reward 覆盖，R 与结果均一致；新条目只是让默认 profile 与评估指纹自洽） | **已完成** |
| 0.3 分层诊断工具 | 新增 `training/tools/act2-diagnose.mjs`（纯函数可测，`--run` 支持 tag/seed/games.json，`--json`）：输出阶段漏斗、实际/反事实隐藏 Boss 通关率、FA 失败 Boss、活着 FA 失败（轮次/进度/结束时 LP/编成）、阵亡轮次、14 轮盟约层/主盟约/出装/常用干员、LP 与层数曲线；测试 `test/tools/alphaark-act2-diagnose.test.js`。报告 `training/eval/act2-diagnosis-2026-12-28.txt` | **已完成** |
| 0.4 技能/模组/敌方数值核对 | act2 loadout 112 条与 V3_1_1 一致；`enemyScale`/`bossHpScale` 与 V3_1_1 等级 20 相同；hidden 只含 boss_8/9/10；差异为内容池/动作空间（见 §2） | **已完成（结论已入档）** |
| 0.5 rehearsal 口径 | 生产 `SP_ALPHAARK_REHEARSAL=6`，eval 静态 genrs。短期：所有对外“线上强度”声明同时标注生产 rehearsal 与 eval 静态口径，不混比；中期：在 eval-suite 增加 `--rehearsal N` 或在 Rust 侧对齐排练候选（需先做 JS↔Rust 一致性验证，不在 Phase 0 强行改 env） | **待办（进入 Phase 2 前处理）** |
| 0.6 评估协议升级 | 选型：训练中 100 局评估不再直接选 ckpt，只做看门狗；晋升一律 2×500 固定 seeds（9700000/9200000）+ 新 fresh seed（9300000 或 9600000 holdout）确认；`eval-suite compare` 必须用配对 CI；诊断报告随每个 gate 一起产出；所有续训命令显式写全 reward 参数（即使 profile 已修） | **待办（写进 Phase 1 流程，脚本可选加 `--strict-profile` 校验）** |

**Phase 0 出口条件**：0.1–0.4 全绿（已完成）、0.5/0.6 以文档和流程约定落地即可进 Phase 1；任何回归先修尺子。

### Phase 1 —— 小步受控三组 A/B（每组 40 轮 × 512 局，从 plan2 `state.pt` 续训）

统一条件：`--version act2autochess --init training/.runs/fork-act2/runs/ppo-fork-act2-plan2/state.pt --iters 40 --games 512 --jobs 16 --run <name>`，
环境：`ECON_INFER=1 ECON_INFER_JOBS=16 ECON_INFER_EVAL=1 ECON_EVAL_GAMES=100 ECON_EVAL_EVERY=4 ECON_NAT_PLAN=1 ECON_BAND=band_amiya OMP_NUM_THREADS=8 MKL_NUM_THREADS=8`；
奖励默认取自修正后的 profile（SURV3/FA20/HC50/TB_HC_MAX70/HID_GATE 350/W40/hinge .75），各组只改一个因素。长训练用
`Start-Process` 脱离（同步 shell 约 590 s 会被杀），每 10 轮检查日志无 error、entropy/KL/价值损失无异常。

| 组 | 变量 | 目的 | 命令差异 |
|---|---|---|---|
| **A 基线** | `ECON_LR=2e-5`，其余默认 | 修正 LR（plan1/2 用 1e-5，align13 用 1e-5 增益 0.5pp 且 dmg -3.3；默认 ppo 3e-5）在 40 轮内是否比 1e-5 更有效 | `ECON_LR=2e-5` |
| **B 隐藏转化奖励** | `ECON_REAL_HC=60 ECON_REAL_TB_HC_MAX=90 ECON_REAL_HID_GATE_W=20`（FA/SURV 不变） | 当前 46% 转化太低、FA 胜→隐藏已 94.3%，奖励应从“到达隐藏”转向“通关隐藏” | `ECON_LR=2e-5 ECON_REAL_HC=60 ECON_REAL_TB_HC_MAX=90 ECON_REAL_HID_GATE_W=20` |
| **C 探索/熵** | `ECON_LR=3e-5 ECON_ENT=0.005`（默认 ENT=0.001；计划前 entropy 已降到 ~0.54） | 检查后期是否探索不足；若 ENT 抬升后 KL/entropy 崩坏立即停止 | `ECON_LR=3e-5 ECON_ENT=0.005` |

评估与通过标准（每组 40 轮后）：
1. `eval-suite run --version act2autochess --net <.../export-last> --seeds 9700000,9200000 --games 500 --jobs 8 --tag plan-<A|B|C>-40 --register --name ... --notes ...`；
2. 与 `plan2-net199-500b-fixed` 做 `eval-suite compare --games 500`；同时跑 `act2-diagnose.mjs` 对比隐藏转化率、FA 活着失败、主盟约层数。
3. **晋升/保留标准**（任一组成立才进 Phase 2/继续）：`hcClear` 配对差 95% CI 下界 > 0 且 `hiddenReach`、`faWin` 不显著回退
   （下界 ≥ -2pp），或 `hcClear` 持平但 `R` 显著提升且隐藏转化率 +5pp 以上；`dead` 不得恶化超过 +1pp（CI 上界）。
   不满足则判为“PPO 微调空间有限”，把预算全部转到 Phase 2；若 B 组有效，再追加一组 40 轮确认（同一配方）后才算稳定改进。
4. Fresh seed 确认：任何准备恢复生产的 ckpt，必须在未参与选型的 seed（9300000/9600000）上再跑 500 局，指标不得显著低于 gate；
   100 局训练内评估只做看门狗，不用于选 ckpt。

### Phase 2 —— 主战场：站位生成器与 Boss 回合布局（预期最大杠杆）

依据：上游 AlphaArk v0.3.1→v0.3.2 的主要提升来自新站位生成器；Stronghold-RL 的普通回合站位器 c9 + Boss 回合 xboss-v3
带来 +0.13~+0.20 胜率；我们 act2 的隐藏核心失败 318 局（实际 boss_8 104/270 等）与 FA 活着失败 194 局都在固定 genrs 布局下发生，
且生产 rehearsal(6) 与 eval 静态 genrs 不一致。

1. **收集对齐状态**：在以 Phase 1 最优 ckpt（若 Phase 1 全败则用 `plan2-net199`）为 policy 的 eval/teacher 中收集隐藏核心与 Boss 回合状态
   （`fork-training placement` / `training/alphaark/env.sh` 的 `rl_gen.py` 流程；参考 `training/docs/TRAINING.md` placement 节）。
   训练权重可对隐藏核心/Boss 回合状态加权（如 hold-mix `384/boss192/seeds16` 的现有配方，或按隐藏核心回合 2× 采样）。
2. **RL 微调 placement-act2.genrs**：从当前 `training/.runs/fork-act2/genrs/placement-act2.genrs` 或其 RL checkpoint 续训；先 40–60 轮小预算，
   候选仅导出到 `genrs/candidates/`，**不得自动安装**；用 `placement-gate.mjs compare --version act2autochess --candidate <genrs> --net <固定 eval ckpt>`
   做 2×500（隐藏分支全开）门禁，要求 `errors=0, gen.fallback=0`、hcClear/hiddenReach/faProgress 不回退且至少一项严格提升、dead 上界 ≤ baseline+1pp。
   通过后按既有流程备份并安装（`--install-if-better`/显式 copy）。
3. **备选/并行**：若 placement 生成器增益有限，实装独立的 **Boss/隐藏核心回合站位选择器**（在 xboss-v3 思路下，对隐藏核心与 FA 回合的
   布局用 rehearse 候选 + 模型价值/胜负打分，参考 Stronghold-RL 的 xboss-v3；Rust 评估侧要能记录并重放选择结果，JS↔Rust parity 先行）。
4. **口径统一**：在 Phase 2 结束前解决 0.5：让 eval 能测生产 rehearsal 候选（或生产默认改为与 eval 相同的 genrs/选择器），
   对外成绩同时给两种口径。
5. **验收目标**：固定 eval ckpt 与静态/新 genrs 配对 2×500：**hiddenConversion 46%→≥60%**（boss_8/9/10 通关率更均衡，最低 boss 提升≥10pp），
   hcClear ≥ +5pp 且 FA win/隐藏到达不回退；否则回滚候选。

### Phase 3 —— 条件覆盖、动作空间与规模（前两阶段至少一项达标后再做）

1. **多 band 条件**：act2 40 个 band 只移植了 `band_amiya`/`band_ioleta`；按 `op-cond` 的教训逐 band 移植+验证（Rust 仅接受已逐条对齐的 band），
   条件嵌入/分 band 微调前先做单 band 100–200 局 A/B，10 个 band 中显著回退即停；Plan A 的 P/S 选择已在特征里，后续再放开 `SP_ALPHAARK_PLAN_BAND`（当前默认关）。
2. **动作空间**：评估把 `equipHand`（装备独立栏）、DIY 自选池、技能/模组选择纳入训练环境的收益（需先在 JS/Rust parity 与数据层完成）；
   在不破坏对齐环境下，小规模验证装备/技能条件后，再决定是否扩动作头。
3. **规模**：只有当前三阶段证明“梯度方向有效”后，才把每轮 512 局提到 2048–4096 局或增加轮数（目标至少 ~50–100M 步等效），
   并保持 GPU rollout 平衡；反之若 Phase 1–2 都无效，停止纯 PPO 加码，改为专攻数据结构化诊断/教师数据/规则改进
   （BC v2 已证 standalone 低于 PPO，不押 BC）。
4. **持续监控**：每轮 gate 都跑 `act2-diagnose` 与配对比较，记录到 `training/docs/STATUS.md`；每个阶段结束更新本文件“执行记录”。

## 4. 常用命令速查

```powershell
# 0) 环境检查 / 准备（确保 staging 新鲜）
node training/tools/models.mjs verify
node training/tools/fork-training.mjs prepare --version act2autochess

# 1) 训练一组（示例 B；长任务用 Start-Process 脱离，日志重定向到文件）
$env:ECON_INFER='1'; $env:ECON_INFER_JOBS='16'; $env:ECON_INFER_EVAL='1'; $env:ECON_EVAL_GAMES='100'; $env:ECON_EVAL_EVERY='4'
$env:ECON_NAT_PLAN='1'; $env:ECON_BAND='band_amiya'; $env:OMP_NUM_THREADS='8'; $env:MKL_NUM_THREADS='8'
$env:ECON_LR='2e-5'; $env:ECON_REAL_HC='60'; $env:ECON_REAL_TB_HC_MAX='90'; $env:ECON_REAL_HID_GATE_W='20'
node training/tools/fork-training.mjs train --version act2autochess --out training/.runs/fork-act2 `
  --python C:/Users/31273/AppData/Local/Python/pythoncore-3.14-64/python.exe `
  --init training/.runs/fork-act2/runs/ppo-fork-act2-plan2/state.pt --iters 40 --games 512 --jobs 16 --run planB-hidden40

# 2) 导出（在 training/trainer/econ/full/attn 下；net 前缀为 export-NN）
python export.py <run>/net_040.pt <run>/export-040

# 3) 2x500 gate + 登记
node training/tools/eval-suite.mjs run --version act2autochess `
  --net "D:/DOTK/stronghold-protocol-secondary-development-download/training/.runs/fork-act2/runs/ppo-fork-act2-planB-hidden40/export-040" `
  --seeds 9700000,9200000 --games 500 --jobs 8 --tag gate-planB-40 --register --name gate-planB-40 --kind candidate `
  --parent dace4e2f7387a0d40f096aa64c9029fca06a908cef9c1e9d17600b2daea68f04

# 4) 配对对比 + 分层诊断
node training/tools/eval-suite.mjs compare --baseline plan2-net199-500b-fixed --candidate gate-planB-40 --games 500
node training/tools/act2-diagnose.mjs --run training/.runs/eval-suite/gate-planB-40 --out training/eval/diag-planB-40.txt

# 5) 站位门禁（候选 genrs；不自动安装）
node training/tools/placement-gate.mjs compare --version act2autochess --candidate <candidate.genrs> --net <export-prefix> --seeds 9700000,9200000 --games 500
```

## 4.1 执行记录（2026-12-28）

### Phase 1 A 组：`planA-lr2e5-40`（已完成，未过晋升门）

- 训练：40 轮×512 局，从 `plan2/state.pt` 续训，`ECON_LR=2e-5`，修正后 profile 奖励，0 错误；输出
  `training/.runs/fork-act2/runs/planA-lr2e5-40/cur`（iter 39 结束）。
- 2×500 gate（seeds 9700000/9200000，1000 局）：registered key `152097d1766a6eb9…`（seed 9300000 fresh 合并进同一 entry），
  gate 指标 hcClear **33.7%**、hiddenReach 69.3%、FA win 73.7%、dead 7.7%、dmg **58.72**、R 13.776、faProgress 0.8614；
  fresh seed 9300000×500：hcClear 33.0%、hidden 67.4%、FA 70.4%、dead 6.6%、dmg 57.38、R 13.769（与 gate 一致，无选型偏差）。
- 与 `plan2-net199-500b-fixed` 配对 1000 局（`training/eval/compare-planA-vs-plan2.txt`）：
  hcClear **+1.9pp CI [-1.6, +5.5]**（McNemar p=0.30）；hiddenReach +0.1pp CI [-3.3, +3.4]；FA win +0.3pp CI [-2.8, +3.5]；
  dead +0.5pp CI [-1.4, +2.4]；**dmg -2.58 CI [-4.63, -0.53] 显著回退**；R -0.04 CI [-0.48, +0.40]。
- 分层诊断（`training/eval/diag-planA-lr2e5-40.txt`）：隐藏转化 46.0%→**48.6%**（boss_8 39.6% / boss_9 57.7% / boss_10 50.5%），
  活着 FA 失败 19.4%→18.6%，主盟约层数 164.1→162.6（几乎不变），出装 4.6→4.67，LAYER 445.7→443.0。
- **结论：A 组未达晋升标准**（hcClear CI 跨 0，dmg 显著回退，隐藏转化仅 +2.6pp 不显著）。按计划 §3 Phase 1 的停止条款，
  说明单靠继续 PPO+LR 调整空间有限，预算转向 Phase 2（站位生成器/Boss 回合布局）；是否仍补跑 B 组（奖励向隐藏转化）由 owner
  决定（预计 47 分钟训练 + 6 分钟评估）。

### Phase 1 B 组：`planB-hidden40`（已完成，未过晋升门）

- 训练：40 轮×512 局，从 `plan2/state.pt` 续训，`ECON_LR=2e-5`，奖励 `ECON_REAL_HC=60 / ECON_REAL_TB_HC_MAX=90 / ECON_REAL_HID_GATE_W=20`（其余沿用修正后 profile），0 错误；
  输出 `training/.runs/fork-act2/runs/planB-hidden40/cur`。
- 2×500 gate（seeds 9700000/9200000）+ fresh seed 9300000×500（同一 key `7af38312d031…`）：gate hcClear 31.8%、hiddenReach 68.8%、
  FA win 73.7%、dead 6.8%、dmg 59.61、R 13.906；fresh 9300000：hcClear 31.8%、hidden 64.4%、FA 68.2%、dmg 59.98、R 13.519。
- 与 `plan2-net199-500b-fixed` 配对 1000 局（`training/eval/compare-planB-vs-plan2.txt`）：**hcClear +0.0pp CI [-3.5, +3.5]（157 vs 157，p=1.0）**；
  hiddenReach -0.4pp CI [-3.8, +2.8]；FA win +0.3pp CI [-2.9, +3.3]；dead -0.4pp CI [-2.2, +1.5]；
  dmg -1.69 CI [-3.71, +0.22]；R +0.09 CI [-0.34, +0.50]；hidSum +3.6 CI [-6.1, +12.5]。
- 分层诊断（`training/eval/diag-planB-hidden40.txt`）：隐藏转化 46.0%→**46.2%**（boss_8 38.2% / boss_9 55.4% / boss_10 46.9%），
  活着 FA 失败 19.4%→19.5%，主盟约层数 164.1→162.7，出装 4.6→4.51，总层数 445.7→446.1——全部无变化。
- **结论：B 组完全未产生增益**（提高隐藏通关奖励与降低到达权重没有改变隐藏转化或构筑集中度）。结合 A 组（+1.9pp 不显著、dmg 回退），
  Phase 1 已证明“纯 PPO + LR/奖励微调”在当前动作头与静态站位下无效；按计划停止 Phase 1，预算全部转向 **Phase 2（站位生成器/Boss
  回合布局）**。C 组（探索）不再单独消耗预算（无奖励/结构变化前提下仅抬熵/学习率，A/B 已覆盖 PPO 微调空间）。

### Phase 2 第一版：`placement-act2-plan2-rl`（2026-12-28，门禁通过并已安装）

- 训练：40 轮（960 states、71,072 场战斗、0 illegal/invalid，期间 1 次 evaluator 重启后正常恢复并导出），从
  `placement-act2-align10-rl/cur.pt` 续训，评估网络 `plan2/export-199`，hold-mix 384 / hold-boss 192 / hold-seeds 16，
  leader inverse w0.5 t0 120 lam0.5 frac0.4 K10 seeds10，lr 1e-5，B24 K8 seeds6；候选导出到 `genrs/candidates/`。
- 门禁 `placement-act2-plan2-rl-500`（`placement-gate.mjs compare`，seeds 9700000/9200000 × 500，candidate vs 已安装
  `placement-act2.genrs`，`--net export-199`，报告 `training/eval/placement-plan2-gate.txt`）：
  errors/fallback/genErrors 0/0/0；**dead 7.20%→5.60%（-1.60pp）**；**hidden clear 31.80%→33.50%（+1.70pp）**；
  hidden reach 69.20%→69.50%（+0.30pp）；**FA progress .8702→.8851（+1.49pp）**；win 73.40%→74.80%；
  HC credit .5113→.5202；hidSum 410.8→415.2；picks 14,504→14,537 → **gate PASS (improving: hcl, hid, fa)**。
- 按 Phase 2 流程已备份并安装：旧 `placement-act2.genrs` → `training/.runs/fork-act2/genrs/placement-act2.backup-20261228-224244.genrs`；
  新 `placement-act2.genrs` SHA256 `F2F059DC…76538D5`（候选 `placement-act2-placement-act2-plan2-rl-20261228141714.genrs`）。
  安装仅影响本机训练/评估的 GenRS；**未改线上生产配置/模型/JS bot**。
- 局限与后续：本版只提升了 1.7pp hcClear（转化率约 46%→48.2%），还远未达到 60% 目标；且新 genrs 产生新 fingerprint，后续
  与旧 registry 条目对比前需用新 genrs 重评基线。下一轮 Phase 2 重点：① 用新 genrs 跑一次 plan2/planA 的 2×500 确认安装后
  真实增益并登记新基线；② 收集隐藏核心/Boss 回合状态进一步加大 Boss 权重或实装 Boss 回合布局选择器（xboss-v3 思路）；
  ③ 同步解决生产 `SP_ALPHAARK_REHEARSAL=6` 与评估静态 genrs 口径差异（0.5）。

### Phase 2 第二轮：新 genrs 基线复评 + Boss 加权候选 `placement-act2-plan2-boss-rl`（2026-12-28，门禁 FAIL，未安装）

- **新 genrs 基线复评**：`baseline-plan2-placement-plan2rl-500`（key `6a85582761ae…`）用新安装的 `placement-act2.genrs` 重评
  `plan2/export-199` 2×500：hcClear **33.5%**、hiddenReach 69.5%、FA win 74.8%、dead 5.6%、dmg 61.88、R 14.053。
  对比旧 genrs 的 `plan2-net199-500b-fixed`（31.8% / 69.2% / 73.4% / 7.2% / dmg 61.31 / R 13.815）：**+1.7pp hcClear、+1.6pp dead 改善、
  +1.4pp FA win、R +0.24**，确认第一轮 placement 的增益在独立重评中成立（同时作为新 genrs 的基线）。
- **Boss 加权候选**：`placement-act2-plan2-boss-rl`，40 轮（960 states、105,006 battles，it40 有 8 个 illegal 状态），从
  `placement-act2-plan2-rl/cur.pt` 续训，`leader-frac 0.6 / leader-K 12 / leader-seeds 12`、`hold-boss 384`（其余同前轮），
  候选 `placement-act2-placement-act2-plan2-boss-rl-20261228153218.genrs`。
- **门禁** `placement-act2-plan2-boss-rl-500`（candidate vs 已安装新 genrs，`training/eval/placement-plan2-boss-gate.txt`）：
  dead 5.60%→6.70%（+1.10pp，超 +1pp 上限 FAIL）；hidden clear 33.50%→32.90%（-0.60pp FAIL）；hidden reach 69.50%→69.20%（-0.30pp FAIL）；
  FA progress .8851→.8793（-0.58pp FAIL）；win 74.8%→73.9%；hidSum 415.2→413.9 → **gate FAIL (improving: none)**。
- **处理**：不安装，保持 2026-12-28 第一轮安装的 `placement-act2.genrs`（SHA256 `F2F059DC…76538D5`）；候选留在 `genrs/candidates/`。
- **结论**：简单把 Boss 回合采样占比从 0.4 提到 0.6 并不能继续提升（还引入非法布局与 dead 上升）；下一步应转向结构性改变
  （独立的 Boss/隐藏核心回合布局选择器 xboss-v3 思路、或提高隐藏核心分支覆盖/教师数据），并先清理 illegal 状态来源。

### Phase 2 第三轮：`placement-act2-plan2-r3-rl`（2026-12-29，门禁 FAIL，未安装）

- 训练：40 轮（960 states、75,178 battles，0 illegal / 0 invalid，0 evaluator restarts），从 `placement-act2-plan2-rl/cur.pt`
  续训，`leader-lam 1.0`（FA 永久层数更大权重）、`leader-frac 0.5 / leader-K 10 / leader-seeds 10`、`lr 5e-6`、`hold-boss 192`；
  候选 `placement-act2-placement-act2-plan2-r3-rl-20261228163922.genrs`。
- 门禁 `placement-act2-plan2-r3-rl-500` vs 已安装新 genrs（`training/eval/placement-plan2-r3-gate.txt`）：
  errors/fallback 0；dead 5.60%→5.80%（+0.20pp ok）；hidden reach 69.50%→69.60%（ok）；FA progress .8851→.8853（ok）；
  win 74.80%→75.10%；**hidden clear 33.50%→32.20%（-1.30pp FAIL）** → **gate FAIL (improving: hid, fa)**，未安装。
- **结论**：连续两轮 placement RL（Boss 加权 0.6、leader-lam 1.0/lr 5e-6）都过不了门禁；单靠同一生成器继续 RL 微调已到平台，
  当前安装版 `placement-act2.genrs`（F2F059DC…，plan2-rl）仍是本机最优。下一步若继续 Phase 2，应做独立 Boss/隐藏核心布局选择器
  （xboss-v3 思路）或新的教师/隐藏分支数据，而不是继续在同一目标上微调；同时可把重点转向“线上 rehearsal 口径对齐”与
  “把当前已安装 genrs 的 +1.7pp 增益纳入后续基线/模型”。

### Phase 2 第四轮：新 genrs 下的 PPO 适配 `planC-newgenrs-40`（2026-12-29，门禁 FAIL）

- 训练：40 轮×512 局，从 `plan2/state.pt` 续训，使用已安装的新 `placement-act2.genrs`、`ECON_LR=1e-5`、修正后 profile 奖励，0 错误；
  输出 `training/.runs/fork-act2/runs/planC-newgenrs-40/cur`。
- 2×500 gate + fresh seed 9300000×500（registry key `a35a63f14f4a…`）：gate hcClear 31.5%、hiddenReach 66.3%、FA win 71.3%、
  dead 7.1%、R 13.624；fresh 9300000 hcClear 33.8%、hidden 69.0%、FA 73.0%、dead 7.2%、R 14.038。
- 与 `baseline-plan2-placement-plan2rl-500` 配对 1000 局（`training/eval/compare-planC-vs-newgenrs-baseline.txt`）：
  hcClear **-2.0pp CI [-5.4, +1.4]**；hiddenReach -3.2pp CI [-6.7, +0.1]（p=.065）；**FA win -3.5pp CI [-6.6, -0.3]（p=.032 显著回退）**；
  dead +1.5pp CI [-0.2, +3.2]；**R -0.43 CI [-0.86, -0.03] 显著回退**。
- **结论**：新 genrs 下的 PPO 适配同样没有收益、反而回退。结合 Phase 1 A/B 与 Phase 2 二/三轮，当前最优组合已经确定：
  **`plan2/export-199` + 已安装的 `placement-act2.genrs`（plan2-rl，F2F059DC…）= `baseline-plan2-placement-plan2rl-500`**
  （hcClear 33.5% / hiddenReach 69.5% / FA win 74.8% / dead 5.6% / R 14.05，registry #1）。继续同方向 RL 微调没有价值；
  如仍要推进，只能做真正的结构性改动（独立 Boss/隐藏核心布局选择器或新的教师/规则/内容），或先对齐生产 rehearsal 口径/上线评估。

### Phase 2 第五轮（方案 1 结构拆分）：Boss/隐藏核心专用生成器 + 普通回合旧生成器（2026-12-29，未采纳）

- **结构**：利用引擎已有的双生成器开关（`ECON_GEN_RS_NORMAL` 普通回合 / `ECON_GEN_RS` Boss 与隐藏回合），训练 Boss 专用生成器
  `placement-act2-boss-spec-rl`（40 轮、960 states、103,300 battles、0 illegal，末次 1 次 evaluator 重启恢复；从 `placement-act2-plan2-rl/cur.pt`
  续训，`leader-frac 1.0`、`leader-lam 1.0`、`leader-K 10 / seeds 10`、`lr 1e-5`、`hold-boss 384`），普通回合保持已安装
  `placement-act2.genrs`。候选 `placement-act2-placement-act2-boss-spec-rl-20261229130827.genrs`。
- **2×500 gate（混合部署）**：`gate-boss-spec-hybrid-500`（key `439a286c55e8…`）：hcClear **34.0%**、hiddenReach 70.3%、FA win 75.3%、
  dead 5.6%、dmg 61.99、R 14.063。与 `baseline-plan2-placement-plan2rl-500` 配对 1000 局（`training/eval/compare-bossspec-vs-baseline.txt`）：
  hcClear **+0.5pp CI [-1.2, +2.2]**（p=.65）；hiddenReach +0.8pp CI [-0.4, +2.2]；FA win +0.5pp CI [-0.8, +1.9]；dead 0.0pp；
  dmg +0.10；R +0.01 CI [-0.13, +0.15]——**方向为正但全部不显著**。分层诊断：隐藏转化 48.2%→48.4%，boss_8 39.4% / boss_9 61.7% / boss_10 47.3%。
- **fresh seed 9300000×500**：hcClear **28.6%**、hiddenReach 66.8%、FA win 71.2%、dead 8.4%、dmg 56.75、R 13.578（明显低于 gate，
  未能确认泛化，key `6aa109a2e5d8…`，name `fresh-boss-spec-hybrid-9300000`）。
- **结论**：Boss 专用生成器 + 普通生成器的混合没有带来可确认的独立增益（gate 不显著、fresh seed 回落），**不采纳**；继续保留
  已安装的 `placement-act2.genrs`（plan2-rl）和 `plan2/export-199`。同时修复 `eval-suite run --register` 未把 `--genrs` 透传给
  `registerFromManifest`（导致自定义 genrs 运行注册时指纹与 manifest 不一致、`reg.entries[key]` 取到 undefined 的 `name` 报错）的 bug。
- **总体结论**：act2 当前最优稳定组合 = `plan2/export-199` + `placement-act2.genrs`（plan2-rl）＝ `baseline-plan2-placement-plan2rl-500`
  （hcClear 33.5% / hidden 69.5% / FA 74.8% / dead 5.6% / R 14.05）。Phase 1 的 LR/奖励微调、Phase 2 的生成器 RL 微调/Boss 专用
  生成器均已验证过没有进一步显著收益；后续如继续，需要新的教师数据/规则/动作空间或线上口径对齐，而不是重复同方向实验。

### 修正后的大样本验证：`planD-scale200`（2026-12-30，首次在 5000 局上显著提升）

- **背景修正**：前几轮把 2×500（1000 局，hcClear CI 半宽 ±3.5pp）的“不显著”误判为“到顶”；实际上连第一轮 placement 的 +1.7pp 在 1000 局上也不显著（CI [-1.3,+4.6]）。真正的问题是评估样本量不足 + 训练预算只有 plan2 的 1/5。
- **高统计效力基线** `gate5-baseline-plan2rl-1000`（5 seeds 9700000/9200000/9300000/9400000/9500000 × 1000 = 5000 局，`plan2/export-199` + 已安装 genrs）：
  hcClear 32.98%、hiddenReach 68.58%、FA win 73.26%、dead 6.10%、dmg 60.53、R 13.956。
- **`planD-scale200`**：从 `plan2/state.pt` 续训 200 轮×512 局 = 102,400 局（中途在 iter 95 暂停保存 `state.pt`，次日从 iter 96 续跑到 200 轮），`ECON_LR=1e-5`、修正后 profile 奖励、已安装新 genrs、`ECON_NAT_PLAN=1`、`ECON_BAND=band_amiya`；最终 `training/.runs/fork-act2/runs/planD-scale200/cur`。
- **5×1000 配对 gate（5000 局；`training/eval/compare-planD-vs-baseline.txt`）**：

| 指标 | 基线 | planD-scale200 | 配对差 | 95% CI | McNemar p |
|---|---:|---:|---:|---|---:|
| **hcClear** | 32.98% | **34.62%** | **+1.64pp** | **[+0.06, +3.22]** | **0.046** |
| hiddenReach | 68.58% | 69.62% | +1.04pp | [-0.44, +2.48] | 0.175 |
| FA win | 73.26% | 74.34% | +1.08pp | [-0.36, +2.46] | 0.135 |
| **hcProgress** | 0.5181 | **0.5390** | **+2.09pp** | **[+0.73, +3.49]** | — |
| dead | 6.10% | 6.28% | +0.18pp | [-0.66, +0.96] | 0.699 |
| dmg | 60.53 | 60.81 | +0.28 | [-0.65, +1.19] | — |
| **R** | 13.9555 | **14.1887** | **+0.233** | **[+0.040, +0.428]** | — |

  → 5 个 seed 的 hcClear 分别为 31.7% / 33.9% / 35.7% / 34.4% / 37.4%（基线 31.1%–35.1%），**hcClear、hcProgress、R 首次达到统计显著**。
- **独立 fresh holdout 9600000×500**：hcClear **35.0%**、hiddenReach 68.4%、FA win 73.6%、dead 6.8%、R 14.154（与 gate 方向一致）。
- **分层诊断**（`training/eval/diag-planD-scale200.txt`）：隐藏转化 46.0%→**49.7%**（boss_8 42.5% / boss_9 57.4% / boss_10 51.4%），
  活着 FA 失败 19.4%，主盟约层数 162.9，总层数 447.0，出装 4.88。
- **结论**：**200 轮规模续训确实有效**（+1.64pp hcClear、+2.09pp hcProgress、R +0.23 显著），此前“纯 PPO 无效/到顶”的判断被推翻；
  之前 40 轮小实验加 1000 局噪声掩盖了真实的小幅持续收益。`gate5-planD-scale200-1000`（key `3f1f134f508f…`）现为 registry #1。
- **下一步建议**：沿同配方继续更长规模（如 200→400/600 轮，配合 5×1000 gate 在 300/400 轮检查是否继续上升），并扩大有效评估到 5×1000；
  同时再单变量验证 `band_ioleta`、恢复/对齐生产 rehearsal 口径；不要再回到 40 轮 + 1000 局的判定方式。

### 线上站位链路核查与方案 A 本地验证（2026-12-31）

- **线上核查**（只读）：线上 Node 进程无任何 `SP_ALPHAARK_*` / `UPEVAL_*` 环境变量；服务器没有 `serve_gen` / `infer_server` / `sh_env` 进程与 gen 端口；`training/.runs/fork-act2/genrs` 不存在；系统 Python 3.11 无 torch → `botAlphaArk.js` 的 `GEN_PORTS=[]`，`genPlan()` 从不执行。线上站位实际是 `B.planLayoutSteps` 的 `REHEARSAL_VARIANTS` 旧启发式候选 + 6 次真实战斗排练；训练/评估用的 `placement-act2.genrs` 从未进入线上链路（经济模型在线 → 叠层正常；站位仍是旧规则 → 站位差）。服务器只有 `training/engine` 源码（无 target 二进制、无 cargo），无法直接跑 Rust gen 服务。
- **方案 A 本地验证（Windows 本机，未动服务器）**：用本地 Python 3.14 + torch 2.14 启动 `training/trainer/train/gen/serve_gen.py <placement-act2-plan2-rl/cur.pt> 8850 --mode b --threads 4 --rate-b 0`（需 `--rate-b 0` 跳过不存在的 scorer_v5r.pt；并传 `SH_TABLES=training/.runs/fork-act2/generated/tables_v3_1_1.json`、`SH_LOADOUT`、`SH_SIMDATA`、`ECON_VERSION=act3autochess@V3_1`、`ECON_DATA_DIR`、`ECON_BAND=band_amiya`、`ECON_NAT_PLAN=1` 等 act2 环境）。
- **验证结果**：`tools/botbench.mjs --configs solo:ABYSS --seeds 5 --seed 101 --jobs 1 --rehearsal 6 --bot alpha-ark`（`UPEVAL_NET=training/models/aligned/act2autochess`，`SP_ALPHAARK_GEN_PORTS=8850`）：
  - sidecar 收到 **73 次**请求（每局 15 轮 × 5 局少 2 轮），全部 `src=greedy`、`illegal=0`、`fallback=0`；单次延迟 **p50 46.8 ms / max 66.3 ms**（CPU 4 线程）
  - 5 局结果（with-gen vs no-gen）：胜场同为 3/5、errors 均为 0；with-gen 的 `roundsPassed` 14,7,5,**15**,14 vs 14,7,5,14,14，种子 104 存活到 15 轮且 finalLP 11（no-gen 该局 14 轮 LP 0）；种子 105 同 14 轮 LP 22；总伤害各有高低（13000k/25106k vs 18825k/22798k 等）
  - 每次 prep 的总耗时 p50 788 ms（with-gen）vs 1231 ms（no-gen），p95 1650 ms vs 3227 ms（gen 请求本身 ~47ms，且用了 gen 候选后排练候选选择更快/更稳）
  - → 方案 A 在本机可行：生成器 sidecar 延迟低、无非法布局、bot 正常调用且结果不劣于旧链路（小样本 5 局，需更多局与可视对比后再上生产）。**服务器未做任何改动**；生产上线需安装 CPU torch + 部署 `serve_gen` 代码/权重 + 设 `SP_ALPHAARK_GEN_PORTS` + 重启，待 owner 许可。

### 方案 A1：纯 JS 站位生成器移植（2025-12-31 本地完成，未上线）

- **新增** `server/ai/alphaark/gen/genrs.js`：把 `training/engine/src/gen.rs` 标量推理 + `lpfeat`（层数势能）移植为纯 JS（无 npm 依赖）：`SHGENRS1–4` bundle 加载（header/JSON tensors/tables、`teremb`、`lpg/lpp`、`sumemb/gate`、terrain、`tab.lp`）、特征构造、合法性校验、mode b 贪婪解码、mode a 采样解码（`PCG64`/`seed_seq`/`inv_cdf`），`respond(body)` 返回与 `serve_gen.py`/Rust 相同的 `{plan, changed, fallback, gain, src, mode…}` 形状。
- **接入** `server/match/botAlphaArk.js`：设置 `SP_ALPHAARK_GEN_RS=<bundle 路径>` 时懒加载并缓存进程内 JS 生成器（优先于 HTTP sidecar）；未设置时原有 `SP_ALPHAARK_GEN_PORTS` HTTP 路径不变；`tools/botbench.mjs` 透传该环境变量。
- **对齐验证**（Python `serve_gen.py` CPU sidecar vs JS，同一组 botbench 实测请求）：
  - mode b：**15/15 请求 plan/src/fallback/changed/illegal 完全一致**
  - mode a + plans K=16：5/5 请求**全部 17 个候选布局集合完全一致**（`plan` 选择差异仅因 Python 侧缺 v5r scorer 桩，JS/Rust 取 greedy 候选）
  - 无 sidecar、无 Python 端到端：`SP_ALPHAARK_GEN_RS=<bundle> node tools/botbench.mjs --configs solo:ABYSS --seeds 1 --seed 101 --jobs 1 --rehearsal 6 --bot alpha-ark`（`UPEVAL_NET=training/models/aligned/act2autochess`）→ WIN、errors 0、15 preps、与 sidecar 版统计一致
- **延迟**：JS mode b 单次请求 p50 **453 ms** / max 513 ms（Python sidecar 4 线程 ~40–60 ms）；每轮 prep 总耗时 p50 1358 ms（含 6 候选排练），端到端 1 局 ~22 s（bench）。**风险**：JS 当前在主线程同步执行，每次 bot prep 约阻塞事件循环 0.45 s；上线前建议放 worker thread / 子进程，或降 K/缓存；float32 用 `Math.fround` 模拟，实测一致但极近 tie 的 logits 理论可能偏差。
- **测试**：`test/match/alphaark-genrs.test.js`（5 项，含 fixture `test/fixtures/alphaark-genrs-request.json`）+ `alphaark-act2`/`alphaark-standard-view` 共 13/13 pass；eslint 0 error。依赖 `.genrs` 的用例在 bundle 不存在时自动 skip。上线仍需：把 `placement-act2.genrs` 作为外部权重放到 `training/models/`（与 econ 模型同流程）并设置 `SP_ALPHAARK_GEN_RS`、重启；服务器暂未改动。

### 方案 A1 优化：Worker 线程 + 异步 prep 驱动（2025-12-31 本地验证）

- **改动**：新增 `server/ai/alphaark/gen/worker.js`（worker 内加载 `.genrs`，顺序处理 `{id, body}` 请求，返回 `{id, ok, result|error}`）与 `server/ai/alphaark/gen/genClient.js`（`GenClient.request(body)->Promise`、`dispose()`，空闲 `unref()`，有请求时 `ref()`）；`botAlphaArk.js` 把 `genPlan` 拆成 `genRequest()` + `applyGenResponse()`，设置 `SP_ALPHAARK_GEN_RS` 时 `prepEnd` **yield `GenClient.request()` 的 Promise**（HTTP sidecar 路径保持同步不变）；`server/match/match/prep.js` 的 `drive()` 支持 bot 生成器 yield thenable：resolve 后以 `gen.next(value)` 在 `later(0)` 中恢复，reject 走 `reportError` + `then(null)`，仍然受 `valid()` 的 round/phase 取消保护；`tools/ai/run-match.mjs` 在虚拟队列空但 `_botPending` 有在途 Promise 时等待其 settle（原 Promise 拒绝已由驱动报告，bench 不会被拒绝打断）。
- **验证**：
  - `alphaark-genrs` 7/7（含 worker 客户端测试：与 `respond()` 一致、并发请求顺序化、错误可恢复、坏 bundle 拒绝、dispose 拒绝在途/后续请求）+ `bot-strategies` 16/16（含 3 个 thenable 驱动测试：恢复传值、拒绝上报并清理、失效 prep 丢弃）；`alphaark-genrs`+`bot-strategies`+`alphaark-adapter`+`alphaark-act2` 共 32/32；`external-advisor`/`external-llm` 37/37；eslint 0 error。
  - 无 sidecar 端到端：`SP_ALPHAARK_GEN_RS=<bundle> node tools/botbench.mjs --configs solo:ABYSS --seeds 1 --seed 101 --jobs 1 --rehearsal 6 --bot alpha-ark` → WIN、14 轮、LP 0、15 preps、errors 0，经济/棋盘/盟约/层数/漏怪统计与同步版一致，整局墙钟 21.6–21.8 s（同步版 21.8 s）。
  - **事件循环阻塞**（8 棋子请求，`monitorEventLoopDelay` 5 ms 分辨率）：同步 `respond()` wall 512 ms / 最大循环延迟 **530.6 ms**；worker 冷启动 wall 550 ms / 最大延迟 **31.1 ms**；预热 wall 415 ms / 最大延迟 **30.7 ms**；布局与同步版一致。整局 botbench 的 p50 循环延迟 18.2 ms，但仍有最大 **2004.9 ms** 的尖峰，来自其它同步 bot 工作（候选排练战斗/评分），不是站位生成器。
- **遗留**：每个 bot 实例懒建一个 worker、共享给该 bot 的后续对局，空闲时 unref 不阻止进程退出，但没有在 `makeAlphaArkBot` 上暴露 dispose（长时间进程构造多个 bot 实例时可加按 bundle 路径共享客户端）；上线仍需把 `placement-act2.genrs` 放 `training/models/` 并设 `SP_ALPHAARK_GEN_RS`（服务器仍未动）。

### 方案 A1 优化 2：Worker 计算热点优化（2025-12-31 本地验证）

- **热点**（`node --cpu-prof` 8 棋子请求）：`gemm` 占 `respond()` ~90%；`geluArr` ~3%，`step` 胶水 ~2.6%，softmax/expf/layerNorm ~2%；其余层 ReLU 输出约 **87.7% 为精确 0**。
- **改动**（仅 `server/ai/alphaark/gen/genrs.js`）：稠密 packed GEMM 重排为 **4 列输出 × 8 行输入**的块（含 4/2/1 余数块），每个输出的 `k` 仍升序累加、`fround(x*w+acc)` 语义与 bias 最后相加不变；ReLU 后的 `linear2` 改用稀疏输入 `gemmSparse`，每行仅按升序访问非零 `k`，跳过 ~88% MAC，结果与稠密版逐位一致。
- **数字**：15 个真实 botbench 请求 mode b 预热 p50 **453.4 → 290.5 ms**（max 513 → 330 ms，~1.56×）；worker 预热 p50 **284.9 ms**（冷启动 458 ms）；主线程事件循环最大延迟仍 ~31 ms；无 sidecar 端到端 botbench WIN、LP 0、15 preps、errors 0，整局墙钟 19.8 s（优化前 21.6–21.8 s）。
- **一致性**：15/15 真实请求与 Python sidecar 的 plan/src/fallback/changed/illegal/gain/mode 完全一致；fixture 的 mode b plan 与 mode a K=16 候选集完全一致；`alphaark-genrs`+`bot-strategies` 23/23（含 `alphaark-act2` 共 26/26）通过；eslint 0 error。
- **剩余空间**：稠密 GEMM 仍占 ~78%，受标量 JS 模拟 f32 FMA 限制；再要 2–4× 需要 WASM SIMD/native。小项：GEMM 余数列、GELU/expf、每步临时分配。

### 方案 A1 优化 3：低内存约束下的进一步提速（2025-12-31 本地验证）

- **约束**：保持纯 JS、零依赖、单 worker，不引入 WASM/native/额外线程，内存不升反降。
- **热点**（真实 8 棋子请求 profile）：稠密 `gemm` ~76–80%、稀疏 FFN ~8%、`geluArr`/expf ~5–7%、`step` 胶水/attention ~5%、layerNorm/softmax/GC ~2%。
- **保留的改动**（仅 `server/ai/alphaark/gen/genrs.js`）：
  - 稠密 GEMM 改为 **8 列 × 4 行**分块（行块在外层、两组 8 列在内层，4/3/2/1 行尾块），提高 x 行块跨列组的缓存复用（真实请求 +2–3%）
  - 余数列 `gemmRem`：`o mod 16` 的列用 4 列 × 2 行向量化（如 `nn=31` 时注意力打分矩阵），保持 k 升序 f32 累加
  - 直接从 QKV 行构造 packed Kᵀ/V，去掉每 head/层/步的 `kt`/`vh` 转置缓冲与 `Packed.fillKxo`；`ctxv` 手工拷贝
  - 每实例可复用 scratch 工作区（`_ws` / `_packed`），跨步/跨请求复用，减少 GC 与峰值分配；候选头改用 typed array
  - **每解码序列投影缓存**：第一步后仅重投影新落位棋子 token 及 ≤3 个占用/front/back 变化的地块 token，复用 piece/tile embedding 与 `tv` 行（~8 ms/请求）
  - `expf` 的 2ⁿ 用 f64 指数位直接构造替代 `Math.pow(2,n)`（逐位一致，~1%）
- **基准后放弃**：未交换的 C8×R4（持平）、交换的 4×8（更慢）、指针递增（更慢）、8×3/8×2/8×6/16×2/4×4（均更慢）、gg/global 稀疏化（无收益）、GELU 内联展开（无收益/更慢）、Float64 权重或激活（更慢）、行主序转置权重（更慢）。
- **数字**：同步 `respond()` 真实 body14 p50 **266.5 → 242.1 ms**（~9.1%）；worker 预热 p50 **242.1 ms**（max 246.1），冷启动 419.3 ms；30 个真实请求（15 unique ×2）p50 272.2 / p90 285.0 / max 291.3 ms；主线程事件循环最大延迟 ~31.6 ms（不变）；无 sidecar 端到端 botbench WIN、14 轮、LP 0、15 preps、errors 0，整局墙钟 **19.5 s**（对比 19.8 s）。
- **内存（worker 处理 60 个请求后）**：RSS **153.0 → 110.9 MB**、heapUsed 24.6 → 22.9 MB、arrayBuffers **60.8 → 31.5 MB**（下降）。
- **一致性**：fixture mode b plan + mode a K=16 候选完全一致；Python sidecar 15 个唯一真实请求（242 dump 行）plan/src/fallback/changed/illegal/gain/mode 完全一致；`alphaark-genrs`+`bot-strategies`+`alphaark-act2` 26/26；eslint 0 error。
- **剩余**：稠密 GEMM 仍 ~75%，已触纯标量 JS f32 模拟上限；再要大提升需 WASM SIMD/native（不符合当前纯 JS 约束）。小项：稀疏 FFN 循环（~8%）、GELU（~5%）、注意力/合法性循环微优化。

### 线上购买卡顿修复（2025-12-31）

- 现象：站位生成器上线后用户反馈「商店购买非常卡顿、每回合都卡」。
- 根因：`botAlphaArk.js` 的 `prepEnd` 用一次性同步 `B.rehearse` 在 match host 事件循环里跑完 6 个候选布局战斗（p50 ~250 ms、p95 ~0.9 s），正好落在 PREP 开局玩家购买窗口；另有每个 bot 各自持有一个 genrs worker（长驻 host 跨对局累积 + 2 vCPU 上两个 worker 抢核）。
- 修复：`prepEnd` 改用 `B.createRehearsalSteps` + `job.run(m.botSliceMs)` 按 8 ms 切片并 `yield`（候选/评分/选择不变）；`GenClient` 改为按 bundle 路径进程级共享一个 worker（请求串行化，空闲 unref）。
- 验证：`alphaark-genrs`/`bot-strategies`/`alphaark-act2`/`alphaark-adapter` 32/32 通过；eslint 0 error；本地 1 人 + 2 个 AlphaArk bot co-op（真实 `startServer` 进程 host，`SP_ALPHAARK_REHEARSAL=6`）第 2 回合 PREP 期间每 100 ms 发 `g.refresh`：修复前 GEN_RS p95 73 ms / max 83 ms（无 GEN_RS 偶发 max 391 ms），修复后两次 p95 34/50 ms / max 85/83 ms（本地 Windows 计时器 15 ms 粒度）；端到端 `botbench solo:ABYSS seed101` 仍 WIN、errors 0、15 preps、统计一致，20.9 s。

### 线上站位生成器调用核验与排练候选顺序修复（2026-12-31）

- 生产核验（SSH）：主进程 925394 / match host 925895 环境均有 `SP_ALPHAARK_GEN_RS=/www/wwwroot/Stronghold-Protocol/training/models/placement-act2.genrs`；部署文件哈希与本地一致，无 Python/torch sidecar；host 内存在唯一 `WorkerThread`（约 11.9 CPU-s），说明线上确实在调用 JS 站位生成器。
- 发现：`botAlphaArk.js` 候选池原本把旧启发式 `legacyPlans[0]` 排在最前，而排练评分只在候选严格更少漏怪/更多击杀时才替换默认，平分时保留索引 0。实测 co-op 生产种子 `coop3:ABYSS seed 3627331188` 的 26 次 bot prep 全部选回 `legacyPlans[0]`（`usedGen` 0/26），solo seed101 也仅 1/15 选中生成器布局 → 线上站位实际仍主要是旧启发式，与「还是不行/站位奇怪」一致。
- 修复：`plans = gen?.map ? [gen.map, ...legacyPlans] : legacyPlans`，让生成器布局排第一，平分时保留训练站位，排练只在旧候选严格更优时替换。
- 另修：`tools/ai/run-match.mjs` 的虚拟时间驱动此前只在定时器队列为空时才等待 `m._botPending`，co-op botbench 中虚拟时钟会越过 PREP 截止并丢弃 worker 结果（导致本地复现误报排练 0/大量漏怪）；改为在 `runNext()` 前等待在途 bot Promise。
- 本地验证（`SP_ALPHAARK_GEN_RS`，`--rehearsal 6`，`--seeds 3 --seed 101`）：改序前 solo 1/3 胜、均 8.67 轮、均漏 28.0；coop3 0/3 胜、均 10.33 轮、均漏 153.0。改序后 solo 0/3 胜但均 11.0 轮、均漏 12.3；coop3 2/3 胜、均 14.0 轮、均漏 129.0；生产同种子 `coop3:ABYSS 3627331188` 由 LOSS r9 LP0（170 漏）变为 WIN r14 LP5。定向测试 32/32，eslint 0 error。

### 对局流程卡顿专项（2027-01-01 本地实施，未上线）

- **AlphaArk 经济网络 attn 前向**：`server/ai/alphaark/econ/full/attn/attn.mjs` 与 `training/trainer/econ/full/attn/attn.mjs` 同步改为 8 输出打包权重面板 + WeakMap 复用 scratch + 原地末层 LN，golden（`test/fixtures/alphaark-attn-golden.json`）逐位一致，p50 1.59–1.69×。
- **bot prep 减负**：`prepBegin` 每个 economy step `yield`；`prepEnd` 的 6 候选排练改为返回 `createRehearsalSteps` job 由 `prep.js#settleJob` 按 8 ms 切片并透传 `botRehearsalDelegate`（不再一次性同步跑完 6 场）；`formationRelations` 预计算；无观察者时 `_notifyPrepScouts` 早退。`coop4:FUNNY` alpha-ark botbench：leaks 不变、errors 0、14 轮，墙钟 38.2 s（原 71.9 s），prep CPU 39.8 s（原 72.35 s）。
- **其余**：`m.private` 加入 delta 通道、静态代码 `no-cache`+ETag/304、客户端渲染/快照减负、`/healthz`/host 心跳事件循环延迟遥测（详见 `docs/PERFORMANCE.md` §5.5）。
- **状态**：本地测试通过，工作区提交后仍未部署；生产仍运行 2026-12-31 22:47 版本，上线需 owner 明确许可。

## 5. 停止条件与风险

- **停止加码条件**：Phase 1 三组均无显著收益，且 Phase 2 placement/Boss 选择器 2×500 也达不到门槛 → 不再堆 PPO 轮数/局数；转为
  专项拆因（逐轮经济曲线、14 轮编成/装备、隐藏核心手操教师数据）与规则/内容补全，报告 owner 再定。
- **风险**：① act2 与 V3_1_1 内容/动作空间不可比，任何对外表述必须带版本/口径；② 评估种子有限，100 局噪声大，所有晋升走 2×500 + fresh seed；
  ③ 奖励改动可能造成 reward hacking（如只堆隐藏通关但 FA 进不去），B 组必须先看 funnel 两项不回退；④ 生产 rehearsal 与 eval 不一致，
  Phase 2 前必须处理；⑤ GPU/CPU 争用会让并行测试抖动，训练与全量测试不要同时跑；⑥ 训练产物与改动不自动上线，生产部署需 owner 明确许可。

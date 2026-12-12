# PRTS「源代码」玩法插件 — 开发文档（评审稿）

<!-- doc: role=reference status=current -->

> 状态：**A1/A2 + B–D 主体已实现并上线**（2026-10-23）；E 的实战验收项见[剩余开发计划](PRTS-SOURCE-CODE-REMAINING.md)。
> 2026-10-23 线上修复：team grant 覆盖 AI 队友；队友把凯尔希移出预备医疗格后不再恢复 Touch 的预备医疗；策略效果/图鉴图标改用插件自带的凯尔希图标。
> 性质：**本 fork 独有**的内容插件 + fork 引擎能力，不承诺主线可用。
> 流程：讨论 → **本文档** → 开发（A→E）。

## 0. 决策记录（owner）

| # | 决定 |
|---|---|
| 1 | fork 代码可以改；后续还会有同类插件，因此引擎能力做成**通用、数据驱动**，不写死 PRTS/凯尔希 |
| 2 | 清除协议改为**软惩罚**：团队池 普通 -10 LP / 隐藏 -6 LP（不再是每名玩家各扣一次），且每次重构顺延 20 s，不直接判负 |
| 3 | 插件**仅本 fork**，不兼容主线 |
| 4 | 链式反应的“弱化节点”在卫戍不存在，改为**干员目标**（见 §5.5） |
| 5 | M3 套用现有**召唤物 / token** 逻辑；死亡进入击倒，**击倒结束复活** |
| 6 | 凯尔希不再通过**助力**在休整期给自己叠层（自身叠层能力已移除；原「休整期 +3 盟约」作废） |
| 7 | 凯尔希 / M3 **默认非精锐**；战斗开始时场上已有 **≥2 名其他精锐干员**，才切换为精锐；不额外生成、也不随机标记干员 |
| 8 | 隐藏 Boss：**15 轮 + 更高血量 + 强化拟态（5 次重构）** |
| 9 | 接受“内容插件 + fork 引擎机制” |

补充：凯尔希默认盟约为 **坚守 + 精准**（`steadShip` / `preciShip`）；**助力 `deputShip` 已移除**，不再触发休整期叠层。

---

## 1. 目标与非目标

### 目标

- 新增关底 Boss **PRTS，“源代码”** 与对应的 **拟态机械**；
- 同一内容加入**隐藏 Boss**变体；
- 新增 Touch 式策略 **`band_x_prts_kaltsit_touch`**：每名玩家获得特殊凯尔希 + M3；
- 所有机制以**通用引擎字段**实现，后续插件可复用；
- 默认关闭，不改变原版 Boss 池、默认 golden 与平衡。

### 非目标

- 不做主线兼容层；
- 不新增脚本沙箱或 `trusted` 依赖；
- 不修改原版敌人 / Boss 数据；
- 不做自动更新、不做远程下载。

---

## 2. 官方依据

| 项 | ID / 来源 | 说明 |
|---|---|---|
| PRTS，“源代码” | `enemy_1564_mpprts` | BOSS，基础 HP 50,000，ATK 1,000，DEF 3,000，RES 75 |
| 拟态机械 | `enemy_1565_mpprme` | BOSS，基础 HP 25,000，ATK 600，DEF 3,000，RES 75，攻击间隔 4 s |
| 官方机制文本 | `enemy_handbook_table.json` | 安全待机 / 危机响应 / 热重启 / 清除协议；拟态的 5 条 |
| 官方战斗数据 | `enemy_database.json`（`levels/enemydata`） | 技能、天赋、黑board、复活上限 |
| Touch 参考 | `band_amedic` / `aceffect_band_61` | `server/sim/content/bands/battle.js` 的 `installMapChars` |

关键官方机制：

- **安全待机**：拟态未倒时 PRTS 获得相当于自身最大生命 50% 的庇护护盾；护盾优先承受伤害，破碎后可被攻击；
- **危机响应**：拟态复原期间，PRTS 每受一次伤害，复原时间 -1 s；
- **热重启**：拟态被击倒时，DP 回复速度大幅提高；
- **清除协议**：PRTS 在场上较长时间后，扣除所有目标生命值；
- **拟态重构**：PRTS 未被击败时，拟态每次倒地都会复原，最多 5 次，每次攻击力提升；
- **限制写入**：封锁待部署区费用最高的 4 名干员一段时间；第一次复原后强化；
- **重离子弹性反冲**：光球越飞越弱、溅射越小；
- **动态部署 / 链式反应**：被 PRTS 抓取后悬浮、双目标 / 路径光线。

---

## 3. 通用引擎能力（先做）

不写死 PRTS。新增以下可被数据配置的 primitives：

### 3.1 Boss 链接与阶段

```json
"link": {
  "enemy": "enemy_1565_mpprme",
  "guard": true,
  "shieldRatio": 0.5
},
"revive": {
  "count": 3,
  "atk": 100,
  "hpReset": true,
  "shortenOnHit": { "target": "boss", "seconds": 1, "min": 3 }
}
```

- `guard`: 链接敌人未倒时启用守护；
- `shieldRatio`: 可选；大于 0 时把旧的无敌守护替换为 `Boss 最大生命 × ratio` 的庇护护盾，护盾优先吸收伤害，破碎后 Boss 可被攻击；本插件取 `0.5`（一半最大生命）；
- `revive`: 链接敌人的复原次数与每次加攻；
- `shortenOnHit`: 打 Boss 缩短链接敌人的复原倒计时。

### 3.2 计时与惩罚

```json
"clearProtocol": { "at": 90, "warning": 10, "lp": 10, "hiddenAt": 120, "hiddenLp": 6, "extendPerRevive": 20 },
"dpRegen": { "multiplier": 3, "duration": 10 },
"deployLock": { "count": 4, "duration": 10, "afterRevive": { "count": 6, "duration": 15 } }
```

### 3.3 弹道 / 悬浮 / 光束

```json
"projectile": { "cooldown": 12, "damage": [2.4, 1.0], "radius": [1.5, 0.45] },
"fly": { "duration": 25, "targets": 2, "range": 3.5, "intervalDelta": -0.5, "hpLoss": 0.3, "knockDownDamage": 0.15 },
"beam": { "interval": 30, "targets": 3, "damageScale": 0.5, "width": 1, "windup": 3, "interruptHp": 0.15 }
```

### 3.4 Band 授予

```json
"grantUnit": {
  "charId": "char_x_prts_kaltsit_one", "tier": 3, "elite": true,
  "skill": 2, "skillLocked": true,
  "bonds": ["steadShip", "preciShip"],
  "token": "token_x_prts_kaltsit_mon3tr",
  "tokenOnDeath": "downed"
},
"eliteGate": { "others": 2, "at": "battleStart" },
"restEndBondLayers": { "scope": "self", "layers": 3, "activeOnly": true }
```

引擎按字段执行；数据由插件提供。后续插件可复用同一组字段。

---

## 4. 插件结构

2026-10-24 起拆成两个插件（同一个主题、各自一个分类，可单独开关）：

```
plugins/prts-source-code/          分类：新增敌人
  plugin.json                     category: "enemy"
  content/{bosses,enemies,waves,modes}.json
  assets/{images,spine,fx}（audio 是 manifest 对 vanilla `boss_8` 的引用）
  README.md

plugins/prts-kaltsit/              分类：新增策略
  plugin.json                     category: "strategy"
  content/bands.json
  data/{operator,tokens}.json
  assets/{images,spine/token}
  README.md
```

- 两者都是 `class: content`、`scope: ["room"]`、`app: ">=0.4.0 <0.5.0"`；凯尔希插件不申请 `data.patch`；
- 记录命名空间随文件夹名：Boss 侧仍是 `prts_source_code`（`server/sim/content/bossProtocol.js` 的
  `plugin:prts-source-code:` FX 键与 `protocol.ui.id` 依赖它，不能改名），策略侧改为 `prts_kaltsit`；
- 插件启用后才把 Boss / 策略加入房间池；默认不改变原版内容；
- 两个插件之间没有数据引用（策略不绑定 Boss），可以只开其中一个。

---

## 5. Boss 设计

> 本节的所有时间（倒地、DP 加速、清除协议、弹幕、光束、悬浮、限制写入）都是**真实秒**。战斗以 2× 跑，引擎按 spec 的 `flags.timeScale` 换算成 sim 的游戏秒；HUD 上的倒计时也换算回真实秒，所以和秒表一致。

### 5.1 数值

| 难度 | `boss_prts` 普通 | `boss_prts_hidden` 隐藏 |
|---|---|---|
| FUNNY | 260,000 | 800,000 |
| NORMAL | 720,000 | 1,100,000 |
| HARD | 1,950,000 | 4,000,000 |
| ABYSS | 3,900,000 | 8,000,000 |
| 轮次 | 14（FUNNY 9） | **15** |
| 权重 | 6 | **50** |
| 拟态复活 | **3 次** | **5 次** |
| 每次复活攻击 | +100 | +150 |
| 护卫 | 拟态 + 2 组精英 | 拟态 + 3 组精英 |

### 5.2 状态机

```
开局：PRTS + 拟态
  ├─ 拟态存活 → PRTS 不可选中
  ├─ 拟态被击倒：
  │    ├─ 全队 DP ×3，持续 10 s
  │    ├─ PRTS 可选中
  │    ├─ 拟态复活倒计时 8 s
  │    │    └─ PRTS 每次受击：倒计时 -1 s（最低 3 s）
  │    └─ 倒计时结束 → 拟态复活（+ATK），次数 -1
  ├─ 拟态复活次数用尽：
  │    └─ 下一次击倒为最终击倒；PRTS 保持可选中直到被击杀
  └─ 清除协议独立计时（见 5.3）
```

### 5.3 清除协议

- 普通：**90 s**；隐藏：**120 s**（`hiddenAt`）；**以下都是真实秒**（战斗以 2× 跑，引擎按 `flags.timeScale` 换算成游戏秒，HUD 倒计时也按真实秒显示）；
- **击杀换时间**：Boss 每被击倒一次（消耗一次重构），计时**顺延 20 s**（`extendPerRevive`）——协议惩罚的是拖时间，不是推进；
- 最后 **10 s** 红色预警（屏幕边缘 + 顶部提示 + 音效）；
- 到点：**团队池 目标生命 -10（普通）/ -6（隐藏）**，只触发一次；
- LP 归零的玩家淘汰，其余继续；
- 不直接清空全队生命——这是对官方“扣除所有目标生命值”的卫戍化改写。

### 5.4 限制写入

- 出场：锁待部署区**费用最高的 4 名**干员，10 s；
- 第一次复活后：锁 **6 名**，15 s；
- 只禁止放入战场，不影响已部署单位。

### 5.5 链式反应（替代弱化节点）

- 第一次复活后解锁；
- 普通每 **30 s**，隐藏每 **24 s**；
- 目标：当前生命最高的 **3 名干员所在格**（隐藏 **5 名**）；
- 从拟态向目标发射 **1 格宽**路径光束，路径上单位受 **0.5× 拟态攻击**（隐藏 0.6×）法术伤害；
- 蓄力 3 s；期间对拟态造成 **15% 最大生命**伤害可打断剩余光束；
- 无可用干员时跳过。

### 5.6 光球 / 悬浮

- 光球：12 s 冷却，最近单位，伤害 2.4→1.0、半径 1.5→0.45 随飞行衰减；
- 悬浮：第一次击倒后进入 25 s 悬浮，2 目标、范围 +2 格、攻击间隔 -0.5 s；受到足量伤害提前落地；
- 隐藏 Boss 的悬浮与光球同样按上表强化。

### 5.7 隐藏 Boss

- 15 轮、隐藏权重 50、血量按 5.1；
- 拟态 **5 次重构**、每次 +150 攻击；
- 清除协议 120 s、每次重构顺延 20 s、-6 LP（团队池）；
- 链式反应 5 目标、0.6×；
- 限制写入 6 名 / 15 s；
- PRTS 房间触发隐藏 Boss 时，**必然**选择 `boss_prts_hidden`。

---

## 6. 凯尔希 band

### 6.1 触发

- band：`band_x_prts_kaltsit_touch`（显示名「凯尔希」，初始生命值 28，图标为插件自带的凯尔希策略卡）；
- 仅在启用 PRTS 内容集的房间进入策略卡池；当前数据未把这张卡绑定到具体 Boss（房间是否选 PRTS 由房主/Boss 池决定）；
- 任意一名玩家选中后，**全队生效**（参照 Touch 的 team grant；人类与 AI 队友都包括）；
- 队友的凯尔希同样占用该玩家的预备医疗格；战斗开始不会再额外生成 Touch 的预备医疗地图角色；凯尔希被移出该格后，也不会重新显示 Touch 的预备医疗；
- 策略效果 / 图鉴图标使用 `iconId = band_x_prts_kaltsit_touch`，不再沿用 Touch 的 `icon_amedic`；
- 未选中则不生成凯尔希。

### 6.2 凯尔希

- `char_x_prts_kaltsit_one`（基于官方 `char_003_kalts`），**3 本**，**默认非精锐**；
- **固定 3 技能**，不可变更；
- 默认盟约：**坚守 `steadShip` + 精准 `preciShip`**（owner 2026-10-22：移除 **助力 `deputShip`**，凯尔希不再通过助力在休整期给自己叠层）；
- 携带可部署的 **M3**：`token_x_prts_kaltsit_mon3tr`，**默认非精锐**；
- 凯尔希本身按**持久特殊单位**处理：选择策略后直接替换 Touch 的预备医疗占位，站在同一个固定格（不再先放手牌）；可在备战移动，不可出售；被击倒后在下一个备战期回到场上（默认满血）。

### 6.3 精锐门槛（owner 2026-10-20）

- **不额外生成单位**，也**不随机标记**已有干员；
- 凯尔希与 M3 **默认非精锐**；
- 战斗开始时，统计该玩家场上**已部署的、除凯尔希 / M3 之外**的精锐干员数量；
- **≥ 2 名** → 凯尔希与 M3 切换为精锐（属性与状态），本场战斗保持；
- **< 2 名** → 继续保持非精锐；
- **只在战斗开始时检查一次**；战斗中后来凑齐 2 名不再触发。
- 精锐判定排除凯尔希与 M3 自身，避免自己满足自己的条件。

### 6.4 M3

- 套用现有召唤物 / token 逻辑；
- **默认非精锐**；精锐状态随 §6.3 的门槛切换；
- 死亡 → **击倒状态**：留在原格，不攻击、不阻挡、不可选中；
- **击倒状态结束后复活**：默认 20 s，原地满血复活；每场最多 2 次（可配）；
- 具体字段：`tokenOnDeath: "downed"`、`reviveMs: 20000`、`maxRevives: 2`。

### 6.5 休整期增援

- 只在第 **2、4、6、8、10、12** 回合的**休整期开始**时触发（`grants.restEndRandomChess.rounds`，其余回合不给）；
- **只有选择该策略的玩家**获得增援；其他玩家即使因 `team: true` 拿到了凯尔希 / M3，也不会触发这个效果（引擎按每名玩家自己的 `ps.bandId` 判断）；
- 获得 **1 名随机干员**，等阶 **1–6 本**；
- 第 **2、4、6** 回合最高 **3 本**（`grants.restEndRandomChess.maxTierByRound`），第 8、10、12 回合最高 6 本；
- 不要求凯尔希在场；随机池排除插件自定义特殊单位；
- 效果文本：`【创伤小组】所有玩家场地上出现一名<凯尔希>；战斗开始时，若场上至少有两名精锐干员，则替换为精锐<凯尔希>。选择该策略的玩家在第2、4、6、8、10、12回合进入休整期时随机获得一个干员（1-6本，其中第2、4、6回合最高3本）`。

---

## 7. UI / 接入

- 房间创建：Boss/模式选择中加入 PRTS；隐藏 Boss 沿用现有隐藏机制；
- 策略卡：PRTS 内容集房间出现 `band_x_prts_kaltsit_touch`，使用插件自带的凯尔希图标；
- Boss HUD：清除协议倒计时、拟态复活层数、PRTS 可攻击状态；
- 预警：复用 `matchPopups` 红色 PhasePopup + 屏幕边缘；
- 图鉴/插件面板：PRTS、拟态、凯尔希策略的说明；标注“非官方玩法插件”。

---

## 8. 测试与验收

| 层 | 用例 |
|---|---|
| primitives | 链接守护、复活计数/加攻、缩短复活、DP 倍率、清除计时、部署锁、衰减弹道、悬浮、光束 |
| Boss 状态机 | 普通 3 次 / 隐藏 5 次完整循环、不可选中→可选中→最终击杀 |
| 凯尔希 band | 全队授予（含 AI 队友）、固定 S3、坚守/精准两盟约（无助力叠层）、2 名场上精锐、M3 击倒/复活、休整期随机增援/上限、移出预备医疗格后不恢复 Touch |
| 插件 | `plugin check`、manifest、Boss/band 数据校验；策略图标使用插件自带凯尔希卡 |
| 回归 | 全量 `npm test`；默认 golden 不变（插件 opt-in） |
| UI | 房间选择、策略卡、HUD 倒计时、预警 |

---

## 9. 里程碑

| 阶段 | 内容 | 估算 |
|---|---|---|
| A | 通用引擎 primitives + 数据校验 + 测试 | 2 天 |
| B | Boss / 拟态数据与状态机 | 1 天 |
| C | 凯尔希 band + match/sim 钩子 | 1.5 天 |
| D | UI / 图鉴 / 预警 | 0.5–1 天 |
| E | 测试 / 平衡 / 文档 / 插件打包 | 1 天 |
| **合计** | | **约 6 个工作日** |

**进度（2026-10-21）**：

- ✅ **A1 合约与校验**：`shared/plugins/bossProtocol.js`、`shared/plugins/bandGrants.js`，配 `test/plugins/{bossProtocol,bandGrants}.test.js`（7/7）；
- ✅ **A2 运行时**（`server/sim/content/bossProtocol.js`）：
  - 链接守护、拟态倒地/复活/加攻、受击缩短复活、清除协议、DP 倍率、衰减光球、链式光束、悬浮；
  - 限制写入：Boss 轮备战开始时按 Boss 记录锁定待部署区费用最高的干员；第一次复活后的强化锁写入下一次备战；
  - 清除协议按“每名玩家 -X LP”折算到合并团队 LP；
  - `test/sim/boss-protocol.test.js` 与 `test/match/deploy-lock.test.js` 覆盖上述运行时；
- ⏳ 插件数据、Boss HUD 与协议 UI 已接入；剩余工作见 [`PRTS-SOURCE-CODE-REMAINING.md`](PRTS-SOURCE-CODE-REMAINING.md)。

---

## 10. 实现默认与待确认

以下为实现默认；如无异议按此开发：

1. **精锐门槛**：凯尔希 / M3 默认非精锐；**只在战斗开始时检查一次**，若场上已有 ≥2 名**其他**精锐干员，则本场切换为精锐；不额外生成、不随机标记；
2. **M3 复活**：击倒 20 s 后满血复活，每场最多 2 次；
3. **凯尔希**：持久特殊单位，可在备战移动、不可出售；被击倒后下一个备战期满血回归；
4. **休整期叠层**：凯尔希的助力叠层已移除；不再按「+3 上限」实现。
5. **美术**：优先使用本机客户端 PRTS / 拟态 Spine；缺失时回退现有 Boss 模型，并在插件 README 标注。

---

## 11. 变更记录

| 日期 | 内容 |
|---|---|
| 2026-10-20 | 初稿：owner 决策 1–9、通用引擎、Boss/拟态、凯尔希 band、测试与里程碑 |
| 2026-10-23 | 线上修复：team grant 含 AI 队友；队友移动凯尔希后不再恢复 Touch 预备医疗；策略图标改用插件自带凯尔希卡；补回归测试 |

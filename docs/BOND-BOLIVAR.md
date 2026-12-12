# 玻利瓦尔国家盟约（v0.3 / Keel N 系列）

<!-- doc: role=reference status=current -->

> **状态：原型已实现（2026-11-01），未上线。**
> 原型跑在 owner 本机的 `plugins/bolivar` 上（未随仓库提交；缺失时 `test/content/bolivar.test.js` 跳过）：manifest 3 + `content` + `asset` + `sim`。
> 生产不加载该插件；`tools/build-data.mjs` 的 `HELD_FACTIONS` 也不再生成 `data/builtin/faction-bolivar.json`
> 与 `data/builtin/faction-columbia.json`（后者只为谬因存在），10 人名册在 vanilla 表里保持隐藏
> （不在商店 / 盟约中出现）。等插件完成后再移除 hold。
> v0.1（2026-10-28）的「战功 / 核心 build-data」方案已被取代；v0.2 定下猎犬、追猎、渴血。
>
> 本文是设计提案，不是 `DESIGN.md` 的规范章节；定稿并验收后再并入规范文档。

---

## 0. 一句话

玻利瓦尔 = **猎犬与猎手**：3 人放出猎犬、标记猎物（追猎）；6 人让猎犬与成员在猎物身上**渴血**——
造成伤害回血，击杀猎物获得短期狂暴。

- 3 / 6 名成员，国家盟约；
- 机制主体：**追猎（标记 / 集火 / 转火）** + **渴血（吸血 / 击杀叠加）**；
- 猎犬使用本机客户端抽取的 **「猎犬proto」**（`enemy_2137_shsdgo`）模型。

---

## 1. 为什么是 Keel 插件

| 方案 | 说明 |
|---|---|
| 核心 build-data + `bonds/core.js` | 永久国家盟约的正统做法，但要动 `data/*.json`、golden、ban/bot |
| **Keel 原生插件（本版）** | `content` 写盟约/成员/图标，`sim` 写追猎/渴血；房间开启即可测试，不动数据与 golden |
| 内置插件（后续） | 原型验证后，再决定是否做成默认/内置；避免过早锁死 |

Keel 已具备本设计需要的全部能力：

- `bond_x_*` 记录 + `chess.bonds` 成员；
- `sim` hooks：`battleStart / beforeAttack / hit / kill / tick`；
- `api.units`（含 `bonds` / `items` / `rangeGrid`）；
- `api.spawn` 生成**己方 token**（猎犬）；
- `api.buffs` / `api.heal` / `api.status`；
- 模块 `state`（标记、层数）与确定性 RNG。

> **不要用 `api.bonds.addLayers` 当战功/追猎计数**：层数是跨回合持久资源，战后还会被
> `fields.js` 按策略允许量校验。追猎/渴血用模块 `state`，只在本场生效。

---

## 2. 成员（2026-11-01 暂定）

按业主给的「本」（等阶 / tier）列表，共 **10 人**：

| 干员 | charId | 本（tier） | 星级 | 职业 · 子职业 | 当前 chess | 素材 | kit |
|---|---|---|---|---|---|---|---|
| 刻俄柏 | `char_2013_cerber` | 6 | 6★ | 术师 · 中坚术师 | `chess_char_2013_cerber_a` | 有（立绘/Spine） | `op-cerber`（商店形态复用：`chess_char_2013_cerber-cerber`） |
| 谬因 | `char_4229_aphris` | 6 | 6★ | 术师 · 轰击术师 | `chess_char_4229_aphris_a` | 有（立绘/Spine、`token_10070_aphris_pc`） | `op-aphris`（商店形态复用：`chess_char_4229_aphris-aphris`） |
| 承曦格雷伊 | `char_1027_greyy2` | 5 | 5★ | 狙击 · 投掷手 | `chess_char_1027_greyy2_a` | 有 | `chess_char_1027_greyy2-greyy2` |
| 羽毛笔 | `char_421_crow` | 4 | 5★ | 近卫 · 收割者 | `chess_char_421_crow_a` | 有 | `chess_char_421_crow-crow` |
| 龙舌兰 | `char_486_takila` | 4 | 5★ | 近卫 · 解放者 | `chess_char_486_takila_a` | 有 | `chess_char_486_takila-takila` |
| 佩德洛 | `char_4234_pedro` | 3 | 5★ | 辅助 · `supportiveranger` | `chess_char_4234_pedro_a` | 有 | `chess_char_4234_pedro-pedro` |
| 杜宾 | `char_130_doberm` | 3 | 4★ | 近卫 · 教官 | `chess_char_130_doberm_a` | 有 | `chess_char_130_doberm-doberm` |
| 米格鲁 | `char_122_beagle` | 2 | 3★ | 重装 · 铁卫 | `chess_char_122_beagle_a` | 有 | `chess_char_122_beagle-beagle` |
| 格雷伊 | `char_253_greyy` | 1 | 4★ | 术师 · 扩散术师 | `chess_char_1_14_a` | 有 | `chess_char_1_14` |
| 跃跃 | `char_4100_caper` | 1 | 4★ | 狙击 · 回环射手 | `chess_char_1_09_a` | 有 | `chess_char_1_09` |

> 露托 / 特克诺 / 聆音 / 缪尔赛思 不在本次暂定名单。
> **谬因（`char_4229_aphris`）不是缪尔赛思（`char_249_mlyss`）**：业主口语写作「缪因」，游戏内中文名是「谬因」。
> 缪尔赛思不在名单里，也不在插件里。
> 计数仍看棋子的 `bonds` 是否含 `bond_x_bolivar_pack`，不读 `nationId`。
> 承曦格雷伊与格雷伊是两个 chess，各算一人。

### 2.1 落地状态

| 状态 | 干员 | 说明 |
|---|---|---|
| 原生商店干员 | 跃跃、格雷伊 | 已有 chess / 素材 / kit |
| **已补 chess（2026-11-01）** | 刻俄柏、谬因、承曦格雷伊、羽毛笔、龙舌兰、佩德洛、杜宾、米格鲁 | 全部走 `CUSTOM_CHESS`（隐藏商店干员 + 阵营加强）；`bolivar` 插件把它们设为可见并追加盟约（基础 + 精锐） |
| kit | 刻俄柏、谬因 | 复用官方自选 kit（`chess_char_2013_cerber-cerber` / `chess_char_4229_aphris-aphris`） |
| 手写 kit（2026-11-01） | 承曦格雷伊、羽毛笔、龙舌兰、佩德洛、杜宾、米格鲁 | 逐技能实现；少数简化见 §4.2 |
| 素材 | 跃跃、格雷伊、刻俄柏、谬因 | 已有立绘 / Spine |
| 素材待补 | 承曦格雷伊、羽毛笔、龙舌兰、佩德洛、杜宾、米格鲁 | `data/assets.json` 还没有他们的条目，UI 会走占位图 |

### 2.2 名册

- **插件当前 10 人**：跃跃、格雷伊、刻俄柏、谬因、承曦格雷伊、羽毛笔、龙舌兰、佩德洛、杜宾、米格鲁。
  - 3 人档、6 人档现在都可达。
  - 8 名自造成员在基础数据里是隐藏的（各自阵营加强的商店干员）；`bolivar` 插件自己把两条 chess
    设成 `visible: true`，所以只开本插件也能买齐。
  - 基础 + 精锐两条都追加盟约，精锐上场的成员也计入。
- 3★ 米格鲁没有精英化形态：精锐副本用同一等级、更高技能等级（`PHASE_1 / 55`）。
- **P3**：实战数值、6 人档房间验证、少数技能简化收口。

---

## 3. 机制：追猎 + 渴血

### 3.1 3 人档：追猎

- 战斗开始时，在队伍附近召唤 **1 只猎犬**（`token_x_bolivar_hound`，Spine 为「猎犬proto」
  `enemy_2137_shsdgo`，已实现）。
- 玻利瓦尔干员 / 猎犬攻击敌人时，给目标施加 **「猎物」6 秒**（可刷新）。
- 对「猎物」造成的伤害 **+15%**（干员与猎犬都吃）。
- 「猎物」死亡时，标记**转移到最近的敌人**，持续 6 秒——猎犬继续追。
- 猎犬的 `beforeAttack` 优先选择被标记的猎物（在射程内时）。

### 3.2 6 人档：渴血

- 再召唤 **1 只猎犬**（共 2 只）。
- 玻利瓦尔干员 / 猎犬对「猎物」造成伤害时，回复 **8% 伤害的生命**。
- 击杀「猎物」获得 **「渴血」5 秒**：攻击速度 **+20**、攻击力 **+10%**，最多 **3 层**。
- 猎犬死亡后 **12 秒**在队伍附近重新召唤（每场最多 2 次），保持「狗主导」。

### 3.3 数值（`bb`，原型值）

| 项 | `bb` 字段 | 3 人 | 6 人 |
|---|---|---|---|
| 猎物持续时间 | `mark_duration` | 6 s | 6 s |
| 对猎物增伤 | `mark_damage_scale` | 0.15 | 0.15 |
| 猎犬数量 | `hound_count` | 1 | 2 |
| 猎犬攻击/生命倍率 | `hound_atk_scale` / `hound_hp_scale` | 1.0 / 1.0 | 1.0 / 1.0 |
| 对猎物吸血 | `lifesteal_scale` | — | 0.08 |
| 渴血持续 / 攻速 / 攻击 | `blood_duration` / `blood_aspd` / `blood_atk` | — | 5 s / +20 / +10% |
| 渴血叠加上限 | `blood_max_stacks` | — | 3 |
| 猎犬重生 | `hound_respawn` / `hound_respawn_max` | — | 12 s / 2 次 |

原型先按这套数值跑；实战后再调。

---

## 4. Keel 实现

### 4.1 插件结构

```text
plugins/bolivar/                  # Keel 原型（已实现）
├─ plugin.json                    # manifest 3
├─ plugin.lock.json               # pack 生成的 Spine 动画 / 文件哈希
├─ content/bonds.json             # bond_x_bolivar_pack
├─ content/patches.json           # 10 人（基础+精锐）追加盟约；8 名自造成员设为可见
├─ content/tokens.json            # token_x_bolivar_hound
├─ sim/index.js                   # 追猎 / 渴血
└─ assets/
   ├─ icon.png                    # 盟约图标（logo_bolivar）
   └─ hound/                      # 猎犬proto（enemy_2137_shsdgo）Spine
```

- `id: bolivar`；bond id `bond_x_bolivar_pack`（命名空间 `bolivar`）。
- `isCore: false`（插件 bond，不参与调和 / 核心 ban；原型阶段接受）。
- 猎犬素材从本机 B 站鹰角客户端抽取：
  `enemy_2137_shsdgo`（猎犬proto），已放入 `assets/hound/`。

### 4.2 sim 状态与 hooks

```text
state: {
  marks: { [enemyId]: expiryFrame },   // 猎物
  hounds: [unitId],
  blood: { [unitId]: { stacks, expiry } },
  respawns: number
}
```

| hook | 做什么 |
|---|---|
| `sim.battleStart` | 找 `bonds` 含 `bond_x_bolivar_pack` 的成员；召唤猎犬；初始化 state |
| `sim.beforeAttack` | 成员/猎犬攻击 → 标记目标；猎犬优先把 `targets` 指向猎物 |
| `sim.hit` | 来源是成员/猎犬且目标是猎物 → `dmg.amount *= 1.15` |
| `sim.kill` | 猎物死亡 → 标记转移；6 人档回血 + 渴血 buff |
| `sim.tick` | 过期标记清理；猎犬重生计时 |
| `sim.battleEnd` | 清理（可选） |

> 猎犬是 `token_x_bolivar_hound`（Spine 来自 `enemy_2137_shsdgo`），由 `api.spawn` 生成；
> 3 人 1 只、6 人 2 只，死亡 12 秒后重生（每场最多 2 次）。

### 4.3 核心小改动

- `unitView` 增加 **`bonds`**（成员判定）与 **`defId`**（调试/日志）；服务端与浏览器 host 已同步。
- 这是 Keel 的只读视图扩展，不改变战斗规则。

---

### 4.4 特效

- kit 在关键节点调用 `battle.fx(...)`：米格鲁 `shield`、杜宾 `buff`、佩德洛 `blast`/`heal`、羽毛笔 `buff`、
  龙舌兰 `counter`、承曦格雷伊 `zone`。
- **官方 prefab 级特效**由 `render/vfx` 读取 `/data/local-fx.json` + `public/assets/local/fx/**`；
  本机已用 `extract.py --only fx --fx-set used` 从 B 站客户端抽出（4604 prefab / 3455 texture / 267.6 MB，
  清单 1.2 MB）。这部分是**本机 / 部署资源，不进 git**：部署时要单独上传 `data/local-fx.json` 与
  `public/assets/local/fx/**`。

---

## 5. 分期

| 阶段 | 内容 | 状态 |
|---|---|---|
| **P1 原型** | Keel 插件 + 3 成员（跃跃/格雷伊/缪尔赛思）+ 追猎（1 猎犬/标记/增伤）+ 6 人档代码骨架 | **已完成（2026-11-01）** |
| **P1.5 名单对齐** | 谬因补 tier-6 chess（`CUSTOM_CHESS` + 哥伦比亚阵营加强 + 插件内可见）；插件换成跃跃/格雷伊/谬因 | **已完成（2026-11-01）** |
| **P2 六人档** | 10 人名册全部落地（刻俄柏 6 / 承曦格雷伊 5 / 羽毛笔·龙舌兰 4 / 佩德洛·杜宾 3 / 米格鲁 2）；吸血 + 2 猎犬 | **已完成（2026-11-01，6 人档可达）** |
| **P3 调优** | 实战数值、图标、i18n、是否内置化 | 待做 |

---

## 6. 已确认 / 仍待定

1. **猎犬模型**：已确认使用「猎犬proto」（`enemy_2137_shsdgo`），不借用狼群 token。
2. **放狗时机**：已确认 3 人 1 只、6 人 2 只。
3. **成员名单**：已按业主的「本」暂定 10 人（§2）。「缪因」= 谬因 `char_4229_aphris`，不是缪尔赛思；
   缪尔赛思已移出名单与插件。
4. 6 人档的「精英/领袖」判定：`victim.isBoss` + 精英 tag，还是按 tier？（目前代码用猎物标记，未单独判定精英）
5. **10 人的商店 chess**：全部确认走 `CUSTOM_CHESS`（2026-11-01）。会改动
   `data/chess.json` / `data/tokens.json` / `data/backups.json` 与 `data/builtin/faction-*.json`。
   剩下的是实战调优与房间验证，不再影响 6 人档可达性。
6. 是否把插件提升为内置 / 默认开启。

## 7. 验证

```bash
node tools/keel.mjs check plugins/bolivar --strict
node tools/plugin.mjs check bolivar --strict
node --test test/content/bolivar.test.js
```

- `test/content/bolivar.test.js`：5 条用例（内容集 / 3 人 1 猎犬与 +15% / 6 人 2 猎犬、吸血、渴血 /
  真实战斗 3 人出 1 猎犬）。
- 名册 10 人，3 人档、6 人档都可达；下一轮做真实房间的 6 人档验证。

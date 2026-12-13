# 干员官方化流程（审计与修复已上场干员）

<!-- doc: role=guide status=current -->

> 本文给 **已经能上场、但机制/表现与官方有偏差** 的干员一套可重复的审计与修复流程。
> 新增一名干员（建数据、进商店、加素材）看 [`NEW-OPERATOR.md`](NEW-OPERATOR.md)；
> 本文从「他已经在棋池里」开始，终点是「机制、特效、动画、音频都有官方依据并有测试」。
>
> 适用：商店棋（`chess_char_*`）、官方自选（`op-*`）、版本专属（`ver-*`）、补位替身（`standin-*`）。
> 不适用：纯数值平衡调整（看 [`BALANCE.md`](BALANCE.md)）与插件内容（看 [`PLUGIN-DEV-GUIDE.md`](PLUGIN-DEV-GUIDE.md)）。

> **导航**：§0 复制即用的清单 · §1 判定生效套件 · §2 采集官方数据 · §3 审计矩阵与陷阱 · §4 机制修复 ·
> §5 特效 · §6 动画 · §7 音频 · §8 验证与提交 · §9 交付模板 · §10 参考实现。

## 0. 复制即用的检查清单

一次只做一个干员，按顺序勾：

1. **锁 charId**：从 `data/backups.json`、`data/chess.json`、`data/versions/<ver>/chess.json` 找到记录与 `charId`。
2. **判定生效套件**：按 §1 确认当前模式实际加载哪个 kit；同一个 `charId` 可能同时有商店棋和 `op-*` 两套。
3. **采集官方数据**：`character_table` / `skill_table` / token / 模组 / 实际形态的 `bb` 与 `rangeGrid`（§2）。
4. **填审计矩阵**：把职业、特性、天赋、技能、召唤物、模组逐项标成 **一致 / 偏差 / 假设**（§3）。
5. **先写失败测试**：只测一个偏差，断言可观察的 sim 事件（伤害、buff、攻击、token、timing）。
6. **修 kit**：只改对应文件；共享 helper 改动先搜全部使用者（§4）。
7. **官方表现**：FX prefab 绑定、Spine 剪辑/朝向、攻击/技能/语音音频逐项核对（§5–§7）。
8. **跑门禁并本地提交**：聚焦测试 → 全量 `npm test` → `typecheck` / lint → 文档与测试清单 → commit（§8）。

## 1. 判定真正生效的套件

**不要凭文件名猜。** 解析入口是 `server/sim/content/index.js` 的 `officialKitKey()` 与 `registeredKit()`：

| 数据/角色 | kit 键 | 注册位置 |
|---|---|---|
| 默认数据、普通干员 | `baseId`（`..._a`）→ 精确 id → 去 `_a` 后缀 | `KIT_FILES` → `TIER_KITS` |
| 商店棋（自造，`CUSTOM_CHESS`） | `chess_char_<charId>-<codename>.js` | `KIT_FILES` → `TIER_KITS` |
| 官方自选（DIY，`diy.officialPool`） | `charId`，文件 `op-<codename>.js` | `OPERATOR_KIT_FILES` → `OPERATOR_KITS` |
| 补位替身（stand-in） | `def.charId`，文件 `standin-<codename>.js` | `STANDIN_KIT_FILES` → `STANDIN_KITS` |
| 版本专属（`data` 带 `config.version`） | 先按 id，**id 对不上 charId 时按 `charId`** | `VERSION_KIT_FILES` → `VERSION_KITS`（`ver-*.js`） |

关键规则：

- `officialKitKey()` 在默认数据上按 id 查；在**版本数据**上（`isVersionData(data)`）会校验
  `KIT_CHAR_IDS[byId] === def.charId`，不匹配就改用 `kitKeyForChar(charId, tier)`。
  因此 `chess_char_6_16_a` 在默认数据里属 `char_1047_halo2`，在 V3_1 里可以是塔露拉 `char_4247_oxi`。
- `KIT_CHAR_IDS` 与 `TIER_KIT_KEYS_BY_CHAR` 都在 `server/sim/content/kits/index.js`；
  `kitKeyForChar` 先找同 tier 的 kit，再退回该 charId 的第一个 tier kit，最后找以 charId 注册的 kit。
- `VERSION_DIY_CHARS` 决定版本 kit 是否进入自选池；目前只有莫菲丝 `char_4152_morphs`。
- **一个 charId 两套实现是常态**：例如克莱门莎的商店棋 `chess_char_4231_clemnt-clemnt.js`
  与官方自选 `op-clemnt.js`；凯尔希、望同理。修之前先确认模式走哪套，修完要说明另一套是否同样受影响。

查文件与注册：

```powershell
Get-ChildItem server\sim\content\kits\ops -Filter "*<charId>*"
git grep -n "<charId>" -- server/sim/content/kits/index.js
node tools/kit-coverage.mjs --missing
```

## 2. 采集官方数据

### 2.1 表在哪

缓存：`.cache/gamedata/excel/`（git-ignore，构建时下载）。

| 表 | 用途 |
|---|---|
| `character_table.json` | 名称、职业、`subProfessionId`、trait、talents、面板、技能 id |
| `skill_table.json` | `skillType`、`duration`、`levels[]`、`blackboard`、描述 |
| `token_table.json` | 召唤物属性与技能 |
| `uniequip_table.json` / `battle_equip_table.json` | 模组与模组 `bb` |
| `range_table.json` | 技能/攻击范围 id（新范围是否已存在） |
| `charword_table.json` | 语音槽 |

`skill_table.levels` 的索引：**0 = Lv1，6 = Lv7，9 = M3**。取值时先确认干员当前形态：
`data/chess.json` 的 `normal` 是 E2L1 / 技能 4，`golden` 是 E2L60 / 技能 7 / 模组 1。
**不要拿 Lv4 的行为对 M3 的数值**，也不要把 `bb` 里的 `atk_scale` 当成技能描述里的百分比上限。

快速 dump（Node，按需改 ids）：

```js
import fs from 'node:fs';
const chars = JSON.parse(fs.readFileSync('.cache/gamedata/excel/character_table.json', 'utf8'));
const skills = JSON.parse(fs.readFileSync('.cache/gamedata/excel/skill_table.json', 'utf8'));
const id = 'char_XXXX_xxx';
const c = chars[id];
console.log(c.name, c.profession, c.subProfessionId, c.trait, c.talents);
for (const s of c.skills || []) {
  const sk = skills[s.skillId];
  for (const idx of [0, 6, 9]) console.log(s.skillId, idx, sk?.levels?.[idx]);
}
```

同时检查实际数据里的 `talents[].bb`、`skills[].bb`、`rangeGrid`、`skill.rangeGrid`：
`data/chess.json`（默认商店棋）、`data/versions/<ver>/chess.json`（版本）、
`data/backups.json`（`units.<charId>` 的形态与自选记录）。

### 2.2 表外语义

PRTS / BWiki 用来补表里没有的东西：范围备注、触发时机、状态是否可叠加、对空/地面判定、
“受到攻击时 / 每次攻击时 / 部署时 / 离场时”的确切措辞。写进 kit 注释时标来源；
没有官方出处的常量标 `[ASSUMED]`，不要伪装成官方数值。

### 2.3 缓存缺新干员

走 [`NEW-OPERATOR.md`](NEW-OPERATOR.md) §1.1 的**最小合并**：只把该干员的
`character_table` / `skill_table`（以及确实需要的 `uniequip` / `range` / `charword`）条目插入缓存，
再 `node tools/build-data.mjs --offline`。**不要整表刷新**：会让既有干员的 `sortIndex` 位移，golden 抖动。

## 3. 审计矩阵与常见陷阱

### 3.1 逐项对照

| 项 | 检查点 |
|---|---|
| 职业 / 特性 | `subProfessionId`、阻挡数、是否对空、职业默认行为（`server/sim/professions.js`） |
| 天赋 1/2/3 | 触发时机、范围、数值、潜能、每次攻击/受击/部署/离场 |
| 技能 | AUTO/MANUAL、SP 消耗与回复、初动、持续、充能、目标数、`rangeGrid`、伤害类型、倍率、控制、召唤 |
| 召唤物 / token | 属性、kit、部署/返回/再部署、库存上限、占格、与主人的绑定 |
| 模组 | `uniequip` / `battle_equip` 的 `bb`、生效阶段、是否改变范围 |
| 数值出处 | 每个常量对应哪个 `bb` key；推断值标 `[ASSUMED]` |

结论只写三种：**一致**、**偏差**（附官方依据与当前行为）、**假设**（附理由与风险）。

### 3.2 已踩过的陷阱（都是真实 bug）

- **`if (!e.ground)` 会跳过所有敌人**：敌人的 `ground` 常常是 `undefined`，不是 `false`。
  旅骨的 S1/S2 曾因此完全无伤害/减速/命中率效果。判空中用 `e.ground === false` 或引擎提供的空中语义。
- **`beforeAttack` 的字段是 `ctx.attacker`，不是 `ctx.unit`**：结城理 S1 的治疗钩子曾因此从不触发。
- **范围不要用半径近似**：用技能真实 `rangeGrid`（如 `x-1`），否则治疗/光环会多覆盖或少覆盖。
- **触发型效果要在“施加效果后”武装**：冻河 T2 原来等到“触发”才准备，导致 S1/S2 施放当次不生效；
  官方是“施加触发型效果后”就应进入可触发状态。
- **层数/计数器要确认清零时机**：塔露拉 S2 的 `mem.oxiStacks` 曾永不重置，实战中倍率一路涨。
- **先截库存再放置会丢最后一枚**：望 S3 曾先把库存截到 7，再放第 8 枚时丢失；
  正确顺序是“本次可用数量 = 库存 + 本次生成”，放置成功后再扣。
- **商店棋 tier kit 与 `op-*` 官方套件可能行为不同**：克莱门莎 T2 的判定从“一格”到“前方半平面”、
  S2 溅射 1.5 vs 1.1；凯尔希的禁疗方向；望的棋子返回/再部署。**确认模式走哪套再修**。
- **不要为了让测试变绿放宽断言**：先修行为，再让测试表达行为。

## 4. 机制修复

- 只改对应 kit 文件；优先复用 `kits/shared/` 的 helper，改共享 helper 前先 `git grep` 所有使用者。
- 测试放 `test/content/<op>.test.js` 或已有套件；断言可观察事件，而不是内部实现：
  - 伤害类型/数值（物理/法术/真实）、治疗量；
  - buff 名称、层数、持续时间、范围内外；
  - `attack` / `hit` / `fx` 事件；
  - token 数量、位置、库存、再部署；
  - 精确 timing（用 sim 的秒数推进，不靠真实时间）。
- 参考测试：`test/content/makoto.test.js`、`test/content/clemnt.test.js`、
  `test/content/chess_kalts2.test.js`、`test/content/feedback-wang.test.js`、
  `test/sim/borrowed-designs.test.js`、`test/content/kits_ver_act3.test.js`。
- 运行时沙盒：`http://localhost:3000/admin/sandbox?token=<var/admin-token.txt>` 或
  `public/dev/sandbox.html`（见 [`DEV-SANDBOX.md`](DEV-SANDBOX.md)）。

## 5. 官方特效（FX）

### 5.1 资源与索引

- 官方索引：`public/assets/local/fx/index.json`，结构 `units.<charId>`；
  字段含 `modes`、`skills`、`talents`、`abilities`、`talentKeys`、`projectiles`、`refs`。
- prefab：`public/assets/local/fx/prefabs/<op>/`，每个 effect key 一个 JSON。
- 提取：`node tools/toolkit.mjs run extract -- --only fx --fx-set used --fx-units <charId>`；
  只补某几个 key 时加 `--fx-keys k1,k2`。工具细节见 [`TOOLKIT.md`](TOOLKIT.md) §3.1。
- 缺口审计：`node tools/vfx-missing-fx.mjs --summary` 给出 `official-unmapped / missing-asset / not-extracted`
  三类计数；去掉 `--summary` 看逐行（干员、技能、reason、prefab key）。`--version act3autochess-v3_1`
  只看规程序列Ⅰ。只读，不写任何文件。

### 5.2 运行时绑定

- 技能：`public/js/render/vfx/skills.js` 的 `FX_BINDINGS`，每技能一个对象，值用
  `binding({ owner, keys | projectile, at, hold, cover, ... })`。
- 天赋/能力：先看 `public/js/render/vfx/talents.js`（`talentBindings` / `activeTalentKeys`）
  与 `talentfx.js` 的自动 wiring；官方索引里已有 `talents` / `abilities` / `talentKeys` 时通常不用手绑。
- 程序化兜底：`public/js/render/fx/kinds.js` 的 `FX_KINDS`。官方 prefab 已播放时把对应 kind
  设 `a:'none'`（可保留 `c` 颜色）避免双画。**任何新增的 `fx('kind')` 都必须登记 `FX_KINDS`**，
  否则 `test/render/boardart.test.js` 会失败。
- 手绑的典型场景：kit 的 `fx()` tuple 只表达“这里发生了一次天赋效果”，但自动 plan 不会放置官方 prefab。

结城理实例（`MAKOTO_TALENT_FX`）：

```js
makotoSluggish: binding({ owner: 'id', keys: ['makoto_change_01'], at: 'point', oneshot: true }),
makotoAllout: binding({ owner: 'id', keys: ['makoto_talent_chance_01'], at: 'point', oneshot: true }),
```

对应 `FX_KINDS` 都是 `a:'none'`，kit 只发 `fx('makotoSluggish')` / `fx('makotoAllout')`。

## 6. 动画（Spine）

### 6.1 先看官方骨架有什么

- 模型：`public/assets/local/spine/char/<charId>/`；皮肤走 `sets/<set>/…`（见 [`SKINS.md`](SKINS.md)）。
- 生成表：`public/js/render/faceModes.js`（每个 ability 的朝向/表情）、
  `public/js/render/spineSkillTimeModes.js`、`public/js/render/spineMix.js`
  （`OFFICIAL_SPINE_MIX` / `SPINE_MIXES`，由 `tools/assets/spine-mixes.json` 生成，**不要手改**）。
- 核对 `fx/index.json` 的官方 `modes` 与技能 clip 名；**Front 与 Back 骨架的剪辑集合可能不同**。

### 6.2 运行时

`public/js/render/units.js` 负责 `_wantsBack`、`_faceHold`、`_skillFacesFront`、模型加载与 `_loadSpine`；
`public/js/render/spine.js` 的 `SpineActor` 负责播放。排查顺序：

1. 该技能是否应该转正面？看 `faceModes` / `spineSkillTimeModes` 的官方数据。
2. clip 是否存在于当前骨架？`actor.has('<clip>')`。
3. 播放是否被 `mode`、`stunWanted`、`frozen`、attack 回归打断？
4. 背面是否缺剪辑？**不要伪造资源**。

### 6.3 Front-only 剪辑的处理

若某段动作只在 Front 骨架（如结城理的 `Skill_AllOutAttack_Loop/End`），可选：

- **临时转正面**：技能/总攻击期间把 `_wantsBack()` 压掉，播完切回 Back。
- **只播 prefab**：保持当前模型，接受本体不播该动作。

结城理实现（提交 `5ff3721ea`）可作模板：

- `allOutAttack()` 从 Front 模型条目取 `Skill_AllOutAttack_Loop` + `End` 的时长作为 `_allOutHold`；
  若当前是背面，设 `_allOutPending = true`、`_modelDirty = true`，等 Front 加载后 `playAllOut()`。
- `_loadSpine` 成功分支检查 `_allOutPending`，加载完立即播放并设 1.8s 的 `_allOutUntil` 防重复。
- `update()` 递减 `_allOutHold`，归零后 `_modelDirty = true` 切回 Back。
- 测试在 `test/render/feedback2-doll.test.js`：必须等 `v.actor.has('Skill_AllOutAttack_End')` 再断言 clip，
  不能只等 `entryBack` 翻转（那只是开始加载）。

## 7. 音频

- 数据：`data/assets.json` 的 `audio`；字段权威说明在 `public/js/audio.js` 头部：
  - `sfx.units[charId|tokenId|enemyId] = { attack?, hit?, skill?, die?, born?, mix?, attacks?, hits?, attackPools?, hitPools? }`；
  - `attacks['0'|'1'|'2']` / `hits` 对应技能模式（`_d` / `_h` / `_s`）；
  - `attackPools` / `hitPools` 对应官方 `audio_data.json` 的 soundFXBanks；
  - `voice` / `voiceJp` 按 charId 的 start / faceEnemy / select / place / skill1-4 / squad / squadFirst / result* / gacha。
- 生成：`node tools/toolkit.mjs run sfx`、`node tools/toolkit.mjs run extract-voice`；
  **`data/assets.json` 是生成文件，不手改**。
- 运行时缺失兜底：`poolSfxUrl()` 与 `pools.attack` / `pools.hit`。若 role 字段未重建，pools 仍能工作，
  但要在审计结论里注明“走 fallback”。
- 测试：`test/data/audio-pools-data.test.js`、`test/ui/audio.test.js`。

## 8. 验证与提交

按代价从低到高：

```powershell
node --test test/content/<op>.test.js
node --test test/content/makoto.test.js test/content/clemnt.test.js test/render/feedback2-doll.test.js
node --test test/render/feedback2-doll.test.js test/render/boardart.test.js test/render/vfx-procedural.test.js
npm run test:golden
npm test
npm run typecheck
npx eslint <changed paths>
node tools/kit-coverage.mjs --missing
```

新增测试后必须：

```powershell
node tools/test-inventory.mjs    # 更新 docs/TEST-INVENTORY.md，否则 docs-facts 失败
```

只改文档时：

```powershell
npm run docs:index
npm run docs:check
node --test test/docs/docs-links.test.js test/docs/docs-consistency.test.js test/docs/docs-paths.test.js test/docs/docs-mojibake.test.js
```

提交纪律：

- 只 `git add` 本次改的路径；先 `git diff --cached --check`。
- 提交信息用 `fix(sim|content|render): …` / `feat(render): …`，正文写官方依据与测试结果。
- **不 push、不 deploy**，除非 owner 明确要求。
- 工作树保持干净；临时脚本（`_tmp-*`）用完删除。

## 9. 交付模板

审计结论表（每个干员一行）：

| 干员 | charId | 生效套件 | 一致 | 偏差 | 假设 | 测试 | 提交 |
|---|---|---|---|---|---|---|---|
| 结城理 | `char_4217_makoto` | `chess_char_4217_makoto-makoto.js` | T1/T2、S2 | S1 治疗范围、S3 弱点 | — | `test/content/makoto.test.js` | `0321cd26b` |
| 旅骨 | `char_4232_hbound` | `ver-hbound.js` | T1/T2 | S1/S2 全失效、S2 减速/重量 | — | `test/sim/borrowed-designs.test.js` | — |

修复完成后再补一列“表现”：FX prefab、Spine 剪辑、音频 role/fallback。

commit message 示例：

```text
fix(sim): 旅骨 S1/S2 hit ground enemies and gate the slow by weight

- e.ground === false is the air check; undefined ground is a ground enemy
- S2 damage is base + bonus (20% + 180% at M3); slow only weight >= 3
- tests: test/sim/borrowed-designs.test.js
```

## 10. 参考实现索引

| 干员 | 套件 | 学到的东西 |
|---|---|---|
| 结城理 `char_4217_makoto` | `chess_char_4217_makoto-makoto.js` | `ctx.attacker`、真实 `x-1` 范围、S3 弱点、Front-only 总攻击转正面、官方 FX 手绑 |
| 莫菲丝 `char_4152_morphs` | `ver-morphs.js` | 版本专属无 `character_table` 时以版本 backups 为准；`VERSION_DIY_CHARS` |
| 塔露拉 `char_4247_oxi` | `op-oxi.js` | 版本复用 chess id；层数清零；足迹拖尾 |
| 冻河 `char_4244_tocka` | `op-tocka.js` | 触发型效果在“施加后”武装 |
| 克莱门莎 `char_4231_clemnt` | `chess_char_4231_clemnt-clemnt.js` / `op-clemnt.js` | 同一 charId 双套件；半平面 vs 一格；1.1 vs 1.5 |
| 旅骨 `char_4232_hbound` | `ver-hbound.js` | `!e.ground` 陷阱；重量门槛；基础+额外伤害 |
| 凯尔希·思衡托 `char_1052_kalts2` | `chess_char_1052_kalts2-kalts2.js` / `op-kalts2.js` | 禁疗方向；Mon3tr 特例 |
| 望 `char_2027_wang` | `chess_char_2027_wang-wang.js` / `op-wang.js` | 棋子返回/再部署；库存与本次生成分账；S3 弹药 |
| 赤刃明霄陈 `char_1050_chen3` | `op-chen3.js` | 纯自选套件；逐项对照后无偏差也要留记录 |

相关文档：[`NEW-OPERATOR.md`](NEW-OPERATOR.md)（新增干员）、[`DATA.md`](DATA.md)（生成数据字段）、
[`SIM.md`](SIM.md)（战斗引擎）、[`ASSETS.md`](ASSETS.md)（素材与 Battle effects）、
[`TOOLKIT.md`](TOOLKIT.md)（提取工具）、[`TESTING.md`](TESTING.md)（测试门禁）。

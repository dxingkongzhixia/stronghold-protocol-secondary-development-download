# 项目现状一览（PROJECT-STATE）

<!-- doc: role=ops status=current -->

> 给「新会话 / 新接手的人」看的一页纸。**最后核对：2026-12-04**（台式机 `_merge-scratch` + 线上实测；单树 clone 记录保留为历史）。
> 插件 / Forge / studio / 控制台见 [`docs/PLUGINS.md`](PLUGINS.md) 与 [`docs/UPSTREAM-MERGES.md`](UPSTREAM-MERGES.md) §13.10。
> 文档入口（2026-10-25 重新梳理）：人类 [`DEVELOPER.md`](DEVELOPER.md)、AI [`AI-AGENT.md`](AI-AGENT.md)、
> 规则 [`RULES.md`](RULES.md)、插件 [`PLUGIN-DEV-GUIDE.md`](PLUGIN-DEV-GUIDE.md)。
> 功能细节与每次改动的来龙去脉见 [`docs/MATCHMAKING.md`](MATCHMAKING.md)（§1–§50）。
> 按问题查文档见 [`docs/QUERY-INDEX.md`](QUERY-INDEX.md)。

## 0. 当前状态（2026-12-04）

| 项 | 值 |
|---|---|
| HEAD | 以 store 的 `git log -1` 为准（本页随文档重构一起更新；工作树应干净） |
| 版本 | `0.4.0`（`package.json` / README 徽章 / `APP_VERSION` 一致；`test/docs-facts.test.js` 把关） |
| 生产 | build **`cea7d84f0dd0`**（2026-12-04 13:34 重启；`/healthz` == 磁盘 `computeBuildTag()`） |
| 中继 / GitHub / Gitee | 中继与 GitHub `master` 同源；Gitee 是 code-only 快照 |
| 测试 | `npm test` 全量绿（数量见输出，不写死）；`npm run test:fast` ≤2 分钟；`npm run test:browser:smoke` 无需素材常开；CI 会跑**完整** golden |
| 本轮主题 | 规程 boss / 护卫敌人 PRTS 修正、主题包、showtag、选中范围斜纹、设置分类与搜索、测试系统（golden 全量 CI / 快速档 / lint 预算 203）；随后：bosshp 86 s 用例改为确定性构造（1.8 s）、CI browser smoke job、`test/studio/` 安全与上传校验单测 |
| 交接 | 待办与延后项见 [`HANDOFF-2026-11-19.md`](HANDOFF-2026-11-19.md)（§0、§7.6）；部署日志见 [`DEPLOYS.md`](DEPLOYS.md) |

> §1–§3 是项目长期结构；当前线上版本只看本表，历史部署细节在 [`DEPLOYS.md`](DEPLOYS.md)。

---

## 1. 这是什么

「卫戍协议：盟约」的非官方同人**网页联机复刻**：Node 服务器 + 浏览器客户端，1–4 人合作塔防。
基线是**主线项目**（`sganggs/Stronghold-Protocol`；已合并到 **feedback5**（含 **v0.2.0** + i18n，见
[`docs/MATCHMAKING.md`](MATCHMAKING.md) §33），选择性并入 **feedback6** 与 **feedback7 的 R22 / R23**
两批，并于 **2026-10-14 整支合并主线 v0.2.6**（`488db49f`，190 个冲突全解、门禁全绿）——完整记录见
[`docs/UPSTREAM-MERGES.md`](UPSTREAM-MERGES.md) §11）。

本仓库**独立演进**（owner 2026-11-07 决定：主线仅作参考，不再合并）：在主线基础上维护了账号体系、野排匹配、公开同盟、在线状态与管理页、**观战 + 夺舍 AI**、
**大厅社区（更新日志 / bug提交 / 公开房间）**、启动体验与带宽治理、**8 名自造干员**（决策记录见 [`MATCHMAKING.md`](MATCHMAKING.md) §23–§37；
`tools/build-data.mjs` 的 `CUSTOM_CHESS`）、**GitHub 主仓库 + Gitee 国内镜像**。

## 2. 目录与「唯一真相」

**同一份仓库在 owner 的**两台机器**上，布局不同——先认自己在哪台：

- **笔记本（`masai`）**：**单仓库 / 单工作树** —— `D:\Git本地库\stronghold-protocol-secondary-development-download`，
  `.git` 在根目录，分支 `master`，远程 `github`（主）+ `gitee`（镜像）。`tools/push-gitee.mjs` 在这里同时充当
  store 与 dev tree。
- **台式机（`D:\DOTK`）**：**双树**，见下表。

**资源中转机**（`103.205.254.40`，ssh `-p 57435`）由 `tools/push-assets-relay.mjs` 部署，是**发布的第一步**。

**台式机的「双树」约定**（下表以此为准；在**笔记本**上请按 *store ↔ 当前检出*、*dev tree ↔ 当前检出*、*分支 `prts-plugin` ↔ `master`* 换算）：

| 路径 | 说明 |
|---|---|
| `Stronghold-Protocol\` | **工作项目 / 运行目录**：**没有 `.git`**，是 git 仓库的**逐字节镜像**（**不是**真源）。`node server/index.js` 在这里跑。 |
| `_merge-scratch\` | **唯一的 git 仓库 / 完整历史 / 唯一真相**（桌面当前分支 `prts-plugin`）。提交、合并、推送都在这里；`node tools/push-gitee.mjs` 把 `HEAD` 推到所有远程，再把被跟踪文件镜像回工作项目。**单向：store → 远程 → 工作树**，绝不用工作树覆盖仓库（反向须显式 `--from-dev`）。 |
| `Stronghold-Protocol-github\` | 干净主线克隆（`master`）。 |
| `_backup-*` / `_hotfix-*` / `_merge-*` / `_verify*` / `_groupc-wt` / `_voices-wt` … | 一次性的工作副本与本地备份（名字含日期或主题）。**`_merge-scratch` 才是真源、`_upstream-dev` 是主线参考副本，两者都不在此列、不要删**。 |

> ⚠️ store 里的 `.cache` / `public/assets` / `public/fonts` / `public/vendor` 是**指向工作项目的 junction**，约 600 MB 美术只有一份。**别单独删工作项目**，也别把 store 的 `public/assets` 当副本删掉。

## 3. 当前状态（2026-12-05 · 规程 V3_1_1 修复上线后实测）

| 项 | 值 |
|---|---|
| 2026-12-07 技术债：干员天赋自循环第三批（**未部署**） | 老鲤 `lmlee:guard`（有备无患的格挡 buff）→ `lmlee_buff_02_start`：客户端模板 `lmlee_tr` 里 `lmlee_t_2[bounce]` 持有时循环该特效；sim 的 `lmlee:guard` 就是这层 buff（付款时加、挡掉一次晕眩/冻结时移除）。伊内丝 `ines:atkSteal:` → `ines_imprison_01`（被偷攻击的敌人身上的束缚循环）；羽毛笔 `talent:crow` → `crow_attack_buff_02`、满层标记 `crow:max` → `crow_attack_buff_03`；休谟斯 `humus:recycle` → `humus_buff_03`（过量治疗护盾，值 > 0 时循环）。只加显示表项/显示标记，机械不变。 |
| 2026-12-07 技术债：敌人天赋第三批（**未部署**） | “喷射罐/喷爆罐”`kitWinbom`：死亡时 `Boom.atk_scale` 法术爆炸 + `Boom.freeze` 寒冷（与 1067 源石虫同族口径，沉默可断），并加 `ENEMY_DEATH_FX`（`enemy_winbom_die_01_start`）；供暖器熄灭因本模式无该系统记为开放。假想敌：丛生 `ab:accrit_noheal` → `enemy_accrit_buff_02`；萨卡兹枯朽战车 `ab:nhtank_charge` → `enemy_nhtank_attack_buff_01`（SP 满，模板 `CheckHasSp EQUALS`）；假想敌：黑云 `ab:acfort_loaded` → `enemy_acfort_skill_01_end`（SP>0）；矩兽 `reg:beastHigh/Low` → `enemy_dyjsfg_buff_01/02`（移动/停下）与死亡清场 `enemy_dyjsfg_skill_02_range_02`。规程金标（V3_1/V3_1_1）已用修好的归因工具归因后重算。 |
| 2026-12-07 技术债：干员天赋自循环第二批（**未部署**） | 嵯峨 `saga:dying`（劝善的 `cripple` 标记）→ `saga_buff_01_start`；提丰 `talent:typhon:fang`（无视防御层数）→ `typhon_buff_01`；薇薇安娜 `talent:vvana:shield`（近战格挡层数）→ `vvana_buff_01`。三处都是 kit 已有的状态 buff，只加显示表项；金标不变。菲亚梅塔 `buff_peak_performance_*` 是黑板键不是特效，登记为 plan 噪声。 |
| 2026-12-07 技术债：归因工具修正 + 干员天赋自循环首批（**未部署**） | `tools/golden-attrib.mjs` 的最终一步原来先把重算金标放回再跑（必然匹配、必报失败）；改为“恢复代码但仍用 HEAD 金标 → 必须失配”，跑通并更新 `docs/TESTING.md` §6.5。干员天赋首批：重岳 `chyue:t1` → `chyue_buff_01_start`（拳意自循环）、塞雷娅 `saria:suit` → `demkni_buff_01_self`（套装层数）、W `cqbw:t1` → `cqbw_buff_01_start`（设伏自循环）、焰影苇草治疗输出播 `reed2_treat_01`。新增技术债登记 `docs/research/18-tech-debt.md`（TD-1..TD-9）。金标：默认 `roster` 3 场 / `fields` 4 场（只动 `official`），已用修好的工具归因。 |
| 2026-12-07 元素爆发音效（**未部署**） | 从客户端 `audio_data.json` 找到官方爆发信号：`ep_break_fire/water/dark/sanity/anger_audio` → `Battle/b_char/b_char_*harm`。`tools/assets/audio.mjs` 新增 5 个 `BATTLE_SFX`（`elementBurn/Water/Dark/Sanity/Anger`），`public/js/audio.js` 的 `ELEMENT_BREAK_CUE` 把 `fx('burst',{element})` 映射到对应 cue（坏死借凋亡）；测试覆盖清单与事件。客户端本地音频树没有 `battle` 包，5 个文件来自 AA2 镜像；完整 `fetch-assets` 因 85 个无关叶子（新干员立绘/部分语音）上游缺文件被 shrink guard 拒绝，故 `data/assets.json` 采用**追加式**补入 5 条（`stats.files +5`、`stats.bytes +79,257`、`hash` 重算），并清掉本次抓取产生的未引用文件与改动。暴发以外，元素伤害（仪表填充）官方没有独立音效，保持静音。记入 `docs/research/16-enemy-status-fx.md` §2.37。 |
| 2026-12-07 敌人最后 5 个机制缺口（**未部署**） | 接入：碎铳之簧 a/b/c 护盾循环（`boss:springFx:arts/element/hits` → `enemy_actrpa/actrpb/actrpc_shield`），9018 受击火花 `enemy_actrpa_shield_hit`；MoveToHunter 冲锋践踏 `enemy_actrpa_skill_a_hit`；余音形态切换 `enemy_acdums_switch`（出生形态静默）；后兽归尘 `enemy_dyjsww_c1_talent_02_range_01`（被归尘单位离场，循环无载体、只播命中）。**死内容已记档**：投石车依赖 `trap_pirene_func`，本模式没有 pirene 场；骨卫士长的 `BmbcarBuff` 载体（反巫术变位炸弹）在本模式数据里不存在。金标：默认 `fields` 6 场 + act3 v3.1 `roster-011/059`、2 场 `fields`，已归因（回退 `bosses.js` / `regulation-bosses.js` 即全等）。记入 `docs/research/16-enemy-status-fx.md` §2.36。 |
| 2026-12-07 读客户端 buff 模板解开 `conditional` 队列（**未部署**） | 直接从本地客户端 `config/buff_template_holder.ab` 的 `eventToActions` 节点树读出条件：`CompareCharSkillAvailableCnt`（充能数）、`_buffs` 黑板（如跃跃 `sp_ratio=1`）等。接入：灵知 S2 充能 1/≥2 → `gnosis_skill_02_buff_01/_02`；流明 S2 → `lumen_skill_02_buff/_02`；至简 S2 任意充能 → 武器+本体两层；假日威龙陈 S2 基础/蓄力 → `chen2_skill_02_buff_01_01/_02`；Mon3tr S1 就绪 → `monstr_skill_01_buff`；司霆惊蛰 S1 按充能叠 1/2/3 层；菲莱 S2 元素受伤攻击力加成 → 循环 + `philae_skill_02_start_02` 一次性；止颂 S2 阻挡循环；浊心斯卡蒂 S1 伤害转移两处火花；耀骑士临光 S3 在最新部署为卡西米尔时的剑光 → `nearl2_buff_01_start`；余 S3 火墙灼燃火花；予愿 S3 左右翼按渲染朝向择一（`FACING_LOOPS` + `UnitView.sync` 面向变化时重报）；跃跃 S1 满技力就绪循环；阿斯卡纶 S2 减速标记循环 + 击杀火花；魔王 S2 束缚标记 → `cetsyr:tie:` → `cetsyr_skill_02_tie`（S2 本体在 t4 kit 已有，t5 是隐藏记录的旧版，造成先前误判）。**干员 `conditional` 行清零。** 另修默认金标 `roster-029/031`（`07f2b9afa` 焰尾闪光漏更新）。记入 `docs/research/16-enemy-status-fx.md` §2.35。 |
| 2026-12-07 补位/自选干员的条件行 + act3 金标校正（**未部署**） | 技能计划再接入 4 条：贝洛内 `talent:demetr:means` → `demetr_buff_01`（【手段】降防标记）、淬羽赫默 `slent2:grave` → `slent2_skill_03_buff_02`（S3 免死）、赤刃明霄陈 `skill:chen3:respawn` → `chen3_skill_02_buff_01/_f_buff_02`（归鞘复活态）、老鲤按受击用 `battle.fx('official')` 播 `lmlee_skill_02_debuff_hit`。核对后挂起：司霆惊蛰 S1 三向循环、Mon3tr S1 重构体 ready、假日威龙陈 S2 `[eff_cond]`。同时修掉 act3 v3.1 历史金标偏差：伊桑毒循环（`713fa2893`）漏更新导致 `roster-033` `status 5→9`，单独提交 `76076fc93`；老鲤使 `roster-020` `official +2`，金标单独提交。记入 `docs/research/16-enemy-status-fx.md` §2.34。 |
| 2026-12-07 技能表 `conditional` 行第四批（**未部署**） | 技能计划里的条件行接入 4 条：号角 S3 `horn:overload` → `horn_skill_03_buff_02_03_front/_back`、S2 新增 `horn:s2over` → `horn_skill_02_buff_03_front/_back`；信仰搅拌机 S2 新增 `rmixer:s2guard` → `rmixer_skill_02_start_02`（首次抵挡致命伤后的循环）；予愿安洁莉娜 S3 新增 `aglna2:s3` → `aglna2_skill_03_buff_left/right_01`。核对后挂起：菲莱 S2（`ON_APPLYING_MODIFIER`，语义不明）、至简 / 灵知 S2（`[eff_cond]` 无法读取）、跃跃 S1（本模式装备 S2）、魔王 S2（未实现）、耀骑士 S3（`ComboEffect`）、余 S3（受击火花无信号）。记入 `docs/research/16-enemy-status-fx.md` §2.33。 |
| 2026-12-07 `conditional` 队列第三批（**未部署**） | 接入 2 条：焰影苇草 `reed2:scorch`（敌人身上的灼烧 debuff）→ `reed2_debuff_01`；卡涅利安 `billro:s3atk`（仅 S3 期间存在）→ `billro_skill_03_buff_03_01/_02`。核对后挂起：号角（`horn:fortress` 是给**友军 TANK** 的光环，与 `horn_buff_01_start_front` 不匹配）、玛恩纳（`_l_01..03` 是位移层数但阈值数据没给）、羽毛笔（一个叠层 buff 对两个变体 key）。 |
| 2026-12-07 PRTS 核对：引星棘刺 / 蕾缪安（**未部署**） | 两例查明后**保持挂起**：`thorn2` 的 `t:1` 是「心相」（+攻击、炼金单元延时，武器类视觉），而 kit 的 `thorn2:vision` 是「视界」（天赋 2 攻速光环），不对应；`lemuen`（蕾缪安）`t:2` 是「逃犯引渡手续」，客户端 key 没有节点语义可对，留队。结论记入 `docs/research/16-enemy-status-fx.md` §2.30。 |
| 2026-12-07 PRTS 核对后的 `conditional` 配对（**未部署**） | 逐条查 PRTS 后新增 4 条确定配对：烛煌「绝处重燃」`blaze2:downed` → `blaze2_revive_buff`；妮芙「窥心钥」`nymph:key` → `nymph_talent_buff_02`；异客「孤卒」`pasngr:lone` → `pasngr_beidong_buff_02`；阿斯卡纶「噬光残影」`talent:ascln_shadow` → `ascln_buff_01`。另 `resist` 状态统一 → `common_ resistance_01`。同时按 `data/chess.json` 修正了 9 个干员名（异客/山/古米/灵知/阿罗玛/深巡/缇缇/莎草/信仰搅拌机/寒檀）。 |
| 2026-12-07 `conditional` 队列首批（**未部署**） | 54 个单位逐对审计后只两条是**同名同节点**的确定匹配：信仰搅拌机 `t:1#0` → `rmixer:t1` → `rmixer_buff_01`（10 s × 3 层）；莎草 `t:1#0` → 技能 1 期间治疗给盾时挂惰性 `papyrs:s1` → `papyrs_skill1_buff_01`。其余（夕 S3 realm vs 化境层、号角堡垒 vs S3 overload 等）语义不一致，留在队列。 |
| 2026-12-07 特效目录重建（**未部署**） | 特效集刷新后 `public/js/render/fx/official.js` 过期（`test/local-extract.test.js` 会红），用 `node tools/build-fx-official.mjs` 重建；变更仅为目录里新增 `"official"` 条目。流程记入 `docs/research/17-remaining-fx-research.md` §5。 |
| 2026-12-07 召唤物审计 + 诗怀雅/焰尾（**未部署**） | 召唤物 8 条全部是 kit 债：无人机 S3 无 buff、水人 c 阶跃未建模、灵知副弓降防未实现、令的魂灵未建模、skadi2 条件光环。能做的两条改做干员：`trait:swire2_module` → `swire2_buff_01_start/_02`（诗怀雅模块层数循环）、`flamtl:evade` → `flamtl_buff_01`（焰尾闪避循环）+ `flamtl_flash_01` 用 `b.fx('official')` 在获得时播一次。 |
| 2026-12-07 干员 `unmapped` 审计（**未部署**） | 111 行 / 56 单位：`conditional` 91、`tick` 5、`hit-no-attack` 3、`after-end` 1、`other` 3、`tiles`/`path` 2；其中 **6 行已由通用状态覆盖**（古米 stun、阿罗玛 levitate、灵知 cold、陨星 defDown ×3）。落地 1 条：阿罗玛标记时用 `b.fx('official')` 播 `aroma_skill_02_hit_02`（客户端是光环 tick 下的一次性效果，做成循环会重复）。golden 只涨 `events.fx`（`official` +3）。其余按 `conditional` 工作队列逐 kit 处理。 |
| 2026-12-07 阿勒黛光环 / 异客标记（**未部署**） | 继续用前缀白名单：`alga:aura:` → `alga_buff`（阿勒黛给友军的攻击光环），`pasngr:enhance:` → `pasngr_beidong_buff_01`（异客“机理分析”在命中敌人身上的标记）。两个 prefab 均为循环；golden 未动。 |
| 2026-12-07 逐源 DoT（前缀白名单）（**未部署**） | `FX_BUFF_KEYS` 支持以 `:` 结尾的**前缀**项：`fxBuffView` 按 `startsWith` 匹配并回传该前缀本身（客户端表键）。接入 `texas2:drizzleDot:` → `texas2_skill_01_hit_buff`（缄默德克萨斯 S1 命中 DoT）与 `udflow:dot:` → `udflow_debuff_01`（深巡天赋 DoT），循环挂在每个中招的敌人身上。golden 未动。 |
| 2026-12-07 深池暗影领主全局光环（**未部署**） | 用 §2.23 的快照列表机制：`kitDklord` 每 0.5 s 给**其他敌人**刷新一个惰性 `dklord:aura` buff，key 进 `FX_BUFF_KEYS`，`EXTRA_STATUS_LOOPS` 播 `enemy_dklord_buff_01/02`。`[ASSUMED]` “global”=场上其他敌人；不新增机制，golden 未动。 |
| 2026-12-07 友军光环：快照视图方案（**未部署**） | 改用**只读快照列表**而不是给 buff 打 status：`shared/constants.js` 的 `FX_BUFF_KEYS` + `snapshot.js fxBuffView` → `snap.fxbuffs` → 客户端 `interp` 解析、`units.js` 差分、`app.js` 转 `wiring.status`，循环仍来自 `EXTRA_STATUS_LOOPS`（按 buff key：`angel2:covenant` / `ghost2:abyss` / `titi:vigor`）。buff 本身不动 → 替身清除语义不变（`kits_alt_t5` 通过），中途加入也能收到。golden 未动。 |
| 2026-12-07 友军光环**已回退** | 给光环 buff 加 `status` 会被“替身切换清除一切 Buff”剥掉（幽灵鲨 HP 光环每次切替身丢失）；加 `fxOnly` 虽保住机制，但 `kits_alt_t5` 的 PUM-Y 替身 HP 期望“切换后清空、下一跳重挂”（1.23 vs 1.43）失败。整批（含 golden）回退于 `84e581527`，改为等“buff 可见事件”协议方案。 |
| 2026-12-07 干员 `targets-only`：状态类（**未部署**） | 奥斯塔流血 buff 带 `status: aostaBleed` → `aosta_bleed_buff`（2 条），伊桑毒带 `status: ethanPoison` → `ethan_attack_01_buff`（3 条），蓝毒改用通用 `status: poison` → `buff_poison`（顺带修掉 HUD 上按来源分叉的怪图标）。拉普兰德的 `silence`、山的 `weaken` 审计为已覆盖，无需改。这三名干员不在 golden 场景里，语料未动。 |
| 2026-12-07 干员侧第二批：`extraAttack`（**未部署**） | 寒芒克洛丝的「中的」在暴击点发 `battle.fx('extraAttack')`（她的 `ProbReplaceNextAtkTalent` 替换攻击）；淬羽赫默本来就会发。`talents.js` 新增 `EXTRA_ATTACK_UNITS`，让 `bindable` 把这些 `when: 'attack'` 绑定算作已画。干员绑定 **86 → 91**，`attack` 类归零。芬的 1 条仍挂着（talent 无 mode、行名是 S2，需先确认 S2 是否替换攻击）。golden 仅默认 `bonds`/`fields`/`roster` 的 `events.fx` 变化。 |
| 2026-12-07 干员侧首批（**未部署**） | `TALENT_LOOP_OVERRIDES` 扩展为可从 `targets` 挪到 owner 循环，接入 `char_1020_reed2|t:1#0` → `reed2_debuff_01`、`char_1052_kalts2|a:Aura#2` → `common_block_01`；配合 `SpRatioToggleChecker`，极光的 `aurora_buff_01` 也生效。干员绑定 **84 → 86**，`targets-only` 24 → 22，纯客户端、无 golden 变化。`attack` 类 5 条查清：是 `ProbReplaceNextAtkTalent` 的“替换下一次攻击”，客户端靠模拟的 `extraAttack` 事件播放，需要逐 kit 补事件，留到下一批。 |
| 2026-12-07 白名单 buff 事件评估 + SpRatio（**未部署**） | 计划中的 `['buff', id, key, on]` 事件先做了 checker 审计：4 条 `toggle-no-signal` 里 3 条是 `RangeTileToggleChecker`（仍无解），`mnctpt` 的 `FilterBuffToggleChecker` 依赖本模式不存在的 pirene 场 → **无敌人侧收益，暂不实现**。改为补 `SpRatioToggleChecker`（按 SP 比例判定，极光天赋生效）；并新增“客户端表引用的 prefab 必须在 index 里”的守卫测试——它抓到了刷新后丢失的 `oxi_skill_03_trail_01` / `_hit_01`（已用 `--fx-keys` 补回）。 |
| 2026-12-07 特效集按当前客户端重抽（**未部署**） | `--fx-set used` 全量重建后替换：**5,514 prefab / 3,951 贴图 / 1,426 网格 / 672 单位 / 681 弹道 / 704 技能**，`set: used`，材质 shader=null 0 个。运行时客户端表 75 个 key 全在；`data` 里 331 个技能 id 只有 `skcom_magic_rage` 缺（客户端本来没有，旧集也没有）；被删 119 个 prefab 无一被引用（都是 `data/chess.json` 已移除干员的死数据）。相对旧集：5,092 个只差 `bundle` 命名、366 个多 `_delayToPlay` 字段、37 个逐字节相同；体积 294 MB → 235 MB。干员特效堆 `fx/<op>/` 未动。 |
| 2026-12-07 工程债（**未部署**） | `scenes.py` / `regulation_scenes.py` 的依赖也改走 `bundles.find_bundle`（缺依赖记日志跳过）；删掉 `regulation.js` 里被 `REGULATION_EXTRA_KITS` 覆盖的死 `kitMhboar` 与 `blockWeight` 导入；`RENDER_E2E=1` 跑 `elembar.browser.test.js` 3/3 通过，demo 页请求 9 张 `ui/battlecommon` 全 200，冷却截图可见官方回流光环。`index.json` 过期问题用 staging 全量 `--fx-set used` 评估中。 |
| 2026-12-07 元素仪表官方叠加图 + 更多天赋信号（**未部署**） | 元素仪表盘外框改用客户端 `slider_ep_back` / `slider_ep_back_enemy`；爆发冷却时 `sprite_ep_break_hint` 在盘上脉冲（取代原来的整盘闪烁），爆发开始弹 `sprite_ep_break_spread`、元素值增长弹 `sprite_ep_hit_spread`（0.2 s 节流）；白色元素值条保留（PRTS 白条语义，客户端那套是环形战斗 HUD）。天赋信号新增：水遁忍者旋转、碎骨者狂暴、dslntf 战斗态、acspider 闪避、lrmzrd 三条魂珠；前三者是盟约共享敌人，因此默认语料只涨 `events.status`（无机制变化）。 |
| 2026-12-07 规程敌人 buff 信号（**未部署**） | `enemy_9036_acweb` 的束缚 buff 带 `status: reg:acwebBind` → `enemy_acweb_02/01` 在被我方单位身上循环；`enemy_1363_spnshd_2` 的 `reg:spnshdSlow` → `enemy_spnshd_debuff` 循环；`enemy_1309_mhboar_2` 的撞击对命中单位播 `enemy_mhboar_hit_02`（实际生效的是 `REGULATION_EXTRA_KITS` 里的 kit）。act3 golden 更新（roster-024 status 22→38、另一场 173→191、+2 个 `official`），默认盟约语料不变。 |
| 2026-12-07 元素 HUD 官方图标（**未部署**） | `extract.py` 新增 `ui/battlecommon` 作业（`arts/ui/[uc]battlecommon.ab`，只取 `sprite_ep_*` 9 张），`render/textures.js` 的 `ELEMENT_HUD_ICON` 用客户端自己的图标（神经 `sprite_ep_icon` / 侵蚀 `sprite_ep_water_icon` / 灼燃 `sprite_ep_fire_icon` / 凋亡·坏死 `sprite_ep_dark_icon`），加载完成后原地重绘 atlas；画出来的字形仍是无资源时的回退。同时把 `<name>.<hash>.ab` 解析抽成 `bundles.find_bundle`，`fx.py` / `extract.py` / `operators.py` / `season_entry.py` 共用（此前这些作业会静默 `skip (missing)`）。`expected.mjs` 分组数 176。 |
| 2026-12-07 特效 shader 名恢复 + acelem / magmot / spnaxe（**未部署**） | `fx.find_bundle` 解析客户端 `<name>.<hash>.ab` 命名，`scan_cabs` / `load_rel` 都走它；重抽 50 个 prefab 后 **40,049 个材质 0 个 shader=null**（隐匿 / 迷彩 / 元素命中 / 水爆恢复官方 pass 状态）。`EXTRA_STATUS_LOOPS['ab:parasite']` 让淤困的 `enemy_acelem_buff` 寄生在阻挡者身上循环；`ENEMY_FLAG_FX.move` 加 magmot 游泳循环；拷打者治疗播 `enemy_spnaxe_heal`。 |
| 2026-12-07 AdvancedCompoundToggleChecker 客户端字段（**未部署**） | 按 `17-remaining-fx-research.md` §1：`toggleOn` 支持 `_disableWhenMoving`（MOVE）、`_disableWhenAttack` / `_disableWhenInAttackState`（ATTACK）、`_disableWhenInCombatState`（BLOCKED 或 ATTACK，`[ASSUMED]`）、`_disableWhenTakeDamage`（受击 flash）；`_disableWhenOutputHeal` / `_disableWhenAppliedModifier` / `_disableWhenAppliedDamageModifier` 仍无信号，`RangeTileToggleChecker` 继续挂起。acbunn 天赋绑定生效，敌人绑定 **196 → 197**，`toggle-no-signal` **5 → 4**。 |
| 2026-12-07 vts 装备 / 方阵光环 per-kit `officialKey`（**未部署**） | 按 `docs/research/17-remaining-fx-research.md` 的方案：`bosses.js` 的 `sword` / `vest` / `equip` fx 带 `officialKey` + `officialId`（vts 三件套），`wiring.simFx` 的 officialKey 路径优先读 `officialId`；`TALENT_LOOP_OVERRIDES` 接 duphlx / `_2` 的 `enemy_duphx_2_buff`。敌人天赋绑定 **194 → 196**，`targets-only` **9 → 7**。 |
| 2026-12-07 敌人失衡 / 移动 / 隐匿循环（**未部署**） | `ENEMY_FLAG_FX` 扩展：cbjedi 失衡流血（`unbalance`，由 `displace` fx 的 `dur` 驱动）、sailor / divman 移动效果（`ANIM.MOVE`）、sgkill / `_2` 隐匿眼睛（`UF.STEALTH`）；`UnitView` 增加 `_startUnbalance` 与 move/stealth 的 `ctx.onFlagFx` 调用。unitview / vfx-enemyfx 加回归。 |
| 2026-12-07 敌人受击 / 出生 / 护盾特效（**未部署**） | 新增 `ENEMY_DAMAGE_FX`（lrrook 受击 `enemy_irrook_hit_01`）、`ENEMY_BIRTH_FX`（mpplai 出生 `enemy_mpplai_brith_01`）、`ENEMY_FLAG_FX`（winshd 护盾 `enemy_winshd_buff_01/02`，由快照 `UF.SHIELD` 驱动）；`UnitView.sync` 增加 `ctx.onFlagFx`。新增 `test/render/vfx-enemyfx.test.js` + unitview 护盾 flag 用例。 |
| 2026-12-07 敌人被动天赋循环（**未部署**） | `TALENT_LOOP_OVERRIDES`：把被动 / toggle 天赋里被标成 `unmapped` conditional 的持续循环接回 plan：axetro 攻击光环、csdcr 攻速、hlchgr 属性存储、uacann / uashld 额外效果、ymkilr 隐匿眼睛；死亡特效表补 `enemy_10156_mncrer`。敌人天赋绑定 **189 → 194**，`unmapped` **31 → 26**。`test/render/vfx-talents.test.js` 加 conditional 行提升回归。 |
| 2026-12-07 敌人死亡特效（**未部署**） | `ENEMY_DEATH_FX`：把索引里 5 条 `unmapped`（ON_OWNER_KILLED / die 动作）的敌人天赋死亡特效接到 `wiring.death`，在通用 / 覆盖死亡特效之后于本体播放：lysyta / lysytb、hummbd、xdsnow。新增 `test/render/vfx-deathfx.test.js`。 |
| 2026-12-07 敌人无 `when` 天赋 / 能力接入（**已部署**，`f340baa49ae6`） | `TALENT_WHEN_OVERRIDES`：提取器没有 `when` 字段的常驻能力改为 `passive` 绑定（按 mode 开关），接入 lslime 灼热光环、wlfmster 恐惧光环、ftzlc 燃烧、acpupp 变身、blkswb 重生、lifbos / jakill 解放开场共 8 条；敌人天赋绑定 **181 → 189**，`no-trigger-signal` **11 → 3**（只剩 acdums 三个模式攻击，不是常驻状态）。`test/render/vfx-talents.test.js` 加回归。 |
| 2026-12-07 迷彩官方化 / 与隐匿拆分（**已部署**，`f340baa49ae6`） | 快照新增 `UF.CAMOU`（1024）：`flagsOf` 不再把迷彩并进 `UF.STEALTH`，客户端对两者分别驱动官方循环（隐匿 `common_stealth`、迷彩 `common_buff_micai_01`），半透明与状态图标同时认两位；迷彩不再被读隐匿的天赋当成隐匿。新增 `test/sim/snapshot-flags.test.js`、unitview 迷彩用例；golden 只有 `roster` / `bonds` / `diy` 的 `.snaps` 变化（战斗数值 / 事件数不变），已单独重算。 |
| 2026-12-07 敌人特效 / 状态官方化第一批（**已部署**，`f340baa49ae6`） | ① 敌人技能里索引无法落位的 14 个效果键全部显式绑定（`EFFECT_USE_OVERRIDES`：ON_OUTPUT_MODIFIER / ON_BUFF_TRIGGER / 非攻击 emitter），敌人技能覆盖 86→87 个可驱动 plan、未映射 14→0；② **隐匿**：模拟层只有 flag、没有 status 事件，客户端改为看快照 `UF.STEALTH` 位驱动官方 `common_stealth` 循环（阻挡 / 反隐时自动停止；友军迷彩位不套用）；③ **元素损伤**：从本地客户端提取 `common_firedamage_hit` / `common_waterdamage_hit` / `common_darkdamage_hit` / `common_maniadamage_hit` / `common_waterElementExplosion` 等，`FX_GENERIC.element` / `elementBurst` + `wiring.damage` / `simFx('burst')` 播放，官方层不可用时保留程序化兜底；④ 冰冻沿用已官方化的 `buff_autochess_frozen` 并加数据守卫。新增 `test/render/vfx-element.test.js`，扩展 vfx-skills / unitview。剩余批次（55 个敌人普攻行、81 条天赋绑定、3 个索引缺失技能、迷彩拆分、元素 HUD 图标）见 `docs/research/16-enemy-status-fx.md` §4。 |
| 2026-12-07 推拉打断敌人攻击动画（**已部署**，`f340baa49ae6`） | 敌人被推 / 拉进入**失衡**时，客户端在滑行开始的那一帧用 `UnitView.interruptAttack()` 结束仍在播放（或由节奏预判提前起手）的攻击动作（`SpineActor.cancelAttack`），滑行期间 `_predictWindUp` / `windUp` 都不再起手；已经过伤害帧的一击不撤回，只是不再演完动作。依据 PRTS 失衡位移机制 / 状态机与萌娘百科「位移是强制控制类效果，能打断大部分技能和攻击」「位移状态中的敌人无法行动」。模拟层原本已在 `_unbalance` 切断挥击（`ai.js` 的 `e.swing`），本次补的是客户端表现。新增 `test/render/displace-attack-cut.test.js`；`test/sim/unbalance.test.js` 加「挥击被失衡切断」回归。文档：`docs/research/13-knockback-official.md` §5。 |
| 2026-12-06 莫菲丝加入维多利亚阵营加强（**已部署**，`ef035c261cf0`） | 默认盟约的「阵营加强：维多利亚」新增 **莫菲丝**（`char_4152_morphs`，规程自定义单位）：tier 4，归属维多利亚 + 奥术，保留原技能 / 天赋 / 召唤物，额外**特质**（挂在 `chess.trait`，不是天赋列表）「每击杀一个敌人，使已激活的【维多利亚】【奥术】层数 +3（每回合每个盟约至多 +12 层）」。实现：`CUSTOM_CHESS` 的 `fromVersion` 通过 `applyCustomUnits` 从 `data/versions/act3autochess-v3_1_1/backups.json` 导入单位 / 召唤物（`attachPotential` 跳过导入记录），`faction-victoria.json` 恢复 chess + 盟约成员；新 `chess_char_4152_morphs-morphs.js` 包装 `ver-morphs`，用 `traitBb` 读特质的 `kill_layers` / `kill_cap`，挂 `kill → battle.addLayers`（`requireActive`，按回合计数）；`tokens.json` 的 `token_10073_morphs_ghost` owners 改为自定义 chess。`test/plugins/builtin.test.js` 加 victoria 内容集回归；golden 16/16，kit coverage 283/283。 |
| 2026-12-06 阵营加强：其他助力干员（**未部署**） | `faction-rhodes` 改名为 **阵营加强：其他助力干员**，名单 6 人：阿斯卡纶、凯尔希·思衡托 + 规程的承曦格雷伊 / 霍尔海雅（雅雅）/ 云迹 / 逻各斯。`CUSTOM_CHESS`：承曦格雷伊改为规程商店形态（tier 2、E1 Lv60 / E2 Lv55 + 模组、精准 + 灵巧），新增霍尔海雅（tier 4、E2、奥秘 + 精准）、云迹（tier 2、E1、灵巧 + 奇迹）、逻各斯（tier 6、E2、奥秘 + 远见）；`CUSTOM_FACTION_OF` 归入 rhodes，`CUSTOM_FACTIONLESS` 移除承曦格雷伊。特质沿用规程 kit（`op-heyak` / `op-logos` / `ver-ctrail`，三个 chess-id 别名 kit 只做注册，不改行为）。`data/chess.json` +6 条隐藏自建、`data/builtin/faction-rhodes.json` 恢复 12 条 chess + 盟约成员；`backups` 保留现有较新单位。构建用 17759 的 act2 表 + fe7d 的角色 / 技能表（差异只有预期的 6 条与 Greyy2）；霍尔海雅 / 逻各斯保留官方自选（`officialPool` 9→11，`ownedPool` 67→65），云迹的立绘补进 `data/assets.json`（本地 portrait / illust）。`test/plugins/builtin.test.js` 改为 6 人 / 12 条 visible，golden 16/16，kit coverage 283/283。 |
| 2026-12-06 同盟模拟场景小修（**未部署**） | `ui/hub/protocolScene.js`：呼叫卡里的“小人”头部原是一条近整圆路径 `a4 4 0 1 1 0 .1`（起点留缝，看起来歪），改成独立 `<circle r="4">` + 身体路径，并上移 2 单位与身体留出空隙；补给线缆 `ps-cable` 上改成短脉冲（`ps-cable__pulse` + `pathLength="100"` 的 `stroke-dashoffset` 动画，白亮短划 + 淡尾），沿电缆进入桅杆信标；`prefers-reduced-motion` 时关闭。样式在 `css/screens/hub.css`（`ps-cable__*`）。 |
| 2026-12-06 版本与难度分开显示（**未部署**） | 顶栏的难度不再塞进版本 pill：`versionMarkModel` 只返回 `{ label }`（`规程·序列Ⅰ` / `第二期下半`），`TopBar` 始终渲染老版 `DifficultyTag`（图标 + 标准 / 险境 / 绝境 / 终极模拟），两者是 `gtop__meta` 列里的独立元素；不再用 `versionMark.level` 把房间模式名拼在版本后面。`test/ui/hud-version.test.js` 加回归（含“难度标签不依赖版本”的源码断言）。 |
| 2026-12-06 加载机制复查 / 本地缓存修复（**未部署**） | 真实浏览器复现：`sp.pref.assetMode="cache"`、`sp.assetCache.revision` 已写、`sp.assetCache.sizes={}`、`sp-assets` **0 个文件**——「缓存到本地」完全空转。原因：`initAssetMirror` 把美术清单改写成 `https://relay…/assets/…?h=…`，而索引键是 `/assets/…`、Service Worker 只接管同源请求，`syncPlan` 全部跳过却仍写入 revision（`syncAssetCache` 还提示「已缓存美术资源」）。现：cache 模式清单保持同源（`manifestMirrorPrefix()` / `initAssetMirror({ rewriteManifests:false })`），`canonicalAssetUrl` 把镜像 URL 还原成同源 `~hash` 键，`ensureAssets` 完全对不上索引时返回 `index-miss` 且不写 revision（预缓存每 100 个 / 5s 记一次已落盘大小，中途关标签页不会全部重下）；SW 单源按需超时 8s、失败源 60s 内跳过、缓存响应去掉 `content-encoding/length`；CSP `connect-src` 放行 `data: blob:`（Pixi 的 ImageBitmap 探针此前被拦，纹理走慢路径）；`TopBar` 对 `local` 清单 `missing` 再重试一次。真机验证：强制刷新后盟约顶栏为 `第二期下半 · 标准模拟` + 官方 group_hud；本机 `localhost` 缓存模式实测文件按同源 `/assets/~<hash>/…` 键落盘（443 个时抽查缓存命中 1ms），不再是 0 文件。补 `test/ui/asset-cache.test.js` / `test/asset-mirror.test.js` / `test/sw-fetch.test.js` / `test/plugins/csp.test.js`。 |
| 2026-12-06 公开房间 / 在线玩家显示版本（**已部署**） | `/online/api` 的 `openRooms` / `playRooms` 每条增加 `version`（仅非默认版本才带，默认由客户端回落到 `act2autochess`）；`online[]` 增加 `version`（玩家在房间/对局中有座位时给出，大厅 / 野排排队为 `null`）。公开房间全屏、Hub 右侧公开房间小条、在线玩家弹窗都显示版本标签（`shared/versions.js` 的 label），在线搜索也匹配版本 id / 名称。服务端只加版本 id，不新增私人字段。`test/admin.test.js` + `test/ui/rooms.test.js` + `test/ui/online-overlay.test.js`。全量 `npm test` **9776 / 9690 pass / 0 fail / 86 skip**；ESLint / typecheck / imports / docs 全过。已部署：通知 `sent:1` → 备份 `sp-backup-version-topbar-20261206-192255.tgz`（143K，验证后删除）→ 增量 **13 文件 / 144KB**（同批含双版本顶栏、规程小修三件与 act3 装备）→ 重启 pid 526049 → build **`d014f1635622`** == 磁盘，`useData('local')` / `rooms-version` / `online-row__version` / `versionOfSession` / 骨刺刀 / `lifesteal` 标记均已核对；备份已删，磁盘 18G 可用。提交 `bf65676f9`；中继 / Gitee `e5e5828161` / GitHub `bf65676f9` 已推。 |
| 2026-12-06 双版本顶栏统一（**已部署**，见上条） | 盟约的全新对局原先不显示规程同款官方顶栏：`TopBar` 直接读 `data.get('local')` 但没有触发 `local-assets.json` 加载，只有先经过整备 / 皮肤等会加载 local 的页面才显示；现 `TopBar` 调用 `useData('local')`，两个版本都会加载 `themes/ac_n_initial/prefabs.json` 的 `group_hud`，顶栏一致。线上核对：`data/local-assets.json` **6021 项全部存在**，`themes/ac_n_initial` 225 个文件、`ac_n_iron` 185 个文件齐全——不是服务器缺素材。`test/ui/official-theme.test.js` 加源级回归。默认盟约也补上 `第二期下半` 的 version mark（`versionMarkModel` 在无 `config.version` 时回落 `DEFAULT_VERSION`）；后续客户端热补 `d9398479f` 只替换 `public/js/ui/hud.js`（未重启，`Ctrl+F5` 生效）。 |
| 2026-12-06 规程 act3 装备效果（**已部署**，见上条） | 补上此前只落了数据、`items/battle.js` 里没有实现的 act3 装备效果：① **伊比利亚骨刺刀**：每次非 proc / 非附加伤害追加 `1 + double_damage` 次 25% ATK 法术伤害（普通 1 次 / 黄金 2 次），追加伤害自身带 `addition`，不会和模组 / 羁绊附加伤害互相触发；② **汲取者之喙**：造成伤害回复 5%，heal 带 `lifesteal: true`；③ **汲取者之心 / 镰**：+30% 攻击 / +30 攻速、每秒 1% 最大生命流失（不低于 1），镰在技能期间翻倍并给自身 `noHeal`（无法被治疗）；④ **予愿安洁莉娜** 的额外法术伤害带 `addition` 且跳过 `addition` 输入；**遥** S2 跳过 `lifesteal` 治疗，不再把吸血当成自己的治疗触发溅射。新增 `test/content/act3-items.test.js`、`test/content/haruka-lifesteal.test.js`。全量 `npm test` **9771 / 9685 pass / 0 fail / 86 skip**；`npm run test:golden` **16/16**；两版 goldens 的 roster / matches / standins 因装备真正生效而重算，默认盟约 golden 不变（`golden-attrib` 基线在回退本改动后仍匹配）。ESLint 0 error / typecheck / kit coverage 283/283 / docs 全过。已部署（同 `d014f1635622`，见上条）。 |
| 2026-12-06 规程小修三件（**已部署**，见上条） | ① **蕾缪安 DEA-X「胜算」**：`install` 按 `min_dist … max_dist` 线性放大 DEF 后伤害（普攻 / S1 / S2 / S3 炮击都吃）；跨境追缉许可在无拉特兰羁绊的规程里按 `nationId === 'laterano'` 识别友军，`damage_scale_add` 只加在蕾缪安本人。② **瑰盐 S1 误触发 S2**：S2 的 `hit` / `damaged` 延迟伤害 hook 只在 `isSel(def, 'skchr_rosesa_2')` 时安装，RIN-X 范围照旧。③ **浊心斯卡蒂 S3**：仍按 0.5s 脉冲扣 5%，但用 `tideTicks` 计数并在 `onEnd('duration')` 补齐整秒；去掉 1 HP 保底，流失可击倒（#975 / #1030）。新增 `test/content/lemuen-deax.test.js`、`test/content/rosesa-s1.test.js`，并改 `test/content/kits_t6.test.js` 的 S3 drain 用例。全量 `npm test` **9763 / 9677 pass / 0 fail / 86 skip**；`npm run test:golden` **16/16**（两版 golden 无变化）；ESLint 0 error / typecheck / kit coverage 283/283 / docs 全过。第四项「骨刺刀 × 予愿安洁莉娜 / 汲取者之喙 × 遥」未做：我们只落了 act3 装备数据，`server/sim/content/items/battle.js` 没有 `BY_EFFECT` 分发，骨刺刀 / 汲取者本身的效果（附加法术伤害、5% 吸血、镰刀双倍）都未实现，上游的 2 行保护套不上；需要单独一批补 act3 装备效果。已部署（同 `d014f1635622`，见上条）。 |
| 2026-12-06 规程模拟 / 战斗修复五连（**已部署**） | 对照上游 0.4.2 只挑小修，不替换现有实现：① **亡语子体计入漏怪**：`content/enemies/regulation.js` 的 `replaceLater` 不再强制 `countInTotal:false`，子体按自身数据计数——漏怪扣 LP / 破完美作战，周期 SummonToken 仍不计；② **矩兽占用阻挡数**：`tools/build-data.mjs` 把官方 `blockVolume` 映射为 `blockCnt`（级别覆盖），`tools/versions/act3-native*` 与两版 `waves.json` 的 `h07_11` / `_s` 覆盖为 2，`regulation-bosses.js` 去掉硬编码 3、Overload 后为 `Overload.block_volume` 1；③ **天马之耀附加伤害**：额外真伤带 `addition` tag，且不再由同属 `addition` 的羁绊 / 模组附加伤害触发（释放无人机 `funnel` 组件仍按一次攻击组件触发）；④ **诗怀雅 S2 协同作战**：`skills.skchr_swire_2` 用自身 bb 的 ATK 与 `talent_scale`，默认 / 备用装载都正确；⑤ **地灵 S2 流沙化**：25s 持续、停止攻击，按技能 interval 对范围内可选中敌人刷新 sluggish（DEC-Y 用 1.2s，基础 0.8s，再加地质勘探）。新增 `test/sim/regulation-death-spawns.test.js`、`test/sim/r100-beast-block.test.js`、`test/content/skgoat-s2.test.js`，并补 items / kits_alt_t3 / versions-bosses。全量 `npm test` **9753 / 9667 pass / 0 fail / 86 skip**；`npm run test:golden` **16/16**；V3_1 / V3_1_1 golden 已重算（roster / matches / standins / diy），默认盟约 golden 不变；ESLint 0 error / typecheck / kit coverage 283/283 全过。已部署：通知 `sent:1` → 备份 `sp-backup-fivefix-20261206-172243.tgz`（79K，验证后删除）→ 增量 7 文件 / 77KB（5 个 server/sim + 两版 `waves.json`）→ 重启 pid 523028 → build **`0c72e94a6638`** == 磁盘，`replaceLater` / 矩兽 / 诗怀雅 / 地灵 / 天马标记与两版 waves 的 `blockCnt:2` 均已核对；备份已删，磁盘 18G 可用。提交 `894729695`；中继 / Gitee `7dbae5f411` / GitHub `894729695` 已推。 |
| 2026-12-06 莫菲丝能力对齐上游（**已部署**） | 对照上游 `c8cbb3d98` 只补三处缺口，不替换 kit：① **部署在卡尔顿格**：`BattleDeploy.yieldsDeployTile`（仅 S3 选中的莫菲丝的 `token_10073_morphs_ghost`）+ `_deploy` 的占用分支 `kill`，`spawnOperator` 走同一 `_deploy`；卡尔顿 `death` 钩子处理强制击倒（T2 撞击、S1 层数、概率重生、S3 额外召唤），并避免和 `fatal` 伤害致死重复触发。② **S3 伤害转移保留原 source/credit**：转移真伤用原伤害来源，不再改记为莫菲丝，击杀/统计口径与上游 `reserveTransfer` 一致。③ **S3 开启 4 只卡尔顿改为同步立即召唤**（原 0.1s 队列 → 约 0.4s 延迟）。保留我们更贴 PRTS 的 T1 堆叠/致命回退、S1 乘法倍率、S2 6s+40% 噩梦阈值。`test/content/op_morphs.test.js` 增加部署击倒、转移来源、立即 4 只；全量 `npm test` 9742 / 9656 pass / 0 fail / 86 skip，golden 16/16，ESLint / typecheck / kit coverage 全过。已部署：通知 `sent:0` → 备份 `sp-backup-align-20261206-124608.tgz`（15K，验证后删除）→ 增量 2 文件 / 15.8KB → 重启 pid 522499 → build **`80257f148a2e`** == 磁盘，deploy.js / kit 标记与线上一致；备份已删，磁盘 18G 可用。提交 `304bacb38`。 |
| 2026-12-06 12:11 莫菲丝战斗语音上线（重启） | 通知（`sent:0`）→ 备份 `/root/sp-backup-voice-20261206-121134.tgz`（153K，验证后删除）→ 增量 **29 文件 / 2.0 MB**（`data/assets.json` + CN/JP 各 14 条战斗语音）→ 重启 pid 514913 → `/healthz` build **`8f49c109b3ba`** == 磁盘；`audio.voice` / `audio.voiceJp` 各新增 `char_4152_morphs`（019–032：start / faceEnemy / select×2 / place×2 / skill1–4 / result×4），`stats.voiceChars` 241、`voiceJpChars` 242，manifest hash `70c1991731b4`；公网 CN/JP 语音全 200。备份已删除，磁盘仍 18G 可用。 |
| 2026-12-06 00:10 六星塑灵术师莫菲丝上线（重启） | 通知（`d星空之下`，`sent:1`）→ 备份 `/root/sp-backup-morphs-20261206-000900.tgz`（1.2G，验证后按 owner 要求删除）→ 增量 **114 文件 / 1.96 MB**（server kit + data/assets + FX + token Spine）+ 线上合并 `data/local-assets.json` 806 组 / 6021 项、`data/local-fx.json` 11095 项（prefabs 5598 / textures 3986 / mesh 1509）→ 重启 pid 513707 → `/healthz` build **`4d152527251e`** == 磁盘 `computeBuildTag()`；`KITTED_CHARS` 含 `char_4152_morphs`、`VERSION_DIY_CHARS` 已生效；`data/assets.json` token `spineLocal`、FX `skchr_morphs_1/2/3` + 3 projectiles + char/token unit、卡尔顿 `.skel` 全 200；版本仍为盟约 + V3_1 + V3_1_1。已删除全部 `/root/sp-backup-*.tgz` 旧备份，磁盘 6.1G → 18G 可用。提交 `c6b67e309`；中继 / Gitee `66a4928b76` 已推（GitHub 当时网络重置，稍后补）。 |
| 2026-12-05 六星塑灵术师莫菲丝接入规程 V3_1_1（**已部署**，见上条） | 莫菲丝 `char_4152_morphs`（2026-12-02「序列Ⅰ·下篇」）在 V3_1_1 的 `backups.json` `diy.ownedPool` 里，但默认 `data/backups.json` 没有她，所以按**版本级自选**接入：`server/sim/content/kits/ops/ver-morphs.js` 加入 `VERSION_KIT_FILES`，`KITTED_CHARS` 现在也包含版本套件（默认盟约池不列出她，行为不变）。机制按 PRTS/主线复现：T1「卡尔顿一箩筐」击杀范围生成卡尔顿（2/3/4 上限）、满上限/无格时堆叠（+1 阻挡、每次攻击多一次近战法术伤害）、致命时概率重生（莫菲丝击杀必定重生，堆叠态改为掉层/保留）；T2「碰碰撞圆舞曲」死亡/重生时对周围随机敌人 0.5s/0.1s 法术撞击，卡尔顿每次伤害叠永久【圆舞曲】（莫菲丝无视 0.8/1 法抗，15/18 层）；S1「群星高高挂」2 充能、对范围内敌人和卡尔顿 400/500% 法术伤害、消耗【击倒的卡尔顿】每层 +15%；S2「闹钟静悄悄」4 目标、+3 召唤上限、20% 沉睡转 6s 噩梦（40% 最大生命值惊醒，惊醒 300% 范围伤害，进入噩梦额外召唤）；S3「美梦无尽时」3-21、立即 4 卡尔顿、2 目标 190% + 周围 105% 溅射、90% 物/法伤害转移给最低血卡尔顿、死亡 25% 额外召唤。官方特效：`extract.py --only fx` 用临时输出 + alias bundle 提取 `char_4152_morphs` / `token_10073_morphs_ghost` 的 31 个效果 prefab、163 张贴图、40 个 mesh，并将 `index.json` 的 units / skills（`skchr_morphs_1/2/3`）/ projectiles 合并进本机 `public/assets/local/fx`；另抽取卡尔顿 token Spine（`spine/token/token_10073_morphs_ghost`）并写入 `data/assets.json tokens[id].spineLocal`。`test/content/op_morphs.test.js` 覆盖注册/形态/三技能/召唤/噩梦/转移/FX 文件；`test/content/kits_layout.test.js`、`test/setup-local-freshness.test.js` 计数同步；`node tools/kit-coverage.mjs --missing` 283/283。已上线（语音随后补入，见上条）；部署带了 `data/local-fx.json`、`data/local-assets.json`、`data/assets.json` 和 `public/assets/local/fx`、`public/assets/local/spine/token/...`。 |
| 2026-12-05 22:54 整备区浮层 + 规程音乐上线（重启） | 通知（`d星空之下`，`sent:1`）→ 备份 `/root/sp-backup-music-20261205-225407.tgz`（29 MB）→ 增量 **15 文件 / 17.8 MB**（3 个 `public/js` + 12 个官方 mp3）→ 解包 + `chown www:www` + 755/644 → 重启 pid 512944 → `/healthz` build **`2dd7edb37dca`** == 磁盘 `computeBuildTag()`；`versions.enabled` = 盟约 + V3_1 + V3_1_1；公网 `2dd7edb37dca`，新 BGM 全 200，`game.js` 含 `benchGeo` / `pieceTile(selEntry, bench)`。提交 `bf0543bb0` + `32ade6cd6`；GitHub `master` = `32ade6cd6`，Gitee 代码快照 `5d765ae983`，中继已推送。 |
| 2026-12-05 整备区出售 / 撤退按钮跟随干员（**已部署**，见上条） | 规程 native 地图的手牌 / 整备区在第 0 / 1 行，而 `pieceTile` 默认用盟约的 GEO（第 7 / 8 行），`Underframe` 被算到屏幕外——点整备区干员时出售 / 撤退浮层不出现。新增 `benchGeo(view.prepSlots(), GEO)`，`game.js` 的 `Underframe`、详情卡停靠、朝向按钮统一用当前 region 的 slots；默认盟约的 `prepSlots()` 仍是 7 / 8，行为不变。`test/render/drag.test.js` 增加 `benchGeo` 用例。 |
| 2026-12-05 规程音乐按官方 bgmEvent 修正（**已部署**，见上条） | 旧 `VERSION_BGM` 只登记 V3_1 且用音乐包 id：V3_1_1 回落到默认盟约 BGM，V3_1 开战还用了第二期主题曲 Restore。现按各版本 `data/versions/*/waves.json` 的官方 `bgmEvent` 直接指向 `public/assets/audio/bgm/`：主题 `m_sys_act3autochess`；V3_1 开战 rounds 1–7 `chernobog` / 8–13 `act3mainss_bat2`、联防 `corrosion`、最终 boss 逐 id（ancestor / abyssalhunters / vtlionk / rl3boss1 / boss1_act3autochess）、隐秘 8–10 `prtsstage1` / 14–16 `boss2_act3autochess`；V3_1_1 开战 `act28side1` / `sandbox_2_bossbattle`、联防 `m_bat_act12side_01`、领袖 `act3autochess_boss`、隐秘 `hideBoss`（与 PRTS 规程 OST：Kernel Overflow / Ens Inexorabile / Systematic Violation 及主线 `audio.seasons.act3autochess` 一致）。新增 12 个官方 128k mp3（本地客户端 bundle 提取，含 intro）；title / 房间 / Hub 也按版本主题，玩家自选主界面音乐仍只在 Hub 覆盖。`test/ui/audio-version.test.js` 覆盖两版本、逐 boss、文件存在；本地 `/assets/audio/bgm/*` 全 200。 |
| 2026-12-05 移除规程空的 5 个装备槽虚线框（**未部署**） | 那些虚线框是 `ui/equipRow.js` 的 5 个 `.eqrow__slot`：`equipHand` 是长度 5、内容全 null 的数组，旧判断只看 `.length`，所以空槽框一直画在棋盘上。现改为 `equipHand.some(Boolean)`：`game.js` 只在真有装备时传 `equip` / `equipArea`，`EquipRow` 同样守卫；没有装备时 5 个虚线框不再出现，有装备时正常显示。placement / 装备逻辑不变。未 push、未部署。 |
| 2026-12-05 规程 V3_1_1 新干员技能特效补全（**未部署**） | 本地客户端里镜匠 `char_4169_caledo`、截云 `char_4078_bdhkgt` 只有 Spine / 图标，`data/local-fx.json` 没有它们的技能特效索引，客户端因此退回程序化 VFX。用 `extract.py --only fx --fx-units ...` 单独提取（临时输出 + 合并，避免清掉旧 FX）：新增 `caledo_attack_hit_01`、`caledo_skill_02_hit_01`、`bdhkgt_skill_01_start_01` 3 个 prefab、7 张新贴图（含 half），合并进 `public/assets/local/fx/index.json` / `textures.json`；`data/local-fx.json`（git-ignored）同步更新。`test/render/vfx-act3-roster.test.js` 现在同时检查 V3_1 + V3_1_1，覆盖这两个新干员。提交 `919e5559b`；未 push、未部署（部署时必须带上本机 `data/local-fx.json`）。 |
| 2026-12-05 规程顶栏去掉重复的难度标签（**未部署**） | 规程的 `versionMark` 已经显示「规程·序列Ⅰ·下篇 · 终极模拟」；顶部 meta 里单独的 `DifficultyTag` 不再重复渲染（`pub.difficulty && !versionMark`）。默认盟约 `versionMark` 为 null，难度标签保留不变。未 push、未部署。 |
| 2026-12-05 详情面板高度 / 滚动修复（**未部署**） | 顶栏改小后详情面板仍按旧的 `top: 2.1rem`，长内容（如镜匠）底部「天赋」被截断。`.dpanel` 顶部改为 `1.72rem`（多出约 38px），`.dpanel__scroll` 加可见细滚动条、`overscroll-behavior: contain` 和底部 padding；实测 `.dpanel__scroll` 内容完整、无截断，长内容可滚动。提交见下一条；未 push、未部署。 |
| 2026-12-05 规程休整期战场等比放大（**未部署**） | 官方 `level_act3autochess_m01.json` 的 `options.configBlackBoard` 为 **null**；3D 提取实际只覆盖己方 6×11 区域，把 focus 扩到 19×21 或接官方相机都会让场景横向拉伸变扁。最终保留 `regionCameraRect(..., true)` 的 6×11 场景 focus，native prep 等比放大到 `1.45×`（原 1.2），1920 下 tile 约 118px，战场更大且不变形；右侧敌方区域在画面边缘可见。placement / 交互仍是完整 6×11 区域。未 push、未部署。 |
| 2026-12-05 规程主动盟约拖动 + 共用官方 prefab 顶栏（**未部署**） | ① `ui/bandSkill.js` 接主线交互：拖拽 chevron 箭头、有效目标薄荷高亮、悬停橙色格、拖到目标释放；`ui/bandAim.js` 纯 helper；`BandSkill` 仅在 `versionById(pub.version).family === 'regulation'` 渲染（默认盟约 0 个 ACTIVE，天然不显示）。② 顶栏改为本地客户端的官方 `themes/ac_n_initial` prefab HUD（`ui/prefab/hud.js` + `shared/uiTheme.js` 的 `OFFICIAL_THEMES`），盟约/规程共用；`group_hud` 用 `0.9×` 比例（约 459×61px @1920，接近按钮高度，非主线 1.44× 大横幅），顶部盟约条下移到 .9rem；新增 `themes/ac_n_initial` / `ac_n_iron` 素材与 committed manifest。③ 浏览器实测规程 V3_1_1 的 `大嘴莫布·全场聚焦`：箭头/高亮/悬停/释放/次数扣减正常，休整与战斗两种顶栏状态正常。回归：`npm run test:fast` 183/183、`npm test` **9732 / 9646 / 0 / 86**、`test:golden` 16/16、ESLint 0 error、typecheck / check:imports / docs 全过。提交 `6f8c87981`（`ui/prefab/hud.js` 编码修复 `d455f1313`）；未 push、未部署。部署时必须连本机 `data/local-assets.json` 一起带（新增 themes 两组），否则顶栏回退手绘版。 |
| 2026-12-04 20:25 高 DPI 清晰度最终补丁（静态） | 任何 `devicePixelRatio > 1`（125/150/200%）都使用 0.8 自适应下限；与本地客户端 `char_253_greyy` Spine 512/256 对照一致，排除压缩；owner 本地实测「和客户端一样了」。备份 `/root/host.js.bak-`；未重启；提交 `25c6721fd`；GitHub `master` = `25c6721fd`，Gitee `c4c70c3caf`。 |
| 2026-12-04 20:12 高 DPI 桌面清晰度修复（静态，未重启） | 桌面高画质精灵 DPR 由固定 2× 改为 DPR>2 时保留到 3×；棋盘 high 2→3；DPR≥2 自适应下限 0.55→0.8（1× 桌面不变）。`public/js/render/app/{host,app}.js` 48 KB，备份 `/root/sp-backup-hidpi-20261204-201235.tgz`；当时 2 局在打，未重启，**Ctrl+F5** 生效；`test/render/*` 全绿。提交 `d4396f7d2`；GitHub `master` = `d4396f7d2`，Gitee `17795876a1`。 |
| 2026-12-04 18:57 规程房间版本选择上移 + 主界面联动（重启） | 房间底部的版本按钮行删除，改为顶栏「原版」旁的版本标签 + 选择器；`hubVersion` 作为 `room.create` 的 `version`，房内切换（单人立即 / 多人投票）写回同一偏好。8 个文件 / 221 KB，备份 `/root/sp-backup-roomver-20261204-185715.tgz`，`/healthz` build **`17033f43dbe4`** == 磁盘；默认仍盟约。提交 `4d2ebb64f`；GitHub `master` = `4d2ebb64f`，Gitee `908dd7d9d0`。 |
| 2026-12-04 规程 V3_1_1（序列Ⅰ·下篇）上线（重启） | 新增注册表项 `act3autochess@V3_1_1` 与 profile `tools/versions/act3autochess-v3_1_1.mjs`（section `AUTOCHESS.act3autochess.V3_1_1`，gamedata pin **`9a712102`** = 2026-12-02 / 2.8.01 / data 26-11-27）。联网核对主线 `dev@7adea300b`：section / pin 相同，`ver-caledo.js` / `ver-bdhkgt.js` 的 git blob sha 与主线完全一致；构建规模一致（chess 312 / 可见 284、enemies 342 同 id 集、stages 12、bonds 26、bands 61、backups 3、waves 50）。发现共享 `tools/versions/act3-native/` 仍是 V3_1 时代数据，新增 V3_1_1 专属 `tools/versions/act3-native-v3_1_1/{stages,waves}.json`（profile `native` 字段，`build-data.mjs` 按版本读取）：h07_08 / h08_04（含 `_s`）的 `enemy_10196_ubba_2` → `enemy_1111_ucommd_2` + `maxHp: 24000` override；10 张模板的巡逻路线缩短、两处 `rangeRadius: 0.8`；50 张模板 bgm 官方新值；`m09` / `m12` 的 `weight` 50 → 10；共享输入与 V3_1 构建保持不变。素材：本地客户端 `26-11-22` + 热更 `26-11-27` 抽取镜匠 / 截云 / 莫菲丝与 2 个新敌人、7 个技能图标，committed manifest 802 组，两个版本 gaps 0。golden 已按新波次重算；全量 `npm test` **9719 / 9633 pass / 0 fail / 86 skip**。**已上线**：通知（`d星空之下`，`sent:0`，无在线）→ 备份 `/root/sp-backup-v311-20261204-133408.tgz`（7.2 MB）→ 增量 **15.8 MB / 179 个运行时文件**（`git archive 3a47327c2..HEAD -- server shared data public`）→ 合并线上 `data/local-assets.json` **782 → 803 组 / 5563 → 5608 文件**（21 个新组：3 名干员的头像 / 立绘 / 6 个 Spine、7 个技能图标、2 个敌人 Spine）→ `chown -R www:www` + 755/644 → `bash /root/restart.sh`（pid 466035 → 491947）。`/healthz` build **`cea7d84f0dd0`** == 磁盘 `computeBuildTag()`；公网 `183.66.27.19:20522` 同 build；`versions.enabled` = 盟约 + V3_1 + **V3_1_1**；`content.vanilla` `41f390db…`；新版本 `chess/waves/stages`、`data/assets.json`、`data/local-assets.json`、新头像 / 技能图标 / 敌人 Spine（origin 与 relay）全 200；h07_08 的 1111 spawn ×2、m09/m12 weight 10 已核实；`matches=0`、10 插件、prior v5。GitHub `master` = `14369203a`，Gitee 代码快照 `193e777110`。 |
| 2026-12-02 21:43 bot 训练管线修复 + 首批自对弈样本 + prior v4（重启） | ① `recordRehearsal` 无调用（重构丢失）→ `botPrepEndSteps` 末尾恢复；② job 不带分数 → `createRehearsalJob` 暴露 `job.results`。此前 DB 自 11-14 起 0 行、prior 停 v3（act1/act2，无 act3）。空闲期灌样本：act2 212 行、act3 117 行，DB 329 行；`train-bot` 门禁 868 samples / top1 0.838 → 发布 **prior v4**（act3 6 图 61 key，`.prev` 保留 v3）。`tools/matchrun.mjs --training / --version` 可离线造样本。数据集不拆（键 `<stageId>|<round>` 天然按模式隔离）。备份 `/root/sp-backup-trainwire-20261202-212517.tgz`；上传 `bot.js` + `matchrun.mjs` → 重启 pid 466035，build 仍 `6d8eaf291685`（`server/match` 不在 build 输入内）。提交 `752bb9d85`；GitHub `master` = `752bb9d85`，Gitee `3a1b826b5c`。 |
| 2026-12-02 13:52 规程顶部盟约条恢复（静态热更，未重启） | `d36c07b78` 的 `hideBondStrip = layout === 'multiRegion'` 把规程的顶部 `gm__bonds` 整段跳过，已激活盟约不可见；数据侧正常（`m.private.bonds` 带 `ursusShip(2)` 等）。去掉该分支，两模式共用 `ui/bondStrip.js`；文档旧说明同步 + `playtest2` 回归测试。备份 `/root/sp-backup-bonds-20261202-135237.tgz`（44332 B）→ 上传 `game.js` → sha256 一致 → 公网 200、含 `gm__bonds`、无 `hideBondStrip` → 通知 `sent:0`；**未重启**，build 仍 `dada2106b3d6`。提交 `983509434`；全量 9656 / 9566 / 0 / 90。GitHub `master` = `983509434`，Gitee 快照 `5462b023ba`。 |
| 2026-12-01 21:28 近战接敌动作修复（静态热更，未重启） | ① `ctx.nearestTarget` 的方框轴对调 + 不旋转，线形射程（规程 102/286 条，如摆渡人 `[[0,0],[0,1]]`）的正前方目标被判“没人”，预测起手不启动、攻击从 ~0.1 s look-ahead 压缩播放；新增 `public/js/render/targetPick.js`（与战斗同一旋转规则 + 阻挡邻格），`_predictWindUp` 优先沿用上一击目标。② 正下方目标改播官方 `Attack_Down`（`spine.js attackDown`）。备份 `/root/sp-backup-downatk-20261201-212837.tgz`（133541 B）→ 上传 4 文件 → sha256 一致 → 公网 200 且含 `pickNearest`/`attackDown` → 通知 `sent:1`；**未重启**，build 仍 `dada2106b3d6`（预期）。提交 `6900ed0c9`（+`9a91ddf9a`）；render 1226 / 0，全量 9655 / 9564 / 1（lobby-plugins 时序 flaky，单跑通过）。GitHub `master` = `6900ed0c9`，Gitee 快照 `60b9f732b4`。 |
| 2026-12-01 20:14 干员攻击朝向 + 每技能朝向表（静态热更，未重启） | 移植主线 `facing.js`（0.15 s 转身、Front⇄Back 骨架、群攻/眩晕不转），并由 `tools/local-extract/face_modes.py` 从本地客户端 `charpack` 生成 `faceModes.js`（111 干员 / 470 行，客户端 `26-10-20` / `V079`），接入 `none/Default/Front/FirstCastTarget`；与主线表 108/109 一致且多 2 人。备份 `/root/sp-backup-facing-20261201-201416.tgz`（104147 B）→ 上传 5 个 `public/js/render/` 文件 → chown 644 → sha256 一致 → 公网 200 且含标记 → 通知 `sent:1`；**未重启**，build 仍 `dada2106b3d6`（预期）。提交 `94bc6e8ee`（+`05620399a`）；全量 9646 / 9556 / 0 / 90。GitHub `master` = `94bc6e8ee`，Gitee 代码快照 `657c6199b9`。 |
| 2026-12-01 13:08 规程 bot 部署 + 联防路线修复（重启） | 规程 bot 不放棋子：`legalTiles()` 固定遍历盟约 FIELD，原生 region 的部署矩形（如 4–43）返回 0 个合法格；改为 `map.field`。联防敌人穿墙：escape 模板 5×17 checkpoint 投影到原生 arena 后落到墙上，`findPath` 退回 `ignoreObstacles`；`compileRoute` 增加 passable，原生 `multiRegion` 场丢掉不可走 checkpoint。备份 `/root/sp-backup-act3fix-20261201-130820.tgz`（33839 B）→ 上传 `server/match/board.js` / `server/sim/ai.js` / `server/sim/battle/spawns.js` → chown 644 → sha256 一致 → 通知 `sent:0` → `bash /root/restart.sh`。`/healthz` build **`dada2106b3d6`** == 磁盘 `computeBuildTag()`；`matches=0`；公网同 build；规程 golden 8 个 matches + 少量 fields 重算。提交 `ef86513f3`；GitHub `master` = `ef86513f3`，Gitee 代码快照 `c57c64ff4a`。 |
| 2026-12-01 12:33 战斗棋盘空场部署不再空挥（静态热修，未重启） | owner 报告干员部署到棋盘、没接敌也会播一次攻击：`sync()` 在部署时播种 `lastAtk`，`_predictWindUp()` 没有目标判断；此前 `2b7a05031` 只修了备战 `prep`。修复 `public/js/render/app.js` 新增 `ctx.hasTarget`（按 `rangeGrid` 检查存活敌方视图）+ `units.js` 播种/预测双守卫。备份 `/root/sp-backup-app-20261201-123335.js`（141960 B）/ `/root/sp-backup-units-20261201-123335.js`（166941 B）→ 上传两文件 → chown `www:www` / 644 → 公网 sha256 `5b5339311d55…` / `377735a85a98…` 与本地一致、`/js/render/{app,units}.js` 200 且含 `hasTarget`；通知 `sent:0`（无在线，历史已记录）；**未重启**，build 仍 `0b234c5db4b3`（预期）。提交 `1510e3370`；GitHub `master` = `1510e3370`，Gitee 代码快照 `ab9092a101`。 |
| 2026-12-01 00:30 备战阶段空挥静态热修（未重启） | owner 报告备战棋子没接敌也在挥攻击：`bd8e71e94` 的部署播种 `_seededAtk` 被 `_predictWindUp` 当成攻击节奏，备战 `prep` 棋子也走同一路径。修复 `public/js/render/units.js`（播种加 `!this.prep`，预测对 `prep` 返回；战斗首次 `Attack_Begin` 保留）→ 备份旧文件 `/root/sp-backup-units-20261201-002928.js` → 只上传该文件 → chown 644 → 公网 sha256 `a34d602e268b…` 与本地一致、服务端 200 且含新守卫 → 通知 `sent:1`；`public/**` 静态生效，**未重启**，build 仍 `0b234c5db4b3`（预期）。提交 `2b7a05031`，测试清单 `d6de4881d`。 |
| 2026-11-30 23:12 官方动画对齐 + act3 子场景/语音/fx 资源（已重启） | 124 个提交 / 1621 个变更（`9b0e4ac50..37d75a3f7`），增量 **72.5 MB / 1612 文件**（49 server / 6 shared / 61 public 代码 / 8 data；90 个 act3 子场景文件 79 MB、1118 条语音 43 MB、12 个 fx 文件 9.4 MB）；通知（`sign: d星空之下`，2 条，`sent:0`，历史已记录）→ 备份 `/root/sp-backup-code-20261130-230937.tgz`（1.1 GB）→ 解包 + 删除 9 个旧测试 → 合并 `data/local-assets.json` **752 → 782 组 / 5473 → 5563 文件**（新增 30 个 `scene/act3autochess_m*_sub_*` 组 / 90 文件，保留线上 3 个本地组）→ `chown -R www:www` + 目录 755 / 文件 644 → `bash /root/restart.sh`（pid 301348 → 436373）。`/healthz` build **`0b234c5db4b3`** == 磁盘 `computeBuildTag()`；`matches=0`；公网 `http://183.66.27.19:20522` 与 `https://strongholdprotocolcsym.top:10785` 同 build；`/data/local-assets.json` count 5563 / scene 52 组；`/js/render/spineEnemySkillsAuto.js`、`/data/enemies.json`、新 `scene.bin`、新语音、fx index 全 200；日志无 uncaught / export 错误。中继 / GitHub `master` = `37d75a3f7`，Gitee 代码快照 `e8d4feb858` |
| 2026-11-20 00:47 规程 boss 机制 + 古雕伥/亢角兽 + 闭嘴技能 + 客户端模型 + 主界面音乐（已重启） | 站内通知（`sign: d星空之下`，当时无在线客户端 `sent:0`，历史已记录）→ 30 s → `matches=0` → 备份 `/root/sp-backup-code-20261120-004658.tgz`（1.1 GB）→ 上传 `sp-code` 7.3 MB / `sp-assets` 8.7 MB（130 个本地素材：8 名规程干员的头像/立绘/Spine + 古雕伥/亢角兽 Spine + 图标）/ `sp-music` 9.9 MB（4 首）→ 合并 `data/local-assets.json` 752 组（线上 717 + 新 35）→ 音乐索引 218 → **222** → chown → `/root/restart.sh`。`/healthz` build **`d15f852d2b2b`** == 磁盘 `computeBuildTag()`；`matches=0`；公网 `https://strongholdprotocolcsym.top:10785` 同 build；`/js/ui/combatHud.js` 含 `chud__trap`；`/data/assets.json` 的 `enemies.trap_258_rgcssm.icon` 与 `enemy_1303_mhshep_2.spineLocal` 已生成；`/music/music_bg_act3autochess_loop.mp3`、两组古雕伥/亢角兽 Spine、图标均 200；管/弦/余音/铳/械/后兽/古雕伥机制与主界面音乐已在线上。 |
| 2026-11-17 21:41 规程地图/预览栏 + 版本干员攻击动画与官方 fx（已重启） | 站内通知（`sign: d星空之下`）→ relay `push-assets-relay` → 备份 `/root/sp-backup-code-20261117-214118.tgz`（6.6 MB）→ 上传 `/root/sp-delta-20261117.tgz`（30 MB / 872 文件：40 个版本干员 fx、10 张 act3 场景、版本 `stages.json`、渲染代码、`data/local-fx.json`）→ 解包 `chown -R www:www` → `bash /root/restart.sh`。`/healthz` build **`51141956d8fe`** == 磁盘 `computeBuildTag()`；重启后 `matches=0`；`/data/versions/act3autochess-v3_1/stages.json` 的 `enemy_place_rect = ((8,12),(12,18))`、row 8 侧栏为地板；`/assets/local/fx/index.json` units **567**（含 `char_194_leto`）、prefabs 5111；`scene.bin` / `local-fx.json` / `spineRoles.js` 均 200；公网 `183.66.27.19:20522` 同 build，relay 的 fx index 已含新单位。 |
| 2026-11-17 01:30 版本协议模式 / 本地 Spine / 标题主题修复（已重启） | 增量上传 `public/js/{assets.js,screens/title.js,screens/room.js,ui/assetUrls.js}` 与 `server/{lobby.js,versions.js}` → 备份 `/root/sp-backup-code-20261117-0130.tgz`（12 MB）→ owner 确认「更新吧」后 `bash /root/restart.sh`（重启前 3 局在跑）。`/healthz` build **`2db48e9ce904`** == 磁盘 `computeBuildTag()`；`versions.enabled` 仍为盟约 + 规程；浏览器实测 `spineEntry('char_325_bison'|'char_1037_amiya3', { local })` 返回本地 `spine/char/.../front` 模型，`avatarUrl` / `seatArtUrl` 经 relay 返回本地头像/立绘。 |
| 2026-11-17 01:05 规程 UI/插件隔离/素材修复（增量 2.5 MB，已重启） | 站内通知（`sign: d星空之下`）→ relay `push-assets-relay` → 备份 `/root/sp-backup-code-20261117-0103.tgz`（12 MB）→ 上传 `/root/sp-deploy-20261117.tgz`（2.5 MB / 56 文件：`server` + `shared` + `public/js` + `public/css` + `data/local-assets.committed.json` + 40 张 `public/assets/local/char/illust`）→ 暂存 `/root/sp-stage-20261117` → 解包 `chown -R www:www` → 等对局结束后 `bash /root/restart.sh`。`/healthz` build **`dc7040b6de23`** == 磁盘 `computeBuildTag()`；`versions.enabled` 仍为盟约 + 规程；`/data/local-assets.json` 的 `scene/act3autochess_*` 10 组与 `char/illust/*` 40 组已出现；新立绘 URL 200；`/shared/uiTheme.js` 主题注册表为空（规程用盟约外观），`/js/screens/hub/lobby.js` 不再含 `proto-opts`。 |
| 2026-11-16 23:45 规程上线（全量代码/数据 + 本地素材 + 版本开关，已重启） | 站内通知（`sign: d星空之下`）→ 备份 `/root/sp-backup-code-20261116-2331.tgz`（11 MB）→ 上传 `/root/sp-deploy.tgz`（439 MB：`server shared data public/js public/css public/i18n public/index.html public/assets/local package.json`）→ 解包 `chown -R www:www` → 第一次重启 → 启动脚本备份 `/root/server.sh.bak-20261116-2340`，加入 `SP_VERSIONS=all` → 第二次重启。`/healthz` build **`6e06ed134215`** == 磁盘 `computeBuildTag()`；`versions.enabled = ['act2autochess','act3autochess@V3_1']`，默认盟约；`/data/versions/act3autochess-v3_1/bonds.json` 与新增 `/assets/local/enemy/icon/enemy_9024_acsgnt.png` 均 200；重启时 `matches=0`。 |
| 2026-11-14 21:38 技能特效修复（静态 + 21:55 重启） | 抽查 221 人特效时发现并修复 7 个技能的特效不播放：**伊芙利特 S2**（`342ab4d79`）、**棘刺 S2**（`03138940d`）、**德克萨斯 S2 / 莱恩哈特 S2 / 松果 S1 / 乌尔比安 S1**（`9880b99af`）、**灵知 S2**（`a211aafee`）；另 `8a7a00d22` 更正 char_373_lionhd 的名字。只改 `public/js/render/vfx/{skills,skillfx}.js`。顺序：通知（`sign: d星空之下`，说明无需重启）→ 30 s → 备份 `/root/sp-backup-vfx-20261114-213748.tgz`（61 KB）→ 增量上传解包 → `chown www:www` → **未重启**，校验磁盘 sha1 == 本地（`skills.js ac06d16f…`、`skillfx.js 3aae54c5…`）与公网文件含 `ATTACK_ROW_WHEN_START` / `forceAttackRows`。随后 owner 批准 **重启**（4 场对局被中断）：再通知 → 30 s → `bash /root/restart.sh` → `/healthz` build **`23d5ea4b7306`** == 磁盘 `computeBuildTag()`，`uptimeSec` 归零，公网 `https://strongholdprotocolcsym.top:10785/healthz` 同 build。 |
| 版本 | `app 0.4.0`；**已上线进程的 build `0b234c5db4b3`**（2026-11-30 23:12 重启：124 个提交（官方动画/敌方 prefab 对齐 + act3 子场景/语音/fx 资源）；此前 2026-11-21 12:31 重启：11-19/11-20 积压的 23 个提交（规程 boss/敌人/干员 PRTS 修正、主题包、showtag 数值、MAP09 隐匿地格特效）+ 闸门修复（typecheck / en 语言包 / 3 个用例 / 古雕伥清单）；此前 2026-11-20 00:47 重启：规程 boss 机制/古雕伥/亢角兽/闭嘴技能 + 客户端模型 + 主界面音乐；此前 2026-11-17 21:41 重启：规程预览栏/场景 + 版本干员攻击动画与官方 fx；此前 2026-11-17 01:30 重启 `2db48e9ce904`：版本切换保留协议模式、规程单人四档难度识别、版本专属干员本地 Spine/头像回落、标题清残留主题；此前 2026-11-17 01:05 上线 `dc7040b6de23`：规程 UI 回盟约外观、建房页去掉版本选择器、插件面板/简报布局修复、插件按版本隔离、3D 场景清单、40 张规程专属立绘；此前 2026-11-16 23:45 上线 `6e06ed134215`：规程·序列Ⅰ + 本地素材 + `SP_VERSIONS=all`；此前 2026-11-14 21:55 重启 `23d5ea4b7306`：技能特效修复；此前 2026-11-10 19:49 重启 `811f6d51b5e7`：插件目录描述 / 作者修复 —— `shared/plugins/manifest.js` + `server/plugins/builtin.js`；**2026-11-10 00:10 纯静态**：阶级标改用官方 `chess_level_icon_1..6` 贴图；**2026-11-07 22:23 纯静态**：全干员技能音效 + 莫斯提马 S2 模式行修复；**2026-11-07 12:31 重启** build `3820c2321f13`：匹配搜索页 / 选策略页 / 成就表盘 / 多人匹配限制 + 2 个 agent 服务端修复，`content.vanilla` `8f1bb1eb…`；此前 2026-11-05 18:10 上线 Agent 席位 + P2–P4，build `e8c7dc8230b0`；再早 2026-11-05 00:27 build `579ca44d65b0`）。以 `/healthz` 的 `build` 为准（`BUILD_INPUTS` = `public/index.html` + `public/js` + `public/css` + `server/sim` + `shared` + `data` 的 size+mtime，**不含 `docs/`**；`build` 在进程内缓存，**只上传不重启会停在旧值** —— 两者不等就是还跑着旧代码，见 `docs/AI-WORKFLOW.md`） |
| 2026-11-07 12:31 界面 / 匹配 / 成就上线（含 agent 服务端修复，已重启） | 客户端：选策略页（本局信息移入顶栏胶囊、详情面板、SELECTED 角标）、成就弹窗表盘复用统计页 `TitleHexagon`、匹配搜索页（搜寻中 / 扫描小机器人 / 停止搜寻 / 队列条与按钮同宽 + 查看返回）、按钮改「搜寻队友」、多人匹配仅原版；服务端：`a8c9a2965`（插件房间 agent 内容）、`7bf50eacf`（重刷默认同意 / infoReady / setupRevision / 乐队列表）。顺序：中继 `push-assets-relay` → 通知 4 人（`sign: d星空之下`）→ 备份 `/root/sp-backup-code-20261107-123009.tgz`（4.2 MB）→ 增量 `/root/sp-delta-20261107.tgz`（1.8 MB：`public/js`、`public/css`、`public/i18n`、`public/index.html` + 3 个 server 文件）→ 解包 `chown -R www:www` → `bash /root/restart.sh` → `/healthz` build **`3820c2321f13`** == 磁盘 `computeBuildTag()`（旧 `e8c7dc8230b0`）；公网 `183.66.27.19:20522` 同 build；抽查 `/js/screens/hub/lobby.js`（`function Scout`）、`/css/screens/hub.css`（`mm-scout` 11 处）、`/js/ui/titleHexagonView.js` 200、`i18n/en.json`（Find Teammates）；日志无报错，重启后已开新房。`test/ui` 1172（1160 通过 / 12 跳过 / 0 失败） || 2026-11-06 21:17 修整期特效修复（纯静态，未重启） | 观战/看队友阵地时，上一局的帧尾 `b.ev` 会落到准备看板：战斗与准备共用 `fieldId n:<playerId>`，棋子 uid 与战斗单位 id 同号，`['skill', id, 1]` 因此在修整期干员脚下留下**持续整个准备阶段的金色技能光环**（`status`/`deploy`/伤害帧同理）。修复：准备看板显式标记（自己的准备 + 侦察看板），**丢弃全部 `b.snap`/`b.ev`**，且不重放缓冲的战斗事件/快照。只改 `public/js/screens/game.js`（sha256 前 16 `cb2e572e44e8ee7b`）→ 通知 9 人 → 备份 `/root/sp-backup-static-20261106-211730.tgz` → 增量 41 KB 解包（**未重启**）→ 线上校验 `prepShownRef` 6 处、`early` 过滤 2 处、公共端口 `/js/screens/game.js` 为新内容、磁盘 sha 与本地一致；`/healthz` build 仍 `e8c7dc8230b0`（预期）。`test/ui` 1170（1158 通过 / 12 跳过 / 0 失败），含新增 `test/ui/prep-frames.test.js` |
| 2026-11-05 19:44 邀请 AI 弹窗改版（纯静态，未重启） | 玩家路径与开发路径分开：弹窗只给 token + 「**复制给 AI**」（复制一段可直接粘给 AI 的自然语言，说明服务器地址/座位/有效期；**不需要 API key**）；`tools/agent/llm.mjs` 的启动命令保留在**折叠的开发者块**里，只在 `localhost` 或 `?dev=1` 时渲染。改动 4 个运行文件（`public/js/screens/room.js`、`public/css/screens/room.css`、`public/i18n/en.json`、`docs/AGENT-SEATS.md`）→ 通知 10 人 → 备份 `/root/sp-backup-static-20261105-194426.tgz` → 增量 81 KB 解包（**未重启**，`public/**` 静态生效）→ 线上校验 `room.js` 含 `copyText(agentInviteMessage)`/`has('dev')`、`room.css` 含 `agent-invite__dev`、`en.json` 含 `Copy for your AI`、公共端口 `/js/screens/room.js` 与 `/css/screens/room.css` 均为新内容。因为没重启，`/healthz` 的 `build` 仍是 `e8c7dc8230b0`（预期，不代表旧代码）。UI 测试 1168（1156 通过 / 12 跳过 / 0 失败） |
| 2026-11-05 18:10 AI 席位（Agent Seat）上线 | **邀请 AI 入座**：任意真人玩家给 bot 座位发一次性邀请（`room.agentInvite`/`agent.claim`），agent 通过普通 WS 会话接管，`Match.takeOver` 保留棋盘/资金/装备；**规则 B**：邀请者离开立即交还、掉线 30 秒交还；**主人教练**（`agent.coach`/`agent.directive`）；**规则索引 + 按需检索**、角色/聊天/表情 briefing、棋子/乐队公开元数据、底层 bot 打法参考；**LLM 客户端** `tools/agent/llm.mjs`（OpenAI 兼容 + Anthropic，key 只在 agent 机器）；`SP_AGENT_SEATS=on`、`/healthz.agents`、`/admin`「AI 席位」页。通知两轮（更新前 4 人 / 完成 3 人）→ 备份 `/root/sp-backup-ai-20261105-180636.tgz`（846 MB，含 server/shared/public/docs/data）+ `/root/server.sh.bak-20261105-180636` → 中继已推 → 增量 37 文件 / 470 KB 解包 → 重启 → `/healthz` build `e8c7dc8230b0` == 磁盘、`content.vanilla` `8f1bb1eb…`、`agents.enabled=true`；线上烟测：建房→邀请→agent claim→座位 `agent:true/agentOwner` 成功；日志无 error/refused。全量本地 8843/8835/8（8 个均为既有本机数据/环境失败，与本次无关） |
| 2026-11-05 00:27 设计原语 + 手机批次上线 | ① **六个设计原语**（触发标记按种类、施法窗口、场 domain、离场快照、弹道记录、伤判守卫；`server/sim/**`）；② **手机**：`100vh`→`100dvh`、44px 点击区补齐、手机高画质用设备 DPR（自适应下限 0.8）、Hub ≤760 宽纵向堆叠；③ **公开房间座位头像**（`/online/api` 的 `seats[].avatar`，干员头像与上传图都显示）。代码增量 31 个文件（`git archive` 250 KB）；通知 7 人 → 备份 `/root/sp-backup-code-20261105-002705.tgz` → 解包 → 重启 → `/healthz` build `579ca44d65b0` == 磁盘、`content.vanilla` `784bd377…`；线上确认 `server/admin.js` 含 avatar、`rooms.js` 含 `avatarUrl(seat.avatar`、`host.js` 含 `qualityResolution`、`hub.css` 含 760 宽规则、`/admin/sandbox` 302；`/online/api` 座位带 `avatar`（游客未设置时省略）。全量 **8907 / 8869 / 0 / 38** |
| 2026-11-04 20:38 A/B 批上线 | **A 批**（#906 缇缇封护同比例改判 / #869 敌人起手朝向 / #902 同 id 道具两份都生效 / #903 【移动】清元素损伤 + 乌尔比安 S3 移动必定执行 / #904 持续施法只冻结行走、冷却从施法结束起算）+ **B4**（终局卖备战席、按 blackboard 估值买伤害道具）。代码增量 10 个文件（`server/sim/**` 7 + `public/js/render` 2 + `server/match/bot.js`），`git archive` 204 KB；通知 12 人 → 备份 `/root/sp-backup-code-20261104-203822.tgz` → 解包 → 重启 → `/healthz` build `ac459ba151ff` == 磁盘、`content.vanilla` `a6d91e96…`；`/js/render/units.js` 含 `_faceAttack`、`server/match/bot.js` 含 `faItemHunt`、`/admin/sandbox?token=…` 302 到 `dev/sandbox.html`。全量 **8894 / 8856 / 0 / 38**；golden：`94a242336`（A5）+ `29cd7327e`（B4） |
| 2026-11-01 19:45 上线批次 | ① **新 6★**：塔露拉 / 冻河 / 国度 / 丰川祥子（官方 kit + 官方 prefab 特效）；② **玻利瓦尔 10 人名册素材已上传但不上线**（刻俄柏 / 谬因 / 承曦格雷伊 / 羽毛笔 / 龙舌兰 / 佩德洛 / 杜宾 / 米格鲁 / 格雷伊 / 跃跃；chess 保持 `visible: false`，bond 插件、`faction-bolivar` 与 `faction-columbia` 均未启用 —— 见下行修正）；③ **引擎**：`battle.spawnWave` 簇火投射波（同波次共享命中 + 扫掠碰撞）、第一类 trigger-effect、`hold` 蓄力、Fever（`server/sim/battle/fever.js`，个人槽 / 22 s / 1–4 mid / 5+ full）；④ **官方 prefab 逐帧对齐**与标记状态光环 / 塔露拉站姿 / 丰川祥子 Fever 结束倒地；⑤ **插件系统**：官方 manifest 2 弃用，改自研 Keel（manifest 3），黑蛇 `plugin.keel.json` 已迁移。相对 `b67edb239` 增量 **1512 个文件 / 21.4 MB**（已排除 `plugins/bolivar/**`），删除 86 个旧文件；通知 14 人 → 备份 → 解包 → 删旧文件 → 重启 → 完成通知 4 人 → 更新日志补录 **0.4.76**（5 人）；`/healthz` `be02c122effb` → 修正后 `b49428e00de2` == 磁盘；新干员头像 / 立绘 / fx index / prefab / `/sim/battle/{fever,waves}.js` 全 200；`plugins/bolivar` 未上线 |
| 2026-11-01 20:12 上线后修正 | **玻利瓦尔 hold**：`tools/build-data.mjs` 新增 `HELD_FACTIONS = {bolivar, columbia}`（不再生成 `data/builtin/faction-bolivar.json`），`server/plugins/builtin.js` 去掉该 faction 行；生产删除该 patch 文件并重启。插件目录里不再出现 `faction-bolivar`（builtin 7 个），10 人名册保持隐藏；build `b49428e00de2`；更新日志 **0.4.76** 已写入并更正「玻利瓦尔未上线」 |
| 2026-11-01 21:19 clients-only | **服务端不再跑无头战斗**：`SP_CLIENTS_ONLY=1`（`Match.js` `clientsOnly`）让所有战场——含 AI 座位、掉线接管、天赋层战场——由房间内真人浏览器模拟（`b.start background`，每浏览器最多 4 个）；无真人执行者时 `finish { reason:'no-executor' }` 直接结束对局，不排队、不回退；该模式强制 `SP_VERIFY=off`。关掉开关即恢复服务端兜底并可重新开启校验。插件房由 `lobby` 把 `clientsOnly` 放进 Match opts（子进程读不到主进程 env），`bossRounds` 在 clientsOnly 下也不再服务端跑 BOSS。另启用房间插件 **400ms 防抖**（`SP_PLUGIN_DEBOUNCE_MS`）与 `SP_BOT_REHEARSAL=host`。提交 `4f089921e` + `c1da2c395`；全量 **8852 / 8814 / 0 / 38**；重启后 build 仍 `b49428e00de2`（`server/match` 不在 BUILD_INPUTS）；content-set worker 构建按 owner 决定延后 |
| 2026-11-01 内容集构建提速 | **房间插件切换不再按整份数据重算**：`applyPatches` / `expandRecords` / `reconcilePluginTokens` 改为 copy-on-write（只复制写到的表和到字段的路径），未变更的表保持冻结身份；`sameJson`（结构比较、共享子树短路）替代「两次 `canonicalJson` 再比字符串」，其中 4 套 i18n 语言包的全量序列化是每构建 ~270 ms 的固定开销；每个 base 缓存整表 canonical / 整文件 sha256，`potDownSites` 按表 `WeakMap` 记忆，`deepFreeze` 记住已冻结图。构建 move 到子进程（`contentBuilderChild.js`，`SP_CONTENT_BUILDER=1`，**开机即起**，插件扫描不进首次开关），Keel 内容快照补内容指纹（此前 `memoKey` 为 null，带 prts 类插件的房间每次应用都在主线程同步重建 0.4–1.3 s），`roomSets.prebuild` 按 `resolve` 的插件顺序预热。`lobby.setPlugins` 不再等固定防抖：**变化即开始构建、构建完即应用**（最新一次胜出，同一房间同时只跑一个构建），`SP_PLUGIN_DEBOUNCE_MS` 变为可选的合并窗口（0/未设 = 立即）。实测：vanilla 300→25 ms，5 插件 800→200 ms；单次开关「新组合」≈290 ms（子进程构建）、已建过的组合 **9 ms**、应用阶段 `contents.resolve` 0–1 ms；全量 **8852 / 8814 / 0 / 38**。提交 `237e4788a` · `9489089ed` 及其后继 机制与排障见 [`docs/PLUGIN-BUILD.md`](PLUGIN-BUILD.md)。 |
| 2026-11-01 内容集落盘缓存 | **开房间不再重算**：构建结果落盘到 `.cache/content-sets/`（`SP_CONTENT_CACHE=1`，子进程构建开启时默认开；`SP_CONTENT_CACHE_DIR` 可改路径）。键 = memo key + vanilla 身份（app / sim 代码 / data 文件哈希），所以代码或数据一变就不会命中旧集；一条记录只存该集自己服务的文件（变更的表，几 MB）和 manifest，载入时**先把 manifest 核对到 cs、再把每个字节核对到 manifest**，坏了就丢弃并回退到重新构建。开机 3 秒后把最近 4 条读回内存，所以**同一组合再次开房（含重启之后）只是读文件**。上限 48 条 / 256 MB，按最旧淘汰；`/healthz` 的 `content.sets` 仍只统计被房间持有的集。实测（9 插件含 prts）：冷构建 1079 ms → 重启后开房 **9 ms**，子进程 CPU 零增长。文件 `server/plugins/contentSetCache.js` + `contentSets.js` 接线；测试 `test/plugins/contentSetCache.test.js`（5 条：往返一致 / 篡改拒绝 / 身份换键 / recent / 上限淘汰） 机制与排障见 [`docs/PLUGIN-BUILD.md`](PLUGIN-BUILD.md)。 |
| 2026-11-02 00:20 上线 11-01 + 构建优化 | **生产从 10-29（`d7f1dfae2e06`）升到本机这份（11-01 批次 + 全部构建优化）**，build **`c474f4f7b85b`**，`content.vanilla` `4aa0d45c…`。方式：`git archive HEAD`（`6bb46083b`）的 `server shared data schemas tools public/js public/css public/i18n public/index.html package.json` = **6.26 MB**，解包覆盖部署目录，按 `git diff --diff-filter=D b67edb239..HEAD` 删掉 3 个旧文件（`server/plugins/trusted{Api,Entry,Runtime}.js`）。备份 `/root/sp-backup-20261102-002000.tgz`（30 MB，含 server/shared/data/schemas/tools/public 的代码面）+ 环境脚本 `/root/server.sh.bak-20261102`。环境改为 `SP_TRAINING=on` + **`SP_CONTENT_BUILDER=1`**，**删除了 `SP_PLUGIN_DEBOUNCE_MS=5000`**（插件切换改为构建完即应用）。插件侧：`prts-kaltsit` / `prts-source-code` 仍是 manifest 2，按 11-01 的「官方 manifest 2 弃用」用 `node tools/keel.mjs import <id> --write` + `check --strict` 迁到 Keel（`plugin.keel.json`），重启后 **10 个插件全部 loaded**（black-snake + 7 个阵营 + 2 个 prts），插件目录未随包上传。验证：`/healthz` 的 build == 磁盘 build、公开端口 200、重启后玩家立即建房并开打（3 个 match host 进程）、落盘缓存已写入 **18 条 / 48 MB**、重启后日志无 refused/uncaught；通知两轮（更新前 5 分钟 / 完成，各 5–6 人）。 |
| 2026-11-02 仓库拆分（gitee 只放代码） | gitee 免费项目上限 **1 GB**，而仓库 pack 已 **1020 MB**、`public/assets` 占 HEAD 的 **1166 MB**（local 424 / audio 318 / spine 243 / char 95 / ui 47）。`tools/push-gitee.mjs` 改为对 `gitee` 推送**代码快照历史**：每次发布生成一个去掉 `public/assets` 的提交（首次是根提交，之后逐次快进），实测 **2551 个文件 / 21 MB pack**；`github` 保持完整历史（代码 + 素材）。`--full-gitee` 可强制推全量。**已执行（2026-11-02）**：用 `--reset-gitee` 把旧项目的 `master` 强制替换为代码根提交 `d18ae0d8c`（2551 个文件、**0 个素材文件**，旧历史变为不可达），之后每次发布都在该快照上快进；同一 URL 继续使用，不必新建项目。文档同步：`AGENTS.md` §5、`docs/AI-WORKFLOW.md` (c)、`docs/OUR-FEATURES.md` §6、`docs/DEPLOY.md` 的克隆说明。 |
| 2026-11-02 20:57 小版本更新 | **公开房间数量**：`/online/api` 新增 `counts.rooms`（列表仍按 12/4 截断，徽标用真实数）；**公开房间目录**补 `原版 / MOD` 徽标；**罗德岛阵营**只保留凯尔希·思衡托与阿斯卡纶（12→4 条 chess、18→10 条羁绊补丁，其余 4 位保持隐藏且不归属任何阵营，`CUSTOM_FACTIONLESS`）；**prts-kaltsit** 策略卡头像按社区生成器风格重绘（无徽章、保留原图头部，`plugin.lock.json` 已重打包）。增量 9 个路径 / 307 KB；备份 `/root/sp-backup-20261102-205724.tgz`（101 MB，含 plugins）；重启后 build **`4df2edebdd92`** == 磁盘，`content.vanilla` 变为 `a2bb95fc…`（`data/builtin/faction-rhodes.json` 变了），`/online/api` 实测 `counts.rooms` 有值，日志无 refused/uncaught；通知两轮（更新前 / 完成，各 14 人）；中继已同步（实测 `/js/screens/rooms.js` 已含 `rooms-mod`）。提交 `e46f51a42` · `53b97d051` · `ace6b990d` · `cbaa1f5ff` |
| 2026-10-29 15:53 上线批次 | ① **0.3.3 AI 策略栈 + 外部 AI（sp-ai/1）+ LLM 适配器**（默认关闭，`SP_BOT_STRATEGY(_SEATS)` / `SP_EXTERNAL_AI_*` / `SP_LLM_*`；规则优先：知识包携带 `PLAYING.md` 摘要）；② **#729 攻击动画按模拟间隔**（`UnitInfo.atkInterval` + `['rate', id, seconds]`，显示上限 10 s）；③ **结城理 俄耳甫斯（S3 二段替身）治疗含自己**；④ **插件层**：主线 0.3.x `content` 插件默认兼容、`#874` 按类 512 MB / 200 MB 上限。相对 `ae49791767eb` 上传 **954 个跟踪文件 / 6.0 MB**（`server` `shared` `public/js` `public/css` `public/i18n` `data`，删 `public/js/ui/hub/dynIllust.js`）；通知 7 人 → 备份 → 解包 → 重启 → 校验 `build` 一致、`attackRate.js` 200、俄耳甫斯补丁在盘；中继已同步 |
| 2026-10-28 17:10 上线批次 | ① **召唤物时装**（#876 的思路、自研）：`tokens[*].skins[<主人皮肤>]` + `UnitInfo.ownerCharId` + `skinOf`，**51 召唤物 / 72 套**（8.7 MB，`local-skins-tokens`）；② **#800** 结算「下一步」按钮按官方按钮面裁切；③ **#786** 朝上开技能、背面骨架没有该技能动作则转正面。相对 `459576478` **25 个文件**（增量包 0.41 MB）+ 新美术 4.8 MB；通知 4 人 → 备份 → 解包 → 重启 → 完成通知 3 人 |
| 2026-10-27 22:56 上线批次 | ① **技能音效补全**：从本地 CN 客户端抽出 **331 条**技能/攻击音效（`tools/local-extract/sfx.py`），含烛煌 S3 这类 `_s` 槽位；② **71 张新干员立绘**（`illust.py`，`data/assets.json` 的 `illust` 140 → 211）；③ **攻击收尾**：`MIN_ATTACK_TAIL = 0.15 s`，攻击窗口不再出现「一帧回 idle」；④ **内存优化**：content set 采纳后释放 builder 副本（`releaseContentSet`）、`MAX_KEPT` 12 → 6、`MAX_HOSTS` 6、`npm start` 加 `--max-old-space-size=512`。相对 `d62b97ad1` 共 **6 个提交 / 423 个文件**（增量包 9.07 MB / 0 删除） |
| 2026-10-27 17:02 上线批次 | ① **核心皮肤修复**：`tools/skins.mjs build` 把 `plugin.lock.json` 的动画片段写回 catalogue（缺 `anims` 时 `validSpine` 判无效、房间回退默认模型）；② **主线 0.3.2 战斗修正批 A 12 项**（#720 / #869 / #789 / #749 / #839 / #845 / #851 / #803 / #846 / #847 / #31 / #861）+ 对应 golden；③ 魔王「微尘」环绕光环（#576，纯显示）。相对上次部署 `fce35d298` 共 **34 个提交 / 63 个文件**（增量包 1.07 MB） |
| 2026-10-26 上线批次 | ① **插件组合上限** `4 → 12 → 128`（`plugins/config.json` 的 `limits.maxSets: 128`，策略天花板从 0–64 放到 0–128；代码默认 `DEFAULT_MAX_SETS = 32`、空闲缓存 `MAX_KEPT = 12`）—— 之前 4 个就是玩家看到的「插件已达上限」；② 房间加载插件卡顿：内容集文件校验改用浏览器原生 `crypto.subtle.digest`，纯 JS SHA-256 仅作回退；③ `server/speed.js` 的 `readOrigins` 按**位置**把第一个源标为「中继」（域名中继不再被误判为镜像）；④ 主界面模式选择三张卡改用官方纹理（`btn_single/btn_team/btn_match`）；⑤ 按键音关闭 |
| git store | **台式机** = `_merge-scratch`（分支 `prts-plugin`，HEAD 见 `git log`），开发树 `D:\DOTK\Stronghold-Protocol` 已镜像；以 `github/master` 的 `git log` 为准（本表不再钉死哈希） |
| 远程同步 | **三处角色不同，别当成互为镜像**：① `github` = **完整历史**的主仓库；② `gitee` = **只推代码快照**（1 GB 上限；历史是自己生成的 `code-only mirror` 快照，**不是** master 的镜像，永不 force、也不要把它的历史并回 master）；③ **资源中继** `/srv/sp.git` 只服务 `public/`（**推即部署**），发布顺序：中继 → github（→ gitee 快照）。GitHub 直连靠 Steam++（hosts 指向 `127.0.0.1`），Git 需 `http.schannelCheckRevoke=false`（本仓库 local config）；本机 `sp-relay-deploy` 公钥已在中继机。游戏服仍只开 root 密码认证，密码由 owner 持有、不入库 |
| 全量测试 | 以最近一次 `npm test` 的输出为准（**不在文档里写死数字**；`npm run test:fast` 是 ≤2 分钟的本地档）。`npm test` 固定 `--test-concurrency=4`（理由见 `AI-AGENT.md` §6）。注：`test/plugins/visualSet.test.js` 的「压缩缓存 ctime」用例在 Windows 上**偶发**失败（时间戳粒度，与代码无关） |
| 其它闸门 | `npm run lint`（0 error，**warning 预算 203，只降不升**）✓；`typecheck` ✓；`i18n check en --strict` **100%** ✓；`build-data --offline` 不改 `data/`（2 条既有 warning）✓；docs 守卫 **35/35** ✓；kit 覆盖 **283/283** 技能、**112/112** 棋子 ✓；`check:imports` 3 条既有 `sim-node` 边界记录 |
| 本机环境 | Node **v24.19.0**（线上是 v26.10.0）；**系统 `python` 已是 3.12.10**（2026-10-28 升级：旧的 `C:\Program Files\python` 3.8.6 已从机器 PATH 移除、文件保留；`paramiko 5.1.0` / `UnityPy 1.25.4` 已装）；GitHub 经 Steam++（hosts → `127.0.0.1`），Git 需 `http.schannelCheckRevoke=false`；官方数据 CDN 需要代理 |
| 本地服务 | `npm start`（= `node --max-old-space-size=512 server/index.js`，2026-10-27 起；直接 `node server/index.js` 不设上限）于 `:3000`（`/healthz` 正常；`build` 为本地源码哈希，非线上 build）；`data/local-assets.json`（per-machine）现有 **42 个 spine 组**（2026-11-07 点数；§48 当时补回 41 个，之后又加了一组），`data/local-fx.json` 正常分发 |
| 线上新增内容 | 插件 **已安装 14 个 / 非官方内容插件 10 个 loaded**（2026-11-07 `/admin/api/plugins/stats`；含 `prts-kaltsit:loaded`，未改 `plugins/config.json` 默认列表）；主界面音乐 **218** 条（`var/music`，351 个文件）；内置音乐 24 条；剧情背景 **54** 张；DB schema **v6**；`var/avatars` 已创建 |

## 4. 线上

| 项 | 值 |
|---|---|
| 地址 | **https://strongholdprotocolcsym.top:10785/**（官方 HTTPS；NAT：内网 3000 → 外网 20522；旧的 `http://183.66.27.19:20522` 仍可访问，但会收到“改用官方地址”的普通通知） |
| 版本 | `app 0.4.0`；**已上线进程的 build `9095519f82f1`**（2026-11-21 12:31 重启，由 `/healthz` 实测且 == 磁盘 `computeBuildTag()`：11-19/11-20 积压的 23 个提交 + 闸门修复；本次备份 `/root/sp-backup-code-20261121-122838.tgz`（1.1 GB）。此前 11-10 19:49 重启：插件目录描述 / 作者修复，备份 `/root/sp-backup-plugin-20261110-194838.tgz`。此前 **11-10 00:10 纯静态**（阶级标官方贴图，备份 `/root/sp-backup-ui-20261110-001004.tgz`）、**11-07 22:23 纯静态**（全干员音效 + 莫斯提马 S2，备份 `/root/sp-backup-code-20261107-222333.tgz`）、**11-07 12:31 重启** build `3820c2321f13`（备份 `/root/sp-backup-code-20261107-123009.tgz`）；Agent 席位已开启）；以 `/healthz` 的 `build` 为准（`BUILD_INPUTS` = `public/index.html` + `public/js` + `public/css` + `server/sim` + `shared` + `data` 的 size+mtime，**不含 `docs/`**；`build` 在进程内缓存，**只上传不重启会停在旧值** —— 两者不等就是还跑着旧代码，见 `docs/AI-WORKFLOW.md`） |
| 主机 | RainYun Debian KVM；SSH `root@183.66.27.19 -p 45217` |
| 面板 | 宝塔 `https://183.66.27.19:32467/rainy`（用户 `rainyun`） |
| 项目 | `/www/wwwroot/Stronghold-Protocol`，跑在 `www` 用户，`npm run start` |
| **资源中转** | **https://relay.strongholdprotocolcsym.top:56148**（宿迁云 KVM · Debian 12 · 4 GB RAM / 30 GB；ssh `-p 57435`，NAT 映射；**2026-10-26 从旧阿里云北京机 `123.57.150.185` 迁来**）：宝塔 nginx 服务 `/srv/sp/public`，裸仓库 `/srv/sp.git` + `post-receive` 钩子（**推即部署**，钩子同时安装 `tools/relay/sp-relay.nginx.conf` 到 `/www/server/panel/vhost/nginx/sp-relay.conf` 并 `nginx -t` 通过才 reload）。发布顺序：**先** `node tools/push-assets-relay.mjs`，**再** gitee/github。资源加载链：中转机 → GitHub 及其镜像 → 游戏服务器兜底。**缓存头（2026-10-15）**：带内容哈希的 URL（`~<hash>` 路径、客户端镜像前缀写出的 `?h=`）一年 `immutable`，普通路径与无扩展名路由（`/media`、`/scene`、`/clip`）一周（`map $arg_h`）——常客不再每周重下 135 MB 美术。接入与运维见 [`docs/ASSETS.md`](ASSETS.md)「The relay」 |
| **客户端缓存** | `public/index.html`、`public/js/**`、`public/css/**` 统一 `Cache-Control: no-store`（2026-10-23 起），保证部署后打开页面拿到新代码；`public/assets`、`public/fonts`、`public/vendor` 继续长期缓存。不要再给应用 JS/CSS 加 `?v=` 的 immutable 缓存。 |
| 管理页 | `/admin?token=<var/admin-token.txt>`（令牌 + 30 天 cookie）；公开只读 `/online/api` |
| 进程管理 | 宝塔「Node项目」脚本 `/www/server/nodejs/vhost/scripts/server.sh`（`setsid` 启动）；日志 `/www/wwwlogs/nodejs/server.log` |
| **域名 / 备案** | **官方 HTTPS 地址 `https://strongholdprotocolcsym.top:10785/` 已启用**（ICP **浙ICP备2026085059号-1**）；旧的 `http://183.66.27.19:20522` 仍可访问，但非官方地址会被提醒改用官方地址。域名/证书/HTTPS 的完整步骤保留在下面一行。 |
| **HTTPS / SW（2026-10-27 已完成）** | ① 域名 A 记录指向生产机；② 证书 + 反代 HTTPS 已启用；③ **中继也已 HTTPS**（`https://relay.strongholdprotocolcsym.top:56148`，Let's Encrypt / DNS-01），`public/asset-mirrors.json` 的第一个源就是它 —— HTTPS 页面不允许明文 `http://` 子资源（mixed content），旧的 `http://123.57.150.185` 会被浏览器拦掉；④ SW 现已在官方地址注册，`设置 → 美术资源缓存` 生效，用 `node tools/check-delivery.mjs --live` 核对 |
| **公安联网备案（2026-10-14 放弃）** | 已在「全国互联网安全管理服务平台」提交过（主体 马赛 + 网站 我的接口，曾处于待审核），随 owner「彻底不办备案」的决定一并放弃；数据码属敏感凭据、**不进仓库**。将来若重启备案，需要：域名 + 可访问的 HTTPS 站点 + 页脚公示号 |
| **备用 / 测试机（阿里云 ECS）** | **`121.43.140.85`**（华东1 杭州 · 2 vCPU / 2 GiB / 40 GiB **3 Mbps** · Alibaba Cloud Linux 3 + 宝塔面板）。2026-10-14 部署完成：代码 `/www/wwwroot/Stronghold-Protocol`（gitee 浅克隆，`git fetch --depth 1 origin master && git reset --hard origin/master` 更新）、Node `/www/server/nodejs/v26.10.0`、**systemd 服务 `stronghold`**（`User=www`、开机自启、崩溃自重启、日志 `/var/log/stronghold.log`）、监听 `:3000`；**本机 admin token 与旧机不同**（`var/admin-token.txt`）。**定位：备用 / 测试机，不承担生产** —— owner 2026-10-14 决定**不做域名与 HTTPS**（本地缓存 + 中继那套在纯 HTTP 下已够用），生产仍留在雨云那台（上行 20 Mbps，比本机 3 Mbps 更适合对外）。阿里云**安全组未放行 80/443/3000**，外部只能经临时隧道看（`cftunnel` 服务，quick-tunnel 地址随机、重启会变；`systemctl stop cftunnel` 即可撤）。上面的「域名与 HTTPS」步骤保留备用 |

**部署流程（当前做法）**
1. 本地 `node --test` 全绿；
2. 打包（不带超大 / 本机文件）：
   ```
   tar -czf sp-full.tgz --exclude=./.git --exclude=./node_modules --exclude=./public/assets --exclude=./public/vendor \
     --exclude=./public/fonts --exclude=./.cache --exclude=./var --exclude=./logs \
     --exclude=./test/e2e/out --exclude=./data/local-assets.json .
   ```
   ⚠️ **笔记本（单树）必须加 `--exclude=./.git`**：单树检出的 `.git` 里打包着美术资源，约 **700 MB**，
   漏掉这一项会打出 **705 MB** 的包（正常约 12 MB）。桌面机的开发树没有 `.git`，所以原命令没写它。
3. `scp` 到 `/root/sp-full.tgz`；服务器解包 → `chown -R www:www .` → 目录 755 / 文件 644；
   ⚠️ **2026-10-27 实测**：盒上的 `tar` 不认 `--owner=www --group=www`（解出来仍是 `root:root`、文件 664）——
   增量解包后要按包内清单 `chown www:www "$p"`，再按 `[ -d ]` 分 755 / 644，然后才重启。
4. 停旧进程（按 `ss -ltnp` 里 `:3000` 的 pid，`kill -TERM`）→
   `su -s /bin/bash www -c 'setsid /www/server/nodejs/vhost/scripts/server.sh'`；
5. `curl http://127.0.0.1:3000/healthz` + 外网 `/healthz` 验证；
   ⚠️ **确认进程真的换成了新代码**：盒上
   `node -e "import('/www/wwwroot/Stronghold-Protocol/server/http/buildTag.js').then(m=>console.log(m.computeBuildTag()))"`
   的结果必须**等于** `/healthz` 的 `build`。`buildTag()` 在进程内**缓存**（`server/http/buildTag.js`），
   所以**只上传、不重启**的部署会让进程继续按旧代码跑、`build` 也停在旧值 —— **两者不等就是"跑着旧代码"**，
   重启即可。（2026-10-15 实测：进程 10-14 12:12 启动、盒上文件 10-15 00:30 被换，`build` 停在 `eb29e3ee0a28`
   而磁盘已是 `47c37209549a`；重启后一致。）

> **先推通知、再上传 / 重启**：发布前先在 `/admin` 的「通知」面板推一条告示（署名 `d星空之下`），说清更新内容、大约多久、请刷新。**没有 owner 明确许可，不要部署**（默认「先不上线」）。
> **客户端改完刷新即可**（`/js`、`/css` 是 `no-store`，图片、字体和 `/vendor` 仍长缓存；build 变了开着的老页面会自动重载）。
> ⚠️ **`SP_VERIFY=sample` 只在 Windows 的 `server-start.cmd` 里设**，Linux 上没设 → 线上**服务端抽检复算 = off**。
> ⚠️ 打包必须用 git blob（`git show`）**按字节**落盘：PowerShell 的 `Set-Content -Encoding utf8` 会加 **BOM**，`i18n/*.json` 直接解析失败。

### 最近部署（倒序）

> 完整日志（含旧批次的验证细节）在 [`DEPLOYS.md`](DEPLOYS.md)；这里只保留最近 5 条。

| 时间 | 代码 | build | 更新日志 | 要点 |
|---|---|---|---|---|
| **2026-11-21 12:31** | `9b0e4ac50` | **`9095519f82f1`**（重启） | —（未发更新日志） | **11-19/11-20 积压批次 + 闸门修复**：23 个已推提交（规程 boss/敌人/干员按 PRTS 修正 + act3 golden 重算、主题包（zip 导入 / 配色图片槽 / 标题 Spine / 官方语音）、showtag 数值、规程 MAP09 隐匿地格特效、文档）+ 闸门修复（`shared/animRoles.js` JSDoc、en 8 条文案、`allyMark` 视觉、古雕伥模型改归 `spine/enemy`（新增 `TOKEN_ENEMY_SPINES`，本地分组 174）、铳/冻河 3 个用例按 PRTS 更新）。**无素材变更**：`public/assets`、`fonts`、`vendor` 本批零 diff，中继已推到 `9b0e4ac50`。通知（`d星空之下`；更新前一条、推迟更正一条、重启前再一条，`sent:2`）→ 备份 `/root/sp-backup-code-20261121-122838.tgz`（1.1 GB）→ 增量 **40 文件 / 535 KB**（`git archive 7d05e7167..9b0e4ac50`，排除 test/tools，无删除）→ 解包 `chown www:www` → `/root/restart.sh`（TERM pid 279135 → 新 pid 301348）→ `/healthz` build `9095519f82f1` == 磁盘 `computeBuildTag()`，公网 `https://strongholdprotocolcsym.top:10785` 同 build；`/js/themePacks.js`、`/js/ui/showTags.js`、`/js/zip.js`、`/js/render/fx/kinds.js`、`/i18n/en.json`、`/shared/themePack.js` 全 200；重启后日志无 uncaught/error，Keel 10 插件 loaded；重启时 2 局在打（已提前通知，`matches` 归零）。中继 / GitHub `master` = `9b0e4ac50`，Gitee 代码快照 `c6b407540a` |
| **2026-11-19 01:13** | `5c738f19a` | **`9c6bd500aa28`**（重启） | —（未发更新日志） | **大厅版本切换 + 规程季界面**：顶栏官方版本切换（`ui/versionChip.js`）、规程季背景（`ui/regulationBackdrop.js`）、**规程开场动画**（`ui/regulationFilm.js`，自带 prefab 播放器）、大厅按版本加载数据整集（`content.js`：切规程后干员调配/报告/图鉴读到 310 条名册）；规程 8 名干员的本地客户端模型/头像/立绘 + fx 索引（5564 prefab）+ 寒檀冰锥 0.6 s / 冻河 S1·S2 绑定 / 后兽键名修复 / 两批 `FX_COVER`；act3 场景还原为仓库版。相对 `c11b446de` **1445 文件 / 32.4 MB**（1405 素材），删除 `public/js/ui/equipArea.js`（宿主已删）。通知（`d星空之下`，发送时 0 人在线）→ 30 s → 备份 `/root/sp-backup-code-20261119-011230.tgz`（325 MB，含 `skins/sets`）→ 增量解包 `chown www:www` → TERM `:3000`（pid 249034）→ `server.sh` 拉起 → `/healthz` build `9c6bd500aa28` == 磁盘 `9c6bd500aa28`，公网同 build；`/js/ui/versionChip.js`、`/js/ui/regulationFilm.js`、`/assets/local/spine/char/char_4163_rosesa/front/*.skel`、`/assets/local/fx/index.json`、`/data/versions/act3autochess-v3_1/chess.json` 全 200。中继 `master` = `5c738f19a`，GitHub `master` = `5c738f19a`，Gitee 代码快照 `a7305e9bd` |
| **2026-11-10 19:49** | `53b02b2` | **`811f6d51b5e7`**（重启） | — | **插件目录描述与作者修复**：`shared/plugins/manifest.js` 把 v2 的字符串描述包成语言映射（此前 `{...string}` 被展开成逐字符对象，**所有插件**的介绍都为空）；`server/plugins/builtin.js` 的内置阵营插件作者改为 **`d星空之下`** 并恢复中英双语描述。通知 1 人 → 备份 `/root/sp-backup-plugin-20261110-194838.tgz`（23 KB）→ 增量 23 KB → 解包 `chown www:www` → TERM `:3000`（pid 91761）→ `server.sh` 拉起 → `/healthz` build `811f6d51b5e7` == 磁盘；`/plugins/index.json` 校验 `faction-rhodes` 描述 `{zh,en}`、作者 `d星空之下`。**此前两批纯静态**：11-10 00:10 阶级标改官方 `chess_level_icon` 贴图（`7cc45d2`，备份 `sp-backup-ui-20261110-001004.tgz`）；11-07 22:23 全干员技能音效 + 莫斯提马 S2（`d290a8b`，备份 `sp-backup-code-20261107-222333.tgz`） |

历史上线记录（2026-10-20、2026-11-17 及更早）见 [`DEPLOYS.md`](DEPLOYS.md)。

## 5. 本项目相对主线的改动（速查）

- **账号**：内置 `node:sqlite` + scrypt；**代号 = 账号名**（2–12 字，大小写不敏感唯一）；**单账号单会话**（新登录踢旧 socket）；`auth.logout` 服务端解绑；游客可不登录直接进。
- **野排**：按难度分桶 / **5 分钟窗口**（`MM_WINDOW_MS`）/ 满 4 人立即开局 / 不足 **AI 补位**；**需登录**；取消 · 离开大厅 · 建房 · 进房 · 断线 · 过期**全路径退池**；**匹配中禁用创建房间**。
- **同盟**：建房可选**公开 / 不公开**；大厅「**公开同盟**」= 还在大厅有空位的房（点击**加入**）、「**正在模拟**」= 正在打的房（野排优先 → 有 AI 优先 → 人多优先，最多 4 个，点击**观战**）。
- **观战 + 夺舍 AI**：`room.spectate` / `room.takeOver { seat }` / `room.releaseSeat`；观战席在队伍列表下方；夺舍后可接管棋盘 · 资金 · 调配，可退出回观战席；**游玩者恒 ≤ 4**。**观战者不续命**：最后一名真人玩家离开 → 房间（含对局）立即销毁（§20.5）。
- **在线状态**：游客断线即离线；登录用户断线保留 **5 分钟**（`PRESENCE_GRACE_MS`）；大厅「在线 N」徽标 + 游戏内 `OnlineOverlay` + `/admin` 只读页。
- **大厅社区**（§36）：同一个 SQLite（schema v4/v5）上的三块——**更新日志**（首启从 `CHANGELOG.md` 导入一次；每次推送通知自动追加一条）、**bug提交**（标题 + 描述 + ≤4 图，按字节嗅探 png/jpeg/webp，限流 + 孤儿清理，管理端可筛选 / 排序 / 导出 / 放大）、**公开房间**（独立整屏 `screens/rooms.js`）。**玩家留言刻意不做**。
- **启动体验**：标题页**先渲染**（字体 / socket / 语言就绪即出），美术预载改为**后台预热** —— 延迟 800 ms 启动、上限 `PRELOAD_DEADLINE_MS` 20 s，取消后剩余按需加载（§42/§44；2026-10-27 起，不再是「进标题前预加载全部」）。`collectArtUrls(manifest,'all')` **2026-11-07 点数 2,553 张 / 139 MB**（本节落笔时约 1910 张 / 104 MB）。另有自托管背景视频（点击开声、无控件、标题出现即释放解码器）。
- **带宽治理**：`server/bootgate.js` **排队闸门**（同时只放一个客户端预加载；已缓存的访客不排队；断线 / 过期立即释放）。
- **8 名自造干员**（`tools/build-data.mjs` `CUSTOM_CHESS`；kit 在 `server/sim/content/kits/ops/`；决策记录见 [`MATCHMAKING.md`](MATCHMAKING.md) §23–§37）：阿斯卡纶 `ascln`、结城理 `makoto`、予愿安洁莉娜 `aglna2`、望 `wang`、澄闪 `gdglow`、娜仁图亚 `narant`、凯尔希·思衡托 `kalts2`、克莱门莎 `clemnt`（6★ 本源近卫）。
- **日语语音**：第二套语音树 `audio.voiceJp`；「设置 → 语音语言」切 中文 / 日本語（**默认日本語**，与界面语言无关）；选中语言逐条优先、缺则回退另一套；完整包带两套、精简包不带语音。
- **统计数据**：`public/js/ui/stats.js` + `screens/stats.js`；**已同步服务器**（schema v5 `match_stats`），登录绑账号、游客绑本机会话身份，按 owner 隔离，可跨设备查看；统计页优先读服务器、断网回退 `localStorage`；上限取主线 **2×**（2000 局 / 最新 60 局完整 / 每 owner 1.6M 字符）。
- **发布**：`node tools/push-gitee.mjs` 推 `HEAD` 到 `github` 主仓库 → `gitee` 国内镜像 → 分支 `master`（快进、绝不强推），再镜像回工作项目。主线仍是 `origin`。
- **AI 策略层（0.3.3 移植，fork 适配）**：`match.bot` / `match.botFor(ps)` 走策略注册表（`legacy` / `ioleta` / `adaptive` / `ioleta-adaptive` / `external`），默认 `legacy` 与原函数逐引用一致；`SP_BOT_STRATEGY`、`SP_BOT_STRATEGY_SEATS`（每座位）、`SP_EXTERNAL_AI_*`、`SP_LLM_*` 全部**默认关闭**。外部 AI（sp-ai/1）只拿本座位可见信息，意图走与人类相同的校验入口，超时/非法回复由内置 bot 接管。见 [`BOT-STRATEGIES.md`](BOT-STRATEGIES.md) · [`EXTERNAL-AI.md`](EXTERNAL-AI.md) · [`AI-STRATEGY.md`](AI-STRATEGY.md)。
- **攻击动画节奏（#729，2026-10-29）**：模拟器在出生信息里带 `UnitInfo.atkInterval`（`s.interval`，含 buff/技能/形态），并在它变化时发 `['rate', id, seconds]`；客户端按这个值给攻击剪辑定时。**有权威值时不再用实测间隔平滑**（fork 简化，上游保留 8%/25% 兜底），显示上限 **10 s**（上游 6 s）。纯显示：伤害、时序、经济零变化，golden 只多 `events.rate` 计数。见 [`SIM.md`](SIM.md) §9。

## 6. 环境开关 / 常量

| 项 | 值 | 位置 |
|---|---|---|
| `MM_WINDOW_MS` | `300000` | `shared/constants.js` |
| `AUTH_NAME_MAX` / `NAME_MAX_LEN` | `12` | `shared/constants.js` |
| `PRESENCE_GRACE_MS` | 5 分钟 | `shared/constants.js` |
| `LOBBY_DEFAULTS.bootSlots` / `bootHoldMs` | `1` / `180000` | `server/lobby.js` |
| `SP_VERIFY` | `sample`（**仅 Windows 启动脚本**） | `server-start.cmd` |
| 静态缓存 | `.html` / `.js` / `.mjs` / `.css` **`no-store`**（2026-10-23 起，保证部署后立刻拿到新代码）；其余静态媒体走 `LONG_CACHE` = **1 天**；带 `?v=` 或内容哈希的 URL **1 年 `immutable`** | `server/http/files.js`（`cacheControlFor`，`LONG_CACHE` / `IMMUTABLE_CACHE`） |
| 中继静态缓存 | 同游戏机口径：带内容哈希的 URL（`~<hash>` 路径 / `?h=` 查询）1 年 `immutable`，普通路径与 `/media`、`/scene`、`/clip` 路由 7 天（随推送由 relay 的 hook 安装并 `nginx -t`） | `tools/relay/sp-relay.nginx.conf` |
| 干员默认潜能 / 练度 | **`1` / 未精英化**（2026-10-15 owner 决定，官方对「未持有」干员的基准；数据仍在满潜构建，按 `potDown` 向下组合；可在「干员调配」里逐名调高。改动前是满潜 6 / 精英2 Lv.60） | `shared/potential.js`（`POTENTIAL_DEFAULT` / `CULTIVATE_DEFAULT`） |
| `SP_ASSET_RATE_KBPS` | `1200`（服务器兜底素材下载限速 ≈1.2 MB/s；0 关闭） | `server/http/files.js` |
| `SP_ASSET_REF` | 未设（**空串＝关闭来源层**：客户端直接走游戏机。不再用来钉 CDN 的 git ref —— ref 就写在 `public/asset-mirrors.json` 的 URL 里） | `server/assetindex.js` |
| `SP_ASSET_RELAY` | 未设（未设时取 `public/asset-mirrors.json` 里 `fullSources` 的第一个源；**已无写死的中继 IP**，配置里没有来源就是没有）——客户端**素材链的第一源**，也由 `/asset-index.json` 的 `sources` 交给 Service Worker | `server/assetindex.js` |
| `RELAY_MIN_BPS` / `MIRROR_MIN_BPS` | `0.4 MB/s` / `0.8 MB/s`（**按实测速度选源，中继仍是第一优先**：用**六张立绘并行**测总吞吐——先测中继，不达标才并行测其余；测量复用 2 分钟，`cacheMs: 0` 可强制每次重测。2026-10-27 由 1.2 / 0.5 调整：小样本会误杀实际大文件能跑 1.5–1.8 MB/s 的中继，也会把探测快但真实文件慢的镜像选上） | `public/js/assetMirror.js` |

## 7. 常用命令

```powershell
# 测试（在 store 里跑才有 .git；node --test 不接受末尾斜杠的目录参数）
cd D:\DOTK\_merge-scratch; node --test
# 本地起服务（工作项目 / Windows）
cd D:\DOTK\Stronghold-Protocol; .\server-start.cmd   # 或: $env:SP_VERIFY='sample'; node server/index.js
# 账号库
sqlite3 var/accounts.db                              # 表: accounts / sessions / match_stats ...
# 资源：本地客户端抽美术 + 抽语音；远程镜像走 gh-proxy
.venv-extract\Scripts\python.exe tools\local-extract\extract.py --game "<...\StreamingAssets\AB\Windows>"
.venv-extract\Scripts\python.exe tools\local-extract\extract-voice.py --ffmpeg "<ffmpeg.exe>"
node tools\fetch-assets.mjs --asset-source=mirror    # 直连被墙时用 gh-proxy 镜像
# 发布（owner 规定顺序）：① 资源中转机 ② github 主仓 + gitee 镜像
node tools/push-assets-relay.mjs                      # = npm run push:relay；推即部署到 relay.strongholdprotocolcsym.top:56148（103.205.254.40，ssh -p 57435）
node tools/push-gitee.mjs -m "本次改了什么"
# 两个常备检查
node tools/check-upstream.mjs                         # 主线有没有新提交 / 会冲突哪些文件 / 是否碰到 never-merge
node tools/check-delivery.mjs --live                  # 加载链顺序 + 缓存优先（浏览器自报 fromCache）
```

## 8. 备份 / 回滚

- **服务器**：`/root/sp-backup-*.tgz`（每次部署前打包 `server shared public docs [data]`）。回滚 = 解回项目 → 重新部署并重启。
- **本地**：`D:\DOTK\_backup-<日期>-<主题>\` / `_hotfix-<主题>\` / `_merge-<主题>\` 等一次性副本（历史上叫过 `_optim-backup-*`；`_merge-scratch` 是真源、`_upstream-dev` 是主线参考，**都不在此列**）。
- **git 回退点**：tag `backup/pre-3d-scenes`、`backup-pre-groupA`，分支 `backup/ours-pre-reconcile-20261013`（见 [`HANDOVER-2026-10.md`](HANDOVER-2026-10.md)）。

## 9. 已知问题 / 待办

**2026-11-04 手机端视觉优化（P0 已落地，见 [`MOBILE-UI.md`](MOBILE-UI.md)）**

- 已具备：安全区、触屏手势、≥44 px 命中区、画质/DPR 档、横屏提示、屏幕适配；对局内媒体查询较全。
- **P0 已完成（M0.1–M0.9）**：视口矩阵（最低 640×360）、`100vh`→`100dvh`（14 处清零）、
  `public/dev/mobile-audit.html`、`tools/mobile-audit.mjs`、安全区模拟、点击区白名单、`npm run check:mobile`、
  CI job `mobile-audit`；M1.3（Hub ≤760 纵向堆叠）也已落地。
- **剩余 P1**：房间/备战、结算、图鉴/指南/统计、设置/装备抽屉、对局 HUD 640×360 补漏、弹层/草稿/简报、真机抽查。
- 另：手机高画质改用设备 DPR、自适应降采样下限 0.8（干员不再模糊）。

**2026-10-27 音效与立绘：从国服客户端补齐（已改，未上线）**

- **症状**：部分干员（尤其新干员）技能期间没有对应音效 —— 烛煌 S3「众恶的焚场」（弹药类）只有开技能那声通用
  `b_char_atkboost`，技能期间的枪声/命中声一次不响。
- **原因**：客户端放技能期间攻击/命中音用的是清单里的 `audio.sfx.units[干员].attacks[技能槽]` / `hits[技能槽]`
  （`public/js/audio.js` 的 `unit()`），而发布的 `data/assets.json` 里**只有 1 个单位有 `attacks`、0 个有 `hits`**：
  生成器（`tools/assets/plan.mjs` 的 `pickModeAttacks/pickModeHits`）本来能给出 351 个，但对应 mp3 不在镜像里 →
  `fetch-assets` 把 leaf 丢掉了。烛煌 S3 的官方音是 `p_skill_hcnsrfrsr` / `p_atk_hcnsrfr_s` / `p_imp_hcnsrfr_s`。
- **改法**：新增 `tools/local-extract/sfx.py`（从 B 站国服客户端的 `audio/sound_beta_2/{player,enemy}` 抽 AudioClip，
  ffmpeg 转 96 kbps mp3）与 `tools/local-extract/illust.py`（`chararts/<charId>.ab` 的立绘精灵 → 3:5 卡面 WebP）；
  实抽 **331 个音效 + 71 张立绘**，再 `fetch-assets --offline --allow-shrink` + `tools/fetch-stats-assets.mjs` 重建清单。
  结果：**84 个干员有 `attacks`、57 个有 `hits`**（此前 1 / 0），`chars[].illust` 211 张；敌方仍有 **49 个音效**国服
  客户端也没有（敌方技能音，不影响干员）。详见 [`ASSETS.md`](ASSETS.md) 的「本地客户端来源」。
- **动画（未做）**：主人 2026-10-27 报告的「目标被打死后攻击动画直接回落、一卡一卡」还需要一个具体复现（哪个干员、
  普攻还是技能、目标是被别人打死还是走出范围）——现有 `_predictWindUp` 的预测起手在没等到 `atk` 时会走完 begin+loop
  再淡回（0.15 s 混合），与官方「动画走完才离开攻击状态」一致，所以症状可能来自别的路径（形态切换 / end clip）。

**2026-10-27 内存：插件内容集缓存（已改，未上线）**

- **症状**：线上主进程 17 人时 **1.03 GB**（部署后约 400 MB，一路涨到 1 GB 才平稳），另有 3 个比赛 host 子进程
  110–180 MB，整机 2.2 GB / 3.9 GB。
- **原因**：玩家每换一次插件组合就构建一份**内容集**（整份打过补丁的数据，≈16 MB 的 Buffers + ≈5 MB 堆上对象），
  而三处都在留：`contentSet.js` 构建器缓存 **32** 份、`contentSets.js` 的 `MAX_KEPT` **12** 份（房间不再用时仍留着
  服务 `/cs/` 下载）、`contentSetFiles` 另外**再复制**一份 body。日志实测本次重启 2 小时里有 **21 个不同组合**
  （一名玩家连续从 1 个插件加到 8 个），历史累计 210 个。
- **改法**（`docs/PLUGINS.md` §11 内存段）：构建器缓存 8 份，且 `contentSets` 接管后立刻 **`releaseContentSet`**
  丢掉构建器那份；`MAX_KEPT` 12 → **6**；`npm start` 加 `--max-old-space-size=512`；比赛 host 并发上限与
  `limits.maxSets` 解耦，改为 **`MAX_HOSTS = 6`**（此前 128，而每个 host 是独立进程）。
- **复现与实测**（同一套代码，40 个不同内容组合，`--expose-gc`）：RSS **855 → 520 MB**、堆 298 → 118 MB、
  ArrayBuffer 292 → 112 MB。`contentSetFiles` 的复制保留（防调用方改坏缓存，`test/plugins/contentSet.test.js` 断言）。
- **未做**：线上仍是旧代码，重启后才会生效（需发通知）。**（2026-10-27 22:56 那批重启后已生效，见 §3 的 `0.4.75` 行。）**

**2026-10-27 核心皮肤：服务器已迁移，本机已拉取；存储已清理**

- **服务器已迁移**：`/www/wwwroot/Stronghold-Protocol/skins/sets/` 有 `local-skins` + `local-skins-2` + `local-skins-tokens`
  （304 MB + 8.7 MB），catalogue 为 **3 套 / 175 干员 / 277 套干员外观 / 51 召唤物 / 72 套召唤物时装**
  （329 可穿戴 / 20 仅图片）；逐文件校验 **2616 个 `/skins/…` 文件，0 missing**。
  `plugins/config.json` 的 `default` 是 `[]`，旧的 `local-skins*` 只在 `plugins/_replaced`（已清理）——**皮肤已是核心，不是插件**。
- **本机已拉取**：同一套 `skins/sets`（304 MB）已从服务器取回，catalogue 换成服务器版本；`node tools/skins.mjs check`
  为 **0 missing**，本地 `/skins/catalogue.json` 与 `/skins/sets/…` 都返回 200。
- **根因已定位并修复（2026-10-27）**：“房间里不按全局皮肤设置显示”既不是资源缺失，也不是插件来源，更不是
  `room.skins` / `skinOf` 链路 —— 是 `tools/skins.mjs build` 只搬了 `overlay.json` 的路径，**没把旧插件
  `plugin.lock.json` 里的动画片段（`anims` / 时长 / events / hits / bounds）写进 catalogue**。`validSpine`
  （`public/js/assets.js`）要求 `anims`，缺了就直接回退干员默认模型，表现就是“只认默认皮肤/不认选择”。
  本机复现：同一房间、同一条 `room.skins`，catalogue 无 clips 时 `actor.entry.skel` 指向 `/assets/~…`；
  `node tools/skins.mjs build` 重建后指向 `/skins/sets/local-skins/…`，`anims.idle = "Idle"`，spine 正常绘制。
  `check` 现在把“有模型但没 clips”单独计数并以退出码 1 报错。**2026-10-27 17:02 已随整批上线**（重启后
  `/healthz` build `b8f6defd0d1b`），线上 catalogue 1643346 B、`anims=true`，`/skins/…` 的 skel/atlas/webp 全 200。
- 链路本身已核对无误（`room.skins` → 座位 / `PlayerState.skins` → `m.public.players[].skins` + `UnitInfo.skin` →
  `render/app.js skinOf`）。若再复现，需要具体：干员 / 皮肤键、自己还是队友、`settings.otherSkins`、房间是否
  modded、浏览器里 `/skins/sets/…` 的请求与 `m.public.players[].skins`。
- **2026-10-27 存储清理**：30 GB 盘 **21 GB → 11 GB（18 GB free，39%）**。删除旧备份（保留 `sp-backup-20261026-233231`、
  `sp-backup-admin-docs-20261023-122942`、最新的 `sp-backup-code`）、promo/录屏素材、旧素材包、`/.Recycle_bin`、旧
  `_replaced`（保留 2 份最新）、旧宝塔 panel 备份、286 MB 的 `server.log`（截断）、apt cache。活动皮肤、插件、`public/`、`var/` 未动。

- **2026-10-27 主线盘点（全部暂缓）**：`node tools/check-upstream.mjs` 基线 `488db49f1` → 上游 tip `f07b89650`（0.3.3），
  **1102 个提交未并**（0.3.2 1096 + 0.3.3 6）。完整台账重写进 [`UPSTREAM-DEV-TRIAGE.md`](UPSTREAM-DEV-TRIAGE.md)：批 A 剩
  #729 + 敌方攻击回合（14–16）；结算内核 series #798/#802/#844/#855（`eb0c807b5` 一批，**不可拆**）；版本系统；9 个 UI 项
  （#792 #678 #800 #811 #820 #610 #790 #595 #691）；0.3.3 的 6 项。**暂缓的原因不是逐项取舍，而是支线与主线已明显分叉**
  （评估见该文档 §0.1：自同一基线 943 vs 1102 个提交、上游 1 636 个改动文件里 **1 005 个我们也改过**、
  内存合并 **447 个冲突文件**、结算内核 `eb0c807b5` 一次 294 文件）。**owner 已于 2026-11-07 决定：冻结（选 A），主线仅作参考。**
  #786（开技能转正面）已逐条分析（8 名干员 / 13 套皮肤命中、`?? 1` 暂停坑、1 个提交约 1–1.5 h），**本次不并**，
  结论与摘法留在该文档 §6。

**2026-10-25 代码健康维护（未上线，store `prts-plugin`）**

- `typecheck` 从 30 个错修到 0：`jsconfig.json` 缺 `DOM` lib（`shared/origins.js` 的 `new URL()`）、`shared/plugins/*` 的 `isObj` 没有类型谓词、`PluginEntry` 少 `builtin`、`scriptLoad.js` 的默认 fetch 用展开参数。CI 的 tooling job 此前一直在红。
- 跑全量时发现的两处 CSS 兼容性回归（守卫测试本就禁止，`feat(profile)` 引入）：`components.css` 的 `.account-modal__card:has(.profile)` 改成 `--profile` 修饰类；`.seat__artbtn` 补 `-webkit-backdrop-filter` 孪生声明。
- 两处过期测试期望跟上新增的 `lobbyMusic` 设置（`test/ui/gameLogic.test.js`、`test/feedback7-voices.test.js`）。
- 补位语料：`00cb38d02`（内置阵营加强插件）重排内容池后，`coop2-NORMAL-26-coverage-standins` 不再出补位 —— 保留为 `coop2-NORMAL-26-standins`，覆盖场景改用种子 4（`6_03_a → char_610_acfend`，与种子 14 的 `3_05_a` 不同）；`test/golden/matches.json` 按 `--family matches --update` 重新生成，未手改。
- `npm test` 固定 `--test-concurrency=4`：本机 16 核时默认并行会互相抢核，10.4 min 且稳定 4–6 个超时假失败；限到 4 后 7.6 min、0 失败。
- 已清理：`test/ui/issue602-deploy-fold*.test.js` 两个孤儿副本（2026-10-17 回退 #602 时从 git 删掉、镜像不删未跟踪文件所以留在项目本体；跑的 10 项里 5 项失败于 `deployFoldsShop is not a function`。内容仍可从 `f29d0333c` 取回）。
- 未处理：`build-data` 的 2 条既有 warning（`DIY_EXCLUDED_TEAMS` 空配置、`act1autochess_m01` 舞台名丢失研究注解）。

**2026-10-23 上线记录（已部署）**

- 本地分支 `master`（原 `prts-plugin` 批次已快进合入）；PRTS 修复代码 HEAD `2f350258f`，文档提交另计。
- **2026-10-23 已上线（PRTS 修复）**：生产 `/www/wwwroot/Stronghold-Protocol` 重启后 `build = 50c63310f468`，`/healthz` 200；`/admin`、`/admin/docs`、`/admin/api/docs`、`/js/adminDocs.js` 均 200；4 个插件加载。
- 本次发布通知：版本 `0.4.69`，签名 `d星空之下`，在线 11 人收到；备份：`/root/sp-backup-prts-20261023-152924.tgz`。
- **2026-10-23 早先上线（管理员文档链）**：`build = 43ea86680ef5`；发布通知 `0.4.67`，备份：`/root/sp-backup-admin-docs-20261023-122942.tgz`。
- 本批已包含：管理员文档链、PRTS「创伤小组」修复、0.3.2 战斗结束待机 / 特效清理、冷启动与重连自动恢复、手机横屏作战统计、结算页 #745、bond timer #746；Wild Mane #782 与 0.3.1 VFX 已在更早提交中。
- 2026-10-23 当日本机全量：**8348 tests / 8307 pass / 1 known performance flake / 40 skipped**；性能测试单跑通过。（后续基线见上面 2026-10-25 维护记录。）
- **PRTS「创伤小组」修复（已上线）**：team grant 包括 AI 队友；拿到凯尔希的队友不再在战斗开始额外生成 Touch 的预备医疗，且把凯尔希移出预备医疗格后也不会恢复 Touch 的预备医疗；策略效果 / 图鉴图标改用插件自带的凯尔希图标（`band_x_prts_source_code_touch`），不再沿用 `icon_amedic`。回归测试见 `test/match/prts-engine.test.js` 与 `test/content/prts-source-code.test.js`。
- **AI 机器人训练（2026-10-23）**：`var/training.db` 共 **11,296** 行（最近采样 15:19），v2 之后新增 **2,155** 行；夜间 `04:30/05:30` 的 `--auto` 多次因有活跃对局被跳过，因此手动用 `tools/train-bot.mjs` 发布 **v3**。v3 回测：**27,727** 候选样本、1,906 回测样本、top-1 **56.45%**、平均 regret **22.59**（v2 为 55.87% / 26.88），门槛通过；旧模型备份 `/root/botPrior-v2-20261023-160015.json`，发布报告 `var/training/report-2026-10-23.json`。`botPrior.js` 在下一次机器人备战时热加载，因此发布后 `/healthz` 在热加载前仍会显示 v2；操作细节见 `docs/DEPLOY.md`。
- **仍未修：** `public/js/screens/settle.js` 仍保留旧占位 `UnofficialMark = () => null` / `isModdedRoom = () => false`。改变玩法插件的对局在结算页不显示「非官方」，且 `levelProgress.counted` 会被当成官方对局；详见 `PLUGIN-BACKLOG.md` P2-6。
- 充能层数已接入 `server/sim/snapshot.js` 的 `charges` / `chargeView`，不再是“只有技力、没有层数”的旧状态。
- 仍未完成：**trusted 原生插件的生产隔离**（现在只有 `server/plugins/trusted.js` 的白名单 / pin，没有容器级隔离）、**安装 CLI 的 Ed25519 校验**（CLI 目前只校验 SHA-256；签名只在商城上传侧校验，见 [`PLUGIN-SUPPLY-CHAIN.md`](PLUGIN-SUPPLY-CHAIN.md)）、**跨浏览器插件 E2E**（`test/e2e/` 下仍没有 plugin 套件）；**首屏素材带宽**见本节的待办。
- 旧记录（2026-10-20）如下，保留作对照：

**接手须知（2026-10-20 复核）**

- **全量测试用 `npm test`**（裸 `node --test` 会把 `test/fixtures/**/*.js` 也当测试）：
  - **台式机 store（本仓库，2026-10-20）**：**8194 项 / 8152 通过 / 0 失败 / 42 跳过**（`npm run ci` 六步全过；性能基线单跑 35/35）。
  - **笔记本（`masai` 单树，2026-10-16 夜，旧记录）**：**7081 / 7060 / 3 / 18**；3 个失败均为负载抖动（限速桶计时 + 重装 boss 性能阈值），单跑全绿。
  - 曾经的第 4 个失败 `test/render/token-wang-stone.test.js:48`（望的棋子模型）**已转绿**：那是该机 `data/local-assets.json`（per-machine）缺 `spine/token/*`，补回 41 个 spine 组即可；注意**服务端清单是 committed ∪ per-machine 的并集**，所以客户端其实一直能画官方棋子模型（详见 `docs/ASSETS.md`）。
  - **需要外网的门禁**：`check-delivery --live`（中继 / 镜像）与 `build-data --refresh`；台式机 store 的 `build-data --offline` 已通过（`data/` 零漂移）。
- **github 推送**：直连 `:443` 可能被重置；现走 Steam++（hosts → `127.0.0.1`）+ `http.schannelCheckRevoke=false`。旧的 `127.0.0.1:31181` 本机代理**已失效**（2026-11-02 推送时要显式绕过），不要再写进命令。gitee 与中转机不受影响。
- **中转机 root 密码** 曾用于开通，建议在阿里云面板重置（已装部署密钥 `~/.ssh/sp-deploy`，日常不需要密码）。
- **充能型技能的层数（2026-10-23 已修）**：`server/sim/snapshot.js` 的 `charges` / `chargeView` 已进入快照，客户端 `render/interp.js` 也读取；不再是“只有技力、没有层数”。
- **冷启动页面字节**（`public/js` + `data`，约 4–6 MB）仍由游戏机提供且不限速 —— 游戏机上目前唯一的带宽大头。

- [x] **特效收尾已上线**（15 个提交：官方特效还原度修正、望 S3 每次 3 枚跟子、文档梳理）：2026-10-17 00:31 重启，build `adea09d5e893`（§3 的 `0.4.31` 行）。见 [`docs/MATCHMAKING.md`](MATCHMAKING.md) §49。
- [ ] **`SP_VERIFY` 在 Linux 上没开**（线上不抽检战斗结果）。要开：在宝塔的 `server.sh` 加 `export SP_VERIFY=sample`（面板重建脚本会覆盖，注意）。
- [ ] **首屏带宽**：新访客仍要下 `scope=all` 的美术（**2026-11-07 点数 2,553 张 / 139 MB**，后台预热、不阻塞标题）+ 12 MB 视频。可选：降到 `ui` 集（同日 **2,128 张**）、或把 `public/assets` 迁 CDN / OSS。
- [ ] **观战席可见范围**：目前房间里所有人都能看到那个下拉；可改成「仅观战者可见」。
- [ ] **攻击前冲 / 浮空技能**（主线 v0.1.3 #61 / #23）已实现，**待实机验手感**。
- [ ] B 站宣传视频：见 §11 产物。
- [x] **CI 已接入**：`.github/workflows/ci.yml` 在 Ubuntu / Windows × Node 22 / 24 上跑 `npm ci`、`node --test` 和服务器冒烟测试。
- [x] **3D 战场的「高台」与配色已定案（2026-10-14）**：官方的「高台」抬升块（`theme.platforms`，用普通 `MeshStandardMaterial` 拿不到场景的烘焙光、渲染成扁平的白板）与装置台的 `slab` 材质（把 act1 各图的装置台染成沙色）**都已关闭 / 回退**，装置台统一用程序化板材质（owner 指定 act2autochess_m02 为正确样本）；另外只给 act2autochess_m03 加了主题线性增益 `theme.gain`（按官方截图校准）。见 [`docs/CONTENT-AUTHORING.md`](CONTENT-AUTHORING.md) §8.2 / §8.5，`test/render/board3d-scene.test.js` 钉住它。

## 10. 与主线的关系（仅参考）

- 主线：`https://github.com/sganggs/Stronghold-Protocol`，是本项目的代码与设计来源，已致谢。**owner 2026-11-07 决定：主线仅作参考，不再整支合并**；我们的代码、测试、数据与文档是唯一真相。
- 历史：合并过 **v0.1.3**、**feedback5 / v0.2.0**、**feedback6**、**feedback7 R22 / R23**，并于 **2026-10-14 整支合并 v0.2.6**（`488db49f`）。逐批记录见 [`docs/UPSTREAM-MERGES.md`](UPSTREAM-MERGES.md)；**「永不合并」清单**仍是其 §0。
- 上游有新改动时，只判断是否值得**按本分支架构自研移植**（不是 merge / cherry-pick）：写我们的测试、更新归属文档；`node tools/check-upstream.mjs` 仅作侦察参考，不是门禁。
- 当前分支：桌面 store 为 `prts-plugin`，笔记本单树为 `master`。冲突高发文件的历史清单（`server/lobby.js`、`server/net.js`、`server/match/Match.js`、`server/sim/*`、`shared/{constants,protocol}.js`、`public/js/{main,store,screens,render}`、`tools/build-data.mjs`）保留作参考；当前测试与门禁结果以 §3 为准。

## 10.1 已完成：插件栈整套迁移 / Worker 托管（`plugin-stack-tip`，2026-10-19 合入）

- **已合入 `ours`**（`2e37b1407`，由 gitee 拉取；分支 `plugin-stack-tip` 已作为祖先 `797481bf9` 并入）。里面是 tip 的整套插件栈：`server/plugins/**`、`shared/plugins/**`、`schemas/**`、`server/sim/content/dsl/**`、**studio**（`server/studio/**` + `shared/studio/**` + `public/studio/**`）、`public/js/render/vfx/plugin*`、`tools/plugin.mjs` + `tools/assets/official-tables.mjs`、`plugins/**`、`docs/PLUGIN-*`、`test/plugins/**` + `test/helpers/**`。
- **能力**：内容集（`cs`，`contentSets` 的 `get` / `dataBytes` / `scripts` / `offers` / `bounds`）、**match host（Worker 托管）**、W1–W5（主题变量 / 规则开关 / 新记录 / Forge 面板 / 特效借用）、Forge 真包导入、脚本沙箱（SES / `--permission`）、studio 战斗沙箱与 `/studio/` 工作台、`SP_TEST_MODE` 测试控制台、插件干员官方美术（发现 / 提取 / 本地合并）、`withModded` 统计开关。
- **本分支适配**（都保留）：插件 app 范围接受主线 0.3.x，但 content / script / trusted 仍严格；自定义干员 stand-in 跳过；8 个新插件拒绝码 + `ERR_TEXT`；官方 0.3.1 `op-*` 与自造干员共存（`diy.officialPool`）。
- **验收**（2026-10-19 本机拉取后实测）：`npm test` **8194 项 / 8151 通过 / 1 失败 / 42 跳过**，唯一失败是已知性能基线抖动（`test/sim/robustness.test.js` 单跑 **35/35**）；golden **20 + 11 + 129 场景全匹配**；`build-data --offline` 不改 `data/`；`/healthz` / `/plugins/index.json` / `/cs/` 全 200；文档门禁 34/34。
- **注意**：本机 `node_modules` 需 `npm install`（新增 `ses` 2.3.0）；`node --test` 裸跑会把 `test/fixtures/**/*.js` 当测试，统一用 `npm test`。
- **未做**：上线（默认「先不上线」，等 owner 明确许可）；0.3.1 / 0.3.2 的版本元数据不取（本分支保持 0.4.0）。

## 11. 产物

- 文档：本文件、[`docs/MATCHMAKING.md`](MATCHMAKING.md)（决策记录）、[`docs/HANDOVER.md`](HANDOVER.md)（已归档）、[`docs/QUERY-INDEX.md`](QUERY-INDEX.md)（查询索引）。
- 宣传片：脚本 / 成片**不进仓库**（B 站用法见 [`RELAY.md`](RELAY.md) 的公告文案）；本机旧的 `docs/promo/` 已不在，服务器上的 promo 素材也已在 2026-10-27 的存储清理里删除（§9）。
- 发布：GitHub 主仓库 + Gitee 国内镜像（见 §5 发布一条与 [`docs/AI-WORKFLOW.md`](AI-WORKFLOW.md)）。

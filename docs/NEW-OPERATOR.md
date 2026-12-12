# 新增干员流程（自造干员）

<!-- doc: role=reference status=current -->

> 本季的干员名册来自官方数据：`tools/build-data.mjs` 读 Kengxxiao 官方表生成 `data/*.json`。
> **不在官方赛季名册里的干员**（例如阿斯卡纶）走**自造干员**通道 —— 下面这套流程就是给「加一名干员」用的。
> 参考实现：阿斯卡纶（`docs/MATCHMAKING.md` §23），每一步都能照抄。
>
> 内容制作的全貌（盟约 / 策略 / 悬赏敌人、资料库 CODEX、验证清单与 gotchas）见
> [`docs/CONTENT-AUTHORING.md`](CONTENT-AUTHORING.md)；本文是其中「新干员」一节的详细版。

> **导航**：§0 先判断 · §1 准备官方数据 · §2 加 `CUSTOM_CHESS` 条目 · §3 战斗行为（kit） · §4 美术与语音 · §5 跑测试 + 修计数 · §6 上线 · §7 参考实现。相关：[`docs/QUERY-INDEX.md`](QUERY-INDEX.md)。

## 0. 先判断

1. `grep <charId> data/chess.json` —— 已经有了就收工。
2. 查官方表（`.cache/gamedata/excel/`）：
   - `activity_table.json → activity.AUTOCHESS_SEASON.act2autochess.charChessDataDict` = 本赛季名册；
   - `character_table.json` = 数值/技能/天赋/分支（`subProfessionId`）；
   - `uniequip_table.json` + `battle_equip_table.json` = 模组。
3. 在名册里但没生成 ⇒ 跑一次 `node tools/build-data.mjs`。
4. **不在名册里 ⇒ 走 §2 的自造通道。**

## 1. 准备官方数据（一次性）

官方表缓存在 `.cache/gamedata/`，构建时自动下载。国内直连被墙时用镜像（与资源同一个 gh-proxy）：

```powershell
$env:SP_GAMEDATA_BASE = 'https://gh-proxy.com/https://raw.githubusercontent.com/Kengxxiao/ArknightsGameData/master/zh_CN/gamedata/'
node tools/build-data.mjs
```

### 1.1 缓存早于新干员时：最小合并（不要整表刷新）

缓存是 **git-ignore** 的本机产物。若某张表早于新干员（例如 2026-10-09 的克莱门莎：本地
`character_table.json` / `skill_table.json` 都没有她，而线上 Kengxxiao 已更新），**优先「最小合并」**：
只把新干员的 `character_table` 行与她的 `skill_table` 行插进缓存，而不是 `--refresh` 整表重下 ——
整表重下会带上游对**既有干员**的平衡改动与 `sortIndex` 位移，可能让名册或 golden 多出与本任务无关的变化。

克莱门莎的最小合并（`CUSTOM_CHESS` 需要她出现在 `character_table` 里，`applyCustomChess` 找不到会 warn 并跳过）：

```js
// 用一份新鲜的官方表（SP_GAMEDATA_BASE 镜像下到临时文件）做来源
const ct = JSON.parse(fs.readFileSync('.cache/gamedata/excel/character_table.json', 'utf8'));
const st = JSON.parse(fs.readFileSync('.cache/gamedata/excel/skill_table.json', 'utf8'));
const fct = JSON.parse(fs.readFileSync('<fresh>/character_table.json', 'utf8'));
const fst = JSON.parse(fs.readFileSync('<fresh>/skill_table.json', 'utf8'));
ct['char_4231_clemnt'] = fct['char_4231_clemnt'];
for (const k of ['skchr_clemnt_1', 'skchr_clemnt_2', 'skchr_clemnt_3']) st[k] = fst[k];
fs.writeFileSync('.cache/gamedata/excel/character_table.json', JSON.stringify(ct));
fs.writeFileSync('.cache/gamedata/excel/skill_table.json', JSON.stringify(st));
```

- 需要合并的只有她**被 build-data 读到的**表：`character_table`（数值/技能/天赋，分支特性在 `description`）、
  `skill_table`（黑板书）。`uniequip_table`（若**有**模组才要）、`range_table`（技能 rangeId 若**是新**的）、
  `charword_table`（若要补语音槽）按同样方式只插她的行。克莱门莎：无模组、`4-1`/`3-2` 与
  `subProfDict.primguard` 缓存已有 → 只需上面两张表。
- **新克隆 / CI 无需此步**：缓存缺失时构建会下载**当前**上游表，已含新干员。
- 合并后 `node tools/build-data.mjs --offline`，核对名册**恰好 +1 名干员**（原数 +1；当前 `chess=306`；新增的自造干员默认在基础数据里是隐藏的，`visible` 不会因此增加）。

## 2. 在 `tools/build-data.mjs` 的 `CUSTOM_CHESS` 表里加一条

> **2026-10-24 起：自造干员是内置「阵营加强」插件的内容**（owner 决定，见 `docs/PLAYING.md` §11）。构建时
> `splitCustomShop()` 把 `CUSTOM_CHESS` 的商店形态在基础数据里标成 `visible: false`、从盟约成员列表里摘掉，并按
> `CUSTOM_FACTION_OF` 生成 `data/builtin/faction-<阵营>.json`；房主在房间的「插件 → 阵营加强」里打开该阵营后，这些
> 干员才以商店形态加入本房间。未开启时他们只保留官方**自选**形态（`CUSTOM_OFFICIAL_DIY` / `diy.officialPool`）。
> 因此新增一位自造干员时还要：在 `CUSTOM_FACTION_OF` 里写他的阵营、在 `CUSTOM_FACTIONS` 里确认该阵营存在，并重建数据。

`applyCustomChess()` 会在构建**之前**把这些记录并进官方赛季表，于是 `data/chess.json` / `bonds.json` /
`garrisons.json` 都自然生成（`data/` 仍是构建产物，`test/data/data.test.js` 的离线重建逐字节复现照常通过）。

```js
{
  charId: 'char_4132_ascln',                        // character_table 的 id
  baseId: 'chess_char_4132_ascln_a',                // 自定义 chessId（普通）
  goldenId: 'chess_char_4132_ascln_b',              // 自定义 chessId（精锐）
  tier: 3,                                          // 商店阶 1–6
  identifier: 900, shopLevelSortId: 99,             // 排序（取不冲突的大数即可）
  defaultSkillIndex: 2,                             // 默认技能位（3★ 起多为最高位）
  defaultUniEquipId: 'uniequip_002_ascln',          // 精锐默认模组；没有就写 null
  bonds: ['skillfulShip', 'deputShip'],             // 盟约 bondId（见 data/bonds.json）
  normal: { evolvePhase: 'PHASE_2', charLevel: 1,  skillLevel: 4, equipLevel: 0 },
  golden: { evolvePhase: 'PHASE_2', charLevel: 60, skillLevel: 7, equipLevel: 1 },
  garrison: {                                       // 特质（见 §3.1 / §3.2）
    desc: '【助力】【灵巧】每叠加3层，本干员防御力+1%',
    blackboard: [
      { key: 'key', valueStr: 'act1autochess_gar_eff_attrByBond' },
      { key: 'divide_num', value: 3 },
      { key: 'bond_id', valueStr: 'deputShip,skillfulShip' },
      { key: 'def', value: 0.01 },
    ],
  },
}
```

- `normal`/`golden` 的 `charLevel`/`skillLevel`：照**同阶现有干员**取（普通多为 E2L1 / 技能 4；精锐 E2L60 / 技能 7 / 模组 Lv1）；`evolvePhase` = `PHASE_0/1/2`。
- 精锐的盟约/属性类特性写 `eliteGarrison`（多个写 `eliteGarrisons`）。按当前自造干员规则，**效果数值取普通形态的 2 倍，触发条件不变**（例如 +1% → +2%；每 3 层仍是每 3 层）。价格、装备数量这类非盟约整备效果不翻倍，精锐沿用普通配置；不写 `eliteGarrison` 时精锐会沿用普通配置。
- 改完**重建**：`node tools/build-data.mjs`。
- 名册数量变了要同步**两处**：`tools/build-data.mjs` 里 `validateAll` 的 `expected N visible …`，
  以及测试里写死的计数（见 §5）。
- 商店形态的 chess 需要自己的 kit 键（`chess_char_<charId>-<codename>.js`，见 §3）；若这位干员同时是自选池
  6★（已有 `op-<codename>.js`），把它加进 `CUSTOM_OFFICIAL_DIY`，其召唤物的自选形态变体会由
  `buildDiyTokens` 生成、`buildTokens` 折进同一个 `tokens.json` 记录（不重复出现在 `backups.json`）。

## 3. 战斗行为

- **分支档案**（`server/sim/professions.js`）：行为由 `subProfessionId` 决定。
  伏击客 `stalker` = 范围群攻 + 50% 物理/法术闪避 + 嘲讽 -1；散射手、炮手、无畏者、领主… 都已实现。
  **先查有没有 —— 有就白送，不用写码**。
- **技能/天赋 kit**（`server/sim/content/kits/ops/<chessId>-<codename>.js`，一干员一文件；注册表 / 命名 / 契约见 `server/sim/content/kits/README.md`）：每个干员的技能是**手写**的，
  key = `baseId`，返回 `Kit`（规范见 `docs/SIM.md` §7.2 / §7.3；blackboard→spec 的通用映射见 §7.4）。
  没写会退化成 `content/generic.js` 的「照 blackboard 自动」版本，但 `node tools/kit-coverage.mjs --missing`
  会报未覆盖 —— **必须手写**。
  - 数字取 blackboard；只在文本里的值（「连续攻击两次」「至多3个」）用 `textNum(s.description, /…(.)…/, 默认)` 抓。
  - 引擎**没有**的机制就补引擎（§3.2），别硬凑。

### 3.1 复用现成的「每 N 层」特质（最省事）

`server/sim/content/garrisons/battle.js` 的 `READERS` 里有 4 个「读盟约层数」的处理器，最常用
**`act1autochess_gar_eff_attrByBond`**：
`floor(Σ(bbStr.bond_id 列的盟约层数) / bb.divide_num) × bb.{atk,max_hp,def,attack_speed,hp_recovery_per_sec,sp_recovery_per_sec}`。
garrison 里给 `bbStr.bond_id`（逗号分隔多个）即可，**不用写码**。

### 3.2 补引擎（示例：阿斯卡纶的两处）

- **命中率降低**（`-N% 物理/法术命中率`）：
  - `server/sim/units.js` 聚合 `hitRatePhys` / `hitRateArts`（`clamp(a(...),0,1)`）；
  - `server/sim/damage.js` 在闪避之后加一次**独立的**未命中判定（PRTS「闪避与命中率降低相互独立」），
    并触发同样的 `dodge` fx / 事件；
  - `server/sim/buffs.js` 的 `ADD_KEYS` 记一下（文档用）；
  - kit 里对范围内地面敌人周期性挂 `mods: { hitRatePhys, hitRateArts }`。
- **高台条件**（`周围四格有高台时…`）：`battle.grid.isLow(r, c)`（`tile.height === 'LOW'`）判高台
  （`!isLow` = 高台，与 `unit.ground` 同一套）。kit 用 `battle.every(0.5, …)` 每 0.5s 重算并挂/摘 buff
  （部署、换位、装置升降都会变）。
- **强制变地面**（`缚地`，把飞行敌人打下来）：`buffs.js` 的 `FLAG_KEYS` + 状态表加 `grounded`
  （`grounded: { flags: { grounded: true } }`），并让 `units.js` 的 `get isFlying()` **优先**判断它
  （`if (this.s.flags.grounded) return false;`）——目标立刻按地面单位参与选择/阻挡。kit 用 `applyStatus(e, 'grounded', …)`。
- **一个干员多条特质**：`CUSTOM_CHESS` 的 `garrisons: [{ id, desc, blackboard }, …]`（每条一个 effectKey）；
  只有一条时仍可写单数的 `garrison: {…}`。
- **被动的范围扩张**：若自造干员的某个**被动**技能文本含「攻击范围扩大」，`shared/loadoutRecord.js` 的
  `attackRangeGrid` 需要认它（否则卡面/落点轮盘与实际部署范围不一致）。现规则：`/被动效果：攻击范围扩大/`
  或 `skillType === 'PASSIVE' && /攻击范围扩大/`。

## 4. 美术与语音

1. `docs/research/07-assets.json` 的 `operators` 加条目：
   `name/rarity/profession/subProfessionId/nationId/chess[]` + `avatar{e0e1,e2}` / `portrait{e0e1,e2}` /
   `fullArt{e0e1,e2}` / `skills[{index,skillId,iconId,icon}]` / `battleSpine{front,back}` / `subProfessionIcon`。
   URL 与 `bytes` 来源（见 `docs/research/07-assets.md`）：头像立绘 `yuanyan3060/ArknightsGameResource`；
   战斗脊柱 `fexli/ArknightsResource`（`spine/<id>/<id>/Front|Back/<id>.skel|atlas|png`）；
   子职业图标 `ArknightsAssets/ArknightsAssets2`。**该文件是 1 空格缩进的 JSON、无尾换行**（解析→改→`JSON.stringify(o,null,1)` 写回即可逐字节一致）。
2. 下载：`$env:SP_ASSET_SOURCE='mirror'; node tools/fetch-assets.mjs`（写 `public/assets/**` + `data/assets.json`）。
3. 语音（**两棵树**）：`audio.voice`（中文）指 `public/assets/audio/voice/cn/<charId>/cn_<NNN>.mp3`，`audio.voiceJp`
   （日本語，默认「日本語」，「中文」/「日本語」由设置→语音语言切）指 `public/assets/audio/voice/jp/<charId>/cn_<NNN>.mp3`。
   本地客户端两个包都在：`…\sound_beta_2\voice`＝日配、`voice_cn`＝中配（**别交叉**——中配必须用 `voice_cn`，用 `voice` 会把日语写进中配树）。分别抽（**无需改清单**）：
   ```
   extract-voice.py --dub jp --only <charId> --voice-dir "…\sound_beta_2\voice" --ffmpeg <ffmpeg.exe>
   extract-voice.py --dub cn --only <charId> --voice-dir "…\sound_beta_2\voice_cn" --ffmpeg <ffmpeg.exe>
   ```
   `--ffmpeg` 必给 —— ffmpeg 不在 PATH 上。播放时**选中的语言优先，缺则逐条回退另一套**（中文⇒CN 否则 JP；
   日本語⇒JP 否则 CN，`public/js/audio.js voiceLine`），两套都没有才不出声，所以本地没有的（新干员）不影响上线。
4. **语音缺失（联动干员 / 本地客户端没有时）**：社区语音包（`ArknightsAssets2@voice`——CN 在 `voice_cn/`、JP 在 `voice/`；`isHarryh/Ark-Voice`）常常还没收录新干员，
   但 **PRTS 有**：
   ```
   https://torappu.prts.wiki/assets/audio/voice/<charId>/cn_<NNN>.mp3      # 文件名必须小写
   ```
   （`torappu.prts.wiki` = PRTS 的「Arknights Asset Storage」；`/assets/audio/voice/<charId>/` 下的才是真文件，
   大写 `CN_019.mp3` 会 404，其它路径会返回 SPA 的假 200。`<NNN>` 与槽位的对应见干员页
   `https://prts.wiki/w/<干员>/语音记录`——`data-voice-filename` + `data-place-type`；战斗槽固定是 019–032：
   行动出发 / 行动开始 / 选中×2 / 部署×2 / 作战中1–4 / 完成高难 / 3星 / 非3星 / 失败。）
   下到 `public/assets/audio/voice/cn/<charId>/cn_<NNN>.mp3`（日配同理放 `…/jp/`）后**重跑 `node tools/fetch-assets.mjs`**：
   清单按「本地文件存在」收录（不必能从上流下到）。注意译名页里「日文」字段为空 ⇒ 该干员没有日语语音。
5. 校验：`node tools/doctor.mjs`；测试见 `test/data/assets.test.js`、`test/ui/assetUrls.test.js`、`test/render/assets.test.js`。

## 5. 跑测试 + 修计数

```powershell
node --test
```

新干员会让「名册数量」类断言变化，逐个更新（都是写死的期望值）：

| 文件 | 改什么 |
|---|---|
| `tools/build-data.mjs` | `validateAll` 的 `expected N visible non-DIY chess` |
| `test/data/data.test.js` | `chess: N records, M visible …`、`Object.keys(chess).length`、`visible.length`、`perTier` |
| `test/ui/loadout.test.js` | 两处 `112`（`Object.keys(s).length` / `roster.length`）+ 用例标题 |
| `test/match/loadout.test.js` | `visible.length` |
| `test/match/pool.test.js` | `pool.entries.size`、`pool.entries.size + banned.length`、`p2.entries.size` |
| `test/sim/loadout.test.js` | `rep.summary.chess`、`rep.chess.length` |
| `test/content/kits_alt_tN.test.js` | `rep.summary.chess`（该阶） |

**跑绿之前不要部署。**

> 完整验证清单（数据重建逐字节、计数、kit coverage、i18n、golden 归属、eslint / 全量测试、资料库）见
> [`docs/CONTENT-AUTHORING.md`](CONTENT-AUTHORING.md) §5。

## 6. 上线

1. 部署改动的源码/数据（`data/*.json`、`server/**`、`tools/**`、`docs/**`）+ 新资源。
   - ⚠️ **静态资源要按「整类目录」上传，不要只挑几个文件**：`public/assets/skill/`（**技能图标**）、
     `public/assets/char/avatar|portrait/`、`public/assets/spine/op/<charId>/`、`public/assets/prof/sub/`、
     `public/assets/audio/sfx/player/`、`public/assets/audio/voice/`。漏传的典型症状：详情页技能行只剩
     `S1/S2/S3` 文字（缺技能图标）、立绘空白、音效静音。
   - 一次到位的做法：`tar -czf` 时直接带上 `data server public/js public/assets/...` 需要的目录，或整树同步（`fullsync`）。
2. **重启服务**：`server/**` 改了必须重启；只改 `public/**`（前端）不用。
3. 校验：`curl -s /data/chess.json | grep <baseId>`、新资源各一条 HTTP 200。
4. 提交到本检出的当前分支（本地 `prts-plugin`，跟踪 `github/master`；笔记本是 `master`），
   并在 `docs/MATCHMAKING.md` 记一节。
5. 客户端 **Ctrl+Shift+R**（SPA 会缓存旧的 JS/CSS）。

## 7. 参考实现

**阿斯卡纶**（`docs/MATCHMAKING.md` §23）= `CUSTOM_CHESS` 一条 + `kits/ops/chess_char_4132_ascln-ascln.js` 一个 kit + `07-assets.json` 一条
+ 日语语音抽取 + 计数更新 + 两处引擎补充（命中率降低 / 高台条件）。照抄改字段即可。

**克莱门莎**（`docs/MATCHMAKING.md` §37，2026-10-09）= `CUSTOM_CHESS` 一条（tier 6 / 阿戈尔·不屈·协防干员 / `act1autochess_gar_eff_attrByBond`）+ `kits/ops/chess_char_4231_clemnt-clemnt.js` 一个 kit（S1/S2/S3 + 两天赋）+ `professions.js` 新增 `primguard` 分支 + **三处引擎补充**（`banish` / `banishGroup`、`disarmForce`、漩涡）+ `07-assets.json` 一条 + 语音（客户端无 → PRTS CN）+ 本地 fx 抽取 + 计数 / golden 更新。她的缓存是**最小合并**（§1.1），因为上线当日本地缓存还没有她。

**莫菲丝**（规程 V3_1_1，2026-12-02）= 版本级自选示例：她是 V3_1_1 `backups.json` `diy.ownedPool` 的六星，但不在默认 `data/backups.json`，因此 **不是 `CUSTOM_CHESS`**，而是 `kits/ops/ver-morphs.js` + `VERSION_KIT_FILES`；`KITTED_CHARS` 也包含 `VERSION_KITS`，自有版本池列出她时客户端才会显示，默认盟约不变。kit 覆盖塑灵术师特性、卡尔顿召唤/堆叠/重生、碰碰撞圆舞曲、S1/S2/S3（含噩梦与伤害转移）；`buff.js` 的 `nightmare` 标志 + `damage.js` 的睡眠伤害放行 + `targeting.js` 的 `nightmare` 优先级是本次引擎补充。美术：本地客户端 `charpack` / `chararts` + token Spine；FX 用 `--only fx` 的临时输出 + `charpack`/`[uc]skills` alias bundle 提取 operator unit / 3 skills / 3 projectiles（**别在仓库原地跑**），再合并 `index.json` / `textures.json` / `data/local-fx.json`。测试：`test/content/op_morphs.test.js`；`kits_layout` / `setup-local-freshness` 的版本套件计数同步。

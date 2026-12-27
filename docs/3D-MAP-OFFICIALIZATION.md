# 3D 地图官方化：箱子 / 深水区 / 源石地板 / 官方场景

<!-- doc: role=guide status=current -->

这份文档记录 2026-12 对 3D 棋盘进行官方化时总结出的流程、工具、数据位置与踩坑，面向后续“把某个地形/装置/场景效果换成官方版本”的任务。目标不是重写渲染器，而是**先确认官方客户端到底画了什么**，再把同一份资源或参数接到现有 `board3d` 渲染链上，并保留无本地素材时的 fallback。

参考实现：commit `7e465afe2 feat(3d): use official crate model, deep-water tile decal and originium tile FX`。

## 1. 总体流程

1. **找本地客户端**：`node tools/toolkit.mjs client` 找到 AB 根；本机 B站客户端更新最全，JP 客户端可能是 off-season（缺少 `ui/autochess` 等目录）。
2. **用工具检查客户端**：`node tools/toolkit.mjs run inspect-bundle -- ...` 搜 bundle、列对象、dump prefab / MonoBehaviour 字段，不再临时写 UnityPy 片段。
3. **确认游戏数据引用什么**：
   - 装置模型 → `battle/prefabs/[uc]tiles.ab`、`arts/maps/common/trap/trap_110.ab`；
   - 地形效果 → `tile_*` 的 `_effect` → `battle/prefabs/effects/map.ab` 等；
   - 场景几何 / 材质 → 已提取的 `public/assets/local/scene/<stageId>/scene.json` + `scene.bin`，或直接 `extract.py --only scene`。
4. **提取官方资源**：`extract.py --only mesh/trap_110`、`extract.py --only fx --fx-keys <key>`；改 `tools/local-extract/fx.py` 的 `FX_GENERIC` 让 tile effect 进入官方索引。
5. **接入渲染并保留 fallback**：官方资源存在时使用；缺失或本地客户端未提取时仍走原有程序化实现。
6. **对照外部资料**：PRTS 战场一览 / `prts.luzi66.de` 游戏内截图 / BWIKI 地形页确认视觉与机制。
7. **更新清单与验证**：`node tools/local-extract/committed-manifest.mjs`（仅提交 `source=committed` 的清单），跑 `board3d-audit`、相关测试、typecheck、eslint、docs:check。

## 2. 本地客户端与环境

- 默认客户端根由 `tools/toolkit/registry.json` 的 `client.defaultRoots` 检测；也可用 `SP_CLIENT_ROOT` 或 `node tools/toolkit.mjs client --root <dir>` 覆盖。
- 本机示例（仅本机路径，**不要提交到仓库**）：
  - B站：`D:\本地网络游戏中心\B站鹰角启动器\Arknights bilibili`（当前热更较新，含 autochess 资源）；
  - JP：`D:\本地网络游戏中心\鹰角启动器\YostarGames\Arknights_JP`（off-season 时可能缺少 `ui/autochess`、`arts/maps/map_autochess` 等）。
- Python：必须有可用的 `UnityPy` + `lz4` + `Pillow`。系统 Python 3.8 可能装上不兼容的新版 UnityPy（`functools.cache` 缺失）；本机可用 `C:\Users\31273\AppData\Local\Python\bin\python.exe`（3.14）。项目内 `.venv-extract` 由 `node tools/setup.mjs --local` 创建。
- 读取包含中文的客户端路径时，PowerShell 向 native 程序传参可能乱码；可在 `.cache/` 建 ASCII junction 后传给 `--game`（`.cache/` 不提交）。
- Python 输出中文时可设 `PYTHONIOENCODING=utf-8`。
- `extract.py` / `inspect_bundle.py` 中延迟 `import aklz4` 以注册 LZ4AK 解压；打开的 bundle 路径应是 `bundles.client_bundles(...)` 合并热更与打包索引后的 hashed 文件（`find_bundle` 解析 `<name>.<hash>.ab`）。

## 3. 逆向工具

### 3.1 `inspect-bundle`（`tools/local-extract/inspect_bundle.py`）

```bash
node tools/toolkit.mjs run inspect-bundle -- --find "autochess|tiles|effect"
node tools/toolkit.mjs run inspect-bundle -- --bundle "battle/prefabs/[uc]tiles.ab" --type MonoBehaviour --json
node tools/toolkit.mjs run inspect-bundle -- --bundle "battle/prefabs/[uc]tiles.ab" --name "tile_infection" --dump
node tools/toolkit.mjs run inspect-bundle -- --bundle "battle/prefabs/effects/map.ab" --name "map_promote" --json
```

- `--find <regex>`：只读客户端 `hot_update_list.json`（打包与 `PersistentData/Bundles` 热更）的 `abInfos[].name`，列出匹配的逻辑 bundle 名、热更/打包来源、`presentBase`/`presentHot`；不需要 UnityPy。
- `--bundle <rel>`：加载一个逻辑 bundle（自动走热更覆盖），列出对象类型、名称、容器源；`--type` 可重复过滤（如 `MonoBehaviour`、`Material`、`Texture2D`、`GameObject`），`--name <regex>` 过滤，`--limit` 限制数量，`--json` 输出结构化结果。
- `--dump`：输出匹配对象的关键字段（MonoBehaviour 的 typetree、prefab 节点、材质/贴图概要），用来读 tile 的 `_tileKey` / `_effect`、材质参数与贴图名。
- 无 UnityPy / 无本地客户端时 `--find` 仍可用；bundle 检查需要依赖与客户端。

### 3.2 `board3d-audit`（`tools/board3d-audit.mjs`）

```bash
node tools/toolkit.mjs run board3d-audit -- --json
node tools/toolkit.mjs run board3d-audit
```

审计已提取的 3D 棋盘资源与提交清单是否一致：

- **crate**：`mesh/trap_110` 是否包含 `trap_1105_accrate` / `trap_1106_achplat` 与对应贴图，以及 `materials.json` / `prefab.json` 落盘；
- **scene**：每个 `public/assets/local/scene/*/scene.json` 的 chunks/materials/groups、水面材质、深水格 `DynamicWaterTile` overlay（材质、chunk 数、quad 数、贴图）、`shuidi` 水底材质、scene/bin/lightmap/贴图的清单与磁盘存在性；
- **tileFx**：`public/assets/local/fx/index.json` 的 `generic.tile`（`duelGrass`、`infection`）是否在 `prefabs` 中，prefab 文件、prefab 引用的 `textures` 与 `textures.json` / 文件 / half 文件是否存在。

返回 `{ ok, issues, crate, scenes, deepWater, tileFx }`；`issues` 非空时退出码为 1，适合接入回归检查。不依赖浏览器；`isSurfaceWater` 规则与 `public/js/render/board3d/load.js` 的 `isSceneWater` 保持一致（见 §5）。

## 4. 实战：地形 tile 效果怎么找

`battle/prefabs/[uc]tiles.ab` 中每个 tile 是一个带 `Tile*` 脚本的 MonoBehaviour，关键字段 `_tileKey`、`_effect`。用 `inspect-bundle --bundle "battle/prefabs/[uc]tiles.ab" --type MonoBehaviour --dump` 得到（本次客户端 26-12-04）：

| `_tileKey` | `_effect` | 说明 |
|---|---|---|
| `tile_infection` | `map_promote_01` | 活性源石地板官方效果 |
| `tile_deepsea` | `''` | 深水区；没有 tile effect，视觉来自官方场景水面 + `DynamicWaterTile` 深水格贴花 |
| `tile_mire` | `mapeff_mud_ground_01` | 沼泽（尚未接入，可留作后续） |
| `tile_smog` | `tile_smog` | 排气格栅（尚未接入，可留作后续） |
| `tile_duel_grassland` | `mapeff_079_dikuai_01` | 隐匿地块；已用于 规程 MAP09 |

找到 `_effect` 后，在 `tools/local-extract/fx.py` 的 `FX_GENERIC['tile']` 登记（例如本次新增 `infection: 'map_promote_01'`），再增量提取：

```bash
node tools/toolkit.mjs run extract -- --only fx --fx-keys map_promote_01
```

`--fx-keys` 会读取已有的 `public/assets/local/fx/index.json`、`textures.json` 和 `data/local-fx.json`，把新 prefab / 贴图合并进去并保留原集合。`data/local-fx.json` 是机器本地的 fx 清单（被 `.gitignore` 忽略）；提交的是 `public/assets/local/fx/**` 与 `data/local-assets.committed.json`（由 `committed-manifest.mjs` 生成）。若 `FX_GENERIC` 新增了 key，务必重跑 `--fx-keys`，让 `generic.tile` 和 `generic.keys` 写入索引。

## 5. 实战：官方场景与深水区

### 5.1 场景文件结构

`public/assets/local/scene/<stageId>/scene.json` 顶层字段：`version, stage, bundle, light, lightmaps, lightRange, lightEncoding, env, materials, groups, chunks, binBytes`。

- `materials[name]`：shader、keywords、textures、floats、colors；提取器补充 `kind`（`lit` / `water`）和 `map`、`normalMap`、`glossMap`、`emissionMap`。
- `chunks[]`：`material, lightmap, group, verts, tris, offset, index32, bounds`；`scene.bin` 中按 offset 读取顶点数据。
- `groups`：`HIDDEN@1..n` 等动态子图；`scene.js` 的 `sceneGroupVisible(rect, areas)` 用 group bounds 中心点是否落在当前 `area` 决定显示。例如 `act2autochess_m04` 的三个 HIDDEN 组分别覆盖左/右 normal 场与 boss 场。
- 水面/水底（act1 m04/m05、act2 m02/m04 等）常见材质：
  - `MT_AutochessSand_shuidi`：水底 `StandardRealtimeShadow`，贴图 `TX_AutochessSand_shuidi_A/_N`，大块海床几何；
  - `MT_AutochessSand_water` / `_water2`：`StylizedWater` 水面（`water2` 多在 `HIDDEN@n` 内，用于分区显示）；
  - `MT_Dosshore_UI`：`Torappu/Scene/DynamicWaterTile`，贴图 `fangkuai_06`。

### 5.2 深水区：`DynamicWaterTile` 辅助格不绘制，池水用 `water2`

提取器把 `StylizedWater` / `StandardWater` / `DynamicWaterTile` 都标成 `kind: 'water'`，但它们在客户端里的用途不同。对照 PRTS 官方游戏内截图（盟约下半 #08 涨潮控制 / 旧 #05 深水+独木舟）后确认：

- **`StylizedWater`**（`MT_AutochessSand_water` / `_water2` / `MT_church_tower_water`）才是可见水面。`act2autochess_m04` 左侧场地的深水池由 `HIDDEN@1` 里的 `MT_AutochessSand_water2`（3 格、z=-0.141）画在 `MT_AutochessSand_shuidi` 海床之上；官方截图里是一条深青色水池，**没有任何绿色方块网格**。
- **`DynamicWaterTile`**（`MT_Dosshore_UI`）的 chunk 虽然在 `act1autochess_m05`（64 quad）/ `act2autochess_m04`（12 quad）逐个 `d` 格铺开，z=-0.02，贴图 `fangkuai_06`、`_Color` 绿色 alpha 0.478，但它是客户端运行时的辅助/动态水面物体，普通对局画面**不显示**；把它按材质画出来会在每个深水格（以及当前场地以外的非活动区域）盖一层亮绿色方块。官方 #08 截图的水池和 #05 截图的水面都没有这些绿格。
- **错误的旧实现（已回滚）**：曾经把 `MT_Dosshore_UI` 当水面/贴花，用 `dynamicWaterTileMaterial` 绘制绿色方块；这导致 `act2autochess_m04` 和 `act1autochess_m05` 明显与官方不符。现在 `scene.js _buildScene` 在分桶前直接跳过 shader 以 `/DynamicWaterTile` 结尾的 chunk（不再需要的 `dynamicWaterTileMaterial` 已删除）；`load.js isSceneWater` 仍排除它，`sceneMaterialKey` 仅用于其他材质分桶。
- **程序化水格 overlay 也要让位**：`_buildTerrain` 里的 `T.water` 浅水 quad 仅在没有官方场景水面时作为 fallback；当官方场景存在且有水面材质（`this.sceneWater.length > 0`）时跳过，否则那层亮青色程序化水会盖在官方 `water2` 深青色池水上（官方 #08 水池颜色偏暗，正是这一层导致之前偏亮）。
- `scene.json` 里该材质 `kind` 仍是 `water`（兼容旧提取），由渲染端按 shader 分流；`board3d-audit` 仍会列出这些提取出的 `deepWaterOverlays` 以便确认数据存在，但它们不参与绘制。

### 5.3 场景校验

`node tools/board3d-audit.mjs --json` 的 `deepWater` 应报告 `act1autochess_m05`（64 quad）与 `act2autochess_m04`（12 quad）的 `MT_Dosshore_UI` overlay 且 `hasShuidi: true`；`scenes[*].surfaceWater` 只应列 `StylizedWater` 类材质。用 `node --test test/render/board3d-scene.test.js` 校验 `isSceneWater` 与 `dynamicWaterTileMaterial` 参数。

## 6. 实战：箱子（阻隔工事）

- 客户端 bundle：`arts/maps/common/trap/trap_110.ab` 同时包含 `trap_1106_achplat`（射击台）与 `trap_1105_accrate`（阻隔工事 / 箱子）。
- 提取 job 已在 `tools/local-extract/extract.py` 配置 `--only mesh/trap_110`，输出到 `public/assets/local/mesh/trap_110/`：模型 `.obj`、贴图 `.png/.webp`、`prefab.json`、`materials.json`。
- 本次发现仓库只提交了 `trap_1106_achplat`，缺少 `trap_1105_accrate`；用 `node tools/toolkit.mjs run extract -- --only mesh/trap_110` 重新提取后补齐，`prefab.json` 与 `materials.json` 各含两条记录。
- `trap_1105_accrate` 规格：636 顶点 / 344 三角形，bounds 约 1.01×1.02 tile、高 0.84 tile；prefab scale `0.01`；材质 `MT_trap_1105_accrate`（`Torappu/Scene/Trap/Shadow`，`_Ambient 0.809`、`_Diffuse 0.271`）。
- 渲染端无需新逻辑：`board3d/load.js` 加载 `mesh/trap_110` 的 `crate` mesh / texture / materials；`scene.js` 的 `clientCrateGeometry()`、`crateSpec()`、`mat.crate` 会自动使用官方模型，缺失时才回退 atlas 盒。
- 静态箱子与战斗中的箱子走同一模型：`_rebuildCrates()` 画静态（不在 battle rect 内）的箱子，战斗内的由 sim `DeviceView`/`createDevice()` 按 `crateSpec()` 尺寸绘制。
- 提取后运行 `node tools/local-extract/committed-manifest.mjs` 更新 `data/local-assets.committed.json`，并用 `test/render/board3d-crate.test.js`（含 obj 顶点/三角形/尺寸断言）验证。

## 7. 实战：源石地板（活性源石 / tile_infection）

PRTS/游戏内截图（`#04` 场地 1）显示：**底砖仍是普通地面，没有变暗的源石壳或橙色裂纹**；叠加的是半透明红色竖直光幕与蓝紫斜线。旧 3D 的 `infectionMaterial`（程序化深色源石壳 + 橙色脉）是错误替代，2D 的 `originiumOverlay` 同样只是兜底。

官方效果 `map_promote_01`（`battle/prefabs/effects/map.ab`，客户端 `map.56f809.ab`）：

- prefab：root `map_promote_01`（`MapEffect`）→ `static_offset` → `fixed`，下挂 4 个 `builtin:Quad`（`Quad`、`Quad (1)`、`Quad (2)`、`Quad (3)`，旋转成竖直交叉光幕），一个禁用的 ParticleSystem；`duration 7`、`looping false`。
- 材质 `map_promote_04`：`Torappu/Particles/Dissolve/Dissolve(CustomData)`（现有 `public/js/render/vfx/materials.js` 已映射为 `dissolveCd`，shader 在 `vfx/glsl.js`）；`_MainColor = _TintColor = [0.963235, 0.119574, 0.0637435, 1]`（红橙）；`_MainTex = flow_26`（ST `[0.27, 1]` offset `[-1.22594, 0]`）、`_DissolveTex = mask_123`；`_MainUSpeed = 0.5`、`_DissolveIntensity = 0.044`、`_BorderWidth = 0.409`、`_UseDissolveTex = 1`；透明队列，`SrcBlend=One` / `DstBlend=OneMinusSrcAlpha`（预乘 alpha 混合），`ZWrite off`、`Cull off`。
- tile 引用的 `_effect` 通过 `FX_GENERIC['tile']` 的 `infection: 'map_promote_01'` 进入 `fx/index.json`。`public/js/render/app.js` 的 `syncGrassFx` 已泛化为 `syncTileFx()`：
  - `TILE_FX` 同时覆盖 `duelGrass → mapeff_079_dikuai_01` 与 `infection → map_promote_01`；
  - 每帧在 prep/battle 中同步 `board3d.board.terrain.duelGrass` / `terrain.infection` 每格的循环特效（`ofx.spawn(key, { pos: boardToUnity(c,r,z), groundZ: -z }, { loop: true, important: true })`）；特效播放完毕或 stage/tier 变化时清理重建；
  - 当 `infection` 官方特效激活时，隐藏 3D 程序化覆盖 `board3d.meshes.infection`；若官方特效关闭/未提取，仍显示旧 `infectionMaterial` 作为 fallback。

**排障（源石地板仍是程序化棕色壳 + 金橙脉络、没有红色竖直光幕）**：2026-12-27 线上反馈即此现象。底砖仍是官方场景烘焙的粉色斜带/蓝灰弧线，上面盖着满格棕褐 `infectionMaterial`，说明该机器的 `data/local-fx.json` 缺少 `map_promote_01`：`FxLibrary.has('map_promote_01')` 为 false → `syncTileFx` 不 spawn → `meshes.infection` 继续显示。原因是 2026-12-15 只推送了新提交的 `public/assets/local/fx/**`（含 `map_promote_01.json` 与 `flow_26`/`mask_123` 贴图），而 `data/local-fx.json` 是每台机器本地文件（gitignore），线上仍是旧版 fx 清单（缺 `map_promote_01` 等已提交 prefab，还列着仓库里早已没有的文件）。修复：把与仓库 `public/assets/local/fx/index.json` 同源的 `data/local-fx.json` 覆盖到服务器（服务器每次请求重新读取，不必重启，玩家刷新即可），或在有客户端的机器重跑 `--only fx --fx-set used`；不要手改 `index.json` 之外的业务数据。`node tools/doctor.mjs` 的「官方特效清单」现在会把 `index.json` 的 `generic.tile` 与清单的 `fx/prefabs` 对照，缺 `map_promote_01` 等会直接报 warn（`tools/setup.mjs` 的 `tileFxGap` / `fxCatalogReport(doc, index)`，测试在 `test/tools/setup-local-freshness.test.js`）。`syncTileFx` 本身在本地（清单含 `map_promote_01`）的 prep/battle 画面正常：普通底砖 + 红色竖直光幕，程序化壳隐藏。

新增一张活性源石地图或换一个 tile effect 时，检查：

1. `inspect-bundle --bundle "battle/prefabs/[uc]tiles.ab" --name "tile_infection" --dump` 确认 `_effect` 是否仍是 `map_promote_01`；
2. `tools/local-extract/fx.py` 的 `FX_GENERIC['tile']` 是否登记，`public/assets/local/fx/index.json` 的 `generic.tile` 与 `prefabs` 是否有该 key；
3. `board3d-audit --json` 的 `tileFx.entries.infection` 无缺失；
4. PRTS 对照截图确认底砖/光幕表现。

## 8. 外部资料对照

- PRTS 战场一览（盟约/规程）给出每张地图的特殊地形、装置与游戏内截图；`prts.luzi66.de/regulation-s1/maps/mXX/` 直接提供各场地截图（如 `https://prts.luzi66.de/img/map/map_act3autochess_m04_1.webp`）。
- BWIKI 地形页列出 `tile_infection`（活性源石）、`tile_deepsea` / `tile_shallowwater`、`tile_mire` 等地形参数。
- 机制数值（当前数据）：活性源石上单位 5 分钟内每秒受 70 真实伤害、ATK +20%、ASPD +20；深水区敌方每秒受 40 伤害、攻速 -60%、移速 ×0.6；箱子=阻隔工事（改变敌人行进路线，阻挡时被敌人破坏）；涨潮控制的深水区规则与之对应。

## 9. 常见坑

- **不要用 `detail.kind === 'water'` 判断水面**：提取器把 `DynamicWaterTile` 也标成 `water`；必须用 `isSceneWater`（或 shader 判断）排除。
- **`scene.json` 里 `HIDDEN@n` 是分区子图**，不要合并进常显网格；调试某场地区块时先看 `sceneGroupRects` 与当前 `area`。
- **fx 增量提取**先登记 `FX_GENERIC` 再跑 `--fx-keys`，否则新 prefab 虽然写入了，但 `generic.tile` 引用不会进索引。
- **`data/local-fx.json` 不提交**（`.gitignore`）；`data/local-assets.committed.json` 由 `committed-manifest.mjs` 生成，不要手改生成的 `data/*.json` 业务数据。只推送 `public/assets/local/fx/**` 不会更新服务器的 `data/local-fx.json`：新增 tile 特效（如 `map_promote_01`）或干员特效后，服务器清单过期会静默走回退（源石地板退回程序化棕色壳），必须同时更新服务器上的 `data/local-fx.json`。
- **本地提取物仅本机使用**；不要把 `.cache/`、`.venv-extract/`、客户端路径或提取出的临时文件提交进仓库。
- **PowerShell 写中文文档**会带 BOM/乱码；新增或修改中文文档用 UTF-8 无 BOM（write/edit 或 Node），读取时若乱码优先用 read 工具或设置 UTF-8 输出。
- **Python 版本**：UnityPy 新版需要较新的 Python；若 `import UnityPy` 报 `functools.cache` / LZHAM，检查解释器与 `aklz4` 是否已导入。
- **视觉兜底**：任何官方资源都可能在本机/精简包缺失；渲染端必须保留程序化 fallback（箱子 atlas 盒、程序化感染覆盖等），不要让缺资源导致棋盘空白。

## 10. 验证清单

```bash
node tools/toolkit.mjs run board3d-audit -- --json
node tools/toolkit.mjs run inspect-bundle -- --find "trap_110|tiles|map_promote"
node tools/toolkit.mjs run inspect-bundle -- --bundle "battle/prefabs/[uc]tiles.ab" --type MonoBehaviour --dump
node --test test/render/board3d-crate.test.js test/render/board3d-scene.test.js test/render/board3d.test.js
node --test test/tools/toolkit.test.js test/tools/board3d-audit.test.js test/tools/local-extract-inspect.test.js
node tools/docs-index.mjs
npm run docs:check
npm run typecheck
npx eslint .
```

## 11. 本次改动文件索引（commit `7e465afe2`）

- 箱子：`public/assets/local/mesh/trap_110/trap_1105_accrate.obj`、`TX_trap_1105_accrate.png/.webp`、`prefab.json`、`materials.json`、`data/local-assets.committed.json`。
- 深水：`public/js/render/board3d/materials.js`（`dynamicWaterTileMaterial`）、`scene.js`（`_buildScene` 分流、`sceneWaterTiles`、`uTime`）、`load.js`（`isSceneWater` 注释）、`test/render/board3d-scene.test.js`。
- 源石：`tools/local-extract/fx.py`（`FX_GENERIC['tile'].infection`）、`public/assets/local/fx/index.json`、`public/assets/local/fx/prefabs/map_promote_01.json`、`public/js/render/app.js`（`syncTileFx`）、`public/js/render/style.js`。
- 文档：`docs/QUERY-INDEX.md`、`docs/TEST-INVENTORY.md`。
- 逆向工具（本次新增）：`tools/local-extract/inspect_bundle.py`、`tools/board3d-audit.mjs`、`tools/toolkit/registry.json`、`docs/TOOLKIT.md`、`docs/3D-MAP-OFFICIALIZATION.md`。

## 12. 后续：官方 StandardRealtimeShadow 渲染与场景提取 v6（沙地清晰度）

首次官方化后仍发现沙地主题地图（act1/act2/act3 的 `MT_AutochessSand*`）地板花纹发暗、偏金黄、清晰度低于官方截图。原因是旧 `board3d/materials.js` 用的是自写的线性空间近似 shader，而不是客户端的 `Torappu/Scene/StandardRealtimeShadow`。现已从上游 0.4.2 手工移植官方渲染公式，并同步场景提取 v6：

- **`sceneMaterial`（`public/js/render/board3d/materials.js`）**：按客户端 GLES `StandardRealtimeShadow` 公式在 display/gamma 空间计算：
  - albedo `map`（sRGB）× `_Color`（display 空间，不再 `pow(..., 2.2)`）；
  - 烘焙 lightmap（`lightEncoding: 'gamma'` 时 `uLmScale = lightRange × indirect`；旧 v1 页面做近似反 gamma）+ key light × 烘焙阴影（`shade = lm.a`），光色不线性化；
  - 有反射 atlas 时开启 `SCENE_PBS`：normal 贴图在片元里用屏幕导数构造切线（不需要 geometry tangent），`glossMap` R=metallic / A=smoothness，Unity mobile Standard BRDF 常量 `0.779083729` / `0.220916301`，Blinn-Phong key highlight + 预过滤 cubemap 反射（`textureLod(uEnv, ..., rough * (1.7 - 0.7 * rough) * 6.0)`）与 Fresnel；无 env 时退化为 `albedo × (light + key × N·L × shade)`，与完整公式误差约 10%；
  - 仅当 keywords 含 `_EMISSION` 且 emissionMap 加载时才加 emission（`toDisplay(map) × _EmissionColor`）；Syracuse 地板那种有 map 但无 keyword 的不亮；
  - **opaque / cutout 片元输出 alpha = 1**，只有 `_ALPHABLEND_ON` / `_ALPHAPREMULTIPLY_ON` 的 `SCENE_BLEND` 才写 `a.a`（修复冰地板等不透明贴图 alpha=0 被当透明度导致地面变黑/消失）；
  - 最后 `toLinear(clamp(lit, 0, 1)) × focusMask(vWorld.xy)` + `<colorspace_fragment>`；`transparent` / `depthWrite` 按 blend 决定。
  - `SCENE_LIGHT = { range: 3.0, ambient: 0.5, direct: 1, indirect: 1 }`（官方范围）。
  - `_HG_VERTEX_COLOR_BLEND_ON` 仍故意不应用：按程序会把地块画成埋在沙里（`mix(albedo, _BlendColor, smoothstep(colour.r) · _BlendStrength)`），实测客户端提取的顶点色在这些网格上大多为 1，直接套用会把**整块场地所有花纹砖都变成纯黄沙**（与官方截图中“部分黄沙地块 + 部分菱形花纹砖”不符）。官方黄沙风格地板来自 `TX_AutochessSand_A` atlas 里的黄沙贴图图块 + 官方 shader；该顶点色混合是客户端运行时另行揭沙/遮沙的机制，继续留空以免全部黄沙。
- **反射探针 `sceneEnvTexture(THREE, image, env)`**：把提取的 `env.png` atlas（六面 × mips）切成 `THREE.CubeTexture`（`NoColorSpace`、`LinearMipmapLinearFilter`、使用 atlas 预过滤 mip，不自动生成）；Node 无 DOM canvas 时返回 null，测试走无 PBS 路径。`scene.js` `_sceneResources` 创建 `res.env`，`_buildScene` 向 `sceneMaterial` 传 `glossMap`（来自 `res.data` 线性数据）、`env`、`envRange`，`_disposeScene` 释放 env。
- **主题调色**：官方 shader 不再读取 `theme.js` 的旧 `ambient/tint/saturate/sun`（它们是为旧线性近似补偿的手调值），`exposure` 仍设置给 renderer（程序化 fallback）、`gain` 仍作用于本地 `sceneWaterMaterial` / `dynamicWaterTileMaterial`、沙地 `apron` 仍由 `_buildApron` 绘制（只在场地外混合沙色，不盖地板花纹）。
- **场景提取 v6（`tools/local-extract/scenes.py`、`expected.mjs`）**：`SCENE_EXTRACT_VERSION = 6`，新增 `opaque_albedo(img, info)` / `export_opaque_albedo(info, out_root, manifest)`：对非 water、非 `/Trap/Shadow`、keywords 不含 `_ALPHATEST_ON` / `_ALPHABLEND_ON` / `_ALPHAPREMULTIPLY_ON` 且 RGBA alpha 最小值为 0 的 albedo，生成 lossless RGB companion `<name>_opaque_rgb.png/.webp`（`kind: Texture2D`, `derivedFrom`, `channels: 'RGB'`），并把该材质的 `map` 指向 companion，原共享 RGBA atlas 保留给 cutout/blend 共用。幂等；无 DOM/浏览器丢零 alpha 下 RGB 的问题由此消除。
  - 本地沙地 albedo（`TX_AutochessSand_A/background_A/shuidi_A` 等）alpha 最小值均为 254，**不需要** companion；本地实际需要的是 `TX_icewild_A`（act3autochess_m09/m11 及 sub 的 `MT_icewild` / `MT_icewild_reflection`），已生成 `public/assets/local/scene/tex/TX_icewild_A_opaque_rgb.png/.webp` 并把 16 个相关材质 map 指向它，随后重跑 `node tools/local-extract/committed-manifest.mjs` 更新提交清单。
  - `test/local-extract/opaque-albedo.py` 是无 UnityPy 的 CPU 回归测试（用 Pillow，Windows 下不要加 `-I`——本机 Pillow 装在用户 site-packages，`-I` 会屏蔽导致 `ModuleNotFoundError`）。
- **验证**：`node tools/board3d-audit.mjs --json` 应 `ok: true`；`node --test test/render/board3d-scene.test.js test/tools/setup-local-freshness.test.js test/tools/local-extract-scenes.test.js` 覆盖 shader 常量/alpha=1/emission/env/opaque RGB/版本 6。本地 dev 页 `http://127.0.0.1:3000/dev/render-demo.html?scene=prep&stage=act1autochess_m01&panel=0` 刷新后沙地变淡砂岩色、菱形/花纹砖清晰；`act3autochess_m01` 等规程地图直接用 `stage=act3autochess_m01` 打开即可（dev harness 自动加载 `act3autochess-v3_1_1/stages.json` 并选择 `normal.solo.bottom-left` region；服务器未开 `SP_VERSIONS` 时走 dev-only 路由 `/dev/version-data/<slug>/stages.json`），画面与 PRTS 规程 #01 官方截图一致（黄沙图块 + 菱形砖 + 灰石台）。
- **2026-12-14 修正（深水区/规程预览）**：官方截图对照确认 `DynamicWaterTile` 绿色格不绘制（见 §5.2 更新）；官方场景有水面时不再叠加程序化 `T.water` 青色 quad，`act2autochess_m04` 水池恢复官方暗青色。`_HG_VERTEX_COLOR_BLEND_ON` 实验性应用会让全部地块变黄沙，已回滚并确认保持禁用。`act1autochess_m05` 的 64 个深水格平台来自已绝版/旧赛季的 `trap_040_canoe`，当前本地客户端无此模型，仍以通用平台板（`waterPlatform`）兜底。

## 13. 高台（射击台 `trap_1106_achplat`）官方化（2026-12-15）

官方客户端截图里的深色四格防滑钢板 + 金色条纹侧面的高台方块，是关卡装置 `trap_1106_achplat`（射击台）的官方 3D 模型，不是场景烘焙几何，也不是旧的 `theme.platforms` 扁平砂岩盒。此前 `board3d/scene.js` 已经加载了模型与材质但 `_buildDevices` 从未放置它，画面上只剩 `layout.js` 打的银白色平板。现已改为：

- **`scene.js`**：`setStage` 先判断 `platformModel = !!this.platformGeometry()` 再调用 `buildBoard(stage, { uv, area, platformModel })`；`_buildDevices` 对 `d.kind === 'platform'` 用官方 OBJ（`objToBoard(..., 0.01)`，原尺寸 1.05 格见方、高 0.465 格）与 `this.mat.platform`（`Torappu/Scene/Trap/Shadow`，`_Ambient/_Diffuse` 取 `materials.json`）放置并合并到 `this.meshes.platformModels`。`deviceSpec` 也按官方网格包围盒覆盖平台装置的尺寸/高度，2D/3D 的单位站位一致。
- **`layout.js`**：只有 `opts.platformModel` 为真（官方模型可用）时跳过 `platform` 的平板块；`sealedFloor` / `waterPlatform` 仍走原平板。模型或本地素材缺失时保留原平板兜底。
- **`style.js` / `tiles.js`**：`TILE_H.platform` 0.26 → 0.465（`46.527 × 0.01` 的官方模型顶面），`DEVICE_BOX.platform.height` 跟随；影响 `DEVICE_H.platform`、`TileField` 的 `devH` / `heightAt` 站位。
- **验证**：`test/render/board3d-platform.test.js` 覆盖官方模型放置/材质/UV、跳过平板、素材缺失兜底、高度与 `deviceSpec`、真实提取 OBJ（460 顶点 / 238 面、1.0526 格、高 0.4653）；dev 预览 `?stage=act3autochess_m03&region=normal.solo.bottom-left` 的 4 个高台 [3,3]/[3,4]/[4,7]/[4,8] 与官方截图位置、模型、站位一致（官方截图就是规程 `act3autochess_m03`，不是 m01；该图高台来自 active 装置）。旧 `theme.platforms` 方案仍保持禁用。

### 13.1 规程场景反射 env 补全（2026-12-15，颜色修复）

高台模型正常后，预览的规程地图颜色被反馈“不如上一版”：发灰、过饱和、明暗偏硬。原因不是高台模型，而是 30 个规程原生子场景包（`act3autochess_{m01..m06,m09..m12}_sub_0{1,2,3}`）的 `scene.json` 都缺少 `env`。`sceneMaterial` 在没有反射 atlas 时走非 PBS 退化路径（不采样 normal/gloss/env），所以只有 act3 地图出现明显色差，而 act1/act2 有 env 的地图正常。

- **官方客户端依据**：每个规程子 prefab bundle 内都嵌了一个 128×128、8 mip、6 面的 DXT5（`m_TextureFormat=12`）cubemap `ReflectionProbe-0`（m05 还有显式探针 `ReflectionProbe-1`），由 prefab 根 MonoBehaviour 的 `m_DefaultReflection` PPtr 引用；主场景 `RenderSettings.m_ReflectionIntensity = 0.79`。
- **提取**：`tools/local-extract/scenes.py` 的 `ENV_BLOCK_BYTES` 增加 `'DXT5': 16`；新增 `tools/local-extract/act3_env.py`：按 `scene.json.bundle` 在本地客户端找到子 prefab bundle，读取 `m_DefaultReflection` 对应 Cubemap 的外部 `.resS` 流切片，用 `env_atlas` 生成 `env.png`（768×255 RGBM atlas），并把 `env: { size, mips, range, source: 'default' }` 写回 `scene.json`；最后跑 `node tools/local-extract/committed-manifest.mjs` 更新提交清单（6021 files / 810 groups）。
- **各图 range**：m01–m04、m06 → 1.49；m05 → 1.15；m09、m11 → 1.69；m10、m12 → 1.10。`composeAct3ScenePack` 使用 `sub_01` 的 env（同一关三个子场景 range 相同）。
- **运行期**：无需改 JS；只要 `scene.json` 有 `env` 且提交清单登记了 `env.png`，`loadScenePackSingle` 就会加载它，`_sceneResources` 生成 `CubeTexture`，`sceneMaterial` 自动启用 `SCENE_PBS` / normal / gloss / 环境反射。dev 预览 m03（`?v=env2`）恢复为较柔和的淡色调，田野区域饱和度从旧 0.335 降到 0.282（官方截图约 0.378），不再偏黄/过饱和；m05 城市图同样正常加载。注意：新增 `env.png` 后必须先跑 `committed-manifest.mjs`，否则 `assets.localUrl` 解析不到该文件，浏览器会静默不启用 env。

相关文档：[TOOLKIT.md](TOOLKIT.md)（客户端检测、提取、provenance）、[OPERATOR-OFFICIALIZATION.md](OPERATOR-OFFICIALIZATION.md)（干员官方化流程）、[ASSETS.md](ASSETS.md)（素材来源与提交清单）、[CONTENT-AUTHORING.md](CONTENT-AUTHORING.md) §8（3D 主题与棋盘配置）。

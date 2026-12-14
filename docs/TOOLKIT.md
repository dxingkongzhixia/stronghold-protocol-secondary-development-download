# TOOLKIT — 抽取 / 数据来源 / 本地客户端 的统一入口

<!-- doc: role=guide status=current -->

> 面向 AI agent 与人类的一次性研究入口：**发现工具、找本地客户端、补默认参数、记录来源**。
> 它不重写任何脚本，只包装现有的 `tools/local-extract/*.py`、`tools/fetch-assets.mjs`、`tools/build-data.mjs`。
> 所有命令都支持 `--json`；`run --print` 只解析、不执行，适合 agent 先检查 argv。

## 1. 快速开始

```bash
node tools/toolkit.mjs list                     # 工具目录（id / 运行时 / 依赖 / 输出）
node tools/toolkit.mjs list --category reverse  # 只看客户端逆向/解包工具
node tools/toolkit.mjs client                   # 自动找本地客户端，打印 AB / Bundles / PersistentData
node tools/toolkit.mjs sources --check          # 资料来源 + 在线探测（HEAD）
node tools/toolkit.mjs run extract -- --only map/autochess --print-jobs
node tools/toolkit.mjs run inspect-bundle -- --find autochess
node tools/toolkit.mjs run board3d-audit -- --json
node tools/toolkit.mjs run fetch-assets -- --dry-run
node tools/toolkit.mjs provenance --tail 20     # 最近 20 次执行的来源与结果
```

`run` 会自动：

- 解析 `--game` 等默认参数（本地客户端）；
- 记录一条 provenance（工具、参数、客户端、来源、退出码、耗时）；
- 透传 stdout/stderr 与退出码（`--json` 时改为返回 JSON）。

## 2. 本地客户端

默认根（可在注册表里改）：

- `D:\本地网络游戏中心\B站鹰角启动器\Arknights bilibili`
- `D:\B站鹰角网络\Arknights bilibili`

自动向下搜索 `Arknights_Data`（深度 5），解析：

| 键 | 路径 |
|---|---|
| `data` | `<client>/Arknights_Data` |
| `ab` | `<data>/StreamingAssets/AB/Windows` |
| `voice` | `<ab>/audio/sound_beta_2` |
| `bundles` | `<data>/PersistentData/Bundles` |
| `persistent` | `<data>/PersistentData` |

覆盖方式：

```bash
SP_CLIENT_ROOT="D:\...\Arknights bilibili" node tools/toolkit.mjs client
node tools/toolkit.mjs client --root "D:\...\Arknights bilibili" --json
```

> 客户端素材仅在本机使用，**不要**把客户端路径或素材提交进仓库。

## 3. 工具与来源

- 工具表：`tools/toolkit/registry.json` → `tools[]`（`id` / `runtime` / `script` / `needs` / `defaults` / `outputs` / `sources`）
- 来源表：同文件 → `sources[]`（`id` / `url` / `pinUrl?` / `license` / `note`）
- 常用来源：`gamedata`（Kengxxiao 官方表）、`gh-proxy`、`jsdmirror`、`officialCdn`、`relay`、`monsterSiren`、`prts`、`localClient`

当前工具（`node tools/toolkit.mjs list` 为准）：

`build-data` · `fetch-assets` · `extract` · `extract-voice` · `illust` · `sfx` · `music` · `skins` · `fetch-scenes` · `plugin-art` · `inspect-bundle` · `board3d-audit`

### 3.1 客户端逆向 / 解包（资源级）

这些工具在 **Unity AssetBundle / prefab / typetree** 层工作，**不做代码级逆向**（没有 IL2CPP / `global-metadata.dat` 解析、没有反编译、没有 Frida/Ghidra/IDA、没有协议抓包）。`fx.py` 里的 “il2cpp metadata” 只是人工抄录的 Enum 名称。

可直接运行的（`run <id>`）：

| id | 作用 |
|---|---|
| `extract` | 主解包入口（UnityPy）；`--only fx / scene / theme / ui / ...` 覆盖特效、场景、主题、UI |
| `extract-voice` | 从客户端语音 bundle 填 `data/assets.json` 的语音 |
| `illust` / `sfx` / `music` | 立绘 / 技能音效 / 音乐 |
| `skins` / `skins-split` / `spine-webp` | 时装包生成、按大小上限拆分、Spine 图集转 WebP |
| `import-scenes` | 解 `PersistentData/HGDownload/<version>/*.dat` 里的战场 bundle |
| `face-modes` | charpack 朝向/表情字段 → `public/js/render/faceModes.js` |
| `enemy-prefab-anim` | 敌人 prefab 的官方动画表 / ability key |
| `enemy-model-offsets` / `enemy-scales` | 敌人模型位移 / 缩放 |
| `committed-manifest` | 写出提交用的本地提取清单 |
| `season-entry` | 规程赛季入场屏（prefab + legacy clip） |
| `inspect-bundle` | 查客户端热更/打包 bundle：按正则找 bundle、列对象/字段、看 prefab 层级/材质（tile `_effect`、MonoBehaviour 字段等） |
| `board3d-audit` | 审计 3D 棋盘资源：官方场景/深水贴花/箱子模型/官方地块特效与清单文件一致性 |

库模块（`kind: module`，不能 `run`，按 `via` 调用）：

| id | 调用方式 |
|---|---|
| `aklz4` | UnityPy 读取 bundle 时的 LZ4AK 解码 |
| `bundles` | `extract.py` 的 bundle 流水线 |
| `fx` | `extract.py --only fx [--fx-set used]` |
| `scenes` / `regulation-scenes` | `extract.py --only scene` |
| `ui-components` | `extract.py` 的 UI jobs |
| `autochess-themes` | `extract.py --only theme --themes <dir>` |
| `derived` | `extract.py` / `scenes.py` 的法线/粗糙度贴图 |
| `operators` | `extract.py` 的 `plugin-art` job |
| `expected` | `extract.py` 与测试共享的期望分组 |

```bash
node tools/toolkit.mjs list --category reverse
node tools/toolkit.mjs run enemy-prefab-anim -- --only enemy_1305_mhslim
node tools/toolkit.mjs run inspect-bundle -- --find autochess
node tools/toolkit.mjs run board3d-audit -- --json
```

## 4. 新增一个工具 / 来源

只改 `registry.json`，不写新代码：

```json
{
  "id": "my-tool",
  "runtime": "python",
  "script": "tools/local-extract/my-tool.py",
  "summary": "一句话说明",
  "needs": ["local-client", "python"],
  "defaults": { "--game": "{client.ab}" },
  "outputs": ["public/assets/local/"],
  "sources": ["localClient"],
  "example": "node tools/toolkit.mjs run my-tool -- --list"
}
```

规则：

- `id` 唯一；`script` 必须存在；`runtime` 只能是 `node` / `python`
- `defaults` 只在用户没传该 flag 时补；`{client.ab}` / `{root}` 会被展开
- 新来源先加到 `sources[]`，再在工具的 `sources` 里引用
- 改完跑 `node --test test/tools/toolkit.test.js`

## 5. Provenance（来源台账）

每次 `run` 追加一行到 `.cache/toolkit-provenance.jsonl`（git-ignored，可用 `SP_TOOLKIT_PROVENANCE` 覆盖）：

```json
{"at":"2026-12-12T…","id":"extract","args":["…","--game","D:\\…\\AB\\Windows"],"client":{"root":"…","ab":"…"},"sources":["localClient"],"exitCode":0,"durationMs":1234,"outputs":["public/assets/local/"]}
```

用途：

- 复现一次抽取/构建时，知道用的是**哪个客户端**、**哪些来源**、**什么参数**
- 数据/素材争议时，能回溯到具体一次运行
- 换机器时，用它确认来源与版本

## 6. 给其他项目复用

1. 复制 `tools/toolkit/`（`registry.json` + `lib.mjs`）与 `tools/toolkit.mjs`
2. 改 `registry.json` 的 `client.defaultRoots`、`sources`、`tools`
3. 保留 `--json` / `--print` / provenance 三个约定，agent 就能直接调用

它没有仓库特定的硬编码（除了默认客户端路径与工具清单），适合“本地客户端 + 网络资料 + 抽取脚本”的同类项目。

## 7. 相关文档

- [`docs/ASSETS.md`](ASSETS.md)：素材来源、镜像链、relay
- [`docs/DATA.md`](DATA.md)：`build-data` 的输入/输出与官方快照 provenance
- [`docs/DEVELOPMENT.md`](DEVELOPMENT.md)：本地提取与素材流水线
- [`docs/MODULE-INDEX.md`](MODULE-INDEX.md)：按模块找文档
- [`docs/3D-MAP-OFFICIALIZATION.md`](3D-MAP-OFFICIALIZATION.md)：3D 地图官方化经验（箱子 / 深水贴花 / 源石地板特效 / 官方场景）

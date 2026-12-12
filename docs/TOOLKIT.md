# TOOLKIT — 抽取 / 数据来源 / 本地客户端 的统一入口

<!-- doc: role=guide status=current -->

> 面向 AI agent 与人类的一次性研究入口：**发现工具、找本地客户端、补默认参数、记录来源**。
> 它不重写任何脚本，只包装现有的 `tools/local-extract/*.py`、`tools/fetch-assets.mjs`、`tools/build-data.mjs`。
> 所有命令都支持 `--json`；`run --print` 只解析、不执行，适合 agent 先检查 argv。

## 1. 快速开始

```bash
node tools/toolkit.mjs list                     # 工具目录（id / 运行时 / 依赖 / 输出）
node tools/toolkit.mjs client                   # 自动找本地客户端，打印 AB / Bundles / PersistentData
node tools/toolkit.mjs sources --check          # 资料来源 + 在线探测（HEAD）
node tools/toolkit.mjs run extract -- --only map/autochess --print-jobs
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

`build-data` · `fetch-assets` · `extract` · `extract-voice` · `illust` · `sfx` · `music` · `skins` · `fetch-scenes` · `plugin-art`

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
- 改完跑 `node --test test/toolkit.test.js`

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

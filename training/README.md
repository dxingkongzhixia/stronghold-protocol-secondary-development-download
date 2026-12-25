# Bot training system (`training/`)

Independent, top-level training stack for the Stronghold-Protocol fork. It adapts the vendored AlphaArk Rust
environment and Python/JS trainer to this fork's own game data, tables and model weights. Code is GPL-3.0-or-later
(see [`LICENSE`](LICENSE) and [`NOTICE.md`](NOTICE.md)); game data remains the property of its original rights holders.

## Layout

| path | purpose |
|---|---|
| [`profiles/`](profiles/) | Version/profile config: one JSON per playable data version (id, aliases, econ version tag, data dir kind, tables dir, reward/curricula defaults, eval curricula, placement-generator location, stage-alias note). |
| [`tools/`](tools/) | Node entry points: `fork-training.mjs` (prepare/smoke/eval/train/placement), `fork-data.mjs` (native → standard 19×21 data conversion), `act2-teacher.mjs` (act2 teacher trajectories), `profiles.mjs` (profile loader), `models.mjs` (weights manifest/verify). |
| [`engine/`](engine/) | Rust environment (`sh_env`) and table generators (`engine/tools/gen_tables.mjs`, `gen_diy.mjs`, `gen_simdata.mjs`). Build outputs in `engine/target/` are gitignored. |
| [`trainer/`](trainer/) | Python/JS economy and placement trainer (`econ/`, `train/`), including `econ/full/attn/ppo_attn.py`, `econ/full/attn/act2_bc.py`, `train/gen/rl_gen.py`. |
| [`tables/`](tables/) | Tracked fork-localized econ tables under `tables/versions/{v3_1,v3_1_1,act2autochess}/` (cycle_dps2, zones, rates, loadout, full/vocab, and the act2 builder). |
| `models/` (gitignored) | External model weights (CC BY-NC 4.0, not committed). |
| `.runs/` (gitignored) | Prepared staging snapshots and training/eval outputs. |

`training/alphaark/` is kept only as a compatibility pointer; the old `tools/alphaark/*.mjs` paths are thin forwarding
shims. Old `--alphaark training/alphaark` callers can still find the copied weights there.

## Profiles (`profiles/*.json`)

| profile | version id | econ version | data dir | tables |
|---|---|---|---|---|
| `act3autochess-v3_1_1.json` | `act3autochess@V3_1_1` | `act3autochess@V3_1_1` | `data/versions/act3autochess-v3_1_1` | `tables/versions/v3_1_1` |
| `act3autochess-v3_1.json` | `act3autochess@V3_1` | `act3autochess@v3_1` (lowercase tag reads the localized V3_1 tables) | `data/versions/act3autochess-v3_1` | `tables/versions/v3_1` |
| `act2autochess.json` | `act2autochess` | `act3autochess@V3_1` | `data/` (root) | `tables/versions/act2autochess` |

`--version` accepts the profile id, short tag (`v3_1_1`, `v3_1`, `act2`) or listed aliases (`covenant`). The default is
`act3autochess@V3_1_1`. Each profile carries its reward overrides (`rewardProfile`), training curricula (`curricula`),
evaluation curricula (`evalCurricula`), `placementGenrs` source and a `stageAliasesNote` (act2 stage names map onto
the existing attention-net stage slots via `attn.mjs STAGE_ALIASES` / `tokens.rs STAGE_ALIASES`).

## Weights (`models/`, external CC BY-NC 4.0)

Weights are **not committed**. Install them under `training/models/` (or pass `--alphaark-root`/`ALPHAARK_ROOT` pointing
at a root whose `models/` holds them):

- `econ-v0.3.1` + `econ-v0.3.1.json` — JS/Rust economy net (`NET`)
- `econ-v0.3.1.pt` — PPO/B cloning init checkpoint (`--init`)
- `placement-v0.2.0.genrs` — placement generator (`placementGenrs` for V3_1_1)
- `placement-v0.2.0.pt` — placement generator init (`--init` for `placement`)

`training/tools/models.mjs` embeds the SHA-256/byte-size manifest (matching `models/SHA256SUMS`) and verifies it:

```powershell
node training/tools/models.mjs list
node training/tools/models.mjs verify
node training/tools/models.mjs verify --role econ-net
```

## Typical use (from the repository root)

```powershell
node training/tools/models.mjs verify
node training/tools/fork-training.mjs prepare                 # default profile act3autochess@V3_1_1
node training/tools/fork-training.mjs smoke                   # one greedy sh_env game
node training/tools/fork-training.mjs eval --seed 9700000
node training/tools/fork-training.mjs train --python <python-with-numpy-torch>
node training/tools/fork-training.mjs --help

node training/tools/fork-training.mjs prepare --version act2autochess
node training/tools/act2-teacher.mjs --games 4 --jobs 2
```

`prepare` stages the fork's `server/ shared/ tools/ data/` plus converted version data under
`training/.runs/fork-<short>/repo`, generates `generated/{tables,diy,diy_pool,simdata}` from the fork's own code/data
with the profile's localized tables, and never modifies `data/`. Default output root is `training/.runs/fork-<short>`
(`--out` / `ALPHAARK_FORK_OUT` override). Environment variables: `ALPHAARK_ROOT` (training root, default `training/`),
`ALPHAARK_PYTHON` (default `python`), `ALPHAARK_SH_BIN`, `ALPHAARK_FORK_VERSION`. An external legacy AlphaArk checkout
(`engine/`, `training/econ/`, `training/train/`, `models/`) is accepted through `--alphaark` / `ALPHAARK_ROOT`.

The Rust engine is built once with `cargo build --release --bin sh_env` in `training/engine/`; a prebuilt binary at
`training/engine/target/release/sh_env(.exe)` is used when present. `training/env.sh` keeps the upstream-style shell
setup for the relocated tree.

## Phase 2 工具（2026-12-24）

- `training/tools/eval-suite.mjs` + `training/eval/registry.json`：`run` 多 seed 配对评估、`register` 登记、`list` 排序、`compare` 配对 bootstrap CI / McNemar；输出在 `training/.runs/eval-suite/`。
- `training/tools/placement-gate.mjs`：`export-clean` / `verify` / `compare` / 安装 gate（hidden clear/reach、FA progress 不回退、死亡不恶化），当前 act2 干净导出 NB226 未通过 gate，保留现装 NB229。
- `training/tools/act2-teacher.mjs` + `training/trainer/econ/full/attn/act2_bc.py` v2：`--teacher net` 自博弈教师、offer/阶段匹配修复、价值头塑形回报 BC（`--value-coef`、`--min-round`、`--wins-only`、`--oversample-late`）；测试见 `test/tools/alphaark-act2-teacher.test.js` 与 `test_act2_bc.py`。

## 教师/BC v2 结果（2026-12-24）

- 自博弈教师采集 `teacher-net-300`（act2o，300 局，0 errors）与 BC v2 独立/PPO warm-start 结果详见 `docs/BOT-STRATEGIES.md` 盟约训练记录；目前 BC 初始化整体低于 act2o，未设为默认。
- fast opt1 `training/engine/target/release/sh_env.exe` 已重建并包含新增 token/bearer 规则。

## act2p 500-game gate (2026-12-25)

- `gate-act2p-500` (2 seeds x 500 games, pooled 1000) vs `gate-act2o-500`: dead 2.7% -> 2.4%, FA win 42.0% -> 48.2% (McNemar p=0.0008), FA progress 79.6% -> 82.65%, hidden reach 20.5% -> 22.1%, hidden clear 5.6% -> 6.2%, HC progress 12.9% -> 14.6%, dmg 27.94 -> 29.70, R 9.254 -> 9.722. Gate passed; registered in `training/eval/registry.json` (key `ad7ead049952...`).

## act2p holdout 500-game and parity broad (2026-12-25)

- `holdout-act2p-500` (seed 9600000, 500 greedy games, 0 errors): R 9.8994, dmg 30.9894, dead 3.4%, FA win 48.4%, hidden reach 24.0%, hidden clear 10.0%. Registered under `gate-act2p-500` alongside the two 500-game gate seeds (three seeds / 1500 games pooled: hcClear 7.47%, hiddenReach 22.73%, faWin 48.27%, dead 2.73%, R 9.78).
- JS↔Rust battle parity broad corpus (`node training/parity/battle-parity.mjs --corpus broad`): 9/9 scenarios identical after porting cetsyr tie buff, qiubai `trait.after_hit` ordering, and funnel ranged projectile speed; opt1 `sh_env.exe` + `sim_check.exe` rebuilt 2026-12-25 19:23.

## JS↔Rust 对齐收口（2026-12-25）

- **引擎对齐**：Rust `equipHand=false` 数据驱动、`tuning.json` boost、`SH_REAL_FIXES=''`、`SH_DEV_FIXES=haruka,mirror,mephis,jieyun,ursus`、关闭 `SH_OFFER_LOCK/SH_COCOON_FIX/SH_LIVE_LAYERS`、`SH_ITEM_ROW` 按版本、候选阅读顺序/score/物品 effect key、领袖战（boss_1/3/6/7、garrison requireActiveOf、tier4 SP 光环、attack 结算、SERVER_PREP_START→RoundStart、refresh 保留 frozen）等。
- **教师/评估对齐**：staging 刷新+哈希校验、SP draft 别名、网络教师默认 genrs 布局（`sh_gen`）、teacher real schema 与隐藏核心 `br` 分支对齐；`battle-parity.mjs --env-mode both` 同时跑 plain/eval 环境；`training/parity/diag-net-gap.mjs` 逐步对拍 JS teacher vs Rust。
- **验证**：act2o 与 act2p 各自 seeds 9700000–9700004 均 token/候选/动作全流一致且 real 结果完全一致（act2p 212/212、173/173、188/188、200/200、153/153）；隐藏分支 smoke 27/27 一致；broad parity plain+eval 9/9；最终 opt1 二进制于 2026-12-25 22:56 重建。
- **新对齐基线（2×100 局，旧模型在旧 env 训练）**：act2p dead 18% / FA 胜 28.5% / hidden 19% / hcClear 0.5% / R 6.27 / dmg 28.96；act2o dead 18% / FA 胜 19.5% / hidden 10% / hcClear 1% / R 5.64 / dmg 28.54；V3_1 hidden 40% / faWin 80% / hcClear 29.5% / R 11.95；V3_1_1 hidden 78.5% / faWin 91.5% / hcClear 65% / R 16.55。旧 registry 条目标记 `legacy-pre-alignment-*`，act2 模型需在新 env 重训；旧 env 下 placement 候选未安装。

# Bot Training System (`training/`)

Independent, top-level bot-training subproject for the Stronghold Protocol fork. It adapts a vendored AlphaArk Rust
simulator and Python/JS trainer to the fork's game data, rules, version profiles and localized tables.

- Code license: GPL-3.0-or-later — see [`LICENSE`](LICENSE), [`NOTICE.md`](NOTICE.md)
- Weights: external CC BY-NC 4.0, gitignored under [`models/`](models/) (verify with `training/tools/models.mjs`)
- Game data: generated/owned by the fork; never hand-edit `data/*.json`

## Documentation

Detailed subsystem documentation lives in [`docs/`](docs/README.md):

- [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) — layout, data flow, staging, profiles, contracts
- [`docs/ENGINE.md`](docs/ENGINE.md) — Rust engine fork adaptations, JS↔Rust alignment and parity checks
- [`docs/TRAINING.md`](docs/TRAINING.md) — rewards, curricula, PPO/GPU inference, teacher/BC, placement generator
- [`docs/EVALUATION.md`](docs/EVALUATION.md) — eval suite, registry, gates, diagnostics and current baselines
- [`docs/OPERATIONS.md`](docs/OPERATIONS.md) — build/run runbook, GPU tuning, troubleshooting, licenses
- [`docs/STATUS.md`](docs/STATUS.md) — current checkpoints, aligned baseline, milestones, gaps and next steps
- [`eval/README.md`](eval/README.md) — eval-suite CLI/registry reference
- [`parity/README.md`](parity/README.md) — battle parity / capability manifest reference

## Layout

| Path | Purpose |
|---|---|
| [`profiles/`](profiles/) | Version profiles: one JSON per playable data version (reward, curricula, tables, band, genrs, aliases) |
| [`tools/`](tools/) | Node entry points: `fork-training.mjs`, `fork-data.mjs`, `eval-suite.mjs`, `placement-gate.mjs`, `act2-teacher.mjs`, `profiles.mjs`, `models.mjs` |
| [`engine/`](engine/) | Rust environment (`sh_env`, `sim_check`, `sh_gen`) + table/data generators; build outputs in `engine/target/` ignored |
| [`trainer/`](trainer/) | Python/JS trainer: `econ/full/attn/{ppo_attn.py,act2_bc.py,infer_server.py}`, `train/gen/rl_gen.py` |
| [`tables/`](tables/) | Tracked fork-localized economy tables under `tables/versions/{v3_1,v3_1_1,act2autochess}/` |
| [`eval/`](eval/) | `registry.json` + evaluation reference |
| [`parity/`](parity/) | Battle parity, JS↔Rust diagnostic tool and capability manifest |
| [`docs/`](docs/) | Independent subproject documentation set |
| `models/` (ignored) | External CC BY-NC weights |
| `.runs/` (ignored) | Prepared staging snapshots and training/eval outputs |

`training/alphaark/` is kept as a compatibility pointer; old `tools/alphaark/*.mjs` paths forward here. Legacy
external AlphaArk checkouts remain usable through `--alphaark` / `ALPHAARK_ROOT`.

## Quick start

```powershell
node training/tools/models.mjs verify
node training/tools/fork-training.mjs prepare --version act2autochess
node training/tools/fork-training.mjs smoke --version act2autochess
node training/tools/eval-suite.mjs list
node training/parity/battle-parity.mjs --corpus broad
```

Training/eval defaults use the aligned JS-compatible environment (`SH_REAL_FIXES=''`, `SH_DEV_FIXES` subset,
data-driven `equipHand`, `tuning.json` boost). GPU rollout inference is enabled by default in
`fork-training train`; recommended balanced settings on the target workstation are `--jobs 12`,
`ECON_INFER_JOBS=12`, `ECON_INFER_EVAL=1` (see [`docs/TRAINING.md`](docs/TRAINING.md) and
[`docs/OPERATIONS.md`](docs/OPERATIONS.md) for full commands and CPU/GPU tuning).

## Status

See [`docs/STATUS.md`](docs/STATUS.md). Current summary: JS↔Rust engine alignment is complete (act2o/act2p 5/5 seeds
fully identical; broad battle parity 9/9 in plain + eval env). Aligned retrains completed: `act2-align4` 500-game gate (hcClear 6.8%, hiddenReach 42.6%, FA win 50.6%, R 9.656 — after fixing the hidden-gate reward cliff), `v3_1-align1` (hcClear 52.0%, FA win 85.5%), `v3_1_1-align1` (hcClear 74.0%, FA win 94.5%).
Aligned baselines are registered in `training/eval/registry.json`; legacy entries are marked `legacy-pre-alignment-*`.

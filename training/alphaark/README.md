# Compatibility pointer: the training system moved

The AlphaArk-derived training stack no longer lives under `training/alphaark/`. The independent bot-training system is
now rooted at [`training/`](../README.md):

| old path | new path |
|---|---|
| `training/alphaark/engine/` | [`training/engine/`](../engine/) |
| `training/alphaark/training/` | [`training/trainer/`](../trainer/) |
| `training/alphaark/training/econ/versions/<tag>/` | [`training/tables/versions/<tag>/`](../tables/versions/) |
| `training/alphaark/models/` | [`training/models/`](../models/) (gitignored, external CC BY-NC weights) |
| `training/alphaark/.runs/` | [`training/.runs/`](../.runs/) (gitignored staging + run outputs) |
| `training/alphaark/env.sh` | [`training/env.sh`](../env.sh) |
| `training/alphaark/LICENSE`, `NOTICE.md` | [`training/LICENSE`](../LICENSE), [`training/NOTICE.md`](../NOTICE.md) |
| `tools/alphaark/fork-data.mjs` | [`training/tools/fork-data.mjs`](../tools/fork-data.mjs) |
| `tools/alphaark/fork-training.mjs` | [`training/tools/fork-training.mjs`](../tools/fork-training.mjs) |
| `tools/alphaark/act2-teacher.mjs` | [`training/tools/act2-teacher.mjs`](../tools/act2-teacher.mjs) |

The old `tools/alphaark/*.mjs` entry points remain as thin forwarding shims, and this folder keeps a copy of the
gitignored model weights for old `--alphaark training/alphaark` callers. New work should use
`node training/tools/fork-training.mjs <prepare|smoke|eval|train|placement>` and the profiles in
[`training/profiles/`](../profiles/).

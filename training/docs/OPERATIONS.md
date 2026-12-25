# Operations Runbook

## 1. Prerequisites

- OS used for development/benchmarks: Windows 11, 10-core/16-thread CPU (i5-12600KF), NVIDIA RTX 4060 8 GB.
- Node 24+ (ESM tools).
- Python with PyTorch/CUDA: `C:\Users\31273\AppData\Local\Python\pythoncore-3.14-64\python.exe` (also on PATH as
  `python` in some shells; pass `--python <path>` explicitly when unsure).
- Rust toolchain + MSVC build tools: `C:\Users\31273\.cargo\bin`, Visual Studio 2022 vcvars64; on this workstation the
  Windows SDK `kernel32.lib` workaround is adding `D:\vs2017 ide\SDK\ScopeCppSDK\SDK\lib` to `LIB`.
- External weights installed under `training/models/` (not committed): `econ-v0.3.1` + `.json`, `econ-v0.3.1.pt`,
  `placement-v0.2.0.genrs`, `placement-v0.2.0.pt` (and any run checkpoints under gitignored `.runs/`).

## 2. Fast opt1 engine build

Full `opt-level=3 + LTO` is impractically slow here. Use the opt1 configuration (~1 min):

```powershell
# from repo root; invoke inside a VS2022 x64 developer environment (vcvars64.bat)
set PATH=C:\Users\31273\.cargo\bin;%PATH%
set LIB=%LIB%;D:\vs2017 ide\SDK\ScopeCppSDK\SDK\lib
set CARGO_TARGET_DIR=D:\DOTK\stronghold-protocol-secondary-development-download\training\.runs\fork-act2\runs\sh_env-act2-target
cd training\engine
cargo build --release --bin sh_env --bin sim_check --bin sh_gen `
  --config profile.release.opt-level=1 --config profile.release.lto=false `
  --config profile.release.codegen-units=16 --config profile.release.debug=0
copy /Y "%CARGO_TARGET_DIR%\release\sh_env.exe"    training\engine\target\release\sh_env.exe
copy /Y "%CARGO_TARGET_DIR%\release\sim_check.exe" training\engine\target\release\sim_check.exe
copy /Y "%CARGO_TARGET_DIR%\release\sh_gen.exe"    training\engine\target\release\sh_gen.exe
```

The exact local wrapper used in this workspace was `training/.runs/fork-act2/runs/build-sh_env-act2-o1-align.cmd`
(gitignored). Cargo dev checks: `cargo check --offline --lib --bins` with the same MSVC environment/target dir, or
`cargo test --offline --lib <filter>` for unit tests.

Notes:
- `training/engine/target/` is gitignored; bundle the built `sh_env.exe`, `sim_check.exe`, `sh_gen.exe` together.
- `sh_gen` is required by `act2-teacher --teacher net` default `--layout genrs`; if absent the teacher errors instead of
  silently using legacy layout.

## 3. Prepare / staging

```powershell
node training/tools/models.mjs verify
node training/tools/fork-training.mjs prepare --version act2autochess
node training/tools/fork-training.mjs prepare --version act3autochess@V3_1
node training/tools/fork-training.mjs prepare --version act3autochess@V3_1_1
node training/tools/fork-training.mjs smoke --version act2autochess
```

- `prepare` rebuilds `<out>/repo` from the live checkout and regenerates tables/diy/simdata; it also verifies
  `STAGING_KEY_FILES` hashes and act2 data aliases (`mode_single_20`, choices schedule).
- If staging is stale relative to live `server/shared/data/tools`, teacher/parity tools fail with an explicit stale error;
  rerun `prepare`. Do not manually edit staged JSON.
- Staged outputs live under `training/.runs/fork-<short>/{repo,generated}` (gitignored).

## 4. Training / evaluation commands

```powershell
# eval smoke / gate
node training/tools/eval-suite.mjs run --version act2autochess --net <abs cur prefix> `
  --seeds 9700000,9200000 --games 100 --jobs 10 --tag smoke --out training/.runs/eval-suite

# PPO training (act2 priority), aligned environment + GPU rollout inference
$env:ECON_INFER='1'; $env:ECON_INFER_JOBS='12'; $env:ECON_INFER_EVAL='1'
$env:ECON_EVAL_GAMES='100'; $env:ECON_EVAL_EVERY='4'; $env:ECON_EVAL_GREEDY='1'
$env:OMP_NUM_THREADS='8'; $env:MKL_NUM_THREADS='8'
node training/tools/fork-training.mjs train --version act2autochess --out training/.runs/fork-act2 `
  --python C:\Users\31273\AppData\Local\Python\pythoncore-3.14-64\python.exe `
  --iters 200 --games 512 --jobs 12 --run ppo-fork-act2-align1
```

- Use one training process at a time (GPU + CPU). Resume uses the same run directory (`state.pt`); stop cleanly by creating
  `<run>/stop` (checked after saving an iteration). Verify `<run>/state.pt` `iter` before/after.
- Default `fork-training train` sets `ECON_INFER=1` and `ECON_INFER_EVAL=1` if unset; `ECON_INFER=0` disables.
- GPU tuning: jobs 12 is the balanced default on this machine (CPU ~58%, GPU ~56% via `nvidia-smi`, rollout ~46 s).
  Jobs 24/32 give faster simulation-only rollouts (34 s/32 s) but 32 threads saturate CPU 100%; only use when no other
  work/tests run. Task Manager's "3D" graph under-reports CUDA; check `nvidia-smi` and `infer.log` (batch count, GPU ms).
- During training, do **not** run full test suites or parallel eval workloads; timing-sensitive tests (`plugins/rules`,
  `keel/e2e-match-units`) can fail under CPU starvation (they pass standalone when the machine is idle).

## 5. Placement / teacher / parity

```powershell
# clean generator export + gate (never installs without pass)
node training/tools/placement-gate.mjs export-clean --version act2autochess `
  --init training/models/placement-v0.2.0.pt --out training/.runs/placement-gate/act2-clean.genrs
node training/tools/placement-gate.mjs compare --version act2autochess `
  --candidate training/.runs/placement-gate/act2-clean.genrs --net <abs act2 cur prefix> `
  --seeds 9700000,9200000 --games 100 --jobs 10

# teacher data (network teacher, genrs layout, evalMode hidden branches)
node training/tools/act2-teacher.mjs --out training/.runs/fork-act2/teacher-net-300 `
  --teacher net --net <abs act2 cur prefix> --games 300 --jobs 6 --net-eval 0 --seed 9600000

# parity gates
node training/parity/battle-parity.mjs --corpus broad --env-mode both
node training/parity/diag-net-gap.mjs
node training/parity/diag-net-gap.mjs --run --games 5 --seed 9700000 --net <abs cur prefix>
```

## 6. Tests / checks

```powershell
node --test test/tools/alphaark-fork-data.test.js test/tools/alphaark-act2-teacher.test.js `
  test/tools/alphaark-sp-draft.test.js test/tools/alphaark-eval-suite.test.js `
  test/tools/alphaark-placement-gate.test.js test/tools/alphaark-cand-order.test.js `
  test/tools/alphaark-score-parity.test.js test/tools/alphaark-net-gap-diag.test.js `
  test/training/battle-parity.test.js test/training/parity-audit.test.js
npm run docs:check
npx eslint training/tools tools/alphaark test/tools/alphaark-*.test.js
python -X utf8 training/trainer/econ/full/attn/test_act2_bc.py
```

- Full suite: `node tools/run-tests.mjs` (long, ~13 min; run alone, not alongside training). CI/regression is not part of
  the training command path.
- Docs: `docs:check` validates main docs markers/INDEX; `training/docs/` is a separate subproject documentation set
  (not in `docs/INDEX.md`) but all relative Markdown links are checked by `test/docs/docs-links.test.js`.

## 7. Troubleshooting

| Symptom | Cause / fix |
|---|---|
| `ECON_BAND=band_bonus: not a strategy of this mode` | act2 needs `ECON_BAND=band_amiya`; `alphaarkForkEnv` sets it; `serve states` now reads `ECON_BAND` (fixed 2026-12-25) |
| `evaluator does not come back` in `rl_gen.py` | missing/wrong band env or stale staging; inspect `<run>/serve.err`; `prepare --version act2autochess` |
| `ECON_INFER_SOCK` remote exits/connection reset | Windows endpoint file pinned to port; ensure `infer_server.py` started from same trainer/run; stale `infer.sock` removed by `infer_up`; do not delete endpoint file while training |
| GPU low / CPU 100% during training | jobs too high (32 threads) or another heavy process (tests/compiles) running; use `--jobs 12`, `ECON_INFER_JOBS=12`; verify `nvidia-smi` |
| stale staging / missing stage tokens | rerun `prepare`; staged repo key files are hash-checked against live |
| `sh_gen` missing | rebuild opt1 binaries with `--bin sh_gen`; or pass `--layout legacy` only for rule/legacy experiments |
| full test fails `KEEL_BUDGET`/`WRONG_PHASE` | CPU contention from concurrent training/load; rerun standalone on idle machine |
| eval numbers differ from docs | engine/env/staging/genrs changed; registry key changes — re-baseline, never mix aligned vs legacy |

## 8. Licenses and data handling

- Training code and engine derivative: GPL-3.0-or-later (`training/LICENSE`); keep `training/NOTICE.md` attribution.
- AlphaArk weights: CC BY-NC 4.0, non-commercial; stored only under gitignored `training/models/` and referenced by
  SHA-256 manifest (`training/tools/models.mjs`). Never commit weights or binary targets.
- Fork game data/rules remain the source of truth of this repository; generated JSON is produced by tools, not hand-edited.
- No production deployment is part of training operations; deployments require explicit owner approval.

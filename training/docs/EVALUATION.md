# Evaluation, Registry, Gates and Parity Diagnostics

## 1. Evaluation suite (`training/tools/eval-suite.mjs`)

Runs paired multi-seed greedy evaluations for any profile/checkpoint using `sh_env policy` with the unified eval env
(`alphaarkForkEnv(P, {net, evalMode:true})`; curricula stripped, `SH_LITE=1`, hidden cores from profile evalCurricula).

```powershell
node training/tools/eval-suite.mjs run --version act2autochess --net <absolute cur prefix> `
  --seeds 9700000,9200000 --games 100/500/1000 --jobs 10 --tag my-eval --out training/.runs/eval-suite
node training/tools/eval-suite.mjs register --from-run training/.runs/eval-suite/my-eval
node training/tools/eval-suite.mjs list [--version act2autochess] [--games 500] [--json]
node training/tools/eval-suite.mjs compare --baseline <key|name> --candidate <key|name> `
  [--games 500] [--seeds 9700000,9200000] [--bootstrap 2000] [--json]
```

- `--games` can be a tier list (`100/500/1000`): one sh_env run at the max count produces summaries for each tier.
- Outputs per seed under `training/.runs/eval-suite/<tag>/<version.short>/seed-<seed>-g<games>/`:
  `games.json`, `stdout.log`, `stderr.log`, `games.jsonl`, `summary.json`; top-level `run.json` manifest.
- Metrics aggregated from `games[].real`: `R`, `median`, `dmg`, `surv`, `dead`, `faWin` (FA win rate), `hidden`/
  `hiddenReach`, `hcClear`, `fa`/`faProgress`, `hc`/`hcProgress`, `hidSum` mean/median/p90/max, `gen` counters.
- Selection ranking tuple: `hcClear` desc → `hiddenReach` desc → `faWin` desc → `faProgress` desc → `dead` asc →
  `dmg` desc → `R` desc → `median` desc.
- `compare` pairs games by seed over overlapping blocks and reports paired deltas, deterministic paired-bootstrap 95%
  CI and exact McNemar p-value for binary metrics (`hcClear`, `hiddenReach`, `faWin`, `dead`). See
  [`../eval/README.md`](../eval/README.md) for full schema.

### Registry (`training/eval/registry.json`)

- Entry key = `sha256(netHash + version + envHash + tablesHash + genrsHash)`; env includes rule/reward switches.
- Stores net prefix/state path, iteration/parent, fingerprint, per-seed summaries/tiers/run dirs and notes. Registering
  the same content merges seeds; changing environment/tables/genrs creates a new entry.
- Old pre-alignment entries were renamed `legacy-pre-alignment-*` (historical, not comparable to aligned runs). Aligned
  entries are `aligned-*`.

### Current aligned baselines (2026-12-25, 2×100 games, old checkpoints trained before alignment)

| Version | Checkpoint | Registry name | hcClear | hiddenReach | faWin | faProgress | dead | dmg | R |
|---|---|---|---:|---:|---:|---:|---:|---:|---:|
| V3_1_1 | `ppo-fork-v3_1_1/cur` | `aligned-v3_1_1-100` | 65.0% | 78.5% | 91.5% | .9431 | 0.5% | 163.65 | 16.551 |
| V3_1 | `ppo-fork-v3_1c/cur` | `aligned-v3_1-100` | 29.5% | 40.0% | 80.0% | .8616 | 7.0% | 44.95 | 11.953 |
| act2 | `ppo-fork-act2p/cur` | `aligned-act2p-100` | 0.5% | 19.0% | 28.5% | .5575 | 18.0% | 28.96 | 6.269 |
| act2 | `ppo-fork-act2o/cur` | `aligned-act2o-100` | 1.0% | 10.0% | 19.5% | .5210 | 18.0% | 28.54 | 5.636 |

These drops vs legacy numbers are expected: the aligned Rust engine is harder and closer to the real fork (tuning
boost, no Rust-only real/dev fixes, correct act2 equipHand/hand rules). Models need retraining under aligned rules
(`ppo-fork-act2-align1` in progress).

## 2. Placement gate criteria

`training/tools/placement-gate.mjs compare` promotes a candidate generator only when all hold (pooled over requested
seeds):

1. `errors == 0`, `gen.fallback == 0`, `gen.errors == 0`;
2. hidden clear non-regressive (`cand >= base`), hidden reach non-regressive, FA progress non-regressive;
3. at least one of hcClear / hiddenReach / faProgress improves strictly;
4. dead rate upper 95% bound ≤ baseline + 1 percentage point;
5. lower-tier warnings (`win`, `round`, `faLp/faEndLp`, `hc`, `hidSum`) are reported; only explicit gate checks decide.

Never auto-install: `fork-training placement` exports to `genrs/candidates/...`; installation is a separate step
(`--install-if-better` or explicit copy) with timestamped backup. The 2026-12-25 act2 placement candidate failed gate
and was not installed; it was trained/evaluated under the pre-alignment env and must be re-evaluated under aligned
rules.

## 3. Parity diagnostics

### Battle parity (`training/parity/battle-parity.mjs`)

- Fixed rehearsal battle specs generated from staged tables/loadout; JS reference trace vs Rust `sim_check`.
- `--corpus broad` = 3 versions × up to 3 rotated scenarios (9); `--env-mode both|plain|eval` (default both) runs
  bare `sim_check` env and real `alphaarkForkEnv(evalMode:true)` env separately. Current binary: **9/9 identical in
  both env modes** (`SH_REAL_FIXES=''`, act2 `SH_ITEM_ROW=0`, regulation `1`).
- Use `--json --out <file>` for machine-readable reports. See [`../parity/README.md`](../parity/README.md).

### Step-by-step teacher/policy parity (`training/parity/diag-net-gap.mjs`)

```powershell
node training/parity/diag-net-gap.mjs                          # static audit only
node training/parity/diag-net-gap.mjs --run --games 5 --seed 9700000 `
  --net D:/DOTK/stronghold-protocol-secondary-development-download/training/.runs/fork-act2/runs/ppo-fork-act2p/cur
```

Compares JS teacher (`--teacher net`, genrs layout via `sh_gen`) and Rust `sh_env policy` tokens/candidates/actions and
final `real` outcome. Final verified results (binary 2026-12-25 22:56):

- `act2p`: seeds 9700000–9700004 all streams identical (`212/212`, `173/173`, `188/188`, `200/200`, `153/153`), all
  outcomes identical.
- `act2o`: seeds 9700000–9700004 all streams identical (`181/181`, `183/183`, `182/182`, `170/170`, `138/138`), all
  outcomes identical.
- Hidden branch smoke (seed 9200006, act2p): extra hidden branches 27/27 identical; `br` offsets/weights match Rust.
- First token/candidate/action divergence: none on all tested seeds.

### Capability manifest (`training/parity/capability-manifest.mjs`)

Scans staged simdata and Rust dispatch to report coverage/gaps. Current: chess kitKeys 143/144/149, enemy kitKeys
189/252/255, tokenKitIds 27/27, subProfessions 68/68 — missing 0 for all versions. Residual todo markers are mostly
unselected alternate skills/generic content paths; see [`ENGINE.md`](ENGINE.md#known-boundaries-explicit-not-silently-ignored).

## 4. Evaluation hygiene

- Always evaluate with `evalMode` (curricula stripped, all hidden cores) via `eval-suite`/`fork-training eval`; do not
  compare training-time greedy eval numbers (with curricula) directly to registry gate numbers.
- Keep fixed seeds separate: gate seeds 9700000/9200000; holdout 9600000.
- 100-game smoke is for iteration; promotion requires 500–1000 games per seed (hidden clear on act2 is sparse).
- After any engine/env/table/genrs change, create new registry entries and re-baseline; do not mix legacy/aligned metrics.

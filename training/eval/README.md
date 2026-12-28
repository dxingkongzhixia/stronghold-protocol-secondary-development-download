# Training evaluation suite + checkpoint registry

Full evaluation documentation is in [`../docs/EVALUATION.md`](../docs/EVALUATION.md); this file is the CLI/schema reference.

`training/tools/eval-suite.mjs` runs **paired multi-seed greedy evaluations** for any training version and
checkpoint, and records the scored checkpoints in [`training/eval/registry.json`](registry.json). It reuses
[`training/tools/fork-training.mjs`](../tools/fork-training.mjs) (`versionInfo`, `trainingLayout`, `alphaarkForkEnv(P,
{ net, evalMode: true })`) and drives the Rust `sh_env` binary directly — no Python is involved. Version profiles and
staging/table layout are described in [`training/profiles/`](../profiles/) and [`training/README.md`](../README.md).

Existing `training/.runs/fork-*` directories are only read (for baseline registration); new runs are written under
`training/.runs/eval-suite/`.

## Commands

```powershell
# Run a greedy eval (one sh_env run per seed at the largest game count, summaries for every --games tier)
node training/tools/eval-suite.mjs run --version act2autochess --net training/.runs/fork-act2/runs/ppo-fork-act2o/cur `
  --seeds 9700000,9200000 --games 100/500/1000 --jobs 10 --tag act2o-eval
#   add --register to also record the run in training/eval/registry.json
#   --out <dir> defaults to training/.runs/eval-suite; --net defaults to training/models/econ-v0.3.1

# Register an existing eval-suite run, or existing sh_env/fork-training eval directories
node training/tools/eval-suite.mjs register --from-run training/.runs/eval-suite/act2o-eval
node training/tools/eval-suite.mjs register --version v3_1_1 --net path/to/cur `
  --run-dir training/.runs/fork-v3_1_1/runs/eval-v3_1_1-9700000,training/.runs/fork-v3_1_1/runs/eval-v3_1_1-9200000 `
  --tag baseline-v3_1_1 --kind baseline --iteration 11

# List / rank registry entries and compare baseline vs candidate on paired seeds
node training/tools/eval-suite.mjs list [--version act2autochess] [--games 500] [--json]
node training/tools/eval-suite.mjs compare --baseline baseline-v3_1_1 --candidate my-new-run `
  [--games 500] [--seeds 9700000,9200000] [--bootstrap 2000] [--json]
```

`register` options: `--kind baseline|candidate`, `--iteration N`, `--parent <key|name>`, `--notes <text>`, `--state
<state.pt>` (auto-detected as `state.pt` beside the net prefix when present), `--registry <file>`, `--alphaark <root>`.

## Run outputs

`<out>/<tag>/<version.short>/seed-<seed0>-g<maxGames>/` contains `sh_env`'s `games.json` (plus its small arrays),
`stdout.log`, `stderr.log`, and the suite's artifacts:

- `games.jsonl` — one compact line per game: `seed, ok, err, R, dmg, surv, dead, faWin, hidden, hcClear, fa, hc,
  hidSum, rounds`.
- `summary.json` — summary metrics at the largest game count plus `tiers` for each `--games` tier, the parsed `sh_env`
  `gen` object (when printed), version/net/key metadata.
- `<out>/<tag>/run.json` — manifest (`tag`, `version`, `netPrefix`, `statePt`, `fingerprint`, per-seed `outputs`) used by
  `register --from-run`.

## Summary metrics

`games[]` entries with `real` and without `err` are aggregated; errors are counted in `errors`.

| field | meaning |
|---|---|
| `R`, `median` | mean / upper-median of per-game `R` (same as `sh_env` stdout) |
| `dmg`, `surv` | mean `final.dmg` / `final.surv` |
| `dead`, `faWin`, `hidden`, `hcClear` | fractions of `real.dead`, `real.win`, `real.hid`, `real.hcl` |
| `hiddenReach` | alias of `hidden` |
| `fa`, `hc` | mean `real.fa`, `real.hc` (progress) |
| `faProgress`, `hcProgress` | aliases of `fa`, `hc` |
| `hidSum` | `{ mean, median, p90, max }` of `real.hidSum` over ok games (0 when absent) |
| `gen` | `sh_env` placement-generator counters when present in stdout/games.json, else `null` |

## Selection ranking

Entries are ranked by the tuple (first differing field wins):

`hcClear` desc → `hiddenReach` desc → `faWin` desc → `faProgress` desc → `dead` asc → `dmg` desc → `R` desc →
`median` desc; ties break by key. `list` uses the aggregate of each entry's per-seed summaries (optionally at
`--games N`).

## Registry schema (`training/eval/registry.json`)

```jsonc
{
  "schema": 1,
  "entries": {
    "<key: sha256(netHash + version + envHash + tablesHash + genrsHash)>": {
      "key": "…", "name": "baseline-v3_1_1", "tag": "baseline-v3_1_1",
      "kind": "baseline", "version": "act3autochess@V3_1_1", "versionShort": "v3_1_1",
      "netPrefix": "training/.runs/…/cur", "netBinary": "…", "netJson": "…/cur.json",
      "netHash": "sha256(prefix file + prefix.json)", "statePt": "…/state.pt",
      "iteration": 11, "parent": null, "notes": "…",
      "fingerprint": { "version": "…", "versionShort": "…", "netHash": "…",
                       "envHash": "…", "tablesHash": "…", "genrsHash": "…" },
      "seeds": {
        "9700000": { "seed": 9700000, "games": 100, "summary": { /* metrics above */ },
                     "tiers": { "100": { /* metrics */ } },
                     "runDir": "training/.runs/…", "gamesPath": "…/games.json",
                     "source": "existing-run" }
      },
      "createdAt": "…", "updatedAt": "…"
    }
  }
}
```

The entry key hashes the checkpoint content (net prefix binary + `.json`), version id, the eval-relevant
`ECON_*`/`SH_*`/`ALPHAARK_PROFILE` environment (path-only values excluded), the tables content (`ECON_TABLES_DIR`
tree plus staged tables/loadout/simdata/DIY files) and the placement `.genrs` content (or `built-in`). Registering
the same content again merges/updates seed summaries under the same key.

## Paired comparison

`compare` pairs games by `seed` across the overlapping seed blocks (optionally capped by `--games N`) and reports
per-metric baseline/candidate means, paired mean difference, deterministic paired-bootstrap 95% CI (`--bootstrap
2000`, seed 1), and an exact two-sided McNemar p-value for binary metrics (`hcClear`, `hiddenReach`, `faWin`, `dead`).
It also prints the registry ranking for the same version. Pure helpers are covered by
[`test/tools/alphaark-eval-suite.test.js`](../../test/tools/alphaark-eval-suite.test.js).

## Outcome diagnosis

`training/tools/act2-diagnose.mjs --run <tag|seedDir|games.json> [--json]` breaks act2 eval games down by funnel stage,
hidden-core boss (actual `hcBoss` and counterfactual `br.x` branches), FA failure, dead rounds and round-14 composition;
see [`../docs/EVALUATION.md`](../docs/EVALUATION.md) and the 2026-12-28 report
[`act2-diagnosis-2026-12-28.txt`](act2-diagnosis-2026-12-28.txt). The act2 follow-up plan lives in
[`../docs/ACT2-NEXT-PLAN.md`](../docs/ACT2-NEXT-PLAN.md); its Phase 0 re-baselined plan2-net199 under the fixed reward
profile as `plan2-net199-500b-fixed` (tag `plan2-net199-500-rewardfix`, key `dace4e2f7387…`).

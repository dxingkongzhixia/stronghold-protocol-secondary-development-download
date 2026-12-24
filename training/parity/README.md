# Training parity / capability audit (Phase 1)

Own-training parity tooling. Phase 1 is a **read-only static audit** of the fork's data,
staged simdata and the Rust engine sources. It does not train, build Rust, run Python, edit
game data or replace any existing training tooling. The only possible write is the optional
`--json <path>` / `--out <path>` manifest file (or parity-check's `--json` stdout).

## Files

| file | role |
| --- | --- |
| `capability-manifest.mjs` | deterministic capability/gap manifest + human summary |
| `parity-check.mjs` | dry-run staging prerequisite audit and JS/Rust token/real parity plan |
| `README.md` | this boundary/usage/schema note |

## Runtime path detection

The scripts tolerate the `training/alphaark` -> `training/{engine,trainer,tools,tables,profiles}`
move by probing at runtime:

- **Rust engine**: `training/engine` if `training/engine/src` exists, else `training/alphaark/engine`.
- **Staging runs**: `training/alphaark/.runs`, then `training/.runs`, then `training/runs`
  (first existing directory; override with `--runs`).
- **Game data**: `data/` for `act2autochess`, `data/versions/act3autochess-v3_1/` for
  `act3autochess@V3_1`, `data/versions/act3autochess-v3_1_1/` for `act3autochess@V3_1_1`
  (override with `--data`).
- **Profiles/econ tables**: `training/profiles/<slug>.json` and
  `training/tables/versions/<tag>/` when present; otherwise they are reported as missing
  with the expected path.

### Simdata fallback order (documented fallback)

For each version the primary file is
`<runs>/fork-<short>/generated/simdata_<suffix>_diy_p1.json`:

| version | short | suffix | primary | staging fallbacks |
| --- | --- | --- | --- | --- |
| `act2autochess` | `act2` | `v3_1_1` | `fork-act2/generated/simdata_v3_1_1_diy_p1.json` | `unpruned_sim.json` |
| `act3autochess@V3_1` | `v3_1` | `v3_1` | `fork-v3_1/generated/simdata_v3_1_diy_p1.json` | `simdata_v3_1_test.json`, `simdata_v3_1_1_diy_p1.json` |
| `act3autochess@V3_1_1` | `v3_1_1` | `v3_1_1` | `fork-v3_1_1/generated/simdata_v3_1_1_diy_p1.json` | none |

If no staged simdata exists, the audit falls back to the raw version data (`data/` or
`data/versions/<slug>/`): stages, waves, record counts and `subProfessionId` values still
come from the raw JSON, but `simdata.available` is `false` and kitKey/tokenKit/hasKit
comparisons are reported as unavailable (`byPrefix`/missing arrays may be empty). Run
`node tools/alphaark/fork-training.mjs prepare --version <id>` to restore the staging file.

## Usage

```powershell
# human summary on stdout (no files written)
node training/parity/capability-manifest.mjs

# deterministic JSON manifest + summary
node training/parity/capability-manifest.mjs --json var/parity-manifest.json

# JSON only on stdout (no summary)
node training/parity/capability-manifest.mjs --json - --no-summary

# explicit roots (e.g. a moved checkout)
node training/parity/capability-manifest.mjs --engine training/engine --runs training/.runs --data data
```

Options: `--json <path>` / `--out <path>` (path `-` = stdout), `--repo <dir>`, `--engine <dir>`,
`--runs <dir>`, `--data <dir>`, `--no-summary`, `--help`. Unknown options exit `2`.

### Manifest schema (`schema: "training-parity-capability/1"`)

Deterministic: sorted arrays, no timestamps, repo-relative paths, fixed version key order
`act2autochess`, `act3autochess@V3_1`, `act3autochess@V3_1_1`.

- `repo`: detected engine/runs/data dirs, `stageAliasMap` (`act1`/`act2` -> `act2autochess`,
  `act3` -> `act3autochess`).
- `rust`: `sourceHash` (sha256 over sorted `src/**/*.rs` relative paths + bytes), `sourceFiles`,
  `baseVersion` (`version.rs`), `dispatch` (`kits/mod.rs` + `batch_a..batch_g`, `fork_custom`,
  `wisdel` per-file arm counts and `kitKeys`), `enemyKits` (`ekits.rs` `kit_for` arm/key counts),
  `tokenKits` (`tokens.rs` `token_kit` names + literal token ids), `subProfessions`
  (`professions.rs` explicit SUB arms), `markers` (`todo!`/`unimplemented!` by group plus
  comment todo/unsupported notes for items/bonds/garrisons).
- `profiles[versionId]`: training/reward profile, season/family, modes count, econ version and
  detected table dir, DIY/plugin support, profile JSON metadata when present.
- `versions[versionId]`:
  - `dataDir`, `content` counts (items/bonds/garrisons/bands/effects);
  - `simdata`: `available`, `source` (`staging` | `staging-fallback` | `raw-data-fallback`),
    `path`, `sha256`, `loadoutSha`, `potential`, `counts` (chess entries/ids/kitKeys, tokens,
    tokenKitIds, enemies/hasKit, stages, subProfessions, diy/standIns/gameWaves), `tried`;
  - `stages`/`waves`: counts, `byPrefix` (`act1`/`act2`/`act3`/`other`), ids, stage aliases;
  - `capabilities`:
    - `chessKitKeys`: simdata unique kitKeys vs Rust dispatch keys (`missing` = keys that fall
      back to the Rust generic kit; `unused` = Rust arms not present in this version's simdata);
    - `subProfessions`: simdata `game.jsTables.subProfessions` vs explicit Rust match arms
      (`missing` = known JS subs that would hit the Rust `todo!` catch-all);
    - `tokenKitIds`: `game.tokenKitIds` covered through `jsTables.tokenIds` names or literal
      token ids in `tokens.rs` (`missing` sorted ids);
    - `enemyKits`: simdata `enemies[k].hasKit === true` vs `ekits.rs` key arms (`missing`);
    - `todoMarkers`: counts by group and comment-note counts.
- `summary`: `counts`, `perVersion` counts, and `missing.{chessKitKeys,subProfessions,tokenKitIds,enemyKits}[versionId]` arrays.

## Parity check skeleton

```powershell
node training/parity/parity-check.mjs --version act3autochess@V3_1_1
node training/parity/parity-check.mjs --version act3autochess@V3_1_1 --json
```

`parity-check.mjs` is dry-run only (no cargo/Python/training). It checks the staging
prerequisites for one version (simdata, tables, DIY tables/pool, placement genrs, `sh_env`
binary, optional econ weights/trainer), prints `stagingReady` / `staticGapCount` and the
capability gaps from the manifest, and lists what is needed for JS<->Rust parity
(`readyForRealParity` stays `false` in Phase 1 because the replay harness below is not wired):

1. **Static/token parity**: `tokenKitIds` / kit keys / SUB profiles / enemy `hasKit` are
   compared statically by `capability-manifest.mjs`; remaining `missing` ids are the exact
   Rust arms to add before a token/battle parity run is meaningful.
2. **Real (battle) parity**: not wired in Phase 1. Phase 2 must add a replay/trace harness
   comparing JS `simrun` and Rust `sh_env`/`sim_check` on the same seed, loadout, stage and
   battle input, using the same staging files (`--manifest <path>` can reuse a saved manifest).

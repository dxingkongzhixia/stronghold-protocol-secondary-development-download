# Training parity / capability audit (Phase 1) + battle parity (Phase 2)

See [`../docs/ENGINE.md`](../docs/ENGINE.md) for the full engine alignment/rule contract and [`../docs/OPERATIONS.md`](../docs/OPERATIONS.md) for the runbook.

Own-training parity tooling. Phase 1 is a **read-only static audit** of the fork's data,
staged simdata and the Rust engine sources. Phase 2 adds a runnable **fixed-seed JS <-> Rust
battle corpus** (`battle-parity.mjs`): it generates small rehearsal battles from the staging
loadout, traces JS via `training/engine/tools/synth_ref.mjs`, compares Rust via
`training/engine/target/release/sim_check`, and reports matches, field differences and
separate capability gaps. Neither phase trains, builds Rust, runs Python, edits game data or
replaces existing training tooling. Writes are limited to optional JSON output files and
battle-parity's temporary work directory (`--keep` keeps it).

## Files

| file | role |
| --- | --- |
| `capability-manifest.mjs` | deterministic capability/gap manifest + human summary |
| `parity-check.mjs` | dry-run staging prerequisite audit and JS/Rust token/real parity plan |
| `battle-parity.mjs` | Phase 2 deterministic fixed-seed JS/Rust battle trace/compare harness (CLI + pure helpers) |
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
2. **Real (battle) parity**: implemented as the Phase 2 foundation below (`battle-parity.mjs`).

## Phase 2 battle parity (`battle-parity.mjs`)

`battle-parity.mjs` is a deterministic fixed-seed battle corpus parity harness. It does not rebuild
Rust, run training or use a model. The default path is one or more versions (default
`act2autochess`) x `--max` fixed scenarios per version (default `2`) x normal round-1 rehearsal
battles.

### What it does

1. **Resolve staging artifacts** for the version: `<runs>/fork-<short>/generated/simdata_*.json`
   (with the existing simdata fallbacks), `tables_*.json` (loadout + `loadoutSha`), and the staged
   repo `<runs>/fork-<short>/repo` when present. JS side uses that staged repo's data/server code
   via `SP_REPO`; if the repo directory is absent it falls back to the main checkout and records a
   `staging-repo-fallback` todo gap. The Rust binary is
   `training/engine/target/release/sim_check(.exe)` (must already be built).
2. **Build the deterministic plan** (`buildScenarioPlan`, pure): sorted `tables.loadout` entries,
   `LINEUP_SIZE=4` sliding window per scenario, scenario `i` seed `(baseSeed + i) >>> 0 || (i + 1)`
   with base seed `--seed` (default `20261224`, 0 normalizes to 1), scenario id `bp-<short>-<i>`,
   mode `mode_single_20`, round 1, first usable normal stage of the mode's stage list (rotated by
   `i`), and the round's real `buildNormalWave` template/spawns/routes with `ownerPlayerId='p1'`.
   The child process (`--internal-emit-specs`) runs with the selected version's JS data/server
   code, resolves each unit's loadout through `resolveRecordLoadout` (potential 1, default
   cultivation), places units on legal deploy tiles (melee on the enemy ground path, ranged beside
   it), and writes `specs.jsonl` + `plan.json`.
3. **JS reference trace**: `node training/engine/tools/synth_ref.mjs <specs> <ref> --version <id>`
   with `SP_REPO=<jsRepo>`; produces per-tick FNV state hashes, 30-tick full-state checkpoints,
   end state and handler-error counts (the same sim_check record layout).
4. **Rust compare**: `<sim_check> <simdata> <ref> --all`; parses `identical`, first-difference,
   `panicked` and skipped lines plus panic summaries.
5. **Field-level detail**: if a first difference falls off the 30-tick JS checkpoints (or the line
   had no unit detail), the harness runs `simone.mjs --line <i> --dump <tick>` (JS full state)
   and `sim_check ... --line <i> --dump <tick>` (Rust full state), then `diffFullState` reports the
   exact unit/field mismatch (`buffs`, `hp`, `x`, `y`, `sp`, etc.).
6. **Report**: deterministic JSON (`schema: "training-battle-parity/1"`) and human lines. Mismatches
   (`mismatches`, `fieldCounts`) are separate from capability gaps / unsupported / todo notes
   (`capabilityGaps`, `boundaries`). Exit code: `0` all identical or `--dry-run`; `1` mismatch,
   panic, skipped JS-error, blocker or error; `2` bad CLI.

### Commands

```powershell
# plan/prerequisites only (no node/sim_check battle work, no writes)
node training/parity/battle-parity.mjs --version act2autochess --max 2 --dry-run

# small real corpus: act2 first (default version/seed/max; exits 1 on any mismatch)
node training/parity/battle-parity.mjs

# explicit both versions, JSON file + human stdout
node training/parity/battle-parity.mjs --version act2autochess,act3autochess@V3_1_1 --max 2 --seed 20261224 --out var/battle-parity-report.json

# JSON only on stdout, keep temp specs/plan/ref for debugging
node training/parity/battle-parity.mjs --version act2autochess --max 1 --json --keep

# pure helper tests + Phase 1 audit tests (no binary dependency in default test)
node --test test/training/battle-parity.test.js test/training/parity-audit.test.js
npx eslint training/parity/battle-parity.mjs test/training/battle-parity.test.js training/parity/parity-check.mjs
```

Options: `--version <id>[,<id>]` (repeatable; aliases `act2`/`covenant`, `v3_1`, `v3_1_1`; also
`act3autochess@V3_1`, `act3autochess@V3_1_1`), `--max <n>`, `--seed <n>`, `--dry-run`, `--keep`,
`--json` (JSON on stdout), `--out <path>` (JSON file; `--out -` also prints JSON), `--repo/--engine/
--runs/--data` (same root overrides as `parity-check.mjs`). Unknown options/trailing bad values
exit `2`.

### Report schema (`schema: "training-battle-parity/1"`)

Deterministic: no timestamps; paths are repo-relative; field maps are sorted; the temp work dir is
omitted unless `--keep` (then `workDir` is included only for debugging).

- `dryRun`, `seedBase`, `maxPerVersion`, `boundaries` (static todo/unsupported notes).
- `versions[]`: `version`, `status` (`ok` | `mismatch` | `error` | `blocked` | `dry-run`),
  `artifacts` (`stagingDir`, `simdata`, `simdataSha256`, `tables`, `loadoutSha`, `loadoutEntries`,
  `jsRepo`, `jsRepoKind`, `simCheck`, `synthRef`, `simone` + presence flags), `plan`,
  `scenarios[]` (`id`, `seed`, `stageId`, `waveId`, `modeId`, `round`, `ticks`, `rustTicks`,
  `firstDifferenceTick`, `status`, `fields`, `note`), `counts` (`planned/executed/identical/
  mismatched/panicked/skipped/jsErrors`), `mismatches[]`, `fieldCounts`, `capabilityGaps[]`,
  `commands` (relative templates).
- `summary`: aggregated counts, `blockers` (missing/invalid prerequisites), `capabilityGaps`,
  `dryRun`, `ok` (`true` only when every executed version is `ok` with no mismatch/panic/skip/JS
  error/blocker; `true` for dry-run).

Capability gaps are classified with `kind`: `missing-prerequisite`, `invalid-prerequisite`,
`spec-generation-failed`, `js-trace-failed`, `js-battle-error`, `rust-panic`, `sim-check-failed`,
`missing-result`, `sim-check-summary-mismatch`, and `todo` notices such as
`staging-repo-fallback`. A Rust panic (for example a missing simdata def / `todo!`) is reported
there rather than as a field mismatch but still makes the run fail.

### Boundaries / current findings

Current boundaries (also emitted in `boundaries`):

- **Not wired yet (`todo`)**: live mid-match capture with `SH_DUMP_BATTLES` / `sh_env` (a real
  `sh_env` match -> `synth_ref`/`jsref` -> `sim_check` pipeline). This foundation compares fixed
  rehearsal specs generated from staged tables/loadout; it does not claim policy/eval or
  `sh_env` smoke parity.
- **Scenario coverage (`unsupported`)**: normal round-1 battles with 4 operators from the staging
  loadout only; no items, bonds, bands, DIY picks, stand-ins, token placements, boss/hidden/unite
  fields or native multi-region maps yet.
- **Digest fields outside `full_state` (`todo`)**: `sim_check`'s digest mixes per-player DP and team
  LP, but `full_state` serializes units only. A digest-only difference whose unit `full_state`
  matches is reported with that limitation instead of a field.
- **Prerequisites**: `sim_check(.exe)` and `sh_env(.exe)` are built artifacts (not committed);
  staging `generated/` and `repo/` must exist (`node training/tools/fork-training.mjs prepare
  --version <id>`). Missing prerequisites are reported as capability gaps and exit `1` in a real
  run (not silently skipped).

Corpus selection:

```powershell
# default: 1 scenario per requested version (repeat --version or use --version all)
node training/parity/battle-parity.mjs --version act2autochess --max 1 --seed 20261224
# broad: all three versions x up to 3 scenarios each = 9 rotated-stage battles
node training/parity/battle-parity.mjs --corpus broad --json --out training/.runs/parity-broad-after.log
```

Actual smoke run recorded on 2026-12-24 before the Rust kernel fixes (staging snapshot + release
`sim_check.exe`; rerun to refresh, numbers are not a hard-coded parity claim):

```powershell
node training/parity/battle-parity.mjs --version act2autochess,act3autochess@V3_1_1 --max 2 --seed 20261224
# summary: versions=2 planned=4 executed=4 identical=1 mismatched=3 panicked=0 skipped=0 jsErrors=0
# act2autochess         : 2/2 mismatched; first diff ticks 901 (unit 8 buffs: JS has cetsyr:tie:4, Rust not)
#                         and 182 (unit 8 buffs: Rust has qiubai_talent_1[damage], JS not); js ticks 789 vs rust 771
# act3autochess@V3_1_1  : 1/2 identical (bp-v3_1_1-0, 817 ticks); 1 mismatch at tick 553
#                         (unit 10 buffs: Rust has qiubai_talent_1[damage], JS not); ticks 768/768
```

Fixes ported on 2026-12-25 from those diffs:

- `cetsyr` S2 mote hit now applies the fork JS `cetsyr:tie:<unit.id>` buff (duration, refresh/replace,
  source unit) after the shield bind.
- `qiubai` rewritten to `trait.after_hit` matching fork JS ordering (module then talent gap damage,
  then first-hit/probability bind), removing the temporary `qiubai_talent_1[damage]` /
  `qiubai_e_002_t[damage]` buffs and `install_lord_arts_addition`.
- `funnel` ranged sub-profession final projectile uses `drone` (speed 16 instead of 11), matching JS
  attack projectile timing.

After rebuilding the opt1 `sh_env.exe` + `sim_check.exe` binaries, recorded broad corpus result:

```powershell
node training/parity/battle-parity.mjs --corpus broad --json --out training/.runs/parity-broad-after.log
# planned/executed=9 identical=9 mismatched=0 panicked=0 skipped=0 jsErrors=0 blockers=0 capabilityGaps=0 ok=true
```

The smoke uses `training/.runs/fork-{act2,v3_1,v3_1_1}/generated` + their staged `repo/` snapshots; the
mismatch fields above are the actual reported differences, not inferred. `--dry-run` on the same
tree reports `planned=6` for the three default versions (`--corpus broad` plans 9), `blockers=0`,
`capabilityGaps=0`.

## JS↔Rust 对齐收口（2026-12-25）

- `battle-parity.mjs` 新增 `--env-mode both|plain|eval`（默认 both）：plain 是裸 `sim_check` 环境，eval 通过 `alphaarkForkEnv(..., evalMode:true)` 生成真实训练/评估环境；每一侧分别统计并报告。
- 修复后 broad 3 版本 × 3 场景在 plain 与 eval 环境均 9/9 identical（`SH_REAL_FIXES=''`、act2 `SH_ITEM_ROW=0`、规程 `1`）。
- `diag-net-gap.mjs`：JS 网络教师（genrs 布局，经 `sh_gen`）vs Rust `sh_env policy` 同种子逐步对拍；`--run --games 5 --seed 9700000 [--net PREFIX]` 检查 token/候选/动作流与完整 real 结果。
  - 2026-12-25 act2o 与 act2p 各自 seeds 9700000–9700004：5/5 种子 token 流/候选/动作逐步一致、real 结果完全一致（act2o fa .7078/.2512/.8569/.4839/0；act2p 212/173/188/200/153 步全匹配）；隐藏核心分支 smoke（seed 9200006）两条额外分支 27/27 步一致。
  - 对齐内容：staging 刷新与 11 关键文件哈希校验、SP draft `mode_single_20→mode_single_abyss` 别名、JS/Rust 候选阅读顺序、`scoreLineup` 公式验证（1500 随机局面 0 差）、Rust `equipHand=false`、tuning boost、Rust 独有 real/dev fixes 关闭、boss_3/boss_6/boss_1/boss_7/garrison/tier4 SP 光环/attack 结算/SERVER_PREP_START→RoundStart/refresh 保留 shop.frozen/act2 物品 effect key 等。
- 尚未覆盖：onArt 两个不可达 item key、JS 缺失的 `turbo` item、`child` 召唤物计数/`punish`/`brass`/`thorns` V3_1 等个别 kit 细节；插件/Keel/脚本仍不支持。

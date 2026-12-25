# Rust Training Engine & JS↔Rust Alignment

`training/engine/` is a vendored, heavily fork-adapted descendant of the AlphaArk Rust simulator (`sh_env`). It is
not the game server; the fork's Node engine (`server/sim`, `server/match`) is the rule/data source of truth. This
document records what was changed for the fork, how alignment is enforced, and where the remaining boundaries are.

## 1. Engine binaries and source map

- `training/engine/src/bin/sh_env.rs` — main environment/policy/eval/serve binary (rollouts + policy evaluation).
- `training/engine/src/sim/` — battle simulator: `attack.rs`, `content/{bosses,kits,items,garrisons,enemies,ekits,
  professions,tokens,devices}.rs`, etc. Fork ports live especially in `content/kits/{batch_e,batch_f,batch_g,
  fork_custom,wisdel,chess3}.rs`, `content/bosses.rs`, `content/tokens.rs`, `content/garrisons.rs`, `professions.rs`.
- `training/engine/src/{player,env,teach,data,econ,choices,ev}.rs` — economy/prep/round/battle orchestration, data
  loading, attention tokens/candidates/score, SP drafts, hooks; `econ/remote.rs` — GPU inference client.
- `training/engine/src/bin/sim_check.rs` + `sh_gen.rs` — parity checker (battle spec JS trace vs Rust) and placement
  generator decoder used by the JS teacher (`sh_gen`).
- `training/engine/tools/` — table/data generators (`gen_tables.mjs`, `gen_diy.mjs`, `gen_simdata.mjs`) and JS
  reference helpers used by parity.

Fast dev build (opt-level 1, no LTO, 16 codegen units, no debug) is the supported local workflow; see
[`OPERATIONS.md`](OPERATIONS.md). Full O3/LTO is impractically slow on the target workstation.

## 2. Fork adaptations already ported

- **Data/content**: native 36×55 → standard 19×21 stage/wave conversion (`fork-data.mjs`); act2 298/596 operator
  definitions, 11 enemy kits, 44 turrets, garrisons, legacy kits (`batch_e` 22 ops, `batch_f` 46, `batch_g` 5,
  `wisdel`, `fork_custom`), season-one bonds/items/tokens, 5 hidden legacy ops excluded as DIY-only.
- **Tokens/subprofessions**: all 27 `tokenKitIds` (10 ported 2026-12-24: vodfox_doll, beewax_oblisk, rosmon_shield,
  swire2_gdtrap, ulpia_block, angel2_target, svash2_eagle1-3, sbell2_icetgt) and `bearer` subprofession; manifest now
  reports 27/27 tokens, 68/68 subProfessions, chess/enemy kitKeys missing 0 for all three versions.
- **Act2 rules**: `ECON_BAND=band_amiya`, `ECON_DIY=0`, hidden cores `boss_8/9/10`, stage aliases
  `act1/act2 m01..m04 → existing slots` in JS and Rust tokenizers, localized act2 econ tables.
- **Item hand semantics**: `Data::equip_hand()` reads `version.rules.equipHand` / `economy.equipHandSize`. For act2
  (`equipHand=false`) items share the 10-slot hand; `temp[0..5]` is the visible overflow window with prep deadlines,
  any temp blocks Ready, JS `_fillHandFromTemp` order, hand/temp equip rules, `item_cards()` hand-only. Regulation
  versions keep `equipHand=true` (separate 5-slot equipment row). `SH_ITEM_ROW` is `0` for act2, `1` otherwise.
- **Difficulty layer**: `data/tuning.json` boost loaded by `Data` — from round 5 enemies ×1.3 HP/ATK; Final Assault
  leaders ×1.4 pool HP/ATK/DEF/RES including parts/mid-fight summons; `boss_pool_hp` matches JS
  `bossPoolHp`/`bossPoolShare`. V3_1/V3_1_1 `tuning.json` has no boost (official numbers unchanged).
- **Combat/leader parity**: boss_1/3/6/7/10 kit fixes, lion tick-driven decree, helm/deer ability autocast, garrison
  `requireActiveOf`/`SERVER_PREP_START`/`SERVER_FRONT_SAME_EFFECT_PREP_START`, tier4/5 SP aura cadence, attack
  mitigation ordering + `hp_amount` hitCount, `incantationmedic`, `sunbr` heal bonus, `ab:hitShield` counter,
  `titi` S3 insertion-ordered sleep map, `layerGainsEnabled` from data, `SERVER_PREP_START → RoundStart`,
  `refresh_js` keeps `shop.frozen`, `contentInfo` flags `timeScale` matching JS.
- **Economy/attention**: candidate ordering by board reading order in JS+Rust, scoreLineup formula verified
  bit-identical on 1500 randomized act2 states, act2 item effect keys (16 prep + 2 battle; only 2 `onArt` keys
  unreachable in the training action space), SP draft `mode_single_20→mode_single_abyss` schedule alias in JS staging
  + Rust, tokenizer stage aliases.
- **Rewards/evaluation hooks**: fork reward profiles, inverse time bonus, hidden-gate hinge shaping, evalMode
  curricula stripping, hidden-core branch weights (`SH_HC_BRANCH`, `boss_8/9/10` for act2; 6 cores for regulation),
  `SH_CORE_CHOICE=model`, deterministic genrs layouts.

## 3. Environment switches (aligned defaults in `alphaarkForkEnv`)

| Env | Value | Reason |
|---|---|---|
| `SH_REAL_FIXES` | `''` | All 25 flags are Rust-only approximations/inert relative to fork JS (`fixedstep`, `fpdamage`, `fpmove`, etc. diverge from JS main engine) |
| `SH_DEV_FIXES` | `haruka,mirror,mephis,jieyun,ursus` | Only dev fixes the fork JS natively implements; never `all` |
| `SH_LIVE_LAYERS` | `''` | Rust-only prep-end layer order diverged from JS (score/layer tokens) |
| `SH_OFFER_LOCK` | `''` | JS `cands.mjs` does not gate shop bar while an offer waits |
| `SH_COCOON_FIX` | `''` | Rust-only upstream #1094; JS keeps per-tick dodge refresh |
| `SH_ITEM_ROW` | `0` act2 / `1` regulation | Legacy flag; actual behavior is data-driven by `equipHand` |
| `SH_NO_AUTOSELL` | `1` | Matches fork `botAlphaArk` default (full hand stays full) |
| `SH_ENEMY_BUFFS` | `''` | Fork reads `config.mode.enemyScale`, not AlphaArk recorded buffs |
| `SH_MAP_FEAT` | `1` | Stage/tile map features used by training |
| `ECON_OFFER_WAIT` | `1` | Matches JS offer phase rule |
| `ECON_NO_ITEM_SELL` / `ECON_ITEM_DESTROY` | `1` / `0` | Matches JS defaults |
| `ECON_NOHUNT` | `1` | Matches JS `_botFaHunt = round` |
| `ECON_LINEUP14`, `SH_BOSSES` | `1` | Reporting/telemetry alignment |
| `ECON_MORPHFEAT/OFFER_FEAT/MERGE_FEAT` | `1` | Matches JS `botAlphaArk` tokenizer/cands features |
| `ECON_DIY`, `ECON_BAND`, `ECON_TABLES_DIR`, `SH_SIMDATA/TABLES/LOADOUT/DATA_DIR`, `SP_REPO`, `NET`, `GENRS`/`ECON_GEN_RS` | profile-driven | Data/paths/runtime plumbing |

Callers can override via environment where an experiment explicitly needs it, but registry/eval baselines assume the
aligned defaults.

## 4. Parity tooling and acceptance

- **Step-by-step JS teacher vs Rust** — `training/parity/diag-net-gap.mjs`:
  - default (no flag): static audit of staging freshness, stage aliases, equipHand data-driven status, tuning boost,
    teacher layout resolution and eval env switches;
  - `--run --games N --seed S --net PREFIX`: runs JS `act2-teacher --teacher net` (genrs layout via `sh_gen`) and Rust
    `sh_env policy` with eval env, compares per-step token/candidate/action stream and full `real` record.
  - Current verified result (2026-12-25, final opt1 binary 22:56): **act2o and act2p each 5/5 seeds fully identical**
    (act2p steps 212/212, 173/173, 188/188, 200/200, 153/153; act2o 181/183/182/170/138); no first token/candidate/
    action divergence; hidden branch smoke seed 9200006 extra branches 27/27 steps identical.
- **Battle parity** — `training/parity/battle-parity.mjs`:
  - `--corpus broad` = 3 versions × up to 3 rotated-stage scenarios = 9; `--env-mode both|plain|eval` runs `sim_check`
    with both bare env and `alphaarkForkEnv(evalMode:true)`. Broad corpus passes **9/9 identical in both env modes**.
- **Capability manifest** — `training/parity/capability-manifest.mjs` scans simdata/Rust dispatch and reports gaps;
  current missing kitKeys/enemy kits/token kit ids/subProfessions = 0. Remaining todo markers are mostly unselected
  alternative kit skills, generic summons/unknown token paths, enemy kit/garrison edge markers.

### Known boundaries (explicit, not silently ignored)

- Plugin Keel/DSL/script battle hooks are not supported in Rust. Data-only plugin composition is limited to the
  configured profile path (V3_1_1 data-only plugin); script/sim plugins are rejected with `PLUGIN_UNSUPPORTED_FOR_RUST`.
- Two act2 item keys are `onArt`-only and unreachable in the training action space (`trap_create_self_choice`,
  `trap_copy_front_char`).
- Some kit details remain outside the current env switches and parity corpus (e.g. `child` summon counting split,
  `punish`/`brass` cadence, `mostbond` sold trigger, `tumors`/agactr procedural kits, `thorns` V3_1, JS-missing
  `turbo` item). Parity corpus covers selected fixed-seed battles and two act2o/act2p 5-seed trajectories, not every
  possible team/boss/plugin combination.

## 5. How to change the engine safely

1. Identify whether the bug/feature is a **fork JS rule** (`server/sim`, `server/match`) or a **training-only**
   feature. If JS is truth, port Rust; never change JS game rules just to fit training.
2. Add a focused unit test (Rust `#[cfg(test)]` / node parity tests) and run the smallest relevant check:
   `cargo test --offline --lib <filter>`, `cargo check --offline --lib --bins` (fast dev target; no release overwrite
   needed for checks).
3. Rebuild opt1 binaries with the build command in [`OPERATIONS.md`](OPERATIONS.md).
4. Run:
   ```powershell
   node training/parity/battle-parity.mjs --corpus broad
   node training/parity/diag-net-gap.mjs --run --games 5 --seed 9700000 --net <absolute cur prefix>
   ```
   Run both active act2 nets when touching economy/battle rules.
5. If env/rule changes alter eval numbers, re-run `eval-suite` baselines and register new entries; old registry entries
   are historical and must not be compared as same-env results.

# Architecture of the Bot Training Subproject

## 1. System boundary

```
┌──────────────────────────── Fork repository (truth) ───────────────────────────┐
│ server/ + shared/ + data/ + tools/                                             │
│   Node.js match / sim / botAlphaArk / attention inference / tables generators  │
└───────────────┬────────────────────────────────────────────────────────────────┘
                │ prepare (fork-data.mjs + engine/tools/gen_*.mjs)
                ▼
┌──────────────────────────── training/ (independent subproject) ───────────────┐
│ tools/      Node CLIs: fork-training, fork-data, eval-suite, placement-gate,   │
│             act2-teacher, profiles, models, parity scripts                     │
│ profiles/   Declarative per-version config (reward, curricula, tables, genrs)  │
│ engine/     Rust sh_env + sim_check + sh_gen + table generators (GPL)          │
│ trainer/    Python PPO/BC/placement RL + JS attention/tokenizer runtime        │
│ tables/     Tracked localized economy tables for v3_1_1 / v3_1 / act2autochess │
│ models/     External CC BY-NC weights (gitignored)                            │
│ .runs/      Prepared staging snapshots + run outputs (gitignored)              │
│ eval/       registry.json + evaluation CLI reference                           │
│ parity/     battle-parity.mjs, diag-net-gap.mjs, capability-manifest.mjs       │
│ docs/       This documentation set                                            │
└────────────────────────────────────────────────────────────────────────────────┘
```

Legacy compatibility: `tools/alphaark/*.mjs` are forwarding shims; `training/alphaark/` is a pointer/fallback
directory (README/env/models fallback). A legacy external AlphaArk checkout can still be passed with
`--alphaark`/`ALPHAARK_ROOT` and is resolved as `engine/`, `training/econ/`, `training/train/`, `models/`.

## 2. Data flow

1. **Profiles**: `training/profiles/<version>.json` selects the fork data version, econ version tag, localized
   tables, reward/curricula defaults, evaluation curricula, band strategy, placement generator and alias notes.
2. **Prepare/staging**: `node training/tools/fork-training.mjs prepare --version <id>`:
   - refreshes `<out>/repo` with the fork's `server/`, `shared/`, `tools/`, `data/` and converted version data;
   - verifies key staged files against live sources (`STAGING_KEY_FILES` hash guard);
   - stages `mode_single_20`/choices aliases and per-version data (`act2`: `mode_single_20→mode_single_abyss`,
     `isDiy` placeholders stripped; `v3_1`: converted native 36×55 → standard 19×21);
   - generates `generated/{tables_<suffix>.json, diy_<suffix>.json, diy_pool.json,
     simdata_<suffix>_diy_p1.json}` using the fork's own server/generator code;
   - never writes tracked `data/`.
3. **Environment contract**: `alphaarkForkEnv(P, opts)` builds the unified env for eval/train/placement: staging
   paths, `ECON_VERSION`, `ECON_DATA_DIR`, `ECON_TABLES_DIR`, band/DIY, reward profile, curricula, feature flags
   and the aligned Rust/JS switches (see [`ENGINE.md`](ENGINE.md)).
4. **Rollouts**: `sh_env policy <out> <games> <seed> <netPrefix> <greedy> <jobs>` plays games. With GPU rollout
   inference (`ECON_INFER=1`), game threads send decisions to `infer_server.py` (Unix socket or Windows loopback
   TCP) while the Rust simulator remains CPU-bound. Rollout outputs `games.json` (including `real` outcome record)
   and token/candidate arrays (`tok`/step tensors) consumed by the PPO update.
5. **Training**: `trainer/econ/full/attn/ppo_attn.py` updates the attention net with PPO (GAE, clipped objective,
   KL/BC terms, value head), exporting `cur` (`cur.bin` + `cur.json`) and `state.pt`; optional GPU overlap runs the
   next rollout alongside the update.
6. **Evaluation & promotion**: `eval-suite.mjs` runs paired greedy evaluations on fixed seeds, stores summaries and
   registers checkpoints by content/env fingerprint in `training/eval/registry.json`. Placement generators go
   through `placement-gate.mjs` before installation.
7. **Runtime**: `server/match/botAlphaArk.js` and `shared/alphaarkStandardView.js` consume exported attention
   nets/placement views in the Node game server; `tools/botbench.mjs` runs JS-side evaluation. Rust and JS parity
   is verified by `training/parity/*`.

## 3. Directory map (tracked vs generated)

| Path | Tracked | Purpose |
|---|---|---|
| `training/tools/{fork-training,fork-data,profiles,models}.mjs` | yes | Prepare/smoke/eval/train/placement CLI, staging conversion, profile loader, weights manifest |
| `training/tools/{eval-suite,placement-gate}.mjs` | yes | Multi-seed evaluation/registry and generator gate |
| `training/tools/act2-teacher.mjs` | yes | Network/rule teacher trajectory collector (act2) |
| `training/profiles/*.json` | yes | Per-version configuration |
| `training/engine/` | source yes; `target/` ignored | Rust training engine (`sh_env`, `sim_check`, `sh_gen`) + table tools |
| `training/trainer/` | yes | PPO/BC/placement Python + attention JS runtime |
| `training/tables/versions/*` | yes | Localized economy tables (`cycle_dps2`, `zones`, `rates`, `loadout`, `full/vocab`, act2 builder) |
| `training/eval/` | yes | `registry.json`, README |
| `training/parity/` | yes | Battle parity, capability manifest, JS↔Rust diagonal tools |
| `training/docs/` | yes | This documentation set |
| `training/models/` | ignored | External weights (`econ-v0.3.1*`, `placement-v0.2.0*`) |
| `training/.runs/` | ignored | Staging snapshots (`fork-<short>/repo`, `generated`), runs, eval-suite, gate outputs |

## 4. Version profiles

| Profile | Version id | Econ version | Data source | Tables |
|---|---|---|---|---|
| `act3autochess-v3_1_1.json` | `act3autochess@V3_1_1` | `act3autochess@V3_1_1` | `data/versions/act3autochess-v3_1_1` | `training/tables/versions/v3_1_1` |
| `act3autochess-v3_1.json` | `act3autochess@V3_1` | `act3autochess@v3_1` | `data/versions/act3autochess-v3_1` | `training/tables/versions/v3_1` |
| `act2autochess.json` | `act2autochess` | `act3autochess@V3_1` | `data/` (root act2/covenant) | `training/tables/versions/act2autochess` |

`--version` accepts profile id, short tag (`v3_1_1`, `v3_1`, `act2`) or aliases (`covenant`). Each profile defines:
`rewardProfile`, `curricula`, `evalCurricula`, `placementGenrs` pattern, `band` (act2 `band_amiya`, regulation
`band_bonus`), `diy`/`stripDiy`, `tablesTag`, `stageAliasesNote`.

### Act2 specifics

- 298 operators / 596 defs after stripping 8 `isDiy` placeholder records; 44 turrets, 3 enemy kits, all garrisons.
- `ECON_BAND=band_amiya`, `ECON_DIY=0`, no DIY pool; hidden cores are `boss_8/9/10`; stages
  `act2autochess_m01..m04` map onto existing attention stage slots via `STAGE_ALIASES` (JS `attn.mjs` and Rust
  `econ/tokens.rs`).
- Reward/curriculum defaults are in `training/profiles/act2autochess.json`.

## 5. Key interfaces/contracts

- **Profile JSON** (`schema: 1`): loadable by `training/tools/profiles.mjs`; fields feed both Node tools and the
  Python/Rust env through `alphaarkForkEnv`.
- **Staging snapshot**: `<out>/repo` + `<out>/generated/*`; freshness checked against live key files. A stale
  snapshot is a hard error in the teacher and parity tools.
- **Net export**: `cur` binary (f32 LE) + `cur.json` spec (`tensors`, `off`, `dyn`, layers/heads); shared by Rust
  `sh_env`, Python `AttnNet`, and JS `attn.mjs`.
- **Placement genrs**: `SHGENRS4` bundle tagged with `ECON_VERSION` and tables; `sh_gen` decodes it for JS teacher
  layouts; `sh_env` uses it via `ECON_GEN_RS`/`GENRS`.
- **Game outcome `real` record**: `win, hid, hcl, fa, hc, faLp, faEndLp, hidSum, dead, round, lp, lvl, picks, pickMs,
  faBoss, hcBoss, bans, faSec, faRem, hcSec, hcRem, l14, lend` (Rust `env.rs` / JS teacher `buildTeacherReal()`
  produce identical key order).
- **Evaluation fingerprint**: `sha256(netHash + version + envHash + tablesHash + genrsHash)`; changing rules/env or
  staging invalidates comparability and creates a new registry entry.

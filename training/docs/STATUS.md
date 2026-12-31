# Current Status, History and Gap Register

_Last updated: 2026-12-28._

> act2（盟约）200 轮大训后的诊断与后续路线见 [`ACT2-NEXT-PLAN.md`](ACT2-NEXT-PLAN.md)（Phase 0 校准尺子 → Phase 1 三组受控 A/B →
> Phase 2 站位生成器/Boss 布局主战场 → Phase 3 条件/动作空间/规模）。

## 1. Current state

| Area | Status |
|---|---|
| Independent `training/` subproject layout | Done (Phase 0, commit `7288d40d1`) |
| Eval suite + registry + placement gate + teacher/BC v2 | Done (commit `9c374c91b`, subsequent fixes) |
| Rust token kits/bearer and commit 48cf62cff | Done; capability manifest missing kit/token/sub/enemy = 0 |
| JS↔Rust engine alignment (full parity) | **Done** (`22845ef33`): act2o and act2p 5/5 seeds full stream + outcome identical; broad battle parity 9/9 in plain+eval env; hidden branch smoke 27/27 |
| Aligned rules environment | Active defaults: `SH_REAL_FIXES=''`, `SH_DEV_FIXES=haruka,mirror,mephis,jieyun,ursus`, `SH_LIVE_LAYERS=''`, `SH_OFFER_LOCK=''`, `SH_COCOON_FIX=''`, `SH_ITEM_ROW` data-driven, `tuning.json` boost in Rust, `equipHand=false` for act2 |
| Old checkpoints | Trained under pre-alignment rules; aligned baselines registered with `aligned-*` names; old entries renamed `legacy-pre-alignment-*` |
| Aligned retraining | All three versions retrained on aligned engine: `act2-align3` 240→280 (hcClear 7.0%, hiddenReach 42.5%, FA win 48.5%, dead 13.5%, R 9.26), `v3_1-align1` (hcClear 52.0%, FA win 85.5%), `v3_1_1-align1` (hcClear 74.0%, FA win 94.5%); 2×100 evaluations registered |
| GPU rollout inference | Windows loopback TCP transport implemented; `fork-training train` defaults `ECON_INFER=1`/`ECON_INFER_EVAL=1`; jobs12 rollout ~46 s vs CPU 169–184 s; balanced CPU ~58%/GPU ~56% |
| Placement generator | Installed act2 `placement-act2.genrs` (NB229) kept; `placement-act2p-rl` candidate and clean NB226 failed old-env gate; candidate-only policy enforced |
| Teacher/BC | v2 pipeline functional; BC/BC-PPO still below best PPO; recollect on aligned env before adopting |
| Plan A strategy/placement | `nationalPlan.js`/`botNationalPolicy.js` P+S selection, `band_ioleta` ported, JS/Rust plan token features (`ECON_NAT_PLAN=1`), placement candidate rehearsal default 6; tests 53/53 pass; PPO `ppo-fork-act2-plan1` (40 iters) then `ppo-fork-act2-plan2` (200 iters from `net_023`, 0 errors); best `plan2-net199-500b` (key `c9c5c8e8668a…`, 2x500) hcClear 31.8% vs `plan1-net023-500` 25.0% (+6.8pp, McNemar p=0.0001), hidden 69.2% vs 62.4%, FA win 73.4% vs 68.1%, dead 7.2%, dmg 61.31 vs 57.79 (+3.52), R 13.815 vs 12.716 (+1.10); registry #1; holdout seed 9600000 (500 games) hcClear 35.6% vs plan1 net023 30.0%, hidden 65.0% vs 64.4%, FA 69.2% both, dmg 59.52 vs 58.58, R 13.681 vs 13.273; deployed 2026-12-27 to production pid 855803 (build d3809eceb8d4, model export-199) |

## 2. Current aligned baselines (2×100 games, seeds 9700000/9200000)

| Version | Checkpoint | hcClear | hiddenReach | faWin | faProgress | dead | dmg | R |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| V3_1_1 | `training/.runs/fork-v3_1_1/runs/ppo-fork-v3_1_1-align1/cur` | **74.0%** | **89.0%** | **94.5%** | **.9608** | 1.0% | **192.48** | **17.671** |
| V3_1_1 | `training/.runs/fork-v3_1_1/runs/ppo-fork-v3_1_1/cur` | 65.0% | 78.5% | 91.5% | .9431 | 0.5% | 163.65 | 16.551 |
| V3_1 | `training/.runs/fork-v3_1/runs/ppo-fork-v3_1-align1/cur` | **52.0%** | **65.0%** | **85.5%** | **.9071** | **4.5%** | **61.78** | **14.981** |
| V3_1 | `training/.runs/fork-v3_1/runs/ppo-fork-v3_1c/cur` | 29.5% | 40.0% | 80.0% | .8616 | 7.0% | 44.95 | 11.953 |
| act2 | `ppo-fork-act2-align12/cur` + refined placement genrs | **20.9%** | **60.0%** | **64.9%** | **.8340** | **7.7%** | **61.26** | **12.324** |
| act2 | `ppo-fork-act2-align10/cur` + refined placement genrs | 19.5% | 61.6% | 67.3% | .8394 | 8.1% | 60.53 | 12.333 |
| act2 | `ppo-fork-act2-align10/cur` + prior aligned placement-genrs | 19.1% | 60.5% | 65.1% | .8322 | 8.8% | 58.91 | 12.201 |
| act2 | `ppo-fork-act2-align9/cur` + new aligned placement-genrs | 18.0% | 59.0% | 65.2% | .8397 | 7.2% | 57.65 | 12.107 |
| act2 | `ppo-fork-act2-align8/cur` + new aligned placement-genrs | 15.6% | 55.4% | 61.5% | .8162 | 8.1% | 55.24 | 11.519 |
| act2 | `ppo-fork-act2-align8/cur` + old NB229 genrs | 12.7% | 52.8% | 58.4% | .8005 | 10.3% | 53.76 | 11.134 |
| act2 | `training/.runs/fork-act2/runs/ppo-fork-act2-align7/cur` | 9.2% | 52.3% | 57.7% | .8004 | 8.0% | 53.86 | 10.779 |
| act2 | `training/.runs/fork-act2/runs/ppo-fork-act2-align6/cur` | 8.4% | 48.8% | 57.8% | .7817 | 9.8% | 50.37 | 10.408 |
| act2 | `training/.runs/fork-act2/runs/ppo-fork-act2-align5/cur` | 7.6% | 46.2% | 53.3% | .7709 | 10.8% | 47.86 | 10.022 |
| act2 | `training/.runs/fork-act2/runs/ppo-fork-act2-align4/cur` | 6.8% | 42.6% | 50.6% | .7528 | 10.9% | 45.12 | 9.656 |
| act2 | `training/.runs/fork-act2/runs/ppo-fork-act2-align3/cur` | 7.0% | 42.5% | 48.5% | .7179 | 13.5% | 40.80 | 9.262 |
| act2 | `training/.runs/fork-act2/runs/ppo-fork-act2-align2/cur` | 3.5% | 23.5% | 37.0% | .6697 | 14.0% | 36.37 | 7.784 |
| act2 | `training/.runs/fork-act2/runs/ppo-fork-act2-align1/cur` | 2.5% | 20.5% | 36.5% | .6202 | 15.0% | 32.28 | 7.141 |
| act2 | `training/.runs/fork-act2/runs/ppo-fork-act2p/cur` | 0.5% | 19.0% | 28.5% | .5575 | 18.0% | 28.96 | 6.269 |
| act2 | `training/.runs/fork-act2/runs/ppo-fork-act2o/cur` | 1.0% | 10.0% | 19.5% | .5210 | 18.0% | 28.54 | 5.636 |

Legacy pre-alignment bests (not comparable): act2p gate 1000 games FA win 48.2%, hidden reach 22.1%, hcClear 6.2%,
dead 2.4%, R 9.72; V3_1 hcClear 36%, hidden 46%, R 12.69; V3_1_1 hcClear 80%, hidden 86%, R 17.84. The aligned engine is
harder (tuning boost, no Rust-only combat fixes, correct act2 equipment hand rules); models must be retrained in the
aligned environment.

## 3. Milestone history

| Date | Milestone |
|---|---|
| 2026-12-21 | Three-version training support and separate econ/placement models; fork reward/curricula/plugin guard |
| 2026-12-23 | Act2 Rust content ports (batch_e/f/g/wisdel/fork_custom, enemy kits, tokens, season-one bonds/items); JS/server act2 support; act2 teacher/BC pipeline |
| 2026-12-24 | Hinge hidden-gate reward shaping (`FORK_REWARD_ACT2`) and act2 PPO iterations `act2m/n/o` (pre-alignment best act2o: 100g FA win 45%, hidden 22–27%, hcClear 4–8%) |
| 2026-12-24 | Training system relocated to standalone `training/` (profiles, tools, engine, trainer, tables, models, parity) and Phase 2 tools (eval-suite/registry, placement-gate, teacher/BC v2); token kits/bearer port; opt1 `sh_env` rebuilt |
| 2026-12-25 | act2p 500-game gate + holdout (`gate-act2p-500`: FA win 48.2%, hcClear 6.2%, dead 2.4%, R 9.72 under legacy env); broad battle parity 9/9 after cetsyr/qiubai/funnel fixes |
| 2026-12-25 | **Full JS↔Rust alignment**: staging refresh/hash guard, SP draft alias, teacher genrs layout, `equipHand=false`, tuning boost, SH_REAL_FIXES/SH_DEV_FIXES/SH_LIVE_LAYERS/SH_OFFER_LOCK/SH_COCOON_FIX alignment, candidate order/score, act2 item effect keys, leader/boss/garrison/attack/profession fixes, teacher real schema + hidden branch replay; final opt1 build 22:56; act2o & act2p 5/5 seeds fully identical. Commit `22845ef33` |
| 2026-12-25 | GPU rollout inference on Windows (loopback TCP endpoint); jobs12 rollout ~46 s vs CPU 169–184 s, balanced CPU ~58%/GPU ~56%; aligned retraining `align1` resumed |

## 4. Known gaps / next steps

### Priority 0 — aligned retraining & rebaseline

1. All three aligned `align1` checkpoints completed 2×100 evaluation; extend each to 500-game gates + holdout 9600000 before permanent promotion. Next training focus: act2 hidden-core/FA gap (largest), V3_1 longer PPO, V3_1_1 hidden-core polish.
2. Continue act2 long PPO under aligned env (reward tuning/hidden gate diagnostics, 500-game gates) and then V3_1 and
   V3_1_1 aligned retraining/regression (same scripts, `--version` switched).
3. Re-run placement generator state collection/RL under aligned env using current best net; gate must pass vs installed
   generator before adoption (old candidate/gate result invalid under new rules).
4. Re-collect act2 teacher data with aligned env/current best net; evaluate BC standalone/warm-start against aligned
   baselines before considering as PPO init.

### Priority 1 — parity coverage & capability

- Extend parity corpus beyond current 9 broad battles + act2o/act2p 5 seeds: items/bonds/bands/DIY/boss/hidden/unite/
  tokens, mid-match `SH_DUMP_BATTLES` live capture, all three versions' models.
- Close remaining capability/content todo paths that become reachable (e.g. unselected kit alternates, generic
  tokens/summons, enemy kit/garrison edge markers); manifest must stay at zero missing for core content.
- Remaining non-env kit nuances: `child` summon counting split, `punish`/`brass` cadence, `mostbond` sold trigger,
  `tumor`/agactr procedural kits, `thorns` V3_1, JS-missing `turbo` item; 2 act2 `onArt` item keys unreachable in
  current action space.

### Priority 2 — productization

- Model registry/release manifest (weights SHA-256, profile, eval report, CC BY-NC attribution) and Node-side
  `botbench` large-sample acceptance.
- Plugin boundary: data-only plugin profiles where supported; Keel/DSL/script battle hooks stay JS-only and are
  rejected for Rust training (`PLUGIN_UNSUPPORTED_FOR_RUST`).
- Training throughput: keep CPU/GPU balanced (jobs12 default; avoid running full tests concurrently); investigate
  coalescing GPU inference batches only if further throughput is needed.

## 5. Verification snapshot (2026-12-25)

- `training/parity/diag-net-gap.mjs --run --games 5 --seed 9700000` with final binary: act2p 5/5 streams identical and
  outcomes identical; act2o 5/5 streams identical and outcomes identical; hidden branch smoke seed 9200006 27/27.
- `training/parity/battle-parity.mjs --corpus broad --env-mode both`: plain + eval 9/9 identical.
- Targeted tests: 138 Node tests passed; 44 alphaark-related tests passed after teacher/parity fixes; Python BC tests 6/6;
  full suite 35 `FULLTEST_EXIT=0`. Full suite 36 failed 2 timing-sensitive tests while running concurrently with jobs32
  training; both pass standalone on an idle machine (`test/plugins/rules.test.js`, `test/keel/e2e-match-units.test.js`).
- Docs checks: `npm run docs:check`, docs link/mojibake tests; training docs are linked from `training/README.md`.

## 6. Operational notes

- Final opt1 engine binaries were rebuilt 2026-12-25 22:56 after alignment; GPU-infer-capable `sh_env` rebuilt 23:33;
  scripts/binaries are gitignored (`training/engine/target/`), builds are reproducible with the opt1 command in
  [`OPERATIONS.md`](OPERATIONS.md).
- Logs referenced in this workspace under `D:\DOTK\alpha-ark\runs\` are outside the repository and not committed.
- No production deployment has been performed.

### act2-align3 500-game gate (2026-12-26)

- `gate-aligned-act2-align3-500` (seeds 9700000/9200000 ×500, 1000 games, 0 errors): hcClear 4.8%, hiddenReach 36.2%, FA win 45.3%, FA progress .7212, dead 11.5%, dmg 39.75, R 8.964, median 9.350. The larger sample is more conservative than the 2×100 estimate (7.0%/42.5%/48.5%) but confirms the large gain over align1/2 and aligned baselines. `act2-align4` was paused cleanly at iter280 (state saved), then resumed to 320 with jobs16 GPU inference and the fixed continuous gate reward.

### act2-align4 pause/resume (2026-12-26)

- Align4 paused cleanly at iter280 (`state.pt` saved), then resumed 281→320 with jobs16 GPU inference and the fixed continuous gate reward.

### act2-align4 500-game gate (2026-12-26)

- `gate-aligned-act2-align4-500` (2 seeds ×500, 1000 games, 0 errors): hcClear 6.8%, hiddenReach 42.6%, FA win 50.6%, FA progress .7528, HC progress .2129, dead 10.9%, dmg 45.12, R 9.656, median 9.891.
- Paired vs align3 500-game gate (1000 games): hcClear +2.0pp CI [0.1,4.0]pp; hiddenReach +6.4pp CI [3.1,10.0]pp p=0.0006; FA win +5.3pp CI [1.7,9.0]pp p=0.0050; FA progress +.0316 CI [.008,.056]; HC progress +.0377 CI [.014,.061]; dmg +5.37 CI [3.76,6.99]; R +.69 CI [.31,1.09]; dead -0.6pp (CI includes 0).
- `act2-align5` continues 320→360 (jobs16 GPU inference, continuous hidden-gate reward).

### act2-align5 500-game gate (2026-12-26)

- `gate-aligned-act2-align5-500` (2 seeds ×500, 1000 games, 0 errors): hcClear 7.6%, hiddenReach 46.2%, FA win 53.3%, FA progress .7709, dead 10.8%, dmg 47.86, R 10.022, median 10.000. 100-game estimate was optimistic (10.5%/56.0%/60.5%).
- Paired vs align4 500-game gate (1000 games): hcClear +0.8pp CI [-1.3,2.9]; hiddenReach +3.6pp CI [-0.1,7.2] p=.0575; FA win +2.7pp CI [-0.9,6.3]; FA progress +.0182 CI [-.005,.041]; dmg +2.74 CI [0.92,4.43]; R +.366 CI [-.016,.758]; dead -0.1pp. PPO-only gains are flattening; next levers are FA/hidden-core reliability and placement/reward tuning.
- 500-game action audit: FA wins 533, hidden reach 462 (86.7% of FA wins), hidden clear 76 (16.5% of reaches); boss8 20/182, boss9 35/135, boss10 21/145 clears; deaths 108, mostly round13 (43), round12 (17), round11 (18); 71 FA wins missed hidden gate.
- Next: clean placement generator NB226 gate test under aligned env (old genrs NB229) and targeted FA/hidden reward/curriculum or hidden-core teacher work.

### act2-align6 500-game gate (2026-12-27 reward rebalance)

- Reward override `ECON_REAL_SURV=3`, `ECON_REAL_HC=50`, `ECON_REAL_TB_HC_MAX=70` (profile JSON kept unchanged until experiment confirms; run via env override).
- `gate-aligned-act2-align6-500` (2 seeds ×500, 1000 games, 0 errors): hcClear 8.4%, hiddenReach 48.8%, FA win 57.8%, FA progress .7817, HC progress .2591, dead 9.8%, dmg 50.37, R 10.408, median 10.000.
- Paired vs align5 500-game gate (1000 games): hcClear +0.8pp CI [-1.4,2.9]; hiddenReach +2.6pp CI [-1.0,6.1] p=.1725; FA win +4.5pp CI [1.0,7.9]pp p=.0122; HC progress +2.78pp CI [0.42,5.05]; dmg +2.51 CI [0.70,4.40]; R +.386 CI [-.01,.77]; dead -1.0pp (ns). Reward rebalance validated (FA win, HC progress, dmg significant); `act2-align7` continues 400→440 with same override.
- `act2-align7` continues 400→440 (jobs16 GPU inference, same reward override).

### act2-align7 500-game gate (2026-12-27)

- `gate-aligned-act2-align7-500` (2 seeds ×500, 1000 games, 0 errors): hcClear 9.2%, hiddenReach 52.3%, FA win 57.7%, FA progress .8004, HC progress .2775, dead 8.0%, dmg 53.86, R 10.779, median 11.283.
- Paired vs align6 500g (1000 games): hcClear +0.8pp CI [-1.6,3.1]; hiddenReach +3.5pp CI [0.0,7.2] p=.0694; FA win -0.1pp; FA progress +.0187 CI [-.004,.041]; HC progress +.0184 CI [-.005,.043]; dead -1.8pp CI [-3.9,0.2]; dmg +3.49 CI [1.59,5.48]; R +.37 CI [-.03,.77]; hidSum +12.09 CI [2.87,21.98].
- Gains are smaller now but still positive (dmg and hidSum significant; hiddenReach borderline). `act2-align8` continues 440→480 with same reward override and jobs16 GPU inference.
- `act2-align8` continues 440→480 (jobs16 GPU inference, same reward override).

### act2-align8 500-game gate (2026-12-27)

- `gate-aligned-act2-align8-500` (2 seeds ×500, 1000 games, 0 errors): hcClear 12.7%, hiddenReach 52.8%, FA win 58.4%, FA progress .8005, dead 10.3%, dmg 53.76, R 11.134, median 11.069.
- Paired vs align7 500g (1000 games): hcClear +3.5pp CI [0.9,6.0] p=.0087; HC progress +3.54pp CI [0.89,6.32]; hiddenReach +0.5pp (ns); FA win +0.7pp (ns); dead +2.3pp CI [0.2,4.5] (worse, significant); dmg -0.10 (ns); R +.355 CI [-.06,.77]. Trade-off: hidden core clear improves significantly while survival slightly worsens; align8 is new best by primary hcClear ranking.
- Aligned placement generator RL (`placement-act2-align8-rl`) started with align8 net: 60 its × B24 K8 seeds6, leader-frac .4, leader-K 10, leader-seeds 10, lowlp 0, leader objective inverse w.5 t0 120 lam .5, hold-mix 384/boss192/seeds16; candidate only, must pass placement-gate before install.
- `placement-act2-align8-rl` retrains act2 placement generator under aligned rules; candidate only (installed NB229 unchanged until 500-game gate passes).

### Aligned placement generator installed (2026-12-26)

- `placement-act2-align8-rl` candidate (60 iters, 1440 states, 107,152 battles) passed 2×500 placement-gate vs installed NB229 on align8 net: hcClear 12.7%→15.6% (+2.9pp), hiddenReach 52.8%→55.4% (+2.6pp), FA progress .8005→.8161 (+.0156), dead 10.3%→8.1% (-2.2pp), FA win 58.4%→61.5%, HC progress .3129→.3358; errors/fallback 0, no warnings.
- Installed to `training/.runs/fork-act2/genrs/placement-act2.genrs` with backup `placement-act2.backup-20261226-155433.genrs` (old NB229 hash EA5AAB3B…). New registry baseline `aligned-act2-align8-placement2-500` (key `c6f01627a4ba`): hcClear 15.6%, hiddenReach 55.4%, FA win 61.5%, FA progress .8162, dead 8.1%, dmg 55.24, R 11.519, median 11.650.
- `act2-align9` continues 480→520 with align8 state, new installed genrs, same reward override, jobs16 GPU inference.
- `act2-align9` continues 480→520 with the new aligned placement generator.

### act2-align9 500-game gate (2026-12-27, new placement genrs)

- `gate-aligned-act2-align9-500` (2 seeds ×500, 1000 games, 0 errors): hcClear 18.0%, hiddenReach 59.0%, FA win 65.2%, FA progress .8397, HC progress .3710, dead 7.2%, dmg 57.65, R 12.107, median 12.252.
- Paired vs align8+newgenrs 500g (1000 games): hcClear +2.4pp CI [-0.5,5.2]; hiddenReach +3.6pp CI [0.0,7.3] p=.0664; FA win +3.7pp CI [0.2,7.2] p=.0450; FA progress +.0235 CI [.002,.045]; HC progress +3.52pp CI [0.78,6.35]; dead -0.9pp; dmg +2.42 CI [0.31,4.48]; R +.588 CI [.18,1.01]. Strong aligned gains.
- `act2-align10` continues 520→560 with new placement genrs, reward override, jobs16 GPU inference.
- `act2-align10` continues 520→560 (new placement genrs, same reward override, jobs16 GPU inference).

### act2-align10 500-game gate + FA reward experiment (2026-12-27)

- `gate-aligned-act2-align10-500` (2 seeds ×500, 1000 games, 0 errors): hcClear 19.1%, hiddenReach 60.5%, FA win 65.1%, FA progress .8322, HC progress .3879, dead 8.8%, dmg 58.91, R 12.201, median 12.569.
- Paired vs align9 500g (1000 games): hcClear +1.1pp CI [-1.8,4.0]; hiddenReach +1.5pp CI [-2.0,5.0]; FA win -0.1pp; FA progress -0.75pp CI [-2.89,1.37]; HC progress +1.69pp CI [-1.04,4.52]; dead +1.6pp CI [-0.4,3.6] (worse trend); dmg +1.26 CI [-0.85,3.36]; R +.094 CI [-.33,.51]. Gains plateau again with a survival trade-off; align10 is best by hcClear ranking but align9 is more balanced on dead/FA progress.
- Next controlled experiment `act2-align11` (560→600): raise FA credit to 30 and FA time cap to 45 (`ECON_REAL_FA=30`, `ECON_REAL_TB_FA_MAX=45`) while keeping SURV3/HC50/TB_HC_MAX70 and new placement genrs; target alive-but-FA-fail (~26%) and late deaths.
- `act2-align11` continues 560→600 with FA reward rebalance FA=30/TB_FA_MAX=45 (SURV3/HC50/TB_HC_MAX70 unchanged).

### act2-align11 FA-reward experiment rejected (2026-12-27)

- Reward override FA=30 / TB_FA_MAX=45 (SURV3/HC50/TB_HC_MAX70, new placement genrs) trained 560→600; 2×500 gate: hcClear 15.4%, hiddenReach 57.2%, FA win 62.8%, FA progress .8279, dead 7.2%, dmg 57.13, R 11.753.
- Regression vs align10 500g (hcClear 19.1%, hidden 60.5%, FA win 65.1%, R 12.201) despite slight dead improvement; experiment rejected, revert to align10 reward (SURV3/FA20/HC50/TB_HC_MAX70) and keep align10 as current best.
- Next lever: refine aligned placement generator with align10 net (continue from placement-act2-align8-rl `cur.pt`) and gate again, plus hidden-core teacher/RL preparation.
- `act2-align12` plan: keep align10 net/reward, refine placement generator from previous aligned RL checkpoint using align10 net; no auto-install without gate.

### Placement refinement installed (2026-12-26)

- `placement-act2-align10-rl` (40 iters from align8 RL cur.pt, B24 K8 seeds6, lr 1e-5, align10 net) passed 2×500 gate: hcClear 19.1%→19.5%, hiddenReach 60.5%→61.6%, FA progress .8322→.8394, dead 8.8%→8.1%, FA win 65.1%→67.3%, HC progress .3879→.3939, hidSum +3.63; errors/fallback 0, no warnings.
- Installed with backup `placement-act2.backup-20261226-190007.genrs` (old aligned hash BDD4A46F…); new baseline `aligned-act2-align10-placement3-500` (key `e54b54516bfc`): hcClear 19.5%, hiddenReach 61.6%, FA win 67.3%, FA progress .8394, dead 8.1%, dmg 60.53, R 12.333, median 12.654.
- `act2-align12` continues 560→600 from align10 state with align10 reward config (SURV3/FA20/HC50/TB_HC_MAX70, FA-reward experiment rejected) and new placement genrs, jobs16 GPU inference.
- `act2-align12` continues 560→600 with refined placement genrs and align10 reward config.

### act2-align12 500-game gate (2026-12-27)

- `gate-aligned-act2-align12-500` (2 seeds ×500, 1000 games, 0 errors): hcClear 20.9%, hiddenReach 60.0%, FA win 64.9%, FA progress .8340, HC progress .3984, dead 7.7%, dmg 61.26, R 12.324, median 12.495.
- Paired vs align10+refined placement (1000 games): hcClear +1.4pp CI [-1.5,4.3]; hiddenReach -1.6pp CI [-5.1,1.7]; FA win -2.4pp CI [-5.6,0.8]; FA progress -0.54pp CI [-2.67,1.52]; HC progress +0.45pp; dead -0.4pp; dmg +0.72; R -0.01. Align12 is #1 only by hcClear ordering; align10-placement3 is more balanced (higher FA win/median, lower hidden/FA tradeoff differences not significant). Plateau/tie: PPO-only gains exhausted; next levers are hidden-core teacher/BC, FA team-composition/curriculum, or further reward/placement innovation.

### Teacher/BC v2 aligned experiment (2026-12-27)

- Collected `teacher-align12-240` with align12 net in aligned env + refined placement genrs + hidden branch replay: 240 games, 0 errors, 53,772 steps, 168万 candidates, lateSteps 31,027, winSteps 35,778, 139 win games, 258 hidden branch segments, 961 s.
- Fixed `act2_bc.py::TeacherData` to understand teacher hidden-branch layouts (row.n = primary steps; br.x segments carry absolute start/n/real and own value targets/win mask); added unit test (8/8 Python tests pass).
- BC v2 (`bc-align12-240`: init align12 net_599, 8 epochs, min-round10, oversample-late 2.0, label-smoothing .05, value-coef .5, scale .1): train/val/test acc 92.2/82.5/81.3%, val value loss 7.68 (train .084, overfit); standalone 2×100 eval hcClear 18.5%, hidden 54.0%, FA win 57.5%, dead 10.5%, dmg 57.66, R 11.268 — below align10-placement3 (19.5%/61.6%/67.3%) and align12 (20.9%/60.0%/64.9%). Rejected as PPO init/default; keep PPO checkpoints.
- Next: `act2-align13` lower-LR fine-tune (ECON_LR=1e-5, 600→640) from align12 state with refined placement genrs and validated reward config to test whether plateau is LR/exploration-limited.
- `act2-align13` lower-LR experiment 600→640 from align12 state completed; see gate results below.

### act2-align13 gate + training pause and three-version aligned comparison (2026-12-27)

- `gate-aligned-act2-align13-500` (2 seeds x500, 1000 games, 0 errors): hcClear 21.4%, hiddenReach 60.4%, FA win 66.7%, FA progress .8450, HC progress .4115, dead 7.7%, dmg 57.93, R 12.565, median 12.787. Paired vs align12 500g: hcClear +0.5pp CI [-2.6,3.6] p=.81; hiddenReach +0.4pp (ns); FA win +1.8pp CI [-1.4,5.1] p=.30; FA progress +1.1pp; HC progress +1.31pp; dead flat; dmg -3.33 CI [-5.43,-1.26] (significant regression); R +0.24 CI [-0.16,0.67] (ns). Low-LR fine-tune yields current act2 hcClear #1 but at a dmg cost; align10+refined placement remains the balanced alternative (FA win 67.3%, dmg 60.53, median 12.654).
- All PPO training paused per owner request; no new PPO runs started.
- Completed 2x500 aligned gates for the other two versions:
  - V3_1_1 `gate-aligned-v3_1_1-align1-500` (key `ece2690873b3`): hcClear 74.1%, hidden 85.9%, FA win 93.8%, FA progress .9655, dead 0.4%, dmg 197.29, R 17.640, median 20.0. Pre-alignment legacy baseline 2x100 (different env, not directly comparable): hcClear 80.0%, dmg 188.82, R 17.839.
  - V3_1 `gate-aligned-v3_1-align1-500` (key `4eb722ca9661`): hcClear 56.0%, hidden 66.5%, FA win 89.0%, FA progress .9399, dead 2.7%, dmg 64.81, R 15.514, median 20.0. Pre-alignment legacy baseline 2x100: hcClear 36.0%, hidden 46.0%, FA win 80.5%, dmg 49.54, R 12.691 -> clear aligned-environment gain.
  - act2 `gate-aligned-act2-align13-500` (key `0e822aaa64d3`): see above; pre-alignment legacy act2p 3x500: hcClear 5.6%, hidden 20.8%, FA win 47.0%, dmg 29.81, R 9.523 -> large aligned-environment gain.
- Three-version aligned 2x500 summary: V3_1_1 >> V3_1 >> act2; V3_1_1 remains near-saturated, V3_1 aligned retrain clearly beats legacy, act2 improved from ~5.6% to 21.4% hcClear but remains the weak model and is plateaued under current PPO/reward/placement setup.

### act2 Phase 0 (2026-12-28): reward-profile drift fix, diagnosis and re-baseline

- `training/profiles/act2autochess.json` `rewardProfile` fixed to the values plan1/plan2/align6..13 actually trained with: `ECON_REAL_SURV=3, ECON_REAL_FA=20, ECON_REAL_HC=50, ECON_REAL_TB_MODE=inverse, ECON_REAL_TB_T0=120, ECON_REAL_TB_FA_MAX=30, ECON_REAL_TB_HC_MAX=70, ECON_REAL_HID_GATE=350, ECON_REAL_HID_GATE_W=40, ECON_REAL_HID_GATE_MODE=hinge, ECON_REAL_HID_GATE_KNEE=0.75` (was SURV1/HC35/TB_HC_MAX50); `test/tools/alphaark-fork-data.test.js` pins the numbers so a drift fails the test.
- New `training/tools/act2-diagnose.mjs` (+ `test/tools/alphaark-act2-diagnose.test.js`): funnel, actual/counterfactual hidden-boss clear rates, FA fail bosses, alive-FA-fail breakdown, dead rounds, round-14 composition (main/total bond layers, items, board), LP/layer curves. Report `training/eval/act2-diagnosis-2026-12-28.txt` (plan1, plan2, align13, V3_1-align1, V3_1_1-align1).
- plan2-net199 diagnosis (2×500): funnel 73.4% FA win → 94.3% hidden reach → **46.0% hidden conversion** (actual boss_8 38.5% / boss_9 54.6% / boss_10 47.0%; V3_1_1 on the same three bosses 98.7% / 100% / 100%); alive FA fail 194 (19.4%, all round 14, fa .702, faEndLp 0), dead 72 (7.2%); round-14 main bond layers 164.1 / total 445.7 / active 9.0 / items 4.6 vs V3_1_1 195.0 / 554.8 / 7.4 / 2.8; main bonds preciShip 67%, skillfulShip 21%, arcaneShip 3%.
- Loadout/enemy-scale audit: act2 `tables/versions/act2autochess/loadout.json` covers all 112 base operators, same skill/module choices as V3_1_1 for shared charIds (6 differ from data defaults); `enemyScale`/`bossHpScale`/hidden/boss/last rounds equal V3_1_1 level 20; hidden cores are boss_8/9/10 only; act2 has no DIY, `equipHand=false`, `SH_ITEM_ROW=0`, only band_amiya/band_ioleta ported (training locked to band_amiya).
- Re-baselined plan2-net199 under the fixed profile: `plan2-net199-500b-fixed` (key `dace4e2f7387…`, envHash `ec5c11412f88…`, tag `plan2-net199-500-rewardfix`); paired vs old `plan2-net199-500b` (key `c9c5c8e8668a…`) = 1000 pairs, every metric diff 0 (old eval ran with reward overrides at runtime; R/outcomes identical). New compares use `-fixed`.
- Open Phase 0 items: eval/production placement rehearsal parity (`SP_ALPHAARK_REHEARSAL=6` vs static genrs) and evaluation protocol (100-game watchdog only; 2×500 + fresh seed confirmation). Full route, A/B env and gates: `training/docs/ACT2-NEXT-PLAN.md`.

### act2 Phase 1 group A: planA-lr2e5-40 (2026-12-28, failed promotion gate)

- Trained 40 iters × 512 games from plan2 `state.pt`, `ECON_LR=2e-5`, fixed profile reward (SURV3/FA20/HC50/TB_HC_MAX70), 0 errors; final net `training/.runs/fork-act2/runs/planA-lr2e5-40/cur`.
- 2×500 gate + fresh seed 9300000×500 (all in registry key `152097d1766a…`, name `fresh-planA-lr2e5-9300000`): gate hcClear 33.7%, hiddenReach 69.3%, FA win 73.7%, dead 7.7%, dmg 58.72, R 13.776; fresh 9300000 hcClear 33.0%, hidden 67.4%, FA 70.4%, dmg 57.38.
- Paired vs `plan2-net199-500b-fixed` (1000 pairs): hcClear +1.9pp CI [-1.6,+5.5] p=0.30; hiddenReach +0.1pp; FA win +0.3pp; dead +0.5pp; **dmg -2.58 CI [-4.63,-0.53] significant regression**; R -0.04 CI [-0.48,+0.40]. Diagnosis: hidden conversion 46.0%→48.6%, alive FA fail 19.4%→18.6%, main bond layers 164.1→162.6, items 4.6→4.67.
- Verdict: group A did not meet the promotion gate (hcClear CI crosses 0, dmg regression); per plan, PPO+LR-only gains look limited — move budget to Phase 2 placement/Boss-round layout unless owner asks for group B (hidden-conversion reward) first. Reports: `training/eval/compare-planA-vs-plan2.txt`, `training/eval/diag-planA-lr2e5-40.txt`.

### act2 Phase 1 group B: planB-hidden40 (2026-12-28, no gain; Phase 1 closed)

- Trained 40 iters × 512 games from plan2 `state.pt`, `ECON_LR=2e-5`, reward `ECON_REAL_HC=60 ECON_REAL_TB_HC_MAX=90 ECON_REAL_HID_GATE_W=20` (SURV3/FA20 rest from profile), 0 errors; net `training/.runs/fork-act2/runs/planB-hidden40/cur`.
- 2×500 gate + fresh seed 9300000×500 in registry key `7af38312d031…` (name `fresh-planB-hidden40-9300000`): gate hcClear 31.8%, hiddenReach 68.8%, FA win 73.7%, dead 6.8%, dmg 59.61, R 13.906; fresh 9300000 hcClear 31.8%, hidden 64.4%, FA 68.2%, dmg 59.98, R 13.519.
- Paired vs `plan2-net199-500b-fixed` (1000 pairs): hcClear +0.0pp CI [-3.5,+3.5] (157 vs 157, p=1.0); hiddenReach -0.4pp CI [-3.8,+2.8]; FA win +0.3pp CI [-2.9,+3.3]; dead -0.4pp; dmg -1.69 CI [-3.71,+0.22]; R +0.09 CI [-0.34,+0.50]. Diagnosis: hidden conversion 46.0%→46.2%, alive FA fail 19.4%→19.5%, main bond layers 164.1→162.7, items 4.6→4.51.
- Verdict: completely flat — reward rebalance toward hidden clears did not move conversion or composition. Together with group A, Phase 1 shows PPO+LR/reward tuning is exhausted under the current action head and static placement; Phase 1 closed, budget goes to Phase 2 (placement generator / Boss-round layout). Reports: `training/eval/compare-planB-vs-plan2.txt`, `training/eval/diag-planB-hidden40.txt`.

### act2 Phase 2: placement-act2-plan2-rl (2026-12-28, gate PASS, installed)

- Trained 40 iters (960 states, 71,072 battles, 0 illegal/invalid; 1 evaluator restart recovered) from `placement-act2-align10-rl/cur.pt` with net `plan2/export-199`, hold-mix 384 / hold-boss 192 / hold-seeds 16, leader inverse w0.5 t0 120 lam0.5 frac0.4 K10 seeds10, lr 1e-5, B24 K8 seeds6; candidate `placement-act2-placement-act2-plan2-rl-20261228141714.genrs`.
- Gate `placement-act2-plan2-rl-500` (seeds 9700000/9200000 × 500, vs installed `placement-act2.genrs`, `--net export-199`; report `training/eval/placement-plan2-gate.txt`): errors/fallback 0; dead 7.20%→5.60% (-1.60pp); **hidden clear 31.80%→33.50% (+1.70pp)**; hidden reach 69.20%→69.50% (+0.30pp); **FA progress .8702→.8851 (+1.49pp)**; win 73.40%→74.80%; HC credit .5113→.5202; hidSum 410.8→415.2; gate **PASS (improving: hcl, hid, fa)**.
- Installed with backup: old → `training/.runs/fork-act2/genrs/placement-act2.backup-20261228-224244.genrs`; new `placement-act2.genrs` SHA256 `F2F059DCDF02FF0E316C742674028E22FFDBB0127637991A11A05379076538D5`. Local training/eval GenRS only — no production change.
- Next: re-evaluate baseline policy under the new genrs to register a fresh baseline (genrsHash changes); push hidden-core/Boss-round placement further (larger Boss holdout weight or xboss-v3 style selector); align production `SP_ALPHAARK_REHEARSAL=6` with eval.

### act2 Phase 2 round 2: new-genrs baseline + boss-weighted candidate (2026-12-28, candidate gate FAIL, not installed)

- New-genrs baseline `baseline-plan2-placement-plan2rl-500` (key `6a85582761ae…`): plan2/export-199 under installed `placement-act2.genrs`, 2×500 → hcClear 33.5%, hiddenReach 69.5%, FA win 74.8%, dead 5.6%, dmg 61.88, R 14.053 (vs old-genrs `plan2-net199-500b-fixed`: +1.7pp hcClear, -1.6pp dead, +1.4pp FA win, R +0.24 — confirms the round-1 placement gain).
- Boss-weighted candidate `placement-act2-plan2-boss-rl`: 40 iters, 960 states, 105,006 battles (8 illegal states at it40), leader-frac 0.6 / leader-K 12 / leader-seeds 12 / hold-boss 384 from `placement-act2-plan2-rl/cur.pt`; candidate `placement-act2-placement-act2-plan2-boss-rl-20261228153218.genrs`.
- Gate `placement-act2-plan2-boss-rl-500` vs installed new genrs (`training/eval/placement-plan2-boss-gate.txt`): dead 5.60%→6.70% (+1.10pp, > +1pp FAIL); hidden clear 33.50%→32.90% FAIL; hidden reach 69.50%→69.20% FAIL; FA progress .8851→.8793 FAIL; win -0.90pp; gate **FAIL (improving: none)**.
- Not installed; installed `placement-act2.genrs` (SHA256 `F2F059DC…76538D5`) stays. Conclusion: raising Boss-round state share 0.4→0.6 did not help and introduced illegal states; next Phase 2 step should be structural (separate Boss/hidden-core layout selector xboss-v3 style or hidden-branch teacher data), not just a higher leader fraction.

### act2 Phase 2 round 3: placement-act2-plan2-r3-rl (2026-12-29, gate FAIL, not installed)

- 40 iters, 960 states, 75,178 battles, 0 illegal/invalid, 0 restarts from `placement-act2-plan2-rl/cur.pt`; `leader-lam 1.0`, `leader-frac 0.5 / K10 / seeds10`, `lr 5e-6`, `hold-boss 192`; candidate `placement-act2-placement-act2-plan2-r3-rl-20261228163922.genrs`.
- Gate `placement-act2-plan2-r3-rl-500` vs installed genrs (`training/eval/placement-plan2-r3-gate.txt`): dead 5.60%→5.80% ok; hidden reach 69.50%→69.60% ok; FA progress .8851→.8853 ok; win 74.80%→75.10%; **hidden clear 33.50%→32.20% (-1.30pp FAIL)** → gate **FAIL (improving: hid, fa)**; not installed.
- Conclusion: same-generator placement RL has plateaued (rounds 2 and 3 both fail); installed `placement-act2.genrs` (F2F059DC…, plan2-rl) remains the best local generator. Further Phase 2 work needs a structural change (separate Boss/hidden-core layout selector or new teacher/hidden-branch data), not more single-objective RL tuning.

### act2 Phase 2 round 4: planC-newgenrs-40 (2026-12-29, gate FAIL)

- Trained 40 iters × 512 games from plan2 `state.pt` under the installed new `placement-act2.genrs`, LR 1e-5, fixed profile reward, 0 errors; net `training/.runs/fork-act2/runs/planC-newgenrs-40/cur`.
- 2×500 gate + fresh 9300000×500 in registry key `a35a63f14f4a…` (name `fresh-planC-newgenrs-9300000`): gate hcClear 31.5%, hiddenReach 66.3%, FA win 71.3%, dead 7.1%, R 13.624; fresh 9300000 hcClear 33.8%, hidden 69.0%, FA 73.0%, dead 7.2%, R 14.038.
- Paired vs `baseline-plan2-placement-plan2rl-500` (1000 pairs): hcClear -2.0pp CI [-5.4,+1.4]; hiddenReach -3.2pp CI [-6.7,+0.1]; **FA win -3.5pp CI [-6.6,-0.3] p=.032**; dead +1.5pp; **R -0.43 CI [-0.86,-0.03]**. Reports: `training/eval/compare-planC-vs-newgenrs-baseline.txt`, `training/eval/diag-planC-newgenrs-40.txt`.
- Verdict: policy adaptation under the new genrs also regressed. Best act2 setup remains **plan2/export-199 + installed plan2-rl placement genrs** (`baseline-plan2-placement-plan2rl-500`, hcClear 33.5%, hidden 69.5%, FA 74.8%, dead 5.6%, R 14.05, registry #1); stop same-direction RL tuning.

### act2 Phase 2 round 5: boss/hidden specialist genrs + normal installed genrs hybrid (2026-12-29, not adopted)

- Trained `placement-act2-boss-spec-rl` (40 iters, 960 states, 103,300 battles, 0 illegal, 1 evaluator restart recovered) from `placement-act2-plan2-rl/cur.pt`, `leader-frac 1.0`, `leader-lam 1.0`, leader-K/seeds 10, lr 1e-5; evaluated as hybrid: `ECON_GEN_RS` = candidate boss-specialist for boss/hidden rounds, `ECON_GEN_RS_NORMAL` = installed plan2-rl genrs for normal rounds. Candidate `placement-act2-placement-act2-boss-spec-rl-20261229130827.genrs`.
- Gate `gate-boss-spec-hybrid-500` (key `439a286c55e8…`) 2×500: hcClear 34.0%, hiddenReach 70.3%, FA win 75.3%, dead 5.6%, dmg 61.99, R 14.063. Paired vs baseline (1000 pairs): hcClear +0.5pp CI [-1.2,+2.2] p=.65; hiddenReach +0.8pp CI [-0.4,+2.2]; FA win +0.5pp CI [-0.8,+1.9]; dead 0.0pp; R +0.01 CI [-0.13,+0.15] — positive direction, all non-significant. Diagnosis: hidden conversion 48.2%→48.4% (boss_8 39.4%, boss_9 61.7%, boss_10 47.3%).
- Fresh seed 9300000×500 (key `6aa109a2e5d8…`, `fresh-boss-spec-hybrid-9300000`): hcClear 28.6%, hiddenReach 66.8%, FA win 71.2%, dead 8.4%, dmg 56.75, R 13.578 — drops, no confirmation. Not adopted; installed plan2-rl genrs + plan2/export-199 remain best.
- Fixed `eval-suite run --register` to forward `--genrs`/`--potential` to `registerFromManifest` (custom-genrs run previously re-hashed to the installed genrs and failed resolving the manifest key). Reports: `training/eval/compare-bossspec-vs-baseline.txt`, `training/eval/diag-boss-spec-hybrid.txt`.

### act2 high-power validation: planD-scale200 (2026-12-30, statistically significant gain)

- Corrected an evaluation-power mistake: 2×500 gates (1000 games) have hcClear CI half-width ~±3.5pp, so earlier "flat" 40-iter runs were underpowered; even the first placement +1.7pp was not significant on 1000 pairs (CI [-1.3,+4.6]).
- High-power baseline `gate5-baseline-plan2rl-1000` (5 seeds 9700000/9200000/9300000/9400000/9500000 × 1000 = 5000 games; plan2/export-199 + installed plan2-rl genrs): hcClear 32.98%, hiddenReach 68.58%, FA win 73.26%, dead 6.10%, dmg 60.53, R 13.9555.
- `planD-scale200`: resumed from plan2 state.pt, 200 iters × 512 games = 102,400 games (paused at iter 95, resumed 96→200 next day), LR 1e-5, fixed profile reward, installed genrs, ECON_NAT_PLAN=1, band_amiya; final cur `training/.runs/fork-act2/runs/planD-scale200/cur`.
- Paired 5×1000 gate (5000 games, `training/eval/compare-planD-vs-baseline.txt`): **hcClear 32.98%→34.62% (+1.64pp, CI [+0.06,+3.22], McNemar p=0.046)**; hcProgress 0.5181→0.5390 (+2.09pp, CI [+0.73,+3.49]); R 13.9555→14.1887 (+0.233, CI [+0.040,+0.428]); hiddenReach +1.04pp CI [-0.44,+2.48] (ns); FA win +1.08pp CI [-0.36,+2.46] (ns); dead +0.18pp (ns); dmg +0.28 (ns). Fresh holdout 9600000×500: hcClear 35.0%, hiddenReach 68.4%, FA win 73.6%, dead 6.8%, R 14.154.
- Diagnosis (`training/eval/diag-planD-scale200.txt`): hidden conversion 46.0%→49.7% (boss_8 42.5%, boss_9 57.4%, boss_10 51.4%), alive FA fail 19.4%, main bond layers 162.9, items 4.88.
- Verdict: scale continuation works — new registry #1 `gate5-planD-scale200-1000` (key `3f1f134f508f…`, also merged fresh 9600000). Next: continue longer training (200→400/600) with 5×1000 checkpoints, and re-test single variables (band_ioleta, rehearsal parity) under high-power evaluation.
- **Deployed 2026-12-30 22:40** (owner: 「新模型先上线」): `training/models/aligned/act2autochess(.json)` replaced with planD-scale200 weights (model SHA256 `E27CC15A…C9D7`, json `B64B91AA…7DE6`), backup `/root/sp-backup-model-20261230-224029.tgz`, restarted pid 856744→908291, build `c700baf99965`; see `docs/DEPLOYS.md`.

### act2 placement generator in production (2026-12-31)

- Pure-JS inference (`server/ai/alphaark/gen/genrs.js`, ported from Rust/Python, zero npm deps) + `worker_threads` worker (`worker.js`/`genClient.js`) and awaited bot prep hooks (`server/match/match/prep.js`); GEMM retiling and sparse FFN kernels keep outputs bit-identical (15/15 real requests matched Python sidecar; fixture mode b + mode a K=16 exact).
- Local worker warm request p50 ~242 ms (down from 453 ms synchronous); main-thread event-loop lag during a request ~31 ms vs ~531 ms synchronous; no sidecar/torch/Python needed.
- **Deployed 2026-12-31 ~22:47** (owner: 「推仓库，上线」): uploaded runtime files + `training/models/placement-act2.genrs` (SHA256 `F2F059DC…6538D5`), added `SP_ALPHAARK_GEN_RS=/www/wwwroot/Stronghold-Protocol/training/models/placement-act2.genrs` to `/www/server/nodejs/vhost/scripts/server.sh`, restarted pid 908291→925394; backups `/root/sp-backup-genrs-20261231-224751.tgz` and `/root/server.sh.bak-20261231-224751`; build unchanged `c700baf99965`, healthz local/public ok, model unchanged planD-scale200, remote GenClient fixture test `planMatch:true` / `illegal:0`; see `docs/DEPLOYS.md`. Production placement no longer uses the old heuristic `planLayoutSteps` path.

### Match-flow performance + host-browser rehearsal delegation in production (2027-01-01)

- **Deployed 2027-01-01 00:55** (owner: 「文档里单独记录下开关，或者后台可以控制，之后本地验证下，没问题整理文档上线更新」): deployed `85d943247` covering `ee8e4844d`..`85d943247` — sliced bot rehearsal, shared GenClient worker, generated-layout-first, economy attn speedup, `m.private` deltas, static `no-cache`, client render/snapshot reductions, loop-lag telemetry, host-browser rehearsal delegation for hosted rooms/data content sets, and `/admin` live `auto/on/off` switch via `GET|POST /admin/api/bot-rehearsal` + `var/bot-rehearsal.json`.
- `server.sh` adds `export SP_BOT_REHEARSAL=host`; admin switch can override live without restart. Backups `/root/sp-backup-perf-20270101-0055.tgz` and `/root/server.sh.bak-20270101-0055`; pid 925394→931125; build `2996b573b9e4`; local/public healthz ok; `/admin/api/bot-rehearsal` returns `{"ok":true,"mode":"auto","enabled":true}`; 38 deployed file hashes match; model unchanged planD-scale200. See `docs/DEPLOYS.md` and `docs/PERFORMANCE.md` §5.5.
- **Hotfix 2027-01-01 01:14** (commit `7ce23540a`, only `server/match/host/ipc.js`): after the 00:55 deploy, room `AXWL` matches ended ~10 s after `r0` with `plugin-hang: no heartbeat for 10 s`. Root cause: the new host heartbeat carries `perf:{maxMs,p99Ms}`, but `validHostMessage` in `server/match/host/ipc.js` only allowed a single `hb` key, so the main process dropped every heartbeat and the watchdog fired. Fix accepts `hb` with a valid `perf` object (only finite non-negative `maxMs`/`p99Ms`), keeping `ready` exact. Local regression integration test uses a real process host; `host-ipc` + `alphaark-rehearsal-delegate` + `test-mode` 50/50 pass. Backup `/root/ipc.js.bak-20270101-hotfix`; pid 931125→931952; build unchanged `2996b573b9e4`; healthz local/public ok, admin switch `{"ok":true,"mode":"on","enabled":true}`, env `SP_BOT_REHEARSAL=host` + `SP_ALPHAARK_GEN_RS` present. The host boot lag warning (~1 s) is model/content load telemetry, unrelated to the hang.


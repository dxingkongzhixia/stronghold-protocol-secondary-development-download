# Training, Rewards, Teacher/BC and Placement

## 1. Profiles, rewards and curricula

| Version | Reward profile | Training curricula | Eval curricula / hidden cores |
|---|---|---|---|
| `act3autochess@V3_1_1` | `ECON_REAL_SURV=3`, `FA=15`, `HC=15`, linear time bonus `0.5` (`FORK_REWARD`) | regulation curricula defaults | 6 cores (`boss_8/9/10/14/15/16`) |
| `act3autochess@V3_1` | same `FORK_REWARD` | same | same 6 cores |
| `act2autochess` | `FORK_REWARD_ACT2`: `SURV=1`, `FA=20`, `HC=35`, inverse TB `T0=120`, `FA_MAX=30`, `HC_MAX=50`, `HID_GATE=350`, `HID_GATE_W=40`, mode `hinge`, knee `0.75` | `SH_HC_BRANCH=random:3`; stage weights `act2autochess_m01:1,m02:4,m03:4,m04:3`; etype weights `REFLECTION:3,FLY:2,TIMES:2,INVISIBLE:1.5,ELEMENT:1,DOT:1`; item `chess_item_5_05_e_a:3` | `SH_HC_BRANCH=boss_8:0.3333333,boss_9:0.3333333,boss_10:0.3333334` |

Hidden-gate shaping in `training/trainer/econ/full/real_reward.py`: whenever FA is won, adds `W * hid_gate_progress(hidSum)`
with `W=40` (paid whether or not the hidden core is reached, removing the old cliff where entering the hidden core lost the
bonus; at/above the 350 gate the hinge value is ~0.9375, i.e. 37.5); modes `linear`, `power` (default exponent 2), `hinge`
(knee 0.75: 25% slope below, 75% above); default `W=0` preserves old behavior. `profiles/<version>.json` is the source of defaults; caller
environment overrides are honored for act2 curricula.

## 2. PPO / attention trainer

`training/trainer/econ/full/attn/ppo_attn.py`:

- Model: attention encoder over token/candidate tensors; net exported as f32 binary + JSON (`cur`, `cur.json`) shared by
  Rust `sh_env`, PyTorch and JS `attn.mjs`.
- Rollout: `sh_env policy` with `ECON_REAL=1`, reward profile, aligned rules, placement genrs; behavior logp/value/
  candidate tensors recorded per step.
- Update: GAE (`λ=0.95`), PPO clip `0.2`, value loss `0.5`, KL/BC terms; defaults GPU flags in `alphaarkForkEnv`:
  `ECON_GPU_ROLL=1`, `ECON_BF16=1`, `ECON_OVERLAP=1` (rollout/update overlap), `ECON_EPOCHS=3`,
  `ECON_UPD_FRAC=0.5`, `ECON_MB=512`, `ECON_REF_CACHE` optional.
- Evaluation during training: `ECON_EVAL_EVERY`, `ECON_EVAL_GAMES`, `ECON_EVAL_GREEDY`.
- `runDir/state.pt` stores `{net, opt, iter}`; resuming with same `--run` starts at `iter+1` and uses the initial
  `--init` for KL reference. `<run>/stop` gracefully stops after the iteration saves state.

### GPU rollout inference (ECON_INFER)

- `ECON_INFER=1` starts `infer_server.py` beside the trainer and `sh_env` sends decision batches over a socket instead
  of running the CPU forward in game threads. `fork-training train` enables it by default (`ECON_INFER=1`,
  `ECON_INFER_EVAL=1`; set `ECON_INFER=0` to disable).
- Transport: Unix AF_UNIX (`<run>/infer.sock`), Windows loopback TCP: server binds `127.0.0.1:0` and writes
  `127.0.0.1:<port>` to `<run>/infer.sock`; Rust `econ/remote.rs` reads the endpoint file on non-Unix and connects via
  `TcpStream` (brief startup retry). Wire format unchanged: `HELLO/BATCH/OUT`, fp32 by default (CUDA graphs).
- Benchmarks (act2-align1, 512 games/iter, RTX 4060):
  - CPU forward, jobs 8: rollout 169–184 s/iter, update 18 s, total 182–218 s/iter (GPU mostly idle except update).
  - GPU inference jobs 12: rollout 46 s, total 64 s; GPU server busy ~44 s of 46 s rollout.
  - GPU inference jobs 24: rollout 34 s, total 52 s; jobs 32: rollout 32 s, total 50 s, but 32 threads saturate a
    16-thread CPU (CPU 100%).
  - **Recommended default on the target i5-12600KF/RTX 4060: `--jobs 12`, `ECON_INFER_JOBS=12`, `ECON_INFER_EVAL=1`**
    (CPU ~58%, `nvidia-smi` GPU ~56%); use 24/32 only when the machine is otherwise idle. Task Manager's "3D" graph
    under-reports CUDA inference; use `nvidia-smi`.
- Do not run full test suites concurrently with training (CPU starvation causes timing test failures and slows both).

### Act2 aligned retraining run

```powershell
$env:ECON_INFER='1'; $env:ECON_INFER_JOBS='12'; $env:ECON_INFER_EVAL='1'
$env:ECON_EVAL_GAMES='100'; $env:ECON_EVAL_EVERY='4'; $env:ECON_EVAL_GREEDY='1'
$env:OMP_NUM_THREADS='8'; $env:MKL_NUM_THREADS='8'
node training/tools/fork-training.mjs train --version act2autochess --out training/.runs/fork-act2 `
  --python C:\Users\31273\AppData\Local\Python\pythoncore-3.14-64\python.exe `
  --iters 200 --games 512 --jobs 12 --run ppo-fork-act2-align1
```

Current `ppo-fork-act2-align1` resumed from `ppo-fork-act2p/state.pt` (iter 176), was stopped/saved at iter 178 and 194
while balancing GPU/CPU load, and completed 176→200 with the jobs12 GPU-infer configuration (0 errors). Final aligned
eval (2×100 games): hcClear 2.5%, hiddenReach 20.5%, FA win 36.5%, FA progress 62.0%, dead 15.0%, dmg 32.28, R 7.14
(vs aligned act2p: hcClear 0.5%, hidden 19.0%, FA win 28.5%, dead 18.0%, dmg 28.96, R 6.27). Logs are under
`D:\DOTK\alpha-ark\runs\fork-ppo-act2-align1*.log` (outside repo; artifacts under gitignored `training/.runs/`).

## 3. Teacher / BC v2 (act2)

- `training/tools/act2-teacher.mjs` collects multi-candidate decision steps with tokens/candidates and chosen action.
  - `--teacher rule|net` (`legacy` alias for rule). `--teacher net --net <prefix>` drives self-play via `attn.mjs`,
    `--temp` (0=greedy), deterministic per-seed RNG.
  - Default `--layout genrs` for net teacher: uses `sh_gen` with staged `genrs/placement-act2.genrs` (same layout path
    as eval); `--layout legacy` explicit for rule/legacy path. Fallback errors are counted, never silent.
  - `--hc-branch <spec|off>` / `--no-hc-branch`: defaults to evalMode `SH_HC_BRANCH` (act2 `boss_8/9/10` weights),
    replays extra hidden cores deterministically on hidden-reaching games and writes Rust-compatible `br` branching
    fields plus full `real` schema (`buildTeacherReal`, key order matches Rust `env.rs`).
  - Staging staleness guard refuses stale repo/aliases; refresh via `prepare`.
- `training/trainer/econ/full/attn/act2_bc.py`:
  - positional data dir, init checkpoint, out dir; `--teacher` data from teacher output.
  - `--value-coef` (default 0.5; 0 = old policy-only frozen vhead), `--value-scale` (default 0.1 = PPO `REW` units),
    `--init-value-frozen`; shaped terminal reward target matches `real_reward.py` act2 profile and broadcasts to steps.
  - `--min-round`, `--wins-only`, `--oversample-late` for late/win-focused training; `--label-smoothing`, `--split`.
  - Saves `out/bc.pt` (`{'net': ..., 'kind':'act2_bc', ...}`) usable by `fork-training train --init out/bc.pt`.
- Current empirical status: teacher-net-300 (act2o self-play under pre-alignment env) produced useful but still weaker
  BC checkpoints; standalone BC/PPO warm-start trail act2o on the aligned metrics and are **not** the default init.
  After full engine alignment, recollect teacher data with the aligned environment and current best net before BC
  experiments.

## 4. Placement generator (`rl_gen.py`)

- Training entry: `node training/tools/fork-training.mjs placement --version <id> --net <prefix> --run <name> ...`
  forwards `--seed0`, `--lowlp`, `--greedy-states`, `--leader-obj`, `--leader-w`, `--leader-t0`, `--leader-lam`,
  `--leader-frac`, `--leader-K`, `--leader-seeds`, `--hold-mix`, `--hold-boss`, `--hold-seeds`, `--bc-coef`,
  `--bc-kind`, `--kl-target`, plus `--pn`/`--hardban`; `--diy 1` is added only for regulation versions.
- `--real 1 --gen 1 --prep-end 1 --lowlp 0` collects real prep-end states laid out by the staged generator; act2 needs
  `ECON_BAND=band_amiya` (handled by `alphaarkForkEnv` and fixed in `serve.rs`).
- Exports `final.genrs`; `fork-training placement` copies it only to `<out>/genrs/candidates/placement-<short>-<run>-<stamp>.genrs`.
  It never overwrites the installed generator unless `--install-if-better` runs and passes the gate.
- `training/tools/placement-gate.mjs`:
  - `export-clean --version act2autochess --init training/models/placement-v0.2.0.pt --out <genrs>` exports clean NB226
    under current act2 tables (old installed act2 genrs is NB229 with stale DIY placeholders).
  - `verify`, `compare --baseline <genrs> --candidate <genrs> --net <prefix> --seeds 9700000,9200000 --games 100 --jobs 10`
    runs evalMode games, writes reports/logs under `training/.runs/placement-gate/`, checks errors/fallback 0,
    hidden clear/reach/FA progress non-regressive with at least one strict improvement, dead ≤ baseline + 1pp; only then
    installs with a timestamped backup.
  - 2026-12-25 act2 `placement-act2p-rl` (60 iters ×960 states, 45,604 battles, 0 restarts): gate FAILED against
    installed NB229 on old env (hc clear 9.0→7.5%, hidden reach 23.5→22.0%, FA progress 0.815→0.818, dead 4→3.5%,
    win 47.5→51.5%); candidate kept, installed generator unchanged. Clean NB226 export vs installed also failed gate
    slightly and was not adopted. Re-evaluate after aligned-engine rebaseline.

## 5. Seeds / tiers

- Standard evaluation seeds: `9700000`, `9200000`; frozen holdout: `9600000` (never used for tuning decisions).
- Tiers: smoke 100 games × 1–2 seeds; gate 500 games × 2 seeds; release/baseline 1000 games × 2 seeds (+ holdout).
- Runtime on opt1 act2: 100 games ≈ 30–35 s at jobs10; 500 games ≈ 2.5–3 min; 1000 games ≈ 5 min per seed.

### Aligned V3_1 / V3_1_1 retrain (`align1`, 2026-12-26)

- `ppo-fork-v3_1-align1`: from `ppo-fork-v3_1c` iter23 → 48 (24 iters ×512, 0 errors); aligned 2×100 eval: hcClear 52.0% (was 29.5%), hiddenReach 65.0% (40.0%), FA win 85.5% (80.0%), dead 4.5% (7.0%), dmg 61.78 (44.95), R 14.981 (11.953).
- `ppo-fork-v3_1_1-align1`: from `ppo-fork-v3_1_1` iter11 → 36 (24 iters ×512, 0 errors); aligned 2×100 eval: hcClear 74.0% (was 65.0%), hiddenReach 89.0% (78.5%), FA win 94.5% (91.5%), dead 1.0% (0.5%), dmg 192.48 (163.65), R 17.671 (16.551).
- Both used `--jobs 12`, `ECON_INFER=1`, `ECON_INFER_JOBS=12`, `ECON_INFER_EVAL=1`, eval every 4 iters; artifacts under gitignored `training/.runs/fork-*/runs/*-align1/`.

### Hidden-gate reward cliff fix + align2/align3 (2026-12-26)

- 200-game action audit found the old gate shaping (`win and not hid`) created a cliff: a FA win with `hidSum≈349` earned
  about 37 bonus, while crossing 350 into the hidden core dropped the gate bonus to 0 and paid only HC progress.
- `real_reward.py`/`act2_bc.py` now pay `HID_GATE_W * gate_progress(hidSum)` on every FA win (including hidden-reaching games;
  hinge at the gate ≈0.9375 → 37.5), so entering the hidden core keeps the gate bonus and adds HC progress/time reward.
- `act2-align2` (240→? actually 200→240, jobs12): 2×100 hcClear 3.5%, hiddenReach 23.5%, faWin 37.0%, dead 14.0%, dmg 36.37, R 7.78.
- `act2-align3` (240→280, jobs16 GPU inference): 2×100 hcClear 7.0%, hiddenReach 42.5% (+19pp, p<0.0001),
  faWin 48.5% (+11.5pp, p=.0059), FA progress 71.8%, HC progress 20.8%, dead 13.5%, dmg 40.80, R 9.26 (+1.48 CI
  [0.61,2.34]).
- `act2-align3` 500-game gate (2 seeds ×500): hcClear 4.8%, hiddenReach 36.2%, FA win 45.3%, FA progress .7212, dead 11.5%, dmg 39.75, R 8.964; registered as `gate-aligned-act2-align3-500`. `act2-align4` continues 280→320.
- `act2-align4` paused cleanly at iter280 and resumed to 320 with jobs16 GPU inference.
- `act2-align4` 500-game gate (2 seeds ×500, 1000 games): hcClear 6.8%, hiddenReach 42.6%, FA win 50.6%, FA progress .7528, HC progress .2129, dead 10.9%, dmg 45.12, R 9.656, median 9.891; paired vs align3 500-game gate: hcClear +2.0pp CI [0.1,4.0], hiddenReach +6.4pp p=.0006, FA win +5.3pp p=.0050, R +.69 CI [.31,1.09]. Registered `gate-aligned-act2-align4-500`; `act2-align5` continues 320→360.
- `act2-align5` 500-game gate (2 seeds ×500): hcClear 7.6%, hiddenReach 46.2%, FA win 53.3%, FA progress .7709, dead 10.8%, dmg 47.86, R 10.022; vs align4 500g: hcClear +0.8pp (ns), hiddenReach +3.6pp (p=.0575), FA win +2.7pp (ns), dmg +2.74 (CI positive), R +.37 (CI -0.02..0.76). Registered `gate-aligned-act2-align5-500`; plateau signals need new reward/placement/teacher levers.
- `act2-align6` reward rebalance (`ECON_REAL_SURV=3`, `ECON_REAL_HC=50`, `ECON_REAL_TB_HC_MAX=70` overrides) 500-game gate: hcClear 8.4%, hiddenReach 48.8%, FA win 57.8%, FA progress .7817, HC progress .2591, dead 9.8%, dmg 50.37, R 10.408. Paired vs align5 500g: FA win +4.5pp CI [1.0,7.9] p=.0122, HC progress +2.78pp CI positive, dmg +2.51 CI positive; hcClear/hiddenReach/R CI cross 0. `act2-align7` continues 400→440 with same override.
- `act2-align7` 500-game gate (2 seeds ×500): hcClear 9.2%, hiddenReach 52.3%, FA win 57.7%, FA progress .8004, HC progress .2775, dead 8.0%, dmg 53.86, R 10.779. Paired vs align6 500g: hiddenReach +3.5pp (p=.0694), dead -1.8pp, dmg +3.49 (CI positive), R +.37 (CI -0.03..0.77). `act2-align8` continues 440→480.
- `act2-align8` 500-game gate (2 seeds ×500): hcClear 12.7%, hiddenReach 52.8%, FA win 58.4%, FA progress .8005, dead 10.3%, dmg 53.76, R 11.134. vs align7 500g: hcClear +3.5pp CI [0.9,6.0] p=.0087, HC progress +3.54pp CI positive, dead +2.3pp worse (significant), R +.355 CI crosses 0. Registered `gate-aligned-act2-align8-500`; aligned placement retrain `placement-act2-align8-rl` started (60 its, B24 K8 seeds6, leader-frac .4, inverse leader objective, lowlp0, holdouts; candidate-only until gate).
- **Aligned placement generator**: `placement-act2-align8-rl` (60 its, B24 K8 seeds6, leader-frac .4/K10/seeds10, inverse leader, lowlp0, holdouts) passed 2×500 gate and was installed 2026-12-26 with backup `placement-act2.backup-20261226-155433.genrs`. Align8 500g with new genrs: hcClear 15.6%, hiddenReach 55.4%, FA win 61.5%, FA progress .8162, dead 8.1%, dmg 55.24, R 11.519 (vs old genrs hcClear 12.7%, hidden 52.8%, FA win 58.4%, dead 10.3%). `act2-align9` continues 480→520.
- `act2-align9` 500-game gate (new aligned placement genrs): hcClear 18.0%, hiddenReach 59.0%, FA win 65.2%, FA progress .8397, HC progress .3710, dead 7.2%, dmg 57.65, R 12.107. vs align8+newgenrs 500g: FA win +3.7pp p=.045, FA progress CI positive, HC progress +3.52pp CI positive, dmg +2.42 CI positive, R +.588 CI positive. `act2-align10` continues 520→560.
- `act2-align10` 500-game gate (new placement genrs): hcClear 19.1%, hiddenReach 60.5%, FA win 65.1%, FA progress .8322, dead 8.8%, dmg 58.91, R 12.201. vs align9 500g: hcClear +1.1pp (ns), hiddenReach +1.5pp (ns), FA win flat, FA progress -0.75pp (ns), dead +1.6pp (ns trend), R +.09 (ns): plateau. `act2-align11` experiments with FA credit 30 / FA time cap 45 (SURV3/HC50/TB_HC_MAX70 unchanged).
- **Placement refinement (2026-12-26)**: `placement-act2-align10-rl` (40 its from align8 RL cur.pt, align10 net, lr 1e-5) passed 2×500 gate and was installed with backup `placement-act2.backup-20261226-190007.genrs`; align10 500g with new genrs: hcClear 19.5%, hiddenReach 61.6%, FA win 67.3%, FA progress .8394, dead 8.1%, dmg 60.53, R 12.333. `act2-align12` continues 560→600.
- `act2-align12` 500-game gate (refined placement genrs): hcClear 20.9%, hiddenReach 60.0%, FA win 64.9%, FA progress .8340, dead 7.7%, dmg 61.26, R 12.324. vs align10+refined placement 500g: hcClear +1.4pp (ns), hidden -1.6pp (ns), FA win -2.4pp (ns), R flat — plateau; align12 #1 by hcClear ordering, align10-placement3 balanced alternative. No further automatic PPO run; next focus hidden teacher/BC or FA curriculum/composition.

### Teacher/BC v2 aligned experiment (2026-12-27)

- `act2-teacher --teacher net --net align12/cur --games 240` (aligned env, genrs layout, hidden branches): 53,772 steps, 0 errors, lateSteps 31,027, winSteps 35,778; data `teacher-align12-240`.
- Fixed `act2_bc.py` TeacherData for hidden-branch segments (`row.n` primary only; `br.x[].start/n/real` segments get their own outcome/value targets and win mask); unit test added.
- BC v2 `bc-align12-240` (8 epochs, min-round10, oversample-late2, label-smoothing .05, value-coef .5, value-scale .1): train/val/test acc 92.2/82.5/81.3%, val value loss 7.68 (overfit); standalone 2×100 hcClear 18.5%, hidden 54.0%, FA win 57.5%, dead 10.5%, R 11.268 — below current best; rejected as init. Next experiment `act2-align13` lower-LR (ECON_LR=1e-5) 600→640 from align12 state.

### act2-align13 + three-version aligned comparison (2026-12-27)

- `act2-align13` (ECON_LR=1e-5, 600→640 from align12 state, refined placement genrs, SURV3/FA20/HC50/TB_HC_MAX70, jobs16 GPU inference, 0 errors) 2x100: hcClear 23.5%, hidden 63.5%, FA win 68.0%, R 12.803; 2x500 gate `gate-aligned-act2-align13-500`: hcClear 21.4%, hidden 60.4%, FA win 66.7%, FA progress .8450, dead 7.7%, dmg 57.93, R 12.565, median 12.787. Paired vs align12: hidden/FA win small ns gains, dmg -3.33 significant regression; current act2 hcClear #1, align10-placement3 balanced alternative.
- Training paused; all three aligned best checkpoints evaluated 2x500 on seeds 9700000/9200000 (1000 games each): V3_1_1 `gate-aligned-v3_1_1-align1-500` hcClear 74.1%, dmg 197.29, R 17.640; V3_1 `gate-aligned-v3_1-align1-500` hcClear 56.0%, dmg 64.81, R 15.514; act2 `gate-aligned-act2-align13-500` hcClear 21.4%, dmg 57.93, R 12.565.

### Plan A: national plan + plan features + placement rehearsal (2026-12-27)
- `server/match/nationalPlan.js`: act2 seat plan chooses main nation P (Stronghold-RL value order: laterano, victoria, kjerag, kazimierz, yan, sargon, siracusa, egir; skips inactive/reserved/dead bonds) and secondary class S from community pairs; opening band prefers the national band (or ABYSS fallback order ioleta/amedic/amiya/bldsk) but `botAlphaArk` keeps `profile.band` (`band_amiya`) by default for parity with the trained policy; `SP_ALPHAARK_PLAN_BAND=1` opts into the national band, `UPEVAL_BAND` fixes a band, `SP_ALPHAARK_PLAN=0` disables the plan.
- `server/match/botNationalPolicy.js`: national-route procurement policy (`NAT_POLICY`) used by the rule teacher (`training/tools/act2-teacher.mjs`), while the teacher keeps `ECON_BAND=band_amiya` and ensures the plan at draft.
- `band_ioleta` is now in Rust `PORTED_BANDS` (its battle buff was already ported); act2 national-band prep effects remain unported.
- Plan token features (dimensions unchanged, TI=12/TF=32): shop chess floats cols 16/17/18 = in P / in S / new P; bond floats cols 11/12 = plan P / plan S. Controlled by `ECON_NAT_PLAN=1` (default for act2 staging); JS tokenizer and Rust engine stay token-identical (218/218 stream steps, logit diff 0).
- Placement: `botAlphaArk` builds a candidate layout pool from legacy `REHEARSAL_VARIANTS` + contact repairs + sidecar genrs map and rehearses real battles up to `SP_ALPHAARK_REHEARSAL` candidates (default 6, range 0..8; 0 disables). Fallback is the sidecar genrs/default layout.
- Tests: `test/match/national-plan.test.js` (selection, conflicts, fallback bands, nat policy, tokenizer columns) + existing alphaark suites: 53/53 pass.
- PPO run `ppo-fork-act2-plan1` (`ECON_LR=1e-5`, 40 iters from align13 state, `ECON_BAND=band_amiya`, `ECON_NAT_PLAN=1`, SURV3/FA20/HC50/TB_HC_MAX70) finished 2026-12-27 (exit 0, 0 errors). Exported best checkpoint `net_023.pt` as `export-023` and evaluated `plan1-net023-500` (eval-suite key `aeb1b26c769b...`, 2x500 seeds 9700000/9200000): hcClear 25.0% vs align13 21.4% (+3.6pp, 95% CI +0.6..+6.6pp, McNemar p=0.0248), hiddenReach 62.4% vs 60.4%, FA win 68.1% vs 66.7%, dead 7.6% vs 7.7%, dmg 57.79 vs 57.93, R 12.716 vs 12.565.
- Larger PPO run `ppo-fork-act2-plan2` (200 iters x 512 games = 102,400 games from `plan1/net_023.pt`, jobs 16, `ECON_LR=1e-5`, `ECON_BAND=band_amiya`, `ECON_NAT_PLAN=1`, SURV3/FA20/HC50/TB_HC_MAX70) finished 2026-12-27 exit 0, all 512-game iters err 0. Exported `net_199.pt` as `export-199`; `plan2-net199-500b` (key `c9c5c8e8668a...`, 2x500 seeds 9700000/9200000) vs `plan1-net023-500`: hcClear 31.8% vs 25.0% (+6.8pp, 95% CI +3.6..+10.2pp, McNemar p=0.0001), hiddenReach 69.2% vs 62.4% (+6.8pp, p=0.0001), FA win 73.4% vs 68.1% (+5.3pp, p=0.0016), faProgress 87.0% vs 84.3%, hcProgress 51.1% vs 42.9%, dead 7.2% vs 7.6%, dmg 61.31 vs 57.79 (+3.52, CI +1.40..+5.53), R 13.815 vs 12.716 (+1.10, CI +0.67..+1.53). Runner-up `plan2-net139-500b` (key `1bc433d2860c...`): hcClear 29.2%, hidden 69.0%, FA 73.1%, dmg 60.90, R 13.719; registry #1 is now `plan2-net199-500b`; holdout seed 9600000 (500 games): hcClear 35.6% vs `plan1-net023` 30.0%, hiddenReach 65.0% vs 64.4%, FA win 69.2% both, dead 7.8% vs 8.0%, dmg 59.52 vs 58.58, R 13.681 vs 13.273 (median 15.458 vs 13.919). Adopted as the production act2 model on 2026-12-27 20:43 (production `training/models/aligned/act2autochess` + `.json` copied from `export-199`, pid 855803, build `d3809eceb8d4` unchanged).

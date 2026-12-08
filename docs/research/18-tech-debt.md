# 18 — Technical debt register (post-FX work)

<!-- doc: role=research status=current -->

The FX / status work (docs/research/16, 17) is functionally complete for every row with a client signal; what remains
is tracked here so nothing is lost. Statuses: **done**, **open**, **blocked**, **by design**.

## 1. Register

| # | Item | State | Notes |
|---|---|---|---|
| TD-1 | `tools/golden-attrib.mjs` final step | **done** (`ab81110ca`) | It applied the regenerated corpus before the final run, so the run could only match and the check always failed. The final run now keeps the HEAD corpus: with your code and the old golden it must MISMATCH (proving the diff is moved by the change), then the regenerated corpus is re-applied. `docs/TESTING.md` §6.5 updated. |
| TD-2 | Operator talent FX rows the plan does not place | **in progress** | 57 rows carried at least one key no render/sim table or source named. First batch: 重岳 `chyue:t1` → `chyue_buff_01_start` (T1 拳意 self loop), 塞雷娅 `saria:suit` → `demkni_buff_01_self` (T1 suit stacks), W `cqbw:t1` → `cqbw_buff_01_start` (T1 设伏 self loop), 焰影苇草's heal output plays `reed2_treat_01` (T2 映耀). Second batch: 嵯峨 `saga:dying` → `saga_buff_01_start` (the 劝善 `cripple` mark on the enemy), 提丰 `talent:typhon:fang` → `typhon_buff_01` (def-penetration stacks), 薇薇安娜 `talent:vvana:shield` → `vvana_buff_01` (melee-block shield layers). 菲亚梅塔's `buff_peak_performance_*` is a blackboard key, not an effect (plan artifact). |
| TD-3 | Enemy talent / skill rows with no plan | **open** | 262 talent bindings, 197 bound (26 unmapped, 25 no-effects, 7 targets-only, 4 toggle-no-signal, 3 no-trigger); 126 enemy (unit, skill) pairs, 87 planned (27 without effects, 5 targets-only, 4 mode-only, 3 not in the index). The five mechanism gaps of §2.36 are closed. |
| TD-4 | Summons kit debts | **open** | 8 rows, all kit work: 麦哲伦 drones S3 buff (3), 缪尔赛思 waterman c-tier transitions (5 total across the two), 初雪 subbow DEF-down, 令 souls reborn/die, 浊心斯卡蒂 dedant conditional aura. Tokens: 23/78 (unit, skill) pairs have a plan. |
| TD-5 | Status icons | **open** | The status row is still drawn procedurally; the client's own status icon sprites are not extracted/mapped. |
| TD-6 | Per-effect audio signals | **partial** | Element bursts now play the client's `ep_break_*_audio` banks (docs/research/16 §2.37). The general `audioSignal` on buff/ability records (e.g. `gnosis_s_2[audio1]`, `bmbcar_unmovable`) is not wired — only unit attack / hit / skill / die banks plus the element cues. |
| TD-7 | Asset manifest shrink | **blocked (upstream)** | A full `fetch-assets` run keeps the current `data/assets.json`: 85 leaves (new operators' avatars / illustrations / some voices) have no file at the sources; the guard refuses the smaller manifest. The element cues were merged additively (registered in `data/assets.json` with the hash/stats recomputed). Needs the upstream files or a policy decision. |
| TD-8 | `RangeTileToggleChecker` | **blocked (client data)** | The range/tile object is not serialised in the client; `enemy_1288_duskls` / `_2`, `enemy_1292_duskld`, `makon` etc. cannot reproduce their toggle. |
| TD-9 | Element HUD gauge | **by design** | The client's radial sprites (`slider_ep_fill*`) are a battle-HUD gauge; PRTS says a white 元素值 bar, so the bar stays. No official cue exists for the gauge fill itself. |

## 2. Operator talent rows still open (TD-2)

Classification used: a key is **covered** when a render/sim table or source names it, **generic** when it is already
`index.generic.status`, otherwise **open**. The 57 rows with an open key are mostly one of:

- **Known-no-signal / already audited**: `kroos2_attack_hit_02` (extraAttack path), `swire2_buff_01_start*` (module
  stacks, in `TALENT_LOOP_OVERRIDES`), `blaze2_revive_buff` (`blaze2:downed`), `common_ resistance_01` (`resist`),
  `reed2_debuff_01` (`reed2:scorch`), `yu_skill3_annex_02` (yu S3 wall) — these are drawn out-of-plan; the coverage
  tool cannot credit them.
- **Waiting for a kit moment**: 夕 `dusk_buff_03_start*` (S3 realm vs 化境 layers), 玛恩纳 `mlynar_attack_01_*` (ramp
  thresholds not in the data), 令 `ling_buff_0*` (souls), 蕾缪安 `lemuen_talent_buff_02` (extradition marks),
  多萝西 `doroth_buff_01/02`, 水月 `mizuki_buff_01`, 羽毛笔 `crow_attack_buff_02/03`, 号角 `horn_buff_01_start_front`
  (fortress ally aura), 森蚺? etc. — the same rule as the skill rows: wire only when the kit's own state says the same.
- **Permanent self loops** (the pattern handled in this batch): a talent buff the client creates with INFINITY life on
  the owner — add a display marker and a table entry (重岳 / W / 塞雷娅 done). Candidates with the same shape: 嵯峨
  `saga_buff_01_start`, 薇薇安娜 `vvana_buff_01`, 提丰 `typhon_buff_01`, 菲亚梅塔 `buff_peak_performance_01/02`,
  流明 `lumen_buff_01_start` (if not the S3 loop), 伊内丝 `ines_imprison_01`, 逻各斯 `logos_talent_debuff_01`, etc.
- **Hit / debuff rows on enemies**: `mlynar_attack_01_hit_01`, `mantra_bounce_hit_01`, `takila_attack_01_buff_*`,
  `logos_talent_debuff_01` — a per-hit official play at the kit's damage moment (the `b.fx('official')` pattern).

The next passes should follow the §2.35 method: read the talent's client buff template (`config/buff_template_holder.ab`)
to see the exact condition, then use a display marker (loop), a status, or a one-shot at the kit's moment.

## 3. How to work this register

1. One item per change; FX rows in batches of a few units with PRTS + client evidence.
2. Golden: every one-shot / status event is attributed with `npm run golden:attrib -- --paths server/sim` (now fixed)
   and regenerated in its own commit; display markers do not move the corpora.
3. Keep `docs/PROJECT-STATE.md` and this table current; an item moves to **done** only with a commit and a test (or a
   written "no signal by design" reason).

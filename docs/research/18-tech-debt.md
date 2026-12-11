# 18 — Technical debt register (post-FX work)

<!-- doc: role=research status=current -->

## 0. Current policy (2026-12-11)

The **officialisation tail was concluded** on 2026-12-11 (owner: 「官方化尾巴收一下」). The remaining register entries are
kept for the record; none is a reachable display row without engine/kit work or a manual per-buff campaign.

- **Done**: TD-1, TD-4, TD-5, TD-9, TD-6 batches 1–3, the 2026-12-09 TD-2 batch (洛洛 / 夕 / 琳琅诗怀雅 / 寒芒克洛斯),
  and the 2026-12-11 TD-3 batch: 沸血骑士团精锐's kill-stack kit + loops, 萨卡兹骸骨拷打者's ATK-stack loop, and
  假想敌：蚀蛛's main-target death effect.
- **Closed (not pursued)**: TD-2's remaining operator rows (34 — all either already drawn out-of-plan, a per-kit engine
  moment, or by design), TD-6's per-buff audio mapping (manual campaign; the client has 1956 template signals / 537
  `battle.ON_BUFF_*` banks and only 1 of our 570 sim buff keys is an exact key match), and TD-3's remaining blocked
  rows (the originium-tile / carrier-link / commander-buff states are not modelled).
- **Blocked**: TD-7 (upstream files) and TD-8 (client data) — unchanged.
- **How to work it**: use the batch method in §3. Code and golden go in separate commits; audio uses
  `battle.fx('buffAudio', { signal })` + `BUFF_AUDIO` + `tools/assets/audio.mjs` + an additive `data/assets.json`
  entry. The tables in this document are the backlog.

The FX / status work (docs/research/16, 17) is functionally complete for every row with a client signal; what remains
is tracked here so nothing is lost. Statuses: **done**, **open**, **blocked**, **by design**.

## 1. Register

| # | Item | State | Notes |
|---|---|---|---|
| TD-1 | `tools/golden-attrib.mjs` final step | **done** (`ab81110ca`) | It applied the regenerated corpus before the final run, so the run could only match and the check always failed. The final run now keeps the HEAD corpus: with your code and the old golden it must MISMATCH (proving the diff is moved by the change), then the regenerated corpus is re-applied. `docs/TESTING.md` §6.5 updated. |
| TD-2 | Operator talent FX rows the plan does not place | **closed** (34 rows left unreachable) | 57 rows carried at least one key no render/sim table or source named. First batch: 重岳 `chyue:t1` → `chyue_buff_01_start` (T1 拳意 self loop), 塞雷娅 `saria:suit` → `demkni_buff_01_self` (T1 suit stacks), W `cqbw:t1` → `cqbw_buff_01_start` (T1 设伏 self loop), 焰影苇草's heal output plays `reed2_treat_01` (T2 映耀). Second batch: 嵯峨 `saga:dying` → `saga_buff_01_start` (the 劝善 `cripple` mark on the enemy), 提丰 `talent:typhon:fang` → `typhon_buff_01` (def-penetration stacks), 薇薇安娜 `talent:vvana:shield` → `vvana_buff_01` (melee-block shield layers). Third/fourth batches: 老鲤 `lmlee:guard` → `lmlee_buff_02_start` (the 有备无患 guard loop; template `lmlee_tr`), 伊内丝 `ines:atkSteal:` → `ines_imprison_01` (the stolen-ATK mark on the enemy), 羽毛笔 `talent:crow` / `crow:max` → `crow_attack_buff_02/03` (the kill-stack loop and the cap's own loop), 休谟斯 `humus:recycle` → `humus_buff_03` (the overheal shield while its value is above zero). 水月 `mizuki:slow:` → `mizuki_buff_01` (the slow aura loop on enemies in range), 余 `yu:t1` → `yu_talent_01` (his self loop while blocking). 灵知's `buff_frozen*` is the generic official freeze (by design); 菲亚梅塔's `buff_peak_performance_*` is a blackboard key, not an effect (plan artifact). 2026-12-09 batch (template evidence in docs/research/16 §2.38): 洛洛 `rockr:max` → `rockr_buff_01` (the cap layer of `rockr_t_1`; the base `[atk]` buff carries no effect), 夕 `dusk:realm` / `dusk:realmMax` → `dusk_buff_03_start` / `_02` (化境 stacks and the cap layer of `dusk_t_1`), 琳琅诗怀雅 `swire2_t_2` → `swire2_buff_02_start` (the paid save, event 82), 寒芒克洛斯 `kroos2_t_1[critical]` → `kroos2_attack_hit_02` (the crit's effect on the target). 2026-12-11: a final audit of the remaining 34 rows shows every one is already drawn out-of-plan (the coverage tool cannot credit it), a per-kit engine moment not in the data (ramp thresholds, soul tokens, carrier links), or by design (generic status); closing the tail, see §2. |
| TD-3 | Enemy talent / skill rows with no plan | **done for the reachable rows** (7 blocked/by design) | 262 talent bindings, 197 bound; 126 enemy (unit, skill) pairs, 87 planned. Third batch (2026-12-07): 喷射罐/喷爆罐 death boom (`kitWinbom`: `Boom.atk_scale` arts + `Boom.freeze` cold, silence-aware) and its `ENEMY_DEATH_FX`; 假想敌：丛生 `ab:accrit_noheal` → `enemy_accrit_buff_02`; 萨卡兹枯朽战车 `ab:nhtank_charge` → `enemy_nhtank_attack_buff_01` (SP full, the template's `CheckHasSp EQUALS`); 假想敌：黑云 `ab:acfort_loaded` → `enemy_acfort_skill_01_end` (SP > 0); 矩兽 `reg:beastHigh/Low` → `enemy_dyjsfg_buff_01/02` (moving / stopped) and the death field-wipe `enemy_dyjsfg_skill_02_range_02`. 10 rows still carry an open key — classified below. 2026-12-11 final batch: 沸血骑士团精锐 `enemy_1103_wdkght_2` got its hand kit (any enemy-side death → +1 stack ATK+10 %/ASPD+5, max 10; loops `enemy_wdkght_skill_01_buff`, cap layer `enemy_wdkght_skill_01_start_03`), 萨卡兹骸骨拷打者 `ab:torture` → `enemy_spnaxe_2_buff_1`, and 假想敌：蚀蛛's death effect now plays on an `ON_OWNER_KILLED_BY_MAIN_TARGET` kill (`_lastHitMain` set by the damage layer, display-only). The remaining 7 are blocked (originium tiles, carrier link, commander buff) or by design. |
| TD-4 | Summons kit debts | **done for the reachable rows** | 流形 (缪尔赛思) c-tier transitions wired at the kit's own moments: `c0_to_c1` on the uncopied birth, `c1_to_c2/3` on the copy, `c2/3_to_c0` when the form ends on a redeploy, `c0_to_c2/3` for a split clone born copied. The S3 split summon (`SpawnTokenOnTileByIDAbility`) plays `refresh_01` on the existing 流形, `split_start_01` on the clone, and `c3_to_c0` when the clone's summon override finishes (expiry or death). 海嗣's `skadi2_t_2` conditional eye aura wired (`skadi2:seabornEye` on `abyssal` allies inside a seaborn's range). 初雪's subbow DEF-down is already the generic `defDown` status (`buff_defdown`). 麦哲伦's drones and 令's souls have no chess record in either mode (unreachable). Tokens: 23/78 (unit, skill) pairs still have an extractor plan (unchanged; the kits' claims are at their own state). |
| TD-5 | Status icons | **done (dialog kept, button removed per owner)** | The autochess battle UI has **no per-unit status row**: its buff UI is the top `btn_check_buff` + `autochess_hud_buff_dialog` (`autochess_hud_buff_item` = `buff_icon_bg` plate + one of the 7 `buff_icon_hub` category badges + name/description), and unit control states are shown by the official status VFX only. The fork's above-unit icon row and right-edge effects column are removed; a HUD buff button opens the dialog listing `m.private.effects` (band → `icon_band_skill`, team → `icon_team_buff`, 机变/garrison → `icon_specific_char`, item/other → `icon_player_buff`) with the official plate and name/description. `statusIconKey` stays for `statusTexture('blocked')` only. **2026-12-10 (owner):** the bolt/「生效中的效果」button was not requested and is removed from the HUD (`hud.js` / `screens/game.js`); `ui/buffDialog.js` and its styles stay for a future entry, currently unreachable. The status row and effects column stay removed. |
| TD-6 | Per-effect audio signals | **closed** (6 signals wired; manual campaign not pursued) | Element bursts play the client's `ep_break_*_audio` banks (docs/research/16 §2.37). New infrastructure (2026-12-07): `BUFF_AUDIO` (client `audioSignal` → `sfx.battle` cue), `AudioManager.buffCue`, a `buffAudio` sim fx kind, and the client's `battle.ON_BUFF_*` banks are addressable; manifest entries are added additively (the `fetch-assets` shrink guard still refuses a full rewrite). First batch: 流形's fake death `mlyss_wtrman_t_1[fakedeath]` → `mlyssFakeDeath` (`p_skill_wtrlimedead.mp3`, already local), played when the token is **killed** (not on expiry) instead of the generic token-death sound. Second batch (all local files): 止颂 S3 `lessng_s3_normal_audio` → `lessngS3` (only when the caster is not under a resistable abnormal state, the client's `lessng_s3[anti]` branch), 凛御银灰 S2 slash `svash2_s_2[hit]` → `svash2S2Hit`, 图卡 S3 mark trigger `tocka_s3_trigger_start_audio` → `tockaS3`. Third batch (fetched from AA2 through the GitHub proxy): 寒芒克洛斯 S2 warmed `kroos_s_2[warmed]` → `kroosS2Warmed` (at the 40-stack warming counter) and 伺夜's wolf fake death `vigil_wolf_t_1[fakedeath]` → `vigilWolfFakeDeath` (killed only; plays on top of the wolf's own death sound). The kits emit `b.fx('buffAudio', { signal })`; the audio layer resolves it through `BUFF_AUDIO`. The rest is a manual `sim key → client template → bank` campaign: the client has 1956 template signals / 537 `battle.ON_BUFF_*` banks, and only 1 of our 570 sim buff keys is an exact template-key match. |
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

### 2.1 Enemy rows still open (TD-3)

After the third batch the audit prints 10 rows with an open key (was 18). The rest are:

| Unit | Key | State | Why |
|---|---|---|---|
| `enemy_10123_uareap` 破城者 | `enemy_uareap_buff_01` | **blocked** | Its template (`uareap_a[effect_manager]`) only creates the effect while the owner carries `enemy_uacomd_extra_power` (an allied commander buff not modelled). |
| `enemy_1103_wdkght_2` 沸血骑士团精锐 | `enemy_wdkght_skill_01_buff`, `…_start_03` | **open (kit)** | No kit at all: the 10-stack `enhance.atk` / `enhance.attack_speed` talent (`GlobalAuraAbility`, mark on targets) is unimplemented, so there is no moment to hang the loop on. |
| `enemy_1162_magmot` 术师快艇 | `enemy_magmot_idle_01` | **by design** | The swim move loop is wired (`ENEMY_FLAG_FX.move`); the idle loop has no standing-flag signal in the snapshot. |
| `enemy_1191_krgrg` 冰原卫法者 | `buff_frozen`, `buff_frozen_to_enemy` | **by design** | The freeze is drawn by the generic official `buff_autochess_frozen`; the client's generic-game `buff_frozen` is a different prefab and its `_hitEffects` are application bursts. |
| `enemy_1364_spnaxe_2` | `enemy_spnaxe_2_buff_1` | **open** | The buff is created on the carrier's mark (`enemy_bmbcar2_passive`); the carrier/passenger link is not modelled. The heal one-shot (`enemy_spnaxe_heal`) is already played. |
| `enemy_1422_lrsldr` / `_2` | `enemy_lrsldr_buff_01` | **blocked** | The switch-mode FX is gated on `enemy_bigstorm[mark]` / `buff_originum[tile]` / `enemy_lrcmra[originum][mark]` — the originium-tile states are not in the sim. |
| `enemy_9006_actoxi` 假想敌：蚀裂 | `enemy_actoxi_die_2_start` | **open** | The death effect is `ON_OWNER_KILLED_BY_MAIN_TARGET` only; that killer condition is not modelled (its poison-cloud death mechanic is). |
| `enemy_9008_acbunn` 假想敌：骨刺 (×2 rows) | `enemy_acbunn_switch` | **by design** | A cosmetic Cute/Horror form switch played while the stealth flag toggles; the sim's stealth is permanent, so there is no toggle. |

## 2.2 Summons rows (TD-4)

| Unit | Key(s) | State | Notes |
|---|---|---|---|
| `token_10030_mlyss_wtrman` 流形 | `c0_to_c1`, `c1_to_c2`, `c1_to_c3`, `c2_to_c0`, `c3_to_c0`, `c0_to_c2`, `c0_to_c3` | **done** | The c-tier transitions are played at the kit's own moments: born uncopied → `c0_to_c1`; a copy (skill start) → `c1_to_c2/3`; the old form ends on a type change or a redeploy reset → `c2/3_to_c0`; a split clone is born copied → `c0_to_c2/3`. Both `content/tokens.js` and `kits/ops/chess_char_6_11-mlyss.js`. |
| `token_10030_mlyss_wtrman` S3 summon | `refresh_01`, `split_start_01`, `c3_to_c0` | **done** | The ranged copy's `SpawnTokenOnTileByIDAbility` (token talent 2, ON_ABILITY_CAST_ON_TARGET → SpawnTokenCommon) spawns the split clone. `refresh_01` is the `[summon_refresh]` effect on the existing 流形, `split_start_01` the clone's `summon[trigger]`, and `c3_to_c0` the clone's `summon[override]` finishing when it expires or dies. Wired in both split paths. |
| `token_10017_skadi2_dedant` 海嗣 | `skadi2_buff_01_eye` | **done** | The client's `skadi2_t_2` adds the eye loop only to allies with the `abyssal` group tag. The sim's `skadi2:seabornEye` marker is refreshed on those allies inside a living seaborn's range (operator kit + the generic token kit). |
| `token_10026_bgsnow_subbow` 打印字 | `buff_defdown` | **done (by design)** | The kit applies the `defDown` **status**; `generic.status.defDown` is `buff_defdown`, the same prefab as the token talent's own row. The token plan cannot place a status the kit applies to an enemy. |
| `token_10005_mgllan_drone1/2/3` 无人机 | `token_mgllan_skill_03_buff_02` | **unreachable** | `char_248_mgllan` has no chess record in either mode (only `backups.json`), so the drones cannot be summoned. |
| `token_10020_ling_soul1/2/3` 弦 | `token_soul_02_die_*`, `token_soul_03_reborn_*` | **unreachable** | `char_2023_ling` has no chess record in either mode. |

## 3. How to work this register

1. One item per change; FX rows in batches of a few units with PRTS + client evidence.
2. Golden: every one-shot / status event is attributed with `npm run golden:attrib -- --paths server/sim` (now fixed)
   and regenerated in its own commit; display markers do not move the corpora.
3. Keep `docs/PROJECT-STATE.md` and this table current; an item moves to **done** only with a commit and a test (or a
   written "no signal by design" reason).

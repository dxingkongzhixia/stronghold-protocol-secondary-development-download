# META §4 — 联防 (Unite)

Part of [META.md](../META.md)

## 4. 联防 (Unite)

HP/SP restoration is completed after deployment and all `battleStart` effects. Living carry ratios remain exact,
including below 1% or fractional HP under a smaller new maximum. As approved for the reported Egir bug, opening
devour rebuilds attributes/mark chains without repeating HP loss or death/revive effects on a carried survivor.
Forced-down carry still participates in attribute chains and stays down without using a revive slot. Fresh units
without carry and other battle kinds retain normal devour damage; later redeploys do not reuse the old carry.
Planned after the normal combats, at the end of the COMBAT_END pause from the players still in (`Match._afterCombat`, so a
player who quit during the last field or the pause is neither a helper nor a leaker whose enemies re-enter; unite.js):
helpers = `unite.js helperOrder` (research 08 §5, PRTS 卫戍协议/帮助 §联防阶段): ≤ `unite.maxHelpers` (2) perfect players
chosen by most units on the field (downed included) > an active bond > most standing units > seat; the pair ordered by
units > active bond > Σ active layers > standing > seat (LP plays no part), the first one on the right-hand field
(colOffset +8, where escaped_multi enters), the other colOffset 0; the escaped template of that size routes the leaked
enemies by slot class, and the field is the round's own stage, opened to both halves (owner decision — GitHub #41's
escaped map is not used; the record is data only); each helper's pieces
on their prep tiles; helpers' operators carry
`{ hpPct, sp }` from `unitsEnd` ("阵地以其当前状态": the HP ratio and the 技力 only — a skill running at the end enters
switched off; summon pieces `{ sp }`, "召唤物仅修改技力"); an operator knocked out at the end of the helper's own
combat carries `{ down: true }` (PRTS 卫戍协议/帮助: "部署完成后…上一阶段为退场状态的干员强制退场"): deployed, then forced out
at once, it lies on its tile with the redeploy ring and redeploys like after any knock-out (docs/SIM.md §1.1; user
playtest #5 item 2 — it used to stay out and vanish); its timer is its full redeploy time (the official setup carries
only hp / tech per operator; confirmed by the user), with the redeploy-time effects that start with the battle (机变 征召); summons are
fielded as the board has them (their SP carried); `flags.layerGainsEnabled = false`; time limit = the round's combat limit.
Every enemy still alive at the end (leaked again, or never spawned before the limit) costs its **source** player 1 LP.
**Only what the escaped wave sent in is billable** (player report, 2026-10-16): an enemy that appears while the field runs
— a split child (磨砻's 木制瑞印, 沉沙's 断刃), a summon — never crossed the leaker's own goal, so the field tags it
`uniteRuntime` (sim/battle/spawns.js) and it is neither billed nor shown in the live counter. That tag is about billing
only: `counted` reads as on any field, so a helper's knock-out of such an enemy still counts in the match's `stats.kills`
and in its `killed`. A client-run 联防 result may still bill a survivor only to a leaker who sent that enemy in, and only
for what the wave itself sent. A leak marked `uniteRuntime` is accepted only by spending the offspring budget the
parents' data allows (official `levels/enemydata/enemy_database.json` talent blackboards `DeadSpawn.enemy_key` /
`DeadSpawn.cnt`: 磨砻 2, 烹泉 4 …; fields.js offspringPerParent / `takeDerived`); otherwise the result is refused
(`unite runtime`) and the server re-simulates. The flag is copied only after that take, and only when the spec is a
联防 — a forged flag on a normal field is dropped, not stored. [ASSUMED] This budget cannot prove origin: a key that
is both a scheduled body and another enemy's child (27 such keys in the current tables) can still be flagged within
that offspring cap; only `SP_VERIFY=all` closes that.
**Live counter** (user playtest #6 item 7; PRTS 卫戍协议/帮助 "防卫失败的玩家可通过上方信息栏确认自身所属敌人的剩余数量"):
while the 联防 runs, each leaker's `m.public players[].uniteLeft` = its enemies still standing on the field (not spawned
yet, alive, or through again) + its leaks that could not re-enter — what settlement would charge before the cap —
and `pendingLp` = min(`lpCapPerRound`, uniteLeft) (`Match._uniteLeft`). Sources: the authority's `b.progress.left`
(`{ [leakerId]: n }`, server/sim/spec.js `uniteLeft` / `battleProgress`), the server-run field's timeline samples
(`fields.js timelineSample`: `[gt, killed, total, resolved(, left)]`, `left` only on a 联防 field) read on the field clock, or the streamed battle itself
(legacy mode; `_uniteTick` republishes about once a game second); exact from the field's result once it is done
(`uniteSurvivors`). Live values are clamped to what the escaped wave sent that leaker (`fields.js uniteBillBounds`:
`keySourceCounts` only — the same set settlement bills). It only ever falls, as the helpers strike the sent-in enemies
down — a split or a summon adds nothing (spawns.js tags a runtime spawn `uniteRuntime`); every client that has the
联防 field on screen shows its local replica's counts while it runs — the
leaker's own capsule / row (`ui/hud.js uniteRemaining`) and the leakers' team rows (`ui/teamPanel.js rowLp`
`uniteLocal`, the battle runner's `state().uniteLeft`) — else this value. The settled loss stays min(10, survivors).

---

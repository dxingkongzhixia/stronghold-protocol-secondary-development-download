# SIM §9–§9 — Wire format (snapshot.js, DESIGN §8.2)

Part of [SIM.md](../SIM.md)

## 9. Wire format (snapshot.js, DESIGN §8.2)

- `snapshot()` → `{ fieldId, t, units: [[id, x, y, hp, maxHp, sp, spMax, flags, anim]], dp, killed, total, resolved, dps?, boss?, down?, elem?, ammo?, coins?, energy?, wolves?, neg?, stand?, standCut?, layers?, charges?, bondTimers?, motes?, face?, traps?, fxbuffs?, protocol?, pluginView? }`.
  `dps` is present only on a shared field (more than one player). Like the other optional keys, `traps` (the close-mouth
  button's `[id, active, closed, used]`), `fxbuffs` (the whitelisted buff marks a unit carries) and `protocol`
  (the boss-protocol HUD) are emitted only when non-empty.
  `killed` counts every `counted` knock-out (§1.3) and `total` only the enemies this field scheduled (`inTotal`), so it may
  exceed it; `resolved = min(total, killedInTotal + leakedInTotal)` is the HUD capsule's numerator (DESIGN §14 顶栏胶囊).
  `sp/spMax` show remaining duration/ammo as a draining bar while a timed skill is active (ammo: `ammoLeft / ammoMax`, the
  activation's real total — 拉特兰's and 逃犯引渡手续's extra bullets included, community report #35). Units in DIE state stay 0.8 s.
  Active finite zero-SP duration skills display `timeLeft/duration` using `duration` as `spMax`; after end they show
  `0/0`. This display capacity leaves runtime SP/cost unchanged; active skills carry `UF.SKILL`.
  `down: [[id, respawnAt, respawnTime, state, row, col]]` (only when non-empty) = operators lying down waiting to redeploy
  (`Battle.isDown(u)`: reason `'killed'` or `FORCED_EXIT` (§1.1 carryState `down`), or a forced exit `'retreat'` /
  `'merchant'` (GitHub #60) — every removal but the 突袭 `'raid'` —, not removed for good, deployed at least once, a finite
  respawn timer; `state` = constants.js
  `DOWN_STATE`: 0 counting, 1 timer done / DP short, 2 timer done / its tile taken — a safeguard: no ally deploys on a
  knocked-out operator's tile, §1; `row, col` = the tile it lies on and comes back on, `unit.body`); `elem: [[id, element, fill,
  cooldownEnd, cooldown]]` (only when non-empty) = `elementView` of every unit with a gauge or a running 爆发冷却 (§3);
  `ammo: [[id, left, magazine]]`, `wolves: [[id, left, max]]` and `neg: [[id, fill]]` (each only when non-empty; display only) = the HP-bar
  readouts of `snapshot.js` `ammoView` (an ally's running ammo skill: whole rounds, the magazine = `ammoMax`), `wolfView` (伺夜's 狼群:
  `mem.shadows` of `mem.wolfCapacity`) and `negView` (`unit.negFill()`, set by 斩业星熊's T1 业火: the 我执 pool as a share of its cap);
  UnitInfo `ammoSkill` marks an ally whose skill is an ammo magazine (DESIGN §8.2).
  `fieldMeta()` lists the knocked-out operators too (a client joining mid-battle shows them; DESIGN §18.3).
  `stand: [[id, until]]` (only when non-empty) = the game time each enemy's attack recovery ends (`atkStandUntil`: it
  stands for the rest of its attack clip, §1.2 `attackStand`) — enemies alive, deployed, visible, neither feared nor stunned;
  display metadata the battle never reads (PR #381). When `until` falls between two snapshots the renderer holds the older
  position until then and interpolates the rest of the interval (HP / SP keep the whole interval); a newer snapshot that
  moved before `until` is interpolated linearly; while the newest snapshot still holds a stand nothing is extrapolated
  (the next one confirms the move). A snapshot without the field interpolates over the whole interval, a teleport or a
  redeploy still snaps first, and nothing is inferred from the attack animation. `standCut: [[id, at]]` (only when
  non-empty) = the latest game time each enemy's recovery was cut or ignored (a displacement — 失衡 —, fear, a stun, hiding,
  leaving the field), one per enemy: an interval whose newer snapshot carries a cut inside it is interpolated linearly even
  when the older stand ended inside it too, and an older cut leaves a later stand alone. It covers the enemies listed in
  `units` (the 0.8 s death window included), never a hidden or unlisted one. The newest snapshot showing a death, a stun
  (freeze, sleep, 浮空 included) or a block is not extrapolated until a later snapshot shows it moving again; the
  extrapolated velocity uses the same moving span as the interpolation (the stand is not in its denominator).
- `drainEvents()` tuples: `['spawn', UnitInfo]` (first appearance), `['deploy', id]` (every (re)deploy and 【移动】 — the client plays the deploy and its interpolation snaps instead of sliding), `['atk', src, tgt, projKind]`
  (`none|arrow|bolt|bomb|lob|orb|drone|enemy|boomerang|droneBomb|chain|chainHeal`; a boomerang's way back has no event — the
  renderer flies it back to the thrower at `BOOMERANG_RETURN_SPEED`; an enemy's `profile.shot` may name another kind,
  e.g. `mortar` for 帝国炮火先兆者, which the renderer does not draw — its fx `bombardShell` is the shell), `['dmg', tgt, amount, type, 'r'?]` (`phys|arts|true|burn|neural|necrosis|apoptosis|erosion`; a trailing `'r'` is display-only, the official red number),
  `['heal', tgt, amount]`, `['skill', id, 1|0]`, `['engage', id]` (an ally's first attack that hits an enemy — the client's
  行动开始 voice, DESIGN §21.30), `['die', id, reason]`, `['leak', id]`, `['status', id, key, 1|0]`,
  `['fx', kind, x, y, extra]` (`hitCap` `{ id, n }`: a leader's hit cancelled by 限伤 — the renderer draws nothing;
  `extra.form` = the unit's model form from then on — an enemy's `content/enemies/helpers.js setForm`, a 傀儡师's 替身 — `shared/protocol.js fxForm`),
  `['layer', playerId, bondId, n]` (n = the layers actually added, capped at 999), `['bounty', playerId, coins]`,
  `['rate', id, seconds]` (#729: the unit's OWN attack interval — `s.interval`, every buff/skill/form applied — changed.
  Emitted once per change: the first value travels in the spawn `UnitInfo.atkInterval` and is not repeated, a later change
  is never swallowed by that seed, and a unit that is dead / undeployed / unchanged sends nothing. Display only: the client
  paces the attack clip over it (`public/js/render/attackRate.js`) instead of measuring two attacks itself; nothing in the
  sim reads these tuples, and the golden digests record them only as per-kind counters).
- `UnitInfo = { id, kind, side, ownerId, defId, name, tier, golden, spine, skin?, avatar, ownerCharId?, x, y, facing, dir, maxHp, atkInterval?, motion?, boss?, uid?, form?, skillIndex?, ammoSkill?, moduleId?, items?, standInFor?, diy?, potential?, cultivate? }` (`atkInterval`: the unit's own attack interval in game seconds at spawn — `s.interval`, buffs included; #729. The client paces the attack clip over it, so the first swing of a battle or of a unit joining mid-battle is already right; a later change arrives as a `['rate', …]` tuple. Display only) (`potential` / `cultivate`: an ally operator's potential below 6 and its 练度 tier, 0.2.2 — a teammate's card composes its numbers from them) (`standInFor`: a 补位 stand-in's replaced operator charId — `spine` / `avatar` / `name` are the stand-in's, DATA.md §18; the prep scouting units of `Match.prepFieldMeta` carry it too, board and held pieces alike with the stand-in's art (the owner's recall of the official mode, 2026-10-06), and so do the m.result lineups; `diy`: a 自选 piece's pick `{ charId, skillIndex, uniEquipId }` — `defId` is its slot, `spine` / `avatar` / `name` the operator's; the prep scouting units of `Match.prepFieldMeta` and the m.result lineups carry it too (server/match/player/diy.js, the client composes the operator's card from it); `skillIndex`: an ally's equipped skill, DESIGN §16; `form`: the unit's current model form — `content/enemies/helpers.js setForm`: 掠海漂移体 `'crawl'`, 暴鸰 `'bombed'` after its drop, 转译基底·α's forms …; a 傀儡师 fighting as its 替身 `'doll'` — so a view built mid-battle from `fieldMeta()` starts on that clip set; `items`: an ally operator's equipped item ids — a 变形同构体 wearer is a member of the bond it grants on the client too, the bond popup and the detail card's chips)
  (`dir` = the unit direction, allies meaningful, enemies 'RIGHT'; `facing` = its horizontal sign for sprite flipping)
  (`spine`/`avatar` are asset ids from data).
- flags: UF bits (blocked 1, stunned 2, frozen 4, stealth 8 — 隐匿 (an enemy's only while not blocked / revealed and not within 3 s of a block's end) or an ally's 隐匿; 迷彩 is a separate bit (`snapshot.js flagsOf`) — skill 16, shield 32, invuln 64, cold 128, sleep 256, flying 512, camou 1024);
  anim: ANIM codes (idle 0, move 1, attack 2, skill 3, die 4, stun 5, deploy 6).

---

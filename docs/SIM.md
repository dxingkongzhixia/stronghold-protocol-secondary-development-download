# SIM.md — battle simulation engine reference (server/sim)

<!-- doc: role=reference status=current -->

Audience: **content authors** (kits, bonds, garrisons, items, bands, enemies, bosses, devices, choices) and the
**match owner** who drives `Battle`. The normative contract is DESIGN.md §5 ([design/engine.md](design/engine.md));
this file documents the concrete implementation, every hook and helper, the SkillSpec schema with worked examples,
the profession defaults and the test harness. Everything here is deterministic: the only randomness is `battle.rng()`,
and the only floating-point functions are correctly rounded ones (`detmath.js` below), so a battle gives the same bits in
every browser and on the server.

> **Navigation.** §1 Driving a battle · §2 Units · §3 Buffs / Mods / statuses · §4 Damage & heal pipeline · §5 Hook bus · §6 Engine helpers (content must use these) · §7 Skills · §8 Professions · §9 Wire format · §10 Testing content · §11 Tools · §12 Data notes.
> The normative contract is DESIGN §5 ([design/engine.md](design/engine.md)); this file is its **implementation** reference. See also [`docs/DATA.md`](DATA.md) (data fields), [`docs/META.md`](META.md) (match engine), [`docs/QUERY-INDEX.md`](QUERY-INDEX.md) (lookup).

```
server/sim/
  Battle.js        one field (normal / unite / boss / hidden) — the class: constructor, method install, public API
  battle/          Battle's methods by concern: players, lifecycle (start / step / end), hooks (bus, timers, callback
                   isolation), spawns, deploy, blocking, status (buffs, statuses), combat, queries (+ ranges), summons,
                   tiles (relocation, bodies, tactical points), displacement, economy (DP, layers, coins), events, waves (簇火),
                   triggers, domains (场), fever, traps
  constants.js     TICK, MOVE_SCALE, ATTACK_PAUSE, element numbers, tuning knobs
  rng.js           mulberry32 PRNG (+ int/range/chance/pick/shuffle/weighted)
  detmath.js       hypot / powi / sin / cos / atan2 with the same bits on every engine — the sim never calls the
                   implementation-approximated Math functions (hypot, sin, cos, atan2, pow, ** …; lint + test enforce it)
  grid.js          stage grid, tile semantics, 4-dir SPFA flow field per destination (Bresenham smoothing), obstacles
  units.js         Unit model + stat aggregation
  buffs.js         Buff model, mod keys, status catalogue
  damage.js        damage / heal pipeline, shields, dodge, element gauges
  targeting.js     range grids (rotated by the unit direction), target filters, priorities
  body.js          where a unit can be hit: huge units' hit rectangles — the helper of every range test on enemies
  dir.js           the 4 deploy directions: vectors, rotation, mirror (shared with server/match and browsers)
  projectiles.js   projectile flight & impact
  skills.js        SkillRuntime (SP, charges, triggers, kinds, SkillSpec)
  ai.js            operator attack loop, enemy route following / blocking / attacks
  fear.js          恐惧 movement of enemies: reachable-tile fan away from the source, random checkpoints, self-fear flutter
  professions.js   default behaviour per subProfessionId
  snapshot.js      wire format (UnitInfo, snapshot tuples, flags, anim codes)
  simdata.js       data access + normalisation (data/*.json, research fallback)
  content/index.js installContent / setupUnitKit / registerAllMeta
  content/enemies/ helpers.js, archetypes.js, one kit file per special type + leaders.js (content/enemies.js builds KITS)
  content/generic.js  generic kit from skill blackboards
  content/kits/index.js + kits/ops/*.js (one operator kit per file) + kits/shared/*.js,
  content/{tokens,bonds,garrisons,items,bands,enemies,bosses,devices,choices}.js  (content phase)
```

---

## 目录

> 导航用；每节正文才是准的（按标题里的编号 grep 更快）。

- 1. Driving a battle (match owner)
- 2. Units
- 3. Buffs, mods, statuses
- 4. Damage & heal pipeline
- 5. Hook bus
- 6. Engine helpers (content must use these)
- 7. Skills
- 8. Professions (server/sim/professions.js)
- 9. Wire format (snapshot.js, DESIGN §8.2)
- 10. Testing content (test/helpers/battleHarness.js)
- 11. Tools
- 12. Data notes (simdata.js)


## 分册 / Parts

> 本页保留导言与 §0（若有）；正文按章节分册，编号不变，引用仍写作 `SIM §N`。

| 章节 | 文件 |
|---|---|
| §1 | [part-01-s1-s1.md](sim/part-01-s1-s1.md) |
| §2 | [part-02-s2-s2.md](sim/part-02-s2-s2.md) |
| §3 | [part-03-s3-s3.md](sim/part-03-s3-s3.md) |
| §4 | [part-04-s4-s4.md](sim/part-04-s4-s4.md) |
| §5 | [part-05-s5-s5.md](sim/part-05-s5-s5.md) |
| §6 | [part-06-s6-s6.md](sim/part-06-s6-s6.md) |
| §7 | [part-07-s7-s7.md](sim/part-07-s7-s7.md) |
| §8 | [part-08-s8-s8.md](sim/part-08-s8-s8.md) |
| §9 | [part-09-s9-s9.md](sim/part-09-s9-s9.md) |
| §10 | [part-10-s10-s10.md](sim/part-10-s10-s10.md) |
| §11 | [part-11-s11-s11.md](sim/part-11-s11-s11.md) |
| §12 | [part-12-s12-s12.md](sim/part-12-s12-s12.md) |

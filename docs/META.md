# META.md — match & meta engine (server/match)

<!-- doc: role=reference status=current -->

Audience: **content authors** writing prep-side ("SERVER_*") effects in `server/sim/content/*.js → registerMeta(registry)`,
the **UI owner** consuming `m.public` / `m.private` / `m.result`, and anyone driving matches in tests or tools.
Normative contracts stay in DESIGN.md §6 and §8 ([design/match.md](design/match.md),
[design/network.md](design/network.md)); this file documents the implementation and every assumption it makes.

> **Navigation.** §1 Match flow · §2 Effect registry (content API) · §3 Rules implemented · §4 联防 (Unite) · §5 Views and deviations · §6 Testing & tools · §7 Assumptions.
> The normative contracts are DESIGN §6 / §8 ([design/match.md](design/match.md), [design/network.md](design/network.md)); this file is the **implementation** reference. See also [`docs/SIM.md`](SIM.md) (battle engine), [`docs/DATA.md`](DATA.md) (data fields), [`docs/QUERY-INDEX.md`](QUERY-INDEX.md) (lookup).

```
server/match/
  Match.js         state machine, timers, round loop, co-op orchestration, views (the lobby⇄match interface is at the top)
                   — the class: constructor + method install
  match/           Match's methods by concern: platform, infra, messaging, views, watch, intents, pause, phases,
                   spDraft (机变), prep, combat, clientCombat, reports, unitePhase (联防), bossRounds (Final Assault /
                   Hidden Core), settle; common.js (FLOW_TICKER_PRIORITY, DELAYS, BAND_TURN_SECONDS, re-exported by Match.js)
  PlayerState.js   per-player economy / shop / hand / board / items / bonds / LP + every prep intent handler — the class:
                   constructor + method install
  player/          PlayerState's methods by concern: basics, pieces, acquire (gains, merges), economy (funds, layers,
                   the shop), placement (g.move), items, prep, round (lifecycle, battleInput), views, diy (自选编队: the
                   picks, the player's data view, the DIY stock); common.js
  gamedata.js      typed, defaulted view of data/*.json (config tunables with research defaults) + the balance layer
                   (data/tuning.json, §3.1)
  pool.js          SharedPool (copies per base chess, across players), per-match bans, copy-weighted rolls
  board.js         placement legality from the stage legend on the deploy field (own board / boss half); a 高台
                   also takes a melee chess whose trait reads 可以放置于远程位 (shared/highGround.js), slot helpers,
                   reading order (boardOrder), a merge's elite tile in deployment order (mergeTile)
  bondsMeta.js     bond counting modes, tiers, 调和 / 独行 / 助力 / 绝技, layers
  effectsMeta.js   MetaRegistry + EffectDispatcher + the handler ctx (this document, §2)
  builtinMeta.js   engine built-ins (consume-on-equip items, Arts, EffectRefs used by 机变 defaults)
  choices.js       机变 draft cards + family defaults
  waves.js         stage / factions / bosses per match, per-round spawns, bounties, 联防 wave, preview
  unite.js         联防 planning and LP attribution
  finalAssault.js  pairing, boss pool, hidden-core condition
  fields.js        FieldRunner: battle pacing (2×), snapshots, per-field error isolation
  results.js       m.result rows, titles, trophies, rewards
  bot.js           AI player (AI teammates, departed humans, "AI 托管")
  scheduler.js     RealScheduler / VirtualScheduler
  StubMatch.js     the old platform stub (platform tests only)
```

---

## 分册 / Parts

> 本页保留导言与文档地图；正文按原编号分册，引用仍写作 `META §N`。

| 章节 | 文件 |
|---|---|
| §1 | [part-01-s1.md](meta/part-01-s1.md) |
| §2 | [part-02-s2.md](meta/part-02-s2.md) |
| §3 | [part-03-s3.md](meta/part-03-s3.md) |
| §4 | [part-04-s4.md](meta/part-04-s4.md) |
| §5 | [part-05-s5.md](meta/part-05-s5.md) |
| §6 | [part-06-s6.md](meta/part-06-s6.md) |
| §7 | [part-07-s7.md](meta/part-07-s7.md) |
| Opening rerolls and bot reactions (0.2.3) | [part-08-opening-rerolls-and-bot-reactions-0-2-3.md](meta/part-08-opening-rerolls-and-bot-reactions-0-2-3.md) |
| 规程 equipment area (equipHand) | [part-09-equipment-area-equiphand.md](meta/part-09-equipment-area-equiphand.md) |
| 规程 personal core-bond briefing | [part-10-personal-core-bond-briefing.md](meta/part-10-personal-core-bond-briefing.md) |

# ARCHITECTURE.md — a map of the code

<!-- doc: role=reference status=current -->

For a newcomer who wants to find their way before changing something. This file only maps the code. The contracts are
in the design document — [DESIGN.md](DESIGN.md) is its index, the current rules are in `docs/design/` (§5 the battle
engine: [design/engine.md](design/engine.md); §6 the match: [design/match.md](design/match.md); §8 the protocol and §14
client-side combat: [design/network.md](design/network.md); §9 rendering: [design/client.md](design/client.md)), the
per-release revisions and their evidence in `docs/history/`;
the details in [SIM.md](SIM.md) (battle engine, hooks, SkillSpec), [META.md](META.md) (match engine, prep-phase
effects), [DATA.md](DATA.md) (generated data), [ASSETS.md](ASSETS.md) (art and audio) and [I18N.md](I18N.md)
(languages). How to set up, test and send a change: [CONTRIBUTING.md](../CONTRIBUTING.md).

> **Navigation.** §1 What runs where · §2 The WebSocket protocol · §3 The directory layout · §4 Data flow · §5 Safety nets · §6 Where to start.
> See also [`docs/QUERY-INDEX.md`](QUERY-INDEX.md) (lookup).

## 1. What runs where

```text
 browser (public/)                               one Node process (server/index.js, Node ≥ 22)
 ┌──────────────────────────────────────┐        ┌─────────────────────────────────────────────────────┐
 │ screens/, ui/   Preact + htm         │─ HTTP ▶│ server/http/  static files: / /data/ /shared/       │
 │ render/         PixiJS, pixi-spine,  │        │               /sim/ /alphaark/ /media/, /healthz    │
 │                 three.js             │        │                                                     │
 │ battle/runner.js  runs the sim       │◀ /sim/ │ server/sim/   the deterministic battle sim          │
 │ net.js           the socket          │◀ /ws ▶ │ server/net.js → lobby.js → match/Match.js           │
 │                                      │        │                 (rooms)    (rounds, economy, views) │
 └──────────────────────────────────────┘        └─────────────────────────────────────────────────────┘
```

`/alphaark/` 只提供托管给房主浏览器的 AlphaArk 计算资源：`/alphaark/gen/genrs.js`（纯 JS 站位生成器）与配置了放置包时的
`/alphaark/placement.genrs`（见 [`docs/BOT-STRATEGIES.md`](BOT-STRATEGIES.md) §9）；`/alphaark/econ/`（仅 `.mjs`，注意力网络
前向 `full/attn/attn.mjs`）与已安装权重时的 `/alphaark/model/<slug>.<tag>.{bin,json}`（§10）。

- **The server** is one Node process: plain `node:http` plus `ws`, no framework (`server/index.js` wires
  `server/http/`). It serves the static client, the generated data and the sim's source files, and runs the room/match control plane in memory — rounds, shop, economy, bots, validation. A match of a
  gameplay-plugin content set or a non-default official version runs in a **child process / worker**
  (`server/match/host/`), so this process is the control plane, not the only process. **Match/room state is never written to disk**; the git-ignored `var/` holds the accounts / community / stats /
  training SQLite, avatars, music, `ui.json` and the admin audit log — see
  [DEVELOPER.md](DEVELOPER.md) / [PROJECT-STATE.md](PROJECT-STATE.md)).
- **The browser** loads native ES modules with no bundler and no build step; the libraries are vendored into
  `public/vendor/` by `tools/vendor.mjs` on `npm install`.
- **The battle simulation** (`server/sim/`) is pure ESM without any Node API, served read-only at `/sim/`. Both sides
  run it from the same JSON battle description (`server/sim/spec.js`, the BattleSpec): each player's browser simulates
  its own battle (`public/js/battle/runner.js`) and reports progress and the result; the server checks the result
  against the spec (`server/match/fields.js` `validateClientResult`), runs the battles no connected human owns (bots, a
  dropped player, an authority that missed its deadline) and can re-simulate results (`SP_VERIFY`). `SP_COMBAT=server`
  is the older mode in which the server runs every battle and streams snapshots. The browser sim's data files are the
  ones the match UI already parsed (`public/js/data.js` `getRaw`, adopted instead of fetched and parsed twice — about
  8 MiB of heap and a 5 MB parse); a room's content set is never reused and is fetched into its own frozen copy. DESIGN
  §14.
- **Determinism** is what makes this work: fixed 1/30 s ticks, a seeded PRNG (`server/sim/rng.js`), no wall clock,
  no `Math.random` and only correctly rounded arithmetic in the sim, so the same spec and data give the same battle on
  every machine, bit for bit. ECMA-262 leaves `Math.hypot`, `sin`, `cos`, `atan2`, `pow` (and `**`) implementation-
  approximated and the engines differ in their last bits (V8, SpiderMonkey and JavaScriptCore each compute `hypot`
  differently; Chrome's and Node's `sin` differ), so the sim takes them from `server/sim/detmath.js`, built only from
  + − × ÷ and `Math.sqrt`; ESLint and `test/sim/detmath.test.js` refuse the Math ones in `server/sim/`. The golden
  results (§5) rely on it.

## 2. The WebSocket protocol

`shared/protocol.js` is normative: `C2S` holds one validator per client message and `S2C` lists the server messages.
Every frame is JSON text, `{ t, rid?, …fields }`.

| direction | messages | handled in |
|---|---|---|
| client → server | `hello` (name, reconnect token) → `welcome`; `ping` → `pong` | `server/net.js` |
| | `room.*`: create, join, ready, difficulty, AI seats, kick, start, the 干员调配 loadout, 干员持有 ownership, 自选编队 picks, spectating | `server/lobby.js` |
| | `g.*`: match intents — buy, refresh, freeze, level up, sell, move, equip, Arts, rewards, 机变 choices, ready, emotes, watching, pause … | `server/match/match/intents.js` → `server/match/player/` |
| | `b.progress`, `b.result`: the battle reports of the authoritative browser | `server/match/match/reports.js` |
| server → client | `room.state`, `room.closed` | `server/lobby.js` |
| | `m.public` (what every player sees), `m.private` (one player's shop, hand, funds …), `m.field`, `m.toast`, `m.ticker`, `m.emote`, `m.unitStats`, `m.result` | `server/match/match/views.js`, `server/match/player/views.js` |
| | `b.start` (a BattleSpec), `b.pool` (the shared leader HP), `b.end`; `b.snap` / `b.ev` only in the server-run mode | `server/match/match/clientCombat.js` |

- A request that carries `rid` is answered with `ok` or `error` echoing it. `server/net.js` rate-limits each socket,
  validates every message against `C2S` and refuses anything unknown; the handlers never trust the client.
- Messages meant for people (`m.toast`, `m.ticker`) carry a message id and its parameters, so each client shows them in
  its own language (`shared/i18n.js` `wireMessage`).
- `welcome` and `room.state` carry the content identity — the hash `cs` of the code and data the room plays, the
  vanilla one until rooms can choose gameplay plugins — and every BattleSpec repeats it; a room's cosmetic plugins
  (`room.setPlugins`, the host's) are named by the visual hash `vs` beside it (DESIGN §8.4, PLUGINS.md §9).
- The exact view shapes: DESIGN §8.3 and META §5.

## 3. The directory layout

0.2.0 split the big files without changing behaviour. Three classes keep their constructor in one file and their
methods in a folder, installed on the prototype in a fixed order (a method name defined twice throws):
`server/sim/Battle.js` with `server/sim/battle/`, `server/match/Match.js` with `server/match/match/`, and
`server/match/PlayerState.js` with `server/match/player/`. Two client modules became barrels that re-export a folder,
so old imports keep working: `public/js/ui/gameLogic.js` (`public/js/ui/gameLogic/`) and `public/js/render/fx.js`
(`public/js/render/fx/`). The official battle-effects runtime (`public/js/render/vfx/**`, upstream 0.3.0) sits beside
them and is what draws a unit's attacks / skills when the client has the fx extraction — see
[`docs/DEVELOPMENT.md`](DEVELOPMENT.md) §9.1. DESIGN §2 lists every file.

### Server and shared code

| path | what |
|---|---|
| `server/index.js` | the process entry (`npm start`); `startServer()` wires `server/http/` |
| `server/http/` | `config.js` (environment), `websocket.js` (sessions, `/ws`, permessage-deflate), `static.js` (the mounts, the `~<hash>` asset routes), `media.js`, `files.js` (MIME, brotli / gzip, ETag, ranges), `buildTag.js`, `routes.js` (`/healthz`), `routes/` (the admin / market / special route modules `startServer` mounts), `traffic.js` (bytes sent by category and on the WebSocket, `/healthz?traffic=1`), `assetIndex.js` (the content hashes of `public/assets/` and `public/fonts/`, cached in `.cache/asset-hashes.json`), `assetViews.js` (the served `/data/assets.json` and `/data/local-assets.json`: every art URL with its hash segment; ASSETS.md), `clip.js` / `scene.js` (the extension-less `/clip` and `/scene` routes the relay and the CDN mirrors serve too — ASSETS.md), `common.js`, `boot.js` (a pending update package first, banner, shutdown) |
| `server/net.js` | sessions and reconnect tokens, rate limits, message validation |
| `server/lobby.js` | rooms, seats, AI seats, spectators; starts a `Match` |
| `server/db.mjs`, `auth.js`, `community.js`, `stats.js`, `admin.js` | the fork-only persistence and operations: SQLite in `var/` (accounts, sessions, changelog, bug reports, match statistics), the `/admin` page, and the lobby-community APIs (HANDOVER §8, MATCHMAKING §36/§38) |
| `server/matchmaker.js`, `market.js`, `mirrors.js`, `speed.js`, `uiMode.js`, `testMode.js`, `bootgate.js` | fork-only platform services: 野排 matchmaking, the plugin market, asset-mirror settings, the speed probe, the Hub/classic UI switch, the `SP_TEST_MODE` gate and the boot gate |
| `server/data.js` | loads `data/*.json` once (frozen) |
| `server/plugins/` | the plugin system (PLUGINS.md, DESIGN §32): `registry.js` finds the language packs of `public/i18n/`, the pack folders of `packs/` and the plugins of `plugins/`, validates them (a cosmetic plugin's asset overlay too, its files hashed), answers `/packs/index.json`, `/plugins/index.json` and which files may be served, re-reads the folders when they change; `identity.js` computes the vanilla content hash `cs` from the served sim, shared code and data at start (`/cs/<cs16>/index.json`, `/healthz`, `welcome`, `room.state`); `visualSet.js` the visual sets of cosmetic plugins — a room's or a player's, named by `vs` — served at `/vs/<vs16>/overlay.json` (the composition and each plugin's writes: the browser composes the art itself, `public/js/assets.js`), their files at `/p/<id>/<hash8>/<path>` |
| `server/keel/` | the Keel (manifest 3) runtime: `content-set.js` / `content-sets.js` build a room's content set, `attach.js` wires it into a match, `stronghold-host.js` + `native-code.js` host the native sim / policy, `v2-script.js` the v2-script compatibility runtime (keel/FEATURES.md, PLUGINS.md) |
| `server/studio/` | the plugin workbench backend for `/studio/`: authoring, manifests, gameplay checks / trials, the sandbox console and replay (QUERY-INDEX) |
| `server/match/host/` | the content-set worker host (`childHost.js` / `entry.js` / `proxy.js`): a modded match runs in a child process, with `MatchProxy` and the room's serial queue |
| `server/training/`, `server/ai/` | the bot-training store / recorder (`training/`) and the bot playbook / strategy / cycle helpers used by AI seats and the external-AI adapter (`ai/`; BOT-STRATEGIES.md, EXTERNAL-AI.md) |
| `server/packs.js` | the content-pack API of 0.2.0 (PACKS.md), a compatibility export of `server/plugins/registry.js` |
| `server/update.js` | the update package on the player's machine (DEPLOY.md §1.5): before the server starts, an extracted `UPDATE.json` is finished — the install verified against `MANIFEST.json`, the files the new version dropped deleted, or the start refused when the install is another version; doctor's `MANIFEST.json` check |
| `server/match/Match.js` | one match: the phase machine, timers, the round loop, co-op, the views; its methods are in `server/match/match/` (`phases.js`, `prep.js`, `combat.js`, `clientCombat.js`, `reports.js`, `unitePhase.js`, `bossRounds.js`, `settle.js`, `views.js`, `intents.js` …) |
| `server/match/PlayerState.js` | one player's shop, hand, board, items, bonds and LP, and every prep intent; its methods are in `server/match/player/` (`economy.js`, `acquire.js`, `placement.js`, `items.js`, `pieces.js`, `prep.js`, `round.js`, `diy.js`, `views.js` …) |
| `server/match/` (the rest) | `pool.js` (the shared chess pool), `board.js` (placement), `bondsMeta.js`, `effectsMeta.js` and `builtinMeta.js` (prep-phase effects), `choices.js` (机变), `waves.js`, `unite.js` (联防), `finalAssault.js`, `results.js`, `bot.js` + `botStrategies.js` / `botPrep.js` / `botAdaptive.js` / `botIoleta*.js` / `botPrior.js` (AI players, AI 托管 and strategy registry), `fields.js` (the battles of a combat phase), `scheduler.js`, `gamedata.js`, `audit.js` (temp-overflow audit), the AI / LLM plan stack (`externalAI.js`, `aiDigest.js`, `aiPlan.js`, `aiEconomy.js`, `llmGate.js`), `invariants.js`, `preview.js`, `testReplay.js` / `testTrace.js` |
| `server/sim/Battle.js` | one battle field; its methods are in `server/sim/battle/` (`lifecycle.js`, `spawns.js`, `deploy.js`, `blocking.js`, `combat.js`, `status.js`, `summons.js`, `displacement.js`, `events.js` …) |
| `server/sim/` (the rest) | `skills.js`, `ai.js`, `damage.js`, `attack.js` (the settlement entry content imports), `buffs.js`, `targeting.js`, `body.js` (huge-enemy hit areas), `grid.js` (pathing), `groundPaths.js`, `units.js`, `professions.js`, `projectiles.js`, `fear.js`, `snapshot.js`, `spec.js` (the BattleSpec), `simdata.js` (data records → engine defs), `nodeData.js` (the Node-only data loader, never served) |
| `server/sim/content/` | everything game-specific, installed into a battle by `server/sim/content/index.js` |
| `server/sim/content/kits/` | the operator kits: `ops/` holds one file per chess (`<chessId>-<codename>.js`, 149), per 补位 stand-in (`standin-<codename>.js`, 9) and per 自选 operator (`op-<codename>.js`, 76); `shared/` the helpers several kits use; `index.js` the registry; `README.md` the guide |
| `server/sim/content/enemies/` | the enemy kits by special type (`invisible.js`, `times.js`, `element.js`, `dot.js`, `reflection.js`, `fly.js`, `special.js`) and `leaders.js`; `server/sim/content/enemies.js` dispatches them, `server/sim/content/bosses.js` scripts the leaders |
| `server/sim/content/garrisons/`, `items/`, `bands/` | 特质, equipment and strategies: `battle.js` is the battle side, `meta.js` the prep side (`registerMeta`, META §2) |
| `server/sim/content/bonds/` | the 23 bonds: `core.js` the 8 core bonds (both sides), `server/sim/content/bonds/addon/` the 15 add-on bonds (`battle.js`, `meta.js`) |
| `server/sim/content/` (the rest) | `tokens.js` (summons), `devices.js` (terrain and stage devices), `generic.js` (the kit built from a skill's data when a chess has none), `choices.js` (机变 cards in battle), `traitMods.js` (the module trait line the engine applies to every operator: 「攻击范围内存在N名及以上敌人时攻击速度+X」) |
| `shared/` | imported by the server and the browser: `protocol.js`, `constants.js`, `i18n.js`, `i18nData.js` and `i18nPacks.js` (languages), `packs.js` (the content-pack format), `shared/plugins/` (`manifest.js` the plugin manifest, `identity.js` the content hash, `visual.js` a cosmetic plugin's asset overlay and the visual hash, `order.js` a set's load order), `shared/keel/` (manifest 3: `manifest.js`, `graph.js`, `adapt.js`, `legacy.js`, `runtime.js`, `budget.js`, `commands.js`), `shared/studio/` (authoring contracts), `sha256.js` (SHA-256 in plain JavaScript), `standIn.js` (补位), `diy.js` (自选编队), `highGround.js`, `loadoutRecord.js`, `potential.js` (潜能 / 练度), `forms.js` (the model-form catalogue), `versions.js` (the official version registry), `origins.js`, `bandBonds.js`, `bondTimers.js`, `summonPlacement.js`, `testMode.js`, `stats.js` (the stats schema + pure logic), `assetPaths.js` (asset URL helpers and the traffic categories), `clip.js` / `scene.js` (the shared names of the extension-less clip / scene endpoints and which files they map to) |

### Client (`public/`)

| path | what |
|---|---|
| `public/index.html`, `public/js/main.js` | the page and its entry: boot, the router (title → lobby → room → game) |
| `public/js/net.js`, `public/js/store.js`, `public/js/data.js` | the socket client, the observable store, the data loader (`/data/*.json`, with the English overlay) |
| `public/js/content.js` | the room's cosmetic plugins and the player's own (PLUGINS.md §9): fetched, checked against `room.state.content.vs` and laid over the art manifest (`public/js/cosmetics.js` cosmetic layers — small; `shared/plugins/visual.js` loads with the first set —, data.js's view of `assets`); the plugin catalogue; the room's 插件 tag is `public/js/ui/pluginTag.js`, its panel `public/js/ui/pluginPanel.js` (loaded when it opens) |
| `public/js/battle/` | `runner.js` (the local battle: loads `/sim/`, steps it, reports), `observe.js` (who may watch which field), `simHost.js` / `simLoader.js` / `simWorker*.js` (worker-hosted sim), `keelAttach.js` / `keelHost.js` / `keelSandbox.js` (Keel plugin content), `rehearsal*.js`, `metrics.js`, `operatorTraits.js` |
| `public/js/screens/` | `title.js`, `lobby.js`, `room.js`, `loadout.js` (干员调配), `cultivation.js` (its 潜能 / 练度 controls), `ownership.js` (干员持有), `diy.js` (自选编队), `briefing.js`, `bandDraft.js`, `game.js` with `public/js/screens/game/`, `result.js`, `hub/` (the Hub main interface, UI-HUB.md), `online.js`, `loadoutDeck.js` |
| `public/js/ui/` | the HUD components (`hud.js`, `shopBar.js`, `detailPanel.js`, `bondStrip.js`, `teamPanel.js` …) plus the fork surfaces (`market*.js`, `achievements.js`, `chat.js`, `artPicker.js`, `announce.js`, `pluginPanel.js`, `stats.js` / `statsSync.js`, `about.js`, `testConsole.js`); `public/js/ui/gameLogic/` the pure in-match logic, unit-tested in Node; `loadoutModel.js` (the 干员调配 model: loadout + 潜能 / 练度 `ops`) |
| `public/js/voicePrefs.js` | the operator voice dubs (设置 → 语音语言): `VOICE_LANGS`, per-character overrides (`sanitizeVoiceOverrides`), `voiceLangFor` (audio.js) |
| `public/js/render/` | the field view: `app.js` with `public/js/render/app/`, `units.js` and `spine.js` (models; its `clipBounds` sizes a unit's impostor slot from the clips it plays — GitHub #542), `tiles.js`, `projection.js`, `interp.js`, `pick.js`, `drag.js`, `attackRate.js` (attack pacing from `atkInterval`, #729), `promote.js`, `boardArt.js`, `prepfield.js`, `public/js/render/fx/` (effects; `kinds.js` maps the fx kinds), `public/js/render/vfx/` (the official battle-effects runtime), `public/js/render/board3d/` (the official 3D board: `load.js` fetches the scene bundles — through the IndexedDB store when there is no Service Worker — and `theme.js` holds the per-battlefield lighting + apron (the sand theme deliberately keeps `platforms` off) |
| `public/css/`, `public/i18n/<code>.json` | the styles; the UI strings of each language pack (en / ja / ko / zh-TW ship) |
| `public/sw.js`, `public/js/assetCache.js`, `public/js/assetSource.js`, `public/js/ui/assetMode.js`, `public/js/assetMirror.js`, `public/js/assetIdb.js`, `public/asset-mirrors.json` | the **asset delivery chain** — the owning document is [`docs/ASSETS.md`](ASSETS.md) "Local asset cache & CDN mirror download chain" + "Without a Service Worker" + "The relay" (also DEVELOPMENT §9.2, OUR-FEATURES §10, MATCHMAKING §42/§43). **Precedence: the local cache first, and only a miss walks a source chain.** *Cache:* with a Service Worker (HTTPS) `sw.js` answers from Cache Storage (`cache.match` → return); on the **plain-HTTP production site** the browser's own HTTP cache does that job (the rewritten mirror URLs carry `?h=` and are cached for a week) and `assetIdb.js` covers what the page fetches through its own code (audio, scene bundles). *On a miss — and **only an error advances the chain**, never a successful load:* both paths walk the same order — **the owner's relay first, then the CDN mirrors (jsdmirror → bring.cool → jsdelivr.b-cdn, gh-proxy last)**, then this server as the rate-limited last resort. The plain-HTTP path reads that list from `public/asset-mirrors.json`; the Service Worker gets it from `/asset-index.json` `sources` (built by `server/http/assetIndex.js` `assetSources()` = the relay + the CDN templates, so the two agree). A hashed request is asked for as the **real path + `?h=<hash>`** (the plain-file mirrors have no `~<hash>` directory) and the byte-size check uses that real path — see ASSETS.md |

### Data, tools, tests

| path | what |
|---|---|
| `data/*.json` | generated by `tools/build-data.mjs` and committed — never edited by hand (DATA.md); `data/backups.json` holds the 补位 and 自选 data, `data/i18n/<code>.json` the game texts of a language pack (English), `data/assets.json` the art manifest |
| `packs/` | content packs installed as folders, `packs/<id>/pack.json` + files (PACKS.md); empty in the repository but for its readme |
| `plugins/` | a server's plugins, `plugins/<id>/plugin.json` + files (PLUGINS.md); git-ignored but for its readme and the templates (`plugins/_template/keel-cosmetic/`, `plugins/_template/keel-ui/`) |
| `tools/` | `build-data.mjs`, `build-i18n.mjs`, `i18n.mjs` (UI strings, language packs), `packs.mjs` (content packs), `plugin.mjs` (v2 plugins: list, check, pack), `keel.mjs` (Keel: check, graph, migrate, import, dev, pack), `setup.mjs` / `fetch-assets.mjs` / `tools/assets/` (art and audio), `skins.mjs` / `illust.mjs` / `lobby-music.mjs` (art packs), `tools/local-extract/` (art from a local game client), `vendor.mjs`, `golden.mjs`, `check-imports.mjs`, `check-delivery.mjs`, `mobile-audit.mjs`, `package.mjs` / `package-update.mjs` (the release zips, the update package), `doctor.mjs`; AI: `tools/agent/` (agent seats + LLM client), `tools/ai/` (external-AI adapters); sweeps: `matchrun.mjs`, `simrun.mjs`, `botbench.mjs`, `balance.mjs`, `train-bot.mjs` |
| `test/` | `node:test` suites by area: `test/content/` (kits, enemies, bonds, items), `test/sim/` (the engine), `test/match/` (match engine, bots), `test/ui/`, `test/render/`, `test/golden/` (the stored digests), `test/helpers/` (`battleHarness.js`; `designDocs.js`, the design document in § order for the doc tests), `test/e2e/` (browser and bot runs) |
| `types/` | JSDoc typedefs of the type-checked slice (`types/README.md`) |
| `docs/` | the documents; `docs/DESIGN.md` the index of the design document, `docs/design/` its current rules, `docs/history/` its per-release revisions; `docs/research/` the research on the official mode |

## 4. Data flow

```
official zh_CN tables (.cache/gamedata) ─┐
docs/research/*.json ────────────────────┴─▶ tools/build-data.mjs ─▶ data/*.json
official EN tables ────────────────────────▶ tools/build-i18n.mjs ─▶ data/i18n/en.json
public mirrors, a local client ────────────▶ tools/setup.mjs ──────▶ public/assets/ + data/assets.json

data/*.json ──────────┬─▶ server/data.js ─────────────▶ the match, the server's battles
                      ├─▶ public/js/data.js ──────────▶ the UI
                      └─▶ public/js/battle/runner.js ─▶ the browser's battles (setSimData)
data/i18n/en.json ──────▶ public/js/data.js ──────────▶ the English game texts
public/assets/ ─────────▶ public/js/render/, public/js/audio.js (URLs listed in data/assets.json,
                           served with content-hash segments: server/http/assetViews.js)
```

- **Game data.** `tools/build-data.mjs` downloads the official zh_CN tables into `.cache/gamedata/` (or reads them
  there with `--offline`), joins them with the research JSON and writes `data/*.json` deterministically; DATA.md
  documents every field. A data fix goes into the builder: rebuild with `node tools/build-data.mjs --offline` and
  compare the JSON to see that only the intended data changed.
- **On the server**, `server/data.js` loads the files once; the match reads them through `server/match/gamedata.js`,
  the sim through `server/sim/simdata.js`, which turns every record into a frozen engine def.
- **In the browser**, `public/js/data.js` fetches the same files once per page for the UI, and the battle runner loads
  its own frozen copies for the sim (`loadBrowserSim` → `setSimData`), so both sides simulate from the same data.
- **Languages.** Chinese is the source language; every other language is a pack — `public/i18n/<code>.json` (UI
  strings) and optionally `data/i18n/<code>.json` (game texts), listed by the server at `/packs/index.json`
  (`server/packs.js`; PACKS.md). The English game texts come from the official EN client (`tools/build-i18n.mjs` →
  `data/i18n/en.json`, applied by `public/js/data.js`); UI strings are wrapped in `t('…')` and translated in the packs
  (`tools/i18n.mjs` lists what is missing); server messages travel as message ids. I18N.md.
- **Art and audio** are committed to the (public) repository (GitHub primary + Gitee mirror) as of 2026-10-08 (`public/assets/**`,
  `public/fonts/**`, `public/vendor/**`), so a plain clone runs with no fetch step. Refreshing upstream art is
  optional: `tools/fetch-assets.mjs` (planned by `tools/assets/plan.mjs`) downloads it from public mirrors into
  `public/assets/` and writes the manifest `data/assets.json`; `tools/local-extract/` can add art from a local game
  client. The client draws art from the manifest (a few hub/theme UI assets are hard-coded in CSS — e.g. the hub cards — and bypass the mirror rewrite). The art is (c) Hypergryph / Yostar. ASSETS.md.

## 5. Safety nets

- **Golden results** (`tools/golden.mjs`, `test/golden/`, `test/data/golden.test.js`): a fixed corpus of seeded scenarios —
  every chess with every skill and module, every bond, every leader and 联防 field, whole bot matches, every 补位
  stand-in and every 自选 operator — reduced to digests. `npm test` checks a fast subset; `npm run golden` or
  `GOLDEN_FULL=1 node --test test/data/golden.test.js` checks everything. A refactor must never change them; a gameplay
  change runs `npm run golden:update` and commits the new digests with the change, naming the scenarios that moved
  and why (`test/golden/README.md`).
- **Import boundaries** (`tools/check-imports.mjs`, `npm run check:imports`): `server/sim/` is served to browsers, so it
  may not import the match, the lobby, the server entry, the net layer (`ws`, `node:http` …), `public/` or any Node
  builtin; `server/match/` may not import `public/` or the net layer. `shared/` is loaded as-is by both sides: it may
  not import Node builtins or packages, `public/`, `server/` (other than the served `server/sim/*`, recorded as a note)
  or anything outside `shared/`. The one listed exception is `server/sim/nodeData.js`, the Node-only data loader the
  browser never loads, and `test/tools/check-imports.test.js` pins that list. `public/js/render/vfx/pluginFormat.js`
  re-exports the pure plugin FX format rules from `shared/pluginFxFormat.js`, so the server validators under
  `server/plugins/` and `server/studio/` never import `public/`. The kit layout test (`test/content/kits_layout.test.js`) also refuses Node-only imports, clocks and
  `Math.random` in kits.
- **Lint and types.** `npm run lint` is a correctness-only ESLint (`eslint.config.js`: warnings are allowed, errors
  are not); `npm run typecheck` checks a JSDoc slice (`jsconfig.json`; `types/README.md` says how to widen it). CI
  runs both once, and the tests on Ubuntu and Windows with Node 22, plus a guard lane on Node 24 (Ubuntu) (`.github/workflows/ci.yml`).
- **Tests.** `node --test` runs every suite that needs no browser; the browser suites are opt-in ([CONTRIBUTING.md](../CONTRIBUTING.md) §2).
  The battle harness `test/helpers/battleHarness.js` (SIM.md §10) sets up a battle in a few lines.

## 6. Where to start

| to change … | start at | then |
|---|---|---|
| an operator's skill, talent or module | its kit in `server/sim/content/kits/ops/` (search for the chess id or the Chinese name) | the fidelity checklist of `server/sim/content/kits/README.md`, a test in `test/content/`, golden |
| add a 自选 operator | `server/sim/content/kits/README.md`, "How to add an operator (自选)" | `op-<codename>.js`, `OPERATOR_KIT_FILES`, `test/content/op_<codename>.test.js` |
| a rule of the battle engine (blocking, damage, statuses, skills) | `server/sim/battle/`, `server/sim/damage.js`, `server/sim/skills.js`, `server/sim/targeting.js`, `server/sim/ai.js` | SIM.md, DESIGN §5 |
| an enemy or a leader | `server/sim/content/enemies/`, `server/sim/content/bosses.js` | `test/content/enemies_bosses/` |
| a bond, 特质, item or strategy | `server/sim/content/bonds/`, `server/sim/content/garrisons/`, `server/sim/content/items/`, `server/sim/content/bands/` (the battle side and the prep side apart) | META.md §2 |
| the shop, economy, hand or placement | `server/match/player/`, `server/match/pool.js`, `server/match/board.js` | `test/match/` |
| phases, timers, 联防, the Final Assault | `server/match/match/phases.js`, `server/match/match/unitePhase.js`, `server/match/match/bossRounds.js`, `server/match/unite.js`, `server/match/finalAssault.js` | META.md §1, §4 |
| the bots | `server/match/bot.js` | `tools/botbench.mjs` |
| a new client message | `shared/protocol.js` (`C2S`), then `server/match/match/intents.js` (or `server/lobby.js` for `room.*`) | DESIGN §8 |
| data from the official tables | `tools/build-data.mjs` | rebuild `--offline`, JSON compare, DATA.md, golden |
| a screen or a HUD panel | `public/js/screens/`, `public/js/ui/`; pure logic in `public/js/ui/gameLogic/` | `test/ui/` |
| battle visuals | `public/js/render/vfx/**` (the official effects runtime), `public/js/render/fx/kinds.js`, `public/js/render/units.js`, `public/js/render/spine.js` | `test/render/` |
| a UI text | `t('…')` in the code, the English in `public/i18n/en.json` | I18N.md |
| a language | `public/i18n/<code>.json` (`node tools/i18n.mjs template <code>`), no code | I18N.md "Adding a language", PACKS.md |
| HTTP, headers, static routes | `server/http/` | `test/versions/version.test.js`, `test/client/client-static/` |

Before changing a rule, read the DESIGN section that owns it (module headers cite their sections; the table in
DESIGN.md names the file that holds each) and the official source; a rule no source settles is marked `[ASSUMED]`
([CONTRIBUTING.md](../CONTRIBUTING.md) §3).

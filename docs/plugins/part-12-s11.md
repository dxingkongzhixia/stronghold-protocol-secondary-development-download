# PLUGINS §11 — Room content sets (房间内容组合, P1c)

Part of [PLUGINS.md](../PLUGINS.md)

## 11. Room content sets (房间内容组合, P1c)

A room's host switches the server's `content` plugins on for the room in its 插件 panel, beside the cosmetic ones (§9).
The room then plays a **content set** of its own: the vanilla data with those plugins applied by §10's builder, named by
its own `cs`. Every member's page downloads that set and checks it byte by byte, and the room's matches run in a match
host of that set, a child process (or, when the server owner asks for it, a worker thread) of its own. Such a match is **unofficial**: marked in the room,
the briefing, the result and the HUD, and left out of the statistics overview unless a player counts it. A room with
cosmetic plugins only still plays the vanilla `cs` and counts as the original game (§9). DESIGN §32.6 keeps the
decisions, the measurements and the open points.

| File | Role |
|---|---|
| `server/plugins/roomSets.js` | what a room's plugin list makes: closed over requirements, ordered, split into the visual set and the content set, the policy's refusals |
| `server/plugins/contentSets.js` | the content sets rooms hold: built through C1 (§10), kept by `cs`, the concurrent limit, the files `/cs/<cs16>/…` serves, the bytes a match host checks |
| `server/plugins/policy.js` | the server owner's `plugins/config.json` |
| `server/match/host/` | the match hosts: `index.js` (one worker or child process per `cs`, the watchdog, the limits), `entry.js` (inside the worker: the bytes checked against `cs`, the data installed before the match code is imported), `proxy.js` (the lobby's room.match for a hosted match: Promise answers) |
| `public/js/content.js` | the page's copy of the room's content set: downloaded, checked, handed to `data.js` and the battle runner, `room.contentReady` |

**Switching** (`room.setPlugins { plugins: [{ id, settings? }] }`). The host chooses plugins by id. The server adds what
they require (shown as 「自动」), orders them (`shared/plugins/order.js`) and splits them by class: the cosmetic ones, and
a content plugin's own `assets`, form the room's visual set `vs`; the content ones form its content set. `settings` are
normalised by the manifest's declared settings (§3) and are part of `cs`. Refused, with the room unchanged:

| Code | When |
|---|---|
| `NOT_HOST` / `ROOM_STARTED` | another player asks, or a match is running |
| `PLUGIN_UNKNOWN` | the plugin is not installed |
| `PLUGIN_BLOCKED` | a class or scope rooms cannot take, the server owner's policy (rooms off or fixed, not in `allow`, the class off), or a set whose merged data does not validate (the builder's first problems are the detail) |
| `PLUGIN_DEPENDENCY` / `PLUGIN_CONFLICT` | a requirement is missing, or two plugins conflict |
| `PLUGIN_INCOMPATIBLE` | a gameplay plugin made for other game versions or another plugin API (a cosmetic one is only a warning, §9) |
| `PLUGIN_BUSY` | one content set more than the server runs at once (`limits.maxSets`, default 32, configurable 0–128), or no match host free (6 run at once, §11) — retry after a room closes |

A change of the content set (or of the mode) un-readies the other players, like a difficulty change. Switching
everything off brings back the vanilla shape of `room.state.content` exactly.

**Build cost and where the build runs.** A build is copy-on-write and runs in a child process: only the tables and
paths a plugin writes are copied, unchanged tables keep the frozen vanilla identity (so they are neither re-serialised
nor re-hashed), and `SP_CONTENT_BUILDER=1` moves the build off the server's thread into
`server/plugins/contentBuilderChild.js` (started at boot). `room.setPlugins` applies a set as soon as it is built —
there is no fixed quiet period (`SP_PLUGIN_DEBOUNCE_MS` is an optional coalescing window; unset = apply at once).
Built sets are memoised by manifest + content file hashes + settings and **kept on disk** under
`.cache/content-sets/` (keyed by that memo key *and* the vanilla identity), so reopening a combination — even after a
restart — is a file read, not a build. Disk retention is enabled by `SP_CONTENT_CACHE=1` (default on when
`SP_CONTENT_BUILDER=1`); otherwise sets are memory-only (`server/plugins/contentSets.js`).

**Which form each layer takes, the traps that make a rebuild silent, and the diagnosis commands live in
[`PLUGIN-BUILD.md`](../PLUGIN-BUILD.md)** — read it before changing `shared/plugins/{patch,records}.js`,
`server/plugins/contentSet.js`, `contentSets.js` or `roomSets.js`.

**The room's state.** With gameplay plugins `room.state.content` is `{ cs, vanilla: false, plugins: [{ id, version,
class, hash, auto? }], warnings, bytes, dataBytes, vs?, modes?, modeId?, kittedExtra? }`: `dataBytes` is what a member
downloads beyond the vanilla files, `modes` the modes its plugins add (`{ id, name, roomMode, difficulty }`), `modeId`
the one the host chose, `kittedExtra` the operators the set adds to a 自选 slot's list (`welcome.diyKitted` has the
server's own). A modded room passes that full list into the match as `kitted` (the local match, the match host, reconnect
and the test journal / replay). `setDiy` checks a human's 自选 picks against it, so an operator the lobby already
accepted is still there when the match starts. A vanilla match omits the key and stays on `KITTED_CHARS`, so its journal
stays byte-identical. [ASSUMED] Bots still send no 自选 picks; they read a human's composed piece once the pick is kept.
Each human seat and spectator carries `content: 'loading' | 'ready' | 'failed'`, only in such a room. The
protocol increments are listed in `docs/design/network.md` §8.

**Download and check** (`public/js/content.js`). `/cs/<cs16>/index.json` is the set's manifest (§10): enough to
recompute `cs`. The page fetches it and every file it lists: an unchanged one at its plain `/data/<file>?v=<8 hex>` URL
(cached for good; when the page already warmed that file in `data.js`, as a room that started on the original content
did, it reuses the loaded value instead of downloading it again), a patched one at `/cs/<cs16>/data/<table>.json`, the
set's translations at their URLs. With a browser that has switched the same content plugin off and back on, the checked
set is laid again without a request. Every fetched body is
read as bytes and checked before it is decoded: its size and SHA-256 against its manifest entry (a BOM is part of the
bytes). The manifest's composition (the data and translation hashes, the plugins and their settings) must hash to the
room's `cs`, and the manifest may name no address but this server's `/data/` and the set's own `/cs/<cs16>/`. Then
`data.js` shows the set (every screen reads its operators, modes and texts), the battle runner simulates on it, and the
page tells the room `room.contentReady { cs }`. A failed check is told too (`{ cs, ok: false }`), and a toast asks the
player to reload. `room.ready` waits for the player's own page and `room.start` for every player's (`CONTENT_NOT_READY`).
Leaving the room, or the room going back to the original content, gives `data.js` the server's files again without a
download. The panel shows the download's progress and the check's result.

**Modes** (`room.setMode { modeId }`). With gameplay plugins the panel shows the room's mode, chosen by the host before
the match and read-only for everyone else. An official mode of the room's type (solo or co-op) sets the difficulty; a
mode a plugin adds (`content.modes`, of the room's type) becomes `content.modeId`, the match's mode, until the host picks
a difficulty or the set no longer has that mode.

**The match host** (`server/match/host/`). A vanilla room's match runs in the server process exactly as before, and so
does a room with cosmetic plugins only. A content set's matches run in one match host per `cs` — a child process —,
shared by every room that plays that set. The host receives the set's data bytes and its hash input, checks them
against `cs`, installs the data (`server/data.js` `setData`) and only then imports the match code, so a plugin's data
never reaches another room. The lobby talks to it through a proxy whose answers are Promises; each such room handles
its messages one at a time on a queue of its own, and a vanilla room never queues. A host that stops answering (no heartbeat for 10 s), crashes or runs
out of memory ends that set's matches only: each room goes back to its lobby and its members read why. Each host has a
768 MB heap; at most `min(6, limits.maxSets)` run at once (at least 1 — `server/index.js` `MAX_HOSTS`, so
`limits.maxSets` does cap processes), and an idle one stops after 10 minutes [ASSUMED].
`SP_MATCH_HOST=worker` runs a worker thread instead of a child process — not on a public server: one large allocation
in a worker thread aborts the whole server process (measured, DESIGN §32.6; `docs/DEPLOY.md`).

**Memory (server side), 2026-10-27.** A built content set is the whole patched data set as served Buffers — **≈16 MB**
per set (`data/` is 19 MB) — plus its merged `data` object on the heap (≈5 MB). Three things used to keep more of
them than intended: the builder cached **32** built sets per registry, `contentSets` kept **12** sets no room holds,
and `contentSetFiles` handed out a **copy** of every body, so a set alive in both places cost twice its bytes. A box
with 21 distinct plugin combinations in two hours (players switching 1→8 plugins) reached **1.03 GB** resident; a
reproduction (40 distinct sets, `node --expose-gc`) went 855 MB → 520 MB after the fix: the builder keeps 8 sets and
**drops its own copy as soon as `contentSets` adopts the set** (`releaseContentSet`), `MAX_KEPT` is 6, and
`npm start` runs the server with `--max-old-space-size=512` so the heap is collected instead of grown. The copies
`contentSetFiles` makes stay (a caller that mutates a body must not corrupt the cached set —
`test/plugins/contentSet.test.js`). If a closed room's `/cs/` files are asked for after 6 newer sets existed, the
server answers 404 for them and the page rejoins; the room itself always holds its set.

**The battle's authority.** A page simulates its battle on the set it checked, and its `b.result` names that `cs`. A page
that holds another content set, or none, for a battle of the room's set is never the authority: it sends no result and
the server takes the field over at the deadline. The server refuses a result that names another `cs` and simulates that
battle itself. A BattleSpec may carry the room's `vs` as well (for the diagnostics; the sim never reads it).

**Unofficial marks.** The room's 插件 tag reads 非官方 with gameplay plugins; the briefing and the result say 非官方 with
the number of gameplay plugins; the HUD shows a small corner mark. Statistics records carry `content: { cs, plugins }`
(null for the original game) and the overview leaves such matches out by default (「含插件对局」 counts them). The
diagnostics line reads `MODDED cs=… plugins=…` and the bug template asks whether plugins were on.

**Server owner's policy** (`plugins/config.json`, git-ignored like the plugins): whether a room's host chooses its
plugins (`rooms: "host"`, the default), every room plays a fixed set (`"fixed"`) or rooms play the original game
(`"off"`); the plugins a new room starts with (`default`); the plugins rooms may use (`allow`); the classes rooms may
use (`classes`: overrides individual defaults — cosmetic/content on, script also on in sandbox/trusted modes, trusted also on in trusted modes; other classes denied); the concurrent content sets (`limits.maxSets`, 0–128, default 32); whether gameplay plugins made for other versions may be
used (`allowIncompatible`). `SP_PLUGINS=off|host|fixed` overrides `rooms`. The file is read again when it changes;
a bad field keeps its default and is reported in the log. `docs/DEPLOY.md` has an example.

`limits.maxSets` counts **distinct content sets held at once across the whole server** — two rooms on the same
plugin combination share one (free); different combinations take one each. A set is the patched data a room plays
(a few MB: the plugin `data/` payloads are tens of KB, the vanilla `data/` is ~19 MB and a set carries only the files
it touches), not the plugin's art. Raising it is a **live** change: edit the file and the next room request uses the
new value — no restart (the relay/production box runs 128 since 2026-10-26).

**HTTP.** `/cs/<cs16>/index.json`, `/cs/<cs16>/data/<table>.json` and `/cs/<cs16>/i18n/<lang>.json` of a gameplay set
are served from memory with `Cache-Control: immutable` while a room holds the set, and for the last 6 sets (`MAX_KEPT`) nobody holds
[ASSUMED]; the vanilla `/cs/<vanilla cs16>/index.json` is unchanged. `/healthz` counts the content sets in use
(`content.sets`).

**Fork behavior**: `allowIncompatible` (a boolean or a list of plugin ids) is honored by the builder for reviewed old gameplay plugins in this fork; data validation, script permissions, trusted pins and consent still apply. A mainline 0.3.x **content** plugin needs no flag: its manifest's `app` range is accepted on the fork's 0.3.2 contract, its records go through this fork's schema and content-set build, and the check keeps a `PLUGIN_APP_MISMATCH` warning to review the gameplay (only `script` / `trusted` still need the owner's `allowIncompatible`). Settings controls and changed-file notices are implemented (§15); DSL in data plugins is §12.

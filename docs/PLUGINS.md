# PLUGINS.md — plugins (插件)

<!-- doc: role=spec status=current -->

> **Keel 现状（0.4.0）：** manifest 3 是唯一插件入口；manifest 2 先 `node tools/keel.mjs import <id> --write` 迁移。本文保留 manifest-2 / v2 插件规范作为作者参考；Keel 功能总览见 [`keel/FEATURES.md`](keel/FEATURES.md)，manifest 3 见 [`keel/MANIFEST-V3.md`](keel/MANIFEST-V3.md)。

> **Audit note (2026-11-07, docs ↔ code).** The loader described below is the **v2 compatibility projection** of Keel
> (`shared/keel/legacy.js`); a folder whose only manifest is `plugin.json` (manifest 2) is reported
> `PLUGIN_LEGACY_REMOVED` and skipped (`server/plugins/registry.js`). Migrate it with
> `node tools/keel.mjs import <id> --write`. Known gaps in this tree, kept explicit so this text is not read as a promise:
>
> - `plugins/_template/script/` and `plugins/_template/ui/` no longer exist (only `keel-script/` / `keel-ui/`), so
>   `plugin new script|ui` and the studio's matching templates currently fail with `ENOENT`.
> - Native trusted server entries (`entry.server`, `api.http.route`, `api.lobby.on`, `api.health.extend`) have **no
>   runtime**: `server/plugins/trustedRuntime.js` is absent and `trust.native` is refused.
> - Rule switches `shopBias` (`bondBias`), `morphPairing` (`plus`) and `unequip` (`allow`) are declared and validated but
>   **not wired** into production gameplay (the shop roll ignores the bias, morph-plus slot/bond rules are missing,
>   `g.unequip` is not a protocol message); `prepLoadout` is only partly wired.
> - The explicit operator-fx mapping (`fx.unit` / `fx.skills`) is not resolved: `notePluginUnit` is never defined, so the
>   client keeps the fallback chain.
> - The studio edits Keel plugins **read-only** (`PLUGIN_STUDIO_KEEL_READONLY`); its manifest-2 editors are legacy.
> - The Tests section points at the current Keel / plugin / studio suites; the generated list is `docs/TEST-INVENTORY.md`.
>
> A **plugin** is a folder a server owner puts into `plugins/`: a manifest, `plugins/<id>/plugin.json`, next to the files
it names. The interface calls them 「插件」, never 「模组」 (that word is the operators' modules). The design and its
phases are DESIGN §32 (`docs/history/0.3.0.md`); this file is the reference.

**Status — fork 0.4.0 (plugin stack 0.3.1–0.3.2): content sets, scripts, sandbox execution and the Forge-pack additions (§34).** The server finds, checks and lists plugins and names its content
with a hash (P0); a room's host switches the server's cosmetic plugins on for the whole room, a player switches them on
for themself (§9) — art, models and audio only: the battles stay the original ones and a room's `cs` stays the vanilla
one. Language packs (`docs/PACKS.md`) are the plugin class `lang` and work as before. Data plugins (§10) build
validated content sets, and a room's host switches them on for the room (§11, P1c): the room plays a content set of its
own, named by its own `cs`, which every member's page downloads and checks and whose matches run in a match host of
their own — unofficial matches. P4 adds interface plugins (§14): a page in a sandboxed frame, switched on in this
browser, read-only, never a match intent, and not an input of `cs`. Script plugins (§13) share one SDK: sandbox
execution needs valid locked files, while native trusted execution also needs owner pins and individual consent.
Both modes are off by default; all gameplay plugin simulations run in browser Workers.
Authors make, preview, trial and pack cosmetic, data, DSL, script and interface plugins in the browser at `/studio/` — the plugin studio 插件工作台 — or with
`node tools/plugin.mjs new / check / pack`; findings come in plain words (the error catalogue), and the JSON Schemas
`schemas/plugin.schema.json` and `schemas/overlay.schema.json` help editors and AI agents (§15; a beginner's guide in
Chinese: [PLUGIN-GUIDE.md](PLUGIN-GUIDE.md), a developer's workflow: [PLUGIN-DEV-GUIDE.md](PLUGIN-DEV-GUIDE.md), an AI agent's: `plugins/AGENTS.md`). A Forge workshop pack, a folder or a
zip, can be imported as the plugins it can become (§16). Install local zips or hash-pinned HTTPS downloads, including entries in a community catalogue (§17); the frozen API table is [PLUGIN-API.md](PLUGIN-API.md).

| File | Role |
|---|---|
| `shared/plugins/manifest.js` | the format: manifest 2 (`plugin.json`), manifest 1 (`pack.json` / `_meta`), the classes, permissions, file rules, limits, the catalogue entries |
| `shared/plugins/identity.js` | the content hash `cs`: canonical JSON and its composition |
| `shared/plugins/visual.js` | a cosmetic plugin's asset overlay (§9): reading and checking it, references, resolution to served URLs, the merge with its override warnings, the visual hash `vs`, the browser's check of a visual set |
| `shared/plugins/order.js` | which plugins a set holds and in what order: requirements, conflicts, load-order hints, priority, id |
| `shared/plugins/ui.js` | the interface-plugin bridge (§14): the postMessage shapes, the rate and storage limits, the public and private subsets, the frame URL |
| `public/js/ui/uiPlugins.js` | this browser's interface-plugin switches and the host's recommendations (localStorage) |
| `public/js/ui/pluginFrame.js` | the sandboxed iframes, the slots, the read-only feed |
| `plugins/_template/keel-ui/` | the interface-plugin template: a damage tally |
| `schemas/ui.schema.json` | the plugin→host messages (C7) |
| `shared/plugins/errors.js` | the error catalogue (§15): every `PLUGIN_*` code with its plain words in Chinese and English, what to do, its document; the coded `issues` every check returns beside its text; the symptom table |
| `shared/sha256.js` | SHA-256 — `sha256HexAsync` uses the browser's native `crypto.subtle.digest` (off the main thread; the content loader verifies every `/cs/` file with it) and falls back to the plain-JavaScript digest in Node, an insecure context or a browser without SubtleCrypto |
| `server/plugins/registry.js` | the registry: the language folders, `packs/` and `plugins/` — discovery, validation (a cosmetic plugin's overlay too, its files hashed), `/packs/index.json`, `/plugins/index.json`, what may be served |
| `server/plugins/identity.js` | this server's vanilla content and its `cs`, the manifest at `/cs/<cs16>/index.json` |
| `shared/plugins/patch.js`, `records.js`, `validate.js` | pure patches, compact records and merged-data validation (§10) |
| `server/plugins/contentSet.js` | C1 content compositions, immutable byte files, modes and the gameplay hash (§10) |
| `server/plugins/visualSet.js` | the visual sets: a room's (or a player's) cosmetic plugins as one set named by `vs`, served at `/vs/<vs16>/overlay.json` (the composition and each plugin's writes, composed by the browser) |
| `server/plugins/pack.js`, `server/plugins/zip.js` | checking and packing a plugin folder: the folder's check, `plugin.lock.json` (Spine clip data parsed from the skeleton), a deterministic zip — for `tools/plugin.mjs` and the studio |
| `server/plugins/forgeImport.js` | Forge workshop packs (§16): read a folder or a zip and write the plugins it can become. It never runs a script from the pack |
| `server/plugins/forgeKits.js` | a Forge pack's `kits/<id>.js` → the one self-contained sim entry of its script plugin: parsed with acorn, imports rewritten to `sp:sdk@1`, the registry's script check; nothing is run (§16) |
| `server/studio/` | the plugin studio (§15): `index.js` the page and its API at `/studio/` (this machine and the local network only: `gate.js`), `files.js` (only inside `plugins/<id>/`), `templates/` (one module per template), `targets.js` (by official name), `edit.js` (fields, slots, one-click fixes), `preview.js` (the temporary composition), `watch.js` (hot reload) — `test/studio/` covers the gate, the key, the PNG uploads and the target index |
| `server/packs.js`, `shared/packs.js` | the content-pack API of 0.2.0, kept (compatibility export; the language-pack index) |
| `public/js/content.js` | the browser: the room's visual set and the player's personal plugins, fetched, checked and laid over the art manifest |
| `public/js/cosmetics.js` | the cosmetic layers every screen draws through (small: the title page carries it; `shared/plugins/visual.js` loads with the first set) |
| `public/js/ui/pluginTag.js` | the room's 插件 tag and the small facts the screens show (the panel loads when the tag is tapped) |
| `public/js/ui/pluginPanel.js` | the room's 插件 panel and the title screen's list of the server's plugins — loaded when one opens |
| `public/studio/` | the studio's page (§15): `index.html`, `studio.css`, `js/` (the shell, `editors/` one module per template, `preview/` — the game's own renderer and components) |
| `schemas/plugin.schema.json`, `schemas/overlay.schema.json` | JSON Schema (2020-12) of `plugin.json` and of the asset overlay, for editors and AI agents (§15) |
| `tools/plugin.mjs` | `list`, `check` (in plain words, `--json`), `pack` (`--zip`), `new`, `test`, `errors`, `surface`, `import-forge`, `install`, `catalog` |
| `server/plugins/roomSets.js`, `contentSets.js`, `policy.js`, `server/match/host/` | a room's content set, the match host of a content set and the server owner's `plugins/config.json` (§11) |
| `plugins/README.md`, `plugins/AGENTS.md`, `plugins/_template/` | the folder's readme, the guide for AI agents, the `keel-*` templates plus the tracked example plugins (`plugins/prts-kaltsit/`, `plugins/prts-source-code/`) |


## 文档地图 / Plugin doc map

| 你要找 | 读 |
|---|---|
| **当前规范（Keel / manifest 3）** | [`keel/FEATURES.md`](keel/FEATURES.md) · [`keel/MANIFEST-V3.md`](keel/MANIFEST-V3.md) · [`keel/CONTRACTS.md`](keel/CONTRACTS.md) · [`keel/RUNTIME.md`](keel/RUNTIME.md) |
| **v2 兼容参考（本文）** | 本页（manifest 2 的投影与历史行为）；[`PLUGIN-API.md`](PLUGIN-API.md) · [`PLUGIN-DSL.md`](PLUGIN-DSL.md) |
| **人类教程（不写代码 / 写代码）** | [`PLUGIN-GUIDE.md`](PLUGIN-GUIDE.md) · [`PLUGIN-DEV-GUIDE.md`](PLUGIN-DEV-GUIDE.md) |
| **构建 / 缓存 / 子进程** | [`PLUGIN-BUILD.md`](PLUGIN-BUILD.md) |
| **Forge 包兼容** | [`FORGE-COMPATIBILITY.md`](FORGE-COMPATIBILITY.md) · [`FORGE-PLUGIN-DEV-GUIDE.md`](FORGE-PLUGIN-DEV-GUIDE.md) |
| **测试清单（自动生成）** | [`TEST-INVENTORY.md`](TEST-INVENTORY.md) |


## 分册 / Parts

> 本页保留导言与文档地图；正文按编号分册，引用仍写作 `PLUGINS §N`。

| 章节 | 文件 |
|---|---|
| §1 | [part-01-s1.md](plugins/part-01-s1.md) |
| §2 | [part-02-s2.md](plugins/part-02-s2.md) |
| §3 | [part-03-s3.md](plugins/part-03-s3.md) |
| §4 | [part-04-s4.md](plugins/part-04-s4.md) |
| §5 | [part-05-s5.md](plugins/part-05-s5.md) |
| §6 | [part-06-s6.md](plugins/part-06-s6.md) |
| §7 | [part-07-s7.md](plugins/part-07-s7.md) |
| §8 | [part-08-s8.md](plugins/part-08-s8.md) |
| §9 | [part-09-s9.md](plugins/part-09-s9.md) |
| §10 | [part-10-s10.md](plugins/part-10-s10.md) |
| §10b | [part-11-s10b.md](plugins/part-11-s10b.md) |
| §11 | [part-12-s11.md](plugins/part-12-s11.md) |
| §12 | [part-13-s12.md](plugins/part-13-s12.md) |
| §13 | [part-14-s13.md](plugins/part-14-s13.md) |
| §14 | [part-15-s14.md](plugins/part-15-s14.md) |
| §15 | [part-16-s15.md](plugins/part-16-s15.md) |
| §16 | [part-17-s16.md](plugins/part-17-s16.md) |
| §17 | [part-18-s17.md](plugins/part-18-s17.md) |
| §18 | [part-19-s18.md](plugins/part-19-s18.md) |
| Tests | [part-20-tests.md](plugins/part-20-tests.md) |

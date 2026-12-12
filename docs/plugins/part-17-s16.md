# PLUGINS §16 — Forge import

Part of [PLUGINS.md](../PLUGINS.md)

## 16. Forge import

A Forge workshop pack — a folder or a zip with `pack.json` at its root, one wrapping folder stripped — can be read
into one or more of our plugins. The importer (`server/plugins/forgeImport.js`) is original code. It does not copy
Forge's source, and it does not screen for official art, the same rule as the packer: what a plugin carries is its
author's responsibility. A pack is untrusted. The importer reads bytes only. It never `import()`s, `eval()`s or
`require()`s a file from the pack. Compatible read-only panels become sandboxed ui plugins (below);
`kits/<id>.js` files become sandboxed script plugins (`server/plugins/forgeKits.js`): parsed with acorn and rewritten,
never run during the import. Kits run afterwards only where the server owner set `SP_PLUGIN_SCRIPTS` and a room
selects that plugin; panels run only in the player's iframe.

```
node tools/plugin.mjs import-forge <dir or zip> [--out plugins/<id>] [--id <id>] [--dry-run] [--json] [--no-scripts] [--offline] [--asset-source=direct|mirror] [--refresh-index]
```

`--out` names the primary product's folder; its basename becomes that product's id. `--id` overrides the pack id
before the suffixes below. `--dry-run` writes no plugin or `IMPORT-REPORT.md`; needed official tables may be cached
(use `--offline` to forbid downloads). `--json` prints the report
object only, keys sorted. Exit 0 when the pack was read, including when nothing could be imported; exit 1 when the
pack could not be read or a product failed `check`, `pack`, the visual set or the content set; exit 2 on a bad
command. A product that fails is not left in `plugins/`. `--no-scripts` writes no script plugin: each kit file is
named in the report with that reason, and its record keeps its own kit in the content plugin.

**On-demand official tables (0.3.1, §34.33).** The maintainer decided on 2026-10-17 that an explicit import needing
official operators outside the shipped chess/backups roster fetches the missing `character_table.json`,
`skill_table.json`, `range_table.json`, `uniequip_table.json`, `battle_equip_table.json` and `activity_table.json`.
Setup/startup/update gap preparation does the same when W5/P10's bounded installed-plugin JSON scan finds such
references (including disabled plugins). Without the character table, syntax outside the roster is the discovery
trigger [ASSUMED]; once that table rules out every candidate, no further tables are fetched. Art extraction still
requires an own official-table entry and its existing consent.
The source is the same official-data mirror as the voice tables: `RAW.gamedata` (Kengxxiao/ArknightsGameData,
zh_CN), via `cachedJson`, raw GitHub → jsDelivr and the shared `MirrorPolicy`. `--asset-source=direct|mirror`,
`SP_ASSET_SOURCE`, `SP_GITHUB_PROXY` and HTTP(S)_PROXY follow the asset downloader. CLI/setup restart once to enable
Node's env proxy when needed; start a studio server with `NODE_USE_ENV_PROXY=1` when using an HTTP(S) proxy on
supported Node versions. The guard refuses to bypass a configured proxy.

Console/report lines name the missing tables, approximate MB and reason (about 50 MB uncompressed for all six).
Cached tables are reused; only `--refresh-index` replaces existing files. `--offline` (alias `--no-network`) always
forbids downloads, including refresh; setup also honors `--check` / `--no-assets` and offers offline/no-network as
read-only checks. Invalid existing files stay untouched until refresh [ASSUMED]. Failed/refused downloads retain
the existing skip/fallback and name the reason. JSON parsing and table-specific shapes are checked before atomic
rename: record maps with phases/levels/grids, module equipDict/charEquip maps, and activity autoChessData.
[ASSUMED] Decoded caps are respectively 32/32/2/16/16/32 MiB; estimates are rounded from the local tables inspected
on 2026-10-17. Concurrent imports share a per-install queue. No table download happens in matches, lobbies or game
client paths, and no plugin field, API surface or derived-record semantics change.

The studio does the same thing. On `/studio/` the button 「从 Forge 包导入」 takes a zip or a folder. The browser
sends the bytes. While that read is in progress the preview and confirm buttons stay disabled, and the previous
report is cleared so a late read cannot confirm the pack that was on screen before. The server is never given a
path on its disk. `POST /studio/api/forge/preview` and
`POST /studio/api/forge/import` take `{ zip?: base64, files?: [{ name, data: base64 }], id?, noScripts?, offline? }` and use the
same gate as every other change (`X-SP-Studio`, this machine or the local network). A pack that is unsafe to unpack
is 400 with a `PLUGIN_FORGE_*` code. A pack that was read answers 200 `{ report, plugins: [{ id, class }] }`.
`report.ok` is false when a product failed the checks, and nothing was written. Preview is a dry run. Confirming
writes `plugins/<id>/` and rescans. The dialog's box 「不生成脚本插件」 sends `noScripts: true` (the CLI's
`--no-scripts`); toggling it clears the report, so confirm always writes what the last preview showed. When the
report has a script plugin the dialog says when it runs (below). The 「离线导入（不下载官方数据表）」 box sends
`offline: true` for both preview and confirm, and clears the old report when toggled. Online preview may populate
the official cache; confirming reuses it.

Each product is checked with `checkPluginFolder` and `packPlugin`. A cosmetic product is then resolved with
`createVisualSets({ registry }).resolve` (there is no `buildVisualSet`). A content product is built with
`buildContentSet`. A script product is not composed: composing it would run its setup in the preflight child, and
the importer runs nothing; its checks are `checkPluginFolder` (the registry's script scan) and `pack`. A problem or
a warning fails the import. After a successful write the primary folder holds `IMPORT-REPORT.md`: what was imported,
what was rewritten, what was not and why, and the [ASSUMED] lines. The lock `pack` wrote does not list that file; a
later `pack` rewrites the lock. A script product that is primary is packed again after the report is written, because
a script plugin runs only with a lock that lists every file.

**Ids.** Content keeps the pack id, or `--out`'s basename when that product is primary. Beside it, cosmetic is
`<id>-look`, each ui slot is `<id>-<slot>` with the dots written as hyphens, each language is `<id>-<lang>`, and the
script plugin is `kits-<id>` [ASSUMED]: a room composes it with the content plugin, and a `<id>-…` name would share
that plugin's record namespace, which composition refuses (`PLUGIN_RECORD_ID`, §10).
A name that is not a plugin id, or that collides, is fitted to 2–32 characters (`a-z`, `0-9`, `-`). A second import
into a folder that already exists is `PLUGIN_FORGE_EXISTS` and writes nothing.

**Safety.** The zip reader is this module's own (`readUntrustedZip`). It uses `crc32` from `server/plugins/zip.js`
and does not call `unzipFiles`. It rejects `..`, an absolute path, a backslash, NUL, a symbolic link (unix mode
`0120000`), ZIP64 (the EOCD sentinel, a ZIP64 extra field, or a ZIP64 locator in the 20 bytes immediately before a
real EOCD — not a `PK\\x06\\x06` that happens to sit inside an entry), encryption, a data descriptor, more than
`PLUGIN_LIMITS.files` entries (5000), and a declared or inflated size over `PLUGIN_MAX_BYTES` (512 MB, the largest class
ceiling; the folder check applies the plugin's own afterwards). A raw zip larger than that unpacked cap plus 64 KiB is
refused before it is read [ASSUMED: the 64 KiB is header
room, so a zip only slightly over 512 MB is refused too]. JSON follows `checkJsonLimits` (8 MB, depth 64) and refuses
`__proto__`, `constructor` and `prototype` before mapping. A Forge file may contain a finite number within ±1e9 and a
safe integer past that window (a Unix timestamp on a field that is not imported). A non-finite number, and any magnitude
past `Number.MAX_SAFE_INTEGER`, still rejects that file (`PLUGIN_FORGE_JSON`). A number written into a plugin, or copied
into game data, stays within ±1e9 [ASSUMED]: skill `duration`, `spCost`, `initSp`, `maxChargeTime`, `increment`,
blackboard numbers, stats, `price`, `sellPrice`, and patch leaves. A larger one is named in the report and not written.
An array patch leaf (a `rangeGrid`, for example) that contains a finite number outside ±1e9 is omitted and named the same way, so the other fields of that record still import.
Written plugin JSON stays within ±1e9. Asset trees use a null-prototype object. A directory read uses `lstat`, does not follow a link, refuses a regular file with
`nlink > 1`, and reads through `O_NOFOLLOW` only after `fstat` matches. Empty directories count toward the 5000
cap. A dry run stages under the temporary directory and removes the stage. A real write stages in a dot directory
beside `plugins/` — the registry skips dot directories — and commits by rename. `EXDEV` fails the import; it is
not copied [ASSUMED]. A failed commit removes only the destinations that attempt created. The visual set and the
content set see plugins already installed, through a temporary symlink view. The source pack is not part of that
view. Two i18n entries that canonicalise to the same language are `PLUGIN_FORGE_INPUT` and write nothing.

### Compact metadata (0.3.1)

Optional operator fields preserve old plugins unchanged:

- `chess.hidden: true`: retain both records for grants; exclude shop/shared pools, handbook/loadout lists,
  bond visible members and DIY owned selection. [ASSUMED] For `as: "both"`, hiding also excludes the DIY pick.
- `chess.ids: { normal, elite }`: distinct `chess_x_<plugin_namespace>_…` IDs; do not also set legacy `chess.id`.
  Pair references and `upgradeChessId` use these IDs directly; suffixes are not required.
- `art.ref`: default installed character art and voice bank. The id matches `^[A-Za-z0-9_-]+$`, the same
  pattern as each `art.assets` id; a path or a URL is `PLUGIN_RECORD_ART`. `art.assets` overrides exact manifest IDs:
  `avatar`, `portrait`, `spine`, `voice`, `skillIcon`, `subProfIcon`, each optionally suffixed `Golden`.
  These are IDs, never file paths or URLs. Golden model/voice/icon defaults to the normal value
  (character entries have no E2 model or voice field). Avatar/portrait keep the `art.ref` id unless a Golden
  value is supplied; when that id is a character-manifest key, a golden piece uses `avatarE2` / `portraitE2`
  if the entry has one, and otherwise that entry's own URL.
  [ASSUMED] A borrowed voice bank shares that bank's browser voice preference.
- A hidden operator is appended to the bond's `members` only. The bond popup uses `visibleMembers` whenever
  that array is present, including when it is empty, so a bond with no visible members draws no catalogue row.
- `origin: { charId?, chessId? }`: installed official provenance; at least one is required, both must agree.
  [ASSUMED] This is metadata only: it never inherits stats, art or a kit. Art and kit selection are explicit.

Strict checks use `PLUGIN_RECORD_HIDDEN`, `PLUGIN_RECORD_PAIR`, `PLUGIN_RECORD_ART`, `PLUGIN_RECORD_ORIGIN`.
Forge `isHidden` / non-DIY `visible: false` maps to `chess.hidden` [ASSUMED: either hides both forms]; `baseId` is the
pair's normal ID, while an explicit official `base` or official `charId` supplies provenance. A matched skill kit
never supplies provenance. `assets` preserves each form's IDs; pack asset keys are rewritten with their records.
Modules (`statsBase`, `traitBase`, `talentsBase`), new garrisons and bonds remain outside this mapping.

### Mapping

Forge `behaviour: [{ switch, option? }]` maps to the four [rule switches](part-10-s10.md#rule-switches). Omitting `option`
declares that switch's default (WORKSHOP §1.22–§1.23); the declaration is retained in the content hash and conflicts
with a different option. Explicit null, non-string or unknown options remain invalid. A valid declaration
implies gameplay (`combat: true` is not required on input) and produces a content plugin even with no other data.
Unknown switches/options are skipped individually with a bilingual reason. [ASSUMED] repeated different options
keep the first and report the later one. This conversion does not import notices.

| Forge piece | Becomes | When it does not |
|---|---|---|
| `art.chars` avatar, avatarE2, portrait, portraitE2, illust | cosmetic `assets.chars` | any other portrait field has no overlay key |
| Spine on a character (`front` / `back`), an enemy or a token | the overlay's spine. The atlas sits next to the skel, same name; pages in that folder. `anims` is not copied. The import calls `skeletonClipData` — the same read as `node tools/plugin.mjs pack` — on the staged folder, for a dry run and for a write, and pack writes that clip data into `plugin.lock.json` before the strict check [ASSUMED] | skel or atlas missing, or a page outside that folder. Bone, slot, skin and vertex counts above the cap (4096; float arrays 8192; triangle indexes 16384) are rejected before the parser allocates [ASSUMED: above the measured maxima of 581 bones, 360 slots, 3 skins and 186 vertices, and below 2^24]. A skeleton that cannot be parsed is named and only that model is dropped |
| `art` of bonds, items, bands, skills, modules, ui, prof.sub; enemy `icon`; token `avatar` | the matching overlay container | `art.tokens.*.owner` is not an asset |
| `bondIcons`, `itemIcons` | `assets.bonds`, `assets.items` | a bond already named by `art.bonds` is not imported again from `bondIcons` |
| `voices` | `audio.voiceJp` [ASSUMED: Forge documents that table as the Japanese dub] | a slot outside `^[A-Za-z][A-Za-z0-9]{0,31}$`, or a file that is not `.mp3` / `.ogg` |
| `voiceLangs.cn` (and `zh`), `voiceLangs.ja` / `jp`, `voiceLangs.en`, `voiceLangs.ko` / `kr` | `audio.voice`, `audio.voiceJp`, `audio.voiceEn`, `audio.voiceKr` | any other dub: no table of that language (an own-language dub is per operator, `audio.voiceNative`, which Forge has no table for) |
| `skins[]` | that operator's own `skins` variants (§9): `assets.chars[charId].skins[<the outfit's id>]`, its pictures, its model and `name`. Once the cosmetic plugin is composed onto the manifest, `public/js/ui/skins.js availableSkins(charId)` lists that id (docs/SKINS.md); the player wears it with `room.skins` `{ [charId]: skinId }` from 干员调配 or the 自选 detail. An outfit added to an operator this installation already has is a change to that entry, so the cosmetic plugin's `permissions` carries `assets.override` (§9) | a skin without `charId`; an outfit whose `id` is not a skin key (or no `id`) — its art is folded onto that operator's one overlay and is not a picker row |
| `art.audio.bgm` of lobby, prep, combat, unite, boss; an unreferenced file whose basename is one of those | `audio.bgm` `{ loop }` | any other music key. `art.audio` is not a documented Forge table [ASSUMED] |
| `art.audio.bossBgm` | `audio.bossBgm` `{ loop, intro? }` | an id that is not an asset key, or a file that is not audio |
| `art.audio.sfx.ui`, `sfx.battle` | one audio file each | |
| `art.audio.sfx.units` | attack, hit, skill, die, born, and skills / attacks / hits by an index 0–99 | any other field or bucket (`ui`, `battle`, `units` only) |
| `overrides` of `"file:id"` plus a partial of an existing record | a content `data` patch. An array whose type already matches is one `set` of the whole array. `talents` and `talentsBase` are not replaced: Forge merges those by index, and this version says so. A chess override's `skill` and the `isDefault` entry of `skills[]` are one object (Forge DATA.md): when `skills[]` is present both are written from that entry; when it is absent the `skill` object is merged onto the official skill (plain objects merge, arrays replace) and written as `skill` and as the default `skills[]` entry [ASSUMED] | not listed in `overrides` (a silent replace is refused); a field whose type or path does not match. A chess record whose `skill` differs from that default entry is not imported; the rest of the pack is. A bond, garrison or bond-member id this installation does not have is named and left out of that list; a list that is then empty is not written. When the written chess `bonds` list drops an official bond, that chess id is removed from the bond's `members` and `visibleMembers`, and the report names those official ids; a bond that joins is added the same way. A garrison `bbStr.bond` or `bbStr.bond_id` token that is not a bond id is named and that field is not written (the list is not shortened); a string of known bond ids is still written. `backup`, `chessType` and `status` stay on the official record [ASSUMED] |
| `units.json`, a new operator | a compact record `char_x_<namespace>_…`, namespace taken from the content plugin id (`--out`'s basename when that product is primary). Skills come from the selected form when that form has a list, otherwise from the record. One default skill (`default` or `isDefault`). Each form's named talents and trait are copied (text, numbers, range) | no name, profession, branch, forms or skill; rarity outside 1–6; no bond that exists here. A 6★ declared in `operators` is `as: "diy"` (no shop piece; `chess.tier` is still the rarity, because the compact schema requires it). Below 6★ in that list, and a unit that is not declared there, is chess, unless a `chess.json` pair of the pack is its shop piece (then that pair is the record) [ASSUMED] |
| `chess.json`, a new `_a` / `_b` pair (`baseId`, `goldenId`, `isGolden`) | one compact record `char_x_<namespace>_<stem>` (the stem is the base id without `chess_` and `_a`): a shop piece, or `as: "diy"` when `isDiy` and 6★. The normal form is the `_a` record, the elite the `_b` record (stats, range, skills, trait, talents each). `tier`, `bonds`, `price` (normal/golden), `sellPrice` (when both are equal), `garrisonIds` (normal/golden, the `{ normal, golden }` form of §10), `identifier`, `shopSortId`, the identity and attack fields are kept. The unit is the `charId` when it is an official operator (`art.ref`) or a unit of the pack; with `charId` null, explicit `assets` IDs supply art without inferring a character. A pair with no bond at all gets the fallback bond 协防干员 (`economy.fallbackBondId`), as the studio's operator template does [ASSUMED] | no name, profession, branch, tier, skill or stats; a `chessId` that is not its key; two normal or two elite records; an unknown non-null `charId`, or no character and no explicit asset IDs; bonds that all do not exist here. `status`, the merge count, the chess type (always `PRESET`, its own stand-in), come from our economy, and a different value is named. Modules, potentials (`potDown`, `potMin` / `potBelow`), `statsBase` / `traitBase` / `talentsBase`, immunities, `rangeId` and module talents are named and dropped. Tags and existing/imported token references are retained; missing tokens are named. One record alone is copied into both forms [ASSUMED] |
| skill ids that are official skills of one operator (`data/chess.json` and `data/backups.json` skills → that operator) | the record keeps those ids and names the operator's kit, `kit: { ref }` (§10): its chess kit (`chess_char_…_a`) for a shop piece when the default skill is the same (the same tier first when there are two), its 自选 kit (`char_…`, `ops/op-*.js`, which authors every skill) for a 自选 record or when no chess kit fits. Talents and trait are copied, so the kit reads the record's numbers | a skill id that is not official (a partial match), skills of several operators or of one shared by several (`skcom_*`), a different default for a chess kit, or an operator with no kit of its own: the kit stays `"generic"`, and the report says which skills and why. 补位 stand-in kits are not bound [ASSUMED] |
| `enemies.json` with an official `base` or `special` that exists here | `enemy_x_<namespace>_…`, stats over that base | no such base: a kit is not invented |
| `kits/<id>.js` (top level, not `_…`), or the `.js` file a record's `kit` field names | one script plugin `kits-<id>` for the pack (`server/plugins/forgeKits.js`): its sim entry `sim/index.js` carries each kit and every `./` file of the pack it imports, one function scope per Forge file in dependency order, and calls `sp.kits.register(<the record's new charId>, <that kit>)` once per kit. Imports are rewritten by the table below. It requires the content plugin at its exact version. A kit for an official id the pack declares in `overrides` (`chess:<id>`, `units:<charId>`) registers that id, and the manifest lists it in `overrides` (§13). The record itself keeps `"generic"` (or its official kit) in the content plugin: without the script plugin it plays with that kit | the id is not an imported chess or operator record of this pack, nor a declared official override (token kits need a separate registration adapter even when their data imports); a second kit for the same record; `--no-scripts`. A file whose imports do not map, that fails `shared/plugins/scriptCheck.js` (the registry's own scan), that uses syntax the sandbox refuses (dynamic `import()`, `import.meta`, `async`, generators, `**`, `export *`, a `let` / `var` / destructuring export), that does not parse, whose default export is not a function, or whose graph is cyclic, over 64 files or over 1 MiB, is named with its reason and not written; so is every kit that imports it. `PLUGIN_FORGE_SCRIPT` |
| a skill script referenced any other way | kit `"generic"`. The file is named in the report and is not run | a JSON object that passes `validateSkillSpec` is kept as `kit.spec`. The importer does not translate scripts to DSL; authors can add DSL afterwards (§12) |
| new items, bonds, tokens, garrisons / traits, bands and effects | namespaced records described under “Forge gameplay records and local official operators” below | only supported behavior is mapped; all custom behavior gaps are named |
| new stages, waves, bosses, modes | — | no safe compact mapping. `variants` and `behaviour` are engine switches, not modes |
| a flat `{ msgid: string }` translation | a `lang` plugin, `files.ui` | `zh` is the source language and is not a language pack |
| `{ version: 1, lang, files }` | content i18n, only when every leaf replaces an existing string | a missing leaf would refuse the whole content set, so the file is skipped |
| notices (`announcement` or `announcements`, and `credits`) | `notices` on the primary product: the announcement's title is version, date and summary (80 characters) and its body is each section's name and items as lines (2000 characters); credits are their own notice, a url written as text [ASSUMED]. Text is kept out of hashed description/credits metadata. A pack whose only usable part is notices is one personal-scope cosmetic | unreadable or missing files. Both keys at once: only `announcement` is used. Extra notice keys are named and skipped |
| `license`, `authors` | copied when they are short strings | |
| `dependencies`, `conflicts` | `requires`, `conflicts` when the id is a plugin id. An omitted range is `*` [ASSUMED] | an id that cannot become a plugin id. A product does not require itself |
| `client.panels` `screen.game.hud` and `screen.game.aside` | a ui plugin, slot `hud.right`. A supported panel is the shim page; anything else is one HTML stub | a second stub for the same slot. A second supported panel is another ui plugin on that slot (the match already tabs them) |
| `client.theme.vars` | a cosmetic plugin's `theme.vars`. Allowlisted names are kept; every other name is listed as dropped (`PLUGIN_THEME_NAME`, `PLUGIN_THEME_VALUE`, `PLUGIN_THEME_URL`, past 64 `PLUGIN_THEME_LIMIT`). A pack whose only usable part is its theme is one personal-scope cosmetic. No stylesheet is injected | a name or a value the grammar refuses |
| `client.panels` `screen.game.hud` and `screen.game.aside` | a ui plugin, slot `hud.right`, one HTML stub | a second panel for the same slot |
| `client.panels` `screen.result.footer` | a ui plugin, slot `result.tab` | |
| a supported panel on `root.guide` that listens for `room.state` | a ui plugin, slot `room.panel` [ASSUMED: our room screen, not Forge's guide] | |
| any other supported panel whose suggested slot is one of the four | a ui plugin on that suggested slot [ASSUMED: not Forge's position] | |
| any other panel mount | manual adaptation report | `PLUGIN_FORGE_MOUNT`; panel name, Forge mount and suggested rewrite slot |
| a panel with `wraps`, or `readonly` / `readOnly: false` | — | it rewrites a component, so it is not read-only |
| the panel's script, when the static scan finds a mount and only the read-only surfaces the shim feeds, and the pack-relative `.js` / `.css` / `.json` closure stays within 256 KB a file, 1 MB and 64 files [ASSUMED] | copied. The entry page inlines the shim and a classic bundle. The original files sit in `ui/mod/` and are not loaded a second time. Import does not run the script | a bare or remote specifier, `fetch`, `net.send`, `pack.messages`, a host stylesheet with no panel surface, `documentElement` on the parent, an appearance provider. The stub stays, and the skip lists those surfaces (`PLUGIN_FORGE_PANEL_SCRIPT`) |
| `fx.silentPhases` | `assets.fx.silentPhases`: union with built-in phase names; only the generic phase flash is suppressed | invalid names or more than 128 entries; other `fx` fields are reported as skipped |
| `server`, `routes`, `assets` (`.spresources`), `forms`, other `fx`, `variants`, `behaviour`, `playtest`, `support`, `combat: true`, `layer` | — | engine replacement, protocol, server logic, or a switch this manifest has no field for. One reason each, in Chinese and in English |
| the panel's script | not copied. The stub answers welcome with ready, then slot and resize, and says the author must rewrite it to postMessage API v1 | `PLUGIN_FORGE_PANEL_SCRIPT` |
| `server`, `routes`, `assets` (`.spresources`), `forms`, `fx`, `variants`, `playtest`, `support`, standalone `combat: true`, `layer` | — | engine replacement, protocol, server logic, or a switch this manifest has no field for. One reason each, in Chinese and in English |
| any other `.js` `.mjs` `.cjs` `.ts` `.jsx` `.tsx` | not imported and not executed | `PLUGIN_FORGE_SCRIPT` |
| a file `pack.json` does not reference | — | named in the report, except a loose music file whose basename is a bgm track |

### Built-in language overlays

[ASSUMED] A manifest-2 `lang` plugin may overlay one shipped `public/i18n/<lang>.json`. Exactly one overlay is
accepted per built-in language, in sorted plugin-folder order. A later plugin overlay is `PLUGIN_DUPLICATE` and the
message names the plugin that won, not the built-in file. A collision with a pack folder, or with the built-in file
when no plugin overlay has won, still names that provider. Duplicate plugin ids keep their old refusal. `zh` remains the source language.
The index exposes one language choice with the built-in name/fallback metadata and an additional `files.uiOverlay`
URL. Supplied strings override; missing/empty strings and broken source placeholders retain built-in translations.
Optional game text uses `files.dataOverlay` and the existing per-record source checks over the built-in data.
Missing downloads fall back to built-in text [ASSUMED]; reload after installation changes, as before.

Scope is unchanged: `lang` plugins are installed globally, scope `personal`, and each browser chooses a language.
There is no room selection, gameplay hash input or simulation change. Forge flat UI i18n becomes this same lang plugin.
A language-only pack for an installed language no longer fails as a duplicate.

### Forge panel mounts and report codes

The three existing mappings remain. Suggested rewrites are [ASSUMED] author guidance, not automatic positional equivalence.

| Forge mount | Automatic slot | Suggested manual rewrite |
| --- | --- | --- |
| `root.overlays` | — | `hud.right` (in-game information; global overlay behavior must be redesigned) |
| `root.guide` | — | `stats.tab` (reference information) |
| `screen.game.aside` | `hud.right` | — |
| `screen.game.hud` | `hud.right` | — |
| `screen.game.overlay` | — | `hud.right` (move overlay information into the HUD) |
| `screen.game.shopCard` | — | `hud.right` (separate shop summary; no card wrapping) |
| `screen.game.bondStrip` | — | `hud.right` (separate bond summary) |
| `screen.result.footer` | `result.tab` | — |
| `screen.loadout.detail` | — | `room.panel` (separate pre-match information) |

`PLUGIN_FORGE_MOUNT` identifies unsupported mount adaptation. `PLUGIN_FORGE_PANEL_SCRIPT` independently identifies
an uncopied panel script, including when its mount failed, and may add `surfaces` (the names the scan found). A copied
panel does not raise that code. `PLUGIN_FORGE_SCRIPT` continues to describe other unmapped scripts/kits. No panel
script runs at import: a copied panel runs later, in the player's sandboxed iframe, where `connect-src` is `'none'`.
The shim (`shared/plugins/forgePanel.js`) answers `net.send`, `session.send`, `setPreload` and resource messages with
`{ available: false, reason: 'not available in this game' }`. It does not invent a content digest, a chess table or
an econ payload. `data.get` returns a clone only for `chess` or `assets` when the panel declared that table and the
page passed the data in; otherwise null. UI-only unsupported packs report **需要人工适配 / needs manual
adaptation**, with `needsManualAdaptation` and `manualPanels` in JSON, instead of “nothing importable.”

The receiver accepts a feed only when `event.source === parent`, before queuing or applying it. Opaque origins
still permit cross-window messaging ([HTML CrossOriginProperties](https://html.spec.whatwg.org/multipage/nav-history-apis.html#crossoriginproperties-(-o-)));
the static scan is a compatibility check, not the sender boundary. Repeated `ready` messages do nothing. Each entry
document gets one initial `net`; subsequent changed snapshots are deduplicated and throttled per frame at 1 Hz
[ASSUMED]. Initializing another frame cannot consume a pending update. Moving a frame starts a new document.

`welcome.cs` and `state.room.cs` carry only the real room `content.cs` (64 lower-case hex digits). The shim exposes
its first eight digits as `net.welcome().mods.digest` [ASSUMED], replacing or clearing it when the room changes;
unknown identity stays absent. Static `/shared/i18n.js` imports bind `t` (aliases and namespaces supported), as do
literal dynamic imports. Other static exports are rejected by name. Every unique JS, CSS and JSON file counts
toward the 64-file closure limit before traversal, including assets reached only through `styles`; `styles` must
name `.css` files. Duplicate paths count once [ASSUMED].

Missing activation inputs stay manual [ASSUMED conservative scan]: host URL access (`host-location`), desktop /
Android bridges (`desktop`), and controllers assigned on a frame global for the host to call (`host-controller`).
Thus demo `guest-strip`, `lan-panel` and `match-overlay` are not compatible copies. Expanded-room fields
`playerCapacity` / `seatCap` are `room.capacity`: this server has four fixed seats and no capacity setting.
`capacity-panel` therefore stays manual; its 8/12/16/20 choices and room-setting claim are not presented to players.

The iframe's own document gets `screen` and `result` on the document element and on `body` only for a `result.tab`
panel while a result payload is present, and `room-screen` only for a `room.panel` panel while seats are known.
It never gets `st`. [ASSUMED] Those classes are how a Forge panel decides it is on screen; they are not the game page.

When whole gameplay records are not written, the report is still `ok` if nothing else failed, and it says so up front.
The markdown heading `## 没有导入的玩法` comes before `## 导入了什么`. JSON adds `partial: true` and `dropped` counts for
operators (chess and units), bonds, bands, items, tokens, traits (a garrison table and a traits table), kits and panels,
and only when a count is above zero. A skeleton counts once as a dropped panel; a copied panel never counts.
Dropped server modules, host stylesheets, messages and other client declarations also set `partial: true` and
`needsManualAdaptation: true`, with bilingual `manualReasons` (`path`, `zh`, `en`, optional `surfaces`) in JSON.
Markdown starts with **部分导入 / Partial import** and **需要人工适配 / Needs manual adaptation**, with those reasons
before products. `ok` still means validation succeeded, including when a skeleton validates [ASSUMED].
A field-level note, a unit already covered by its chess pair and `--no-scripts` do not set `partial` on their own.
[ASSUMED] Effects are not a counted kind. A cosmetic
whose asked art, bond or item targets were all dropped says, in Chinese and in English, that it has nothing to apply to
(`cosmeticBare`); the files are still copied. Targets use the art namespace: dropped chess records map to `charId`,
items to their trap/icon keys, bonds to their own ids. A retained record sharing the art key keeps that target usable
[ASSUMED]. Dropped kits and panel titles are never art targets, so a panel named like a kept portrait leaves the
imported art list in place. A product that keeps a target, or that only carries audio, does not say that.

### Import and display polish (0.3.1, §34.27)

An unsupported `pack.json.assets` engine resource container (`.spresources`) sets both `partial` and
`needsManualAdaptation`, with a bilingual `manualReasons` entry, including when no plugin is produced. `ok` still
means the import/check completed successfully; it does not mean the engine container was converted.

[ASSUMED] When one import produces content and a cosmetic companion, the content manifest records the cosmetic id
and exact version in the existing `optional` map. This is a hint and load-order metadata; it never enables a personal
cosmetic. The room's plugin panel names installed, version-matching personal cosmetic companions of active gameplay
plugins while they are off in both the room and this player's personal selection (including automatic dependencies):
「外观在『…』（设置 → 外观插件）」. Missing or incompatible companion versions produce no hint.

Folder/CLI checks and the registry count embedded record `kit.dsl` as a `dsl` permission use, alongside operator
trait DSL and its official-record `data.patch` use (§34.26). Studio refuses a stale autofix that would remove one
of these consumed permissions. Manifest-only diagnostics are reconciled after the declared record JSON is read.
Rule-conflict toasts name both plugins and the rule switch in the player's language, falling back to plugin ids.
[ASSUMED] Imported `result.tab` pages scroll horizontally inside their frame when content is wider than the slot;
narrow panels retain their existing width. No slot or message API is added.

**Kit imports.** Production script plugins allow only self-contained entries (§13), so a Forge kit's imports are
rewritten to `sp:sdk@1` where the SDK exports the same helpers, and every other one refuses the file:

| Forge import | Becomes |
|---|---|
| `@kit/tier1.js` `{ name }`, a name of the SDK's `kit` (`num`, `talentBb`, `talentGrid`, `moduleBb`, `traitBb`, `moduleOn`, `up`, `cheb`, `isMainHit`, `byEnemyAttack`, `skillBusy`, `giveSp`, `onHitBy`, `onHitOn`, `onDamagedOn`, `enemiesInGrid`, `alliesInGridOf`, `enemyInRange`, `statBuff`, `toggleBuff`, `instantKind`, `skillRec`, `skillBbOf`, `batMod`) | `kit.<name>` of `sp:sdk@1` |
| `@sim/constants.js` `{ name }` | `constants.<name>` |
| `@sim/detmath.js` `{ name }` | `math.<name>` |
| `./x.js`, a file of the pack (`.js`, no `..`, `%`, query or `\`, resolved from the importing file) | that file's scope in the same entry; its exports are read once, after it ran (initialization-time bindings, as in the sandbox) |
| `@sim/dir.js`: `dirVec`, `offsetTile` | `dir` SDK geometry helpers; frozen arrays |
| `@sim/targeting.js`: `absoluteRangeKeys` | `targeting` SDK geometry helper; bounded grid, frozen keys |
| `@sim/targeting.js`: `sortEnemyTargets` | refused by name: mutates candidates and reads live battle/units; no pure SDK equivalent |
| `@kit/tier1.js` names outside that list, `@kit/tier2.js` … `tier6.js`, `@kit/summoner.js`, `@ops/…`, a bare name, an absolute path, `..`, a default or namespace import of an SDK module | refused: the file is named, and nothing of it is written |

**When the script plugin runs.** Only where the server owner set `SP_PLUGIN_SCRIPTS=sandbox` (SES compartments, §13
P3b), or a trusted mode with the lock pinned in `plugins/config.json` and every player's consent, and a room selects
it (the content plugin joins automatically). In sandbox mode its lock is valid as written, so rooms can select it at
once. The import report (`IMPORT-REPORT.md`), the plugin's README and the studio dialog say so. A kit that adds a buff in a
talent's `install` must pass `allowDead: true` (and `persist: true` for a permanent one): a unit is set up before it is
alive, and `addBuff` refuses a unit that is not alive unless the buff allows it — Forge's engine has the same rule.
The report names a kit that calls `addBuff` without `allowDead` (a text search, advice only); Forge's own
`kit-demo` example is one, so its +25% talent does not change ATK here.

**Profession aliases** [ASSUMED]: DEFENDER, HEAVY and GUARDIAN become TANK; VANGUARD becomes PIONEER; GUARD becomes
WARRIOR. A missing position is MELEE for tank, warrior and pioneer, and RANGED otherwise. A Forge form rank is
`phase/level/skillLevel/equipLevel`, compared as integers, or a single integer. The lowest becomes normal and the
highest becomes elite, and a single rank is copied into both. `"2/60/…"` is a higher rank than `"2/9/…"`. A
missing range grid becomes `[[0, 0]]`. Shop tier follows rarity when the operator is emitted as chess. A skill keeps
name, duration, spCost, initSp, maxChargeTime, increment, bb (numbers), bbStr, desc, descRaw, skillType, spType,
durationType, trigger and its range when their types match our data's values; `index` and `level` are derived; other
non-null fields (`rangeId`, `prefabId`, `overrideTokenKey`, an `iconId` that is not the skill id …) are named in the
report and dropped. Voice containers and skill icons are renamed with the
new char id and skill id. An imported file always gains one `files/` prefix, so `a.png` and `files/a.png` do not
collapse. A case-only name clash, or a file path that is a directory prefix of another, is `PLUGIN_FORGE_ZIP`.

**Errors** (`PLUGIN_FORGE_*`, this section's anchor): `PLUGIN_FORGE_INPUT` (not a pack), `PLUGIN_FORGE_ZIP` (unsafe
to unpack), `PLUGIN_FORGE_JSON` (parse, size, depth, a non-finite number or a number past the safe-integer range), `PLUGIN_FORGE_ID` (the id cannot become a plugin id),
`PLUGIN_FORGE_EXISTS` (the destination exists), `PLUGIN_FORGE_SCRIPT` (a script was not imported and was not run).

The version written into a product is the pack's version when it is a restricted semver with no build metadata,
otherwise `0.1.0` [ASSUMED]. `app` is `>=0.3.0 <0.5.0` (`server/plugins/forgeImport.js` `APP_RANGE`) and `api` is 1. A language-pack manifest omits `$schema`,
`app`, `api` and `permissions`.

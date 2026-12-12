# PLUGINS §9 — Cosmetic plugins (P1a)

Part of [PLUGINS.md](../PLUGINS.md)

## 9. Cosmetic plugins (P1a)

A cosmetic plugin changes what the game shows and plays — avatars, portraits, Spine models, icons, interface pictures,
voices, sound effects, music — and nothing a battle does: the simulation reads data, never art (an enemy's attack timing
is a number of `data/enemies.json`), so a room's `cs` is the vanilla one whatever its art.

**The overlay** — the manifest's `assets` part, inline in `plugin.json` or a `.json` file of the plugin
(`shared/plugins/visual.js`), written in the shape of `data/assets.json` (ASSETS.md "Manifest schema"):

```json
"assets": {
  "chars": {
    "char_102_texas": {
      "avatar": "art/avatar.png",
      "spine": { "front": { "skel": "spine/front/texas.skel", "atlas": "spine/front/texas.atlas", "textures": ["spine/front/texas.png"] } }
    },
    "char_112_siege": { "portrait": { "ref": "char_102_texas" } }
  },
  "ui": { "hudPanel/icon_hp": "art/hp.png" },
  "audio": { "voice": { "char_102_texas": { "skill1": "voice/s1.mp3", "select": ["voice/a.mp3", "voice/b.mp3"] } } }
}
```

| Container | A record |
|---|---|
| `chars[charId]` | `avatar`, `avatarE2`, `portrait`, `portraitE2`, `illust` (image), `spine.front`, `spine.back` (Spine), `skins` (one key per skin, below) |
| `enemies[key]` | `icon` (image), `spine` (Spine) |
| `tokens[id]` | `avatar` (image), `spine` (Spine), `skins` (per-skin records, as `chars`) |
| `bonds`, `items`, `bands`, `skills`, `modules`, `ui`, `prof.icon` / `large` / `battlecard` / `sub` `[key]` | an image |
| `audio.bgm[lobby \| prep \| combat \| unite \| boss]`, `audio.bossBgm[bossId]` | a track `{ loop, intro? }` (audio), written whole — not `audio.bgm.combatAlts` (see below) |
| `audio.voice[charId]`, `audio.voiceJp[charId]`, `audio.voiceEn[charId]`, `audio.voiceKr[charId]`, `audio.voiceNative[charId]` (the operator's own-language dub) | `<slot>`: an audio file or a list of 1–16. **This tree plays only `voice` (cn) and `voiceJp`** (`public/js/voicePrefs.js` `VOICE_LANGS`); the en / kr / native tables are accepted but silent |
| `audio.sfx.ui[key]`, `audio.sfx.battle[key]` | audio |
| `audio.sfx.units[id]` | `attack`, `hit`, `skill`, `die`, `born` (audio), `skills` / `attacks` / `hits` `{ <index>: audio }` |

A value is a **path** inside the plugin folder — an image `.png .jpg .webp`, audio `.mp3 .ogg` —, a **Spine model**
`{ skel, atlas, textures, pma }` (the `.skel` and the `.atlas` side by side with one name — pixi-spine looks for the atlas
there —, the pages inside the atlas's folder; `atlas` and `textures` default to `<name>.atlas` and `<name>.png`), or a
**reference** `{ "ref": "<key>" }` to an entry of the same container in the installation's own manifest:

- a whole record — `"char_102_texas": { "ref": "char_112_siege" }` — replaces the record as a whole; other keys beside
  the `ref` then change fields of it (`{ "ref": "char_112_siege", "avatar": "art/a.png" }`);
- one field — `"avatar": { "ref": "char_112_siege" }` — is that field of `char_112_siege`.

A reference always names the installation's entry, never another plugin's [ASSUMED], so the plugins' order never changes
what it means; one the installation's `data/assets.json` lacks is a problem. Anything else — another section (`fonts`,
`skillsById` …), a field a record has not — is a warning and left out; numbers, booleans and free text are never written
into the manifest; never an absolute URL (no other path of the server, no other host). A field a plugin does not write
keeps the installation's value (an `avatar` alone leaves `avatarE2`), but a track is written whole (a `loop` alone plays
without the installation's intro), and a model written for an enemy or a token — its `spine`, a model or a reference —
also takes away that entry's local-client model (`spineLocal`, which the client would draw first) [ASSUMED] — only with
that model: a model write the browser leaves out, or whose file fails to load, leaves the local model too. The split
battle music `audio.bgm.combatAlts` (the mode's own 开战 tracks, 骑士之日 / 无畏者, fixed per round) is not something a
plugin changes: the client plays it instead of `combat` in the rounds it covers, so a plugin's `combat` is heard only
where no such track plays. Writing an
entry the installation has needs the permission `assets.override`, a new entry `assets.add`. `theme` is the allowlisted variables of §9.1, applied on this player's page only.

Writing an entry the installation has needs the permission `assets.override`, a new entry `assets.add` — the decision
the permission is: a write to a path whose entry the installation's manifest already has is an override, whatever it
writes there, so an operator the manifest has counts as one even when the write only adds a skin under
`chars[<charId>].skins` or a field the record did not have (`illust`); a new operator is an `assets.add`.

**立绘 and the skins of one operator.** `illust` is the full illustration (立绘), the picture a detail view shows. The
committed `data/assets.json` carries `illust` for 217 operators but no `skins` yet, so a plugin that writes a missing field adds it to the
entry (as any other field of an entry the installation has, it takes `assets.override`). An operator's record may also
carry several appearances under `skins`, one per key — the key `chars[<charId>].skins` is written under, and it is this
installation's own skin id where its manifest has one (e.g. `char_003_kalts@boc#6`), else a name the plugin introduces;
whatever wears a skin and the plugin have to agree on that key. A skin is a record of the same kinds the
operator's own record has — `avatar`, `avatarE2`, `portrait`, `portraitE2`, `illust` and `spine.front` / `spine.back` —,
plus `name` (1–64 characters: the skin's own name) and `group` (0–64 characters: its series), as that file writes them.
An empty `group` is allowed because an entry a plugin adds may have no series — each of the 1388 operator skins of the
official `.cache/gamedata/excel/skin_table.json` carries a non-empty `displaySkin.skinGroupName` —, so this is
room for a plugin's own new entry, not the state of the manifest.
A skin key is wider than an entry key by `@` `#` `+`, narrower by `/`, and is at most 64 characters where an entry key
takes up to 128; a key shaped like an entry key (the stem form `char_102_texas_epoque_7`) is accepted too, for an
installation that has no skin id for it [ASSUMED]. A
key is data, never a path or a URL by itself: a plugin's files are named by paths inside its folder (letters, digits, `.`
`_` `-` and spaces), and every segment of a served plugin URL is percent-encoded (`pluginFileUrl`), so a `#` in one is
`%23` and never the start of a fragment. One record takes at most 64 skins. A key outside that character set, a field a
skin has not, a text that is not 1–64 characters (0–64 for `group`), and a file a skin names that the folder lacks are
reported as the same fault of the operator's own record would be; a skin's model goes into `plugin.lock.json` like any
other. What a skin *is* —
its name, its series, the picture a picker would show, the wearing of one — is this section's business; the key's shape is
the overlay's own rule: the reader resolves every key into a path of the installation's manifest, so a key of the wrong
shape is `PLUGIN_ASSET_KEY` (§15), as an entry key of the wrong shape is. The player picker
(`public/js/ui/skins.js availableSkins`, docs/SKINS.md) lists a skin once this overlay is composed onto the manifest,
and the player wears that id with `room.skins`. The studio still does not list skins (it finds an operator, an enemy,
an interface picture … by its official name, `server/studio/targets.js`, not a skin), so a skin key is copied from the
installation's own catalogue or written in the stem form.

```json
"chars": { "char_102_texas": {
  "illust": "art/texas_illust.png",
  "skins": {
    "char_102_texas@epoque#7": { "name": "意志", "group": "时代/VII", "illust": "art/texas_epoque.png" },
    "char_102_texas_epoque_7": { "name": "意志", "avatar": "art/texas_epoque_thumb.png" }
  }
} }
```

One level down, a reference keeps the rule above: `{ "ref": "<entry key>" }` inside a skin reads the same field of that
entry's own skin of the same key (`chars[<entry key>].skins[<that key>]`), and a whole-skin reference the skin itself.
As the opening of this section says, the committed `data/assets.json` has no `skins`, so a skin's reference addresses a
path the installation's manifest does not carry yet and is `PLUGIN_REF` — it means something only once the installation's
manifest has `skins` of its own; in this version only the fields of an operator's own record can be referenced.

**Wearing a skin — docs/SKINS.md.** The overlay above is what a *server's owner* installs and what a player switches on
for themself (`scope: ["personal"]`, 设置 → 外观插件); **no room and no host is involved**, and this version has no
server-side install route at all (upstream #652 closed the one that let any client make the server download files and
rewrite the shared `data/assets.json`). What a player then picks is a `{ [charId]: skinKey }` map, keyed by the
**operator** — the container the key is written under — sent as `room.skins` (accepted in any phase: an appearance
changes nothing a battle does, so it never enters `cs`) and published to teammates in `Match.publicView().players[]`,
which is how a co-op partner's piece draws your skin. `public/js/assets.js` resolves it (`spineEntry`, `avatarUrl`,
`portraitUrl`, `illustUrl` take `opts.skin`) and falls back to the operator's own model and pictures for a skin (or a
skin's layer) that is not there, so a plugin that replaces only a model still draws a face. 设置「显示其他玩家的皮肤」
(default on) is a pure client preference: off, this browser draws every OTHER seat's piece on the operator's own model
while keeping its own player's — their screen keeps showing their skin.

**Spine models and `plugin.lock.json`.** A model's clip roles, durations, events, hit times and bounds come from the
skeleton itself: `node tools/plugin.mjs pack <dir>` parses it the way `tools/fetch-assets.mjs` parses the game's
(`tools/assets/skel.mjs`, `anim-roles.mjs`: an operator's three skill slots, an enemy's numbered skills), checks the atlas
pages against `textures`, and writes them into `plugin.lock.json` with every file's SHA-256 and size (a problem of the
overlay — a reference the manifest lacks — leaves the lock unwritten). `"anims": "auto"` or nothing — never by hand; a
lock made from another skeleton (its SHA-256) is a problem until it is packed again. The server never parses a skeleton
[ASSUMED]: it rebuilds the lock's clip data in the shape the tool writes — the known roles, every clip they play an
animation of the skeleton, at most 256 animations and 64 events, names of at most 64 characters, durations and hit
times within 600 s, the four numbers of the bounds — so nothing a hand-made lock adds reaches a browser [ASSUMED limits].

**Checked when scanned.** The registry reads a cosmetic plugin's overlay when it scans the folders (at start, when they
change, and when `data/assets.json` changes): its shape, files, references — what they copy out of the installation's
manifest at most 2 MB [ASSUMED] — and permissions, the lock — a problem keeps it out like any other — and hashes the
files that shape it (SHA-256, kept by path while a file keeps its size, mtime, inode and ctime: a rescan reads only what
changed, and a file rewritten with its old size and mtime put back — `rsync -t`, `touch -r` — is read again, its ctime
gives it away; the folders' own check looks at the same four, so such a rewrite is noticed without a request for it)
[ASSUMED: at scan, a 200 MB plugin costs about a second once, a 512 MB cosmetic pack (its class ceiling) about 2.5 s].

**The visual hash.** A set of cosmetic plugins in load order is named by
`vs = sha256(canonical({ v: 2, assets: <SHA-256 of data/assets.json>, overlays: [{ id, version, files, writes }] }))`,
`files` mapping every file that shapes a plugin's overlay — `plugin.json`, `plugin.lock.json`, the `assets` file, every
file the overlay serves [ASSUMED] — to its identity SHA-256: canonical manifest JSON without notices/theme, canonical checked `{ spine }` for a cosmetic lock, and raw bytes for the assets document and served files. Raw manifest and lock hashes remain separate for verification (§6). `writes` is the SHA-256 of the canonical JSON of the plugin's writes
as the server serves them (`writesHashOf`: the slots, the files of the plugin they name, its references, a Spine model's
clip data — never a URL): the same identity inputs and writes give the same `vs`; a changed shaping byte or a file moved to another slot gives another. Notices and personal theme values do not enter these inputs.

**Served:**

- `GET /p/<id>/<hash8>/<path>` — a file a loaded cosmetic plugin's overlay names, and nothing else of its folder: no
  `plugin.json`, lock, document or other file, no dot file, no `..`, and only the very file the scan hashed: a symbolic
  link is never served — one in the folder when it is scanned is no file of it, and one put in place of a served file
  later, or in place of a folder on its way, is refused (404) wherever it leads, another file of the folder included
  (the request `lstat`s the path and wants the real path the scan recorded — both read with the native realpath, so a
  plugins folder spelled in another case than on disk still works on macOS and Windows). `<hash8>` is the first 8 hex digits of the
  file's SHA-256 — for every file of a Spine model, of the SHA-256 of its files' SHA-256s, so the skeleton, its atlas and
  pages share one folder. At the hash of the file's bytes, while the file keeps the size, mtime, inode and ctime it was
  hashed with, the answer is `immutable` for a year; at any other hash, or for a file changed since the scan, the current
  file with `no-cache` (as for `/assets/~<hash>/…`, ASSETS.md; a changed file's ETag is its stat identity, never the
  old content hash, and the compressed-body cache keys on the inode and ctime too), and a changed file has the registry
  read the folders again. An audio file is also served **without its extension** — `/p/<id>/<hash8>/voice/s1` for `voice/s1.mp3` —, which
  is how the page fetches it (`public/js/media.js` mediaUrl: download managers such as IDM or 迅雷 pop up a dialog for
  every fetch that ends in `.mp3`, the reason 0.2.6's `/media/` route exists; with a `.mp3` and a `.ogg` of one name the
  one whose hash the URL names; a host without the route still works: the page falls back to the URL with the
  extension).
- `GET /vs/<vs16>/overlay.json` — a set: `{ visual: { v, vs, assets, overlays: [{ id, version, files, writes }] },
  writes: [{ id, ops }] }`, its composition (what `vs` hashes) and each plugin's writes in its own terms — paths of its
  folder, references, a Spine model's clip data from the lock —, never a URL and never a copy of the art manifest (a few
  KB). A browser refuses a document whose composition does not hash to the room's `vs` or whose writes do not hash to
  their part of it (`checkVisualDoc`: the room keeps the installation's art, one toast).
  `no-cache` with the body's hash as ETag [ASSUMED: a 304 costs next to nothing]; 404 for a set the server does not know
  (a set is known once a room resolved it, or the catalogue named a plugin's own; a room holds its set while it uses it,
  of the others the last 256 are kept [ASSUMED]; a document is built once however many ask).

**A room's plugins.** The room's top bar shows 「原版」 or 「插件 ×N」; it opens the 插件 panel (`public/js/ui/pluginPanel.js`):
the server's cosmetic plugins of scope `room`, with the host's switches (read-only for the other players and the
spectators, and during a match), versions, authors, sizes, 非官方 marks, 「自动」 on one switched on because another needs
it, a note for one made for other game versions (a cosmetic plugin is still usable) and the override warnings. A switch
sends `room.setPlugins { plugins: [{ id }] }` (host, before the match; like a difficulty change it un-readies the others —
not when only the 「自动」 marks change; the heavy rate-limit bucket): the server closes the set over the plugins'
`requires`, refuses conflicts, a cycle, a plugin of another class or scope, and a set over 512 MB of art or whose
references copy over 4 MB of the art manifest [ASSUMED] (`PLUGIN_UNKNOWN`, `PLUGIN_BLOCKED`, `PLUGIN_DEPENDENCY`,
`PLUGIN_CONFLICT`, `PLUGIN_LIMIT`), sorts it (`shared/plugins/order.js`: requires / optional / loadAfter / loadBefore, then priority, then
id) and the room's content becomes `{ cs, vanilla: true, vs, plugins: [{ id, version, class, hash, auto? }], warnings,
bytes }` — `cs` the vanilla one. The panel also has the host's 「全部开启」 (one `room.setPlugins` with every offered plugin
the server may switch on now; a gameplay plugin made for another app version is left out) and 「全部关闭」. The host's last
successful choice is kept in that browser (`sp.pref.roomPlugins`) and, while 「新房间自动开启上次的插件」 is on (the
default), a room the host creates with no plugins yet switches that set on by itself — one request, once per room; a
plugin the server no longer offers is left out, and an auto-matched room or one where the host was handed the role after
a migration is not touched. Every member's page fetches `/vs/<vs16>/overlay.json`, checks that its composition
hashes to the room's `vs` (`checkVisualDoc`) and composes the art itself on the manifest it loaded (`/data/assets.json`,
its `/assets/~<hash>/…` URLs; `shared/plugins/visual.js` prepareVisualDoc / layVisualOps): every plugin URL is built
from the composition's file table — `/p/<id>/<the first 8 hex digits of the file's SHA-256, or of its model's>/<path>` —,
every reference copied out of the page's own manifest, the plugins in the composition's load order, so what it draws is
exactly what `vs` names; a write that does not fit (a file the table lacks, of another kind than its field, a path
outside the containers, a model out of its folder or of the lock's shape, a reference the page's manifest lacks) is left
out and its entry keeps the installation's art. Leaving the room drops the set and falls back to the welcome's
`defaultVs` (the owner's default room set), else the vanilla art. A document that fails the
check or will not download (an attempt is given up after 30 s [ASSUMED], two retries), or a write left out, leaves the
original art there (one toast per page). Whenever the art changes under a page — the room's set arriving after its
board was drawn (a reconnect, a spectator joining a match), a personal plugin switched during a match, a set taken away —
what is already on the board follows: a piece or unit whose picture or model the manifest no longer names loads the new
one, which replaces the old in place (`render/units.js` retryAssets) — and one whose picture or model came from a plugin
alone (the installation's slot is empty: a summon, an enemy without a web model) loses it with its layer, a load still in
flight dropped —, and the backdrop mountains and the shadow sprite
follow their `ui` entries, and the music plays the screen's track again when its URLs changed. A plugin file that will
not load — an image of the interface, a picture, a Spine model (any of its files, or one the renderer cannot build; not
while the tab is hidden) or the shadow sprite of the board, a sound — makes its entry fall back to the art
beneath it, the installation's (or the room's, under a personal plugin), for the rest of the page's life [ASSUMED]; a
sound plays the installation's entry instead at once (the BGM track, the voice line of the same slot, the same sound,
the bond cue).
When a plugin of a room's set changes on the server while the room uses it (the registry read the folders again — a
served file found changed, or the folders' own signature), the host is told once (a toast; during a match, once the
room is back in its lobby) to apply the plugins again:
the panel's 「重新应用」 sends the same choice, which makes the set of the files as they are now; until then the room
keeps its set — its changed files go out under the old URLs with `no-cache`, and what will not load falls back. A plugin the
server no longer offers stays in the panel by its id, and its switch only turns it off. With no plugin the room's
content is exactly the vanilla `{ cs, vanilla: true, plugins: [] }`. A server says how many unofficial plugins it has
in `/healthz` (which every page reads at once: the build guard) and in `welcome`, as `content.plugins` — only when there
are some; the title screen's 「本服务器安装了 N 个插件」 is that count, and the catalogue is fetched only then, when
something needs it (the title's list, the 插件 panel, 设置's 外观插件, a switched-on personal plugin). So a page of a server
without plugins makes no request more than 0.2.6's but for three small modules at start (`public/js/content.js`,
`public/js/cosmetics.js` — the layers —, `public/js/ui/pluginTag.js` — the room's tag); the panel
(`public/js/ui/pluginPanel.js`) loads when it opens, what checks and composes a set (`shared/plugins/visual.js`) with
the first set, the load-order function (`shared/plugins/order.js`) with the catalogue, and the asset store
(`public/js/assets.js`) with the first match, as in 0.2.6.

**A player's plugins.** 设置 → 外观插件 lists the server's cosmetic plugins of scope `personal`, each with a switch, kept in
this browser only (`localStorage` `sp.pref.cosmetics`), never sent, never part of a battle and seen by nobody else. The
switched-on ones form a set exactly like a room's (`shared/plugins/order.js`, over what the catalogue lists of each:
`requires`, `optional`, `conflicts`, `loadAfter`, `loadBefore`, `priority` — `public/js/content.js` personalSet): a plugin
another one needs is switched on too (「自动」, its switch locked), a switch that would make a conflict or needs a plugin
the server lacks is refused with the room's message, and a choice that went bad since (the server's plugins changed)
keeps what still fits, by id, the rest marked as not in effect [ASSUMED]. Each plugin of the set is fetched as
`/vs/<vs16>/overlay.json` of its catalogue `vs`, checked and composed the same way, and laid over whatever the page draws
(the room's art too), in the set's load order (fetched side by side); one the server no longer has is skipped and stays
switched on for when it is back.

**Statistics.** A match with cosmetic plugins only plays the vanilla content (`cs`), so it counts as the original game in
the statistics overview — the owner's decision of 2026-10-13: its gameplay and numbers are unchanged, and a player's
personal cosmetics never matter; matches with plugins that change gameplay are left out by default (§11). Every stats
record names the room's visual set (`vs`, null without cosmetic plugins — a player's personal plugins are not recorded:
`public/js/ui/stats.js`). The diagnostics name the art: `content: vanilla cs=… cosmetic vs=…
plugins=id@version(hash),… personal=id,…`. BattleSpecs may carry the room's `vs` for diagnostics (§11); the sim
never reads it. A standalone replay does not restore those cosmetic files automatically.

**Limits** [ASSUMED]: 512 MB of art per set, 20 000 writes per plugin, 16 files per voice slot, 64 skins per operator's
record, 64 characters for a skin key (an entry key takes 128, §9), 1–64 characters for a skin's `name` (0–64 for its
`group`), 32 override warnings per set, 2 MB copied by references per plugin and 4 MB per set, the lock's limits above; the
plugin limits of §5 apply too.

**Start from** `plugins/_template/keel-cosmetic/` — two original CC0 files (a checkerboard PNG and a short synthesized OGG) plus installed-art references. Never put files
of the official game in a plugin.

### Operator effects (0.3.1)

An operator record can borrow official effects independently of its model:
`"fx": { "unit": "char_112_siege", "skills": { "0": "skchr_siege_3" } }`.
`unit` must be an exact extracted index unit key (no suffix stripping); `skills` maps our zero-based slot or exact skill id to an official skill id.
The slot wins [ASSUMED]. Explicit unit/skill mappings precede the existing fallback chain. Attacks, projectiles,
hits and skill start/loop/end use the existing official renderer (3D); no gameplay is inherited.
[ASSUMED] Borrowed talent visuals select only the borrower’s equipped talent indices, plus the trait; module
visuals still require that active module. A missing exact unit disables its entire skills map, including skills
present in the global table, and keeps the old resolution chain. Missing skills also fall through. A missing unit
produces one console note per view. Studio/check warn about locally absent units; malformed declarations refuse the plugin.
**Status in this tree:** the explicit mapping is not resolved yet — `notePluginUnit` is never defined and the client
keeps the ordinary fallback chain; treat `fx.unit` / `fx.skills` as declared-but-inactive until that is wired.

`setup --local` now also extracts used effects. Startup/update setup discovers official character references in
installed plugins' declared JSON (`fx.unit`, `origin.charId`, `art.ref`, `art.assets`, official-format charIds and asset
references), including characters absent from our roster. The Python extractor calls the same repository-owned JSON
reader: no plugin module is loaded. A new reference missing from `public/assets/local/fx/index.json` asks for a
re-extract, default **no**; typed yes, `--local` or `--yes` authorizes it. `--check`/`--no-local` never extract.
A declined reference set is remembered; a different set can ask again [ASSUMED]. Missing client bundles remain
unavailable; extracted files stay ignored. Discovery caps [ASSUMED]: 256 folders, 64 declared JSON files per plugin,
8 MiB per file, 24 levels and 100,000 values per document.

Since §34.28, that same discovery also drives optional **operator art** for official ids outside the shipped roster.
`setup --local` extracts base/E2 avatars and portraits and default Front/Back battle Spine models from the local game,
with no network. Startup/update asks again for missing operator art with the same opt-in rules above. Extracted art
is indexed in `data/local-assets.json` and merged into the served asset manifest before cosmetic layers: shop cards,
details, 自选 and the board can draw the imported official operator. A plugin's own art still wins. Without extraction
or matching local bundles, the plugin's own art works; otherwise missing pictures/generic board markers remain.
[ASSUMED] Existing installation slots win over extracted slots, partial extraction keeps earlier successes, and the
gap check requires base pictures/both directions plus E2 pictures when the cached official table declares E2.
Discovery requires membership in the cached official character table; a missing/unreadable table yields no ids.
[ASSUMED] Discovery and the Python planner cap each run at 256 distinct operators, sorted after deduplication and
roster exclusion. The default-yes vanilla extraction prompt does not grant art consent: setup resolves the art gate
before full extraction, and direct full `extract.py` runs require `--plugin-art` (or explicit `--only plugin-art`).
Registry checks and packing keep `assets.add`/`assets.override` classification against the original `data/assets.json`;
references use the merged manifest. One broken sprite is logged without skipping later sprites in its bundle.
This adds no plugin fields and changes no gameplay/content hashes. See [ASSETS.md](../assets/part-05-the-committed-manifest-and-the-served-manifests.md#the-committed-manifest-and-the-served-manifests)
for paths, scratch-only extraction and limits (no extra skins, illustrations or voices).

A cosmetic plugin, or a content plugin's own assets, can put this inside its `assets` object/file:

```json
{"fx": {
  "flipbooks": {"flash": {"image":"fx/sheet.png", "frames":8, "cols":4, "fps":16,
    "anchor":[0.5,0.5], "scale":1, "blend":"add", "loop":false}},
  "bind": {"char_x_my_pack_guard": {"0": {"skillStart":"flash", "hit":"flash"}}}
}}
```

Bindings select unit → zero-based skill slot or exact id → `skillStart`, `skillLoop`, `skillEnd`, `attack`, `hit`,
`projectile`. Referenced effect IDs must exist in the bundle. Units must belong to this plugin or a declared
dependency [ASSUMED]; official units cannot be overwritten. Every runtime unit/skill/prefab/texture key is namespaced as
`plugin:<plugin-id>:<local-id>`. Files and declarations are pinned by the existing visual `files`/`writes` hashes.
The browser rechecks unit ownership and prefab bodies before preparation and merge; invalid bundles contribute
nothing. The loader pins the provider/dependency owner list with the payload; binding keys cannot grant ownership.

Flipbooks use Pixi sprites on **both boards**, obey 官方特效 (off hides them), and advance in battle seconds
[ASSUMED]. Frames read left-to-right, top-to-bottom, skipping unused cells; image dimensions must divide the grid.
Defaults [ASSUMED]: anchor `[0.5,0.5]`, scale `1` (one tile wide), blend `normal`, loop `false`. Skill loops stop on
skill end/death. Other looping books stop after one cycle unless a duration is supplied. Projectile bindings use
generic projectile speed and play hit on arrival [ASSUMED: events carry no authoritative arrival time]. Without a
custom projectile, ranged hit bindings use the same estimated arrival time. Melee hit bindings use the damage event.
[ASSUMED] Ranged damage has no source id, so an estimated arrival never suppresses a damage-event spark.
Only an identified source whose hit effect draws replaces that event’s spark; other attackers and husk hit-count
events retain their normal handling. Owner/target death cancels pending arrival hits, with or without a custom projectile.

Compiled effects add `"index":"fx/index.json"`. This version-3 `fx-index` fragment contains `units`, `skills`,
`prefabs` and `textures: {"sheet":{"file":"fx/sheet.png"}}`. Prefabs are version-1 `fx-prefab` JSON under `fx/`,
following [the extracted format](../design/vfx-format.md), with this validated subset:

- Units: `kind:"char"`, skills, modes, optional startEffect/deadEffect. Skill copies match index.skills.
- Skills: uses (`keys`, role, from, optional ability/oneshot), optional mode/rootClass. Roles: start/loop/end/hit/cast.
  Mode attacks have cast/hit rows (`effects`, optional oneshot/startEvent/endEvent).
- Parent-first nodes, transforms, built-in Quad meshes or particle systems, renderer material indices, and optional
  ParticleEffect behaviour (`_isLoop`, `_maxLifetime`, `_spawnLocation`, `_delayToPlay`, `_delayToFinish`, `_rotateType`,
  `_holdByOwner`). A node may also carry one FollowMountPoint (`_mountPointType` 0-29, `_keepOriginRotation`,
  `_followScale`, `_followScaleSign`, `_scaleMultiplier`, `_pauseWhenMountPointInvalid`,
  `_onlyPauseWhenMountPointInvalid`, `_useBehaviourPause`), so a weapon glow rides the unit's live bone.
- Renderers: `billboard`, `stretch`, `horizontal` and `vertical`; optional `m_Pivot` (three particle-size units, each
  within -1,000..1,000), `m_Flip` (two 0-1 shares), `m_LengthScale` / `m_VelocityScale` / `m_CameraVelocityScale`
  (0-1,000), `m_MinParticleSize` / `m_MaxParticleSize` (0-1,000 of the viewport), `m_SortMode` (0-3),
  `m_SortingFudge` (-1,000..1,000) and `m_SortingLayer` (-100..100). A negative layer or `m_SortingOrder` draws behind
  the units.
- `atlas: true` in `assets.fx` packs the plugin's PNG set into one checked texture page when it fits 2048x2048 (the
  client combines their UVs); the lite tier decodes plugin textures at half size and halves particle emission.
- Scalar InitialModule lifetime/speed/size/color/capacity and EmissionModule rate/bursts. Built-in additive/alpha
  particle materials only. No prewarm, scripts, shader source, URLs, custom meshes, clips, subemitters or effect chains.

Unsupported components fail validation. Compiled effects remain 3D-only. All author limits are **[ASSUMED]**:
256 files/32 MiB per bundle; 1 MiB per JSON/4 MiB JSON total; 64 units; 128 effects/textures; 64 nodes, 16 systems,
1,024 particles and 32 emitters per prefab; 256 particles/system, 16 bursts/system, rate ≤256/s, lifetime ≤30s,
speed/size/simulation-speed ≤8, delays ≤30s, burst repeats 1–16 with interval 0.01–30s, numeric values within ±10,000. Textures: 8-bit RGB/RGBA PNG, dimensions ≤2,048 (no SVG/JPEG/WebP).
Flipbooks: 1–256 frames, 0.1–60 fps, anchor 0–1, scale 0.01–8, normal/add blend; 128 live custom instances,
600-second held loops. Existing renderer tier/particle caps still apply. Removing/replacing a visual set clears its effects and destroys cached flipbook base textures; destroying the player does the same.

DSL: `{"fx":{"kind":"plugin","id":"flash","at":"self","dur":0.4}}` draws an effect in the same plugin's
assets. The loader compiles this into the existing plain fx event, kind `plugin`, effect address in `extra.skill`,
anchor unit id in `extra.id`. Absent effects are visual no-ops. Cross-plugin addresses are not accepted [ASSUMED];
use cosmetic bindings. Loader/client extensions live outside the hashed shared/sim source, preserving vanilla and
old plugin content hashes. Only sets using new fields gain new data/visual hashes.

Forge `fx.silentPhases` imports to `assets.fx.silentPhases`: union with built-in silent kinds, suppressing only the
procedural phase flash; model form changes remain. Empty lists produce nothing; unknown fields remain named skips.
At most 128 identifier-like names [ASSUMED].

Review saved files in `/studio/`: **试一场 → 单干员对木桩 → 优先使用插件的新干员 → 开始对照**. Effect replays carry
actual plugin render records and hashed preview assets. **画面** switches 3d/2d; **官方特效** switches off/lite/full
(switching restarts playback). Check skill start/loop/end, attacks, moving projectiles/hits, pause/replay and removal.
Official mappings need local extraction. `/studio/console.html` stays vanilla-only: use the borrowed official
operator there as a reference. API names are in [PLUGIN-API.md](../PLUGIN-API.md).
### 9.1 Theme variables

A cosmetic plugin (and a trusted one) may set `theme.vars`, a map of custom properties to values. A flat map whose every key starts with `--` is the same declaration [ASSUMED]. A single relative JSON file may hold either shape, checked by the same validator when scanned. The permission is `theme`. The names are only the colour, time and easing tokens this installation defines on `:root` (`shared/plugins/theme.js`, from `public/css/theme.css`). A colour is `#rgb`, `#rgba`, `#rrggbb`, `#rrggbbaa`, or `rgb()` / `rgba()` / `hsl()` / `hsla()` with numbers and percentages. A time is `0–2000ms` or `0–2s`. An easing is `linear`, `ease`, `ease-in`, `ease-out`, `ease-in-out`, `step-start`, `step-end`, or `cubic-bezier()` with x in 0–1. `url(`, `var(`, `calc(`, quotes, backslashes and `; { } < >` are refused. [ASSUMED] At most 64 variables; each raw value is at most 400 characters (UTF-16 code units), checked before trimming or parsing on both server and client. The schema declares the same value bound. One bad name or value refuses the whole theme on our manifests (`PLUGIN_THEME_NAME`, `PLUGIN_THEME_VALUE`, `PLUGIN_THEME_LIMIT`, `PLUGIN_THEME_SHAPE`, `PLUGIN_THEME_URL`). `check --strict`, the registry and the studio call the same function.

The page writes the variables of the player's switched-on personal cosmetic plugins with `documentElement.style.setProperty`, in plugin-id order. [ASSUMED] The later id wins a shared token, and the 外观插件 panel names that plugin. Switching one off removes the properties at once. A room's visual set does not apply them, and they are never sent. No stylesheet is injected. [ASSUMED] Fonts, z-index, `--t`, `--bk-l`, `--bk-w`, `--sa-*`, `--tap-min` and properties that are not on `:root` are not tokens. Functions/keywords are lowercase; numbers are decimal without exponents or an explicit plus, with CSS ASCII whitespace. Cubic-bezier y values may be any finite number.

### 9.2 Announcements (公告)

Any plugin may declare `notices`: a list of `{ id, title, body, date?, i18n? }`. `id` is `/^[a-z0-9][a-z0-9-]{0,31}$/` and unique in that plugin. `date`, when present, is a valid calendar date in `YYYY-MM-DD` [ASSUMED]. `i18n` maps a valid BCP 47 language code to `{ title, body }`. This is data, not a part and not a permission. [ASSUMED] Plain text: the page renders the strings as text, so `<` and `>` stay characters and a link is not an anchor. Newlines in the body are kept. A title has no newline. Empty text is refused. [ASSUMED] Caps: 20 notices, a title of 80 characters, a body of 2000 (`PLUGIN_NOTICE_SHAPE`, `PLUGIN_NOTICE_TEXT`, `PLUGIN_NOTICE_LIMIT`, `PLUGIN_NOTICE_LANG`). One problem refuses the whole list.

[ASSUMED] Every loaded plugin's notices are shown, whether or not a room selects that plugin. They ride on `GET /plugins/index.json` (no separate route). `content.notices: true` in `/healthz` and `welcome` tells the page to fetch the catalogue even for a language-only installation; the hint is absent when there are none and never enters room content. The catalogue keeps at most 100 notices and 48 KiB of serialized notice arrays (UTF-8, including escaping, ids, dates and translations), newest first, skipping any entry that would not fit and continuing to smaller entries from other plugins. A single otherwise valid notice larger than the byte budget is omitted without suppressing other plugins. The client independently applies the same count and byte caps. The title screen and the lobby show 公告 only when there is at least one. The popup lists them newest first (a dated notice before an undated one, then plugin id, then notice id) with the plugin's name, in the player's language when that notice has a translation. A dot marks unseen ids. Seen ids are `sp.pref.notices-seen` in this browser; every access is in try/catch. [ASSUMED] Opening the popup marks every notice then on screen as seen, and the list keeps at most 400 ids. Notices never enter a content hash, a room's composition or a match. Adding the first notice and removing the last one follow the same rule. Notice-only personal cosmetics stay available for dependency resolution even though they have no visible switch and no overlay to fetch.

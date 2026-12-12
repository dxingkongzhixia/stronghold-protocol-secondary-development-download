# PLUGINS §2 — For server owners

Part of [PLUGINS.md](../PLUGINS.md)

## 2. For server owners

Put the folder into `plugins/` (the id is the folder name). `node tools/plugin.mjs list` shows what the registry found,
by class, with what this version does with each, what was skipped and why. It reads `SP_PLUGIN_SCRIPTS` the way the
server does: `sandbox` with a valid lock lists a script plugin as loaded; unset, or `trusted` with no pin, leaves it
disabled. `node tools/plugin.mjs check` checks the
folders in depth and, across those folders, duplicate ids, a second language overlay and two ui plugins that ask for
the same slot (§8, §14). The server prints the same at start (`[plugins] …`) and notices a new or changed plugin on the next
page load — no restart. A server's own plugins are git-ignored (the folder's readme and templates are tracked and ship in the
release zips), never packed into a release and never touched by an update. One unreadable
folder is skipped with its reason; it never stops the server.

What this version does with each class (a **manifest-2 folder** is `PLUGIN_LEGACY_REMOVED`; this table describes the
v2 projection Keel loads):

| Class | Carries | This version |
|---|---|---|
| `lang` | a language: UI strings, optionally game texts | **loaded** — listed in `/packs/index.json`, files served at `/packs/<id>/<file>` |
| `cosmetic` | art, models (Spine 3.8), audio (fonts and theme colours later) | **loaded** (P1a, §9) — a room's host switches it on for the room, a player for themself; the files its overlay names served at `/p/<id>/<hash8>/<path>` |
| `content` | data patches and new records: numbers, economy, modes, waves, operators, enemies | **loaded** (P1b, §10; P1c, §11) — a room's host switches it on for the room: a content set of its own, unofficial matches; the set's files served at `/cs/<cs16>/…` |
| `script` | code the battle or the match runs | **off by default** — valid lock in sandbox mode; owner pin and player consent in trusted modes (§13) |
| `ui` | an interface widget: an html page in a sandboxed frame | **loaded** (P4, §14) — a player switches it on for this browser; its frame files served at `/p/<id>/<hash8>/<path>` with a frame CSP |
| `trusted` | page or server code with full trust | **off by default** — trusted/trusted-force only; pinning, address gates and room consent (§13) |

The room's 插件 panel groups what a room may switch on into five sections — **外观音乐 / 阵营加强 / 新增策略 / 新增敌人 /
新增玩法** — by the optional `category` field (§3): `appearance`, `faction`, `strategy`, `enemy`, `gameplay`. The category is
the label the player reads; the `class` above is still what the game does with the plugin. A plugin without one is grouped
by its class (cosmetic/ui/lang → 外观音乐, everything that changes the room → 新增玩法). A plugin that adds two unrelated
kinds of content should be split into two plugins (PRTS is: `prts-kaltsit` = 新增策略, `prts-source-code` = 新增敌人).

The panel shows those five sections as **tabs**, the same subnav pattern as the admin console's 插件与内容 view
(`public/js/ui/pluginTabs.js`): one non-empty section at a time, its count on the tab, the section's rows below. The main
interface's 插件预览 dialog and the title screen's 本服务器的插件 list use the same tabs. The admin console and the plugin
store carry the same taxonomy: `/admin` shows a 插件分类 filter row and a category pill on every row (built-in plugins are
marked 内置 and cannot be uninstalled or published), and `/market/` filters by category beside its loader-class axis.

**Built-in plugins.** The project ships a few content plugins of its own, above all the 阵营加强 set
(`server/plugins/builtin.js`): one per faction, whose generated `data/builtin/faction-<faction>.json` data patch restores
that faction's self-made shop operators (the vanilla data hides them; off is the default). They are listed in
`/plugins/index.json` with `"builtin": true`, can be switched on per room by the host and obey the same content-set,
policy, unofficial-match and statistics rules as an installed plugin — but they have no folder, no files of their own, no
install/update path and no lock: they are part of the game. `plugins/config.json` `default` stays `[]`, so a server that
changes nothing is the original game; the owner may put a `faction-<faction>` id there to start rooms with it on.

**The main interface's preview.** Outside a room, a player may browse a content set of their own: the 插件预览 dialog
(on the Hub, and the classic lobby's 插件 button) stores up to 8 content-plugin ids in this browser and asks
`GET /plugins/preview?ids=<id,…>` → `{ cs }` (no-store); the page then loads `/cs/<cs>/…` exactly like a room's set, so
干员调配, the S.W.E.E.P report and the codex show those operators / enemies / bosses. Only loaded, compatible `content`
plugins of room scope are accepted (scripts/trusted never: they need a room's consent path), and the set is this
browser's only — a match always uses its room's set (or vanilla), and entering a room drops the preview
(`ui.previewCs`; the dialog is `public/js/ui/previewPlugins.js`). The choice is `sp.pref.previewPlugins`.

Nothing of a plugin folder is served except the files a `lang` manifest names, the files a loaded `cosmetic`plugin's overlay names, and the frame files of a loaded `ui` plugin (`.html`, `.js`, `.css`, `.png` under its
`entry.client`, §14) — never `plugin.json`, the lock file, a document or any other file of the folder. A ui plugin's
`/p/` responses carry a frame Content-Security-Policy; cosmetic art does not. Content-set snapshots are separate:
`/cs/<cs16>/` serves checked data/descriptors and, for native trusted sets, only the retained sim/meta/client script
entry bytes (§13). It never serves arbitrary files from plugin folders.

What rooms may use is the server owner's choice: `plugins/config.json` (optional, git-ignored) lets every room's host
choose (the default), fixes one set for every room, or keeps rooms on the original game, and limits the plugins, the
classes and the content sets running at once — §11 and `docs/DEPLOY.md`.

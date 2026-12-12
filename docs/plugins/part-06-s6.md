# PLUGINS §6 — Content identity (`cs`)

Part of [PLUGINS.md](../PLUGINS.md)

## 6. Content identity (`cs`)

Every server names the content its rooms play with a hash, **`cs`** (`shared/plugins/identity.js`):

```
cs = sha256(canonical({ v: 1, app, sim, data, plugins, settings, i18n?, rules? }))
  sim       sha256(canonical([[path, sha256], …])) of every served /sim/**.js (not nodeData.js), /shared/**.js and /data.js
  data      { <name>: sha256 } of every data/<name>.json the match or the sim reads (not assets, local-assets, local-fx, emotes, i18n/)
  plugins   [{ id, version, files }] in load order — [] for the vanilla content
  settings  { <id>: { <key>: value } } — {} for the vanilla content
  i18n      omitted for vanilla and cosmetic-only selections, so this P0 formula stays bit-identical. A content
            selection (§10) passes { <lang>: sha256 of the served i18n/<lang>.json }. index.json is not an input.
```

`canonical` is JSON with sorted keys and no white space; the bytes are the bytes served, so a browser hashes exactly
what it received (with `shared/sha256.js`, which also works where `crypto.subtle` does not — a LAN address is not a
secure context). Two machines with the same `cs` run the same battles bit for bit; any code or data change gives a new
one. The server computes it once at start (`[content] vanilla <16 hex>` in the log).

Where it shows (DESIGN §8.4): `welcome.content` `{ vanilla }`, `room.state.content` `{ cs, vanilla: true, plugins: [] }`
(the vanilla set — a room's cosmetic plugins add `vs`, `plugins`, `warnings` and `bytes` beside the same `cs`, §9),
`/healthz` `content: { vanilla, sets: 0 }`, every BattleSpec's `cs` (the sim never reads it), an optional `b.result.cs`,
and the second line of a diagnostic report (`content: vanilla cs=<64 hex>`, with ` cosmetic vs=… plugins=…` in a room
with cosmetic plugins; a room with gameplay plugins will read `MODDED cs=… plugins=id@version(hash)…`).

`GET /cs/<first 16 hex digits>/index.json` answers the content set's manifest — every code file's hash, every data
file's URL (`/data/<file>?v=<8 hex>`), hash and size — cached for good; a `cs` that is neither held by a room nor
retained in the recent-set cache is 404. `GET /plugins/index.json`
(never cached) is the catalogue: `{ version, app, api, content: { vanilla }, plugins: [entry …] }`, every plugin and
pack found by class and id, with its `status` (`loaded` / `disabled` / `planned` / `unsupported`), `unofficial`, its manifest's
public fields, size and file count — never a path on the server; a loaded cosmetic plugin that writes art adds `vs` (the visual set of
it alone, §9) and `artBytes` (the art it serves). [ASSUMED] A theme- or notices-bearing cosmetic with an empty overlay omits both, so the page does not fetch an empty document; pre-existing entries keep their shape. A loaded interface plugin adds `slots`, `entry` (a path inside the
plugin), `vs`, `frameBytes` and `frameFiles` (`{ path: sha256 }`, §14) — not `artBytes`. A plugin that declares theme variables adds `theme.vars`; a plugin that declares announcements adds `notices`. Both are omitted when absent, so a catalogue entry without them keeps its old shape. Notices are not a content-hash input (§9.2).

Cosmetic plugins and interface plugins never change `cs`: neither changes a battle, so a room whose plugins are only
of those classes plays the vanilla `cs`. Installing a ui plugin, or editing its page, does not change `cs`. Adding, editing or removing notices or personal theme values does not change `cs`, `vs` or room-facing plugin hashes. The manifest contribution is always canonical JSON with `notices` and `theme` removed, including when those keys are absent. Script descriptors always use that stripped source and identify the gameplay file snapshot instead of the notice-sensitive raw lock; owner admission still verifies the complete original bytes and lock [ASSUMED]. Visual sets use the same canonical manifest; a cosmetic lock contributes only its checked Spine metadata, since the actual shaping files are hashed separately [ASSUMED]. This normalization migrates old raw-manifest contributions even for plugins without either field; it does not preserve their pre-fix hashes. Editing a
served `/shared/**.js` does, because `cs` hashes every one of them — including `shared/plugins/ui.js`. The art a
cosmetic plugin draws, and the frame an interface plugin draws, are named by the visual hash `vs` (§9, §14).

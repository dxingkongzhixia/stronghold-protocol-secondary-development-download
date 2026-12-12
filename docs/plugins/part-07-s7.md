# PLUGINS §7 — Language packs

Part of [PLUGINS.md](../PLUGINS.md)

## 7. Language packs

A language pack is the `lang` class: `public/i18n/<code>.json` (its `_meta`), `packs/<id>/pack.json` (manifest 1) or
`plugins/<id>/plugin.json` as a manifest-3 `lang` module (`"manifest": 3`, `modules: [{ "kind": "lang" }]`) with the same
language fields and `files`. Manifest-2 folders are skipped (`PLUGIN_LEGACY_REMOVED`); both supported forms are listed in
the live server's `/packs/index.json` exactly as before (docs/PACKS.md, docs/I18N.md). `tools/plugin.mjs`
lists a lang plugin with the rest; `tools/packs.mjs` (also its static `index`, whose host could not serve a plugin's
files at `/packs/<id>/`) and `tools/i18n.mjs` keep reading the language folders and `packs/` only, as in 0.2.0. A
manifest 1 of the old planned types `assets` / `data` is still reported as not loaded: its successor is a `cosmetic` /
`content` plugin.

# PLUGINS §8 — Tools

Part of [PLUGINS.md](../PLUGINS.md)

## 8. Tools

```
node tools/plugin.mjs list [--json]                every plugin and language pack, by class, the skipped ones and why, the vanilla cs
node tools/plugin.mjs check [<dir|id> …] [--strict] the folders of plugins/ (or the ones named; a folder anywhere): manifest,
          [--json] [--lang zh|en]                  files, paths, JSON, a cosmetic plugin's overlay (its references against
                                                   this checkout's data/assets.json) — each finding with its plain words
                                                   (§15); --json for editors and agents — exit 1 on a problem, with
                                                   --strict on a warning too
node tools/plugin.mjs pack <dir|id> … [--zip]      write plugin.lock.json (every file's SHA-256 and size, each Spine model's
          [--out <file|dir>]                       clip data), then check the folder; --zip writes the folder as a zip
                                                   (default plugins/_dist/<id>-<version>.zip)
node tools/plugin.mjs new <template> <id>          a new plugin folder from a template (art, spine, voice, audio, numbers, operator, dsl, meta, mode, ui, script, theme, notices, fx, skins, bond, item, trait, offers, rules);
                                                   new templates write **manifest 3** (Keel), not manifest 2
          [--target <名字|id>] [--name …] [--dir …] optional target found by its official name; --options <json-file> for wizard options
node tools/plugin.mjs errors [--markdown] [--write] the error catalogue; --write keeps the symptom tables of the documents
node tools/plugin.mjs import-forge <dir|zip>       a Forge workshop pack → the plugins it can become (§16);
          [--out <dir>] [--id <id>] [--dry-run]     --dry-run writes nothing; --json prints the report only;
          [--json] [--no-scripts]                   --no-scripts writes no script plugin for its kits/
```

Additional commands:

```
node tools/plugin.mjs test <id>                     run the installed plugin's author tests (§13; executes local code)
node tools/plugin.mjs install <zip|https URL>       install a zip; HTTPS requires --sha256 <hex>; --force backs up an existing id
node tools/plugin.mjs catalog <file|https URL>     inspect a community catalogue (--json available)
node tools/plugin.mjs surface [--write]            the frozen API table; --write regenerates docs/PLUGIN-API.md
```

`check` of every folder in `plugins/`, or of more than one named folder, also applies the registry's cross-plugin rules:
a duplicate id, a second overlay of one language (the message names the plugin folder that won; the first in sorted
order), and two ui plugins that ask for the same slot (`PLUGIN_UI_SLOT_SHARED`, a warning — the match shows tabs).
Named folders are sorted by folder name before those rules, the same order `readDirSorted` uses when the registry
reads `plugins/`. A folder that order keeps stays kept: a later scan does not add a second duplicate that names it
as the loser. Checking one named folder does not scan the others. A losing overlay's own folder line says
`(skipped)` and names the winner; JSON marks it `status: skipped`, `loadable: false` and supplies the reason in
`skipped`, without counting the cross-plugin problem twice. `list` and `check` call the same trust gate as the
server (`SP_PLUGIN_SCRIPTS`): sandbox with a valid lock says `(loaded)`; disabled execution or an invalid lock
says `(disabled)`.

`--root <dir>` points it at another checkout or an unpacked release. Full and lite releases ship this CLI, its
runtime dependencies, schemas, templates, author documentation and `test/helpers/battleHarness.js`. The harness
imports only shipped server/shared modules. SES and Acorn are production dependencies; packaging runs
`npm ci --omit=dev`, whose postinstall writes `public/vendor/ses.umd.js` and `public/vendor/acorn.mjs` before zipping.
Plugin-specific `golden` / `simcheck` commands and `--plugins` for the balance tools are not implemented.

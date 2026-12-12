# DATA.md — generated game data (`data/*.json`)

<!-- doc: role=reference status=current -->

The season tables and `config.json` in `data/` are produced by **`node tools/build-data.mjs`** (task F1) from the
official zh_CN client data ([Kengxxiao/ArknightsGameData](https://github.com/Kengxxiao/ArknightsGameData)) joined
with `docs/research/*.json`. Do not edit them by hand — change the build script and rebuild.
`data/i18n/en.json` (the official English texts of these files by record id and field) is written by
`node tools/build-i18n.mjs` — rerun it after a build that changes a text (docs/I18N.md §2; `test/tools/i18n-data.test.js`
fails while it is stale).
Other producers: `data/assets.json` by `tools/fetch-assets.mjs`; `data/i18n/` by `node tools/build-i18n.mjs`;
`data/emotes.json` by `tools/build-emotes.mjs`; `data/tuning.json` is hand-maintained; `data/local-assets.committed.json`
by `tools/local-extract/committed-manifest.mjs`. `data/assets.json` keeps the current file rather than drop entries whose
downloads failed on this machine unless `--allow-shrink` (or `--prune`) is passed (docs/ASSETS.md, DESIGN §21.25).

> **Navigation.** §0 Conventions · §1 `config.json` · §2 `chess.json` · §3 `bonds.json` · §4 `garrisons.json` · §5 `items.json` · §6 `bands.json` · §7 `effects.json` · §8 `choices.json` · §9 `enemies.json` · §10 `factions.json` · §11 `waves.json` · §12 `stages.json` · §13 `bosses.json` · §14 `tokens.json` · §15 Anomalies · §16 Counts · §17 Integrity guarantees · §18 `backups.json` (补位 / 自选).
> See also [`docs/SIM.md`](SIM.md) (the engine that reads this data), [`docs/META.md`](META.md) (the match engine), [`docs/QUERY-INDEX.md`](QUERY-INDEX.md) (lookup).

```
node tools/build-data.mjs              # build (downloads missing official files into .cache/gamedata/)
node tools/build-data.mjs --offline    # never download; fail if a cached file is missing
node tools/build-data.mjs --refresh    # re-download every official file; fail if any download fails
node tools/build-data.mjs --no-research --out /tmp/x   # research-free build (fallback defaults), other dir
node tools/build-data.mjs --cache <dir> --report <file> # other cache dir / report file (tests, CI)
node tools/build-data.mjs --force      # write data/ even when integrity checks fail (debugging only)
node --test test/data/data.test.js          # integrity tests (+ raw-data cross-check and rebuild check when .cache/gamedata exists)
```
Unknown options or a missing option value are errors (exit code 2); `--refresh` and `--offline` are exclusive.

- **Cache.** Official files live under `.cache/gamedata/<repo path>` (`excel/activity_table.json`,
  `levels/enemydata/enemy_database.json`, `levels/activities/act1autochess/level_*.json`, …) and are fetched from
  `https://raw.githubusercontent.com/Kengxxiao/ArknightsGameData/master/zh_CN/gamedata/<path>` when missing.
  Downloads are validated (must parse as JSON) and written atomically. With `--refresh`, a download that still fails
  after four attempts aborts the build (exit code 1), even if an older cached file exists. Generated files and the
  previous report remain untouched, including with `--force`; successfully downloaded cache entries are not rolled
  back. Retry `--refresh` to complete the refresh; cached files are not verified to share an upstream revision.
- **Default build provenance (recorded 2026-12-12).** No single public upstream snapshot reproduces the committed
  default (`act2autochess`) data: after 2026-11-01 the mirror no longer carries `act2autochess` in
  `activity_table.json`, while the older season snapshot lacks the characters added on 2026-10-29. The cache that
  reproduces `data/` byte-for-byte is therefore a **mix**:
  - `excel/activity_table.json` **and** the `levels/activities/act1autochess/*` files from `fe7d8d05ed`
    (2026-10-24, Data 26-10-22; the season was still in the table);
  - **every other table** from `08ba2aea0e` (2026-11-01, Data 26-10-29; adds `char_4244_tocka` /
    `char_4246_dminon` / `char_4247_oxi` and the 10-29 stats/mods).
  To restore it: run `node tools/build-data.mjs` once with
  `SP_GAMEDATA_BASE=https://gh-proxy.com/https://raw.githubusercontent.com/Kengxxiao/ArknightsGameData/08ba2aea0e/zh_CN/gamedata/`
  (fetch/build stops at the missing `act2autochess`), overwrite `activity_table.json` from `fe7d8d05ed`, then run
  once with the `fe7d8d05ed` base to fetch the missing `act1autochess` level files, and finally `--offline`. `.cache/`
  is git-ignored: without it `test/data/data.test.js` skips only its byte-for-byte rebuild check (the raw-data
  cross-checks still run). The 2026-12-12 rebuild moved `chess` / `enemies` / `bosses` / `tokens` / `backups` to the
  10-29 values and reordered `diy.officialPool` (the current `naturalCmp` sorts numerically); the `diy` / `roster`
  golden corpora were regenerated in a separate commit.
- **Report.** A run that reaches integrity validation writes `.cache/build-data-report.json` (counts, byte sizes, warnings (each once), errors, `written`).
  Integrity errors (see §17) make the exit code 1 **and leave the previous output untouched** (unless `--force`);
  warnings never do. Each output file is written atomically (temp file + rename).
- **Determinism.** Same inputs ⇒ byte-identical outputs (stable key order, no timestamps, no randomness).
- **Size.** ≈3.7 MB total (limit 6 MB; `chess.json` ≈1.69 MB with the loadout choices, `backups.json` ≈0.17 MB), compact JSON (no indentation).
- **Plugin compositions (0.3.0-dev).** Generated files stay official and unchanged. P1b applies patches and compact records to immutable in-memory copies (PLUGINS.md §10); `shared/plugins/validate.js` checks their references without the official quantity assertions. New modes inherit an official base; mode-level economy, DP, timers and other global keys override those defaults. Plugin translations retain the existing i18n overlay format and receive source hashes (`_h`) from the final merged records. A content selection's `cs` also includes the sha256 of each served `i18n/<lang>.json`; the vanilla P0 hash still excludes `data/i18n/`.
- **Derived paths.** `stages.json groundPaths*` come from `server/sim/groundPaths.js`, using the sim's own `server/sim/grid.js` pathing: a change there
  needs a rebuild (the offline-rebuild test catches a stale `data/`).

## 分册 / Parts

> 本页保留导言与文档地图；正文按原编号分册，引用仍写作 `DATA §N`。

| 章节 | 文件 |
|---|---|
| §0 | [part-01-s0.md](data/part-01-s0.md) |
| §1 | [part-02-s1.md](data/part-02-s1.md) |
| §2 | [part-03-s2.md](data/part-03-s2.md) |
| §3 | [part-04-s3.md](data/part-04-s3.md) |
| §4 | [part-05-s4.md](data/part-05-s4.md) |
| §5 | [part-06-s5.md](data/part-06-s5.md) |
| §6 | [part-07-s6.md](data/part-07-s6.md) |
| §7 | [part-08-s7.md](data/part-08-s7.md) |
| §8 | [part-09-s8.md](data/part-09-s8.md) |
| §9 | [part-10-s9.md](data/part-10-s9.md) |
| §10 | [part-11-s10.md](data/part-11-s10.md) |
| §11 | [part-12-s11.md](data/part-12-s11.md) |
| §12 | [part-13-s12.md](data/part-13-s12.md) |
| §13 | [part-14-s13.md](data/part-14-s13.md) |
| §14 | [part-15-s14.md](data/part-15-s14.md) |
| §15 | [part-16-s15.md](data/part-16-s15.md) |
| §16 | [part-17-s16.md](data/part-17-s16.md) |
| §17 | [part-18-s17.md](data/part-18-s17.md) |
| §18 | [part-19-s18.md](data/part-19-s18.md) |

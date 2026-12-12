# DATA §17 — Integrity guarantees (checked by the builder and `test/data/data.test.js`)

Part of [DATA.md](../DATA.md)

## 17. Integrity guarantees (checked by the builder and `test/data/data.test.js`)

The reusable reference pass is `shared/plugins/validate.js validateReferences`; `tools/build-data.mjs validateAll` currently asserts only bonds=23, bands=40 and visible=112 — the other counts in §16 are **not** all pinned by it, so a drift in them is not automatically a red build. P1b `validateData` additionally checks the shape and behavior references of merged plugin data.

Every PRESET chess is its own backup and the stand-in builder gives it back field for field (§18); the **55** NORMAL chess
that have a backup (both forms) compose into their stand-in with an unlocked backup skill and, on the elite form, its
module at that level — the other 20 CUSTOM_BASE records have no backup and are skipped;
every DIY prototype pick has a form for both slot statuses and its locked skill / module there; every owned pick has
both slot forms with its three skills, every module of the character at the elite's stage and a `tokens` variant per
summon; derived DIY bonds exist; an owned pick's summon is a `backups.json` record, while an official-DIY pick of a custom
shop operator folds its per-form variants into that operator's single `tokens.json` record (no id appears in both files —
the `officialPool` forms use the tokens.json record, §14/§18; the builder currently checks backups→tokens one way only, so
the reverse direction is a test/audit item); (`test/data/backups.test.js` also re-derives the
backup fields, the stand-in numbers, the owned pool and the faction ids from the raw tables).
Chess bonds/garrisons/tokens/base/golden ids resolve; talent tokens are in `chess.tokens`; every non-DIY chess has
`skills[]` with exactly one default equal to `skill` (and every skill token listed in `chess.tokens`); golden module
choices are consistent (one default iff `module.active`, base fields present; composing the default reproduces the
record); token variants carry `bySkill` / `byModule` for exactly the other owner choices; bond members exist and
carry the bond; items/bands/bonds reference existing effects; wave spawn keys and branch keys resolve in
`enemies.json`, route indices exist; every mode round has a template (or boss templates) present in `waves.json`;
stages are 19 × 21 with known glyphs and contiguous helper paths; bosses/factions/tokens/choice pools resolve; token
variants carry `sources`; enemies have `maxHp`/`bat` > 0, `aspd`/`moveSpeed`/`lpr` ≥ 0 and `rangeRadius` ≥ 0 (0 for
MELEE); no non-finite numbers; total size < 6 MB. `test/data/data.test.js` additionally re-derives every chess/enemy stat
from the raw official tables (incl. the float32 `attrPower`) and rebuilds offline to prove `data/` is not stale (both
skipped without the cache); faction entries carry no `k` copies and share one movement class; every device's
`active` = `!hidden`; the helper lanes of act1 m02 / m04 / act2 m02 are the official ones (research 08 §3.2).
`test/match/waves-official.test.js` checks the generator against 429 official entry × round compositions
(`test/fixtures/official-waves.json`); with the cache, `test/match/waves-crosscheck.test.js` re-implements the client
generator and preview zones on the raw level files for every mode × round × template (leader and hidden rounds
included) × allowed entry, and `test/sim/pathing-crosscheck.test.js` re-implements the client SPFA + smoothing over the
whole map for every walkable tile of the normal / 联防 / boss fields of the 8 stages (extended by the road-over-floor
preference; against the pure official algorithm: identical route lengths, never more non-blockable tiles crossed).

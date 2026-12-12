# PLUGINS §10 — Data plugins (P1b)

Part of [PLUGINS.md](../PLUGINS.md)

## 10. Data plugins (P1b)

A `content` plugin is now `loaded`: the registry snapshots its declared JSON; `buildContentSet` applies the selected
plugins in dependency order and validates the **whole merged data**. No third-party code is imported or evaluated.
Room selection, worker isolation and HTTP/client switching are §11 (P1c). Start with `plugins/_template/keel-content/`, copied
to `plugins/data-demo/`. Rename its record namespaces too when renaming that folder.

### Rule switches

Since 0.3.1, a content plugin can carry only `rules`, with no data files or permissions:

```json
{ "manifest": 2, "id": "prep-rules", "name": "Prep rules", "version": "1.0.0",
  "app": ">=0.3.1 <0.4.0", "api": 1, "class": "content", "scope": ["room"],
  "rules": { "prepLoadout": "prep", "unequip": "allow" } }
```

`shared/plugins/rules.js` owns the closed table (`RULE_SWITCHES`); the manifest validator, composition, match,
sim and client share its helpers. The editor schema mirrors that table and a test checks it. Only declared
switches enter `index.rules`, the room summary and the content hash, including an explicitly selected default.
An absent key adds nothing; [ASSUMED] an empty object is treated as absent. Unknown switches/options or a
non-gameplay class declaring rules fail with `PLUGIN_RULES`. [ASSUMED] script and trusted plugins may declare the
same rules as content plugins; their existing execution gates still apply. Conflicting declared options fail
composition with `PLUGIN_RULE_CONFLICT`, naming the switch and both plugins; repeating the same option is fine.
Rooms display active non-default rules in words in their plugin tag (the panel / HUD text is not wired yet). A client
cannot enable one. The match host takes rules from the verified content set, overriding any per-match options.

> **Wiring status in this tree:** the table and validation are implemented, but only part of the gameplay is wired.
> `shopBias` (`bondBias`) is ignored by the production item roll (`economy.js _rollItemSlot` passes no bias);
> `morphPairing` (`plus`) has no player-equip slot implementation (`morphSlotPolicy` exists for the bot/studio); `unequip` has no `g.unequip` protocol message or
> intent; `prepLoadout` accepts the PREP loadout but its summon-card reconciliation (`_reconcileTokensFor`) is missing.
> Until these are finished, treat the switches as declaration/validation features, not promises.

| Switch | Default | Other option and effect |
| --- | --- | --- |
| `shopBias` | `official` | `bondBias`: shop item candidates prefer `giveBondId` in this player's active bonds, after the stock gate. The tier still follows chess-tier shares. No matching available item in that tier falls back to the official candidates of that tier. Rolling grants nothing. No core-bond priority, Knight discipline bias, or `giveBondBiasOnly` interpretation. |
| `prepLoadout` | `locked` | `prep`: existing `room.loadout { entries, ops? }` also works during PREP before this seat is ready. Each submission overlays only named operators. Named defaults reset them; omitted operators retain their choices. INFO_CHECK remains a full replacement independent of ready. The prep HUD opens 干员调配 and closes it on ready or phase exit. [ASSUMED] `ops` uses the same merge semantics. |
| `morphPairing` | `official` | `plus`: a morph (`canGiveBond`) is required; only the leftmost other item with a valid `giveBondId` grants a bond. The morph takes no equipment slot, at most one morph per operator; two ordinary slots remain. Replacing an item never destroys the morph. The same helper drives prep/effects, combat and client bond displays. |
| `unequip` | `official` | `allow`: `g.unequip { itemUid }` moves an equipped item into the rightmost free hand slot, else a free temporary slot. Both full: atomic `HAND_FULL`, retaining the original equipment order. Same uid and stock, no content hook; bots never unequip. |

The workshop defines both halves of morphPairing precisely, so the slot policy is implemented too. [ASSUMED]
requesting the morph as a replacement falls back to the leftmost occupying item; a second morph returns BAD_TARGET.
[ASSUMED] unequip follows the other prep intents' ready lock and considers only the five visible temporary slots;
hidden overflow is not free space. Ordinary recycling returns every equipped item and needs no slot-cap check here.
Official policy is a frozen singleton with the original slot arithmetic. BattleSpec includes `morphPairing: "plus"`
only for this option, for normal, shared, boss and rehearsal battles.

After a validated prep loadout change, affected owners' summon cards are reconciled against their selected
skill/module stock across board, hand and temp, then the player is recomputed (including owner-range checks).
[ASSUMED] Keep valid deployed cards in board reading order before hand/temp index order, remove obsolete/excess
copies, and grant missing stock through the ordinary hand/overflow queue. Removed temp cards lose their deadlines.
No-op submissions and unaffected owners do not replenish spent stock; invalid submissions change nothing.

Rule-less hash inputs, plugin file hashes and vanilla data bytes are unchanged, and no golden scenario moves.
The build's `cs` still hashes all served shared/sim source bytes (§6), so this engine update changes that code hash;
it does not freeze or exempt changed code from identity verification.

**Patches** (`shared/plugins/patch.js`): a manifest `data` file is `{ "patch": 1, "ops": [...] }`.
Each operation names `file` (without `.json`), optional record `id`, and `path` (array of keys/indexes):

| op | meaning |
|---|---|
| `set` | replace an existing field with `value` of the same type. `null` is its own type: it may be written only onto a field that is already `null`. Washing a number through `null` into an object is `PLUGIN_PATCH_TYPE` and returns the original data |
| `merge` | recursively merge an object into an existing object; arrays replace whole arrays |
| `add` | add a new namespaced record with `id` and object `value`; `config` uses `path: ["modes"]` |
| `append` | append the elements of array `value` to an existing array |
| `remove` | remove array values equal to `match`; it never deletes a record or an object field |

Unknown operations, absent paths, wrong types, unsafe keys (`__proto__`, `constructor`, `prototype`), missing settings,
record deletion and invalid new ids produce structured `{ code: 'PLUGIN_*', path, message }` problems. A failing patch
returns the original input, never a partial application. `applyPatches(data, ops, { pluginId?, settings? })` is pure.
`{ "$setting": "name" }` in patch values resolves against normalized manifest settings. Out-of-range settings use the
default; only declared settings enter `cs`. Repeated writes in different plugins are reported as warnings; later writes
win. To change another plugin's records, declare its id in `requires` (a load-order hint alone is insufficient).

Records sometimes keep a convenience copy of a blackboard: `bonds[id].bb` is used by presentation, while battle
handlers may read `bonds[id].buffs[n].bb`. Change both when changing that number; the template demonstrates it. Likewise,
changing a default skill requires keeping `skill` equal to its `skills[]` entry. Validation catches inconsistent skills.

**Compact operators** (`operators` manifest files; `schemas/records.schema.json`): one object or an array, with `op: 1`,
`charId`, `name`, `profession`, `subProfessionId`, `position`, `rarity`, `as`, `forms.normal`, `forms.elite` and `skills`.
Each form supplies `stats` and `rangeGrid`; optional form `skills`, `trait` and `talents` override the shared ones.
A MELEE form may set `placeOnRanged: true` [ASSUMED] (no official plugin source; the Simplified trait line still places when the flag is absent). The expander copies only that boolean onto the shop chess and the 自选 form. A RANGED form's flag, and any value other than `true`, is ignored.
`skills` has exactly one `default: true`, and each skill supplies `skillId`; the expander fills index, SP, trigger,
blackboards and display fields. `as: "chess"` needs `chess: { tier, bonds, price?, garrisonIds?, sellPrice?, identifier?,
shopSortId? }`: normal/elite ids, prices, sell values and merge counts come from that tier's economy, and statuses
from `economy.chessStatus`. `price` and `garrisonIds` are one value for both pieces or `{ normal, golden }` (an official
pair's garrisons are `garrison_N_a` / `garrison_N_b`); `sellPrice` is one value. `as: "diy"` creates
`backups.units`, every existing DIY slot status, `diy.ownedPool` and `diy.operators`; `"both"` does both. The expander
adds shop chess to their bonds' member lists. An existing record must be changed with patches.

Behavior is `kit: "generic"`, `{ "ref": "<official kit key or file stem>" }`,
`{ "spec": <JSON SkillSpec or JSON file path> }`, or `{ "dsl": <DSL spec> }`. Files are JSON, including transitive spec files. `art: { ref: charId }`
references an installed character id (`^[A-Za-z0-9_-]+$`, the same pattern as `art.assets`); a path or URL is
`PLUGIN_RECORD_ART`. It carries no art file. `talentMods` supplies permanent numeric mods with a
JSON SkillSpec. Per-skill `skillSpec` overrides the operator's spec for that selection.

`kitOf` resolves extensions → `raw.dsl` → `raw.skillSpec` → `raw.kitRef` → official kit → generic. When the record
carries `dsl`, `kitOf` calls `compileDsl`. The builder stamps `pluginId` on that record; the author's spec is not
rewritten, and a written `pluginId` must match the host (`PLUGIN_DSL_PLUGIN_ID`). Using DSL needs the `dsl`
permission. A bad spec refuses the whole content set. Explicit test kits still take precedence. `talentMods` go with
a JSON SkillSpec or with `kit.dsl`. A record that carries both
`kit.ref` / `kitRef` and `talentMods` is `PLUGIN_SKILL_SPEC` at expansion and again in `validateData`; the schema file
still allows the pair, and the runtime rejects it. File stems resolve only against the official registry, never an
import path. A referenced kit's numbers come from the new record. Keep official skill ids to use its named alternate
skills; a one-skill DIY clone can reuse a chess kit's default skill [ASSUMED]. A one-skill DSL kit uses the same
`bindDefaultSkill` helper, so a 自选 piece and a 补位 stand-in take that default spec as `skills[id]`
(`skillSource: 'skills'`). A shop chess keeps `kit.skill`. Multi-skill clones are not auto-bound. `extensions.js` stays empty for vanilla; P3a registers
scripts through it (§13); `dsl/compile.js` is P2's compiler (§12) and data plugins use it (§12). A plugin operator whose id
starts with `char_x_` and whose chess and backup records have neither `potDown` nor a talent `potBelow` accepts only
the default potential 6. Official operators, including `char_616_pithst`, are unchanged. 调配 and 自选 omit its potential control; 练度 remains available. Sync drops a stored non-default potential
and the server rejects a raw client message.

The JSON SkillSpec allowlist is SIM §7.3 without callbacks: kind, deployment activation, duration/ammo/SP/charges,
trigger, heal, mods, flags, targeting and attack (including chain/heal/onHitStatus). Unknown fields, functions, wrong
types and unknown mod/flag names fail. Work bounds [ASSUMED]: attack/chain/target/ammo/charge counts ≤ 100, a range at
most 1024 integer offsets within ±64. No JavaScript string is executable.

**Other records**: a manifest `data` file may instead be `{ "records": 1, "entries": [...] }`. Each entry is
`{ file, id, base?, set? }` or `{ file, id, value }`; `base` clones an existing record before applying `set`.
Supported files: enemies, waves, stages, modes, items, bands, garrisons, effects, tokens, choices and bonds (0.3.1). The dedicated
`enemies`, `stages` and `modes` files use the same shape with `file` supplied by their manifest part.

- Enemies can use `special: "<official enemy key>"` to reuse that enemy's data and kit. It is a specific enemy, not an
  entire faction category: those categories contain many different behaviors. Changes still use the concrete record's
  stats/blackboards. Waves supply routes and spawns; the expander fills empty branches, overrides and device lists.
- Bands and inherited items require an official `base` or `value.effectRef`; the result retains `effectRef` and the concrete
  record's copied/overridden buffs. Battle item identity checks and prep dispatch recognize it. A compact item is a
  single non-merging record [ASSUMED]; paired equipment uses the complete records described below.
- Garrisons reuse an existing `effectKey`; effects reuse existing buff handlers. Choices use
  `{ file: "choices", id: "effect_x_data_demo_card", kind: "tactic" | "bounty", base: <card effectId>, set?, effect? }`:
  the new card and its cloned effect are added together. New bond behavior uses prep DSL, member DSL talents (§12), or a script plugin (§13).
- Bonds use `{ file: "bonds", id: "bond_x_<namespace>_<local>", value: { name, desc, thresholds,
  countMode, isCore?, identifier?, bondOrder?, iconId? } }`. `thresholds` is an ascending list of 1–16 positive
  integers, each at most 100 [ASSUMED]. `countMode` is `BOARD`, `BOARD_AND_DECK`, or `BOARD_ALL_CHESS`
  (elite pieces, including duplicates). Members come from chess `bonds`, including patches to official pieces;
  composition rebuilds `members` and `visibleMembers`. Defaults [ASSUMED]: extra/REGULAR, order and identifier 10000, icon by id; `isCore: true` defaults to SEASON. Layers use the existing persistent state and caps. Strip,
  popup, shop and bots read the same records. Icons use cosmetic `art.bonds[<bondId>]`.
  No behavior follows from a name or description [ASSUMED]: prep `dsl` files can guard funds/layers/gainItem with
  `if: { bondActive: "<id>" }`; members may use `kit.dsl.talents` with the same condition, or sandbox kits.
- Complete item records may omit a base when their `buffs` use existing item handler pairs (`key` and `bbStr.key`).
  They retain explicit `baseId`, `goldenId`, `isGolden`, `upgradeNum`, `upgradeChessId`, `mergeable`, tier, price and
  shop flags, so normal/advanced equipment can merge. Inherited compact items keep their earlier single-item rule.
  Effects and token references must resolve; unknown behavior keys are refused. Complete records are validated by
  `server/plugins/gameplayRecords.js` before ordinary content validation; the legacy shared schema is unchanged.
- Compact operator forms can also carry `tags` and `tokens` (at most 64 strings [ASSUMED], token ids must exist).
  DIY references receive a separate token id and per-status backups variants; a unique authored status variant wins,
  then, only when no status variant matches, the variant keyed by the form's chess id (normal/elite). An ambiguous
  status match or missing chess variant uses the complete token base with a skill source [ASSUMED]. Token records
  alone do not summon anything: the operator kit or placement mechanics must use them.
- A mode requires an official `base`; nested objects inherit field by field and arrays replace whole arrays.
  The base's choice schedule is copied. Changes to that schedule can then be patched explicitly. `GameData` overlays
  mode-level economy, DP, timers and other global configuration keys; omitted values retain the official defaults.
  Explicit mode chess purchase/sale prices override record prices. A room picks a mode with `room.setMode` (§11).
- New or changed stages get ground paths from the same `Grid` helper as build-data (`server/sim/groundPaths.js`), with and
  without active devices; deployment lists are derived too. The board stays 19×21. A base stage is the easiest start.
  A plugin that changes only a wave's `routes` or `extraRoutes` recomputes `groundPaths` for stages listed on modes
  whose round `template` or `bossTemplates` name those waves, from every current route, and keeps that stage's
  `deployTiles`. [ASSUMED] bots then read the new paths; deployment lists stay the stage's own.

**Boss centre column warning (#659 / #660).** Official stage levels
(`levels/activities/act1autochess/level_act1autochess_m01…m07.json` and
`act2autochess/level_act2autochess_m01…m04.json`, `mapData.tiles[].buildableType`) have `NONE` at boss-field
column 10, rows 1–5. Deployable halves occupy columns 3–9 and 11–17; the centre is the leader / teleport lane.
Both prep boards' column 10 maps to field column 10 (left: 10; right: 20 − 10). Making it deployable lets two
players place a unit on the same field tile; battle deploys only the first. Registry scans, `plugin.mjs check`, and
Studio validation report `PLUGIN_BOSS_CENTRE_DEPLOYABLE`, naming the stage and affected **field row indices**,
when a non-solo mode with Final Assault or Hidden Core uses such a stage. The complete content-set check also
catches stages supplied by dependencies. Folder checks use default settings; dependency-only paths need that
complete check. [ASSUMED] Warn for effective `buildable` ALL / MELEE / RANGED even under removable blockers,
and for active deployment platforms on the centre column. Set those tiles to `NONE` and move the platforms.
Per the maintainer's decision of 2026-10-17 this is only a warning: no placement, mirroring, or battle rule changes.
Ordinary `check` succeeds; `check --strict` fails on this warning as on any other warning. Official maps produce none.

New record ids are ≤64 ASCII letters/digits/`_`/`-`. The plugin id replaces `-` with `_` inside records. Prefixes:
`chess_x_<plugin>_<name>_a/_b`, `char_x_…`, `skx_…`, `enemy_x_…`, `mode_x_…`, `stage_x_…`, `wave_x_…`,
`item_x_…`, `band_x_…`, `garrison_x_…`, `effect_x_…`, `token_x_…` [ASSUMED prefix choices]. Two selected plugins whose
namespaces collide are refused at composition with `PLUGIN_RECORD_ID`: `data` cannot sit beside `data-demo` (both
prefix `data_`), and `ab-cd` collides with `ab_cd`. `ab` does not collide with `abc`. A plugin folder scanned alone is
not refused. Whole-map writes cannot bypass record namespaces or remove existing records. The shared validator checks
shapes, finite numbers, references, paired forms, the default skill, official kit/effect refs, wave routes and mode
references. One wave, and each phase of a branch, may have at most 64 spawn rows, each an integer count from 1 to 600,
summing to at most 600. Enemy `times` keys (and keys ending in `times`, including wave overrides) stay at or below 100.
`bb.count` of 列装 (`global_special_choice_gain_equip`) and bond-chess (`single_special_choice_gain_bond_chess`) stays
at or below 32. With the official tables as `vanilla`, every numeric blackboard value, and the loop fields enemy
`sp.maxSp` / `sp.initSp` / `sp.increment` and skill `spCost` / `initSp` / `maxChargeTime` / `increment`, must also
satisfy `|v| ≤ max(10 × official absolute maximum of that key, 64)` (`PLUGIN_DATA_BOUND`). A key official data never
has uses 64. Blackboard `ammo` and `charge` use that blackboard rule. The battle clamps the same spawn, enemy-times
and card-grant loops, and the loops fed by the systematic cap (operator `times` / `attack@times`, band and 维多利亚
`count`, 黑云 ammo, 狱警 pierce). [ASSUMED] the factor 10 and the floor 64 sit above the measured official maxima
(`times` 12, `attack@times` 5, `count` 20, enemy `sp.maxSp` 55) and far below ±1e9. Durations are not given an engine
loop cap; a blackboard `duration` is still subject to `PLUGIN_DATA_BOUND`. Some `count` reads are one addition
(`addLayers`, a single coin multiply) and bond layers still stop at 999; band grants and 维多利亚 hammers do iterate
`count` and use the systematic cap, not 32. `jsonProblems` still allows a number whose absolute value is 1e9.
Official counts, official trigger deviations and source-specific rules stay in
build-data; its original data is unchanged. `node tools/records-schema.mjs` rewrites `schemas/records.schema.json`
from the runtime schema (an optional output path overrides that file).

Counts read from skill, talent or trait text go through `textCount` (`shared/plugins/textNumber.js`). The result is
finite and at most `max(10 × the official maximum of that phrase, 64)`, or 64 when vanilla text never matches it.
A matched run that is not finite clamps to the cap. Official phrases do not change: every scanned maximum is at most
15, so the cold floor of 64 does not move them either. Percents and durations use `textFinite` and are not forced
down to a count cap (`持续120秒` stays 120). `parseN` and `textNum` are `textFinite`. The phrase table is DESIGN §32.5.

A subtract loop whose interval, period or per-step cost comes from plugin data uses `stepOf`. A positive value at or
above the official minimum of that key is unchanged, including official `interval` 0.03 and `atk_interval` 0.025,
both shorter than one tick. [ASSUMED] Raising those to one tick would change vanilla combat. `battle.every` already
clamps its scheduler to one tick. A smaller positive step is raised to `max(one tick, official minimum / 10)`.
Without the table, only a step below a tenth of a tick is raised. The same loop also stops after 8 iterations in
one call. A burst that is not one tick of time uses `burstLimit` (the systematic cap of the official iteration
count), not 8. 娜斯提's skill-end catch-up stops at 80 even when `duration` is 1e9. `duration` is not a skill field
cap. Validation rejects a positive step key below the official minimum / 10 with `PLUGIN_DATA_BOUND` (`低于最小步长`).
[ASSUMED] The step keys are names ending in `interval` or `period`, names ending in `cost`, and `coin_cnt`.

Every content set carries `bounds` (`v: 1`) computed from the vanilla tables. A selection with plugins also serves
`bounds/official.json`. That file is not part of `cs`. The page loads it with the set's data files, checked by its
bytes, and the battle runner installs it; the room's match host installs the same object — so a modded battle runs with
the same caps in the page and on the server. A set without the snapshot runs on the floor of 64 and never scans its own
data. [ASSUMED] Direct `new Battle` still skips validation. The numbers of `factions` the wave generator reads
(`generation`, each type's `count` and `weight`, each entry's `weight`) follow the same rule; the replaced-enemy counts
also stay within 50, the generator's own clamp. The round-type schedule stops at 256. The full loop list, the floors
that were left as they were, and the other residuals are DESIGN §32.5.

Author-facing `PLUGIN_DATA_BOUND` text stays Chinese and is not a player string. `officialBounds.js` is marked
`i18n-ignore-file`. The `联防` diagnostic in `validate.js` keeps its line ignore. The shared error catalogue
(`shared/plugins/errors.js`, §15) explains these codes and supplies fixes to the CLI and studio.

**Languages.** Manifest `sourceLang` describes the record texts (default `zh`). `i18n: { "en": "i18n/en.json" }` uses
the existing `{ version: 1, lang, files: { table: { id: overlay } } }` format. String leaves must target existing strings.
The builder computes `_h` against the final source text and retains valid unrelated base translations. Output lives in
`i18n/<code>.json` in the composition, separate from simulation data. A content selection's `cs` includes the sha256 of
each served `i18n/<lang>.json` body. Vanilla and cosmetic-only selections omit that field, so the P0 hash still
excludes `data/i18n/`. Declared plugin-file hashes alone do not name the served translation snapshot. `index.json` is
not a hash input. [ASSUMED] it cannot diverge while the hashed i18n bytes, data hashes, plugins and settings stay the
same.

**C1 for integrators** (`server/plugins/contentSet.js`):

```js
const set = buildContentSet({ registry, ids: ['data-demo'] }); // or [{id, settings}]
// success: {cs, vanilla, plugins:[{id,version,hash}], data, files:{rel:{sha256,bytes}}, modes, problems:[],
//           index, settings, warnings, kitted}
// refusal: {problems} only — no cs and no partial data
const files = contentSetFiles(set); // Map<rel, {body:Buffer, sha256, bytes}>, defensive copies
```

`data/<table>.json`, `i18n/<code>.json` and `index.json` are the route-relative keys. `index` uses the P0 composition
shape (`plugins` there carry file hashes). Unchanged gameplay files retain their disk bytes and `/data/…?v=` URLs;
changed files are the exact `JSON.stringify` bytes served from memory. The empty set's index and `cs` exactly equal P0
computed from the same checkout. Any served sim/shared-code change naturally changes that checkout's vanilla hash.
Cosmetic selections and dependencies can join the ordering pass; only content plugins enter this result’s gameplay plugin list and hash. Cache: by `cs`, 32 recent sets per registry [ASSUMED]; held set objects and their bytes remain valid after eviction or
plugin removal. Room lifetimes and worker limits are §11's. A content plugin's optional asset part also has a validated
`visual` snapshot; the room's visual set includes it (§11).

Before importing Match/creating its meta registry in a content host, inject the merged singleton data; initialize sim
data and reset `content/support`'s cached data too. The browser uses its `data.js` shim and `loadBrowserSim` to do the
same. Passing only `opts.data` to a Battle does not change content/support's singleton. P1b tests both the Node setup
and the actual browser loader with a patched bond; the match host's worker entry does the same (§11).

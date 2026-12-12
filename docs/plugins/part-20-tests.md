# PLUGINS — Tests

Part of [PLUGINS.md](../PLUGINS.md)

## Tests

> **Tests (2026-12-12).** The old v2 inventory was removed: several of those files no longer exist. Current suites:
> `test/keel/` (manifest, graph, runtime, contracts, tooling, cli, studio-keel, content, …), `test/plugins/` (manifest,
> records, contentSet(s), visual, catalog, forge*, …), `test/studio/` (gate, key, mediaValidation, targets) and the
> browser suites `test/ui/*plugins*.e2e.test.js`. The Forge import preview is `test/plugins/forgeImport.test.js`.
> The generated file list is [`../TEST-INVENTORY.md`](../TEST-INVENTORY.md); lanes and commands are in
> [`../TESTING.md`](../TESTING.md).

### Forge gameplay records and local official operators (0.3.1)

New bonds, supported items, garrisons, effects and complete tokens become namespaced records. `traits.json` accepts
only a garrison-compatible record with an existing `effectKey`; the bounded custom acquire/sell-item actions map
to `SERVER_GAIN_EQUIP` while retaining `eventType`; custom trait keys are named and skipped. Bands still
need an official `base`/`effectRef`. Missing item effect records are built from the item's supported buffs [ASSUMED].
Exact data references, comma-separated blackboard ids, and exact string literals in carried kits follow the new ids.
The importer parses scripts only. The pure `@kit/tier2.js` `onDefaultSkill` predicate is inlined using our existing
loadout contract [ASSUMED]; other unsupported imports remain explicit refusals. Custom bond blackboards are metadata,
not executable behavior; the report names every unmapped key. For new operators' skill blackboards, a key absent
from the official tables that is not an interval, period or cost step retains any finite value within
`±PLUGIN_LIMITS.number` (±1e9) [ASSUMED], including `heal: 65` / `80`. Official keys, including keys whose official
maximum is zero, retain the 10×/64 cap; steps retain their caps and positive minimum. Trait/talent blackboards keep
the existing bounds. Out-of-bound values are omitted and named [ASSUMED], never silently clamped. Server composition
applies the same skill exception; shared validators and vanilla code bytes remain unchanged.

An official `char_<number>_<name>` absent from this installation's chess/backups requires local
`.cache/gamedata/excel/{character,skill,range}_table.json`. The importer calls `server/plugins/officialUnitBuilder.js`
`deriveOfficialUnit`, which shares the builder's interpolation, full-potential, skill, talent, range and combat
classification functions. It uses the economy's normal/elite training statuses; a pack's explicit overrides win
[ASSUMED]. No selected module is invented. Optional local activity/module tables provide trigger/subprofession data;
without them the builder's ordinary fallback applies [ASSUMED]. The report identifies the local source by a SHA-256
fingerprint of every table read. The explicit import first fetches missing tables as described in §16 above;
the synchronous planner/loader stays local-only. Still-missing tables or missing character/stats/range/skills skip that
operator with a reason. Derived fields are saved in the plugin; the receiving installation needs no official cache.
Scripts can then bind to the newly imported chess. Without an accepted kit, generic behavior is reported [ASSUMED].

Compatibility limits are per field, not an assurance that imported descriptions are implemented: Kazdel/Rhodes and
Ave Mujica's custom bond engines and unknown garrison keys require author-supplied DSL or sandbox adapters; Makoto's
pack does not contain its original battle kit; Duel's read-only rule documents do not define a playable mode here.


### Declarative operator traits (0.3.1, #671)

Content operator records may supply `trait: { desc, dsl, translations? }`, where `desc` is Chinese text and `dsl`
is an inline DSL object or a plugin-local JSON path. `text: { zh }` is also accepted. Translations map en/ja/ko/zh-TW
to text and use the existing checked garrison overlays. Normal/elite forms may override `trait` independently.
Alternatively `kit.dsl.trait: { desc, on, meta? }` separates mode traits from skill talents and global prep effects.
See [PLUGIN-DSL §10](../PLUGIN-DSL.md#10-干员特质031671) for both #671 examples and exact bounds.

An existing official operator accepts a minimal `{ op: 1, charId, trait, forms?, overrides? }` record with
`data.add`, `data.patch`, `dsl` permissions. [ASSUMED] Traits add by default; record-level
`overrides: ["trait:<charId>"]` disables its official mode garrisons only. Other plugins' traits, combat talents,
class/module traits and skills remain. Removing the plugin rebuilds the original data and behavior.
`elementBurst` uses the existing sim event; element names are only neural (SANITY/1), erosion (WATER/2), burn
(FIRE/3), apoptosis (DARK/4), necrosis (legacy sim vocabulary). [ASSUMED] Boolean targetOnField/selfOnField
conditions require alive, visible, unremoved targets and deployed allies; these three conditions belong to elementBurst.
Omitting them imposes no field filter. `layers.bond` is required; `selfActive` means the holder's active own bonds, including equipment-granted bonds.
[ASSUMED] `maxPerBattle` and capped/selfActive amounts are literal integers 1–1000000; caps are per holder/action/bond,
survive redeploy and reset each battle. They are battle-only and do not extend other actions.
[ASSUMED] Fields with participating layer-granting traits and enabled gains run authoritatively on the server, even
with `SP_VERIFY=off`; client results cannot settle them. Normal/unite fields use sliced headless simulation; bosses
use the existing shared-pool server path. Cost: one full server simulation per affected field, alongside browser
playback. Fields without these traits or with gains disabled retain their existing path. Caps never prove earned layers
and no longer increase client allowances. Trait layers carry garrison provenance and their holder as source, enabling
the official front-tile amplification. [ASSUMED] Node caps bound base grants; amplification is extra, with the final
999-layer clamp unchanged. Burst cooldowns use the existing `1e-9` trigger tolerance. Stand-in battle traits follow the fighting body's charId [ASSUMED].

Operator prep events: gain, deploy, roundStart, buy, sell, merge, levelUp, battleResult. [ASSUMED] Gain runs once
for the acquired copy (including the normal copy completing a merge), never for the merge output or promotion;
DIY selection alone acquires nothing. Deploy is a successful hand/temp-to-board placement. Other hooks run once
per owned character, elite preferred; bench/temp count, and levelUp is shop level. [ASSUMED] Self-sale runs once
from the removed piece in its sold form, including its final copy; remaining copies of that character do not run again. Only that player's state is affected. `gainItem.count` defaults to 1, integer 1–64, with ordinary pool/storage/merge rules.
Acquisition still runs custom gain once [ASSUMED]. Separately, SERVER_GAIN discovery and forced dispatch expose
custom gain to Suzuran, her band and copied traits, with the existing forced-dispatch investor multiplier and no new
acquisition accounting. There is no author registry key or JavaScript.
Strict checking recognizes trait-consumed dsl/data.patch permissions; a stale unused-permission autofix cannot remove
them. Checking validates item and bond references (including conditions) against composed data. [ASSUMED] Required
dependencies resolve from sibling folders; missing dependencies fail checking. This data-only check never runs scripts
or their preflight.
Compiled trait metadata is host-owned: ordinary data patches cannot rewrite or erase it, even with a dependency.

Admission and runtime are app-owned extensions outside the vanilla hashed sim/shared tree; only participating data
sets pin the runtime bytes. Match hosts, bot rehearsals, studio trials and the browser loader install the same adapter.
Workers still cannot fetch: the page verifies the runtime bytes before sending content. The standalone battle console
does not replay preparation; use room test grants for gain effects. Forge's existing custom JavaScript handlers are
not inferred from effect names or prose: this API does not automatically translate those handlers.

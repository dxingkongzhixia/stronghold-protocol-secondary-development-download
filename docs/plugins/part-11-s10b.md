# PLUGINS §10b — Offers — interaction windows

Part of [PLUGINS.md](../PLUGINS.md)

## 10b. Offers — interaction windows

Plugin API 2 (`current: 2`, `min: 1`): PR #682 by **@DuolaCCCCat**, issue #681, completed for 0.3.1.
The `offers` manifest part names JSON files and requires permission `offers` (`content`, `script`, `trusted`).
No plugin scripts run to open, draw, refresh or apply a window. In 0.4.0 a manifest-2 folder (API 1 included) is
`PLUGIN_LEGACY_REMOVED`; this section is the Keel v2 projection.
The manifest schema checks JSON paths, allowed classes, API 2, the required permission and its corresponding part;
the shipped example is validated against both the schema and the manifest reader.

A complete, art-free example is [offers-demo](../examples/offers-demo/plugin.json), with
[its window](../examples/offers-demo/offers.json) and [cards](../examples/offers-demo/cards.json).
Copy that directory to `plugins/offers-demo`, check it, then enable it in the room's plugin panel.

```json
{ "offer": 1, "id": "supplies",
  "when": { "at": "prep", "rounds": [1, 3, 9] },
  "windowSec": 30, "quorum": "all", "onTimeout": "auto",
  "slots": 3, "refresh": { "perSlot": 1 },
  "options": { "source": "cards.json" } }
```

| Field | Rule |
|---|---|
| `offer`, `id` | Version `1`; unique local id, 1–32 lowercase letters/digits/hyphens |
| `when.at` | `battleCheck`, `prep`, or an array containing both |
| `when.rounds` | `[1,3,9]`, `"any"`, `{ "every": 2 }`, `{ "from": 3, "to": 9 }`; omitted means any; rounds 1–99, list at most 64, every 1–32 |
| `windowSec` | Integer 0–300, default 0. **Zero creates no window, sequence, timer or grant, and never blocks** |
| `slots` | 1–6 per seat, default 1; at most 32 window files per plugin |
| `refresh.perSlot` | 0–2 per seat **per slot**; default 0; no refresh after a pick |
| `quorum` | `all`, `majority` (strictly more than half), `none` (default; never holds a phase) |
| `onTimeout` | `auto`/`bot`: first grantable current slot; `skip`: no grant. Default `auto` |
| `defer` | Optional `[]` or `["prepSettle"]`; records intent, with no separate scheduler beyond the hook's gate |
| `options.source` | Required relative `.json` path inside this plugin; checked and hashed transitively |
| `apply` | Optional fallback primitive for cards without their own `apply` |

**Sources.** Only a JSON array or `{ "cards": [...] }` exists in this version; no dynamic tables, weights,
remote URLs or scripts. It contains `slots`–128 cards. Each card has a unique `id` (same syntax as window ids),
nonempty `name` (≤80 characters), `desc` (≤240), `icon` (`funds`, `layers`, `item`, `chess`, `refresh`), and one
`apply` primitive (or inherits the window's). Icons are native symbols; text is rendered as text, never HTML.

```json
[{ "id": "supplies", "name": "Supplies", "desc": "Gain 3 funds.",
   "icon": "funds", "apply": { "funds": 3 } }]
```

**Effects.** One key per primitive: `funds`/`pendingFunds` integer 0–1000; `freeRefresh` integer 1–6;
`layers: { "bond": "<id>", "count": 1 }` with count 1–999; `item: "<id>"` or `chess: "<id>"` grants one
through normal acquisition/stock rules. Ids must exist in official data or this plugin's own declared records in
the room content set. Discovery refuses unknown, foreign and undeclared ids with **`PLUGIN_OFFER_REFERENCE`**;
composition checks existence again. Unresolved DIY placeholders are refused too: a static id does not identify a
configured operator. Each seat's slot exposes `available`; current stock and that seat's resolved chess record are
checked again at acquisition. A failed grant returns `BAD_TARGET` without recording a pick, so the player can select
another card or refresh the unavailable slot. Invalid amounts/cards use `PLUGIN_OFFER_SHAPE`. `shared` enemy/player pools are refused; an unknown `effect` field is
only a warning, and a card's unknown fields are ignored (their runtime semantics are not supported). `options.tiers` remains
an explicit ignored-field warning. There is no script callback or cross-plugin grant permission.

**Timing and choices.** `battleCheck` runs after the initial official check before R1 and before the start of
*every* later named round, including boss rounds. `prep` runs after round-start income/shop draw and the official
机变 draft, before entering prep. Vanilla takes its original path and draws at its original time. The engine builds
uniform, distinct initial slots with an independent seed derived from match seed, plugin/window, hook, round,
window sequence and seat. A refresh adds slot and refresh count to that seed: it really replaces the card and
leaves other seats untouched. It prefers unseen cards; if necessary it can duplicate another slot, but never the
slot's current card. A one-card pool cannot refresh and consumes no allowance.

Native bots and autoplay seats resolve immediately with the timeout rule; an external-AI seat gets its asynchronous
decision window and falls back on timeout. A strict majority resolves unpicked seats with
the same rule; departed/eliminated seats leave the quorum. **[ASSUMED]** Auto/bot fallback tries slots in order,
skipping unavailable or failed grants; if none succeeds, it records a skipped pick and closes without a grant. `none` stays selectable until all seats answer, its
deadline, or the next round (then the fallback runs). Multiple windows coexist with independent timers; only
blocking windows delay their continuation. Test-console hidden-round jumps initialize team LP after that delayed
round-start continuation, so subsequent hidden-boss losses use the same pool as an immediate jump.
Unrenderable/empty payloads never hold a phase. These draw, fallback,
quorum, numeric/text limits and unsupported-source choices are **[ASSUMED]** remake API policy, not official rules.
The maintainer's #681 decisions bind declaration-only, API 2/min 1, `g.offer`, caps, zero-length behavior and native UI.

**Native UI and protocol.** The match screen supplies the popup; a UI plugin is not required. It shows each slot's
name/icon/description, two-tap or Enter confirmation, per-slot refresh count, countdown, and co-op waiting state.
Tab stays in the visible popup; Escape clears selection, or collapses a nonblocking popup when nothing is selected.
**[ASSUMED]** Nonblocking windows also have a Collapse button and reopen controls; a completed seat collapses
automatically. They never lock prep editing, and collapsed windows do not capture match shortcuts. Blocking windows
keep their phase gate. Unavailable cards are labelled and disabled for picking, while their remaining refreshes stay
usable. Cards scroll at enlarged text sizes and on touch screens.
Spectators see a read-only view (the first live seat's cards). Window tabs allow all concurrent windows to be answered.
The built-in interface strings ship in zh/en; ja / ko / zh-TW are missing the five offer-popup keys in this tree
(`插件选择` / `刷新（剩余 {n} 次）` / `点击卡牌选中，再次点击确认` / `还有 {n} 人未选择` / `暂不可用`). Plugin card text is
literal author text.
`m.public.offers` is a full snapshot, including every seat's cards, current slot availability, picked status and remaining refreshes;
reconnect restores it. `g.offer` and `g.offerRefresh` send `{ offerId, pluginId, seq, idx, cardId? }` (the native UI sends cardId to reject a stale slot after refresh), rejecting stale
sequences and other plugins' same-named windows. `g.choice` remains the official draft/personal-choice intent.
Test input journals capture both intents and the declaration snapshot for replay; content process/worker hosts
receive the same options at construction. Offers-only plugins appear in room content summaries and change `cs`;
both declaration and source bytes are hashed. Plugins without offers gain no new file-hash input. Installing an
offer plugin never changes the vanilla composition. Shared engine/protocol code edits still change the build-wide
vanilla code identity, as required by §9's hash contract.

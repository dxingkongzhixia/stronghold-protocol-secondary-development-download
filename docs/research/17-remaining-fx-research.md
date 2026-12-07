# 17 · Remaining enemy FX / status items: research notes (2026-12-07)

Scope: what is left after the enemy official-effect batches, what the local client actually carries for it, and which
solutions are safe. This is a research note, not a behaviour change.

## Sources

- **Local client** (`D:\明日方舟\Arknights bilibili\...\AB\Windows`, hot-update overlay
  `26-11-22-02-54-32-24526330+26-11-27-15-08-30-14016618`): UnityPy TypeTree dumps of the enemy prefabs
  `battle/enm_pfb_12*.ab` / `enm_pfb_29*.ab`, and the effect index (23,665 effect prefab names) /
  `public/assets/local/fx/index.json`.
- **PRTS 元素**: <https://prts.wiki/w/%E5%85%83%E7%B4%A0> — 元素损伤爆发 (`ElementBreak`): the burst applies its
  side-specific effect at once and then enters the burst cooldown; while the cooldown runs no element gauge fills or
  recovers.
- **PRTS 失衡位移机制**: <https://prts.wiki/w/%E5%A4%B1%E8%A1%A1%E4%BD%8D%E7%A7%BB%E6%9C%BA%E5%88%B6> — the
  UNBALANCE state machine and its exclusive states (already used for the slide / attack cut).
- Tooling / data projects consulted for the client formats and the extracted tables:
  - <https://github.com/MooncellWiki/torappu> — asset unpacker / FlatBuffer / manifest tooling.
  - <https://github.com/ArknightsAssets/ArknightsGamedata> and
    <https://github.com/closure-studio/ArknightsGamedataPure> — gamedata mirrors / JSON schemas.
  - <https://github.com/sicaizhuang/arknights-reverse-toolchain> — read-only Unity / IL2CPP structure toolchain.
  - <https://github.com/ArknightsAssets/ArknightsAssets2/tree/cn> — asset mirror.
- No public decompilation of `Torappu.Battle.*ToggleChecker` was found by web search (the exact class names return no
  code); the **serialized TypeTree fields below are the authoritative source**.

## 1. Toggle checkers — exact client fields

From the enemy prefab TypeTrees (`enm_pfb_12` / `enm_pfb_29`):

**AdvancedCompoundToggleChecker**
`_isInitToggled, _disableWhenAttack, _disableWhenBlocked, _disableWhenInAttackState, _disableWhenInCombatState,
_disableWhenOutputHeal, _disableWhenTakeDamage, _disableWhenAppliedModifier, _disableWhenAppliedDamageModifier,
_disableWhenMoving, _restoreDelay, _disableDuringReborn`.

`talents.js toggleOn` already handles `_disableWhenBlocked` (+ restore delay), the HP-ratio checker and the invisibility
special case. The remaining fields map to client signals:

| field | client signal we already have | safe? |
|---|---|---|
| `_disableWhenMoving` | `ANIM.MOVE` (used by the new `move` flag) | yes |
| `_disableWhenInCombatState` | `UF.BLOCKED` or `ANIM.ATTACK` (approximation; official COMBAT is the attack/block state) | [ASSUMED] |
| `_disableWhenAttack` | `ANIM.ATTACK` / an attack-clip window | [ASSUMED] |
| `_disableWhenTakeDamage` | `view.flash` (the hit flash timer) | [ASSUMED] |
| `_disableWhenOutputHeal`, `_disableWhenAppliedModifier`, `_disableWhenAppliedDamageModifier` | no client signal | needs a sim event |

**FilterBuffToggleChecker**
`_excludeBuff`, `_buffKey` only (e.g. `trap_pirene_func[enemy][real]`, `enemy_mnctur_check_target_advance`). It is a
pure "owner has / lacks this buff" check. The client sees no buff list; the sim would need to report the key.

**RangeTileToggleChecker**
No serialized fields surfaced in the enemy prefab TypeTrees. It depends on a tile/range object the extractor does not
export; treating it as always-on is not justified.

## 2. Buff-target (`targets-only`) and conditional rows

The official graph is `BuffToOwner._buffs` / `AuraAbility._buffs` on `on: 'targets'`; the effect belongs on the units
carrying the buff. The remake only sees a buff when it has a `status` key or the kit emits an fx, so 9 `targets-only`
and several conditional rows stay unmapped.

Safe solutions, in order of fidelity:

1. **Per-kit `b.fx('official', x, y, { officialKey })`** at the exact buff application / tick. `wiring.simFx` already
   supports `officialKey`; no protocol change. This is the most faithful and the smallest blast radius, but is per-unit
   work (the kits already know when they apply the buff).
2. **A compact buff-visibility event** (`['buff', id, key, on]` or a whitelisted `status` event) from
   `Battle.addBuff` / remove for effects a client can name. This covers a whole family (auras, marks, shields), but
   widens the wire protocol and the golden event counts; it needs a whitelist so ordinary buffs stay silent.
3. **Client predicate only** (current `targets-only` → no draw): no new information, cannot be fixed.

For `FilterBuffToggleChecker`, option 2 is the natural fit: expose exactly its `_buffKey` (e.g. via the same event).

## 3. Element HUD and per-element bursts

Local scan of 23,665 effect prefab names:

- per-element hit keys exist: `common_firedamage_hit` / `_debuff`, `common_waterdamage_hit` / `_debuff`,
  `common_darkdamage_hit` / `_debuff`, `common_maniadamage_hit`, `common_nerve_injury_01_hit`;
- only **one** element explosion: `common_waterElementExplosion` (侵蚀). No `*fire*Explosion`,
  `*dark*Explosion`, `*mania*Explosion` etc. in the effect bundles (all bundles, not only the used set).

UI scan (5 likely autochess/UI bundles):

- `[uc]autochessouter` has a single generic `element_icon` sprite;
- `[uc]autochessbattle` has `icon_damage`, `damage_super`, `high_damage_dec`, damage panels/ranks, but **no per-element
  gauge disc/bar sprites**;
- the existing procedural gauge (`render/textures.js hudRings`) is therefore the current fallback, not an oversight.

Recommendations:

- Verify in the client whether `common_waterElementExplosion` is a **shared** ElementBreak effect (its texture is water
  themed; likely water-only) or a per-element recolour is done by the material. If shared, map it for all elements;
  otherwise keep the element hit as the burst fallback.
- For the HUD, the official gauge is likely a **UI prefab** (Image components), not loose sprites. Dump the autochess
  battle UI prefab hierarchy / `Image` sprite names (`ui_components.py` / a one-off UnityPy walk) and extract the atlas
  it names; only then replace `hudRings`.
- Do not ship a recoloured water explosion as "official" without a client/source match.

## 4. Shader names in the partial extraction

The `--fx-keys` extraction of this build leaves several non-default material shader names `null`: the hot-update overlay
lists 2,074 bundles as unavailable on this machine, and `scan_cabs` maps only the CABs it can read, so a material's
external shader PPtr cannot be resolved. `common_invisible` was reverted for exactly this regression.

Solution: run a full `--fx-set used` extraction (or fix the overlay to fetch the missing shader CABs) on a machine with
the complete client; the runtime `materials.js` family fallback keeps the effects drawable meanwhile. Track this as an
environment issue, not a runtime design choice.

## 5. Already closed by audit (no action)

- **22 enemies with no attack / combat row**: every one is `applyWay: NONE` (no normal attack); no missing effect.
- **7 combat-only ranged units**: `atk = 0` / aura / static-body, or already covered by `ENEMY_FX_BINDINGS`
  (dsubrl / cjhot aura).
- **3 “skills absent from the index”** (duholy `flame`, acdums `skill`): the visuals are the `refracting` talent loop
  and the common abilities; no missing effect.
- **6 death bursts + lrrook damage + mpplai birth + winshd shield + cbjedi unbalance + sailor/divman move + sgkill
  stealth**: now played by the explicit runtime tables (`ENEMY_DEATH_FX`, `ENEMY_DAMAGE_FX`, `ENEMY_BIRTH_FX`,
  `ENEMY_FLAG_FX`).

## 6. Recommended next work (highest value first)

1. **Per-kit `officialKey` fx for the remaining targets-only / aura rows** — precise, no protocol change. Start with
   `enemy_1169_duphlx auraDefup`, `enemy_9007_acelem`, `enemy_9018_actrpa`, `enemy_10028/29/30_vts*`.
2. **Buff-visibility whitelist event** if the per-kit work proves too repetitive; include `FilterBuffToggleChecker`'s
   `_buffKey` and the aura buffs.
3. **AdvancedCompoundToggleChecker** missing fields with the [ASSUMED] mappings above; keep `RangeTileToggleChecker`
   blocked until its range object is exported.
4. **Element HUD**: dump the autochess battle UI prefab hierarchy / atlas; **element burst**: confirm whether the water
   explosion is shared or needs recolour; otherwise leave the hit fallback.
5. **Full shader extraction** for the committed prefabs.

The current implementation keeps the fallback rules: an official key that is absent / unresolved falls back to the
procedural effect, and no speculative predicate is forced onto the client.

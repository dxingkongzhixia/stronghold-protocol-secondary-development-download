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

2026-12-07 follow-up — the official gauge art is in the **battle HUD** bundle `arts/ui/[uc]battlecommon.<hash>.ab`
(465 sprites), not in the autochess bundles. It carries the whole element readout by name: `sprite_ep_fire_icon`,
`sprite_ep_water_icon`, `sprite_ep_dark_icon`, `sprite_ep_anger_icon`, `sprite_ep_icon`, `sprite_ep_color`,
`sprite_ep_break_hint`, `sprite_ep_break_spread`, `sprite_ep_hit_spread`, `slider_ep_back` / `_back_enemy` /
`_fill` / `_fill_enemy` / `_color_enemy`, plus the GameObjects `ep_slider`, `enemy_ep_slider`, `ep_icon`,
`ep_break_hint`, `ep_break_spread`, `ep_hit_spread`, `ep_center_color`. So replacing `hudRings` is possible: add a
`('arts/ui/[uc]battlecommon.ab', 'ui/battlecommon', {'Sprite'}, keep=sprites matching `(ep|damage)`)` job and read the
icons/slider sprites from `data/local-assets.json`. The autochess HUD itself draws no per-element gauge.

`common_waterElementExplosion` is **water-only**: its materials name only water art (`enemy_divman_water 4`,
`water_18_add_ZT`) and the shared `star_02_add_ZT` / `buff_bg_02`. There is no per-element recolour parameter, so the
other elements keep their `_hit` effect for a burst (no recoloured water explosion ships).

Recommendations:

- Keep the `_hit` series as the element burst fallback; only 侵蚀 has an explosion prefab in the whole client.
- For the HUD, extract `ui/battlecommon` (sprites only) and replace the procedural discs' glyphs with the four
  `sprite_ep_*_icon` sprites, keeping the drawn discs as the no-art fallback.

Done 2026-12-07: `extract.py` job `('arts/ui/[uc]battlecommon.ab', 'ui/battlecommon', {'Sprite'}, r'^(sprite_ep_|slider_ep_)')`
committed the fifteen sprites; `textures.js` maps the elements to the client's glyphs (`ELEMENT_HUD_ICON`: 神经
`sprite_ep_icon`, 侵蚀 `sprite_ep_water_icon`, 灼燃 `sprite_ep_fire_icon`, 凋亡 / 坏死 `sprite_ep_dark_icon`) and
redraws the disc rows of the atlas in place once they load (`hudRings(assets)`, `ensureElementIcons`). The disc rim is
the client's ring (`slider_ep_back`), and `ELEMENT_HUD_ART` brings the gauge's own overlays: the 爆发冷却 refill glow
(`sprite_ep_break_hint`), the burst spread (`sprite_ep_break_spread`) and the element-hit spread
(`sprite_ep_hit_spread`). The disc colours, the drawn glyphs and the white value bar stay the fallback / the
PRTS-faithful part for a clone or a machine without the extraction.

**Done 2026-12-15:** 反推 `battlecommon.8942c7.ab` 的 `ep_slider` 预制体修正了 HUD：客户端 `_text` 为空、没有倒计时数字；官方元素仪表是圆形径向表盘，`textures.js`/`units.js` 已改为官方五色、`ep_back`/`sprite_ep_color`/`sprite_ep_icon`/`slider_ep_fill` 径向弧帧和 `hit`/`break_spread`/`break_hint` overlay，旧横向白条移除。各元素爆条新增专属程序化视觉（`fx/kinds.js` `burst:true`，`fx/simfx.js` 按元素绘制；颜色采用官方色板 burn 0xff4901 / neural 0x00ffd8 / erosion 0x3da1ff / apoptosis·necrosis 0x9c8fb0）；`vfx/wiring.js` 在非侵蚀元素播放官方 `_hit` prefab 后返回 false 以叠加程序化爆条，侵蚀仍由官方 `common_waterElementExplosion` 替代。

## 4. Shader names in the partial extraction

The `--fx-keys` extraction of this build left several non-default material shader names `null`. The cause was not the
2,074 unavailable hot-update bundles: the Windows client names every packaged bundle `<name>.<content-hash>.ab`
(`[uc]shaders.dd62c9.ab`, `battle/prefabs/effects/common.5176c4.ab`), while `fx.py` looked the shared bundles up by
their logical names (`CAB_FILES`, `PROJECTILES`, `SKILLS`, `BUFF_TEMPLATES`), so `scan_cabs` never indexed the
`[uc]shaders` CAB and every material whose shader lived there resolved to `null`.

Fixed 2026-12-07 with `fx.find_bundle`: a logical path resolves the exact name first, else the hashed sibling (the
newest when several exist); `scan_cabs` and `AssetEnv.load_rel` both use it. Re-extracting the 50 affected prefabs
(`--fx-keys`) resolved all 40,049 materials (0 `null`) and restored the shader pass states (`Torappu/Particles/Additive`
→ `SrcAlpha One`, `AlphaBlend`, `Disturb`), which the runtime family fallback had been guessing. `common_hidden` /
`common_stealth_03` / `common_buff_micai_*` / the element hits and `common_waterElementExplosion` are among them.

Remaining environment note: 2,074 hot-update bundles are still absent (their prefabs, if any of those are new effects,
would fall back to the family), but no *extracted* material is unresolved any more.

## 5. A full `--fx-set used` run and the two bugs it exposed

The index in the repository was built by an older tool chain; re-running the full set on the current client (into a
staging directory, never over `public/assets/local/fx`) surfaced two defects in `fx.py`:

1. **The generic keys were dropped.** `if keys: … elif units: …` tested the *parsed* units dict (always non-empty after
   `crawl_units`), so a full run never reached the `else` that adds `FX_SAMPLE_KEYS | FX_COVERAGE_KEYS | referenced |
   generic` — 19 keys the runtime maps (隐匿 `common_stealth`, 迷彩 `common_buff_micai_01`, the element hits,
   `buff_ fragile_01`, `common_shield_01`, …) were missing from the exported set. Fixed with an `explicit_units` flag
   taken before `units` is overwritten.
2. **`FX_GENERIC_BUNDLES` never matched.** It lists `battle/prefabs/effects/buff.ab`, but the client names the bundle
   `buff.<hash>.ab`; the "every `buff_*` of buff.ab" extras were therefore never added. Fixed with `bundle_name()`
   (drops the packaged content hash) and a unit test.

Also hardened `write_atomic`: two workers exporting the same shared texture raced on `os.replace` (`WinError 5` on
Windows); it now retries with a backoff and treats an identical destination as success.

The first (buggy) full run measured: 672 units / 681 projectiles / 704 skills / 5480 prefabs, 0 materials with a null
shader, and 5,430 prefab files differing from the repository only in their `bundle` field (logical name → hashed name).
The 19 "removed" operators are not in `data/chess.json` at all — dead entries accumulated by earlier runs, not a loss.

A third defect surfaced once the generic branch ran: `FX_GENERIC['elementBurst']['erosion']` is
`common_waterElementExplosion` (mixed case) while the client's containers, the files and the runtime are lower-case, so
the key was skipped (`skip (no such effect prefab)`). `wanted` is now normalised to the client's lower-case key when
one exists, and a full run is labelled by its selection (`set: used`) instead of `units`.

**Adopted 2026-12-07** after the fixes (`5,514 prefabs / 3,951 textures / 1,426 meshes / 672 units / 681 projectiles /
704 skills`, `set: used`, 0 null-shader materials): the 75 keys the client's own tables name (enemy death / damage /
birth / flag, the extra status loops, the talent loop and use overrides, every generic map) are all present, all 331
skill ids of `data/*.json` resolve except `skcom_magic_rage` (which the client has no prefab for, and the old set did
not have either), and none of the 119 removed prefabs is referenced. Against the old set: 5,092 prefabs differ only in
`bundle` naming, 366 gain one field (`_delayToPlay`), 37 are byte-identical. The old set and its `data/local-fx.json`
were backed up outside the repository before the swap (git holds them anyway); the per-operator `fx/<op>/` piles are
not part of this batch and were left untouched.

**After any set replacement run `node tools/build-fx-official.mjs`** — the committed effect catalogue
(`public/js/render/fx/official.js`) is generated from the roster + committed manifest and `test/local-extract.test.js`
fails with "[fx-official] … is stale" when it is not rebuilt (the first swap forgot it; the delta is one fx-kind entry).

## 6. Already closed by audit (no action)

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

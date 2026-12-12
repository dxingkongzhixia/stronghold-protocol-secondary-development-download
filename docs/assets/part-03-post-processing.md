# ASSETS — Post-processing

Part of [ASSETS.md](../ASSETS.md)

## Post-processing

- **Atlases** (research 07 §5.3):
  - Insert `size: W,H` right after each page name. fexli atlases omit it; the value is read from the PNG header. An existing size that disagrees with the PNG is corrected.
  - Ark-Models enemy atlases get `pma: true`, because their textures are premultiplied. pixi-spine reads this and sets `ALPHA_MODES.PMA`.
  - Page names are sanitized to safe file names.
  - All of this is idempotent.
- **Skeletons:** every `.skel` (Spine 3.8.99 binary) is parsed in Node with `@pixi-spine/runtime-3.8`, the parser the client ships.
  - The parse extracts animation names and durations, event names, `OnAttack` times per animation, and bounds.
  - Attachment paths are checked against the atlas regions.
  - Then the animation-role resolver runs. See `tools/assets/anim-roles.mjs` and research 07 §5.4.
  - Runtime skill attacks (`docs/design/client.md`) distinguish a cast from a strike. Blemishine S2 uses the verified official
    mode's Attack / Attack_Down, S3 Skill_3; this does not request the optional effects index. Her Skill_2 has
    OnAttack and therefore needs that verified mapping even without the index. Every other skill keeps its
    existing role logic (held loops, own strikes, skill idles), with or without the index.
    Raw effects-index animKey values are not generally skeleton clip names: mode `_replaceAnimPairs` and skin
    `_animations` are not exported by the current index. Other indexed skills retain their existing roles until
    those mappings are available [ASSUMED]. No manifest or skeleton metadata is rewritten.
  - A web enemy model whose clip names mislead the resolver gets the roles of its official battle prefab
    (`tools/assets/spine.mjs PREFAB_SPINE_ROLES`, read from the local client's `battle/enm_pfb_*.ab`: the prefab's anim
    key → clip table and the clip its Spine starts on): 普通囚犯 / 老练囚犯 start on their grey `*3` set (【禁锢】), not
    the unnumbered red one (【解放】) the names point to. **Operators** are fixed the same way from their client prefab's
    `_animations` table (`chararts/<id>.ab`): 澄闪's attack is the `Attack_Start → Attack → Attack_End` sequence (her
    skeleton alone has no `Attack_Loop`), and 结城理's 本体 `Die` is the `Stun` clip (he has no `Die`; `SwitchOut` is
    leaving a 替身).
  - The same prefab read is committed for **every** enemy: `tools/local-extract/enemy_prefab_anim.py` writes
    `tools/assets/spine-enemy-prefabs.json` (243 prefabs: the `Graphic` animKey → clip table with loop / speed /
    ignoreMissing, the starting clip, the mode list, every ability's `_animKey` / `_endAnimKey` / `_timeMode`, and
    the `_default` / `_down` / `_up` ability animation overrides), and `tools/assets/spine-enemy-tables.mjs` generates
    the runtime `spineEnemySkillsAuto.js` (a skill slot → the official clip, not the animKey as a clip name, with
    the prefab's own `begin / loop / end` and its `_timeMode` / `_preDelay` / `_waitForAttackEvent` / `loop`;
    74 enemies / 106 slots),
    `spineEnemyRoleFixes.js` (the prefab's `Move` clip; 7 models), `spineEnemyPacing.js` (19 normal-attack
    `_maxAnimScale = 1.1` plus 喷气人 / 萨卡兹百夫长 `_preDelay`) and `spineEnemyAnimationSpeeds.js` (32
    `_animations.speed` clips). `--check` fails on
    drift; the audit and its remaining gaps are research 15 §7.
  - Only the role resolution changes (a resolver rule, a fix entry)? `node tools/refresh-anim-roles.mjs --write`
    re-derives every manifest role **offline** from each entry's own committed `animations` (the skeleton's clip names
    and durations — all `resolveRoles` reads), leaving the URL plan and every other field untouched. `test/tools/asset-anim-roles.test.js`
    asserts the committed roles already match the resolver + the fix tables.
  - An enemy **attack** role change also moves `data/enemies.json` `attackAnim` (the sim's stand length / strike
    frame): `node tools/refresh-attack-anim.mjs --write` re-derives that field offline from `data/assets.json` with
    the same rule as `build-data.mjs` (its default-season gamedata cache is not on every machine). The 大鲍勃
    `Attack2` / 假想敌：淤困 `Parasitic` fixes use it; `--check` is the data gate
    (`test/tools/refresh-attack-anim.test.js`).
- **Fonts:** OTF/TTF files are converted to WOFF2 by a built-in encoder (`tools/assets/woff2.mjs`: Brotli with null transforms).
  - Its output was verified lossless against Google's reference `woff2` decoder.
  - `fonts.css` lists WOFF2 first and falls back to the original file.
- Images stay PNG except `char/illust/*.webp` and the local-client board textures; general WebP conversion is not done: it would need a native dependency. The local-client board textures are the exception: `tools/local-extract/extract.py` (Python, where Pillow is already a dependency) writes WebP copies of the 14 textures the 3D board downloads (`WEBP`: colour maps lossy at quality 95 with the alpha and the RGB under transparent texels kept, normal and data maps lossless) and `data/local-assets.json` lists the copies; the PNGs stay beside them for `tools/crop-board-atlas.mjs`. The 19 local 玩法说明 pages get a WebP copy too (`GUIDE_WEBP_MODE`, lossy quality 90 since the maintainer's side-by-side look of 2026-10-12: 25.6 MB → 4.2 MB on the CN client's pages; lossless would be 17.4 MB), listed in place of the PNG, which stays beside it; the mirror copies under `ui/guide/` stay PNG. `extract.py --webp` adds the copies to an existing extraction without the client.

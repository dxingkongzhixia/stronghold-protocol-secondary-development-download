# UPSTREAM-MERGES §7–§9 — Pending: the displacement-slide + 失衡 port (`port-r22-slide`)

Part of [UPSTREAM-MERGES.md](../UPSTREAM-MERGES.md)

## 7. Pending: the displacement-slide + 失衡 port (`port-r22-slide`)

The branch **`port-r22-slide`** (worktree `D:\DOTK\_merge-wt`) was created to hold the R22 **push/pull slide +
失衡 (UNBALANCE)** port while it was resolved by hand (the upstream commits `2669b6ab` (slide), `7a33bc7e`
(dying-view anchor), `cdf2bd5c` (UNBAL) and `1db84d79` (UNBAL review) all `SKIP` in the batch — see §4).

**Status at HEAD `f26a4837`:** the branch is an **ancestor of `ours`** — `git rev-list --count
port-r22-slide..ours` = 40 and `git log ours..port-r22-slide` is empty. Its tip `b3c561ba` and the whole slide +
失衡 stack (`20ae5ac2` → `5f78eb63` → `453a4e81` → `6e71870d` → `c59aab17` → `5616d9b7`) are **already integrated**
in `ours`, so **nothing remains to merge from it**. Do not delete or touch it (per the owner); it is kept as the
staging branch of record for that port.

> If a future instruction says the slide/UNBAL port is still pending, re-check this: at `f26a4837` it is in.
> The branch's own tree is 40 commits behind and is **not** a source of truth.

---

## 8. 0.2.3 PWA install icons + manifest (mint rook) — the 添加到桌面 button's missing half (2026-10-11)

**Why.** Our title screen's 添加到桌面 install button (`public/js/ui/install.js`) was a graceful no-op because our
tree shipped no `public/manifest.json` and no icons, so no browser fired `beforeinstallprompt`. The 0.2.3 install-icon
work had never been merged (it rode in the skipped 0.2.3 batch).

**What came in** (taken verbatim — `git checkout upstreamm/master -- public/manifest.json public/icons`, verified
byte-identical blob hashes):

| Path | Notes |
|---|---|
| `public/manifest.json` | `name 卫戍协议：盟约` / `short_name 卫戍协议` / `start_url`+`scope` `/` / `display fullscreen` / `orientation landscape-primary`; `any` and `maskable` 192 + 512 PNG icons |
| `public/icons/app.svg` | the 512-square mint-rook master (owner's pick, refines the 0.2.x castle) |
| `public/icons/app-192.png` `app-512.png` | `purpose: any` |
| `public/icons/app-maskable-192.png` `app-maskable-512.png` | `purpose: maskable` (mark inside the W3C safe circle; `tools/export-app-icons.py` `MASK_SCALE = 0.875`) |
| `public/icons/favicon-16/32/48.png` `favicon.ico` `apple-touch-icon.png` | favicon + Apple touch (the ICO keeps its transparent 1-bit mask) |

Upstream commits: `90421254` *重绘系列通用安装图标…manifest sizes, maskable and favicons re-exported* and `9ec84f36`
*the install icon keeps the 0.2.x mint rook (the owner's choice)…*. Their tooling (`tools/export-app-icons.py`,
the PWA section of `tools/assets/manifest.mjs`) is **not** needed here — the binaries are committed — so only the
assets were taken. `public/index.html` now links the manifest and the icon set (replacing our inline data-URI
favicon).

**No worker is needed for the install.** Upstream ships none — its `public/js/pwa.js` states it explicitly — and Chrome
108 (Android) / 112 (desktop) dropped the fetch-handler requirement, so `beforeinstallprompt` fires without a worker
in current Chromium. At merge time we added none (a worker only for the install would risk the stale-`index.html`
class of bug and cost a startup per navigation, for a game already served over the LAN). Upstream's `public/js/pwa.js`
is **not** merged (we already have `public/js/ui/install.js`). **Later (0.4.0)** the fork added an **opt-in local asset
cache** that DOES ship and register `public/sw.js` — only when the player chooses 缓存到本地, and never for the install
([`docs/OUR-FEATURES.md`](../OUR-FEATURES.md) §10). (Chromium on iOS and Firefox never fire the event; iOS gets the
manual hint, Firefox silently hides the button.)

**Stale-`index.html` guard.** `public/js/ui/ensureManifest.js` re-links `/manifest.json` at boot (its boot call is in
`public/js/main.js`), like `ui/ensureStylesheet.js`, so a served `index.html` that predates this merge cannot keep the
button hidden. The source of truth is still the `<link>` in `public/index.html`.

**Guards.** New `test/ui/pwa-assets.test.js` (the manifest is installable, every named icon exists, decodes to its
declared size, is opaque with a real mark, and the maskable ones stay inside the safe circle; the favicon / Apple tags
resolve to real files of the declared size). `test/ui/ensure-manifest.test.js` covers the re-link; the updated
`test/ui/title-surfaces.test.js` asserts the manifest + icons are present and linked (the install needs no worker; our opt-in `public/sw.js` asset-cache worker is a separate surface).

---

## 9. 0.2.5 official battlefield scenes on the 3D board (2026-10-12)

**Extraction on this machine (2026-10-12).** The owner's standing rule is the local client first: the **CN** Bilibili
client (`D:\...\Arknights_Data\StreamingAssets\AB\Windows`) has the autochess bundles but is **off-season** (no
`scenes/activities/act1autochess`), so the scene bundles came from the CDN (`fetch_scenes.py`) while the materials /
textures still came from the client. `node tools/setup.mjs --scenes` alone finds no client here (the owner's install
sits under a custom path, `D:\<local network games>\...`), so the run was
`node tools/setup.mjs --scenes --game "<CN AB root>"`. Result: **33/33 bundles**, **11/11 stages**.
`public/assets/local/scene/` = **92 files, 64,423,310 bytes** (`scene/<stageId>/{scene.json,scene.bin,lm<i>.png,lm<i>.webp}`
for the 11 stages; `scene/tex/` = 30 files); `.cache/official-scenes/26-04-13-12-31-42_e9b560/` = the 33 bundles
(**29,714,076 bytes** on disk; the list's 22,801,308 is the CDN-compressed size). Stages: `act1autochess_m01`-`m07`
and `act2autochess_m01`-`m04`. Backup at
`C:\Users\31273\AppData\Local\Temp\opencode\sp-scenes-backup-20261012.zip` (**67,603,003 bytes**; `scene\` +
`official-scenes\`) - restore in runbook (d) below. `data/local-assets.json` now lists all 12 `scene/...` groups
(`sceneListed` needs group `scene/<stageId>` with a `scene` and a `bin` entry); at the time the files stayed
git-ignored (`git ls-files` showed 0) — **superseded 2026-10-14: the owner committed them** so the CDN mirrors can
serve them (see ASSETS.md and HANDOVER §8).

**Why.** Upstream 0.2.5 renders the official battlefield scene on the 3D board (PR #532 / #533 by @andrew05060414),
falling back to our procedural metal board when a scene is absent. Our fork already had the 3D board
(`public/js/render/board3d/`), so this is an additive client feature plus a local extraction tool step.

**What came in** (each `cherry-pick -x`, adapted; author and subject preserved; the local commits carry the upstream
hash in their `(cherry picked from commit …)` trailer):

| Upstream | Status | What it is |
|---|---|---|
| `d482fbb8` | taken (`-x`) | the full ported feature: `load.js` `loadScenePack` / `parseSceneChunks` / `sceneGroupRects` / `sceneListed` / `sceneGroup`; `materials.js` `sceneMaterial` / `sceneWaterMaterial` / `sceneBlend` / `SCENE_LIGHT`; `scene.js` `setScenePack` / `_sceneResources` / `_disposeScene` / `_buildScene` / `sceneGroupVisible`; `app.js` `useOfficialScene`; the extractor `tools/local-extract/{scenes.py,fetch_scenes.py}` + `extract.py --only scene`; `tools/setup.mjs --scenes`; `tools/package.mjs` full-zip scenes; `tools/doctor.mjs`; `test/render/board3d-scene.test.js`, `test/data/scene-assets.test.js` |
| `3bb7fef7` | taken (`-x`) | `load.js` `mergeSceneChunks` / `sceneMaterialKey` and the `scene.js _buildScene` bucketing (chunks sharing a material / lightmap page become one mesh — draw calls back in budget), plus the boss-round real-server test reading the actual seat pairing (`test/ui/playtest2.real.e2e.test.js`) |
| `1fe81947` | **subsumed — no separate commit** | the raw #532 PR by @andrew05060414. Its whole content is contained in `d482fbb8` (the ported #533): `git diff 1fe81947 d482fbb8 -- public/js/render/board3d/ public/js/render/app.js tools/local-extract/` shows only refinements on `d482fbb8`'s side (a `load.js` reformat, the `c.lightmap >= 0` guard, the `sceneWater` array, the DXT5nm normal-map comment) and `app.js` is identical — so taking `d482fbb8` carries it. |

**Adapted to this fork** (ours wins where they differ):

- `load.js`: kept our `resetBoardPack()` (our fork never had the `threeFailures` retry state) and added
  `sceneCache.clear()`; the scene loader is otherwise upstream's.
- `scene.js` / `materials.js`: kept our `environmentMap` PMREM `__rt` disposal (`envRT`, which upstream lacks) —
  the merged files carry both the scene code and our `envRT` handling.
- `CHANGELOG.md`: our 0.4.0 section kept; one scene bullet added under 新功能. **Correction (2026-10-16):** this note
  used to claim upstream's history docs are not imported — the fork **does** carry them (`docs/history/0.2.5.md` is
  byte-identical to upstream's, 0.2.6 differs only by our own additions). Only the *in-progress* release doc had been
  dropped; since 2026-10-16 `docs/history/0.3.0.md` is carried too (our §32) — see the §32/§33 entry at the end.
- `docs/DESIGN.md`, `docs/DEPLOY.md`, `docs/ASSETS.md`, `docs/design/client.md`, `tools/package.mjs`, `tools/setup.mjs`:
  resolved to our docs and our JP-voice `held` logic, plus the scene row / paragraphs / `SCENE_ART_PREFIX` /
  `scenes` plan field. The stale `§30.17` citation in `docs/design/client.md` (our DESIGN stops at §29) was
  repointed at `docs/ASSETS.md`.
- `test/data/scene-assets.test.js`: fixed the Windows path (`fileURLToPath`; upstream used `new URL(...).pathname`, which
  yields `D:\D:\…`) and asserted our `.gitignore` invariant (`public/assets/local/scene/` ignored, since this fork
  otherwise tracks `public/assets/**`).
- `test/ui/playtest2.real.e2e.test.js`: upstream's fix reads `m.public.bossPairs`; our server publishes none, so
  `assignedBossSide` recomputes the pair from the alive players in seat order (the rule `prepCamera` already uses).
  Opt-in real-server E2E only.

**（以下为早期状态，已被 §d 取代：2026-10-14 起提取物入库。）** The bundles and the extracted files stayed out of the tree: `.gitignore` then listed
`public/assets/local/scene/` explicitly (this fork otherwise tracks `public/assets/**`) and `.cache/` already covers
`.cache/official-scenes/`. `tools/package.mjs` ships the extracted scenes in the **full** zip when the packaging
machine extracted them (`SCENE_ART_PREFIX`; the `battlefield scenes` summary line) and never in the lite zip.
`node tools/setup.mjs --scenes` fetches (`fetch_scenes.py`: 33 bundles, 22,801,308 bytes compressed on the Android
list, md5-checked) and extracts (`extract.py --only scene`) on the machine. The client falls back to the metal board
whenever `data/local-assets.json` lists no `scene/<stageId>` — or a load fails, or `version` is unknown.

**Where they live / size.** Extracted: `public/assets/local/scene/<stageId>/{scene.json,scene.bin,lm<i>}` and
`public/assets/local/scene/tex/<texture>`; downloaded bundles: `.cache/official-scenes/<version>/`. In this
environment the scenes **are** extracted and cached (`data/local-assets.json` lists the `scene/...` groups and
`node tools/doctor.mjs` reports the 3D board usable); both live under git-ignored paths. Because they are
git-ignored **at that time** (since 2026-10-14 they are committed, so a `reset --hard` does drop them); still copy them aside before a re-clone or
`git clean -x` (runbook below).

**Golden: unchanged.** The scenes are render-only — the 3D board is a client view over the same sim — so `test/golden/*`
is byte-identical (both `-x` messages say "golden: unchanged"; `node tools/golden.mjs` reports no movement).

**Restore point (the backup).** Annotated tag **`backup/pre-3d-scenes`** on commit
**`fc06debda36da1f7c735ed10be04d9ddf7625bdd`** (the pre-merge `ours` HEAD), pushed to GitHub and Gitee (remote tag object
`3d5a475afac546895812b4f220faa109254ec8f4`). A standalone bundle of the tag + `refs/heads/ours` is at
`C:\Users\31273\AppData\Local\Temp\opencode\sp-backup-pre-3d-scenes.bundle` (582,104,649 bytes, `git bundle verify`
okay).

### Runbook — revert the 3D scenes at any time

PowerShell, copy-paste. `$SP` is the repository root (`D:\DOTK\stronghold-protocol-secondary-development-download`);
`$STORE` is the same checkout (the single tree). This runbook is historical (2026-10): the branch was `ours` then,
it is `prts-plugin` now.

**(a) Revert only the 3D-scene change (preferred — keeps the other concurrent merges).** Revert the two `-x`
commits; git adds a revert commit each, history stays linear and the other agents' work is untouched.

```powershell
$SP = 'D:\DOTK\stronghold-protocol-secondary-development-download'; $STORE = $SP
git -C $STORE fetch github
git -C $STORE checkout prts-plugin
git -C $STORE pull --ff-only github master                    # the latest tip
$scene1 = git -C $STORE log --format=%H --grep 'cherry picked from commit d482fbb8' -1
$scene2 = git -C $STORE log --format=%H --grep 'cherry picked from commit 3bb7fef7' -1
git -C $STORE revert --no-edit $scene2 $scene1                 # newest first
# a conflict here just means later work touched the same files — resolve keeping the later work
```

**(b) Reset to the tag and re-apply the later work** (heavier; only if (a) conflicts badly). Keep the current tip so
nothing is lost, reset to the restore point, then re-apply the batches merged after it.

```powershell
$SP = 'D:\DOTK\stronghold-protocol-secondary-development-download'; $STORE = $SP
git -C $STORE branch backup/ours-before-scenes-revert-$(Get-Date -Format yyyyMMddHHmm) prts-plugin
git -C $STORE reset --hard backup/pre-3d-scenes
git -C $STORE log --oneline --first-parent backup/ours-before-scenes-revert-* ^backup/pre-3d-scenes
# cherry-pick / merge the listed commits back, then publish with (c).
```

**(c) Publish the revert to the remotes (GitHub primary + Gitee).** This checkout is the source of truth; the helper
pushes it (`HEAD:refs/heads/master`).

```powershell
$env:GIT_USERNAME = 'marseille1'; $env:GIT_PASSWORD = '<token>'   # the Gitee PAT, never committed
node $SP\tools\push-gitee.mjs --dry-run                           # what would move
node $SP\tools\push-gitee.mjs                                     # push HEAD:refs/heads/master
```

**(d) Keep / restore the extracted scenes without re-extracting.** They are **committed since 2026-10-14**, so a
revert or `reset --hard` onto an older commit *does* drop them (before that they were git-ignored and survived).
If they are removed, restore a copy or re-extract:

```powershell
robocopy $SP\public\assets\local\scene C:\Users\31273\AppData\Local\Temp\opencode\sp-scenes-backup /E
robocopy C:\Users\31273\AppData\Local\Temp\opencode\sp-scenes-backup $SP\public\assets\local\scene /E
# or from scratch (needs the client / network):
Set-Location $SP; python tools\local-extract\fetch_scenes.py; python tools\local-extract\extract.py --only scene
```

**Backup taken 2026-10-12** (the extracted scenes + the downloaded bundles):
`C:\Users\31273\AppData\Local\Temp\opencode\sp-scenes-backup-20261012.zip` (67,603,003 bytes) packs `scene\` (the 92
files) and `official-scenes\` (the 33 bundles). Unpack it and copy each part back over the tree:

```powershell
Expand-Archive C:\Users\31273\AppData\Local\Temp\opencode\sp-scenes-backup-20261012.zip -DestinationPath $env:TEMP\sp-scenes-restore -Force
robocopy $env:TEMP\sp-scenes-restore\scene $SP\public\assets\local\scene /E
robocopy $env:TEMP\sp-scenes-restore\official-scenes $SP\.cache\official-scenes /E
```

**(e) Last resort — restore the whole pre-merge tree from the bundle** (offline, no Gitee):

```powershell
git clone C:\Users\31273\AppData\Local\Temp\opencode\sp-backup-pre-3d-scenes.bundle D:\DOTK\_restore-pre-scenes -b ours
# then compare / cherry-pick back whatever work is needed.
```

---

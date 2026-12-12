# ASSETS — Local asset cache & CDN mirror download chain

Part of [ASSETS.md](../ASSETS.md)

## Local asset cache & CDN mirror download chain

**Why.** The box's uplink is ~2.3 MB/s and a cold load pulls ~139 MiB of art, so the owner asked (2026-10-13) to move
that traffic off the server: (1) a returning player keeps the art locally and re-downloads **nothing**; (2) a first load
comes from a **CDN mirror**, not the box; (3) the box is only the **last resort**, and is **rate-limited** so live
matches keep their bandwidth. This is a **fork-only** feature — the merge-critical file list is in
[`docs/OUR-FEATURES.md`](../OUR-FEATURES.md) §10, the decision record in [`docs/MATCHMAKING.md`](../MATCHMAKING.md) §42.

**Server side.**
- **`GET /asset-index.json`** (`server/assetindex.js`; route in `server/http/static.js`) →
  `{ version, app, revision, count, bytes, files, sources }`:
  - `files` — `{ url: byteSize }` for every cacheable file that `data/assets.json` (plus the committed / per-machine
    local manifests) names under `/assets` and `/fonts` **and that exists on disk** (19,040 files, 1,306,921,543 bytes on 2026-12-12).
  - `revision` — a deterministic hash of `files` (`indexVersion`); an **equal revision means the client's cache already
    matches**, so nothing is downloaded. Rebuilt only when a source manifest changes (mtime-keyed cache).
  - `sources` — the fallback origins a cache miss may try, best first (`assetSources`): read straight out of
    `public/asset-mirrors.json`, **the ONE place the origins are written down** (`server/mirrors.js`; the console's
    来源配置 view edits that file, live — a save is picked up on the next request, no restart). Nothing is hardcoded any
    more: no repository slug, no relay constant, no CDN template. `SP_ASSET_RELAY` overrides the full origin a client
    installs, and **`SP_ASSET_REF=''` turns the whole tier off** (every class then stays on the game server). Served
    `no-cache` + `Access-Control-Allow-Origin: *`.
- **`server/http/files.js`** — asset / font responses carry `Access-Control-Allow-Origin: *` (so a player's own machine
  can serve them). A **process-wide token bucket** (`RateLimiter` + `assetRateBytesPerSec`) paces `public/assets` /
  `fonts` / `vendor` response **bodies** — the server fallback path — at **`SP_ASSET_RATE_KBPS` KB/s (default 1200 ≈
  1.2 MB/s; `0` disables)**; non-art paths are never paced. `server/http/media.js` (the extension-less `/media/…` audio
  route) is paced too.

**Browser side.**
- **`public/sw.js`** — the Service Worker: cache-first for same-origin `/assets|/fonts` in Cache Storage
  (`sp-assets`). **On a miss it fetches from, in order: the player's own machine (`localBase`), then `/asset-index.json`
  `sources` — the owner's relay first, then gh-proxy / jsDelivr, **8 s each on demand**, byte-verified against the
  index — and only then the game server** (a hashed `~<hash>` request is asked for as the **real path + `?h=`**, because
  the plain-file mirrors have no `~<hash>` directory, and the size is looked up by that real path). A source that fails
  once is **skipped by every miss for 60 s** (`failedSources`): one dead mirror must not cost every file its timeout
  before the server. So **on-demand** art (spine, audio, anything the pre-cache did not cover) is offloaded too, and the
  server is the true **last resort**. The worker reads the index lazily and drops it when the page reports a new
  `revision`. Range requests and non-GET pass through. A cached response drops the origin's `Content-Encoding` /
  `Content-Length` (fetch already decoded the body).
- **`public/js/assetCache.js`** — the policy. Pure, unit-tested: `syncPlan` (per-file diff — download the missing /
  resized, remove the dropped), `cacheIsCurrent` (revision + per-file sizes), `candidatesFor` (mirrors first, server
  last) and `mirrorPath` (a hashed URL → the real path + `?h=`). Every `index.files` lookup goes through
  `unhashedUrl` — the index names the **real** paths while the manifests carry the `~<hash>` segment. `canonicalAssetUrl`
  maps a manifest URL back to that same-origin key (a mirrored `https://relay…/assets/x.png?h=…` included), because the
  worker can only ever serve a same-origin request; `ensureAssets` plans and stores under it and **never records a
  revision when no URL matched the index** (the failure that left `sp-assets` empty while reporting “current”).
  `ensureAssets` also records the files that already landed every 100 files / 5 s, so closing the tab midway does not
  restart the whole pre-cache. Glue: `registerAssetWorker` (+ `navigator.storage.persist()`), `fetchAssetIndex`,
  `ensureAssets` (download the diff), `fetchArtFile` (**try each mirror with a 15 s timeout, verify the bytes against `index.files[url]`, store the
  first good source in the cache under the same-origin URL; else the server**), `assetCacheUsage`, `clearAssetCache`,
  `assetCacheInfo`. Storage keys: `sp.pref.assetMode` (`stream` | `cache`), `sp.assetCache.revision`,
  `sp.assetCache.sizes`.
- **`public/js/assetMirror.js`** — in `cache` mode the served art manifests are **not** rewritten to the chosen mirror
  (`manifestMirrorPrefix()` returns `''`, `initAssetMirror({ rewriteManifests: false })`): a cross-origin image URL
  bypasses the Service Worker, so the cache could never fill *or* serve. The measured chain still serves the
  extension-less routes (`/media`, `/scene`, `/clip`, a full origin only) and is the worker's own miss chain.
- **`public/js/assetSource.js`** — the optional **local origin**: probe `127.0.0.1:3000` / `localhost:3000` for an
  `/asset-index.json` with the **same `revision`**, then point the worker at it (a player who also runs the game on
  their own machine touches the box not at all). Pref `sp.pref.assetLocalSource`.
- **`public/js/ui/assetMode.js`** — the first-visit chooser (`AssetModePrompt`, **default 缓存到本地**; the web-load
  option is labelled **不推荐**) and the 设置 row (`AssetCacheSection`: mode / usage / 立即缓存 / 清除缓存 /
  优先使用本机资源), backed by `js/ui/settings.js`.
- **`public/js/main.js`** `preloadArt` — runs **after the title is rendered** (a background cache warmer, capped at
  20 s); in `cache` mode it syncs through the worker (and skips the boot gate); otherwise it warms the HTTP cache.

**Behaviour matrix.**

| situation | what happens |
|---|---|
| never chose | web load (HTTP-cache warm-up + the boot gate) — **unchanged** from before this feature |
| chose cache, revision current | **nothing is fetched**; the worker serves every art request from the local cache |
| chose cache, revision changed | **incremental**: only the missing / resized files are downloaded (never the whole set); files the server dropped are removed |
| a file: a mirror answers | fetched from the relay / gh-proxy / jsDelivr (pre-cache 15 s, on demand 8 s each), size-verified, then cached |
| a file: every mirror fails | the **game server**, paced at `SP_ASSET_RATE_KBPS`; that mirror is skipped for 60 s |
| a manifest URL is a mirror URL | map it back with `canonicalAssetUrl`, then plan / store / look up by the same-origin key |
| an on-demand file (spine, audio …) | the **same chain on its first request** — mirrors first, the server last |
| a same-revision server runs locally | the **local origin** (the box is not touched) |

**Failure modes.** No Service Worker / Cache Storage ⇒ the mode degrades to a web load; a mirror with a wrong byte size
is skipped and the next source is tried; a file that fails everywhere stays out of `sizes` and retries next boot; the
设置 清除缓存 (or clearing site data) simply re-downloads.

**Persistence.** Cache Storage survives reloads, browser restarts and even the server being down — **verified in a real
browser** (below). It is **not guaranteed permanent**: the browser may evict it under storage pressure, so
`navigator.storage.persist()` is requested (best-effort) to reduce that risk. It is not a release artifact and can be
cleared by the player or the browser.

**How the field test was run (2026-10-13).** Served the dev tree on `127.0.0.1:3100`; chose 缓存到本地; the cache filled
to **2461 files / 138 MB**, revision matching the server; then **stopped the server** and fetched a cached asset — it
still returned **200 / 56,617 B from the local cache**. The default pre-cache is the boot **image** set
(`collectArtUrls(manifest, 'all')`, ~139 MiB); the full index is ~1.3 GB (2026-12-12) and stays **on-demand** (or 立即缓存).

**Testing.** `test/tools/asset-index.test.js` (collection / version / disk pass / mtime cache), `test/ui/asset-cache.test.js`
(`syncPlan`, `cacheIsCurrent`, `candidatesFor`, `fetchArtFile` fallback + size check), `test/tools/asset-rate-limit.test.js`
(the token bucket), `test/ui/title-surfaces.test.js` (allows `public/sw.js`).

### Without a Service Worker (plain-HTTP origins, 2026-10-14; the filed site moved to HTTPS on 2026-10-27)

The chain above is built on a Service Worker, which needs a **secure context**. The production box used to serve
`http://<ip>:<port>`, so the worker never registered there and every byte used to come from the box (the owner's
「此浏览器不支持本地缓存」). Since 2026-10-27 the filed site is `https://strongholdprotocolcsym.top:10785`, so the
worker registers there again and the better chain applies. Three layers still cover an HTTP origin, an old link or a
browser without Cache Storage, and all three stay dormant whenever the worker can register.

- **The image manifests load from the CDN mirror** — `public/js/assetMirror.js` + the static
  `public/asset-mirrors.json` (a plain file: changing the list needs no restart). At boot it probes the mirrors with a
  GET of `/asset-mirrors.json` itself and, when one answers, prefixes the **image** URLs of `data/assets.json` /
  `data/local-assets.json` at load. `rewriteAssetPaths` moves the `~hash` serving segment to a `?h=` query: the CDNs
  cache an image for a week (`jsDelivr`: `max-age=604800`), so a URL without it could serve a stale image after an
  update, while a query is harmless here (only images are rewritten; a Spine atlas and its pages never are). A dev
  origin (`localhost` / `127.0.0.1`) and a mirror that does not answer leave every URL alone — the local 11-stage
  render is byte-identical.
- **An IndexedDB store for the files the page fetches itself** — `public/js/assetIdb.js`. A page cannot intercept a
  request without a worker, so this covers exactly what the game loads through its own code and can therefore serve
  from a `blob:` URL: the **audio** (`js/audio.js` `_buffer`: check the store, else fetch and store) and the
  **battlefield scene bundles** (`render/board3d/load.js`). A `blob:` URL cannot carry a Spine atlas (the atlas names
  its pages relatively), so the Spine models stay on the server / the mirror. Priority is the owner's: `main.js` sets
  the gate to `idbSupported() && !assetCacheSupported()` — the worker wins whenever it can register.

  **The stored encoding is part of the contract.** `fetchScene` writes three kinds and they are not interchangeable:
  `json` is stored as its JSON encoding, while `text` and the buffers go in **verbatim** (`idbBodyFor` / `idbValueFrom`,
  exported so the rule is pinned by a test). Getting that wrong is not a cache miss but silently corrupt data: v1 ran
  `JSON.stringify` over `text` too, so the official gate meshes — the `map/fx` `Start_*.obj` files, the only `text`
  entries the board fetches — came back as a quoted, escaped string, `parseObj` found no mesh, `_buildGates` drew
  nothing, and the **红门/蓝门 disappeared on every visit after the first** (owner report 2026-10-14; the dev harness
  never enables this layer, so `render-demo.html` renders the gates fine and only production was hit).
  **Changing the encoding therefore also means bumping `assetIdb.js` `IDB_VERSION` and dropping the store on upgrade** —
  a browser that cached the old bytes would otherwise keep the bug forever, since the IDB sits under the app.
- **The fallback chain (owner, 2026-10-14).** The order is the `sources` list of `public/asset-mirrors.json`, best
  first: **the owner's own relay** (`https://relay.strongholdprotocolcsym.top:56148` — the 宿迁 box, nginx over a clone
  of this repo's `public/`; unmetered; moved there from the retired Aliyun Beijing box `123.57.150.185` on 2026-10-26),
  then the plain-file CDN mirrors the file lists today (`cdn.jsdmirror.com`, `cdn.bring.cool`, `jsdelivr.b-cdn.net`,
  then `gh-proxy`), then **this server** as the fallback.
  `js/assetMirror.js` installs the first origin that answers and rewrites the manifests' image URLs to it; a fetch that
  fails walks the rest of the chain — an `<img>` through the capture-phase error listener (`mirrorCandidates` /
  `nextMirrorCandidate`), the preload per image, and the audio / scene / clip routes through their own candidate lists
  (the relay's route → the CDN's plain file → this server's route → the file). **Only an error advances the
  chain, never a successful load**: advancing on load re-fetched every image from the next origin, so a cold visit
  pulled the same pictures from the relay, then gh-proxy, then this server, and left the browser cache holding the
  fallback's URL — the next visit re-downloaded everything (measured 2026-10-14: 2465 images from the relay PLUS 686
  from gh-proxy and 340 from this server; after the fix the same visit is 2465/2465 from the relay, and a warm visit
  costs the relay 30 requests instead of 2965 — the cache answers the rest). A **full origin** (`fullSources`) is one
  that also reimplements `/media`, `/scene` and `/clip`; the plain-file mirrors only ever get the files, so with them
  alone every route stays on this server.Verified 2026-10-14: one cold visit moved 95.3 MB / 1820 requests to the relay
  with no 404s (nothing fell back), and with the first two tiers dead a page image still loaded from this server.

  **Since 2026-10-15 the client picks the origin by MEASURED THROUGHPUT** (`js/assetMirror.js`), not by "who answers
  first": at boot it times the origins on **six committed portraits (~110 KB each) fetched in parallel** — the way the
  boot preload pulls art — so the rate is the throughput a player gets, not one stream's latency. **The relay is probed
  first** (the healthy case costs one round of samples) and the remaining sources are probed in parallel only when it
  misses its bar: the relay must clear **0.4 MB/s** (`RELAY_MIN_BPS`), a plain-file GitHub mirror **0.8 MB/s**
  (`MIRROR_MIN_BPS`), otherwise the manifest URLs are left on this server. A fresh reading is reused for
  `SPEED_CACHE_MS` (2 min; `cacheMs: 0` re-measures every call), and the whole list stays as the per-file error
  fallback. The 2026-10-27 change lowered the relay bar from 1.2 MB/s (the six small samples measured ~0.5–0.8 MB/s on
  a working relay whose real 4 MB/clip downloads run at ~1.5–1.8 MB/s) and raised the mirror bar from 0.5 MB/s (the
  jsDelivr mirrors could answer the probe quickly but crawl on real files).

  **Watch it from the console** (2026-10-15): the admin page's 「诊断 → 测速」 (`server/speed.js`,
  `GET /admin/api/speed`, `docs/MATCHMAKING.md` §12.2) times the same origins on the same samples and shows **two
  columns** — the game box's own view and the operator's browser, which is the vantage a player has — plus the origin
  the rule would install right now. That is the quickest way to catch a throttled relay or a dead mirror: each row has
  a bar against the same 0.4 / 0.8 MB/s bars, and `test/client/speed.test.js` re-reads `assetMirror.js` and fails if the
  samples, the bars or the budgets drift apart.

  The console labels the relay by **position** (the first entry of `public/asset-mirrors.json`), not by the origin's
  shape: `labelOf` recognised a relay only as a bare IP, which stopped matching when the relay moved to
  `relay.strongholdprotocolcsym.top:56148` (2026-10-26) and the TLS site needed an `https://` origin first.

  > ✅ **An HTTPS site needs an HTTPS relay — resolved 2026-10-27.** A page served over HTTPS may not fetch `http://…`
  > subresources (the browser blocks them as **mixed content**, silently), so the old `http://123.57.150.185` first tier
  > was dropped on the filed domain and every client fell back to the CDN mirrors. The relay now has a Let's Encrypt
  > certificate on `relay.strongholdprotocolcsym.top` and `public/asset-mirrors.json` lists
  > `https://relay.strongholdprotocolcsym.top:56148` first — `server/assetindex.js` `assetSources()` reads that order, so
  > the Service Worker's chain follows it too. Keep it that way: an HTTP origin first would be blocked on the filed site.
  > See `docs/DEPLOY.md` "域名与 HTTPS".

### The relay (the owner's own art origin)

Since 2026-10-14 the art is served from this fork's own relay rather than the game box. Everything needed to take it
over:

| | |
|---|---|
| host | `103.205.254.40` — 宿迁云 KVM, **Debian 12** (bookworm), 4 GB RAM / 30 GB disk, nginx from 宝塔 (1.26.3); **moved here on 2026-10-26** from the old Aliyun Beijing box `123.57.150.185` (that instance is gone). **Public entry: `https://relay.strongholdprotocolcsym.top:56148`** (the provider's NAT maps 56148 → the box's 8080). HTTPS is mandatory, not a preference: the game page is served over HTTPS and a browser blocks an http origin as mixed content |
| ssh | `ssh -p 57435 root@103.205.254.40` — the box has **no direct public IP**: the provider's NAT maps `57435 → 22`. Authorised by the deploy key `~/.ssh/sp-deploy`. The password was used once at provisioning; the key is the supported way in |
| serves | `/srv/sp/public` through 宝塔's nginx: config `/www/server/panel/vhost/nginx/sp-relay.conf` (included by `/www/server/nginx/conf/nginx.conf`), `listen 80` (internal) and `listen 8080 ssl` (the public entry), `Access-Control-Allow-Origin: *`, `Timing-Allow-Origin: *`. **Certificate**: Let's Encrypt for `relay.strongholdprotocolcsym.top` issued through **DNS-01** (an Aliyun TXT record; ports 80/443 are not reachable on this box). Renewal is **manual** — `certbot.timer` is off because the auth hook must wait for a human to add the TXT: run `/srv/renew-relay.sh` on the box, add the `_acme-challenge.relay` TXT it prints, `touch /srv/acme-go`; `/etc/letsencrypt/renewal-hooks/deploy/reload-nginx.sh` reloads nginx. Automate it by installing a DNS API plugin (`certbot-dns-aliyun`) with a scoped Aliyun AccessKey. **Cache (2026-10-15): anything that carries the content hash is immutable for a year** — the `/…/~<hash>/…` paths, and the plain paths the client's mirror prefix rewrites (they carry the hash as `?h=`, `map $arg_h`); a plain path and the extension-less routes stay at the conservative week. Rationale in the "slows down" note below: the old blanket week made a regular player re-download the ~135 MB cold set whenever the copy lapsed |
| repo | `/srv/sp.git` — a **bare** repository whose `hooks/post-receive` checks the pushed branch out into `/srv/sp` (`git --work-tree=/srv/sp … checkout -f`), so **a push IS the deploy**. `/srv/sp` is that checkout, not a clone: do not `git pull` in it |
| history | fetched from gitee once (913 MB), so a push from the dev machine carries only the new objects. There is **no cron** — the push is the deploy |
| deploy | from the dev machine: `node tools/push-assets-relay.mjs` (host and NAT ssh port are the tool's defaults; `--host` / `--port` or `SP_RELAY_HOST` / `SP_RELAY_PORT` override) |
| config | versioned at [`tools/relay/sp-relay.nginx.conf`](../../tools/relay/sp-relay.nginx.conf) **and installed by the
  hook**: a push copies it to `/www/server/panel/vhost/nginx/sp-relay.conf` when it differs, runs `nginx -t` and reloads
  only when nginx accepts it (a rejected config is restored from the `.bak` and says so). Editing the live file
  directly therefore drifts and is lost on the next push — edit the repository copy and push |

**Routes.** nginx answers the same paths the game server does, so any asset URL can be prefixed with the origin:

| path | file |
|---|---|
| `/assets/**`, `/fonts/**`, `/vendor/**` | the same path under `public/` |
| `/assets/~<hash>/**` (and `fonts` / `vendor` likewise) | the same file with the `~<hash>` segment dropped — it is a
  cache-buster, not a directory (`server/http/files.js` strips it; the client's mirror prefix turns it into `?h=`).
  The hashed rule must come **before** the plain one: nginx takes the first matching regex, and falling into the
  plain one 404s the asset (2026-10-14: that turned every image into a fallback fetch under a different URL, which
  is what kept the browser cache cold) |
| `/media/<path>` and `/media/~<hash>/<path>` | `public/assets/audio/<path>.mp3` — the `~<hash>` segment is a cache-buster the path ignores, exactly like `server/http/media.js` |
| `/scene/<id>/meta` · `/scene/<id>/bin` | `public/assets/local/scene/<id>/scene.json` · `scene.bin` |
| `/clip/<name>` | `public/assets/loading/<name>.mp4` |

**Verify it, do not assume it.** `node tools/check-delivery.mjs` prints the configured origins, which one answered,
the chain the client would use per class, and what each origin's route shapes answer; `--live` adds the check that
matters most — two visits in one browser, where the warm one must come back from the browser cache:

```
Cold visit   requests  2237  ·  fromCache     1  ·  relay 2237  ·  github 0  ·  this server 0
Warm visit   requests  2470  ·  fromCache  2240  ·  relay  230  ·  github 0  ·  this server 0
CACHE-FIRST OK: 90.7% of the warm visit is answered by the browser cache.
```

(Those 230 are the images the cold visit did not reach — the background preload stops at its 20 s deadline — so they are
first fetches, not cache misses: nothing came from gh-proxy or the game server in either visit.)

**When the relay suddenly slows down (the 2026-10-15 incident).** Its real egress collapsed to ~1 Mbps (0.05–0.4 MB/s
single, 0.42 MB/s at 4-way) while the plan advertises **200 Mbps** — the 轻量 console read "峰值公网带宽 1.03 Mbps /
200 Mbps". The site stayed usable with **no deploy**: `js/assetMirror.js` measures the origins, the relay missed the
then-1.2 MB/s bar, and the manifest URLs moved to the **game box** (3–4× faster than the throttled relay). Aliyun's support
lifted the instance's restriction the same day, and the same rule picked the relay back up (measured 2026-10-15:
**7.1 MB/s sustained on a 2.1 MB file, 21.7 MB/s at 8-way** — ~18× the box).

What to check next time, in order:

1. **Measure from a domestic vantage** (the Hangzhou ECS is fine): fetch the same committed file from both origins — for
   example 8 parallel of `/assets/local/scene/act1autochess_m01/scene.bin` (~2.1 MB) — and compare the aggregate MB/s.
   A single small file only measures round-trip latency (that mistake made the fixed relay look slow: one 112 KB sample
   read 0.42 MB/s while six in parallel read 1.9 MB/s).
2. **轻量 console → 流量使用情况 / 带宽 / 监控**: is the monthly traffic package exhausted? Is the bandwidth **峰值
   (peak / burst)** or **固定 (fixed)**? A throttled instance shows a **flat line** in the bandwidth chart.
3. **It is not the DDoS page.** 流量安全's 清洗阈值 is 200 Mbps / 200k pps — a few Mbps of normal traffic never triggers
   scrubbing, and a blackhole makes the IP **unreachable**, not slow. (Recorded because that page was the first suspect.)
4. **Nothing else to do.** The client re-measures on every load (a reading is reused for `SPEED_CACHE_MS`, 2 min) and
   walks the chain on errors, so a source whose quality changes needs **no code change and no restart** — this incident
   is exactly what the speed rule was added for ([`docs/MATCHMAKING.md`](../MATCHMAKING.md) §44).

**Publishing order (owner, 2026-10-14): the relay first, then gitee / github.** The clients hit the relay first, so it
has to hold the bytes before the code that asks for them is published:

```powershell
node tools/push-assets-relay.mjs        # 1. deploy the relay (a push; its hook checks the tree out)
node tools/push-gitee.mjs -m "…"        # 2. then the two mirrors (github primary + gitee)
```
- **Extension-less routes** for the files a download manager (IDM / 迅雷 / FDM) hijacks out of XHR/fetch. The audio has
  had `/media/…` since 0.2.5; the scene bundle and the boot clip joined it:
  **`/scene/<stageId>/{meta,bin}`** (`shared/scene.js` + `server/http/scene.js`) and **`/clip/<name>`**
  (`shared/clip.js` + `server/http/clip.js`). A path with no extension matches none of the download types such a
  manager reacts to — without it the owner's IDM grabbed `…/scene.bin` and the 3D board silently fell back to the
  procedural tiles. The direct `/assets/…` URLs keep working (they are the fallback for a plain static host, which
  `load.js` uses). Tested live: `/scene/act2autochess_m04/bin` → 200, 2,139,668 B; `/clip/boot?v=2` → 200 `video/mp4`,
  immutable.

**The extracted scenes are tracked now** (owner's decision, 2026-10-14). `public/assets/local/scene/**` used to be
git-ignored ("the repository stores no official files"), but the CDN mirrors serve the *primary repository*, so the
74.8 MB of scene bundles 404ed there and every 3D board fell back to this box. `test/data/scene-assets.test.js` asserts the
directory is **not** ignored any more.

**Testing (this fork's additions).** `test/tools/asset-mirror.test.js` (the mirror rules, the `?h=` mapping, the deep
rewrite), `test/tools/asset-idb.test.js` (the store's Node-safe surface), `test/server/short-routes.test.js` (the `/scene/` and
`/clip/` mappings + live requests against the routes).

**Why not Gitee / GitLab.** Their **raw** endpoints send **no `Access-Control-Allow-Origin`**, so a browser `fetch` is
blocked, and Gitee **Releases 403** hotlinks — so neither can be a *browser* download source. Gitee stays the **code
mirror** and the human-facing **package download** links only. (gh-proxy and jsDelivr were both verified to serve our
primary repo with `ACAO: *`.)

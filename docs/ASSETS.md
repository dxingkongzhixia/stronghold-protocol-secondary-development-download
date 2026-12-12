# Assets: sources, layout, manifest, credits

<!-- doc: role=reference status=current -->

Owner: `tools/fetch-assets.mjs` and `tools/assets/*`. Research background: `docs/research/07-assets.md`.

All art, Spine models and audio are **committed to this (public) repository** (GitHub primary + Gitee mirror) as of 2026-10-08, so a plain clone runs
with no fetch step (`public/assets/**`, `public/fonts/**`, `public/vendor/**`). They used to be git-ignored and
downloaded at install time; that fetch is now optional, for pulling upstream art that changed after the last commit.
The art is (c) Hypergryph / Yostar.
Everything the client needs is listed in **`data/assets.json`**. The client should only request URLs that appear in that manifest.

> **Navigation.** Running · What is downloaded · Post-processing · Manifest schema (`data/assets.json`) · Verification · **Local asset cache & CDN mirror download chain** (incl. *Without a Service Worker* and *The relay*) · 本地客户端来源 · Licensing and credits. Battle effects: see the "Battle effects" section (the two-tier FX system).
> See also [`docs/OUR-FEATURES.md`](OUR-FEATURES.md) §2 / §3 (the fork-only FX and local-art pipeline) and [`docs/QUERY-INDEX.md`](QUERY-INDEX.md).

## 分册 / Parts

> 本页保留导言与文档地图；正文按原顺序分册，引用仍写作 `ASSETS` 的节名。

| 章节 | 文件 |
|---|---|
| Running | [part-01-running.md](assets/part-01-running.md) |
| What is downloaded | [part-02-what-is-downloaded.md](assets/part-02-what-is-downloaded.md) |
| Post-processing | [part-03-post-processing.md](assets/part-03-post-processing.md) |
| Manifest schema (`data/assets.json`) | [part-04-manifest-schema-data-assets-json.md](assets/part-04-manifest-schema-data-assets-json.md) |
| The committed manifest and the served manifests | [part-05-the-committed-manifest-and-the-served-manifests.md](assets/part-05-the-committed-manifest-and-the-served-manifests.md) |
| Verification | [part-06-verification.md](assets/part-06-verification.md) |
| Local asset cache & CDN mirror download chain | [part-07-local-asset-cache-cdn-mirror-download-chain.md](assets/part-07-local-asset-cache-cdn-mirror-download-chain.md) |
| 本地客户端来源（owner 提供，2026-10-06） | [part-08-owner-2026-10-06.md](assets/part-08-owner-2026-10-06.md) |
| Licensing and credits | [part-09-licensing-and-credits.md](assets/part-09-licensing-and-credits.md) |

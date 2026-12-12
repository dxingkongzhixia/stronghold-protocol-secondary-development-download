# 卫戍协议：盟约 — Web Remake · Architecture & Contracts (DESIGN.md)

<!-- doc: role=rules status=current -->

> **Reading order:** start with [`RULES.md`](RULES.md) for the rules entry and authority order. This file is the
> **permanent section registry** (§0–§33) and points to the current rules in [`design/`](design/) and the per-release
> evidence in [`history/`](history/). Section numbers never change.

This index + the current rules in [`design/`](design/) are the **normative source** for every implementer. Research lives in `docs/research/` (start with `00-INDEX.md`; where a research file's body and its "Addendum (critic)" disagree, the addendum wins). When this document and research disagree, **this document wins**; when this document is silent, follow research; when both are silent, choose the simplest faithful behaviour and write it down in the module's header comment.

Language: player-facing text is **Simplified Chinese** by default, with an English switch since 0.2.0 (§25.2, docs/I18N.md: UI strings through `t('中文')`, game texts from the official Chinese data or the official EN client's). Code, comments and identifiers are English.

Versions: the first public release was **0.1.0** (2026-10-02, the state of §0–§20.15); the releases after it add the player feedback and GitHub reports — 0.1.1 §21, 0.1.2 §22, 0.1.3 §23, 0.1.4 §24 — and **0.2.0** (2026-10-07; `CHANGELOG.md`) the maintainability refactor, two languages, 补位, 自选编队 and their fidelity work — §25. The 0.2.x lines (0.2.1 §26 … 0.2.6 §31) and **0.3.0** (§32) follow the same pattern, and **§33** holds the official battle-effect format that work introduced; the release the code is running is `shared/constants.js APP_VERSION` (`package.json` agrees) and `CHANGELOG.md` is the player-facing list. The labels v1 / v2 / v2.1–v2.5.2 in §0, §14–§20 and in the BALANCE / SIM comparisons name the design generations and the private playtest builds that came before it; they are kept as history.

Official battlefield scenes (0.2.5; see [`docs/ASSETS.md`](ASSETS.md) and [`docs/UPSTREAM-MERGES.md`](UPSTREAM-MERGES.md)) are **optional local art**: the client renders a stage's extracted official scene (`public/js/render/board3d/load.js` `loadScenePack`, `scene.js` `setScenePack`) and keeps the procedural metal tiles when a scene is absent. The extracted scene packs have been committed under `public/assets/local/scene/` since 2026-10-14 (the original bundles are not stored); `tools/setup.mjs --scenes` refreshes them.

> **How to use this index.** Section numbers are global and permanent. Find the file that holds a section in the table below; the current rule lives in `docs/design/`, the per-release evidence in `docs/history/`. Any `DESIGN §N` cited in code, tests or docs is checked against these headings (`test/docs/docs-paths.test.js`). See also [`docs/QUERY-INDEX.md`](QUERY-INDEX.md) (topic → file).

---

## Where each section lives

Section numbers are global and never change: code, tests and the other documents cite them as "DESIGN §N". The
current rules by area are in `docs/design/`, the per-release revisions (the evidence behind each rule) in
`docs/history/`. When a revision changes a rule, the rule in `docs/design/` is rewritten too (the revision lists the
normative lines it rewrote).

| sections | file | content |
|---|---|---|
| §0, §1, §2, §11, §12 | [design/overview.md](design/overview.md) | Scope, stack, repository layout, quality bar |
| §3, §4 | [design/geometry-time.md](design/geometry-time.md) | Coordinates, fields, geometry and time |
| §5, §7 | [design/engine.md](design/engine.md) | The battle engine (server/sim) and content modules |
| §6, §16 | [design/match.md](design/match.md) | The match and meta engine (server/match), operator loadouts |
| §8, §14 | [design/network.md](design/network.md) | The network protocol and client-side combat |
| §9, §10, §13, §15 | [design/client.md](design/client.md) | Rendering, UI, local-client art, the 3D board |
| §17 | [history/v2.2-playtest3.md](history/v2.2-playtest3.md) | User playtest #3 (v2.2) |
| §18 | [history/v2.3-playtest4.md](history/v2.3-playtest4.md) | User playtest #4 (v2.3) |
| §19 | [history/v2.4-playtest5.md](history/v2.4-playtest5.md) | User playtest #5 (v2.4) |
| §20 | [history/v2.5-playtest6.md](history/v2.5-playtest6.md) | User playtest #6 (v2.5) and its follow-ups, up to 0.1.0 |
| §21 | [history/0.1.1.md](history/0.1.1.md) | 0.1.1 — player feedback after 0.1.0 |
| §22 | [history/0.1.2.md](history/0.1.2.md) | 0.1.2 — GitHub issues after 0.1.1 |
| §23 | [history/0.1.3.md](history/0.1.3.md) | 0.1.3 — community reports after 0.1.2 |
| §24 | [history/0.1.4.md](history/0.1.4.md) | 0.1.4 — community reports after 0.1.3 |
| §25 | [history/0.2.0.md](history/0.2.0.md) | 0.2.0 |
| §26 | [history/0.2.1.md](history/0.2.1.md) | 0.2.1 — after the 0.2.0 release |
| §27 | [history/0.2.2.md](history/0.2.2.md) | 0.2.2 — after the 0.2.1 release |
| §28 | [history/0.2.3.md](history/0.2.3.md) | New content and community fixes |
| §29 | [history/0.2.4.md](history/0.2.4.md) | Community follow-up |
| §30 | [history/0.2.5.md](history/0.2.5.md) | Community follow-up |
| §31 | [history/0.2.6.md](history/0.2.6.md) | Host bandwidth (layers 0 and 1) and community follow-up |
| §32 | [history/0.3.0.md](history/0.3.0.md) | 0.3.0 |
| §33 | [design/vfx-format.md](design/vfx-format.md) | Official battle effects (特效): the extracted format |

> **0.4.0** has no new permanent DESIGN section: the plugin / Keel system is specified by [`PLUGINS.md`](PLUGINS.md), [`PLUGIN-API.md`](PLUGIN-API.md), [`PLUGIN-DSL.md`](PLUGIN-DSL.md) and [`keel/`](keel/); the release history is in [`CHANGELOG.md`](../CHANGELOG.md) and [`UPSTREAM-MERGES.md`](UPSTREAM-MERGES.md).

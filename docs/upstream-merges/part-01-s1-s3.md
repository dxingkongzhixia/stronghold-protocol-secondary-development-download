# UPSTREAM-MERGES §1–§3 — feedback5 — the full upstream merge (2026-10-07)

Part of [UPSTREAM-MERGES.md](../UPSTREAM-MERGES.md)

## 1. feedback5 — the full upstream merge (2026-10-07)

**What it was.** The big upstream drop: `origin/master` at **`1303321` (v0.2.0)**, **383 commits / 848 files** —
v0.2.0 itself (补位 / 自选编队 / i18n / custom hotkeys / lite package), the four new languages (English, 日本語,
한국어, 繁體中文), the R19A–R19G community-fix stream and the CB1–CB5 community-report stream, plus the Boss and
asset work.

**Result.** Merge commit **`e3bd9de7`** (`merge upstream feedback5 (383 commits) …`), parents = our pre-merge
`1557a5a` + upstream `1303321`. Resolved block-by-block; no whole-file side was taken.

**Kept (our side):**

- **All six custom operators** at the time (阿斯卡纶 / 结城理 / 予愿安洁莉娜 / 澄闪 / 娜仁图亚 / 望) — data, kit,
  art, voice, tests, count assertions.
- **Option A — the shop chess win on a name clash**: upstream ships the same five names as *自选* (`ops/op-*.js`);
  upstream's five duplicate files were dropped, keeping our shop chess.
- **Our bond strip** (banned members hidden / counted, not upstream's "show + disable badge").
- **The §22 blacklist** (see §0) — #149 excluded, 最近的同盟 removed for good.

**Structural moves (upstream refactors we carried our changes into):**

- `kits/tier{1..6}.js` → one file per operator `kits/ops/chess_char_<…>-<codename>.js` + `kits/index.js`
  (`KIT_FILES` / `STANDIN_KIT_FILES` / `OPERATOR_KIT_FILES`); shared helpers in `kits/shared/tierN.js`.
- `docs/DESIGN.md` became an **index**; current rules in `docs/design/*.md`, revisions in `docs/history/*.md`.
- Broad split of `server/sim/Battle.js`, `server/match/Match.js` / `PlayerState.js`, `server/index.js` into thin
  façades + method modules.

**Conflicts and how they were resolved.** Kits (ours landed in the new per-operator files and `KIT_FILES`); the
bond strip; the i18n sweep (our new/kept Chinese strings wrapped in `t()`, module-level tables kept `N_()`);
the local-client token Spines (our extractor added 39 tokens / 117 files).

**Golden.** Regenerated on the merged tree; the merge commit's record (see §33) and the subsequent CB/R19 streams
enumerate every moved scenario.

**Verification.** `_merge-scratch` full `node --test`: **5110 / 5102 pass / 0 fail / 8 skip**;
`node tools/kit-coverage.mjs` **301/301 skills, 118/118 chess**; `node tools/build-data.mjs --offline` clean. The
working project passes the same except the two `git ls-files` suites (`docs-paths`, `package`) that need a `.git`.

**Local commits.** `e3bd9de7` (the merge) and the post-merge fixes `d2def363` → `7ef2607d` (docs §33, remove
最近的同盟, 望 棋子 auto-placement, funnel drones, 结城理 formats, 澄闪 浮游单元, kalts2, the unite arena, the
two-tier battle-fx system, the asset sources, the local-art pipeline, `push-gitee.mjs`, `ARMOR`/review fixes).

Full write-up: [`docs/MATCHMAKING.md`](../MATCHMAKING.md) §33.

---

## 2. feedback6 — selective (2026-10-07)

**What it was.** Upstream's feedback6 line, released as **v0.2.1 (`c2a2ef77`)**. The upstream R21 stream is a set
of community rules (R21A…R21P + `fb6-diy-esc` + `fb6-small-fixes`). We took a **selective** subset.

**Taken (upstream hash = the commit as it sits in our history):**

| Upstream commit | Rule | Our golden move | Local commit |
|---|---|---|---|
| `322cd877` R21A | a 突袭 member may land on a teammate's half when both halves of a field are taken (two-helper 联防 and the Final Assault / Hidden Core pair); a lone helper's empty half, a solo boss field's other half and the hand/temp rows stay closed | 8 scenarios (boss pair fields + `coop4-ABYSS-7`) | `322cd877` |
| `11b05091` R21E | 外勤医疗 Touch casts 恳切福音 on an injured ally inside its 5‑2, and the Touch card is an operator card | `roster-041`, `coop2-NORMAL-14-standins` | `11b05091` |
| `dd3cb3c4` R21E | an operator's 凋亡 burst drains the official 技力 (stored charges included) | 5 (fields + `diy-058/059`) | `dd3cb3c4` |
| `6a081266` R21E | a refresh runs the 刷新时 特质 of the chess that stood on the board / in the hand when it happened | unchanged | `6a081266` |
| `8ae8c4e4` R21H | the round's enemy effects reach the 频次 器物 and the leaders' mid-fight summons | 74 | `8ae8c4e4` |
| `c44f2ad6` R21D | a consume-on-equip item on a full carrier opens the replace dialog and replaces the picked item first | 10 matches | `c44f2ad6` |

**Skipped (not taken at that time):**

- **R21B** (联防 on the round's battlefield) — **ours already did this** (`14b58ec1` / `1fa045bf` / `9ddce457`,
  `docs/MATCHMAKING.md` §35.4 reverts upstream #41's escaped map).
- **R21C** (自选 picks in bond member lists), **R21F** (enemy flyer hover), **R21G** (held control messages),
  **`fb6-diy-esc`** (Esc in the 自选 picker), **`fb6-small-fixes`** — not part of the selective set (where the
  behaviour was wanted it is present in `ours` by another route or arrived later).
- **R21P 满潜** — not merged **in this batch**; **superseded by the v0.2.6 whole-branch merge (§11): the fork keeps it (§0)**.

**Conflicts.** The R21E Touch card reads our `tokens.json` record; every golden was regenerated on the merged
tree and the R21 streams' moves were kept. Local: `8fa90abb` (feedback6 selective: regenerate the golden corpus
for R21A / R21E×3 / R21H / R21D).

**Our own version bump** at this stage: the fork went from the merged `0.2.0` toward its own `0.3.0` (the next
section). Upstream's own release tags `v0.2.1`/`v0.2.2`/`v0.2.3` exist in the store as upstream objects; our fork
does not bump to them.

---

## 3. 0.3.0 — our own feature release (2026-10-08/09, not upstream)

0.3.0 is **ours**, not an upstream merge — but it sits between the merge batches and is the state the next batches
were applied on top of. It brought the lobby community (更新日志 / bug提交 / 公开房间), the 8th custom operator
**克莱门莎** (`char_4231_clemnt`), room text chat (等待室 + 局内 临时气泡), the 凯尔希·思衡托 S2 特效 fix, the
official battle-fx art (two-tier system for the whole roster + our operators), and it bumped `APP_VERSION` to
`0.3.0`. This work is 0.3.0/**deployed** and is documented in [`CHANGELOG.md`](../../CHANGELOG.md) 0.3.0 and
[`docs/MATCHMAKING.md`](../MATCHMAKING.md) §36–§38 + [`docs/OUR-FEATURES.md`](../OUR-FEATURES.md) §1–§7.

---

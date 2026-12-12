# PLUGINS §15 — The studio and the tools

Part of [PLUGINS.md](../PLUGINS.md)

## 15. The studio and the tools

Someone who does not write code makes, previews and packs cosmetic and gameplay plugins in the browser; someone who does gets a
schema, findings in plain words and hot reload. The design is DESIGN §32.9; the beginner's guide (Chinese) is
[PLUGIN-GUIDE.md](../PLUGIN-GUIDE.md), the guide for AI agents `plugins/AGENTS.md`.

**The studio 插件工作台** — `http://<server>/studio/` of a running server (`server/studio/`, its page `public/studio/`):

- **Who may open it**: this machine and the local network only (`server/studio/gate.js`). The socket's peer **and**
  every address a forwarding header names (X-Forwarded-For — every hop —, X-Real-IP, CF-Connecting-IP, True-Client-IP,
  X-Client-IP, X-Cluster-Client-IP, Fastly-Client-IP, Forwarded's `for=`) must be loopback or private-network addresses
  (`server/net.js isLocalIp`); an address that cannot be read refuses too. That is stricter than `clientAddress`, which
  picks one header for the limits: a proxy that sets one header passes the others a visitor sent, so a header can refuse
  a request but never admit one, whatever `TRUST_PROXY` says. Anyone else — also a public visitor a tunnel or proxy on
  this machine names — gets the 404 page of a page that does not exist, at the page and at every API route. The Host the
  browser asked for must be a local address or a local name (a loopback or private IP, localhost, `*.localhost`, a
  machine name without a dot, `*.local`, `*.lan`, `*.home.arpa`, `*.internal`, or a name `SP_STUDIO_HOSTS` lists), so a
  web page whose own name was made to point at the machine (DNS rebinding) cannot reach it, nor a browser that reaches it
  at a public address; a change (POST, PUT, DELETE) carries the header `X-SP-Studio: 1` and, when the browser names one,
  the studio's own origin — the studio never answers a cross-origin preflight. `SP_STUDIO=local` allows this machine only
  (the peer and every forwarded address loopback), `SP_STUDIO=off` switches the studio off [ASSUMED: on for the local
  network by default]. What no address check can see — a **raw TCP tunnel** on this machine (frp `tcp`, `ssh -R`, ngrok
  `tcp` …) hands a visitor's bytes over from this machine itself with no forwarding header, and a client that is not a
  browser writes any Host — is what **the studio's key** is for (`server/studio/key.js`): every change carries it in the
  header `X-SP-Studio`, a wrong or missing one is refused (`PLUGIN_STUDIO_KEY`), whatever the address. The server prints
  the studio's address with the key is `http://localhost:3000/studio/#key=…` (the key is in `plugins/.studio-key`; the startup banner does not print it);
  the page keeps it in its browser (localStorage, taken out of the address bar) and asks for it when it has none (paste
  the printed address into the bar at the top). The key is kept in `plugins/.studio-key` (128 random bits, the owner's
  only; the same across restarts — delete the file for a new one). Reads — the page, the list, a plugin's allowed data/art files — need no
  key (script source in the plugin state does require it), so a visitor through such a tunnel can see the plugins but change nothing; `SP_STUDIO=off` hides them too
  [ASSUMED: the key file, reads without the key]. The watch and the rooms' rule (below) start with the first request
  that carries the key, never with a mere visit.
- **新建插件**: a template — 换头像 / 立绘 / 图标 (`art`: an operator's avatar, E2 avatar, portrait, E2 portrait; a summon's
  avatar, an enemy's icon, an item's, a bond's, a strategy's icon, an interface picture), 换 Spine 模型 (`spine`: an
  operator's front and back model, a summon's or an enemy's), 换语音 (`voice`: every battle line of an operator, Chinese and
  Japanese dub), 换音乐 / 音效 (`audio`: a music track with its intro, a leader's music, an interface or battle sound, a
  unit's own sounds) —, what it changes found by its **official name** (`server/studio/targets.js`: operators, summons,
  enemies, items, bonds, strategies, interface pictures, music, sounds, each with its picture), a name; the id is made
  from it (a legal one nobody has, editable). The folder gets `plugin.json` and a README. Art/audio targets start with an original CC0 sample in the first slot; other cosmetic templates remain empty until filled. No game file is copied. More templates and targets join a plugin with
  「添加替换内容」 (an operator's avatar, model and voice in one plugin); the page keeps what it shows in the dot file
  `.studio.json` of the folder (never listed, served, checked or packed; a plugin made by hand gets its sections read
  off its overlay).
- **0.3.1 presentation templates**: `theme` (personal cosmetic, `theme` permission) edits every allowlisted
  colour/time/easing token with its default, a per-token reset, and reversible live styling of the studio root.
  `notices` (personal cosmetic) edits up to 20 announcements, title ≤80 and body ≤2000 Unicode characters, optional
  calendar date and complete translations; preview uses the popup's plain-text localization/fallback reader.
  `skins` (cosmetic, assets.add + assets.override) edits an operator's outfit list and existing image/Spine slots;
  `isSkinKey`, 64 outfits, 64-character name/group limits and picker fallbacks remain §9 / SKINS.md's rules.
  [ASSUMED] Skin metadata is saved before slot changes; the full UTF-8 hex skin key separates upload directories.
  Reused keys allocate a fresh numeric-suffix directory when another skin references the destination, including
  partial Spine uploads. Retired files are retained. FX images are staged with the form, then saved together.
  Slot uploads/clears hydrate the next form draft, so a subsequent save/rename retains present media and never
  resurrects a cleared asset. Other manifest metadata and unrelated art remain untouched.
  `fx` (content) creates an immediately playable carrier borrowing an official kit and an original CC0 sheet
  [ASSUMED], then edits official unit/skill mappings or flipbooks and phase bindings (§9 Operator effects).
  The existing target picker searches only units in the local effects index for the former; a missing index
  is explained. [ASSUMED] The local index reader caps its JSON at 16 MiB. Borrowed effects remain 3D-only;
  flipbooks play in both board modes through the existing trial replay, including unsaved form parameters.
  The controls use the runtime bounds (frames 1–256, cols 1–frames, fps 0.1–60, anchor 0–1, scale .01–8,
  normal/add, boolean loop); the loader also checks PNG dimensions and cell divisibility. [ASSUMED] At most
  128 books and 60 unique slot/phase rows (10 × 6); dangling effects are refused. Compiled particle files
  remain supported by the existing file interface. No new runtime plugin field, permission or studio route.
  All four templates use one editor module and the same theme/notices/overlay/effect validators as the checker;
  invalid values are not silently clamped. See the Chinese guide's four subsections for the complete workflow.
  Review save contract: all presentation forms hydrate current manifest/record declarations. Saves use the shared
  three-way delta merge, retaining extra declarations, hidden FX settings and unchanged JSON token bytes. FX/skin forms refuse
  string `assets` declarations with 409 (edit the referenced document directly). The complete merged folder, dependencies
  and staged media must pass the strict checker before a form save; invalid retained content and empty notice-only
  plugins are refused with contextual errors. Skin slot uploads and the files PUT route instead require **no new problems** (the 0.3.0 art, model, voice
  and audio slots, and a bond's icon, still write directly and show the check afterwards):
  candidate strict findings must already exist in the live folder, compared as a multiset of exact code,
  location (where/file) and finding text/reason. Each existing finding excuses at most one identical candidate finding.
  [ASSUMED] Changed numbers within a reason (for example a measured folder total) count as a new finding and refuse
  the upload. Content JSON is composed with `checkDataOnly` independently of asset problems; malformed documents
  produce findings without executing author code. This permits repairing several missing images one at a time;
  PNG/Spine bytes on these validated upload paths must independently validate each time.
  Cosmetic validation does not load gameplay tables. [ASSUMED] Candidates use dot-prefixed `.sp-studio-*` directories
  inside the real plugins directory (same volume); the registry excludes dot names. A complete initial walk refuses
  all links, including hidden ones, before staging any files. Unchanged regular files are hardlinked, with
  `COPYFILE_FICLONE` copy fallback; the three-way merge reads only JSON/HTML documents. [ASSUMED] Revision
  checks hash document bytes and use size/mtime/inode for other files, avoiding main-process media reads. Only requested writes face
  studio per-file limits, so an installed file over 64 MiB remains editable when untouched. Candidate totals retain
  the 200 MiB / 5000 file limits. Changed media precedes plugin.json in the rollback-protected atomic commit;
  all success/error/timeout paths remove the candidate. HTTP staging and complete checks run in disposable children
  [ASSUMED: at most two jobs, 20 seconds each, 512 MiB V8 heap]; cleanup is asynchronous.
  Skin-slot and files-PUT Spine uploads use the packer's skeleton/atlas readers and rebuild clip metadata.
  PNGs uploaded through skin slots, files PUT or staged FX forms check signature, raw ASCII-letter chunk types,
  legal IHDR colour/depth/interlace fields, chunk CRCs, palette and end ordering, and inflate zlib with an exact
  scanline-size bound (including Adam7 passes), then checks scanline filters. [ASSUMED] Decoded scanlines are capped
  at 256 MiB. Only declared effect sheets use non-interlaced 8-bit RGB/RGBA ≤2048 per side; inline and file-backed
  overlays both identify them. Upload decoding recognizes `.PNG` too; FX paths retain lowercase `.png` / `.json`.
  The 0.3.0 art/model/voice/audio slots and a bond's icon keep their direct writes, without this media validation gate.
  Other validated PNG art accepts all legal depth/colour combinations and Adam7. Pending FX FileReader completions merge into the latest draft; save stays disabled until
  all reads finish. Trials accept the same 160 MiB request body as authoring. [ASSUMED] Newly staged replay images
  are embedded as PNG data URLs, at most 8 MiB compressed image bytes total within the existing 16 MiB result cap;
  they remain available for the replay's lifetime after temporary files are removed. Saved images retain ordinary
  preview URLs. FX carriers retain supported damage/attack fields and bind their equipped default
  skill; sources requiring owner-specific summons or differing per-form top-level attack metadata are explicitly refused [ASSUMED: compact-format limitation].

- **Slots**: every place a template fills, the installation's art beside the plugin's. Files dropped on a slot (or
  picked) go into the plugin folder under the slot's name — `art/<key>/avatar.png`, `spine/<key>/front/<key>.skel` and
  `.atlas` under one name with the atlas's pages by their own names and `textures` read from the atlas,
  `voice/<key>/cn/<line>.mp3` (several: `_1`, `_2` …, played in turn), `music/<key>/loop.ogg` and `intro.ogg` — and the
  overlay names them; a file the slot named before and nothing names now is removed (also when a reference takes its
  place). A track keeps the part not sent (「放入前奏」 adds the intro to its loop; a new loop keeps the intro; two files at
  once: the one named `intro…` is the intro). A model's new skeleton comes with its atlas, unless the model already sits
  under the slot's own name; the atlas's page names must be plain names (they are the files' names). 「用已有的素材」
  borrows the installation's own art instead (`{ "ref": "<key>" }`, found by name); 「恢复原版」 empties the slot.
- **Findings**: the server's own checks (`server/plugins/pack.js checkPluginFolder` — exactly what the registry and
  `tools/plugin.mjs check` run), each in plain words beside the slot or field it is about (its `at` path), with what to
  do, the technical line folded under it and — where the error catalogue has one — 「一键修复」: the missing permission
  added, an unused one removed, `manifest` / `version` / `app` / `api` / `scope` set, an unknown field removed, a write
  the installation cannot resolve removed, the model's pages put into `textures`, the lock packed, a file of a type the
  plugin may not carry moved out to `plugins/_moved/<id>/` (never deleted).
- **Preview**, with the original beside the plugin, drawn by the game itself (`public/studio/js/preview/`): the
  battlefield view (`render/app.js`, the official board when installed) with the operator, summon or enemy on the board of
  the preparation phase or in a battle, playing the role picked — 待机, 移动, 攻击, 技能 (S1–S3), 眩晕, 倒下, 部署 — fed as a
  real battle feeds it (b.snap tuples and b.ev events), front or back model; the card picture of the shop and the bench
  (`ui/gameComponents.js UnitThumb`, also the E2 one) and the portrait in the detail card (`ui/detailPanel.js
  ChessDetail`); every voice line, track and sound with its play buttons. The plugin's art is the temporary composition
  of the plugin as it is now (`GET /studio/api/plugins/<id>/preview`, `server/studio/preview.js`) — also while it has
  problems and before it is packed (a model's clips are then read from the skeleton itself) — laid over the page's own
  manifest under keys of their own (`<key>~plugin`), so one renderer draws both; a new preview redraws in place.
- **信息 / 文件 / 清单**: the basic fields (name, description, version, authors, licence, credits — where the art comes
  from —, homepage, who may switch it on), every file of the folder (the ones nothing uses marked, each removable),
  `plugin.json` itself for those who prefer to write it.
- **打包并下载**: `plugin.lock.json` written (the packer of `tools/plugin.mjs pack`), the folder checked, and the zip
  downloaded — `<id>-<version>.zip` holding `<id>/…`, every file but dot files, deterministic (the same files give the
  same bytes: a zip can be pinned by its SHA-256). The packer does not screen for official game files (the owner's
  decision of 2026-10-13): what a plugin carries is its author's responsibility — and §1 still asks never to put them in.
- **删除所选** (removing several plugins at once, `public/studio/js/remove.js`): a checkbox beside each plugin of the
  list (disabled for a folder that is a symbolic link), 全选 / 清除选择, and 「删除所选（N）」, disabled with nothing
  checked. The confirmation names the plugins (name and id) and says where they go; confirmed, each folder moves to
  `plugins/_removed/<id>-<UTC YYYYMMDD-HHMMSS-mmm>/` (-2, -3 … when taken) — nothing is deleted: moving a folder back into
  `plugins/` under its id restores the plugin, and `plugins/_removed/` is never read (a `_` folder, like `_replaced/` of a
  forced install and `_moved/`; it grows until the owner empties it). A plugin **in use** stays where it is: one an open
  room's plugin set lists — the plugins its host switched on and the ones switched on for them (「自动」), which a running
  match plays too (`server/lobby.js` `room.content.plugins`: the place that knows it). A player's personal cosmetic or
  interface plugins live in that player's browser alone (localStorage), so the server sees no use of them: a removed one stops
  applying there (the catalogue no longer offers it) and applies again once restored. Nor do `plugins/config.json`'s
  `default` list or a trial of the bench count: a room created afterwards logs that a default plugin cannot be applied,
  as for any default that is missing, and a trial reading the folder fails like one whose folder changed [ASSUMED]. The
  list follows at once (the change event), the plugin open on the right closes, the note above the list says what went
  (and takes the keyboard focus), and every plugin left in place is shown with its reason — the error catalogue's words,
  the room's code for one in use — and stays checked.

**Gameplay templates.** `new <template> <id>` and the browser share one server module per template;
`--options <json-file>` supplies the same options as the wizard. `numbers` exposes existing numeric stats/blackboards
by official target name (operators, enemies, bonds and items), with original values and the C6 10×/64 cap on blackboards.
Default skill copies are patched together. The editor reads `officialBbRange` from the shared official bounds; saves reject values outside that range or below its positive step floor. Folder checks apply patches to available official records and run the same `appendOfficialBounds`; dependency-only paths still need the full C1 composition check. `operator` generates a compact normal/elite pair with namespaced IDs;
name, profession/branch, rarity/tier and both forms' stats are editable. Its kit source is an official kit picked by
name (the server resolves the actual registry key), JSON SkillSpec or DSL. `art.ref` borrows installed art.
`dsl` defaults to a compact caster (`kit.dsl`) and `dsl/income.json` prep example; it also offers the five PLUGIN-DSL §7 starting points and structured skill/talent/condition/action/target/value controls;
`meta` offers prep triggers and funds/layers/items. The page calls the real `validateDsl` and explains its codes.
`mode` inherits an official mode with economy, DP and timers/round preparation overrides. `ui` wraps `_template/ui`
with title/slot fields and the game's **same pluginFrame host**, opaque iframe origin, fake data and volatile storage.
`script` copies `_template/script`, rewrites namespaces, and includes the harness test; the page displays source read-only
and directs the author to an editor. The generated folder carries no official art.

Wizard state lives in `.studio.json` under `authoring`, independent of cosmetic sections. `GET …/plugins/<id>` adds
`authoring` (including a revision hash), a UI catalogue `frame`, and a script's text `source` only when the request carries the studio key. Unkeyed reads contain metadata only.
`POST …/plugins/<id>/authoring` saves `{template, target, options, revision}`; external changes invalidate the revision
(`PLUGIN_STUDIO_CHANGED`). Only generated templates may write `.html/.js/.css`; generic file PUT and studio file GET
still refuse executable sources. A UI preview loads the registry's sandboxed `/p/` route.
`GET /studio/api/authoring?template=&target=` returns official numeric fields/reference records/modes;
`GET …/dsl-example?name=&id=` returns a starting point; `POST …/validate-dsl {spec}` returns the real validator's result.
Generated DSL is checked again before new/save writes (including `kit.dsl` and prep host keys); rejected specs leave the saved files unchanged. The form reports failed validation requests, and save revalidates its current spec and checks `ok` before writing. All templates pass strict check/pack and data templates compose through C1; the DSL caster is tested in battle, and generated prep effects in a real match-host round. The original single-battle presets do not dispatch prep events; the five templates below add an explicit isolated exercise.

**0.3.1 gameplay forms (§34.29).** Each has a server template and a page editor, with official-name search,
bounded numeric inputs, selects and editable lists. No hand-written JSON or new HTTP route is required:

| Template | Fields and generated content |
|---|---|
| `bond` | Name, description, 1–16 ascending thresholds (1–100), count mode, core/extra, 1–64 distinct operator members, effect tier, prep DSL and member talents. Generates a bond record, membership patches, prep spec and additive operator traits, preserving official kits. Original CC0 icon in the existing art slot; save the form before uploading/borrowing an icon. |
| `item` | Official normal item, optional elite pair, name, description, prices (0–1e9), tiers (1–6), shop visibility/exclusion/order, and existing buffs' numeric blackboards with official caps. Generates complete records preserving supported handler/effect identity and normal/elite links. No new buff handler can be introduced. |
| `trait` | Official operator, explicit replacement checkbox, Chinese text and optional en/ja/ko/zh-TW texts, battle talents and all eight operator prep hooks. `elementBurst` exposes element/targetOnField/selfOnField; layer caps 1–1000000 and gainItem count 1–64 follow the trait validator. The common spec applies to both forms. |
| `offers` | Hook list, any/list/every/range rounds, 1–6 slots, 0–2 refreshes, window seconds, quorum, timeout, prep deferral, and 1–128 local cards with labels/icons and closed grants. The template owns `offers/cards.json`; cards supply their individual grants. |
| `rules` | Four selects from `RULE_SWITCHES`, with descriptions. Inherit omits a declaration; other choices explicitly declare it, including official defaults. |

`POST validate-dsl {draft:{id,template,target,options}}` checks a temporary plugin with the folder checker
and data-only composer. Existing drafts reopen current document fields and merge only form changes; extra fields,
records, declarations, needed permissions and assets survive. Unchanged JSON text retains its original bytes.
Validation, save and unsaved trial share the complete merged folder, including retained files and required
dependencies; errors occur before any installed file is written. Bond samples read binary SP_PLUGIN_RESOURCES
resources when configured. Item params are rebuilt from final buffs with the data builder’s first-key-wins semantics
(strings override numbers within one buff); inherited MAGIC and buff-less morph items are supported, with pairing
disabled when the base has no elite form.
`POST trial` accepts an optional `exercise:{round,at,hook,elite,actions}` for these templates. The existing child
bench returns `exercise` alongside the replay: before/after funds, pending funds, refreshes, layers, inventory,
rules, open windows and action outcomes. It executes actual Match offer grants, seeded refreshes, quorum and
virtual-clock timeout; the page's choose/refresh/timeout buttons replay at most 32 actions from the same seed.
No room or listening socket is created. Saved and unsaved forms both work.

[ASSUMED] Defaults are editable examples, not official balance: one active bond member, +25% ATK, one fund at
roundStart; the first official hammer pair; a +25% ATK trait; three small fund cards and a 30-second window;
four explicitly declared default rules. One effect tier guards every bond rule; a bond's layer action can select
the new bond directly. Empty prep/talent lists omit their part. Membership authoring is capped at 64; a rules-only
template needs at least one declaration [ASSUMED]. Trials inject the selected bond tier, equip the
selected item form on the first holder when it is equipment, and dispatch one selected prep hook with that
holder. Bond hooks include income/refresh; trait hooks include gain/deploy instead. Auto selects the first authored
prep hook, falling back to roundStart; income starts at zero and credits setIncome after dispatch [ASSUMED].
Rules trials compare real Match actions against vanilla: twelve free level-one refreshes with enough Victoria
members, disabling the first holder’s skill during prep, two bond items followed by a morph, and unequipping a
elite hammer on a separate holder [ASSUMED]. Replay uses actual equipment/loadout and the applicable morphPairing option.
They do not prove population counting for authored bonds, full economic flow or consumable targeting.
Item/chess grants remain visible in inventory. These exercises apply to dummy/wave/duel presets, not golden
scenarios; the independent vanilla console remains unchanged. Full match checks use the existing test room.
Item templates add `effectRef` to their own complete records in a second generated patch, after pair expansion;
this preserves official prep handlers and combination identity without compact inheritance flattening the pair.
[ASSUMED] Standalone bond/trait forms require members with playable official chess records in this installation;
backup-only operators need an operator plugin first, because a trait declaration does not create a chess pair.

**Try a battle.** `GET /studio/api/trial-options` lists official operators/waves and, in source checkouts, golden battle
scenarios (not whole-match cases). `POST /studio/api/trial` takes `{id, scenario, operator?, opponent?, wave?, seconds?,
seed?, settings?, draft?}`. `draft` is the current wizard `{template,target,options}`; an isolated temporary copy leaves
the installed folder untouched. All writes and runs require the existing LAN/Host/origin checks and studio key.
The response is `{ok:true, vanilla, plugin, comparison}` or `{ok:false, issues}`. A disposable child validates the folder,
builds its dependency-complete content set with C1, then simulates the original and plugin with the same scene/seed.
Scripts require the parent's enabled snapshot, its execution mode, and the same still-valid lock; native trusted scripts also retain the owner's pin gate. Sandbox scripts use the same permission-limited child options, SES initialization and `installSandboxScripts` adapter as formal match hosts. There is no fallback to native execution. Neither the HTTP process nor the studio page executes author code. A bad plugin produces C6 findings with no replay. The parent creates every draft temporary directory. Success, refusal, timeout, crash, IPC failure, shutdown and client disconnect all kill the detached process group (Windows: `taskkill /T /F`) and reap the writer before removing its directory. The child also removes it before sending any result. Probe and simulation children inherit the group. Probes retain the shared 5 s SIGKILL deadline (`SP_SCRIPT_PROBE_MS`). [ASSUMED] 2 comparisons concurrently, 20 seconds including checks/composition,
512 MB child heap, 16 MB IPC response and 6 MB recorded frames per side; ordinary preset durations 1–120 game seconds,
golden exercises capped at 240 seconds. API request payloads are at most 256 KB.

Presets are a stationary non-attacking dummy, a selected enemy wave, and a stationary two-operator attack exercise.
[ASSUMED] The latter uses engine `forceAttack` and ally targets, ends at the first knock-out and does not change official
allegiances; enemy-only skill selectors therefore do not hit that opponent. It is labelled accordingly, not a PvP mode.
New operators compare against their official reference (fallback Texas if no official reference resolves), named in the
comparison table. Replays carry BattleSpec, field metadata, actual snapshots/events at the game's 3-tick cadence,
results, event counts and per-unit damage/healing/taken stats. The studio feeds these to `render/app.js`, with pause,
replay and speed controls. It does not simulate in the page. The bench is a single battle; prep/mode economy still needs
an actual room or author harness test. See the three step-by-step sections in PLUGIN-GUIDE.md.

<a id="test-console"></a>

**Test console (0.3.1).** `/studio/console.html`, linked from the studio header, is an independent vanilla battle
sandbox. Both `POST /studio/api/console/options` and `POST /studio/api/console/build` require the existing studio key,
LAN/Host/origin gate; an unkeyed request is 404. Options supplies the initial scene and battle-supported tactic cards.
Build takes the scene below, validates shape, references, loadouts, placement and bounded work against official data,
and returns `{scenario, spec, cap, maps, tokens, scale}`. It never runs the battle on the server, changes a room,
installs a plugin, changes the sim singleton or records statistics. The page loads the real browser sim and field view.

The versioned JSON is `shared/studio/scenario.js`; unknown fields and unsafe object keys are rejected. Required fields:

| Field | Value |
|---|---|
| `v`, `name` | `1`, a title of at most 120 characters |
| `stageId`, `modeId`, `kind` | official IDs; `normal`, `boss`, `hidden` or `unite` |
| `round`, `seed`, `seconds` | 1–15; integer 1–4294967295; cap 1–1200 game seconds |
| `waveId`, `bossId` | official ID or `null` for automatic selection; incompatible field/template combinations are errors |
| `enemyMode`, `enemies` | `official` and an empty list, or `custom` with `{enemyKey,count,routeIndex,time,interval}` groups |
| `bounties` | effect IDs from the options' bounty cards, at most 16 |
| `players` | one owner (normal) or one/two owners (other fields), each as below |
| `flags` | optional `dpInit`, `dpPerSec`, `dpMax`, `layerGainsEnabled`, `startOpCooldown` inside an object |

Each player has `units`, `bonds`, `bandId` (or `null`), `choices` (battle-capable tactic effect IDs),
`deviceOverrides` (official aliases → booleans), `handUnits` (0–15). A chess unit is
`{uid,kind:'chess',chessId,row,col,dir,items}`; a token is `{uid,kind:'token',tokenId,ownerUid,row,col,dir}`.
UIDs are unique across both owners; coordinates are the owner's board rows 9–12, columns 2–10; directions are
`UP|RIGHT|DOWN|LEFT`. Boss R is mirrored by the spec; unite's second board is offset eight columns. Summons require a
deployed owner, its selected skill and the match's summon stock / owner-range rules. Equipment slots are at most two;
consumed-on-equip and acquisition/prep effects are not replayed. Population limits are deliberately absent in the sandbox.
Chess may add `skillIndex`, `moduleId` (`none` removes it), `potential` (1–6), `cultivate` (0–3), `diy`
(`{charId,skillIndex,uniEquipId}`), or `standIn:true` (without own skill/module/potential/cultivate).
Prototype DIY selections retain their locked skill/module and reject potential/cultivation; other-mode modules are refused.
`carryState:{hpPct,sp,down}` is optional (tokens only accept `sp`). Bonds are explicit `{tier,layers}` by bond ID;
they are not inferred from the roster. `facts` optionally carries `shopLevel`, `funds`, `handChess`, `roundStats`
(`refreshes,buys,sells,spent,gainedChess,arts`) and `extraBands` for conditions read by combat content; it does not run
prep events. Normal round wave selection/scaling, leader templates and pool HP, bounty scaling, terrain and devices
reuse the match builders. No arbitrary effect references or executable content can be imported.

[ASSUMED] Authoring limits: 512 KiB JSON; 36 units per owner; 100 custom groups / 500 enemies (before bounties);
1–100 enemies per group, spawn 0–1200 s and interval 0–120 s; 32 choices per owner. Any official template can be
exercised at another round's scaling. The default unite exercise treats the entire selected normal wave as leaked
enemies of owner one; use custom groups for the actual leaks. Bounties also belong to owner one. Leader pool HP uses
the number of boards in this isolated field. Other fields, team LP, real-time overtime, acquisition effects, economy,
cross-round state, arbitrary stat edits, movable devices, Arts items and plugin content sets are outside this console.
The UI names its unsupported parts and prep-only tactics. A full match is not this page: the host test room
(UPSTREAM-MERGES §13.10, `SP_TEST_MODE` / `--test-mode`) is a separate lobby room. This sandbox does not create one.

The run starts paused. Editing recompiles and resets; one tick / one second means 1 / 30 fixed sim ticks, up to the
cap or the normal battle end. Empty custom waves stay open until the cap. Speed 0.25×–8× affects tick scheduling only;
an optional renderer `playbackTime` also holds animations while paused. A background tab pauses. Inspector and
damage/heal logs read the live battle; `official:<key>` records an actually loaded official instance, while
`procedural:*` records this view's procedural calls (particle entries require an accepted pool object). Totals survive
the 300-entry log cap. Effects depend on assets, renderer tier and load timing; they are diagnostics, not a sim digest.
3D / 2D and official FX off / lite / full use the normal renderer and report its actual state.
Download/import never include the studio key. The last validated scene is kept in browser localStorage
`sp.studio.console.v1`; malformed imports keep the current scene. JSON is a reproducible setup, not a mid-battle save.

**Room panel completion.** Declared settings now show boolean, integer, number and typed-enum controls with min/max/step.
The host applies the form via the existing `room.setPlugins`; values are normalized before composition and the resolved
`plugins[].settings` is broadcast only when nonempty. Other players and running matches are read-only. Switches and
reapply preserve current settings. Changing an automatic dependency's settings makes it an explicit choice.
Content sets listen to registry rescans and notify `onStale(cs, ids)` once while a changed set is held; the lobby tells
only its host (after the match if necessary). Visual and content notices have separate keys per held composition; while a match runs their plugin names are merged into the deferred host notice.
Gameplay sets never automatically change; reapply causes the existing content-ready and consent flow. The studio watch
includes content, script and UI hashes, including equal-size file edits. Empty selections keep the vanilla wire shape.

**Hot reload** (`server/studio/watch.js`): from the studio's first keyed request on, `plugins/` is watched (fs.watch over the
tree, the events of 300 ms gathered into one [ASSUMED]); then the registry reads the folders again
(`registry.rescan()`), the visual sets look at the sets rooms hold, and a room whose set changed — every studio write
rescans at once — applies the same plugins again by itself when its host is the author (a game session the studio's page
named: `POST /studio/api/authors` with the tokens of this browser's `sp.tokens`, kept 10 minutes after the page last named
them [ASSUMED]) or its host is its only player, **and the room uses cosmetic plugins only**: a new `vs` in
`room.state`, during a match too (art never changes a battle; nobody is un-readied: `server/lobby.js refreshPlugins`); any
other room's host is told as before (§9). Gameplay rooms always wait for host reapply; an active match keeps its snapshot.
Such a cosmetic room follows every rescan that changes one of its plugins, also after a
plugin was broken for a moment while its author saved it (the visual sets tell a held set once; the studio looks again
after each rescan). A server whose owner never opens the studio watches nothing and keeps §9's behaviour exactly. The studio's page hears the plugins whose state changed (`GET /studio/api/events`, server-sent events;
at most three streams from one address, and a page the browser keeps in its back / forward cache closes its own — a
browser keeps only about six connections to a server) and reloads its view — an author saving from Spine or an image
editor sees the preview follow. A player's personal
plugins follow on the next catalogue fetch (not pushed).

**The API** (for experienced authors and agents; the page uses nothing else; a change carries `X-SP-Studio: <the key in
plugins/.studio-key>` and answers with the plugin's state, an error `{ error: <code>, params, detail }`; HEAD answers as
GET without the body):

| Route | What |
|---|---|
| `GET /studio/api/info` · `targets?q=&kinds=` · `slots?template=&target=` · `suggest-id?name=&target=&template=` | the templates and limits; targets by official name; a template's slots for a target; a free id |
| `GET /studio/api/plugins` · `POST /studio/api/plugins` | every plugin folder (loaded or skipped, its codes); a new plugin `{ template, id, name, target, authors, license, credits }` |
| `POST /studio/api/plugins/remove` | remove plugins `{ ids: [<id>, …] }` (1–100 strings, `limits.removeMax` of `info`; one named twice counts once) → **200** `{ removed: [{ id, to }], refused: [{ id, error, params }] }` in the order asked, also when some or all are refused (like S3's multi-object delete: a well-formed request is answered per id). `to` is relative to `plugins/` (`_removed/<id>-<time>`). Refused alone: not a plugin id — a `_` or dot folder too — (`PLUGIN_ID`), no folder of exactly that name (`PLUGIN_UNKNOWN`), a symbolic link (`PLUGIN_STUDIO_PATH`), in use (`PLUGIN_STUDIO_IN_USE` `{ id, rooms, matches }`: the rooms' codes, how many run a match), a move that failed (`PLUGIN_STUDIO_REMOVE` `{ id, detail }`: a code such as `EACCES`, never a path). A request it cannot read (no list, an empty one, more than 100, a value that is no text, no JSON) is `400 PLUGIN_STUDIO_REQUEST`; a wrong key `403 PLUGIN_STUDIO_KEY` (no `X-SP-Studio` at all, or another origin: the 404 page). Then the registry reads the folders and the change event names the removed ids |
| `GET /studio/api/plugins/<id>` | its manifest and text, overlay, files, sections, findings (`check.issues`: coded), registry view (`loaded`, `vs`), lock |
| `PUT …/manifest` · `POST …/meta` · `POST …/sections` | plugin.json as a whole; the basic fields `{ fields, lang }`; the sections the page shows |
| `POST …/slot` · `…/ref` · `…/clear` · `…/fix` | files for a slot `{ at, files: [{ name, data (base64), role? }] }`; a reference `{ at, ref }`; a slot emptied `{ at }`; a one-click fix `{ code, at?, file?, params? }` |
| `POST …/pack` · `GET …/zip` · `GET …/preview` | the lock and the check; the zip (a download, packs nothing); the temporary composition |
| `GET …/f/<hash8>/<path>`, `…/files/<path>` · `PUT` / `DELETE …/files/<path>` | a file of the folder (a draft's too) — of the types the studio writes only, sandboxed (`Content-Security-Policy: default-src 'none'; sandbox`); write or remove one |
| `GET /studio/api/trial-options` · `POST /studio/api/trial` | scenarios; a checked child-process battle comparison (key required) |
| `POST /studio/api/console/options` · `POST /studio/api/console/build` | test console defaults / combat choice support; validate a scene and build its browser BattleSpec (both keyed; 512 KiB body limit) |
| `POST …/authoring` · `POST /studio/api/validate-dsl` | wizard save with revision; structural DSL validation |
| `POST /studio/api/authors` · `GET /studio/api/events` | name the page's game sessions; the change events |
| `POST /studio/api/forge/preview` · `POST /studio/api/forge/import` | a Forge pack as `{ zip?: base64, files?: [{ name, data: base64 }], id?, noScripts?, offline? }` — never a path on the server. Preview is a dry run; `noScripts` leaves the script plugin of `kits/` out. §16 |

**The files** (`server/studio/files.js`): everything the studio touches is inside `plugins/<id>/` — the id a plugin id
(never a `_` template or a dot folder), a path a plain relative path (no `..`, no `.` part, no hidden part, ≤ 200
characters) of a type a plugin carries (art, models, audio, fonts, JSON, documents; never the lock by hand); a plugin
folder that is itself a symbolic link is never opened (403 `PLUGIN_STUDIO_PATH` for every read and change, with the key or
without; the list shows it apart — an archive unpacked into `plugins/` can bring a link to anywhere; the game's registry
may still load it, and serves only the files its overlay names, at `/p/`); no link inside the folder is followed (every
folder on the way and the file are lstat'ed) — neither for the studio's reads (plugin.json, an overlay file, the lock, its own note
`.studio.json`; a folder holding links is checked for its links alone) nor for its writes (the lock and the note are
renamed over a link put in their place, `plugins/_moved/` must be a plain folder; 删除所选 renames a whole plugin folder —
lstat'ed, never a link — into `plugins/_removed/`, which must be a plain folder too: `server/plugins/install.js
movePluginAside`, the forced install's move), and the packer reads no file through
a link either (`server/plugins/pack.js plainPath`); every walk of a folder is bounded (§5: the zip and the lock refuse a
folder past the limits, and `plugins/` is watched as a tree only while it holds at most 100 000 entries); a write goes to a
dot-named temporary file renamed over the target; a body over the limit is refused before it is read and its connection
closed; a file system error answers with its code only (its message, with the absolute path, stays in the log); a file at most
64 MB, plugin.json at most 1 MB, a request at most 160 MB (a model's files in one go, base64), a plugin at most 512 MB
for a cosmetic pack (200 MB otherwise) and 5000 files [ASSUMED: the studio's limits].

**The error catalogue** (`shared/plugins/errors.js`, the 0.3.0 plan's interface C6): every `PLUGIN_*` code — the
manifest and file rules, a cosmetic plugin's overlay and lock, the registry's scan, the packer, a room's refusals (the
ERR codes) and the studio's API — with `{ zh, en, fix: { zh, en }, doc }` (and the studio's one-click fix where there is
one). The checks return `issues` beside their unchanged `problems` / `warnings` text: `{ level, code, text, at?, file?,
params }`. The studio shows them beside their field, `tools/plugin.mjs check` prints the plain words under each technical
line (`--lang zh|en`, `--json` for editors and agents), the server's start log adds the plain words of a skipped plugin's
first problem. The interface shows the Chinese text in a Chinese interface (中文, 繁體中文) and the English text in the
others [ASSUMED]. A new code goes into the catalogue (`shared/plugins/errors.js`). The table below is generated from it (`node tools/plugin.mjs errors --write`):

<!-- plugin-errors:start (generated by node tools/plugin.mjs errors --write) -->
| Symptom | Code | Cause | Fix |
|---|---|---|---|
| The studio refuses the action and says why | `PLUGIN_STUDIO_CHANGED` | The plugin changed in another editor | Reload the plugin before saving your changes. |
| The studio refuses the action and says why | `PLUGIN_STUDIO_TRIAL_BUSY` | The trial bench is busy | Wait for a running trial to finish. |
| The studio refuses the action and says why | `PLUGIN_STUDIO_TRIAL_TIMEOUT` | The trial exceeded its time limit | Shorten the scenario, reduce units or check the plugin effects. |
| The studio refuses the action and says why | `PLUGIN_STUDIO_TRIAL_FAILED` | The trial process could not finish | Check the plugin again; consult the server log if it still fails. |
| The studio refuses the action and says why | `PLUGIN_STUDIO_TRIAL_LIMIT` | The trial replay exceeded its size limit | Shorten the trial or reduce units and effects. |
| The studio refuses the action and says why | `PLUGIN_STUDIO_CONSOLE_SCENARIO` | Invalid test scenario: {path} ({reason}) | Check scenario fields, legal tiles, summon owners and waves; unsupported fields cannot run. |
| The studio refuses the action and says why | `PLUGIN_STUDIO_TRIAL_SCENARIO` | This trial scenario cannot run | Select valid operators, a wave and 1–120 seconds; use the sandbox preview for UI plugins. |
| The room will not switch it on; the panel says why | `PLUGIN_CONSENT` | A player has not consented to trusted plugins | Every seated player must personally accept the risk for this content set. |
| The room will not switch it on; the panel says why | `PLUGIN_TRUST_PUBLIC` | Trusted plugins are refused on a public listening address | Bind to a local address, or explicitly opt into trusted-force after reviewing the risk. |
| The room will not switch it on; the panel says why | `PLUGIN_TRUST_PIN` | The lock is invalid, files changed, or the trusted pin does not match | Repack to verify files; in trusted mode also review and pin the lock SHA-256 in plugins/config.json trusted. |
| The room will not switch it on; the panel says why | `PLUGIN_SCRIPTS_DISABLED` | The server owner has not enabled script plugins | Set SP_PLUGIN_SCRIPTS=sandbox for isolated scripts; native trusted code requires trusted mode, review and a lock pin. |
| The room will not switch it on; the panel says why | `PLUGIN_SCRIPT_CHECK` | The script failed its portability check: {detail} | Import only sp:sdk@1; export synchronous setup(sp) and use deterministic helpers. |
| The room will not switch it on; the panel says why | `PLUGIN_SCRIPT_OVERRIDE` | The plugin did not declare the official kit it replaces | List the official kit id in manifest overrides. |
| The room will not switch it on; the panel says why | `PLUGIN_SCRIPT_CONFLICT` | Two plugins register the same effect | Disable one plugin or use distinct registration ids. |
| The plugin is not listed (skipped); the start log and check say why | `PLUGIN_WORKER_TIMEOUT` | Plugin simulation did not respond | Check plugin loops and reduce simulation work |
| The plugin is not listed (skipped); the start log and check say why | `PLUGIN_WORKER_FAILED` | Plugin simulation failed | Inspect the log and fix the plugin |
| The plugin is not listed (skipped); the start log and check say why | `PLUGIN_WORKER_STOPPED` | Plugin simulation stopped | Start a new simulation |
| The plugin is not listed (skipped); the start log and check say why | `PLUGIN_SANDBOX_UNAVAILABLE` | Script sandbox is unavailable | Install dependencies and check the SDK adapter |
| The plugin is not listed (skipped); the start log and check say why | `PLUGIN_SANDBOX_DISABLED` | Script sandbox is disabled | Ask the owner to set SP_PLUGIN_SCRIPTS=sandbox |
| The plugin is not listed (skipped); the start log and check say why | `PLUGIN_SANDBOX_CLASS` | This plugin class cannot enter the sandbox | Pass only script plugins to SES |
| The plugin is not listed (skipped); the start log and check say why | `PLUGIN_SANDBOX_HASH` | Script bytes do not match the content hash | Reapply the plugin and verify the files |
| The plugin is not listed (skipped); the start log and check say why | `PLUGIN_SANDBOX_IMPORT` | Script import is outside the sandbox | Import only sp:sdk@1 and own relative files; avoid cycles |
| The plugin is not listed (skipped); the start log and check say why | `PLUGIN_SANDBOX_SYNTAX` | Script uses unsupported module syntax | Use synchronous setup and static imports; see the script reference |
| The plugin is not listed (skipped); the start log and check say why | `PLUGIN_SANDBOX_LIMIT` | Script source exceeds sandbox limits | Reduce source size and file count |
| The plugin is not listed (skipped); the start log and check say why | `PLUGIN_SANDBOX_MATH` | Script math is outside the deterministic domain | Use finite numbers and integer exponents |
| The room will not switch it on; the panel says why | `PLUGIN_UNKNOWN` | This server has not installed that plugin | Put the plugin folder into the server's plugins/ folder (the folder name is the plugin id); if it is gone, switch it off in the 插件 panel. |
| The room will not switch it on; the panel says why | `PLUGIN_BLOCKED` | That plugin cannot be switched on here: this version does not apply its class, or its scope does not include this place | A cosmetic plugin has "class": "cosmetic"; its scope is ["room"] (the host switches it on for the room), ["personal"] (a player for themself) or both. |
| The room will not switch it on; the panel says why | `PLUGIN_DEPENDENCY` | A plugin it requires is missing or out of its version range, or the load-order hints of some plugins form a cycle | Install the plugins its "requires" names (within their ranges), or remove the loadAfter / loadBefore entries that point at each other. |
| The room will not switch it on; the panel says why | `PLUGIN_CONFLICT` | The chosen plugins conflict with each other | Switch one of them off; a plugin's "conflicts" says which ones it cannot be used with. |
| The room will not switch it on; the panel says why | `PLUGIN_RULE_CONFLICT` | Two plugins set the same rule switch to different options ({path}) | Keep only one of the plugins, or make them choose the same option. |
| The plugin is not listed (skipped); the start log and check say why | `PLUGIN_RULES` | The manifest rules are wrong: an unknown switch or option, or this plugin class cannot declare rules | rules may name only shopBias, prepLoadout, morphPairing and unequip, each with its two options; only content, script and trusted plugins may declare them. |
| The room will not switch it on; the panel says why | `PLUGIN_LIMIT` | Over this server's limit: {detail} | Switch on fewer plugins, or make them smaller (compress pictures and sounds, remove unused files, fewer whole-record references). |
| The room will not switch it on; the panel says why | `PLUGIN_INCOMPATIBLE` | That gameplay plugin is not made for this server's game version (or its plugin API) | Use a version of the plugin made for this game version (its "app" says which), or ask its author for an update. |
| The room will not switch it on; the panel says why | `PLUGIN_BUSY` | This server already runs as many plugin sets at once as it allows | Try again later, or pick the same plugins as a room already using some; the server owner can raise maxSets in plugins/config.json (0–128, effective within a second without a restart; default 32). |
| The plugin is not listed (skipped); the start log and check say why | `PLUGIN_NO_MANIFEST` | The plugin folder has no plugin.json | Every plugin folder needs a plugin.json (its manifest). The studio's 新建插件 or node tools/plugin.mjs new writes one. The older pack.json belongs to a language pack in packs/. |
| The plugin is not listed (skipped); the start log and check say why | `PLUGIN_LEGACY_REMOVED` | The legacy loader is gone: this plugin is still manifest 2 (plugin.json) and is no longer loaded | Run node tools/keel.mjs import <id> --write to create the manifest 3 plugin.keel.json, then node tools/keel.mjs check <id> --strict. |
| The plugin is not listed (skipped); the start log and check say why | `PLUGIN_KEEL_NATIVE` | “{id}” declares native trust (a trusted plugin): Keel does not execute it | Write the native code as sim / match / policy modules with trust: "sandbox"; Keel does not support trusted page/server code. |
| The plugin is not listed (skipped); the start log and check say why | `PLUGIN_JSON` | {where} cannot be read: it is not valid JSON, or too large | Look for a missing or extra comma, quote or bracket (no comma after the last item); a JSON file may be 8 MB at most. Editing in the studio avoids typing mistakes. |
| The plugin is not listed (skipped); the start log and check say why | `PLUGIN_JSON_LIMIT` | {where} is beyond the JSON limits (nested too deep, or a number too large) | Nest at most 64 levels; numbers must be finite and within ±1,000,000,000. |
| The plugin is not listed (skipped); the start log and check say why | `PLUGIN_MANIFEST_SHAPE` | plugin.json is not a JSON object at the top | The whole file is one { } object of "name": value pairs. |
| The plugin is not listed (skipped); the start log and check say why | `PLUGIN_MANIFEST_VERSION` | "manifest": 2 is missing or another number | Write "manifest": 2 in plugin.json (the version of the manifest format; 2 is the only one). (the studio fixes it in one click) |
| The plugin is not listed (skipped); the start log and check say why | `PLUGIN_ID` | The folder name “{id}” is not a plugin id | The plugin id is the folder name: 2–32 lower-case letters, digits and -, not starting with - (e.g. texas-red). Rename the folder. |
| The plugin works, with a note in the check | `PLUGIN_ID_MISMATCH` | The "id" in the manifest is not the folder name “{id}”; the folder name decides | Remove "id" from the manifest (the folder name is the id) or make it the folder name. (the studio fixes it in one click) |
| The plugin works, with a note in the check | `PLUGIN_FIELD_UNKNOWN` | “{where}” is not a field of the manifest and is ignored | Check its spelling (case matters) or remove it. (the studio fixes it in one click) |
| The plugin is not listed (skipped); the start log and check say why | `PLUGIN_CLASS` | "class" is missing or not a plugin class | A cosmetic plugin has "class": "cosmetic". The classes: lang, cosmetic, content, script, ui, trusted. |
| The plugin works, with a note in the check | `PLUGIN_TEXT` | “{where}” should be a text or { "<lang>": "text" }; it is ignored | Write "Name" or { "zh": "名字", "en": "Name" }. |
| The plugin is not listed (skipped); the start log and check say why | `PLUGIN_LANG_CODE` | “{where}” is not a language code | Use a language code such as zh, en, ja, ko or zh-TW. |
| The plugin is not listed (skipped); the start log and check say why | `PLUGIN_VERSION` | The plugin's "version" is missing or not a version number | Write three numbers such as "1.0.0"; raise it whenever the plugin changes (1.0.1, 1.1.0 …). (the studio fixes it in one click) |
| The plugin is not listed (skipped); the start log and check say why | `PLUGIN_APP` | The game versions the plugin is made for, "app", are missing or not a range | Write a range such as ">=0.3.0 <0.4.0" (this game is {app}). (the studio fixes it in one click) |
| The plugin works, with a note in the check | `PLUGIN_APP_MISMATCH` | The plugin is made for the game {range}; this server is {app} | Cosmetic / interface / language plugins keep working; a content plugin's records are validated here, but its gameplay follows this fork (review it before a room uses it). Once checked, widen "app" to include {app}. (the studio fixes it in one click) |
| The plugin is not listed (skipped); the start log and check say why | `PLUGIN_API` | The plugin API level "api" is missing, not an integer, or not supported | Write "api": {current} (this game supports {min}–{current}). (the studio fixes it in one click) |
| The plugin is not listed (skipped); the start log and check say why | `PLUGIN_SCOPE` | "scope" is not one this class allows | A cosmetic plugin has ["room", "personal"]: room — the host switches it on for the whole room; personal — a player for themself in 设置. (the studio fixes it in one click) |
| The plugin works, with a note in the check | `PLUGIN_HOMEPAGE` | "homepage" is not an http(s) address and is ignored | Write a full address such as https://example.com/my-plugin, or remove it. |
| The plugin is not listed (skipped); the start log and check say why | `PLUGIN_CATEGORY` | "category" is not one of appearance, faction, strategy, enemy, gameplay | Write one of "appearance" \| "faction" \| "strategy" \| "enemy" \| "gameplay"; leave it out to group by class. |
| The plugin is not listed (skipped); the start log and check say why | `PLUGIN_DEPS` | A dependency (requires / optional / conflicts) is not right: {where} | Write { "<plugin id>": "<version range>" }, e.g. { "base-skin": ">=1.0.0" }; never the plugin itself, never one both required and in conflict, at most 32. |
| The plugin is not listed (skipped); the start log and check say why | `PLUGIN_ORDER_HINTS` | A load-order hint (loadAfter / loadBefore / priority) is not right: {where} | loadAfter and loadBefore are lists of plugin ids (never one in both, never the plugin itself); priority is an integer within ±1000, default 0. |
| The plugin is not listed (skipped); the start log and check say why | `PLUGIN_SETTING` | A setting is not right: {where} | Each setting is { "type": … }: boolean, integer / number (with min and max), enum (with options); its default within them; at most 32, no free text. |
| The plugin works, with a note in the check | `PLUGIN_SETTING_FIELD` | A setting has a field it does not know, “{where}”; it is ignored | A setting knows type, default, min, max, step, options and label only. |
| The plugin is not listed (skipped); the start log and check say why | `PLUGIN_PART_CLASS` | “{where}” is not something a {class} plugin carries | A cosmetic plugin carries "assets" and "theme" only, a ui plugin "entry.client" and "slots"; numbers and new operators belong to a content plugin. |
| The plugin is not listed (skipped); the start log and check say why | `PLUGIN_PART_SHAPE` | “{where}” is not written the right way | Write the path of a .json file of the plugin folder (or a list of them); "assets" and "theme" may also be the { … } object itself. |
| The plugin is not listed (skipped); the start log and check say why | `PLUGIN_ASSET_FILE` | The file of “{where}” is not right: not a path inside the plugin folder, or not the kind of file this place takes | Write a path inside the plugin folder such as art/avatar.png. Pictures are .png .jpg .webp, sounds .mp3 .ogg, models .skel with .atlas (pages .png). |
| The plugin is not listed (skipped); the start log and check say why | `PLUGIN_THEME_URL` | “{where}” names a URL | A theme variable is a colour, a time or an easing — never a URL, var() or another expression. |
| The plugin works, with a note in the check | `PLUGIN_THEME_UNUSED` | This note is from an older version: this version applies theme variables on the player's own screen | This version no longer raises this note. Write theme.vars, and only this installation's design tokens. |
| The plugin is not listed (skipped); the start log and check say why | `PLUGIN_THEME_NAME` | “{where}” is not a design token of this installation | Set only a colour, time or easing custom property of :root in public/css/theme.css, such as --text-hi, --t-fast or --ease-out. |
| The plugin is not listed (skipped); the start log and check say why | `PLUGIN_THEME_VALUE` | “{where}” is not a colour, a time or an easing this token allows | A colour is #rgb, #rgba, #rrggbb, #rrggbbaa or rgb()/rgba()/hsl()/hsla(). A time is 0–2000ms or 0–2s. An easing is a keyword or cubic-bezier(). No URL, quotes or expression. |
| The plugin is not listed (skipped); the start log and check say why | `PLUGIN_THEME_LIMIT` | There are more than 64 theme variables | One plugin sets at most 64 theme variables. |
| The plugin is not listed (skipped); the start log and check say why | `PLUGIN_THEME_SHAPE` | “{where}” is not a theme variable map | Write "theme": { "vars": { "--text-hi": "#f4faf7" } }. A flat object whose every key starts with -- is also accepted. |
| The plugin is not listed (skipped); the start log and check say why | `PLUGIN_NOTICE_SHAPE` | “{where}” is not a notice | notices is a list. Each item has id (lower-case letters, digits and -), title and body, and may have date (YYYY-MM-DD) and i18n. |
| The plugin is not listed (skipped); the start log and check say why | `PLUGIN_NOTICE_LIMIT` | A notice exceeds the count or the length limit | One plugin has at most 20 notices, a title of at most 80 characters and a body of at most 2000. |
| The plugin is not listed (skipped); the start log and check say why | `PLUGIN_NOTICE_TEXT` | “{where}” has a title or a body that is empty or not plain text | Title and body must both contain text. The body may contain newlines. No control characters. Write a link as text. |
| The plugin is not listed (skipped); the start log and check say why | `PLUGIN_NOTICE_LANG` | “{where}” names a language this game does not know | An i18n key is a language code this game knows, such as en, ja, ko or zh-TW. |
| The plugin is not listed (skipped); the start log and check say why | `PLUGIN_ENTRY` | An entry point is not right, or this class has none: {where} | A cosmetic plugin needs no "entry": remove it. A ui plugin has "entry": { "client": "ui/index.html" } (an .html file of the plugin folder). |
| The plugin is not listed (skipped); the start log and check say why | `PLUGIN_LANG_ONLY` | “{where}” belongs to a language pack (class lang), not a {class} plugin | Remove it; for a language pack, make "class": "lang". (the studio fixes it in one click) |
| The plugin is not listed (skipped); the start log and check say why | `PLUGIN_PERMISSION` | A permission is not right: “{where}” is unknown or not one a {class} plugin may have | A cosmetic plugin's permissions: assets.override (replace art the installation has), assets.add (a new entry), theme; a ui plugin's: ui.frame. "permissions" is a list. |
| The plugin is not listed (skipped); the start log and check say why | `PLUGIN_PERMISSION_MISSING` | “{where}” needs the permission {need}, which the manifest does not declare | Add "{need}" to "permissions". (the studio fixes it in one click) |
| The plugin works, with a note in the check | `PLUGIN_PERMISSION_UNUSED` | The permission {permission} is declared but nothing in the plugin uses it | Remove "{permission}" from "permissions" (the fewer, the more trust). (the studio fixes it in one click) |
| The plugin works, with a note in the check | `PLUGIN_EMPTY` | The plugin carries nothing | A cosmetic plugin lists the art it replaces in "assets". The studio's templates are the easiest start. |
| The plugin is not listed (skipped); the start log and check say why | `PLUGIN_FILE_LINK` | {where} is a symbolic link; a plugin holds plain files only | Copy the real file into the plugin folder and remove the link. |
| The plugin is not listed (skipped); the start log and check say why | `PLUGIN_FILE_NAME` | The file name “{where}” cannot be used | Names of files and folders use letters, digits, . _ - and spaces; none starts with . or is "..". |
| The plugin is not listed (skipped); the start log and check say why | `PLUGIN_FILE_TYPE` | {where}: a {class} plugin may not carry this kind of file | Pictures are .png .jpg .webp (no SVG), sounds .mp3 .ogg, models .skel .atlas; documents (.md, .txt, README, LICENSE) may sit beside them. Move the file out of the plugin folder (the one-click fix moves it to plugins/_moved/, never deletes it) or convert it. (the studio fixes it in one click) |
| The plugin is not listed (skipped); the start log and check say why | `PLUGIN_FILE_FRAME` | {where} is a frame file outside the folder of entry.client | Put a ui plugin's .html .js .css into the folder of entry.client. |
| The plugin is not listed (skipped); the start log and check say why | `PLUGIN_FILE_SIZE` | The plugin is too large: {where} | A cosmetic pack holds at most 512 MB, every other class 200 MB, in 5000 files (2000 folders, 12 levels deep), a JSON file at most 8 MB. Compress pictures and sounds, remove unused files, or split it. |
| The plugin is not listed (skipped); the start log and check say why | `PLUGIN_FILE_MISSING` | The manifest names {file}, which the plugin folder does not hold | Put the file there (folders and case must match) or correct the path in the manifest. Dropping the file on its slot in the studio puts it in the right place. |
| The plugin is not listed (skipped); the start log and check say why | `PLUGIN_FILE_OUTSIDE` | {where} leads out of the plugin folder or cannot be read inside it | A plugin uses plain files of its own folder only: copy the file in (no link) and check that it opens. |
| The plugin is not listed (skipped); the start log and check say why | `PLUGIN_LANG` | A language pack's language is not right: {where} | "lang" is a language code (en, ja, zh-TW …); zh is the source language and never a pack; machineTranslated is true or false. |
| The plugin is not listed (skipped); the start log and check say why | `PLUGIN_LANG_FILES` | A language pack's "files" are not right: {where} | "files" is { "ui": "ui.json" } (required) and optionally "data", both .json files of the pack. |
| The plugin is not listed (skipped); the start log and check say why | `PLUGIN_PACK` | An older content pack (pack.json) is not right, or this version does not load its type: {where} | packs/ loads language packs ("type": "lang") only. Art and data are plugins of plugins/ (plugin.json, "manifest": 2). |
| The plugin is not listed (skipped); the start log and check say why | `PLUGIN_ASSETS_SHAPE` | The asset overlay is not written the right way: {where} | Follow data/assets.json: chars → operator id → avatar / portrait / spine …, sounds under audio. The studio's templates write it for you. |
| The plugin is not listed (skipped); the start log and check say why | `PLUGIN_ASSET_KEY` | “{where}” is not a key this place takes | The place decides the shape of a key: a container key is an entry's internal id (letters, digits, _ . / -, e.g. char_102_texas); a key of the `skins` map also allows @ # + and is at most 64 characters (an entry key takes up to 128). Copy a name from this installation's manifest, or make a new one within that character set. |
| The plugin works, with a note in the check | `PLUGIN_ASSET_IGNORED` | “{where}” is not something a cosmetic plugin changes; it is ignored | Check the spelling; PLUGINS.md §9 lists what a cosmetic plugin changes (avatars, portraits, models, icons, interface pictures, voices, sounds, music). (the studio fixes it in one click) |
| The plugin is not listed (skipped); the start log and check say why | `PLUGIN_REF` | The reference at “{where}” is not right: not written as one, or the installation has no such art | { "ref": "char_112_siege" } borrows an entry of the same kind the installation has. Pick it from the list with the studio's 用已有的素材, or remove the write. (the studio fixes it in one click) |
| The plugin is not listed (skipped); the start log and check say why | `PLUGIN_SPINE` | The Spine model at “{where}” is not right | The .skel and the .atlas sit side by side with one name (t.skel + t.atlas), the .png pages beside the atlas and in "textures"; clip data is never written by hand — 打包 makes it. |
| The plugin is not listed (skipped); the start log and check say why | `PLUGIN_SPINE_PAGES` | {file} uses a page that "textures" does not list | List every page of the atlas in "textures" (the one-click fix fills it from the atlas). (the studio fixes it in one click) |
| The plugin works, with a note in the check | `PLUGIN_SPINE_NOTE` | The model {file} has a small issue: {detail} | Usually "textures" names a picture the atlas does not use, or a part is missing from the atlas. The model usually still shows: look at it in the preview. |
| The plugin is not listed (skipped); the start log and check say why | `PLUGIN_SPINE_PARSE` | The model {file} cannot be read: not a Spine 3.8 binary skeleton the game reads, or it has no animations | Export a binary .skel with Spine 3.8 (not a .json skeleton), with its animations (Idle, Attack, Die …). |
| The plugin is not listed (skipped); the start log and check say why | `PLUGIN_LOCK` | plugin.lock.json is broken or of another format | Make it again with the studio's 打包 or node tools/plugin.mjs pack; never edit it by hand. (the studio fixes it in one click) |
| The plugin is skipped: its model is not packed yet | `PLUGIN_LOCK_MISSING` | The model {file} has no clip data yet (plugin.lock.json lacks it) | Press 打包 (or run node tools/plugin.mjs pack <plugin>): it reads the model's clips into plugin.lock.json. (the studio fixes it in one click) |
| The plugin disappeared after a model file was replaced | `PLUGIN_LOCK_STALE` | The model {file} changed; plugin.lock.json still holds the old one's data | Press 打包 again (or run node tools/plugin.mjs pack): the lock follows the new model. (the studio fixes it in one click) |
| The plugin is not listed (skipped); the start log and check say why | `PLUGIN_DUPLICATE` | A plugin id or a language is taken twice: {where} | Rename the folder (the plugin id; on Windows and macOS another case is the same name) or remove the duplicate. |
| The plugin is not listed (skipped); the start log and check say why | `PLUGIN_UNREADABLE` | Reading the plugin failed: {detail} | Check the files' permissions; if a program is writing the folder, wait until it is done. |
| The plugin works, with a note in the check | `PLUGIN_REQUIRES_MISSING` | The plugin it requires, {dep}, is not installed or not within {range} | Install the required plugin within its range; otherwise a host switching it on is refused. |
| The studio refuses the action and says why | `PLUGIN_STUDIO_PATH` | This path cannot be used: {detail} | Files stay inside the plugin's own folder: no .., no part starting with ., no special characters, no link leading out. |
| The studio refuses the action and says why | `PLUGIN_STUDIO_SIZE` | The file is too large (at most {max}) | Compress the picture or sound first (a portrait within 1024 px as PNG / WebP is plenty). |
| The studio refuses the action and says why | `PLUGIN_STUDIO_EXISTS` | There is a plugin “{id}” already | Choose another id, or open that plugin from the list. |
| The studio refuses the action and says why | `PLUGIN_STUDIO_KEEL_READONLY` | “{id}”: this part is still read-only for Keel (art slots / preview); edit the manifest 3 on the Manifest tab. | Edit the manifest 3 on the Manifest tab, or change module files with tools/keel.mjs. |
| The studio refuses the action and says why | `PLUGIN_STUDIO_KEEL_MANIFEST` | “{id}”: the manifest is written only through the studio's Save manifest action (it validates manifest 3 and the module graph). | Save on the Manifest tab, or run node tools/keel.mjs check <id> to see the findings. |
| The studio refuses the action and says why | `PLUGIN_STUDIO_TEMPLATE` | No such template: {template} | Pick one of the studio's templates (node tools/plugin.mjs new without arguments lists them). |
| The studio refuses the action and says why | `PLUGIN_STUDIO_TARGET` | No target “{target}” to replace | Search by its official name (e.g. 德克萨斯) and pick one of the results. |
| The studio refuses the action and says why | `PLUGIN_STUDIO_FILE_KIND` | This place takes {kind}; the dropped file is {ext} | A picture place takes .png .jpg .webp, a sound place .mp3 .ogg, a model place its .skel, .atlas and .png together. |
| The studio refuses the action and says why | `PLUGIN_STUDIO_REQUEST` | The studio's request is not right: {detail} | Reload the studio and try again; if it stays, ask on GitHub with this text. |
| The studio only shows plugins; it cannot make or change one | `PLUGIN_STUDIO_KEY` | Changing a plugin needs the studio's key, which this browser does not have (or it is not the right one) | Open the address on the "Studio" line of the server's window (it carries the key, which is also in plugins/.studio-key), or paste it into the box at the top of the studio. |
| A plugin chosen for removal stays: it is in use | `PLUGIN_STUDIO_IN_USE` | The plugin “{id}” is in use (room {rooms}) and was not removed | Wait until those rooms close, or until their host switches it off in the room's plugin panel (a room in a match can do so once the match is over), then remove it. |
| A plugin chosen for removal could not be moved | `PLUGIN_STUDIO_REMOVE` | The plugin “{id}” could not be moved to plugins/_removed/: {detail} | Close programs that hold files of this plugin open (an image editor, Spine …), make sure the server may write the plugins/ folder and try again — or move the folder out of plugins/ yourself. |
| The plugin is not listed (skipped); the start log and check say why | `PLUGIN_CONTENT_FILE` | The data file “{where}” cannot be read: {detail} | "data" lists .json files inside the plugin folder; no symbolic links, nothing outside the folder. |
| The plugin is not listed (skipped); the start log and check say why | `PLUGIN_CONTENT_FORMAT` | The data file “{where}” is not in the right format: {detail} | A patch file is { "patch": 1, "ops": [ … ] }, a records file { "records": 1, "entries": [ … ] }; plugins/_template/content/ has one of each. |
| The plugin is not listed (skipped); the start log and check say why | `PLUGIN_CONTENT_PERMISSION` | The data file “{where}” needs a permission the manifest does not declare: {detail} | Changing existing values needs "data.patch", adding records (new operators, enemies …) "data.add": list them in "permissions". (the studio fixes it in one click) |
| The plugin is not listed (skipped); the start log and check say why | `PLUGIN_DATA_LIMIT` | The data is too large or nested too deep ({where}): {detail} | One JSON file is at most 8 MB and 64 levels deep, a whole content set at most 300 MB: split large files, drop what is unused. |
| The plugin is not listed (skipped); the start log and check say why | `PLUGIN_DATA_NUMBER` | A number is not allowed ({where}): it must be finite and within ±1,000,000,000 | Make the number smaller; data never holds infinities or huge numbers. |
| The plugin is not listed (skipped); the start log and check say why | `PLUGIN_DATA_TYPE` | “{where}” is not a plain JSON value: {detail} | Write JSON values only: objects, lists, strings, numbers, true / false, null. |
| The plugin is not listed (skipped); the start log and check say why | `PLUGIN_DATA_PATH` | “{where}” uses a key that is not allowed | Keys such as __proto__, prototype and constructor cannot be used (they could corrupt the program's objects): rename it. |
| The plugin is not listed (skipped); the start log and check say why | `PLUGIN_DATA_BOUND` | A value is outside what a plugin may set ({where}): {detail} | A value may be up to 10 × the official maximum of the same key (at least 64); a step — an interval, a period, a cost — no smaller than a tenth of the official minimum. Make it smaller: creative values within 3 × the official ones always pass. |
| The plugin is not listed (skipped); the start log and check say why | `PLUGIN_DATA_REQUIRED` | The merged data lacks something or is broken ({where}): {detail} | A patch must not remove a field or a table the game needs; the original line says which one. |
| The plugin works, with a note in the check | `PLUGIN_BOSS_CENTRE_DEPLOYABLE` | Stage {stage} allows deployment on boss centre column 10 (field rows {rows}); both players can overlap there and battle deploys only the first unit | Set these tiles' effective buildable to NONE and move deployment platforms off the centre column; this warning does not change plugin rules. |
| The plugin is not listed (skipped); the start log and check say why | `PLUGIN_DATA_REFERENCE` | “{where}” refers to something that does not exist: {detail} | Check the spelling: the bond, enemy, operator or effect ids it names must exist in the game or in this plugin (same case). |
| The plugin is not listed (skipped); the start log and check say why | `PLUGIN_DATA_PAIR` | The normal and elite pieces of an operator do not match ({where}) | A new operator comes in pairs: …_a the normal piece, …_b the elite one (isGolden: true), with the same charId and tier; a compact record (a records file) makes the pair for you. |
| The plugin is not listed (skipped); the start log and check say why | `PLUGIN_PATCH_OP` | An unknown patch operation ({where}) | "op" is one of set, merge, add, append, remove. |
| The plugin is not listed (skipped); the start log and check say why | `PLUGIN_PATCH_PATH` | A patch points at the wrong place ({where}): {detail} | "file" names a data table (chess, bonds, enemies …), "id" a record, "path" a list of keys and array indexes such as ["bb", "atk"]. |
| The plugin is not listed (skipped); the start log and check say why | `PLUGIN_PATCH_TYPE` | A patch value has the wrong type ({where}): {detail} | "set" keeps the old type (a number stays a number, a list a list); a new record is an object; "ops" is a list. |
| The plugin is not listed (skipped); the start log and check say why | `PLUGIN_PATCH_SETTING` | A patch uses a setting that does not exist ({where}) | The name in { "$setting": "<name>" } must be declared in the manifest's "settings". |
| The plugin works, with a note in the check | `PLUGIN_PATCH_OVERRIDE` | Two plugins change the same value ({where}); the one loaded later wins | Usually fine; to make one plugin's value win, order them with loadAfter / loadBefore, or switch one off. |
| The plugin is not listed (skipped); the start log and check say why | `PLUGIN_RECORD_EXISTS` | The record to add exists already ({where}) | Change an existing record with a patch (set / merge); a new record needs a new id. |
| The plugin is not listed (skipped); the start log and check say why | `PLUGIN_RECORD_DELETE` | A plugin cannot delete a record ({where}) | To keep an operator or an enemy out, change the pools, stages or waves that use it — never remove the record. |
| The plugin is not listed (skipped); the start log and check say why | `PLUGIN_RECORD_ID` | A new record's id is outside this plugin's namespace ({where}): {detail} | A new record's id carries the plugin id: plugin my-mod's new operator is char_x_my_mod_<name> (its - becomes _), a skill skx_my_mod_…; with kitRef the official skill ids may stay. |
| The plugin is not listed (skipped); the start log and check say why | `PLUGIN_RECORD_HIDDEN` | Hidden must be a boolean ({where}) | Set chess.hidden to true or false. |
| The plugin is not listed (skipped); the start log and check say why | `PLUGIN_RECORD_PAIR` | Normal and elite ids are invalid ({where}) | Use distinct namespaced chess.ids.normal and elite; omit chess.id. |
| The plugin is not listed (skipped); the start log and check say why | `PLUGIN_RECORD_ART` | Art references are invalid ({where}) | Use asset ids in art.ref or art.assets, never paths or URLs. |
| The plugin is not listed (skipped); the start log and check say why | `PLUGIN_RECORD_ORIGIN` | Source records are missing or inconsistent ({where}) | Use installed official charId or chessId in origin; both must agree. |
| The plugin is not listed (skipped); the start log and check say why | `PLUGIN_RECORD_TYPE` | A compact record is not written the right way ({where}): {detail} | An operator has a charId, a name, a profession, a position and a rarity (1–6); its kit has exactly one source: generic, ref (an official kit), dsl or a JSON SkillSpec. |
| The plugin is not listed (skipped); the start log and check say why | `PLUGIN_RECORD_SKILLS` | An operator's skills are not right ({where}): {detail} | The skills list has exactly one default (default: true), the same as "skill"; when a description's count changes, change both. |
| The plugin is not listed (skipped); the start log and check say why | `PLUGIN_KIT_REF` | The official kit that "kitRef" names does not exist ({where}) | kitRef names an official operator (char_102_texas for example), whose skill logic is reused; spell it as the game does. |
| The plugin is not listed (skipped); the start log and check say why | `PLUGIN_SKILL_SPEC` | A JSON SkillSpec is not right ({where}): {detail} | Follow the SkillSpec of docs/PLUGINS.md §10: kind and the known fields of mods; talentMods go with a JSON SkillSpec, never with kit.ref. |
| The plugin is not listed (skipped); the start log and check say why | `PLUGIN_EFFECT_REF` | An effect reference is not right ({where}): {detail} | effectRef names an official item or tactic record; garrison effects and buff keys must be ones the game has. |
| The plugin is not listed (skipped); the start log and check say why | `PLUGIN_I18N` | A translation file of the plugin is not right ({where}): {detail} | A translation file is { "version": 1, "lang": "en", "files": { … } } with lang matching its name; it replaces existing text only, never adds a field. |
| The plugin is not listed (skipped); the start log and check say why | `PLUGIN_UI_SLOTS` | The "slots" of a ui plugin are not right: {detail} | "slots" is a list of hud.right, result.tab, stats.tab and room.panel, each at most once. |
| The plugin works, with a note in the check | `PLUGIN_UI_NO_SLOT` | The ui plugin asks for no slot, so its page is never shown | List where it goes in "slots", for example ["hud.right"]. |
| The ui plugin's page gets a refusal (ok: false, a rejected or a limit message) | `PLUGIN_SLOT` | The slot a ui plugin asked for was not granted: its manifest's "slots" does not list it, or another plugin holds it | List the slot in "slots" of plugin.json (hud.right, result.tab, stats.tab, room.panel). The protocol table grants one plugin at a time; when several ask for one slot, the match shows tabs to switch. |
| The plugin works, with a note in the check | `PLUGIN_UI_SLOT_SHARED` | Several ui plugins ask for the same slot ({detail}). The match shows tabs and displays one at a time | This is not a failure: the player can switch within the slot. Give them different slots if each should be visible at once. |
| The ui plugin's page gets a refusal (ok: false, a rejected or a limit message) | `PLUGIN_RATE` | The ui plugin sends messages too fast and was throttled | A plugin sends at most 20 messages a second (bursts of 40). Batch them, or send only when something changed. |
| The ui plugin's page gets a refusal (ok: false, a rejected or a limit message) | `PLUGIN_STORAGE` | The ui plugin's storage request was refused: the key is not allowed or the space is used up | A key is 1–64 characters of letters, digits and . _ -; a value's JSON is at most 4096 bytes; a plugin keeps at most 32 keys and 32 KB. |
| The ui plugin's page gets a refusal (ok: false, a rejected or a limit message) | `PLUGIN_INTENT` | The ui plugin tried to send a match action, which is refused | A ui plugin watches and never plays (it cannot become a bot or a cheat): do not send hello, ping, room.*, account.*, auth.*, g.* or b.* messages, nor carry one inside another message. |
| The ui plugin's page gets a refusal (ok: false, a rejected or a limit message) | `PLUGIN_SHAPE` | A message from the ui plugin is not shaped right and was dropped | Every message is { "v": 1, "t": <type>, … } with a type of ready, slot, resize, storage, notice or stats, at most 8 KB; schemas/ui.schema.json has the shapes. |
| The plugin is not listed (skipped); the start log and check say why | `PLUGIN_OFFER_REFERENCE` | An offer references an unavailable record: {detail} | Use official records or this plugin’s own items, chess and bonds declared in the room content set. |
| The plugin is not listed (skipped); the start log and check say why | `PLUGIN_OFFER_SHAPE` | This interaction window is not shaped right: {detail} | One offers/*.json is { "offer": 1, "id": "<name>", "when": { "at": ["battleCheck" or "prep"], "rounds": <rounds> }, "windowSec": <seconds>, "slots": 1–6, "options": { "source": "<a .json in the plugin>" } }; windowSec defaults to 0 (no window, nothing held back). |
| The plugin is not listed (skipped); the start log and check say why | `PLUGIN_OFFER_ROUNDS` | The round expression of this interaction window is not readable: {detail} | Write rounds as a list of 1–99 ([1, 3, 6, 11]), "any" (every round), { "every": N } or { "from": R, "to": R }; the window opens before that round begins, on any round — not only the ones the official schedule uses. |
| The plugin is not listed (skipped); the start log and check say why | `PLUGIN_DSL_SHAPE` | The DSL spec is not shaped right: {detail} | The whole spec is one object: { "dsl": 1, "pluginId": "<plugin id>", then "skill", "skills", "talents" or "meta" }. |
| The plugin is not listed (skipped); check names the DSL version | `PLUGIN_DSL_VERSION` | This version reads "dsl": 1 only | Put "dsl": 1 at the top of the spec. |
| The plugin is not listed (skipped); the start log and check say why | `PLUGIN_DSL_PLUGIN_ID` | The plugin id the DSL spec names is not the plugin that carries it: {detail} | Write the id of the plugin that carries the spec (its folder name) as "pluginId", or leave it out and the server fills it in. A plugin cannot spend another plugin's action budget. |
| The plugin is not listed (skipped); the start log and check say why | `PLUGIN_DSL_BUDGET` | "budget" is a whole number from 1 to 10,000,000 | Write a whole number, or remove "budget" for the default of 8000. A plugin whose actions run more often than that in one battle stops for that battle. |
| The plugin is not listed (skipped); the start log and check say why | `PLUGIN_DSL_LOOP` | The DSL names a loop or outside code, or nests too deep: {detail} | The DSL has no loops or code (loop, while, script …); "then" nests at most 4 deep and one value at most 64 levels and 64 nodes. Complex logic belongs to a script plugin. |
| The plugin is not listed (skipped); the start log and check say why | `PLUGIN_DSL_TRIGGER` | An unknown trigger ({where}): {detail} | In battle: always, deploy, battleStart, attack, hitDealt, hitTaken, kill, allyDeath, skillStart, skillEnd, every, hpBelow; in prep: roundStart, income, buy, sell, refresh, merge, levelUp, battleResult. |
| The plugin is not listed (skipped); the start log and check say why | `PLUGIN_DSL_CONDITION` | A condition is not right ({where}): {detail} | A condition is { "<name>": value } with chance, targetHas, selfHpBelow, enemiesInRange, bondActive or skillActive; prep takes round, chance and bondActive only. |
| The plugin is not listed (skipped); the start log and check say why | `PLUGIN_DSL_ACTION` | An action is not right ({where}): {detail} | "do" is a list of actions, each one of buff, status, damage, heal, sp, dp, push, pull, spawnToken, layers, shield, fx (prep: funds, layers, gainItem); docs/PLUGIN-DSL.md §4 has their fields. |
| The plugin is not listed (skipped); the start log and check say why | `PLUGIN_DSL_TARGET` | A target is not right ({where}): {detail} | A target is self, target, source, alliesInRange, enemiesInRange, enemiesInRadius, lowestHpAlly or allAllies; the "tile" of spawnToken is "around" or { "r": row, "c": column }. |
| The plugin is not listed (skipped); the start log and check say why | `PLUGIN_DSL_EVERY` | The interval of "every" is too short ({where}): {detail} | "seconds" is at least one tick (1/30 s). |
| The plugin is not listed (skipped); the start log and check say why | `PLUGIN_DSL_NUMBER` | A number is out of range ({where}): {detail} | Write finite numbers: the threshold of hpBelow is above 0 and at most 1, "times" a whole number from 1 to 8. |
| The plugin is not listed (skipped); the start log and check say why | `PLUGIN_DSL_DIV0` | A division by 0 ({where}) | The second term of "div" cannot be 0; to keep a value as it is, multiply it by 1. |
| The plugin is not listed (skipped); the start log and check say why | `PLUGIN_DSL_VALUE` | A value is not right ({where}): {detail} | A value is a number, { "bb": "<key>" }, { "talent": [index, "<key>"] }, or mul, add, sub, div, min, max of them; a list appears only inside those. |
| The plugin is not listed (skipped); the start log and check say why | `PLUGIN_DSL_SKILL` | A skill spec is not right ({where}): {detail} | "skill" is an object whose "kind" is instant, duration, ammo, charges, toggle or passive; several skills are "skills": { "<skill id>": { … } }. |
| The plugin is not listed (skipped); the start log and check say why | `PLUGIN_DSL_META` | The prep spec is not right ({where}): {detail} | Write "meta": { "on": [ { "when": <trigger>, "do": [ <actions> ] } ] }; "meta.key" is effect:<plugin id>:<name> with this plugin's own id. |
| The plugin is not listed (skipped); the start log and check say why | `PLUGIN_DSL_TALENT` | A talent is not right ({where}): {detail} | "talents" is a list of objects such as { "when": <trigger>, "if": <condition>, "do": [ <actions> ] }. |
| The plugin is not listed (skipped); the start log and check say why | `PLUGIN_CATALOG_SHAPE` | The catalogue file is not in the right shape: {detail} | A catalogue is a JSON object with "catalog": 1, a "name" and a "plugins" list. |
| The plugin is not listed (skipped); the start log and check say why | `PLUGIN_CATALOG_URL` | A catalogue or plugin address is not an https address this installer will fetch: {detail} | The address starts with https://, the host has a dot, and it has no user or password. A download uses a public address on port 443 only. Loopback, private, link-local and .local are refused unless the operator names the host in allowDownloadHosts. |
| The plugin is not listed (skipped); the start log and check say why | `PLUGIN_CATALOG_HASH` | A catalogue entry has no sha256, or it is not 64 lowercase hex digits: {detail} | Each plugin names the SHA-256 of its zip (64 lowercase hex digits). |
| The plugin is not listed (skipped); the start log and check say why | `PLUGIN_CATALOG_ID` | A plugin id is not valid, or it is repeated: {detail} | An id is 2 to 32 lowercase letters, digits and hyphens, and it appears once in the catalogue. |
| The plugin is not listed (skipped); the start log and check say why | `PLUGIN_CATALOG_FIELD` | A catalogue field is not valid: {detail} | Follow docs/plugin-catalog.example.json: version is semver, class is a known class, and long text is shortened. |
| The studio refuses the action and says why | `PLUGIN_CATALOG_SIZE` | The catalogue file is too large: {detail} | The catalogue document itself is at most 1 MB. A plugin zip has a 512 MB outer cap; the extracted folder is limited to 512 MB for cosmetic packs, 200 MB otherwise. |
| The studio refuses the action and says why | `PLUGIN_CATALOG_FETCH` | The catalogue could not be fetched: {detail} | Check that the address is public https on port 443, that the server can reach it, and that it is not redirected to a non-public address or off https. The one deadline covers the body, not each redirect on its own. A local catalogue file works too. |
| The studio refuses the action and says why | `PLUGIN_INSTALL_URL` | The install address is not a public https address: {detail} | Install a public https zip on port 443 only. A private or loopback address is refused unless the operator allowlist names it. A file on this machine can be given as a path, including a Windows drive or a UNC path. |
| The studio refuses the action and says why | `PLUGIN_INSTALL_HASH` | The zip SHA-256 does not match, or none was given: {detail} | An https install needs --sha256 (or the sha256 of a catalogue entry). Do not install when the hash differs. |
| The studio refuses the action and says why | `PLUGIN_INSTALL_SIZE` | The zip is over the size cap, or it is not the byte length the catalogue names: {detail} | A zip has a 512 MB outer cap; the extracted folder is limited to 512 MB for cosmetic packs, 200 MB otherwise. When the catalogue gives bytes, it has to be the zip size. |
| The studio refuses the action and says why | `PLUGIN_INSTALL_TIMEOUT` | The download timed out: {detail} | Check the network and try again. A zip waits up to 60 seconds, a catalogue up to 20. That one deadline covers the connection, the redirects and the body. |
| The studio refuses the action and says why | `PLUGIN_INSTALL_FETCH` | The download failed: {detail} | Check that the address opens and answers with the zip (HTTP 200). |
| The studio refuses the action and says why | `PLUGIN_INSTALL_REDIRECT` | The download was redirected to a non-public address, off port 443, or too many times: {detail} | Only a public https redirect on port 443 is followed, at most 5. Use a direct https address. |
| The studio refuses the action and says why | `PLUGIN_INSTALL_ZIP` | This zip cannot be installed: {detail} | The zip needs plugin.json (optionally inside one folder named with the plugin id). No path traversal, symbolic links, encryption or too many files. |
| The studio refuses the action and says why | `PLUGIN_INSTALL_CHECK` | The plugin failed its check and was not placed in plugins/: {detail} | Fix the plugin as node tools/plugin.mjs check says, then install again. A failed check deletes only the temporary files. |
| The studio refuses the action and says why | `PLUGIN_INSTALL_EXISTS` | plugins/ already has this id: {detail} | Without --force nothing is overwritten. --force moves the old folder to plugins/_replaced/ and does not delete it. |
| The plugin is not listed (skipped); the start log and check say why | `PLUGIN_FORGE_INPUT` | This is not a Forge pack that can be read: {detail} | Choose a workshop folder that contains pack.json, or a zip of that folder. |
| The plugin is not listed (skipped); the start log and check say why | `PLUGIN_FORGE_ZIP` | This pack's files are not safe to unpack: {detail} | Paths must stay inside the pack, with no symbolic links, at most 5000 files and 512 MB (the largest class ceiling; the plugin's own class check follows). Import another pack. |
| The plugin is not listed (skipped); the start log and check say why | `PLUGIN_FORGE_JSON` | JSON in the pack cannot be read: {detail} | JSON must parse, stay within 8 MB and 64 levels. A Forge pack may contain finite numbers within ±1e9 and safe integers; non-finite numbers and values past the safe-integer range are still refused. A number written into a plugin or into game data must still stay within ±1e9. |
| The plugin is not listed (skipped); the start log and check say why | `PLUGIN_FORGE_ID` | This pack's id cannot become a plugin id: {detail} | Pass --id with a plugin id: 2–32 lower-case letters, digits and -, for example rose-skin. |
| The plugin is not listed (skipped); the start log and check say why | `PLUGIN_FORGE_EXISTS` | The destination folder already exists, so nothing was written: {detail} | Choose another --out or --id, or move the existing plugin folder aside and import again. |
| The plugin works, with a note in the check | `PLUGIN_FORGE_MOUNT` | Panel mount needs manual adaptation: {detail} | Rewrite for the suggested slot; it is not the original mount position. |
| The plugin works, with a note in the check | `PLUGIN_FORGE_PANEL_SCRIPT` | Panel script was not copied: {detail} | Rewrite the panel script with postMessage API v1; import never executed it. |
| The plugin is not listed (skipped); the start log and check say why | `PLUGIN_FORGE_SCRIPT` | A script in the pack was not imported and was not run: {detail} | A kits/<id>.js becomes the sandboxed script plugin when its id is an imported record (or an official id declared in overrides) and its imports map to sp:sdk@1 (@kit/tier1.js, @sim/constants.js, @sim/detmath.js, the safe subsets of @sim/dir.js and @sim/targeting.js, the pack's ./ files); otherwise rewrite the logic as a JSON SkillSpec, DSL or a script plugin. The importer never runs a .js from the pack. |
| The plugin is not listed (skipped); the start log and check say why | `PLUGIN_INVALID` | The plugin has a problem: {detail} | Read the original line; if it is unclear, ask on GitHub with it. |
<!-- plugin-errors:end -->

**Schemas** (the plan's interface C7): `schemas/plugin.schema.json` (manifest 2) and `schemas/overlay.schema.json` (the
asset overlay), JSON Schema 2020-12 — manifest 2 uses `schemas/plugin.schema.json`, manifest 3 uses `schemas/keel-manifest.schema.json` (the studio
and `new` do) and an editor completes and checks it. A manifest or overlay is accepted exactly when the checks find
neither a problem nor a warning in it, on shared fixtures (the per-topic schema tests in `test/plugins/`); what only the checks
see is named in the schemas' descriptions: the folder (the id is its name; the files exist, of the class's types), the
running game's version against `app`, a plugin both required and in conflict or both after and before, a setting's min ≤
max and default within them, a theme naming a URL, an atlas beside its skeleton with its name, references the
installation lacks, the limits. The schema is a little stricter than the checks where they silently ignore a value of
another type (`englishName`, `credits`, `license`, `authors`).

**Templates are modules**: a template is one file of `server/studio/templates/` (its class, its target kinds, its
slots for a target, the overlay of a new plugin) beside one of `public/studio/js/editors/` (its previews and what its
slots take). The `dsl` template is a content plugin (one operator and one prep spec) with a structured gameplay editor. All gameplay templates use the same `build` contract; cosmetic templates retain their slot editors.

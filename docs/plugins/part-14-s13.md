# PLUGINS §13 — Scripts (P3)

Part of [PLUGINS.md](../PLUGINS.md)

## 13. Scripts (P3)

P3a is **trusted execution**, disabled by default; P3b sandbox mode is described below. The static `sandboxable: true` label says that a script uses the
portable API; it does not make that script safe. Native imports can fully control the page or execute server code.
Only enable code the server owner and every player trust. The adopted sources are the owner's 0.3.0 plan C2/C3 and
the plugin design §3.4, §3.6, §5 and §7.6; DESIGN §32.10 records the implementation choices.

A `script` manifest has `entry.sim` and/or `entry.meta` (one self-contained `.js` module each), their `sim.code` and
`meta.code` permissions, and optionally the same data and art parts as a content plugin. A shared entry runs once.
Copy `plugins/_template/keel-script/` to `plugins/script-demo/` (the manifest-2 `_template/script/` folder is no longer
shipped, and `plugin new script` currently fails with `ENOENT`); its original training guard has a deployment ATK talent,
a duration skill and a harness test. Its art references the installed game; it contains no game files.

```js
import { kit } from 'sp:sdk@1'; // optional; sp.kit supplies the same helpers
export default function setup(sp) {
  sp.kits.register('char_x_example_guard', bb => ({
    skill: { kind: 'duration', duration: 10, mods: { atkPct: kit.num(bb.atk) } },
    talents: [{ install(battle, unit) {
      battle.on('deploy', ctx => {
        if (ctx.unit === unit) sp.kit.statBuff(battle, unit, 'example:atk', { atkFlat: 25 });
      }, { owner: unit });
    } }],
  }));
}
```

`setup(sp)` is synchronous, registrations close afterwards. Per-battle state belongs in `unit.mem` or a WeakMap keyed
by battle, never in a module variable. Child hosts and browsers run setup in the composition's
resolved load order. While composing a set, a disposable child probes each plugin's registrations (5 s default ceiling per
uncached plugin (`SP_SCRIPT_PROBE_MS`) [ASSUMED]). The parent combines the registration reports in load order and rejects conflicts.
The probe uses SIGKILL on timeout; spawnSync waits for the child to exit before composition returns a failure, whose
message names the ceiling and the variable (`script setup exceeded 5000 ms; child terminated (SIGKILL); a slow or busy
server can raise SP_SCRIPT_PROBE_MS`, GitHub #847).
Results, including failures, are cached per registry by plugin id + lock hash + actual descriptor hash + normalized
settings (256 recent results [ASSUMED]); changing settings or executable bytes requires another probe. This also
prevents a stale or missing lock in an explicit CLI test from reusing another source's result.
C1 remains synchronous: **the lobby pauses during each uncached probe**, including rooms without plugins. Several
uncached plugins add their pauses together. Moving to async spawn requires coordinating the C1 builder, content/room
set resolvers, lobby and studio/CLI callers; this step preserves their synchronous contracts. The HTTP/lobby process
never imports author modules. Actual duplicate registrations, including computed ids and
normal/elite chess aliases, fail composition with `PLUGIN_SCRIPT_CONFLICT`. [ASSUMED] `overrides: [<official kit id>]`
allows replacing an official kit; it never allows overwriting another plugin's registration. Vanilla registries stay
empty. Only plugin `char_x_…` ids add a shop charId lookup; official dispatch stays the same.

| API | Contract |
|---|---|
| `sp.kits.register(id, builder)` | `(bb, chess, def) => Kit`, SIM §7; `sim.code` |
| `sp.enemies.register(id, builder)` | `(def) => { install(battle, enemy) }`; install on enemySpawn before ordinary enemy handlers; `sim.code` |
| `sp.content.register({ id?, install?, registerMeta? })` | One module id (defaults to plugin id); install per battle; registerMeta receives `{ register(key, handler) }` during setup; permissions for each half |
| `sp.meta.register(key, handler)` | META §2 keys and hook contracts; `meta.code` |
| `sp.kit` / imported `kit` | `num`, `talentBb`, `talentGrid`, `moduleBb`, `traitBb`, `moduleOn`, `up`, `cheb`, `isMainHit`, `byEnemyAttack`, `skillBusy`, `giveSp`, `onHitBy`, `onHitOn`, `onDamagedOn`, `enemiesInGrid`, `alliesInGridOf`, `enemyInRange`, `statBuff`, `toggleBuff`, `instantKind`, `skillRec`, `skillBbOf`, `batMod` — tier1 signatures |
| `sp.math` / imported `math` | The exports of `server/sim/detmath.js` |
| `sp.constants` / imported `constants` | Frozen simulation constants |
| `sp.dir` / imported `dir` | Frozen `dirVec(direction)`, `offsetTile(row, col, dr, dc, direction)`; frozen returned arrays |
| `sp.targeting` / imported `targeting` | Frozen `absoluteRangeKeys(grid, row, col, direction, extend = 0)`; frozen tile keys; at most 1024 input cells [ASSUMED] |
| `sp.settings` | A frozen copy of the manifest's normalized settings, included in cs |
| `sp.log(...values)` | At most 20 lines per setup, each value truncated to 500 characters [ASSUMED] |

The facade supplies no fetch, dynamic import, storage, clock or unseeded randomness. Hooks and engine helpers follow
SIM §5–7. Use `battle.rng`, `after` and `every`. `tools/plugin.mjs check` and the registry use the same lexical scan
(`shared/plugins/scriptCheck.js`): only `sp:sdk@1` imports, no dynamic import/re-export, eval, Function, require,
process/globalThis, fetch/XHR/WebSocket, Date, Math.random or localeCompare; common ambient browser APIs and
implementation-approximated Math functions are also refused. This is deliberately not a complete parser or a sandbox;
obfuscation can evade it, and conservative scans can refuse inert template/regex text. `trusted` page/server entries
are unrestricted and never labelled sandboxable; their sim/meta entries still use the SDK checks.

Geometry helpers read no battle state and incur no engine-action charge; their caller still uses the callback budget.
`sortEnemyTargets` remains unavailable: it mutates its candidate array, uses live Unit references and calls Battle.remainingDistance.

**Budget.** Script callbacks and engine actions use the same per-battle/per-plugin counter as DSL (default 8000).
Setup installs, hooks, timer callbacks and skill callbacks count. Engine actions (damage, buffs, spawning, DP, etc.)
count too; exhaustion unwinds that callback, cancels the plugin's timers and removes its tagged buffs, records one
`plugin:<id>` error and leaves other plugins running. Existing skill mods remain until their skill ends, and existing
statuses/summons are not recalled, as in DSL. [ASSUMED] Prep hooks share a separate 8000-call counter per match round
across seats; prep effects are server authoritative. Direct engine mutations remain part of kit duties in both modes. Worker/child watchdogs interrupt nonreturning
simulation code; native trusted page code can still block the page.

**Owner gates.** `SP_PLUGIN_SCRIPTS=trusted` plus `plugins/config.json`:

```json
{ "trusted": { "script-demo": "<SHA-256 of the exact plugin.lock.json bytes>" } }
```

Pack and review again after changing any plugin file. Every lock entry's SHA-256 and byte count must match; extra or
missing files refuse execution (`PLUGIN_TRUST_PIN`). Unset/unknown mode leaves
script/trusted plugins listed as `disabled` (`PLUGIN_SCRIPTS_DISABLED`). Public and wildcard listening addresses refuse
execution (`PLUGIN_TRUST_PUBLIC`), regardless of the request's address; `trusted-force` explicitly overrides this
[ASSUMED name]. `net.isIP` validates listening literals before numeric checks of IPv4 `0.0.0.0/8`, every all-zero IPv6 spelling
and IPv4-mapped IPv6; local mapped addresses use their IPv4 classification. `isLocalIp` supplies local-network
classification. After listen succeeds the server rechecks `server.address().address`, disables refused scripts across
future registry scans and waits for any started trusted service child to exit.
Script room classes default on in sandbox/trusted modes; trusted classes default on only in trusted modes; policy `classes`, `allow`, and `rooms` still apply.
Startup logs list accepted and refused plugins with plain-language reasons. The snapshot remains fixed for a running
set; stop a running match/server to revoke already executing code.

**Consent and bytes (native trusted execution).** A trusted room adds `content.trusted = { plugins: [{ id, version, hash, permissions, authors }],
consent: { <seat>: boolean } }`. `hash` identifies the canonical gameplay file snapshot (§6), excluding notices and personal themes; server-owner pins still use the full raw lock SHA-256. `room.consent { cs, accept }` affects only the sender's
seat; every active human must accept before `room.start` (`PLUGIN_CONSENT`). Bots need no page consent. Disconnects
keep the seat's consent, a new cs clears it. The browser remembers its own decision in `sp.plugin.consent.<cs>`;
server state alone never authorizes page execution. The risk dialog names authors, hashes and permissions and says
「它可以完全控制你的游戏页面」; seats show 「已同意」 and a red 「受信任插件」 banner stays through the match.

Scripts are immutable `scripts/<id>.json` descriptors containing the original manifest and entry source texts.
Their hashes enter each plugin's `files['@script']` in cs; `/cs/<cs16>/index.json` lists their routes. Each actual
manifest and source is checked against that hashed composition before native import. SDK imports are linked to the
runtime SDK, then Node imports the verified source natively. Browsers use the descriptor's `browserSources` snapshot (sim/meta
SDK alias linked to `/shared/plugins/sdk.js`; trusted page source unchanged), served verbatim at
`/cs/<cs16>/scripts/<id>/<entry>` with JavaScript MIME. The page verifies these exact response bytes before native
import at that same address; simulation Workers receive the checked snapshot and only perform module imports.
Execution mode and browser source bytes are covered by `@script`. Site CSP keeps script-src self plus importmap
hashes, without data:, blob: or unsafe-eval; only the simulation Worker (`SIM_WORKER_CSP`) permits SES eval, and it is
also where native Keel modules run. Native Keel modules additionally wait for this
browser's own confirmation per content set (`sp.plugin.native.<cs>`, `public/js/ui/nativeConsent.js`): until then the
seat does not become ready and the simulation does not execute them. The server never imports native sim modules: it
reads manifests/locks and serves their sources, while a native room's battle is client-simulated. Native `match`/`policy`
modules are not sent to the page; they run only in the server's match meta runtime (D11). In a room with native sim code,
server-run fallback fields (bots, takeover, a boss field with no human authority) are delegated to a connected browser
(the room host first) as a background `b.start`; only when no browser can take one does the server run it with the
plugin's data but not its sim code. Client-result verification is off for rooms with native sim code. The browser fetches
these descriptors only after
its own consent. An unconsenting spectator still loads data and reads server results/snapshots, but never receives a
script execution payload or becomes battle authority [ASSUMED]. Server bot fights, takeovers and SP_VERIFY use the
same registered extensions in the set's child; script sets always use a process even with SP_MATCH_HOST=worker.

**Experimental trusted class.** `entry.server` exports `activate(api)` (or a default function); enabled/pinned server
entries run at startup in one separate child, never the HTTP process. `api.http.route('/x/<id>/…', fn)` registers an
exact path whose handler receives a frozen `{ method, path, url }` and returns a JSON value. No live request/socket is
passed. `api.lobby.on(name, fn)` receives frozen copies for `roomCreated`, `playerJoined`, `playerLeft`, `matchStarted`,
`roomClosed`. `api.health.extend(value)` replaces that plugin's JSON under `/healthz.plugins[id]`. Routes never leave
`/x/<id>/`: both the child API and parent IPC receiver check the loaded plugin id, reject `..`, `%2e` in any
letter case and backslashes, and dispatch by the same raw path used by the HTTP handler (query excluded). A nonmatch
continues to the original health/static handler. `health.extend` accepts at most 16 KiB of serialized UTF-8 JSON per
plugin [ASSUMED]; the parent rechecks the limit and ignores invalid/unknown-id health updates. Activation and requests
time out after 5 s [ASSUMED]. Either timeout, startup failure or `close()` sends SIGKILL and waits for the process to
exit; pending requests fail and registered routes/health are cleared. All trusted server entries share this child,
so stopping it stops them all. The 128 MB limit is V8's old-space heap, not an RSS limit or a restriction on native
code spawning further processes. These restrictions describe the API, not the native
code's privileges. Standalone server entries need no browser consent; room/page entries must include room scope to
be selected. `entry.client` is a self-contained `.js` ES module with `trusted.page`; explicit acceptance reloads the
page with `?cs=<cs>&room=<room>` and the restored, consenting page imports the checked module. Reload to unload page
code; native imports cannot revoke side effects. Server entry changes take effect on restart.

**Author tests.** `node tools/plugin.mjs test <id>` explicitly executes that installed plugin's `test/*.test.js` with
its composition preloaded, SDK registrations installed and the official bounds set. Tests may import
`../../../test/helpers/battleHarness.js`; they are test code, not portability-scanned entry modules. Production trust
gates remain unchanged. This command is explicit authorization to execute local code: it does not require
`SP_PLUGIN_SCRIPTS` or a matching `plugins/config.json` trusted pin (a missing/stale pin does not stop it). Review the
files being tested; this is not validation that they are the production-pinned version. Test execution has a 120 s CLI timeout [ASSUMED].
The report is Node's spec reporter on every supported Node version, also when the output is not a terminal (an IDE
console, a redirect, CI), where Node 22 would otherwise print TAP.

### P3b sandbox execution

`SP_PLUGIN_SCRIPTS=sandbox` enables script-class plugins with a valid lock and matching bytes, without an owner
pin or per-player consent; public listeners are allowed (maintainer decision, 2026-10-14). The start scripts set it
with `--scripts sandbox` (`scripts/launch.mjs`; `--scripts off` drops an inherited value), and on Windows a double click
on `scripts/start-windows-sandbox.bat` is `start-windows.bat --scripts sandbox`. The room labels
these `脚本（沙箱）`; matches remain unofficial. Trusted-class plugins stay disabled in this mode. In trusted modes a
mixed script/trusted composition runs entirely natively and requires consent for every member [ASSUMED]. Execution
mode is pinned inside the hashed descriptors, so a mode change creates a new cs.

Both modes consume the same `scripts/<id>.json` descriptors and real `createSDK(plugin, { settings, log })` API above.
The sandbox validates descriptors, initializes SES before importing the engine, runs setup in one Compartment per
plugin, then seals the real extension registry. Preflight also uses a permission-limited SES child, with the same
5 s SIGKILL/cache and synchronous lobby-pause limitation described above. There is no native fallback.

Each script exports `default function setup(sp)`. A separate SES Compartment per plugin receives only the hardened
SDK capability and deterministic Math. Static imports can name `sp:sdk@1` (`sp` / default / `kit` / `math` / `constants`) or an own relative JS file.
Production manifests still allow only self-contained entries; relative imports here describe the low-level loader.
Exact source bytes are hashed before use; source length is checked before copying bytes. [ASSUMED] at most 64 files / 1 MiB per plugin. The initial module adapter
rejects cycles, export-star, mutable/destructuring export declarations, dynamic import, import.meta, async/generator
code and `**`; imported values are initialization-time bindings and module exports are hardened. Keep state inside
callbacks. `Math.pow` accepts integer exponents only, |base| ≤ 2^500; `Math.hypot` takes two finite numbers. No clocks,
random, fetch, timers, DOM, filesystem, worker creation, weak references or shared memory are exposed.

All gameplay rooms, including data and DSL, simulate in a browser Worker. A plugin installation, construction or step reply delayed beyond 2 seconds
[ASSUMED, host-configurable; trusted engine/data cold loading has a separate 15 s deadline] terminates it and requests server takeover, with a translated player notice. Script
server hosts are separate permission-limited Node processes with heap limits and a heartbeat watchdog; their rooms
return to the lobby when the host dies. Neither original nor data/DSL-only nor native trusted rooms call lockdown.
Guest globals shadow harden/lockdown; SDK-owned record results are frozen copies, target arrays are shallow-frozen,
and Battle/Unit/hook handles stay mutable. errorTaming=safe clears host stacks too.

Residual risks: SES/V8 bugs, deliberate desync, browser-process memory exhaustion, and same-origin IndexedDB after
a Worker escape. Node 22 permissions do not restrict network and are not a malicious-code security boundary; an
escape can probe the server's network or read its allowed install tree and targets of links inside it.
Do not put links pointing outside inside the installation root; use a network namespace/container to restrict network. Prefer a low-privilege account/container
with outbound-network and OS resource limits. Chrome regression coverage includes CSP and sandbox behavior;
Firefox and Safari have not had dedicated sandbox verification. See [DESIGN §32.11](../history/0.3.0.md#3211-p3b--worker-simulation-ses-and-csp)
and [deployment](../DEPLOY.md).

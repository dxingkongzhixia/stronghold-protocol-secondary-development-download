# PLUGINS §14 — Interface plugins (P4)

Part of [PLUGINS.md](../PLUGINS.md)

## 14. Interface plugins (P4)

A ui plugin is a page. The server lists it and serves its frame files; each player decides, in this browser, whether
to show it. It is unofficial. It is not a member of a room's `plugins[]` and a room cannot switch it on
(`PLUGIN_BLOCKED`). It adds nothing to `cs` and it does add its own `vs` (§6).

**Manifest.** `class: "ui"`, `scope` including `personal` (that is the only scope this class has), permission
`ui.frame`, `entry.client` an `.html` path, `slots` any of `hud.right`, `result.tab`, `stats.tab`, `room.panel`.
`description` is the 简介. The `.html`, `.js`, `.css` and `.png` files must sit in the directory of `entry.client`.
Start from `plugins/_template/keel-ui/` (a damage tally; the manifest-2 `_template/ui/` folder is no longer shipped, and
`plugin new ui` currently fails with `ENOENT`). A folder whose name starts with `_` is a template: the registry
never loads it.

**The frame.** The page runs in `<iframe sandbox="allow-scripts">` — no `allow-same-origin`, so its origin is the
opaque string `"null"` and it cannot read this site's storage or credentials. The host iframe uses `color-scheme: dark`
and a transparent background. [ASSUMED] That clears the opaque white canvas; a background the plugin's own page paints
still shows. The generated Forge skeleton and `plugins/_template/ui/` set `color-scheme: dark` on `html` for the same
reason. The iframe points straight at that plugin's own
`/p/<id>/<hash8>/<entry>`. Its first load is the entry, and any later load destroys the frame: the host then clears
`ready` and posts nothing more. `postMessage` to `"null"` cannot tell those documents
apart. Files at `/p/` for a ui plugin, and not cosmetic art, are sent with
`Content-Security-Policy: default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'none'; sandbox allow-scripts; frame-ancestors 'self'; base-uri 'none'; form-action 'none'`
(`UI_FRAME_CSP`), on 200, 206 and 304. The `sandbox` directive is what still applies when that URL is opened at the
top level; a `<meta>` sandbox does nothing. The header has no `allow-same-origin`. [ASSUMED] `'self'` may not match
the opaque origin, so an inline script runs and a separate script file may not; that is not repaired by granting the
iframe the page's origin. [ASSUMED] A snapshot or a private view already posted can leave in the URL of the
navigation that exits the entry. Later posts stop; that does not recall the copy. `navigate-to` was not measured and
is not the fix. The rest of the site uses the separate P3b policy (§13).

**The feed** is postMessage API v1 (`shared/plugins/ui.js`, `schemas/ui.schema.json`). The host sends the player's
visible `m.public` (a subset), the player's own `m.private` (a subset), throttled events and snapshots of the battle
on screen, and unit stats when the plugin asks. It also sends, still read-only: `result` (settle stats already on the
result screen; no lineup, diy or seed), `net` (connection status; latency is the field `rtt`, because the key `ping`
is a client intent) on change and then at most once a second, and `state.room` (seats, including empty holes, and the
room's plugin ids, never the join code). `welcome` may add `version` (`PROTOCOL_VERSION`), `lang`, `plugins` and the
scalar prefs already stored for that plugin. A plugin that only reads `t === 'welcome'` keeps working. The plugin may
ask for a slot, a height, a short notice, and a few namespaced storage keys (`sp.plugin.<id>.`, proxied by the host
page). It cannot send a match intent: a message whose type is `hello`, `ping`, `room.*`, `g.*` or `b.*`, or that
carries one, is rejected. The host never turns a plugin message into a client→server message. Nothing in these feeds
lets the frame reach the parent page.

**Limits [ASSUMED]:** 20 messages a second per plugin, burst 40; battle pushes at 4 Hz, ≤ 40 events a batch; a
snapshot whose JSON is over 48 KB is dropped with `truncated`, and `truncated` is also set when a string, array, object
or nesting depth was cut (the partial snapshot is kept when it still fits); a plugin message over 8 KB refused;
storage keys of 1–64 characters from `A–Z a–z 0–9 . _ -`, not `__proto__`, `prototype`, `constructor` or `..`, a JSON
value ≤ 4096 UTF-8 bytes, ≤ 32 keys and ≤ 32 KB UTF-8 per plugin; height 48–480 px; a notice ≤ 80 characters, and a
distinct notice at most once per 2 seconds (the same text is still delivered so toasts can merge); connection pushes
after the first at most once a second (`netHz`) [ASSUMED]; one slot per
plugin. The protocol table grants one plugin per slot at a time. When several ui plugins ask for the same slot, the
match shows the first by name and the player switches with tabs in the slot (`PLUGIN_UI_SLOT_SHARED` is a warning, not
a refusal). [ASSUMED] That name order is the initial tab, and a later sync does not override a tab the player already
chose. At most 8 mounted. `hud.right` (`.gm__ui-slot`) sits at the right edge above the hand area
(`public/css/components.css`: `right: .16rem; bottom: .7rem; width: 2.6rem`), and its
height stops under the ready button, so it does not cover the shop, the hand, the ready button or funds at 1280×720
or 1920×1080. [ASSUMED] Both viewports are 19.2×10.8rem; the hand's top is the dock clearance 4.76rem; the slot's
bottom is 4.88rem and its right inset is 0.92rem. Engine `dmg` / `heal` tuples expose the HP at `amount` (the unit id
is `unitId`). The private subset drops loadout, ops, diy, effects, nextEnemies, personalChoice, rewardOffer and
tokens. The exact allowlists are `subsetPublic` and `subsetPrivate`. Storing a snapshot does not trip
`PLUGIN_INTENT` just because the host had labelled it `b.snap`.

**Switches.** 设置 → 「界面插件」 is `localStorage` (`sp.pref.ui-plugins`). It does not affect other players. The host
may 「推荐」 (`sp.pref.ui-recommend`); the room shows 「房主推荐」 and each player still decides. [ASSUMED] the
recommendation is this browser's until a later phase copies it onto the existing `room.state` — no new protocol
message. The host may toggle it during a match because it changes no match.

**Errors.** `PLUGIN_SLOT`, `PLUGIN_RATE`, `PLUGIN_STORAGE`, `PLUGIN_INTENT`, `PLUGIN_SHAPE`, `PLUGIN_LIMIT` live in
`shared/plugins/ui.js` and are included in `shared/plugins/errors.js` (§15).

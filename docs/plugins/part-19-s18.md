# PLUGINS §18 — Remaining limits

Part of [PLUGINS.md](../PLUGINS.md)

## 18. Remaining limits

Implemented features are documented in §9–§17: cosmetics, data, room content sets, DSL, scripts, interface widgets,
the studio and trial bench, Forge import, and catalogue/address installs. The following remain unavailable:

- Plugin fonts are not applied. Theme variables of the allowlist are applied on this player's page only (§9.1).
- `allowIncompatible` (boolean or plugin-id list) admits reviewed old gameplay plugins in this fork; it never bypasses data validation, script permissions, trusted pins or consent.
- Additional mode-code hooks and plugin-specific `golden` / `simcheck` / balance-tool switches have not been added.
  A plugin declares interaction windows at the host's existing moments instead (`offers`, §10b); a window with a phase
  of its own, and a window whose pick carries plugin code, are not part of that part.
- Personal plugins refresh on the next catalogue fetch; file changes are not pushed to every player's preferences.
  UI recommendations are local to the host's browser until a shared room recommendation protocol exists (§14).
- The trial bench simulates a single battle, not prep economy or a complete PvP mode (§15). Forge import carries
  `kits/` only when their imports map to `sp:sdk@1`, and does not convert other scripts, server logic, summons or
  every record kind (§16). Sandbox/SDK restrictions are in §13 and PLUGIN-API.md.

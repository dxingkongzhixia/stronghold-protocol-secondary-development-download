# PLUGINS §1 — Principles (the maintainer's decisions of 2026-10-12)

Part of [PLUGINS.md](../PLUGINS.md)

## 1. Principles (the maintainer's decisions of 2026-10-12)

- **The original game is always the default.** A room plays the vanilla content unless its host chooses plugins (P1c);
  the golden results, DESIGN and the fidelity checks cover the original content only.
- **Plugins are marked unofficial** wherever they are shown — the catalogue (`unofficial: true` on every class but
  `lang`), the title screen (「本服务器安装了 N 个插件」), the room (「原版」 / 「插件 ×N」, the panel's 非官方 marks),
  the diagnostics (`content: … cosmetic vs=… plugins=…`, `MODDED …` for gameplay plugins), and with gameplay plugins
  the briefing, the HUD corner, the result and the statistics (such matches stay out of the overview by default; a match
  with cosmetic plugins only is still the original game — §9, §11).
- **No third-party code in a battle unless the server owner switches it on.** Art and data plugins carry no code, and
  the declarative DSL (§12) is data, not code. An interface plugin (P4, §14) runs only inside a sandboxed iframe: it sees
  a read-only feed and cannot send a match intent. Code plugins (`script`, `trusted`, §13) are off by default: trusted
  execution needs the owner's switch, a pinned lock and every player's consent (P3a); sandbox mode
  (`SP_PLUGIN_SCRIPTS=sandbox`) runs script code in SES compartments — a Worker in the page, a restricted child process
  on the server (P3b). Trusted-class code never enters the sandbox.
- **No plugin overrides arbitrary project files**; a plugin changes only what its class allows, through its manifest.
- **Gameplay plugins are installed on the server** (every player of a room plays the same content and the server can
  still check a battle). Players never install gameplay content of their own.
- **Never put official game files in a plugin**; a plugin refers to the art the installation already has.
- **Bug reports from a plugin room** go to the plugin's author first; please reproduce on the original content.

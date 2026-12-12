# PLUGINS §12 — DSL

Part of [PLUGINS.md](../PLUGINS.md)

## 12. DSL

A plugin describes a skill, a talent or a small prep effect in JSON (P2). No plugin code runs. The vocabulary, the
per-battle action budget and the worked examples are [PLUGIN-DSL.md](../PLUGIN-DSL.md). `compileDsl` in
`server/sim/content/dsl/compile.js` turns a spec into a Kit; `kitOf` calls it when the chess record carries `dsl`.
`server/match/dslMeta.js` turns the prep half into MetaRegistry hooks. The schema is `schemas/dsl.schema.json`.
A content plugin puts the battle spec on `kit.dsl` (permission `dsl`, and `data.add` for the operator) and prep
specs in the manifest `dsl` part. The builder validates them, writes the battle spec onto the record, stamps the
host `pluginId`, and stores prep specs as `data.dsl[<plugin id>]` (part of `cs`). A vanilla set has no `data.dsl`.
The match host registers each prep spec after `setData` and before importing Match, then grants every player an
EffectRef for that key. A bad spec refuses the whole set (`PLUGIN_DSL_*`, or `PLUGIN_DATA_BOUND` for a literal past
the official cap). [ASSUMED] `data.dsl` is reserved: a data patch cannot write it (`PLUGIN_DSL_PLUGIN_ID`), and the
builder attaches it only from its private prep list. Only the record owner may write that record's DSL; `potDown`
cannot write `dsl` or `pluginId`. The runtime validator rejects unknown fields the schema already rejects
(`additionalProperties: false`). `plugin check` is shape-only for the host id inside a prep key and for numeric caps;
`buildContentSet` is the gate. [ASSUMED] If compilation still throws, the battle ends immediately as `forced`
(`content:dsl` in `battle.errors`, `result.errors > 0`). It does not continue with an empty kit or the generic kit.
The player sees the ordinary 战斗结束 box. A hashed set that skipped the builder still fails host boot (`boot-error`,
room `plugin-start`, `PLUGIN_DSL_META`). The host supplies the plugin id (an author id cannot take another plugin's
budget; omitting the author's id is allowed). Prep keys are `effect:<that id>:<local>`. DESIGN §32.7. A vanilla
battle does not call the compiler (the module is statically imported, so it is loaded but idle). Direct literals use the official-bounds cap (`max(10 × official max, 64)`); an expression
result is clamped to that cap. `duration`, action amounts and `rangeExtend` are not in that table [ASSUMED].

<a id="13-scripts-p3a"></a>

# Vendored AlphaArk training stack

This directory vendors the AlphaArk Rust environment and Python trainer used by
`tools/alphaark/fork-training.mjs` to build and train our own model on the fork's
V3_1_1 staging data.

- Upstream: <https://github.com/Archettto/alpha-ark.git> (retrieved 2026-12-20).
- Code licence: GPL-3.0-or-later (see `LICENSE`, `NOTICE.md`). AlphaArk is an
  unofficial fan work derived from Stronghold-Protocol; game data belongs to its
  original rights holders and is not relicensed here.
- Weights (`econ-v0.3.1.*`, `placement-v0.2.0.*`) are CC BY-NC 4.0 and are **not**
  committed: keep them in the gitignored `models/` directory, or point
  `ALPHAARK_ROOT` / `--alphaark` at another checkout.
- Build outputs (`engine/target/`), run artifacts (`.runs/`, `runs/`) and raw data
  (`data/`) are gitignored as well.

Vendored: `engine/src`, `engine/tools`, `engine/Cargo.toml`, `engine/Cargo.lock`,
`training/econ` (including `versions/v3_1_1`), `training/train`, `env.sh`,
`LICENSE`, `NOTICE.md`. Local adjustments needed on this machine: the `mimalloc`
allocator dependency/attributes were removed from the engine so it builds with the
available MSVC toolchain, and the engine `target/release/sh_env(.exe)` is built
locally from that source.

Typical use (from the repository root):

```powershell
node tools/alphaark/fork-training.mjs prepare
node tools/alphaark/fork-training.mjs smoke
node tools/alphaark/fork-training.mjs eval --seed 9700000
node tools/alphaark/fork-training.mjs train --python <python-with-numpy-torch-cuda>
```

The CLI defaults to this directory as `ALPHAARK_ROOT`; outputs go to
`training/alphaark/.runs/fork-v3_1_1` unless `--out` / `ALPHAARK_FORK_OUT` is set.
Only the vanilla `act3autochess@V3_1_1` profile is currently supported for Rust
training; plugin content sets are rejected with `PLUGIN_UNSUPPORTED_FOR_RUST`.

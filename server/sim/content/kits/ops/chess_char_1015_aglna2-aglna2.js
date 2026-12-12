// server/sim/content/kits/ops/chess_char_1015_aglna2-aglna2.js — 予愿安洁莉娜 (char_1015_aglna2) in this mode, tier 3
// (custom: tools/build-data.mjs CUSTOM_CHESS). The mode fields the operator as the chess `chess_char_1015_aglna2_a`;
// its mechanics are the same as her 自选 kit (ops/op-aglna2.js), which is the researched one (PRTS notes + the client's
// charpack), so this file only routes the chess to it. Keeping one implementation means the mode gets the 2026-12
// fixes too: S3 flies to an unblocked flying enemy inside her original 3-9, anchors the range on her deployment tile,
// leaves 一会儿见！, returns home at the end, hits 3 ground enemies plus 1 flyer, and its anti-air sanctuary only
// covers damage whose source flies; S2's 2.5 s chant has 0 block and no attack, and its glide sweeps the 3×5 path.
import aglna2 from './op-aglna2.js';

const build = aglna2.char_1015_aglna2;

export default {
  chess_char_1015_aglna2_a: (bb, chess, def) => build(bb, chess, def),
};

// Score/state parity guards for the act2 JS teacher vs Rust sh_env gap:
// - the eval env must not enable Rust-only prep-end layer-order fixes (SH_LIVE_LAYERS) that move layers between bonds;
// - the Rust item handler must cover the fork act2 items.json consume-on-equip buff key for 随身身份牌
//   (`use_equip_reward_char_chess_bond_layer`, not only V3_1's `use_equip_bond_layer`).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { alphaarkForkEnv, versionInfo } from '../../training/tools/fork-training.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

test('alphaarkForkEnv keeps Rust-only SH_LIVE_LAYERS off so bond layers match the JS fork teacher', () => {
  for (const raw of ['act3autochess@V3_1', 'act3autochess@V3_1_1', 'act2autochess']) {
    const version = versionInfo({ version: raw });
    const P = { repo: 'R', tables: 'T', diy: 'D', diyPool: 'POOL', simdata: 'S', alphaarkRoot: 'A', runs: 'X', version };
    for (const evalMode of [false, true]) {
      const env = alphaarkForkEnv(P, { net: 'N', evalMode });
      assert.equal(env.SH_LIVE_LAYERS, '', `${raw} evalMode=${evalMode}: JS prep-end layer order is the source of truth`);
      assert.equal(env.SH_REAL_FIXES, '');
    }
  }
});

test('Rust effects handles the fork act2 随身身份牌 consume-on-equip buff key', () => {
  const src = fs.readFileSync(path.join(ROOT, 'training', 'engine', 'src', 'effects.rs'), 'utf8');
  assert.match(src, /"use_equip_bond_layer"\s*\|\s*"use_equip_reward_char_chess_bond_layer"/);
});

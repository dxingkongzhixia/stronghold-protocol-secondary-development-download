// test/sim/snapshot-flags.test.js — 隐匿 and 迷彩 are separate snapshot bits (shared/constants.js UF.STEALTH /
// UF.CAMOU): the client plays a different official loop for each (common_stealth vs common_buff_micai_*), and 迷彩 is
// not 隐匿 for the talents that read the stealth flag.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { flagsOf, fxBuffView } from '../../server/sim/snapshot.js';
import { UF, FX_BUFF_KEYS } from '../../shared/constants.js';

const unit = (flags, extra = {}) => ({
  side: 'ally', s: { flags, shield: 0 }, blocking: [], buffs: [], skill: null, motion: 'WALK', ...extra,
});

test('迷彩 and 隐匿 are distinct bits', () => {
  const camou = flagsOf(unit({ camou: true }));
  assert.ok(camou & UF.CAMOU, '迷彩 sets CAMOU');
  assert.equal(camou & UF.STEALTH, 0, 'and not 隐匿');
  const stealth = flagsOf(unit({ stealth: true }));
  assert.ok(stealth & UF.STEALTH, '隐匿 sets STEALTH');
  assert.equal(stealth & UF.CAMOU, 0, 'and not 迷彩');
  assert.ok(flagsOf(unit({ stealth: true, camou: true })) & (UF.STEALTH | UF.CAMOU));
});

test('fxBuffView lists only the whitelisted buffs a unit carries, sorted', () => {
  const withBuffs = (...keys) => unit(0, { buffs: keys.map((key) => ({ key })) });
  assert.equal(fxBuffView(withBuffs()), null, 'no buffs');
  assert.equal(fxBuffView(withBuffs('ab:rage')), null, 'a buff outside the list');
  assert.deepEqual(fxBuffView(withBuffs('titi:vigor')), ['titi:vigor']);
  assert.deepEqual(fxBuffView(withBuffs('titi:vigor', 'ghost2:abyss', 'ab:rage', 'titi:vigor')),
    ['ghost2:abyss', 'titi:vigor'], 'sorted, deduplicated, whitelist only');
  // a whitelist entry ending with ':' is a prefix: per-source keys match it and the list carries the entry itself
  assert.deepEqual(fxBuffView(withBuffs('udflow:dot:7', 'udflow:dot:9', 'udflow')),
    ['udflow:dot:']);
  for (const key of FX_BUFF_KEYS) assert.ok(key.length > 0);
});

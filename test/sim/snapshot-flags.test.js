// test/sim/snapshot-flags.test.js — 隐匿 and 迷彩 are separate snapshot bits (shared/constants.js UF.STEALTH /
// UF.CAMOU): the client plays a different official loop for each (common_stealth vs common_buff_micai_*), and 迷彩 is
// not 隐匿 for the talents that read the stealth flag.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { flagsOf } from '../../server/sim/snapshot.js';
import { UF } from '../../shared/constants.js';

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

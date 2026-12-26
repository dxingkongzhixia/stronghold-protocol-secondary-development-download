// test/match/alphaark-adapter.test.js — the pure pieces of the AlphaArk integration: the 自选 bring and item rules
// copied from AlphaArk under shared/, the compatibility getters on GameData, the piece helpers the economy candidate
// encoder reads, and the bot factory export. External model weights are not needed here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { itemTextForbidsDiy, itemForbidsDiy, chessIsDiy, equipmentCapacity } from '../../shared/itemRules.js';
import { diyBringLimitsOf, diyBringCap, checkDiyBring, defaultDiyBring, botPickDiy } from '../../shared/diyBring.js';
import { PlayerPieces } from '../../server/match/player/pieces.js';
import { PlayerDiy } from '../../server/match/player/diy.js';
import { makeAlphaArkBot } from '../../server/match/botAlphaArk.js';
import { makeMatch } from './harness.js';

test('itemRules: official NO_DIY text, build flag, diy record and equipment capacity', () => {
  assert.equal(itemTextForbidsDiy('无法装备给自选干员', ''), true);
  assert.equal(itemTextForbidsDiy('', '无法装备给自编干员'), true);
  assert.equal(itemTextForbidsDiy('攻击力 +10%', '攻击力 +10%'), false);
  assert.equal(itemForbidsDiy({ noDiy: true, desc: '攻击力 +10%' }), true);
  assert.equal(itemForbidsDiy({ desc: '无法装备给自选干员' }), true);
  assert.equal(itemForbidsDiy({ desc: '攻击力 +10%' }), false);
  assert.equal(itemForbidsDiy(null), false);
  assert.equal(chessIsDiy({ isDiy: true }), true);
  assert.equal(chessIsDiy({ diyFor: 'slot' }), true);
  assert.equal(chessIsDiy({ id: 'chess' }), false);
  assert.equal(equipmentCapacity({ equipSlotNum: 4 }), 4);
  assert.equal(equipmentCapacity({}, 3), 3);
  assert.equal(equipmentCapacity({ equipSlotNum: 0 }, 3), 3);
  assert.equal(equipmentCapacity(null), 2);
});

test('diyBring: limits require CUSTOM_CHECK and a valid map; check / default / bot pick enforce caps and bans', () => {
  const config = { timers: { enterSteps: [{ step: 'BAND_CHECK' }, { step: 'CUSTOM_CHECK' }] }, diyBringLimits: { 5: 2, 6: 2 } };
  assert.deepEqual(diyBringLimitsOf(config), { 5: 2, 6: 2 });
  assert.equal(diyBringLimitsOf({ timers: { enterSteps: [{ step: 'BAND_CHECK' }] }, diyBringLimits: { 5: 2 } }), null);
  assert.equal(diyBringLimitsOf({ timers: { enterSteps: [{ step: 'CUSTOM_CHECK' }] } }), null);
  assert.equal(diyBringLimitsOf({ timers: { enterSteps: [{ step: 'CUSTOM_CHECK' }] }, diyBringLimits: { 5: 99, x: 1 } }), null);
  const limits = { 5: 2, 6: 1 };
  assert.equal(diyBringCap(limits, 5), 2);
  assert.equal(diyBringCap(limits, '6'), 1);
  assert.equal(diyBringCap(limits, 4), null);
  const roster = { a: {}, b: {}, c: {}, d: {}, e: {}, f: {} };
  const tierOf = (id) => ({ a: 5, b: 5, c: 5, d: 6, e: 6, f: 4 })[id] ?? null;
  const ctx = { roster, banned: new Set(['e']), limits, tierOf };
  assert.deepEqual(checkDiyBring(['a', 'd'], ctx), { ok: true, slots: ['a', 'd'] });
  assert.deepEqual(checkDiyBring([], ctx), { ok: true, slots: [] });
  assert.equal(checkDiyBring(['a', 'b', 'c'], ctx).error, 'BAD_TARGET');
  assert.equal(checkDiyBring(['a', 'a'], ctx).detail, 'duplicate');
  assert.equal(checkDiyBring(['a', 'e'], ctx).detail, 'banned bond');
  assert.equal(checkDiyBring(['f'], ctx).detail, 'tier');
  assert.equal(checkDiyBring(['zzz'], ctx).detail, 'not in roster');
  assert.equal(checkDiyBring(['a'], ctx).ok, true);
  assert.deepEqual(defaultDiyBring(['a', 'b', 'c', 'd', 'e'], ctx), ['a', 'b', 'd']);
  const rank = (id) => ({ count: { a: 1, b: 3, c: 2 }[id] ?? 0, charId: id });
  assert.deepEqual(botPickDiy(['a', 'b', 'c', 'e', 'zzz'], { ...ctx, rank }), ['b', 'c']);
});

test('GameData compatibility: diyBringLimits follows the config, equipSlots aliases equipSlotsOf', () => {
  const h = makeMatch({ mode: 'solo', difficulty: 'NORMAL', fake: true });
  try {
    const gd = h.m.gd;
    assert.deepEqual(gd.equipSlots('chess_char_1_1_a'), gd.equipSlotsOf('chess_char_1_1_a'));
    assert.deepEqual(gd.diyBringLimits, gd.customStep ? { 5: 2, 6: 2 } : null);
  } finally {
    h.m.dispose?.();
  }
});

test('PlayerPieces helpers and bot setDiy gate used by the AlphaArk candidate encoder', () => {
  const pp = { hand: [null, { kind: 'item', id: 'i1' }, { kind: 'chess', id: 'c1' }], equipHand: [null, { kind: 'item', id: 'i2' }] };
  assert.equal(PlayerPieces.prototype.handSlot.call(pp, 'item'), 0);
  assert.equal(PlayerPieces.prototype.handSlot.call(pp, 'chess'), 0);
  assert.deepEqual(PlayerPieces.prototype.itemCards.call(pp).map((p) => p.id), ['i1', 'i2']);
  const piece = { id: 'c1', meta: { sellPrice: 3 }, sellBonus: 2 };
  assert.equal(PlayerPieces.prototype.sellPriceOf.call({ gd: { sellPrice: () => 99 } }, piece), 3);
  assert.equal(PlayerPieces.prototype.sellPriceOf.call({ gd: { sellPrice: () => 5 } }, { id: 'c1', meta: {}, sellBonus: 2 }), 7);
  assert.equal(PlayerPieces.prototype.sellPriceOf.call({ gd: { sellPrice: () => 5 } }, { id: 'c1', meta: { sellPrice: NaN }, sellBonus: -2 }), 5);
  assert.equal(PlayerDiy.prototype.setDiy.call({ isBot: true }, {}), false);
});

test('botAlphaArk exports an async factory (weights are external, loaded only when called)', () => {
  assert.equal(typeof makeAlphaArkBot, 'function');
});

test('alphaArk model selection is per official version with env overrides and auto enable', async () => {
  const { ALPHAARK_MODELS, alphaArkAutoEnabled, alphaArkModelForVersion } = await import('../../server/match/botAlphaArk.js');
  assert.deepEqual(Object.keys(ALPHAARK_MODELS).sort(), ['act2autochess', 'act3autochess@V3_1', 'act3autochess@V3_1_1']);
  for (const [version, model] of Object.entries(ALPHAARK_MODELS)) {
    assert.equal(alphaArkModelForVersion(version, {}), model, version);
    assert.match(model, /training[\\/]models[\\/]aligned/);
  }
  assert.equal(alphaArkModelForVersion('act2autochess', { SP_ALPHAARK_NET_ACT2: 'a' }), 'a');
  assert.equal(alphaArkModelForVersion('act3autochess@V3_1', { SP_ALPHAARK_NET_V3_1: 'b' }), 'b');
  assert.equal(alphaArkModelForVersion('act3autochess@V3_1_1', { SP_ALPHAARK_NET_V3_1_1: 'c' }), 'c');
  assert.equal(alphaArkModelForVersion('act3autochess@V3_1_1', { SP_ALPHAARK_NET: 'd' }), 'd');
  assert.equal(alphaArkModelForVersion('unknown', { SP_ALPHAARK_NET: 'd' }), null);
  assert.equal(alphaArkAutoEnabled({}), true);
  assert.equal(alphaArkAutoEnabled({ SP_BOT_STRATEGY: 'legacy' }), false);
  assert.equal(alphaArkAutoEnabled({ SP_BOT_STRATEGY: 'alpha-ark' }), true);
  assert.equal(alphaArkAutoEnabled({ SP_ALPHAARK_AUTO: '0' }), false);
  assert.equal(alphaArkAutoEnabled({ SP_ALPHAARK_AUTO: '1', SP_BOT_STRATEGY: 'legacy' }), true);
});

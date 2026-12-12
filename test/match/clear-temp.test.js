// test/match/clear-temp.test.js — `g.clearTemp`: the preparation's 「清空临时物品并准备」 action. The client sends it
// (public/js/ui/gameActions.js `clearTemp`, screens/game.js before ready) and the match handles it
// (match/match/intents.js), but the wire catalogue omitted it (code study 2026-12-12), so validateC2S answered
// `unknown type g.clearTemp` and the action could never succeed. This pins both the wire entry and the behaviour.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateC2S } from '../../shared/protocol.js';
import { makeMatch } from './harness.js';

test('g.clearTemp is a valid client message', () => {
  assert.equal(validateC2S({ t: 'g.clearTemp' }), null);
  assert.equal(validateC2S({ t: 'g.clearTemp', rid: 3 }), null);
});

test('g.clearTemp discards the prep temp row and answers ok', () => {
  const h = makeMatch({ mode: 'solo', difficulty: 'NORMAL', seed: 7 }).start().toPrep(1);
  const ps = h.ps('p_0');
  ps.temp[0] = { uid: 9001, kind: 'item', defId: 'item_x' };
  const res = h.m.handle('p_0', { t: 'g.clearTemp' });
  assert.deepEqual(res, { ok: true });
  assert.equal(ps.temp[0], null, 'the temp item is gone');
  h.m.dispose();
});

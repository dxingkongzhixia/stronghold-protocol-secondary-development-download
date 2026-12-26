// Double-click on any roster avatar (teammate or own) switches directly (GitHub #131, extended to combat + self).
// 「前往查看」 stays for single clicks; a teammate with no field is not forced open, an already-shown field is not
// opened again, and server-run combat still watches on the single click.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PHASE } from '../../shared/constants.js';
import { avatarDblClickWatches, teammateClickWatches, teammateFieldShown } from '../../public/js/ui/teamPanel.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SRC = readFileSync(path.join(ROOT, 'public/js/ui/teamPanel.js'), 'utf8');

const mate = { playerId: 'p_1', fieldId: 'f1', name: 'Mate' };
const observeOf = (fieldId, observing = false) => ({
  canObserve: () => (fieldId ? { fieldId } : { reason: 'no field' }), observing,
});

test('a double-click watches once when the teammate has a field and is not already on screen', () => {
  for (const phase of [PHASE.PREP, PHASE.COMBAT, PHASE.FINAL_ASSAULT, PHASE.HIDDEN_CORE]) {
    const o = { phase, self: false, observe: observeOf('n:p_1'), watching: null, player: mate };
    assert.equal(avatarDblClickWatches(o), true, `${phase}: double-click switches directly`);
    assert.equal(avatarDblClickWatches({ ...o, watching: 'n:p_1' }), false, 'already the prep scout');
    assert.equal(avatarDblClickWatches({ ...o, watching: 'f1' }), false, 'already their live field');
    assert.equal(avatarDblClickWatches({ ...o, askedRecently: true }), false, 'the click of this double-click already acted');
  }
});

test('double-click on your own avatar returns home while observing', () => {
  const o = { phase: PHASE.COMBAT, self: true, player: { playerId: 'p_0', fieldId: 'f0' }, watching: 'n:p_1' };
  assert.equal(avatarDblClickWatches({ ...o, observe: observeOf('f0', true) }), true);
  assert.equal(avatarDblClickWatches({ ...o, observe: observeOf('f0', false) }), false, 'already home');
  assert.equal(avatarDblClickWatches({ ...o, observe: observeOf('f0', true), askedRecently: true }), false);
  assert.equal(avatarDblClickWatches({ ...o, observe: null }), false, 'server-run combat: single click handles it');
});

test('no field: the double-click does not watch; the single click still toasts through onWatch', () => {
  const o = { phase: PHASE.PREP, self: false, observe: observeOf(null), watching: null, player: mate };
  assert.equal(avatarDblClickWatches(o), false);
  assert.equal(avatarDblClickWatches({ ...o, observe: { canObserve: () => null } }), false);
  assert.equal(avatarDblClickWatches({ ...o, observe: {} }), false);
  assert.equal(avatarDblClickWatches({ ...o, observe: null }), false, 'the click already watches in server-run combat');
  assert.equal(avatarDblClickWatches({ ...o, player: null }), false);
});

test('a single click while already watching that teammate does not open the view again', () => {
  assert.equal(teammateClickWatches({ watching: null, player: mate }), true, 'server-run combat: the first click watches');
  assert.equal(teammateClickWatches({ watching: 'f1', player: mate }), false);
  assert.equal(teammateClickWatches({ watching: 'n:p_1', player: mate }), false);
  assert.equal(teammateClickWatches({ watching: 'other', player: mate }), true);
  assert.equal(teammateClickWatches({ watching: null, player: mate, askedRecently: true }), false, 'the other click of a double-click');
  assert.equal(teammateClickWatches({ observe: observeOf('n:p_1'), watching: null, player: mate }), false, 'client combat opens 前往查看 on click');
  assert.equal(teammateFieldShown('n:p_1', mate), true);
  assert.equal(teammateFieldShown(null, mate), false);
});

test('the panel wires double-click switching and keeps the 前往查看 button', () => {
  assert.ok(SRC.includes('onDblClick=${(e) => dblClick(e, p, self)}'));
  assert.ok(SRC.includes('avatarDblClickWatches('));
  assert.ok(SRC.includes('teammateClickWatches('));
  assert.ok(SRC.includes('observe?.onBack?.()'));
  assert.ok(SRC.includes("${t('前往查看')}"));
});

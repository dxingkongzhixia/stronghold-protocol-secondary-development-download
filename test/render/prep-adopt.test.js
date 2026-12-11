// test/render/prep-adopt.test.js — the prep → battle switch keeps the piece views it can (UnitView.adoptBattle,
// render/app/info.js takeOverPrepViews): the same Spine actor under the battle unit's id, bars on and no fade, instead
// of destroying every prep piece and building a fresh view for each battle unit in one frame. Headless fake PIXI
// (test/render/fakepixi.js); render/app.js wires it in enterBattle (source guard below).
// Run: node --test test/render/prep-adopt.test.js

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { installFakePixi, fakeViewCtx } from './fakepixi.js';
import { presetCamera } from '../../public/js/render/projection.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
let fake, UnitView, takeOverPrepViews;
before(async () => {
  fake = installFakePixi();
  ({ UnitView } = await import('../../public/js/render/units.js'));
  ({ takeOverPrepViews } = await import('../../public/js/render/app/info.js'));
});
after(() => fake.restore());

const cam = presetCamera('prep', { width: 1280, height: 720 });
const ANIMS = ['Idle', 'Start', 'Die', 'Attack'];

/** A ready prep operator view (a model at once) plus its ctx. */
async function prepRig(info = {}) {
  const anims = { idle: 'Idle', deploy: 'Start', die: 'Die', attack: { begin: null, loop: 'Attack', end: null } };
  const entry = { skel: '/op.skel', atlas: '/op.atlas', textures: ['/op.png'], anims, animations: { Idle: 1, Start: 1, Die: 1, Attack: 1 } };
  const data = { animations: ANIMS.map((name) => ({ name })) };
  const assets = { spineEntry: () => entry, hasBack: () => false, spine: { acquire: () => Promise.resolve(data), release() {} } };
  const ctx = fakeViewCtx(fake.P, { assets, cam: () => cam, audio: { deployCue: () => true } });
  const v = new UnitView(ctx, {
    id: 'p:7', uid: 7, side: 'ally', kind: 'op', defId: 'chess_char_x', spine: 'char_x',
    tier: 3, x: 5, y: 10, maxHp: 1, dir: 'RIGHT', ...info,
  }, { prep: true });
  await new Promise((r) => setImmediate(r));
  await new Promise((r) => setImmediate(r));
  return v;
}

const battleInfo = (over = {}) => ({
  id: 42, uid: 7, side: 'ally', kind: 'op', ownerId: 'p1', defId: 'chess_char_x', spine: 'char_x',
  tier: 3, golden: false, skin: null, x: 6, y: 11, facing: 1, dir: 'UP', maxHp: 100, atkInterval: 1.2,
  skillIndex: 1, ...over,
});

describe('UnitView.adoptBattle — a prep piece becomes its battle unit in place', () => {
  test('the same model and actor stay; battle state (id, HP, direction, skill slot) applies; no fade, no landing', async () => {
    const v = await prepRig();
    const actor = v.actor;
    assert.ok(actor, 'the prep model is up');
    const ok = v.adoptBattle(battleInfo());
    assert.equal(ok, true);
    assert.equal(v.actor, actor, 'the SpineActor is not rebuilt');
    assert.equal(v.prep, false, 'it is a battle unit now');
    assert.equal(v.id, 42, 'under the battle unit id');
    assert.equal(v.uid, 7);
    assert.equal(v.info.id, 42);
    assert.equal(v.maxHp, 100);
    assert.equal(v.hp, 100);
    assert.equal(v.ghostHp, 100);
    assert.equal(v.dir, 'UP');
    assert.equal(v.hasDir, true);
    assert.equal(v.skillIndex, 1);
    assert.equal(v.atkInterval, 1.2);
    assert.equal(v.fadeIn, 1, 'it was standing: no fade at the switch');
    assert.equal(v._seen, true, 'the first snapshot neither fades it in nor treats it as a placeholder');
    assert.equal(v.x, 6);
    assert.equal(v.y, 11);
    assert.equal(v.land(), false, 'a battle unit never lands like a prep piece');
    v.update(0.1, cam, 0.1);
    assert.equal(v.hpFill.visible, true, 'the battle HP bar shows');
    v.destroy();
  });

  test('refused for anything that is not a prep piece', async () => {
    const v = await prepRig();
    assert.equal(v.adoptBattle(null), false);
    v.prep = false;
    assert.equal(v.adoptBattle(battleInfo({ id: 43 })), false, 'a battle view is never adopted twice');
    v.destroy();
  });
});

describe('takeOverPrepViews — only the own, matching, deployed board pieces', () => {
  function view(over = {}) {
    return {
      destroyed: false, prep: true, tier: 3, golden: false,
      info: { kind: 'op', defId: 'chess_char_x', spine: 'char_x', skin: null },
      adopted: null,
      adoptBattle(info) { this.adopted = info; this.prep = false; return true; },
      ...over,
    };
  }
  const unit = (over = {}) => ({
    id: 42, uid: 7, side: 'ally', kind: 'op', ownerId: 'p1', defId: 'chess_char_x', spine: 'char_x',
    tier: 3, golden: false, skin: null, x: 6, y: 11, maxHp: 100, dir: 'UP', ...over,
  });
  const pieces = [{ uid: 7, area: 'board' }];

  test('takes the own board piece under its battle uid and removes the prep key', () => {
    const v = view();
    const views = new Map([['p:7', v]]);
    const taken = takeOverPrepViews(views, pieces, [unit()], { myPlayerId: 'p1' });
    assert.equal(taken.length, 1);
    assert.equal(taken[0].v, v);
    assert.equal(taken[0].key, 'p:7');
    assert.equal(views.has('p:7'), false, 'the caller owns it under the battle id now');
  });

  test('never a scouted board, a hand piece, another player, another body or an occupied battle id', () => {
    const cases = [
      ['a scouted board', { prep: true }, pieces, [unit()], 'p1'],
      ['a hand piece', {}, [{ uid: 7, area: 'hand' }], [unit()], 'p1'],
      ['a teammate (per-player uids collide)', {}, pieces, [unit({ ownerId: 'p2' })], 'p1'],
      ['an unknown owner while mine is known', {}, pieces, [unit({ ownerId: null })], 'p1'],
      ['another body', {}, pieces, [unit({ defId: 'chess_char_y' })], 'p1'],
      ['another outfit', {}, pieces, [unit({ skin: 'skin_1' })], 'p1'],
      ['another plate', {}, pieces, [unit({ tier: 4 })], 'p1'],
      ['a gold mismatch', {}, pieces, [unit({ golden: true })], 'p1'],
      ['a flying summon', {}, pieces, [unit({ motion: 'FLY' })], 'p1'],
      ['a model form', {}, pieces, [unit({ form: 'doll' })], 'p1'],
      ['an enemy', {}, pieces, [unit({ side: 'enemy' })], 'p1'],
      ['an item', {}, pieces, [unit({ kind: 'item' })], 'p1'],
    ];
    for (const [name, opts, list, units, myPlayerId] of cases) {
      const views = new Map([['p:7', view()]]);
      assert.deepEqual(takeOverPrepViews(views, list, units, { myPlayerId, ...opts }), [], name);
      assert.equal(views.has('p:7'), true, `${name}: the piece stays for the normal rebuild`);
    }
    const occupied = new Map([['p:7', view()], [42, view()]]);
    assert.deepEqual(takeOverPrepViews(occupied, pieces, [unit()], { myPlayerId: 'p1' }), [], 'the battle id already has a view');
  });
});

test('render/app.js wires the take-over into enterBattle before clearViews, only for a real battle', () => {
  const src = readFileSync(path.join(ROOT, 'public/js/render/app.js'), 'utf8');
  const start = src.indexOf('function enterBattle(meta)');
  const body = src.slice(start, src.indexOf('function addInfo', start));
  assert.ok(start > 0);
  assert.match(body, /const taken = takeOverPrepViews\(views, prepPieces/);
  assert.match(body, /prep: meta\.prep === true/);
  assert.ok(body.indexOf('takeOverPrepViews(') < body.indexOf('clearViews();'), 'taken before the prep views go');
  assert.match(body, /if \(ok\) views\.set\(info\.id, v\);/);
  assert.ok(body.indexOf('for (const u of Array.isArray(meta.units)') < body.indexOf('v.adoptBattle(registered)'), 'the battle info (resolved outfit) is registered first');
});

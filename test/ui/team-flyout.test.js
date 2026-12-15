// 同盟盟约速查 flyout: the per-viewer operator lists and the composed thumbnail record.
// The server side (no boardOps in m.public, board-only in m.private) is test/match/teammate-flyout.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { flyOpRec, flyOpsFor, flyOpChessId, mergeFlyOps, flyBondList, fusedItemIds, FlyOps, boardOpsFromPieces } from '../../public/js/ui/teamPanel.js';
import { data } from '../../public/js/data.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

const players = [
  { playerId: 'p_0', alive: true, fieldId: 'n:p_0' },
  { playerId: 'p_1', alive: true, fieldId: 'n:p_1' },
  { playerId: 'p_2', alive: true, fieldId: 'b2' },
  { playerId: 'p_3', alive: false, fieldId: 'b2' },
];

test('flyOpRec: a chess id needs no composed record; a char id gets its name (the old record had none)', () => {
  assert.equal(flyOpRec({ id: 'chess_char_1001_1' }, () => ({ chessId: 'chess_char_1001_1' })), null);
  const rec = flyOpRec({ id: 'char_1001', golden: 1 }, () => null, (id) => (id === 'char_1001' ? '能天使' : null));
  assert.deepEqual(rec, { charId: 'char_1001', name: '能天使', assets: { avatar: 'char_1001' }, isGolden: true });
  assert.equal(rec.standInFor, undefined, 'standInFor never reaches the flyout record');
  assert.equal(flyOpRec({ id: 'char_1001' }, () => null, () => null).name, 'char_1001', 'an unknown char keeps its id as the name');
  assert.equal(flyOpRec(null), null);
});

test('flyOpRec: the tier badge comes from the chess record of that char (golden first for a golden operator)', () => {
  const table = {
    chess_a: { charId: 'char_1001', tier: 4, isGolden: false },
    chess_a_g: { charId: 'char_1001', tier: 4, isGolden: true },
    chess_b: { charId: 'char_2002', tier: 2 },
  };
  const none = () => null;
  assert.equal(flyOpRec({ id: 'char_1001' }, none, () => '能天使', () => table).tier, 4);
  assert.equal(flyOpRec({ id: 'char_1001', golden: 1 }, none, () => '能天使', () => table).tier, 4);
  assert.equal(flyOpRec({ id: 'char_2002' }, none, () => null, () => table).tier, 2);
  assert.equal('tier' in flyOpRec({ id: 'char_9999' }, none, () => null, () => table), false, 'an unknown char gets no badge');
});

test('flyOpsFor: the own seat is m.private.boardOps, nobody else is copied from the broadcast', () => {
  const ops = flyOpsFor({ myId: 'p_0', priv: { boardOps: [{ id: 'char_1' }, { id: 'char_2', golden: 1 }] }, field: null, players });
  assert.deepEqual(ops, { p_0: [{ id: 'char_1' }, { id: 'char_2', golden: 1 }] });
  assert.equal(ops.p_1, undefined);
});

test('flyOpsFor: a teammate only while their field is on screen, board area only, chess only, no hand/temp/items/summons', () => {
  const field = {
    fieldId: 'n:p_1',
    units: [
      { uid: 'u1', ownerId: 'p_1', kind: 'op', area: 'board', avatar: 'char_10', x: 0, y: 0 },
      { uid: 'u2', ownerId: 'p_1', kind: 'op', area: 'hand', avatar: 'char_11' },
      { uid: 'u3', ownerId: 'p_1', kind: 'op', area: 'temp', avatar: 'char_12' },
      { uid: 'i1', ownerId: 'p_1', kind: 'item', area: 'board', id: 'item_1' },
      { uid: 't1', ownerId: 'p_1', kind: 'token', area: 'board', defId: 'token_1' },
      { uid: 'u9', ownerId: 'p_2', kind: 'op', area: 'board', avatar: 'char_99' },
    ],
  };
  const ops = flyOpsFor({ myId: 'p_0', field, players });
  assert.deepEqual(ops, { p_1: [{ id: 'char_10' }] }, 'only the scouted board operator, slim: no coords / area / items');
  assert.equal(ops.p_2, undefined, 'another field is not on screen');
});

test('flyOpsFor: a running battle reads ownerOps, and the other group / a dead seat never gets a list', () => {
  const field = { fieldId: 'b2', players: ['p_2'] };
  const runner = {
    ownerOps: (pid) => (pid === 'p_2'
      ? [{ kind: 'op', ownerId: 'p_2', defId: 'chess_char_7_2', items: ['i1'], standInFor: 'char_7' }]
      : [{ kind: 'op', ownerId: pid, defId: 'chess_char_8_1' }]),
  };
  const recs = { chess_char_7_2: { charId: 'char_7', isGolden: true }, chess_char_8_1: { charId: 'char_8', isGolden: false } };
  const ops = flyOpsFor({ myId: 'p_0', field, players, cc: true, runner, lookup: (id) => recs[id] || null });
  assert.deepEqual(ops, { p_2: [{ id: 'chess_char_7_2', golden: 1, eq: [0] }] }, 'p_1 is not on this field; p_3 is eliminated');
  assert.equal(ops.p_3, undefined);
});

test('flyOpsFor: the runner\'s elite operator keeps its elite frame over the peek row (client combat, PR #922 review)', () => {
  const field = { fieldId: 'n:p_1', players: ['p_1'] };
  const runner = { ownerOps: () => [{ kind: 'op', ownerId: 'p_1', defId: 'chess_char_1001_b' }, { kind: 'op', ownerId: 'p_1', defId: 'chess_char_1002_a' }] };
  const recs = { chess_char_1001_b: { charId: 'char_1001', isGolden: true }, chess_char_1002_a: { charId: 'char_1002', isGolden: false } };
  const base = flyOpsFor({ myId: 'p_0', field, players, cc: true, runner, lookup: (id) => recs[id] || null });
  const merged = mergeFlyOps(base, { p_1: [{ id: 'char_1001', golden: 1 }, { id: 'char_1002' }] });
  assert.deepEqual(merged.p_1, [{ id: 'chess_char_1001_b', golden: 1 }, { id: 'chess_char_1002_a' }],
    'the on-screen row wins, and still says which operator is elite');
});

test('flyOpsFor: a prep scout reads the meta even in a client-combat match (no battle runs yet)', () => {
  const field = {
    fieldId: 'n:p_1',
    prep: true,
    units: [{ uid: 'u1', ownerId: 'p_1', kind: 'op', area: 'board', avatar: 'char_10' }],
  };
  const runner = { ownerOps: () => [] };
  assert.deepEqual(flyOpsFor({ myId: 'p_0', field, players, cc: true, runner }), { p_1: [{ id: 'char_10' }] },
    'cc is true in prep too: the runner must not be consulted before the battle exists');
});

test('flyOpsFor: a shared field lists every member of its sides (boss partner, 联防)', () => {
  const field = {
    fieldId: 'boss_1',
    sides: { p_1: 'L', p_2: 'R' },
    units: [
      { uid: 'u1', ownerId: 'p_1', kind: 'op', area: 'board', avatar: 'char_10' },
      { uid: 'u2', ownerId: 'p_2', kind: 'op', area: 'board', avatar: 'char_20' },
    ],
  };
  assert.deepEqual(flyOpsFor({ myId: 'p_0', field, players }), { p_1: [{ id: 'char_10' }], p_2: [{ id: 'char_20' }] });
});

test('flyOpsFor: with no field on screen only the own list is built (no spectator bench shortcut)', () => {
  assert.deepEqual(flyOpsFor({ myId: 'p_0', priv: { boardOps: [{ id: 'char_1' }] }, field: null, players }), { p_0: [{ id: 'char_1' }] });
  assert.deepEqual(flyOpsFor({ myId: 'p_0', priv: null, field: null, players }), {});
});

test('mergeFlyOps: the peek fills the seats the screen cannot show, the screen wins, an empty list never clears', () => {
  const peek = { p_1: [{ id: 'char_7' }], p_2: [{ id: 'char_9' }], p_3: [{ id: 'char_8' }] };
  const base = { p_0: [{ id: 'char_1' }], p_1: [{ id: 'char_10' }] };
  assert.deepEqual(mergeFlyOps(base, peek), {
    p_0: [{ id: 'char_1' }],
    p_1: [{ id: 'char_10' }],
    p_2: [{ id: 'char_9' }],
    p_3: [{ id: 'char_8' }],
  });
  assert.deepEqual(mergeFlyOps(base, null), base);
  assert.deepEqual(mergeFlyOps(base, { p_1: [] }), base, 'm.peek sends [] when a seat dies: nothing on screen is fine too');
  assert.deepEqual(mergeFlyOps({}, {}), {});
});

const chess = {
  chess_char_1001_1: { charId: 'char_1001', name: '能天使', tier: 5, isGolden: false },
  chess_char_1001_2: { charId: 'char_1001', name: '能天使', tier: 5, isGolden: true },
  chess_char_2002_1: { charId: 'char_2002', name: '德克萨斯', tier: 4, isGolden: false },
};
const byChess = (id) => chess[id] || null;

test('flyOpChessId: a chess id is the card id; a char id resolves to its chess record, golden first', () => {
  assert.equal(flyOpChessId({ id: 'chess_char_2002_1' }, byChess, () => chess), 'chess_char_2002_1');
  assert.equal(flyOpChessId({ id: 'char_1001' }, byChess, () => chess), 'chess_char_1001_1', 'plain operator → its plain record');
  assert.equal(flyOpChessId({ id: 'char_1001', golden: 1 }, byChess, () => chess), 'chess_char_1001_2', 'golden bit → the golden record');
  assert.equal(flyOpChessId({ id: 'char_2002', golden: 1 }, byChess, () => chess), 'chess_char_2002_1', 'no golden record: the plain one');
  assert.equal(flyOpChessId({ id: 'char_404' }, byChess, () => chess), null, 'an unknown operator opens no card');
  assert.equal(flyOpChessId(null, byChess, () => chess), null);
});

// The bond row of the flyout: sorted like the strip (core breaks a tie), mode-off and zero-count mapped rows dropped.
const bondRecs = { b_core: { isCore: true }, b_x: {}, b_y: {}, b_z: {} };
const lookupBond = (id) => bondRecs[id] || null;

test('flyBondList: the row is sorted like the strip (core breaks a tie), drops the mode-off bonds and the zero-count mapped rows', () => {
  const bonds = [
    { bondId: 'b_z', active: true, layers: 1, count: 2 },
    { bondId: 'b_off', off: true, count: 3 },
    { bondId: 'b_core', active: true, layers: 1, count: 2 },
    { bondId: 'b_mapped', count: 0, active: false, tier: 0, layers: 0, effectId: 'e_mapped' },
    { bondId: 'b_y', active: true, layers: 9, count: 2 },
    { bondId: 'b_w', count: 0, active: false, layers: 2 },
  ];
  assert.deepEqual(flyBondList(bonds, lookupBond).map((b) => b.bondId), ['b_y', 'b_core', 'b_z', 'b_w'],
    'a row with layers but no member stays, as on the strip');
  assert.deepEqual(flyBondList([{ bondId: 'b_mapped', count: 0, active: false, tier: 0, layers: 0, effectId: 'e_mapped' }], lookupBond), [],
    'a seat whose only row is a mapped zero-count bond has an empty row, as the strip has no disc');
  assert.deepEqual(flyBondList(null, lookupBond), []);
});

test('wiring: a flyout disc opens its popup as from: fly, a spectator seat sends no g.peek, clicks outside the flyout close it', () => {
  const game = readFileSync(path.join(ROOT, 'public/js/screens/game.js'), 'utf8');
  assert.match(game, /onBond=\$\{\(id, ownerId\) => openBond\(id, ownerId, 'fly'\)\}/);
  assert.match(game, /onFlyToggle=\$\{spectator \? null : actions\.peek\}/, 'the server refuses a spectator\'s g.peek anyway');
  assert.match(game, /playerBonds\(\{ pub, priv, myId, ownerId: p\.playerId, live: liveLayers \}\)/);
  assert.match(game, /seatBonds=\$\{flyBonds\}/);
  assert.match(game, /typeof p\.playerId === 'string' && p\.alive !== false\)/, 'no flyBonds row for an eliminated seat');
  assert.match(game, /mergeFlyOps\(flyOpsFor\(\{ myId, priv, field, players: pub\?\.players, cc, runner: battleRunner \}\), peek\)/);
  assert.match(game, /const peek = useStore\(\(s\) => s\.match\.peek\)/);
  const panel = readFileSync(path.join(ROOT, 'public/js/ui/teamPanel.js'), 'utf8');
  assert.match(panel, /closest\('\.team, \.bpop, \.bpop-nav, \.dpanel'\)/, 'the ‹ › arrows sit outside .bpop');
  assert.match(panel, /team__fly-bandpop__kicker/);
  assert.match(panel, /STRATEGY \/\/ /);
  assert.match(panel, /const click = \(p, self\) => \{\s*toggleFly\(p\);/, 'your own avatar opens the flyout too (solo has no teammate row)');
  assert.match(panel, /aria-expanded=\$\{String\(bondsOpen && flyBy\.current\.id === p\.playerId\)\}/);
  const css = readFileSync(path.join(ROOT, 'public/css/screens/game.css'), 'utf8');
  assert.match(css, /\.team__fly-bandpop\s*\{/);
  assert.match(css, /\.team__fly-band\s*\{/);
});

// The official row's equipment bars: one bar per carried item over the portrait, white for a
// normal item, yellow for a fused (二合一) one. The server sends the flags (`eq`, test/match/teammate-flyout.test.js);
// an on-screen field's units carry item ids, from which flyOpsFor derives the same flags.
test('fusedItemIds: every canFuse record\'s fuseResult, cached per table', () => {
  const table = {
    a: { id: 'a', canFuse: true, fuseWith: 'b', fuseResult: 'ab' },
    b: { id: 'b', canFuse: true, fuseWith: 'a', fuseResult: 'ab' },
    c: { id: 'c', canFuse: false, fuseResult: 'never' },
    ab: { id: 'ab' },
  };
  const set = fusedItemIds(table);
  assert.deepEqual([...set], ['ab']);
  assert.equal(fusedItemIds(table), set, 'the same table: the cached set');
  assert.equal(fusedItemIds({}).size, 0);
  assert.equal(fusedItemIds(null).size, 0);
});

test('flyOpsFor: an on-screen field\'s units bring their items as eq flags (0 normal, 1 fused)', () => {
  const field = {
    fieldId: 'n:p_1', prep: true,
    units: [
      { kind: 'op', ownerId: 'p_1', id: 'u1', avatar: 'char_1001', items: ['normal_1', 'ab'] },
      { kind: 'op', ownerId: 'p_1', id: 'u2', avatar: 'char_1002', items: [] },
      { kind: 'op', ownerId: 'p_1', id: 'u3', avatar: 'char_1003', items: [{ id: 'ab' }] },
    ],
  };
  const ops = flyOpsFor({ myId: 'p_0', field, players, lookup: () => null, fused: new Set(['ab']) });
  assert.deepEqual(ops.p_1, [{ id: 'char_1001', eq: [0, 1] }, { id: 'char_1002' }, { id: 'char_1003', eq: [1] }]);
});

test('boardOpsFromPieces: the own-board fallback composes the same lean entries as m.private.boardOps', () => {
  const lookup = (id) => (id === 'chess_a' ? { charId: 'char_1001', isGolden: false } : id === 'chess_b' ? { charId: 'char_1002', isGolden: true } : null);
  const ops = boardOpsFromPieces([
    { kind: 'chess', id: 'chess_a', golden: false, items: [{ id: 'normal_1' }, { id: 'ab' }] },
    { kind: 'chess', id: 'chess_b', golden: true, items: [] },
    { kind: 'token', id: 'token_x' },
    { kind: 'item', id: 'item_x' },
  ], lookup, new Set(['ab']));
  assert.deepEqual(ops, [{ id: 'char_1001', eq: [0, 1] }, { id: 'char_1002', golden: 1 }]);
  // flyOpsFor uses the fallback only when priv.boardOps is not an array (the server's [] stays authoritative)
  assert.deepEqual(flyOpsFor({ myId: 'p_0', priv: { board: [{ kind: 'chess', id: 'chess_a', items: [] }] }, lookup, fused: new Set() }), { p_0: [{ id: 'char_1001' }] });
  assert.deepEqual(flyOpsFor({ myId: 'p_0', priv: { boardOps: [], board: [{ kind: 'chess', id: 'chess_a' }] }, lookup, fused: new Set() }), {});
});

test('flyout polish wiring: empty-state sprite, Escape closes the flyout and the strategy popup', () => {
  const panel = readFileSync(path.join(ROOT, 'public/js/ui/teamPanel.js'), 'utf8');
  assert.match(panel, /localAsset\('ui\/battle', 'icon_noinfo'\)/);
  assert.match(panel, /if \(e\.key === 'Escape'\) setBondsOpen\(false\)/);
  assert.match(panel, /if \(e\.key === 'Escape'\) setBandPop\(null\)/);
  assert.match(panel, /Array\.isArray\(priv\?\.boardOps\) \? priv\.boardOps : boardOpsFromPieces\(priv\?\.board/);
});

test('FlyOps: one bar per item over the portrait, the fused ones yellow; the button names elite and equipment', () => {
  data.setContent({ id: 'flyops-test', values: { chess: { chess_a: { chessId: 'chess_a', charId: 'char_1001', name: '甲', tier: 3 } } } });
  try {
    const rows = FlyOps({ ops: [{ id: 'char_1001', golden: 1, eq: [0, 1] }, { id: 'char_1002' }], onOp: () => {} });
    assert.equal(rows.length, 2);
    const [first, second] = rows;
    const bars = first.props.children[0];
    assert.match(bars.props.class, /team__fly-eq/);
    const pills = bars.props.children.flat().filter((x) => x && x.type === 'i');
    assert.deepEqual(pills.map((p) => p.props.class || null), [null, 'is-fused'], 'white, then yellow');
    assert.match(first.props['aria-label'], /·/, 'the label adds 精锐 and the equipment count');
    assert.equal(second.props.children[0], null, 'no items: no bars');
    const many = FlyOps({ ops: [{ id: 'char_1003', eq: [0, 0, 0, 1] }] })[0];
    assert.match(many.props.children[0].props.class, /is-many/, 'four or more bars get narrower');
  } finally {
    data.setContent(null);
  }
});

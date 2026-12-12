// Split from test/client/client-static/ (2026-12-12): screen.

import { test, describe, assert, readFileSync, path, pathToFileURL, ROOT, PUBLIC , mod } from './harness.js';


describe('screen helpers', () => {
  test('title: sanitizeName / isValidName / findUiAsset', async () => {
    const { sanitizeName, isValidName, findUiAsset } = await mod('screens/title.js');
    assert.equal(sanitizeName('  凯尔希  '), '凯尔希');
    assert.equal(sanitizeName('a\u0000b\u200bc\u202ed'), 'abcd');
    assert.equal(sanitizeName('a   b'), 'a b');
    assert.equal(sanitizeName('x'.repeat(30)).length, 12);
    const emoji = '😀'.repeat(7); // 14 UTF-16 units
    const cut = sanitizeName(emoji);
    assert.ok(cut.length <= 12 && !/[\ud800-\udbff]$/.test(cut), 'no dangling surrogate');
    const server = await import(pathToFileURL(path.join(ROOT, 'server/net.js')).href);
    for (const raw of ['e\u0301', '\ud800x', '\udc00', 'a \u200b b', '\u00a0\u3000A\u3000B', 'a\u2028b', '😀'.repeat(7), ' x '.repeat(9)]) {
      const c = sanitizeName(raw);
      assert.ok(c.length <= 12, 'protocol limit (UTF-16 units)');
      assert.equal(server.sanitizeName(c) ?? '', c, `server keeps the client-sanitized ${JSON.stringify(raw)} unchanged`);
    }
    assert.equal(sanitizeName(null), '');
    assert.equal(isValidName('   '), false);
    assert.equal(isValidName('Doctor'), true);
    assert.equal(findUiAsset({ ui: { 'entry/bkg_01': '/assets/ui/entry/bkg_01.png' } }, ['titleBackdrop', 'entry/bkg_01']), '/assets/ui/entry/bkg_01.png');
    assert.equal(findUiAsset({ ui: { titleBackdrop: { url: '/a.png' } } }, ['titleBackdrop']), '/a.png');
    assert.equal(findUiAsset({ files: ['/assets/ui/entry_bkg_01.webp'] }, ['entry_bkg_01']), '/assets/ui/entry_bkg_01.webp');
    assert.equal(findUiAsset(null, ['x']), null);
    assert.equal(findUiAsset({ ui: {} }, ['x']), null);
  });

  test('title exposes the shared settings modal', () => {
    const source = readFileSync(path.join(PUBLIC, 'js/screens/title.js'), 'utf8');
    assert.match(source, /import \{ SettingsModal \} from '\.\.\/ui\/settings\.js'/);
    assert.match(source, /class="title-settings fsbtn tapx"/, 'title screen includes the settings control');
    assert.match(source, /<\$\{SettingsModal\} open=\$\{settingsOpen\}/, 'settings control opens the shared modal');
  });

  test('lobby: normalizeCode / parseRoomParam / difficultyInfo', async () => {
    const { normalizeCode, parseRoomParam, difficultyInfo, MODE_TEXT } = await mod('screens/lobby.js');
    assert.equal(normalizeCode('ab-c d9'), 'ABCD');
    assert.equal(normalizeCode('http://192.168.1.2:3000/?room=wxyz'), 'WXYZ');
    assert.equal(normalizeCode(undefined), '');
    assert.equal(parseRoomParam('?room=abcd'), 'ABCD');
    assert.equal(parseRoomParam('?x=1&room=ABCDEF'), 'ABCDEF');
    assert.equal(parseRoomParam('?room=ABCDEFG'), null);
    assert.equal(parseRoomParam('?room=AB'), null);
    assert.equal(parseRoomParam('?room=AB%3Ccd'), null);
    assert.equal(parseRoomParam(''), null);
    const solo = difficultyInfo('solo', 'FUNNY');
    assert.equal(solo.rounds, 9);
    assert.equal(solo.hidden, false);
    assert.equal(solo.desc, MODE_TEXT.single.FUNNY.desc);
    const hard = difficultyInfo('coop', 'HARD');
    assert.equal(hard.rounds, 14);
    assert.equal(hard.hidden, true);
    assert.equal(hard.code, 'AC-3');
    assert.ok(hard.effects.length >= 2);
    assert.doesNotThrow(() => difficultyInfo('coop', undefined), 'unknown difficulty degrades gracefully');
    assert.equal(difficultyInfo('coop', 'BOGUS').rounds, 14);
  });

  // Regression: `onClick=${handler}` hands Preact's click EVENT as the first argument, and a default parameter only
  // applies to `undefined` — so `normalizeCode(eventTarget)` produced "[object HTMLElement]" → "OBJE", and every
  // 观战 click sent the same nonsense key no matter what was typed in the field. codeArg() is the guard for that.
  test('lobby: a click event is never mistaken for an alliance key (codeArg)', async () => {
    const { codeArg, normalizeCode } = await mod('screens/lobby.js');
    // a DOM element stringifies to "[object HTMLElement]" — the shape that caused the bug
    const element = { toString: () => '[object HTMLElement]' };
    assert.equal(normalizeCode(element), 'OBJE', 'the old bug: the element normalises into a fake 4-letter code');
    assert.equal(codeArg(element, 'NJBU'), 'NJBU', 'a non-string argument falls back to the input field');
    // plain event-like objects and other non-strings behave the same
    for (const weird of [{}, [], 42, true, null, undefined, Symbol('x'), () => {}]) {
      assert.equal(codeArg(weird, 'NJBU'), 'NJBU', `falls back for ${String(weird)}`);
    }
    // an explicit string always wins (the full-room prompt passes the code it asked for)
    assert.equal(codeArg('ab cd', 'NJBU'), 'ABCD');
    // no usable code at all
    assert.equal(codeArg(element, ''), null);
    assert.equal(codeArg(element, 'AB'), null);
    assert.equal(codeArg(undefined, undefined), null);
    assert.equal(codeArg('ZZZ QQQ', ''), 'ZZZQ', 'a real string is still truncated to ROOM_CODE_LEN');
  });

  test('lobby: battlefield note per difficulty (标准 fixed 战场#01, 险境 8 / 绝境·终极 7 random) matches config.json modes[].stages', async () => {
    const { difficultyInfo, stageNote, stageLabel, STAGE_POOL } = await mod('screens/lobby.js');
    const cfg = JSON.parse(readFileSync(path.join(ROOT, 'data/config.json'), 'utf8'));
    for (const [modeId, m] of Object.entries(cfg.modes)) {
      if (!m.inScope) continue;
      const pool = STAGE_POOL[m.difficulty];
      assert.equal(Array.isArray(pool) ? pool.length : pool, m.stages.length, `${modeId} fallback pool size`);
      if (Array.isArray(pool)) assert.deepEqual(pool, m.stages, `${modeId} fixed stage`);
    }
    // config.json not loaded here: the embedded fallback
    for (const room of ['solo', 'coop']) {
      assert.equal(difficultyInfo(room, 'FUNNY').stageNote, '战场固定为 战场#01');
      assert.equal(difficultyInfo(room, 'NORMAL').stageNote, '战场随机（共8张）');
      assert.equal(difficultyInfo(room, 'HARD').stageNote, '战场随机（共7张）');
      assert.equal(difficultyInfo(room, 'ABYSS').stageNote, '战场随机（共7张）');
    }
    assert.equal(difficultyInfo('coop', 'BOGUS').stageNote, '');
    assert.equal(stageNote(cfg.modes.mode_multi_normal.stages), '战场随机（共8张）');
    assert.equal(stageNote(['act1autochess_m01']), '战场固定为 战场#01');
    assert.equal(stageNote([]), '');
    assert.equal(stageNote(null), '');
    assert.equal(stageLabel('act2autochess_m02'), '战场#06', 'act2 continues the numbering');
    assert.equal(stageLabel('nope'), '');
  });

  test('room: normalizeSeats / roomFacts / inviteLink', async () => {
    const { normalizeSeats, roomFacts, inviteLink } = await mod('screens/room.js');
    const room = {
      code: 'ABCD', hostId: 'h', mode: 'coop', difficulty: 'HARD',
      seats: [
        { seat: 0, playerId: 'h', name: 'Host', isBot: false, ready: false, connected: true },
        { seat: 1, playerId: 'g', name: 'Guest', isBot: false, ready: false, connected: true },
        null,
        { seat: 3, playerId: 'ai_1', name: 'AI·华法琳', isBot: true, ready: true, connected: true },
      ],
    };
    assert.equal(normalizeSeats(room).length, 4);
    assert.equal(normalizeSeats({ mode: 'solo', seats: [room.seats[0], null, null, null] }).length, 1);
    assert.deepEqual(normalizeSeats({ mode: 'coop', seats: 'bad' }), [null, null, null, null]);
    let f = roomFacts(room, 'h');
    assert.equal(f.isHost, true);
    assert.equal(f.canStart, false, 'guest not ready');
    assert.equal(f.humans.length, 2);
    assert.equal(f.emptySeats, 1);
    assert.equal(f.readyHumans, 1, 'host counts as ready (start = host ready)');
    room.seats[1].ready = true;
    f = roomFacts(room, 'h');
    assert.equal(f.canStart, true, 'host start does not need the host to be ready');
    room.seats[1].connected = false;
    assert.equal(roomFacts(room, 'h').canStart, false, 'disconnected guest blocks start');
    assert.equal(roomFacts(room, 'g').canStart, false, 'guests cannot start');
    assert.equal(roomFacts(null, 'x').mine, null);
    assert.match(inviteLink('ABCD'), /\?room=ABCD$/);
  });

  test('room: spectator seats (community report #26) — isSpectating; roomFacts never counts a spectator as a player', async () => {
    const { roomFacts } = await mod('screens/room.js');
    const { isSpectating } = await mod('store.js');
    const room = {
      code: 'ABCD', hostId: 'h', mode: 'coop', difficulty: 'HARD',
      seats: [{ seat: 0, playerId: 'h', name: 'Host', isBot: false, ready: false, connected: true }, null, null, null],
      spectators: [{ playerId: 's', name: 'Spec', connected: true }],
    };
    assert.equal(isSpectating(room, 's'), true);
    assert.equal(isSpectating(room, 'h'), false);
    assert.equal(isSpectating({ ...room, spectators: undefined }, 's'), false, 'a room.state without the list');
    assert.equal(isSpectating(room, null), false);
    assert.equal(isSpectating(null, 's'), false);
    const f = roomFacts(room, 's');
    assert.equal(f.spectating, true);
    assert.equal(f.mine, null);
    assert.equal(f.humans.length, 1, 'never a player');
    assert.equal(f.emptySeats, 3, 'a free player seat stays free (入座)');
    assert.deepEqual(f.spectators.map((x) => x.playerId), ['s']);
    const hf = roomFacts(room, 'h');
    assert.equal(hf.canStart, true, 'a spectator never blocks the start');
    assert.equal(hf.spectating, false);
    assert.deepEqual(roomFacts({ ...room, spectators: 'bad' }, 'h').spectators, []);
  });

  test('components: roman / doctorNo / secondsLeft', async () => {
    const { roman, doctorNo, secondsLeft } = await mod('ui/components.js');
    assert.deepEqual([1, 2, 3, 4, 5, 6].map(roman), ['I', 'II', 'III', 'IV', 'V', 'VI']);
    assert.equal(roman(0), '');
    assert.equal(roman(99), '');
    assert.match(doctorNo('p_abc123'), /^\d{4}$/);
    assert.equal(doctorNo('p_abc123'), doctorNo('p_abc123'));
    assert.notEqual(doctorNo('p_abc123'), doctorNo('p_abc124'));
    assert.match(doctorNo(undefined), /^\d{4}$/);
    assert.equal(secondsLeft(0), null, 'deadline 0 = untimed phase');
    assert.equal(secondsLeft(null), null);
    assert.equal(secondsLeft(-5), null);
    assert.equal(secondsLeft(undefined), null);
    assert.equal(secondsLeft(Date.now() - 5000), 0);
    const s = secondsLeft(Date.now() + 9500);
    assert.ok(s === 10 || s === 9, `ceil seconds (${s})`);
  });

  test('toasts: merge identical, describeError', async () => {
    const { toast, dismissToast, describeError } = await mod('ui/toasts.js');
    const a = toast('资金不足', 'error');
    const b = toast('资金不足', 'error');
    assert.equal(a, b, 'identical toasts merge');
    const c = toast('资金不足', 'warn');
    assert.notEqual(a, c);
    assert.equal(toast('   '), -1);
    dismissToast(a);
    dismissToast(c);
    dismissToast(12345); // unknown id: no-op
    assert.equal(describeError({ code: 'NO_FUNDS' }), '资金不足');
    assert.equal(describeError('ROOM_FULL'), '房间已满');
    assert.equal(describeError(new Error('boom')), 'boom');
    assert.equal(describeError(null), '发生未知错误');
    assert.equal(describeError({}), '发生未知错误');
  });
});


// ---- multi-device / browser compatibility (static) -----------------------------------------------------------------

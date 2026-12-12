// Split from test/server/lobby/ (2026-12-12): websocket.

import { describe, test, before, after, afterEach, assert, delay, startServer, BOT_NAMES, Match, ERR, MAX_SEATS, MAX_SPECTATORS, EMOTES, CODE_RE, httpReq, clientPool, createRoom, joinRoom, seatOf, expectError, expectOk, captureLog } from './harness.js';

// ---------------------------------------------------------------------------------------------------
// WebSocket session layer + lobby (default timers)
// ---------------------------------------------------------------------------------------------------

describe('websocket lobby', () => {
  let srv;
  let pool;
  const cap = captureLog();

  before(async () => {
    srv = await startServer({ port: 0, host: '127.0.0.1', log: cap.log, MatchClass: Match });
    pool = clientPool(() => `ws://127.0.0.1:${srv.port}/ws`);
  });
  afterEach(async () => { await pool.closeAll(); });
  after(async () => {
    await srv?.close();
    assert.deepEqual(cap.errors, [], 'no server errors logged');
  });

  test('hello → welcome with playerId, 128-bit token, sanitized name; ping → pong', async () => {
    const c = await pool.connect();
    const w = await c.hello(' 博士  Doctor ');
    assert.equal(w.t, 'welcome');
    assert.match(w.playerId, /^p_[0-9a-f]{10}$/);
    assert.match(w.token, /^[0-9a-f]{32}$/);
    assert.equal(w.name, '博士 Doctor');
    assert.equal(w.resumed, false);
    assert.ok(Math.abs(w.serverNow - Date.now()) < 5000);
    const pong = await c.request({ t: 'ping', c: 12.5 });
    assert.equal(pong.t, 'pong');
    assert.equal(pong.c, 12.5);
    assert.equal(typeof pong.s, 'number');

    const other = await pool.player('Other');
    assert.notEqual(other.id, w.playerId);
    assert.notEqual(other.token, w.token);

    await expectError(c, { t: 'hello', name: '   ' }, ERR.BAD_MSG);
    await expectError(c, { t: 'hello', name: 'x', version: 999 }, ERR.BAD_MSG);
    await expectError(c, { t: 'hello', name: 'x'.repeat(13) }, ERR.BAD_MSG);
    // repeated hello updates the name, keeps identity
    const again = await c.hello('Renamed');
    assert.equal(again.playerId, w.playerId);
    assert.equal(again.name, 'Renamed');
  });

  test('bad messages → BAD_MSG and the connection stays alive', async () => {
    const c = await pool.connect();
    await expectError(c, { t: 'room.create', mode: 'coop', difficulty: 'NORMAL' }, ERR.BAD_MSG); // before hello
    c.id = (await c.hello('Fuzzer')).playerId;
    c.sendRaw('{not json');
    let e = await c.waitFor('error');
    assert.equal(e.code, ERR.BAD_MSG);
    assert.equal(e.rid, undefined);
    c.sendRaw(Buffer.from([1, 2, 3]), { binary: true });
    e = await c.waitFor('error');
    assert.equal(e.code, ERR.BAD_MSG);
    for (const raw of ['[1,2]', 'null', '42', '"str"', '{}', '{"t":5}']) {
      c.sendRaw(raw);
      e = await c.waitFor('error');
      assert.equal(e.code, ERR.BAD_MSG, raw);
    }
    for (const t of ['nope', '__proto__', 'constructor', 'toString', 'hasOwnProperty', 'g.', 'room.']) {
      const r = await expectError(c, { t }, ERR.BAD_MSG);
      assert.ok(Number.isInteger(r.rid), 'rid echoed');
    }
    await expectError(c, { t: 'room.create', mode: 'pvp', difficulty: 'NORMAL' }, ERR.BAD_MSG);
    await expectError(c, { t: 'room.create', mode: 'coop', difficulty: 'EASY' }, ERR.BAD_MSG);
    await expectError(c, { t: 'room.create', mode: 'coop' }, ERR.BAD_MSG);
    await expectError(c, { t: 'room.join', code: 'AB CD' }, ERR.BAD_MSG);
    await expectError(c, { t: 'room.join', code: { $gt: '' } }, ERR.BAD_MSG);
    await expectError(c, { t: 'room.ready', ready: 'yes' }, ERR.BAD_MSG);
    await expectError(c, { t: 'room.removeBot', seat: 9 }, ERR.BAD_MSG);
    await expectError(c, { t: 'g.buy', slot: -1 }, ERR.BAD_MSG);
    await expectError(c, { t: 'g.move', uid: 1, to: { area: 'moon' } }, ERR.BAD_MSG);
    await expectError(c, { t: 'ping', c: 'x' }, ERR.BAD_MSG);
    c.send({ t: 'ping', c: 1, rid: -5 });
    e = await c.waitFor('error');
    assert.equal(e.code, ERR.BAD_MSG);
    assert.equal(e.rid, undefined, 'invalid rid is not echoed');
    // still alive and functional
    assert.ok(c.isOpen);
    const pong = await c.request({ t: 'ping', c: 1 });
    assert.equal(pong.t, 'pong');
    await createRoom(c);
  });

  test('oversized frame (> 64 KB) closes only that socket', async () => {
    const c = await pool.player('Big');
    const bystander = await pool.player('Bystander');
    c.sendRaw(JSON.stringify({ t: 'ping', c: 1, pad: 'x'.repeat(70 * 1024) }));
    const info = await c.closed;
    assert.equal(info.code, 1009);
    const pong = await bystander.request({ t: 'ping', c: 2 });
    assert.equal(pong.t, 'pong');
  });

  test('rate limit: bursts beyond 40 msg/s get RATE, connection survives, bucket refills', async () => {
    const c = await pool.player('Spammer');
    // `rateBurst` 40 + `ratePerSec` 40: the split of a fixed burst depends on how long the machine takes to deliver it
    // (a loaded box can spread 100 frames over more than a second, and the refill then lets more through), so assert the
    // RATE the bucket enforces — `pongs` never exceeds the bucket plus the refill the elapsed time bought — instead of a
    // fixed count. 300 frames stay well under `abuseDropsPerSec` (400/window), so the socket is never closed here.
    const N = 300;
    const t0 = Date.now();
    const rids = [];
    for (let i = 0; i < N; i++) rids.push(c.send({ t: 'ping', c: i }));
    const replies = [];
    for (const rid of rids) replies.push(await c.waitFor(null, (m) => m.rid === rid, 3000));
    const secs = Math.max(1, (Date.now() - t0) / 1000);
    const allowed = 40 + 40 * (secs + 1);   // the full bucket + the refill during the flood, plus one second of slack
    const pongs = replies.filter((m) => m.t === 'pong').length;
    const limited = replies.filter((m) => m.t === 'error' && m.code === ERR.RATE).length;
    assert.equal(pongs + limited, N);
    assert.ok(pongs >= 39, `pongs ${pongs}`);                 // hello used one token
    assert.ok(pongs <= allowed, `pongs ${pongs} <= ${allowed} (${secs.toFixed(2)}s)`);
    assert.ok(limited >= 1, `limited ${limited}`);
    assert.ok(c.isOpen);
    await delay(1100);
    const ok = await c.request({ t: 'ping', c: 0 });
    assert.equal(ok.t, 'pong');
  });

  test('flooding far beyond the limit closes the socket (1008)', async () => {
    const c = await pool.player('Flood');
    // One modest burst is enough: the bucket holds `rateBurst` (40) tokens, so 500 frames give > abuseDropsPerSec
    // (400) drops inside the 1 s window and the server closes immediately. Do NOT keep flooding while waiting for
    // the close: the server answers every drop with a RATE error, and on a loaded machine the client's inbound
    // queue then delays the close handshake past the wait (the old loop kept sending for up to 20 s and lost the
    // 10 s race with `info === null`). Stop after each burst, retry only if the frames were spread over more than
    // one window (so no close), and give the handshake a generous budget. The timer is cleared (and unref'd) so a
    // quick close never leaves a pending 20 s timer behind.
    const closedWithin = (ms) => new Promise((resolve) => {
      const t = setTimeout(() => resolve(null), ms);
      t.unref?.();
      c.closed.then((info) => { clearTimeout(t); resolve(info); });
    });
    const t0 = Date.now();
    let sent = 0;
    while (!c.closeInfo && Date.now() - t0 < 20000) {
      for (let i = 0; i < 500 && c.isOpen; i++) { c.send({ t: 'ping', c: i, rid: null }); sent += 1; }
      await closedWithin(1000);
    }
    const info = await closedWithin(20000);
    assert.ok(info, `the server closed the flooding socket (sent ${sent})`);
    assert.equal(info.code, 1008);
  });

  test('create / join / leave', async () => {
    const host = await pool.player('Host');
    const st = await createRoom(host, 'coop', 'HARD');
    assert.match(st.code, CODE_RE);
    assert.equal(st.mode, 'coop');
    assert.equal(st.difficulty, 'HARD');
    assert.equal(st.inMatch, false);
    assert.equal(st.seats.length, MAX_SEATS);
    assert.deepEqual(st.seats[0], { seat: 0, playerId: host.id, name: 'Host', role: null, isBot: false, ready: false, connected: true, fromAi: false });
    assert.deepEqual(st.seats.slice(1), [null, null, null]);

    const guest = await pool.player('Guest');
    const joined = await joinRoom(guest, st.code.toLowerCase());
    assert.equal(joined.hostId, host.id);
    assert.equal(seatOf(joined, guest.id).seat, 1);
    const hostView = await host.waitFor('room.state', (s) => !!seatOf(s, guest.id));
    assert.equal(hostView.seats[1].name, 'Guest');

    // join is idempotent for members
    await expectOk(guest, { t: 'room.join', code: st.code });
    await guest.waitFor('room.state', (s) => s.code === st.code);

    await expectOk(guest, { t: 'room.ready', ready: true });
    const readyView = await host.waitFor('room.state', (s) => seatOf(s, guest.id)?.ready === true);
    assert.ok(readyView);

    await expectOk(guest, { t: 'room.leave' });
    const afterLeave = await host.waitFor('room.state', (s) => s.seats[1] === null);
    assert.equal(afterLeave.hostId, host.id);
    await expectError(guest, { t: 'room.leave' }, ERR.NOT_IN_ROOM);
    await expectError(guest, { t: 'room.ready', ready: true }, ERR.NOT_IN_ROOM);
    await expectError(guest, { t: 'g.ready', ready: true }, ERR.NOT_IN_ROOM);

    await expectError(guest, { t: 'room.join', code: 'ZZZZ' === st.code ? 'YYYY' : 'ZZZZ' }, ERR.ROOM_NOT_FOUND);
    await expectError(guest, { t: 'room.join', code: 'ABC' }, ERR.ROOM_NOT_FOUND);
    await expectError(guest, { t: 'room.join', code: 'ABCDEF' }, ERR.ROOM_NOT_FOUND);

    // creating a room while in another lobby room moves you
    const g2 = await joinRoom(guest, st.code);
    assert.equal(seatOf(g2, guest.id).seat, 1);
    const own = await createRoom(guest);
    assert.notEqual(own.code, st.code);
    await host.waitFor('room.state', (s) => s.seats[1] === null);

    // last human leaving disposes the room
    await expectOk(guest, { t: 'room.leave' });
    await expectError(host, { t: 'room.join', code: own.code }, ERR.ROOM_NOT_FOUND);
  });

  test('room full, solo rooms admit one human and no AI', async () => {
    const host = await pool.player('H');
    const st = await createRoom(host);
    const guests = [];
    for (let i = 0; i < 2; i++) {
      const g = await pool.player(`G${i}`);
      await joinRoom(g, st.code);
      guests.push(g);
    }
    await expectOk(host, { t: 'room.addBot' });
    await host.waitFor('room.state', (s) => s.seats.every(Boolean));
    const late = await pool.player('Late');
    await expectError(late, { t: 'room.join', code: st.code }, ERR.ROOM_FULL);
    await expectError(host, { t: 'room.addBot' }, ERR.ROOM_FULL);

    const solo = await pool.player('Solo');
    const soloState = await createRoom(solo, 'solo', 'FUNNY');
    assert.equal(soloState.mode, 'solo');
    await expectError(late, { t: 'room.join', code: soloState.code }, ERR.ROOM_FULL);
    await expectError(solo, { t: 'room.addBot' }, ERR.ROOM_FULL);
  });

  // community report #26 (a remake feature): spectator seats — server/lobby.js header
  test('spectator seats: join / cap / leave / host removal; never a player, never acting, never keeping a room', async () => {
    const host = await pool.player('Host');
    const st = await createRoom(host);
    assert.deepEqual(st.spectators, []);
    const guest = await pool.player('Guest');
    await joinRoom(guest, st.code);
    const s1 = await pool.player('Watcher1');
    await expectOk(s1, { t: 'room.spectate', code: st.code.toLowerCase() });
    const v1 = await s1.waitFor('room.state', (s) => s.spectators.some((x) => x.playerId === s1.id));
    assert.deepEqual(v1.spectators, [{ playerId: s1.id, name: 'Watcher1', role: null, connected: true }]);
    assert.ok(!v1.seats.some((x) => x && x.playerId === s1.id), 'never in a player seat');
    await host.waitFor('room.state', (s) => s.spectators.length === 1);
    await expectOk(s1, { t: 'room.spectate', code: st.code }); // idempotent
    await expectError(guest, { t: 'room.spectate', code: st.code }, ERR.ALREADY); // a player never switches in place
    // a spectator may not act
    await expectError(s1, { t: 'room.ready', ready: true }, ERR.SPECTATOR);
    for (const msg of [{ t: 'room.start' }, { t: 'room.addBot' }, { t: 'room.setDifficulty', difficulty: 'HARD' }, { t: 'room.removeSpectator', playerId: s1.id }]) {
      await expectError(s1, msg, ERR.NOT_HOST);
    }
    await expectError(s1, { t: 'g.ready', ready: true }, ERR.WRONG_PHASE);
    // spectators never count toward the players: two player seats still free
    const s2 = await pool.player('Watcher2');
    await expectOk(s2, { t: 'room.spectate', code: st.code });
    assert.equal(MAX_SPECTATORS, 10);
    await expectOk(host, { t: 'room.addBot' });
    await expectOk(host, { t: 'room.addBot' });
    const full = await host.waitFor('room.state', (s) => s.seats.every(Boolean));
    assert.equal(full.spectators.length, 2);
    await expectOk(guest, { t: 'room.ready', ready: true });
    // a spectator in the lobby takes a free player seat with room.join of the same code
    await expectError(s2, { t: 'room.join', code: st.code }, ERR.ROOM_FULL);
    await expectOk(host, { t: 'room.removeBot', seat: 3 });
    const sat = await joinRoom(s2, st.code);
    assert.equal(seatOf(sat, s2.id).seat, 3);
    assert.deepEqual(sat.spectators.map((x) => x.playerId), [s1.id]);
    // leave
    host.clearInbox();
    await expectOk(s1, { t: 'room.leave' });
    await host.waitFor('room.state', (s) => s.spectators.length === 0);
    await expectError(s1, { t: 'room.leave' }, ERR.NOT_IN_ROOM);
    await expectError(s1, { t: 'room.ready', ready: true }, ERR.NOT_IN_ROOM);
    // host removal: room.closed {kicked}
    const s4 = await pool.player('Watcher4');
    await expectOk(s4, { t: 'room.spectate', code: st.code });
    await host.waitFor('room.state', (s) => s.spectators.length === 1);
    await expectError(host, { t: 'room.removeSpectator', playerId: guest.id }, ERR.BAD_TARGET);
    await expectError(guest, { t: 'room.removeSpectator', playerId: s4.id }, ERR.NOT_HOST);
    await expectOk(host, { t: 'room.removeSpectator', playerId: s4.id });
    assert.equal((await s4.waitFor('room.closed')).reason, 'kicked');
    await host.waitFor('room.state', (s) => s.spectators.length === 0);
    await expectError(s4, { t: 'room.leave' }, ERR.NOT_IN_ROOM);
    // an offline spectator removed: freed at once, told on its next resume
    const s5 = await pool.player('Watcher5');
    await expectOk(s5, { t: 'room.spectate', code: st.code });
    await s5.terminate();
    await host.waitFor('room.state', (s) => s.spectators.find((x) => x.playerId === s5.id)?.connected === false);
    await expectOk(host, { t: 'room.removeSpectator', playerId: s5.id });
    const s5back = await pool.connect();
    await s5back.hello('Watcher5', s5.token);
    assert.equal((await s5back.waitFor('room.closed')).reason, 'kicked');
    await s5back.expectNone('room.state');
    // solo rooms have no spectator seat; unknown codes
    const solo = await pool.player('Solo');
    const soloSt = await createRoom(solo, 'solo', 'FUNNY');
    await expectError(s4, { t: 'room.spectate', code: soloSt.code }, ERR.ROOM_FULL);
    await expectError(s4, { t: 'room.spectate', code: st.code === 'ZZZZ' ? 'YYYY' : 'ZZZZ' }, ERR.ROOM_NOT_FOUND);
    // a spectator never keeps a room alive: its last human leaving closes it for the spectator
    const lone = await pool.player('Lone');
    const loneSt = await createRoom(lone);
    await expectOk(s4, { t: 'room.spectate', code: loneSt.code });
    await lone.waitFor('room.state', (s) => s.spectators.length === 1);
    await expectOk(lone, { t: 'room.leave' });
    assert.equal((await s4.waitFor('room.closed')).reason, 'empty');
    await expectError(s4, { t: 'room.spectate', code: loneSt.code }, ERR.ROOM_NOT_FOUND);
  });

  test('the spectator cap is ten; an eleventh watcher is refused', async () => {
    const host = await pool.player('Host');
    const st = await createRoom(host);
    for (let i = 1; i <= MAX_SPECTATORS; i++) {
      const w = await pool.player(`Watcher${i}`);
      await expectOk(w, { t: 'room.spectate', code: st.code });
    }
    await host.waitFor('room.state', (s) => s.spectators.length === MAX_SPECTATORS);
    const extra = await pool.player('Watcher11');
    await expectError(extra, { t: 'room.spectate', code: st.code }, ERR.ROOM_FULL);
  });

  test('spectators during a match: broadcasts but no private view, join mid-match, only watching, reconnect gets the seat back', async () => {
    const host = await pool.player('Host');
    const st = await createRoom(host);
    const spec = await pool.player('Spec');
    await expectOk(spec, { t: 'room.spectate', code: st.code });
    await expectOk(host, { t: 'room.start' }); // the spectator is no player to wait for
    const pub = await spec.waitFor('m.public');
    assert.deepEqual(pub.players.map((p) => p.playerId), [host.id], 'never one of the match\'s players');
    const late = await pool.player('Late');
    await expectError(late, { t: 'room.join', code: st.code }, ERR.ROOM_STARTED);
    await expectOk(late, { t: 'room.spectate', code: st.code }); // a running match: a spectator seat is still free
    const lateState = await late.waitFor('room.state', (s) => s.inMatch);
    assert.deepEqual(lateState.spectators.map((x) => x.playerId), [spec.id, late.id]);
    for (const msg of [{ t: 'g.infoReady' }, { t: 'g.buy', slot: 0 }, { t: 'g.ready', ready: true }, { t: 'g.emote', id: EMOTES[0] }, { t: 'g.autoplay', on: true }]) {
      await expectError(spec, msg, ERR.SPECTATOR);
    }
    await expectOk(spec, { t: 'room.loadout', entries: {} }); // kept for its session, never handed to the match
    // drop and resume with the token: the seat is kept meanwhile and given back
    await late.terminate();
    await host.waitFor('room.state', (s) => s.spectators.find((x) => x.playerId === late.id)?.connected === false);
    const back = await pool.connect();
    const w = await back.hello('Late', late.token);
    assert.equal(w.resumed, true);
    const rs = await back.waitFor('room.state');
    assert.deepEqual(rs.spectators.find((x) => x.playerId === late.id), { playerId: late.id, name: 'Late', role: null, connected: true });
    await expectError(back, { t: 'g.infoReady' }, ERR.SPECTATOR);
    // the match ends: the spectators see the result (a broadcast) and stay in the room, which returns to its lobby
    await expectOk(host, { t: 'g.infoReady' });
    await spec.waitFor('m.result');
    const lobby = await spec.waitFor('room.state', (s) => !s.inMatch && s.spectators.length === 2);
    assert.deepEqual(lobby.spectators.map((x) => x.playerId), [spec.id, late.id]);
    assert.equal(spec.log.filter((x) => x.t === 'm.private').length, 0, 'no private view, ever');
    assert.equal(back.log.filter((x) => x.t === 'm.private').length, 0);
  });

  test('host-only commands, difficulty change un-readies guests, host migration on leave', async () => {
    const host = await pool.player('Host');
    const st = await createRoom(host, 'coop', 'NORMAL');
    const a = await pool.player('A');
    const b = await pool.player('B');
    await joinRoom(a, st.code);
    await joinRoom(b, st.code);
    for (const msg of [{ t: 'room.setDifficulty', difficulty: 'HARD' }, { t: 'room.addBot' }, { t: 'room.removeBot', seat: 0 }, { t: 'room.start' }]) {
      await expectError(a, msg, ERR.NOT_HOST);
    }
    await expectOk(a, { t: 'room.ready', ready: true });
    await host.waitFor('room.state', (s) => seatOf(s, a.id)?.ready);
    await expectOk(host, { t: 'room.setDifficulty', difficulty: 'ABYSS' });
    const changed = await a.waitFor('room.state', (s) => s.difficulty === 'ABYSS');
    assert.equal(seatOf(changed, a.id).ready, false, 'difficulty change resets ready');

    await expectOk(host, { t: 'room.leave' });
    const migrated = await a.waitFor('room.state', (s) => s.hostId !== host.id);
    assert.equal(migrated.hostId, a.id, 'lowest remaining seat becomes host');
    assert.equal(migrated.seats[0], null);
    await b.waitFor('room.state', (s) => s.hostId === a.id);

    // new joiner takes the lowest free seat (0); host stays with A
    const c = await pool.player('C');
    const joined = await joinRoom(c, st.code);
    assert.equal(seatOf(joined, c.id).seat, 0);
    assert.equal(joined.hostId, a.id);
    await expectOk(a, { t: 'room.addBot' });
    const withBot = await c.waitFor('room.state', (s) => s.seats[3]?.isBot);
    assert.equal(withBot.hostId, a.id);
    await expectError(b, { t: 'room.addBot' }, ERR.NOT_HOST);
    await expectError(host, { t: 'room.addBot' }, ERR.NOT_IN_ROOM);
  });

  test('add / remove AI; a room with only AI is disposed', async () => {
    const host = await pool.player('Host');
    const st = await createRoom(host);
    await expectOk(host, { t: 'room.addBot' });
    const s1 = await host.waitFor('room.state', (s) => s.seats[1]?.isBot);
    assert.equal(s1.seats[1].ready, true);
    assert.equal(s1.seats[1].connected, true);
    assert.equal(s1.seats[1].name, BOT_NAMES[0]);
    assert.match(s1.seats[1].playerId, /^ai_[0-9a-f]{8}$/);
    await expectOk(host, { t: 'room.addBot' });
    const s2 = await host.waitFor('room.state', (s) => s.seats[2]?.isBot);
    assert.equal(s2.seats[2].name, BOT_NAMES[1]);

    await expectError(host, { t: 'room.removeBot', seat: 0 }, ERR.BAD_TARGET); // human seat
    await expectError(host, { t: 'room.removeBot', seat: 3 }, ERR.BAD_TARGET); // empty seat
    await expectOk(host, { t: 'room.removeBot', seat: 1 });
    const s3 = await host.waitFor('room.state', (s) => s.seats[1] === null && s.seats[2]?.isBot);
    assert.ok(s3);
    await expectOk(host, { t: 'room.addBot' });
    const s4 = await host.waitFor('room.state', (s) => s.seats[1]?.isBot);
    assert.equal(s4.seats[1].name, BOT_NAMES[0], 'freed bot name is reused');

    await expectOk(host, { t: 'room.leave' });
    const probe = await pool.player('Probe');
    await expectError(probe, { t: 'room.join', code: st.code }, ERR.ROOM_NOT_FOUND);
  });

  test('start flow: readiness gate → stub INFO_CHECK → end → back to LOBBY → play again', async () => {
    const host = await pool.player('Host');
    const st = await createRoom(host, 'coop', 'HARD');
    const guest = await pool.player('Guest');
    await joinRoom(guest, st.code);
    await expectOk(host, { t: 'room.addBot' });
    await expectError(host, { t: 'g.infoReady' }, ERR.WRONG_PHASE); // no match yet
    await expectError(guest, { t: 'room.start' }, ERR.NOT_HOST);
    await expectError(host, { t: 'room.start' }, ERR.NOT_READY);
    await expectOk(guest, { t: 'room.ready', ready: true });

    await expectOk(host, { t: 'room.start' });
    const inMatch = await guest.waitFor('room.state', (s) => s.inMatch);
    assert.equal(inMatch.code, st.code);
    for (const c of [host, guest]) {
      const pub = await c.waitFor('m.public');
      assert.equal(pub.phase, 'INFO_CHECK');
      assert.equal(pub.modeId, 'mode_multi_hard');
      assert.equal(typeof pub.message, 'string');
      assert.ok(pub.deadline > pub.serverNow);
      assert.equal(pub.players.length, 3);
      assert.equal(pub.players.filter((p) => p.isBot).length, 1);
      const priv = await c.waitFor('m.private');
      assert.equal(priv.playerId, c.id);
    }

    // match intents route to the match; lobby intents are refused
    await expectOk(guest, { t: 'g.buy', slot: 0 });
    await expectOk(guest, { t: 'g.emote', id: 'autochess_battle_happy' });
    const emote = await host.waitFor('m.emote');
    assert.deepEqual([emote.playerId, emote.id], [guest.id, 'autochess_battle_happy']);
    await expectError(guest, { t: 'room.ready', ready: false }, ERR.ROOM_STARTED);
    await expectError(host, { t: 'room.start' }, ERR.ROOM_STARTED);
    await expectError(host, { t: 'room.addBot' }, ERR.ROOM_STARTED);
    await expectError(host, { t: 'room.setDifficulty', difficulty: 'FUNNY' }, ERR.ROOM_STARTED);
    await expectError(host, { t: 'room.create', mode: 'coop', difficulty: 'FUNNY' }, ERR.ROOM_STARTED);
    const outsider = await pool.player('Outsider');
    await expectError(outsider, { t: 'room.join', code: st.code }, ERR.ROOM_STARTED);
    await expectError(outsider, { t: 'g.buy', slot: 0 }, ERR.NOT_IN_ROOM);
    const other = await createRoom(outsider);
    await expectError(host, { t: 'room.join', code: other.code }, ERR.ROOM_STARTED);

    // stub ends once every human confirmed the briefing
    host.clearInbox();
    await expectOk(host, { t: 'g.infoReady' });
    await expectOk(guest, { t: 'g.infoReady' });
    const result = await host.waitFor('m.result');
    assert.equal(result.stub, true);
    const back = await host.waitFor('room.state', (s) => !s.inMatch);
    assert.equal(back.hostId, host.id);
    assert.equal(seatOf(back, guest.id).ready, false, 'humans un-ready after a match');
    assert.equal(back.seats.filter((s) => s?.isBot).length, 1, 'bots stay');
    await expectError(guest, { t: 'g.infoReady' }, ERR.WRONG_PHASE);

    // play again
    await expectOk(guest, { t: 'room.ready', ready: true });
    guest.clearInbox();
    await expectOk(host, { t: 'room.start' });
    const again = await guest.waitFor('m.public', (m) => m.phase === 'INFO_CHECK');
    assert.ok(again.players.every((p) => p.isBot || !p.ready), 'fresh match state');
  });

  test('solo room: host starts alone', async () => {
    const solo = await pool.player('Solo');
    await createRoom(solo, 'solo', 'FUNNY');
    await expectOk(solo, { t: 'room.start' });
    const pub = await solo.waitFor('m.public');
    assert.equal(pub.phase, 'INFO_CHECK');
    assert.equal(pub.modeId, 'mode_single_funny');
    assert.equal(pub.lastRound, 9);
    await expectOk(solo, { t: 'g.infoReady' });
    await solo.waitFor('m.result');
    await solo.waitFor('room.state', (s) => !s.inMatch && s.mode === 'solo');
  });

  test('reconnect with token in LOBBY restores the seat', async () => {
    const host = await pool.player('Host');
    const st = await createRoom(host);
    const guest = await pool.player('Guest');
    await joinRoom(guest, st.code);
    await expectOk(guest, { t: 'room.ready', ready: true });
    await host.waitFor('room.state', (s) => seatOf(s, guest.id)?.ready);
    await guest.terminate();
    const dropped = await host.waitFor('room.state', (s) => seatOf(s, guest.id)?.connected === false);
    assert.equal(seatOf(dropped, guest.id).seat, 1);
    await expectError(host, { t: 'room.start' }, ERR.NOT_READY); // disconnected humans block the start

    host.clearInbox();
    const back = await pool.connect();
    const w = await back.hello('Guest2', guest.token);
    assert.equal(w.resumed, true);
    assert.equal(w.playerId, guest.id);
    assert.equal(w.token, guest.token);
    const restored = await back.waitFor('room.state');
    assert.equal(restored.code, st.code);
    assert.deepEqual(seatOf(restored, guest.id), { seat: 1, playerId: guest.id, name: 'Guest2', role: null, isBot: false, ready: true, connected: true, fromAi: false });
    await host.waitFor('room.state', (s) => seatOf(s, guest.id)?.connected === true);

    // an unknown token just creates a new identity
    const stranger = await pool.connect();
    const sw = await stranger.hello('Stranger', 'f'.repeat(32));
    assert.equal(sw.resumed, false);
    assert.notEqual(sw.playerId, guest.id);
  });

  test('reconnect with token during a match restores seat and resends match state', async () => {
    const host = await pool.player('Host');
    const st = await createRoom(host);
    const guest = await pool.player('Guest');
    await joinRoom(guest, st.code);
    await expectOk(guest, { t: 'room.ready', ready: true });
    await expectOk(host, { t: 'room.start' });
    await guest.waitFor('m.public');
    await host.waitFor('m.public');

    await guest.terminate();
    await host.waitFor('room.state', (s) => s.inMatch && seatOf(s, guest.id)?.connected === false);
    const pubDrop = await host.waitFor('m.public', (m) => m.players.some((p) => p.playerId === guest.id && !p.connected));
    assert.ok(pubDrop);

    const back = await pool.connect();
    const w = await back.hello('Guest', guest.token);
    assert.equal(w.resumed, true);
    assert.equal(w.playerId, guest.id);
    const rs = await back.waitFor('room.state');
    assert.equal(rs.inMatch, true);
    assert.equal(seatOf(rs, guest.id).connected, true);
    const pub = await back.waitFor('m.public');
    assert.equal(pub.phase, 'INFO_CHECK');
    const priv = await back.waitFor('m.private');
    assert.equal(priv.playerId, guest.id);
    await expectOk(back, { t: 'g.refresh' });
  });

  test('same token on a second socket replaces the first (close 4001)', async () => {
    const a = await pool.player('Twin');
    const st = await createRoom(a);
    const b = await pool.connect();
    const w = await b.hello('Twin', a.token);
    assert.equal(w.resumed, true);
    const info = await a.closed;
    assert.equal(info.code, 4001);
    const rs = await b.waitFor('room.state');
    assert.equal(rs.code, st.code);
    assert.equal(seatOf(rs, a.id).connected, true, 'old socket closing does not mark the session disconnected');
    await delay(50);
    await expectOk(b, { t: 'room.ready', ready: true });
    const ready = await b.waitFor('room.state', (s) => seatOf(s, a.id)?.ready);
    assert.equal(seatOf(ready, a.id).connected, true);
  });

  test('g.leave during a match: a leaver with another human present becomes an AI; the last human disposes the room', async () => {
    const host = await pool.player('Host');
    const st = await createRoom(host);
    const guest = await pool.player('Guest');
    await joinRoom(guest, st.code);
    await expectOk(guest, { t: 'room.ready', ready: true });
    await expectOk(host, { t: 'room.start' });
    await guest.waitFor('m.public');
    await expectOk(guest, { t: 'g.leave' });
    const st2 = await host.waitFor('room.state', (s) => s.inMatch && s.seats[1]?.isBot);
    assert.equal(st2.seats[1].seat, 1, 'seat kept during the match');
    assert.ok(st2.seats[1].playerId.startsWith('ai_'), 'an AI holds it');
    assert.equal(seatOf(st2, guest.id), null, 'the human id left the seat');
    await expectError(guest, { t: 'g.infoReady' }, ERR.NOT_IN_ROOM);
    await expectError(guest, { t: 'room.join', code: st.code }, ERR.ROOM_STARTED);
    // the departed player is free to do other things
    await createRoom(guest);
    // host leaving a running match with nobody else left disposes the room (its AI teammate included)
    host.clearInbox();
    await expectOk(host, { t: 'room.leave' });
    const probe = await pool.player('Probe');
    await expectError(probe, { t: 'room.join', code: st.code }, ERR.ROOM_NOT_FOUND);
  });

  test('protocol fuzz: random intents never crash the server or corrupt lobby invariants', async () => {
    let seed = 0x5eed1234;
    const rnd = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    const pick = (a) => a[Math.floor(rnd() * a.length)];
    const clients = [];
    for (let i = 0; i < 5; i++) clients.push(await pool.player(`F${i}`));
    const codes = () => [...srv.lobby.rooms.keys()];
    const gTypes = ['g.infoReady', 'g.band', 'g.bandSkip', 'g.buy', 'g.refresh', 'g.freeze', 'g.levelUp', 'g.sell', 'g.move', 'g.equip', 'g.art', 'g.destroy', 'g.reward', 'g.choice', 'g.ready', 'g.emote', 'g.watch', 'g.autoplay', 'g.leave'];
    const junk = [1, -1, 1.5, 'x', '', null, true, [], {}, { area: 'board', row: 1, col: 1 }, 'A'.repeat(70), 2 ** 40];
    const gen = () => {
      const r = rnd();
      if (r < 0.12) return { t: 'room.create', mode: pick(['solo', 'coop', 'coop', 'x']), difficulty: pick(['FUNNY', 'NORMAL', 'HARD', 'ABYSS', 'nope']) };
      if (r < 0.25) return { t: 'room.join', code: pick([...codes(), 'ZZZZ', 'abc', ...codes().map((c) => c.toLowerCase())]) || 'QQQQ' };
      if (r < 0.32) return { t: 'room.leave' };
      if (r < 0.42) return { t: 'room.ready', ready: pick([true, false, 'x']) };
      if (r < 0.47) return { t: 'room.setDifficulty', difficulty: pick(['FUNNY', 'ABYSS', 1]) };
      if (r < 0.55) return { t: 'room.addBot' };
      if (r < 0.60) return { t: 'room.removeBot', seat: pick([0, 1, 2, 3, 4, -1, 'x']) };
      if (r < 0.68) return { t: 'room.start' };
      if (r < 0.90) {
        const m = { t: pick(gTypes) };
        for (const k of ['bandId', 'slot', 'uid', 'to', 'itemUid', 'targetUid', 'row', 'col', 'idx', 'ready', 'id', 'fieldId', 'on']) if (rnd() < 0.3) m[k] = pick(junk);
        if (m.t === 'g.emote' && rnd() < 0.5) m.id = 'autochess_battle_happy';
        return m;
      }
      // spectator seats (community report #26)
      if (r < 0.95) {
        return rnd() < 0.7
          ? { t: 'room.spectate', code: pick([...codes(), 'ZZZZ', ...codes().map((c) => c.toLowerCase())]) || 'QQQQ' }
          : { t: 'room.removeSpectator', playerId: pick([...clients.map((x) => x.id), 'p_nope', 1]) };
      }
      return pick([{ t: 'hello', name: pick(['Re', '', 'x'.repeat(20)]) }, { t: 'ping', c: pick([1, 'x']) }, { t: pick(['nope', '__proto__', 'toString']) }, { t: 'room.join', code: pick(junk) }]);
    };
    const okCounts = {};
    // deterministic seed: get one match to its briefing so g.infoReady is genuinely exercised — the random party
    // state (and the abandoned-room disposal) can otherwise tear every random room down before a g.infoReady lands
    {
      const c = clients[0];
      c.clearInbox();
      await expectOk(c, { t: 'room.create', mode: 'coop', difficulty: 'FUNNY' });
      await expectOk(c, { t: 'room.addBot' });
      await expectOk(c, { t: 'room.ready', ready: true });
      await expectOk(c, { t: 'room.start' });
      await c.waitFor('m.public', (p) => p.phase === 'INFO_CHECK');
      await expectOk(c, { t: 'g.infoReady' });
      okCounts['g.infoReady'] = 1;
      await expectOk(c, { t: 'room.leave' });
    }
    for (let i = 0; i < 500; i++) {
      const k = Math.floor(rnd() * clients.length);
      let c = clients[k];
      if (rnd() < 0.04) { // drop & resume
        await c.terminate();
        const back = await pool.connect();
        const w = await back.hello(`F${k}`, c.token);
        Object.assign(back, { id: w.playerId, token: w.token });
        clients[k] = c = back;
        continue;
      }
      const msg = gen();
      const reply = await c.request(msg, 3000);
      assert.ok(['ok', 'error', 'welcome', 'pong'].includes(reply.t));
      if (reply.t === 'ok') okCounts[msg.t] = (okCounts[msg.t] || 0) + 1;
      if (reply.t === 'error') assert.ok(Object.hasOwn(ERR, reply.code), reply.code);
      if (i % 50 === 0) await delay(30); // stay well under the rate limit
    }
    for (const t of ['room.create', 'room.join', 'room.start', 'room.addBot', 'g.infoReady']) assert.ok(okCounts[t] > 0, `fuzz never succeeded at ${t}`);
    // invariants
    const seen = new Set();
    for (const room of srv.lobby.rooms.values()) {
      const humans = room.activeHumans();
      assert.ok(humans.length >= 1, `room ${room.code} has no humans`);
      assert.ok(humans.some((h) => h.playerId === room.hostId), `room ${room.code} host is not an active human`);
      if (room.mode === 'solo') assert.ok(room.seats.filter(Boolean).length === 1);
      room.seats.forEach((s, i) => { if (s) assert.equal(s.seat, i); });
      for (const h of humans) {
        assert.ok(!seen.has(h.playerId), 'player seated twice');
        seen.add(h.playerId);
        const sess = srv.registry.byId(h.playerId);
        assert.ok(sess, 'seated session exists');
        assert.equal(sess.roomCode, room.code);
      }
      // spectator seats: capped, none in solo rooms, never also a player (here or elsewhere), never the host
      assert.ok(room.spectators.length <= MAX_SPECTATORS, `room ${room.code} spectator cap`);
      if (room.mode === 'solo') assert.equal(room.spectators.length, 0, 'no spectator seat in a solo room');
      for (const sp of room.spectators) {
        assert.ok(!seen.has(sp.playerId), 'a spectator is seated (or spectating) twice');
        seen.add(sp.playerId);
        assert.ok(!room.seatOf(sp.playerId) && room.hostId !== sp.playerId);
        assert.equal(srv.registry.byId(sp.playerId)?.roomCode, room.code, 'the spectator\'s session points at its room');
      }
    }
    if (okCounts['room.spectate'] == null) assert.fail('fuzz never took a spectator seat');
    for (const sess of srv.registry.all()) {
      const r = sess.roomCode ? srv.lobby.rooms.get(sess.roomCode) : null;
      if (sess.roomCode) assert.ok(r?.seatOf(sess.playerId) || r?.spectatorOf(sess.playerId), 'session points at its seat');
    }
    const h = JSON.parse((await httpReq(srv.port, '/healthz')).body.toString());
    assert.equal(h.ok, true);
  });

  test('frames still in flight from a replaced socket are ignored (no orphan sessions)', async () => {
    for (let i = 0; i < 5; i++) {
      const a = await pool.player('Twin');
      const before = srv.registry.size;
      const b = await pool.connect();
      b.send({ t: 'hello', name: 'Twin', token: a.token, version: 1 });
      for (let k = 0; k < 5; k++) a.send({ t: 'hello', name: 'Ghost', version: 1 });
      a.send({ t: 'room.create', mode: 'coop', difficulty: 'NORMAL' });
      const info = await a.closed;
      assert.equal(info.code, 4001);
      const w = await b.waitFor('welcome');
      assert.equal(w.playerId, a.id);
      await delay(30);
      assert.equal(srv.registry.size, before, 'no session minted by the replaced socket');
      assert.ok(![...srv.registry.all()].some((x) => x.name === 'Ghost'));
    }
  });

  test('repeated hello resyncs only the requester unless the seat visibly changed', async () => {
    const host = await pool.player('Host');
    const st = await createRoom(host);
    const guest = await pool.player('Guest');
    await joinRoom(guest, st.code);
    await host.waitFor('room.state', (s) => !!seatOf(s, guest.id));
    host.clearInbox();
    guest.clearInbox();
    for (let i = 0; i < 5; i++) await guest.hello('Guest');
    for (let i = 0; i < 5; i++) await guest.waitFor('room.state', (s) => s.code === st.code);
    await host.expectNone('room.state');
    await guest.hello('Renamed');
    const renamed = await host.waitFor('room.state', (s) => seatOf(s, guest.id)?.name === 'Renamed');
    assert.equal(renamed.hostId, host.id);
  });

  test('resend-heavy intents (g.watch) have their own small bucket: RATE, socket survives, bucket refills', async () => {
    const c = await pool.player('Watcher');
    await createRoom(c, 'solo', 'NORMAL');
    await expectOk(c, { t: 'room.start' });
    await c.waitFor('m.public');
    const replies = [];
    for (let i = 0; i < 20; i++) replies.push(c.request({ t: 'g.watch', fieldId: 'f0' }));
    const got = await Promise.all(replies);
    const oks = got.filter((r) => r.t === 'ok').length;
    const rated = got.filter((r) => r.t === 'error' && r.code === ERR.RATE).length;
    assert.equal(oks + rated, 20);
    assert.ok(oks >= 6 && oks <= 8, `burst of ~6 accepted, got ${oks}`);
    await expectOk(c, { t: 'g.emote', id: 'autochess_battle_happy' }); // other intents are unaffected
    await delay(600);
    await expectOk(c, { t: 'g.watch', fieldId: 'f0' });
    assert.ok(c.isOpen);
  });

  test('healthz counts rooms and sockets', async () => {
    const c = await pool.player('Counter');
    await createRoom(c);
    const r = await httpReq(srv.port, '/healthz');
    const h = JSON.parse(r.body.toString());
    assert.ok(h.rooms >= 1);
    assert.ok(h.sockets >= 1);
    assert.ok(h.sessions >= 1);
  });

  // 公开同盟 (docs/MATCHMAKING.md): a hand-made 同盟 room is listed in /online/api `openRooms` only when the creator
  // left it public; solo / 野排 / private rooms stay hidden, and a non-bool `public` is a protocol error.
  test('room.create public flag: /online/api openRooms lists only public, hand-made, joinable 同盟 rooms', async () => {
    const createOne = async (name, msg) => {
      const c = await pool.player(name);
      const r = await c.request({ t: 'room.create', ...msg });
      assert.equal(r.t, 'ok', JSON.stringify(r));
      const st = await c.waitFor('room.state', (s) => s.code && s.hostId === c.id);
      return st;
    };
    const pub = await createOne('PubHost', { mode: 'coop', difficulty: 'NORMAL', public: true });
    const priv = await createOne('PrivHost', { mode: 'coop', difficulty: 'NORMAL', public: false });
    const solo = await createOne('SoloHost', { mode: 'solo', difficulty: 'FUNNY', public: true });
    const dflt = await createOne('DefHost', { mode: 'coop', difficulty: 'HARD' }); // no flag ⇒ public (old clients)

    assert.equal(pub.public, true);
    assert.equal(priv.public, false);
    assert.equal(solo.public, false); // solo is never listed whatever the flag says
    assert.equal(dflt.public, true);

    const r = await httpReq(srv.port, '/online/api');
    const codes = JSON.parse(r.body.toString()).openRooms.map((x) => x.code);
    assert.ok(codes.includes(pub.code), `openRooms has the public room: ${codes}`);
    assert.ok(codes.includes(dflt.code), `openRooms has the default room: ${codes}`);
    assert.ok(!codes.includes(priv.code), `a private room stays hidden: ${codes}`);
    assert.ok(!codes.includes(solo.code), `a solo room stays hidden: ${codes}`);
    // the 公开房间 directory asks for the uncapped list (owner 2026-10-18): same rooms, no list cap
    const all = JSON.parse((await httpReq(srv.port, '/online/api?all=1')).body.toString());
    const allCodes = all.openRooms.map((x) => x.code);
    assert.deepEqual(allCodes, codes, '?all=1 returns the same public set without the cap');

    const bad = await pool.player('BadHost');
    await expectError(bad, { t: 'room.create', mode: 'coop', difficulty: 'NORMAL', public: 'yes' }, ERR.BAD_MSG);
  });

  // boot gate (server/bootgate.js, docs/MATCHMAKING.md): only `bootSlots` clients preload the boot payload at once;
  // the rest queue and are promoted when the holder releases — or, if it never does, when it disconnects.
  test('boot gate: one preload slot; the queue is promoted on release and on disconnect', async () => {
    const a = await pool.player('BootA');
    const b = await pool.player('BootB');
    const c = await pool.player('BootC');

    await expectOk(a, { t: 'boot.claim' });
    await a.waitFor('boot.state', (m) => m.granted === true);

    await expectOk(b, { t: 'boot.claim' });
    assert.equal((await b.waitFor('boot.state', (m) => m.granted === false)).position, 1, 'B is one place behind A');

    await expectOk(c, { t: 'boot.claim' });
    assert.equal((await c.waitFor('boot.state', (m) => m.granted === false)).position, 2, 'C is two places behind');

    await expectOk(a, { t: 'boot.release' });
    await b.waitFor('boot.state', (m) => m.granted === true); // B takes the freed slot

    await b.terminate(); // B's tab closes mid-download → C is promoted (onDisconnect releases the slot)
    await c.waitFor('boot.state', (m) => m.granted === true);

    await expectOk(c, { t: 'boot.release' });
  });

  // 观战 + 夺舍 (docs/MATCHMAKING.md): the 正在模拟 row's entry — a spectator takes over a BOT seat, in the lobby or
  // while the match runs. Players stay ≤ MAX_SEATS (only an AI seat can be taken).
  test('spectator takes over an AI seat — in the lobby and while the match runs', async () => {
    // lobby (no match yet): the AI seat is simply swapped for the human
    const host = await pool.player('TOHost');
    const st = await createRoom(host, 'coop', 'NORMAL');
    await expectOk(host, { t: 'room.addBot' });
    await host.waitFor('room.state', (s) => s.seats[1] && s.seats[1].isBot);

    const spec = await pool.player('TOSpec');
    await expectOk(spec, { t: 'room.spectate', code: st.code });
    await spec.waitFor('room.state', (s) => s.spectators.some((x) => x.playerId === spec.id));
    await expectOk(spec, { t: 'room.takeOver', seat: 1 });
    const rs = await spec.waitFor('room.state', (s) => s.seats[1] && s.seats[1].playerId === spec.id);
    assert.equal(rs.seats[1].isBot, false, 'the AI seat is now the human');
    assert.ok(!rs.spectators.some((x) => x.playerId === spec.id), 'it left the spectator seat');
    // no longer a spectator → refused; a human seat is not an AI → refused
    await expectError(spec, { t: 'room.takeOver', seat: 0 }, ERR.SPECTATOR);
    await expectError(host, { t: 'room.takeOver', seat: 1 }, ERR.SPECTATOR);

    // running match: the bot's whole state is re-keyed to the spectator (Match.takeOver)
    const h2 = await pool.player('TOHost2');
    const st2 = await createRoom(h2, 'coop', 'HARD');
    await expectOk(h2, { t: 'room.addBot' });
    await h2.waitFor('room.state', (s) => s.seats[1] && s.seats[1].isBot);
    await expectOk(h2, { t: 'room.start' });
    await h2.waitFor('m.public');

    const spec2 = await pool.player('TOSpec2');
    await expectOk(spec2, { t: 'room.spectate', code: st2.code });
    await spec2.waitFor('room.state', (s) => s.spectators.some((x) => x.playerId === spec2.id));
    await expectOk(spec2, { t: 'room.takeOver', seat: 1 });
    const rs2 = await spec2.waitFor('room.state', (s) => s.seats[1] && s.seats[1].playerId === spec2.id);
    assert.equal(rs2.seats[1].isBot, false, 'the AI seat is the human mid-match too');
    // the new player gets its own private view (a teammate is a player now, not a watcher)
    const priv = await spec2.waitFor('m.private');
    assert.equal(priv.seat, 1);

    // MID-MATCH: hand it back (room.releaseSeat) — the seat becomes a fresh AI and we watch again
    await expectOk(spec2, { t: 'room.releaseSeat' });
    const back = await spec2.waitFor('room.state', (s) => s.seats[1] && s.seats[1].isBot);
    assert.ok(back.seats[1].playerId.startsWith('ai_'), 'a fresh AI holds the seat');
    assert.ok(back.spectators.some((x) => x.playerId === spec2.id), 'and we are back in the spectator seats');
    // a player who never took an AI over cannot release its own seat
    await expectError(h2, { t: 'room.releaseSeat' }, ERR.BAD_TARGET);
  });
});

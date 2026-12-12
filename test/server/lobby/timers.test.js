// Split from test/server/lobby/ (2026-12-12): timers.

import { describe, test, before, after, afterEach, assert, delay, startServer, Match, ERR, MAX_SPECTATORS, clientPool, createRoom, joinRoom, seatOf, expectError, expectOk, captureLog } from './harness.js';

// ---------------------------------------------------------------------------------------------------
// Short timers + instrumented match
// ---------------------------------------------------------------------------------------------------

class RecordingMatch extends Match {
  static instances = [];
  static failStart = false;
  constructor(opts) {
    super(opts);
    this.opts = opts;
    this.calls = [];
    RecordingMatch.instances.push(this);
  }
  start() {
    this.calls.push(['start']);
    if (RecordingMatch.failStart) throw new Error('intentional start failure');
    super.start();
  }
  handle(playerId, msg) {
    this.calls.push(['handle', playerId, msg.t]);
    if (msg.t === 'g.buy' && msg.slot === 13) throw new Error('intentional handler crash');
    if (msg.t === 'g.sell') return { error: ERR.NO_FUNDS };
    if (msg.t === 'g.freeze') return { error: 'NOT_A_REAL_CODE' };
    if (msg.t === 'g.destroy') return { error: 'constructor' };
    if (msg.t === 'g.levelUp') return undefined;
    if (msg.t === 'g.autoplay') return Promise.reject(new Error('async handler rejection'));
    return super.handle(playerId, msg);
  }
  onDisconnect(playerId) { this.calls.push(['onDisconnect', playerId]); super.onDisconnect(playerId); }
  onReconnect(playerId) { this.calls.push(['onReconnect', playerId]); super.onReconnect(playerId); }
  onLeave(playerId) { this.calls.push(['onLeave', playerId]); super.onLeave(playerId); }
  aiTakeOver(humanId, aiId, aiName) { this.calls.push(['aiTakeOver', humanId]); return super.aiTakeOver(humanId, aiId, aiName); }
  addSpectator(playerId) { this.calls.push(['addSpectator', playerId]); }
  removeSpectator(playerId) { this.calls.push(['removeSpectator', playerId]); }
  dispose() { this.calls.push(['dispose']); super.dispose(); }
}

describe('lobby timers and match interface', () => {
  let srv;
  let pool;
  const cap = captureLog();
  const GRACE = 300;
  const WINDOW = 1200;

  before(async () => {
    srv = await startServer({
      port: 0, host: '127.0.0.1', log: cap.log, MatchClass: RecordingMatch, seedFn: () => 123456789,
      lobbyGraceMs: GRACE, reconnectWindowMs: WINDOW,
    });
    pool = clientPool(() => `ws://127.0.0.1:${srv.port}/ws`);
  });
  afterEach(async () => {
    RecordingMatch.failStart = false;
    await pool.closeAll();
  });
  after(async () => { await srv?.close(); });

  test('lobby grace: disconnected guest is removed, then told room.closed{timeout} on resume', async () => {
    const host = await pool.player('Host');
    const st = await createRoom(host);
    const guest = await pool.player('Guest');
    await joinRoom(guest, st.code);
    await guest.terminate();
    await host.waitFor('room.state', (s) => seatOf(s, guest.id)?.connected === false);
    const removed = await host.waitFor('room.state', (s) => s.seats[1] === null, GRACE + 1000);
    assert.equal(removed.hostId, host.id);
    const back = await pool.connect();
    const w = await back.hello('Guest', guest.token);
    assert.equal(w.resumed, true);
    const closed = await back.waitFor('room.closed');
    assert.equal(closed.reason, 'timeout');
    await back.expectNone('room.state');
  });

  test('lobby grace: host removed → host migrates to the connected guest', async () => {
    const host = await pool.player('Host');
    const st = await createRoom(host);
    const guest = await pool.player('Guest');
    await joinRoom(guest, st.code);
    await host.terminate();
    const migrated = await guest.waitFor('room.state', (s) => s.hostId === guest.id, GRACE + 1000);
    assert.equal(migrated.seats[0], null);
    await expectOk(guest, { t: 'room.addBot' });
  });

  test('spectator seats: lobby grace like a player; never the host; the match hooks (opts.spectators, addSpectator / removeSpectator, only g.watch)', async () => {
    const host = await pool.player('Host');
    const st = await createRoom(host);
    const spec = await pool.player('Spec');
    await expectOk(spec, { t: 'room.spectate', code: st.code });
    // a dropped spectator keeps its seat for the lobby grace, then is freed and told room.closed {timeout} on resume
    const gone = await pool.player('Gone');
    await expectOk(gone, { t: 'room.spectate', code: st.code });
    await gone.terminate();
    await host.waitFor('room.state', (s) => s.spectators.find((x) => x.playerId === gone.id)?.connected === false);
    host.clearInbox();
    await host.waitFor('room.state', (s) => s.spectators.length === 1, GRACE + 1000);
    const goneBack = await pool.connect();
    await goneBack.hello('Gone', gone.token);
    assert.equal((await goneBack.waitFor('room.closed')).reason, 'timeout');
    // the match: the spectator is passed apart from the seats
    RecordingMatch.instances.length = 0;
    await expectOk(host, { t: 'room.start' });
    const m = RecordingMatch.instances[0];
    assert.deepEqual(m.opts.spectators, [spec.id]);
    assert.deepEqual(m.opts.seats.map((s) => s.playerId), [host.id]);
    // only g.watch of a spectator reaches the match
    await expectError(spec, { t: 'g.levelUp' }, ERR.SPECTATOR);
    await spec.request({ t: 'g.watch', fieldId: `n:${host.id}` });
    assert.deepEqual(m.calls.filter((c) => c[0] === 'handle' && c[1] === spec.id).map((c) => c[2]), ['g.watch']);
    // joining mid-match, a drop (the match is not told), a resume (resync) → addSpectator; leaving → removeSpectator
    const late = await pool.player('Late');
    await expectOk(late, { t: 'room.spectate', code: st.code });
    await late.terminate();
    await host.waitFor('room.state', (s) => s.spectators.find((x) => x.playerId === late.id)?.connected === false);
    host.clearInbox();
    const back = await pool.connect();
    await back.hello('Late', late.token);
    await host.waitFor('room.state', (s) => s.spectators.find((x) => x.playerId === late.id)?.connected === true);
    await expectOk(back, { t: 'g.leave' });
    await host.waitFor('room.state', (s) => s.spectators.length === 1);
    const hooks = m.calls.filter((c) => c[1] === late.id).map((c) => c[0]);
    assert.deepEqual(hooks, ['addSpectator', 'addSpectator', 'removeSpectator'], 'never onDisconnect / onReconnect / onLeave');
    // the host leaves mid-match: a spectator never becomes the host and never keeps the room
    await expectOk(host, { t: 'room.leave' });
    assert.equal((await spec.waitFor('room.closed')).reason, 'empty');
  });

  test('a dropped spectator is freed while the match runs too (report: "进不了房间"): a new watcher takes the seat', async () => {
    const host = await pool.player('Host');
    const st = await createRoom(host);
    await expectOk(host, { t: 'room.start' });           // the match runs
    const watchers = [];
    for (let i = 1; i <= MAX_SPECTATORS; i++) {
      const w = await pool.player(`W${i}`);
      await expectOk(w, { t: 'room.spectate', code: st.code });
      watchers.push(w);
    }
    const [a, b] = watchers;
    const d = await pool.player('W11');
    await expectError(d, { t: 'room.spectate', code: st.code }, ERR.ROOM_FULL);
    host.clearInbox();
    await a.terminate();                                  // drop while the match runs
    await host.waitFor('room.state', (s) => s.spectators.find((x) => x.playerId === a.id)?.connected === false);
    // the grace frees the seat even though the match runs (it used to hold it for the whole reconnect window)
    const gone = await host.waitFor('room.state', (s) => !s.spectators.some((x) => x.playerId === a.id), GRACE + 1500);
    assert.ok(!gone.spectators.some((x) => x.playerId === a.id), 'the dropped watcher was freed mid-match');
    assert.ok(gone.spectators.some((x) => x.playerId === b.id), 'the live watcher keeps its seat');
    assert.equal(gone.spectators.length, MAX_SPECTATORS - 1);
    await expectOk(d, { t: 'room.spectate', code: st.code });
    const s = await host.waitFor('room.state', (s) => s.spectators.some((x) => x.playerId === d.id));
    assert.ok(s.spectators.some((x) => x.playerId === b.id) && s.spectators.some((x) => x.playerId === d.id), 'the freed seat is taken by the new watcher');
    assert.equal(s.spectators.length, MAX_SPECTATORS);
  });

  test('all humans dropping mid-match disposes the room after the grace; a live party keeps the dropped seat', async () => {
    // a live party (another connected human) keeps the dropped human's seat for the reconnect window
    const host = await pool.player('Host');
    const st = await createRoom(host);
    const guest = await pool.player('Guest');
    await joinRoom(guest, st.code);
    await expectOk(host, { t: 'room.ready', ready: true });
    await expectOk(guest, { t: 'room.ready', ready: true });
    await expectOk(host, { t: 'room.start' });
    await host.waitFor('m.public');
    host.clearInbox();
    await host.terminate();
    await guest.waitFor('room.state', (s) => s.seats.find((x) => x && x.playerId === host.id)?.connected === false);
    await guest.expectNone('room.closed', () => true, GRACE + 800);
    assert.ok(srv.lobby.rooms.has(st.code), 'a live party keeps the room');
    await expectOk(guest, { t: 'room.leave' });

    // the whole party gone: no connected human left → the abandoned room is disposed (bots never keep it alive)
    const host2 = await pool.player('Host2');
    const st2 = await createRoom(host2);
    await expectOk(host2, { t: 'room.addBot' });
    const spec = await pool.player('Spec');
    await expectOk(spec, { t: 'room.spectate', code: st2.code });
    await expectOk(host2, { t: 'room.start' });
    await host2.waitFor('m.public');
    await host2.terminate();
    assert.equal((await spec.waitFor('room.closed', () => true, GRACE + 2500)).reason, 'empty');
    assert.ok(!srv.lobby.rooms.has(st2.code), 'the abandoned room is gone');
    await expectError(spec, { t: 'room.leave' }, ERR.NOT_IN_ROOM);
  });

  test('match number: every match of a room gets the next matchNo (battleIds stay unique even with the same seed)', async () => {
    const solo = await pool.player('Solo');
    await createRoom(solo, 'solo', 'FUNNY');
    RecordingMatch.instances.length = 0;
    for (let i = 0; i < 2; i++) {
      solo.clearInbox();
      await expectOk(solo, { t: 'room.start' });
      await solo.waitFor('m.public', (p) => p.phase === 'INFO_CHECK');
      await expectOk(solo, { t: 'g.infoReady' }); // the stub ends once every human confirmed the briefing
      await solo.waitFor('room.state', (s) => !s.inMatch);
    }
    assert.deepEqual(RecordingMatch.instances.map((m) => [m.opts.seed, m.opts.matchNo]), [[123456789, 1], [123456789, 2]]);
    await expectOk(solo, { t: 'room.leave' });
  });

  test('match hooks: seats/seed passed, onDisconnect/onReconnect, handler results, crash → INTERNAL', async () => {
    const host = await pool.player('Host');
    const st = await createRoom(host, 'coop', 'ABYSS');
    const guest = await pool.player('Guest');
    await joinRoom(guest, st.code);
    await expectOk(host, { t: 'room.addBot' });
    await expectOk(guest, { t: 'room.ready', ready: true });
    RecordingMatch.instances.length = 0;
    await expectOk(host, { t: 'room.start' });
    const m = RecordingMatch.instances[0];
    assert.ok(m);
    assert.equal(m.opts.roomCode, st.code);
    assert.equal(m.opts.mode, 'coop');
    assert.equal(m.opts.difficulty, 'ABYSS');
    assert.equal(m.opts.modeId, 'mode_multi_abyss');
    assert.equal(m.opts.seed, 123456789);
    assert.equal(typeof m.opts.data, 'object');
    assert.deepEqual(m.opts.seats.map((s) => [s.seat, s.isBot, s.connected]), [[0, false, true], [1, false, true], [2, true, true]]);
    assert.equal(m.opts.seats[0].playerId, host.id);

    await expectError(guest, { t: 'g.sell', uid: 1 }, ERR.NO_FUNDS);
    await expectError(guest, { t: 'g.freeze' }, ERR.INTERNAL);
    await expectError(guest, { t: 'g.destroy', uid: 5 }, ERR.INTERNAL);
    await expectOk(guest, { t: 'g.levelUp' });
    await expectError(guest, { t: 'g.buy', slot: 13 }, ERR.INTERNAL);
    assert.ok(guest.isOpen);
    await expectOk(guest, { t: 'g.autoplay', on: true }); // contract violation (async) is logged, never unhandled
    await delay(10);
    assert.ok(cap.errors.some((e) => e.includes('returned a Promise')));
    assert.ok(cap.errors.some((e) => e.includes('async handler rejection')));
    await expectOk(guest, { t: 'g.buy', slot: 1 });
    assert.ok(!m.calls.some((c) => c[0] === 'handle' && c[2] === 'g.leave'));

    await guest.terminate();
    await host.waitFor('room.state', (s) => seatOf(s, guest.id)?.connected === false);
    assert.deepEqual(m.calls.filter((c) => c[0] === 'onDisconnect'), [['onDisconnect', guest.id]]);
    const back = await pool.connect();
    await back.hello('Guest', guest.token);
    await back.waitFor('m.private');
    assert.deepEqual(m.calls.filter((c) => c[0] === 'onReconnect'), [['onReconnect', guest.id]]);

    // repeated hello = cheap resync
    await back.hello('Guest');
    await back.waitFor('m.private');
    assert.equal(m.calls.filter((c) => c[0] === 'onReconnect').length, 2);

    await expectOk(host, { t: 'g.infoReady' });
    await expectOk(back, { t: 'g.infoReady' });
    await host.waitFor('room.state', (s) => !s.inMatch);
    await delay(20);
    assert.equal(m.calls.filter((c) => c[0] === 'dispose').length, 1, 'disposed exactly once after onEnd');
    assert.ok(cap.errors.some((e) => e.includes('intentional handler crash')));
  });

  test('repeated hellos during a match coalesce into at most one match resync per window', async () => {
    const host = await pool.player('Host');
    await createRoom(host, 'solo', 'NORMAL');
    RecordingMatch.instances.length = 0;
    await expectOk(host, { t: 'room.start' });
    await host.waitFor('m.private');
    const m = RecordingMatch.instances[0];
    const resyncs = () => m.calls.filter((c) => c[0] === 'onReconnect').length;
    host.clearInbox();
    for (let i = 0; i < 12; i++) await host.hello('Host');
    for (let i = 0; i < 12; i++) await host.waitFor('room.state'); // the cheap part answers every hello
    assert.equal(resyncs(), 1, 'first repeated hello resyncs at once, the rest wait for the window');
    await host.waitFor('m.private');
    await host.waitFor('m.private', () => true, 1500); // one coalesced resync answers the other 11
    assert.equal(resyncs(), 2);
    await delay(1100);
    assert.equal(resyncs(), 2, 'nothing else was queued');
    // a (re)connect is never delayed
    await host.terminate();
    const back = await pool.connect();
    await back.hello('Host', host.token);
    await back.waitFor('m.private');
    assert.equal(resyncs(), 3);
  });

  test('match start failure → INTERNAL, room stays in LOBBY', async () => {
    const host = await pool.player('Host');
    await createRoom(host, 'solo', 'NORMAL');
    RecordingMatch.failStart = true;
    RecordingMatch.instances.length = 0;
    await expectError(host, { t: 'room.start' }, ERR.INTERNAL);
    const st = await host.waitFor('room.state', (s) => !s.inMatch && RecordingMatch.instances.length === 1);
    assert.equal(st.inMatch, false);
    await delay(10);
    assert.deepEqual(RecordingMatch.instances[0].calls.map((c) => c[0]), ['start', 'dispose']);
    RecordingMatch.failStart = false;
    await expectOk(host, { t: 'room.start' });
    await host.waitFor('m.public');
  });

  test('reconnect window expiry during a match → the seat goes to an AI (another human present); old token no longer resumes; empty room disposed', async () => {
    const host = await pool.player('Host');
    const st = await createRoom(host);
    const guest = await pool.player('Guest');
    await joinRoom(guest, st.code);
    await expectOk(guest, { t: 'room.ready', ready: true });
    RecordingMatch.instances.length = 0;
    await expectOk(host, { t: 'room.start' });
    const m = RecordingMatch.instances[0];
    await guest.terminate();
    await host.waitFor('room.state', (s) => seatOf(s, guest.id)?.connected === false);
    // the lapsed grace hands the seat to an AI (the host is still in the room) — no elimination, the match runs on
    const ai = await host.waitFor('room.state', (s) => s.inMatch && s.seats[1]?.isBot, WINDOW + 900);
    assert.ok(ai.seats[1].playerId.startsWith('ai_'), 'a fresh AI holds the seat');
    assert.deepEqual(m.calls.filter((c) => c[0] === 'aiTakeOver'), [['aiTakeOver', guest.id]]);
    assert.deepEqual(m.calls.filter((c) => c[0] === 'onLeave'), [], 'no elimination while another human is present');
    assert.equal(m.ended, false, 'the match runs on');
    const back = await pool.connect();
    const w = await back.hello('Guest', guest.token);
    assert.equal(w.resumed, false);
    assert.notEqual(w.playerId, guest.id);

    // host drops too and never returns → room disposed after the window
    await host.terminate();
    await delay(WINDOW + 700);
    assert.ok(m.calls.some((c) => c[0] === 'dispose'));
    await expectError(back, { t: 'room.join', code: st.code }, ERR.ROOM_NOT_FOUND);
  });

  // Owner's rule (leave / last-human): docs note this in server/lobby.js. A human who leaves a running match while
  // another human is in the room hands the seat to an AI; the last human's departure destroys the room (its all-AI
  // game never keeps running).
  test("owner's rule: a leaver with another human present hands the seat to an AI, the match runs on", async () => {
    const host = await pool.player('Host');
    const st = await createRoom(host);
    const guest = await pool.player('Guest');
    await joinRoom(guest, st.code);
    await expectOk(guest, { t: 'room.ready', ready: true });
    RecordingMatch.instances.length = 0;
    await expectOk(host, { t: 'room.start' });
    const m = RecordingMatch.instances[0];
    const room = srv.lobby.getRoom(st.code);
    assert.ok(room.seatOf(guest.id) && !room.seatOf(guest.id).isBot);
    host.clearInbox();
    await expectOk(guest, { t: 'g.leave' });
    const ai = await host.waitFor('room.state', (s) => s.inMatch && s.seats[1]?.isBot);
    assert.ok(ai.seats[1].playerId.startsWith('ai_'), 'a fresh AI holds the seat');
    assert.equal(ai.seats[1].connected, true);
    assert.equal(m.ended, false, 'the match did not end');
    assert.deepEqual(m.calls.filter((c) => c[0] === 'aiTakeOver').map((c) => c[1]), [guest.id], 'Match.aiTakeOver ran');
    assert.ok(!m.calls.some((c) => c[0] === 'onLeave'), 'no elimination while another human is present');
    assert.equal(m.players.has(guest.id), false);
    assert.ok([...m.players.values()].some((p) => p.isBot && p.seat === 1), 'the AI plays seat 1 in the match');
    assert.ok(srv.lobby.rooms.has(st.code), 'the room is alive');
    await expectError(guest, { t: 'g.infoReady' }, ERR.NOT_IN_ROOM);
    await host.waitFor('m.public'); // the match keeps broadcasting to the human left
  });

  test("owner's rule: the last human leaving destroys the room, all-AI game included", async () => {
    const a = await pool.player('A');
    const st = await createRoom(a);
    const b = await pool.player('B');
    await joinRoom(b, st.code);
    await expectOk(b, { t: 'room.ready', ready: true });
    RecordingMatch.instances.length = 0;
    await expectOk(a, { t: 'room.start' });
    const m = RecordingMatch.instances[0];
    // B leaves first: another human (A) is present → B's seat becomes an AI and the room survives
    await expectOk(b, { t: 'g.leave' });
    await a.waitFor('room.state', (s) => s.inMatch && s.seats[1]?.isBot);
    assert.equal(m.ended, false);
    assert.ok(srv.lobby.rooms.has(st.code), 'the room survives the first leaver');
    // A, the last human, leaves → the match ends and the room (and its all-AI game) is disposed
    await expectOk(a, { t: 'g.leave' });
    await delay(50);
    assert.equal(m.ended, true, 'the match ended');
    assert.ok(m.calls.some((c) => c[0] === 'onLeave' && c[1] === a.id), 'the last human goes through onLeave');
    assert.ok(m.calls.some((c) => c[0] === 'dispose'), 'the game was disposed');
    assert.ok(!srv.lobby.rooms.has(st.code), 'the room is gone from the lobby');
    const probe = await pool.player('Probe');
    await expectError(probe, { t: 'room.join', code: st.code }, ERR.ROOM_NOT_FOUND);
  });

  test("owner's rule: reconnecting before the grace returns the seat (no AI takeover)", async () => {
    const host = await pool.player('Host');
    const st = await createRoom(host);
    const guest = await pool.player('Guest');
    await joinRoom(guest, st.code);
    await expectOk(guest, { t: 'room.ready', ready: true });
    RecordingMatch.instances.length = 0;
    await expectOk(host, { t: 'room.start' });
    const m = RecordingMatch.instances[0];
    // a transient disconnect: the seat is kept for the reconnect window (the AI only takes it once that lapses)
    await guest.terminate();
    await host.waitFor('room.state', (s) => seatOf(s, guest.id)?.connected === false);
    await delay(Math.min(GRACE + 50, WINDOW - 400));
    assert.equal(m.calls.filter((c) => c[0] === 'aiTakeOver').length, 0, 'no AI while the grace runs');
    const back = await pool.connect();
    const w = await back.hello('Guest', guest.token);
    assert.equal(w.resumed, true);
    assert.equal(w.playerId, guest.id, 'the SAME human gets the seat back');
    const rs = await back.waitFor('room.state', (s) => seatOf(s, guest.id)?.connected === true);
    assert.equal(seatOf(rs, guest.id).isBot, false, 'still a human seat');
    assert.deepEqual(m.calls.filter((c) => c[0] === 'onReconnect').map((c) => c[1]), [guest.id]);
    assert.equal(m.ended, false);
    // let the grace lapse now: the seat goes to an AI
    await back.terminate();
    await host.waitFor('room.state', (s) => s.inMatch && s.seats[1]?.isBot, WINDOW + 900);
    assert.deepEqual(m.calls.filter((c) => c[0] === 'aiTakeOver').map((c) => c[1]), [guest.id]);
    // cleanup: the last human leaves → the room is disposed
    await expectOk(host, { t: 'room.leave' });
  });

  test('match ending while a human is disconnected gives that human the lobby grace', async () => {
    const host = await pool.player('Host');
    const st = await createRoom(host);
    const guest = await pool.player('Guest');
    await joinRoom(guest, st.code);
    await expectOk(guest, { t: 'room.ready', ready: true });
    await expectOk(host, { t: 'room.start' });
    await expectOk(guest, { t: 'g.infoReady' });
    await guest.terminate();
    await host.waitFor('room.state', (s) => seatOf(s, guest.id)?.connected === false);
    host.clearInbox();
    await expectOk(host, { t: 'g.infoReady' }); // disconnected guest already ready → match ends
    const lobbyState = await host.waitFor('room.state', (s) => !s.inMatch);
    assert.equal(seatOf(lobbyState, guest.id)?.connected, false);
    const freed = await host.waitFor('room.state', (s) => !s.inMatch && s.seats[1] === null, GRACE + 1000);
    assert.ok(freed);
  });

  test('a dropped solo run keeps the official singleReconnectTime (24 h), not the 10-minute window', () => {
    assert.equal(srv.lobby.soloResumeWindowMs(), 86_400 * 1000, 'data config.constants.singleReconnectTime');
    assert.ok(srv.lobby.soloResumeWindowMs() > WINDOW);
  });
});

// Split from test/server/lobby/ (2026-12-12): replay.

import { describe, test, before, after, afterEach, assert, delay, startServer, Match, RealMatch, TestClient, PHASE, clientPool, createRoom, joinRoom, seatOf, expectOk, captureLog } from './harness.js';

// ---------------------------------------------------------------------------------------------------
// Result replay: humans who miss m.result (dropped socket, reloaded tab) still get the result screen
// ---------------------------------------------------------------------------------------------------

/** Stub match that, like the real Match, sends m.result per player (unicast) when `unicast` is set. */
class ReplayMatch extends Match {
  static unicast = false;
  static instances = [];
  constructor(opts) { super(opts); ReplayMatch.instances.push(this); }
  maybeFinish(deadlinePassed) {
    if (!ReplayMatch.unicast) { super.maybeFinish(deadlinePassed); return; }
    if (this.ended || this.disposed) return;
    if (!deadlinePassed) for (const p of this.players.values()) if (!p.isBot && !p.left && !p.ready) return;
    if (this.timer) { clearTimeout(this.timer); this.timer = null; }
    this.ended = true;
    this.phase = PHASE.RESULT;
    this.broadcastFn(this.publicView());
    for (const p of this.players.values()) {
      if (!p.isBot && !p.left) this.sendFn(p.playerId, { t: 'm.result', victory: true, roundsPassed: 7, playerId: p.playerId, players: [] });
    }
    this.onEndFn({ victory: true });
  }
}

describe('match result replay', () => {
  let srv;
  let pool;
  const cap = captureLog();
  const GRACE = 400;

  before(async () => {
    srv = await startServer({ port: 0, host: '127.0.0.1', log: cap.log, MatchClass: ReplayMatch, lobbyGraceMs: GRACE, resyncMinGapMs: 200 });
    pool = clientPool(() => `ws://127.0.0.1:${srv.port}/ws`);
  });
  afterEach(async () => {
    ReplayMatch.unicast = false;
    await pool.closeAll();
  });
  after(async () => {
    await srv?.close();
    assert.deepEqual(cap.errors, [], 'no server errors logged');
  });

  /** Host + guest co-op match; the guest drops, then the host's infoReady ends it. */
  async function endWhileGuestAway() {
    const host = await pool.player('Host');
    const st = await createRoom(host);
    const guest = await pool.player('Guest');
    await joinRoom(guest, st.code);
    await expectOk(guest, { t: 'room.ready', ready: true });
    await expectOk(host, { t: 'room.start' });
    await expectOk(guest, { t: 'g.infoReady' });
    await guest.terminate();
    await host.waitFor('room.state', (s) => seatOf(s, guest.id)?.connected === false);
    await expectOk(host, { t: 'g.infoReady' });
    const hostResult = await host.waitFor('m.result');
    await host.waitFor('room.state', (s) => !s.inMatch);
    return { host, guest, st, hostResult };
  }

  /** Frames of a resumed socket in arrival order (types + phase), after welcome. */
  const order = (c) => c.log.filter((m) => m.t !== 'welcome' && m.t !== 'pong').map((m) => m.t + (m.t === 'm.public' ? `:${m.phase}` : ''));

  for (const unicast of [true, false]) {
    test(`a human disconnected when the match ends gets room.state, the final m.public and m.result on resume (${unicast ? 'per-player' : 'broadcast'} result)`, async () => {
      ReplayMatch.unicast = unicast;
      const { guest, hostResult } = await endWhileGuestAway();
      if (unicast) assert.notEqual(hostResult.playerId, guest.id);
      const back = await pool.connect();
      const w = await back.hello('Guest', guest.token);
      assert.equal(w.resumed, true);
      const res = await back.waitFor('m.result');
      if (unicast) assert.equal(res.playerId, guest.id, 'the player gets their own result');
      else assert.equal(res.reason, hostResult.reason);
      assert.deepEqual(order(back), ['room.state', `m.public:${PHASE.RESULT}`, 'm.result']);
      assert.equal(back.log.find((m) => m.t === 'room.state').inMatch, false);
    });
  }

  test('reloading on the result screen replays it until the player acts in the room; a new match clears it', async () => {
    ReplayMatch.unicast = true;
    const host = await pool.player('Solo');
    await createRoom(host, 'solo', 'NORMAL');
    await expectOk(host, { t: 'room.start' });
    await expectOk(host, { t: 'g.infoReady' });
    await host.waitFor('m.result');
    await host.waitFor('room.state', (s) => !s.inMatch);
    // reload #1 (new socket, same token) → result screen again
    await host.terminate();
    const r1 = await pool.connect();
    await r1.hello('Solo', host.token);
    assert.equal((await r1.waitFor('m.result')).playerId, host.id);
    // a repeated hello (live socket) is a resync too
    await delay(250);
    await r1.hello('Solo');
    await r1.waitFor('m.result');
    // the player moved on (acted in the room) → no more replays
    await expectOk(r1, { t: 'room.ready', ready: true });
    await r1.terminate();
    const r2 = await pool.connect();
    await r2.hello('Solo', host.token);
    await r2.waitFor('room.state');
    await r2.expectNone('m.result', () => true, 300);
    await r2.expectNone('m.public', () => true, 50);

    // a new match replaces any pending replay with the live match state
    await expectOk(r2, { t: 'room.start' });
    await expectOk(r2, { t: 'g.infoReady' });
    await r2.waitFor('m.result');
    await r2.waitFor('room.state', (s) => !s.inMatch);
    await expectOk(r2, { t: 'room.start' });
    await r2.waitFor('m.public', (p) => p.phase === PHASE.INFO_CHECK);
    await r2.terminate();
    const r3 = await pool.connect();
    await r3.hello('Solo', host.token);
    const pub = await r3.waitFor('m.public');
    assert.equal(pub.phase, PHASE.INFO_CHECK);
    await r3.expectNone('m.result', () => true, 200);
  });

  test('a human removed by the lobby grace after the match still gets the result after room.closed{timeout}', async () => {
    ReplayMatch.unicast = true;
    const { host, guest } = await endWhileGuestAway();
    await host.waitFor('room.state', (s) => !s.inMatch && !seatOf(s, guest.id), GRACE + 1000);
    const back = await pool.connect();
    await back.hello('Guest', guest.token);
    assert.equal((await back.waitFor('room.closed')).reason, 'timeout');
    assert.equal((await back.waitFor('m.result')).playerId, guest.id);
    assert.deepEqual(order(back), ['room.closed', `m.public:${PHASE.RESULT}`, 'm.result']);
    // delivered once
    await back.terminate();
    const again = await pool.connect();
    await again.hello('Guest', guest.token);
    await again.expectNone(null, (m) => m.t !== 'welcome', 300);
  });

  test('real Match: a human who is away when the match finishes gets its m.result on resume', async () => {
    const real = await startServer({ port: 0, host: '127.0.0.1', log: cap.log, MatchClass: RealMatch, seedFn: () => 1312887319 });
    const matches = [];
    try {
      const url = `ws://127.0.0.1:${real.port}/ws`;
      const a = await TestClient.connect(url);
      const w = await a.hello('A');
      a.id = w.playerId;
      await createRoom(a, 'coop', 'FUNNY');
      for (let i = 0; i < 3; i++) await expectOk(a, { t: 'room.addBot' });
      await expectOk(a, { t: 'room.start' });
      await a.waitFor('m.public', (p) => p.phase === PHASE.INFO_CHECK);
      const room = real.lobby.getRoom([...real.lobby.rooms.keys()][0]);
      const m = room.match;
      matches.push(m);
      await a.terminate();
      await delay(30);
      m.finish({ victory: true, reason: 'victory' });
      assert.equal(room.match, null, 'room back in LOBBY');
      const b = await TestClient.connect(url);
      await b.hello('A', w.token);
      const res = await b.waitFor('m.result', () => true, 3000);
      assert.equal(res.playerId, a.id);
      assert.equal(res.victory, true);
      const pub = b.log.find((x) => x.t === 'm.public');
      assert.equal(pub.phase, PHASE.RESULT);
      await b.terminate();
    } finally {
      for (const m of matches) m.dispose?.();
      await real.close();
    }
  });
});

// Split from test/server/lobby/ (2026-12-12): solo.

import { describe, test, before, after, assert, delay, startServer, RealMatch, TestClient, PHASE, createRoom, expectOk, captureLog } from './harness.js';

// ---------------------------------------------------------------------------------------------------
// Solo runs: 下半 solo has no prep / 机变 timer and may be resumed within singleReconnectTime (24 h, research 01 §1,
// 06 §17); only co-op sessions expire after the reconnect window (real Match: the untimed solo match waits).
// ---------------------------------------------------------------------------------------------------

describe('solo resume window', () => {
  const WINDOW = 300;       // stands in for the 10-minute reconnect window
  const SOLO_WINDOW = 1500; // stands in for singleReconnectTime (24 h)
  let srv;
  let url;
  const open = [];
  const cap = captureLog();

  before(async () => {
    srv = await startServer({
      port: 0, host: '127.0.0.1', log: cap.log, MatchClass: RealMatch, seedFn: () => 20260929,
      reconnectWindowMs: WINDOW, soloReconnectWindowMs: SOLO_WINDOW, lobbyGraceMs: 200,
    });
    url = `ws://127.0.0.1:${srv.port}/ws`;
  });
  after(async () => {
    await Promise.all(open.map((c) => c.terminate().catch(() => {})));
    await srv?.close();
    assert.deepEqual(cap.errors, [], 'no server errors logged');
  });
  const connect = async () => { const c = await TestClient.connect(url); open.push(c); return c; };

  test('solo: resumable past the reconnect window, the match waits; expires only after the solo window', async () => {
    const a = await connect();
    const w = await a.hello('Solo');
    a.id = w.playerId;
    const st = await createRoom(a, 'solo', 'NORMAL');
    await expectOk(a, { t: 'room.start' });
    await a.waitFor('m.public', (p) => p.phase === PHASE.INFO_CHECK && p.deadline === 0);
    const room = srv.lobby.getRoom(st.code);
    const match = room.match;
    await a.terminate();
    await delay(WINDOW + 600); // several sweeps past the co-op window
    assert.equal(room.match, match, 'the solo match still runs');
    assert.equal(match.players.get(a.id).left, false, 'not treated as a quit');

    const b = await connect();
    const w2 = await b.hello('Solo', w.token);
    assert.equal(w2.resumed, true);
    assert.equal(w2.playerId, a.id);
    assert.equal((await b.waitFor('room.state')).inMatch, true);
    await b.waitFor('m.public', (p) => p.phase === PHASE.INFO_CHECK);
    await b.waitFor('m.private');

    // a reconnect re-evaluates the window: the extension is set at every drop, and still ends after the solo window
    await b.terminate();
    await delay(SOLO_WINDOW + 700);
    assert.equal(match.ended, true, 'expiry after the solo window → onLeave → abandoned');
    assert.equal(srv.lobby.getRoom(st.code), null, 'empty room disposed');
    const c = await connect();
    const w3 = await c.hello('Solo', w.token);
    assert.equal(w3.resumed, false);
    assert.notEqual(w3.playerId, a.id);
  });

  test('co-op sessions keep the plain reconnect window; a solo player back in the lobby too', async () => {
    const a = await connect();
    const w = await a.hello('Coop');
    a.id = w.playerId;
    const st = await createRoom(a, 'coop', 'NORMAL');
    await expectOk(a, { t: 'room.addBot' });
    await expectOk(a, { t: 'room.start' });
    await a.waitFor('m.public', (p) => p.phase === PHASE.INFO_CHECK);
    const match = srv.lobby.getRoom(st.code).match;
    await a.terminate();
    await delay(WINDOW + 600);
    assert.equal(match.players.get(a.id).left, true, 'co-op: the window expired → onLeave');
    const b = await connect();
    assert.equal((await b.hello('Coop', w.token)).resumed, false);

    // solo room without a running match: no extension (the lobby grace frees the seat anyway)
    const s = await connect();
    const ws = await s.hello('Idle');
    s.id = ws.playerId;
    await createRoom(s, 'solo', 'NORMAL');
    await s.terminate();
    await delay(WINDOW + 600);
    const s2 = await connect();
    assert.equal((await s2.hello('Idle', ws.token)).resumed, false);
  });
});

// Split from test/server/lobby/ (2026-12-12): limits.

import { describe, test, before, after, afterEach, assert, delay, startServer, Match, TestClient, ERR, httpReq, createRoom, expectOk, captureLog } from './harness.js';

// ---------------------------------------------------------------------------------------------------
// Per-network limits (clients behind a local reverse proxy, e.g. cloudflared, identified by forwarding headers)
// ---------------------------------------------------------------------------------------------------

describe('per-network limits', () => {
  let srv;
  let url;
  const open = new Set();
  const cap = captureLog();

  before(async () => {
    srv = await startServer({
      port: 0, host: '127.0.0.1', log: cap.log, MatchClass: Match,
      maxRoomsPerAddr: 3, maxMatchesPerAddr: 2, maxConnectionsPerAddr: 4,
    });
    url = `ws://127.0.0.1:${srv.port}/ws`;
  });
  afterEach(async () => {
    await Promise.all([...open].map((c) => c.terminate().catch(() => {})));
    open.clear();
    await delay(20);
  });
  after(async () => {
    await srv?.close();
    assert.deepEqual(cap.errors, [], 'no server errors logged');
  });

  /** Connect as a client whose address the local proxy forwards (null = a local peer without proxy). */
  async function netPlayer(name, ip) {
    const c = await TestClient.connect(url, { wsOptions: ip ? { headers: { 'X-Forwarded-For': `10.9.9.9, ${ip}` } } : {} });
    open.add(c);
    const w = await c.hello(name);
    c.id = w.playerId;
    c.token = w.token;
    return c;
  }
  /** The orphan loop: create a co-op room with AI, start it, walk away. Returns the room.start reply. */
  async function orphan(ip, i) {
    const c = await netPlayer(`orphan${i}`, ip);
    const r = await c.request({ t: 'room.create', mode: 'coop', difficulty: 'FUNNY' });
    if (r.t !== 'ok') { await c.terminate(); return { create: r }; }
    await expectOk(c, { t: 'room.addBot' });
    const start = await c.request({ t: 'room.start' });
    await c.terminate();
    return { create: r, start };
  }

  test('a socket loop cannot keep more than maxMatchesPerAddr unattended matches or maxRoomsPerAddr rooms', async () => {
    const A = '203.0.113.7';
    const keeper = await netPlayer('keeper', A); // stays connected in its running match
    await createRoom(keeper, 'solo', 'FUNNY');
    await expectOk(keeper, { t: 'room.start' });
    const first = await orphan(A, 1);
    assert.equal(first.start.t, 'ok');
    const second = await orphan(A, 2);
    assert.equal(second.create.t, 'ok', 'third room from A still allowed');
    assert.equal(second.start.t, 'error');
    assert.equal(second.start.code, ERR.RATE, 'third concurrent match from A refused');
    const third = await orphan(A, 3);
    assert.equal(third.create.code, ERR.RATE, 'fourth room from A refused');
    assert.match(third.create.detail, /rooms/);
    const h1 = JSON.parse((await httpReq(srv.port, '/healthz')).body.toString());

    // other networks and local peers are unaffected
    const other = await orphan('198.51.100.20', 4);
    assert.equal(other.start.t, 'ok');
    for (let i = 0; i < 4; i++) assert.equal((await orphan(null, 10 + i)).start.t, 'ok', 'local peers are not limited');
    const h2 = JSON.parse((await httpReq(srv.port, '/healthz')).body.toString());
    assert.equal(h2.matches, h1.matches + 5);

    // a match from A ends → capacity is back
    await expectOk(keeper, { t: 'g.leave' });
    const again = await netPlayer('again', A);
    const st = await again.request({ t: 'room.create', mode: 'solo', difficulty: 'FUNNY' });
    assert.equal(st.t, 'ok', JSON.stringify(st));
    await expectOk(again, { t: 'room.start' });
  });

  test('creating a room from your only room does not count the room being left', async () => {
    const B = '203.0.113.99';
    const c = await netPlayer('hopper', B);
    for (let i = 0; i < 6; i++) await expectOk(c, { t: 'room.create', mode: 'coop', difficulty: 'NORMAL' });
  });

  test('per-network socket cap is enforced at upgrade (429); other networks and local peers are unaffected', async () => {
    const C = '2001:db8:1:2::10';
    const socks = [];
    for (let i = 0; i < 4; i++) socks.push(await netPlayer(`s${i}`, `2001:db8:1:2::${i + 1}`)); // same /64
    await assert.rejects(TestClient.connect(url, { wsOptions: { headers: { 'X-Forwarded-For': C } } }), /429/);
    const other = await netPlayer('other', '2001:db8:1:3::1');
    const local = await netPlayer('local', null);
    assert.ok(other.isOpen && local.isOpen);
    await socks[0].close();
    await delay(50);
    const ok = await netPlayer('s4', C);
    assert.ok(ok.isOpen, 'a slot freed up');
  });
});

// ---------------------------------------------------------------------------------------------------
// Global room cap: a creator leaving their own sole-human room frees that slot for the create
// ---------------------------------------------------------------------------------------------------

describe('global maxRooms', () => {
  let srv;
  let url;
  const open = new Set();
  before(async () => {
    srv = await startServer({ port: 0, host: '127.0.0.1', MatchClass: Match, maxRooms: 1 });
    url = `ws://127.0.0.1:${srv.port}/ws`;
  });
  afterEach(async () => {
    await Promise.all([...open].map((c) => c.terminate().catch(() => {})));
    open.clear();
    await delay(20);
  });
  after(async () => {
    await srv?.close();
  });
  async function player(name) {
    const c = await TestClient.connect(url);
    open.add(c);
    const w = await c.hello(name);
    c.id = w.playerId;
    c.token = w.token;
    return c;
  }

  test('creating a room from your only room is allowed when the lobby is at maxRooms', async () => {
    const a = await player('a');
    await expectOk(a, { t: 'room.create', mode: 'coop', difficulty: 'NORMAL' });
    await expectOk(a, { t: 'room.create', mode: 'coop', difficulty: 'NORMAL' });
    const b = await player('b');
    const full = await b.request({ t: 'room.create', mode: 'coop', difficulty: 'NORMAL' });
    assert.equal(full.t, 'error');
    assert.equal(full.code, ERR.INTERNAL);
    assert.match(full.detail, /too many rooms/);
  });
});

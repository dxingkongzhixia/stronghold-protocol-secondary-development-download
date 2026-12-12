// Split from test/client/client-static/ (2026-12-12): net.

import { test, describe, assert, path, pathToFileURL, ROOT , mod, fakeTimers } from './harness.js';




function makeFakeWS() {
  const sockets = [];
  class FakeWS {
    constructor(url) {
      this.url = url;
      this.readyState = 0;
      this.sent = [];
      this.closedWith = null;
      sockets.push(this);
    }
    send(data) {
      if (this.readyState !== 1) throw new Error('not open');
      this.sent.push(JSON.parse(data));
    }
    close(code) { this.readyState = 3; this.closedWith = code ?? 1000; }
    // test helpers
    open() { this.readyState = 1; this.onopen?.(); }
    recv(obj) { this.onmessage?.({ data: typeof obj === 'string' ? obj : JSON.stringify(obj) }); }
    drop(code = 1006) { this.readyState = 3; this.onclose?.({ code }); }
    last(t) { return [...this.sent].reverse().find((m) => m.t === t); }
  }
  return { FakeWS, sockets };
}

async function makeNet(extra = {}) {
  const { Net } = await mod('net.js');
  const timers = fakeTimers();
  const { FakeWS, sockets } = makeFakeWS();
  const net = new Net({ url: 'ws://test/ws', WebSocket: FakeWS, timers, now: timers.now, random: () => 0.5, getToken: () => 'tok-1', ...extra });
  const statuses = [];
  net.on('status', (s) => statuses.push(s.status));
  return { net, timers, sockets, statuses, ws: () => sockets[sockets.length - 1] };
}

/** Connect, open, set a name and complete the handshake. */
async function onlineNet(extra) {
  const ctx = await makeNet(extra);
  ctx.net.setName('凯尔希');
  ctx.ws().open();
  const hello = ctx.ws().last('hello');
  ctx.ws().recv({ t: 'welcome', rid: hello.rid, playerId: 'p_1', token: 'tok-2', name: '凯尔希', serverNow: ctx.timers.now() });
  return ctx;
}

const quiet = async (fn) => {
  const w = console.warn;
  console.warn = () => {};
  try { return await fn(); } finally { console.warn = w; }
};

/** Answer the latest ping on a fake socket. */
function ws0Pong(sock) {
  const p = sock.last('ping');
  if (p) sock.recv({ t: 'pong', c: p.c, s: p.c });
}

describe('net.js', () => {
  test('backoffDelay grows, is capped and jittered', async () => {
    const { backoffDelay, BACKOFF } = await mod('net.js');
    const mid = () => 0.5;
    assert.equal(backoffDelay(0, mid), BACKOFF.base);
    assert.equal(backoffDelay(1, mid), BACKOFF.base * 2);
    assert.equal(backoffDelay(50, mid), BACKOFF.max);
    assert.ok(backoffDelay(3, () => 0) < backoffDelay(3, () => 0.999));
    assert.ok(backoffDelay(-5, mid) >= 100);
    assert.ok(backoffDelay(NaN, mid) >= 100);
  });

  test('errorText / NetError', async () => {
    const { errorText, NetError } = await mod('net.js');
    assert.equal(errorText('ROOM_FULL'), '房间已满');
    assert.equal(errorText('TIMEOUT'), '请求超时，请重试');
    assert.equal(errorText('WHATEVER', 'server says'), 'server says');
    const e = new NetError('NO_FUNDS');
    assert.ok(e instanceof Error);
    assert.equal(e.code, 'NO_FUNDS');
    assert.equal(e.message, '资金不足');
    assert.match(new NetError('BAD_MSG', 'x', 'version mismatch: server 2').message, /版本/);
  });

  test('defaultWsUrl', async () => {
    const { defaultWsUrl } = await mod('net.js');
    assert.equal(defaultWsUrl({ protocol: 'http:', host: 'a:3000' }), 'ws://a:3000/ws');
    assert.equal(defaultWsUrl({ protocol: 'https:', host: 'x.io' }), 'wss://x.io/ws');
  });

  test('connect without a name → connected + ping; setName → hello with token & version', async () => {
    const { PROTOCOL_VERSION } = await import(pathToFileURL(path.join(ROOT, 'shared/constants.js')).href);
    const { net, ws, statuses } = await makeNet();
    net.connect();
    assert.equal(net.status, 'connecting');
    ws().open();
    assert.equal(net.status, 'connected');
    assert.ok(ws().last('ping'), 'latency probe before hello');
    net.setName('  凯尔希  ');
    const hello = ws().last('hello');
    assert.deepEqual({ ...hello, rid: 0 }, { t: 'hello', rid: 0, name: '凯尔希', version: PROTOCOL_VERSION, delta: 1, token: 'tok-1' });
    assert.equal(net.status, 'handshaking');
    ws().recv({ t: 'welcome', rid: hello.rid, playerId: 'p_1', token: 't', name: '凯尔希', serverNow: Date.now() });
    assert.equal(net.status, 'online');
    assert.equal(net.playerId, 'p_1');
    assert.deepEqual(statuses.slice(0, 2), ['connecting', 'connected']);
    net.setName('凯尔希');
    assert.equal(ws().sent.filter((m) => m.t === 'hello').length, 1, 'same name: no second hello');
    net.setName('阿米娅');
    assert.equal(ws().last('hello').name, '阿米娅', 'rename re-sends hello on the live socket');
  });

  test('token longer than the protocol limit is not sent', async () => {
    const { net, ws } = await makeNet({ getToken: () => 'x'.repeat(65) });
    net.setName('A');
    ws().open();
    assert.equal(ws().last('hello').token, undefined);
  });

  test('request resolves on ok, rejects on error with ERR text', async () => {
    const { net, ws } = await onlineNet();
    const p1 = net.request('room.create', { mode: 'coop', difficulty: 'HARD' });
    const m1 = ws().last('room.create');
    assert.equal(m1.mode, 'coop');
    ws().recv({ t: 'ok', rid: m1.rid });
    assert.equal((await p1).t, 'ok');

    const p2 = net.request('room.join', { code: 'ABCD' });
    const m2 = ws().last('room.join');
    ws().recv({ t: 'error', rid: m2.rid, code: 'ROOM_NOT_FOUND', msg: '…' });
    await assert.rejects(p2, (e) => e.code === 'ROOM_NOT_FOUND' && e.message === '未找到该同盟密钥对应的房间');
    assert.equal(net.pendingCount, 0);
  });

  test('invalid request fails locally with BAD_MSG; hello via request is refused', async () => {
    const { net, ws } = await onlineNet();
    const before = ws().sent.length;
    await quiet(() => assert.rejects(net.request('room.create', { mode: 'pvp', difficulty: 'HARD' }), (e) => e.code === 'BAD_MSG'));
    await assert.rejects(net.request('hello', { name: 'x' }), (e) => e.code === 'BAD_MSG');
    await quiet(() => assert.rejects(net.request('nope', {}), (e) => e.code === 'BAD_MSG'));
    assert.equal(ws().sent.length, before, 'nothing sent');
  });

  test('request times out after 8 s', async () => {
    const { net, timers, ws } = await onlineNet();
    const p = net.request('room.leave', {});
    timers.advance(7999);
    assert.equal(net.pendingCount, 1);
    timers.advance(2);
    await assert.rejects(p, (e) => e.code === 'TIMEOUT');
    assert.equal(net.pendingCount, 0);
    const unhandled = [];
    net.on('unhandledError', (e) => unhandled.push(e.code));
    ws().recv({ t: 'error', rid: ws().last('room.leave').rid, code: 'NOT_IN_ROOM', msg: 'x' });
    assert.deepEqual(unhandled, [], 'late reply to a timed-out request is not reported twice');
  });

  test('requests before a session: OFFLINE when idle, queued while handshaking then flushed', async () => {
    const { net, ws } = await makeNet();
    await assert.rejects(net.request('room.leave', {}), (e) => e.code === 'OFFLINE');
    net.setName('A');
    const p = net.request('room.ready', { ready: true });
    ws().open();
    assert.equal(ws().last('room.ready'), undefined, 'not sent before welcome');
    ws().recv({ t: 'welcome', rid: ws().last('hello').rid, playerId: 'p', token: 't', name: 'A', serverNow: 1 });
    const sent = ws().last('room.ready');
    assert.ok(sent, 'flushed after welcome');
    ws().recv({ t: 'ok', rid: sent.rid });
    await p;
  });

  test('drop → pending rejects, reconnect with backoff, hello again', async () => {
    const { net, ws, sockets, timers } = await onlineNet();
    const p = net.request('room.leave', {});
    ws().drop();
    await assert.rejects(p, (e) => e.code === 'DISCONNECTED');
    assert.equal(net.status, 'reconnecting');
    assert.equal(net.attempt, 1);
    assert.equal(sockets.length, 1);
    timers.advance(499);
    assert.equal(sockets.length, 1);
    timers.advance(2);
    assert.equal(sockets.length, 2, 'reconnected after backoff');
    ws().open();
    assert.equal(ws().last('hello').name, '凯尔希');
    ws().drop();
    assert.equal(net.attempt, 2, 'attempt keeps growing until welcome');
    timers.advance(1001);
    ws().open();
    ws().recv({ t: 'welcome', rid: ws().last('hello').rid, playerId: 'p_1', token: 't', name: '凯尔希', serverNow: 1 });
    assert.equal(net.attempt, 0);
    assert.equal(net.status, 'online');
  });

  test('pong gives latency and clock offset', async () => {
    const { net, ws, timers } = await onlineNet();
    const clocks = [];
    net.on('clock', (c) => clocks.push(c));
    net.probe();
    const ping = ws().last('ping');
    timers.advance(40);
    ws().recv({ t: 'pong', c: ping.c, s: ping.c + 20 + 5000 });
    assert.equal(net.ping, 40);
    assert.equal(net.clockOffset, 5000);
    assert.ok(clocks.at(-1).synced);
    assert.ok(Math.abs(net.serverNow() - (timers.now() + 5000)) <= 1);
    ws().recv({ t: 'pong', c: 'garbage', s: 1 });
    ws().recv({ t: 'pong', c: timers.now() + 99999, s: 1 }); // negative rtt ignored
    assert.equal(net.ping, 40);
  });

  test('medianRtt averages the middle pair and never mutates its input', async () => {
    const { medianRtt } = await mod('net.js');
    assert.equal(medianRtt([40]), 40);
    assert.equal(medianRtt([120, 40, 60]), 60);
    assert.equal(medianRtt([120, 40, 60, 80]), 70);
    const samples = [90, 10, 50];
    assert.equal(medianRtt(samples), 50);
    assert.deepEqual(samples, [90, 10, 50], 'sorted copy, not in place');
  });

  test('the ping pill shows the median of recent pongs, so one spike does not move it', async () => {
    const { net, ws, timers } = await onlineNet();
    const pong = (rtt) => {
      net.probe();
      const p = ws().last('ping');
      timers.advance(rtt);
      ws().recv({ t: 'pong', c: p.c, s: p.c });
    };
    pong(40);
    pong(40);
    assert.equal(net.ping, 40);
    pong(120);                        // one bad sample…
    assert.equal(net.ping, 40, 'a lone spike is ignored while the window still holds good samples');
    pong(40);
    pong(40);
    assert.equal(net.ping, 40);
    for (let i = 0; i < 5; i++) pong(120); // …but a real shift wins once it fills the window
    assert.equal(net.ping, 120);
  });

  test('a reconnect starts the latency window over', async () => {
    const { net, ws, timers } = await onlineNet();
    for (let i = 0; i < 5; i++) {
      net.probe();
      const p = ws().last('ping');
      timers.advance(120);
      ws().recv({ t: 'pong', c: p.c, s: p.c });
    }
    assert.equal(net.ping, 120);
    net.reconnectNow('凯尔希');
    ws().open();
    const hello = ws().last('hello');
    ws().recv({ t: 'welcome', rid: hello.rid, playerId: 'p_1', token: 'tok-3', name: '凯尔希', serverNow: timers.now() });
    net.probe();
    const p = ws().last('ping');
    timers.advance(60);
    ws().recv({ t: 'pong', c: p.c, s: p.c });
    assert.equal(net.ping, 60, 'the old path\'s 120 ms samples do not dilute the new measurement');
  });

  test('silent socket is detected and replaced', async () => {
    const { net, sockets, timers } = await quiet(() => onlineNet());
    await quiet(async () => { timers.advance(20000); });
    assert.equal(sockets[0].closedWith, 4000);
    assert.equal(net.status, 'reconnecting');
  });

  test('throttled background timers (heartbeat ~1/min) do not look like a dead socket', async () => {
    const { timers, sockets, net, ws } = await (async () => {
      const t = fakeTimers();
      const throttled = { ...t, setInterval: (fn) => t.setInterval(fn, 60_000) }; // intensive throttling
      return onlineNet({ timers: throttled, now: t.now }).then((ctx) => ({ ...ctx, timers: t }));
    })();
    for (let i = 0; i < 5; i++) {
      const ping = ws().last('ping');
      timers.advance(30);
      ws().recv({ t: 'pong', c: ping.c, s: ping.c });   // server answers promptly
      timers.advance(60_000 - 30);                        // next (late) heartbeat
    }
    assert.equal(sockets.length, 1, 'no reconnect churn');
    assert.equal(net.status, 'online');
    // …but a socket that really stopped answering is still replaced (at the next late heartbeat).
    await quiet(async () => { timers.advance(130_000); });
    assert.equal(net.status, 'reconnecting');
  });

  test('server close 4001 (session replaced) stops auto-reconnect', async () => {
    const { net, ws, sockets, timers } = await onlineNet();
    const events = [];
    net.on('replaced', (e) => events.push(e.code));
    ws().drop(4001);
    assert.equal(net.status, 'closed');
    assert.deepEqual(events, ['REPLACED']);
    timers.advance(60000);
    assert.equal(sockets.length, 1, 'no reconnect');
    await assert.rejects(net.request('room.leave', {}), (e) => e.code === 'CLOSED');
    net.connect();
    assert.equal(sockets.length, 2, 'manual connect resumes');
  });

  test('server drops an idle pre-hello socket (4002): swapped quietly, no status flicker', async () => {
    const { net, sockets, timers, statuses } = await makeNet();
    net.connect();
    sockets[0].open();
    assert.equal(net.status, 'connected');
    for (let i = 0; i < 10; i++) { ws0Pong(sockets[0]); timers.advance(4000); } // idle on the title, server answers pings
    ws0Pong(sockets[0]);
    const before = statuses.length;
    sockets[0].drop(4002);
    assert.equal(sockets.length, 2, 'fresh socket opened at once');
    assert.equal(net.status, 'connected');
    sockets[1].open();
    assert.equal(net.status, 'connected');
    assert.deepEqual(statuses.slice(before), ['connected'], 'only the (unchanged) connected status is re-emitted');
    net.setName('A');
    assert.ok(sockets[1].last('hello'), 'hello goes out on the new socket');
    // a socket closed with 4002 right after opening is not swapped quietly (no tight loop)
    sockets[1].drop(4002);
    assert.equal(net.status, 'reconnecting');
  });

  test('hello error → connected, helloError, queued requests fail', async () => {
    const { net, ws } = await makeNet();
    const errs = [];
    net.on('helloError', (e) => errs.push(e));
    net.on('unhandledError', () => assert.fail('hello error must not be reported as unhandled'));
    net.setName('A');
    const p = net.request('room.leave', {});
    ws().open();
    ws().recv({ t: 'error', rid: ws().last('hello').rid, code: 'BAD_MSG', msg: 'x', detail: 'version mismatch: server 2' });
    assert.equal(net.status, 'connected');
    assert.equal(errs.length, 1);
    assert.match(errs[0].message, /版本/);
    await assert.rejects(p, (e) => e.code === 'OFFLINE');
  });

  test('pushes are emitted by type and "*"; unsolicited errors as unhandledError; junk ignored', async () => {
    const { net, ws } = await onlineNet();
    const got = [];
    net.on('room.state', (m) => got.push(m.code));
    const all = [];
    const off = net.on('*', (m) => all.push(m.t));
    const unhandled = [];
    net.on('unhandledError', (e) => unhandled.push(e.code));
    ws().recv({ t: 'room.state', code: 'WXYZ', seats: [] });
    ws().recv({ t: 'error', code: 'RATE', msg: 'r' });
    await quiet(async () => { ws().recv('not json'); });
    ws().recv('[1,2]');
    ws().recv({ nope: 1 });
    off();
    ws().recv({ t: 'm.toast', text: 'x' });
    assert.deepEqual(got, ['WXYZ']);
    assert.deepEqual(all, ['room.state', 'error']);
    assert.deepEqual(unhandled, ['RATE']);
  });

  test('a throwing listener does not break dispatch', async () => {
    const { net, ws } = await onlineNet();
    let ok = 0;
    const orig = console.error;
    console.error = () => {};
    try {
      net.on('m.public', () => { throw new Error('boom'); });
      net.on('m.public', () => { ok++; });
      ws().recv({ t: 'm.public', phase: 'PREP', serverNow: 1 });
    } finally { console.error = orig; }
    assert.equal(ok, 1);
  });

  test('send() is fire-and-forget and validated', async () => {
    const { net, ws } = await onlineNet();
    assert.equal(net.send('g.emote', { id: 'autochess_battle_happy' }), true);
    assert.deepEqual(ws().last('g.emote'), { t: 'g.emote', id: 'autochess_battle_happy' });
    await quiet(async () => assert.equal(net.send('g.emote', { id: 'nope' }), false));
    net.close();
    assert.equal(net.send('g.emote', { id: 'autochess_battle_happy' }), false);
    assert.equal(net.status, 'closed');
  });

  test('close() rejects queued requests and stops reconnecting', async () => {
    const { net, sockets, timers } = await makeNet();
    net.setName('A');
    const p = net.request('room.leave', {});
    net.close();
    await assert.rejects(p, (e) => e.code === 'CLOSED');
    timers.advance(60000);
    assert.equal(sockets.length, 1);
  });

  test('constructor failure schedules a retry instead of throwing', async () => {
    const { Net } = await mod('net.js');
    const timers = fakeTimers();
    let n = 0;
    class Boom { constructor() { n++; throw new Error('SecurityError'); } }
    const net = new Net({ url: 'ws://x/ws', WebSocket: Boom, timers, now: timers.now, random: () => 0.5 });
    await quiet(async () => { net.connect(); timers.advance(600); });
    assert.equal(n, 2);
    assert.equal(net.status, 'reconnecting');
    net.close();
  });
});

// ---- unit: identity ----------------------------------------------------------------------------------------

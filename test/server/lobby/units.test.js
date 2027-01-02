// Split from test/server/lobby/ (2026-12-12): units.

import { describe, test, assert, fs, os, path, delay, parseTrustProxy, loadData, lookup, getChess, getBond, getBand, getMode, getConfig, INDEXED_FILES, dataModule, Lobby, sanitizeName, TokenBucket, SessionRegistry, Network, clientAddress, normalizeIp, isLocalIp, limitKeyOf, OFFICIAL_ORIGIN, Match, ERR, ROOT } from './harness.js';

// ---------------------------------------------------------------------------------------------------
// Units: data loader, name sanitizer, token bucket, registry
// ---------------------------------------------------------------------------------------------------

describe('match stub (server/match/Match.js)', () => {
  const STATUSES = ['acting', 'ready', 'deciding', 'combat', 'done', 'helping', 'left', 'dead'];
  const mk = (over = {}) => {
    const out = { sent: [], bc: [], ended: [] };
    const m = new Match({
      roomCode: 'ABCD', mode: 'coop', difficulty: 'HARD', modeId: 'mode_multi_hard', seed: 7,
      seats: [
        { seat: 0, playerId: 'p_a', name: 'A', isBot: false, connected: true },
        { seat: 1, playerId: 'p_b', name: 'B', isBot: false, connected: true },
        { seat: 3, playerId: 'ai_1', name: 'AI', isBot: true, connected: true },
      ],
      data: { config: { modes: { mode_multi_hard: { lastRound: 14 } }, timers: { infoCheck: 0.08 } } },
      send: (id, msg) => { out.sent.push([id, msg]); return true; },
      broadcast: (msg) => out.bc.push(msg),
      onEnd: (summary) => out.ended.push([summary, out.bc.length]),
      ...over,
    });
    return { m, out };
  };

  test('m.public / m.private follow the DESIGN §8.2 / §8.3 shapes', () => {
    const { m, out } = mk();
    m.start();
    const pub = out.bc[0];
    assert.equal(pub.t, 'm.public');
    for (const k of ['phase', 'round', 'lastRound', 'deadline', 'serverNow', 'modeId', 'difficulty', 'stageId', 'factions', 'disabledBonds', 'bannedChess', 'bossId', 'players', 'fields']) {
      assert.ok(k in pub, `m.public.${k}`);
    }
    assert.equal(pub.phase, 'INFO_CHECK');
    assert.equal(pub.lastRound, 14);
    assert.ok(pub.deadline > pub.serverNow && pub.deadline - pub.serverNow <= 80);
    for (const p of pub.players) {
      for (const k of ['playerId', 'seat', 'name', 'isBot', 'connected', 'alive', 'lp', 'bandId', 'shopLevel', 'boardCount', 'ready', 'bonds', 'fieldId', 'status']) {
        assert.ok(k in p, `players[].${k}`);
      }
      assert.ok(STATUSES.includes(p.status), p.status);
      assert.ok(Array.isArray(p.bonds));
    }
    assert.equal(out.sent.length, 2, 'one m.private per human, none for bots');
    for (const [id, priv] of out.sent) {
      assert.equal(priv.t, 'm.private');
      assert.equal(priv.playerId, id);
      for (const k of ['seat', 'alive', 'lp', 'funds', 'bandId', 'ready', 'canReady', 'shop', 'hand', 'temp', 'board', 'deployCap', 'deployCount', 'bonds', 'effects', 'nextEnemies', 'stats']) {
        assert.ok(k in priv, `m.private.${k}`);
      }
      for (const k of ['level', 'maxLevel', 'upgradePrice', 'refreshPrice', 'freeRefreshes', 'frozen', 'slots', 'rewardOffer']) assert.ok(k in priv.shop, `shop.${k}`);
      assert.equal(priv.hand.length, 10);
      assert.equal(priv.temp.length, 5);
      assert.ok(Array.isArray(priv.bonds) && Array.isArray(priv.board) && Array.isArray(priv.effects));
    }
    m.dispose();
  });

  test('lastRound comes from config (fallback 9 for solo FUNNY, else 14)', () => {
    assert.equal(mk({ data: {}, mode: 'solo', difficulty: 'FUNNY', modeId: 'mode_single_funny' }).m.lastRound, 9);
    assert.equal(mk({ data: undefined }).m.lastRound, 14);
    assert.equal(mk({ data: { config: { modes: { mode_multi_hard: { lastRound: 11 } } } } }).m.lastRound, 11);
    const real = loadData(path.join(ROOT, 'data'), { log: { warn() {}, error() {} } });
    if (real.config?.modes) {
      assert.equal(mk({ data: real, mode: 'solo', difficulty: 'FUNNY', modeId: 'mode_single_funny' }).m.lastRound, 9);
      assert.equal(mk({ data: real }).m.lastRound, 14);
    }
  });

  test('INFO_CHECK deadline ends the stub once (m.result before onEnd); ready/leave also end it', async () => {
    const { m, out } = mk();
    m.start();
    assert.deepEqual(m.handle('p_a', { t: 'g.infoReady' }), { ok: true });
    assert.equal(out.ended.length, 0);
    await delay(200);
    assert.equal(out.ended.length, 1);
    assert.equal(out.ended[0][0].reason, 'timeout');
    assert.ok(out.bc.slice(0, out.ended[0][1]).some((x) => x.t === 'm.result'), 'm.result sent before onEnd');
    assert.deepEqual(m.handle('p_a', { t: 'g.infoReady' }), { error: ERR.WRONG_PHASE });
    m.dispose();
    m.dispose();

    const b = mk();
    b.m.start();
    b.m.handle('p_a', { t: 'g.infoReady' });
    b.m.onLeave('p_b');
    assert.equal(b.out.ended.length, 1);
    assert.equal(b.out.ended[0][0].reason, 'confirmed');
    b.m.dispose();
    await delay(150);
    assert.equal(b.out.ended.length, 1, 'no second onEnd from the cleared deadline timer');

    const c = mk();
    c.m.start();
    c.m.dispose();
    await delay(150);
    assert.equal(c.out.ended.length, 0, 'dispose clears the deadline timer');
    assert.deepEqual(c.m.handle('ai_1', { t: 'g.ready', ready: true }), { error: ERR.NOT_IN_ROOM });
    assert.throws(() => new Match({ seats: [] }), TypeError);
  });
});

describe('platform units', () => {
  test('loadData: reads *.json by basename, deep-freezes, tolerates missing/broken files', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-data-'));
    try {
      fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify({ modes: { a: { rounds: [1, 2] } } }));
      fs.writeFileSync(path.join(dir, 'chess.json'), JSON.stringify([{ id: 'x', stats: { hp: 1 } }]));
      fs.writeFileSync(path.join(dir, 'broken.json'), '{oops');
      fs.writeFileSync(path.join(dir, 'notes.txt'), 'ignored');
      const warnings = [];
      const errors = [];
      const data = loadData(dir, { log: { warn: (m) => warnings.push(m), error: (m) => errors.push(m) } });
      assert.deepEqual(Object.keys(data).sort(), ['chess', 'config']);
      assert.equal(data.config.modes.a.rounds[1], 2);
      assert.ok(Object.isFrozen(data));
      assert.ok(Object.isFrozen(data.config.modes.a.rounds));
      assert.ok(Object.isFrozen(data.chess[0].stats));
      assert.throws(() => { data.config.modes.a.rounds.push(3); }, TypeError);
      assert.throws(() => { data.chess[0].stats.hp = 9; }, TypeError);
      assert.equal(errors.length, 1);
      assert.match(errors[0], /broken\.json/);
      assert.ok(warnings.some((w) => /missing data files/.test(w) && /bonds\.json/.test(w)));
      const none = loadData(path.join(dir, 'does-not-exist'), { log: { warn() {}, error() {} } });
      assert.deepEqual(Object.keys(none), []);
      assert.ok(Object.isFrozen(none));
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test('data index getters: own-property lookups only, null for unknown ids / missing files', () => {
    const data = loadData('/nonexistent-dir', { log: { warn() {}, error() {} } });
    assert.equal(getChess('chess_char_1_01_a', data), null, 'missing file');
    const fake = Object.freeze({
      chess: { x_a: { chessId: 'x_a' }, n: 5 },
      bonds: [{ bondId: 'arr' }],
      config: { modes: { mode_multi_hard: { lastRound: 14 } } },
    });
    assert.deepEqual(getChess('x_a', fake), { chessId: 'x_a' });
    assert.equal(getChess('n', fake), null, 'non-object record');
    for (const bad of ['constructor', '__proto__', 'toString', 'hasOwnProperty', '', null, undefined, 5, {}]) {
      assert.equal(getChess(bad, fake), null, String(bad));
      assert.equal(getMode(bad, fake), null, String(bad));
    }
    assert.equal(getBond('0', fake), null, 'arrays are not id maps');
    assert.equal(lookup('constructor', 'x', fake), null);
    assert.equal(lookup('chess', 'x_a', null), null);
    assert.equal(getMode('mode_multi_hard', fake).lastRound, 14);
    assert.equal(getConfig({ config: [] }), null);
    for (const fn of Object.values(INDEXED_FILES)) assert.equal(typeof dataModule[fn], 'function', fn);

    // real generated data (when present): every record of every id-keyed file resolves to itself
    const real = loadData(path.join(ROOT, 'data'), { log: { warn() {}, error() {} } });
    let checked = 0;
    for (const [file, fn] of Object.entries(INDEXED_FILES)) {
      if (!real[file]) continue;
      for (const [id, rec] of Object.entries(real[file])) {
        assert.equal(dataModule[fn](id, real), rec, `${file}/${id}`);
        checked++;
      }
    }
    if (real.bands) assert.equal(getBand('band_bldsk', real)?.name, '华法琳');
    if (real.config) assert.equal(getMode('mode_single_funny', real)?.lastRound, 9);
    assert.ok(checked === 0 || checked > 500, `checked ${checked}`);
  });

  test('sanitizeName strips control / invisible characters and caps length', () => {
    assert.equal(sanitizeName('  Amiya  '), 'Amiya');
    assert.equal(sanitizeName('a\tb\nc'), 'a b c');
    assert.equal(sanitizeName(`x${String.fromCharCode(0x202e)}y${String.fromCharCode(0x200b)}z`), 'xyz');
    assert.equal(sanitizeName(String.fromCharCode(0xd800)), null);
    assert.equal(sanitizeName(''), null);
    assert.equal(sanitizeName(42), null);
    assert.equal([...sanitizeName('😀'.repeat(20))].length, 12);
  });

  test('TokenBucket refills continuously up to burst', () => {
    const b = new TokenBucket(40, 40, 0);
    let ok = 0;
    for (let i = 0; i < 100; i++) if (b.take(0)) ok++;
    assert.equal(ok, 40);
    assert.equal(b.take(10), false); // 10 ms → 0.4 token
    assert.equal(b.take(30), true); // 30 ms → 1.2 tokens
    assert.equal(b.take(100000), true);
    let burst = 0;
    for (let i = 0; i < 100; i++) if (b.take(100000)) burst++;
    assert.equal(burst, 39);
  });

  test('clientAddress: proxy headers only from local peers, IPv6 grouped by /64, local peers unlimited', () => {
    const req = (remoteAddress, headers = {}) => ({ socket: { remoteAddress }, headers });
    assert.equal(normalizeIp('::ffff:127.0.0.1'), '127.0.0.1');
    assert.equal(normalizeIp('::ffff:0102:0304'), '1.2.3.4');
    assert.equal(normalizeIp('[FE80::1%en0]'), 'fe80::1');
    assert.equal(normalizeIp('not-an-ip'), '');
    assert.equal(normalizeIp('203.0.113.4:5678'), '203.0.113.4');
    assert.equal(normalizeIp('[2001:db8::1]:443'), '2001:db8::1');
    for (const ip of ['127.0.0.1', '::1', '10.0.0.8', '172.16.4.4', '192.168.65.1', '100.100.1.1', 'fd12::1', 'fe80::2']) assert.equal(isLocalIp(ip), true, ip);
    for (const ip of ['8.8.8.8', '172.32.0.1', '2001:db8::1']) assert.equal(isLocalIp(ip), false, ip);
    assert.equal(limitKeyOf('2001:db8:1:2:3:4:5:6'), '2001:db8:1:2::/64');
    assert.equal(limitKeyOf('2001:db8:1:2::9'), '2001:db8:1:2::/64');
    assert.equal(limitKeyOf('203.0.113.1'), '203.0.113.1');

    // local reverse proxy (cloudflared): CF-Connecting-IP > X-Real-IP > rightmost X-Forwarded-For
    assert.deepEqual(clientAddress(req('::ffff:127.0.0.1', { 'x-forwarded-for': '6.6.6.6, 203.0.113.7' })), { ip: '203.0.113.7', key: '203.0.113.7' });
    assert.deepEqual(clientAddress(req('127.0.0.1', { 'cf-connecting-ip': '203.0.113.8', 'x-forwarded-for': '6.6.6.6' })), { ip: '203.0.113.8', key: '203.0.113.8' });
    assert.deepEqual(clientAddress(req('127.0.0.1', { 'x-real-ip': '2001:db8:a:b::5' })), { ip: '2001:db8:a:b::5', key: '2001:db8:a:b::/64' });
    // local peers without a proxy header and LAN clients forwarded by a LAN proxy are not limited
    assert.deepEqual(clientAddress(req('127.0.0.1')), { ip: '127.0.0.1', key: null });
    assert.deepEqual(clientAddress(req('192.168.1.20', { 'x-forwarded-for': '192.168.1.21' })), { ip: '192.168.1.21', key: null });
    // internet peers: headers are client-controlled → ignored unless trustProxy is true
    assert.deepEqual(clientAddress(req('198.51.100.3', { 'x-forwarded-for': '203.0.113.7' })), { ip: '198.51.100.3', key: '198.51.100.3' });
    assert.deepEqual(clientAddress(req('198.51.100.3', { 'x-forwarded-for': '203.0.113.7' }), true), { ip: '203.0.113.7', key: '203.0.113.7' });
    assert.deepEqual(clientAddress(req('127.0.0.1', { 'x-forwarded-for': '203.0.113.7' }), false), { ip: '127.0.0.1', key: null });
    assert.deepEqual(clientAddress(req('127.0.0.1', { 'x-forwarded-for': 'garbage' })), { ip: '127.0.0.1', key: null });
    assert.deepEqual(clientAddress(undefined), { ip: '?', key: null });
    assert.equal(parseTrustProxy('1'), true);
    assert.equal(parseTrustProxy('off'), false);
    assert.equal(parseTrustProxy(undefined), 'auto');
    assert.equal(parseTrustProxy('auto'), 'auto');
  });

  test('SessionRegistry: token lookup, expiry sweep, eviction', () => {
    let now = 1000;
    const reg = new SessionRegistry({ reconnectWindowMs: 100, maxSessions: 2, now: () => now });
    const a = reg.create('A');
    const b = reg.create('B');
    assert.equal(reg.byToken(a.token), a);
    assert.equal(reg.byToken('nope'), null);
    assert.equal(reg.byToken(undefined), null);
    a.connected = true; a.disconnectedAt = null;
    b.connected = false; b.disconnectedAt = now; b.roomCode = 'ABCD';
    assert.equal(reg.create('C'), null, 'full of active/roomed sessions');
    b.roomCode = null;
    const c = reg.create('C');
    assert.ok(c, 'evicted the idle session');
    assert.equal(reg.byId(b.playerId), null);
    c.connected = false; c.disconnectedAt = now;
    now += 101;
    assert.equal(reg.byToken(c.token), null, 'expired token no longer resumes');
    const swept = reg.sweep();
    assert.deepEqual(swept, [c]);
    assert.equal(reg.size, 1);
  });

  test('SessionRegistry: eviction keeps a session with a pending result while another idle session can go', () => {
    const now = 1000;
    const reg = new SessionRegistry({ reconnectWindowMs: 100, maxSessions: 2, now: () => now });
    const kept = reg.create('Kept');
    kept.connected = false; kept.disconnectedAt = now; kept.pendingResult = ['RES'];
    const idle = reg.create('Idle');
    idle.connected = false; idle.disconnectedAt = now;
    const fresh = reg.create('Fresh');
    assert.ok(fresh, 'the registry made room');
    assert.equal(reg.byId(kept.playerId), kept, 'the pending result survives');
    assert.equal(reg.byId(idle.playerId), null, 'the idle session was evicted instead');
    assert.equal(reg.size, 2);
  });

  test('SessionRegistry: a session may extend (never shorten) its own reconnect window', () => {
    let now = 1000;
    const reg = new SessionRegistry({ reconnectWindowMs: 100, now: () => now });
    const solo = reg.create('Solo');
    const coop = reg.create('Coop');
    const short = reg.create('Short');
    solo.resumeWindowMs = 5000;
    short.resumeWindowMs = 10;
    for (const s of [solo, coop, short]) { s.connected = false; s.disconnectedAt = now; }
    assert.equal(reg.windowOf(solo), 5000);
    assert.equal(reg.windowOf(coop), 100);
    assert.equal(reg.windowOf(short), 100, 'a shorter override is ignored');
    now += 101;
    assert.equal(reg.byToken(solo.token), solo, 'extended session still resumes');
    assert.equal(reg.byToken(short.token), null);
    assert.deepEqual(reg.sweep().map((s) => s.name).sort(), ['Coop', 'Short']);
    now += 5000;
    assert.deepEqual(reg.sweep(), [solo]);
    assert.equal(reg.size, 0);
  });
});

// The official-address reminder (docs/MATCHMAKING.md §28.1): a page opened somewhere other than the official origin
// gets ONE private plain `sys.notice` per new connection; localhost / loopback and the official origin stay quiet.
describe('official-address reminder', () => {
  function seat(registry, name, origin) {
    const s = registry.create(name);
    s.connected = true;
    s.ws = { readyState: 1, bufferedAmount: 0, sent: [], send(raw) { this.sent.push(JSON.parse(raw)); } };
    s.origin = origin;
    return s;
  }

  test('a foreign origin gets a private plain notice on each new connection', (t) => {
    const registry = new SessionRegistry({ now: () => 0 });
    const lobby = new Lobby({ registry, now: () => 1000 });
    t.after(() => lobby.shutdown());
    const s = seat(registry, 'Mirror', 'https://mirror.example');
    lobby.onHello(s, { resumed: false, repeat: false });
    assert.equal(s.ws.sent.length, 1);
    const frame = s.ws.sent[0];
    assert.equal(frame.t, 'sys.notice');
    assert.equal(frame.kind, 'plain');
    assert.match(frame.text, /mirror\.example/);
    assert.ok(frame.text.includes(OFFICIAL_ORIGIN), 'the reminder names the official address');
    lobby.onHello(s, { resumed: false, repeat: false });
    assert.equal(s.ws.sent.length, 2, 'a later entry reminds again');
    lobby.onHello(s, { resumed: true, repeat: true });
    assert.equal(s.ws.sent.length, 2, 'a repeated hello on the same socket does not nag');
  });

  test('the official origin, localhost and a missing Origin header are silent', (t) => {
    const registry = new SessionRegistry({ now: () => 0 });
    const lobby = new Lobby({ registry, now: () => 1000 });
    t.after(() => lobby.shutdown());
    const cases = [
      seat(registry, 'Official', OFFICIAL_ORIGIN),
      seat(registry, 'Local', 'http://127.0.0.1:3000'),
      seat(registry, 'LocalName', 'http://localhost:3000'),
      seat(registry, 'Unknown', null),
    ];
    for (const s of cases) lobby.onHello(s, { resumed: false, repeat: false });
    for (const s of cases) assert.equal(s.ws.sent.length, 0, `${s.name} stays quiet`);
  });

  test('a custom official origin is honoured', (t) => {
    const registry = new SessionRegistry({ now: () => 0 });
    const lobby = new Lobby({ registry, now: () => 1000, options: { officialOrigin: 'https://game.example' } });
    t.after(() => lobby.shutdown());
    const official = seat(registry, 'A', 'https://game.example');
    const other = seat(registry, 'B', 'https://old.example');
    lobby.onHello(official, { resumed: false, repeat: false });
    lobby.onHello(other, { resumed: false, repeat: false });
    assert.equal(official.ws.sent.length, 0);
    assert.equal(other.ws.sent.length, 1);
    assert.ok(other.ws.sent[0].text.includes('https://game.example'));
  });

  test('the WebSocket Origin header is kept on the session', () => {
    const registry = new SessionRegistry();
    const network = new Network({ registry, handler: { onMessage() {} } });
    const frames = [];
    const ws = {
      readyState: 1, bufferedAmount: 0, on() {}, close() {},
      send(raw) { frames.push(JSON.parse(raw)); },
    };
    network.handleConnection(ws, { headers: { origin: 'https://mirror.example' }, socket: { remoteAddress: '8.8.8.8' } });
    clearInterval(network.heartbeatTimer);
    clearInterval(network.sweepTimer);
    const conn = network.conns.get(ws);
    assert.equal(conn.origin, 'https://mirror.example');
    network.onHelloMsg(conn, { t: 'hello', name: 'Header' }, 0);
    assert.equal(conn.session.origin, 'https://mirror.example');
    assert.equal(frames[0].t, 'welcome');
  });
});

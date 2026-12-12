// Split from test/server/lobby/ (2026-12-12): heartbeat.

import { describe, test, assert, delay, startServer, TestClient, httpReq, createRoom } from './harness.js';

// ---------------------------------------------------------------------------------------------------
// Heartbeat, hello timeout, shutdown
// ---------------------------------------------------------------------------------------------------

describe('heartbeat and shutdown', () => {
  test('dead sockets are terminated by the heartbeat; silent sockets hit the hello timeout', async () => {
    const srv = await startServer({ port: 0, host: '127.0.0.1', quiet: true, heartbeatMs: 80, helloTimeoutMs: 150 });
    try {
      const url = `ws://127.0.0.1:${srv.port}/ws`;
      const deaf = await TestClient.connect(url, { wsOptions: { autoPong: false } });
      await deaf.hello('Deaf');
      const healthy = await TestClient.connect(url);
      await healthy.hello('Healthy');
      const info = await Promise.race([deaf.closed, delay(2000).then(() => null)]);
      assert.ok(info, 'deaf socket closed');
      assert.equal(info.code, 1006, 'terminated without a close frame');

      const silent = await TestClient.connect(url);
      const silentInfo = await Promise.race([silent.closed, delay(2000).then(() => null)]);
      assert.equal(silentInfo?.code, 4002);

      assert.ok(healthy.isOpen, 'healthy socket survives heartbeats');
      await healthy.close();
    } finally {
      await srv.close();
    }
  });

  test('close() notifies rooms (room.closed shutdown) and closes sockets with 1001', async () => {
    const srv = await startServer({ port: 0, host: '127.0.0.1', quiet: true });
    const c = await TestClient.connect(`ws://127.0.0.1:${srv.port}/ws`);
    const w = await c.hello('Last');
    c.id = w.playerId;
    await createRoom(c);
    await srv.close();
    const closed = await c.waitFor('room.closed');
    assert.equal(closed.reason, 'shutdown');
    const info = await c.closed;
    assert.equal(info.code, 1001);
    await assert.rejects(httpReq(srv.port, '/healthz'));
  });
});

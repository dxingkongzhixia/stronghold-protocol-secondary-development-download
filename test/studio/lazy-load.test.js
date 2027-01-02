// test/studio/lazy-load.test.js — the studio is imported on its first request (server/index.js createLazyStudio):
// the path test and the inactive answers are available without loading it, the module loads on demand, and the idle
// project files are no longer parsed for every server start.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../../server/index.js';

const quiet = { info() {}, warn() {}, error() {}, debug() {} };

test('the studio module is loaded on the first studio request, not at server start', async () => {
  const srv = await startServer({ port: 0, host: '127.0.0.1', quiet: true, assetIndex: false, log: quiet });
  try {
    assert.equal(srv.studio.handles('/studio/'), true, 'the synchronous path test works before loading');
    assert.equal(srv.studio.handles('/studio/api/state'), true);
    assert.equal(srv.studio.handles('/js/app.js'), false);
    assert.equal(srv.studio.loaded, false, 'starting the server does not load the studio');
    assert.equal(srv.studio.active, false);
    assert.equal(srv.studio.key, null);
    assert.equal(srv.studio.pageUrl('http://127.0.0.1'), null);

    const health = await fetch(`${srv.url}/healthz`);
    assert.equal(health.status, 200);
    assert.equal(srv.studio.loaded, false, 'an ordinary request does not load the studio');

    const page = await fetch(`${srv.url}/studio/`);
    assert.equal(page.status, 200);
    assert.match(await page.text(), /<html/i);
    assert.equal(srv.studio.loaded, true, 'the first studio request loads the studio');
    assert.equal(typeof srv.studio.key, 'string');
    assert.ok(srv.studio.key.length > 0, 'the loaded studio has its key');
  } finally {
    await srv.close();
  }
});

test('closing a server whose studio was never loaded is safe', async () => {
  const srv = await startServer({ port: 0, host: '127.0.0.1', quiet: true, assetIndex: false, log: quiet });
  assert.equal(srv.studio.loaded, false);
  await srv.close();
  await srv.close();
  assert.equal(srv.studio.loaded, false);
});

test('studio: false keeps the studio out of the server', async () => {
  const srv = await startServer({ port: 0, host: '127.0.0.1', quiet: true, assetIndex: false, log: quiet, studio: false });
  try {
    assert.equal(srv.studio, null);
    const page = await fetch(`${srv.url}/studio/`);
    assert.equal(page.status, 404);
  } finally {
    await srv.close();
  }
});

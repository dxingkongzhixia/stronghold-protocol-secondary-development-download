// Split from test/server/lobby/ (2026-12-12): static-http.

import { describe, test, before, after, assert, zlib, fs, os, path, randomBytes, startServer, parseRange, acceptsGzip, pickEncoding, TestClient, httpReq } from './harness.js';

// ---------------------------------------------------------------------------------------------------
// Static HTTP
// ---------------------------------------------------------------------------------------------------

describe('static http server', () => {
  let srv;
  let tmp;
  const js = `// app\n${'export const x = 1;\n'.repeat(200)}`;
  const mp3 = randomBytes(5000);
  const skel = Buffer.from('skel'.repeat(400));
  // over the 8 MB compression cache limit: compressed as a stream
  const big = `// big\n${Array.from({ length: 360000 }, (_, i) => `export const v${i} = ${i % 97};`).join('\n')}\n`;

  before(async () => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-static-'));
    const w = (rel, content) => {
      const p = path.join(tmp, rel);
      fs.mkdirSync(path.dirname(p), { recursive: true });
      fs.writeFileSync(p, content);
    };
    w('secret.txt', 'TOP-SECRET-CONTENT');
    w('public/index.html', '<!doctype html><title>t</title><p>hello</p>');
    w('public/js/app.js', js);
    w('public/js/tiny.mjs', 'export default 1;');
    w('public/css/a.css', 'body{color:red}'.repeat(60));
    w('public/assets/audio/bgm.mp3', mp3);
    w('public/assets/audio/bgm.ogg', randomBytes(64));
    w('public/assets/spine/x.skel', skel);
    w('public/assets/spine/x.atlas', 'x.png\nsize: 64,64\n'.repeat(40));
    w('public/assets/img/a.png', randomBytes(32));
    w('public/js/huge.js', big);
    w('public/assets/img/a.webp', randomBytes(32));
    w('public/fonts/f.woff2', randomBytes(32));
    w('public/fonts/f.ttf', randomBytes(32));
    w('public/fonts/f.otf', randomBytes(32));
    w('public/.hidden', 'hidden');
    w('public/sub/index.html', '<p>sub</p>');
    w('data/config.json', JSON.stringify({ hello: 'world', nested: { a: [1, 2] } }));
    w('shared/x.js', 'export const y = 2;');
    srv = await startServer({
      port: 0, host: '127.0.0.1', quiet: true,
      publicDir: path.join(tmp, 'public'), dataDir: path.join(tmp, 'data'), sharedDir: path.join(tmp, 'shared'),
      assetIndex: { delayMs: 0 },
    });
    // the content hashes of public/assets + public/fonts (the ETags of those files): ready before the first request
    await srv.assetIndex.whenReady();
  });

  after(async () => {
    await srv?.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  test('serves index.html at / with revalidation on every use', async () => {
    const r = await httpReq(srv.port, '/');
    assert.equal(r.status, 200);
    assert.match(r.headers['content-type'], /^text\/html/);
    assert.equal(r.headers['cache-control'], 'no-cache');
    assert.match(r.body.toString(), /hello/);
    assert.equal(r.headers['x-content-type-options'], 'nosniff');
    const sub = await httpReq(srv.port, '/sub/');
    assert.equal(sub.status, 200);
    assert.match(sub.body.toString(), /sub/);
    const redirect = await httpReq(srv.port, '/sub?x=1');
    assert.equal(redirect.status, 301);
    assert.equal(redirect.headers.location, '/sub/?x=1');
  });

  test('javascript: correct MIME, brotli when named, gzip when accepted, identity otherwise', async () => {
    const br = await httpReq(srv.port, '/js/app.js', { headers: { 'accept-encoding': 'gzip, deflate, br' } });
    assert.equal(br.status, 200);
    assert.equal(br.headers['content-type'], 'text/javascript; charset=utf-8');
    assert.equal(br.headers['content-encoding'], 'br', 'a browser on an HTTPS page (or localhost) names br');
    assert.equal(br.headers.vary, 'Accept-Encoding');
    assert.equal(Number(br.headers['content-length']), br.body.length);
    assert.equal(zlib.brotliDecompressSync(br.body).toString(), js);
    const gz = await httpReq(srv.port, '/js/app.js', { headers: { 'accept-encoding': 'gzip, deflate' } });
    assert.equal(gz.headers['content-encoding'], 'gzip', 'a LAN http:// page: gzip');
    assert.equal(zlib.gunzipSync(gz.body).toString(), js);
    // cached second responses are identical
    assert.deepEqual((await httpReq(srv.port, '/js/app.js', { headers: { 'accept-encoding': 'gzip' } })).body, gz.body);
    assert.deepEqual((await httpReq(srv.port, '/js/app.js', { headers: { 'accept-encoding': 'br' } })).body, br.body);

    const plain = await httpReq(srv.port, '/js/app.js');
    assert.equal(plain.headers['content-encoding'], undefined);
    assert.equal(plain.body.toString(), js);
    const refused = await httpReq(srv.port, '/js/app.js', { headers: { 'accept-encoding': 'gzip;q=0, identity' } });
    assert.equal(refused.headers['content-encoding'], undefined);

    const mjs = await httpReq(srv.port, '/js/tiny.mjs');
    assert.equal(mjs.headers['content-type'], 'text/javascript; charset=utf-8');
  });

  test('MIME types for every asset kind; .skel/.atlas gzip, media not', async () => {
    const cases = [
      ['/css/a.css', 'text/css; charset=utf-8', true],
      ['/data/config.json', 'application/json; charset=utf-8', false],
      ['/assets/img/a.png', 'image/png', false],
      ['/assets/img/a.webp', 'image/webp', false],
      ['/assets/audio/bgm.mp3', 'audio/mpeg', false],
      ['/assets/audio/bgm.ogg', 'audio/ogg', false],
      ['/fonts/f.woff2', 'font/woff2', false],
      ['/fonts/f.ttf', 'font/ttf', false],
      ['/fonts/f.otf', 'font/otf', false],
      ['/assets/spine/x.skel', 'application/octet-stream', true],
      ['/assets/spine/x.atlas', 'text/plain; charset=utf-8', true],
      ['/shared/x.js', 'text/javascript; charset=utf-8', false],
    ];
    for (const [p, type, gzipped] of cases) {
      const r = await httpReq(srv.port, p, { headers: { 'accept-encoding': 'gzip' } });
      assert.equal(r.status, 200, p);
      assert.equal(r.headers['content-type'], type, p);
      assert.equal(r.headers['content-encoding'] === 'gzip', gzipped, `${p} gzip=${r.headers['content-encoding']}`);
    }
    const skelGz = await httpReq(srv.port, '/assets/spine/x.skel', { headers: { 'accept-encoding': 'gzip' } });
    assert.deepEqual(zlib.gunzipSync(skelGz.body), skel);
    const skelBr = await httpReq(srv.port, '/assets/spine/x.skel', { headers: { 'accept-encoding': 'gzip, br' } });
    assert.equal(skelBr.headers['content-encoding'], 'br');
    assert.deepEqual(zlib.brotliDecompressSync(skelBr.body), skel);
    // media is never compressed, whatever the client names
    assert.equal((await httpReq(srv.port, '/assets/audio/bgm.mp3', { headers: { 'accept-encoding': 'br, gzip' } })).headers['content-encoding'], undefined);
    assert.equal((await httpReq(srv.port, '/assets/img/a.png', { headers: { 'accept-encoding': 'br' } })).headers['content-encoding'], undefined);
  });

  test('a file over the compression cache limit is compressed as a stream (brotli and gzip); HEAD sends no body', async () => {
    const br = await httpReq(srv.port, '/js/huge.js', { headers: { 'accept-encoding': 'br' } });
    assert.equal(br.headers['content-encoding'], 'br');
    assert.equal(br.headers['content-length'], undefined, 'streamed: no length up front');
    assert.equal(zlib.brotliDecompressSync(br.body).toString(), big);
    assert.ok(br.body.length < big.length / 4);
    const gz = await httpReq(srv.port, '/js/huge.js', { headers: { 'accept-encoding': 'gzip' } });
    assert.equal(gz.headers['content-encoding'], 'gzip');
    assert.equal(zlib.gunzipSync(gz.body).toString(), big);
    const head = await httpReq(srv.port, '/js/huge.js', { method: 'HEAD', headers: { 'accept-encoding': 'br' } });
    assert.equal(head.status, 200);
    assert.equal(head.body.length, 0);
    assert.equal(head.headers['content-encoding'], 'br');
  });

  test('ETag / Last-Modified revalidation and Cache-Control policy', async () => {
    const first = await httpReq(srv.port, '/js/app.js');
    const { etag } = first.headers;
    assert.match(etag, /^"[0-9a-f]+-[0-9a-f]+"$/);
    assert.ok(first.headers['last-modified']);
    assert.equal(first.headers['cache-control'], 'no-cache');
    const revalidated = await httpReq(srv.port, '/js/app.js', { headers: { 'if-none-match': etag } });
    assert.equal(revalidated.status, 304);
    assert.equal(revalidated.body.length, 0);
    const weak = await httpReq(srv.port, '/js/app.js', { headers: { 'if-none-match': `"nope", W/${etag}` } });
    assert.equal(weak.status, 304);
    const ims = await httpReq(srv.port, '/js/app.js', { headers: { 'if-modified-since': first.headers['last-modified'] } });
    assert.equal(ims.status, 304);
    const stale = await httpReq(srv.port, '/js/app.js', { headers: { 'if-none-match': '"other"' } });
    assert.equal(stale.status, 200);
    const gzEtag = (await httpReq(srv.port, '/js/app.js', { headers: { 'accept-encoding': 'gzip' } })).headers.etag;
    assert.notEqual(gzEtag, etag, 'gzip variant has its own ETag');
    const brEtag = (await httpReq(srv.port, '/js/app.js', { headers: { 'accept-encoding': 'br' } })).headers.etag;
    assert.equal(brEtag, etag.replace(/"$/, '-br"'), 'so has the brotli variant');
    assert.equal((await httpReq(srv.port, '/js/app.js', { headers: { 'accept-encoding': 'br', 'if-none-match': brEtag } })).status, 304);
    assert.equal((await httpReq(srv.port, '/js/app.js', { headers: { 'accept-encoding': 'gzip', 'if-none-match': brEtag } })).status, 200, 'not the gzip variant');

    // unversioned art/fonts/vendor: cached for a day (files can be rewritten in place by the asset tools); the art and
    // fonts carry their content hash as ETag (server/http/assetIndex.js), so a rewrite with the same bytes is a 304
    const asset = await httpReq(srv.port, '/assets/img/a.png');
    assert.equal(asset.headers['cache-control'], 'public, max-age=86400');
    assert.match(asset.headers.etag, /^"[0-9a-f]{16}"$/);
    const font = await httpReq(srv.port, '/fonts/f.woff2');
    assert.equal(font.headers['cache-control'], 'public, max-age=86400');
    const assetV = await httpReq(srv.port, '/assets/img/a.png?v=abc');
    assert.match(assetV.headers['cache-control'], /immutable/);
    const assetRoot = await httpReq(srv.port, '/assets');
    assert.equal(assetRoot.status, 301, 'directory redirect, not cached content');
    const versioned = await httpReq(srv.port, '/js/app.js?v=123');
    assert.equal(versioned.headers['cache-control'], 'no-cache', 'a ?v= query does not make the app shell immutable');
    const html = await httpReq(srv.port, '/index.html?v=1');
    assert.equal(html.headers['cache-control'], 'no-cache');

    // CSS and HTML use the same revalidate-every-time policy as JS: a matching ETag costs a 304, no body.
    const css = await httpReq(srv.port, '/css/a.css');
    assert.equal(css.headers['cache-control'], 'no-cache');
    const css304 = await httpReq(srv.port, '/css/a.css', { headers: { 'if-none-match': css.headers.etag } });
    assert.equal(css304.status, 304);
    assert.equal(css304.body.length, 0);
    const htmlFirst = await httpReq(srv.port, '/index.html');
    assert.equal(htmlFirst.headers['cache-control'], 'no-cache');
    const html304 = await httpReq(srv.port, '/index.html', { headers: { 'if-none-match': htmlFirst.headers.etag } });
    assert.equal(html304.status, 304);
    assert.equal(html304.body.length, 0);
  });

  test('byte ranges for audio (206 / 416 / If-Range)', async () => {
    const full = await httpReq(srv.port, '/assets/audio/bgm.mp3');
    assert.equal(full.headers['accept-ranges'], 'bytes');
    assert.deepEqual(full.body, mp3);

    const head = await httpReq(srv.port, '/assets/audio/bgm.mp3', { headers: { range: 'bytes=0-9' } });
    assert.equal(head.status, 206);
    assert.equal(head.headers['content-range'], `bytes 0-9/${mp3.length}`);
    assert.equal(Number(head.headers['content-length']), 10);
    assert.deepEqual(head.body, mp3.subarray(0, 10));

    const open = await httpReq(srv.port, '/assets/audio/bgm.mp3', { headers: { range: 'bytes=4990-' } });
    assert.equal(open.status, 206);
    assert.deepEqual(open.body, mp3.subarray(4990));

    const suffix = await httpReq(srv.port, '/assets/audio/bgm.mp3', { headers: { range: 'bytes=-100' } });
    assert.equal(suffix.status, 206);
    assert.deepEqual(suffix.body, mp3.subarray(mp3.length - 100));

    const clamp = await httpReq(srv.port, '/assets/audio/bgm.mp3', { headers: { range: 'bytes=4000-999999' } });
    assert.equal(clamp.headers['content-range'], `bytes 4000-4999/${mp3.length}`);

    const bad = await httpReq(srv.port, '/assets/audio/bgm.mp3', { headers: { range: 'bytes=9000-9100' } });
    assert.equal(bad.status, 416);
    assert.equal(bad.headers['content-range'], `bytes */${mp3.length}`);

    const multi = await httpReq(srv.port, '/assets/audio/bgm.mp3', { headers: { range: 'bytes=0-1,5-6' } });
    assert.equal(multi.status, 200, 'multi-range falls back to the full body');

    const ifRangeOk = await httpReq(srv.port, '/assets/audio/bgm.mp3', { headers: { range: 'bytes=0-1', 'if-range': full.headers.etag } });
    assert.equal(ifRangeOk.status, 206);
    const ifRangeStale = await httpReq(srv.port, '/assets/audio/bgm.mp3', { headers: { range: 'bytes=0-1', 'if-range': '"stale"' } });
    assert.equal(ifRangeStale.status, 200);

    const textRange = await httpReq(srv.port, '/js/app.js', { headers: { range: 'bytes=0-1', 'accept-encoding': 'gzip' } });
    assert.equal(textRange.status, 206, 'ranges are served identity-encoded');
    assert.equal(textRange.headers['content-encoding'], undefined);
    assert.equal(textRange.body.toString(), js.slice(0, 2));

    // RFC 9110 §14.2: Range is defined for GET only — a HEAD keeps the full representation's status, length, encoding
    // and ETag (PR #649). It also no longer forces the identity encoding.
    const headFull = await httpReq(srv.port, '/assets/audio/bgm.mp3', { method: 'HEAD' });
    const headWithRange = await httpReq(srv.port, '/assets/audio/bgm.mp3', { method: 'HEAD', headers: { range: 'bytes=0-9' } });
    assert.equal(headWithRange.status, 200, 'HEAD ignores Range');
    assert.equal(headWithRange.headers['content-range'], undefined);
    assert.equal(headWithRange.headers['accept-ranges'], 'bytes');
    assert.equal(headWithRange.headers['content-length'], headFull.headers['content-length']);
    assert.equal(headWithRange.headers.etag, headFull.headers.etag);
    const headJs = await httpReq(srv.port, '/js/app.js', { method: 'HEAD', headers: { 'accept-encoding': 'gzip' } });
    const headJsRange = await httpReq(srv.port, '/js/app.js', { method: 'HEAD', headers: { range: 'bytes=0-1', 'accept-encoding': 'gzip' } });
    assert.equal(headJsRange.status, 200, 'HEAD ignores Range for encoding selection too');
    assert.equal(headJsRange.headers['content-encoding'], headJs.headers['content-encoding'], 'same encoding as a plain HEAD');
    assert.equal(headJsRange.headers['content-length'], headJs.headers['content-length']);
  });

  test('extension-less /media audio route (download managers sniff .mp3 URLs)', async () => {
    const direct = await httpReq(srv.port, '/assets/audio/bgm.mp3');
    const media = await httpReq(srv.port, '/media/bgm');
    assert.equal(media.status, 200);
    assert.equal(media.headers['content-type'], 'audio/mpeg', 'resolved from the real .mp3 on disk');
    assert.equal(media.headers['accept-ranges'], 'bytes');
    assert.deepEqual(media.body, mp3, 'same bytes as the direct URL');
    assert.equal(media.headers['cache-control'], direct.headers['cache-control'], 'same 1-day policy as /assets/…');
    assert.equal(media.headers.etag, direct.headers.etag, 'ETag is the file validator, not the URL');

    const range = await httpReq(srv.port, '/media/bgm', { headers: { range: 'bytes=0-9' } });
    assert.equal(range.status, 206);
    assert.equal(range.headers['content-range'], `bytes 0-9/${mp3.length}`);
    assert.deepEqual(range.body, mp3.subarray(0, 10));
    const head = await httpReq(srv.port, '/media/bgm', { method: 'HEAD' });
    assert.equal(head.status, 200);
    assert.equal(head.body.length, 0);

    // The extension may still be given, and the other audio extension resolves too.
    assert.equal((await httpReq(srv.port, '/media/bgm.mp3')).status, 200);
    const ogg = await httpReq(srv.port, '/media/bgm.ogg');
    assert.equal(ogg.status, 200);
    assert.equal(ogg.headers['content-type'], 'audio/ogg');
    assert.equal(ogg.body.length, 64);

    // …and it only ever reaches public/assets/audio.
    for (const p of ['/media/nope', '/media/bgm/', '/media/', '/media/.hidden', '/media/bgm.mp3/nope', '/media/js/app']) {
      const r = await httpReq(srv.port, p);
      assert.equal(r.status, 404, `${p} → 404`);
      assert.doesNotMatch(r.body.toString(), /TOP-SECRET-CONTENT/, `${p} must not leak files outside public/assets/audio`);
    }
    for (const p of ['/media/..%2f..%2fsecret.txt', '/media/bgm/../..%2f..%2fsecret.txt']) {
      const r = await httpReq(srv.port, p);
      assert.equal(r.status, 403, `${p} → 403 (same as the rest of the server)`);
      assert.doesNotMatch(r.body.toString(), /TOP-SECRET-CONTENT/);
    }
  });

  test('path traversal and dotfiles are blocked', async () => {
    const attempts = [
      '/../secret.txt', '/%2e%2e/secret.txt', '/..%2fsecret.txt', '/%2e%2e%2fsecret.txt', '/data/../../secret.txt',
      '/shared/..%2f..%2fsecret.txt', '/%2e%2e%5csecret.txt', '/assets/../../secret.txt', '/..', '/./../secret.txt',
      '/%252e%252e/secret.txt', '/.hidden', '/%2ehidden', '/data/%00config.json', '/%E0%A4%A', '//secret.txt',
    ];
    for (const p of attempts) {
      const r = await httpReq(srv.port, p);
      assert.ok([400, 403, 404].includes(r.status), `${p} → ${r.status}`);
      assert.ok(!r.body.toString().includes('TOP-SECRET'), `${p} leaked`);
      assert.ok(!r.body.toString().includes('hidden</'), `${p} leaked dotfile`);
    }
  });

  test('404 page, HEAD, 405, bare mount redirect, healthz', async () => {
    const nf = await httpReq(srv.port, '/nope.js');
    assert.equal(nf.status, 404);
    assert.match(nf.headers['content-type'], /^text\/html/);
    assert.match(nf.body.toString(), /404/);
    const nfData = await httpReq(srv.port, '/data/missing.json');
    assert.equal(nfData.status, 404);

    const head = await httpReq(srv.port, '/js/app.js', { method: 'HEAD', headers: { 'accept-encoding': 'gzip' } });
    assert.equal(head.status, 200);
    assert.equal(head.body.length, 0);
    assert.ok(Number(head.headers['content-length']) > 0);

    const post = await httpReq(srv.port, '/', { method: 'POST' });
    assert.equal(post.status, 405);
    assert.equal(post.headers.allow, 'GET, HEAD');

    const bare = await httpReq(srv.port, '/data');
    assert.equal(bare.status, 301);
    assert.equal(bare.headers.location, '/data/');
    const fileAsDir = await httpReq(srv.port, '/js/app.js/');
    assert.equal(fileAsDir.status, 404);
    const indexAsDir = await httpReq(srv.port, '/index.html/');
    assert.equal(indexAsDir.status, 404);
    const dirNoIndex = await httpReq(srv.port, '/data/');
    assert.equal(dirNoIndex.status, 404, 'no directory listings');

    const health = await httpReq(srv.port, '/healthz');
    assert.equal(health.status, 200);
    const h = JSON.parse(health.body.toString());
    assert.equal(h.ok, true);
    assert.equal(typeof h.rooms, 'number');
    assert.equal(health.headers['cache-control'], 'no-store');
  });

  test('WebSocket upgrade only on /ws', async () => {
    await assert.rejects(TestClient.connect(`ws://127.0.0.1:${srv.port}/other`));
    const ok = await TestClient.connect(`ws://127.0.0.1:${srv.port}/ws?x=1`);
    await ok.close();
  });

  test('range / accept-encoding parsers', () => {
    assert.deepEqual(parseRange('bytes=0-0', 10), { start: 0, end: 0 });
    assert.deepEqual(parseRange('bytes=-3', 10), { start: 7, end: 9 });
    assert.deepEqual(parseRange('bytes=-30', 10), { start: 0, end: 9 });
    assert.equal(parseRange('bytes=-0', 10), 'unsatisfiable');
    assert.equal(parseRange('bytes=10-', 10), 'unsatisfiable');
    assert.equal(parseRange('bytes=0-', 0), 'unsatisfiable');
    assert.equal(parseRange('bytes=5-2', 10), null);
    assert.equal(parseRange('items=0-1', 10), null);
    assert.equal(parseRange('bytes=-', 10), null);
    assert.equal(acceptsGzip('gzip'), true);
    assert.equal(acceptsGzip('deflate, gzip;q=0.5'), true);
    assert.equal(acceptsGzip('gzip;q=0'), false);
    assert.equal(acceptsGzip('*'), true);
    assert.equal(acceptsGzip('*;q=0'), false);
    assert.equal(acceptsGzip('br'), false);
    assert.equal(acceptsGzip(undefined), false);
    // brotli when named at least as high as gzip; `*` alone never picks it
    assert.equal(pickEncoding('gzip, deflate, br, zstd'), 'br');
    assert.equal(pickEncoding('gzip, deflate'), 'gzip');
    assert.equal(pickEncoding('br;q=0, gzip'), 'gzip');
    assert.equal(pickEncoding('br;q=0.5, gzip'), 'gzip');
    assert.equal(pickEncoding('gzip;q=0.5, br'), 'br');
    assert.equal(pickEncoding('br'), 'br');
    assert.equal(pickEncoding('*'), 'gzip');
    assert.equal(pickEncoding('*;q=0'), null);
    assert.equal(pickEncoding('identity'), null);
    assert.equal(pickEncoding(undefined), null);
  });
});

describe('static http server (real repository roots)', () => {
  let srv;
  before(async () => { srv = await startServer({ port: 0, host: '127.0.0.1', quiet: true }); });
  after(async () => { await srv?.close(); });

  test('serves shared/ ESM and never exposes server code or package.json', async () => {
    for (const p of ['/shared/constants.js', '/shared/protocol.js']) {
      const r = await httpReq(srv.port, p);
      assert.equal(r.status, 200, p);
      assert.equal(r.headers['content-type'], 'text/javascript; charset=utf-8');
    }
    for (const p of ['/../package.json', '/%2e%2e/package.json', '/shared/../package.json', '/server/index.js', '/node_modules/ws/package.json', '/package.json']) {
      const r = await httpReq(srv.port, p);
      assert.ok([400, 403, 404].includes(r.status), `${p} → ${r.status}`);
      assert.ok(!r.body.toString().includes('"dependencies"'), `${p} leaked package.json`);
    }
  });
});

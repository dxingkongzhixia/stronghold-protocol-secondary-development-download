// The AlphaArk placement bundle and generator module served to the host's browser (docs/BOT-STRATEGIES.md,
// "Placement on the host"): server/http/static.js serves /alphaark/gen/genrs.js (the browser-safe generator, never the
// Node worker or its client) and, when a bundle is configured, the one .genrs file at /alphaark/placement.genrs with a
// size-mtime tag in its ETag. Nothing is served without a configured bundle.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startServer } from '../../server/index.js';
import { alphaArkModelBundles } from '../../server/match/botAlphaArk.js';

const quiet = { info() {}, warn() {}, error() {}, debug() {} };
const modelBundles = alphaArkModelBundles();
const modelBundle = modelBundles.act2autochess || Object.values(modelBundles)[0] || null;
const modelWhy = modelBundle ? false : 'aligned AlphaArk model weights are not installed';

test('the browser-safe placement generator is served; the Node worker files and an unconfigured bundle are not', async () => {
  const srv = await startServer({ port: 0, host: '127.0.0.1', quiet: true, assetIndex: false, log: quiet, genrsBundle: '' });
  try {
    const js = await fetch(`${srv.url}/alphaark/gen/genrs.js`);
    assert.equal(js.status, 200);
    assert.match(js.headers.get('content-type') || '', /javascript/);
    const body = await js.text();
    assert.match(body, /export class GenRs/);
    assert.match(body, /process\.getBuiltinModule\('node:fs'\)/, 'a path is read lazily, only in Node');
    assert.doesNotMatch(body, /^\s*import\s[^\n]*from\s*['"]node:/m, 'no static Node import: it loads in a browser Worker');
    assert.equal((await fetch(`${srv.url}/alphaark/gen/worker.js`)).status, 404, 'the Node worker stays private');
    assert.equal((await fetch(`${srv.url}/alphaark/gen/genClient.js`)).status, 404, 'its Node client stays private');
    assert.equal((await fetch(`${srv.url}/alphaark/placement.genrs`)).status, 404, 'no bundle configured, nothing served');
    assert.equal((await fetch(`${srv.url}/alphaark/gen/`)).status, 404, 'no directory listing');
  } finally {
    await srv.close();
  }
});

test('a configured bundle is served byte-for-byte at its stable URL, with a cache tag and conditional GET', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-genrs-'));
  const file = path.join(dir, 'placement.genrs');
  const bytes = Buffer.from('SHGENRS1-fake-bundle-bytes');
  fs.writeFileSync(file, bytes);
  const srv = await startServer({ port: 0, host: '127.0.0.1', quiet: true, assetIndex: false, log: quiet, genrsBundle: file });
  try {
    const res = await fetch(`${srv.url}/alphaark/placement.genrs`);
    assert.equal(res.status, 200);
    assert.deepEqual(Buffer.from(await res.arrayBuffer()), bytes);
    const etag = res.headers.get('etag');
    assert.ok(etag && etag.length > 2, 'the bundle carries an ETag with the tag');
    assert.match(res.headers.get('cache-control') || '', /immutable/);
    const again = await fetch(`${srv.url}/alphaark/placement.genrs`, { headers: { 'if-none-match': etag } });
    assert.equal(again.status, 304, 'a cached copy revalidates to 304');
    // the generator is served next to the bundle
    assert.equal((await fetch(`${srv.url}/alphaark/gen/genrs.js`)).status, 200);
  } finally {
    await srv.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('the browser-safe attention module is served under /alphaark/econ/ with no static Node import', async () => {
  const srv = await startServer({ port: 0, host: '127.0.0.1', quiet: true, assetIndex: false, log: quiet, genrsBundle: '' });
  try {
    const res = await fetch(`${srv.url}/alphaark/econ/full/attn/attn.mjs`);
    assert.equal(res.status, 200);
    const body = await res.text();
    assert.match(body, /export function forward\(/);
    assert.match(body, /export function buildAttn\(/);
    assert.doesNotMatch(body, /^\s*import\s[^\n]*from\s*['"]node:/m, 'the forward pass loads in a browser Worker');
    assert.equal((await fetch(`${srv.url}/alphaark/econ/version.mjs`)).status, 200, 'the econ modules are plain ES modules');
    assert.equal((await fetch(`${srv.url}/alphaark/econ/full/diy_pool.json`)).status, 404, 'only .mjs is served there');
  } finally {
    await srv.close();
  }
});

test('installed AlphaArk attention nets are served as immutable weights and spec under /alphaark/model/', { skip: modelWhy }, async () => {
  const srv = await startServer({ port: 0, host: '127.0.0.1', quiet: true, assetIndex: false, log: quiet, genrsBundle: '' });
  try {
    const res = await fetch(`${srv.url}${modelBundle.url}`);
    assert.equal(res.status, 200);
    assert.deepEqual(Buffer.from(await res.arrayBuffer()), fs.readFileSync(modelBundle.path));
    const etag = res.headers.get('etag');
    assert.match(res.headers.get('cache-control') || '', /immutable/);
    assert.equal((await fetch(`${srv.url}${modelBundle.url}`, { headers: { 'if-none-match': etag } })).status, 304);
    const spec = await fetch(`${srv.url}${modelBundle.jsonUrl}`);
    assert.equal(spec.status, 200);
    assert.equal((await spec.json()).kind, 'attn');
    assert.equal((await fetch(`${srv.url}/alphaark/model/other.bin`)).status, 404);
  } finally {
    await srv.close();
  }
});

// test/keel/meta-integrity.test.js — the match host must run the meta code the parent scanned, not a fresh disk read.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadKeelPlugin, metaHashOf } from '../../server/keel/room-source.js';
import { wireOptions } from '../../server/match/host/proxy.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const POLICY = path.join(ROOT, 'plugins/_template/keel-policy');
const SCRIPT = path.join(ROOT, 'plugins/_template/keel-script');

test('the native meta hash and wire payload bind the host to the scanned policy source', async (t) => {
  const plugin = await loadKeelPlugin(POLICY, { code: 'meta' });
  assert.equal(plugin.modules.length, 1, 'the direct loader imports the policy module');
  const hash = metaHashOf(plugin);
  assert.match(hash, /^[0-9a-f]{64}$/);

  const wire = wireOptions({ keel: { plugins: [plugin] } });
  const sent = wire.keel.plugins[0];
  assert.equal(sent.metaHash, hash);
  assert.equal(sent.native.sources['policy/index.js'], fs.readFileSync(path.join(POLICY, 'policy/index.js'), 'utf8'));

  const fromWire = await loadKeelPlugin(POLICY, {
    code: 'meta', executeV2: false, moduleSources: sent.native.sources,
  });
  assert.equal(fromWire.modules.length, 1, 'the host loads the parent source');
  assert.equal(metaHashOf(fromWire), hash);

  // The host's SES loader is a `moduleLoad` callback: it receives a relative entry and returns the default object.
  const sesLoaded = await loadKeelPlugin(POLICY, {
    code: 'meta', moduleSources: sent.native.sources,
    moduleLoad: async (rel) => ({ default: { hooks: { 'policy.decide'() { return rel; } } } }),
  });
  assert.equal(sesLoaded.modules[0].code.hooks['policy.decide']('policy/index.js'), 'policy/index.js');

  // A changed file after the scan has a different hash: the host refuses it (the source it runs is still the sent one).
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'keel-meta-changed-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  fs.cpSync(POLICY, path.join(tmp, 'keel-policy'), { recursive: true });
  fs.appendFileSync(path.join(tmp, 'keel-policy/policy/index.js'), '\n// changed after the scan\n');
  const changed = await loadKeelPlugin(path.join(tmp, 'keel-policy'), { code: 'meta' });
  assert.notEqual(metaHashOf(changed), hash);
});

test('the v2 script descriptor travels with the room and carries no setup function', async () => {
  const plugin = await loadKeelPlugin(SCRIPT);
  assert.equal(typeof plugin.v2.setup, 'function');
  const wire = wireOptions({ keel: { plugins: [plugin] } });
  const sent = wire.keel.plugins[0];
  assert.equal(sent.metaHash, metaHashOf(plugin));
  assert.equal(sent.v2.script.sources['sim/index.js'], plugin.v2.script.sources['sim/index.js']);
  assert.equal(typeof sent.v2.setup, 'undefined', 'functions never cross IPC');

  const fromWire = await loadKeelPlugin(SCRIPT, { code: 'meta', executeV2: false, v2Script: sent.v2 });
  assert.equal(typeof fromWire.v2.setup, 'undefined', 'the host does not import at descriptor time');
  assert.equal(metaHashOf(fromWire), sent.metaHash);

  const disabled = await loadKeelPlugin(SCRIPT, {
    code: 'meta', executeV2: false,
    v2Script: { ...sent.v2, disabled: { code: 'PLUGIN_SCRIPTS_DISABLED' } },
  });
  assert.equal(disabled.v2.disabled.code, 'PLUGIN_SCRIPTS_DISABLED', 'a refusal travels with the descriptor');
});

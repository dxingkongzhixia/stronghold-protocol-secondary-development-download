// test/keel/e2e-native-policy-host.test.js — a real match host boots a native policy room: permission-limited child,
// SES-compiled meta bytes from the parent scan, and the module attached to the Match.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { getData } from '../../server/data.js';
import { createKeelContentSets } from '../../server/keel/content-sets.js';
import { keelDescriptorForContent, loadKeelPluginMap } from '../../server/keel/room-source.js';
import { createMatchHosts } from '../../server/match/host/index.js';
import { packPlugin } from '../../server/plugins/pack.js';

const noopLog = { info() {}, warn() {}, error() {}, debug() {} };

test('a native policy room runs in the host with its policy module attached', { timeout: 60000 }, async (t) => {
  const old = process.env.SP_PLUGIN_SCRIPTS;
  process.env.SP_PLUGIN_SCRIPTS = 'sandbox';
  t.after(() => { if (old === undefined) delete process.env.SP_PLUGIN_SCRIPTS; else process.env.SP_PLUGIN_SCRIPTS = old; });

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-keel-policy-host-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const id = 'keel-policy-host';
  const dir = path.join(tmp, id);
  fs.mkdirSync(path.join(dir, 'policy'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'policy/index.js'), `
    export default {
      setup({ api }) { api.state.patch({ decisions: 0 }); },
      hooks: {
        'policy.decide'(_ctx, api) { const s = api.state.get(); api.state.patch({ decisions: s.decisions + 1 }); },
      },
    };
  `);
  fs.writeFileSync(path.join(dir, 'plugin.json'), JSON.stringify({
    manifest: 3, id, name: 'Policy host', version: '1.0.0', app: '*', api: { policy: 1 }, scope: ['room'], trust: 'sandbox',
    modules: [{ kind: 'policy', entry: 'policy/index.js', permissions: ['policy.observe', 'policy.act'] }],
  }, null, 2));
  const locked = packPlugin(dir, { dataDir: path.join(process.cwd(), 'data') });
  assert.equal(locked.wrote, true, JSON.stringify(locked.build?.issues ?? []));

  const map = await loadKeelPluginMap(tmp, { host: '127.0.0.1', mode: 'sandbox', log: noopLog });
  assert.ok(map.has(id), 'the trust gate admitted the policy plugin');
  const contents = createKeelContentSets({ plugins: map, vanillaData: getData(), log: noopLog });
  const resolved = contents.resolve([id], { scope: 'room' });
  assert.equal(resolved.ok, true, JSON.stringify(resolved.problems ?? resolved));
  assert.equal(resolved.set.nativeMeta, true);
  const hosts = createMatchHosts({
    contents, log: noopLog,
    options: { transport: 'process', maxWorkers: 1, heartbeatMs: 1000, watchdogMs: 10000 },
  });
  t.after(() => hosts.close());

  const keel = keelDescriptorForContent(resolved.set, map);
  assert.ok(keel?.plugins?.length);
  const sent = [];
  const ended = [];
  const proxy = hosts.create(resolved.set.cs, {
    roomCode: 'POL', mode: 'solo', difficulty: 'NORMAL', modeId: 'mode_single_normal',
    seats: [{ seat: 0, playerId: 'p0', name: 'P', isBot: false, connected: true }],
    seed: 1, matchNo: 1, cs: resolved.set.cs, keel,
    send: (playerId, msg) => { sent.push([playerId, msg]); return true; },
    broadcast: (msg) => { sent.push(['*', msg]); },
    onEnd: (summary) => { ended.push(summary); },
  });
  proxy.start();

  // The host boots, creates the Match and answers diag: a failed SES compile drops the plugin (keel null / no module).
  const diag = await proxy.diag();
  assert.equal(ended.length, 0, `the host ended: ${JSON.stringify(ended)}`);
  assert.ok(diag.keel, 'the Match has a Keel meta runtime');
  assert.ok(diag.keel.modules.some((m) => m.kind === 'policy' && m.entry === 'policy/index.js'), JSON.stringify(diag.keel));
  assert.deepEqual(diag.keel.errors, []);
  assert.ok(sent.some(([, m]) => m?.t === 'm.public'), 'the Match published its first public view');
  proxy.dispose();
});

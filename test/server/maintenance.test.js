// test/server/maintenance.test.js — the periodic housekeeping in server/maintenance.js. `auth.purge()` and
// `community.pruneUploads()` existed but had no caller (code study 2026-12-12), so sessions and orphan uploads grew
// without bound. The sweep must run once at boot, repeat on the interval, survive a throwing service, and stop cleanly.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startMaintenance } from '../../server/maintenance.js';

test('maintenance sweeps once now, then on the interval, until stopped', async () => {
  let purged = 0;
  let pruned = 0;
  const stop = startMaintenance({
    auth: { purge: () => { purged++; } },
    community: { pruneUploads: () => { pruned++; return 0; } },
    intervalMs: 20,
    log: { warn() {} },
  });
  assert.equal(purged, 1, 'sessions swept at boot');
  assert.equal(pruned, 1, 'orphan uploads swept at boot');
  await new Promise((r) => setTimeout(r, 70));
  assert.ok(purged >= 3, `repeated on the interval (${purged})`);
  assert.ok(pruned >= 3, `repeated on the interval (${pruned})`);
  stop();
  const after = purged;
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(purged, after, 'stopped');
});

test('a throwing service is logged, never escapes, and does not stop the other sweep', async () => {
  const warnings = [];
  let pruned = 0;
  const stop = startMaintenance({
    auth: { purge: () => { throw new Error('auth is down'); } },
    community: { pruneUploads: () => { pruned++; return 0; } },
    intervalMs: 1e9,
    log: { warn: (...args) => warnings.push(args.join(' ')) },
  });
  assert.equal(pruned, 1, 'the community sweep still ran');
  assert.ok(warnings.some((w) => w.includes('session purge failed')), warnings.join('\n'));
  stop();
});

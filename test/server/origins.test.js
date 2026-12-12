// The 备案 review hosts (strongholdprotocolcsym.top / www) keep their 200 reverse proxy, but a real browser is sent to
// the fast play entry so the game's native ES modules and art never load through the Aliyun 3.45 Mbps egress.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { OFFICIAL_ORIGIN, MAIN_HOSTS, officialRedirectFor } from '../../shared/origins.js';

test('the 备案 review hosts redirect to the fast play entry, preserving path / query / hash', () => {
  assert.equal(OFFICIAL_ORIGIN, 'https://play.strongholdprotocolcsym.top:10785');
  assert.deepEqual([...MAIN_HOSTS], ['strongholdprotocolcsym.top', 'www.strongholdprotocolcsym.top']);
  for (const host of MAIN_HOSTS) {
    assert.equal(officialRedirectFor(host, '/room/ABC', '?from=bookmark', '#seat-2'), OFFICIAL_ORIGIN + '/room/ABC?from=bookmark#seat-2');
    assert.equal(officialRedirectFor(host), OFFICIAL_ORIGIN + '/');
  }
  for (const host of ['play.strongholdprotocolcsym.top', 'localhost', '127.0.0.1', '::1', 'example.com', '', null, undefined]) {
    assert.equal(officialRedirectFor(host), null, String(host));
  }
});

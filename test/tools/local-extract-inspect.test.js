// inspect_bundle.py: the reusable local-client AssetBundle search / inspect CLI (stdlib --find; UnityPy --bundle lazily).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SCRIPT = path.join(ROOT, 'tools', 'local-extract', 'inspect_bundle.py');
const PY = [
  path.join(ROOT, '.venv', 'Scripts', 'python.exe'),
  path.join(ROOT, '.venv', 'bin', 'python'),
  'python3', 'python',
].find((bin) => spawnSync(bin, ['--version']).status === 0);
const ENV = { ...process.env, PYTHONDONTWRITEBYTECODE: '1', PYTHONIOENCODING: 'utf-8' };

/** A minimal Windows AB root with packaged and hot-update bundle indexes (no Unity data needed for --find). */
function clientTree() {
  const client = mkdtempSync(path.join(os.tmpdir(), 'sp-inspect-bundle-'));
  const put = (rel, text = '') => {
    const file = path.join(client, rel);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, text);
    return file;
  };
  const ab = path.join('Arknights_Data', 'StreamingAssets', 'AB', 'Windows');
  put(path.join(ab, 'hot_update_list.json'), JSON.stringify({
    abInfos: [
      { name: 'arts/maps/map_autochess/res.ab' },
      { name: 'arts/maps/common/trap/trap_110.ab' },
    ],
  }));
  put(path.join(ab, 'arts/maps/common/trap/trap_110.ab'), 'stub');
  put(path.join('Arknights_Data', 'PersistentData', 'Bundles', 'hot_update_list.json'), JSON.stringify({
    abInfos: [
      { name: 'battle/prefabs/[uc]tiles.ab' },
      { name: 'arts/maps/common/trap/trap_110.ab' },
    ],
  }));
  put(path.join('Arknights_Data', 'PersistentData', 'Bundles', 'battle/prefabs/[uc]tiles.ab'), 'stub');
  return client;
}

describe('inspect_bundle.py', { skip: !PY && 'no python3' }, () => {
  test('--help prints usage without importing UnityPy', () => {
    const r = spawnSync(PY, [SCRIPT, '--help'], { encoding: 'utf8', env: ENV });
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /--find/);
    assert.match(r.stdout, /--bundle/i);
    assert.match(r.stdout, /--dump/);
  });

  test('--find searches packaged + hot-update bundle indexes and reports presence', () => {
    const client = clientTree();
    try {
      const r = spawnSync(PY, [SCRIPT, '--game', client, '--find', 'tiles|trap_110|map_autochess', '--json'], { encoding: 'utf8', env: ENV });
      assert.equal(r.status, 0, r.stderr);
      const doc = JSON.parse(r.stdout);
      assert.equal(doc.count, 3, r.stdout);
      const byName = Object.fromEntries(doc.matches.map((m) => [m.name, m]));
      assert.ok(byName['arts/maps/common/trap/trap_110.ab'], 'packaged trap bundle found');
      assert.equal(byName['arts/maps/common/trap/trap_110.ab'].source, 'hot+packaged');
      assert.equal(byName['arts/maps/common/trap/trap_110.ab'].hot, true);
      assert.equal(byName['arts/maps/common/trap/trap_110.ab'].packaged, true);
      assert.equal(byName['arts/maps/common/trap/trap_110.ab'].presentBase, true);
      assert.equal(byName['battle/prefabs/[uc]tiles.ab'].presentHot, true);
      assert.equal(byName['battle/prefabs/[uc]tiles.ab'].hot, true);
      assert.equal(byName['arts/maps/map_autochess/res.ab'].presentBase, false);
    assert.equal(byName['arts/maps/map_autochess/res.ab'].source, 'packaged');
    assert.equal(byName['arts/maps/map_autochess/res.ab'].packaged, true);
    assert.equal(byName['arts/maps/map_autochess/res.ab'].hot, false);
    } finally { rmSync(client, { recursive: true, force: true }); }
  });

  test('--find with no match prints count 0; a missing --game is a clear error', () => {
    const client = clientTree();
    try {
      const none = spawnSync(PY, [SCRIPT, '--game', client, '--find', 'no_such_bundle_xyz', '--json'], { encoding: 'utf8', env: ENV });
      assert.equal(none.status, 0, none.stderr);
      assert.equal(JSON.parse(none.stdout).count, 0);
      const bad = spawnSync(PY, [SCRIPT, '--game', path.join(client, 'nope'), '--find', 'x'], { encoding: 'utf8', env: ENV });
      assert.notEqual(bad.status, 0);
      assert.match(bad.stderr + bad.stdout, /no Arknights|not found|cannot/i);
    } finally { rmSync(client, { recursive: true, force: true }); }
  });
});

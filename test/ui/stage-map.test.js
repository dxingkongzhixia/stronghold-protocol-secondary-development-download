// test/ui/stage-map.test.js — the briefing's battlefield map preview (ui/stageMap.js), matching the local client's
// prefab_auto_chess_stage_info_map_preview (bg_map frame, img_check magnifier) and the arts/ui/stage/mappreviews
// sub_01..03 textures (常规 / 联防 / 最终领袖).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { stageMapImages } from '../../public/js/ui/stageMap.js';
import { stageLabel } from '../../public/js/screens/lobbyData.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (p) => readFileSync(path.join(ROOT, p), 'utf8');

test('stageMapImages: only the extracted sub-fields of the stage, in 常规 / 联防 / 最终领袖 order', () => {
  const have = new Set(['act3autochess_m05_sub_01', 'act3autochess_m05_sub_03', 'act2autochess_m01_sub_01']);
  const local = (_g, name) => (have.has(name) ? `/assets/local/ui/stage/mappreviews/${name}.webp` : null);
  assert.deepEqual(stageMapImages('act3autochess_m05', local), [
    { key: 'sub_01', label: '常规场地', url: '/assets/local/ui/stage/mappreviews/act3autochess_m05_sub_01.webp' },
    { key: 'sub_03', label: '最终领袖场地', url: '/assets/local/ui/stage/mappreviews/act3autochess_m05_sub_03.webp' },
  ]);
  assert.deepEqual(stageMapImages('act2autochess_m01', local).map((x) => x.key), ['sub_01'], 'a non-act3 stage falls back to whatever previews exist');
  assert.deepEqual(stageMapImages('unknown_stage', local), []);
  assert.deepEqual(stageMapImages(null, local), []);
});

test('the committed manifest ships the act3 and 盟约 map previews and the files exist', () => {
  const manifest = JSON.parse(read('data/local-assets.committed.json'));
  const group = manifest.groups?.['ui/stage/mappreviews'] || {};
  const names = Object.keys(group);
  assert.equal(names.length, 38);
  for (const id of ['act3autochess_m05_sub_01', 'act3autochess_m05_sub_02', 'act3autochess_m05_sub_03']) {
    assert.equal(group[id]?.path, `/assets/local/ui/stage/mappreviews/${id}.webp`);
    assert.ok(existsSync(path.join(ROOT, 'public', group[id].path)), `${id} file`);
  }
  assert.equal(names.filter((n) => n.endsWith('_sub_01')).length, 18);
  for (const id of ['act1autochess_m01_sub_01', 'act1autochess_m04_sub_01', 'act2autochess_m01_sub_01', 'act2autochess_m04_sub_01']) {
    assert.equal(group[id]?.w, 1280);
    assert.equal(group[id]?.h, 720);
    assert.ok(existsSync(path.join(ROOT, 'public', group[id].path)), `${id} file`);
  }
  for (const id of ['act3autochess_m05_sub_01', 'act3autochess_m12_sub_03']) {
    assert.equal(group[id]?.w, 910);
    assert.equal(group[id]?.h, 512);
  }
});

test('stageLabel: act3 raw scene ids still display as 战场#NN', () => {
  assert.equal(stageLabel('act3autochess_m05'), '战场#05');
  assert.equal(stageLabel('act3autochess_m12'), '战场#12');
  assert.equal(stageLabel('act2autochess_m02'), '战场#06');
  assert.equal(stageLabel('nope'), '');
});

test('MatchEnemies mounts the map card under the battlefield row; the dialog uses the bg_map/img_check sprites', () => {
  const enemies = read('public/js/ui/matchEnemies.js');
  assert.match(enemies, /import \{ StageMapPreview \} from '\.\/stageMap\.js';/);
  assert.match(enemies, /import \{ stageLabel \} from '\.\.\/screens\/lobbyData\.js';/);
  assert.match(enemies, /<\\?\$\{StageMapPreview\} stageId=\$\{pub\.stageId\} stageName=\$\{stageName\} \/>/);
  assert.match(enemies, /const stageName = \(rawStage && rawStage !== pub\.stageId && !\/\^act\\d\+autochess_\/\.test\(rawStage\) \? rawStage : ''\)/);
  const src = read('public/js/ui/stageMap.js');
  assert.match(src, /import \{ stageLabel \} from '\.\.\/screens\/lobbyData\.js';/);
  assert.match(src, /const name = given \|\| derived \|\| stageId \|\| '';/);
  assert.match(src, /stage-mapmodal__frame/);
  assert.match(src, /localAsset\('ui\/outer', 'bg_map'\)/);
  assert.match(src, /localAsset\('ui\/outer', 'img_check'\)/);
  assert.match(src, /role="tablist"/);
  assert.match(src, /aria-label=\$\{title\} title=\$\{title\}/);
  const css = read('public/css/screens/briefing.css');
  for (const sel of ['.brief-map {', '.brief-map__frame {', '.brief-map__zoom {', '.stage-mapmodal__tabs {', '.stage-mapmodal__frame {', '.stage-mapmodal__view img {']) {
    assert.ok(css.includes(sel), `briefing.css has ${sel}`);
  }
  assert.match(css, /aspect-ratio: 329\.94 \/ 187\.13/, 'the client prefab\'s map image box');
  assert.match(css, /\.stage-mapmodal\.brackets::after \{ display: none; \}/, 'official dialog drops the generic white corner brackets');
});

test('map preview i18n keys exist in all four language packs', () => {
  for (const lang of ['en', 'ja', 'ko', 'zh-TW']) {
    const pack = JSON.parse(read(`public/i18n/${lang}.json`));
    for (const key of ['查看战场地图', '战场地图', '常规场地', '联防场地', '最终领袖场地']) {
      assert.equal(typeof pack[key], 'string', `${lang}: ${key}`);
      assert.ok(pack[key].length > 0);
    }
  }
});

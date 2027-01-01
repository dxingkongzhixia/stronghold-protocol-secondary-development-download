// tools/plugin-baseline.mjs — 插件扫描与内容集合构建基线。
// 只用于本地测量，不参与正式服务器启动路径。
import path from 'node:path';
import { createPluginRegistry, scanPlugins } from '../server/plugins/registry.js';
import { createContentSets } from '../server/plugins/contentSets.js';
import { getData } from '../server/data.js';
import { platformInfo } from './baseline-helpers.mjs';

const root = process.cwd();
const dirs = {
  publicDir: path.join(root, 'public'),
  dataDir: path.join(root, 'data'),
  packsDir: path.join(root, 'packs'),
  pluginsDir: path.join(root, 'plugins'),
};

const scanStarted = performance.now();
const scan = scanPlugins(dirs);
const scanMs = Math.round(performance.now() - scanStarted);
const ids = scan.plugins.filter((plugin) => plugin.class === 'content').map((plugin) => plugin.id);
const registry = createPluginRegistry(dirs);
const contents = createContentSets({ registry, vanillaData: getData() });

const buildStarted = performance.now();
const first = await contents.resolve(ids);
const buildMs = Math.round(performance.now() - buildStarted);
const memoStarted = performance.now();
const second = await contents.resolve(ids);
const memoMs = Math.round(performance.now() - memoStarted);

console.log(JSON.stringify({
  ...platformInfo(),
  plugins: ids,
  scanMs,
  buildMs,
  memoMs,
  contentHash: first?.cs ?? null,
  memoSameSet: first?.cs === second?.cs,
  stats: contents.stats(),
}, null, 2));


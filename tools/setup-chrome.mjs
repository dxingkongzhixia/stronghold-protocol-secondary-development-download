#!/usr/bin/env node
// tools/setup-chrome.mjs — optional: download a headless Chrome into the git-ignored browser cache.
//
//   npm run setup:chrome                 # chrome-headless-shell@stable for this OS
//   npm run setup:chrome -- --version 140.0.7339.80
//
// It never touches the repository or the release bundle: the binary lands in `.cache/browsers/`, which is
// git-ignored. `tools/browser-path.mjs` finds it automatically.

import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { ROOT, BROWSER_CACHE, findChrome } from './browser-path.mjs';

const args = process.argv.slice(2);
const version = (() => {
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--version') return args[i + 1];
    if (args[i].startsWith('--version=')) return args[i].slice('--version='.length);
  }
  return 'stable';
})();
if (!/^[A-Za-z0-9._-]+$/.test(version)) { console.error('[setup:chrome] bad version'); process.exit(2); }

const spec = `chrome-headless-shell@${version}`;
const npx = process.platform === 'win32' ? 'npx.cmd' : 'npx';
const cli = ['--yes', '@puppeteer/browsers', 'install', spec, '--path', path.relative(ROOT, BROWSER_CACHE) || '.cache/browsers'];

const cmd = `${npx} --yes @puppeteer/browsers install ${spec} --path "${cli[cli.length - 1]}"`;
console.log(`[setup:chrome] ${cmd}`);
try {
  const r = spawnSync(cmd, { cwd: ROOT, stdio: 'inherit', env: process.env, shell: true });
  if (r.status) process.exit(r.status || 1);
} catch (e) {
  console.error('[setup:chrome] download failed. Check the network, or set CHROME_PATH to an installed browser.');
  process.exit(e.status || 1);
}

const found = findChrome();
if (!found) {
  console.error('[setup:chrome] the download finished but no browser was found in .cache/browsers; check the output above.');
  process.exit(1);
}
console.log(`[setup:chrome] ready: ${found}`);

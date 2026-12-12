// tools/browser-path.mjs — one rule for the headless browser this repository's tests use.
//
// Rules (owner decision, 2026-12-12):
//   * No browser binary is committed or shipped; `.cache/browsers/` is git-ignored and disposable.
//   * Resolution order: CHROME_PATH > PUPPETEER_EXECUTABLE_PATH > the project cache > system Chrome/Edge > PATH.
//   * Every browser test/tool calls chromePath(); no per-file OS defaults.
//   * `npm run setup:chrome` may download chrome-headless-shell into the cache; CI keeps using setup-chrome.
//
// The cache layout is whatever @puppeteer/browsers writes:
//   .cache/browsers/chrome-headless-shell/<platform>-<version>/chrome-headless-shell-<platform>/chrome-headless-shell[.exe]

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const BROWSER_CACHE = path.join(ROOT, '.cache', 'browsers');

const BIN_NAMES = new Set([
  'chrome.exe', 'chrome', 'google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser',
  'msedge.exe', 'msedge', 'chrome-headless-shell.exe', 'chrome-headless-shell', 'headless_shell',
]);

const existsFile = (p) => {
  try { return fs.statSync(p).isFile(); } catch { return false; }
};

function cacheCandidates() {
  const out = [];
  const walk = (dir, depth) => {
    if (depth > 4) return;
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p, depth + 1);
      else if (BIN_NAMES.has(e.name) && existsFile(p)) {
        try { out.push({ path: p, mtime: fs.statSync(p).mtimeMs }); } catch { /* raced */ }
      }
    }
  };
  walk(BROWSER_CACHE, 0);
  return out.sort((a, b) => b.mtime - a.mtime).map((x) => x.path);
}

function platformCandidates() {
  if (process.platform === 'win32') {
    const bases = [process.env['PROGRAMFILES'], process.env['PROGRAMFILES(X86)'], process.env.LOCALAPPDATA].filter(Boolean);
    return bases.flatMap((b) => [
      path.join(b, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      path.join(b, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      path.join(b, 'Chromium', 'Application', 'chrome.exe'),
    ]);
  }
  if (process.platform === 'darwin') {
    return [
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/Applications/Chromium.app/Contents/MacOS/Chromium',
      '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    ];
  }
  return [
    '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser',
    '/usr/bin/microsoft-edge', '/snap/bin/chromium',
  ];
}

function pathCandidates() {
  const out = [];
  const names = process.platform === 'win32'
    ? ['chrome.exe', 'msedge.exe', 'chromium.exe']
    : ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge', 'chrome'];
  for (const dir of (process.env.PATH || '').split(path.delimiter)) {
    if (!dir) continue;
    for (const name of names) {
      const p = path.join(dir, name);
      if (existsFile(p)) out.push(p);
    }
  }
  // browser-actions/setup-chrome puts the binary on PATH; `where`/`which` also catches shell aliases on some hosts.
  for (const cmd of names) {
    try {
      const p = execFileSync(process.platform === 'win32' ? 'where' : 'which', [cmd], { encoding: 'utf8' })
        .split(/\r?\n/).map((s) => s.trim()).find((s) => s && existsFile(s));
      if (p) out.push(p);
    } catch { /* not on PATH */ }
  }
  return out;
}

/** Every existing candidate, best first. `[]` when none exists. */
export function chromeCandidates(env = process.env) {
  const out = [];
  if (env.CHROME_PATH) out.push(env.CHROME_PATH);
  if (env.PUPPETEER_EXECUTABLE_PATH) out.push(env.PUPPETEER_EXECUTABLE_PATH);
  out.push(...cacheCandidates(), ...platformCandidates(), ...pathCandidates());
  return [...new Set(out.filter(existsFile))];
}

/** The browser binary, or a thrown error that names the two ways to provide one. */
export function chromePath(env = process.env) {
  const [found] = chromeCandidates(env);
  if (found) return found;
  throw new Error(
    'No Chrome/Chromium found. Set CHROME_PATH to a browser binary, or run `npm run setup:chrome` '
    + `(downloads chrome-headless-shell into ${path.relative(ROOT, BROWSER_CACHE)}). CI uses browser-actions/setup-chrome.`,
  );
}

/** The first candidate, or null (doctor/setup prefer to print a hint instead of throwing). */
export function findChrome(env = process.env) {
  return chromeCandidates(env)[0] || null;
}

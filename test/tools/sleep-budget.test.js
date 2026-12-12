// test/tools/sleep-budget.test.js — the UI sleep budget (docs/TESTING.md §4/§7): fixed waits may only go down.
//
// Browser timing cannot all be observed from Node, so `test/ui` and `test/e2e` still use `sleep(ms)` after clicks and
// animations. This gate counts those calls and forbids new ones. Replace one with `waitForSelector` /
// `waitForFunction` and lower the floor. Never raise it to make a red pass.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '../..');
/** Static `sleep(` calls allowed in test/ui + test/e2e (2026-12-12). Only ever lower this. */
export const BUDGET = 527;
const DIRS = ['test/ui', 'test/e2e'];
const filesOf = (dir, out = []) => {
  for (const entry of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
    const rel = path.posix.join(dir, entry.name);
    if (entry.isDirectory()) filesOf(rel, out);
    else if (/\.(test\.js|mjs)$/.test(entry.name)) out.push(rel);
  }
  return out;
};

const files = DIRS.flatMap((d) => filesOf(d));
const hits = [];
for (const file of files) {
  const lines = fs.readFileSync(path.join(ROOT, file), 'utf8').split('\n');
  lines.forEach((line, i) => { if (/\bsleep\(/.test(line)) hits.push(`${file}:${i + 1}`); });
}
if (process.env.SP_SLEEP_BUDGET_REPORT) console.log(`[sleep-budget] ${hits.length} calls in ${files.length} files`);

test('the UI sleep budget holds: no new fixed waits (only down)', () => {
  assert.ok(hits.length <= BUDGET,
    `${hits.length} sleep() calls > budget ${BUDGET}: replace one with an explicit wait and lower the floor in test/tools/sleep-budget.test.js\n${hits.join('\n')}`);
});

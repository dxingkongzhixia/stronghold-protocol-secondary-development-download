// test/helpers/docText.js — a split reference doc as one text, for the tests that pin its sentences.
//
//   import { docText } from '../helpers/docText.js';
//   const DATA = docText(ROOT, 'docs/DATA.md');   // the index's preamble, then every part file in name order
//
// Since 2026-12-12 the four largest reference docs are indexes: docs/ASSETS.md, docs/DATA.md, docs/META.md and
// docs/PLUGINS.md keep the preamble and the parts table, and every `## …` section sits verbatim in the sibling
// folder (docs/assets/, docs/data/, docs/meta/, docs/plugins/). docText() puts them back in order, so a test that
// matched a sentence in the pre-split file keeps working. A doc that is not in SPLIT is returned unchanged.

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** The docs that are an index over a parts folder. */
export const SPLIT = new Set(['docs/ASSETS.md', 'docs/DATA.md', 'docs/META.md', 'docs/PLUGINS.md']);

/** `root` is the repository root (a path or a file URL); `rel` is the doc path relative to it. */
export function docText(root, rel) {
  const base = root instanceof URL ? fileURLToPath(root) : root;
  const abs = join(base, rel);
  const text = readFileSync(abs, 'utf8');
  if (!SPLIT.has(rel.split('\\').join('/'))) return text;
  const dir = abs.replace(/\.md$/, '');
  if (!statSync(dir).isDirectory()) throw new Error(`${rel}: ${dir} is not a folder`);
  const parts = readdirSync(dir).filter((f) => f.endsWith('.md')).sort();
  if (!parts.length) throw new Error(`${rel}: no parts in ${dir}`);
  return [text, ...parts.map((f) => readFileSync(join(dir, f), 'utf8'))].join('\n');
}

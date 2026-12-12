// SPDX-License-Identifier: Apache-2.0
// Adapted from sail-proxy docs/scripts/check-titles.mjs.
// Every page needs a front-matter title, and no two pages share one: search results and browser
// tabs show the title alone.
import { readFileSync } from 'node:fs';
import { relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DOCS, pageFiles } from './walk.mjs';

export function titleProblems(pages) {
  const out = [];
  const byTitle = new Map();
  for (const [file, text] of Object.entries(pages)) {
    const fm = /^---\n([\s\S]*?)\n---/.exec(text);
    const m = fm && /^title:\s*(.+?)\s*$/m.exec(fm[1]);
    if (!m) { out.push(`${file}: no title in front matter`); continue; }
    byTitle.set(m[1], [...(byTitle.get(m[1]) ?? []), file]);
  }
  for (const [title, files] of byTitle) if (files.length > 1) out.push(`title "${title}" used by ${files.sort().join(', ')}`);
  return out;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const pages = Object.fromEntries([...pageFiles()].map((p) => [relative(DOCS, p), readFileSync(p, 'utf8')]));
  const problems = titleProblems(pages);
  for (const p of problems) console.error(p);
  if (problems.length) process.exit(1);
  console.log('every page has a unique title');
}

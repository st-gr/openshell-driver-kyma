// SPDX-License-Identifier: Apache-2.0
// Adapted from sail-proxy docs/scripts/check-base.mjs.
// After a build, every root-absolute href/src must start with the base path; a bare "/try-it"
// works in dev and 404s on GitHub Pages. Usage: node scripts/check-base.mjs [distDir]
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BASE, DOCS, htmlFiles } from './walk.mjs';

const ATTR = /\b(?:href|src)="(\/[^"]*)"/g;

export function baselessRefs(html, base) {
  const out = [];
  for (const m of html.matchAll(ATTR)) if (!m[1].startsWith(base) && !m[1].startsWith('//')) out.push(m[1]);
  return out;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const dist = process.argv[2] ?? join(DOCS, '.vitepress', 'dist');
  let bad = 0;
  for (const f of htmlFiles(dist)) for (const r of baselessRefs(readFileSync(f, 'utf8'), BASE)) { console.error(`${f}: ${r}`); bad++; }
  if (bad) { console.error(`${bad} reference(s) skip the base path ${BASE}`); process.exit(1); }
  console.log('base path check passed');
}

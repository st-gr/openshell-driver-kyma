// SPDX-License-Identifier: Apache-2.0
// Adapted from sail-proxy docs/scripts/check-base.mjs.
// After a build, every root-absolute href/src must start with the base path; a bare "/try-it"
// works in dev and 404s on GitHub Pages. Usage: node scripts/check-base.mjs [distDir]
import { readdirSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BASE, DOCS, htmlFiles } from './walk.mjs';

const ATTR = /\b(?:href|src)="(\/[^"]*)"/g;

export function baselessRefs(html, base) {
  const out = [];
  for (const m of html.matchAll(ATTR)) if (!m[1].startsWith(base) && !m[1].startsWith('//')) out.push(m[1]);
  return out;
}

// Files in docs/public that git does not track: they build locally and 404 on Pages.
export function untrackedAssets(publicFiles, tracked) {
  const known = new Set(tracked);
  return publicFiles.filter((f) => !known.has(`docs/public/${f}`));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const dist = process.argv[2] ?? join(DOCS, '.vitepress', 'dist');
  let bad = 0;
  for (const f of htmlFiles(dist)) for (const r of baselessRefs(readFileSync(f, 'utf8'), BASE)) { console.error(`${f}: ${r}`); bad++; }
  if (bad) { console.error(`${bad} reference(s) skip the base path ${BASE}`); process.exit(1); }
  const tracked = execFileSync('git', ['ls-files', 'public'], { cwd: DOCS, encoding: 'utf8' }).split('\n').filter(Boolean).map((f) => `docs/${f}`);
  const missing = untrackedAssets(readdirSync(join(DOCS, 'public')), tracked);
  for (const f of missing) console.error(`docs/public/${f}: not tracked by git (gitignored?); the published site would lack it`);
  if (missing.length) process.exit(1);
  console.log('base path check passed');
}

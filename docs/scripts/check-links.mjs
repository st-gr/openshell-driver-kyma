// SPDX-License-Identifier: Apache-2.0
// Adapted from sail-proxy docs/scripts/check-links.mjs.
// Dead-link sweep over the Markdown files VitePress does not build: a relative link must exist on
// disk; a link to the site must map to a page in docs/.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const SITE = 'https://st-gr.github.io/openshell-driver-kyma/';
const LINK = /!?\[[^\]]*\]\(([^)\s]+)\)/g;
export const FILES = ['README.md', 'CONTRIBUTING.md'];

function pageExists(root, sitePath) {
  const p = sitePath.replace(/[#?].*$/, '').replace(/\.html$/, '');
  if (p === '' || p.endsWith('/')) return existsSync(join(root, 'docs', p, 'index.md'));
  return existsSync(join(root, 'docs', `${p}.md`)) || existsSync(join(root, 'docs', p, 'index.md'));
}

export function deadLinks(root, files) {
  const out = [];
  for (const file of files) {
    const text = readFileSync(join(root, file), 'utf8');
    for (const m of text.matchAll(LINK)) {
      const target = m[1];
      if (target.startsWith('#') || target.startsWith('mailto:')) continue;
      if (target.startsWith(SITE)) { if (!pageExists(root, target.slice(SITE.length))) out.push({ file, target }); continue; }
      if (/^[a-z]+:/i.test(target)) continue;
      if (!existsSync(resolve(root, dirname(file), target.replace(/[#?].*$/, '')))) out.push({ file, target });
    }
  }
  return out;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
  const dead = deadLinks(root, FILES.filter((f) => existsSync(join(root, f))));
  for (const d of dead) console.error(`${d.file}: dead link ${d.target}`);
  if (dead.length) process.exit(1);
  console.log('link sweep passed');
}

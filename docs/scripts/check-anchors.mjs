// SPDX-License-Identifier: Apache-2.0
// Adapted from sail-proxy docs/scripts/check-anchors.mjs.
// After a build: every anchor in required-anchors.json exists, and every internal link with a
// #fragment points at an id on its target page. VitePress checks pages, not anchors.
import { existsSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { posix } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BASE, DOCS, htmlFiles } from './walk.mjs';
import { MOVED } from '../.vitepress/theme/moved.mjs';

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const hasId = (html, id) => new RegExp(`\\sid="${escape(id)}"`).test(html);

export function missingAnchors(required, htmlOf) {
  return required.filter(({ page, anchor }) => {
    const html = htmlOf(page);
    return !html || !hasId(html, anchor);
  });
}

export function movedRequirements(moved) {
  const out = [];
  for (const entry of Object.values(moved)) {
    for (const target of Object.values(entry.anchors ?? {})) {
      const [page, anchor] = target.split('#');
      if (anchor) out.push({ page, anchor });
    }
  }
  return out;
}

function pageOf(path, base) {
  let p = path.slice(base.length).replace(/\.html$/, '');
  if (p === '' || p.endsWith('/')) p += 'index';
  return p;
}

export function brokenInternalAnchors(pages, base) {
  const out = [];
  for (const [from, html] of Object.entries(pages)) {
    for (const m of html.matchAll(/\shref="([^"]*#[^"]+)"/g)) {
      const href = m[1];
      const [path, frag] = href.split('#');
      let target;
      if (path === '') target = from;
      else if (path.startsWith(base)) target = pageOf(path, base);
      else if (/^[a-z]+:|^\//i.test(path)) continue;
      else target = posix.join(posix.dirname(from), path).replace(/\.html$/, '');
      const html2 = pages[target];
      if (html2 === undefined || !hasId(html2, decodeURIComponent(frag))) out.push({ from, href });
    }
  }
  return out;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const dist = join(DOCS, '.vitepress', 'dist');
  const pages = {};
  for (const f of htmlFiles(dist)) pages[relative(dist, f).replace(/\.html$/, '')] = readFileSync(f, 'utf8');
  const required = [...JSON.parse(readFileSync(join(DOCS, 'scripts', 'required-anchors.json'), 'utf8')), ...movedRequirements(MOVED)];
  const missing = missingAnchors(required, (page) => pages[page]);
  for (const m of missing) console.error(`missing anchor: /${m.page}#${m.anchor}`);
  const broken = brokenInternalAnchors(pages, BASE);
  for (const b of broken) console.error(`${b.from}: link to a missing anchor ${b.href}`);
  if (missing.length || broken.length) process.exit(1);
  console.log(`${required.length} required anchors present, internal anchor links resolve`);
}

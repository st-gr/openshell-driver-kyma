// SPDX-License-Identifier: Apache-2.0
// The site's own files: the Markdown pages VitePress builds and the HTML it writes.
import { readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const DOCS = join(dirname(fileURLToPath(import.meta.url)), '..');
export const BASE = '/openshell-driver-kyma/';
const SKIP_DIRS = new Set(['node_modules', '.vitepress', '.generated', 'superpowers', 'internal', 'upstream-prs', 'public', 'images', 'scripts']);
const SKIP_FILE = /^(README\.md|vouch-request-draft\.md|upstream-.*-pr-body\.md)$/;

export function* pageFiles(dir = DOCS) {
  for (const e of readdirSync(dir)) {
    if (SKIP_DIRS.has(e) || SKIP_FILE.test(e)) continue;
    const p = join(dir, e);
    if (statSync(p).isDirectory()) yield* pageFiles(p); else if (p.endsWith('.md')) yield p;
  }
}

export function* htmlFiles(dir) {
  for (const e of readdirSync(dir)) {
    const p = join(dir, e);
    if (statSync(p).isDirectory()) yield* htmlFiles(p); else if (p.endsWith('.html')) yield p;
  }
}

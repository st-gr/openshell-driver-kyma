// SPDX-License-Identifier: Apache-2.0
// Adapted from sail-proxy docs/scripts/sync-root-files.mjs.
// Copies CHANGELOG.md into docs/.generated/ (gitignored) with its relative links rebased to
// GitHub, so the Changelog page can include it. Runs before every dev and build.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DOCS } from './walk.mjs';

const GITHUB_BLOB = 'https://github.com/st-gr/openshell-driver-kyma/blob/main/';
// [text](target) where target has no scheme, is not an anchor and is not an image
const LINK = /(^|[^!])\[([^\]]*)\]\(((?![a-z]+:)(?!#)[^)\s]+)\)/g;

export function rebaseLinks(markdown) {
  return markdown.replace(LINK, (m, pre, text, target) => `${pre}[${text}](${GITHUB_BLOB}${target.replace(/^\//, '')})`);
}

export function syncRootFiles(repoRoot, docsRoot) {
  const gen = join(docsRoot, '.generated');
  mkdirSync(gen, { recursive: true });
  writeFileSync(join(gen, 'CHANGELOG.md'), rebaseLinks(readFileSync(join(repoRoot, 'CHANGELOG.md'), 'utf8')));
  return ['CHANGELOG.md'];
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  console.log(`synced ${syncRootFiles(join(DOCS, '..'), DOCS).join(', ')}`);
}

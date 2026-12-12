// SPDX-License-Identifier: Apache-2.0
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { diagramHash, fixedSize, imagePair, mermaidFences, readStamp, staleDiagrams, stamp, THEMES } from './diagrams.mjs';

test('both schemes are themed, and a hash depends on the source and the scheme', () => {
  assert.deepEqual(Object.keys(THEMES), ['light', 'dark']);
  const a = diagramHash('flowchart LR\n A --> B\n', 'light');
  assert.match(a, /^[0-9a-f]{64}$/);
  assert.notEqual(a, diagramHash('flowchart LR\n A --> C\n', 'light'));
  assert.notEqual(a, diagramHash('flowchart LR\n A --> B\n', 'dark'));
  assert.equal(a, diagramHash('flowchart LR\n A --> B\n', 'light'));
});

test('a stamp on the root element can be read back, and an unstamped SVG has none', () => {
  const svg = '<svg id="d" xmlns="http://www.w3.org/2000/svg"><g/></svg>';
  assert.equal(readStamp(stamp(svg, 'abc123')), 'abc123');
  assert.equal(readStamp(svg), null);
  assert.equal(readStamp(stamp(stamp(svg, 'old'), 'new')), 'new');
});

test('a diagram is stale when an SVG is missing or was rendered from another source', () => {
  const dir = mkdtempSync(join(tmpdir(), 'diagrams-'));
  const src = 'flowchart LR\n A --> B\n';
  writeFileSync(join(dir, 'path.mmd'), src);
  writeFileSync(join(dir, 'path-light.svg'), stamp('<svg></svg>', diagramHash(src, 'light')));
  writeFileSync(join(dir, 'path-dark.svg'), stamp('<svg></svg>', diagramHash('flowchart LR\n A --> X\n', 'dark')));
  writeFileSync(join(dir, 'other.mmd'), src);
  assert.deepEqual(staleDiagrams(dir), [
    { name: 'other', scheme: 'light', reason: 'missing' },
    { name: 'other', scheme: 'dark', reason: 'missing' },
    { name: 'path', scheme: 'dark', reason: 'stale' }
  ]);
});

test('Mermaid fences in a page are found by line, other fences are not', () => {
  const md = 'text\n```mermaid\nflowchart LR\n```\n```bash\necho\n```\n~~~mermaid\nx\n~~~\n';
  assert.deepEqual(mermaidFences(md), [2, 8]);
});

test('the image pair for a diagram shows on GitHub and on the site in the matching color scheme', () => {
  assert.equal(imagePair('whole-path', 'The whole path', './diagrams/'),
    '![The whole path](./diagrams/whole-path-light.svg#gh-light-mode-only)\n' +
    '![The whole path](./diagrams/whole-path-dark.svg#gh-dark-mode-only)');
});

test('labels are SVG text, not HTML: an SVG shown as an image must be well-formed XML', () => {
  for (const scheme of Object.keys(THEMES)) assert.equal(THEMES[scheme].htmlLabels, false, scheme);
});

test('an SVG gets its own width and height from its viewBox instead of 100% and a max-width', () => {
  const svg = '<svg id="d" width="100%" xmlns="http://www.w3.org/2000/svg" style="max-width: 777.5px;" viewBox="4 4 777.546875 1231.48"><g/></svg>';
  assert.equal(fixedSize(svg),
    '<svg id="d" width="778" height="1232" xmlns="http://www.w3.org/2000/svg" viewBox="4 4 777.546875 1231.48"><g/></svg>');
});

test('the site hides the diagram image of the other color scheme, as GitHub does', () => {
  const css = readFileSync(new URL('../.vitepress/theme/custom.css', import.meta.url), 'utf8');
  assert.match(css, /html:not\(\.dark\) img\[src\$="#gh-dark-mode-only"\]/);
  assert.match(css, /html\.dark img\[src\$="#gh-light-mode-only"\]/);
});


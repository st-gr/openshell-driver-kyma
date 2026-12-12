// SPDX-License-Identifier: Apache-2.0
// Adapted from sail-proxy docs/scripts/check-links.test.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deadLinks } from './check-links.mjs';

test('relative links must exist on disk, site links must map to a page', () => {
  const root = mkdtempSync(join(tmpdir(), 'links-'));
  mkdirSync(join(root, 'docs'), { recursive: true });
  writeFileSync(join(root, 'docs', 'try-it.md'), '# Try');
  writeFileSync(join(root, 'docs', 'index.md'), '# Home');
  writeFileSync(join(root, 'LICENSE'), 'x');
  const md = [
    '[ok](LICENSE) [ok2](docs/try-it.md#x) [missing](docs/nope.md)',
    '[site](https://st-gr.github.io/openshell-driver-kyma/try-it) [home](https://st-gr.github.io/openshell-driver-kyma/) [site-missing](https://st-gr.github.io/openshell-driver-kyma/nope)',
    '[ext](https://example.com/) [anchor](#top) [mail](mailto:a@example.com) ![img](docs/images/none.png)'
  ].join('\n');
  writeFileSync(join(root, 'README.md'), md);
  assert.deepEqual(deadLinks(root, ['README.md']), [
    { file: 'README.md', target: 'docs/nope.md' },
    { file: 'README.md', target: 'https://st-gr.github.io/openshell-driver-kyma/nope' },
    { file: 'README.md', target: 'docs/images/none.png' }
  ]);
});

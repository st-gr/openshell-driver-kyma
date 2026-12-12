// SPDX-License-Identifier: Apache-2.0
// Adapted from sail-proxy docs/scripts/check-titles.test.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { titleProblems } from './check-titles.mjs';

test('missing and duplicate titles are problems', () => {
  assert.deepEqual(titleProblems({
    'a.md': '---\ntitle: Upgrades\ndescription: x\n---\n# U',
    'b.md': '---\ntitle: Upgrades\ndescription: y\n---\n# U',
    'c.md': '# No front matter'
  }), ['c.md: no title in front matter', 'title "Upgrades" used by a.md, b.md']);
});

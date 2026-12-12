// SPDX-License-Identifier: Apache-2.0
// Adapted from sail-proxy docs/scripts/sync-root-files.test.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rebaseLinks } from './sync-root-files.mjs';

test('relative links in root files point to GitHub; others stay', () => {
  assert.equal(rebaseLinks('[a](docs/x.md) [b](https://e.com) [c](#y) ![i](p.png)'),
    '[a](https://github.com/st-gr/openshell-driver-kyma/blob/main/docs/x.md) [b](https://e.com) [c](#y) ![i](p.png)');
});

// SPDX-License-Identifier: Apache-2.0
// Adapted from sail-proxy docs/scripts/check-base.test.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { baselessRefs } from './check-base.mjs';

test('finds hrefs and srcs that skip the base path', () => {
  const html = '<a href="/try-it">x</a><a href="/openshell-driver-kyma/try-it">ok</a><img src="/logo.svg"><img src="/openshell-driver-kyma/logo.svg"><a href="https://x.y/">ext</a>';
  assert.deepEqual(baselessRefs(html, '/openshell-driver-kyma/'), ['/try-it', '/logo.svg']);
});

test('an empty page has no findings', () => {
  assert.deepEqual(baselessRefs('<html></html>', '/openshell-driver-kyma/'), []);
});

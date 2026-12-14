// SPDX-License-Identifier: Apache-2.0
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { githubSlug } from '../.vitepress/slug.mjs';

test('heading ids match the ones GitHub gives the same Markdown', () => {
  assert.equal(githubSlug('3b. Register the inference provider'), '3b-register-the-inference-provider');
  assert.equal(githubSlug('5. Operational notes'), '5-operational-notes');
  assert.equal(githubSlug('Kyma vs OpenShift — what differs in this driver'), 'kyma-vs-openshift--what-differs-in-this-driver');
  assert.equal(githubSlug('Appendix A: install via --set flags (no values file)'), 'appendix-a-install-via---set-flags-no-values-file');
  assert.equal(githubSlug('Extra gateway settings: gatewayConfig'), 'extra-gateway-settings-gatewayconfig');
  assert.equal(githubSlug("What's running, what's isolated"), 'whats-running-whats-isolated');
});

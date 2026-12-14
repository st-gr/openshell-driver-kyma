// SPDX-License-Identifier: Apache-2.0
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { movedTarget } from '../.vitepress/theme/moved.mjs';

test('old production anchors map to their new pages', () => {
  const b = '/openshell-driver-kyma/';
  assert.equal(movedTarget(b + 'production-deployment', '#credential-drivers', b), b + 'credential-drivers');
  assert.equal(movedTarget(b + 'production-deployment', '#certificates-from-cert-manager-or-gardener', b), b + 'certificates');
  assert.equal(movedTarget(b + 'production-deployment', '#upgrading-to-gateway-tls', b), b + 'upgrades#upgrading-to-gateway-tls');
  assert.equal(movedTarget(b + 'production-deployment', '#4-verify', b), null);
  assert.equal(movedTarget(b + 'production-deployment.html', '#credential-drivers', b), b + 'credential-drivers');
});

test('the two merged install pages send every old link to the new page, keeping what anchor they can', () => {
  const b = '/openshell-driver-kyma/';
  assert.equal(movedTarget(b + 'getting-started', '#troubleshooting', b), b + 'install-without-script#troubleshooting');
  assert.equal(movedTarget(b + 'getting-started', '#appendix-a-install-via---set-flags-no-values-file', b), b + 'install-without-script#install-with---set-flags');
  assert.equal(movedTarget(b + 'getting-started', '#no-such-heading', b), b + 'install-without-script');
  assert.equal(movedTarget(b + 'getting-started', '', b), b + 'install-without-script');
  assert.equal(movedTarget(b + 'tutorial-anthropic-direct', '#6b-run-claude-code', b), b + 'install-without-script#6b-run-claude-code');
  assert.equal(movedTarget(b + 'tutorial-anthropic-direct', '', b), b + 'install-without-script');
  assert.equal(movedTarget(b + 'production-deployment', '', b), null);
});


test('a malformed hash on a moved page still redirects instead of throwing', () => {
  const b = '/openshell-driver-kyma/';
  assert.equal(movedTarget(b + 'getting-started', '#%E0', b), b + 'install-without-script');
  assert.equal(movedTarget(b + 'production-deployment', '#%E0', b), null);
});

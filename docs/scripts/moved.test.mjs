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

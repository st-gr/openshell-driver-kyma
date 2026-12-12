// SPDX-License-Identifier: Apache-2.0
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { knownSetupFlags, unknownSetupFlags } from './check-setup-flags.mjs';

test('flags given to the setup script in docs must exist in cli.py', () => {
  const known = knownSetupFlags('p.add_argument("--stage", ...)\np.add_argument("--render", ...)');
  assert.deepEqual(known, ['--render', '--stage']);
  const md = 'python3 openshell-kyma-setup.pyz --stage team --render out\npython3 openshell-kyma-setup.pyz --dry-run\nhelm --wait';
  assert.deepEqual(unknownSetupFlags(md, known), ['--dry-run']);
});

// SPDX-License-Identifier: Apache-2.0
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { downCommands, NAMESPACE, RELEASE } from './demo.mjs';

test('only the demo release in the demo namespace can be taken down', () => {
  for (const [release, namespace] of [['ods', 'openshell-system'], ['demo', 'openshell-system'], ['ods', 'openshell-demo'], ['demo', ''], [undefined, undefined]])
    assert.throws(() => downCommands({ release, namespace }), /only demo in openshell-demo/);
});

test('the release goes before its namespace, so no cluster-wide object is left behind', () => {
  assert.equal(RELEASE, 'demo'); assert.equal(NAMESPACE, 'openshell-demo');
  assert.deepEqual(downCommands({ release: 'demo', namespace: 'openshell-demo' }), [
    ['helm', '-n', 'openshell-demo', 'uninstall', 'demo', '--ignore-not-found', '--wait'],
    ['kubectl', 'delete', 'namespace', 'openshell-demo', '--ignore-not-found', '--wait', '--timeout=300s']
  ]);
});

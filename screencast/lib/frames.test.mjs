// SPDX-License-Identifier: Apache-2.0
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findLeaks } from './frames.mjs';

const map = { _comment: 'x', 'realcluster01': 'kyma-cluster', 'joe': 'you', 'ab': 'zz' };

test('findLeaks reads a real value through the usual OCR confusions and names only its stand-in', () => {
  assert.deepEqual(findLeaks('context rea1c1uster0l ready', map), ['map entry shown as "kyma-cluster"']);
  assert.deepEqual(findLeaks('all kyma-cluster here', map), []);
});

test('short values count only as whole words, shorter than three letters never', () => {
  assert.deepEqual(findLeaks('ab joes', map), []);
  assert.deepEqual(findLeaks('user joe logged in', map), ['map entry shown as "you"']);
});

test('hosts, cluster ids, foreign addresses and e-mails are found without the map', () => {
  const host = ['api', ['c', '12ab34f'].join('-'), 'kyma', 'ondemand.com'].join('.');
  assert.ok(findLeaks(`https://${host}`, {}).includes('cluster host'));
  assert.ok(findLeaks('node ' + [10, 250, 0, 9].join('.'), {}).includes('IPv4 address'));
  assert.ok(findLeaks('mail ' + ['jane', 'corp.example.io'].join('@'), {}).includes('non-example email'));
  assert.deepEqual(findLeaks('http://127.0.0.1:8080 and 203.0.113.7 and you@example.com', {}), []);
});

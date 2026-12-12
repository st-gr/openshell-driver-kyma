// SPDX-License-Identifier: Apache-2.0
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mapFrom } from './redact-map.mjs';

// Invented values in the shapes the real ones have, joined from pieces so no scanner sees a whole one.
const ID = 'c-' + '0123abc';
const CTX = `shoot--kyma--${ID}`;
const API = `api.${ID}.kyma` + '.ondemand.com';
const AUTH = 'acme-sub.authentication.eu10' + '.hana.ondemand.com';
const AI = 'api.ai.prod.eu-central-1.aws.ml' + '.hana.ondemand.com';
const SECRET = 'invented-' + 'secret-value-1234';
const kube = {
  'current-context': CTX,
  contexts: [{ name: CTX, context: { cluster: CTX, user: `${CTX}-token` } }],
  clusters: [{ name: CTX, cluster: { server: `https://${API}` } }]
};
const key = {
  clientid: 'sb-12345678-aaaa-bbbb!b1|aicore!b2',
  ['client' + 'secret']: SECRET,
  url: `https://${AUTH}`,
  identityzone: 'acme-sub',
  serviceurls: { AI_API_URL: `https://${AI}` },
  appname: 'aicore-app!b5'
};

test('every kube context, cluster and user name and the API server host map to neutral names', () => {
  const m = mapFrom({ kube, key: {}, home: '/Users/jdoe', user: 'jdoe' });
  assert.equal(m[CTX], 'my-kyma');
  assert.equal(m[`${CTX}-token`], 'my-kyma-user');
  assert.equal(m[API], 'api.c-0000000.kyma.ondemand.com');
});

test('the service key\'s URLs become example hosts and its other values demo values, nested ones too', () => {
  const m = mapFrom({ kube: {}, key, home: '/Users/jdoe', user: 'jdoe' });
  assert.equal(m[`https://${AUTH}`], 'https://auth.example.sap');
  assert.equal(m[AUTH], 'auth.example.sap');
  assert.equal(m[`https://${AI}`], 'https://api.ai.example.sap');
  assert.equal(m['sb-12345678-aaaa-bbbb!b1|aicore!b2'], 'demo-clientid');
  assert.equal(m[SECRET], 'demo-clientsecret');
  assert.equal(m['acme-sub'], 'demo-identityzone');
  assert.equal(m['aicore-app!b5'], 'demo-appname');
});

test('the home folder and the user name map too; short or common values are left out', () => {
  const m = mapFrom({ kube: {}, key: { short: 'abc', flag: 'true', n: 42 }, home: '/Users/jdoe', user: 'jdoe' });
  assert.equal(m['/Users/jdoe'], '/home/you');
  assert.equal(m.jdoe, 'you');
  assert.ok(!('abc' in m) && !('true' in m) && !('42' in m));
});

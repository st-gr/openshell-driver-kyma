// SPDX-License-Identifier: Apache-2.0
// Adapted from sail-proxy's screencast/lib/redact.test.mjs (same author), licensed for this
// repository under Apache-2.0.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyMap, redactionMisses } from './redact.mjs';
import { scan } from './check.mjs';

// Invented values, joined so no scanner sees a whole one in this file.
const KEY = 'sk-' + 'live' + '0123456789abcdefghijklmn';
const AKID = 'AKIA' + 'TESTKEY000000001';
const DEP = 'a1b2c3d4' + 'e5f60718';
const CLUSTER = 'c-' + '0123abc';
const AI_CORE = ['api', 'ai', 'prod', 'eu-central-1', 'aws', 'ml', 'hana', 'ondemand', 'com'].join('.');

test('applyMap replaces every occurrence, longest key first', () => {
  const map = { 'https://real-host.internal/v2': 'https://api.ai.example.sap/v2', 'real-host.internal': 'api.ai.example.sap' };
  assert.equal(applyMap('url https://real-host.internal/v2 and real-host.internal', map), 'url https://api.ai.example.sap/v2 and api.ai.example.sap');
});

test('a Kyma host keeps its first labels and gets the placeholder cluster; non-loopback IPs become 203.0.113.7', () => {
  assert.equal(applyMap(`at api.${CLUSTER}.kyma.ondemand.com from 10.1.2.3 and 127.0.0.1`, {}), 'at api.c-0000000.kyma.ondemand.com from 203.0.113.7 and 127.0.0.1');
});

test('the placeholder cluster c-0000000 stays as it is; a real cluster host or id is replaced and reported', () => {
  const fake = 'https://gateway.c-0000000.kyma.ondemand.com';
  assert.equal(applyMap(fake, {}), fake);
  assert.deepEqual(redactionMisses(fake, {}), []);
  assert.equal(applyMap(`context shoot--x--${CLUSTER}`, {}), 'context shoot--x--c-0000000');
  assert.deepEqual(redactionMisses(`host: x.${CLUSTER}.kyma.ondemand.com`, {}), ['cluster host', 'cluster id']);
  assert.deepEqual(redactionMisses(`context ${CLUSTER}`, {}), ['cluster id']);
});

test('a SAP AI Core host becomes api.ai.example.sap and is reported when left', () => {
  assert.equal(applyMap(`calling https://${AI_CORE}/v2/lm/deployments`, {}), 'calling https://api.ai.example.sap/v2/lm/deployments');
  assert.deepEqual(redactionMisses(`at ${AI_CORE}`, {}), ['SAP AI Core host']);
});

test('redactionMisses names map entries by their mock and flags keys, access-key and deployment ids', () => {
  assert.deepEqual(redactionMisses('shows real-value', { 'real-value': 'demo-value' }), ['map entry shown as "demo-value"']);
  assert.deepEqual(redactionMisses(`key ${KEY}`, {}), ['api key']);
  assert.deepEqual(redactionMisses(`id ${AKID}`, {}), ['access key id']);
  assert.deepEqual(redactionMisses(`deployment ${DEP}`, {}), ['deployment id']);
  assert.deepEqual(redactionMisses('card 4111111111111111, demo-deployment-1, DEMO-ACCESS-KEY-ID, sk-demo-00000000000000000000', {}), []);
  assert.ok(!redactionMisses(`key ${KEY}`, {}).join().includes(KEY));
});

test('redactionMisses flags a SAP auth host and a non-example e-mail, and passes example domains', () => {
  assert.deepEqual(redactionMisses('at ' + ['acme', 'authentication', 'eu10', 'hana', 'ondemand', 'com'].join('.'), {}), ['SAP auth host']);
  assert.deepEqual(redactionMisses('mail ' + 'jo.doe' + '@' + 'corp.io', {}), ['non-example email']);
  assert.deepEqual(redactionMisses('mail mara.lindqvist@example.com', {}), []);
});

test('the recorder\'s scan and redactionMisses share one e-mail rule', () => {
  const foreign = 'mail ' + 'jo.doe' + '@' + 'corp.io';
  const hits = scan(['f'], { readFile: () => foreign }).map((h) => h.pattern);
  assert.deepEqual(hits, redactionMisses(foreign, {}));
  assert.deepEqual(scan(['f'], { readFile: () => 'mail a@' + 'test.com' }), []);
});

// Invented: 32 lower-case hex characters, the shape of a classic Azure OpenAI key.
const AZURE_KEY = ('01234567' + '89abcdef').repeat(2).split('').reverse().join('');

test('32-hex Azure keys are masked; 32 digits, upper-case hex and longer hex runs stay', () => {
  assert.equal(applyMap(`api-key: ${AZURE_KEY}`, {}), 'api-key: ••••••••');
  assert.equal(applyMap('n 12345678901234567890123456789012', {}), 'n 12345678901234567890123456789012');
  assert.equal(applyMap(`u ${AZURE_KEY.toUpperCase()}`, {}), `u ${AZURE_KEY.toUpperCase()}`);
  assert.equal(applyMap(`sha ${AZURE_KEY}abcdef01`, {}), `sha ${AZURE_KEY}abcdef01`);
  assert.deepEqual(redactionMisses(`k ${AZURE_KEY}`, {}), ['azure key']);
});

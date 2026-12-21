// SPDX-License-Identifier: Apache-2.0
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TAGLINE, cardModel, stepOf } from './layers.mjs';

test('the tagline shows its words one by one, and only as many as it has', () => {
  assert.equal(TAGLINE, 'Agent sandboxes on SAP BTP Kyma.');
  assert.deepEqual(cardModel({ card: 'tagline', shown: 2 }).shown, 2);
  assert.throws(() => cardModel({ card: 'tagline', shown: 7 }), /shown must be 1 to 6/);
});

test('the end screen names the site, the repository and the fine print', () => {
  const m = cardModel({ card: 'end' });
  assert.deepEqual(m.lines, [['Docs', 'st-gr.github.io/openshell-driver-kyma'], ['Code', 'github.com/st-gr/openshell-driver-kyma']]);
  assert.match(m.fine, /Not developed by or endorsed by SAP SE or NVIDIA/);
  assert.equal(m.cta, 'Try it in 15 minutes');
});

test('a terminal shot finds the screen where its text has appeared, plus the steps it asks for', () => {
  const cast = [JSON.stringify({ version: 2, width: 80, height: 24 }), '[0.1,"o","$ "]', '[0.5,"o","curl example"]', '[0.9,"o",".com\\r\\n"]', '[1.4,"o","refused\\r\\n"]'].join('\n');
  const read = () => cast;
  assert.equal(stepOf({ video: 'v', cast: 'c', at: 'example.com' }, read), 2);
  assert.equal(stepOf({ video: 'v', cast: 'c', at: 'example.com', plus: 1 }, read), 3);
  assert.equal(stepOf({ video: 'v', cast: 'c', at: 'example.com', plus: 5 }, read), -1);
  assert.equal(stepOf({ video: 'v', cast: 'c', at: 'nowhere' }, read), -1);
});

test('a plain card is the background alone, for punch lines that need no picture under them', () => {
  assert.deepEqual(cardModel({ card: 'plain' }), { kind: 'plain' });
});

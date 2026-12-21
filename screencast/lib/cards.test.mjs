// SPDX-License-Identifier: Apache-2.0
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cardModel, SITE, REPO } from './cards.mjs';

const script = { meta: { title: 'Try it', subtitle: 'On your cluster', kicker: 'OpenShell on Kyma', next: 'Review before you deploy' },
  sections: [{ n: 1, title: 'What you get', outcome: 'A sandbox' }, { n: 2, title: 'Download', outcome: 'The script' }] };

test('the intro carries the title, the site and the version', () => {
  assert.deepEqual(cardModel(script, { scene: 'intro' }, '0.17.0'), { kind: 'intro', kicker: 'OpenShell on Kyma', title: 'Try it', subtitle: 'On your cluster', site: SITE, version: 'v0.17.0' });
});

test('a section card numbers itself out of the total', () => {
  assert.deepEqual(cardModel(script, { scene: 'card', n: 2 }, '1'), { kind: 'card', n: 2, total: 2, title: 'Download', subtitle: 'The script' });
});

test('the outro names the docs, the code, the next video and the licence, and claims no endorsement', () => {
  const m = cardModel(script, { scene: 'outro' }, '1');
  assert.deepEqual(m.lines, [['Docs', SITE], ['Code', REPO], ['Next', 'Review before you deploy']]);
  assert.equal(SITE, 'st-gr.github.io/openshell-driver-kyma'); assert.equal(REPO, 'github.com/st-gr/openshell-driver-kyma');
  assert.match(m.fine, /^Apache-2\.0 · Not developed by or endorsed by SAP SE or NVIDIA\. SAP, SAP AI Core and SAP BTP are trademarks of SAP SE\.$/);
});

// SPDX-License-Identifier: Apache-2.0
// Adapted from sail-proxy docs/scripts/check-anchors.test.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { brokenInternalAnchors, missingAnchors, movedRequirements } from './check-anchors.mjs';

test('an anchor is present when the page HTML has an element with that id', () => {
  const html = { 'upgrades': '<h3 id="upgrading-to-gateway-tls">x</h3>' };
  const req = [{ page: 'upgrades', anchor: 'upgrading-to-gateway-tls' }, { page: 'upgrades', anchor: 'nope' }, { page: 'missing', anchor: 'x' }];
  assert.deepEqual(missingAnchors(req, (page) => html[page]), [req[1], req[2]]);
});

test('an internal link to a missing id is broken, external and existing ones are not', () => {
  const pages = {
    'upgrades': '<h2 id="gateway-tls">x</h2>',
    'production-deployment': '<a href="/openshell-driver-kyma/upgrades#gateway-tls">ok</a>' +
      '<a href="/openshell-driver-kyma/upgrades#gone">bad</a><a href="https://example.com/#x">ext</a>' +
      '<a href="#local-missing">bad2</a>'
  };
  assert.deepEqual(brokenInternalAnchors(pages, '/openshell-driver-kyma/'), [
    { from: 'production-deployment', href: '/openshell-driver-kyma/upgrades#gone' },
    { from: 'production-deployment', href: '#local-missing' }
  ]);
});

test('relative links, as VitePress writes them, resolve against the linking page', () => {
  const pages = {
    'upgrades': '<h2 id="gateway-tls">x</h2>',
    'production-deployment': '<a href="./upgrades#gateway-tls">ok</a><a href="./upgrades#gone">bad</a>' +
      '<a href="upgrades.html#gone2">bad2</a><a href="./nope#x">bad3</a>'
  };
  assert.deepEqual(brokenInternalAnchors(pages, '/openshell-driver-kyma/'), [
    { from: 'production-deployment', href: './upgrades#gone' },
    { from: 'production-deployment', href: 'upgrades.html#gone2' },
    { from: 'production-deployment', href: './nope#x' }
  ]);
});

test('every anchor a moved link is sent to is required', () => {
  const moved = { a: { anchors: { x: 'b#y', z: 'c' } }, d: { page: 'e', anchors: { w: 'e#v' } } };
  assert.deepEqual(movedRequirements(moved), [{ page: 'b', anchor: 'y' }, { page: 'e', anchor: 'v' }]);
});


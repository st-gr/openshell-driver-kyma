// SPDX-License-Identifier: Apache-2.0
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { castSteps, slideSteps, findMarker, sectionPicture, cueSteps } from './scenes.mjs';

const cast = (...events) => [{ version: 2, width: 80, height: 24 }, ...events.map(([t, s]) => [t, 'o', s])].map((l) => JSON.stringify(l)).join('\n') + '\n';

test('castSteps caps idle gaps, marks the step after one, and joins output closer than a video frame', () => {
  const { steps, cols, rows } = castSteps(cast([0, '$ '], [1, 'l'], [1.01, 's'], [9, 'out'], [9.5, '$ ']), { idle: 1.5 });
  assert.deepEqual([cols, rows], [80, 24]);
  assert.deepEqual(steps, [{ t: 0, out: '$ ' }, { t: 1, out: 'ls' }, { t: 2.51, out: 'out', pause: true }, { t: 3.01, out: '$ ' }]);
});

test('slideSteps shows one more line per step', () => {
  assert.deepEqual(slideSteps(['One', 'Two']).map((s) => s.out), ['One', 'Two']);
  assert.ok(slideSteps(['One', 'Two'])[1].t > 0);
});

test('findMarker finds text typed over several steps, with colours and wrapped blanks in between', () => {
  const steps = [{ t: 0, out: '$ ' }, { t: 1, out: 'sh' }, { t: 2, out: '\x1b[32masum\x1b[0m\x1b[3C-a' }, { t: 3, out: '\r\n256' }, { t: 4, out: 'OK' }];
  assert.equal(findMarker(steps, 'shasum -a 256'), 3);
  assert.equal(findMarker(steps, 'OK'), 4);
  assert.equal(findMarker(steps, 'never'), -1);
});

test('findMarker starts looking after a given step, so a repeated text can be cued twice', () => {
  const steps = [{ t: 0, out: 'curl a' }, { t: 1, out: 'x' }, { t: 2, out: 'curl b' }];
  assert.equal(findMarker(steps, 'curl'), 0);
  assert.equal(findMarker(steps, 'curl', 0), 2);
});

test('sectionPicture joins a section\'s recordings in order and keeps each step\'s place in its own recording', () => {
  const casts = { a: cast([0, 'one'], [1, 'two']), b: cast([0, 'three']) };
  assert.equal(sectionPicture({ n: 2, slide: null, casts: ['p'] }, () => cast([0, 'a'], [9, 'b'])).steps[1].pause, true, 'a long pause stays marked');
  const p = sectionPicture({ n: 2, slide: null, casts: ['a', 'b'] }, (name) => casts[name]);
  assert.deepEqual(p.steps.map((s) => [s.cast, s.k, s.out]), [['a', 0, 'one'], ['a', 1, 'two'], ['b', 0, 'three']]);
  assert.ok(p.steps[2].t > p.steps[1].t);
  assert.deepEqual(sectionPicture({ n: 1, slide: ['x'], casts: [] }, null).steps.map((s) => s.out), ['x']);
});

test('cueSteps finds each cue after the one before it, and names the cue whose text never shows', () => {
  const steps = [{ t: 0, out: 'curl' }, { t: 1, out: 'OK' }, { t: 2, out: 'curl' }];
  assert.deepEqual(cueSteps(3, [{ marker: null }, { marker: 'curl' }, { marker: 'curl' }], steps), [null, 0, 2]);
  assert.throws(() => cueSteps(3, [{ marker: 'OK' }, { marker: 'nope' }], steps), /section 3: "nope" does not appear after "OK"/);
  assert.throws(() => cueSteps(3, [{ marker: 'OK' }, { marker: null }], steps), /section 3.*first/);
});

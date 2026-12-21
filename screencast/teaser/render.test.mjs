// SPDX-License-Identifier: Apache-2.0
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { effectFilter, shotArgs } from './render.mjs';

const entry = (more = {}) => ({ id: 's01', frames: 45, effect: 'cut', source: { card: 'logo' }, ...more });

test('every effect is a filter from [v] to [o]', () => {
  for (const e of ['cut', 'push-in', 'pull-out', 'flash', 'slide-left', 'slide-up', 'glitch']) {
    const f = effectFilter(e, 30);
    assert.match(f, /^\[v\]|\[bg\]/); assert.match(f, /\[o\]$/);
  }
  assert.throws(() => effectFilter('spin', 30), /unknown effect spin/);
});

test('a shot is exactly its frames, from the looped picture, at 2560x1440', () => {
  const a = shotArgs(entry(), { picture: 'p.png', outFile: 'o.mp4' });
  assert.equal(a[a.indexOf('-frames:v') + 1], '45');
  assert.deepEqual(a.slice(a.indexOf('-loop'), a.indexOf('-loop') + 6), ['-loop', '1', '-framerate', '30', '-i', 'p.png']);
  assert.match(a[a.indexOf('-filter_complex') + 1], /scale=2560:1440/);
});

test('a crop in layout pixels is cut from the 4/3 larger picture', () => {
  const a = shotArgs(entry({ source: { crop: { x: 300, y: 150, w: 1280, h: 720 } } }), { picture: 'p.png', outFile: 'o.mp4' });
  assert.match(a[a.indexOf('-filter_complex') + 1], /crop=1707:960:400:200,scale=2560:1440/);
});

test('a text layer goes over the moving picture and fades in', () => {
  const a = shotArgs(entry(), { picture: 'p.png', text: 't.png', outFile: 'o.mp4' });
  assert.deepEqual(a.filter((x) => x === '-i').length, 2);
  const fc = a[a.indexOf('-filter_complex') + 1];
  assert.match(fc, /\[1:v\]format=rgba,fade=t=in:st=0:d=0\.12:alpha=1\[t\]/);
  assert.match(fc, /\[o\]\[t\]overlay=0:0\[f\]/);
  assert.equal(a[a.indexOf('-map') + 1], '[f]');
});

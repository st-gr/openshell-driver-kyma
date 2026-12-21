// SPDX-License-Identifier: Apache-2.0
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { END_HOLD, FPS, at } from './beats.mjs';
import { timelineFor, validate } from './model.mjs';

const term = (cast, marker, more = {}) => ({ video: '01-try-it', cast, at: marker, ...more });
const env = { stepOf: (src) => (src.at === 'missing' ? -1 : 3) };
// One shot per stretch of the edit (beats.mjs EDITS): 14 s, 16 s and 9.5 s, plus the hold.
const ok = [
  { id: 'a', from: at(33), to: at(40), source: { card: 'logo' }, effect: 'push-in' },
  { id: 'b', from: at(56), to: at(64), source: term('policy', 'example.com'), effect: 'glitch', text: 'Refused.' },
  { id: 'c', from: at(76), to: at(80, 3), source: { card: 'end' }, effect: 'flash' }
];

test('a shot list that covers its stretch without gaps is clean', () => {
  assert.deepEqual(validate(ok, env), []);
});

test('gaps, overlaps, unknown effects and cards are named', () => {
  const bad = [{ ...ok[0], to: at(39) }, { ...ok[1], effect: 'spin' }, { ...ok[2], source: { card: 'poster' } }, { ...ok[2], id: 'd', from: at(80) }];
  const p = validate(bad, env).join('\n');
  assert.match(p, /gap 78\.235–80\.235 s at the end of a stretch/);
  assert.match(p, /b: unknown effect spin/);
  assert.match(p, /d overlaps the shot before it/);
  assert.match(p, /c: unknown card poster/);
});

test('a terminal shot whose text never appears in its recording is named', () => {
  const p = validate([ok[0], { ...ok[1], source: term('policy', 'missing') }, ok[2]], env);
  assert.deepEqual(p, ['b: "missing" does not appear in 01-try-it/policy']);
});

test('a crop must keep the 16:9 frame inside the 1920x1080 layout', () => {
  const crop = (c) => validate([ok[0], { ...ok[1], source: term('policy', 'example.com', { crop: c }) }, ok[2]], env);
  assert.deepEqual(crop({ x: 0, y: 0, w: 1280, h: 720 }), []);
  assert.match(crop({ x: 0, y: 0, w: 1280, h: 700 }).join(), /b: the crop is not 16:9/);
  assert.match(crop({ x: 700, y: 0, w: 1280, h: 720 }).join(), /b: the crop runs past the frame/);
});

test('a shot across a cut of the music is named', () => {
  assert.match(validate([{ ...ok[0], to: at(57) }, ok[1], ok[2]], env).join(), /a: .*not one stretch/);
});

test('the timeline puts shots on frames and holds the end screen past the music', () => {
  const t = timelineFor(ok);
  assert.deepEqual(t.map((s) => s.startFrame), [0, 14 * FPS, 30 * FPS]);
  assert.equal(t[2].frames, 9.5 * FPS + END_HOLD * FPS);
});

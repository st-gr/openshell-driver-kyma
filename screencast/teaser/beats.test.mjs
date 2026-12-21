// SPDX-License-Identifier: Apache-2.0
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BEAT, EDITS, END_HOLD, at, span, toOutput } from './beats.mjs';

test('the grid: 120 BPM, bars of 2 s, each line 15 ms before a kick (its attack measured at 0.25 s + n x 0.5 s)', () => {
  assert.equal(BEAT, 0.5);
  assert.equal(at(0), 0.235);
  assert.equal(at(33, 2), 67.235);
});

test('the edit: break 2, the brightest groove, the outro to the song\'s own end, all on bar lines', () => {
  assert.deepEqual(EDITS, [{ from: at(33), to: at(40) }, { from: at(56), to: at(64) }, { from: at(76), to: at(80, 3) }]);
  assert.equal(END_HOLD, 1.5);
});

test('song seconds map to output seconds across the cuts', () => {
  assert.equal(toOutput(at(33)), 0);
  assert.equal(toOutput(at(56)), 14);
  assert.equal(toOutput(at(76)), 30);
  assert.throws(() => toOutput(at(45)), /is cut from the teaser/);
});

test('a shot lies in one stretch; frames come from absolute times', () => {
  const a = span(at(56), at(56, 1)); const b = span(at(56, 1), at(56, 2));
  assert.equal(a.startFrame, 14 * 30);
  assert.equal(a.startFrame + a.frames, b.startFrame);
  assert.throws(() => span(at(39), at(57)), /not one stretch/);
});

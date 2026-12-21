// SPDX-License-Identifier: Apache-2.0
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkSong, musicFilter } from './assemble.mjs';

test('the song must be the expected track', () => {
  assert.doesNotThrow(() => checkSong(163.25));
  assert.throws(() => checkSong(105.6), /the song is 105\.6 s, expected 163\.3 s \(Palmtrees/);
});

test('the music is the three stretches joined with 20 ms crossfades centred on the cuts, then silence', () => {
  const f = musicFilter(1, 41);
  assert.match(f, /^\[1:a\]atrim=start=66\.235:end=80\.245,asetpts=PTS-STARTPTS\[m0\]/);
  assert.match(f, /\[1:a\]atrim=start=112\.225:end=128\.245,asetpts=PTS-STARTPTS\[m1\]/);
  assert.match(f, /\[1:a\]atrim=start=152\.225:end=161\.735,asetpts=PTS-STARTPTS\[m2\]/);
  assert.match(f, /\[m0\]\[m1\]acrossfade=d=0\.02\[x1\];\[x1\]\[m2\]acrossfade=d=0\.02,apad,atrim=end=41\.000\[a\]$/);
});

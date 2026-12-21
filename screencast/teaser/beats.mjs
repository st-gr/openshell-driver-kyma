// SPDX-License-Identifier: Apache-2.0
// Adapted from sail-proxy's screencast/teaser/beats.mjs (same author), licensed for this repository under Apache-2.0.
//
// The music of the teaser: "Palmtrees" by The Brothers Records (YouTube Audio Library), 120 BPM, kick on every beat
// from 0.25 s, bars of 2 s, sections of 8 bars. Measured bar by bar (bass, mids, highs, kick pattern):
//   0:00 beat · 0:16 break 1 · 0:32 beat · 0:48 bright beat · 1:04 break 2 (riser in its last bar) ·
//   1:20 beat under a closing filter (dull at 1:28–1:36, opening again) · 1:52 the brightest groove · 2:24 outro,
//   thinner from 2:32 · 2:40.2 the music stops on its own, the last note gone by 2:41.5.
// The teaser plays three stretches, cut on bar lines: break 2 from its emptiest bar for the opening, the brightest
// groove for the fast part (instead of the filtered beat after 1:20), the outro to the song's own end under the end
// screen. Shot times are song seconds; they become output frames from absolute times, so rounding never adds up.
export const BPM = 120;
export const BEAT = 60 / BPM;
export const BAR = 4 * BEAT;
export const FPS = 30;
export const SONG_SECONDS = 163.25;
// The kick's attack starts at 0.25 s + n x 0.5 s (measured on downbeats across the song); every grid line is 15 ms
// earlier, so a cut's 20 ms crossfade is over before the kick, and the picture changes a moment before the beat.
const FIRST_BEAT = 0.235;
// The end screen stays this long after the last note: time to read it, and for YouTube's end screen.
export const END_HOLD = 1.5;

export const at = (bar, beat = 0) => Math.round((FIRST_BEAT + bar * BAR + beat * BEAT) * 1000) / 1000;
export const EDITS = [{ from: at(33), to: at(40) }, { from: at(56), to: at(64) }, { from: at(76), to: at(80, 3) }];
export const frameOf = (seconds) => Math.round(seconds * FPS);

// The stretch holding [from, to], with the output second it starts at.
function stretchOf(from, to) {
  let offset = 0;
  for (const e of EDITS) {
    if (from >= e.from && to <= e.to) return { e, offset };
    offset += e.to - e.from;
  }
  return null;
}

export function toOutput(song) {
  const s = stretchOf(song, song);
  if (!s) throw new Error(`song time ${song} s is cut from the teaser`);
  return s.offset + song - s.e.from;
}

export function span(from, to) {
  const s = stretchOf(from, to);
  if (!s) throw new Error(`${from}–${to} s is not one stretch of the music: a shot across a cut, or one that is cut out`);
  const startFrame = frameOf(s.offset + from - s.e.from);
  return { startFrame, frames: frameOf(s.offset + to - s.e.from) - startFrame };
}

// SPDX-License-Identifier: Apache-2.0
// Adapted from sail-proxy's screencast/teaser/model.mjs (same author), licensed for this repository under Apache-2.0.
//
// The teaser's shot list as data: each shot names its song-time stretch, its picture (a card, or a terminal screen
// of a recorded cast, found by text that appears on it), its effect and an optional punch line over it.
// validate() lists what would render wrong; timelineFor() places the shots on output frames.
import { EDITS, END_HOLD, FPS, span } from './beats.mjs';

export const EFFECTS = ['cut', 'push-in', 'pull-out', 'flash', 'slide-left', 'slide-up', 'glitch'];
export const CARDS = ['logo', 'plain', 'tagline', 'end'];
const EPS = 1e-6;
const LENGTH = { min: 30, max: 45 };

function sourceProblems(s, { stepOf }) {
  const src = s.source ?? {}; const out = [];
  if (src.card != null) { if (!CARDS.includes(src.card)) out.push(`${s.id}: unknown card ${src.card}`); }
  else if (src.cast) { if (stepOf(src) < 0) out.push(`${s.id}: "${src.at}" does not appear in ${src.video}/${src.cast}`); }
  else out.push(`${s.id}: a source needs a card or a cast`);
  const c = src.crop;
  if (c) {
    if (Math.abs(c.w / c.h - 16 / 9) > 0.01) out.push(`${s.id}: the crop is not 16:9`);
    if (c.x < 0 || c.y < 0 || c.x + c.w > 1920 || c.y + c.h > 1080) out.push(`${s.id}: the crop runs past the frame`);
  }
  return out;
}

export function validate(shots, env) {
  const out = []; const sorted = [...shots].sort((a, b) => a.from - b.from);
  for (const s of sorted) {
    if (!(s.to > s.from)) out.push(`${s.id}: ends before it starts`);
    if (!EFFECTS.includes(s.effect)) out.push(`${s.id}: unknown effect ${s.effect} (${EFFECTS.join(', ')})`);
    out.push(...sourceProblems(s, env));
    try { span(s.from, s.to); } catch (e) { out.push(`${s.id}: ${e.message}`); }
  }
  // Every stretch of the music is covered, without gaps or overlaps.
  for (const e of EDITS) {
    let cursor = e.from;
    for (const s of sorted.filter((x) => x.from >= e.from - EPS && x.from < e.to - EPS)) {
      if (s.from > cursor + EPS) out.push(`gap ${cursor}–${s.from} s before ${s.id}`);
      else if (s.from < cursor - EPS) out.push(`${s.id} overlaps the shot before it (${s.from} < ${cursor} s)`);
      cursor = Math.max(cursor, s.to);
    }
    if (cursor < e.to - EPS) out.push(`gap ${cursor}–${e.to} s at the end of a stretch`);
  }
  const seconds = Math.round(EDITS.reduce((n, e) => n + e.to - e.from, 0) + END_HOLD);
  if (seconds < LENGTH.min || seconds > LENGTH.max) out.push(`${seconds} s long: the teaser is ${LENGTH.min} to ${LENGTH.max} s`);
  return out;
}

// The last shot, the end screen, is held END_HOLD seconds past the music.
export function timelineFor(shots) {
  const t = [...shots].sort((a, b) => a.from - b.from).map((s) => ({ ...s, ...span(s.from, s.to) }));
  t.at(-1).frames += END_HOLD * FPS;
  return t;
}

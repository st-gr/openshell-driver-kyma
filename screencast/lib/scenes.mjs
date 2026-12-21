// SPDX-License-Identifier: Apache-2.0
// What a section shows, as steps { t, out }: `out` is terminal output or a slide's next line, t the second it
// appears at. Each step is drawn once (render.mjs) and placed on the video's time axis (layout.mjs).
const FRAME = 1 / 30;
const SLIDE_PACE = 0.6;
const round = (n) => Math.round(n * 1000) / 1000;

// Gaps longer than `idle` seconds are shortened to it, and the step after one is marked `pause`; output closer than one video frame to the step before joins it.
export function castSteps(text, { idle = 1.5 } = {}) {
  const [header, ...events] = text.trim().split('\n').map((l) => JSON.parse(l));
  const steps = []; let t = 0; let prev = null;
  for (const [at, kind, out] of events) {
    if (kind !== 'o') continue;
    const gap = prev === null ? 0 : at - prev; prev = at;
    t += Math.min(gap, idle);
    const last = steps[steps.length - 1];
    if (last && t - last.t < FRAME) last.out += out; else steps.push({ t: round(t), out, ...(gap > idle && { pause: true }) });
  }
  return { cols: header.width, rows: header.height, steps };
}

export const slideSteps = (lines) => lines.map((out, i) => ({ t: round(i * SLIDE_PACE), out }));

// Escape codes and blanks are left out on both sides: a full-screen client draws a blank as a cursor move, and a
// long line wraps at the terminal's edge.
const plain = (s) => s.replace(/\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07]*\x07|\s/g, '');

// The step after `after` that completes the marker's text, or -1.
export function findMarker(steps, marker, after = -1) {
  const want = plain(marker); let seen = '';
  for (let i = after + 1; i < steps.length; i++) { seen += plain(steps[i].out); if (seen.includes(want)) return i; }
  return -1;
}

// A section's steps: its slide's lines, or its recordings one after the other (cast and k: which event of which one).
export function sectionPicture({ slide, casts }, readCast) {
  if (slide) return { steps: slideSteps(slide) };
  const steps = []; const sizes = {}; let from = 0;
  for (const cast of casts) {
    const c = castSteps(readCast(cast)); sizes[cast] = { cols: c.cols, rows: c.rows, outputs: c.steps.map((s) => s.out) };
    c.steps.forEach((s, k) => steps.push({ t: round(from + s.t), out: s.out, cast, k, ...(s.pause && { pause: true }) }));
    from = steps[steps.length - 1].t + 1;
  }
  return { steps, sizes };
}

// The step each of a section's cues belongs to: null for the section's start.
export function cueSteps(n, cues, steps) {
  let last = -1; let before = 'its start';
  return cues.map(({ marker }) => {
    if (marker === null) { if (last >= 0) throw new Error(`section ${n}: a cue without a text must come first`); return null; }
    const i = findMarker(steps, marker, last);
    if (i < 0) throw new Error(`section ${n}: "${marker}" does not appear after ${before}`);
    last = i; before = `"${marker}"`;
    return i;
  });
}

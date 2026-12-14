// SPDX-License-Identifier: Apache-2.0
// The video's time axis: a card before every section, the section's steps at their own pace, and the narration. The
// picture waits for the narrator, never the other way round: a step with a cue shows when its sentence starts, the
// sentence starts after the one before it has ended, and a section ends after its last sentence.
export const TIMES = { intro: 5, card: 3, lead: 0.8, gap: 0.35, tail: 0.6, hold: 1.2, outro: 8, recapLead: 1, recapTail: 2 };
const round = (n) => Math.round(n * 1000) / 1000;

// sections: [{ n, times: the second each step shows at, cues: [{ step: index or null for the section's start, seconds }] }]
export function layout({ sections, recapSeconds }) {
  const pieces = [{ scene: 'intro', start: 0 }]; const cues = []; const starts = [];
  let t = TIMES.intro; let spokenUntil = 0;
  const speak = (start, seconds) => { cues.push({ start: round(start), end: round(start + seconds) }); spokenUntil = start + seconds; };
  for (const { n, times, cues: wanted } of sections) {
    starts.push({ n, start: round(t) });
    pieces.push({ scene: 'card', n, start: round(t) });
    const pending = [...wanted];
    while (pending.length && pending[0].step === null) speak(Math.max(t + TIMES.lead, spokenUntil + TIMES.gap), pending.shift().seconds);
    let shift = t + TIMES.card;
    times.forEach((time, i) => {
      while (pending.length && pending[0].step === i) {
        const start = Math.max(time + shift, spokenUntil + TIMES.gap);
        shift = Math.max(shift, round(start) - time);
        speak(round(start), pending.shift().seconds);
        if (pending[0]?.step === i) throw new Error(`section ${n}: two cues on one step of the picture`);
      }
      t = time + shift;
      pieces.push({ scene: 'step', n, i, start: round(t) });
    });
    if (pending.length) throw new Error(`section ${n}: its cues are not in the order the picture shows them`);
    t = Math.max(t + TIMES.hold, spokenUntil + TIMES.tail);
  }
  const outroStart = round(t);
  pieces.push({ scene: 'outro', start: outroStart });
  const recap = { start: round(t + TIMES.recapLead), end: round(t + TIMES.recapLead + recapSeconds) };
  const total = round(Math.max(t + TIMES.outro, recap.end + TIMES.recapTail));
  pieces.forEach((p, i) => { p.seconds = round((pieces[i + 1]?.start ?? total) - p.start); });
  return { pieces, cues, recap, sections: starts, outroStart, total };
}

export function stamp(seconds) {
  const ms = Math.round(seconds * 1000); const two = (n) => String(n).padStart(2, '0');
  return `${two(Math.floor(ms / 3600000))}:${two(Math.floor(ms / 60000) % 60)}:${two(Math.floor(ms / 1000) % 60)}.${String(ms % 1000).padStart(3, '0')}`;
}
export const vtt = (cues) => ['WEBVTT', '', ...cues.flatMap((c) => [`${stamp(c.start)} --> ${stamp(c.end)}`, c.text, ''])].join('\n');

const label = (s) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
export const chaptersText = (chapters) => chapters.map((c) => `${label(c.t)} ${c.title}\n`).join('');
export const ffmetadata = (chapters, total) => [';FFMETADATA1', ...chapters.flatMap((c, i) => ['[CHAPTER]', 'TIMEBASE=1/1000', `START=${Math.round(c.t * 1000)}`,
  `END=${Math.round((chapters[i + 1]?.t ?? total) * 1000)}`, `title=${c.title.replace(/[=;#\\]/g, '\\$&')}`]), ''].join('\n');

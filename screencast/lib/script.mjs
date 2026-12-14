// SPDX-License-Identifier: Apache-2.0
// Adapted from sail-proxy's screencast/lib/script.mjs and narration-check.mjs (same author), licensed for this
// repository under Apache-2.0.
//
// videos/<video>/script.md: front matter (flat keys, and `sections:` lines `  - n | title | outcome | picture`, the
// picture being `slide` or `cast a, b`), then "Spoken script", a "Slide <n>" list per slide section, "Recap and
// next" and "Pronunciation". A spoken paragraph opens with its cue: [2] starts with section 2, [2 "some text"] when
// that text appears in the section's picture, so a retake with other timings needs no new cues.
const REQUIRED = ['video', 'title', 'subtitle', 'kicker', 'voice', 'next'];
const RECAP_WORDS = [15, 70];

function part(body, name) {
  const m = new RegExp(`(?:^|\\n)## ${name}\\n([\\s\\S]*?)(?=\\n## |$)`).exec(body);
  return m ? m[1].trim() : '';
}

const oneLine = (text) => text.replace(/\s+/g, ' ').trim();

function cue(paragraph) {
  const m = /^\[(\d+)(?: "([^"]+)")?\]\s+([\s\S]+)$/.exec(paragraph);
  if (!m) throw new Error(`paragraph without a cue ([section] or [section "text on screen"]): "${paragraph.slice(0, 40)}"`);
  return { section: Number(m[1]), marker: m[2] ?? null, text: oneLine(m[3]) };
}

export function parseScript(text) {
  const m = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(text.replace(/\r\n/g, '\n'));
  if (!m) throw new Error('missing front matter (--- fences)');
  const [, front, body] = m;
  const meta = {}; const sections = [];
  for (const line of front.split('\n')) {
    const s = /^\s+-\s+(\d+)\s*\|\s*([^|]+?)\s*\|\s*([^|]+?)\s*\|\s*(.+?)\s*$/.exec(line);
    const kv = /^(\w+):\s*(.*)$/.exec(line);
    if (s) {
      const n = Number(s[1]); const casts = /^cast\s+(.+)$/.exec(s[4]);
      if (s[4] !== 'slide' && !casts) throw new Error(`section ${n}: the picture is "slide" or "cast <name>, …", not "${s[4]}"`);
      sections.push({ n, title: s[2], outcome: s[3],
        slide: casts ? null : part(body, `Slide ${n}`).split('\n').map((l) => l.replace(/^-\s+/, '').trim()).filter(Boolean),
        casts: casts ? casts[1].split(',').map((c) => c.trim()) : [] });
    } else if (kv && kv[1] !== 'sections') meta[kv[1]] = kv[2].trim();
  }
  return {
    meta, sections,
    cues: part(body, 'Spoken script').split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean).map(cue),
    recap: oneLine(part(body, 'Recap and next')),
    pronunciation: part(body, 'Pronunciation')
  };
}

export const wordCount = (text) => text.split(/\s+/).filter(Boolean).length;

// What would stop a build or leave a hole in the video; casts is the set of cast names the video has.
export function problemsOf(name, { meta, sections, cues, recap }, casts) {
  const out = REQUIRED.filter((k) => !meta[k]).map((k) => `front matter lacks "${k}"`);
  if (meta.video && meta.video !== name) out.push(`video "${meta.video}" does not match the folder`);
  if (!sections.length) out.push('no sections');
  sections.forEach((s, i) => {
    if (s.n !== i + 1) out.push(`section ${s.n} is out of order (expected ${i + 1})`);
    if (s.slide && !s.slide.length) out.push(`section ${s.n} is a slide, but "## Slide ${s.n}" is missing or empty`);
    for (const c of s.casts) if (!casts.has(c)) out.push(`no videos/${name}/casts/${c}.cast (section ${s.n})`);
    if (!cues.some((c) => c.section === s.n)) out.push(`section ${s.n} has no cue`);
  });
  cues.forEach((c, i) => {
    if (!sections.some((s) => s.n === c.section)) out.push(`cue for section ${c.section}, which does not exist`);
    if (i && c.section < cues[i - 1].section) out.push(`a cue for section ${c.section} follows one for section ${cues[i - 1].section}`);
  });
  const words = wordCount(recap);
  if (words < RECAP_WORDS[0] || words > RECAP_WORDS[1]) out.push(`the recap has ${words} words, expected ${RECAP_WORDS.join(' to ')}`);
  return out;
}

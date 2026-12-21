// SPDX-License-Identifier: Apache-2.0
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseScript, problemsOf } from './script.mjs';

const SCRIPT = `---
video: 01-try-it
title: Try it in 15 minutes
subtitle: OpenShell on your Kyma cluster
kicker: OpenShell on Kyma
voice: marin
next: Review before you deploy
sections:
  - 1 | What you get | A sandbox for Claude Code | slide
  - 2 | Download | The script and its checksum | cast download, check
---

## Spoken script

[1] You get a sandbox.

[1 "Your own models"] It uses your own models,
on two lines.

[2 "shasum -a 256"] Check the download.

## Slide 1
- Claude Code in a sandbox
- Your own models

## Recap and next
That was the whole installation, from the download to the first answer of Claude Code. Next, review what the script deploys.

## Pronunciation
Kyma = Keema
`;

test('parseScript reads the front matter, the sections with their picture, the cues and the slides', () => {
  const s = parseScript(SCRIPT);
  assert.equal(s.meta.title, 'Try it in 15 minutes');
  assert.deepEqual(s.sections, [
    { n: 1, title: 'What you get', outcome: 'A sandbox for Claude Code', slide: ['Claude Code in a sandbox', 'Your own models'], casts: [] },
    { n: 2, title: 'Download', outcome: 'The script and its checksum', slide: null, casts: ['download', 'check'] }
  ]);
  assert.deepEqual(s.cues, [
    { section: 1, marker: null, text: 'You get a sandbox.' },
    { section: 1, marker: 'Your own models', text: 'It uses your own models, on two lines.' },
    { section: 2, marker: 'shasum -a 256', text: 'Check the download.' }
  ]);
  assert.match(s.recap, /^That was the whole/);
  assert.equal(s.pronunciation, 'Kyma = Keema');
});

test('a paragraph without a cue, and a section line without a picture, are refused', () => {
  assert.throws(() => parseScript(SCRIPT.replace('[1] You', 'You')), /without a cue/);
  assert.throws(() => parseScript(SCRIPT.replace('| slide', '| film')), /section 1.*slide.*cast/);
});

test('a complete script has no problems', () => {
  assert.deepEqual(problemsOf('01-try-it', parseScript(SCRIPT), new Set(['download', 'check'])), []);
});

test('problemsOf names a missing cast, a silent section, an unknown section and a short recap', () => {
  const s = parseScript(SCRIPT.replace('[2 "shasum -a 256"]', '[3]').replace(/That was[\s\S]*?deploys\./, 'Done.'));
  const p = problemsOf('01-other', s, new Set(['download'])).join('\n');
  assert.match(p, /does not match the folder/);
  assert.match(p, /no videos\/01-other\/casts\/check\.cast/);
  assert.match(p, /section 2 has no cue/);
  assert.match(p, /cue for section 3, which does not exist/);
  assert.match(p, /recap has 1 words/);
});

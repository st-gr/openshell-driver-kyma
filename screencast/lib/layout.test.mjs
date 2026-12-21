// SPDX-License-Identifier: Apache-2.0
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { layout, TIMES, stamp, captions, vtt, chaptersText, ffmetadata } from './layout.mjs';

const section = (n, times, cues) => ({ n, times, cues });
const speechOf = (l) => l.cues.map((c) => [c.start, c.end]);

test('the order is intro, card and picture of each section, outro, without a gap', () => {
  const l = layout({ sections: [section(1, [0, 1], [{ step: null, seconds: 2 }]), section(2, [0], [{ step: null, seconds: 1 }])], recapSeconds: 5 });
  assert.deepEqual(l.pieces.map((p) => p.scene), ['intro', 'card', 'step', 'step', 'card', 'step', 'outro']);
  l.pieces.forEach((p, i) => assert.ok(Math.abs(p.start - (i ? l.pieces[i - 1].start + l.pieces[i - 1].seconds : 0)) < 1e-6));
  assert.ok(Math.abs(l.total - l.pieces.at(-1).start - l.pieces.at(-1).seconds) < 1e-6);
});

test('a cue on a step starts when that step shows', () => {
  const l = layout({ sections: [section(1, [0, 2, 10], [{ step: null, seconds: 1 }, { step: 2, seconds: 3 }])], recapSeconds: 5 });
  const shown = l.pieces.find((p) => p.scene === 'step' && p.i === 2);
  assert.equal(l.cues[1].start, shown.start);
});

test('the picture waits for the narrator: a step with a cue does not show before the sentence before it ends', () => {
  const l = layout({ sections: [section(1, [0, 1, 1.5], [{ step: null, seconds: 8 }, { step: 1, seconds: 2 }])], recapSeconds: 5 });
  const [a, b] = speechOf(l);
  assert.ok(Math.abs(b[0] - a[1] - TIMES.gap) < 1e-6);
  const s1 = l.pieces.find((p) => p.scene === 'step' && p.i === 1); const s2 = l.pieces.find((p) => p.scene === 'step' && p.i === 2);
  assert.equal(s1.start, b[0]);
  assert.ok(Math.abs(s2.start - s1.start - 0.5) < 1e-6, 'the steps after it keep their distance');
});

test('a screen the recording paused on stays until its sentence has ended', () => {
  const cues = [{ step: 0, seconds: 10 }];
  const shows = (pauses) => layout({ sections: [{ ...section(1, [0, 0.5, 2], cues), pauses }], recapSeconds: 5 }).pieces.filter((p) => p.scene === 'step').map((p) => p.start);
  const [a, b, c] = shows([2]); const said = layout({ sections: [section(1, [0], cues)], recapSeconds: 5 }).cues[0].end;
  assert.ok(Math.abs(b - a - 0.5) < 1e-6, 'other steps keep their pace');
  assert.ok(Math.abs(c - said - TIMES.gap) < 1e-6);
  assert.ok(shows([])[2] < said, 'without the pause it moves on');
});

test('a section never ends before its last sentence, so nothing is cut off', () => {
  const l = layout({ sections: [section(1, [0], [{ step: 0, seconds: 30 }]), section(2, [0], [{ step: null, seconds: 1 }])], recapSeconds: 5 });
  const card2 = l.pieces.filter((p) => p.scene === 'card')[1];
  assert.ok(card2.start >= l.cues[0].end);
});

test('the outro holds the whole recap', () => {
  const l = layout({ sections: [section(1, [0], [{ step: null, seconds: 1 }])], recapSeconds: 25 });
  assert.ok(l.recap.start > l.outroStart && l.recap.end < l.total);
});

test('cues that go back in the picture are refused, naming the section', () => {
  assert.throws(() => layout({ sections: [section(4, [0, 1, 2], [{ step: 2, seconds: 1 }, { step: 1, seconds: 1 }])], recapSeconds: 1 }), /section 4.*order/);
});

test('subtitles, chapters and chapter metadata', () => {
  assert.equal(stamp(3725.5), '01:02:05.500');
  assert.equal(stamp(59.9996), '00:01:00.000');
  assert.equal(vtt([{ start: 1, end: 2.5, text: 'Hi.' }]), 'WEBVTT\n\n00:00:01.000 --> 00:00:02.500\nHi.\n');
  assert.equal(chaptersText([{ t: 0, title: 'Introduction' }, { t: 65.4, title: 'Download' }]), '00:00 Introduction\n01:05 Download\n');
  const meta = ffmetadata([{ t: 0, title: 'A = b; #1' }, { t: 2, title: 'C' }], 5);
  assert.ok(meta.includes('START=0\nEND=2000\ntitle=A \\= b\\; \\#1\n'), meta);
  assert.ok(meta.includes('START=2000\nEND=5000\ntitle=C\n'), meta);
});

test('a paragraph becomes one caption per sentence, each as long as its share of the text, without a gap', () => {
  assert.deepEqual(captions({ start: 10, end: 20, text: 'One two. Version 0.17.0 is here now!' }),
    [{ start: 10, end: 12.286, text: 'One two.' }, { start: 12.286, end: 20, text: 'Version 0.17.0 is here now!' }]);
  assert.deepEqual(captions({ start: 1, end: 2, text: 'Only one' }), [{ start: 1, end: 2, text: 'Only one' }]);
});

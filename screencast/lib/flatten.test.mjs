// SPDX-License-Identifier: Apache-2.0
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { flatten } from './flatten.mjs';

// Every frame is the whole screen as a real terminal shows it, drawn top to bottom: an SVG renderer with a
// weak terminal (cursor jumps, saved positions, 256 colours: what Claude Code draws with) then has nothing to get wrong.
const P = '\x1b[?25l\x1b[H\x1b[2J';
const opts = { cols: 6, rows: 2, colors: { fg: '#E5E7EB', bg: '#0F1720' } };

test('flatten draws each frame as the whole screen after the event', async () => {
  assert.deepEqual(await flatten([[0, 'ab'], [1, '\x1b[1;5Hc']], opts), [[0, `${P}ab\r\n`], [1, `${P}ab  c\r\n`]]);
});

test('flatten drops an event that leaves the screen as it was', async () => {
  assert.deepEqual(await flatten([[0, 'a'], [1, '\x1b[?25h'], [2, 'b']], opts), [[0, `${P}a\r\n`], [2, `${P}ab\r\n`]]);
});

test('flatten keeps 256 and RGB colours and bold, and resets at the end of a row', async () => {
  const [[, f]] = await flatten([[0, '\x1b[38;5;153mx\x1b[0my\x1b[1;38;2;1;2;3mz']], opts);
  assert.equal(f, `${P}\x1b[0;38;5;153mx\x1b[0my\x1b[0;1;38;2;1;2;3mz\x1b[0m\r\n`);
});

test('flatten writes inverse as swapped colours, the defaults spelled out', async () => {
  const [[, f]] = await flatten([[0, '\x1b[7mx']], opts);
  assert.equal(f, `${P}\x1b[0;38;2;15;23;32;48;2;229;231;235mx\x1b[0m\r\n`);
});

test('flatten writes a wide character once', async () => {
  const [[, f]] = await flatten([[0, 'あb']], opts);
  assert.equal(f, `${P}あb\r\n`);
});

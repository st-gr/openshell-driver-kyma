// SPDX-License-Identifier: Apache-2.0
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { card } from './card.mjs';
import { recordCast, castText } from './cast.mjs';

const plain = (s) => s.replace(/\x1b\[[0-9;]*[A-Za-z]/g, '');
const screen = { cols: 110, rows: 30 };

test('a card clears the screen, then draws each title line as five rows of coloured blocks', () => {
  const chunks = card({ title: 'INSTALL' }, screen);
  const text = chunks.join('');
  assert.ok(text.startsWith('\x1b[2J\x1b[H'));
  assert.ok(text.includes('\x1b[?25l'), 'the cursor is hidden while the card shows');
  assert.match(text, /\x1b\[38;2;\d+;\d+;\d+m/);
  const rows = plain(text).split('\n').filter((l) => l.includes('█'));
  assert.equal(rows.length, 5);
});

test('block rows are centred and fit the width; a two-line title has ten rows', () => {
  const rows = plain(card({ title: 'DENIED\nBY DEFAULT' }, screen).join('')).split('\n').filter((l) => l.includes('█'));
  assert.equal(rows.length, 10);
  for (const r of rows) assert.ok(r.trimEnd().length <= screen.cols);
  const lead = (r) => r.length - r.trimStart().length;
  const left = lead(rows[0]); const right = screen.cols - Math.max(...rows.slice(0, 5).map((r) => r.trimEnd().length));
  assert.ok(Math.abs(left - right) <= 2, `left ${left} right ${right}`);
});

test('the subtitle appears once, below the blocks, and everything fits the screen height', () => {
  const lines = plain(card({ title: 'CONNECT', subtitle: 'reach the gateway' }, screen).join('')).split('\n');
  assert.equal(lines.filter((l) => l.includes('reach the gateway')).length, 1);
  assert.ok(lines.findIndex((l) => l.includes('reach the gateway')) > lines.findLastIndex((l) => l.includes('█')));
  assert.ok(lines.length <= screen.rows);
});

test('a letter the block font lacks, or a line wider than the screen, is refused', () => {
  assert.throws(() => card({ title: 'KYMA?' }, screen), /no block letter/);
  assert.throws(() => card({ title: 'CLAUDE CODE' }, screen), /wider than/);
});

test('a card step in a cast writes the card, then Ctrl-L brings the prompt back for the next command', async () => {
  const cast = await recordCast({ cols: 80, rows: 20, env: { HOME: tmpdir() }, commands: [{ card: { title: 'CODE', subtitle: 'next' }, holdMs: 200 }, 'echo after-card'] });
  const text = castText(cast.events);
  assert.match(text, /\x1b\[38;2;/);
  const at = text.indexOf('next');
  assert.ok(at > 0 && text.indexOf('after-card') > at);
  assert.ok(text.indexOf('\x1b[?25h', at) > at, 'the cursor comes back after the card');
  assert.deepEqual(cast.misses, []);
});

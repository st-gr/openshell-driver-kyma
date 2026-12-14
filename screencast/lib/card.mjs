// SPDX-License-Identifier: Apache-2.0
// Title cards between the sections of a cast: the title in block letters with a teal-to-violet gradient, a
// dimmed subtitle under it, centred on a cleared screen. The blocks are U+2588, which the player draws itself,
// so the letters look the same in any font. Returned as chunks (the clear, then one per row), so a recorder can
// write them a moment apart and the card builds up row by row. The cursor is hidden; the caller shows it again.

// 5 x 5, each cell doubled in width on screen (terminal cells are about twice as tall as wide).
const FONT = {
  A: [' ### ', '#   #', '#####', '#   #', '#   #'],
  B: ['#### ', '#   #', '#### ', '#   #', '#### '],
  C: [' ####', '#    ', '#    ', '#    ', ' ####'],
  D: ['#### ', '#   #', '#   #', '#   #', '#### '],
  E: ['#####', '#    ', '#### ', '#    ', '#####'],
  F: ['#####', '#    ', '#### ', '#    ', '#    '],
  I: ['#####', '  #  ', '  #  ', '  #  ', '#####'],
  L: ['#    ', '#    ', '#    ', '#    ', '#####'],
  N: ['#   #', '##  #', '# # #', '#  ##', '#   #'],
  O: [' ### ', '#   #', '#   #', '#   #', ' ### '],
  S: [' ####', '#    ', ' ### ', '    #', '#### '],
  T: ['#####', '  #  ', '  #  ', '  #  ', '  #  '],
  U: ['#   #', '#   #', '#   #', '#   #', ' ### '],
  Y: ['#   #', ' # # ', '  #  ', '  #  ', '  #  ']
};
const SPACE = '      ';
const STOPS = [[0x2d, 0xd4, 0xbf], [0x38, 0xbd, 0xf8], [0xa7, 0x8b, 0xfa]]; // teal, sky, violet
const SUBTITLE = '\x1b[38;2;156;163;175m';
const RESET = '\x1b[0m';

function colourAt(x) {
  const pos = Math.min(Math.max(x, 0), 1) * (STOPS.length - 1);
  const i = Math.min(Math.floor(pos), STOPS.length - 2); const f = pos - i;
  return STOPS[i].map((c, k) => Math.round(c + f * (STOPS[i + 1][k] - c)));
}

// One title line as five strings of '#' and ' ' (screen columns).
function blockRows(line) {
  const rows = ['', '', '', '', ''];
  [...line].forEach((ch, n) => {
    const glyph = ch === ' ' ? null : FONT[ch];
    if (ch !== ' ' && !glyph) throw new Error(`no block letter for "${ch}"`);
    const gap = n > 0 && ch !== ' ' && line[n - 1] !== ' ' ? ' ' : '';
    for (let r = 0; r < 5; r++) rows[r] += gap + (glyph ? glyph[r].replace(/./g, (c) => c + c) : SPACE);
  });
  return rows;
}

export function card({ title, subtitle = '' }, { cols, rows }) {
  const blocks = title.split('\n').map((line) => {
    const r = blockRows(line);
    if (r[0].length > cols) throw new Error(`card line "${line}" is wider than ${cols} columns`);
    return r;
  });
  const height = blocks.length * 5 + (blocks.length - 1) + (subtitle ? 2 : 0);
  const out = [`\x1b[2J\x1b[H\x1b[?25l${'\r\n'.repeat(Math.max(0, Math.floor((rows - height) / 2)))}`];
  blocks.forEach((five, b) => {
    if (b > 0) out.push('\r\n');
    const pad = ' '.repeat(Math.floor((cols - five[0].length) / 2));
    for (const row of five) {
      let line = pad;
      [...row].forEach((c, x) => { line += c === '#' ? `\x1b[38;2;${colourAt(x / Math.max(1, row.length - 1)).join(';')}m█` : ' '; });
      out.push(`${line.trimEnd()}${RESET}\r\n`);
    }
  });
  if (subtitle) out.push(`\r\n${' '.repeat(Math.max(0, Math.floor((cols - subtitle.length) / 2)))}${SUBTITLE}${subtitle}${RESET}`);
  return out;
}

// SPDX-License-Identifier: Apache-2.0
// A cast replayed through a real terminal emulator (xterm.js, headless), each event turned into the whole screen
// it leaves, drawn top to bottom with colours only. svg-term's own terminal gets cursor jumps, saved positions and
// 256 colours wrong (Claude Code's interface is all of them); a frame like this it cannot get wrong.
import xterm from '@xterm/headless';

const { Terminal } = xterm;
const FRAME = '\x1b[?25l\x1b[H\x1b[2J';

// A cell's colour as an SGR code, foreground (base 30) or background (base 40); null for the terminal default.
function colour(mode, value, bg) {
  const base = bg ? 40 : 30;
  if (mode === 'palette') return value < 8 ? `${base + value}` : value < 16 ? `${base + 60 + value - 8}` : `${base + 8};5;${value}`;
  if (mode === 'rgb') return `${base + 8};2;${(value >> 16) & 255};${(value >> 8) & 255};${value & 255}`;
  return null;
}
const mode = (cell, fg) => (fg ? (cell.isFgRGB() ? 'rgb' : cell.isFgPalette() ? 'palette' : 'default') : (cell.isBgRGB() ? 'rgb' : cell.isBgPalette() ? 'palette' : 'default'));

const spell = (c, hex) => (c.mode === 'default' ? { mode: 'rgb', value: parseInt(hex.slice(1), 16) } : c);

function sgr(cell, colors) {
  let fg = { mode: mode(cell, true), value: cell.getFgColor() };
  let bg = { mode: mode(cell, false), value: cell.getBgColor() };
  // Inverse is swapped, with the defaults spelled out: inverse of the default colours is the theme's, the other way round.
  if (cell.isInverse()) [fg, bg] = [spell(bg, colors.bg), spell(fg, colors.fg)];
  const codes = [cell.isBold() && '1', cell.isDim() && '2', cell.isItalic() && '3', cell.isUnderline() && '4',
    colour(fg.mode, fg.value, false), colour(bg.mode, bg.value, true)].filter(Boolean);
  return codes.length ? `0;${codes.join(';')}` : '';
}

function row(line, cols, colors) {
  const cells = [];
  for (let x = 0; x < cols; x++) {
    const cell = line.getCell(x);
    if (cell.getWidth() === 0) continue; // the second half of a wide character
    cells.push({ ch: cell.getChars() || ' ', style: sgr(cell, colors) });
  }
  while (cells.length && cells[cells.length - 1].ch === ' ' && !cells[cells.length - 1].style) cells.pop();
  let out = '';
  let style = '';
  for (const c of cells) {
    if (c.style !== style) { out += c.style ? `\x1b[${c.style}m` : '\x1b[0m'; style = c.style; }
    out += c.ch;
  }
  return style ? `${out}\x1b[0m` : out;
}

export async function flatten(events, { cols, rows, colors }) {
  const term = new Terminal({ cols, rows, allowProposedApi: true, scrollback: 0 });
  const out = [];
  let last = null;
  try {
    for (const [t, s] of events) {
      await new Promise((done) => term.write(s, done));
      const buf = term.buffer.active;
      const lines = [];
      for (let y = 0; y < rows; y++) lines.push(row(buf.getLine(buf.viewportY + y), cols, colors));
      const frame = FRAME + lines.join('\r\n');
      if (frame !== last) out.push([t, frame]);
      last = frame;
    }
  } finally { term.dispose(); }
  return out;
}

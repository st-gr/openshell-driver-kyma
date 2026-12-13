// SPDX-License-Identifier: Apache-2.0
// Fixes for svg-term's output. It writes its own font list (Monaco first) and ignores the theme's, and an SVG shown
// as an image (a README) loads no outside font: the faces go into the SVG as data, as the site's player font.
const FALLBACK = "Menlo,Consolas,'DejaVu Sans Mono',monospace";

export function embedFont(svg, { family, faces }) {
  const rule = /\.b\{font-family:[^}]*\}/;
  if (!rule.test(svg)) throw new Error('embedFont: no font-family rule in the SVG (svg-term changed its output?)');
  const css = faces.map(({ weight, woff2 }) =>
    `@font-face{font-family:'${family}';font-weight:${weight};src:url(data:font/woff2;base64,${Buffer.from(woff2).toString('base64')}) format('woff2')}`).join('');
  return svg.replace(rule, `${css}.b{font-family:'${family}',${FALLBACK}}`);
}

// svg-term draws a cell 1 wide on a column step of 1.002 (and exactly one row high), so a sliver of background
// shows between neighbouring cells: a grid across anything drawn with backgrounds. Grown by a hair, they overlap.
const SEAL = 0.06;
export function sealCells(svg) {
  let n = 0;
  const out = svg.replace(/<rect height="([\d.]+)" width="1" /g, (m, h) => { n++; return `<rect height="${round(+h + SEAL)}" width="${1 + SEAL}" `; });
  if (!n) throw new Error('sealCells: no cell rectangles in the SVG (svg-term changed its output?)');
  // Each row is a <symbol>, which clips what reaches past its box: the overlap into the next row would be cut off.
  return out.replace('<style>', '<style>symbol{overflow:visible}');
}

// Block elements as parts of a cell: [left, top, right, bottom] in fractions of it (shades: the whole cell, faded).
const Q = { ul: [0, 0, 0.5, 0.5], ur: [0.5, 0, 1, 0.5], ll: [0, 0.5, 0.5, 1], lr: [0.5, 0.5, 1, 1] };
const BLOCKS = {
  '▀': [[0, 0, 1, 0.5]], '▄': [[0, 0.5, 1, 1]], '█': [[0, 0, 1, 1]], '▌': [[0, 0, 0.5, 1]], '▐': [[0.5, 0, 1, 1]],
  '▔': [[0, 0, 1, 0.125]], '▕': [[0.875, 0, 1, 1]],
  '▖': [Q.ll], '▗': [Q.lr], '▘': [Q.ul], '▝': [Q.ur], '▚': [Q.ul, Q.lr], '▞': [Q.ur, Q.ll],
  '▙': [Q.ul, Q.ll, Q.lr], '▛': [Q.ul, Q.ur, Q.ll], '▜': [Q.ul, Q.ur, Q.lr], '▟': [Q.ur, Q.ll, Q.lr]
};
for (let k = 1; k <= 7; k++) {
  BLOCKS[String.fromCodePoint(0x2580 + k)] = [[0, 1 - k / 8, 1, 1]]; // ▁ … ▇: the lower k eighths
  BLOCKS[String.fromCodePoint(0x2590 - k)] = [[0, 0, k / 8, 1]]; // ▏ … ▉: the left k eighths
}
const SHADE = { '░': 0.25, '▒': 0.5, '▓': 0.75 };
const GROW = 0.1;
const round = (v) => Math.round(v * 1000) / 1000;
const unescape = (t) => t.replace(/&(lt|gt|quot|#39|amp);/g, (m, e) => ({ lt: '<', gt: '>', quot: '"', '#39': "'", amp: '&' })[e]);
const escape = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// Block elements (title cards, the Claude Code logo) are shapes, not letters: a font draws them shorter than a line,
// so rows show gaps. Each becomes rectangles of its cell in the text's colour, grown by GROW on every side (about a
// pixel): rows are drawn apart, and an overlap smaller than a pixel still shows a seam where they meet.
// cell: the column step, the row height and the font size (a text's y is its row's top plus the font size).
export function blockGlyphs(svg, { width, height, fontSize }) {
  return svg.replace(/<text ([^>]*)>([^<]*)<\/text>/g, (whole, attrs, body) => {
    const chars = [...unescape(body)];
    if (!chars.some((c) => BLOCKS[c] || SHADE[c])) return whole;
    const x0 = +attrs.match(/\bx="([^"]*)"/)[1];
    const y = attrs.match(/\by="([^"]*)"/)[1];
    const rest = attrs.replace(/\s*\b[xy]="[^"]*"/g, '');
    const more = rest ? ` ${rest.trim()}` : '';
    const top = +y - fontSize;
    let out = '';
    let run = '';
    let runAt = 0;
    const flush = () => { if (run) out += `<text x="${round(x0 + runAt * width)}" y="${y}"${more}>${escape(run)}</text>`; run = ''; };
    chars.forEach((c, i) => {
      const parts = BLOCKS[c] ?? (SHADE[c] ? [[0, 0, 1, 1]] : null);
      if (!parts) { if (!run) runAt = i; run += c; return; }
      flush();
      const fade = SHADE[c] ? ` fill-opacity="${SHADE[c]}"` : '';
      for (const [l, t, r, b] of parts) {
        out += `<rect x="${round(x0 + (i + l) * width - GROW)}" y="${round(top + t * height - GROW)}" width="${round((r - l) * width + 2 * GROW)}" height="${round((b - t) * height + 2 * GROW)}"${more}${fade}></rect>`;
      }
    });
    flush();
    return out;
  });
}

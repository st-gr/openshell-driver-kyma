// SPDX-License-Identifier: Apache-2.0
// Renders a video's teaser (videos/<video>/teaser.mjs): sections of a recorded cast, back to back, as an
// animated SVG for the README, in the colours and font of the site's player (docs/.vitepress/theme/custom.css).
// Each frame is first replayed through a real terminal (lib/flatten.mjs): svg-term's own mangles Claude Code.
// The SVG holds the terminal text as text, so the leak refusal (scripts/check-leaks.py) reads it like any file.
//   node teaser.mjs <video>
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { render } from 'svg-term';
import { excerpt, serialize } from './lib/cast.mjs';
import { flatten } from './lib/flatten.mjs';
import { blockGlyphs, embedFont, sealCells } from './lib/svg.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const FONTS = join(here, 'node_modules/@fontsource/jetbrains-mono/files');
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const ANSI = ['#1F2937', '#F87171', '#34D399', '#FBBF24', '#60A5FA', '#C084FC', '#2DD4BF', '#D1D5DB',
  '#6B7280', '#FCA5A5', '#6EE7B7', '#FDE68A', '#93C5FD', '#D8B4FE', '#5EEAD4', '#FFFFFF'];
const FONT_SIZE = 1.67;
const LINE_HEIGHT = 1.15;
const theme = {
  ...Object.fromEntries(ANSI.map((c, i) => [i, hex(c)])),
  background: hex('#0F1720'), text: hex('#E5E7EB'), bold: hex('#FFFFFF'), cursor: hex('#2DD4BF'),
  fontSize: FONT_SIZE, lineHeight: LINE_HEIGHT, fontFamily: 'monospace' // svg-term ignores this; embedFont sets the font
};

const video = process.argv[2];
if (!video) { console.error('usage: node teaser.mjs <video>'); process.exit(2); }
const dir = join(here, 'videos', video);
const { teaser } = await import(pathToFileURL(join(dir, 'teaser.mjs')).href);
const text = readFileSync(join(dir, 'casts', `${teaser.cast}.cast`), 'utf8');
const [first, ...rest] = text.trim().split('\n');
const header = JSON.parse(first);
const events = rest.map((l) => JSON.parse(l)).map(([t, , s]) => [t, s]);
const cut = excerpt(events, teaser.sections, { idle: header.idle_time_limit ?? 2 });
const frames = await flatten(cut, { cols: header.width, rows: header.height, colors: { fg: '#E5E7EB', bg: '#0F1720' } });
// The hold at the end (an empty event) leaves the screen as it was, so flatten drops it: it comes back here.
frames.push([cut[cut.length - 1][0], frames[frames.length - 1][1]]);
const { idle_time_limit: _cap, ...plain } = header;
// svg-term steps columns by 0.6 em (a monospace advance) and rows by the line height.
const cell = { width: FONT_SIZE * 0.6, height: FONT_SIZE * LINE_HEIGHT, fontSize: FONT_SIZE };
const svg = embedFont(blockGlyphs(sealCells(render(serialize(plain, frames), { theme, window: false })), cell), {
  family: 'JetBrains Mono', // SIL Open Font License 1.1: free to embed
  faces: [400, 700].map((weight) => ({ weight, woff2: readFileSync(join(FONTS, `jetbrains-mono-latin-${weight}-normal.woff2`)) }))
});
writeFileSync(join(dir, teaser.out), svg);
console.log(`teaser ${video}: ${cut.length} events, ${cut[cut.length - 1][0].toFixed(1)} s, ${(svg.length / 1024).toFixed(0)} KiB`);

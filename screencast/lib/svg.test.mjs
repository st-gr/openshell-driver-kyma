// SPDX-License-Identifier: Apache-2.0
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { blockGlyphs, embedFont, sealCells } from './svg.mjs';

// svg-term writes its own font list; an SVG shown as an image loads no outside font, so the face travels inside.
test('embedFont puts the faces in the SVG and makes them its font', () => {
  const svg = "<svg><style>.a{fill:red}.b{font-family:Monaco,Consolas,monospace}.c{fill:blue}</style></svg>";
  const out = embedFont(svg, { family: 'JetBrains Mono', faces: [{ weight: 400, woff2: Buffer.from('R') }, { weight: 700, woff2: Buffer.from('B') }] });
  assert.ok(out.includes("@font-face{font-family:'JetBrains Mono';font-weight:400;src:url(data:font/woff2;base64,Ug==) format('woff2')}"));
  assert.ok(out.includes("font-weight:700;src:url(data:font/woff2;base64,Qg==)"));
  assert.ok(out.includes(".b{font-family:'JetBrains Mono',Menlo,Consolas,'DejaVu Sans Mono',monospace}"));
  assert.ok(!out.includes('Monaco'));
});

test('embedFont throws when svg-term no longer writes the font rule it replaces', () => {
  assert.throws(() => embedFont('<svg><style>.a{fill:red}</style></svg>', { family: 'X', faces: [] }), /no font-family rule/);
});

// svg-term draws a cell 1 wide on a column step of 1.002 (and exactly one row high): a sliver of background shows
// between neighbours, a grid across a title card. Each cell grows by a hair, so neighbours overlap instead.
test('sealCells grows the cell rectangles so they overlap, and leaves the canvas alone', () => {
  const svg = '<svg><rect width="1100" height="651.3" class="a"></rect><rect height="1.92" width="1" x="17.034" y="0" class="c"></rect></svg>';
  assert.equal(sealCells(svg), '<svg><rect width="1100" height="651.3" class="a"></rect><rect height="1.98" width="1.06" x="17.034" y="0" class="c"></rect></svg>');
});

// Each row is a <symbol>, and a symbol clips what reaches past its box: the overlap into the next row would be cut.
test('sealCells lets the rows draw past their box', () => {
  const svg = '<svg><style>.a{fill:red}</style><rect height="1.92" width="1" x="0" y="0" class="c"></rect></svg>';
  assert.ok(sealCells(svg).startsWith('<svg><style>symbol{overflow:visible}.a{fill:red}</style>'));
});

test('sealCells throws when svg-term no longer writes cells 1 wide', () => {
  assert.throws(() => sealCells('<svg><rect width="1100" height="651.3"></rect></svg>'), /no cell rectangles/);
});

// Block elements (█ ▀ ▌ ▛ ▘ …: title cards, the Claude Code logo) are shapes, not letters: a font draws them shorter
// than a line, so rows show gaps. They become rectangles of the cell, in the text's colour, grown by 0.1 on every
// side (about a pixel) so neighbouring rows and columns overlap; the rest stays text.
const cell = { width: 1, height: 2, fontSize: 1.5 };
test('blockGlyphs draws a full block as the whole cell and keeps the letters around it', () => {
  assert.equal(blockGlyphs('<text x="0" y="1.5" class="c">a█b</text>', cell),
    '<text x="0" y="1.5" class="c">a</text><rect x="0.9" y="-0.1" width="1.2" height="2.2" class="c"></rect><text x="2" y="1.5" class="c">b</text>');
});

test('blockGlyphs draws quadrants and halves as their parts of the cell', () => {
  assert.equal(blockGlyphs('<text x="2" y="1.5" class="c">▘▐</text>', cell),
    '<rect x="1.9" y="-0.1" width="0.7" height="1.2" class="c"></rect><rect x="3.4" y="-0.1" width="0.7" height="2.2" class="c"></rect>');
});

test('blockGlyphs keeps escaped text and leaves text without blocks alone', () => {
  assert.equal(blockGlyphs('<text x="0" y="1.5" class="c">&lt;█</text><text x="5" y="1.5">plain</text>', cell),
    '<text x="0" y="1.5" class="c">&lt;</text><rect x="0.9" y="-0.1" width="1.2" height="2.2" class="c"></rect><text x="5" y="1.5">plain</text>');
});

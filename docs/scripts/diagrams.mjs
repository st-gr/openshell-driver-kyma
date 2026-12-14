// SPDX-License-Identifier: Apache-2.0
// The diagrams are Mermaid sources in docs/diagrams/*.mmd, rendered by render-diagrams.mjs into a
// light and a dark SVG each, which are committed: pages and the README show them as images, so
// neither the site nor GitHub needs Mermaid. Each SVG carries the hash of the source and theme it
// was rendered from; run directly, this script fails when an SVG is missing or stale, or when a
// page still holds a Mermaid block. It needs no browser.
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DOCS, pageFiles } from './walk.mjs';

// Arial first: an SVG in an <img> cannot load web fonts, so its text uses the reader's fonts, and
// Arial (or its metric twin Liberation Sans on Linux) keeps the widths it was laid out with.
const FONT = 'Arial, Helvetica, "Liberation Sans", sans-serif';
const COMMON = { fontFamily: FONT, fontSize: '15px' };
const LAYOUT = {
  htmlLabels: false,
  flowchart: { curve: 'basis', padding: 12, wrappingWidth: 400 },
  sequence: { mirrorActors: false, wrap: true, width: 128, actorMargin: 12, boxMargin: 8, messageFontSize: 14, noteFontSize: 14, actorFontSize: 14 }
};

export const THEMES = {
  light: {
    theme: 'base', ...LAYOUT,
    themeVariables: {
      ...COMMON, darkMode: false, background: 'transparent',
      primaryColor: '#E6F6F4', primaryBorderColor: '#0F766E', primaryTextColor: '#1F2937',
      secondaryColor: '#F1F5F9', secondaryBorderColor: '#94A3B8', secondaryTextColor: '#1F2937',
      tertiaryColor: '#FFFFFF', tertiaryBorderColor: '#CBD5E1', tertiaryTextColor: '#1F2937',
      lineColor: '#115E59', textColor: '#1F2937', clusterBkg: '#F8FAFC', clusterBorder: '#94A3B8',
      edgeLabelBackground: '#FFFFFF', noteBkgColor: '#FEF9C3', noteBorderColor: '#CA8A04', noteTextColor: '#1F2937',
      actorBkg: '#E6F6F4', actorBorder: '#0F766E', actorTextColor: '#1F2937', signalColor: '#115E59', signalTextColor: '#1F2937',
      sequenceNumberColor: '#FFFFFF'
    }
  },
  dark: {
    theme: 'base', ...LAYOUT,
    themeVariables: {
      ...COMMON, darkMode: true, background: 'transparent',
      primaryColor: '#134E4A', primaryBorderColor: '#2DD4BF', primaryTextColor: '#E5E7EB',
      secondaryColor: '#1F2937', secondaryBorderColor: '#64748B', secondaryTextColor: '#E5E7EB',
      tertiaryColor: '#111827', tertiaryBorderColor: '#475569', tertiaryTextColor: '#E5E7EB',
      lineColor: '#5EEAD4', textColor: '#E5E7EB', clusterBkg: '#1E293B', clusterBorder: '#64748B',
      edgeLabelBackground: '#1B1B1F', noteBkgColor: '#422006', noteBorderColor: '#CA8A04', noteTextColor: '#FDE68A',
      actorBkg: '#134E4A', actorBorder: '#2DD4BF', actorTextColor: '#E5E7EB', signalColor: '#5EEAD4', signalTextColor: '#E5E7EB',
      sequenceNumberColor: '#0F172A'
    }
  }
};

export const DIAGRAMS = join(DOCS, 'diagrams');

export function diagramHash(source, scheme) {
  return createHash('sha256').update(JSON.stringify(THEMES[scheme])).update('\n').update(source).digest('hex');
}

// Mermaid writes width="100%" and a max-width style, which an <img> resolves unpredictably; the
// diagram's own size, from its viewBox, lets the page scale it down only when it is wider.
export function fixedSize(svg) {
  const root = /<svg\b[^>]*>/.exec(svg);
  const box = /\sviewBox="([^"]*)"/.exec(root[0])[1].trim().split(/[\s,]+/).map(Number);
  const tag = root[0]
    .replace(/\swidth="[^"]*"/, ` width="${Math.ceil(box[2])}" height="${Math.ceil(box[3])}"`)
    .replace(/\sstyle="max-width:[^"]*"/, '');
  return svg.slice(0, root.index) + tag + svg.slice(root.index + root[0].length);
}

// pairs: [{ label, shape, text }] with page boxes { left, top, right, bottom }, measured by
// render-diagrams.mjs. Returns the labels whose text comes closer than pad to its box's edge.
export function overflowing(pairs, pad) {
  return pairs.filter(({ shape: s, text: t }) =>
    t.left < s.left + pad || t.right > s.right - pad || t.top < s.top || t.bottom > s.bottom).map((p) => p.label);
}

const STAMP = /\sdata-source-hash="[^"]*"/;

export function stamp(svg, hash) {
  const clean = svg.replace(STAMP, '');
  return clean.replace(/<svg\b/, `<svg data-source-hash="${hash}"`);
}

export function readStamp(svg) {
  return /<svg\b[^>]*\sdata-source-hash="([^"]*)"/.exec(svg)?.[1] ?? null;
}

export function staleDiagrams(dir) {
  const out = [];
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.mmd')).sort()) {
    const name = file.slice(0, -4);
    const source = readFileSync(join(dir, file), 'utf8');
    for (const scheme of Object.keys(THEMES)) {
      const svg = join(dir, `${name}-${scheme}.svg`);
      if (!existsSync(svg)) out.push({ name, scheme, reason: 'missing' });
      else if (readStamp(readFileSync(svg, 'utf8')) !== diagramHash(source, scheme)) out.push({ name, scheme, reason: 'stale' });
    }
  }
  return out;
}

export function mermaidFences(markdown) {
  const out = [];
  markdown.split('\n').forEach((line, i) => { if (/^\s*(```|~~~)\s*mermaid\b/.test(line)) out.push(i + 1); });
  return out;
}

// GitHub shows only the image whose URL fragment matches its color scheme; custom.css does the same
// on the site, following the site's own light/dark toggle.
export function imagePair(name, alt, prefix) {
  return `![${alt}](${prefix}${name}-light.svg#gh-light-mode-only)\n![${alt}](${prefix}${name}-dark.svg#gh-dark-mode-only)`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  let bad = 0;
  for (const d of staleDiagrams(DIAGRAMS)) {
    console.error(`docs/diagrams/${d.name}-${d.scheme}.svg: ${d.reason}; run npm run diagrams`);
    bad++;
  }
  for (const page of [...pageFiles(), join(DOCS, '..', 'README.md')]) {
    for (const line of mermaidFences(readFileSync(page, 'utf8'))) {
      console.error(`${page.slice(DOCS.length - 4)}:${line}: Mermaid block; put it in docs/diagrams/ and show the rendered SVGs`);
      bad++;
    }
  }
  if (bad) process.exit(1);
  console.log('diagrams rendered and current');
}

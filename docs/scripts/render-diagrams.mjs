// SPDX-License-Identifier: Apache-2.0
// Renders every docs/diagrams/*.mmd into <name>-light.svg and <name>-dark.svg with Mermaid in a
// headless Chrome, stamped with the hash diagrams.mjs checks. Uses the installed Chrome (or
// CHROME_PATH); puppeteer-core downloads no browser. Usage: npm run diagrams [name ...]
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import puppeteer from 'puppeteer-core';
import { DIAGRAMS, diagramHash, fixedSize, overflowing, stamp, THEMES } from './diagrams.mjs';
import { DOCS } from './walk.mjs';

const CHROMES = [
  process.env.CHROME_PATH,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser'
].filter(Boolean);

const chrome = CHROMES.find((p) => existsSync(p));
if (!chrome) {
  console.error('no Chrome found; set CHROME_PATH');
  process.exit(1);
}

const only = process.argv.slice(2);
const names = readdirSync(DIAGRAMS).filter((f) => f.endsWith('.mmd')).map((f) => f.slice(0, -4))
  .filter((n) => only.length === 0 || only.includes(n)).sort();

const browser = await puppeteer.launch({ executablePath: chrome, headless: true });
try {
  const page = await browser.newPage();
  await page.setContent('<!doctype html><html><body></body></html>');
  await page.addScriptTag({ path: join(DOCS, 'node_modules', 'mermaid', 'dist', 'mermaid.min.js') });
  for (const name of names) {
    const source = readFileSync(join(DIAGRAMS, `${name}.mmd`), 'utf8');
    for (const [scheme, config] of Object.entries(THEMES)) {
      const svg = await page.evaluate(async (id, src, cfg) => {
        window.mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', ...cfg });
        const host = document.createElement('div');
        document.body.append(host);
        host.innerHTML = (await window.mermaid.render(id, src)).svg;
        // Each box and its text, measured in place: flowchart nodes and clusters, sequence
        // participants and notes.
        const box = (els) => {
          const r = els.map((e) => e.getBoundingClientRect()).filter((b) => b.width > 0);
          if (!r.length) return null;
          return { left: Math.min(...r.map((b) => b.left)), top: Math.min(...r.map((b) => b.top)),
                   right: Math.max(...r.map((b) => b.right)), bottom: Math.max(...r.map((b) => b.bottom)) };
        };
        const pairs = [];
        const add = (label, shape, texts) => {
          const s = shape && box([shape]), t = box(texts);
          if (s && t) pairs.push({ label, shape: s, text: t });
        };
        const words = (els) => els.map((e) => e.textContent.trim()).join(' ').replace(/\s+/g, ' ');
        for (const g of host.querySelectorAll('g.node')) {
          const texts = [...g.querySelectorAll(':scope > g.label text')];
          add(words(texts), g.querySelector(':scope > rect, :scope > polygon, :scope > path, :scope > circle'), texts);
        }
        for (const g of host.querySelectorAll('g.cluster')) {
          const texts = [...g.querySelectorAll('.cluster-label text')];
          add(words(texts), g.querySelector(':scope > rect'), texts);
        }
        for (const g of host.querySelectorAll('g[data-et="participant"]')) {
          const texts = [...g.querySelectorAll(':scope > text')];
          add(words(texts), g.querySelector(':scope > rect'), texts);
        }
        for (const r of host.querySelectorAll('rect.note')) {
          const texts = [...r.parentElement.querySelectorAll('.noteText')];
          add(words(texts), r, texts);
        }
        window.__pairs = pairs;
        // Mermaid's string is HTML-serialized (<br>); an SVG used as an image must be XML.
        const xml = new XMLSerializer().serializeToString(host.querySelector('svg'));
        host.remove();
        const parsed = new DOMParser().parseFromString(xml, 'image/svg+xml');
        if (parsed.querySelector('parsererror')) throw new Error(`${id}: not well-formed XML`);
        return xml;
      }, `${name}-${scheme}`, source, config);
      const pairs = await page.evaluate(() => window.__pairs);
      if (pairs.length === 0) throw new Error(`${name}-${scheme}: no boxes measured; Mermaid's markup changed?`);
      const over = overflowing(pairs, 4);
      if (over.length) {
        console.error(`${name}-${scheme}: text overflows its box: ${over.map((l) => JSON.stringify(l)).join(', ')}`);
        process.exitCode = 1;
        continue;
      }
      writeFileSync(join(DIAGRAMS, `${name}-${scheme}.svg`), stamp(fixedSize(svg), diagramHash(source, scheme)) + '\n');
      console.log(`docs/diagrams/${name}-${scheme}.svg (${pairs.length} boxes fit their text)`);
    }
  }
} finally {
  await browser.close();
}

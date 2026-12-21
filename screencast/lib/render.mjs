// SPDX-License-Identifier: Apache-2.0
// Draws every picture of a video once, as a 2560x1440 PNG: the stage page (lib/stage/stage.html) in a headless
// Chrome, set to one state after the other. No screen is recorded, so nothing depends on how fast the page runs.
import { createServer } from 'node:http';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { basename, dirname, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
export const WIDTH = 2560;
export const HEIGHT = 1440;
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' };
const FOLDERS = {
  '/player': join(ROOT, 'node_modules', 'asciinema-player', 'dist', 'bundle'),
  '/fonts': join(ROOT, 'node_modules', '@fontsource', 'jetbrains-mono', 'files')
};
const FILES = { '/stage.html': join(ROOT, 'lib', 'stage', 'stage.html'), '/logo.svg': join(ROOT, '..', 'docs', 'public', 'logo.svg') };
const CHROMES = [process.env.CHROME_PATH, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium'];

export function startStageServer() {
  const server = createServer((req, res) => {
    const path = new URL(req.url, 'http://127.0.0.1').pathname;
    const file = FILES[path] ?? (FOLDERS[dirname(path)] && join(FOLDERS[dirname(path)], basename(path)));
    if (!file || !existsSync(file)) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'content-type': MIME[extname(file)] ?? 'application/octet-stream' });
    res.end(readFileSync(file));
  });
  return new Promise((ok, fail) => { server.once('error', fail); server.listen(0, '127.0.0.1', () => ok(server)); });
}

// Runs draw({ stage, shot }) on an open stage: stage(method, ...args) sets a state, shot(file) saves it.
export async function withStage(draw) {
  const chrome = CHROMES.find((p) => p && existsSync(p));
  if (!chrome) throw new Error('no Chrome found; set CHROME_PATH');
  const server = await startStageServer();
  const browser = await puppeteer.launch({ executablePath: chrome, headless: true }).catch((e) => { server.close(); throw e; });
  try {
    const page = await browser.newPage(); const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.setViewport({ width: 1920, height: 1080, deviceScaleFactor: WIDTH / 1920 });
    await page.goto(`http://127.0.0.1:${server.address().port}/stage.html`, { waitUntil: 'load' });
    const stage = (method, ...args) => page.evaluate((m, a) => window.stage[m](...a), method, args);
    await stage('ready');
    // clear: the page's background stays transparent (a layer that goes over other pictures).
    const shot = async (file, { clear = false } = {}) => {
      if (errors.length) throw new Error(`the stage page failed: ${errors[0]}`);
      mkdirSync(dirname(file), { recursive: true }); await page.screenshot({ path: file, omitBackground: clear });
    };
    return await draw({ stage, shot });
  } finally { await browser.close(); server.close(); }
}

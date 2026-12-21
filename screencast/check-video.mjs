#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// node check-video.mjs <video>: the gate before a video leaves this machine. Its script and recordings are searched
// for real values as text; then every picture the video is made of (out/<video>/stills), not a sample of frames, is
// read with tesseract. Exit 0 clean, 1 a finding (the time and the rule, never the value), 2 cannot check.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { basename, join } from 'node:path';
import { loadMap, scan } from './lib/check.mjs';
import { checkPictures } from './lib/frames.mjs';
import { ROOT } from './lib/render.mjs';

const video = process.argv[2]; const dir = join(ROOT, 'videos', video ?? ''); const stills = join(ROOT, 'out', video ?? '', 'stills');
if (!video || !existsSync(stills)) { console.error('usage: node check-video.mjs <video>; build it first with node video.mjs <video>'); process.exit(2); }
try {
  const map = loadMap(readFileSync(join(ROOT, 'redact.local.json'), 'utf8')); delete map._comment;
  if (!Object.keys(map).length) throw new Error('redact.local.json is empty: run npm run map');
  // The teaser (teaser-video.mjs) has no script: its shot list is the text, its pictures are drawn from the videos' casts.
  const texts = video === 'teaser' ? [join(ROOT, 'teaser', 'shots.mjs')] : [join(dir, 'script.md'), ...readdirSync(join(dir, 'casts')).map((f) => join(dir, 'casts', f))];
  const hits = scan(texts, { map, readFile: (f) => readFileSync(f, 'utf8') });
  for (const h of hits) console.error(`${basename(h.file)}:${h.line}: ${h.pattern}`);
  const files = readdirSync(stills).filter((f) => f.endsWith('.png')).sort().map((f) => join(stills, f));
  if (!files.length) throw new Error('no pictures to check');
  const found = await checkPictures(files, map);
  for (const f of found) console.error(`picture ${basename(f.file)}: ${f.leaks.join(', ')}`);
  if (hits.length || found.length) process.exit(1);
  console.log(`clean: ${texts.length} texts and ${files.length} pictures of ${video}, ${Object.keys(map).length} map entries`);
} catch (e) { console.error(e.message); process.exit(2); }

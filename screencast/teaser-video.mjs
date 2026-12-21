#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// node teaser-video.mjs --song <path to "Palmtrees - The Brothers Records.mp3"> [--pictures]: builds the 30–45 s
// teaser (music, no voice) from teaser/shots.mjs into out/teaser/teaser.mp4 and teaser_1440p.mp4, and a poster.
// --pictures draws only its pictures and a contact sheet (out/teaser/sheet.png). The song stays where it is; it is
// from the YouTube Audio Library and is not in this repository. Then: node check-video.mjs teaser.
// (teaser.mjs is the README's animated SVG.)
import { buildTeaser } from './teaser/assemble.mjs';
import { SHOTS } from './teaser/shots.mjs';

const argv = process.argv.slice(2);
const arg = (name) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : undefined);
try {
  const r = await buildTeaser({ song: arg('--song'), shots: SHOTS, pictures: argv.includes('--pictures'), log: console.log });
  console.log(r.seconds ? `teaser: ${r.file} (${r.seconds.toFixed(2)} s); now run: node check-video.mjs teaser` : `pictures: ${r.file}`);
} catch (e) { console.error(e.message); process.exit(1); }

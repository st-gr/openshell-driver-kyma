// SPDX-License-Identifier: Apache-2.0
// Adapted from sail-proxy's screencast/teaser/assemble.mjs (same author), licensed for this repository under Apache-2.0.
//
// Builds the teaser: validate the shot list, draw its pictures, render every shot, join them, lay the music under
// them (beats.mjs EDITS), and scale the 1440p master to 1080p. Everything lands in out/teaser/; the song is read from where
// the caller says and never copied.
import { copyFileSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { ROOT } from '../lib/render.mjs';
import { EDITS, FPS, SONG_SECONDS } from './beats.mjs';
import { drawLayers, stepOf } from './layers.mjs';
import { timelineFor, validate } from './model.mjs';
import { renderShot } from './render.mjs';

export const OUT = join(ROOT, 'out', 'teaser');
const SONG = 'Palmtrees – The Brothers Records';

export const probeSeconds = (file) => Number(spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file], { encoding: 'utf8' }).stdout.trim());

export function checkSong(seconds) {
  if (!(Math.abs(seconds - SONG_SECONDS) <= 0.1)) throw new Error(`the song is ${Number(seconds).toFixed(1)} s, expected ${SONG_SECONDS.toFixed(1)} s (${SONG})`);
}

// From input [i:a] to [a]: the stretches of EDITS joined with 20 ms crossfades, then silence to the end of the
// picture. Every inner edge gets half the crossfade on both sides, so each fade is centred on its cut and the music
// after it stays on the picture's beat. The last stretch ends with the song's own last note, so nothing fades out.
export function musicFilter(i, total) {
  const pad = (x) => Math.round(x * 1000) / 1000; const last = EDITS.length - 1;
  const parts = EDITS.map((e, k) => `[${i}:a]atrim=start=${k ? pad(e.from - 0.01) : e.from}:end=${k < last ? pad(e.to + 0.01) : e.to},asetpts=PTS-STARTPTS[m${k}]`);
  let chain = '[m0]';
  for (let k = 1; k <= last; k++) { const out = k === last ? '' : `[x${k}]`; parts.push(`${chain}[m${k}]acrossfade=d=0.02${out}`); chain = out; }
  return `${parts.join(';')},apad,atrim=end=${total.toFixed(3)}[a]`;
}

function ff(args, what) {
  const r = spawnSync('ffmpeg', ['-loglevel', 'error', '-y', ...args], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`${what}: ffmpeg failed: ${r.stderr.trim().split('\n').slice(-3).join(' | ')}`);
}

const VIDEO = ['-c:v', 'libx264', '-preset', 'slow', '-crf', '16', '-pix_fmt', 'yuv420p', '-g', String(FPS)];

// pictures: draw the pictures only (out/teaser/stills and a contact sheet), for a look before the build.
export async function buildTeaser({ song, shots, pictures = false, log = () => {} }) {
  if (!pictures) {
    if (!song || !existsSync(song)) throw new Error(`no song at ${song}: pass --song <path to Palmtrees - The Brothers Records.mp3>`);
    checkSong(probeSeconds(song));
  }
  const problems = validate(shots, { stepOf });
  if (problems.length) throw new Error(`the shot list does not render:\n  ${problems.join('\n  ')}`);
  const timeline = timelineFor(shots);
  const stills = join(OUT, 'stills'); const work = join(OUT, 'work');
  rmSync(stills, { recursive: true, force: true }); rmSync(work, { recursive: true, force: true }); mkdirSync(work, { recursive: true });
  const layers = await drawLayers(timeline, stills);
  log(`teaser: ${timeline.length} shots, pictures in out/teaser/stills`);
  if (pictures) {
    writeFileSync(join(work, 'sheet.txt'), layers.map((l) => `file '${l.picture}'`).join('\n') + '\n');
    ff(['-f', 'concat', '-safe', '0', '-i', join(work, 'sheet.txt'), '-vf', 'scale=640:360,tile=6x5', '-frames:v', '1', join(OUT, 'sheet.png')], 'sheet');
    return { file: join(OUT, 'sheet.png') };
  }
  const files = timeline.map((s, i) => renderShot(s, { ...layers[i], outFile: join(work, `shot-${String(i).padStart(3, '0')}.mp4`) }));
  writeFileSync(join(work, 'concat.txt'), files.map((f) => `file '${f}'`).join('\n') + '\n');
  const frames = timeline.at(-1).startFrame + timeline.at(-1).frames; const total = frames / FPS;
  const master = join(OUT, 'teaser_1440p.mp4');
  ff(['-f', 'concat', '-safe', '0', '-i', join(work, 'concat.txt'), '-i', song, '-filter_complex', musicFilter(1, total),
    '-map', '0:v', '-map', '[a]', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '320k', '-ar', '48000', '-frames:v', String(frames), '-movflags', '+faststart', master], 'music');
  ff(['-i', master, '-vf', 'scale=1920:1080:flags=lanczos', ...VIDEO, '-c:a', 'copy', '-movflags', '+faststart', join(OUT, 'teaser.mp4')], '1080p');
  copyFileSync(layers.at(-1).picture, join(OUT, 'poster.png'));
  return { file: join(OUT, 'teaser.mp4'), seconds: probeSeconds(join(OUT, 'teaser.mp4')) };
}

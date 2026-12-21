// SPDX-License-Identifier: Apache-2.0
// Pictures with their times and one sound track → an MP4 at 2560x1440 (YouTube serves its better quality from there)
// and the same at 1920x1080, with chapters.
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { RATE } from './narrate.mjs';
import { ffmetadata } from './layout.mjs';

export const FPS = 30;

export function frameCounts(pieces) {
  const edges = [...pieces.map((p) => p.start), pieces.at(-1).start + pieces.at(-1).seconds].map((s) => Math.round(s * FPS));
  return pieces.map((_, i) => edges[i + 1] - edges[i]);
}

// 16-bit mono PCM: `seconds` of silence with each sentence copied in at its start.
export function soundTrack(sentences, seconds) {
  const track = Buffer.alloc(Math.ceil(seconds * RATE) * 2);
  for (const { start, pcm } of sentences) pcm.copy(track, Math.round(start * RATE) * 2);
  return track;
}

function ffmpeg(args) {
  return new Promise((ok, fail) => {
    const p = spawn('ffmpeg', ['-loglevel', 'error', '-y', ...args], { stdio: ['ignore', 'ignore', 'pipe'] }); let err = '';
    p.stderr.on('data', (d) => { err += d; });
    p.on('error', fail); p.on('close', (code) => (code === 0 ? ok() : fail(new Error(`ffmpeg failed: ${err.trim().split('\n').pop()}`))));
  });
}

const VIDEO = ['-c:v', 'libx264', '-preset', 'medium', '-crf', '16', '-pix_fmt', 'yuv420p', '-g', String(FPS * 2)];

export async function encode({ pieces, track, chapters, total, out }) {
  const counts = frameCounts(pieces); const lines = ['ffconcat version 1.0'];
  // The frame rate option gives each still the video's time base; without it ffmpeg rounds the durations to 1/25 s.
  // The last picture is listed twice, since ffmpeg repeats a picture only until the next one arrives.
  const entry = (p) => lines.push(`file '${p.file}'`, `option framerate ${FPS}`);
  pieces.forEach((p, i) => { if (counts[i]) { entry(p); lines.push(`duration ${(counts[i] / FPS).toFixed(6)}`); } });
  entry(pieces.at(-1));
  writeFileSync(`${out}.ffconcat`, lines.join('\n') + '\n');
  writeFileSync(`${out}.ffmeta`, ffmetadata(chapters, total));
  await ffmpeg(['-f', 'concat', '-safe', '0', '-i', `${out}.ffconcat`, '-i', track, '-i', `${out}.ffmeta`, '-map', '0:v', '-map', '1:a', '-map_metadata', '2',
    '-fps_mode', 'cfr', '-r', String(FPS), '-frames:v', String(counts.reduce((a, b) => a + b)), ...VIDEO, '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-movflags', '+faststart', `${out}_1440p.mp4`]);
  await ffmpeg(['-i', `${out}_1440p.mp4`, '-vf', 'scale=1920:1080:flags=lanczos', ...VIDEO, '-c:a', 'copy', '-movflags', '+faststart', `${out}.mp4`]);
}

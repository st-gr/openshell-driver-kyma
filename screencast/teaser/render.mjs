// SPDX-License-Identifier: Apache-2.0
// Adapted from sail-proxy's screencast/teaser/render.mjs (same author), licensed for this repository under Apache-2.0.
//
// One teaser shot → one silent 2560x1440 30 fps MP4 of exactly its frame count: its picture (a 2560x1440 PNG of
// the stage) cropped, scaled and put through its effect, with its punch line (a transparent PNG) on top. Crops are
// in the stage's 1920x1080 layout pixels.
import { spawnSync } from 'node:child_process';
import { FPS } from './beats.mjs';

export const W = 2560;
export const H = 1440;
const K = W / 1920;
const NAVY = '0x0F1720';

// A filter_complex fragment from [v] to [o]; frames is the shot's length.
export function effectFilter(effect, frames) {
  const d = (frames / FPS).toFixed(3);
  // Scaled up a little more each frame at twice the size, kept even so the centre crop sits on whole pixels, then
  // brought down: the picture grows smoothly around a fixed centre (zoompan shakes by a pixel). A looped still
  // delivers frames past the shot's end, so the factor stays within 1 to 1.12.
  const even = (side, z) => `2*trunc(${2 * side}*clip(${z},1,1.12)/2)`;
  const zoom = (z) => `scale=w='${even(W, z)}':h='${even(H, z)}':eval=frame:flags=lanczos,`
    + `crop=${2 * W}:${2 * H}:exact=1:x='(${even(W, z)}-${2 * W})/2':y='(${even(H, z)}-${2 * H})/2',scale=${W}:${H}:flags=lanczos`;
  const bg = `color=c=${NAVY}:s=${W}x${H}:r=${FPS}:d=${d}[bg]`;
  switch (effect) {
    case 'cut': return '[v]null[o]';
    case 'push-in': return `[v]${zoom(`1+0.12*t/${d}`)}[o]`;
    case 'pull-out': return `[v]${zoom(`1.12-0.12*t/${d}`)}[o]`;
    case 'flash': return '[v]fade=t=in:st=0:d=0.15:color=white[o]';
    case 'slide-left': return `${bg};[bg][v]overlay=x='max(0,${W}*(1-t/0.267))':y=0:shortest=1[o]`;
    case 'slide-up': return `${bg};[bg][v]overlay=x=0:y='max(0,${H}*(1-t/0.267))':shortest=1[o]`;
    case 'glitch': return `[v]split[a][b];[a]rgbashift=rh=${-Math.round(18 * K)}:bh=${Math.round(18 * K)}:gv=${Math.round(6 * K)}[g];[b][g]overlay=enable='lt(n,4)'[o]`;
    default: throw new Error(`unknown effect ${effect}`);
  }
}

const VIDEO = ['-c:v', 'libx264', '-preset', 'medium', '-crf', '14', '-pix_fmt', 'yuv420p'];

export function shotArgs(entry, { picture, text, outFile }) {
  const c = entry.source.crop; const px = (n) => Math.round(n * K);
  const frame = `${c ? `crop=${px(c.w)}:${px(c.h)}:${px(c.x)}:${px(c.y)},` : ''}scale=${W}:${H}:flags=lanczos`;
  let fc = `[0:v]${frame},fps=${FPS},setsar=1,format=yuv420p[v];${effectFilter(entry.effect, entry.frames)}`;
  let map = '[o]';
  if (text) { fc += ';[1:v]format=rgba,fade=t=in:st=0:d=0.12:alpha=1[t];[o][t]overlay=0:0[f]'; map = '[f]'; }
  return ['-loglevel', 'error', '-y', '-loop', '1', '-framerate', String(FPS), '-i', picture, ...(text ? ['-loop', '1', '-framerate', String(FPS), '-i', text] : []),
    '-filter_complex', fc, '-map', map, '-frames:v', String(entry.frames), '-r', String(FPS), '-an', ...VIDEO, outFile];
}

export const probeFrames = (file) => Number(spawnSync('ffprobe', ['-v', 'error', '-count_frames', '-select_streams', 'v:0', '-show_entries', 'stream=nb_read_frames', '-of', 'csv=p=0', file], { encoding: 'utf8' }).stdout.trim());

export function renderShot(entry, files) {
  const r = spawnSync('ffmpeg', shotArgs(entry, files), { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`shot ${entry.id}: ffmpeg failed: ${r.stderr.trim().split('\n').slice(-3).join(' | ')}`);
  const n = probeFrames(files.outFile);
  if (n !== entry.frames) throw new Error(`shot ${entry.id}: ${n} frames rendered, ${entry.frames} planned`);
  return files.outFile;
}

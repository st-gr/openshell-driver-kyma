// SPDX-License-Identifier: Apache-2.0
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { frameCounts, soundTrack, encode } from './encode.mjs';
import { RATE, wav } from './narrate.mjs';

test('frameCounts places every picture on the 30 fps grid without adding up rounding errors', () => {
  const pieces = Array.from({ length: 300 }, (_, i) => ({ start: i * 0.05, seconds: 0.05 }));
  const n = frameCounts(pieces);
  assert.equal(n.reduce((a, b) => a + b, 0), 450);
  assert.ok(n.every((x) => x === 1 || x === 2));
});

test('soundTrack puts each sentence at its second', () => {
  const t = soundTrack([{ start: 0.5, pcm: Buffer.from([1, 0, 2, 0]) }], 1);
  assert.equal(t.length, RATE * 2); assert.equal(t.readInt16LE(RATE), 1); assert.equal(t.readInt16LE(RATE - 2), 0);
});

const ffmpeg = spawnSync('ffmpeg', ['-version']).status === 0;
test('encode writes both sizes with each picture at its time, the sound and the chapters', { skip: !ffmpeg }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'encode-'));
  for (const c of ['red', 'blue']) spawnSync('ffmpeg', ['-loglevel', 'error', '-f', 'lavfi', '-i', `color=${c}:s=2560x1440`, '-frames:v', '1', join(dir, `${c}.png`)]);
  writeFileSync(join(dir, 't.wav'), wav(Buffer.alloc(RATE * 2 * 2)));
  await encode({ pieces: [{ file: join(dir, 'red.png'), start: 0, seconds: 1 }, { file: join(dir, 'blue.png'), start: 1, seconds: 1 }], track: join(dir, 't.wav'), chapters: [{ t: 0, title: 'One' }, { t: 1, title: 'Two' }], total: 2, out: join(dir, 'v') });
  const probe = (f, e) => spawnSync('ffprobe', ['-v', 'error', '-show_entries', e, '-of', 'csv=p=0', join(dir, f)], { encoding: 'utf8' }).stdout;
  assert.match(probe('v.mp4', 'stream=codec_name,width,height,r_frame_rate'), /h264,1920,1080,30\/1\naac/);
  assert.match(probe('v_1440p.mp4', 'stream=width,height'), /2560,1440/);
  assert.ok(Math.abs(Number(probe('v_1440p.mp4', 'format=duration')) - 2) < 0.07);
  assert.match(spawnSync('ffprobe', ['-v', 'error', '-show_chapters', join(dir, 'v.mp4')], { encoding: 'utf8' }).stdout, /title=Two/);
  const pixel = (t) => [...spawnSync('ffmpeg', ['-loglevel', 'error', '-ss', String(t), '-i', join(dir, 'v.mp4'), '-frames:v', '1', '-vf', 'scale=1:1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-']).stdout];
  const before = pixel(0.93); const after = pixel(1.04);
  assert.ok(before[0] > 200 && before[2] < 60, `red before the change: ${before}`); assert.ok(after[2] > 200 && after[0] < 60, `blue after it: ${after}`);
});

// SPDX-License-Identifier: Apache-2.0
// Adapted from sail-proxy's screencast/lib/frame-check.mjs (same author), licensed for this repository under
// Apache-2.0.
//
// Reads pictures with tesseract and looks for real values: those of the redaction map and the patterns of redact.mjs.
// A finding names the value that should have been shown, never the real one.
import { spawn } from 'node:child_process';
import { cpus } from 'node:os';
import { redactionMisses } from './redact.mjs';

const MIN_LENGTH = 3; // shorter values are in every other word
const FOLD_LENGTH = 8; // from here on a value is compared with OCR's usual confusions (O/0, l/1/I/|) and blanks removed
const fold = (s) => s.toLowerCase().replace(/o/g, '0').replace(/[li|!]/g, '1').replace(/\s+/g, '');
const literal = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function findLeaks(text, map) {
  const folded = fold(text); const out = [];
  for (const [real, shown] of Object.entries(map)) {
    if (real.startsWith('_') || real.length < MIN_LENGTH) continue;
    const hit = real.length >= FOLD_LENGTH ? folded.includes(fold(real)) : new RegExp(`(?<![A-Za-z0-9])${literal(real)}(?![A-Za-z0-9])`, 'i').test(text);
    if (hit) out.push(`map entry shown as "${shown}"`);
  }
  return [...out, ...redactionMisses(text, {})];
}

function read(file) {
  return new Promise((ok, fail) => {
    const p = spawn('tesseract', [file, 'stdout', '--psm', '11'], { stdio: ['ignore', 'pipe', 'ignore'], env: { ...process.env, OMP_THREAD_LIMIT: '1' } }); let out = '';
    p.stdout.on('data', (d) => { out += d; });
    p.on('error', () => fail(new Error('tesseract is not on the PATH (brew install tesseract)')));
    p.on('close', (code) => (code === 0 ? ok(out) : fail(new Error(`tesseract failed on ${file}`))));
  });
}

// [{ file, leaks }] of the pictures with findings.
export async function checkPictures(files, map) {
  const found = []; let next = 0;
  const worker = async () => { while (next < files.length) { const file = files[next++]; const leaks = findLeaks(await read(file), map); if (leaks.length) found.push({ file, leaks }); } };
  await Promise.all(Array.from({ length: Math.max(1, cpus().length - 2) }, worker));
  return found;
}

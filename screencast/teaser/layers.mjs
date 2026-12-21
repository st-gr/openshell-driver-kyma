// SPDX-License-Identifier: Apache-2.0
// Adapted from sail-proxy's screencast/teaser/layers.mjs (same author), licensed for this repository under Apache-2.0.
//
// The teaser's pictures, drawn once on the videos' stage page (lib/stage/stage.html) at 2560x1440: its cards (the
// logo, the tagline word by word, the end screen), terminal screens of the recorded casts, and each punch line as
// a transparent layer that ffmpeg lays over the moving picture.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { FINE, REPO, SITE } from '../lib/cards.mjs';
import { ROOT, withStage } from '../lib/render.mjs';
import { castSteps, findMarker } from '../lib/scenes.mjs';
import { parseScript } from '../lib/script.mjs';

export const NAME = 'OpenShell on Kyma';
export const TAGLINE = 'Agent sandboxes on SAP BTP Kyma.';

export function cardModel(src) {
  if (src.card === 'logo') return { kind: 'logo', name: NAME };
  if (src.card === 'plain') return { kind: 'plain' };
  if (src.card === 'tagline') {
    const words = TAGLINE.split(' ');
    if (!(src.shown >= 1 && src.shown <= words.length)) throw new Error(`tagline: shown must be 1 to ${words.length}`);
    return { kind: 'tagline', words, shown: src.shown };
  }
  if (src.card === 'end') return { kind: 'end', kicker: NAME, title: TAGLINE, cta: 'Try it in 15 minutes', lines: [['Docs', SITE], ['Code', REPO]], fine: FINE };
  throw new Error(`unknown card ${src.card}`);
}

const readCast = (video, cast) => readFileSync(join(ROOT, 'videos', video, 'casts', `${cast}.cast`), 'utf8');

// The step of the cast whose screen shows src.at, src.plus steps later; -1 when the text never appears or the
// cast ends first.
export function stepOf(src, read = readCast) {
  const { steps } = castSteps(read(src.video, src.cast));
  const k = findMarker(steps, src.at);
  if (k < 0) return -1;
  const at = k + (src.plus ?? 0);
  return at < steps.length ? at : -1;
}

// timeline → [{ picture, text }] PNG paths in dir, one picture per distinct source and one layer per distinct line.
export async function drawLayers(timeline, dir) {
  const files = new Map(); const out = []; const scripts = new Map();
  const script = (video) => { if (!scripts.has(video)) scripts.set(video, parseScript(readFileSync(join(ROOT, 'videos', video, 'script.md'), 'utf8'))); return scripts.get(video); };
  await withStage(async ({ stage, shot }) => {
    const draw = async (key, clear, paint) => {
      if (!files.has(key)) { const file = join(dir, `${String(files.size).padStart(3, '0')}.png`); await paint(); await shot(file, { clear }); files.set(key, file); }
      return files.get(key);
    };
    for (const s of timeline) {
      const { crop: _c, ...src } = s.source;
      const picture = await draw(JSON.stringify(src), false, async () => {
        if (src.card) return stage('card', cardModel(src));
        const c = castSteps(readCast(src.video, src.cast));
        const section = script(src.video).sections.find((x) => x.casts?.includes(src.cast));
        await stage('terminal', { title: section?.title ?? '', step: '', cols: c.cols, rows: c.rows, outputs: c.steps.map((x) => x.out) });
        await stage('terminalStep', stepOf(src));
      });
      const text = s.text ? await draw(JSON.stringify(s.text), true, () => stage('punch', s.text.lines, s.text.style)) : null;
      out.push({ picture, text });
    }
  });
  return out;
}

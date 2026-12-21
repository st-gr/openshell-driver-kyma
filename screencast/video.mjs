#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// node video.mjs <video> [--outline]: builds out/<video>/<video>.mp4 and <video>_1440p.mp4 with subtitles (.vtt), the
// chapter lines for YouTube (chapters.txt) and a poster, from videos/<video>/script.md and its casts. --outline
// checks the script against the recordings and prints the time axis with estimated speech, without speaking or
// drawing. Needs OPENAI_API_KEY for sentences not spoken yet, Chrome and ffmpeg.
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { cardModel } from './lib/cards.mjs';
import { encode, soundTrack } from './lib/encode.mjs';
import { captions, chaptersText, layout, stamp, vtt } from './lib/layout.mjs';
import { narrate, pcmOf, wav } from './lib/narrate.mjs';
import { ROOT, withStage } from './lib/render.mjs';
import { cueSteps, sectionPicture } from './lib/scenes.mjs';
import { parseScript, problemsOf, wordCount } from './lib/script.mjs';

const WORDS_PER_SECOND = 2.4; // the outline's estimate

function load(video) {
  const dir = join(ROOT, 'videos', video);
  const script = parseScript(readFileSync(join(dir, 'script.md'), 'utf8'));
  const casts = existsSync(join(dir, 'casts')) ? readdirSync(join(dir, 'casts')).filter((f) => f.endsWith('.cast')).map((f) => f.slice(0, -5)) : [];
  const problems = problemsOf(video, script, new Set(casts));
  if (problems.length) throw new Error(`script.md:\n  ${problems.join('\n  ')}`);
  const pictures = script.sections.map((s) => sectionPicture(s, (c) => readFileSync(join(dir, 'casts', `${c}.cast`), 'utf8')));
  return { script, pictures };
}

function timeAxis({ script, pictures }, speech) {
  const said = script.cues.map((c, i) => ({ ...c, seconds: speech.cues[i].seconds }));
  return layout({ recapSeconds: speech.recap.seconds, sections: script.sections.map((s, i) => {
    const cues = said.filter((c) => c.section === s.n); const steps = cueSteps(s.n, cues, pictures[i].steps);
    return { n: s.n, times: pictures[i].steps.map((x) => x.t), pauses: pictures[i].steps.flatMap((x, k) => (x.pause ? [k] : [])),
      cues: cues.map((c, k) => ({ step: steps[k], seconds: c.seconds })) };
  }) });
}

// One PNG per piece, in the order of the pieces.
async function draw({ script, pictures }, pieces, dir, version) {
  rmSync(dir, { recursive: true, force: true }); let on = '';
  await withStage(async ({ stage, shot }) => {
    for (const [i, p] of pieces.entries()) {
      p.file = join(dir, `${String(i).padStart(5, '0')}.png`);
      if (p.scene !== 'step') { await stage('card', cardModel(script, p, version)); on = ''; } else {
        const section = script.sections[p.n - 1]; const picture = pictures[p.n - 1]; const step = picture.steps[p.i];
        const scene = `${p.n} ${step.cast ?? 'slide'}`;
        if (scene !== on) {
          if (section.slide) await stage('slide', section.title, section.slide);
          else await stage('terminal', { title: section.title, step: `${p.n} / ${script.sections.length}`, ...picture.sizes[step.cast] });
          on = scene;
        }
        await stage(section.slide ? 'slideStep' : 'terminalStep', step.k ?? p.i);
      }
      await shot(p.file);
    }
  });
}

async function main(video, outline) {
  const out = join(ROOT, 'out', video); const plan = load(video); const { script } = plan;
  if (outline) {
    const guess = (text) => ({ seconds: wordCount(text) / WORDS_PER_SECOND });
    const axis = timeAxis(plan, { cues: script.cues.map((c) => guess(c.text)), recap: guess(script.recap) });
    script.cues.forEach((c, i) => console.log(`${stamp(axis.cues[i].start).slice(3, 8)} [${c.section}${c.marker ? ` "${c.marker}"` : ''}] ${c.text}`));
    console.log(`about ${stamp(axis.total).slice(3, 8)}, ${axis.pieces.length} pictures`);
    return;
  }
  mkdirSync(out, { recursive: true });
  const version = /^version:\s*(\S+)/m.exec(readFileSync(join(ROOT, '..', 'deploy', 'helm', 'openshell-driver-kyma', 'Chart.yaml'), 'utf8'))[1];
  const speech = await narrate({ script, dir: join(out, 'audio'), voice: script.meta.voice, log: console.log });
  const axis = timeAxis(plan, speech);
  console.log(`${video}: ${stamp(axis.total).slice(3, 8)}, drawing ${axis.pieces.length} pictures`);
  await draw(plan, axis.pieces, join(out, 'stills'), version);
  const sentences = [...speech.cues.map((c, i) => ({ start: axis.cues[i].start, pcm: pcmOf(c.file) })), { start: axis.recap.start, pcm: pcmOf(speech.recap.file) }];
  writeFileSync(join(out, 'track.wav'), wav(soundTrack(sentences, axis.total)));
  const chapters = [{ t: 0, title: 'Introduction' }, ...axis.sections.map((s) => ({ t: s.start, title: script.sections[s.n - 1].title }))];
  await encode({ pieces: axis.pieces, track: join(out, 'track.wav'), chapters, total: axis.total, out: join(out, video) });
  writeFileSync(join(out, `${video}.vtt`), vtt([...script.cues.map((c, i) => ({ ...axis.cues[i], text: c.text })), { ...axis.recap, text: script.recap }].flatMap(captions)));
  writeFileSync(join(out, 'chapters.txt'), chaptersText(chapters));
  copyFileSync(axis.pieces[0].file, join(out, 'poster.png'));
  writeFileSync(join(out, 'build.json'), JSON.stringify({ duration: Math.round(axis.total), chapters }, null, 2) + '\n');
  console.log(`built out/${video}/${video}.mp4 and ${video}_1440p.mp4; now run: node check-video.mjs ${video}`);
}

const args = process.argv.slice(2); const video = args.find((a) => !a.startsWith('--'));
if (!video || !existsSync(join(ROOT, 'videos', video, 'script.md'))) { console.error('usage: node video.mjs <video> [--outline]; the video needs videos/<video>/script.md'); process.exit(2); }
try { await main(video, args.includes('--outline')); } catch (e) { console.error(`FAILED ${video}: ${e.message}`); process.exit(1); }

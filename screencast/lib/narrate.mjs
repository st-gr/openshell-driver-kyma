// SPDX-License-Identifier: Apache-2.0
// Adapted from sail-proxy's screencast/lib/synthesize.mjs and mix.mjs (same author), licensed for this repository
// under Apache-2.0.
//
// Speaks a script over OpenAI's realtime voice API. The key comes from OPENAI_API_KEY and is written nowhere. Each
// sentence becomes one WAV named after what was said and by whom, so a run speaks only what changed.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import WebSocket from 'ws';

export const RATE = 24000;
export const MODEL = 'gpt-realtime-2.1';
const PRICE = { textIn: 4, audioOut: 64 }; // USD per million tokens, OpenAI's list price
const RETRIES = 2;
const QUIET = 400; // 16-bit amplitude under which a sample counts as silence
const MARGIN = { lead: 0.05, tail: 0.1 };
const INSTRUCTIONS = 'You are the narrator of a short software screencast. Read the text you are given aloud, word for word, in a calm, clear voice at an unhurried pace. Add nothing, leave nothing out, and say nothing else: never acknowledge, introduce or comment on the text.';

// "Kyma = Keema" lines: the voice reads the respelling; subtitles and cards keep the word.
export function respell(text, pronunciation) {
  const pairs = (pronunciation ?? '').split('\n').map((l) => /^\s*([\w.-]+)\s*=\s*(.+?)\s*$/.exec(l)).filter(Boolean);
  return pairs.reduce((t, [, word, say]) => t.replace(new RegExp(`(?<!\\w)${word.replace(/\./g, '\\.')}(?!\\w)`, 'gi'), say), text);
}

export function trimSilence(pcm) {
  const n = pcm.length / 2; let first = 0; let last = n - 1;
  while (first < n && Math.abs(pcm.readInt16LE(first * 2)) < QUIET) first++;
  if (first === n) return pcm;
  while (Math.abs(pcm.readInt16LE(last * 2)) < QUIET) last--;
  return pcm.subarray(Math.max(0, first - MARGIN.lead * RATE) * 2, Math.min(n, last + 1 + MARGIN.tail * RATE) * 2);
}

export function wav(pcm) {
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + pcm.length, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
  h.writeUInt32LE(RATE, 24); h.writeUInt32LE(RATE * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}
export const pcmOf = (file) => readFileSync(file).subarray(44);

export const costOf = ({ textIn, audioOut }) => (textIn * PRICE.textIn + audioOut * PRICE.audioOut) / 1e6;

const words = (t) => t.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(Boolean);

// Why a take cannot be used, or null. The model's own transcript must hold every word and start with the first one;
// the ear (a transcription of the audio) must hear the first and the last word too, since the model sometimes
// swallows either while its own transcript has them.
export function spokenWrong(text, { transcript, heard }) {
  const want = words(text); const left = new Map();
  for (const w of words(transcript)) left.set(w, (left.get(w) ?? 0) + 1);
  const missing = want.filter((w) => { const n = left.get(w) ?? 0; if (n) left.set(w, n - 1); return !n; });
  if (missing.length) return `misses "${missing.join(' ')}"`;
  if (words(transcript)[0] !== want[0]) return `opens with "${words(transcript)[0]}"`;
  if (words(heard)[0] !== want[0]) return `is heard as "${heard.slice(0, 40)}"`;
  if (words(heard).at(-1) !== want.at(-1)) return `is heard up to a sentence that ends with "${words(heard).at(-1)}"`;
  return null;
}

export function speak(ws, text) {
  return new Promise((resolve, reject) => {
    const audio = []; let transcript = '';
    const settle = (fn, v) => { ws.off('message', onMessage); ws.off('close', onClose); fn(v); };
    const onClose = () => settle(reject, new Error('the connection closed before the response was complete'));
    const onMessage = (data) => {
      const e = JSON.parse(data);
      if (e.type === 'response.output_audio.delta') audio.push(Buffer.from(e.delta, 'base64'));
      else if (e.type === 'response.output_audio_transcript.delta') transcript += e.delta;
      else if (e.type === 'error') settle(reject, new Error(e.error?.message ?? 'unknown error'));
      else if (e.type === 'response.done') {
        const r = e.response ?? {};
        if (r.status !== 'completed' || !audio.length) settle(reject, new Error(`the response is ${r.status ?? 'unknown'}${audio.length ? '' : ' without audio'}`));
        else settle(resolve, { pcm: Buffer.concat(audio), transcript, usage: { textIn: r.usage?.input_tokens ?? 0, audioOut: r.usage?.output_token_details?.audio_tokens ?? 0 } });
      }
    };
    ws.on('message', onMessage); ws.once('close', onClose);
    ws.send(JSON.stringify({ type: 'conversation.item.create', item: { type: 'message', role: 'user', content: [{ type: 'input_text', text: `Read aloud: ${text}` }] } }));
    ws.send(JSON.stringify({ type: 'response.create' }));
  });
}

async function transcribe(headers, pcm) {
  const form = new FormData(); form.append('model', 'gpt-4o-transcribe'); form.append('response_format', 'text');
  form.append('file', new Blob([wav(pcm)], { type: 'audio/wav' }), 'take.wav');
  const r = await fetch('https://api.openai.com/v1/audio/transcriptions', { method: 'POST', headers, body: form });
  if (!r.ok) throw new Error(`the transcription check failed (HTTP ${r.status})`);
  return (await r.text()).trim();
}

export async function openVoice(voice) {
  const key = process.env.OPENAI_API_KEY;
  if (!key) throw new Error('set OPENAI_API_KEY in the environment to speak the narration');
  const headers = { Authorization: `Bearer ${key}` };
  const ws = new WebSocket(`wss://api.openai.com/v1/realtime?model=${MODEL}`, { headers });
  await new Promise((ok, fail) => {
    ws.on('unexpected-response', (_q, r) => fail(new Error(`OpenAI refused the connection (HTTP ${r.statusCode})`)));
    ws.on('error', fail); ws.on('open', ok);
  });
  ws.send(JSON.stringify({ type: 'session.update', session: { type: 'realtime', output_modalities: ['audio'], instructions: INSTRUCTIONS, audio: { output: { format: { type: 'audio/pcm', rate: RATE }, voice } } } }));
  return { say: (text) => speak(ws, text), hear: (pcm) => transcribe(headers, pcm), close: () => ws.close() };
}

// Returns { cues: [{ file, seconds }], recap: { file, seconds } } in the script's order.
export async function narrate({ script, dir, voice, open = openVoice, log = () => {} }) {
  mkdirSync(dir, { recursive: true });
  const usage = { textIn: 0, audioOut: 0 }; let session = null;
  const take = async (shown, name) => {
    const text = respell(shown, script.pronunciation);
    const file = join(dir, `${createHash('sha256').update(JSON.stringify([MODEL, voice, text])).digest('hex').slice(0, 16)}.wav`);
    if (!existsSync(file)) {
      session ??= await open(voice);
      for (let attempt = 0; ; attempt++) {
        const r = await session.say(text); usage.textIn += r.usage.textIn; usage.audioOut += r.usage.audioOut;
        const heard = await session.hear(r.pcm);
        const wrong = spokenWrong(text, { transcript: respell(r.transcript, script.pronunciation), heard: respell(heard, script.pronunciation) });
        if (!wrong) { writeFileSync(file, wav(trimSilence(r.pcm))); log(`  ${name} heard: ${heard}`); break; }
        if (attempt === RETRIES) throw new Error(`${name} ("${shown}") ${wrong}, ${RETRIES + 1} times; reword it`);
        log(`  ${name} ${wrong}; speaking it again`);
      }
    }
    return { file, seconds: pcmOf(file).length / (RATE * 2) };
  };
  try {
    const cues = [];
    for (const [i, c] of script.cues.entries()) cues.push(await take(c.text, `sentence ${i + 1}`));
    const recap = await take(script.recap, 'the recap');
    if (session) log(`  spoken for about ${costOf(usage).toFixed(2)} USD`);
    return { cues, recap };
  } finally { session?.close(); }
}

// SPDX-License-Identifier: Apache-2.0
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtempSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { narrate, respell, trimSilence, wav, speak, spokenWrong, costOf, RATE } from './narrate.mjs';

const tone = (seconds, level = 5000) => { const b = Buffer.alloc(Math.round(seconds * RATE) * 2); for (let i = 0; i < b.length; i += 2) b.writeInt16LE(level, i); return b; };
const script = { cues: [{ text: 'Kyma is ready.' }, { text: 'Now connect.' }], recap: 'That was it.', pronunciation: 'Kyma = Keema' };

test('respell changes whole words for the voice only', () => {
  assert.equal(respell('Kyma, kyma-cluster and KymaX', 'Kyma = Keema'), 'Keema, Keema-cluster and KymaX');
  assert.equal(respell('as is', 'none'), 'as is');
});

test('trimSilence cuts both ends back to a short margin and leaves pure silence alone', () => {
  const pcm = Buffer.concat([Buffer.alloc(RATE * 2), tone(1), Buffer.alloc(RATE * 2)]);
  const s = trimSilence(pcm).length / 2 / RATE;
  assert.ok(s > 1.1 && s < 1.3, String(s));
  assert.equal(trimSilence(Buffer.alloc(100)).length, 100);
});

test('spokenWrong finds a missing word, an added opening and a swallowed first word', () => {
  assert.equal(spokenWrong('Now connect.', { transcript: 'Now connect.', heard: 'now connect' }), null);
  assert.match(spokenWrong('Now connect.', { transcript: 'Now.', heard: 'Now' }), /connect/);
  assert.match(spokenWrong('Now connect.', { transcript: 'Okay, now connect.', heard: 'Now connect' }), /opens with "okay"/);
  assert.match(spokenWrong('The cockpit is at', { transcript: 'The cockpit is at', heard: 'Cockpit is at' }), /heard/);
  assert.match(spokenWrong('It takes a minute. The video skips most.', { transcript: 'It takes a minute. The video skips most.', heard: 'It takes a minute.' }), /ends with "minute"/);
});

test('narrate speaks each text once, stores it under its content and reuses it on the next run', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'narrate-')); const said = [];
  const voice = { say: async (text) => { said.push(text); return { pcm: tone(1), transcript: text, usage: { textIn: 10, audioOut: 20 } }; }, hear: async () => said.at(-1), close() {} };
  const open = async () => voice;
  const a = await narrate({ script, dir, voice: 'marin', open });
  assert.deepEqual(said, ['Keema is ready.', 'Now connect.', 'That was it.']);
  assert.equal(a.cues.length, 2); assert.ok(a.cues[0].seconds > 0.9 && a.recap.seconds > 0.9);
  assert.equal(readdirSync(dir).length, 3);
  const b = await narrate({ script: { ...script, recap: 'Changed ending.' }, dir, voice: 'marin', open });
  assert.equal(said.length, 4); assert.equal(said.at(-1), 'Changed ending.');
  assert.deepEqual(b.cues, a.cues);
  await narrate({ script, dir, voice: 'marin', open: async () => { throw new Error('must not connect'); } });
});

test('a sentence spoken wrong is spoken again at most twice, then the run fails naming it', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'narrate-')); let n = 0;
  const voice = (good) => ({ say: async (text) => { n++; return { pcm: tone(1), transcript: n >= good ? text : 'Something else', usage: { textIn: 0, audioOut: 0 } }; }, hear: async () => 'Keema is ready', close() {} });
  const one = { ...script, cues: [script.cues[0]], recap: 'Keema is now ready.' };
  await narrate({ script: one, dir, voice: 'a', open: async () => voice(3) });
  assert.equal(n, 4);
  n = 0;
  await assert.rejects(narrate({ script: one, dir, voice: 'b', open: async () => voice(99) }), /sentence 1 \("Kyma is ready\."\)/);
  assert.equal(n, 3);
});

test('speak collects the audio and the transcript of one response, and reports a failed one', async () => {
  class Ws extends EventEmitter { sent = []; send(s) { this.sent.push(JSON.parse(s)); } }
  const ws = new Ws(); const p = speak(ws, 'Hello.');
  assert.deepEqual(ws.sent.map((m) => m.type), ['conversation.item.create', 'response.create']);
  ws.emit('message', JSON.stringify({ type: 'response.output_audio.delta', delta: Buffer.from([1, 0]).toString('base64') }));
  ws.emit('message', JSON.stringify({ type: 'response.output_audio_transcript.delta', delta: 'Hello.' }));
  ws.emit('message', JSON.stringify({ type: 'response.done', response: { status: 'completed', usage: { input_tokens: 7, output_token_details: { audio_tokens: 9 } } } }));
  assert.deepEqual(await p, { pcm: Buffer.from([1, 0]), transcript: 'Hello.', usage: { textIn: 7, audioOut: 9 } });
  const q = speak(ws, 'x'); ws.emit('message', JSON.stringify({ type: 'error', error: { message: 'no quota' } }));
  await assert.rejects(q, /no quota/);
});

test('wav writes a 16-bit mono header, costOf the list price', () => {
  const w = wav(Buffer.alloc(4)); assert.equal(w.toString('ascii', 0, 4), 'RIFF'); assert.equal(w.readUInt32LE(24), RATE); assert.equal(w.length, 48);
  assert.equal(costOf({ textIn: 1e6, audioOut: 0 }), 4); assert.equal(costOf({ textIn: 0, audioOut: 1e6 }), 64);
});

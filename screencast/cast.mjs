#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// Adapted from sail-proxy's screencast/cast.js (same author), licensed for this repository under Apache-2.0.
// Records the casts of a video: node cast.mjs <video> <name>|--all. Definitions come from
// videos/<video>/casts.mjs; the scrubbed cast goes to videos/<video>/casts/<name>.cast (committed), the raw
// output to out/<video>/casts/<name>.raw.log (mode 600, gitignored) for the operator's eyes only. A cast marked
// `installs` refuses to start while the demo installation exists. --all stops at the first take that fails, and
// removes the demo installation again once a take of the run has installed it (lib/takes.mjs).
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync, chmodSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { recordCast, serialize, castText, blankEvents } from './lib/cast.mjs';
import { loadMap } from './lib/check.mjs';
import { demoExists, downCommands, NAMESPACE, RELEASE } from './lib/demo.mjs';
import { runTakes } from './lib/takes.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const [video, which] = process.argv.slice(2);
if (!video || !which) { console.error('usage: node cast.mjs <video> <name>|--all'); process.exit(2); }
const defPath = join(here, 'videos', video, 'casts.mjs');
if (!existsSync(defPath)) { console.error(`no ${defPath.replace(here + '/', '')}`); process.exit(2); }
const { casts } = await import(pathToFileURL(defPath));
const names = which === '--all' ? Object.keys(casts) : [which];
const mapPath = join(here, 'redact.local.json');
let map = {};
try { if (existsSync(mapPath)) { map = loadMap(readFileSync(mapPath, 'utf8')); delete map._comment; } } catch (e) { console.error(e.message); process.exit(2); }
if (!Object.keys(map).length) { console.error('redact.local.json is missing or empty: run node redact-map.mjs first'); process.exit(2); }
// The raw output, unscrubbed: mode 600 under the gitignored out/, for the operator's eyes only.
const writeRaw = (name, raw) => {
  const rawDir = join(here, 'out', video, 'casts'); mkdirSync(rawDir, { recursive: true, mode: 0o700 });
  const rawPath = join(rawDir, `${name}.raw.log`);
  writeFileSync(rawPath, castText(raw), { mode: 0o600 }); chmodSync(rawPath, 0o600);
};
const take = async (name) => {
  const def = casts[name];
  if (!def) throw new Error('not defined');
  // A take that installs starts from nothing.
  if (def.installs && demoExists()) throw new Error(`${NAMESPACE} exists already: run node demo.mjs down first`);
  let r;
  try { r = await recordCast({ title: `${video}/${name}`, ...def }, { map, log: (l) => console.log(`  ${l}`) }); } catch (e) {
    if (e.raw) writeRaw(name, e.raw);
    if (e.raw) e.message += ` (output so far in out/${video}/casts/${name}.raw.log)`;
    throw e;
  }
  writeRaw(name, r.raw);
  if (r.misses.length) throw new Error(`redaction miss: ${r.misses.join(', ')} (raw output kept in out/${video}/casts/${name}.raw.log)`);
  const dir = join(here, 'videos', video, 'casts'); mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${name}.cast`), serialize(r.header, blankEvents(r.events, def.blank)));
  // A cast with fast-forwarded stretches also gets its real-time version, without the 2 s cap on idle gaps.
  if ((def.commands ?? []).some((c) => c && c.fastForward)) {
    const { idle_time_limit: _cap, ...header } = r.header;
    writeFileSync(join(dir, `${name}.realtime.cast`), serialize(header, blankEvents(r.realtime, def.blank)));
  }
  console.log(`cast ${video}/${name}: ${r.events.length} events, ${r.events[r.events.length - 1][0].toFixed(1)} s`);
};
const teardown = () => { for (const [cmd, ...args] of downCommands({ release: RELEASE, namespace: NAMESPACE })) spawnSync(cmd, args, { stdio: 'inherit' }); };
const { failed, error } = await runTakes(names, { take, installs: (name) => Boolean(casts[name]?.installs), teardown });
if (failed) {
  const left = names.slice(names.indexOf(failed) + 1);
  console.error(`FAILED ${failed}: ${error.message}${left.length ? `; not recorded: ${left.join(', ')}` : ''}`);
  process.exit(1);
}

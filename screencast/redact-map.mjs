#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// Writes redact.local.json (gitignored, mode 600) for recordings against the current kube context and
// the SAP AI Core service key in $SAP_AI_CORE_SERVICE_KEY_FILE. Prints how many values it maps, never
// the values.
import { execFileSync } from 'node:child_process';
import { chmodSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir, userInfo } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mapFrom } from './lib/redact-map.mjs';

const keyFile = process.env.SAP_AI_CORE_SERVICE_KEY_FILE;
if (!keyFile) { console.error('set SAP_AI_CORE_SERVICE_KEY_FILE to the service key file'); process.exit(2); }
let key;
try { key = JSON.parse(readFileSync(keyFile, 'utf8')); } catch { console.error('the service key file is not readable JSON'); process.exit(2); }
// Without --raw, kubectl leaves certificates and tokens out.
const kube = JSON.parse(execFileSync('kubectl', ['config', 'view', '--minify', '-o', 'json'], { encoding: 'utf8' }));
// Real value → shown value. No comment entry: the leak gate reads every key as a real value.
const map = mapFrom({ kube, key, home: homedir(), user: userInfo().username });
const out = join(dirname(fileURLToPath(import.meta.url)), 'redact.local.json');
writeFileSync(out, JSON.stringify(map, null, 2) + '\n', { mode: 0o600 });
chmodSync(out, 0o600);
console.log(`redact.local.json: ${Object.keys(map).length} values mapped`);

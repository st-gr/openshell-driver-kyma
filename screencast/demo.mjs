#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// node demo.mjs status|down: shows or removes the recordings' demo installation (release demo, namespace openshell-demo).
import { spawnSync } from 'node:child_process';
import { NAMESPACE, RELEASE, demoExists, downCommands } from './lib/demo.mjs';

const command = process.argv[2];
if (!['status', 'down'].includes(command)) { console.error('usage: node demo.mjs status|down'); process.exit(2); }
if (command === 'down') for (const [cmd, ...args] of downCommands({ release: RELEASE, namespace: NAMESPACE })) {
  console.log(`$ ${[cmd, ...args].join(' ')}`);
  if (spawnSync(cmd, args, { stdio: 'inherit' }).status !== 0) process.exit(1);
}
console.log(demoExists() ? `${NAMESPACE} exists` : `${NAMESPACE} does not exist`);

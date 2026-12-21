// SPDX-License-Identifier: Apache-2.0
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runTakes } from './takes.mjs';

// A run of takes where `fails` names the take that throws and `installing` the takes that install.
async function run(names, { fails, installing = [] }) {
  const taken = []; let teardowns = 0;
  const result = await runTakes(names, {
    installs: (n) => installing.includes(n),
    take: async (n) => { taken.push(n); if (n === fails) throw new Error(`${n} broke`); },
    teardown: () => { teardowns++; }
  });
  return { taken, teardowns, result };
}

test('a run stops at the first take that fails, so later takes never overwrite good recordings', async () => {
  const r = await run(['render', 'look', 'install'], { fails: 'render' });
  assert.deepEqual(r.taken, ['render']);
  assert.equal(r.result.failed, 'render');
  assert.match(r.result.error.message, /render broke/);
});

test('a take that fails after a take of the same run installed removes the demo install once', async () => {
  const r = await run(['setup', 'connect', 'claude'], { fails: 'connect', installing: ['setup'] });
  assert.deepEqual(r.taken, ['setup', 'connect']);
  assert.equal(r.teardowns, 1);
});

test('a take that installs and fails removes the demo install', async () => {
  assert.equal((await run(['setup', 'connect'], { fails: 'setup', installing: ['setup'] })).teardowns, 1);
});

test('nothing is removed when no take of this run installed', async () => {
  assert.equal((await run(['connect', 'claude'], { fails: 'claude', installing: ['setup'] })).teardowns, 0);
});

test('a run where every take succeeds removes nothing and names no failure', async () => {
  const r = await run(['setup', 'cleanup'], { installing: ['setup'] });
  assert.deepEqual([r.taken, r.teardowns, r.result.failed], [['setup', 'cleanup'], 0, null]);
});

// SPDX-License-Identifier: Apache-2.0
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startStageServer } from './render.mjs';

test('the stage server serves its page, the player, the fonts and the logo, on loopback only, and nothing else', async () => {
  const server = await startStageServer();
  try {
    const { address, port } = server.address();
    assert.equal(address, '127.0.0.1');
    const status = async (p) => (await fetch(`http://127.0.0.1:${port}${p}`)).status;
    for (const p of ['/stage.html', '/player/asciinema-player.min.js', '/player/asciinema-player.css', '/fonts/jetbrains-mono-latin-400-normal.woff2', '/logo.svg']) assert.equal(await status(p), 200, p);
    for (const p of ['/', '/etc/passwd', '/player/%2e%2e/%2e%2e/package.json', '/redact.local.json']) assert.equal(await status(p), 404, p);
  } finally { server.close(); }
});

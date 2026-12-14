// SPDX-License-Identifier: Apache-2.0
// The README's teaser: the hero take's liveliest sections as an animated SVG (GitHub runs no player).
// `node teaser.mjs hero` renders it from casts/hero.cast, so a new take needs only a re-render.
export const teaser = {
  cast: 'hero',
  out: 'teaser.svg',
  // A card is its own section at normal speed, so it stays long enough to read; the work after it plays faster.
  sections: [
    { from: 'download the setup script', to: 'download the setup script', holdMs: 1200 },
    // The setup script asks its questions and installs OpenShell, up to its next steps.
    { from: 'python3 openshell-kyma-setup', to: 'Next steps', speed: 3.5, holdMs: 1500 },
    // Inside the sandbox nothing gets out that the policy does not grant.
    { from: 'the network is closed', to: 'the network is closed', holdMs: 1200 },
    { from: 'curl -sS --max-time 10 https://example.com', to: 'github.com port 443', speed: 1.5, holdMs: 1500 },
    // Claude Code answers through the SAP AI Core service key, up to its "… for 4s · done" line (the answer's own
    // words change with every take).
    { from: 'granted: the Claude models', to: 'granted: the Claude models', holdMs: 1200 },
    { from: 'I trust', to: 'done', speed: 2.5, holdMs: 5000 }
  ]
};

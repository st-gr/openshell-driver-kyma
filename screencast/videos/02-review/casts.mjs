// SPDX-License-Identifier: Apache-2.0
// "Review before you deploy": the commands of docs/review-before-deploy.md with the published release. render and
// look change nothing in the cluster; install installs release demo in namespace openshell-demo.
//
//   export KUBECONFIG=… SAP_AI_CORE_SERVICE_KEY_FILE=…
//   node redact-map.mjs && node cast.mjs 02-review --all && node demo.mjs down
import { mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { NAMESPACE, RELEASE } from '../../lib/demo.mjs';

const home = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'out', '02-review-home');
mkdirSync(home, { recursive: true, mode: 0o700 });
const PS1 = '\\[\\e[38;2;45;212;191m\\]you@laptop\\[\\e[0m\\]:\\[\\e[38;2;96;165;250m\\]\\w\\[\\e[0m\\]\\$ ';
const env = { HOME: home, PS1, KUBECONFIG: process.env.KUBECONFIG ?? '', SAP_AI_CORE_SERVICE_KEY_FILE: process.env.SAP_AI_CORE_SERVICE_KEY_FILE ?? '', KUBE_CACHE: join(homedir(), '.kube', 'cache') };
const common = { cols: 110, rows: 30, cwd: home, env };
const DOWNLOAD = 'https://github.com/st-gr/openshell-driver-kyma/releases/latest/download';

const answers = [
  { waitFor: 'Use the cluster of kube context', send: 'y<enter>', pauseMs: 500 },
  { waitFor: 'Namespace', send: `${NAMESPACE}<enter>` },
  { waitFor: 'Helm release name', send: `${RELEASE}<enter>` },
  { waitFor: 'Model source', send: '<enter>' },
  { waitFor: 'SAP AI Core service key file', send: '~/service-key.json<enter>' },
  { waitFor: 'SAP AI Core resource group', send: '<enter>' },
  { waitFor: 'Models (the first is the default)', send: '<enter>', pauseMs: 800 },
  { waitFor: 'Disable Claude telemetry', send: '<enter>' }
];
const goAhead = { waitFor: 'Number to change, Enter to continue', send: '<enter>', pauseMs: 2500 };

export const casts = {
  render: { ...common,
    setup: ['[ -n "$KUBECONFIG" ] && [ -r "$SAP_AI_CORE_SERVICE_KEY_FILE" ] || { echo "set KUBECONFIG and SAP_AI_CORE_SERVICE_KEY_FILE"; exit 1; }',
      'find "$HOME" -mindepth 1 -delete; chmod 700 "$HOME"', '(umask 077 && cp "$SAP_AI_CORE_SERVICE_KEY_FILE" "$HOME/service-key.json")',
      'mkdir -p "$HOME/.kube" && ln -s "$KUBE_CACHE" "$HOME/.kube/cache"', `curl -fsSLO ${DOWNLOAD}/openshell-kyma-setup.pyz`],
    commands: [{ cmd: 'python3 openshell-kyma-setup.pyz --render openshell-kyma/render', timeoutMs: 300000, holdMs: 2500, input: [...answers, goAhead] }] },
  look: { ...common, commands: [
    { cmd: 'ls openshell-kyma/render', holdMs: 2000 },
    { cmd: 'cat openshell-kyma/render/README.txt', holdMs: 2500 },
    { cmd: 'grep -rn REDACTED openshell-kyma/render | cut -c1-100 | head', holdMs: 2000 },
    { cmd: 'grep -A12 "^rules:" openshell-kyma/render/*-clusterrole.yaml', holdMs: 2500 }
  ] },
  install: { ...common, installs: true, commands: [
    { cmd: 'python3 openshell-kyma-setup.pyz', timeoutMs: 900000, holdMs: 2500, input: [...answers, { waitFor: 'Next', send: '1<enter>' }, goAhead],
      fastForward: { from: 'Namespace', to: 'Disable Claude telemetry', seconds: 4 } },
    { cmd: `kubectl -n ${NAMESPACE} get pods`, holdMs: 2000 }
  ] }
};

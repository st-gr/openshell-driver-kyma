// SPDX-License-Identifier: Apache-2.0
// "Try it in 15 minutes": the commands of docs/try-it.md, with the published release, as release demo in namespace
// openshell-demo. Recorded in order, since each one continues where the one before ended:
//
//   export KUBECONFIG=… SAP_AI_CORE_SERVICE_KEY_FILE=…
//   node redact-map.mjs && node cast.mjs 01-try-it --all     # download, setup, connect, claude, policy, cleanup
//   node demo.mjs down                                       # after a failed take; cleanup removes it on camera
//
// The scratch home (out/01-try-it-home) keeps the operator's own openshell and helm configuration out of it.
import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { NAMESPACE, RELEASE } from '../../lib/demo.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const home = join(root, 'screencast', 'out', '01-try-it-home');
mkdirSync(home, { recursive: true, mode: 0o700 });
const PS1 = '\\[\\e[38;2;45;212;191m\\]you@laptop\\[\\e[0m\\]:\\[\\e[38;2;96;165;250m\\]\\w\\[\\e[0m\\]\\$ ';
const env = { HOME: home, PS1, KUBECONFIG: process.env.KUBECONFIG ?? '', SAP_AI_CORE_SERVICE_KEY_FILE: process.env.SAP_AI_CORE_SERVICE_KEY_FILE ?? '', KUBE_CACHE: join(homedir(), '.kube', 'cache') };
const common = { cols: 110, rows: 30, cwd: home, env };
// The port the script's next steps name on this machine: 8080 unless it is taken.
const PORT = execFileSync('python3', ['-c', 'from openshell_kyma_setup.nextsteps import free_local_port; print(free_local_port())'], { cwd: join(root, 'setup'), encoding: 'utf8' }).trim();
const DOWNLOAD = 'https://github.com/st-gr/openshell-driver-kyma/releases/latest/download';
const PROMPT = 'In two sentences, what is SAP BTP Kyma?';

const forward = `kubectl -n ${NAMESPACE} port-forward \\\n  svc/${RELEASE}-openshell-driver-kyma ${PORT}:8080 >/dev/null 2>&1 &`;
const gateway = `openshell --gateway ${RELEASE}-local`;
const stopJobs = "trap 'kill $(jobs -p) 2>/dev/null' EXIT"; // the port-forward ends with its recording
// Hidden: the casts inside the sandbox open their own port-forward and connect.
const inside = [stopJobs, forward.replace(' \\\n ', ''), `until curl -s -o /dev/null http://127.0.0.1:${PORT}/; do sleep 1; done`, `${gateway} sandbox connect first`,
  '[ "$(id -un)" = sandbox ] || exit 1']; // never type the next commands on the operator's machine

export const casts = {
  download: { ...common,
    setup: ['[ -n "$KUBECONFIG" ] && [ -r "$SAP_AI_CORE_SERVICE_KEY_FILE" ] || { echo "set KUBECONFIG and SAP_AI_CORE_SERVICE_KEY_FILE"; exit 1; }',
      'find "$HOME" -mindepth 1 -delete; chmod 700 "$HOME"', '(umask 077 && cp "$SAP_AI_CORE_SERVICE_KEY_FILE" "$HOME/service-key.json")',
      'mkdir -p "$HOME/.kube" && ln -s "$KUBE_CACHE" "$HOME/.kube/cache"'],
    commands: [
      { cmd: `curl -fsSLO \\\n  ${DOWNLOAD}/openshell-kyma-setup.pyz`, paste: true },
      { cmd: `curl -fsSLO \\\n  ${DOWNLOAD}/openshell-kyma-setup.pyz.sha256`, paste: true },
      { cmd: 'shasum -a 256 -c openshell-kyma-setup.pyz.sha256', paste: true, holdMs: 1500 }
    ] },
  setup: { ...common, installs: true, timeoutMs: 900000, commands: [
    { cmd: 'python3 openshell-kyma-setup.pyz', holdMs: 2500, input: [
      { waitFor: 'Use the cluster of kube context', send: 'y<enter>', pauseMs: 800 },
      { waitFor: 'Namespace', send: `${NAMESPACE}<enter>` },
      { waitFor: 'Helm release name', send: `${RELEASE}<enter>` },
      { waitFor: 'Model source', send: '<enter>', pauseMs: 600 },
      { waitFor: 'SAP AI Core service key file', send: '~/service-key.json<enter>' },
      { waitFor: 'SAP AI Core resource group', send: '<enter>' },
      { waitFor: 'Models (the first is the default)', send: '<enter>', pauseMs: 1500 },
      { waitFor: 'Disable Claude telemetry', send: '<enter>' },
      { waitFor: 'Next', send: '<enter>', pauseMs: 600 },
      { waitFor: 'Number to change, Enter to continue', send: '<enter>', pauseMs: 2500 }
    ] }
  ] },
  connect: { ...common, setup: [stopJobs], commands: [
    { cmd: forward, paste: true, holdMs: 2500 },
    { cmd: `openshell gateway add http://127.0.0.1:${PORT} --name ${RELEASE}-local`, paste: true, holdMs: 1500 },
    { cmd: `${gateway} sandbox create --name first --provider ${RELEASE}-anthropic \\\n  --from ghcr.io/st-gr/sandbox-claude:latest --detach`, paste: true, timeoutMs: 400000, holdMs: 1500,
      fastForward: { from: 'Requesting sandbox', to: 'sandbox@', seconds: 4 } },
    { cmd: `${gateway} sandbox connect first`, paste: true, timeoutMs: 300000, holdMs: 1500 }
  ] },
  claude: { ...common, setup: inside, commands: [
    // A new sandbox asks whether to trust the folder (default No, so Down). The answer counts as finished a few
    // seconds after it mentions Kubernetes, which the question does not.
    { cmd: 'claude', timeoutMs: 300000, holdMs: 1500, input: [
      { waitFor: 'Itrustthisfolder', pauseMs: 2500, send: '<down><enter>', timeoutMs: 60000 },
      { waitFor: 'shift+tab to cycle', pauseMs: 1500, send: `${PROMPT}<enter>`, timeoutMs: 60000 },
      { waitFor: /Kubernetes/, pauseMs: 9000, send: '/exit<enter>', timeoutMs: 180000 }
    ] }
  ] },
  policy: { ...common, setup: inside, commands: [
    { cmd: 'curl -sS --max-time 10 https://example.com', timeoutMs: 30000, holdMs: 1500 },
    // Ctrl-D leaves the sandbox running; the prompt that follows is the laptop's.
    { cmd: 'curl -sS --max-time 10 https://github.com', timeoutMs: 30000, holdMs: 1500, input: [{ waitFor: 'connect to github.com', pauseMs: 3000, send: '<ctrl-d>' }] }
  ] },
  cleanup: { ...common, timeoutMs: 400000, commands: [
    { cmd: `helm -n ${NAMESPACE} uninstall ${RELEASE}`, paste: true, holdMs: 1500 },
    { cmd: `kubectl delete namespace ${NAMESPACE}`, paste: true, holdMs: 1500 }
  ] }
};

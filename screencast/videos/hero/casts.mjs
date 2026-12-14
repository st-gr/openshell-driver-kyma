// SPDX-License-Identifier: Apache-2.0
// The home page's terminal, in four sections, each opened by a title card: the setup script is downloaded,
// checked and installs a release (stage A); the gateway is reached and a sandbox created; inside it, what
// the policy does not grant (the open internet) is refused; Claude Code, which it does grant, answers in its own interface.
// Recorded in a scratch home (screencast/out/hero-home), so the operator's openshell and helm configuration
// stay untouched; the service key is copied there by a hidden setup step and only its path is ever typed.
//
// The download: the hidden setup builds the .pyz and its .sha256 exactly as the release does
// (setup/build_pyz.py) and puts a curl function in the recording shell that serves only the
// releases/latest/download URLs from those files; any other URL goes to the real curl. So the video shows
// the commands docs/try-it.md gives, before that release exists. The site goes public with the release.
//
//   KUBECONFIG=… SAP_AI_CORE_SERVICE_KEY_FILE=… node redact-map.mjs
//   KUBECONFIG=… SAP_AI_CORE_SERVICE_KEY_FILE=… node cast.mjs hero rehearsal   # changes nothing
//   KUBECONFIG=… SAP_AI_CORE_SERVICE_KEY_FILE=… node cast.mjs hero hero        # installs release demo
//
// Teardown after the hero take: stop the port-forward, helm -n openshell-demo uninstall demo, then delete the namespace.
import { execFileSync } from 'node:child_process';
import { chmodSync, mkdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const home = join(root, 'screencast', 'out', 'hero-home');
mkdirSync(home, { recursive: true, mode: 0o700 }); chmodSync(home, 0o700);
const chartVersion = /^version:\s*(\S+)/m.exec(readFileSync(join(root, 'deploy', 'helm', 'openshell-driver-kyma', 'Chart.yaml'), 'utf8'))[1];
// A kubeconfig that logs in through kubectl-oidc_login keeps its token under ~/.kube/cache: the scratch home
// links to the operator's cache, so no new login (and no browser) is needed.
const env = { HOME: home, KUBECONFIG: process.env.KUBECONFIG ?? '', SAP_AI_CORE_SERVICE_KEY_FILE: process.env.SAP_AI_CORE_SERVICE_KEY_FILE ?? '', KUBE_CACHE: join(homedir(), '.kube', 'cache') };
// A coloured prompt; it ends in "$ ", which is how the recorder knows a command finished.
const PS1 = '\\[\\e[38;2;45;212;191m\\]you@laptop\\[\\e[0m\\]:\\[\\e[38;2;96;165;250m\\]\\w\\[\\e[0m\\]\\$ ';
const common = { cols: 110, rows: 30, cwd: home, env: { ...env, PS1 } };
// The local port the setup's next steps suggest on this machine (8080 unless it is taken), so the video shows
// the same port-forward the script just printed.
const LOCAL_PORT = execFileSync('python3', ['-c', 'from openshell_kyma_setup.nextsteps import free_local_port; print(free_local_port())'],
  { cwd: join(root, 'setup'), encoding: 'utf8' }).trim();
const DOWNLOAD = 'https://github.com/st-gr/openshell-driver-kyma/releases/latest/download';

export const NAMESPACE = 'openshell-demo';
export const RELEASE = 'demo';
const PROMPT = 'In two sentences, what is SAP BTP Kyma?';

const download = [
  { card: { title: 'INSTALL', subtitle: 'download the setup script, check it, install OpenShell on your Kyma cluster' } },
  // Pasted, as from docs/try-it.md; the URL on a line of its own so it does not wrap at 110 columns.
  { cmd: `curl -fsSLO \\\n  ${DOWNLOAD}/openshell-kyma-setup.pyz`, paste: true, holdMs: 900 },
  { cmd: `curl -fsSLO \\\n  ${DOWNLOAD}/openshell-kyma-setup.pyz.sha256`, paste: true, holdMs: 900 },
  { cmd: 'shasum -a 256 -c openshell-kyma-setup.pyz.sha256', paste: true, holdMs: 1200 }
];

// Hidden: a fresh scratch home with the key copy (mode 600) and the setup script built as the release builds it.
const setup = [
  `[ -n "$KUBECONFIG" ] && [ -r "$SAP_AI_CORE_SERVICE_KEY_FILE" ] || { echo "set KUBECONFIG and SAP_AI_CORE_SERVICE_KEY_FILE"; exit 1; }`,
  'find "$HOME" -mindepth 1 -delete; chmod 700 "$HOME"',
  '(umask 077 && cp "$SAP_AI_CORE_SERVICE_KEY_FILE" "$HOME/service-key.json")',
  'mkdir -p "$HOME/.kube" && ln -s "$KUBE_CACHE" "$HOME/.kube/cache"',
  'mkdir -p "$HOME/.release"',
  `python3 "${root}/setup/build_pyz.py" --version ${chartVersion} --upstream-version "$(cd "${root}/setup" && python3 -c 'from openshell_kyma_setup.release import release_info; print(release_info().upstream_version)')" --out "$HOME/.release/openshell-kyma-setup.pyz" >/dev/null || exit 1`,
  `curl() { local u="\${!#}"; case "$u" in ${DOWNLOAD}/*) cp "$HOME/.release/\${u##*/}" . ;; *) command curl "$@" ;; esac; }`
];

const answers = [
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
];

export const casts = {
  // Answers no to the first question: after namespace and release the script stops with nothing changed. Checks the toolkit and the map.
  rehearsal: { ...common, setup, commands: [...download, { cmd: 'python3 openshell-kyma-setup.pyz', timeoutMs: 60000, holdMs: 2000, input: [{ ...answers[0], send: 'n<enter>' }, { waitFor: 'Namespace', send: '<enter>' }, { waitFor: 'Helm release name', send: '<enter>' }] }] },
  hero: { ...common, setup, timeoutMs: 900000, commands: [
    ...download,
    { cmd: 'python3 openshell-kyma-setup.pyz', paste: true, timeoutMs: 900000, holdMs: 2500, input: answers },
    { card: { title: 'CONNECT', subtitle: 'reach the gateway, then start a sandbox' } },
    // Long commands appear at once, as pasted from the docs: watching them typed key by key is dead time.
    { cmd: `kubectl -n ${NAMESPACE} port-forward \\\n  svc/${RELEASE}-openshell-driver-kyma ${LOCAL_PORT}:8080 >/dev/null 2>&1 &`, paste: true, holdMs: 2000 },
    { cmd: `openshell gateway add http://127.0.0.1:${LOCAL_PORT} --name ${RELEASE}-local`, paste: true, holdMs: 1500 },
    // The image pull and the sandbox's start (about a minute) play in 1 s, up to the sandbox's own prompt.
    { cmd: `openshell --gateway ${RELEASE}-local sandbox create --name first --provider ${RELEASE}-anthropic \\\n  --from ghcr.io/st-gr/sandbox-claude:latest --detach`, paste: true, timeoutMs: 300000, holdMs: 1500,
      fastForward: { from: 'Requesting sandbox', to: 'sandbox@', seconds: 1 } },
    { cmd: `openshell --gateway ${RELEASE}-local sandbox connect first`, paste: true, timeoutMs: 300000, holdMs: 1000 },
    // Inside the sandbox from here: its shell answers Ctrl-L after each card.
    { card: { title: 'DENIED\nBY DEFAULT', subtitle: 'inside the sandbox the network is closed: only what the policy grants gets out' } },
    { cmd: 'curl -sS --max-time 10 https://example.com', paste: true, timeoutMs: 30000, holdMs: 1500 },
    { cmd: 'curl -sS --max-time 10 https://github.com', paste: true, timeoutMs: 30000, holdMs: 2000 },
    { card: { title: 'CLAUDE\nCODE', subtitle: 'granted: the Claude models of your SAP AI Core service key' } },
    // Claude Code's own interface. A new sandbox asks one thing first: trust the folder (default No, so Down);
    // the image's wrapper has already approved the provider's key. The answer is taken as finished a few seconds
    // after it mentions Kubernetes (the question does not); /exit then returns to the sandbox's shell.
    { cmd: 'claude', timeoutMs: 300000, holdMs: 2500, input: [
      { waitFor: 'Itrustthisfolder', pauseMs: 1500, send: '<down><enter>', timeoutMs: 60000 },
      { waitFor: 'shift+tab to cycle', pauseMs: 1500, send: `${PROMPT}<enter>`, timeoutMs: 60000 },
      { waitFor: /Kubernetes/, pauseMs: 9000, send: '/exit<enter>', timeoutMs: 180000 }
    ] }
  ] }
};

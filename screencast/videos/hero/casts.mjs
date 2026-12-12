// SPDX-License-Identifier: Apache-2.0
// The home page's terminal: the setup script installs a release (stage A), then a sandbox is created
// and Claude Code answers inside it. Recorded in a scratch home (screencast/out/hero-home), so the
// operator's openshell and helm configuration stay untouched; the service key is copied there by a
// hidden setup step and only its path is ever typed.
//
//   KUBECONFIG=… SAP_AI_CORE_SERVICE_KEY_FILE=… node redact-map.mjs
//   KUBECONFIG=… SAP_AI_CORE_SERVICE_KEY_FILE=… node cast.mjs hero rehearsal   # changes nothing
//   KUBECONFIG=… SAP_AI_CORE_SERVICE_KEY_FILE=… node cast.mjs hero hero        # installs release demo
//
// Teardown after the hero take: helm -n openshell-demo uninstall demo, then delete the namespace.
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
const common = { cols: 110, rows: 30, cwd: home, env };

export const NAMESPACE = 'openshell-demo';
export const RELEASE = 'demo';
const PROMPT = 'In two sentences, what is SAP BTP Kyma?';

// Hidden: a fresh scratch home with the key copy (mode 600) and the setup script built as the release builds it.
const setup = [
  `[ -n "$KUBECONFIG" ] && [ -r "$SAP_AI_CORE_SERVICE_KEY_FILE" ] || { echo "set KUBECONFIG and SAP_AI_CORE_SERVICE_KEY_FILE"; exit 1; }`,
  'find "$HOME" -mindepth 1 -delete; chmod 700 "$HOME"',
  '(umask 077 && cp "$SAP_AI_CORE_SERVICE_KEY_FILE" "$HOME/service-key.json")',
  'mkdir -p "$HOME/.kube" && ln -s "$KUBE_CACHE" "$HOME/.kube/cache"',
  `python3 "${root}/setup/build_pyz.py" --version ${chartVersion} --upstream-version "$(cd "${root}/setup" && python3 -c 'from openshell_kyma_setup.release import release_info; print(release_info().upstream_version)')" --out "$HOME/openshell-kyma-setup.pyz" >/dev/null || exit 1`,
  'rm -f "$HOME/openshell-kyma-setup.pyz.sha256"'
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
  rehearsal: { ...common, setup, commands: [{ cmd: 'python3 openshell-kyma-setup.pyz', timeoutMs: 60000, holdMs: 2000, input: [{ ...answers[0], send: 'n<enter>' }, { waitFor: 'Namespace', send: '<enter>' }, { waitFor: 'Helm release name', send: '<enter>' }] }] },
  hero: { ...common, setup, timeoutMs: 900000, commands: [
    { cmd: 'python3 openshell-kyma-setup.pyz', timeoutMs: 900000, holdMs: 2500, input: answers },
    // Local port 8090: 8080 is often taken on the operator's machine.
    { cmd: `kubectl -n ${NAMESPACE} port-forward svc/${RELEASE}-openshell-driver-kyma 8090:8080 >/dev/null 2>&1 &`, holdMs: 3000 },
    { cmd: `openshell gateway add http://127.0.0.1:8090 --name ${RELEASE}-local`, holdMs: 1500 },
    { cmd: `openshell --gateway ${RELEASE}-local sandbox create --name first --provider ${RELEASE}-anthropic \\\n  --from ghcr.io/st-gr/sandbox-claude:latest --detach`, timeoutMs: 300000, holdMs: 1500 },
    { cmd: `openshell --gateway ${RELEASE}-local sandbox connect first`, timeoutMs: 300000, holdMs: 1000 },
    // The recording ends on the answer: the recorder leaves the shells after it stops recording, and the player
    // holds the last frame before it loops (HeroTerminal.vue).
    { cmd: `claude -p "${PROMPT}"`, timeoutMs: 180000, holdMs: 1000 }
  ] }
};

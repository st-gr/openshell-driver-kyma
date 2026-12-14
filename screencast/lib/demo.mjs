// SPDX-License-Identifier: Apache-2.0
// The throwaway installation the recordings use, next to whatever else runs on the cluster. Nothing here can name
// another release or namespace.
import { spawnSync } from 'node:child_process';

export const RELEASE = 'demo';
export const NAMESPACE = 'openshell-demo';

export function downCommands({ release, namespace }) {
  if (release !== RELEASE || namespace !== NAMESPACE) throw new Error(`refusing: only ${RELEASE} in ${NAMESPACE} is taken down`);
  // helm first: a deleted namespace would leave the release's cluster-wide roles behind.
  return [
    ['helm', '-n', namespace, 'uninstall', release, '--ignore-not-found', '--wait'],
    ['kubectl', 'delete', 'namespace', namespace, '--ignore-not-found', '--wait', '--timeout=300s']
  ];
}

export function demoExists() {
  const r = spawnSync('kubectl', ['get', 'namespace', NAMESPACE, '--ignore-not-found', '-o', 'name'], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error('cannot reach the cluster (kubectl failed)'); // its message may name the host
  return r.stdout.trim() !== '';
}

// SPDX-License-Identifier: Apache-2.0
// Adapted from sail-proxy's screencast/check.js (same author), licensed for this repository under
// Apache-2.0.
//
// The in-process secret patterns the cast recorder checks a recording against before writing it:
// real values from the redaction map, key patterns, foreign e-mails, cluster hosts and ids, SAP hosts
// and addresses. The repository-wide gate is scripts/check-leaks.py; this is the same idea for a
// recording that does not exist as a file yet.
import { CLUSTER_HOST, CLUSTER_ID, NON_EXAMPLE_EMAIL, SAP_AI_CORE_HOST } from './redact.mjs';

// A client-secret value that starts with one of these is a placeholder or a code expression (env.X), not a secret.
const PLACEHOLDER = '<|your-|\\$\\{|example|changeme|xxx|env\\.|process\\.env';

const PATTERNS = [
  ['anthropic key', /sk-ant-/],
  ['api key', /\bsk-(?!demo-)[A-Za-z0-9_-]{20,}\b/],
  ['github token', /\b(gho_|ghp_|github_pat_)/],
  ['aws access key id', /\bAKIA[0-9A-Z]{16}\b/],
  ['sap deployment id', /\b(?=[0-9a-f]*[a-f])(?=[0-9a-f]*[0-9])[0-9a-f]{16}\b/],
  ['client secret value', new RegExp(`client[_-]?secret["']?\\s*[:=]\\s*["']?(?!(?:${PLACEHOLDER}))[^\\s"'<>]{16,}`, 'i')],
  ['private key', /BEGIN [A-Z ]*PRIVATE KEY/],
  ['kyma host', new RegExp(CLUSTER_HOST.source, 'i')],
  ['cluster id', new RegExp(CLUSTER_ID.source)],
  // The docs' <subdomain>.authentication.<region> placeholder cannot match: '>' precedes the dot.
  ['sap auth host', /\b[a-z0-9-]+\.authentication\.[a-z0-9-]+\.hana\.ondemand\.com\b/i],
  ['sap ai core host', new RegExp(SAP_AI_CORE_HOST.source, 'i')],
  // 0.0.0.0 is the bind-all address, not a host.
  ['ip address', /\b(?!127\.)(?!203\.0\.113\.)(?!0\.0\.0\.0\b)(?:\d{1,3}\.){3}\d{1,3}\b/],
  ['non-example email', NON_EXAMPLE_EMAIL]
];

export function scan(files, { map = {}, readFile }) {
  const hits = [];
  const real = Object.keys(map);
  for (const file of files) {
    const text = readFile(file);
    if (text == null) continue;
    text.split('\n').forEach((line, i) => {
      for (const v of real) if (v && line.includes(v)) hits.push({ file, line: i + 1, pattern: 'redaction map value' });
      for (const [name, re] of PATTERNS) if (re.test(line)) hits.push({ file, line: i + 1, pattern: name });
    });
  }
  return hits;
}

// Parse the local map. A malformed file must never echo its content, so the parse error is replaced.
export function loadMap(text) {
  try { return JSON.parse(text); } catch { throw new Error('redact.local.json is not valid JSON'); }
}

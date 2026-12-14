// SPDX-License-Identifier: Apache-2.0
// Adapted from sail-proxy's screencast/lib/redact.mjs (same author), licensed for this repository
// under Apache-2.0.
//
// Redaction of recordings: a map of real → shown values applied to text, then generic patterns. The
// shown values are the placeholders scripts/check-leaks.py accepts (cluster c-0000000, the
// 203.0.113.0/24 documentation range, example hosts).

// The cluster label of a Kyma host (the c-… in api.c-….kyma.ondemand.com); the labels before it stay.
export const CLUSTER_HOST = /(?<![a-z0-9-])(?!c-0000000\.)[a-z0-9-]+\.kyma\.ondemand\.com/gi;
// A bare cluster id, as in a kube context or a Gardener shoot name.
export const CLUSTER_ID = /\bc-(?!0000000\b)[0-9a-f]{7}\b/g;
// Any SAP AI Core API host: every host under ml.hana.ondemand.com.
export const SAP_AI_CORE_HOST = /(?<![a-z0-9.-])[a-z0-9.-]+\.ml\.hana\.ondemand\.com/gi;
export const GENERIC = [
  [CLUSTER_HOST, 'c-0000000.kyma.ondemand.com'],
  [CLUSTER_ID, 'c-0000000'],
  [SAP_AI_CORE_HOST, 'api.ai.example.sap'],
  [/\b(?!127\.)(?!203\.0\.113\.)(?:\d{1,3}\.){3}\d{1,3}\b/g, '203.0.113.7'],
  [/\b[a-z0-9-]+\.authentication\.[a-z0-9-]+\.hana\.ondemand\.com\b/gi, 'auth.example.sap'],
  // Azure OpenAI (classic Cognitive Services) keys: 32 lower-case hex characters, with at least one letter and one
  // digit. Request and trace ids of the same shape are masked too, which a screen never needs to show.
  [/\b(?=[0-9a-f]*[a-f])(?=[0-9a-f]*[0-9])[0-9a-f]{32}\b/g, '••••••••']
];
const GENERIC_NAMES = ['cluster host', 'cluster id', 'SAP AI Core host', 'IPv4 address', 'SAP auth host', 'azure key'];
// AWS-shaped access key ids become a neutral placeholder (no access-key-shaped literal in the repository).
export const ACCESS_KEY_ID = [/\bAKIA[0-9A-Z]{16}\b/g, 'DEMO-ACCESS-KEY-ID'];
// Any sk- API key value becomes one demo key. sk-demo-… values are the documentation's.
export const API_KEY = [/\bsk-(?!demo-)[A-Za-z0-9_-]{20,}\b/g, 'sk-demo-00000000000000000000'];
// SAP AI Core deployment ids (16 lower-case hex characters with at least one letter, so a 16-digit
// number stays) become demo-deployment-<n>, numbered by first appearance, the same id always the same.
export const DEPLOYMENT_ID = /\b(?=[0-9a-f]*[a-f])[0-9a-f]{16}\b/g;

export function applyMap(text, map) {
  let out = text;
  for (const key of Object.keys(map).filter(Boolean).sort((a, b) => b.length - a.length)) out = out.split(key).join(map[key]);
  for (const [re, rep] of GENERIC) out = out.replace(re, rep);
  out = out.replace(ACCESS_KEY_ID[0], ACCESS_KEY_ID[1]);
  out = out.replace(API_KEY[0], API_KEY[1]);
  const ids = new Map();
  out = out.replace(DEPLOYMENT_ID, (id) => { if (!ids.has(id)) ids.set(id, `demo-deployment-${ids.size + 1}`); return ids.get(id); });
  return out;
}

// The documentation domains: the only e-mail domains a recording may show.
export const ALLOWED_EMAIL_DOMAINS = 'example\\.com|example\\.org|example\\.net|test\\.com|localhost';
export const NON_EXAMPLE_EMAIL = new RegExp(`\\b[A-Za-z0-9._%+-]+@(?!(?:${ALLOWED_EMAIL_DOMAINS})\\b)[A-Za-z0-9.-]+\\.[A-Za-z]{2,}\\b`);

// Names a leak by the mock value it should have shown (or the pattern), never by the real value.
export function redactionMisses(text, m) {
  const misses = [];
  for (const [real, mock] of Object.entries(m)) if (real && text.includes(real)) misses.push(`map entry shown as "${mock}"`);
  GENERIC.forEach(([re], i) => { if (new RegExp(re.source, re.flags.replace('g', '')).test(text)) misses.push(GENERIC_NAMES[i]); });
  if (NON_EXAMPLE_EMAIL.test(text)) misses.push('non-example email');
  if (new RegExp(ACCESS_KEY_ID[0].source).test(text)) misses.push('access key id');
  if (new RegExp(API_KEY[0].source).test(text)) misses.push('api key');
  if (new RegExp(DEPLOYMENT_ID.source).test(text)) misses.push('deployment id');
  return misses;
}

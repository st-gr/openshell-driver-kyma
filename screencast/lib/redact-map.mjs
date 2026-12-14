// SPDX-License-Identifier: Apache-2.0
// The redaction map for a recording against a real cluster: every value a recording could show that
// names the cluster, the SAP AI Core instance or the operator, mapped to what the screen shows instead.

const SHOWN_HOST = (host) => {
  if (/\.authentication\.[a-z0-9-]+\.hana\.ondemand\.com$/i.test(host)) return 'auth.example.sap';
  if (/\.ml\.hana\.ondemand\.com$/i.test(host)) return 'api.ai.example.sap';
  if (/\.kyma\.ondemand\.com$/i.test(host)) return host.replace(/[a-z0-9-]+\.kyma\.ondemand\.com$/i, 'c-0000000.kyma.ondemand.com');
  return null;
};

// Leaf string values of a service key with their field name; shorter ones (a region, a flag) say nothing.
function* leaves(value, field = '') {
  if (typeof value === 'string') { if (value.length >= 6) yield [field, value]; return; }
  if (value && typeof value === 'object') for (const [k, v] of Object.entries(value)) yield* leaves(v, k);
}

// kube: `kubectl config view --minify -o json`; key: the parsed service key; home and user: the operator's.
export function mapFrom({ kube = {}, key = {}, home, user }) {
  const map = {};
  const host = (url) => { try { return new URL(url).host; } catch { return null; } };
  for (const c of kube.contexts ?? []) {
    map[c.name] = 'my-kyma';
    if (c.context?.cluster) map[c.context.cluster] = 'my-kyma';
    if (c.context?.user) map[c.context.user] = 'my-kyma-user';
  }
  for (const c of kube.clusters ?? []) {
    map[c.name] = 'my-kyma';
    const h = host(c.cluster?.server ?? '');
    if (h && SHOWN_HOST(h)) map[h] = SHOWN_HOST(h);
  }
  for (const [field, value] of leaves(key)) {
    const h = /^https?:\/\//.test(value) ? host(value) : null;
    const shown = h && SHOWN_HOST(h);
    if (shown) { map[value] = `https://${shown}`; map[h] = shown; } else map[value] = `demo-${field.toLowerCase()}`;
  }
  if (home) map[home] = '/home/you';
  if (user) map[user] = 'you';
  return map;
}

// SPDX-License-Identifier: Apache-2.0
// Pages and sections that moved keep working at their old address: on load and after every
// route change, an old page or page#anchor is sent to its new place. An entry may move single
// anchors (`anchors`), the whole page (`page`), or both; `keepAnchors` carries the old anchor
// over when the new page has the same headings.
export const MOVED = {
  'production-deployment': {
    anchors: {
      'certificates-from-cert-manager-or-gardener': 'certificates',
      'credential-drivers': 'credential-drivers',
      'upgrading-to-gateway-tls': 'upgrades#upgrading-to-gateway-tls'
    }
  },
  'getting-started': {
    page: 'install-without-script',
    anchors: {
      '1-prerequisites': 'install-without-script#prerequisites',
      '2-bootstrap-the-sandbox-namespace': 'install-without-script#1b-create-the-sandbox-namespace-with-a-privileged-security-level',
      '3-copy-the-example-values-file-edit-install': 'install-without-script#start-from-the-example-values-file-instead',
      '4-verify-exec-a-sandbox': 'install-without-script#6-run-claude-in-a-sandbox',
      'run-claude-with-an-inference-provider': 'install-without-script#6-run-claude-in-a-sandbox',
      'reach-a-web-service-inside-the-sandbox': 'install-without-script#reach-a-web-service-inside-a-sandbox',
      'two-operational-notes': 'install-without-script#upload-and-download-need-rsync-and-ssh',
      'inspect': 'install-without-script#inspect',
      'tear-down': 'install-without-script#7-teardown',
      'appendix-a-install-via---set-flags-no-values-file': 'install-without-script#install-with---set-flags',
      'minimal-install-in-pod-gateway--sandbox-jwt-only': 'install-without-script#minimal-install-in-pod-gateway--sandbox-jwt-only',
      'full-install-in-cluster-llm-gateway-routing': 'install-without-script#full-install-in-cluster-llm-gateway-routing',
      'appendix-b-remote-access-without-a-port-forward': 'install-without-script#remote-access-without-a-port-forward',
      'troubleshooting': 'install-without-script#troubleshooting'
    }
  },
  'tutorial-anthropic-direct': { page: 'install-without-script', keepAnchors: true }
};

export function movedTarget(pathname, hash, base) {
  if (!pathname.startsWith(base)) return null;
  const entry = MOVED[pathname.slice(base.length).replace(/\.html$/, '')];
  if (!entry) return null;
  let anchor = hash ? hash.slice(1) : '';
  try { anchor = decodeURIComponent(anchor); } catch { /* malformed escape: keep it raw */ }
  if (anchor && entry.anchors?.[anchor]) return base + entry.anchors[anchor];
  if (!entry.page) return null;
  return base + entry.page + (entry.keepAnchors && anchor ? '#' + anchor : '');
}

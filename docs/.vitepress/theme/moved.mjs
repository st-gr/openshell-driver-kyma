// SPDX-License-Identifier: Apache-2.0
// Sections that moved to their own page keep working at their old address: on load and after
// every route change, an old page#anchor is sent to its new place.
export const MOVED = {
  'production-deployment': {
    'certificates-from-cert-manager-or-gardener': 'certificates',
    'credential-drivers': 'credential-drivers',
    'upgrading-to-gateway-tls': 'upgrades#upgrading-to-gateway-tls'
  }
};

export function movedTarget(pathname, hash, base) {
  if (!pathname.startsWith(base) || !hash) return null;
  const page = pathname.slice(base.length).replace(/\.html$/, '');
  const target = MOVED[page]?.[decodeURIComponent(hash.slice(1))];
  return target ? base + target : null;
}

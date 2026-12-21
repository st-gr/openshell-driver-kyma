// SPDX-License-Identifier: Apache-2.0
// What the intro, section and outro cards say; lib/stage/stage.html draws them.
export const SITE = 'st-gr.github.io/openshell-driver-kyma';
export const REPO = 'github.com/st-gr/openshell-driver-kyma';
export const FINE = 'Apache-2.0 · Not developed by or endorsed by SAP SE or NVIDIA. SAP, SAP AI Core and SAP BTP are trademarks of SAP SE.';

export function cardModel({ meta, sections }, { scene, n }, version) {
  if (scene === 'intro') return { kind: 'intro', kicker: meta.kicker, title: meta.title, subtitle: meta.subtitle, site: SITE, version: `v${version}` };
  if (scene === 'outro') return { kind: 'outro', lines: [['Docs', SITE], ['Code', REPO], ['Next', meta.next]], fine: FINE };
  const s = sections.find((x) => x.n === n);
  return { kind: 'card', n, total: sections.length, title: s.title, subtitle: s.outcome };
}

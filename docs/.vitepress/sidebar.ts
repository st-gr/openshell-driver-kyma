// SPDX-License-Identifier: Apache-2.0
import type { DefaultTheme } from 'vitepress';

export const nav: DefaultTheme.NavItem[] = [
  { text: 'Get started', link: '/what-is-this' },
  { text: 'Deploy', link: '/production-deployment' },
  { text: 'Reference', link: '/configuration' },
  { text: 'Videos', link: '/videos' }
];

export const sidebar: DefaultTheme.Sidebar = [
  {
    text: 'Get started',
    items: [
      { text: 'What this is', link: '/what-is-this' },
      { text: 'Try it in 15 minutes', link: '/try-it' },
      { text: 'Open it to your team', link: '/open-to-your-team' },
      { text: 'Install the CLI', link: '/install-cli' },
      { text: 'Working with sandboxes', link: '/walkthrough-claude-files' }
    ]
  },
  {
    text: 'Deploy reference',
    items: [
      { text: 'Review what gets deployed', link: '/review-before-deploy' },
      { text: 'Install without the script', link: '/install-without-script' },
      { text: 'Production deployment', link: '/production-deployment' },
      { text: 'SAP IAS', link: '/sap-ias-setup' },
      { text: 'Cloud Connector', link: '/cloud-connector-setup' },
      { text: 'Certificates', link: '/certificates' },
      { text: 'Credential drivers', link: '/credential-drivers' },
      { text: 'Istio considerations', link: '/istio-considerations' },
      { text: 'Upgrades', link: '/upgrades' }
    ]
  },
  {
    text: 'Reference',
    items: [
      { text: 'Configuration', link: '/configuration' },
      { text: 'gRPC without the CLI', link: '/grpc-without-cli' },
      { text: 'The API from code', link: '/openshell-api-programmatic-usage' },
      { text: 'Kyma vs OpenShift', link: '/kyma-vs-openshift' },
      { text: 'Changelog', link: '/changelog' }
    ]
  }
];

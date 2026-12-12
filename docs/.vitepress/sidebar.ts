// SPDX-License-Identifier: Apache-2.0
import type { DefaultTheme } from 'vitepress';

export const nav: DefaultTheme.NavItem[] = [
  { text: 'Get started', link: '/install-cli' },
  { text: 'Deploy', link: '/production-deployment' },
  { text: 'Reference', link: '/grpc-without-cli' }
];

export const sidebar: DefaultTheme.Sidebar = [
  {
    text: 'Get started',
    items: [
      { text: 'Install the CLI', link: '/install-cli' },
      { text: 'Working with sandboxes', link: '/walkthrough-claude-files' }
    ]
  },
  {
    text: 'Deploy reference',
    items: [
      { text: 'Getting started without the script', link: '/getting-started' },
      { text: 'Tutorial: direct Anthropic endpoint', link: '/tutorial-anthropic-direct' },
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
      { text: 'gRPC without the CLI', link: '/grpc-without-cli' },
      { text: 'The API from code', link: '/openshell-api-programmatic-usage' },
      { text: 'Kyma vs OpenShift', link: '/kyma-vs-openshift' },
      { text: 'Changelog', link: '/changelog' }
    ]
  }
];

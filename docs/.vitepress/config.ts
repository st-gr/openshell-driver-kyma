// SPDX-License-Identifier: Apache-2.0
import { defineConfig } from 'vitepress';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { nav, sidebar } from './sidebar';
import { githubSlug } from './slug.mjs';

const BASE = '/openshell-driver-kyma/';
const chart = readFileSync(fileURLToPath(new URL('../../deploy/helm/openshell-driver-kyma/Chart.yaml', import.meta.url)), 'utf8');
const version = /^version:\s*(\S+)/m.exec(chart)?.[1] ?? 'unknown';

export default defineConfig({
  title: 'OpenShell on Kyma',
  description: 'Run OpenShell agent sandboxes on SAP BTP Kyma: try it in 15 minutes, then open it to your team.',
  base: BASE,
  lang: 'en-US',
  cleanUrls: true,
  lastUpdated: true,
  srcExclude: [
    'superpowers/**', 'internal/**', 'upstream-prs/**', 'upstream-*-pr-body.md', 'vouch-request-draft.md',
    '.generated/**', '**/README.md', 'node_modules/**'
  ],
  head: [
    ['link', { rel: 'icon', type: 'image/svg+xml', href: `${BASE}logo.svg` }],
    ['link', { rel: 'icon', type: 'image/png', sizes: '32x32', href: `${BASE}favicon-32x32.png` }],
    ['link', { rel: 'icon', type: 'image/png', sizes: '16x16', href: `${BASE}favicon-16x16.png` }],
    ['link', { rel: 'apple-touch-icon', href: `${BASE}apple-touch-icon.png` }],
    ['meta', { name: 'theme-color', content: '#0F766E' }]
  ],
  markdown: {
    // GitHub's heading ids, so page#anchor links in these files work on GitHub and here alike.
    anchor: { slugify: githubSlug },
    headers: { slugify: githubSlug },
    toc: { slugify: githubSlug },
    // Vue would evaluate {{ ... }} inside inline code (VitePress escapes only fenced blocks):
    // Helm templates such as `{{- fail -}}` break the build, `{{ 1 + 1 }}` renders as 2.
    config: (md) => {
      const inline = md.renderer.rules.code_inline!;
      md.renderer.rules.code_inline = (...args) => inline(...args).replace(/^<code/, '<code v-pre');
    }
  },
  themeConfig: {
    logo: { src: '/logo.svg', alt: 'OpenShell on Kyma' },
    nav: [...nav, { text: `v${version}`, link: '/changelog' }],
    sidebar,
    search: { provider: 'local' },
    outline: { level: [2, 3] },
    socialLinks: [{ icon: 'github', link: 'https://github.com/st-gr/openshell-driver-kyma' }],
    editLink: { pattern: 'https://github.com/st-gr/openshell-driver-kyma/edit/main/docs/:path', text: 'Edit this page on GitHub' },
    footer: {
      message: 'Apache-2.0 licensed. Built on <a href="https://github.com/ai-openshell/openshell">OpenShell</a>. Not developed by or endorsed by SAP SE or NVIDIA.'
    }
  }
});

// SPDX-License-Identifier: Apache-2.0
import DefaultTheme from 'vitepress/theme';
import { inBrowser } from 'vitepress';
import type { Theme } from 'vitepress';
import { movedTarget } from './moved.mjs';
import Layout from './Layout.vue';
import './custom.css';
// The hero terminal's font, served with the site (no font CDN); regular and bold, as the recording uses both.
import '@fontsource/jetbrains-mono/400.css';
import '@fontsource/jetbrains-mono/700.css';

export default {
  extends: DefaultTheme,
  Layout,
  enhanceApp({ router }) {
    if (!inBrowser) return;
    const base = import.meta.env.BASE_URL;
    // An old link (page#anchor of a section that moved) arrives on first load...
    const first = movedTarget(location.pathname, location.hash, base);
    if (first) location.replace(first);
    // ...or through the site's own navigation.
    router.onAfterRouteChange = () => {
      const next = movedTarget(location.pathname, location.hash, base);
      if (next) router.go(next);
    };
  }
} satisfies Theme;

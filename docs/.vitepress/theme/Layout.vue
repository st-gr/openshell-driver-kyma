<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The default layout, with the recorded terminal between the home page's hero and its features. -->
<script setup lang="ts">
import DefaultTheme from 'vitepress/theme';
import { defineClientComponent } from 'vitepress';

// The player touches the DOM when it loads, so it is left out of the server render (VitePress's way).
const HeroTerminal = defineClientComponent(() => import('./components/HeroTerminal.vue'));
</script>

<template>
  <DefaultTheme.Layout>
    <template #home-hero-after>
      <HeroTerminal />
    </template>
  </DefaultTheme.Layout>
</template>

<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Adapted from sail-proxy's VideoEmbed.vue (same author). One video of screencast/videos/catalog.json, with its
     chapters. The page asks YouTube for nothing until the visitor presses play; a video that is not published yet
     shows nothing. -->
<script setup lang="ts">
import { computed, ref } from 'vue';
import catalogue from '../../../../screencast/videos/catalog.json';
import { embedUrl } from '../video-entry.mjs';

type Entry = { id: string; title: string; subtitle: string; youtubeId: string | null; duration: number; chapters: { t: number; title: string }[] };
const props = defineProps<{ video: string; catalog?: Entry[] }>();
const entry = computed(() => (props.catalog ?? (catalogue as Entry[])).find((v) => v.id === props.video && v.youtubeId));
const startAt = ref<number | null>(null);
const two = (n: number) => String(n).padStart(2, '0');
const label = (t: number) => `${two(Math.floor(t / 60))}:${two(Math.floor(t % 60))}`;
const length = computed(() => (entry.value ? `${Math.floor(entry.value.duration / 60)}:${two(entry.value.duration % 60)}` : ''));
</script>

<template>
  <section v-if="entry" class="video-entry">
    <h2 :id="entry.id">{{ entry.title }}</h2>
    <div class="frame">
      <iframe v-if="startAt !== null" :key="startAt" :src="embedUrl(entry.youtubeId!, startAt)" :title="entry.title" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen></iframe>
      <button v-else type="button" class="poster" :aria-label="`Play ${entry.title}, loads from YouTube`" @click="startAt = 0">
        <span class="name">{{ entry.title }}</span><span class="sub">{{ entry.subtitle }}</span>
        <span class="play" aria-hidden="true">▶</span><span class="length">{{ length }}</span>
      </button>
    </div>
    <p class="note">The video loads from YouTube when you press play.</p>
    <ol class="chapters">
      <li v-for="c in entry.chapters" :key="c.t"><button type="button" @click="startAt = c.t"><span class="t">{{ label(c.t) }}</span> {{ c.title }}</button></li>
    </ol>
  </section>
</template>

<style scoped>
.frame { position: relative; aspect-ratio: 16 / 9; border-radius: 10px; overflow: hidden; background: radial-gradient(120% 120% at 0% 0%, #134E4A 0%, #0F1720 55%); }
.frame iframe { position: absolute; inset: 0; width: 100%; height: 100%; border: 0; }
.poster { position: absolute; inset: 0; width: 100%; padding: 8%; display: flex; flex-direction: column; justify-content: center; align-items: flex-start; color: #fff; text-align: left; cursor: pointer; }
.name { max-width: 70%; font-size: clamp(20px, 4vw, 36px); font-weight: 700; line-height: 1.2; }
.sub { max-width: 70%; margin-top: 8px; color: #CBD5E1; }
.play { position: absolute; right: 8%; top: 50%; width: 72px; height: 72px; margin-top: -36px; border-radius: 50%; background: #0F766E; font-size: 26px; line-height: 72px; text-align: center; }
.poster:hover .play, .poster:focus-visible .play { background: #14B8A6; }
.length { position: absolute; right: 14px; bottom: 12px; padding: 2px 8px; border-radius: 6px; background: rgba(0, 0, 0, .6); font-size: 14px; font-variant-numeric: tabular-nums; }
.note { margin: 8px 0; color: var(--vp-c-text-2); font-size: 14px; }
.chapters { padding: 0; list-style: none; columns: 2 240px; }
.chapters li { margin: 0; }
.chapters button { padding: 2px 0; color: var(--vp-c-brand-1); text-align: left; cursor: pointer; }
.chapters button:hover { text-decoration: underline; }
.t { margin-right: 8px; color: var(--vp-c-text-2); font-variant-numeric: tabular-nums; }
</style>

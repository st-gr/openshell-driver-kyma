<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The home page's terminal: a recording of the setup script, a sandbox and Claude Code in it
     (screencast/videos/hero). Client only: the player needs the DOM. With reduced motion it waits
     for a click on its last frame instead of playing on its own. -->
<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue';
import * as AsciinemaPlayer from 'asciinema-player';
import 'asciinema-player/dist/bundle/asciinema-player.css';
import cast from '../../../../screencast/videos/hero/casts/hero.cast?raw';

const el = ref<HTMLElement | null>(null);
type Player = { dispose(): void; play(): Promise<void>; seek(pos: number): Promise<void>; addEventListener(name: string, cb: () => void): void };
let player: Player | null = null;
let again: ReturnType<typeof setTimeout> | undefined;
// The last frame is Claude's answer: it stays this long before the recording starts over.
const HOLD_MS = 8000;

onMounted(() => {
  if (!el.value) return;
  const header = JSON.parse(cast.slice(0, cast.indexOf('\n')));
  const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const lines = cast.trim().split('\n');
  const end = JSON.parse(lines[lines.length - 1])[0];
  player = AsciinemaPlayer.create({ data: cast }, el.value, {
    cols: header.width, rows: header.height, autoPlay: !still, loop: false, preload: true,
    idleTimeLimit: header.idle_time_limit ?? 2, fit: 'width', theme: 'openshell',
    poster: `npt:${end}`, terminalFontFamily: "'JetBrains Mono', Menlo, Consolas, monospace"
  }) as Player;
  if (still) return;
  // The player's own loop restarts at once; this one holds the answer first. A visitor who presses play
  // during the hold takes over: the pending restart is dropped.
  player.addEventListener('ended', () => { again = setTimeout(() => player?.seek(0).then(() => player?.play()), HOLD_MS); });
  player.addEventListener('play', () => clearTimeout(again));
});
onBeforeUnmount(() => { clearTimeout(again); player?.dispose(); });
</script>

<template>
  <section class="hero-terminal" aria-label="Recording: the setup script installs OpenShell on Kyma, then Claude Code answers in a sandbox">
    <div class="container"><div ref="el"></div></div>
  </section>
</template>

<style scoped>
/* As wide as the feature cards below: VitePress pads .VPFeatures and caps its .container at 1152px. */
.hero-terminal { padding: 0 24px 48px; }
.container { max-width: 1152px; margin: 0 auto; }
@media (min-width: 640px) { .hero-terminal { padding: 0 48px 56px; } }
@media (min-width: 960px) { .hero-terminal { padding: 0 64px 64px; } }
.hero-terminal :deep(.ap-wrapper) { border-radius: 8px; overflow: hidden; box-shadow: var(--vp-shadow-3); }
</style>

---
title: Videos
description: The setup script, a sandbox and Claude Code from download to answer; Claude Code in an OpenShell sandbox on sail-proxy.
---

<script setup>
import { defineClientComponent } from 'vitepress';
import VideoEntry from './.vitepress/theme/components/VideoEntry.vue';

// The player touches the DOM when it loads, so it is left out of the server render, as on the home page.
const HeroTerminal = defineClientComponent(() => import('./.vitepress/theme/components/HeroTerminal.vue'));
</script>

# Videos

## From download to Claude Code

The recording from the home page: the setup script is downloaded and checked
against its checksum and installs OpenShell; a sandbox refuses the connections its
policy does not grant; Claude Code answers through your SAP AI Core service key.
It plays the image pull in about a second; switch on **Real time** to watch the
same take at its recorded pace.

<HeroTerminal inline />

<VideoEntry video="01-try-it" />

<VideoEntry video="02-review" />

A video for each stage, trying it and opening it to your team, follows here.

If sail-proxy is your model source: its
[Clients video](https://www.youtube.com/watch?v=_F9WY9ORStQ&t=271s) shows Claude
Code in an OpenShell sandbox on a sail-proxy gateway, from its chapter
"OpenShell sandboxes" at 04:31.

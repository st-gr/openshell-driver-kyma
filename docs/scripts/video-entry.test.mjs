// SPDX-License-Identifier: Apache-2.0
// The video component, rendered as the site's build renders it.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createServer } from 'vite';
import vue from '@vitejs/plugin-vue';
import { createSSRApp } from 'vue';
import { renderToString } from 'vue/server-renderer';
import { embedUrl, teaserTarget } from '../.vitepress/theme/video-entry.mjs';

const at = (path) => new URL(path, import.meta.url);
const published = [{ id: 'a', title: 'Try it', subtitle: 'From zero', youtubeId: 'abcdefghijk', duration: 245, chapters: [{ t: 0, title: 'Introduction' }, { t: 65.4, title: 'Download' }] }];
let server; let VideoEntry;
before(async () => {
  server = await createServer({ root: at('..').pathname, configFile: false, logLevel: 'error', plugins: [vue()], server: { middlewareMode: true, fs: { strict: false } }, optimizeDeps: { noDiscovery: true } });
  VideoEntry = (await server.ssrLoadModule('/.vitepress/theme/components/VideoEntry.vue')).default;
});
after(() => server?.close());
const html = async (props) => (await renderToString(createSSRApp(VideoEntry, props))).replace(/<!--.*?-->/g, '');

test('a video without a YouTube id, or one the catalogue does not know, shows nothing', async () => {
  assert.equal(await html({ video: 'a', catalog: [{ ...published[0], youtubeId: null }] }), '');
  assert.equal(await html({ video: 'b', catalog: published }), '');
});

test('a published video shows title, length and chapters, and nothing from YouTube before a click', async () => {
  const out = await html({ video: 'a', catalog: published });
  for (const text of ['Try it', 'From zero', '4:05', '01:05', 'Download']) assert.ok(out.includes(text), text);
  assert.doesNotMatch(out, /iframe|<img|youtube\.com|youtube-nocookie|ytimg/);
});

test('the player comes from youtube-nocookie.com and starts at the chapter', () => {
  assert.equal(embedUrl('abcdefghijk', 65.4), 'https://www.youtube-nocookie.com/embed/abcdefghijk?autoplay=1&rel=0&start=65');
});

test('/teaser leads to the teaser once it has an id, to the videos until then', () => {
  assert.equal(teaserTarget([{ id: 'teaser', youtubeId: null }]), '/openshell-driver-kyma/videos');
  assert.equal(teaserTarget([{ id: 'teaser', youtubeId: 'abcdefghijk' }]), 'https://youtu.be/abcdefghijk');
  const catalog = JSON.parse(readFileSync(at('../../screencast/videos/catalog.json'), 'utf8'));
  assert.ok(readFileSync(at('../teaser.md'), 'utf8').includes(`content: 0; url=${teaserTarget(catalog)}\n`), 'docs/teaser.md names the target');
});

test('the catalogue lists the chapters of the videos as they were built', () => {
  const catalog = JSON.parse(readFileSync(at('../../screencast/videos/catalog.json'), 'utf8'));
  for (const v of catalog.filter((x) => x.id !== 'teaser')) {
    const script = readFileSync(at(`../../screencast/videos/${v.id}/script.md`), 'utf8');
    const titles = [...script.matchAll(/^ {2}- \d+ \| ([^|]+?) \|/gm)].map((m) => m[1]);
    assert.deepEqual(v.chapters.map((c) => c.title), ['Introduction', ...titles], v.id);
    assert.match(script, new RegExp(`^title: ${v.title}$`, 'm'));
  }
});

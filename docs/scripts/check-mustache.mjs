// SPDX-License-Identifier: Apache-2.0
// Adapted from sail-proxy docs/scripts/check-mustache.mjs.
// VitePress compiles page prose as a Vue template: a bare {{ ... }} (a Helm template, say) is
// interpolated and renders empty with no build error. Prose mustaches must sit in code (fenced or
// inline), in a ::: v-pre container, or on a line that carries v-pre.
import { readFileSync } from 'node:fs';
import { relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DOCS, pageFiles } from './walk.mjs';

export function mustacheHits(markdown) {
  const hits = [];
  let fence = null;
  let vPre = false;
  markdown.split('\n').forEach((line, i) => {
    const trimmed = line.trim();
    const f = /^(`{3,}|~{3,})/.exec(trimmed);
    if (fence) {
      if (f && f[1][0] === fence[0] && f[1].length >= fence.length && trimmed.slice(f[1].length).trim() === '') fence = null;
      return;
    }
    if (f) { fence = f[1]; return; }
    if (vPre) { if (/^:::\s*$/.test(trimmed)) vPre = false; return; }
    if (/^:::\s*v-pre\b/.test(trimmed)) { vPre = true; return; }
    if (line.includes('v-pre')) return;
    if (line.replace(/(`+)[\s\S]*?\1/g, '').includes('{{')) hits.push(i + 1);
  });
  return hits;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  let count = 0;
  for (const p of pageFiles()) for (const n of mustacheHits(readFileSync(p, 'utf8'))) { console.error(`${relative(DOCS, p)}:${n}`); count++; }
  if (count) process.exit(1);
  console.log('no unescaped mustache text');
}

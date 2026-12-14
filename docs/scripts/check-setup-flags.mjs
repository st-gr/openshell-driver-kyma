// SPDX-License-Identifier: Apache-2.0
// A page must not hand the setup script a flag it does not have. Only lines that name
// openshell-kyma-setup.pyz count; the known flags come from the script's own cli.py.
import { readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DOCS, pageFiles } from './walk.mjs';

export function knownSetupFlags(cliSource) {
  return [...cliSource.matchAll(/add_argument\("(--[a-z0-9-]+)"/g)].map((m) => m[1]).sort();
}

export function unknownSetupFlags(markdown, known) {
  const out = [];
  for (const line of markdown.split('\n')) {
    if (!line.includes('openshell-kyma-setup.pyz')) continue;
    for (const m of line.matchAll(/(?<![\w-])--[a-z][a-z0-9-]*/g)) if (!known.includes(m[0]) && !out.includes(m[0])) out.push(m[0]);
  }
  return out;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const known = [...knownSetupFlags(readFileSync(join(DOCS, '..', 'setup', 'openshell_kyma_setup', 'cli.py'), 'utf8')), '--help'];
  let bad = 0;
  for (const p of pageFiles()) for (const f of unknownSetupFlags(readFileSync(p, 'utf8'), known)) { console.error(`${relative(DOCS, p)}: setup script has no ${f}`); bad++; }
  if (bad) process.exit(1);
  console.log('setup script flags in the docs exist');
}

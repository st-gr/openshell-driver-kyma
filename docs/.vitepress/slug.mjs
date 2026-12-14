// SPDX-License-Identifier: Apache-2.0
// Heading ids as GitHub makes them, so a page#anchor link works both on GitHub and on the site.
// VitePress's own slugs differ: "3b. Register" becomes _3b-register, "A — B" becomes a-b.
export function githubSlug(text) {
  return text.trim().toLowerCase().replace(/[^\p{L}\p{M}\p{N}\p{Pc} -]/gu, '').replace(/ /g, '-');
}

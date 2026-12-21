// SPDX-License-Identifier: Apache-2.0
// The order of a video's takes: each continues where the one before ended, so a run stops at the first take that
// fails, before a later take records over a good cast. Once a take of this run has installed the demo (or the failing
// take installs it), the failure removes the demo install, once.
export async function runTakes(names, { take, installs, teardown }) {
  let installed = false;
  for (const name of names) {
    try {
      await take(name);
      if (installs(name)) installed = true;
    } catch (error) {
      if (installed || installs(name)) teardown();
      return { failed: name, error };
    }
  }
  return { failed: null };
}

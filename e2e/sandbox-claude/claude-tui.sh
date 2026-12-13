#!/bin/sh
# Convenience wrapper installed as /usr/local/bin/claude in
# openshell-driver-kyma sandboxes (with /usr/local/bin/claude-tui kept
# as a symlink for backcompat). On default Ubuntu PATH, /usr/local/bin
# precedes /usr/bin, so typing `claude` resolves to this wrapper; the
# final exec dials /usr/bin/claude (the real npm-installed binary) by
# full path to avoid recursion.
#
# Under upstream OpenShell v0.1.2's provider model the supervisor sets
# ANTHROPIC_API_KEY to a resolver placeholder (openshell:resolve:env:...)
# and ANTHROPIC_BASE_URL to the provider endpoint; the supervisor's proxy
# substitutes the real key ONLY when the client sends that placeholder.
# So this wrapper must leave both variables alone (an earlier version
# unset the key for the retired inference.local router, which now yields
# "Not logged in"). Verified on the v0.9.0 live check: `claude -p` with
# the placeholder kept and the ~/.claude.json skeleton present answers.
#
# Why this exists:
# 1. /home/sandbox is read-only per filesystem_policy. claude wants to
#    write ~/.claude.json on first run for onboarding state. Without
#    HOME=/tmp, claude silently exits.
# 2. The ~/.claude.json skeleton skips the onboarding screen for the TUI.
# 3. The first copy of the skeleton approves the provider's key in
#    ANTHROPIC_API_KEY (Claude Code keeps the last 20 characters of an
#    approved key). Otherwise Claude Code asks whether to use it, with
#    "No" as the default, and "No" leaves it without a key. The skeleton
#    holds no key of its own: a saved key there made Claude Code warn
#    that the environment's key overrides it.
set -eu

# The supervisor injects HOME=/home/sandbox but filesystem_policy makes
# that read-only, so claude can't write its onboarding state. Force /tmp
# unconditionally — ${HOME:-/tmp} only fires if HOME is unset, which it
# never is under the supervisor.
export HOME=/tmp
mkdir -p "$HOME"

if [ ! -f "$HOME/.claude.json" ]; then
    node -e '
        const fs = require("fs");
        const config = JSON.parse(fs.readFileSync("/etc/openshell/skel/claude.json", "utf8"));
        const key = process.env.ANTHROPIC_API_KEY || "";
        if (key) config.customApiKeyResponses = { approved: [key.slice(-20)], rejected: [] };
        fs.writeFileSync(process.argv[1], JSON.stringify(config, null, 2) + "\n", { mode: 0o600 });
    ' "$HOME/.claude.json"
fi

export CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC="${CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC:-1}"

exec /usr/bin/claude "$@"

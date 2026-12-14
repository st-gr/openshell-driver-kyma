"""Checks before any question: tools, their versions, a reachable cluster."""

import re
import sys

from openshell_kyma_setup.errors import SetupError
from openshell_kyma_setup.mask import mask, mask_context

MIN_HELM = (3, 12)


def check(runner):
    """Return the current kube context name (unmasked; print it only through mask())."""
    if sys.version_info < (3, 9):
        raise SetupError("needs Python 3.9 or newer")
    runner.run(["kubectl", "version", "--client", "-o", "json"])
    found = runner.run(["helm", "version", "--short"]).stdout.strip()
    match = re.match(r"v?(\d+)\.(\d+)\.(\d+)", found)
    if not match:
        raise SetupError("cannot read the helm version from %r" % found[:40])
    if (int(match.group(1)), int(match.group(2))) < MIN_HELM:
        raise SetupError("needs helm 3.12 or newer, found %s" % ".".join(match.groups()))
    current = runner.run(["kubectl", "config", "current-context"], check=False)
    context = current.stdout.strip()
    if current.code != 0 or not context:
        raise SetupError("no current kube context; point KUBECONFIG at your Kyma cluster's kubeconfig")
    ready = runner.run(["kubectl", "get", "--raw", "/readyz"], check=False)
    if ready.code != 0:
        reason = (ready.stderr.strip().splitlines() or ["no reason given"])[0]
        raise SetupError("the cluster of context %s does not answer: %s"
                         % (mask_context(context), mask(reason)))
    return context

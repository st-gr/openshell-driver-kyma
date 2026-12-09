"""Read-only detection of what the cluster already has."""

import json

from openshell_kyma_setup.errors import SetupError

_ABSENT = ("not found", "NotFound", "doesn't have a resource type")


def _absent(result):
    return result.code != 0 and any(s in result.stderr for s in _ABSENT)


def _json(runner, argv):
    """Run argv; None when the object or its type does not exist."""
    result = runner.run(argv, check=False)
    if _absent(result):
        return None
    if result.code != 0:
        runner.run(argv)  # raises with the masked error
    return json.loads(result.stdout or "null")


def release_values(runner, namespace, release):
    """The release's user-supplied values, or None when there is no such release."""
    result = runner.run(["helm", "get", "values", release, "-n", namespace, "-o", "json"],
                        check=False)
    if result.code != 0:
        if "not found" in result.stderr:
            return None
        runner.run(["helm", "get", "values", release, "-n", namespace, "-o", "json"])
    return json.loads(result.stdout or "null") or {}


def release_status(runner, namespace, release):
    """(status, revision) of the release, e.g. ("deployed", 3); None when there is none."""
    data = _json(runner, ["helm", "status", release, "-n", namespace, "-o", "json"])
    if data is None:
        return None
    return ((data.get("info") or {}).get("status") or "unknown", int(data.get("version") or 0))


def agent_sandbox_installed(runner):
    return runner.run(["kubectl", "get", "crd", "sandboxes.agents.x-k8s.io"],
                      check=False).code == 0


def namespace_state(runner, namespace):
    """The namespace's labels, or None when it does not exist."""
    data = _json(runner, ["kubectl", "get", "namespace", namespace, "-o", "json"])
    if data is None:
        return None
    return data.get("metadata", {}).get("labels") or {}


def kyma_domain(runner):
    data = _json(runner, ["kubectl", "get", "gateways.networking.istio.io", "kyma-gateway",
                          "-n", "kyma-system", "-o", "json"])
    for server in ((data or {}).get("spec") or {}).get("servers") or []:
        for host in server.get("hosts") or []:
            if host.startswith("*."):
                return host[2:]
    raise SetupError("no Kyma gateway found; is this a Kyma cluster?")


def ingress_policy_action(runner, release):
    """ALLOW when another app's ALLOW policy covers the ingress gateway, else DENY."""
    data = _json(runner, ["kubectl", "get", "authorizationpolicies.security.istio.io",
                          "-n", "istio-system", "-o", "json"]) or {}
    for item in data.get("items") or []:
        labels = (item.get("metadata") or {}).get("labels") or {}
        spec = item.get("spec") or {}
        if labels.get("app.kubernetes.io/instance") == release:
            continue
        if spec.get("action", "ALLOW") != "ALLOW":
            continue
        selector = spec.get("selector")
        if selector is None or (selector.get("matchLabels") or {}).get("istio") == "ingressgateway":
            return "ALLOW"
    return "DENY"


def sandbox_names(runner, namespace):
    data = _json(runner, ["kubectl", "get", "sandboxes.agents.x-k8s.io", "-n", namespace,
                          "-o", "json"]) or {}
    return [i["metadata"]["name"] for i in data.get("items") or []]

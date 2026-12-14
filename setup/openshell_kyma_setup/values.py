"""Helm values for stage A ("try it") and stage B ("open it to your team")."""

import copy
import json
import re
from urllib.parse import urlsplit

from openshell_kyma_setup.errors import SetupError

CHART_NAME = "openshell-driver-kyma"
_PLAIN_KEY = re.compile(r"^[A-Za-z_][A-Za-z0-9_]*$")
_ROLE_KEYS = ("authOnly", "rolesClaim", "adminRole", "userRole")
# Inside the cluster, a call to a host under the Kyma domain is short-circuited to the
# ingress gateway pod's own port (443 -> 8443), which the driver network policy blocks.
_INGRESS_EGRESS = {
    "to": [{"namespaceSelector": {"matchLabels": {"kubernetes.io/metadata.name": "istio-system"}},
            "podSelector": {"matchLabels": {"istio": "ingressgateway"}}}],
    "ports": [{"port": 8443, "protocol": "TCP"}],
}


def _scalar(value):
    if value is None:
        return "null"
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, int):
        return str(value)
    return json.dumps(str(value), ensure_ascii=False)


def _key(key):
    return key if _PLAIN_KEY.match(key) else json.dumps(key, ensure_ascii=False)


def _emit(value, indent, lines):
    pad = "  " * indent
    if isinstance(value, dict):
        for key, item in value.items():
            if isinstance(item, (dict, list)) and item:
                lines.append("%s%s:" % (pad, _key(key)))
                _emit(item, indent + 1, lines)
            else:
                empty = "{}" if isinstance(item, dict) else "[]" if isinstance(item, list) else None
                lines.append("%s%s: %s" % (pad, _key(key), empty or _scalar(item)))
    else:
        for item in value:
            if isinstance(item, dict) and item:
                sub = []
                _emit(item, indent + 1, sub)
                sub[0] = pad + "- " + sub[0].lstrip()
                lines.extend(sub)
            elif isinstance(item, list) and item:
                raise ValueError("nested lists are not supported")
            else:
                lines.append("%s- %s" % (pad, _scalar(item)))


def to_yaml(data):
    """Block-style YAML; every string double-quoted (JSON strings are valid YAML)."""
    lines = []
    _emit(data, 0, lines)
    return "\n".join(lines) + "\n"


def fullname(release):
    name = release if CHART_NAME in release else "%s-%s" % (release, CHART_NAME)
    return name[:63].rstrip("-")


def stage_a(answers, release):
    namespace = answers["namespace"]
    data = {
        "namespace": namespace,
        "driver": {"disableClaudeTelemetry": bool(answers["disable_telemetry"])},
        "networkPolicy": {"enabled": True},
        "gateway": {"enabled": True, "sandboxJwt": {"enabled": True},
                    "dbPersistence": {"enabled": True}},
        "gatewayService": {"enabled": True},
    }
    if answers["model_source"] == "sap-ai-core":
        ids = {d.model_id: d.id for d in answers["_deployments"]}
        models = list(answers["models"])
        data["bedrockBridge"] = {
            "enabled": True,
            "sap": {"serviceKeySecret": {"name": "%s-sap-aicore-key" % release,
                                         "key": "service-key.json"},
                    "resourceGroup": answers["resource_group"]},
            "modelMap": {m: ids[m] for m in models},
            # Model ids Claude Code sends that are not in modelMap (its small,
            # fast model) go to the default model's deployment.
            "singleDeploymentId": ids[models[0]],
        }
        data["inferenceProvider"] = {
            "enabled": True, "type": "anthropic",
            "baseUrl": "http://%s-bedrock-bridge.%s.svc.cluster.local:8787"
                       % (fullname(release), namespace),
            "modelId": models[0],
            "credentialSecret": {"name": "%s-anthropic-placeholder" % release, "key": "api-key"},
        }
    else:
        data["inferenceProvider"] = {
            "enabled": True, "type": "anthropic", "baseUrl": "https://api.anthropic.com",
            "modelId": answers["model_id"],
            "credentialSecret": {"name": "%s-anthropic-key" % release, "key": "api-key"},
        }
    return data


def stage_b(live, answers):
    provider = live.get("inferenceProvider") or {}
    if not provider.get("baseUrl") or not provider.get("modelId"):
        raise SetupError("the release has no inferenceProvider from stage A")
    data = copy.deepcopy(live)
    gateway = data.setdefault("gateway", {})
    gateway.setdefault("tls", {})["enabled"] = True
    oidc = {k: v for k, v in (gateway.get("oidc") or {}).items() if k not in _ROLE_KEYS}
    oidc.update({"issuer": answers["ias_issuer"], "audience": answers["ias_client_id"],
                 "clientId": answers["ias_client_id"]})
    if answers["roles"] == "auth-only":
        oidc["authOnly"] = True
    else:
        oidc.update({"rolesClaim": "groups", "adminRole": answers["admin_group"],
                     "userRole": answers["user_group"]})
    gateway["oidc"] = oidc
    data.setdefault("gatewayIngress", {}).update({
        "enabled": True, "domain": answers["domain"],
        "host": "%s.%s" % (answers["host"], answers["domain"]) if answers["host"] else "",
        "policyAction": answers["policy_action"], "allowedCidrs": list(answers["allowed_cidrs"]),
    })
    issuer_host = (urlsplit(answers["ias_issuer"]).hostname or "").lower()
    domain = answers["domain"].lower()
    if issuer_host == domain or issuer_host.endswith("." + domain):
        egress = data.setdefault("networkPolicy", {}).setdefault("extraEgress", [])
        if _INGRESS_EGRESS not in egress:
            egress.append(copy.deepcopy(_INGRESS_EGRESS))
    data["inferenceProvider"]["enabled"] = False
    driver = data.setdefault("driver", {})
    env = [e for e in driver.get("sandboxEnv") or []
           if not e.startswith(("ANTHROPIC_BASE_URL=", "ANTHROPIC_MODEL="))]
    driver["sandboxEnv"] = env + ["ANTHROPIC_BASE_URL=" + provider["baseUrl"],
                                  "ANTHROPIC_MODEL=" + provider["modelId"]]
    return data

"""SAP AI Core: read a service key, list the running Anthropic deployments.

Nothing here prints or logs; errors name the file or the HTTP status, never
content, tokens or the secret.
"""

import base64
import json
import os
import re
import urllib.error
import urllib.parse
import urllib.request
from collections import namedtuple

from openshell_kyma_setup.errors import SetupError

ServiceKey = namedtuple("ServiceKey", "client_id client_secret auth_url api_url")
Deployment = namedtuple("Deployment", "id sap_model model_id")

_CLAUDE = re.compile(r"^anthropic--claude-([0-9][0-9.]*)-([a-z]+)$")


def load_service_key(path):
    name = os.path.basename(path)
    bad = SetupError("%s is not an SAP AI Core service key (needs clientid, clientsecret, "
                     "url, serviceurls.AI_API_URL)" % name)
    try:
        with open(path, encoding="utf-8") as f:
            data = json.load(f)
    except OSError:
        raise SetupError("cannot read %s" % name) from None
    except ValueError:
        raise bad from None
    if not isinstance(data, dict):
        raise bad
    urls = data.get("serviceurls")
    values = (data.get("clientid"), data.get("clientsecret"), data.get("url"),
              urls.get("AI_API_URL") if isinstance(urls, dict) else None)
    if not all(isinstance(v, str) and v for v in values):
        raise bad
    return ServiceKey(*values)


def model_id_for(sap_model):
    """anthropic--claude-4.8-opus -> claude-opus-4.8; other anthropic--x -> x."""
    match = _CLAUDE.match(sap_model)
    if match:
        return "claude-%s-%s" % (match.group(2), match.group(1))
    return sap_model[len("anthropic--"):] if sap_model.startswith("anthropic--") else sap_model


_FAMILIES = ("opus", "sonnet", "haiku")


def preference_key(deployment):
    """Sort key: opus before sonnet before haiku before anything else, newest version first."""
    match = re.match(r"^claude-([a-z]+)-([0-9][0-9.]*)$", deployment.model_id)
    if not match or match.group(1) not in _FAMILIES:
        return (len(_FAMILIES), (), deployment.model_id)
    parts = [int(part) for part in match.group(2).split(".") if part][:3]
    version = tuple(-part for part in parts + [0] * (3 - len(parts)))  # 4 == 4.0.0 < 4.8
    return (_FAMILIES.index(match.group(1)), version, deployment.model_id)


def preferred(deployments):
    """The default model: the newest Opus, else the newest Sonnet, else the newest Haiku."""
    return min(deployments, key=preference_key)


def _call(request, what, timeout):
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            body = response.read()
    except urllib.error.HTTPError as e:
        e.close()
        raise SetupError("SAP AI Core answered %d to %s" % (e.code, what)) from None
    except (urllib.error.URLError, OSError) as e:
        reason = getattr(e, "reason", e)
        raise SetupError("cannot reach SAP AI Core: %s" % type(reason).__name__) from None
    try:
        return json.loads(body)
    except ValueError:
        raise SetupError("SAP AI Core sent an unreadable answer to %s" % what) from None


def _model_name(item):
    resources = (item.get("details") or {}).get("resources") or {}
    backend = resources.get("backendDetails") or resources.get("backend_details") or {}
    return ((backend.get("model") or {}).get("name")) or ""


def anthropic_deployments(key, resource_group, timeout=30):
    basic = base64.b64encode(("%s:%s" % (key.client_id, key.client_secret)).encode()).decode()
    token_request = urllib.request.Request(
        key.auth_url.rstrip("/") + "/oauth/token",
        data=urllib.parse.urlencode({"grant_type": "client_credentials"}).encode(),
        headers={"Authorization": "Basic " + basic,
                 "Content-Type": "application/x-www-form-urlencoded"},
        method="POST")
    token = _call(token_request, "token request", timeout).get("access_token")
    if not token:
        raise SetupError("SAP AI Core sent no access token")
    list_request = urllib.request.Request(
        key.api_url.rstrip("/") + "/v2/lm/deployments",
        headers={"Authorization": "Bearer " + token, "AI-Resource-Group": resource_group,
                 "Accept": "application/json"})
    items = _call(list_request, "deployment list", timeout).get("resources") or []
    found = []
    for item in items:
        model = _model_name(item)
        if item.get("status") == "RUNNING" and model.startswith("anthropic--"):
            found.append(Deployment(item.get("id", ""), model, model_id_for(model)))
    return sorted(found, key=lambda d: d.model_id)

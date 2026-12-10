"""The questions of the try stage (A) and the team stage (B)."""

import ipaddress
import re

from openshell_kyma_setup import aicore
from openshell_kyma_setup.errors import SetupError
from openshell_kyma_setup.mask import mask, mask_context
from openshell_kyma_setup.prompts import Question

_LABEL = re.compile(r"^[a-z0-9]([-a-z0-9]*[a-z0-9])?$")


def _label(limit):
    def check(value):
        if len(value) > limit or not _LABEL.match(value):
            return "use lower-case letters, digits and '-' (at most %d)" % limit
        return None
    return check


def _host_label(value):
    if not value:
        return None
    if "--" in value:
        return "no '--' (those names are sandbox service hosts)"
    return _label(63)(value)


def _issuer(value):
    if not value.startswith("https://") or value.endswith("/"):
        return "an https:// URL without a trailing '/'"
    return None


def _cidr(value):
    try:
        ipaddress.ip_network(value, strict=False)
    except ValueError:
        return "not an address or CIDR block"
    return None


def _non_empty(value):
    return None if value.strip() else "an answer is needed"


def _common(answers):
    return [
        Question("context_ok", "Use the cluster of kube context %s?" % mask_context(answers.get("context", "")),
                 kind="yesno", default=False),
        Question("namespace", "Namespace", default="openshell-system", validate=_label(63)),
        Question("release", "Helm release name", default="ods", validate=_label(53)),
    ]


def _action(answers):
    qs = [Question("action", "Next", kind="choice", default="install",
                   options=[("install", "Install now"),
                            ("render", "Render for review (installs nothing)")])]
    if answers.get("action") == "render":
        qs.append(Question("render_dir", "Render into folder", default="openshell-kyma/render",
                           validate=_non_empty))
    return qs


def _deployments(answers):
    if "_deployments" not in answers:
        key = aicore.load_service_key(answers["service_key_file"])
        found = aicore.anthropic_deployments(key, answers["resource_group"])
        if not found:
            raise SetupError("no RUNNING Anthropic deployment in resource group %s"
                             % answers["resource_group"])
        answers["_deployments"] = found
    return answers["_deployments"]


def try_questions(answers):
    qs = _common(answers)
    qs.append(Question("model_source", "Model source", kind="choice", default="sap-ai-core",
                       options=[("sap-ai-core", "SAP AI Core (service key)"),
                                ("anthropic", "Anthropic API key")]))
    if answers.get("model_source") == "sap-ai-core":
        qs.append(Question("service_key_file", "SAP AI Core service key file", kind="path"))
        qs.append(Question("resource_group", "SAP AI Core resource group", default="default",
                           validate=_non_empty))
        if "service_key_file" in answers and "resource_group" in answers:
            found = sorted(_deployments(answers), key=aicore.preference_key)
            qs.append(Question("models", "Models (the first is the default)", kind="multi",
                               default=[aicore.preferred(found).model_id],
                               options=[(d.model_id, "%s (%s)" % (d.model_id, d.sap_model))
                                        for d in found]))
    elif answers.get("model_source") == "anthropic":
        qs.append(Question("anthropic_key_file", "File holding the Anthropic API key", kind="path"))
        qs.append(Question("model_id", "Model id", default="claude-opus-4-7", validate=_non_empty))
    qs.append(Question("disable_telemetry", "Disable Claude telemetry", kind="yesno", default=True))
    return qs + _action(answers)


def team_questions(answers):
    qs = _common(answers)
    if answers.get("sandboxes"):
        qs.append(Question("recreate_ok", "Recreate these sandboxes afterwards", kind="yesno"))
    qs += [
        Question("host", "Public host label (Enter for openshell.%s)" % mask(answers.get("domain", "")),
                 default="", validate=_host_label),
        Question("allowed_cidrs", "Allowed source addresses or CIDRs (Enter for any)", kind="list",
                 default=[], validate=_cidr),
        Question("ias_issuer", "IAS issuer URL", validate=_issuer),
        Question("ias_client_id", "IAS application client id", validate=_non_empty),
        Question("roles", "Who may do what", kind="choice", default="groups",
                 options=[("groups", "IAS groups decide who is admin and who is user"),
                          ("auth-only", "every IAS user becomes an admin")]),
    ]
    if answers.get("roles") == "groups":
        qs.append(Question("admin_group", "IAS admin group", default="openshell-admin",
                           validate=_non_empty))
        qs.append(Question("user_group", "IAS user group", default="openshell-user",
                           validate=_non_empty))
    return qs + _action(answers)

"""Everything that writes: to the cluster, to the values file, to a render folder.

Secret values reach kubectl only on stdin.
"""

import base64
import hashlib
import json
import os
import re
import shlex
import shutil
import urllib.request

from openshell_kyma_setup.errors import SetupError
from openshell_kyma_setup.release import CHART_REF
from openshell_kyma_setup.values import to_yaml

AGENT_SANDBOX_URL = ("https://github.com/kubernetes-sigs/agent-sandbox/releases/download/"
                     "v0.5.2/sandbox.yaml")
AGENT_SANDBOX_SHA256 = "230ee446d6035f631577e1c6b857f6973a8f09a0a853675d3cc34ebfe47abd6b"
_PSA = ("enforce", "audit", "warn")
# Server-side apply: unlike client-side apply it keeps no last-applied-configuration
# annotation, which would hold a copy of every Secret value.
APPLY = ["kubectl", "apply", "--server-side", "--force-conflicts",
         "--field-manager=openshell-kyma-setup", "-f", "-"]


def _apply(runner, manifest, note):
    runner.run(APPLY, stdin=json.dumps(manifest).encode(), note=note)


def ensure_namespace(runner, namespace):
    labels = {"pod-security.kubernetes.io/%s" % mode: "privileged" for mode in _PSA}
    _apply(runner, {"apiVersion": "v1", "kind": "Namespace",
                    "metadata": {"name": namespace, "labels": labels}}, "Namespace " + namespace)


def apply_secret(runner, namespace, name, data):
    _apply(runner, {"apiVersion": "v1", "kind": "Secret", "type": "Opaque",
                    "metadata": {"name": name, "namespace": namespace},
                    "data": {k: base64.b64encode(v).decode() for k, v in data.items()}},
           "Secret %s/%s (value not shown)" % (namespace, name))


def _urlopen_bytes(url):
    with urllib.request.urlopen(url, timeout=60) as response:
        return response.read()


def install_agent_sandbox(runner, fetch=_urlopen_bytes):
    body = fetch(AGENT_SANDBOX_URL)
    if hashlib.sha256(body).hexdigest() != AGENT_SANDBOX_SHA256:
        raise SetupError("agent-sandbox manifest checksum mismatch; refusing to apply")
    runner.run(APPLY, stdin=body, note="agent-sandbox v0.5.2 manifest")
    runner.run(["kubectl", "-n", "agent-sandbox-system", "rollout", "status",
                "deployment/agent-sandbox-controller", "--timeout=120s"])


def write_private(path, text):
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        f.write(text)
    os.chmod(path, 0o600)


def write_values(path, data):
    """Write the values file (mode 600); keep a differing earlier one as <path>.previous."""
    parent = os.path.dirname(path)
    if parent:
        os.makedirs(parent, exist_ok=True)
    text = to_yaml(data)
    if os.path.exists(path):
        with open(path, encoding="utf-8") as f:
            if f.read() != text:
                shutil.copyfile(path, path + ".previous")
                os.chmod(path + ".previous", 0o600)
    write_private(path, text)


def install_command(release, namespace, values_path, version):
    return ["helm", "upgrade", "--install", release, CHART_REF, "--version", version,
            "-n", namespace, "-f", values_path, "--wait", "--timeout", "10m"]


def helm_install(runner, release, namespace, values_path, version):
    runner.run(install_command(release, namespace, values_path, version))


def _redact_secret(doc):
    """Replace every value under data:/stringData: with REDACTED (block scalars included)."""
    out, child = [], None
    for line in doc.splitlines():
        indent = len(line) - len(line.lstrip(" "))
        if indent == 0:
            child = None
            out.append(line)
            if re.match(r"^(data|stringData):\s*$", line):
                child = -1
            continue
        if child is not None:
            if child == -1:
                child = indent
            if indent == child and ":" in line:
                out.append(line[:line.index(":") + 1] + " REDACTED")
            continue  # block-scalar continuation of a redacted value
        out.append(line)
    return "\n".join(out) + "\n"


_README = """Rendered for review by openshell-kyma-setup. Nothing was installed.

Chart:   {chart} version {version}
Values:  {values}
{secrets}
To install exactly this, run:

  {command}

Every Secret value in these files reads REDACTED. Without a cluster,
`helm template` cannot look up the existing credential-storage key and
generates a new one, so the rendered value is never the one Helm installs.
Do not `kubectl apply` this folder: Helm runs hook Jobs in order and keeps
generated keys across upgrades, which a plain apply does not.
"""


def render(runner, release, namespace, values_path, version, out_dir, needs_secrets=()):
    """helm template into out_dir, one numbered file per kind; returns the written paths."""
    text = runner.run(["helm", "template", release, CHART_REF, "--version", version,
                       "-n", namespace, "-f", values_path]).stdout
    kinds = {}
    for doc in re.split(r"(?m)^---\s*$", text):
        match = re.search(r"(?m)^kind:\s*(\S+)", doc)
        if not match:
            continue
        kind = match.group(1)
        body = doc.strip("\n") + "\n"
        if kind == "Secret":
            body = _redact_secret(body)
        kinds.setdefault(kind, []).append(body)
    os.makedirs(out_dir, exist_ok=True)
    written = []
    for number, (kind, docs) in enumerate(kinds.items(), start=1):
        path = os.path.join(out_dir, "%02d-%s.yaml" % (number, kind.lower()))
        write_private(path, "".join("---\n" + d for d in docs))
        written.append(path)
    readme = os.path.join(out_dir, "README.txt")
    command = shlex.join(install_command(release, namespace, values_path, version))
    secrets = ""
    if needs_secrets:
        secrets = ("Secrets: %s (in %s; they must exist before the install; running the\n"
                   "         setup script again with Install creates them)\n"
                   % (", ".join(needs_secrets), namespace))
    write_private(readme, _README.format(chart=CHART_REF, version=version, values=values_path,
                                         secrets=secrets, command=command))
    written.append(readme)
    return written

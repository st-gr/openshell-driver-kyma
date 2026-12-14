import base64
import hashlib
import io
import json
import os
import stat
import tempfile
import unittest
from unittest import mock

from openshell_kyma_setup import actions
from openshell_kyma_setup.errors import SetupError
from openshell_kyma_setup.release import CHART_REF
from openshell_kyma_setup.runner import CommandResult, FakeRunner

OK = CommandResult(0, "", "")
SECRET = bytes(range(65, 91)) + b"-value"

TEMPLATE = """---
# Source: openshell-driver-kyma/templates/configmap.yaml
apiVersion: v1
kind: ConfigMap
metadata:
  name: profile
data:
  profile.yaml: |
    id: kyma-anthropic
---
# Source: openshell-driver-kyma/templates/kek.yaml
apiVersion: v1
kind: Secret
metadata:
  name: kek
type: Opaque
data:
  key-encryption-key: QUJD
stringData:
  multi: |
    line one
    line two
  single: plain-text
---
# Source: openshell-driver-kyma/templates/other-configmap.yaml
apiVersion: v1
kind: ConfigMap
metadata:
  name: second
"""


def fake(extra=None):
    responses = {("kubectl", "apply"): OK, ("kubectl", "-n"): OK, ("helm", "upgrade"): OK,
                 ("helm", "template"): CommandResult(0, TEMPLATE, "")}
    responses.update(extra or {})
    return FakeRunner(responses, out=io.StringIO())


class ActionTests(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.mkdtemp()

    def test_secret_goes_through_stdin_only(self):
        r = fake()
        actions.apply_secret(r, "ns", "ods-anthropic-key", {"api-key": SECRET})
        argv, stdin = r.calls[0]
        self.assertEqual(argv, ["kubectl", "apply", "--server-side", "--force-conflicts", "--field-manager=openshell-kyma-setup", "-f", "-"])
        self.assertNotIn(SECRET.decode(), " ".join(argv))
        self.assertNotIn(SECRET.decode(), r.out.getvalue())
        manifest = json.loads(stdin)
        self.assertEqual(manifest["kind"], "Secret")
        self.assertEqual(manifest["metadata"], {"name": "ods-anthropic-key", "namespace": "ns"})
        self.assertEqual(base64.b64decode(manifest["data"]["api-key"]), SECRET)

    def test_apply_names_what_it_applies(self):
        r = fake()
        actions.ensure_namespace(r, "ns")
        actions.apply_secret(r, "ns", "ods-anthropic-key", {"api-key": SECRET})
        printed = r.out.getvalue()
        self.assertIn("$ kubectl apply --server-side --force-conflicts --field-manager=openshell-kyma-setup -f -  # Namespace ns\n", printed)
        self.assertIn("$ kubectl apply --server-side --force-conflicts --field-manager=openshell-kyma-setup -f -  # Secret ns/ods-anthropic-key (value not shown)\n", printed)

    def test_ensure_namespace_labels(self):
        r = fake()
        actions.ensure_namespace(r, "openshell-system")
        argv, stdin = r.calls[0]
        self.assertEqual(argv, ["kubectl", "apply", "--server-side", "--force-conflicts", "--field-manager=openshell-kyma-setup", "-f", "-"])
        manifest = json.loads(stdin)
        self.assertEqual(manifest["kind"], "Namespace")
        self.assertEqual(manifest["metadata"]["name"], "openshell-system")
        self.assertEqual(manifest["metadata"]["labels"], {
            "pod-security.kubernetes.io/enforce": "privileged",
            "pod-security.kubernetes.io/audit": "privileged",
            "pod-security.kubernetes.io/warn": "privileged",
        })

    def test_agent_sandbox_checksum_mismatch_refuses(self):
        r = fake()
        with self.assertRaises(SetupError) as ctx:
            actions.install_agent_sandbox(r, fetch=lambda url: b"x")
        self.assertEqual(str(ctx.exception),
                         "agent-sandbox manifest checksum mismatch; refusing to apply")
        self.assertEqual(r.calls, [])

    def test_agent_sandbox_pins(self):
        self.assertEqual(actions.AGENT_SANDBOX_URL,
                         "https://github.com/kubernetes-sigs/agent-sandbox/releases/download/v0.5.2/sandbox.yaml")
        self.assertEqual(actions.AGENT_SANDBOX_SHA256,
                         "230ee446d6035f631577e1c6b857f6973a8f09a0a853675d3cc34ebfe47abd6b")

    def test_agent_sandbox_ok_applies_and_waits(self):
        body = b"kind: List\n"
        seen = []
        r = fake()
        with mock.patch.object(actions, "AGENT_SANDBOX_SHA256", hashlib.sha256(body).hexdigest()):
            actions.install_agent_sandbox(r, fetch=lambda url: seen.append(url) or body)
        self.assertEqual(seen, [actions.AGENT_SANDBOX_URL])
        self.assertEqual(r.calls[0], (["kubectl", "apply", "--server-side", "--force-conflicts", "--field-manager=openshell-kyma-setup", "-f", "-"], body))
        self.assertEqual(r.calls[1][0], ["kubectl", "-n", "agent-sandbox-system", "rollout", "status",
                                         "deployment/agent-sandbox-controller", "--timeout=120s"])

    def test_write_values_keeps_previous(self):
        path = os.path.join(self.dir, "openshell-kyma", "ods-values.yaml")
        actions.write_values(path, {"a": 1})
        self.assertEqual(stat.S_IMODE(os.stat(path).st_mode), 0o600)
        self.assertFalse(os.path.exists(path + ".previous"))
        actions.write_values(path, {"a": 1})
        self.assertFalse(os.path.exists(path + ".previous"))
        actions.write_values(path, {"a": 2})
        with open(path + ".previous") as f:
            self.assertEqual(f.read(), "a: 1\n")
        with open(path) as f:
            self.assertEqual(f.read(), "a: 2\n")
        self.assertEqual(stat.S_IMODE(os.stat(path + ".previous").st_mode), 0o600)

    def test_helm_install_command(self):
        r = fake()
        actions.helm_install(r, "ods", "openshell-system", "openshell-kyma/ods-values.yaml", "0.16.0")
        self.assertEqual(r.calls[0][0], [
            "helm", "upgrade", "--install", "ods", CHART_REF, "--version", "0.16.0",
            "-n", "openshell-system", "-f", "openshell-kyma/ods-values.yaml",
            "--wait", "--timeout", "10m"])

    def test_render_splits_and_redacts(self):
        r = fake()
        out = os.path.join(self.dir, "render")
        written = actions.render(r, "ods", "openshell-system", "v.yaml", "0.16.0", out)
        self.assertEqual(r.calls[0][0], ["helm", "template", "ods", CHART_REF, "--version", "0.16.0",
                                         "-n", "openshell-system", "-f", "v.yaml"])
        names = [os.path.basename(p) for p in written]
        self.assertEqual(names, ["01-configmap.yaml", "02-secret.yaml", "README.txt"])
        with open(os.path.join(out, "01-configmap.yaml")) as f:
            cm = f.read()
        self.assertIn("name: profile", cm)
        self.assertIn("name: second", cm)
        self.assertIn("id: kyma-anthropic", cm)
        with open(os.path.join(out, "02-secret.yaml")) as f:
            secret = f.read()
        self.assertIn("key-encryption-key: REDACTED", secret)
        self.assertIn("multi: REDACTED", secret)
        self.assertIn("single: REDACTED", secret)
        self.assertNotIn("QUJD", secret)
        self.assertNotIn("line one", secret)
        self.assertNotIn("plain-text", secret)
        self.assertIn("name: kek", secret)
        with open(os.path.join(out, "README.txt")) as f:
            readme = f.read()
        self.assertIn("helm upgrade --install ods %s --version 0.16.0 -n openshell-system -f v.yaml"
                      % CHART_REF, readme)
        self.assertIn("kubectl apply", readme)

    def test_actions_are_idempotent_on_rerun(self):
        r = fake()
        for _ in range(2):
            actions.ensure_namespace(r, "ns")
            actions.apply_secret(r, "ns", "s", {"k": b"v"})
        self.assertEqual(len(r.calls), 4)
        self.assertTrue(all(argv[:2] == ["kubectl", "apply"] for argv, _ in r.calls))


if __name__ == "__main__":
    unittest.main()

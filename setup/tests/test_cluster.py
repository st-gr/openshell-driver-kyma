import io
import json
import unittest

from openshell_kyma_setup import cluster
from openshell_kyma_setup.errors import SetupError
from openshell_kyma_setup.runner import CommandResult, FakeRunner


def ok(obj):
    return CommandResult(0, json.dumps(obj), "")


def fake(responses):
    return FakeRunner(responses, out=io.StringIO())


def policy(name, action=None, release=None, selector=None):
    p = {"metadata": {"name": name, "labels": {}}, "spec": {}}
    if action:
        p["spec"]["action"] = action
    if release:
        p["metadata"]["labels"]["app.kubernetes.io/instance"] = release
    if selector is not None:
        p["spec"]["selector"] = {"matchLabels": selector}
    return p


POLICIES = ("kubectl", "get", "authorizationpolicies.security.istio.io")


class ClusterTests(unittest.TestCase):
    def test_release_values_absent(self):
        r = fake({("helm", "get", "values"): CommandResult(1, "", "Error: release: not found")})
        self.assertIsNone(cluster.release_values(r, "openshell-system", "ods"))
        self.assertEqual(r.calls[0][0], ["helm", "get", "values", "ods", "-n", "openshell-system", "-o", "json"])

    def test_release_values_present(self):
        r = fake({("helm", "get", "values"): ok({"gateway": {"enabled": True}})})
        self.assertEqual(cluster.release_values(r, "ns", "ods"), {"gateway": {"enabled": True}})

    def test_release_values_null_is_empty_dict(self):
        r = fake({("helm", "get", "values"): CommandResult(0, "null\n", "")})
        self.assertEqual(cluster.release_values(r, "ns", "ods"), {})

    def test_release_values_other_error_raises(self):
        r = fake({("helm", "get", "values"): CommandResult(1, "", "Error: Kubernetes cluster unreachable")})
        with self.assertRaises(SetupError):
            cluster.release_values(r, "ns", "ods")

    def test_release_status(self):
        r = fake({("helm", "status"): CommandResult(1, "", "Error: release: not found")})
        self.assertIsNone(cluster.release_status(r, "ns", "ods"))
        self.assertEqual(r.calls[0][0], ["helm", "status", "ods", "-n", "ns", "-o", "json"])
        r = fake({("helm", "status"): ok({"version": 1, "info": {"status": "failed"}})})
        self.assertEqual(cluster.release_status(r, "ns", "ods"), ("failed", 1))

    def test_agent_sandbox_installed_true_false(self):
        crd = ("kubectl", "get", "crd", "sandboxes.agents.x-k8s.io")
        self.assertTrue(cluster.agent_sandbox_installed(fake({crd: CommandResult(0, "x", "")})))
        self.assertFalse(cluster.agent_sandbox_installed(
            fake({crd: CommandResult(1, "", 'Error from server (NotFound): customresourcedefinitions "x" not found')})))

    def test_namespace_state_absent(self):
        r = fake({("kubectl", "get", "namespace"): CommandResult(1, "", 'Error from server (NotFound): namespaces "x" not found')})
        self.assertIsNone(cluster.namespace_state(r, "x"))

    def test_namespace_state_labels(self):
        r = fake({("kubectl", "get", "namespace"): ok({"metadata": {"labels": {"a": "b"}}})})
        self.assertEqual(cluster.namespace_state(r, "x"), {"a": "b"})

    def test_kyma_domain_strips_wildcard(self):
        gw = {"spec": {"servers": [{"hosts": ["example.org"]},
                                   {"hosts": ["*.c-0000000.kyma.ondemand.com"]}]}}
        r = fake({("kubectl", "get", "gateways.networking.istio.io", "kyma-gateway"): ok(gw)})
        self.assertEqual(cluster.kyma_domain(r), "c-0000000.kyma.ondemand.com")
        self.assertIn("-n", r.calls[0][0])
        self.assertIn("kyma-system", r.calls[0][0])

    def test_kyma_domain_missing_raises(self):
        r = fake({("kubectl", "get", "gateways.networking.istio.io"): CommandResult(1, "", "NotFound")})
        with self.assertRaises(SetupError) as ctx:
            cluster.kyma_domain(r)
        self.assertEqual(str(ctx.exception), "no Kyma gateway found; is this a Kyma cluster?")

    def test_policy_action_allow_when_foreign_allow_policy(self):
        r = fake({POLICIES: ok({"items": [policy("other-app", "ALLOW", selector={"istio": "ingressgateway"})]})})
        self.assertEqual(cluster.ingress_policy_action(r, "ods"), "ALLOW")

    def test_policy_action_ignores_own_release(self):
        r = fake({POLICIES: ok({"items": [policy("mine", "ALLOW", release="ods",
                                                selector={"istio": "ingressgateway"})]})})
        self.assertEqual(cluster.ingress_policy_action(r, "ods"), "DENY")

    def test_policy_action_deny_when_only_deny(self):
        r = fake({POLICIES: ok({"items": [policy("fence", "DENY", selector={"istio": "ingressgateway"})]})})
        self.assertEqual(cluster.ingress_policy_action(r, "ods"), "DENY")

    def test_policy_action_no_selector_counts(self):
        r = fake({POLICIES: ok({"items": [policy("mesh-wide")]})})
        self.assertEqual(cluster.ingress_policy_action(r, "ods"), "ALLOW")

    def test_policy_action_other_workload_ignored(self):
        r = fake({POLICIES: ok({"items": [policy("app", "ALLOW", selector={"app": "web"})]})})
        self.assertEqual(cluster.ingress_policy_action(r, "ods"), "DENY")

    def test_sandbox_names(self):
        sb = ("kubectl", "get", "sandboxes.agents.x-k8s.io")
        r = fake({sb: ok({"items": [{"metadata": {"name": "a"}}, {"metadata": {"name": "b"}}]})})
        self.assertEqual(cluster.sandbox_names(r, "ns"), ["a", "b"])
        r = fake({sb: CommandResult(1, "", 'error: the server doesn\'t have a resource type "sandboxes"')})
        self.assertEqual(cluster.sandbox_names(r, "ns"), [])


if __name__ == "__main__":
    unittest.main()

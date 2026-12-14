import copy
import os
import shutil
import subprocess
import tempfile
import unittest

from openshell_kyma_setup import values
from openshell_kyma_setup.aicore import Deployment
from openshell_kyma_setup.errors import SetupError

CHART = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..",
                                     "deploy", "helm", "openshell-driver-kyma"))
BRIDGE = "http://ods-openshell-driver-kyma-bedrock-bridge.openshell-system.svc.cluster.local:8787"

SAP_ANSWERS = {
    "namespace": "openshell-system",
    "model_source": "sap-ai-core",
    "resource_group": "default",
    "models": ["claude-opus-4.8", "claude-haiku-4.5"],
    "_deployments": [Deployment("dep-haiku", "anthropic--claude-4.5-haiku", "claude-haiku-4.5"),
                     Deployment("dep-opus", "anthropic--claude-4.8-opus", "claude-opus-4.8")],
    "disable_telemetry": True,
}
ANTHROPIC_ANSWERS = {
    "namespace": "team-ns",
    "model_source": "anthropic",
    "model_id": "claude-opus-4-7",
    "disable_telemetry": False,
}
TEAM_ANSWERS = {
    "ias_issuer": "https://my-tenant.accounts.ondemand.com",
    "ias_client_id": "client-id-1",
    "roles": "groups",
    "admin_group": "openshell-admin",
    "user_group": "openshell-user",
    "host": "",
    "allowed_cidrs": [],
    "domain": "c-0000000.kyma.ondemand.com",
    "policy_action": "ALLOW",
}
INGRESS_EGRESS = {
    "to": [{"namespaceSelector": {"matchLabels": {"kubernetes.io/metadata.name": "istio-system"}},
            "podSelector": {"matchLabels": {"istio": "ingressgateway"}}}],
    "ports": [{"port": 8443, "protocol": "TCP"}],
}


class YamlTests(unittest.TestCase):
    def test_to_yaml_round_trip_shapes(self):
        data = {"a": {"b": True, "c": 3, "d": ["x", "y"], "e": [], "f": {}},
                "g": [{"h": "i", "j": False}], "k": None}
        self.assertEqual(values.to_yaml(data),
                         'a:\n'
                         '  b: true\n'
                         '  c: 3\n'
                         '  d:\n'
                         '    - "x"\n'
                         '    - "y"\n'
                         '  e: []\n'
                         '  f: {}\n'
                         'g:\n'
                         '  - h: "i"\n'
                         '    j: false\n'
                         'k: null\n')

    def test_to_yaml_quotes_every_string(self):
        out = values.to_yaml({"a": "true", "b": "0.1", "c": "a: b", "claude-opus-4.8": "dep"})
        self.assertEqual(out, 'a: "true"\nb: "0.1"\nc: "a: b"\n"claude-opus-4.8": "dep"\n')


class FullnameTests(unittest.TestCase):
    def test_fullname_rules(self):
        self.assertEqual(values.fullname("ods"), "ods-openshell-driver-kyma")
        self.assertEqual(values.fullname("my-openshell-driver-kyma"), "my-openshell-driver-kyma")
        self.assertEqual(len(values.fullname("r" * 60)), 63)
        self.assertFalse(values.fullname("a" * 42 + "-").endswith("-"))


class StageATests(unittest.TestCase):
    def test_stage_a_sap(self):
        self.assertEqual(values.stage_a(SAP_ANSWERS, "ods"), {
            "namespace": "openshell-system",
            "driver": {"disableClaudeTelemetry": True},
            "networkPolicy": {"enabled": True},
            "gateway": {"enabled": True, "sandboxJwt": {"enabled": True},
                        "dbPersistence": {"enabled": True}},
            "gatewayService": {"enabled": True},
            "bedrockBridge": {
                "enabled": True,
                "sap": {"serviceKeySecret": {"name": "ods-sap-aicore-key", "key": "service-key.json"},
                        "resourceGroup": "default"},
                "modelMap": {"claude-opus-4.8": "dep-opus", "claude-haiku-4.5": "dep-haiku"},
                "singleDeploymentId": "dep-opus",
            },
            "inferenceProvider": {
                "enabled": True, "type": "anthropic", "baseUrl": BRIDGE,
                "modelId": "claude-opus-4.8",
                "credentialSecret": {"name": "ods-anthropic-placeholder", "key": "api-key"},
            },
        })

    def test_stage_a_anthropic(self):
        got = values.stage_a(ANTHROPIC_ANSWERS, "team")
        self.assertNotIn("bedrockBridge", got)
        self.assertEqual(got["namespace"], "team-ns")
        self.assertEqual(got["driver"], {"disableClaudeTelemetry": False})
        self.assertEqual(got["inferenceProvider"], {
            "enabled": True, "type": "anthropic", "baseUrl": "https://api.anthropic.com",
            "modelId": "claude-opus-4-7",
            "credentialSecret": {"name": "team-anthropic-key", "key": "api-key"},
        })


class StageBTests(unittest.TestCase):
    def test_stage_b_from_stage_a(self):
        live = values.stage_a(SAP_ANSWERS, "ods")
        before = copy.deepcopy(live)
        got = values.stage_b(live, TEAM_ANSWERS)
        self.assertEqual(live, before)  # input untouched
        self.assertTrue(got["gateway"]["tls"]["enabled"])
        self.assertTrue(got["gateway"]["dbPersistence"]["enabled"])
        self.assertEqual(got["gateway"]["oidc"], {
            "issuer": "https://my-tenant.accounts.ondemand.com",
            "audience": "client-id-1", "clientId": "client-id-1",
            "rolesClaim": "groups", "adminRole": "openshell-admin", "userRole": "openshell-user",
        })
        self.assertEqual(got["gatewayIngress"], {
            "enabled": True, "domain": "c-0000000.kyma.ondemand.com", "host": "",
            "policyAction": "ALLOW", "allowedCidrs": [],
        })
        self.assertIs(got["inferenceProvider"]["enabled"], False)
        self.assertEqual(got["driver"]["sandboxEnv"],
                         ["ANTHROPIC_BASE_URL=" + BRIDGE, "ANTHROPIC_MODEL=claude-opus-4.8"])
        self.assertEqual(got["bedrockBridge"], live["bedrockBridge"])

    def test_stage_b_host_label(self):
        got = values.stage_b(values.stage_a(SAP_ANSWERS, "ods"), dict(TEAM_ANSWERS, host="team"))
        self.assertEqual(got["gatewayIngress"]["host"], "team.c-0000000.kyma.ondemand.com")

    def test_stage_b_auth_only(self):
        answers = dict(TEAM_ANSWERS, roles="auth-only")
        got = values.stage_b(values.stage_a(SAP_ANSWERS, "ods"), answers)
        self.assertEqual(got["gateway"]["oidc"], {
            "issuer": "https://my-tenant.accounts.ondemand.com",
            "audience": "client-id-1", "clientId": "client-id-1", "authOnly": True,
        })

    def test_stage_b_idempotent(self):
        once = values.stage_b(values.stage_a(SAP_ANSWERS, "ods"), TEAM_ANSWERS)
        twice = values.stage_b(once, TEAM_ANSWERS)
        self.assertEqual(once["driver"]["sandboxEnv"], twice["driver"]["sandboxEnv"])

    def test_stage_b_keeps_other_sandbox_env(self):
        live = values.stage_a(SAP_ANSWERS, "ods")
        live["driver"]["sandboxEnv"] = ["FOO=bar", "ANTHROPIC_MODEL=old"]
        got = values.stage_b(live, TEAM_ANSWERS)
        self.assertEqual(got["driver"]["sandboxEnv"],
                         ["FOO=bar", "ANTHROPIC_BASE_URL=" + BRIDGE, "ANTHROPIC_MODEL=claude-opus-4.8"])

    def test_stage_b_without_provider_raises(self):
        with self.assertRaises(SetupError) as ctx:
            values.stage_b({"gateway": {"enabled": True}}, TEAM_ANSWERS)
        self.assertEqual(str(ctx.exception), "the release has no inferenceProvider from stage A")

    def test_stage_b_external_issuer_adds_no_egress(self):
        got = values.stage_b(values.stage_a(SAP_ANSWERS, "ods"), TEAM_ANSWERS)
        self.assertNotIn("extraEgress", got["networkPolicy"])

    def test_stage_b_issuer_on_cluster_opens_ingress_egress(self):
        answers = dict(TEAM_ANSWERS,
                       ias_issuer="https://keycloak.c-0000000.kyma.ondemand.com/realms/openshell")
        got = values.stage_b(values.stage_a(SAP_ANSWERS, "ods"), answers)
        self.assertEqual(got["networkPolicy"]["extraEgress"], [INGRESS_EGRESS])

    def test_stage_b_ingress_egress_idempotent_and_keeps_others(self):
        other = {"ports": [{"port": 5432, "protocol": "TCP"}]}
        live = values.stage_a(SAP_ANSWERS, "ods")
        live["networkPolicy"] = {"extraEgress": [other]}
        answers = dict(TEAM_ANSWERS, ias_issuer="https://c-0000000.kyma.ondemand.com/oidc")
        twice = values.stage_b(values.stage_b(live, answers), answers)
        self.assertEqual(twice["networkPolicy"]["extraEgress"], [other, INGRESS_EGRESS])

    def test_stage_b_lookalike_domain_is_external(self):
        answers = dict(TEAM_ANSWERS, ias_issuer="https://c-0000000.kyma.ondemand.com.evil.test/x")
        got = values.stage_b(values.stage_a(SAP_ANSWERS, "ods"), answers)
        self.assertNotIn("extraEgress", got["networkPolicy"])


@unittest.skipUnless(shutil.which("helm"), "helm not on PATH")
class HelmRenderTests(unittest.TestCase):
    def _render(self, data):
        fd, path = tempfile.mkstemp(suffix=".yaml")
        with os.fdopen(fd, "w") as f:
            f.write(values.to_yaml(data))
        self.addCleanup(os.remove, path)
        for argv in (["helm", "template", "t", CHART, "-n", "openshell-system", "-f", path],
                     ["helm", "lint", CHART, "-n", "openshell-system", "-f", path]):
            proc = subprocess.run(argv, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
            self.assertEqual(proc.returncode, 0, proc.stderr.decode()[-2000:])

    def test_values_render_with_helm(self):
        a = values.stage_a(SAP_ANSWERS, "t")
        self._render(a)
        self._render(values.stage_b(a, TEAM_ANSWERS))
        self._render(values.stage_a(ANTHROPIC_ANSWERS, "t"))
        self._render(values.stage_b(a, dict(TEAM_ANSWERS, roles="auth-only",
                                            allowed_cidrs=["203.0.113.0/24"])))
        self._render(values.stage_b(a, dict(
            TEAM_ANSWERS, ias_issuer="https://keycloak.c-0000000.kyma.ondemand.com/realms/x")))


if __name__ == "__main__":
    unittest.main()

import io
import unittest

from openshell_kyma_setup import preflight
from openshell_kyma_setup.errors import SetupError
from openshell_kyma_setup.runner import CommandResult, FakeRunner

OK = CommandResult(0, "", "")


def responses(**over):
    base = {
        ("kubectl", "version"): CommandResult(0, '{"clientVersion": {}}', ""),
        ("helm", "version"): CommandResult(0, "v3.16.0+g1a2b\n", ""),
        ("kubectl", "config", "current-context"): CommandResult(0, "shoot--kyma--c-0000000\n", ""),
        ("kubectl", "get", "--raw", "/readyz"): CommandResult(0, "ok", ""),
    }
    base.update(over)
    return base


class PreflightTests(unittest.TestCase):
    def test_preflight_ok_returns_context(self):
        self.assertEqual(preflight.check(FakeRunner(responses(), out=io.StringIO())),
                         "shoot--kyma--c-0000000")

    def test_preflight_accepts_helm_4(self):
        r = responses()
        r[("helm", "version")] = CommandResult(0, "v4.2.0+g0646808\n", "")
        self.assertTrue(preflight.check(FakeRunner(r, out=io.StringIO())))

    def test_preflight_helm_too_old(self):
        r = responses()
        r[("helm", "version")] = CommandResult(0, "v3.11.2+g912ebc1\n", "")
        with self.assertRaises(SetupError) as ctx:
            preflight.check(FakeRunner(r, out=io.StringIO()))
        self.assertEqual(str(ctx.exception), "needs helm 3.12 or newer, found 3.11.2")

    def test_preflight_kubectl_missing(self):
        r = responses()
        r[("kubectl", "version")] = SetupError("kubectl not found on PATH")
        with self.assertRaises(SetupError) as ctx:
            preflight.check(FakeRunner(r, out=io.StringIO()))
        self.assertIn("kubectl not found", str(ctx.exception))

    def test_preflight_no_context(self):
        r = responses()
        r[("kubectl", "config", "current-context")] = CommandResult(1, "", "error: current-context is not set")
        with self.assertRaises(SetupError) as ctx:
            preflight.check(FakeRunner(r, out=io.StringIO()))
        self.assertIn("no current kube context", str(ctx.exception))

    def test_preflight_cluster_unreachable(self):
        r = responses()
        r[("kubectl", "get", "--raw", "/readyz")] = CommandResult(1, "", "dial tcp: i/o timeout")
        with self.assertRaises(SetupError) as ctx:
            preflight.check(FakeRunner(r, out=io.StringIO()))
        self.assertEqual(str(ctx.exception),
                         "the cluster of context shoot--…--c-00… does not answer: dial tcp: i/o timeout")

    def test_preflight_unreachable_reason_is_masked_first_line(self):
        r = responses()
        r[("kubectl", "get", "--raw", "/readyz")] = CommandResult(
            1, "", "Unable to connect to https://api.c-0000000.kyma.ondemand.com: x509\nsecond line\n")
        with self.assertRaises(SetupError) as ctx:
            preflight.check(FakeRunner(r, out=io.StringIO()))
        self.assertTrue(str(ctx.exception).endswith(
            "does not answer: Unable to connect to https://api.c-00….kyma.ondemand.com: x509"))


if __name__ == "__main__":
    unittest.main()

"""Tests for scripts/check-leaks.py, the leak gate over the published paths.

Every value here is invented. Key-shaped fixtures are assembled at runtime so
that the repository's gitleaks scan never sees a key-shaped literal.
"""

import importlib.util
import os
import unittest

_HERE = os.path.dirname(os.path.abspath(__file__))
_SPEC = importlib.util.spec_from_file_location(
    "check_leaks", os.path.join(_HERE, os.pardir, "check-leaks.py")
)
check_leaks = importlib.util.module_from_spec(_SPEC)
_SPEC.loader.exec_module(check_leaks)

scan_text = check_leaks.scan_text
scan_name = check_leaks.scan_name
Finding = check_leaks.Finding


def rules(findings):
    return [f.rule for f in findings]


class RuleTests(unittest.TestCase):
    def test_kyma_cluster_host(self):
        self.assertEqual(
            rules(scan_text("d.md", "x.c-1234abc.kyma.ondemand.com", {})),
            ["cluster-id", "kyma-cluster-host"],
        )
        self.assertEqual(
            rules(scan_text("d.md", "https://shop.acme-prod.kyma.ondemand.com/", {})),
            ["kyma-cluster-host"],
        )
        self.assertEqual(
            scan_text(
                "d.md",
                "api.<cluster-id>.kyma.ondemand.com c-0000000.kyma.ondemand.com "
                "*.<cluster-id>.kyma.ondemand.com your-cluster-id.kyma.ondemand.com "
                "the suffix .kyma.ondemand.com",
                {},
            ),
            [],
        )

    def test_cluster_id(self):
        self.assertEqual(rules(scan_text("d.md", "cluster c-1234abc here", {})), ["cluster-id"])
        self.assertEqual(scan_text("d.md", "cluster c-0000000 here", {}), [])

    def test_ias_tenant_host(self):
        for host in (
            "acme.accounts.ondemand.com",
            "acme.accounts400.ondemand.com",
            "acme.trial-accounts.ondemand.com",
        ):
            self.assertEqual(rules(scan_text("d.md", host, {})), ["ias-tenant-host"], host)
        self.assertEqual(
            scan_text(
                "d.md",
                "<tenant>.accounts.ondemand.com my-tenant.accounts.ondemand.com "
                "<tenant>.trial-accounts.ondemand.com",
                {},
            ),
            [],
        )

    def test_sap_auth_host(self):
        self.assertEqual(
            rules(scan_text("d.md", "acme-sub.authentication.eu10.hana.ondemand.com", {})),
            ["sap-auth-host"],
        )
        self.assertEqual(
            scan_text("d.md", "<subaccount>.authentication.eu10.hana.ondemand.com", {}), []
        )

    def test_sap_ai_core_host(self):
        self.assertEqual(
            rules(scan_text("d.md", "api.ai.prod.eu-central-1.aws.ml.hana.ondemand.com", {})),
            ["sap-ai-core-host"],
        )
        self.assertEqual(scan_text("d.md", "<api-host>.ml.hana.ondemand.com", {}), [])

    def test_region_hosts_are_not_findings(self):
        self.assertEqual(
            scan_text("d.md", "connectivitycert.cf.us10.hana.ondemand.com", {}), []
        )

    def test_sap_deployment_id(self):
        self.assertEqual(
            rules(scan_text("d.md", "deployment d1234567890abcde runs", {})),
            ["sap-deployment-id"],
        )
        digest = "sha256:" + "ab12" * 16
        sha = "0123456789abcdef0123456789abcdef01234567"
        self.assertEqual(scan_text("d.md", digest + " " + sha + " 1234567890123456", {}), [])

    def test_email(self):
        self.assertEqual(rules(scan_text("d.md", "mail jane.doe@acme.io", {})), ["email"])
        self.assertEqual(
            scan_text(
                "d.md",
                "38470677+st-gr@users.noreply.github.com noreply@anthropic.com "
                "user@example.com ops@example.org a@example.net",
                {},
            ),
            [],
        )

    def test_anthropic_key(self):
        key = "sk-" + "ant-" + "api03" + "x" * 24
        self.assertEqual(rules(scan_text("d.md", key, {})), ["anthropic-key"])
        self.assertEqual(scan_text("d.md", "sk-ant-… and sk-ant-FAKE0000", {}), [])

    def test_github_token(self):
        for tok in ("gh" + "p_" + "A" * 36, "gh" + "o_" + "b" * 36, "github_" + "pat_" + "C" * 30):
            self.assertEqual(rules(scan_text("d.md", tok, {})), ["github-token"], tok[:4])
        self.assertEqual(scan_text("d.md", "a ghp_ prefix alone", {}), [])

    def test_aws_access_key_id(self):
        self.assertEqual(
            rules(scan_text("d.md", "AKI" + "A" + "Z" * 16, {})), ["aws-access-key-id"]
        )
        self.assertEqual(scan_text("d.md", "AKIA is the prefix", {}), [])

    def test_private_key(self):
        header = "-----BEGIN " + "RSA PRIVATE" + " KEY-----"
        self.assertEqual(rules(scan_text("d.md", header, {})), ["private-key"])
        self.assertEqual(scan_text("d.md", "-----BEGIN CERTIFICATE-----", {}), [])

    def test_client_secret(self):
        self.assertEqual(
            rules(scan_text("k.json", '{"clientsecret": "abc123$XYZ+def"}', {})),
            ["client-secret"],
        )
        self.assertEqual(
            rules(scan_text("k.json", '{"clientSecret" : "abcdefgh12"}', {})),
            ["client-secret"],
        )
        self.assertEqual(
            scan_text("k.json", '{"clientsecret": "<from the service key>"}', {}), []
        )

    def test_ipv4(self):
        self.assertEqual(rules(scan_text("d.md", "server 8.8.4.4 answers", {})), ["ipv4"])
        allowed = (
            "127.0.0.1 0.0.0.0 10.0.0.5 172.16.0.0 192.168.1.2 169.254.0.0 "
            "192.0.2.1 198.51.100.1 203.0.113.7 999.1.1.1 300.1.1.1"
        )
        self.assertEqual(scan_text("d.md", allowed, {}), [])

    def test_ipv4_strict_mode(self):
        self.assertEqual(scan_text("a.cast", "10.0.0.5", {}), [])
        self.assertEqual(rules(scan_text("a.cast", "10.0.0.5", {}, strict_ip=True)), ["ipv4"])
        self.assertEqual(
            scan_text("a.cast", "127.0.0.1 203.0.113.9", {}, strict_ip=True), []
        )

    def test_redaction_map(self):
        self.assertEqual(
            scan_text("d.md", "Real-Tenant here", {"real-tenant": "demo"}),
            [Finding("d.md", 1, "redaction-map", "demo")],
        )

    def test_short_redaction_values_ignored(self):
        self.assertEqual(scan_text("d.md", "ai core", {"ai": "xx"}), [])
        self.assertEqual(
            scan_text("d.md", "Real-Tenant here", {"real-tenant": "demo"}),
            [Finding("d.md", 1, "redaction-map", "demo")],
        )

    def test_line_numbers_are_one_based(self):
        found = scan_text("d.md", "clean\nclean\nc-1234abc\n", {})
        self.assertEqual(found, [Finding("d.md", 3, "cluster-id", "")])

    def test_findings_sorted_by_line_then_rule(self):
        text = "8.8.4.4 c-1234abc\njane@acme.io\n"
        self.assertEqual(
            [(f.line, f.rule) for f in scan_text("d.md", text, {})],
            [(1, "cluster-id"), (1, "ipv4"), (2, "email")],
        )

    def test_scan_name_flags_host_in_file_name(self):
        self.assertEqual(
            scan_name("docs/assets/acme.accounts.ondemand.com-login.png"),
            [Finding("docs/assets/acme.accounts.ondemand.com-login.png", 0, "ias-tenant-host", "")],
        )
        self.assertEqual(scan_name("docs/images/sap-ias/01-create.jpg"), [])

    def test_placeholder_labels(self):
        self.assertEqual(
            check_leaks.PLACEHOLDER_LABELS,
            frozenset({"c-0000000", "your-cluster-id", "my-tenant", "your-tenant", "tenant", "example", "*"}),
        )


if __name__ == "__main__":
    unittest.main()

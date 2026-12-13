"""Tests for scripts/check-leaks.py, the leak gate over the published paths.

Every value here is invented. Key-shaped fixtures are assembled at runtime so
that the repository's gitleaks scan never sees a key-shaped literal.
"""

import contextlib
import importlib.util
import io
import os
import shutil
import subprocess
import tempfile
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

    def test_client_secret_yaml_and_env_forms(self):
        for text in (
            # EXAMPLE values: a gitleaks stopword (.gitleaks.toml), which this rule still flags.
            "clientsecret: EXAMPLEabcdefgh1234xyz",
            'clientSecret: "EXAMPLEabcdefgh1234"',
            '"client_secret": "EXAMPLEabcdefgh1234"',
            "CLIENT_SECRET=EXAMPLEabcdefgh1234",
        ):
            self.assertEqual(rules(scan_text("v.yaml", text, {})), ["client-secret"], text[:14])
        for text in ('clientSecret: "${CLIENT_SECRET}"', "clientSecretRef: my-secret", "clientSecret: false"):
            self.assertEqual(scan_text("v.yaml", text, {}), [], text[:14])

    def test_ias_tenant_host_cloud_sap(self):
        self.assertEqual(rules(scan_text("d.md", "acme.accounts.cloud.sap", {})), ["ias-tenant-host"])
        self.assertEqual(scan_text("d.md", "<tenant>.accounts.cloud.sap", {}), [])

    def test_email_allows_example_any_tld_and_git_ssh(self):
        self.assertEqual(
            scan_text("d.md", "jane@example.de and git@github.com:owner/repo.git", {}), []
        )

    def test_shell_variable_labels_are_placeholders(self):
        self.assertEqual(
            scan_text(
                "d.md",
                "api.$CLUSTER_ID.kyma.ondemand.com https://${TENANT}.accounts.ondemand.com",
                {},
            ),
            [],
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


@unittest.skipUnless(shutil.which("git"), "git required")
class CliTests(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.root = self._tmp.name
        subprocess.run(["git", "init", "-q", self.root], check=True)

    def tearDown(self):
        self._tmp.cleanup()

    def write(self, rel, content, add=True):
        path = os.path.join(self.root, rel)
        os.makedirs(os.path.dirname(path), exist_ok=True)
        mode = "wb" if isinstance(content, bytes) else "w"
        with open(path, mode) as fh:
            fh.write(content)
        if add:
            subprocess.run(["git", "-C", self.root, "add", rel], check=True)
        return path

    def run_gate(self, *args):
        out, err = io.StringIO(), io.StringIO()
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
            code = check_leaks.main(["--root", self.root] + list(args))
        return code, out.getvalue(), err.getvalue()

    def test_clean_repo_returns_0(self):
        self.write("README.md", "hello\n")
        code, out, _ = self.run_gate()
        self.assertEqual(code, 0)
        self.assertIn("leak gate: clean", out)

    def test_finding_returns_1_with_path_line_rule(self):
        self.write("docs/a.md", "one\ntwo\nc-1234abc\n")
        code, out, _ = self.run_gate()
        self.assertEqual(code, 1)
        self.assertIn("docs/a.md:3: cluster-id", out)
        self.assertIn("leak gate: 1 finding(s)", out)

    def test_output_never_contains_real_value(self):
        self.write("docs/a.md", "tenant real-secret-value here\n")
        mapfile = self.write("redact.local.json", '{"real-secret-value": "demo"}', add=False)
        code, out, err = self.run_gate("--map", mapfile)
        self.assertEqual(code, 1)
        self.assertIn("docs/a.md:1: redaction-map (should show: demo)", out)
        self.assertNotIn("real-secret-value", out + err)

    def test_binary_files_are_skipped_for_content(self):
        self.write("docs/img.png", b"\x89PNG\x00\x00 c-1234abc")
        code, out, _ = self.run_gate()
        self.assertEqual(code, 0, out)

    def test_non_utf8_text_is_still_scanned(self):
        self.write("docs/latin.md", "caf\u00e9 c-1234abc\n".encode("latin-1"))
        code, out, _ = self.run_gate()
        self.assertEqual(code, 1)
        self.assertIn("docs/latin.md:1: cluster-id", out)

    def test_root_defaults_to_repository_top(self):
        self.write("docs/a.md", "c-1234abc\n")
        os.makedirs(os.path.join(self.root, "docs", "sub"))
        cwd = os.getcwd()
        os.chdir(os.path.join(self.root, "docs", "sub"))
        try:
            out, err = io.StringIO(), io.StringIO()
            with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
                code = check_leaks.main([])
        finally:
            os.chdir(cwd)
        self.assertEqual(code, 1, err.getvalue())
        self.assertIn("docs/a.md:1: cluster-id", out.getvalue())

    def test_explicit_missing_path_exits_2(self):
        self.write("README.md", "hello\n")
        code, out, err = self.run_gate("doc")
        self.assertEqual(code, 2)
        self.assertEqual(err.strip(), "doc: no such path")

    def test_explicit_missing_map_exits_2(self):
        self.write("README.md", "hello\n")
        code, out, err = self.run_gate("--map", os.path.join(self.root, "nomap.json"))
        self.assertEqual(code, 2)
        self.assertEqual(err.strip(), "nomap.json: no such file")

    def test_missing_scope_paths_are_ignored(self):
        self.write("README.md", "hello\n")
        code, _, err = self.run_gate()
        self.assertEqual(code, 0, err)

    def test_untracked_files_scanned_excluded_files_not(self):
        self.write("README.md", "hello\n")
        self.write("docs/new.md", "c-1234abc\n", add=False)
        self.assertEqual(self.run_gate()[0], 1)
        with open(os.path.join(self.root, ".git", "info", "exclude"), "a") as fh:
            fh.write("/docs/new.md\n")
        self.assertEqual(self.run_gate()[0], 0)

    def test_invalid_map_exits_2_without_quoting(self):
        self.write("README.md", "hello\n")
        mapfile = self.write("redact.local.json", '{"real-secret-value": ', add=False)
        code, out, err = self.run_gate("--map", mapfile)
        self.assertEqual(code, 2)
        self.assertEqual(err.strip(), "redact.local.json is not valid JSON")
        self.assertNotIn("real-secret-value", out + err)

    def test_strict_ip_applies_to_casts_only(self):
        self.write("docs/a.md", "10.0.0.5\n")
        self.write("screencast/a.cast", "10.0.0.5\n")
        code, out, _ = self.run_gate()
        self.assertEqual(code, 1)
        self.assertIn("screencast/a.cast:1: ipv4", out)
        self.assertNotIn("docs/a.md", out)


if __name__ == "__main__":
    unittest.main()

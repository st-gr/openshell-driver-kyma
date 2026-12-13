import io
import json
import os
import stat
import tempfile
import unittest
from unittest import mock

from openshell_kyma_setup import cli, flows, values
from openshell_kyma_setup.aicore import Deployment
from openshell_kyma_setup.release import release_info
from openshell_kyma_setup.runner import CommandResult, FakeRunner

CONTEXT = "shoot--kyma--c-0000000"
DOMAIN = "c-0000000.kyma.ondemand.com"
CS = "".join(chr(ord("a") + i % 26) for i in range(24))
KEY = "".join(chr(ord("A") + i % 26) for i in range(40))
DEPLOYMENTS = [Deployment("dep-opus", "anthropic--claude-4.8-opus", "claude-opus-4.8")]
OK = CommandResult(0, "", "")
NOT_FOUND = CommandResult(1, "", "Error from server (NotFound): not found")
VERSION = release_info().chart_version
UPSTREAM = release_info().upstream_version
WRITES = ("apply", "upgrade", "delete", "create", "patch", "label", "uninstall")


def base_responses():
    return {
        ("kubectl", "version"): OK,
        ("helm", "version"): CommandResult(0, "v3.16.0+g1a2b\n", ""),
        ("kubectl", "config", "current-context"): CommandResult(0, CONTEXT + "\n", ""),
        ("kubectl", "get", "--raw"): OK,
        ("helm", "status"): CommandResult(1, "", "Error: release: not found"),
        ("helm", "get", "values"): CommandResult(1, "", "Error: release: not found"),
        ("kubectl", "get", "crd"): OK,
        ("kubectl", "get", "namespace"): NOT_FOUND,
        ("kubectl", "apply"): OK,
        ("helm", "upgrade"): OK,
        ("helm", "template"): CommandResult(0, "---\nkind: ConfigMap\nmetadata:\n  name: x\n", ""),
        ("openshell", "--version"): CommandResult(0, "openshell %s\n" % UPSTREAM.lstrip("v"), ""),
    }


def status(state, version):
    return CommandResult(0, json.dumps({"version": version, "info": {"status": state}}), "")


def writes(runner):
    return [argv for argv, _ in runner.calls if any(w in argv[:3] for w in WRITES)]


class FlowTestCase(unittest.TestCase):
    def setUp(self):
        self.cwd = os.getcwd()
        self.dir = tempfile.mkdtemp()
        os.chdir(self.dir)
        self.addCleanup(os.chdir, self.cwd)
        patcher = mock.patch("openshell_kyma_setup.aicore.anthropic_deployments",
                             return_value=DEPLOYMENTS)
        self.deployments = patcher.start()
        self.addCleanup(patcher.stop)
        # The suggested local port depends on this machine; the flows take it as given.
        patcher = mock.patch("openshell_kyma_setup.flows.free_local_port", return_value=8080)
        self.local_port = patcher.start()
        self.addCleanup(patcher.stop)
        with open("sk.json", "w") as f:
            json.dump({"clientid": "cid", "clientsecret": CS, "url": "https://auth.example",
                       "serviceurls": {"AI_API_URL": "https://api.example"}}, f)
        with open("anthropic.key", "w") as f:
            f.write(KEY + "\n")

    def run_cli(self, answers, responses=None, argv=(), input_fn=None):
        out = io.StringIO()
        runner = FakeRunner(responses or base_responses(), out=out)
        args = list(argv)
        if answers is not None:
            with open("answers.json", "w") as f:
                json.dump(answers, f)
            args += ["--answers", "answers.json"]
        code = cli.main(args, runner=runner, input_fn=input_fn, out=out, err=out)
        return code, runner, out.getvalue()

    def files(self):
        found = []
        for root, _, names in os.walk("openshell-kyma"):
            found += [os.path.join(root, n) for n in names]
        return found


SAP = {"context": CONTEXT, "model_source": "sap-ai-core", "service_key_file": "sk.json",
       "resource_group": "default", "models": ["claude-opus-4.8"], "action": "install"}
TEAM = {"context": CONTEXT, "ias_issuer": "https://my-tenant.accounts.ondemand.com",
        "ias_client_id": "client-id-1", "roles": "groups", "action": "install"}


class TryTests(FlowTestCase):
    def test_try_sap_install_end_to_end(self):
        code, runner, out = self.run_cli(SAP)
        self.assertEqual(code, 0, out)
        w = writes(runner)
        self.assertEqual([a[:2] for a in w], [["kubectl", "apply"]] * 3 + [["helm", "upgrade"]])
        stdins = [json.loads(s) for argv, s in runner.calls if argv[:2] == ["kubectl", "apply"]]
        self.assertEqual(stdins[0]["kind"], "Namespace")
        self.assertEqual([s["metadata"]["name"] for s in stdins[1:]],
                         ["ods-sap-aicore-key", "ods-anthropic-placeholder"])
        self.assertEqual(w[-1][:7], ["helm", "upgrade", "--install", "ods",
                                     "oci://ghcr.io/st-gr/charts/openshell-driver-kyma",
                                     "--version", VERSION])
        expected = dict(SAP, namespace="openshell-system", disable_telemetry=True,
                        _deployments=DEPLOYMENTS)
        with open("openshell-kyma/ods-values.yaml") as f:
            self.assertEqual(f.read(), values.to_yaml(values.stage_a(expected, "ods")))
        steps = "openshell-kyma/ods-next-steps.txt"
        self.assertEqual(stat.S_IMODE(os.stat(steps).st_mode), 0o600)
        with open(steps) as f:
            text = f.read()
        self.assertIn("kubectl -n openshell-system port-forward svc/ods-openshell-driver-kyma 8080:8080", text)
        self.assertIn("--provider ods-anthropic", text)
        self.assertIn("full commands: openshell-kyma/ods-next-steps.txt", out)

    def test_try_steps_suggest_a_free_local_port(self):
        self.local_port.return_value = 8091
        code, runner, out = self.run_cli(SAP)
        self.assertEqual(code, 0, out)
        with open("openshell-kyma/ods-next-steps.txt") as f:
            text = f.read()
        self.assertIn("port-forward svc/ods-openshell-driver-kyma 8091:8080", text)
        self.assertIn("http://127.0.0.1:8091 --name ods-local", text)

    def test_try_installs_missing_controller_first(self):
        r = base_responses()
        r[("kubectl", "get", "crd")] = NOT_FOUND
        with mock.patch("openshell_kyma_setup.actions.install_agent_sandbox") as install:
            code, runner, out = self.run_cli(SAP, r)
        self.assertEqual(code, 0, out)
        install.assert_called_once_with(runner)
        self.assertIn("cluster-scoped", out)

    def test_try_existing_namespace_is_not_changed(self):
        r = base_responses()
        r[("kubectl", "get", "namespace")] = CommandResult(0, json.dumps(
            {"metadata": {"labels": {"pod-security.kubernetes.io/enforce": "restricted"}}}), "")
        code, runner, out = self.run_cli(SAP, r)
        self.assertEqual(code, 0, out)
        kinds = [json.loads(s)["kind"] for a, s in runner.calls if a[:2] == ["kubectl", "apply"]]
        self.assertNotIn("Namespace", kinds)
        self.assertIn("privileged", out)

    def test_try_anthropic_key(self):
        answers = {"context": CONTEXT, "model_source": "anthropic",
                   "anthropic_key_file": "anthropic.key", "action": "install"}
        code, runner, out = self.run_cli(answers)
        self.assertEqual(code, 0, out)
        secrets = [json.loads(s) for a, s in runner.calls if a[:2] == ["kubectl", "apply"]][1:]
        self.assertEqual([s["metadata"]["name"] for s in secrets], ["ods-anthropic-key"])
        import base64
        self.assertEqual(base64.b64decode(secrets[0]["data"]["api-key"]).decode(), KEY)

    def test_try_render_touches_nothing(self):
        code, runner, out = self.run_cli(dict(SAP, action="install"), argv=["--render", "review"])
        self.assertEqual(code, 0, out)
        self.assertEqual(writes(runner), [])
        self.assertTrue(os.path.isfile("review/README.txt"))
        with open("review/README.txt") as f:
            readme = f.read()
        self.assertIn("ods-sap-aicore-key", readme)
        self.assertNotIn("next-steps", " ".join(self.files()))

    def test_try_existing_release_refuses(self):
        r = base_responses()
        r[("helm", "status")] = status("deployed", 1)
        code, runner, out = self.run_cli(SAP, r)
        self.assertEqual(code, 1)
        self.assertIn("release ods exists; run with --stage team", out)
        self.assertEqual(writes(runner), [])

    def test_try_failed_first_install_runs_again(self):
        r = base_responses()
        r[("helm", "status")] = status("failed", 1)
        code, runner, out = self.run_cli(SAP, r)
        self.assertEqual(code, 0, out)
        self.assertIn(["helm", "upgrade"], [a[:2] for a in writes(runner)])

    def test_try_failed_later_revision_refuses(self):
        r = base_responses()
        r[("helm", "status")] = status("failed", 3)
        code, runner, out = self.run_cli(SAP, r)
        self.assertEqual(code, 1)
        self.assertEqual(writes(runner), [])

    def test_pending_release_refuses_with_hint(self):
        r = base_responses()
        r[("helm", "status")] = status("pending-install", 1)
        code, runner, out = self.run_cli(SAP, r)
        self.assertEqual(code, 1)
        self.assertIn("pending-install", out)
        self.assertIn("helm rollback", out)
        self.assertEqual(writes(runner), [])

    def test_interrupt_during_helm_names_the_release_state(self):
        r = base_responses()
        r[("helm", "upgrade")] = KeyboardInterrupt()
        code, runner, out = self.run_cli(SAP, r)
        self.assertEqual(code, 130)
        self.assertIn("helm status ods -n openshell-system", out)
        self.assertNotIn("nothing changed", out)
        self.assertNotIn("Traceback", out)

    def test_interrupt_before_writes_changes_nothing(self):
        self.deployments.side_effect = KeyboardInterrupt()
        code, runner, out = self.run_cli(SAP)
        self.assertEqual(code, 130)
        self.assertIn("aborted, nothing changed", out)
        self.assertEqual(writes(runner), [])

    def test_eof_during_questions_changes_nothing(self):
        lines = iter(["y", ""])

        def read(prompt=""):
            try:
                return next(lines)
            except StopIteration:
                raise EOFError
        code, runner, out = self.run_cli(None, input_fn=read)
        self.assertEqual(code, 130)
        self.assertIn("aborted, nothing changed", out)
        self.assertEqual(writes(runner), [])
        self.assertFalse(os.path.exists("openshell-kyma"))

    def test_answers_context_mismatch_refuses(self):
        code, runner, out = self.run_cli(dict(SAP, context="shoot--kyma--c-" + "1" * 7))
        self.assertEqual(code, 2)
        self.assertIn("answers file is for context …c-11…, current is …c-00…", out)
        self.assertEqual(writes(runner), [])

    def test_answers_without_context_refuses(self):
        answers = dict(SAP)
        del answers["context"]
        code, runner, out = self.run_cli(answers)
        self.assertEqual(code, 1)
        self.assertIn("answers file lacks 'context'", out)

    def test_no_secret_in_any_output_or_file(self):
        outputs = []
        for answers in (SAP, {"context": CONTEXT, "model_source": "anthropic",
                              "anthropic_key_file": "anthropic.key", "action": "install"}):
            code, runner, out = self.run_cli(answers)
            self.assertEqual(code, 0, out)
            outputs.append(out)
            outputs += [" ".join(argv) for argv, _ in runner.calls]
        for path in self.files():
            with open(path) as f:
                outputs.append(f.read())
        blob = "\n".join(outputs)
        self.assertNotIn(CS, blob)
        self.assertNotIn(KEY, blob)
        self.assertNotIn("c-0000000", blob.replace("c-0000000.kyma", ""))  # only masked on screen


class TeamTests(FlowTestCase):
    def team_responses(self, sandboxes=()):
        live = values.stage_a(dict(SAP, namespace="openshell-system", disable_telemetry=True,
                                   _deployments=DEPLOYMENTS), "ods")
        r = base_responses()
        r[("helm", "get", "values")] = CommandResult(0, json.dumps(live), "")
        r[("helm", "status")] = status("deployed", 1)
        r[("kubectl", "get", "gateways.networking.istio.io")] = CommandResult(0, json.dumps(
            {"spec": {"servers": [{"hosts": ["*." + DOMAIN]}]}}), "")
        r[("kubectl", "get", "authorizationpolicies.security.istio.io")] = CommandResult(
            0, json.dumps({"items": []}), "")
        r[("kubectl", "get", "sandboxes.agents.x-k8s.io")] = CommandResult(0, json.dumps(
            {"items": [{"metadata": {"name": n}} for n in sandboxes]}), "")
        return r, live

    def test_team_pending_release_refuses(self):
        r, _ = self.team_responses()
        r[("helm", "status")] = status("pending-upgrade", 2)
        code, runner, out = self.run_cli(TEAM, r, argv=["--stage", "team"])
        self.assertEqual(code, 1)
        self.assertIn("helm rollback", out)
        self.assertEqual(writes(runner), [])

    def test_team_stage_without_release_refuses(self):
        code, runner, out = self.run_cli(TEAM, argv=["--stage", "team"])
        self.assertEqual(code, 1)
        self.assertIn("no release ods in openshell-system; run the try stage first", out)
        self.assertEqual(writes(runner), [])

    def test_team_warns_and_requires_recreate_ok(self):
        r, _ = self.team_responses(sandboxes=["s1", "s2"])
        code, runner, out = self.run_cli(TEAM, r, argv=["--stage", "team"])
        self.assertEqual(code, 1)
        self.assertIn("must be recreated: s1, s2", out)
        self.assertIn("answers file lacks 'recreate_ok'", out)
        self.assertEqual(writes(runner), [])
        code, runner, out = self.run_cli(dict(TEAM, recreate_ok=False), r, argv=["--stage", "team"])
        self.assertEqual(code, 130)
        code, runner, out = self.run_cli(dict(TEAM, recreate_ok=True), r, argv=["--stage", "team"])
        self.assertEqual(code, 0, out)

    def test_team_values_and_next_steps_groups_mode(self):
        r, live = self.team_responses()
        code, runner, out = self.run_cli(TEAM, r, argv=["--stage", "team"])
        self.assertEqual(code, 0, out)
        self.assertEqual([a[:2] for a in writes(runner)], [["helm", "upgrade"]])
        with open("openshell-kyma/ods-values.yaml") as f:
            written = f.read()
        answers = dict(TEAM, admin_group="openshell-admin", user_group="openshell-user",
                       host="", allowed_cidrs=[], domain=DOMAIN, policy_action="DENY")
        self.assertEqual(written, values.to_yaml(values.stage_b(live, answers)))
        with open("openshell-kyma/ods-next-steps.txt") as f:
            text = f.read()
        self.assertIn("openshell gateway add https://openshell.%s --name ods "
                      "--oidc-issuer https://my-tenant.accounts.ondemand.com "
                      "--oidc-client-id client-id-1 --oidc-audience client-id-1" % DOMAIN, text)
        self.assertIn("workspace member add --workspace default --subject '<their IAS user ID>' --role user", text)
        self.assertIn("openshell-user", text)
        self.assertNotIn(DOMAIN, out)
        self.assertIn("openshell.c-00….kyma.ondemand.com", out)

    def test_team_host_label(self):
        r, _ = self.team_responses()
        code, runner, out = self.run_cli(dict(TEAM, host="team", roles="auth-only"), r,
                                         argv=["--stage", "team"])
        self.assertEqual(code, 0, out)
        with open("openshell-kyma/ods-next-steps.txt") as f:
            text = f.read()
        self.assertIn("https://team.%s" % DOMAIN, text)
        self.assertNotIn("workspace member add", text)
        self.assertIn("every IAS user becomes an admin", out)


class CliHintTests(unittest.TestCase):
    def hint(self, result, system, machine):
        runner = FakeRunner({("openshell",): result}, out=io.StringIO())
        return flows.cli_hint(runner, "v0.1.10", system=system, machine=machine)

    def test_cli_hint_matching_version_is_none(self):
        self.assertIsNone(self.hint(CommandResult(0, "openshell 0.1.10\n", ""), "Darwin", "arm64"))

    def test_cli_hint_missing_on_mac_arm(self):
        from openshell_kyma_setup.errors import SetupError
        hint = self.hint(SetupError("openshell not found on PATH"), "Darwin", "arm64")
        self.assertIn("install the matching CLI (not found, need v0.1.10):", hint)
        self.assertIn('curl -fsSL "https://github.com/ai-openshell/openshell/releases/download/'
                      'v0.1.10/openshell-aarch64-apple-darwin.tar.gz" | tar -xz -C /usr/local/bin', hint)

    def test_cli_hint_linux_aarch64(self):
        hint = self.hint(CommandResult(0, "openshell 0.1.9\n", ""), "Linux", "aarch64")
        self.assertIn("(openshell 0.1.9, need v0.1.10)", hint)
        self.assertIn("openshell-aarch64-unknown-linux-musl.tar.gz", hint)
        self.assertIn("openshell-x86_64-unknown-linux-musl.tar.gz",
                      self.hint(CommandResult(127, "", ""), "Linux", "x86_64"))

    def test_cli_hint_windows_points_to_wsl2(self):
        hint = self.hint(CommandResult(127, "", ""), "Windows", "AMD64")
        self.assertIn("no prebuilt CLI for Windows/AMD64; on Windows use WSL2 (docs/install-cli.md)", hint)


if __name__ == "__main__":
    unittest.main()

import io
import sys
import unittest

from openshell_kyma_setup.errors import SetupError
from openshell_kyma_setup.runner import CommandResult, FakeRunner, Runner


class RunnerTests(unittest.TestCase):
    def test_run_prints_masked_command(self):
        out = io.StringIO()
        result = Runner(out=out).run([sys.executable, "-c", "print('ok')", "c-0000000"])
        self.assertIn("$ ", out.getvalue())
        self.assertIn("c-00…", out.getvalue())
        self.assertNotIn("c-0000000", out.getvalue())
        self.assertEqual(result.stdout, "ok\n")
        self.assertEqual(result.code, 0)

    def test_run_never_prints_stdin(self):
        out = io.StringIO()
        Runner(out=out).run([sys.executable, "-c", "import sys; sys.stdin.read()"],
                            stdin=b"secret-value")
        self.assertNotIn("secret-value", out.getvalue())

    def test_run_quiet_prints_nothing(self):
        out = io.StringIO()
        Runner(out=out).run([sys.executable, "-c", "pass"], show=False)
        self.assertEqual(out.getvalue(), "")

    def test_run_failure_raises_with_masked_stderr(self):
        code = "import sys; sys.stderr.write('boom c-0000000\\n'); sys.exit(3)"
        with self.assertRaises(SetupError) as ctx:
            Runner(out=io.StringIO()).run([sys.executable, "-c", code])
        self.assertIn("failed", str(ctx.exception))
        self.assertIn("boom c-00…", str(ctx.exception))
        self.assertNotIn("c-0000000", str(ctx.exception))

    def test_run_failure_without_check_returns_code(self):
        result = Runner(out=io.StringIO()).run([sys.executable, "-c", "raise SystemExit(4)"],
                                               check=False)
        self.assertEqual(result.code, 4)

    def test_missing_binary(self):
        with self.assertRaises(SetupError) as ctx:
            Runner(out=io.StringIO()).run(["no-such-binary-for-setup-tests", "x"])
        self.assertEqual(str(ctx.exception), "no-such-binary-for-setup-tests not found on PATH")

    def test_fake_runner_prefix_match_and_records(self):
        out = io.StringIO()
        fake = FakeRunner({("kubectl", "get"): CommandResult(0, "got", "")}, out=out)
        result = fake.run(["kubectl", "get", "ns"], stdin=b"x")
        self.assertEqual(result.stdout, "got")
        self.assertEqual(fake.calls, [(["kubectl", "get", "ns"], b"x")])
        self.assertIn("$ kubectl get ns", out.getvalue())
        with self.assertRaises(AssertionError):
            fake.run(["helm", "list"])

    def test_fake_runner_failure_honours_check(self):
        fake = FakeRunner({("helm",): CommandResult(1, "", "Error: nope")}, out=io.StringIO())
        with self.assertRaises(SetupError):
            fake.run(["helm", "list"])
        self.assertEqual(fake.run(["helm", "list"], check=False).code, 1)

    def test_fake_runner_can_simulate_missing_binary(self):
        fake = FakeRunner({("helm",): SetupError("helm not found on PATH")}, out=io.StringIO())
        with self.assertRaises(SetupError):
            fake.run(["helm", "version"])


if __name__ == "__main__":
    unittest.main()

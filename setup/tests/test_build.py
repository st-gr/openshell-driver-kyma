import hashlib
import os
import subprocess
import sys
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
BUILD = os.path.join(HERE, "..", "build_pyz.py")


class BuildTests(unittest.TestCase):
    def test_build_runs_and_reports_version(self):
        out_dir = tempfile.mkdtemp()
        out = os.path.join(out_dir, "openshell-kyma-setup.pyz")
        subprocess.run([sys.executable, BUILD, "--version", "9.9.9", "--upstream-version", "v0.0.0",
                        "--out", out], check=True, stdout=subprocess.PIPE)
        # Run from an unrelated directory so nothing from the checkout is importable.
        proc = subprocess.run([sys.executable, out, "--version"], cwd=out_dir,
                              stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        self.assertEqual(proc.returncode, 0, proc.stderr.decode())
        self.assertEqual(proc.stdout.decode().strip(), "openshell-kyma-setup 9.9.9 (OpenShell v0.0.0)")
        with open(out, "rb") as f:
            digest = hashlib.sha256(f.read()).hexdigest()
        with open(out + ".sha256") as f:
            self.assertEqual(f.read(), "%s  openshell-kyma-setup.pyz\n" % digest)

    def test_build_leaves_no_tests_or_bytecode(self):
        import zipfile
        out = os.path.join(tempfile.mkdtemp(), "x.pyz")
        subprocess.run([sys.executable, BUILD, "--version", "1.0.0", "--upstream-version", "v0.1.0",
                        "--out", out], check=True, stdout=subprocess.PIPE)
        names = zipfile.ZipFile(out).namelist()
        self.assertIn("openshell_kyma_setup/_build.py", names)
        self.assertIn("__main__.py", names)
        self.assertFalse([n for n in names if n.endswith(".pyc") or "tests" in n], names)


class IgnoreTests(unittest.TestCase):
    @unittest.skipUnless(__import__("shutil").which("git"), "git not on PATH")
    def test_output_dir_is_git_ignored(self):
        root = os.path.join(HERE, "..", "..")
        if not os.path.isdir(os.path.join(root, ".git")) and not os.path.isfile(os.path.join(root, ".git")):
            self.skipTest("not a git checkout")
        for path in ("setup/openshell-kyma/ods-values.yaml", "openshell-kyma/ods-next-steps.txt"):
            proc = subprocess.run(["git", "check-ignore", "-q", path], cwd=root)
            self.assertEqual(proc.returncode, 0, path)


if __name__ == "__main__":
    unittest.main()

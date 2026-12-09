import io
import os
import sys
import types
import unittest
from contextlib import redirect_stdout

from openshell_kyma_setup import cli, release

REPO = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
CHART = os.path.join(REPO, "deploy", "helm", "openshell-driver-kyma")


def _expected():
    with open(os.path.join(CHART, "Chart.yaml")) as f:
        chart = [l.split(":", 1)[1].strip() for l in f if l.startswith("version:")][0]
    with open(os.path.join(CHART, "values.yaml")) as f:
        text = f.read()
    block = text.split("\nupstream:", 1)[1]
    upstream = block.split("version:", 1)[1].split("\n", 1)[0].strip()
    return chart, upstream


class ReleaseInfoTests(unittest.TestCase):
    def test_release_info_from_checkout(self):
        self.assertEqual(tuple(release.release_info()), _expected())

    def test_release_info_prefers_build_stamp(self):
        stamp = types.ModuleType("openshell_kyma_setup._build")
        stamp.CHART_VERSION = "9.9.9"
        stamp.UPSTREAM_VERSION = "v0.0.0"
        sys.modules["openshell_kyma_setup._build"] = stamp
        try:
            self.assertEqual(release.release_info(), ("9.9.9", "v0.0.0"))
        finally:
            del sys.modules["openshell_kyma_setup._build"]

    def test_cli_version(self):
        chart, upstream = _expected()
        out = io.StringIO()
        with redirect_stdout(out):
            code = cli.main(["--version"])
        self.assertEqual(code, 0)
        self.assertEqual(out.getvalue().strip(),
                         "openshell-kyma-setup %s (OpenShell %s)" % (chart, upstream))


if __name__ == "__main__":
    unittest.main()

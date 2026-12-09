"""Which chart and OpenShell release this script belongs to."""

import importlib
import os
import re
from collections import namedtuple

from openshell_kyma_setup.errors import SetupError

ReleaseInfo = namedtuple("ReleaseInfo", "chart_version upstream_version")

CHART_REF = "oci://ghcr.io/st-gr/charts/openshell-driver-kyma"

_CHART_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)),
                          "..", "..", "deploy", "helm", "openshell-driver-kyma")


def _from_checkout():
    try:
        with open(os.path.join(_CHART_DIR, "Chart.yaml")) as f:
            chart = re.search(r"^version:\s*(\S+)", f.read(), re.M)
        with open(os.path.join(_CHART_DIR, "values.yaml")) as f:
            upstream = re.search(r"^upstream:\s*\n\s+version:\s*(\S+)", f.read(), re.M)
    except OSError:
        return None
    if not chart or not upstream:
        return None
    return ReleaseInfo(chart.group(1).strip("\"'"), upstream.group(1).strip("\"'"))


def release_info():
    """The chart version (also the script's) and the OpenShell release it deploys."""
    try:
        stamp = importlib.import_module("openshell_kyma_setup._build")
    except ImportError:
        stamp = None
    if stamp is not None:
        return ReleaseInfo(stamp.CHART_VERSION, stamp.UPSTREAM_VERSION)
    info = _from_checkout()
    if info is None:
        raise SetupError("cannot tell which chart version this script belongs to")
    return info

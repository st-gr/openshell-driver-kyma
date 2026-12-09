"""Command line entry point."""

import argparse
import sys

from openshell_kyma_setup.release import release_info


def main(argv=None):
    parser = argparse.ArgumentParser(prog="openshell-kyma-setup")
    parser.add_argument("--version", action="store_true", help="print the version and exit")
    args = parser.parse_args(argv)
    if args.version:
        info = release_info()
        print("openshell-kyma-setup %s (OpenShell %s)" % (info.chart_version, info.upstream_version))
        return 0
    return 0


if __name__ == "__main__":
    sys.exit(main())

"""Build the single-file setup script (a zipapp) and its SHA-256 file.

    python3 setup/build_pyz.py --version 0.16.0 --upstream-version v0.1.10 \
        --out dist/openshell-kyma-setup.pyz
"""

import argparse
import hashlib
import os
import shutil
import tempfile
import zipapp

PACKAGE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "openshell_kyma_setup")


def build(version, upstream_version, out_path):
    """Write out_path and out_path.sha256; return the hex digest."""
    with tempfile.TemporaryDirectory() as tmp:
        target = os.path.join(tmp, "openshell_kyma_setup")
        shutil.copytree(PACKAGE, target, ignore=shutil.ignore_patterns("__pycache__", "*.pyc"))
        with open(os.path.join(target, "_build.py"), "w") as f:
            f.write("CHART_VERSION = %r\nUPSTREAM_VERSION = %r\n" % (version, upstream_version))
        parent = os.path.dirname(os.path.abspath(out_path))
        os.makedirs(parent, exist_ok=True)
        zipapp.create_archive(tmp, out_path, interpreter="/usr/bin/env python3",
                              main="openshell_kyma_setup.cli:main_entry")
    with open(out_path, "rb") as f:
        digest = hashlib.sha256(f.read()).hexdigest()
    with open(out_path + ".sha256", "w") as f:
        f.write("%s  %s\n" % (digest, os.path.basename(out_path)))
    return digest


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--version", required=True)
    parser.add_argument("--upstream-version", required=True)
    parser.add_argument("--out", required=True)
    args = parser.parse_args()
    print(build(args.version, args.upstream_version, args.out))


if __name__ == "__main__":
    main()

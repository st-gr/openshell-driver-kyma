"""Command line entry point."""

import argparse
import json
import os
import sys

from openshell_kyma_setup import flows
from openshell_kyma_setup.errors import Aborted, ContextMismatch, SetupError
from openshell_kyma_setup.prompts import AnswersPrompter, Prompter
from openshell_kyma_setup.release import release_info
from openshell_kyma_setup.runner import Runner


def _parser():
    p = argparse.ArgumentParser(
        prog="openshell-kyma-setup",
        description="Install OpenShell on SAP BTP, Kyma runtime: first to try it "
                    "(port-forward), then to open it to your team (IAS, ingress).")
    p.add_argument("--stage", choices=("try", "team"), default="try",
                   help="try: first install; team: add IAS login and a public ingress")
    p.add_argument("--answers", metavar="FILE", help="answer every question from a JSON file")
    p.add_argument("--render", metavar="DIR", help="render the chart into DIR instead of installing")
    p.add_argument("--namespace", help="namespace (default openshell-system)")
    p.add_argument("--release", help="Helm release name (default ods)")
    p.add_argument("--version", action="store_true", help="print the version and exit")
    return p


def _load_answers(path):
    try:
        with open(path, encoding="utf-8") as f:
            data = json.load(f)
    except (OSError, ValueError):
        raise SetupError("cannot read answers file %s" % os.path.basename(path)) from None
    if not isinstance(data, dict):
        raise SetupError("answers file %s must hold a JSON object" % os.path.basename(path))
    return data


def main(argv=None, runner=None, input_fn=None, out=None, err=None):
    out = out or sys.stdout
    err = err or sys.stderr
    args = _parser().parse_args(argv)
    answers = {}
    try:
        info = release_info()
        if args.version:
            print("openshell-kyma-setup %s (OpenShell %s)" % (info.chart_version, info.upstream_version),
                  file=out)
            return 0
        answers = _load_answers(args.answers) if args.answers else {}
        for key in ("namespace", "release"):
            if getattr(args, key):
                answers[key] = getattr(args, key)
        if args.render:
            answers["action"] = "render"
            answers["render_dir"] = args.render
        runner = runner or Runner(out=out)
        if args.answers:
            prompter = AnswersPrompter(answers, out=out)
        else:
            prompter = Prompter(input_fn=input_fn or input, out=out)
        run = flows.run_team if args.stage == "team" else flows.run_try
        return run(runner, prompter, info, out, answers)
    except KeyboardInterrupt:
        if runner is not None and runner.changed:
            release = answers.get("release", "ods")
            ns = answers.get("namespace", "openshell-system")
            print("\ninterrupted after changes to the cluster; check the release with "
                  "`helm status %s -n %s` before running this again" % (release, ns), file=err)
        else:
            print("\naborted, nothing changed", file=err)
        return 130
    except ContextMismatch as e:
        print(str(e), file=err)
        return 2
    except Aborted as e:
        print(str(e), file=err)
        return 130
    except SetupError as e:
        print(str(e), file=err)
        return 1


def main_entry():
    sys.exit(main())


if __name__ == "__main__":
    main_entry()

"""The try stage (A: port-forward, no login) and the team stage (B: IAS and ingress)."""

import os
import secrets

from openshell_kyma_setup import actions, cluster, preflight, values
from openshell_kyma_setup.errors import Aborted, ContextMismatch, SetupError
from openshell_kyma_setup.mask import mask, mask_context
from openshell_kyma_setup.nextsteps import cli_hint, free_local_port, next_steps_team, next_steps_try  # noqa: F401
from openshell_kyma_setup.prompts import AnswersPrompter, ask_all, review
from openshell_kyma_setup.questions import team_questions, try_questions  # noqa: F401

OUT_DIR = "openshell-kyma"
PRIVILEGED = "pod-security.kubernetes.io/enforce"


def _say(out, text=""):
    print(text, file=out, flush=True)


def _start(runner, prompter, answers, questions_for):
    """Preflight, the context check, then namespace and release."""
    expected = answers.get("context")
    if isinstance(prompter, AnswersPrompter) and expected is None:
        raise SetupError("answers file lacks 'context'")
    context = preflight.check(runner)
    if expected is not None:
        if expected != context:
            raise ContextMismatch("answers file is for context %s, current is %s"
                                  % (mask_context(expected), mask_context(context)))
        answers["context_ok"] = True
    answers["context"] = context
    ask_all(prompter, lambda a: questions_for(a)[:3], answers)
    _require(answers, "context_ok")


def _require(answers, key):
    if answers.get(key) is False:
        raise Aborted("aborted, nothing changed")


def _paths(answers):
    release = answers["release"]
    return (os.path.join(OUT_DIR, "%s-values.yaml" % release),
            os.path.join(OUT_DIR, "%s-next-steps.txt" % release))


def _read_secret(path):
    with open(path, "rb") as f:
        data = f.read()
    if not data.strip():
        raise SetupError("%s is empty" % os.path.basename(path))
    return data


def _try_secrets(answers, release):
    """Secret name -> {key: bytes}. Files are read only now, right before use."""
    if answers["model_source"] == "sap-ai-core":
        return {"%s-sap-aicore-key" % release: {"service-key.json": _read_secret(answers["service_key_file"])},
                "%s-anthropic-placeholder" % release: {"api-key": secrets.token_urlsafe(32).encode()}}
    return {"%s-anthropic-key" % release: {"api-key": _read_secret(answers["anthropic_key_file"]).strip()}}


def _secret_names(answers):
    if answers["model_source"] == "sap-ai-core":
        return ["%s-sap-aicore-key" % answers["release"], "%s-anthropic-placeholder" % answers["release"]]
    return ["%s-anthropic-key" % answers["release"]]


def _stuck(state, answers, out):
    """True (and how to resolve it) when an interrupted helm run left the release pending."""
    if not state or not state[0].startswith("pending"):
        return False
    release, ns = answers["release"], answers["namespace"]
    _say(out, "release %s is %s: an earlier helm run was interrupted. Look at "
              "`helm history %s -n %s`, then `helm rollback %s -n %s` (or, for a first "
              "install, `helm uninstall %s -n %s`), and run this again."
         % (release, state[0], release, ns, release, ns, release, ns))
    return True


def _release_blocks_try(runner, answers, out):
    """True when the try stage must stop (reason printed). A failed first install may run again."""
    state = cluster.release_status(runner, answers["namespace"], answers["release"])
    if state is None:
        return False
    if _stuck(state, answers, out):
        return True
    if state == ("failed", 1):
        _say(out, "release %s failed on its first install; installing it again" % answers["release"])
        return False
    _say(out, "release %s exists; run with --stage team to open it to your team, "
              "or choose another release name" % answers["release"])
    return True


def _try_plan(runner, has_controller, namespaces, chart_version):
    def footer(answers):
        ns = answers["namespace"]
        values_path, _ = _paths(answers)
        if answers["action"] == "render":
            return ("\nThis will write %s and render the chart into %s.\n"
                    "Nothing in the cluster changes." % (values_path, answers["render_dir"]))
        if ns not in namespaces:
            namespaces[ns] = cluster.namespace_state(runner, ns)
        lines = ["", "This will:"]
        if not has_controller:
            lines.append("  - install the agent-sandbox controller v0.5.2 (cluster-scoped: "
                         "its CRDs and agent-sandbox-system)")
        labels = namespaces[ns]
        if labels is None:
            lines.append("  - create namespace %s (Pod Security: privileged)" % ns)
        elif labels.get(PRIVILEGED) != "privileged":
            lines.append("  - use namespace %s as it is; it is not labelled Pod Security privileged, "
                         "which the chart's provider hook needs" % ns)
        lines.append("  - create or update the Secrets %s in %s" % (", ".join(_secret_names(answers)), ns))
        lines.append("  - write %s" % values_path)
        lines.append("  - helm upgrade --install %s (chart %s)" % (answers["release"], chart_version))
        return "\n".join(lines)
    return footer


def _finish(out, runner, info, steps_path, text):
    actions.write_private(steps_path, text)
    _say(out)
    _say(out, mask(text))
    _say(out, "full commands: %s" % steps_path)
    hint = cli_hint(runner, info.upstream_version)
    if hint:
        _say(out, hint)


def run_try(runner, prompter, info, out, answers=None):
    answers = {} if answers is None else answers
    _start(runner, prompter, answers, try_questions)
    if _release_blocks_try(runner, answers, out):
        return 1
    has_controller = cluster.agent_sandbox_installed(runner)
    ask_all(prompter, try_questions, answers)
    review(prompter, try_questions, answers, out,
           footer=_try_plan(runner, has_controller, {}, info.chart_version))
    _require(answers, "context_ok")
    if _release_blocks_try(runner, answers, out):
        return 1
    release, ns = answers["release"], answers["namespace"]
    data = values.stage_a(answers, release)
    values_path, steps_path = _paths(answers)
    if answers["action"] == "render":
        actions.write_values(values_path, data)
        written = actions.render(runner, release, ns, values_path, info.chart_version,
                                 answers["render_dir"], needs_secrets=_secret_names(answers))
        _say(out, "Rendered %d files into %s; nothing in the cluster changed. README.txt has "
                  "the install command." % (len(written), answers["render_dir"]))
        return 0
    to_apply = _try_secrets(answers, release)
    if not has_controller:
        _say(out, "Installing the agent-sandbox controller v0.5.2 (cluster-scoped).")
        actions.install_agent_sandbox(runner)
    labels = cluster.namespace_state(runner, ns)
    if labels is None:
        actions.ensure_namespace(runner, ns)
    elif labels.get(PRIVILEGED) != "privileged":
        _say(out, "warning: namespace %s is not labelled Pod Security privileged; if the "
                  "provider hook is refused, label it privileged" % ns)
    for name, data_ in to_apply.items():
        actions.apply_secret(runner, ns, name, data_)
    actions.write_values(values_path, data)
    actions.helm_install(runner, release, ns, values_path, info.chart_version)
    text = next_steps_try(release, ns, "%s-anthropic" % release, values.fullname(release),
                          local_port=free_local_port())
    _finish(out, runner, info, steps_path, text)
    return 0


def _team_url(data, domain):
    return "https://" + (data["gatewayIngress"].get("host") or "openshell." + domain)


def run_team(runner, prompter, info, out, answers=None):
    answers = {} if answers is None else answers
    _start(runner, prompter, answers, team_questions)
    release, ns = answers["release"], answers["namespace"]
    if _stuck(cluster.release_status(runner, ns, release), answers, out):
        return 1
    live = cluster.release_values(runner, ns, release)
    if live is None:
        _say(out, "no release %s in %s; run the try stage first" % (release, ns))
        return 1
    answers.setdefault("domain", cluster.kyma_domain(runner))
    answers.setdefault("policy_action", cluster.ingress_policy_action(runner, release))
    names = cluster.sandbox_names(runner, live.get("namespace") or ns)
    if names:
        answers["sandboxes"] = names
        _say(out, "these sandboxes stop working after the upgrade and must be recreated: %s"
             % ", ".join(names))
    ask_all(prompter, team_questions, answers)
    _require(answers, "recreate_ok")

    def footer(a):
        lines = ["", "This will write %s and %s %s:" % (
            _paths(a)[0], "render" if a["action"] == "render" else "upgrade", a["release"]),
            "  - TLS at the gateway, IAS login, ingress policy mode %s" % a["policy_action"]]
        if a["roles"] == "auth-only":
            lines.append("  - every IAS user who can log in becomes an OpenShell admin")
        return "\n".join(lines)
    review(prompter, team_questions, answers, out, footer=footer)
    _require(answers, "context_ok")
    _require(answers, "recreate_ok")
    release, ns = answers["release"], answers["namespace"]
    live = cluster.release_values(runner, ns, release)
    if live is None:
        _say(out, "no release %s in %s; run the try stage first" % (release, ns))
        return 1
    data = values.stage_b(live, answers)
    values_path, steps_path = _paths(answers)
    actions.write_values(values_path, data)
    if answers["action"] == "render":
        written = actions.render(runner, release, ns, values_path, info.chart_version,
                                 answers["render_dir"])
        _say(out, "Rendered %d files into %s; nothing in the cluster changed. README.txt has "
                  "the install command." % (len(written), answers["render_dir"]))
        return 0
    actions.helm_install(runner, release, ns, values_path, info.chart_version)
    provider = live["inferenceProvider"].get("name") or "%s-%s" % (
        release, live["inferenceProvider"].get("type") or "anthropic")
    text = next_steps_team(release, _team_url(data, answers["domain"]), answers["ias_issuer"],
                           answers["ias_client_id"], provider, answers["roles"] == "groups",
                           answers.get("user_group", ""))
    _finish(out, runner, info, steps_path, text)
    return 0

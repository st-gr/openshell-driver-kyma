---
title: Try it in 15 minutes
description: Install OpenShell on your Kyma cluster with the setup script and run Claude Code in a sandbox, reached through a port-forward.
---

# Try it in 15 minutes

The setup script installs the chart on your Kyma cluster for you alone: you reach
the gateway through `kubectl port-forward`, with no login. Claude Code then runs
in a sandbox on the Claude models of your SAP AI Core service key, or on an
Anthropic API key. When it works, [open it to your team](./open-to-your-team.md)
by running the script again.

## What you need

- A Kyma cluster in your SAP BTP subaccount, and a kubeconfig for it with
  cluster-admin rights. `kubectl get ns` must succeed.
- `kubectl`, `helm` 3.12 or later, and `python3` 3.9 or later (macOS ships one
  with the Command Line Tools). The script checks for all three and says what is
  missing; it installs none of them.
- The `openshell` CLI, the release the chart deploys: [Install the CLI](./install-cli.md).
  The script tells you at the end if yours is missing or another release.
- For SAP AI Core: a service key file of your SAP AI Core instance, with at least
  one running Anthropic (Claude) deployment in a resource group. For Anthropic:
  a file that holds your API key.

On Windows, do everything inside WSL2; it is the Linux path.

## Get the script

```bash
curl -fsSLO https://github.com/st-gr/openshell-driver-kyma/releases/latest/download/openshell-kyma-setup.pyz
curl -fsSLO https://github.com/st-gr/openshell-driver-kyma/releases/latest/download/openshell-kyma-setup.pyz.sha256
sha256sum -c openshell-kyma-setup.pyz.sha256    # macOS: shasum -a 256 -c openshell-kyma-setup.pyz.sha256
```

The script and the chart share a version number: the script installs the chart
release it was published with.

## Run it

Point `kubectl` at your Kyma cluster first (`kubectl config use-context …`), then:

```bash
python3 openshell-kyma-setup.pyz
```

It asks, in this order. Enter takes the default in brackets; a choice is answered
by its number.

1. `Use the cluster of kube context …? [y/N]` It shows the end of your current
   context's name. No is the default, and no stops the script with nothing
   changed.
2. `Namespace [openshell-system]` and `Helm release name [ods]`. If the release
   already exists, the script stops and points you to the team stage.
3. `Model source [1]`, from `1) SAP AI Core (service key)` and `2) Anthropic API key`.
   - SAP AI Core: `SAP AI Core service key file`, `SAP AI Core resource group [default]`,
     then `Models (the first is the default)`. The script lists the running
     Anthropic deployments it finds with your key, calling SAP AI Core from your
     machine, and preselects the newest Opus. Pick one or more numbers, separated
     by commas; the first becomes the sandboxes' default model.
   - Anthropic: `File holding the Anthropic API key` and `Model id [claude-opus-4-7]`.

   A file path may start with `~`.
4. `Disable Claude telemetry [Y/n]`: sandboxes get
   `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1`.
5. `Next [1]`, from `1) Install now` and `2) Render for review (installs nothing)`;
   a render then asks `Render into folder [openshell-kyma/render]` (see
   [Review what gets deployed](./review-before-deploy.md)).

A review screen then lists every answer and what will happen. Type a number to
change that answer, Enter to go ahead, or `q` to quit with nothing changed.

## What it does

Every command it runs is printed before it runs. In order:

- installs the agent-sandbox controller v0.5.2 if the cluster lacks it
  (cluster-wide: its CRDs and the `agent-sandbox-system` namespace; the manifest's
  checksum is verified first);
- creates the namespace with the Pod Security level `privileged` if it does not
  exist. An existing namespace is used as it is; the script warns if it is not
  labelled `privileged`, which the chart's provider hook needs;
- stores your key in the namespace as a Secret, through a server-side
  `kubectl apply` on standard input, so the key is never in a file the script writes or in a command
  line: `<release>-sap-aicore-key` (plus a generated `<release>-anthropic-placeholder`)
  for SAP AI Core, or `<release>-anthropic-key`;
- writes the Helm values to `openshell-kyma/<release>-values.yaml` in the current
  folder, readable only by you (a rerun that changes it keeps the old one as
  `.previous`);
- runs `helm upgrade --install` with the chart from
  `oci://ghcr.io/st-gr/charts/openshell-driver-kyma` and waits up to 10 minutes.

With SAP AI Core, the chart's Bedrock bridge runs in the cluster and turns the
Anthropic calls of Claude Code into calls to your deployments. The gateway keeps
its database on a volume, so providers and sandboxes survive a restart.

## Next steps

The script prints the next steps and saves them in
`openshell-kyma/<release>-next-steps.txt`. With the defaults they are as
below; the local port is `8080` when it is free on your machine, otherwise the
next free one up to `8099`:

```bash
# 1. Forward the gateway to this machine (keep it running):
kubectl -n openshell-system port-forward svc/ods-openshell-driver-kyma 8080:8080

# 2. In a second terminal:
openshell gateway add http://127.0.0.1:8080 --name ods-local
openshell --gateway ods-local sandbox create --name first --provider ods-anthropic --from ghcr.io/st-gr/sandbox-claude:latest --detach
openshell --gateway ods-local sandbox connect first
```

Inside the sandbox, run `claude`. To leave, press Ctrl-D: the sandbox keeps
running, and `sandbox connect first` takes you back in. `exit` would end its
shell for good. The sandbox sees the model and the endpoint,
and a placeholder instead of a key: the sandbox's supervisor puts the provider's
key into the requests on their way out. With an Anthropic API key, that is your
key. With SAP AI Core it is a key the script generated, and your service key
stays with the Bedrock bridge in the cluster, which authenticates the calls to SAP AI
Core. More on what you can do there:
[End-to-end walkthrough](./walkthrough-claude-files.md).

## Run it again, or without questions

- A second run of the try stage stops when the release exists. A first install
  that failed may run again.
- `--namespace` and `--release` answer those two questions from the command line.
- `--answers FILE` answers everything from a JSON file, for repeatable runs. It
  must name the kube context it was written for; the script stops (exit code 2)
  when the current context is another one. A question the file leaves out takes
  its default; one without a default (a key file, the IAS issuer and client id,
  `recreate_ok`) stops the script with `answers file lacks '<key>'`. For example:

  ```json
  {
    "context": "my-kyma-context",
    "model_source": "sap-ai-core",
    "service_key_file": "/home/me/keys/aicore-service-key.json",
    "resource_group": "default"
  }
  ```

  ```bash
  python3 openshell-kyma-setup.pyz --answers my-answers.json
  ```

Exit codes: 0 done, 1 stopped with a reason, 2 the kube context does not match,
130 cancelled (Ctrl-C, `q` on the review screen, or no to the cluster question). If you cancel after the install started, run
`helm status <release> -n <namespace>` to see where it stands.

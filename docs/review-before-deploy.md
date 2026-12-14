---
title: Review what gets deployed
description: Render the chart with the setup script's answers into plain YAML files for review, then install exactly that.
---

# Review what gets deployed

If someone has to approve what lands in the cluster first, let the setup script
render the chart instead of installing it. You answer the same questions; at the
end it writes YAML files for review and changes nothing in the cluster.

Choose **Render for review** at the **Next** question, or give the folder on the
command line:

```bash
python3 openshell-kyma-setup.pyz --render openshell-kyma/render
python3 openshell-kyma-setup.pyz --stage team --render openshell-kyma/render-team
```

The script still talks to the cluster to read what is there (the kube context,
an existing release, the Kyma domain) and, for SAP AI Core, calls SAP AI Core to
list your deployments. It writes nothing to either. It does not create the
namespace or the Secrets either; the review folder's README names the Secrets
that must exist before the install.

## What you get

In the render folder, readable only by you:

- one file per kind of object, numbered in the order Helm renders them:
  `01-networkpolicy.yaml`, `02-serviceaccount.yaml`, `03-secret.yaml`, … Every
  value in a Secret reads
  `REDACTED`;
- `README.txt` with the chart and version, the values file, the Secrets the
  install expects, and the exact `helm upgrade --install` command that installs
  what you reviewed.

Next to it, `openshell-kyma/<release>-values.yaml` holds the values the render
used. It is the one file to keep: the install command reads it.

## Install what you reviewed

Run the command from `README.txt` in the folder you ran the script in: it reads
the values file by a path relative to that folder. For the
try stage, first create the Secrets it names. The simplest way is to run the
script again with the same answers and choose **Install now**: it creates them
and installs the same values.

Do not `kubectl apply` the rendered folder. Helm runs the chart's hook Jobs in
order and keeps generated keys, such as the credential-storage key, across
upgrades; a plain apply does neither. A render also cannot see the key Helm
generated at an earlier install, so its Secret would never be the one installed
anyway.

## What a reviewer looks for

[Configuration](./configuration.md) lists the driver's options, and the chart's
[`values.yaml`](https://github.com/st-gr/openshell-driver-kyma/blob/main/deploy/helm/openshell-driver-kyma/values.yaml)
explains every value. The parts that need rights beyond the release's namespace:

- the agent-sandbox controller (installed by the try stage when missing, not part
  of the render): CRDs and the namespace `agent-sandbox-system`;
- the driver's ClusterRole (`<release>-openshell-driver-kyma-driver-<namespace>`):
  `get` on runtime classes, priority classes and namespaces, `get`, `list` and
  `watch` on nodes, and `create` on token reviews, with which the driver checks
  sandbox bootstrap tokens;
- a second ClusterRole, `<release>-openshell-driver-kyma-crd-check`, used only by
  the install hook that checks the agent-sandbox CRDs exist;
- in the team stage, any `AuthorizationPolicy` objects in `istio-system`. They
  name only this release's hosts, and there are none when the ingress policy
  mode is `DENY` and no source addresses are given.

For the full manual path, values and all, see
[Install without the script](./install-without-script.md).

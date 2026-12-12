---
title: Configuration
description: The driver's options, the Kyma-specific ones and the upstream ones most deployments touch, with their Helm values keys.
---

# Configuration

The driver container takes no command-line arguments: the Helm chart turns
`values.yaml` keys into environment variables (`driver.*` and `namespace`).
The driver accepts every option of upstream's `openshell-driver-kubernetes`
under upstream's own names (long flag and `OPENSHELL_*` variable, as in
`openshell-driver-kyma --help`), and adds four Kyma options that always
start with `--kyma-` / `OPENSHELL_KYMA_`:

| Flag | Values key | Default | Purpose |
|------|------------|---------|---------|
| `--kyma-disable-claude-telemetry` | `driver.disableClaudeTelemetry` | `false` | Adds `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1` to every sandbox. |
| `--kyma-sandbox-env` | `driver.sandboxEnv` | none | `KEY=VALUE` added to every sandbox. Comma-separated, so a value cannot contain a comma; `OPENSHELL_*` keys other than `OPENSHELL_LOG_LEVEL` are rejected. Keys must be letters, digits and `_` and not start with a digit; values must not contain line breaks. |
| `--kyma-workspace-psa-level` | `driver.workspacePsaLevel` | `""` (flag); chart default `restricted` | Pod Security level for namespaces the driver creates in managed mode (`privileged`, `baseline`, `restricted`; empty leaves them unlabelled). |
| `--kyma-health-port` | `driver.healthPort` | `9090` | Port for `/healthz` and `/readyz`. |

The upstream options most deployments touch:

| Values key | Upstream variable | Purpose |
|------------|-------------------|---------|
| `namespace` | `OPENSHELL_SANDBOX_NAMESPACE` | Namespace where Sandbox CRs are created (shared mode) |
| `driver.workspaceMode` | `OPENSHELL_WORKSPACE_MODE` | `shared`, `managed` or `operator` |
| `driver.socket` | `OPENSHELL_COMPUTE_DRIVER_SOCKET` | Unix socket the gateway connects to |
| `driver.gatewayEndpoint` | `OPENSHELL_GRPC_ENDPOINT` | Gateway endpoint that sandboxes dial |
| `driver.supervisorImage` | `OPENSHELL_SUPERVISOR_IMAGE` | Supervisor image, pinned by digest |
| `driver.sandboxRuntimeImage` | `OPENSHELL_SANDBOX_RUNTIME_IMAGE` | Sandbox runtime image, pinned by digest |
| `driver.allowDriverConfig` | `OPENSHELL_DRIVER_ADMISSION_CONFIG_JSON` | Whether callers may pass `driver_config`; `false` by default, as upstream's (also rendered into the gateway's config) |
| `driver.resourceAdmission.{enabled,requiredLabels}` | `OPENSHELL_DRIVER_ADMISSION_CONFIG_JSON` | Approval labels an attached PVC must carry; upstream's built-in labels by default (also rendered into the gateway's config) |
| `driver.logLevel` | `OPENSHELL_LOG_LEVEL` | Log level |

Every other option is a `driver.*` key in `values.yaml`, named after the
upstream option. The driver's health port serves only `/healthz` and
`/readyz`; upstream traces over OTLP (`driver.otlpEndpoint`).

The chart's [`values.yaml`](https://github.com/st-gr/openshell-driver-kyma/blob/main/deploy/helm/openshell-driver-kyma/values.yaml)
documents every key, the gateway, ingress, certificate and credential settings
included.

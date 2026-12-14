---
title: What this is
description: A compute driver and Helm chart that run OpenShell agent sandboxes on SAP BTP Kyma, and the two ways to use it.
---

# What this is

`openshell-driver-kyma` runs [OpenShell](https://github.com/ai-openshell/openshell)
agent sandboxes on **SAP BTP Kyma** clusters. OpenShell runs AI agents, such as
Claude Code, inside locked-down sandboxes: the platform holds the credentials and
enforces network policy, and the agent inside sees neither.

The driver runs upstream OpenShell's Kubernetes driver
(`openshell-driver-kubernetes`) unchanged, so every `ComputeDriver` RPC, the
sandbox lifecycle and the isolation are upstream's. It adds only request
enrichment (the Istio opt-out and Kagenti labels, plus configured sandbox
environment) and Pod Security labels on managed-mode workspace namespaces. It is
wire-compatible with the upstream OpenShell gateway, which runs in the same pod.

![The gateway pod: openshell-gateway and openshell-driver-kyma talk ComputeDriver gRPC over a Unix domain socket; the driver runs upstream openshell-driver-kubernetes for every RPC and adds a thin Kyma layer](./diagrams/architecture-light.svg#gh-light-mode-only)
![The gateway pod: openshell-gateway and openshell-driver-kyma talk ComputeDriver gRPC over a Unix domain socket; the driver runs upstream openshell-driver-kubernetes for every RPC and adds a thin Kyma layer](./diagrams/architecture-dark.svg#gh-dark-mode-only)

## The whole path

![The whole path: the openshell CLI reaches the gateway pod through a port-forward (stage A) or the Kyma Istio ingress (stage B); the gateway creates sandbox pods, whose supervisor sends inference to the Bedrock bridge and SAP AI Core, or to api.anthropic.com](./diagrams/whole-path-light.svg#gh-light-mode-only)
![The whole path: the openshell CLI reaches the gateway pod through a port-forward (stage A) or the Kyma Istio ingress (stage B); the gateway creates sandbox pods, whose supervisor sends inference to the Bedrock bridge and SAP AI Core, or to api.anthropic.com](./diagrams/whole-path-dark.svg#gh-dark-mode-only)

## Two stages on one install

- **[Try it in 15 minutes](./try-it.md).** One person. The setup script installs
  the chart; you reach the gateway with `kubectl port-forward`, with no login.
  Claude Code runs in a sandbox on your SAP AI Core models or on an Anthropic API
  key.
- **[Open it to your team](./open-to-your-team.md).** Running the script again
  turns the same Helm release into a public gateway on the cluster's Kyma domain,
  with users logging in through SAP Cloud Identity Services (IAS). No reinstall.

Prefer to set every value yourself? [Install without the script](./install-without-script.md)
walks through the same install with `helm`. [Production deployment](./production-deployment.md)
covers the settings a long-lived install needs.

## Built on

The driver is built on [OpenShell](https://github.com/ai-openshell/openshell)
(Apache-2.0): its `openshell-driver-kubernetes`, `openshell-core` and
`openshell-otel` crates are git dependencies pinned to one release tag. Nothing
from upstream is vendored. The earlier reference implementation for OpenShift is
[zanetworker/openshell-driver-openshift](https://github.com/zanetworker/openshell-driver-openshift);
[Kyma vs OpenShift](./kyma-vs-openshift.md) explains how the platforms differ.

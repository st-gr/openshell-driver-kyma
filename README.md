# openshell-driver-kyma

[![Documentation](https://img.shields.io/badge/docs-st--gr.github.io%2Fopenshell--driver--kyma-0F766E?logo=readthedocs&logoColor=white)](https://st-gr.github.io/openshell-driver-kyma/)
[![branch-checks](https://github.com/st-gr/openshell-driver-kyma/actions/workflows/branch-checks.yml/badge.svg)](https://github.com/st-gr/openshell-driver-kyma/actions/workflows/branch-checks.yml)
[![helm-lint](https://github.com/st-gr/openshell-driver-kyma/actions/workflows/helm-lint.yml/badge.svg)](https://github.com/st-gr/openshell-driver-kyma/actions/workflows/helm-lint.yml)
[![License](https://img.shields.io/badge/License-Apache_2.0-blue.svg)](LICENSE)

A compute driver that runs [OpenShell](https://github.com/ai-openshell/openshell)
agent sandboxes on **SAP BTP Kyma** clusters. The driver runs upstream
OpenShell's Kubernetes driver (`openshell-driver-kubernetes`, release v0.1.12)
unchanged, so every `ComputeDriver` RPC, the sandbox lifecycle and the
isolation are upstream's. It adds only request enrichment (the Istio opt-out
and Kagenti labels, plus configured sandbox environment) and Pod Security
labels on managed-mode workspace namespaces. Wire-compatible with the
upstream OpenShell gateway. A service inside a sandbox is reached the
upstream way, with `openshell service expose` (see
[`docs/install-without-script.md`](docs/install-without-script.md#reach-a-web-service-inside-a-sandbox)).

Install it with one script: the try stage runs OpenShell on your Kyma cluster
for you alone, reached through a port-forward, with Claude Code on your SAP AI
Core models or an Anthropic API key. Run the script again and the same release
opens to your team on the cluster's Kyma domain, with logins through SAP Cloud
Identity Services.

[![Recording: the setup script installs OpenShell on Kyma, a sandbox refuses connections its policy does not grant, and Claude Code answers through SAP AI Core](screencast/videos/hero/teaser.svg)](https://st-gr.github.io/openshell-driver-kyma/videos)

![The gateway pod: openshell-gateway and openshell-driver-kyma talk ComputeDriver gRPC over a Unix domain socket; the driver runs upstream openshell-driver-kubernetes for every RPC and adds a thin Kyma layer](docs/diagrams/architecture-light.svg#gh-light-mode-only)
![The gateway pod: openshell-gateway and openshell-driver-kyma talk ComputeDriver gRPC over a Unix domain socket; the driver runs upstream openshell-driver-kubernetes for every RPC and adds a thin Kyma layer](docs/diagrams/architecture-dark.svg#gh-dark-mode-only)

## Documentation

The documentation site is at **[st-gr.github.io/openshell-driver-kyma](https://st-gr.github.io/openshell-driver-kyma/)**:

- [Try it in 15 minutes](https://st-gr.github.io/openshell-driver-kyma/try-it): the setup script, the try stage.
- [Open it to your team](https://st-gr.github.io/openshell-driver-kyma/open-to-your-team): IAS login and the public gateway.
- [Install without the script](https://st-gr.github.io/openshell-driver-kyma/install-without-script): the manual Helm install.
- [Production deployment](https://st-gr.github.io/openshell-driver-kyma/production-deployment): every setting a
  long-lived install needs.
- [Configuration](https://st-gr.github.io/openshell-driver-kyma/configuration): the driver's options and their values keys.

The pages are the Markdown files in [`docs/`](docs/), readable here on GitHub too.

**Version 0.17.0** (upstream OpenShell v0.1.12). Upgrade notes for every
release are in the [CHANGELOG](CHANGELOG.md).

## Development

All Rust work happens inside a containerized toolchain image; nothing is
installed on the host. Get started in two commands:

```bash
make dev-image    # build openshell-driver-kyma-dev:latest (one-off, ~6 min)
make test         # cargo fmt --check + clippy + tests
```

The first `make test` fetches upstream's crates (git dependencies) into named
Docker volumes; later runs reuse them.

Other useful targets:

```bash
make dev-shell                                          # interactive bash
make image                                              # production image
make helm-lint                                          # helm lint
```

See [CONTRIBUTING.md](CONTRIBUTING.md) for the workflow, including DCO
sign-off requirements (`git commit -s` on every commit).

## Related

- [`st-gr/gha-runner-kyma`](https://github.com/st-gr/gha-runner-kyma) —
  a self-hosted GitHub Actions runner that lives in the same Kyma
  cluster, useful when CI workflows need to call the in-cluster
  gateway (originally bundled here under `deploy/runner/`; extracted
  on 2026-05-28).

## Reference and credits

- The driver is built on [OpenShell](https://github.com/ai-openshell/openshell)
  (Apache-2.0): its `openshell-driver-kubernetes`, `openshell-core` and
  `openshell-otel` crates are git dependencies pinned to one release tag.
  Nothing from upstream is vendored.
- The earlier reference Go implementation for OpenShift is
  [zanetworker/openshell-driver-openshift](https://github.com/zanetworker/openshell-driver-openshift)
  (Apache-2.0); see [`docs/kyma-vs-openshift.md`](docs/kyma-vs-openshift.md)
  for how the platforms differ.

## License

Apache-2.0. See [LICENSE](LICENSE) and [THIRD-PARTY-NOTICES](THIRD-PARTY-NOTICES).

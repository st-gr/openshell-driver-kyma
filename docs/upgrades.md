---
title: Upgrades
description: Upgrade the chart with helm upgrade, change images, and the one-time step before gateway TLS.
---

# Upgrades

A later chart release is an ordinary `helm upgrade` of the same release. First read
the [changelog](./changelog.md) entry of every version between yours and the new one:
some releases need a step before the upgrade. Then upgrade with the values file
you installed with (the setup script wrote it to `openshell-kyma/<release>-values.yaml`):

```bash
helm upgrade --install <release> oci://ghcr.io/st-gr/charts/openshell-driver-kyma \
  --version <new version> -n <namespace> -f openshell-kyma/<release>-values.yaml --wait --timeout 10m
```

When the new release moves to another upstream OpenShell release (the changelog
says so), move the `openshell` CLI to that release too: [Install the CLI](./install-cli.md).

## Image upgrades

Resolve the new digest, edit the values overlay,
`helm upgrade`. The chart's `checksum/values` annotation rolls the
pod automatically. Pass your values file each time; do not use
`--reuse-values`, which keeps the previous chart's defaults and ignores
the new chart's.

## Upgrading to gateway TLS

An install from before 0.10.0 has a gateway certificate that does not name the
release's Service, which no client can verify, and the PKI hook never replaces
an existing certificate. Before the upgrade that sets `gateway.tls.enabled`,
delete the three PKI Secrets (all three: upstream's generator refuses a partial
set); the upgrade creates them again:

```bash
kubectl -n openshell-system delete secret \
  ods-openshell-driver-kyma-server-tls \
  ods-openshell-driver-kyma-client-tls \
  ods-openshell-driver-kyma-jwt-keys
```

Sandboxes from before the upgrade must be recreated: their pods carry the
plaintext gateway endpoint and no certificate to verify the gateway with.

## Adding a server name to the gateway certificate

A new name in `gateway.sandboxJwt.serverDnsNames` (for example the host of a
[Gateway API route](./production-deployment.md#gateway-api-routes-grpcroute) in
TLS passthrough) reaches the certificate only when the certificate is issued
again.

- **PKI hook** (the default): it never replaces an existing certificate. Delete
  the three PKI Secrets as above before the upgrade. The upgrade then creates
  them again under a **new CA**: every client that trusts the old CA needs the
  new `ca.crt` and client certificate, and running sandboxes, which keep their
  mounted copy of the old `ca.crt`, must be recreated or restarted. Plan it
  like a certificate rotation.
- **cert-manager or Gardener** (`gateway.certManager`): add the name to
  `gateway.certManager.serverDnsNames` and upgrade. A changed Certificate is
  issued again under the same CA, so clients and sandboxes keep what they
  have. If the gateway pod started before the new Secret was written, restart
  it.

Neither path was run for this release; the first follows the steps under
[Upgrading to gateway TLS](#upgrading-to-gateway-tls) and
[Certificates](./certificates.md).

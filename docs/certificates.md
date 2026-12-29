---
title: Certificates
description: Have cert-manager or Gardener's certificate service issue the gateway's certificates instead of the chart's PKI hook.
---

# Certificates from cert-manager or Gardener

By default the chart's PKI hook creates the gateway's certificates. Set
`gateway.certManager.enabled: true` (with `gateway.tls.enabled`) to have
cert-manager or Gardener's certificate service issue them instead:

```yaml
gateway:
  tls:
    enabled: true
  certManager:
    enabled: true
    api: cert-manager.io          # or cert.gardener.cloud
    # caDuration: 87600h
    # certificateDuration: 8760h
    # certificateRenewBefore: 720h
    # serverDnsNames: [gw.example.org]
```

- **The issuer must already be installed.** Kyma does not ship cert-manager.
  Install it first (or enable Gardener's certificate service for
  `cert.gardener.cloud`); without its CRDs Helm refuses the release on the
  unknown Issuer and Certificate kinds.
- The chart creates, in the release namespace, a self-signed Issuer, a CA
  Certificate, a CA Issuer, and server and client Certificates. They write the
  same Secret names the PKI hook would have (`gateway.sandboxJwt.serverTlsSecretName`
  and `clientTlsSecretName`), so the gateway and the sandboxes mount what they
  always mounted. The PKI hook then creates only the sandbox JWT keys.
- **On a first install the gateway pod shows `FailedMount` events until the
  server Secret is issued.** That is expected: the pod starts as soon as
  cert-manager or Gardener has written the Secret. If it stays that way, look at
  the Certificate (`kubectl -n <namespace> describe certificate`).
- **Durations.** All three are Go durations in hours, minutes and seconds.
  `certificateDuration` must be at least twice `certificateRenewBefore`, for both
  APIs, and `caDuration` must exceed `certificateDuration + certificateRenewBefore`:
  Gardener refuses a certificate that outlives its CA, and cert-manager cuts it
  short. The chart always sets `caDuration` explicitly (ten years by default) and
  fails the render when the rule is broken.
- **CA renewal.** The Istio ingress, or a Gateway with
  `grpcRoute.backendTLSPolicy`, verifies the gateway against the ConfigMap
  `<fullname>-gateway-ca`, which a post-install Job fills from the server
  Secret's `ca.crt` (only with `gatewayIngress.enabled` or
  `grpcRoute.backendTLSPolicy.enabled`). When the CA is renewed, they keep
  trusting the old one until the Job runs again: run `helm upgrade` with the
  same values to refresh the ConfigMap.
- **Switching an existing install** between the PKI hook and cert-manager or
  Gardener, in either direction: delete the server, client and JWT-keys Secrets,
  run `helm upgrade`, restart the gateway, and recreate or restart the running
  sandboxes, which keep their mounted copy of the old `ca.crt`. Without the
  deletion, the hook's mixed-state refusal or the issuer's takeover decides the
  outcome.

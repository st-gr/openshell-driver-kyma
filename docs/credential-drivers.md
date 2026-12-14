---
title: Credential drivers
description: Keep provider credentials in Kubernetes Secrets or Vault instead of the gateway database.
---

# Credential drivers

By default the gateway keeps provider credentials, encrypted, in its own
database. `gateway.credentialDrivers` moves them to an external store; at most
one backend can be enabled.

```yaml
gateway:
  credentialDrivers:
    kubernetesSecrets:
      enabled: true
      namespace: openshell-credentials
      createNamespace: true
    # or
    vault:
      enabled: true
      address: https://vault.example.org:8200
      role: openshell
```

- **Switching stores orphans stored credentials.** The credentials already
  stored stay in the gateway database, unread; create the providers again after
  the switch. While a driver is selected the chart renders no
  key-encryption-key Secret or environment variable. The generated Secret is
  kept, so switching back reuses it and the old credentials decrypt again if the
  database was persisted.
- **Kubernetes Secrets.** The default namespace is the release namespace. The
  chart's Role grants `get`, `create`, `patch` and `delete` on every Secret in
  that namespace, and it is bound to the gateway's ServiceAccount, which the
  driver shares: the driver gains the same access. Use a dedicated namespace
  (`namespace`, with `createNamespace: true` to have the chart create it; the
  Namespace is kept on uninstall so that removing the gateway cannot delete the
  credentials). The sandbox namespace is refused.
- **Vault** (HashiCorp Vault or OpenBao). The Vault policy and the Kubernetes
  auth role's binding are yours to set up. Non-loopback addresses must use
  HTTPS; `caConfigMapName` names a ConfigMap whose `ca.crt` signs a private Vault
  CA. With `networkPolicy.enabled` the pod may reach the address's port (443 for
  https, 8200 for http without a port).
- **SPIFFE.** `gateway.providerTokenGrants.spiffe.enabled` mounts the SPIFFE CSI
  driver's Workload API socket (a SPIRE agent must run on the node) for dynamic
  provider token grants.

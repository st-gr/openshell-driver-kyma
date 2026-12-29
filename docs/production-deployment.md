---
title: Production deployment
description: The production runbook with OIDC login, remote access through the Kyma ingress and pinned images.
---

# Production deployment

This runbook is for operators going beyond the in-cluster /
port-forward path covered by [Install without the script](install-without-script.md).
It assumes you've already verified the chart works behind a port-forward
and now want a production-grade install: OIDC user auth, remote access
through the cluster's Istio ingress gateway, image digests pinned, an
`imagePullSecrets`
where needed.

The cluster's CNI must enforce `NetworkPolicy` in every sandbox namespace:
upstream's isolation fence for sandbox pods is a set of NetworkPolicies, and
without enforcement sandbox pods can bypass OpenShell's network policy.

## Decision: how do users reach the gateway?

| Option | Auth | Pros | Cons |
|---|---|---|---|
| Remote access (`gatewayIngress`) + OIDC | OIDC at the gateway + sandbox-JWT; optional source-address fence at the ingress gateway | Standard OIDC login, no port-forward, MFA from your IdP | Public attack surface; needs rights in `istio-system` |
| Gateway API route (`grpcRoute`) | OIDC, or client certificates with TLS passthrough | A load balancer of its own, nothing on the shared ingress gateway; client certificates reach the gateway | Public attack surface; no sandbox service URLs; no source-address fence from the chart; see [Gateway API routes](#gateway-api-routes-grpcroute) |
| SCC Service Channel + port-forward | None at gateway, OIDC at kubectl | No public exposure | All users must be on corporate VPN; see [`cloud-connector-setup.md`](cloud-connector-setup.md) |
| Mesh-internal only | sandbox-JWT only (CLI requires `allow_unauthenticated_users`) | Simplest | Caller must be inside the cluster |

The `gatewayIngress` option is the focus of the rest of this doc; the Gateway API
route has its own section.

## 1. Provision an OIDC client

Any OIDC provider that issues **JWT access tokens** works: the `openshell` CLI
sends the access token, and the OpenShell gateway validates its signature,
issuer and audience. The ingress gateway checks no token. You need:

- **A public client for the CLI** → `gateway.oidc.clientId`: Authorization
  Code with PKCE and the redirect URI `http://127.0.0.1:*/callback` (the CLI
  listens on an ephemeral loopback port during login). If your provider
  rejects a wildcard port, register a fixed one and set
  `OPENSHELL_CALLBACK_PORT` to it where users log in, or log in with the device
  grant instead (`OPENSHELL_NO_BROWSER=1 openshell gateway add …`) if your
  provider offers one.
- **An audience** → `gateway.oidc.audience`: the value the access token's
  `aud` claim must contain. Some providers put the client id there; others
  (Keycloak) need an audience mapper on the client.
- **The issuer URL** → `gateway.oidc.issuer`, over HTTPS. Keep it reachable
  from the cluster (the gateway fetches its JWKS) and from your users' laptops
  (the CLI redirects to it on first auth).

  For an issuer with a private CA, `gateway.oidc.caConfigMapName` names a
  ConfigMap in the release namespace whose `ca.crt` signs the issuer. Since
  0.15.0 (upstream v0.1.9) it adds to the platform trust roots for OIDC
  discovery and JWKS requests only; before, it replaced the gateway's trust
  store for all outbound TLS.

  If the issuer is published through **this cluster's own ingress gateway**,
  the gateway pod reaches it on the ingress pod's container port (8443 for
  Istio) wherever the CNI applies NetworkPolicy after DNAT (Calico does), and
  the chart's policy for the pod allows 443 only. The gateway then fails at
  startup with `OIDC discovery request failed`. Add the rule shown at
  `networkPolicy.extraEgress` in `values.yaml`. The same goes for an ingress
  allowlist: it must admit the cluster's own pod and node networks to the
  issuer's host.
- **A client secret**, only if you use `inferenceProvider`: the chart's
  provider hook authenticates with the client-credentials grant. If your
  provider wants a separate confidential client for that grant (Keycloak
  does), name it in `gateway.oidc.clientCredentialsSecret.clientId`; its
  tokens need the same issuer and audience. Store the secret in a Secret you
  manage, never in a values file:

  ```bash
  kubectl -n openshell-system create secret generic openshell-oidc-client \
    --from-literal=client-secret='<the client secret>'
  ```

**Authorization.** Upstream's gateway defaults to RBAC: a token needs the role
`openshell-admin` or `openshell-user` in the claim `realm_access.roles`
(Keycloak's shape). Choose one:

- keep the defaults and grant those roles in your provider, or name your own
  with `gateway.oidc.rolesClaim`, `adminRole` and `userRole` (both roles must
  be set together). The client the provider hook uses needs the **admin**
  role: it registers a platform-wide provider profile. The Secret holding its
  client secret is therefore a platform-admin credential;
- or set `gateway.oidc.authOnly: true` to accept every identity the issuer
  authenticates. Every such identity is then a platform admin of the gateway,
  across all workspaces: who may log in is decided in the provider alone.

### SAP Cloud Identity Services (IAS)

IAS works as the gateway's OIDC provider; the step-by-step setup, verified
against an IAS tenant, is in [sap-ias-setup.md](sap-ias-setup.md). In short: an
OpenID Connect application that is a public client with PKCE, the redirect URI
`http://127.0.0.1:*/callback`, access tokens as JSON Web Tokens and a `groups`
attribute; then

```yaml
gateway:
  oidc:
    issuer: "https://<tenant>.accounts.ondemand.com"
    audience: "<client id of the application>"
    clientId: "<client id of the application>"
    rolesClaim: groups
    adminRole: openshell-admin    # IAS group names
    userRole: openshell-user
```

IAS has no device grant, so the headless login (`OPENSHELL_NO_BROWSER=1`) does
not apply to it. A client-credentials token belongs to no user and carries no
groups, so the provider hook's `clientCredentialsSecret` should not be expected
to get the admin role it needs (not tested): register the provider from an
admin's CLI session instead (step 3b).

## 2. Decide on chart values

Create a values overlay file (NEVER commit it; it carries cluster IDs
and audience names). Example skeleton:

```yaml
# my-values.prod.yaml — gitignored, kept in your team's secret store

namespace: openshell-system

image:
  # Pin the driver image by digest: a tag that starts with `sha256:` renders
  # as <repository>@sha256:<digest>. Resolve a digest once with:
  #   docker buildx imagetools inspect ghcr.io/st-gr/openshell-driver-kyma:<version> \
  #     --format '{{json .Manifest.Digest}}'
  repository: ghcr.io/st-gr/openshell-driver-kyma
  tag: "sha256:<digest>"
  pullPolicy: IfNotPresent

# If your driver image is in a private registry:
imagePullSecrets:
  - name: ghcr-pull-secret

gateway:
  enabled: true
  # The gateway, supervisor and sandbox-runtime images default to digests of
  # the upstream OpenShell release named by `upstream.version` (v0.1.14). Leave
  # them alone unless you move that version too: they must match each other
  # and the driver.

  # Remote access needs the gateway to serve TLS: the ingress gateway
  # re-encrypts to it and verifies its certificate against the chart CA.
  # Upgrading an install from before 0.10.0? Read "Upgrading to gateway TLS"
  # on the Upgrades page (upgrades.md) first.
  tls:
    enabled: true

  # OIDC is required for remote access: the chart refuses to publish an
  # unauthenticated gateway.
  oidc:
    issuer: "https://<your-issuer>"
    audience: "<audience>"
    clientId: "<client-id>"
    # Roles: upstream's defaults (openshell-admin / openshell-user in
    # realm_access.roles) apply unless you set rolesClaim + adminRole +
    # userRole, or authOnly: true.
    clientCredentialsSecret:       # only with inferenceProvider
      name: openshell-oidc-client

  sandboxJwt:
    enabled: true
    ttlSecs: 3600

  # Persist the gateway's DB across pod restarts. Without this, every
  # gateway pod restart wipes the provider profile and provider you register
  # in step 3b, so sandboxes cannot be created with `--provider` until you
  # register them again.
  dbPersistence:
    enabled: true
    dbUrl: ""               # empty = chart renders a PVC; set to postgres URL for external DB
    # External Postgres: prefer externalDbSecret (a Secret with key `uri`) over
    # dbUrl, whose password lands in the pod args. Exclusive with dbUrl. The
    # gateway pod's egress to Postgres needs networkPolicy.extraEgress.
    storageSize: 1Gi
    storageClassName: ""

gatewayService:
  enabled: true

gatewayIngress:
  enabled: true
  domain: "<your-cluster-id>.kyma.ondemand.com"   # the Kyma gateway's *.<domain>
  # DENY or ALLOW: read "Choose the policy action" in step 3 before installing.
  policyAction: DENY
  # Source addresses allowed through the ingress gateway. Optional for the CLI
  # host (the gateway asks for a token either way), required for serviceHosts.
  allowedCidrs: ["203.0.113.0/24"]
  # Publish `openshell service expose` URLs for these workspaces; see "Reaching
  # a service inside a sandbox" below.
  serviceHosts:
    enabled: true
    workspaces: [default]

# `inferenceProvider` works with OIDC when gateway.oidc.clientCredentialsSecret
# names the client secret: its post-install Job logs in with the
# client-credentials grant. Without a client secret, leave it disabled, register
# the provider yourself from an authenticated CLI session (step 3b), and give
# sandboxes the endpoint and model it would have set:
driver:
  sandboxEnv:
    - ANTHROPIC_BASE_URL=http://gateway.your-llm-ns.svc.cluster.local:8080/anthropic
    - ANTHROPIC_MODEL=claude-opus-4-7
  # Silence Claude's optional telemetry endpoints when the in-cluster
  # gateway can't service them.
  disableClaudeTelemetry: true
```

## Why these settings keep the agent isolated

The chart follows upstream OpenShell's model (NVIDIA's
[Inference](https://docs.nvidia.com/openshell/how-it-works/inference) and
[Provider profiles](https://docs.nvidia.com/openshell/how-it-works/providers/profiles)
pages): a credential and the network access it needs travel together, as a
provider profile that you attach to a sandbox. Each sandbox is a pair of pods,
a workload pod that runs the agent and a hardened supervisor pod. The data
flow:

![A model call from a sandbox: the agent posts to ANTHROPIC_BASE_URL with a placeholder key; its supervisor pod checks the profile's network policy and puts the real key in, only at the profile's host:port, on the way to the upstream and the model](./diagrams/inference-path-light.svg#gh-light-mode-only)
![A model call from a sandbox: the agent posts to ANTHROPIC_BASE_URL with a placeholder key; its supervisor pod checks the profile's network policy and puts the real key in, only at the profile's host:port, on the way to the upstream and the model](./diagrams/inference-path-dark.svg#gh-dark-mode-only)

Who can see and do what:

| Component | Sees the API key? | Can dial the upstream? |
|---|---|---|
| **Agent** (workload pod) | no — only a placeholder | no — upstream's NetworkPolicy gives the workload no egress; its traffic goes through its supervisor |
| **Supervisor pod** | resolves it, only for requests to the profile's endpoint | yes — upstream gives supervisor pods their own egress policy (allow-all) |
| **Gateway sidecar** (driver+gateway pod) | yes (the provider record in its DB) | no — it holds the provider and forwards no request bytes |

The key is bound to the endpoint's host and port (the path of the endpoint
URL is not part of the binding: `inferenceProvider.baseUrl` when the chart's
hook registers the provider, `ANTHROPIC_BASE_URL` on the OIDC path above).
`binaries` in the profile gates which processes may reach the endpoint
(`inferenceProvider.binaries` with the hook; the profile you import in step 3b
on the OIDC path); upstream (as of v0.1.4; re-check when you bump) resolves a static key like
this one by endpoint, not by calling binary, so treat the endpoint as the scope.

The provider and its profile live in the gateway's DB. That is what
`gateway.dbPersistence.enabled` provides: without it, every gateway pod
restart wipes them, and sandboxes cannot be created with `--provider` until
they are registered again (step 3b).

The provider's credentials are stored encrypted, with a key the chart keeps in
the Secret `<fullname>-credential-storage-key-encryption-key` (upstream's
default). The chart generates it on the first install, reuses it on every
upgrade and leaves it behind on uninstall; losing it makes every stored
credential undecryptable, so back it up with the DB. `helm template` (GitOps)
cannot reuse it; there, create your own Secret with a key `key-encryption-key`
holding a base64-encoded 32-byte value (`head -c 32 /dev/urandom | base64`) and
name it in `gateway.credentialStorage.existingSecret`.

**NetworkPolicies.** Upstream fences sandboxes per namespace
(`openshell-sandbox-workloads` and `openshell-sandbox-supervisors`, created by
the driver). Kubernetes NetworkPolicies are additive, so the chart adds none
that select sandbox pods, apart from `<fullname>-sandbox-ssh` (shared mode
with the in-pod gateway), which restricts SSH ingress (TCP 2222) on sandbox
pods to the gateway pod, as upstream's chart does. In managed mode the driver
applies the same restriction in each workspace namespace itself
(`driver.managedSshIngress`, on by default with the in-pod gateway and
`networkPolicy.enabled`, as upstream's). With an external gateway
(`gateway.enabled=false`) the gateway's own deployment owns that policy. There
is no `gatewayUpstreamEgress` value: an in-cluster upstream needs no
NetworkPolicy from this chart.

## 3. Install

```bash
helm install ods deploy/helm/openshell-driver-kyma \
  -n openshell-system --create-namespace \
  -f my-values.prod.yaml \
  --wait --timeout=180s
```

The pre-install hook refuses if the agent-sandbox CRD isn't installed.
`helm install` itself refuses to render if `gatewayIngress.enabled` is set:

- without `gateway.oidc.issuer`, `audience` and `clientId` (the chart never
  publishes an unauthenticated gateway),
- without `gateway.tls.enabled`, or with `gateway.tls.clientCa.enabled` (the
  ingress gateway presents no client certificate; callers use OIDC),
- without `gatewayIngress.domain`, or with a `gatewayIngress.host` that is not
  one label under it or contains `--`,
- or with `serviceHosts.enabled` and no `allowedCidrs`.

Installing with `gatewayIngress.enabled` creates AuthorizationPolicies in
`istio-system`, and nothing else there, so the installing identity needs rights
to create those. The ingress gateway is shared with
every other application of the cluster, and nothing the chart creates applies
to it as a whole: every policy rule names this release's hosts, and there is no
RequestAuthentication (on an ingress gateway it would answer 401 to every other
application's Bearer tokens). The ingress gateway checks no token. It routes,
re-encrypts to the gateway pod, and fences by source address where you set
`allowedCidrs`; the gateway authenticates every call.

The ingress gateway verifies the gateway pod against the chart CA, which the
PKI hook writes as the ConfigMap `<fullname>-gateway-ca` in the release
namespace and keeps current on every install and upgrade. The DestinationRule
names it as `configmap://<namespace>/<name>`; Istio reads such a credential
from any namespace, because it holds only a public certificate. The ConfigMap
is created by a hook, so `helm uninstall` leaves it behind; delete it by hand
if you remove the release for good.

### Client certificate (mTLS) authentication

With `gateway.tls.clientCa.enabled` and no OIDC issuer, the gateway
authenticates users by client certificate and the chart no longer sets
`allow_unauthenticated_users` (`gateway.auth.allowUnauthenticatedUsers`, null =
computed). The chart refuses `true` next to a client CA. Before 0.11.0 such an
install admitted callers without a certificate; upgrading now requires one.

With a client CA and no OIDC, every caller must present a certificate signed by
the CA. Sandboxes hold such a certificate (the client TLS Secret), so anyone who
can read it inside a sandbox can act as a user; use OIDC where that matters
(upstream's model).

Upgrading an install from before 0.10.0 to gateway TLS takes one step first; see
[Upgrades](./upgrades.md#upgrading-to-gateway-tls).

### Choose the policy action

`gatewayIngress.policyAction` must match your ingress gateway, because Istio
changes behaviour with the first ALLOW policy on a workload:

```bash
kubectl -n istio-system get authorizationpolicies
```

- **No policy with action ALLOW selects the ingress gateway** (a stock Kyma
  cluster): Istio lets every request through. Keep `policyAction: DENY`. The
  chart writes DENY policies that name only its own hosts, and every other
  HTTP application behind the gateway is left alone. `ALLOW` here would be an
  outage: the gateway would start denying every host no policy allows, which
  is every other application.

  DENY has one limit. Istio matches a DENY rule by host only on HTTP servers.
  If the ingress gateway also has a TCP or TLS-passthrough server, it applies
  the rule there without the host, and with `allowedCidrs` every connection to
  that server from another address would be refused. Look for one before you
  install (`protocol: TCP` or `TLS`, or `tls.mode: PASSTHROUGH`):

  ```bash
  kubectl get gateways.networking.istio.io -A -o yaml | grep -E 'protocol:|mode:'
  ```

  The chart makes the same check at install time and refuses DENY with
  `allowedCidrs` on such a gateway. There, publish the gateway without
  `allowedCidrs` and `serviceHosts`.
- **The ingress gateway already has ALLOW policies** (it allowlists per host):
  Istio denies whatever no policy allows, so this chart's hosts answer
  `403 RBAC: access denied` until you set `policyAction: ALLOW`, which adds
  ALLOW rules for them.

Either way the result is the same for this chart's hosts: sandbox service
hosts are reached only from `allowedCidrs`, and so is the gateway host when
`allowedCidrs` is set. Without `allowedCidrs` the gateway host is open to every
address (under DENY the chart then writes no policy for it), and the gateway's
own token check is the only gate.

**Which address the fence compares** is `gatewayIngress.sourceAddress`:

- `connection` (the default): the address of the connection the ingress gateway
  accepted. Behind a load balancer that keeps the client's address (the ingress
  Service with `externalTrafficPolicy: Local`) it is the client's, and no
  request header can change it. Where it is not the client's
  (`externalTrafficPolicy: Cluster`, or an HTTP proxy in front), nobody matches
  and the fence is closed to everyone, which you notice at once.
- `forwarded`: the address Istio takes from `X-Forwarded-For`, for an ingress
  gateway behind an HTTP proxy. It is only as good as the mesh's
  `numTrustedProxies`. If the mesh trusts more forwarding hops than really
  stand in front, a client can name an allowed address in that header and
  pass, and nothing shows it.

Before you rely on `forwarded`, test it from an allowed address against a
fenced URL: repeat the request with `-H 'X-Forwarded-For: 198.51.100.1'`, then
with two and with three comma-separated addresses in that header (a mesh that
trusts N hops ignores a shorter header). Each must be answered like the plain
request. If one is refused, the ingress gateway believed the header, and anyone
can name an allowed address in it: do not publish service hosts that way until
the mesh's trusted hops match what really stands in front.

### 3b. Register the inference provider

Register the gateway with the `openshell` CLI on a laptop; a browser opens for
the OIDC login:

```bash
openshell gateway add https://openshell.<cluster-domain> --name kyma \
  --oidc-issuer https://<your-issuer> \
  --oidc-client-id <client-id> --oidc-audience <audience>
```

(`helm install` prints this line with your values.) When the token expires,
`openshell gateway login kyma` renews it.

With `inferenceProvider.enabled` and a client secret, the chart's hook has
already registered the provider and this step is done. Otherwise register it
from that authenticated session, with the profile the hook would have
imported. Write it for your endpoint: `host` and `port` are those of
`ANTHROPIC_BASE_URL` above (the path is not part of the binding), and
`binaries` are the processes allowed to reach it (claude-code runs under
`node`):

```yaml
# profile.yaml
id: kyma-anthropic
display_name: Anthropic via gateway.your-llm-ns.svc.cluster.local
description: Anthropic inference through the cluster's inference proxy
category: inference
inference_capable: true
credentials:
  - name: api_key
    description: Anthropic API key
    env_vars: [ANTHROPIC_API_KEY]
    required: true
    auth_style: header
    header_name: x-api-key
discovery:
  credentials: [api_key]
endpoints:
  - host: gateway.your-llm-ns.svc.cluster.local
    port: 8080
    protocol: rest
    access: read-write
    enforcement: enforce
binaries: [/usr/bin/node, /usr/local/bin/node, /usr/bin/claude, /usr/local/bin/claude]
```

```bash
openshell provider profile lint   -f profile.yaml --global
openshell provider profile import -f profile.yaml --global
ANTHROPIC_API_KEY='sk-ant-…' openshell provider create \
  --name ods-anthropic --type kyma-anthropic \
  --credential ANTHROPIC_API_KEY --global-profile
```

Sandboxes are then created with `--provider ods-anthropic`.

## 4. Verify

```bash
# Pods Ready (driver + in-pod gateway)
kubectl -n openshell-system get pods

# The gateway accepted the driver
kubectl -n openshell-system logs deploy/ods-openshell-driver-kyma -c gateway \
  | grep "Compute driver connected"

# Routes, the TLS rule to the gateway pod, and the ingress policies and CA
kubectl -n openshell-system get virtualservice,destinationrule
kubectl -n istio-system get authorizationpolicy | grep openshell
kubectl -n openshell-system get configmap ods-openshell-driver-kyma-gateway-ca

# The gateway refuses a call without a token (grpc-status: 16), the CLI gets through
curl -s -o /dev/null -D - -X POST -H 'content-type: application/grpc' \
  https://openshell.<cluster-domain>/openshell.v1.OpenShell/ListSandboxes | grep -i grpc-status
openshell status
```

## 5. Operational notes

- **JWT signing-key rotation.** The signing key lives in a Secret
  written by the pre-install hook. To rotate, delete the Secret and
  re-run `helm upgrade --install` (the hook re-runs and recreates).
  Existing supervisor sessions reconnect automatically with the new
  key on next refresh.
- **Port-forward to a gateway that serves TLS.** With `gateway.tls.enabled`
  a port-forwarded gateway is `https://127.0.0.1:8080`, with a certificate of
  the chart's own CA. Register it and give the CLI that CA once
  (`$XDG_CONFIG_HOME` replaces `~/.config` when set):

  ```bash
  openshell gateway add https://127.0.0.1:8080 --name kyma-forward \
    --oidc-issuer <issuer> --oidc-client-id <client-id> --oidc-audience <audience>
  mkdir -p ~/.config/openshell/gateways/kyma-forward/mtls
  kubectl -n openshell-system get secret ods-openshell-driver-kyma-client-tls \
    -o jsonpath='{.data.ca\.crt}' | base64 --decode \
    > ~/.config/openshell/gateways/kyma-forward/mtls/ca.crt
  ```
- **Gateway audit log.** `gateway.ocsfLog.enabled: true` makes the gateway
  write its OCSF audit events as JSONL (upstream v0.1.3 and later). The default path is
  on the pod's `/tmp` and is lost when the pod restarts; to keep the records,
  add a volume with `gateway.extraVolumes` and `gateway.extraVolumeMounts` and
  set `gateway.ocsfLog.path` on it. Rotation is daily with seven files kept,
  or `rotation: never`.
- **Installing without cluster-admin rights.** Set
  `rbac.clusterScoped.create: false` and `crdPreInstallCheck.enabled: false`,
  and let a cluster admin apply the driver's ClusterRole and ClusterRoleBinding
  once, rendered with
  `helm template … --show-only templates/clusterrole.yaml --show-only templates/clusterrolebinding.yaml`.
  The ServiceAccount does not change, so the binding keeps matching on later
  upgrades.
- **Image upgrades.** See [Upgrades](./upgrades.md#image-upgrades).
- **NetworkPolicy.** Sandbox network access is governed by OpenShell's
  sandbox policy, which the supervisor enforces (`openshell sandbox create
  --policy`, and the rules a provider profile contributes; see NVIDIA's
  [Policies](https://docs.nvidia.com/openshell/how-it-works/policies/overview)),
  not by Kubernetes NetworkPolicies. Do not add a NetworkPolicy that selects
  sandbox pods: it could only widen upstream's fence.
- **Upstream images.** The chart pins the supervisor
  (`driver.supervisorImage`), the sandbox runtime
  (`driver.sandboxRuntimeImage`) and the gateway (`gateway.image.tag`) by
  digest to upstream's `upstream.version`. Move them together with
  `upstream.version`, and install an `openshell` CLI of the same release.
- **Tracing.** The driver's health port serves only `/healthz` and
  `/readyz`. Upstream's driver exports traces over OTLP: set
  `driver.otlpEndpoint` (`http://` or `https://`; `driver.otlpProtocol` is
  `grpc` or `http/protobuf`). An `https://` collector with a private CA needs
  `driver.otlpCaFile`; for mTLS add `driver.otlpCertFile` and
  `driver.otlpKeyFile` (set together). Mount the PEM files with
  `driver.extraVolumes` and `driver.extraVolumeMounts`. With
  `networkPolicy.enabled` the chart lets the driver pod reach that endpoint's
  port (80 for http, 443 for https when the URL names none), on any address.
  The gateway's own export is `gateway.otlp.endpoint` (the driver's
  `otlpEndpoint` defaults to it); `driver.otlpOcsfEndpoint` and
  `driver.otlpAgentEndpoint` (each with a `...Protocol`) route OCSF and agent
  telemetry separately.
- **Rate limit.** With `gatewayIngress`, set `gateway.grpcRateLimit.requests`
  and `windowSeconds` (default 0, off; both positive turn it on). It applies to
  gRPC API traffic only.
- **Workspace modes.** `driver.workspaceMode` is `shared` (default), `managed`
  or `operator`. Switching is breaking: delete every sandbox first. In managed
  mode `driver.workspacePsaLevel` (default `restricted`) sets the Pod Security
  level of the namespaces the driver creates, and `driver.managedSshIngress`
  restricts SSH ingress to the gateway pod.
- **Other optional settings**, each documented in `values.yaml`:
  `driver.upstreamProxy.*` (egress proxy, default off),
  `driver.resourceAdmission.*` (approval of caller-attached resources, on by
  default), `driver.allowedPodAnnotations` and `driver.allowedPodLabels` (both
  `[]`), `gateway.enableWebsocketTunnel` (`false`),
  `gateway.policyValidationFailureMode` (`fail_closed`),
  `gateway.serviceHostnameFormat` (`""`, readable names),
  `gateway.metrics.enabled` (`true`; `false` drops the metrics listener and its
  ports), `gateway.metrics.tls.*` (TLS or mTLS for the metrics port, default
  off; a scraper then needs https), `priorityClassName` and
  `topologySpreadConstraints` for the gateway pod (both empty),
  `driver.supervisorRuntimeClassName` (empty), and
  `driver.runtimeBootstrapGraceSeconds` and
  `driver.sandboxAttachRequestTimeoutSeconds` (empty, upstream's defaults) for
  slow isolation backends, `gateway.listenAddress` (`0.0.0.0`; `::` on IPv6
  clusters), and `driver.policyDnsIpv6Egress` and `driver.nat64Prefixes`
  (empty) for the supervisor's IPv6 egress. The gateway's own startup windows
  (`provisioning_repair_window_seconds` and related) and mutation limits go in
  `gatewayConfig`.

## Gateway API routes (`grpcRoute`)

`grpcRoute` publishes the gateway through the Kubernetes Gateway API, with the
values of upstream OpenShell's chart (v0.1.14). It can replace `gatewayIngress`
or run next to it. Reasons to use it:

- Users or operators authenticate with **client certificates**. With listener
  protocol `TLS` the client's TLS ends at the OpenShell gateway, so the
  certificate reaches it. `gatewayIngress` ends TLS at the ingress gateway and
  cannot do that.
- The gateway should have a **load balancer of its own** instead of a host on
  the cluster's shared ingress gateway. Nothing is created in `istio-system`.
- The cluster's Gateway API controller is not Istio.

It needs a Gateway API controller and its CRDs. Kyma's Istio module provides
the GatewayClass `istio`, which is the chart's default
(`grpcRoute.gateway.className`; upstream's default is `eg`).

| `grpcRoute.gateway.listener.protocol` | Rendered | The client's TLS ends at | Gateway pod | Users authenticate with |
|---|---|---|---|---|
| `TLS` | TLSRoute, passthrough | the OpenShell gateway | `gateway.tls.enabled: true` | OIDC, or client certificates (`gateway.tls.clientCa.enabled`) |
| `HTTPS` | GRPCRoute | the Gateway, with `listener.tls.certificateRefs` | plaintext, or TLS with `grpcRoute.backendTLSPolicy.enabled` | OIDC |
| `HTTP` (default) | GRPCRoute | nowhere: the listener is plaintext | as for `HTTPS` | OIDC |

Use `HTTP` only behind something that terminates TLS: tokens cross that listener
unencrypted.

TLS passthrough with client certificates:

```yaml
gateway:
  tls:
    enabled: true
    clientCa:
      enabled: true
  sandboxJwt:
    serverDnsNames: [openshell.example.org]
grpcRoute:
  enabled: true
  hostnames: [openshell.example.org]
  gateway:
    create: true
    listener:
      port: 443
      protocol: TLS
```

An HTTPS listener that re-encrypts to a gateway serving TLS, with OIDC:

```yaml
gateway:
  tls:
    enabled: true
  oidc:
    issuer: https://<idp>/realms/<realm>
    audience: openshell-cli
grpcRoute:
  enabled: true
  hostnames: [openshell.example.org]
  gateway:
    create: true
    listener:
      port: 443
      protocol: HTTPS
      tls:
        certificateRefs:
          - name: openshell-listener-tls   # kubernetes.io/tls Secret in the release namespace
  backendTLSPolicy:
    enabled: true
```

With `backendTLSPolicy.enabled` the Gateway verifies the gateway pod against
the chart CA in the ConfigMap `<fullname>-gateway-ca`, the one `gatewayIngress`
uses, which the PKI hook (with `gateway.certManager`, the backend-CA job) writes
on install and upgrade.

### What the chart creates, and what it does not

- `grpcRoute.gateway.create: true` renders a Gateway in the release namespace.
  With class `istio`, Istio then runs a proxy Deployment and a `LoadBalancer`
  Service named `<gateway name>-istio` there, with an address of its own
  (public, unless your platform says otherwise). With `create: false` the route
  attaches to an existing Gateway: set `gateway.name`, `gateway.namespace` and,
  for one listener, `gateway.sectionName`.
- No DNS record and no listener certificate. Point the host name at the
  Gateway's address (`kubectl get gateways.gateway.networking.k8s.io`), and
  supply the `HTTPS` listener's Secret yourself.
  `grpcRoute.gateway.infrastructure` is passed through to the Gateway as the
  Gateway API defines it (annotations and labels for what the controller
  creates, or `parametersRef`).
- No source-address fence. `gatewayIngress.allowedCidrs` has no counterpart
  here; the gateway authenticates every call.
- No sandbox service URLs (`openshell service expose`). They need
  `gatewayIngress.serviceHosts`. Both blocks can be enabled together, with
  different host names, unless the gateway requires client certificates
  (`gatewayIngress` refuses `gateway.tls.clientCa.enabled`).
- Upstream's `grpcRoute.replicaRouting` is not mirrored: this chart runs one
  gateway replica.

Istio's proxy pod sets no seccomp profile, so the release namespace must not
enforce the Pod Security level `restricted`.

`grpcRoute.backendTLSPolicy.enabled` also works without `grpcRoute.enabled`,
for a route of your own to this release's Service. The chart then checks
nothing about that route: making sure the gateway authenticates is yours.

When the chart CA is renewed, the ConfigMap is refreshed by the next
`helm upgrade`, as for `gatewayIngress`
([Certificates](./certificates.md)).

### What the chart refuses

`helm install` refuses to render `grpcRoute.enabled`:

- without `gateway.enabled` and `gatewayService.enabled`;
- without `gateway.oidc.issuer` or an effective client CA, or with
  `allow_unauthenticated_users = true` (the chart never publishes an
  unauthenticated gateway);
- with protocol `TLS` and no `gateway.tls.enabled`, no `hostnames`, or
  `backendTLSPolicy.enabled`;
- with protocol `TLS` and a host name that is not on the gateway's server
  certificate (next section);
- with protocol `HTTP` or `HTTPS` and `gateway.tls.enabled` but no
  `backendTLSPolicy.enabled`: the Gateway would send plaintext to a TLS port
  (upstream's chart checks this only for an `HTTPS` listener it creates);
- with protocol `HTTPS`, `gateway.create` and no `certificateRefs`;
- with `backendTLSPolicy.enabled` and `gateway.tls.clientCa.enabled`: a Gateway
  has no client certificate to present.

### Host names on the gateway's certificate

With protocol `TLS` the client verifies the OpenShell gateway's own server
certificate under the route's host name. Every `grpcRoute.hostnames` entry must
therefore be listed in `gateway.sandboxJwt.serverDnsNames`, or in
`gateway.certManager.serverDnsNames` when cert-manager or Gardener issues the
certificates (a `*.` entry covers one label). Clients trust the chart CA, the
`ca.crt` of the Secret `<fullname>-client-tls`, which also holds a client
certificate signed by it.

A new install gets the names at once. An install that already has its
certificate does not: see
[Adding a server name](./upgrades.md#adding-a-server-name-to-the-gateway-certificate).

### Verify

```bash
# Programmed=True on the Gateway, Accepted=True on the route (and the policy).
# The full name, because Kyma also has Istio's own Gateway kind.
kubectl -n openshell-system get gateways.gateway.networking.k8s.io,grpcroute,tlsroute,backendtlspolicy

# Passthrough: the certificate is the OpenShell gateway's (issuer CN=openshell-ca)
openssl s_client -connect <address>:443 -servername openshell.example.org </dev/null \
  | openssl x509 -noout -subject -issuer

# The gateway answers through the route: grpc-status 0. ca.crt is the chart CA for
# passthrough, the listener certificate's CA for HTTPS; with a client CA add
# --cert tls.crt --key tls.key.
printf '\0\0\0\0\0' | curl -s -o /dev/null -D - --http2 --cacert ca.crt \
  --resolve openshell.example.org:443:<address> -X POST \
  -H 'content-type: application/grpc' -H 'te: trailers' --data-binary @- \
  https://openshell.example.org/openshell.v1.OpenShell/Health | grep -i grpc-status
```

Both the passthrough route with client certificates and the HTTPS listener with
`backendTLSPolicy` were run this way, with curl, on a new install on a Kyma
cluster (Istio 1.31, Gateway API v1.6 CRDs, a chart-created Gateway of class
`istio`). Not run, only rendered:

- the `openshell` CLI through a route;
- a plaintext `HTTP` listener, and a route attached to an existing Gateway;
- `grpcRoute` next to `gatewayIngress`;
- `gateway.infrastructure` settings, such as annotations for a DNS controller;
- the cert-manager backend-CA job for the policy;
- an operator certificate through passthrough;
- adding a host name to an install that already has its certificate;
- Gateway API controllers other than Istio.

## Reaching a service inside a sandbox

Nothing in this chart routes traffic to a sandbox pod, and nothing can:
upstream's sandbox runtime brokers the workload's `bind`/`listen`/`accept`
syscalls and resets every inbound connection that does not arrive through the
gateway's relay, even one from inside the pod. An `APIRule` or
`VirtualService` to the pod answers `503 … reset reason: connection
termination` (verified live on Kyma; releases before 0.9.1 shipped such a
route behind `driver.enableApirule`, now removed).

Use upstream's path instead. It needs the gateway's service routing
(`enable_gateway_service_routing`), which upstream's chart turns off for
Kubernetes since v0.1.10. Here `gateway.enableGatewayServiceRouting` decides:
`""` (default) turns it on exactly when `gatewayIngress.serviceHosts` publishes
the URLs, and `true` turns it on for the port-forward setup below. The service
must listen on `127.0.0.1`:

```bash
openshell sandbox create --detach --name web --from python:3.12-slim \
  -- python3 -m http.server 8080 --bind 127.0.0.1
openshell service expose web 8080          # → http://default--web.openshell.localhost:8080/
openshell service expose web 8080 admin    # → http://default--web--admin.openshell.localhost:8080/
openshell service list web
```

The gateway relays the URL to the loopback port through the supervisor. With
the CLI on a `kubectl port-forward` to the gateway (the setup in
[Install without the script](install-without-script.md)), Chrome resolves
`*.openshell.localhost` to the forwarded port by itself; `curl` needs
`--resolve default--web.openshell.localhost:8080:127.0.0.1`. A server bound to
`0.0.0.0` or `[::]` opens the relay but never answers.

With `gatewayIngress.serviceHosts.enabled` the service is published at
`https://default--web.<cluster-domain>/`, which is the URL the CLI prints; no
port-forward and no `--resolve`. Clients of the gRPC API or the SDK receive the
gateway's own value, `https://default--web.<cluster-domain>:8080/`, with the
port the gateway binds in its pod: drop the port.

Things to know:

- The gateway does not authenticate a request to a service URL, so these hosts
  are fenced by `gatewayIngress.allowedCidrs` only. Put authentication into the
  service itself if the address ranges are shared. By default the gateway
  removes the caller's `Authorization` header before the request reaches the
  service; for a service that checks Bearer tokens itself, expose it with
  `openshell service expose <sandbox> <port> --authorization-mode
  bearer-passthrough` (CLI v0.1.3 or later), which passes a single
  `Authorization: Bearer` header through.
- Service hosts are published per workspace. Routes and policies match
  `<workspace>--*` for the workspaces in `gatewayIngress.serviceHosts.workspaces`
  (default `[default]`), never the whole domain, so no other host under the
  domain is affected, with one exception: a host of another application whose
  name itself begins with `<workspace>--` is matched too. A workspace that is
  not listed is not reachable from outside: add it to the list and
  `helm upgrade`.
- The fence is at the ingress gateway. A pod inside the cluster reaches a
  service URL through the gateway's Service without passing it, as it always
  could with the port-forward URLs.

Sandbox pods themselves are never published.

## Certificates, credential drivers and upgrades

- [Certificates](./certificates.md): cert-manager or Gardener issue the gateway's certificates.
- [Credential drivers](./credential-drivers.md): provider credentials in Kubernetes Secrets or Vault.
- [Upgrades](./upgrades.md): chart and image upgrades, and the step before gateway TLS.

## Extra gateway settings: gatewayConfig

`gatewayConfig` is upstream's passthrough for gateway settings that have no
chart value: top-level keys name TOML tables, so an upstream snippet pastes in
unchanged.

```yaml
gatewayConfig:
  openshell.gateway:
    policy_validation_failure_mode: retain_last_valid   # also set by gateway.policyValidationFailureMode
```

It merges with the chart's own tables: a chart value fills only the keys you
leave out. The chart owns, and refuses with a message naming the value to use
instead, the `openshell.drivers.kyma` and `openshell.gateway.tls` tables,
`openshell.drivers.kubernetes` (this chart's driver reads its environment), and
the keys the gateway takes as flags (bind addresses, `compute_driver`,
`server_sans`, the OIDC settings). Secrets never go here: inline private keys,
URL credentials and `database_url` are refused. The generated gateway ConfigMap
is sorted and carries no comments.

## Telemetry

The gateway's usage telemetry is off by default; set
`gateway.telemetryEnabled: true` to enable it. It affects the gateway only:
sandboxes never send telemetry.

## Known limitations

- **One gateway replica, replaced with `Recreate`.** The gateway keeps its state
  in SQLite on a ReadWriteOnce volume, which two pods cannot share, so
  upstream's replica count, autoscaler and rolling-update settings (v0.1.13's
  `workload.rollout`) have no value in this chart.
- **Operator mode** (`driver.workspaceMode=operator`): the namespace owner must
  grant the driver a Role in each operator namespace: `create` and `delete` on
  Secrets, and, since upstream v0.1.7 (whose in-place sandbox updates must rule
  out every remaining workload pod), `create`, `delete`, `get`, `list`, `patch`
  and `watch` on Pods plus `create` and `get` on Services and NetworkPolicies.
  Upstream ships that Role in its separate `openshell-workspace` chart (use the
  version matching `upstream.version`); this chart does not.
- **No additional destination CA** (upstream's
  `supervisor.network.additionalCaConfigMapName`, v0.1.7). Upstream's gateway
  accepts `[openshell.supervisor.network] additional_ca_bundle` only for a
  compute driver it links in-process and refuses it for a remote one, which this
  chart's driver always is, so the chart refuses the value.
- **No supervisor app listener** (upstream v0.1.7's
  `sandbox_runtime.app_listener`). It belongs to the in-gateway driver and the
  shared-supervisor pods, which this chart does not render; upstream's
  standalone driver leaves it off, and so does this one. Since upstream v0.1.13
  the supervisor registers its application endpoints with the gateway itself, and
  compute drivers, this one included, no longer serve an app-endpoints service.
  Upstream v0.1.14's Envoy discovery proxy (its chart's `proxy.*`) routes
  application traffic to that listener, so this chart has no proxy either.
- **No sandbox node selector, no trusted sidecar** (upstream v0.1.14's
  `sandbox_node_selector` and experimental `trusted_sidecar`). Both are settings
  of the driver built into the gateway (`openshell.drivers.kubernetes` in its
  TOML); upstream's standalone driver takes neither, and so does this one.
- **Gateway API routes** (`grpcRoute`) publish the gateway only: no sandbox
  service URLs (upstream routes those through its Envoy proxy, which this chart
  does not have) and no `replicaRouting` (one gateway replica).
- **No Istio sidecars in sandbox workloads.** Upstream refuses a workload pod
  that receives a projected ServiceAccount token, which a sidecar brings, so
  sandbox workloads always carry `sidecar.istio.io/inject: "false"`
  ([`istio-considerations.md`](istio-considerations.md)).
- **mTLS operators** (upstream v0.1.4, `--enable-operator-auth`) have no chart
  value, as in upstream's chart: set
  `gateway.extraArgs: ["--enable-operator-auth=true"]` with `gateway.tls.enabled`
  and `gateway.tls.clientCa.enabled`; the gateway refuses to start without
  them. A certificate with `OU=operator` under the client CA then administers
  every workspace and may read provider credentials, so restrict who can issue
  certificates under that CA. Operators connect directly to the gateway
  (in-cluster or `kubectl port-forward`) or through a
  [Gateway API route](#gateway-api-routes-grpcroute) in TLS passthrough:
  `gatewayIngress` opens its own TLS connection to the gateway and cannot carry
  an operator certificate.
- **Managed mode**: the gateway id (default: the release fullname) must be at
  most 33 characters; a longer release name must set
  `gateway.sandboxJwt.gatewayId`.
- **SAP AI Core bridge** (`bedrockBridge`): with `networkPolicy.enabled`, its
  NetworkPolicy admits only OpenShell pods in the release namespace
  (`.Release.Namespace`). A sandbox reaches it only if it runs there: shared
  mode with `namespace` equal to the release namespace. Sandboxes in managed or
  operator mode, or in a different `namespace`, cannot.
- **`gateway.dbPersistence.enabled=false`**: a gateway restart loses the
  provider and profile. With the chart's hook (`inferenceProvider.enabled`,
  no OIDC issuer) the next `helm upgrade` re-runs the hook and re-creates
  them. With an OIDC issuer the hook does the same when
  `gateway.oidc.clientCredentialsSecret` names a client secret; without one,
  register them again from an authenticated CLI session (step 3b).
- **`driver.sandboxEnv` values cannot contain a comma** (the driver splits the
  list on commas) or a line break, and keys must match
  `[A-Za-z_][A-Za-z0-9_]*` (the render fails otherwise). `inferenceProvider.baseUrl` and `modelId` cannot
  contain a comma either. Set such a variable per sandbox instead.
- **Provider `binaries`** do not yet restrict who may use the key; it is bound
  to the endpoint's host and port (see above).

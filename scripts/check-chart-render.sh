#!/usr/bin/env bash
# Render the chart and assert the driver's configuration surface:
#   1. every upstream option (check-upstream-args.sh --print-env) and every Kyma
#      option (the `env = "OPENSHELL_KYMA_..."` attributes in kyma_args.rs) is an
#      environment variable of the driver container in a render that sets every
#      option (scripts/testdata/chart-all-options.yaml), so each is reachable from
#      values;
#   2. the whole admission policy the gateway derives from [openshell.drivers.kyma]
#      (allow_driver_config and resource_admission) equals the one the driver
#      acknowledges (OPENSHELL_DRIVER_ADMISSION_CONFIG_JSON) and the one values set,
#      and the driver's gateway id equals the gateway's;
#   3. the driver container takes no command-line args, and removed values are
#      gone from values.yaml;
#   3b-3h. values the driver or upstream would refuse at startup fail at render
#      time instead, naming the value, and the values they accept still render:
#      3b driver.sandboxEnv entries, 3c the managed-mode gateway id, 3d the
#      operator-mode namespace selectors, 3e managed SSH ingress, 3f the sandbox
#      UID/GID, 3g driver.allowDriverConfig and driver.resourceAdmission (types, and
#      no empty label set while admission is enabled); and 3h
#      gateway settings that cannot work: the in-pod gateway without the Service
#      sandboxes dial or without sandbox-JWT keys, and the provider hook without
#      the gateway's Service, against a TLS gateway, or against an OIDC gateway without a client secret;
#   4. the chart's NetworkPolicies: exactly one selects OpenShell sandbox pods, the
#      mirror of upstream's SSH-ingress restriction, present in shared mode with the
#      in-pod gateway only; in managed mode the driver applies it instead, so the
#      driver's managed SSH ingress settings are asserted there (on by default with
#      the in-pod gateway, naming its own pod);
#      the rest select only the chart's own pods. Upstream fences sandboxes per
#      namespace and NetworkPolicies are additive, so any other policy could only
#      widen that fence. The driver pod's egress is DNS and 443, plus the port of
#      driver.otlpEndpoint when one is set;
#   5. the RBAC the driver's ServiceAccount is granted, by bindings, is exactly
#      upstream's rules plus the Kyma layer's for that render: nothing missing and
#      nothing extra, per scope, in every workspace mode and option combination the
#      table names, including the Secrets the driver may read;
#   6. values.yaml's upstream.version equals the tag Cargo.toml pins, and 6b the
#      gateway endpoint sandboxes dial takes its scheme from gateway.tls.enabled, with
#      the PKI hook's client TLS Secret as the driver's default under TLS;
#   7. providers follow upstream's profile model: no template calls the removed
#      `openshell inference`; the chart renders a provider profile with exactly the
#      configured endpoint and binaries; the hook installs the pinned CLI, checks it
#      against the release checksums, keeps the API key out of its script, and mounts
#      that profile; sandboxes receive the endpoint and model; and 7b an endpoint,
#      model or binaries list the driver or upstream would refuse (a comma, a URL
#      that is not plain http(s) to a host name, credentials in the URL, nothing
#      listed) fails the render, naming the value and never echoing credentials.
#   8. remote access (gatewayIngress): values that cannot work (no OIDC, no domain, a
#      host outside it, a gateway without TLS or with a client CA, service hosts
#      without an allowlist, a malformed CIDR, one OIDC role without the other) fail
#      the render; the gateway serves TLS on its usual port, with a certificate that
#      names this release's Service; the Istio routes, the TLS rule from the ingress
#      gateway to the pod and the policies are exactly the documented ones; the
#      ingress gateway's namespace gets nothing but those policies, the chart CA's
#      public certificate and the right of one Job to write it; and the provider
#      hook authenticates with the client-credentials grant under OIDC.
#      8b: in every render, nothing applies to the shared ingress gateway as a whole:
#      no RequestAuthentication, and no AuthorizationPolicy rule without this
#      release's hosts.
#      8c: DENY policies with source addresses are refused on an ingress gateway that
#      has TCP or TLS-passthrough servers, where Istio would apply them without the host.
#   9. upstream v0.1.3's additions: the gateway's OCSF audit log renders as upstream
#      renders it ([openshell.gateway.ocsf_log], refusing what the gateway refuses),
#      with extra volumes to keep it; and the cluster-scoped RBAC can be left to a
#      cluster admin (rbac.clusterScoped), as upstream's chart allows.
#  11. the gateway's credential storage key-encryption key comes from a retained Secret,
#      chart-generated or named (upstream's server.credentialStorage), never from a file on
#      the gateway-state emptyDir, so stored provider credentials survive a pod restart.
# Needs helm, python3 with PyYAML, and network access (for check 1).
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=scripts/proto-lib.sh
. "${SCRIPT_DIR}/proto-lib.sh"

ROOT=$(git rev-parse --show-toplevel)
CHART="$ROOT/deploy/helm/openshell-driver-kyma"
KYMA_ARGS="$ROOT/crates/openshell-driver-kyma/src/kyma_args.rs"
ALL_OPTIONS="$SCRIPT_DIR/testdata/chart-all-options.yaml"
WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT

"$SCRIPT_DIR/check-upstream-args.sh" --print-env >"$WORK/upstream-env.txt"
pinned_upstream_tag >"$WORK/pinned-tag.txt"

# render_as RELEASE [helm args...]. The in-pod gateway runs in every render, with
# what it needs to work (3h): its Service, which sandboxes dial, and sandbox JWT,
# which is also where the gateway TOML carries a gateway_id (check 2).
render_as() {
	local release=$1
	shift
	helm template "$release" "$CHART" --set gateway.enabled=true --set gateway.sandboxJwt.enabled=true \
		--set gatewayService.enabled=true "$@"
}

# try NAME EXPECT RELEASE [helm args...]: render, and keep the output, the error
# text, the exit status and the text a failing render must contain (EXPECT) for
# the checks below. A render that fails is data here, not an error.
try() {
	local name=$1 expect=$2 release=$3 rc=0
	shift 3
	render_as "$release" "$@" >"$WORK/$name.yaml" 2>"$WORK/$name.err" || rc=$?
	printf '%s' "$rc" >"$WORK/$name.rc"
	printf '%s' "$expect" >"$WORK/$name.expect"
}

for mode in shared managed; do
	for allow in true false; do
		extra=()
		[[ $mode == managed ]] && extra=(--set gateway.sandboxJwt.gatewayId=gw)
		render_as t --set "driver.workspaceMode=$mode" --set "driver.allowDriverConfig=$allow" \
			${extra[@]+"${extra[@]}"} >"$WORK/render-$mode-$allow.yaml"
	done
done
# 2. Resource admission: off; custom labels, one of them the workspace placeholder;
# and off with an explicitly empty map, which must reach both sides as empty, not as
# upstream's built-in labels.
render_as t --set driver.resourceAdmission.enabled=false >"$WORK/render-admission-off.yaml"
# shellcheck disable=SC2016 # ${workspace} is upstream's literal placeholder, not a shell variable
render_as t --set-json 'driver.resourceAdmission.requiredLabels={"example.com/approved":"yes","example.com/team":"${workspace}"}' \
	>"$WORK/render-admission-labels.yaml"
render_as t --set driver.resourceAdmission.enabled=false --set-json 'driver.resourceAdmission.requiredLabels={}' \
	>"$WORK/render-admission-empty.yaml"

# 1. Every option set at once.
try good-all-options '' t -f "$ALL_OPTIONS"

# 3b. Entries the driver's startup validation rejects (a comma, no `=`, an empty
# key, a reserved OPENSHELL_ key) must fail the render, naming the entry. They go
# in with --set-json: `--set driver.sandboxEnv[0]=A=1,2` never reaches the chart,
# helm's own parser stops at the comma with `key "2" has no value`.
n=0
for entry in 'A=1,2' 'NO_EQUALS' '=value' 'OPENSHELL_FOO=bar' 'my.flag=1' 'X-Y=1' '1VAR=1' 'A=line\nbreak'; do
	try "bad-3b-$n" "$entry" t --set-json "driver.sandboxEnv=[\"$entry\"]"
	n=$((n + 1))
done
# ...and the two shapes it does accept: a value with `=` in it, and the one
# reserved key upstream keeps.
try good-3b-env '' t --set-json 'driver.sandboxEnv=["OPENSHELL_LOG_LEVEL=debug","OPTS=a=b"]'

# 3c. Managed mode: upstream refuses a gateway id that is not a DNS-1123 label, or
# longer than 33 characters ("openshell-<id>-" plus a 19-character workspace name
# must fit 63). The default id is the release fullname, so a long release name
# alone crash-loops the driver.
id33=$(printf '%033d' 0 | tr 0 a)
id34=$(printf '%034d' 0 | tr 0 a)
try bad-3c-too-long "$id34" t --set driver.workspaceMode=managed --set "gateway.sandboxJwt.gatewayId=$id34"
try bad-3c-long-release 'prod-sandboxes-openshell-driver-kyma' prod-sandboxes --set driver.workspaceMode=managed
try bad-3c-not-a-label 'Bad_ID' t --set driver.workspaceMode=managed --set gateway.sandboxJwt.gatewayId=Bad_ID
# Upstream v0.1.7: the OCSF schema version is deprecated and ignored, so it renders
# alone; the OTLP protocols are clap enums and the client certificate and key
# `requires` each other (openshell-core sandbox_env.rs SupervisorOtlpArgs). The pod
# annotation/label allowlists refuse malformed entries and the reserved domains
# (config.rs validate_pod_metadata_allowlist).
try good-3d-ocsf '' t --set driver.otlpOcsfEndpoint=http://c.example:4317 --set driver.otlpOcsfSchemaVersion=1.3
try good-3d-ocsf-version-alone '' t --set driver.otlpOcsfSchemaVersion=1.3
try good-3d-otlp-protocols '' t --set driver.otlpEndpoint=http://c.example:4318 --set driver.otlpProtocol=http/protobuf \
	--set driver.otlpOcsfEndpoint=http://c.example:4317 --set driver.otlpOcsfProtocol=grpc \
	--set driver.otlpAgentEndpoint=http://c.example:4318 --set driver.otlpAgentProtocol=http/protobuf
try bad-3d-pullsecrets-no-driver-config 'allowDriverConfigImagePullSecrets requires driver.allowDriverConfig=true' t --set driver.allowDriverConfigImagePullSecrets=true
try bad-3d-pullsecrets-no-admission 'allowDriverConfigImagePullSecrets requires driver.resourceAdmission.enabled=true' t --set driver.allowDriverConfig=true --set driver.allowDriverConfigImagePullSecrets=true --set driver.resourceAdmission.enabled=false
try bad-3d-pullsecrets-no-workspace-label 'allowDriverConfigImagePullSecrets requires a driver.resourceAdmission.requiredLabels value' t --set driver.allowDriverConfig=true --set driver.allowDriverConfigImagePullSecrets=true --set driver.resourceAdmission.requiredLabels.a=b
try bad-3d-otlp-protocol 'driver.otlpProtocol must be empty, grpc or http/protobuf, got "http"' t --set driver.otlpProtocol=http
try bad-3d-otlp-ocsf-protocol 'driver.otlpOcsfProtocol must be empty, grpc or http/protobuf' t --set driver.otlpOcsfProtocol=HTTP
try bad-3d-otlp-agent-protocol 'driver.otlpAgentProtocol must be empty, grpc or http/protobuf' t --set driver.otlpAgentProtocol=json
try bad-3d-otlp-cert-alone 'driver.otlpCertFile and driver.otlpKeyFile must be set together' t --set driver.otlpCertFile=/tls/tls.crt
try bad-3d-otlp-key-alone 'driver.otlpCertFile and driver.otlpKeyFile must be set together' t --set driver.otlpKeyFile=/tls/tls.key
try good-3d-allowlist '' t --set 'driver.allowedPodAnnotations={example.com/team,example.org/*,plain-key}' \
	--set 'driver.allowedPodLabels={example.com/cost-center}'
try bad-3d-allowlist-reserved 'reserved for OpenShell' t --set 'driver.allowedPodAnnotations={openshell.ai/x}'
try bad-3d-allowlist-reserved-sub 'reserved for OpenShell' t --set 'driver.allowedPodLabels={foo.agents.x-k8s.io/*}'
try bad-3d-allowlist-wildcard-path 'wildcard entries must be' t --set 'driver.allowedPodLabels={example.com/a/*}'
try bad-3d-allowlist-name 'invalid key name' t --set 'driver.allowedPodAnnotations={example.com/-bad}'
try good-3c-33-chars '' t --set driver.workspaceMode=managed --set "gateway.sandboxJwt.gatewayId=$id33"
# A long release name is fine outside managed mode.
try good-3c-shared-long-release '' prod-sandboxes

# 3d. Operator mode takes exactly one of the label and the ConfigMap.
try bad-3d-neither 'requires exactly one of driver.operatorNamespaceLabel' t --set driver.workspaceMode=operator
try bad-3d-both 'not both' t --set driver.workspaceMode=operator \
	--set driver.operatorNamespaceLabel=team=a --set driver.operatorNamespaceConfigMap.name=ns
try good-3d-label '' t --set driver.workspaceMode=operator --set driver.operatorNamespaceLabel=team=a
try good-3d-configmap '' t --set driver.workspaceMode=operator --set driver.operatorNamespaceConfigMap.name=ns

# 3e. Managed SSH ingress needs a gateway namespace and a pod selector, in managed
# mode only. The guard reads the effective values: with the in-pod gateway both
# default to its own pod, so the refusals need an external gateway.
try bad-3e-no-namespace 'driver.managedSshIngress.gatewayNamespace' t --set driver.workspaceMode=managed \
	--set gateway.enabled=false \
	--set driver.managedSshIngress.enabled=true --set 'driver.managedSshIngress.gatewayPodSelector[0]=app=gateway'
try bad-3e-no-selector 'driver.managedSshIngress.gatewayPodSelector' t --set driver.workspaceMode=managed \
	--set gateway.enabled=false \
	--set driver.managedSshIngress.enabled=true --set driver.managedSshIngress.gatewayNamespace=gw
try good-3e-shared-unchecked '' t --set driver.managedSshIngress.enabled=true
try good-3e-in-pod-defaults '' t --set driver.workspaceMode=managed --set driver.managedSshIngress.enabled=true

# 3f. A set sandbox UID/GID is a whole number from 1 to 4294967294; unset stays unset.
try bad-3f-uid-zero 'driver.sandboxUid' t --set driver.sandboxUid=0
try bad-3f-gid-zero 'driver.sandboxGid' t --set driver.sandboxGid=0
try bad-3f-fraction 'driver.sandboxUid' t --set-json driver.sandboxUid=1.5
try bad-3f-negative 'driver.sandboxUid' t --set driver.sandboxUid=-1
try bad-3f-too-big 'driver.sandboxUid' t --set driver.sandboxUid=4294967295
try bad-3f-not-a-number 'driver.sandboxUid' t --set-string driver.sandboxUid=abc
try good-3f-bounds '' t --set driver.sandboxUid=1 --set driver.sandboxGid=4294967294
try good-3f-unset '' t

# 3i. driver.socket must be two directories deep: upstream's bind_private requires
# the driver's uid to own the socket's parent, which the driver creates inside
# the emptyDir mounted at the grandparent.
try bad-3i-socket-one-level 'driver.socket' t --set driver.socket=/var/run/openshell-driver.sock
try bad-3i-socket-relative 'driver.socket' t --set driver.socket=run/openshell/driver.sock
try bad-3i-socket-top-level 'driver.socket' t --set driver.socket=/run/openshell/driver.sock
try good-3i-socket-deep '' t --set driver.socket=/run/openshell/sockets/driver.sock

# 3g. driver.allowDriverConfig is a real boolean: a string would render the JSON
# policy as "false", which the driver rejects.
try bad-3g-string 'driver.allowDriverConfig' t --set-string driver.allowDriverConfig=false
try bad-3g-admission-string 'driver.resourceAdmission.enabled' t --set-string driver.resourceAdmission.enabled=false
try bad-3g-labels-list 'driver.resourceAdmission.requiredLabels' t --set-json 'driver.resourceAdmission.requiredLabels=["a=b"]'
# ...and upstream refuses an empty label set while admission is enabled
# (resource_admission.rs:136), in three series: enabled with {} fails; enabled with
# null (upstream's built-in labels) or a non-empty map renders; disabled with {}
# renders, and reaches both sides as empty (check 2).
try bad-3g-admission-empty-labels 'driver.resourceAdmission.requiredLabels' t \
	--set driver.resourceAdmission.enabled=true --set-json 'driver.resourceAdmission.requiredLabels={}'
try good-3g-admission-null-labels '' t --set driver.resourceAdmission.enabled=true --set-json 'driver.resourceAdmission.requiredLabels=null'
try good-3g-admission-some-labels '' t --set driver.resourceAdmission.enabled=true \
	--set-json 'driver.resourceAdmission.requiredLabels={"example.com/approved":"yes"}'
try good-3g-admission-off-empty-labels '' t --set driver.resourceAdmission.enabled=false \
	--set-json 'driver.resourceAdmission.requiredLabels={}'

# 3h. Gateway settings that cannot work. Sandboxes dial the release's Service unless
# driver.gatewayEndpoint names another address, and their supervisors cannot
# bootstrap without the gateway's sandbox-JWT keys.
try bad-3h-gateway-no-service 'gatewayService.enabled' t --set gatewayService.enabled=false
try bad-3h-gateway-no-jwt 'gateway.sandboxJwt.enabled' t --set gateway.sandboxJwt.enabled=false
try good-3h-gateway-endpoint '' t --set gatewayService.enabled=false \
	--set driver.gatewayEndpoint=http://gateway.example:8080

# 7 and 7b. An inference provider. Every value goes in explicitly and as the last
# word on its key: helm applies --set after --set-json, so an override of a --set
# value with --set-json would be ignored. baseUrl and modelId reach the sandboxes'
# environment, which the driver splits on commas, so the chart holds them to the same
# rules as driver.sandboxEnv: no comma, and not empty.
inference_url=http://gateway.llm.svc.cluster.local:8080/anthropic
inference_model=claude-opus-4-7
inference_common=(--set inferenceProvider.enabled=true --set inferenceProvider.type=anthropic
	--set inferenceProvider.credentialSecret.name=creds --set inferenceProvider.credentialSecret.key=api-key)
try bad-7b-url-comma 'http://gateway.llm.svc.cluster.local:8080/a,b' t "${inference_common[@]}" \
	--set-json 'inferenceProvider.baseUrl="http://gateway.llm.svc.cluster.local:8080/a,b"' \
	--set "inferenceProvider.modelId=$inference_model"
try bad-7b-model-comma 'claude-opus,4-7' t "${inference_common[@]}" \
	--set "inferenceProvider.baseUrl=$inference_url" --set-json 'inferenceProvider.modelId="claude-opus,4-7"'
try bad-7b-url-empty 'inferenceProvider.baseUrl' t "${inference_common[@]}" \
	--set inferenceProvider.baseUrl= --set "inferenceProvider.modelId=$inference_model"
try bad-7b-model-empty 'inferenceProvider.modelId' t "${inference_common[@]}" \
	--set "inferenceProvider.baseUrl=$inference_url" --set inferenceProvider.modelId=
try bad-7b-type 'inferenceProvider.type "openai"' t "${inference_common[@]}" \
	--set inferenceProvider.type=openai --set "inferenceProvider.baseUrl=$inference_url" \
	--set "inferenceProvider.modelId=$inference_model"
# bad-7b-url-* : the endpoint becomes the profile's host and port, so it must be a
# plain http(s) URL to a host name, and must not carry credentials (the message must
# not echo them either; check 7 tests that).
inference_try() {
	local name=$1 expect=$2
	shift 2
	try "$name" "$expect" t "${inference_common[@]}" --set "inferenceProvider.modelId=$inference_model" "$@"
}
inference_try bad-7b-url-no-scheme 'http:// or https://' --set inferenceProvider.baseUrl=gateway.llm.svc.cluster.local:8080/anthropic
inference_try bad-7b-url-ftp 'http:// or https://' --set inferenceProvider.baseUrl=ftp://gateway.llm.svc.cluster.local/anthropic
inference_try bad-7b-url-userinfo 'must not carry credentials' \
	--set inferenceProvider.baseUrl=http://user:secretpw@gateway.llm.svc.cluster.local:8080/anthropic
inference_try bad-7b-url-no-host 'has no host' --set inferenceProvider.baseUrl=http:///anthropic
inference_try bad-7b-url-ipv6 'IPv6' --set 'inferenceProvider.baseUrl=http://[::1]:8080/anthropic'
inference_try bad-7b-binaries-empty 'inferenceProvider.binaries' --set "inferenceProvider.baseUrl=$inference_url" \
	--set-json 'inferenceProvider.binaries=[]'
# 3h. The provider hook reaches the in-pod gateway through the release's Service, and
# cannot authenticate to a gateway with OIDC.
inference_try bad-3h-inference-no-service 'gatewayService.enabled' --set "inferenceProvider.baseUrl=$inference_url" \
	--set gatewayService.enabled=false --set driver.gatewayEndpoint=http://gateway.example:8080
inference_try bad-3h-inference-no-gateway 'gateway.enabled' --set "inferenceProvider.baseUrl=$inference_url" \
	--set gateway.enabled=false
# With OIDC the hook needs a client and its secret for the client-credentials grant.
inference_try bad-3h-inference-oidc 'gateway.oidc.clientCredentialsSecret.name' \
	--set "inferenceProvider.baseUrl=$inference_url" \
	--set gateway.oidc.issuer=https://issuer.example --set gateway.oidc.audience=osh-client \
	--set gateway.oidc.clientId=osh-client
inference_try bad-3h-inference-oidc-no-client 'gateway.oidc.clientId' \
	--set "inferenceProvider.baseUrl=$inference_url" \
	--set gateway.oidc.issuer=https://issuer.example --set gateway.oidc.audience=osh-client \
	--set gateway.oidc.clientCredentialsSecret.name=oidc-client
inference_try good-8-inference-oidc '' --set "inferenceProvider.baseUrl=$inference_url" \
	--set gateway.oidc.issuer=https://issuer.example --set gateway.oidc.audience=osh-client \
	--set gateway.oidc.clientId=osh-client --set gateway.oidc.clientCredentialsSecret.name=oidc-client
# A provider with a separate confidential client for the grant (Keycloak): the hook logs in
# with that client, the CLI keeps gateway.oidc.clientId; either one satisfies the hook.
inference_try good-8-inference-oidc-hook-client '' --set "inferenceProvider.baseUrl=$inference_url" \
	--set gateway.oidc.issuer=https://issuer.example --set gateway.oidc.audience=osh-client \
	--set gateway.oidc.clientId=osh-client --set gateway.oidc.clientCredentialsSecret.name=oidc-client \
	--set gateway.oidc.clientCredentialsSecret.clientId=osh-hook
inference_try good-8-inference-oidc-only-hook-client '' --set "inferenceProvider.baseUrl=$inference_url" \
	--set gateway.oidc.issuer=https://issuer.example --set gateway.oidc.audience=osh-client \
	--set gateway.oidc.clientCredentialsSecret.name=oidc-client \
	--set gateway.oidc.clientCredentialsSecret.clientId=osh-hook
# ...and against a gateway with TLS the hook has a path only under OIDC, where it registers
# the gateway and trusts the chart CA. Without OIDC both together fail; TLS alone, the
# provider alone, and both with OIDC render.
inference_try bad-3h-inference-tls 'requires gateway.oidc.issuer' --set "inferenceProvider.baseUrl=$inference_url" \
	--set gateway.tls.enabled=true
inference_try good-8-inference-oidc-tls '' --set "inferenceProvider.baseUrl=$inference_url" \
	--set gateway.oidc.issuer=https://issuer.example --set gateway.oidc.audience=osh-client \
	--set gateway.oidc.clientId=osh-client --set gateway.oidc.clientCredentialsSecret.name=oidc-client \
	--set gateway.tls.enabled=true
try good-3h-tls-no-inference '' t --set gateway.tls.enabled=true
try good-3h-inference-no-tls '' t "${inference_common[@]}" --set "inferenceProvider.baseUrl=$inference_url" \
	--set "inferenceProvider.modelId=$inference_model" --set gateway.tls.enabled=false
# The endpoint and model join what driver.sandboxEnv already sets, in that order.
try good-7-env '' t "${inference_common[@]}" --set "inferenceProvider.baseUrl=$inference_url" \
	--set "inferenceProvider.modelId=$inference_model" --set-json 'driver.sandboxEnv=["OPTS=a=b"]'
# An endpoint without a port gets its scheme's default port in the profile.
try good-7-https '' t "${inference_common[@]}" --set inferenceProvider.baseUrl=https://llm.example.org/anthropic \
	--set "inferenceProvider.modelId=$inference_model"
try good-7-http '' t "${inference_common[@]}" --set inferenceProvider.baseUrl=http://llm.example.org/anthropic \
	--set "inferenceProvider.modelId=$inference_model"
# The binaries in values are the binaries in the profile, and only those.
try good-7-binaries '' t "${inference_common[@]}" --set "inferenceProvider.baseUrl=$inference_url" \
	--set "inferenceProvider.modelId=$inference_model" \
	--set-json 'inferenceProvider.binaries=["/opt/agent/bin/python3","/usr/bin/node"]'

# 8. Remote access (gatewayIngress): the gateway published through the cluster's Istio
# ingress gateway. The names start with good-8/bad-8, so checks 4 and 5 (r*.yaml) skip them.
ingress_common=(--set gatewayIngress.enabled=true --set gatewayIngress.domain=example.org
	--set gateway.oidc.issuer=https://issuer.example --set gateway.oidc.audience=osh-client
	--set gateway.oidc.clientId=osh-client --set gateway.oidc.authOnly=true
	--set gateway.tls.enabled=true)
ingress_services=(--set gatewayIngress.serviceHosts.enabled=true
	--set-json 'gatewayIngress.allowedCidrs=["203.0.113.0/24","2001:db8::/32"]')
try good-8-ingress '' t "${ingress_common[@]}"
try good-8-services '' t "${ingress_common[@]}" "${ingress_services[@]}"
try good-8-host '' t "${ingress_common[@]}" --set gatewayIngress.host=osh.example.org
# Another release name and namespace.
try good-8-long-names '' prod-sandboxes "${ingress_common[@]}" "${ingress_services[@]}" \
	--namespace a-rather-long-release-namespace-name
# RBAC roles instead of authentication-only, and an issuer with neither (upstream's defaults).
try good-8-rbac-roles '' t "${ingress_common[@]}" --set gateway.oidc.authOnly=false \
	--set gateway.oidc.rolesClaim=groups --set gateway.oidc.adminRole=osh-admin --set gateway.oidc.userRole=osh-user
try good-8-oidc-default-roles '' t --set gateway.oidc.issuer=https://issuer.example --set gateway.oidc.audience=osh-client
try bad-8-no-oidc 'REFUSING to publish an unauthenticated gateway' t --set gatewayIngress.enabled=true \
	--set gatewayIngress.domain=example.org
try bad-8-no-client-id 'gateway.oidc.clientId' t "${ingress_common[@]}" --set gateway.oidc.clientId=
try bad-8-no-service 'gatewayService.enabled' t "${ingress_common[@]}" --set gatewayService.enabled=false \
	--set driver.gatewayEndpoint=http://gateway.example:8080
try bad-8-no-domain 'gatewayIngress.domain' t "${ingress_common[@]}" --set gatewayIngress.domain=
try bad-8-wildcard-domain '*.example.org' t "${ingress_common[@]}" --set 'gatewayIngress.domain=*.example.org'
try bad-8-upper-domain 'Example.org' t "${ingress_common[@]}" --set gatewayIngress.domain=Example.org
try bad-8-dot-domain 'example.org.' t "${ingress_common[@]}" --set gatewayIngress.domain=example.org.
try bad-8-host-elsewhere 'openshell.other.org' t "${ingress_common[@]}" --set gatewayIngress.host=openshell.other.org
try bad-8-host-two-labels 'a.b.example.org' t "${ingress_common[@]}" --set gatewayIngress.host=a.b.example.org
try bad-8-host-service-shape 'a--b.example.org' t "${ingress_common[@]}" --set gatewayIngress.host=a--b.example.org
# Behind the ingress gateway the gateway serves TLS, and takes no client certificate:
# the ingress gateway has none to present.
try bad-8-no-tls 'requires gateway.tls.enabled=true' t "${ingress_common[@]}" --set gateway.tls.enabled=false
try bad-8-client-ca 'gateway.tls.clientCa.enabled' t "${ingress_common[@]}" --set gateway.tls.clientCa.enabled=true
# A server TLS Secret under the operator's own name is the one the CA is copied from.
try good-8-pki-names '' t "${ingress_common[@]}" --set gateway.sandboxJwt.serverTlsSecretName=own-server-tls

# 8c. A DENY rule is matched by host only on HTTP servers. For a TCP or TLS-passthrough
# server of the same ingress gateway Istio builds the rule without its hosts (an HTTP-only
# field) and keeps the source addresses: every connection to that server from outside
# allowedCidrs would be refused, whatever application it belongs to. So with DENY and
# allowedCidrs the chart reads the cluster's Gateways and refuses when one on this ingress
# gateway has such a server. `lookup` returns nothing in `helm template`: these renders use
# a copy of the chart in which the lookup is replaced by the value probeGateways.
probe_chart="$WORK/chart-probe"
cp -R "$CHART" "$probe_chart"
python3 - "$probe_chart/templates/_gateway-ingress.tpl" <<'PROBE'
import pathlib, sys
path = pathlib.Path(sys.argv[1])
text = path.read_text()
lookup = '(lookup "networking.istio.io/v1" "Gateway" "" "")'
if text.count(lookup) != 1:
    sys.exit("CHART_RENDER_FAIL: _gateway-ingress.tpl must read the cluster's Gateways with "
             f"{lookup} exactly once, found {text.count(lookup)}")
path.write_text(text.replace(lookup, '(dict "items" .Values.probeGateways)'))
PROBE
probe_try() { # NAME EXPECT [helm args...]: like try, on the chart copy, with remote access on
	local name=$1 expect=$2 rc=0
	shift 2
	helm template t "$probe_chart" --set gateway.enabled=true --set gateway.sandboxJwt.enabled=true \
		--set gatewayService.enabled=true "${ingress_common[@]}" "$@" >"$WORK/$name.yaml" 2>"$WORK/$name.err" || rc=$?
	printf '%s' "$rc" >"$WORK/$name.rc"
	printf '%s' "$expect" >"$WORK/$name.expect"
}
# The Kyma gateway (HTTPS and HTTP), and a Gateway of another gateway deployment.
gateways_http='{"metadata":{"namespace":"kyma-system","name":"kyma-gateway"},"spec":{"selector":{"istio":"ingressgateway","app":"istio-ingressgateway"},"servers":[{"port":{"number":443,"protocol":"HTTPS"},"tls":{"mode":"SIMPLE"}},{"port":{"number":80,"protocol":"HTTP"}}]}},{"metadata":{"namespace":"mesh","name":"eastwest"},"spec":{"selector":{"istio":"eastwestgateway"},"servers":[{"port":{"number":15443,"protocol":"TLS"},"tls":{"mode":"AUTO_PASSTHROUGH"}}]}}'
# ...and two more on this ingress gateway: a TCP server and a TLS-passthrough one.
gateways_tcp='{"metadata":{"namespace":"apps","name":"db-gateway"},"spec":{"selector":{"istio":"ingressgateway"},"servers":[{"port":{"number":5432,"protocol":"TCP"}}]}},{"metadata":{"namespace":"apps","name":"passthrough"},"spec":{"selector":{"istio":"ingressgateway"},"servers":[{"port":{"number":443,"protocol":"HTTPS"},"tls":{"mode":"PASSTHROUGH"}}]}}'
probe_cidrs=(--set-json 'gatewayIngress.allowedCidrs=["203.0.113.0/24"]')
probe_try bad-8c-deny-tcp 'apps/db-gateway port 5432 (TCP)' "${probe_cidrs[@]}" \
	--set-json "probeGateways=[$gateways_http,$gateways_tcp]"
probe_try good-8c-deny-http '' "${probe_cidrs[@]}" --set-json "probeGateways=[$gateways_http]"
# ALLOW rules with HTTP-only fields are skipped on such servers, and without allowedCidrs
# DENY renders no source-address rule.
probe_try good-8c-allow-tcp '' "${probe_cidrs[@]}" --set gatewayIngress.policyAction=ALLOW \
	--set-json "probeGateways=[$gateways_http,$gateways_tcp]"
probe_try good-8c-deny-no-cidrs '' --set-json "probeGateways=[$gateways_http,$gateways_tcp]"
try bad-8-services-no-cidrs 'gatewayIngress.allowedCidrs' t "${ingress_common[@]}" \
	--set gatewayIngress.serviceHosts.enabled=true
try bad-8-cidr 'office' t "${ingress_common[@]}" --set-json 'gatewayIngress.allowedCidrs=["office"]'
# Shapes that look like addresses but are out of range: Istio would reject the policy at
# apply time, after part of the release is installed.
try bad-8-cidr-octet '999.1.1.1/24' t "${ingress_common[@]}" --set-json 'gatewayIngress.allowedCidrs=["999.1.1.1/24"]'
try bad-8-cidr-prefix '203.0.113.0/33' t "${ingress_common[@]}" --set-json 'gatewayIngress.allowedCidrs=["203.0.113.0/33"]'
try bad-8-cidr-v6-prefix '2001:db8::/129' t "${ingress_common[@]}" --set-json 'gatewayIngress.allowedCidrs=["2001:db8::/129"]'
try good-8-cidr-edges '' t "${ingress_common[@]}" --set-json 'gatewayIngress.allowedCidrs=["0.0.0.0/0","255.255.255.255","10.0.0.0/8","::/0","2001:db8::1"]'
# A boolean given as a string is truthy in a template: the chart says so instead of
# failing later with Helm's own type error.
try bad-3h-tls-string 'gateway.tls.enabled must be a boolean' t --set-string gateway.tls.enabled=false
try bad-3h-client-ca-string 'gateway.tls.clientCa.enabled must be a boolean' t --set-string gateway.tls.clientCa.enabled=false
try bad-8-services-port-80 'gateway.grpcPort=80' t "${ingress_common[@]}" "${ingress_services[@]}" \
	--set gateway.grpcPort=80
try bad-8-one-role 'must be set together' t --set gateway.oidc.issuer=https://issuer.example \
	--set gateway.oidc.audience=osh-client --set gateway.oidc.adminRole=osh-admin
try bad-8-auth-only-with-roles 'gateway.oidc.authOnly' t --set gateway.oidc.issuer=https://issuer.example \
	--set gateway.oidc.audience=osh-client --set gateway.oidc.authOnly=true \
	--set gateway.oidc.adminRole=osh-admin --set gateway.oidc.userRole=osh-user

# The policy action follows the ingress gateway: DENY by default, which leaves every other
# host alone; ALLOW only where the gateway already allowlists. Service hosts are published per
# workspace, so no policy or route covers another application's host.
try good-8-allow '' t "${ingress_common[@]}" --set gatewayIngress.policyAction=ALLOW
try good-8-allow-services '' t "${ingress_common[@]}" "${ingress_services[@]}" --set gatewayIngress.policyAction=ALLOW \
	--set-json 'gatewayIngress.serviceHosts.workspaces=["default","team-a"]'
try bad-8-policy-action 'gatewayIngress.policyAction' t "${ingress_common[@]}" --set gatewayIngress.policyAction=allow
# The fence compares the address of the connection the ingress gateway accepted (ipBlocks),
# which no request header can change. sourceAddress=forwarded compares the address Istio
# takes from X-Forwarded-For (remoteIpBlocks), for an ingress gateway behind an HTTP proxy.
try good-8-forwarded '' t "${ingress_common[@]}" "${ingress_services[@]}" --set gatewayIngress.sourceAddress=forwarded
try good-8-allow-forwarded '' t "${ingress_common[@]}" "${ingress_services[@]}" --set gatewayIngress.policyAction=ALLOW \
	--set gatewayIngress.sourceAddress=forwarded
try bad-8-source-address 'gatewayIngress.sourceAddress' t "${ingress_common[@]}" --set gatewayIngress.sourceAddress=xff
try bad-8-workspaces-empty 'gatewayIngress.serviceHosts.workspaces' t "${ingress_common[@]}" "${ingress_services[@]}" \
	--set-json 'gatewayIngress.serviceHosts.workspaces=[]'
try bad-8-workspace-name 'Team_A' t "${ingress_common[@]}" "${ingress_services[@]}" \
	--set-json 'gatewayIngress.serviceHosts.workspaces=["Team_A"]'
try bad-8-workspace-double-hyphen 'a--b' t "${ingress_common[@]}" "${ingress_services[@]}" \
	--set-json 'gatewayIngress.serviceHosts.workspaces=["a--b"]'
# A boolean given as a string is truthy in a template, whatever it says.
try bad-8-auth-only-string 'gateway.oidc.authOnly must be a boolean' t --set gateway.oidc.issuer=https://issuer.example \
	--set gateway.oidc.audience=osh-client --set-string gateway.oidc.authOnly=false
try bad-8-enabled-string 'gatewayIngress.enabled must be a boolean' t --set-string gatewayIngress.enabled=false
try bad-8-services-enabled-string 'gatewayIngress.serviceHosts.enabled must be a boolean' t "${ingress_common[@]}" \
	--set-string gatewayIngress.serviceHosts.enabled=false
# A policy in the ingress gateway's namespace without a selector applies to every workload of the mesh.
try bad-8-selector-empty 'gatewayIngress.ingressSelector' t "${ingress_common[@]}" \
	--set-json 'gatewayIngress.ingressSelector=null'
try bad-8-ingress-namespace-empty 'gatewayIngress.ingressNamespace' t "${ingress_common[@]}" \
	--set gatewayIngress.ingressNamespace=
try bad-8-istio-gateway-empty 'gatewayIngress.istioGateway' t "${ingress_common[@]}" --set gatewayIngress.istioGateway=
# Istio sidecars in sandbox workloads: upstream (v0.1.3 and later) refuses such a workload pod (it
# receives a projected ServiceAccount token), so the option is gone and a values file
# that still sets it fails the render instead of failing every sandbox creation.
try bad-3-istio-inject 'driver.istioInjectSandboxes was removed' t --set driver.istioInjectSandboxes=true
# A 0.9.x values file that still enables the removed APIRule must not lose its route silently.
try bad-8-apirule-leftover 'gatewayApirule' t --set gatewayApirule.enabled=true \
	--set gatewayApirule.host=openshell.example.org

# 9. Upstream v0.1.3's gateway OCSF JSONL log (its chart's server.ocsfLog) and optional
# cluster-scoped RBAC (its chart's rbac.clusterScoped). The names start with good-9/bad-9,
# so checks 4 and 5 (r*.yaml) skip them.
try good-9-ocsf '' t --set gateway.ocsfLog.enabled=true
try good-9-ocsf-never '' t --set gateway.ocsfLog.enabled=true --set gateway.ocsfLog.rotation=never \
	--set gateway.ocsfLog.schemaVersion=1.3 --set gateway.ocsfLog.path=/var/log/openshell/ocsf.jsonl \
	--set gateway.ocsfLog.queueCapacity=500 --set gateway.ocsfLog.queueMaxBytes=1048576 \
	--set-json 'gateway.extraVolumes=[{"name":"ocsf","persistentVolumeClaim":{"claimName":"ocsf-log"}}]' \
	--set-json 'gateway.extraVolumeMounts=[{"name":"ocsf","mountPath":"/var/log/openshell"}]'
try bad-9-ocsf-rotation 'gateway.ocsfLog.rotation' t --set gateway.ocsfLog.enabled=true --set gateway.ocsfLog.rotation=hourly
# Upstream v0.1.11 (_gateway-workload.tpl:22-25): a /tmp the user mounts through the extra mounts
# replaces the chart's own gateway-tmp emptyDir, instead of a second mount at the same path.
try good-9-tmp-mount '' t --set-json 'gateway.extraVolumes=[{"name":"scratch","emptyDir":{"medium":"Memory"}}]' \
	--set-json 'gateway.extraVolumeMounts=[{"name":"scratch","mountPath":"/tmp"}]'
# Upstream v0.1.7 ignores the schema version (deprecated, a warning), and its chart
# no longer checks it.
try good-9-ocsf-schema-deprecated '' t --set gateway.ocsfLog.enabled=true --set-string gateway.ocsfLog.schemaVersion=1.2
try good-9-hostname-hashed '' t --set gateway.serviceHostnameFormat=hashed
try bad-9-hostname-format 'gateway.serviceHostnameFormat must be empty, readable or hashed, got "short"' t --set gateway.serviceHostnameFormat=short
try bad-9-supervisor-network 'supervisor.network.additionalCaConfigMapName is not supported' t \
	--set supervisor.network.additionalCaConfigMapName=destination-ca
try bad-9-ocsf-path 'gateway.ocsfLog.path' t --set gateway.ocsfLog.enabled=true --set gateway.ocsfLog.path=
try bad-9-ocsf-queue 'gateway.ocsfLog.queueCapacity' t --set gateway.ocsfLog.enabled=true --set gateway.ocsfLog.queueCapacity=0
try bad-9-ocsf-max-files 'gateway.ocsfLog.maxFiles' t --set gateway.ocsfLog.enabled=true --set gateway.ocsfLog.maxFiles=0
try bad-9-ocsf-enabled-string 'gateway.ocsfLog.enabled must be a boolean' t --set-string gateway.ocsfLog.enabled=false
# 10. Upstream's gateway-wide gRPC rate limit (its chart's server.grpcRateLimit): both values
# positive, or both 0 to leave it off; upstream's chart refuses anything else. Since v0.1.4
# it also bounds the gateway's unauthenticated reflection service.
try good-10-rate-limit '' t --set gateway.grpcRateLimit.requests=120 --set gateway.grpcRateLimit.windowSeconds=60
try bad-10-rate-limit-one 'gateway.grpcRateLimit requires both requests and windowSeconds' t --set gateway.grpcRateLimit.requests=120
try bad-10-rate-limit-negative 'must not be negative' t --set gateway.grpcRateLimit.requests=-1 --set gateway.grpcRateLimit.windowSeconds=60
# 11. The credential storage key-encryption key (upstream's server.credentialStorage): a
# retained, chart-generated Secret by default, or the operator's own Secret.
try good-11-kek-existing '' t --set gateway.credentialStorage.existingSecret=my-kek
try bad-11-kek-existing-name 'gateway.credentialStorage.existingSecret must be a valid Kubernetes Secret name' t \
	--set gateway.credentialStorage.existingSecret=Not_A_Name
try good-9-no-cluster-rbac '' t --set rbac.clusterScoped.create=false
try good-9-no-cluster-rbac-managed '' t --set driver.workspaceMode=managed --set gateway.sandboxJwt.gatewayId=gw \
	--set rbac.clusterScoped.create=false
try good-9-cluster-rbac-names '' t --set rbac.clusterScoped.clusterRoleName=osh-driver \
	--set rbac.clusterScoped.clusterRoleBindingName=osh-driver-binding
try bad-9-cluster-rbac-string 'rbac.clusterScoped.create must be a boolean' t --set-string rbac.clusterScoped.create=false

# 4 and 5. Renders for the NetworkPolicy and RBAC checks. Named rbac-*, so check 2's
# render-*.yaml glob skips them, and check 4's r*.yaml glob takes them.
# Managed with an explicit PSA level (which labels namespaces) and without one, and operator mode.
render_as t --set driver.workspaceMode=managed --set gateway.sandboxJwt.gatewayId=gw \
	--set driver.workspacePsaLevel=baseline >"$WORK/rbac-managed-psa.yaml"
render_as t --set driver.workspaceMode=managed --set gateway.sandboxJwt.gatewayId=gw \
	--set driver.workspacePsaLevel="" >"$WORK/rbac-managed-no-psa.yaml"
render_as t --set driver.workspaceMode=operator --set driver.operatorNamespaceLabel=team=a \
	>"$WORK/rbac-operator.yaml"
# Managed SSH ingress, which makes the driver write a NetworkPolicy in every workspace:
# on by default with the in-pod gateway and networkPolicy.enabled (every managed render
# above), here with an explicit namespace and selector, and off when networkPolicy is,
# with an external gateway, or when disabled explicitly.
render_as t --set driver.workspaceMode=managed --set gateway.sandboxJwt.gatewayId=gw \
	--set driver.managedSshIngress.enabled=true --set driver.managedSshIngress.gatewayNamespace=gw-ns \
	--set 'driver.managedSshIngress.gatewayPodSelector[0]=app=gateway' >"$WORK/rbac-managed-ssh.yaml"
render_as t --set driver.workspaceMode=managed --set gateway.sandboxJwt.gatewayId=gw \
	--set networkPolicy.enabled=false >"$WORK/rbac-managed-no-netpol.yaml"
render_as t --set driver.workspaceMode=managed --set gateway.sandboxJwt.gatewayId=gw \
	--set gateway.enabled=false >"$WORK/rbac-managed-no-gateway.yaml"
render_as t --set driver.workspaceMode=managed --set gateway.sandboxJwt.gatewayId=gw \
	--set driver.managedSshIngress.enabled=false >"$WORK/rbac-managed-ssh-off.yaml"
# The Secrets the driver stages into workspace namespaces: a client TLS Secret and
# image-pull Secrets. The pull list repeats a name, repeats the TLS name and holds
# an empty entry, so each render also proves the deduplication and the skip.
secret_values=(--set driver.clientTlsSecretName=client-tls
	--set-json 'driver.sandboxImagePullSecrets=["pull-a","pull-b","client-tls","pull-a",""]')
render_as t "${secret_values[@]}" >"$WORK/rbac-shared-secrets.yaml"
render_as t --set driver.workspaceMode=managed --set gateway.sandboxJwt.gatewayId=gw \
	"${secret_values[@]}" >"$WORK/rbac-managed-secrets.yaml"
render_as t --set driver.workspaceMode=operator --set driver.operatorNamespaceLabel=team=a \
	"${secret_values[@]}" >"$WORK/rbac-operator-secrets.yaml"
# Gateway TLS: the endpoint turns https and the driver defaults to the PKI hook's client
# TLS Secret, which managed and operator mode stage into workspaces; an explicit
# driver.clientTlsSecretName still wins.
render_as t --set gateway.tls.enabled=true >"$WORK/rbac-shared-tls.yaml"
render_as t --set gateway.tls.enabled=true --set driver.workspaceMode=managed \
	--set gateway.sandboxJwt.gatewayId=gw >"$WORK/rbac-managed-tls.yaml"
render_as t --set gateway.tls.enabled=true --set driver.workspaceMode=operator \
	--set driver.operatorNamespaceLabel=team=a --set driver.clientTlsSecretName=own-tls >"$WORK/rbac-operator-tls.yaml"
# NetworkPolicies off; an external gateway (the chart's default gateway.enabled=false,
# which render_as overrides); and the bedrock bridge, which has a NetworkPolicy of its own.
render_as t --set networkPolicy.enabled=false >"$WORK/rbac-shared-no-netpol.yaml"
# v0.1.14: the caller image-pull Secret opt-in adds Secret get to the shared-mode Role
# (role.yaml's allowImagePullSecrets rule) and passes the driver flag.
render_as t --set driver.allowDriverConfig=true --set driver.allowDriverConfigImagePullSecrets=true \
	>"$WORK/rbac-shared-pullsecrets.yaml"
# OTLP trace export: the driver pod may reach the collector's port; 80 and 443 are the
# schemes' defaults, and an endpoint without a scheme, which upstream cannot export to,
# opens nothing. (The all-options render names port 4317.)
render_as t --set driver.otlpEndpoint=https://collector.example >"$WORK/rbac-otlp-https.yaml"
render_as t --set driver.otlpEndpoint=http://collector.example >"$WORK/rbac-otlp-http.yaml"
render_as t --set driver.otlpEndpoint=collector.example:4317 >"$WORK/rbac-otlp-no-scheme.yaml"
render_as t --set driver.otlpEndpoint=http://collector.example:4317 --set networkPolicy.enabled=false \
	>"$WORK/rbac-otlp-no-netpol.yaml"
render_as t --set gateway.enabled=false >"$WORK/rbac-shared-no-gateway.yaml"
# Operator-supplied egress for the driver+gateway pod, appended to the chart's own rules:
# for example an OIDC issuer published through this cluster's own ingress gateway, which a
# CNI that applies policy after DNAT sees on the ingress pod's port, not on 443.
render_as t --set-json 'networkPolicy.extraEgress=[{"to":[{"namespaceSelector":{"matchLabels":{"kubernetes.io/metadata.name":"istio-system"}},"podSelector":{"matchLabels":{"istio":"ingressgateway"}}}],"ports":[{"protocol":"TCP","port":8443}]}]' \
	>"$WORK/rbac-extra-egress.yaml"
try bad-4-extra-egress-string 'networkPolicy.extraEgress' t --set networkPolicy.extraEgress=istio-system
render_as t --set bedrockBridge.enabled=true --set bedrockBridge.sap.serviceKeySecret.name=sap-key \
	--set bedrockBridge.singleDeploymentId=deployment >"$WORK/rbac-bedrock-bridge.yaml"
# An inference provider, whose hook has a Role of its own that must not reach the driver.
render_as t "${inference_common[@]}" --set "inferenceProvider.baseUrl=$inference_url" \
	--set "inferenceProvider.modelId=$inference_model" >"$WORK/rbac-inference.yaml"

python3 - "$WORK" "$CHART" "$KYMA_ARGS" "$ALL_OPTIONS" <<'PY'
import base64, glob, json, pathlib, re, sys
import yaml

work, chart, kyma_args, all_options = (pathlib.Path(a) for a in sys.argv[1:5])
failures = []

def docs(path):
    return [d for d in yaml.safe_load_all(path.read_text()) if d]

def driver_container(documents):
    for d in documents:
        if d.get("kind") == "Deployment":
            for c in d["spec"]["template"]["spec"]["containers"]:
                if c["name"] == "driver":
                    return c
    raise SystemExit("no driver container rendered")

def first_line(text):
    return " ".join(text.split())[:240]

def rendered(name):
    """The driver container's environment of a render that must have succeeded,
    or None after recording why it did not."""
    rc = (work / f"{name}.rc").read_text()
    if rc != "0":
        failures.append(f"{name}: expected the render to succeed, it failed: "
                        + first_line((work / f"{name}.err").read_text()))
        return None
    return {e["name"]: e.get("value") for e in driver_container(docs(work / f"{name}.yaml")).get("env", [])}

# 1. every upstream and Kyma option is an environment variable of the driver
# container when every option is set, so each is reachable from values.
upstream_names = (work / "upstream-env.txt").read_text().split()
kyma_names = list(dict.fromkeys(
    re.findall(r'env\s*=\s*"(OPENSHELL_KYMA_[A-Z0-9_]+)"', kyma_args.read_text())))
if not upstream_names:
    failures.append("check-upstream-args.sh --print-env listed no upstream options")
if not kyma_names:
    failures.append(f'found no env = "OPENSHELL_KYMA_..." attribute in {kyma_args.name}')
all_env = rendered("good-all-options")
if all_env is not None:
    missing = [n for n in upstream_names + kyma_names if n not in all_env]
    if missing:
        failures.append("options not emitted by a render that sets every option: " + ", ".join(missing))
    # A values-file number must reach the driver as digits (Go prints float64 as 1.00074e+09).
    for name, want in (("OPENSHELL_K8S_SANDBOX_UID", "1000740000"), ("OPENSHELL_K8S_SANDBOX_GID", "1000740001")):
        if all_env.get(name) != want:
            failures.append(f"{name}={all_env.get(name)!r} in the all-options render, want {want!r}")

# 2. gateway and driver agree on the whole admission policy, and it is the one values
# set. Both sides are reduced to upstream's effective DriverAdmissionConfig
# (openshell-core src/resource_admission.rs): allow_driver_config defaults to false,
# resource_admission.enabled to true, and required_labels, when absent, to the
# built-in pair; unknown fields are refused, as upstream's deny_unknown_fields does.
BUILTIN_LABELS = {"openshell.ai/sandbox-attachable": "true",
                  "openshell.ai/sandbox-attachable-workspace": "${workspace}"}
CUSTOM_LABELS = {"example.com/approved": "yes", "example.com/team": "${workspace}"}
# render -> (allow_driver_config, resource_admission.enabled, required_labels)
EXPECTED_POLICY = {
    "render-shared-true": (True, True, BUILTIN_LABELS),
    "render-shared-false": (False, True, BUILTIN_LABELS),
    "render-managed-true": (True, True, BUILTIN_LABELS),
    "render-managed-false": (False, True, BUILTIN_LABELS),
    "render-admission-off": (False, False, BUILTIN_LABELS),
    "render-admission-labels": (False, True, CUSTOM_LABELS),
    "render-admission-empty": (False, False, {}),
}
TOML_KEY = r'(?:[A-Za-z0-9_-]+|"(?:[^"\\]|\\.)*")'
TOML_VALUE = r'(?:true|false|-?[0-9]+|"(?:[^"\\]|\\.)*")'

def toml_tables(text, where):
    """{table: {key: value}} of the simple TOML the chart renders: [table] headers,
    and `key = value` lines with a bare or quoted key and a boolean, integer or
    quoted string value. Any other line is a failure, so nothing can hide from check 2."""
    tables, current = {}, None
    for line in text.splitlines():
        line = line.strip()
        if not line or line.startswith("#"):
            continue
        header = re.fullmatch(r"\[([A-Za-z0-9_.-]+)\]", line)
        if header:
            current = tables.setdefault(header.group(1), {})
            continue
        pair = re.fullmatch(rf"({TOML_KEY})\s*=\s*({TOML_VALUE})", line)
        if not pair or current is None:
            failures.append(f"{where}: gateway TOML line check 2 cannot read: {line!r}")
            continue
        key, value = pair.groups()
        current[json.loads(key) if key.startswith('"') else key] = (
            value == "true" if value in ("true", "false") else json.loads(value))
    return tables

def effective_policy(allow, admission, labels, where, side):
    if not isinstance(allow, bool) or not isinstance(admission.get("enabled", True), bool):
        failures.append(f"{where}: the {side} admission policy has a non-boolean flag: {allow!r}, {admission!r}")
    return (allow, admission.get("enabled", True), BUILTIN_LABELS if labels is None else labels)

for render in sorted(work.glob("render-*.yaml")):
    expected = EXPECTED_POLICY.get(render.stem)
    if expected is None:
        failures.append(f"{render.name}: no expected admission policy in check 2's table")
        continue
    documents = docs(render)
    toml = next(d["data"]["gateway.toml"] for d in documents
                if d.get("kind") == "ConfigMap" and "gateway.toml" in d.get("data", {}))
    tables = toml_tables(toml, render.name)
    kyma = tables.get("openshell.drivers.kyma", {})
    toml_admission = tables.get("openshell.drivers.kyma.resource_admission", {})
    extra = (set(kyma) - {"socket_path", "allow_driver_config"}) | (set(toml_admission) - {"enabled"})
    if extra:
        failures.append(f"{render.name}: unexpected keys in the gateway's kyma driver tables: {sorted(extra)}")
    gateway_side = effective_policy(kyma.get("allow_driver_config", False), toml_admission,
                                    tables.get("openshell.drivers.kyma.resource_admission.required_labels"),
                                    render.name, "gateway")
    env = {e["name"]: e.get("value") for e in driver_container(documents).get("env", [])}
    policy = json.loads(env.get("OPENSHELL_DRIVER_ADMISSION_CONFIG_JSON") or "null")
    if not isinstance(policy, dict):
        failures.append(f"{render.name}: OPENSHELL_DRIVER_ADMISSION_CONFIG_JSON is not a JSON object: {policy!r}")
        continue
    json_admission = policy.get("resource_admission", {})
    extra = (set(policy) - {"allow_driver_config", "resource_admission"}) | (
        set(json_admission) - {"enabled", "required_labels"})
    if extra:
        failures.append(f"{render.name}: unknown fields in the driver's admission JSON, which upstream refuses: {sorted(extra)}")
    driver_side = effective_policy(policy.get("allow_driver_config", False), json_admission,
                                   json_admission.get("required_labels"), render.name, "driver")
    if not (gateway_side == driver_side == expected):
        failures.append(f"{render.name}: admission policy (allow_driver_config, enabled, required_labels) "
                        f"gateway={gateway_side}, driver={driver_side}, values={expected}")
    # upstream's chart derives the gateway's and the driver's gateway_id from one value
    jwt_id = re.search(r'^\s*gateway_id\s*=\s*"([^"]*)"', toml, re.M)
    if not jwt_id or env.get("OPENSHELL_GATEWAY_ID") != jwt_id.group(1):
        failures.append(f"{render.name}: driver OPENSHELL_GATEWAY_ID={env.get('OPENSHELL_GATEWAY_ID')!r} "
                        f"differs from the gateway's gateway_id={jwt_id and jwt_id.group(1)!r}")

# 3. no args on the driver, removed values gone
if "args" in driver_container(docs(work / "render-shared-true.yaml")):
    failures.append("the driver container still passes command-line args")
removed = ["supervisorBinaryPath", "supervisorMountPath", "gpuSupport", "enableNetworkPolicy",
           "telemetryEnabled", "stopTimeoutSecs", "driverConfigAllowVolumes",
           "operatorNamespaceAllowlist", "gatewayId"]
values = (chart / "values.yaml").read_text()
driver_values = (yaml.safe_load(values) or {}).get("driver", {})
still = [k for k in removed if k in driver_values]
if still:
    failures.append("removed values still in values.yaml: " + ", ".join(still))

# 3i. the socket's grandparent is the shared emptyDir in BOTH containers: upstream's
# bind_private makes the driver create and own the parent (chmod 0700), and the
# gateway (same uid) dials the socket through it.
for d in docs(work / "render-shared-true.yaml"):
    if d.get("kind") != "Deployment":
        continue
    pod = d["spec"]["template"]["spec"]
    env = {e["name"]: e.get("value") for e in driver_container([d]).get("env", [])}
    sock = env.get("OPENSHELL_COMPUTE_DRIVER_SOCKET") or ""
    grand = str(pathlib.PurePosixPath(sock).parent.parent)
    if sock.count("/") < 4:
        failures.append(f"OPENSHELL_COMPUTE_DRIVER_SOCKET={sock!r} is not three directories deep")
    for c in pod["containers"]:
        if c["name"] not in ("driver", "gateway"):
            continue
        mounts = {m["name"]: m["mountPath"] for m in c.get("volumeMounts", [])}
        if mounts.get("socket-dir") != grand:
            failures.append(f"{c['name']} mounts socket-dir at {mounts.get('socket-dir')!r}, "
                            f"expected the socket's grandparent {grand!r}")
    if not any(v.get("name") == "socket-dir" and "emptyDir" in v for v in pod.get("volumes", [])):
        failures.append("socket-dir is not an emptyDir")

# 3b-3i and 7b. values upstream or the driver would refuse fail the render, naming the value
bad_cases = sorted(pathlib.Path(p).stem for p in glob.glob(str(work / "bad-*.rc")))
if not bad_cases:
    failures.append("no refused-value cases were rendered")
for name in bad_cases:
    rc = (work / f"{name}.rc").read_text()
    expect = (work / f"{name}.expect").read_text()
    err = (work / f"{name}.err").read_text()
    if rc == "0":
        failures.append(f"{name}: rendered, but the driver or upstream would refuse it at startup")
    elif expect not in err:
        failures.append(f"{name}: failed the render without naming {expect!r}: " + first_line(err))

env = rendered("good-3b-env")
if env is not None and env.get("OPENSHELL_KYMA_SANDBOX_ENV") != "OPENSHELL_LOG_LEVEL=debug,OPTS=a=b":
    failures.append("valid driver.sandboxEnv entries did not reach OPENSHELL_KYMA_SANDBOX_ENV: "
                    f"{env.get('OPENSHELL_KYMA_SANDBOX_ENV')!r}")

env = rendered("good-3c-33-chars")
if env is not None and env.get("OPENSHELL_GATEWAY_ID") != "a" * 33:
    failures.append(f"a 33-character gateway id did not reach the driver: {env.get('OPENSHELL_GATEWAY_ID')!r}")
rendered("good-3c-shared-long-release")

env = rendered("good-3d-label")
if env is not None and (env.get("OPENSHELL_OPERATOR_NAMESPACE_LABEL") != "team=a"
                        or "OPENSHELL_OPERATOR_NAMESPACE_FILE" in env):
    failures.append("operator mode with only a label did not emit only OPENSHELL_OPERATOR_NAMESPACE_LABEL")
env = rendered("good-3d-configmap")
if env is not None and (env.get("OPENSHELL_OPERATOR_NAMESPACE_FILE") != "/etc/openshell-operator-namespaces/namespaces"
                        or "OPENSHELL_OPERATOR_NAMESPACE_LABEL" in env):
    failures.append("operator mode with only a ConfigMap did not emit only OPENSHELL_OPERATOR_NAMESPACE_FILE")

rendered("good-3e-shared-unchecked")
for name in ("good-3g-admission-null-labels", "good-3g-admission-some-labels", "good-3g-admission-off-empty-labels",
             "good-3h-tls-no-inference", "good-3h-inference-no-tls"):
    rendered(name)
env = rendered("good-3h-gateway-endpoint")
if env is not None and env.get("OPENSHELL_GRPC_ENDPOINT") != "http://gateway.example:8080":
    failures.append(f"driver.gatewayEndpoint did not reach the driver: {env.get('OPENSHELL_GRPC_ENDPOINT')!r}")
env = rendered("good-3e-in-pod-defaults")
if env is not None and (env.get("OPENSHELL_MANAGED_SSH_INGRESS_ENABLED") != "true"
                        or not env.get("OPENSHELL_MANAGED_SSH_GATEWAY_NAMESPACE")
                        or not env.get("OPENSHELL_MANAGED_SSH_GATEWAY_POD_SELECTOR")):
    failures.append("managed SSH ingress enabled with the in-pod gateway did not default its gateway "
                    f"namespace and pod selector: {env}")

env = rendered("good-3f-bounds")
if env is not None and (env.get("OPENSHELL_K8S_SANDBOX_UID"), env.get("OPENSHELL_K8S_SANDBOX_GID")) != ("1", "4294967294"):
    failures.append("the sandbox UID/GID bounds did not reach the driver as digits: "
                    f"{env.get('OPENSHELL_K8S_SANDBOX_UID')!r}, {env.get('OPENSHELL_K8S_SANDBOX_GID')!r}")
env = rendered("good-3f-unset")
if env is not None and ("OPENSHELL_K8S_SANDBOX_UID" in env or "OPENSHELL_K8S_SANDBOX_GID" in env):
    failures.append("an unset sandbox UID/GID was still passed to the driver")

# Checks 4 and 5 need the sandbox namespace and the Deployment that runs the driver.
# Empty means the release namespace of each render.
sandbox_namespace = (yaml.safe_load(values) or {}).get("namespace")

def driver_deployment(documents, where):
    """The Deployment whose pod runs the driver, or None after recording why not."""
    for d in documents:
        if d.get("kind") == "Deployment" and any(
                c["name"] == "driver" for c in d["spec"]["template"]["spec"]["containers"]):
            return d
    failures.append(f"{where}: no Deployment with a driver container was rendered")
    return None

# 4. NetworkPolicies. Upstream's driver fences sandbox pods per namespace, and
# NetworkPolicies are additive, so a chart policy selecting them can only widen the
# fence. The exception is upstream's own SSH-ingress restriction, which the chart
# mirrors in shared mode (deploy/helm/openshell/templates/networkpolicy.yaml at the
# pinned tag, lines 4-35; managed mode gets it from the driver). Its one peer is the
# release's own gateway pod, so an external gateway (gateway.enabled=false) is left to
# its own deployment. Every other policy must select the chart's own pods: never an
# empty selector, never openshell.ai/*.
chart_name = (yaml.safe_load((chart / "Chart.yaml").read_text()) or {})["name"]
own_pods = [{"app.kubernetes.io/name": chart_name, "app.kubernetes.io/instance": "t"},
            {"app.kubernetes.io/name": chart_name + "-bedrock-bridge", "app.kubernetes.io/instance": "t"}]
# Shared-mode renders in which the SSH-ingress restriction must be absent, and why.
NO_SSH_RESTRICTION = {"rbac-shared-no-netpol.yaml": "networkPolicy.enabled=false",
                      "rbac-otlp-no-netpol.yaml": "networkPolicy.enabled=false",
                      "rbac-shared-no-gateway.yaml": "gateway.enabled=false"}

# Managed-mode renders -> the driver's managed SSH ingress (gateway namespace, pod
# selector), or None when it must be off. None for a namespace is the release's.
# Upstream derives it from networkPolicy.enabled with its own gateway pod
# (deploy/helm/openshell/templates/gateway-config.yaml:230-233); here that pod is
# the in-pod gateway's, the chart's own.
MANAGED_SSH = {
    "render-managed-true": (None, own_pods[0]),
    "render-managed-false": (None, own_pods[0]),
    "rbac-managed-psa": (None, own_pods[0]),
    "rbac-managed-secrets": (None, own_pods[0]),
    "rbac-managed-no-psa": (None, own_pods[0]),                 # in-pod gateway, PSA label cleared
    "rbac-managed-ssh": ("gw-ns", {"app": "gateway"}),            # explicit values override the defaults
    "rbac-managed-no-netpol": None,                              # networkPolicy.enabled=false, as upstream
    "rbac-managed-no-gateway": None,                             # an external gateway: nothing derived
    "rbac-managed-ssh-off": None,                                # driver.managedSshIngress.enabled=false
    "rbac-managed-tls": (None, own_pods[0]),
    "good-all-options.yaml": ("example-gateway", {"app": "gateway"}),
}

# The driver pod's egress: DNS and the apiserver's 443, and the OTLP collector's port
# (render -> port) when driver.otlpEndpoint is set.
DRIVER_EGRESS = [{"ports": [{"port": 53, "protocol": "UDP"}, {"port": 53, "protocol": "TCP"}]},
                 {"ports": [{"port": 443, "protocol": "TCP"}]}]
OTLP_PORT = {"good-all-options.yaml": 4317, "rbac-otlp-https.yaml": 443, "rbac-otlp-http.yaml": 80}
# networkPolicy.extraEgress is appended as given (render -> rules).
EXTRA_EGRESS = {"rbac-extra-egress.yaml": [
    {"to": [{"namespaceSelector": {"matchLabels": {"kubernetes.io/metadata.name": "istio-system"}},
             "podSelector": {"matchLabels": {"istio": "ingressgateway"}}}],
     "ports": [{"protocol": "TCP", "port": 8443}]}]}

def ssh_restriction(release_namespace):
    return {"podSelector": {"matchLabels": {"openshell.ai/managed-by": "openshell"}},
            "policyTypes": ["Ingress"],
            "ingress": [{"from": [{"namespaceSelector": {"matchLabels": {
                                       "kubernetes.io/metadata.name": release_namespace}},
                                   "podSelector": {"matchLabels": own_pods[0]}}],
                         "ports": [{"protocol": "TCP", "port": 2222}]}]}

for render in sorted(work.glob("r*.yaml")) + [work / "good-all-options.yaml"]:
    documents = docs(render)
    pod = driver_deployment(documents, render.name)
    if pod is None:
        continue
    mode = {e["name"]: e.get("value") for e in driver_container(documents).get("env", [])}.get(
        "OPENSHELL_WORKSPACE_MODE")
    env = {e["name"]: e.get("value") for e in driver_container(documents).get("env", [])}
    ssh_env = (env.get("OPENSHELL_MANAGED_SSH_INGRESS_ENABLED"), env.get("OPENSHELL_MANAGED_SSH_GATEWAY_NAMESPACE"),
               dict(e.split("=", 1) for e in env["OPENSHELL_MANAGED_SSH_GATEWAY_POD_SELECTOR"].split(","))
               if env.get("OPENSHELL_MANAGED_SSH_GATEWAY_POD_SELECTOR") else None)
    key = render.stem if render.stem in MANAGED_SSH else render.name
    if mode == "managed":
        if key not in MANAGED_SSH:
            failures.append(f"{render.name}: a managed-mode render with no entry in check 4's MANAGED_SSH table")
        else:
            want_ssh = MANAGED_SSH[key]
            want_env = (None, None, None) if want_ssh is None else (
                "true", want_ssh[0] or pod["metadata"].get("namespace"), want_ssh[1])
            if ssh_env != want_env:
                failures.append(f"{render.name}: managed SSH ingress (enabled, gateway namespace, pod selector) "
                                f"is {ssh_env}, want {want_env}")
    elif ssh_env[0] is not None:
        failures.append(f"{render.name}: managed SSH ingress is enabled in {mode} mode, where nothing sets it")
    policies = [d for d in documents if d.get("kind") == "NetworkPolicy"]
    ssh = [d for d in policies if d["metadata"]["name"].endswith("-sandbox-ssh")]
    want = 1 if mode == "shared" and render.name not in NO_SSH_RESTRICTION else 0
    if len(ssh) != want:
        failures.append(f"{render.name}: {len(ssh)} SSH-ingress restrictions in {mode} mode"
                        + (f" with {NO_SSH_RESTRICTION[render.name]}" if render.name in NO_SSH_RESTRICTION else "")
                        + f", want {want}")
    driver_policy = [d for d in policies if d["metadata"]["name"] == pod["metadata"]["name"] + "-driver"]
    if driver_policy:
        otlp = OTLP_PORT.get(render.name)
        want_egress = (DRIVER_EGRESS + ([{"ports": [{"port": otlp, "protocol": "TCP"}]}] if otlp else [])
                       + EXTRA_EGRESS.get(render.name, []))
        if (driver_policy[0].get("spec") or {}).get("egress") != want_egress:
            failures.append(f"{render.name}: the driver pod's egress is {driver_policy[0]['spec'].get('egress')}, "
                            f"want {want_egress}")
    elif render.name == "rbac-otlp-no-netpol.yaml" and policies:
        failures.append(f"{render.name}: NetworkPolicies rendered with networkPolicy.enabled=false")
    elif render.name not in ("rbac-shared-no-netpol.yaml", "rbac-managed-no-netpol.yaml", "rbac-otlp-no-netpol.yaml"):
        failures.append(f"{render.name}: no NetworkPolicy for the driver pod")
    for d in policies:
        name, spec = d["metadata"]["name"], d.get("spec") or {}
        if d in ssh:
            want_ns = sandbox_namespace or pod["metadata"].get("namespace")
            if d["metadata"].get("namespace") != want_ns or spec != ssh_restriction(
                    pod["metadata"].get("namespace")):
                failures.append(f"{render.name}: NetworkPolicy {name} is not upstream's SSH-ingress "
                                f"restriction in the sandbox namespace {want_ns}: {spec}")
            continue
        selector = spec.get("podSelector") or {}
        labels = selector.get("matchLabels") or {}
        expressions = selector.get("matchExpressions") or []
        keys = list(labels) + [e.get("key", "") for e in expressions]
        if any(k.startswith("openshell.ai/") for k in keys):
            failures.append(f"{render.name}: NetworkPolicy {name} selects sandbox pods and would add to "
                            "upstream's workload fence")
        elif expressions or labels not in own_pods:
            failures.append(f"{render.name}: NetworkPolicy {name} selects {selector or 'every pod'} "
                            "instead of only the chart's own pods")

# 5. The driver's RBAC is exactly upstream's rules plus the Kyma layer's, per render.
# effective_rules() resolves what the driver pod's ServiceAccount is granted through
# bindings, as (scope, apiGroup, resource, verb, resourceNames) rows: scope is
# "cluster" for a ClusterRoleBinding and the binding's namespace otherwise. So an
# unbound Role grants nothing, a ClusterRole bound by a RoleBinding grants only in
# that namespace, and a hook's Role (bound to the hook's own ServiceAccount) does
# not count. Rows are compared as sets: anything missing or extra fails. A wildcard
# is a row of its own, so it is an over-grant, as no row of the table has one; the
# same holds for a cluster-wide Secret grant, which is how a ClusterRole could hide
# one from the secret-source Role's names.
def expand(scope, rule):
    names = tuple(sorted(rule.get("resourceNames") or [])) or None
    verbs = rule.get("verbs") or ["<no verbs>"]
    if rule.get("nonResourceURLs"):
        return {(scope, "<nonResourceURL>", url, verb, None) for url in rule["nonResourceURLs"] for verb in verbs}
    return {(scope, group, resource, verb, names)
            for group in rule.get("apiGroups") or ["<no apiGroups>"]
            for resource in rule.get("resources") or ["<no resources>"] for verb in verbs}

def effective_rules(documents, where):
    pod = driver_deployment(documents, where)
    if pod is None:
        return None
    account_name = pod["spec"]["template"]["spec"].get("serviceAccountName")
    if not account_name:
        failures.append(f"{where}: the driver Deployment names no serviceAccountName")
        return None
    account = (pod["metadata"].get("namespace"), account_name)
    roles = {(d["metadata"].get("namespace"), d["metadata"]["name"]): d for d in documents if d.get("kind") == "Role"}
    cluster_roles = {d["metadata"]["name"]: d for d in documents if d.get("kind") == "ClusterRole"}
    rows = set()
    for binding in documents:
        if binding.get("kind") not in ("RoleBinding", "ClusterRoleBinding") or not any(
                s.get("kind") == "ServiceAccount" and (s.get("namespace"), s.get("name")) == account
                for s in binding.get("subjects") or []):
            continue
        namespace, ref = binding["metadata"].get("namespace"), binding["roleRef"]
        role = roles.get((namespace, ref["name"])) if ref["kind"] == "Role" else cluster_roles.get(ref["name"])
        if role is None:
            failures.append(f"{where}: {binding['kind']} {binding['metadata']['name']} binds the driver to "
                            f"{ref['kind']} {ref['name']}, which this render does not contain")
            continue
        for rule in role.get("rules") or []:
            rows |= expand(namespace or "cluster", rule)
    return rows

SANDBOX_VERBS = ["create", "delete", "get", "list", "patch", "update", "watch"]
# Blocks of (apiGroup, resource, verbs[, resourceNames]) rows. Upstream's come from
# the v0.1.14 templates of deploy/helm/openshell (role.yaml for shared mode, whose
# Role holds the namespaced rights; clusterrole.yaml for the cluster-wide rights of
# every mode and the namespaced rights of the other modes); the line numbers refer to those.
# v0.1.14 adds Secret get (role.yaml:70-80, shared mode only; clusterrole.yaml is unchanged) behind
# allowDriverConfig and allowDriverConfigImagePullSecrets.
# The rules are unchanged since v0.1.4: v0.1.9 (unchanged from v0.1.7 and v0.1.8) only adds ConfigMap get/create for
# supervisor.network.additionalCaConfigMapName, which this chart refuses.
PVC_GET = [("", "persistentvolumeclaims", ["get"])]           # role.yaml:18-23, clusterrole.yaml:28-32; with allowDriverConfig
WORKLOAD = [("agents.x-k8s.io", "sandboxes", SANDBOX_VERBS),                        # role.yaml:24-36, clusterrole.yaml:69-81
            ("agents.x-k8s.io", "sandboxes/status", SANDBOX_VERBS),
            ("", "events", ["get", "list", "watch"]),                                # role.yaml:37-44, clusterrole.yaml:82-89
            ("", "pods", ["create", "delete", "get", "list", "patch", "watch"]),     # role.yaml:51-61, clusterrole.yaml:90-100
            ("", "services", ["create", "get"]),                                     # role.yaml:62-64, clusterrole.yaml:119-122
            ("networking.k8s.io", "networkpolicies", ["create", "get"])]             # role.yaml:70-72, clusterrole.yaml:123-125
BOOTSTRAP_SECRETS = [("", "secrets", ["create", "delete"])]   # role.yaml:65-69; clusterrole.yaml:127-132, managed only
NODE_READER = [("node.k8s.io", "runtimeclasses", ["get"]),                          # clusterrole.yaml:22-24
               ("scheduling.k8s.io", "priorityclasses", ["get"]),                   # clusterrole.yaml:25-27
               ("authentication.k8s.io", "tokenreviews", ["create"]),               # clusterrole.yaml:35-40
               ("", "nodes", ["get", "list", "watch"])]                             # clusterrole.yaml:41-48
NAMESPACE_GET = [("", "namespaces", ["get"])]                                       # clusterrole.yaml:53-58, every mode
NAMESPACE_DISCOVERY = [("", "namespaces", ["list", "watch"])]                       # clusterrole.yaml:59-62, managed and operator
NAMESPACE_LIFECYCLE = [("", "namespaces", ["create", "delete"])]                    # clusterrole.yaml:63-66, managed
WORKSPACE_SERVICEACCOUNTS = [("", "serviceaccounts", ["create", "get"])]            # clusterrole.yaml:134-140, managed
# clusterrole.yaml:141-152 (v0.1.11+: patch on the fixed name openshell-sandbox-ssh only; get/create come from WORKLOAD)
# applies the SSH-ingress policy in each workspace. Upstream gates it on its
# networkPolicy.enabled, which sets managed_ssh_ingress.enabled there; here it follows the effective
# managed SSH ingress, which derives from networkPolicy.enabled with the in-pod gateway (see check 4).
SSH_INGRESS_POLICY = [("networking.k8s.io", "networkpolicies", ["patch"], ("openshell-sandbox-ssh",))]
# The Kyma layer (src/namespaces.rs): a merge patch that labels a managed namespace.
KYMA_PSA_LABEL = [("", "namespaces", ["patch"])]

PULL_SECRET_GET = [("", "secrets", ["get"])]   # role.yaml:70-80 (v0.1.14), shared mode with the opt-in

def secret_sources(*names):
    """upstream's workspace-secret-source-role.yaml: get on exactly these Secrets."""
    return [("", "secrets", ["get"], names)]

# driver.allowDriverConfig defaults to false, as upstream's does, so PVC_GET is added
# only to the renders that set it true.
SHARED = [WORKLOAD, BOOTSTRAP_SECRETS]     # in the sandbox namespace, by the Role
SHARED_CLUSTER = [NODE_READER, NAMESPACE_GET]
MANAGED = [NODE_READER, NAMESPACE_GET, NAMESPACE_DISCOVERY, NAMESPACE_LIFECYCLE, WORKLOAD,
           BOOTSTRAP_SECRETS, WORKSPACE_SERVICEACCOUNTS,
           KYMA_PSA_LABEL]  # driver.workspacePsaLevel defaults to restricted (v0.9.0 live check)
OPERATOR = [NODE_READER, NAMESPACE_GET, NAMESPACE_DISCOVERY, WORKLOAD]   # no secrets, no lifecycle
opts = (yaml.safe_load(all_options.read_text()) or {})["driver"]
all_options_secrets = secret_sources(opts["clientTlsSecretName"], *opts["sandboxImagePullSecrets"])

# render -> (blocks the driver holds in the sandbox namespace, blocks it holds cluster-wide)
EXPECTED = {
    "render-shared-true": (SHARED + [PVC_GET], SHARED_CLUSTER),                            # allowDriverConfig adds PVC get
    "render-shared-false": (SHARED, SHARED_CLUSTER),
    "rbac-shared-no-netpol": (SHARED, SHARED_CLUSTER),
    "rbac-shared-pullsecrets": (SHARED + [PVC_GET, PULL_SECRET_GET], SHARED_CLUSTER),
    "rbac-shared-no-gateway": (SHARED, SHARED_CLUSTER),                                    # an external gateway changes no RBAC
    "rbac-extra-egress": (SHARED, SHARED_CLUSTER),                                         # a NetworkPolicy rule changes no RBAC
    "rbac-shared-secrets": (SHARED, SHARED_CLUSTER),                                       # shared mode stages no Secret
    "rbac-inference": (SHARED, SHARED_CLUSTER),                                            # the hook's own Role is bound to the hook
    # Managed SSH ingress is on by default with the in-pod gateway and networkPolicy.enabled.
    "render-managed-true": ([], MANAGED + [PVC_GET, SSH_INGRESS_POLICY]),
    "render-managed-false": ([], MANAGED + [SSH_INGRESS_POLICY]),
    "rbac-managed-psa": ([], MANAGED + [SSH_INGRESS_POLICY]),                                  # an explicit level grants the same rights
    "rbac-managed-no-psa": ([], [b for b in MANAGED if b is not KYMA_PSA_LABEL] + [SSH_INGRESS_POLICY]),
    "rbac-managed-ssh": ([], MANAGED + [SSH_INGRESS_POLICY]),
    "rbac-managed-no-netpol": ([], MANAGED),                                               # as upstream, off with networkPolicy
    "rbac-managed-no-gateway": ([], MANAGED),                                              # an external gateway: off unless set
    "rbac-managed-ssh-off": ([], MANAGED),
    "rbac-managed-secrets": ([secret_sources("client-tls", "pull-a", "pull-b")], MANAGED + [SSH_INGRESS_POLICY]),
    "rbac-operator": ([], OPERATOR),
    "rbac-operator-secrets": ([secret_sources("client-tls")], OPERATOR),                   # TLS Secret only, no pull Secrets
    # Gateway TLS: the PKI hook's client TLS Secret is the driver's by default.
    "rbac-shared-tls": (SHARED, SHARED_CLUSTER),                                           # shared mode stages no Secret
    "rbac-managed-tls": ([secret_sources("t-openshell-driver-kyma-client-tls")], MANAGED + [SSH_INGRESS_POLICY]),
    "rbac-operator-tls": ([secret_sources("own-tls")], OPERATOR),                          # an explicit name wins
    "good-all-options": ([all_options_secrets], MANAGED + [PVC_GET, SSH_INGRESS_POLICY]),
}

def table(scope, blocks):
    return {(scope, group, resource, verb, row[3] if len(row) > 3 else None)
            for block in blocks for row in block for group, resource in [row[:2]] for verb in row[2]}

def show(row):
    scope, group, resource, verb, names = row
    return f"{verb} on {group or 'core'}/{resource}" + (f" {list(names)}" if names else "") + f" in {scope}"

for name, (namespaced, cluster_wide) in EXPECTED.items():
    actual = effective_rules(docs(work / f"{name}.yaml"), name)
    if actual is None:
        continue
    # These renders run in the release namespace "default".
    expected = table(sandbox_namespace or "default", namespaced) | table("cluster", cluster_wide)
    failures.extend(f"{name}: missing {show(r)}" for r in sorted(expected - actual, key=str))
    failures.extend(f"{name}: extra {show(r)}" for r in sorted(actual - expected, key=str))

# 6. the chart's upstream version is the pinned tag
pinned = (work / "pinned-tag.txt").read_text().strip()
chart_version = (yaml.safe_load(values) or {}).get("upstream", {}).get("version")
if chart_version != pinned:
    failures.append(f"values upstream.version={chart_version!r}, Cargo.toml pins {pinned!r}")

# 6b. The endpoint sandboxes dial is https:// exactly when the in-pod gateway serves TLS
# (upstream's openshell.grpcEndpoint takes the scheme from disableTls), and the driver
# then mounts the PKI hook's client TLS Secret unless driver.clientTlsSecretName names one.
TLS_ENDPOINT = {  # render -> (scheme, OPENSHELL_CLIENT_TLS_SECRET_NAME)
    "render-shared-true": ("http", None),
    "rbac-shared-tls": ("https", "t-openshell-driver-kyma-client-tls"),
    "rbac-managed-tls": ("https", "t-openshell-driver-kyma-client-tls"),
    "rbac-operator-tls": ("https", "own-tls"),
    "rbac-managed-secrets": ("http", "client-tls"),
}
for name, (scheme, secret) in TLS_ENDPOINT.items():
    env = {e["name"]: e.get("value") for e in driver_container(docs(work / f"{name}.yaml")).get("env", [])}
    endpoint = env.get("OPENSHELL_GRPC_ENDPOINT") or ""
    want = f"{scheme}://t-openshell-driver-kyma."
    if not endpoint.startswith(want) or env.get("OPENSHELL_CLIENT_TLS_SECRET_NAME") != secret:
        failures.append(f"{name}: OPENSHELL_GRPC_ENDPOINT={endpoint!r} and OPENSHELL_CLIENT_TLS_SECRET_NAME="
                        f"{env.get('OPENSHELL_CLIENT_TLS_SECRET_NAME')!r}, want {want}... and {secret!r}")

# 7. providers use upstream's profile model, the pinned CLI, and reach sandboxes
templates = "\n".join(p.read_text() for p in sorted((chart / "templates").iterdir()) if p.is_file())
# The removed command in any spelling: `openshell inference set`, or with the global
# flags between, as in `openshell --gateway-endpoint "$URL" inference set`.
REMOVED_INFERENCE = re.compile(r"\bopenshell\b[^\n]*\binference\s+[a-z]")
if REMOVED_INFERENCE.search(templates) or "inference set" in templates:
    failures.append("templates still call the removed `openshell inference` command")

def profile_of(documents):
    """The provider profile ConfigMap of a render and the profile it holds, or (None, None)."""
    cm = next((d for d in documents if d.get("kind") == "ConfigMap"
               and "profile.yaml" in d.get("data", {})), None)
    return cm, yaml.safe_load(cm["data"]["profile.yaml"]) if cm else None

def check_endpoint(profile, host, port, where):
    # The credential is bound to every endpoint of the profile: more than the one
    # inference endpoint would hand the API key to more hosts.
    endpoints = profile.get("endpoints") or []
    if len(endpoints) != 1:
        failures.append(f"{where}: the profile has {len(endpoints)} endpoints, want exactly the one "
                        f"inference endpoint: {[e.get('host') for e in endpoints]}")
    elif (endpoints[0].get("host"), endpoints[0].get("port")) != (host, port):
        failures.append(f"{where}: profile endpoint {endpoints[0]} is not {host}:{port} from inferenceProvider.baseUrl")

inference = docs(work / "rbac-inference.yaml")
profile_cm, profile = profile_of(inference)
default_binaries = ((yaml.safe_load(values) or {}).get("inferenceProvider") or {}).get("binaries")
if profile_cm is None:
    failures.append("no provider profile ConfigMap rendered")
else:
    check_endpoint(profile, "gateway.llm.svc.cluster.local", 8080, "rbac-inference")
    if profile.get("binaries") != default_binaries:
        failures.append(f"profile binaries {profile.get('binaries')} are not inferenceProvider.binaries "
                        f"of values.yaml {default_binaries}")
    if "/usr/bin/node" not in (profile.get("binaries") or []):
        failures.append("profile binaries must include node, which runs claude-code")
    wild = [b for b in profile.get("binaries") or [] if "*" in str(b)]
    if wild:
        failures.append(f"profile binaries contain a wildcard, which would let any process use the credential: {wild}")
# The chart has other hook Jobs (the gateway's PKI): the provider's is the one named for it.
job = next((d for d in inference if d.get("kind") == "Job"
            and d["metadata"]["name"].endswith("-inference-provider-hook")), None)
if job is None:
    failures.append("no inference provider hook Job rendered")
else:
    pod_spec = job["spec"]["template"]["spec"]
    hook = pod_spec["containers"][0]
    job_env = {e["name"]: e.get("value") for e in hook.get("env", [])}
    if job_env.get("CLI_VERSION") != pinned:
        failures.append(f"hook CLI_VERSION={job_env.get('CLI_VERSION')!r}, expected the pinned {pinned!r}")
    # The API key reaches the hook only from its Secret, and never leaves the CLI's own
    # environment lookup (`--credential ANTHROPIC_API_KEY`): not in the pod spec, not
    # expanded in the script (an argument shows in the process list), not traced.
    key_env = [e for e in hook.get("env", []) if e["name"] == "ANTHROPIC_API_KEY"]
    ref = (key_env[0].get("valueFrom") or {}).get("secretKeyRef") if len(key_env) == 1 else None
    if len(key_env) != 1 or "value" in key_env[0] or not ref:
        failures.append(f"the hook's ANTHROPIC_API_KEY env must be exactly one secretKeyRef entry with no literal value: {key_env}")
    elif (ref.get("name"), ref.get("key")) != ("creds", "api-key"):
        failures.append(f"the hook's ANTHROPIC_API_KEY comes from {ref}, not inferenceProvider.credentialSecret")
    command = hook.get("command") or []
    script = command[-1] if command else ""
    if re.search(r"\$\{?ANTHROPIC_API_KEY\b", script):
        failures.append("the hook script expands ANTHROPIC_API_KEY; the CLI must read it from its own environment")
    if re.search(r"(?:^|[\s;&|(])set\s+(?:-[A-Za-z]*x|-o\s+xtrace)", script, re.M) or any(
            arg.startswith("-") and "x" in arg[1:] for arg in command[1:-1]):
        failures.append("the hook script traces its commands (set -x / sh -x), which would print the key")
    if REMOVED_INFERENCE.search(script) or "inference set" in script:
        failures.append("the hook script still calls the removed `openshell inference` command")
    # The CLI is the pinned release's, checked against its checksum file before it runs.
    tags = re.findall(r'releases/download/([^/\s"]+)', script)
    if not tags or set(tags) != {"${CLI_VERSION}"}:
        failures.append(f"the hook downloads from release tag(s) {sorted(set(tags))}, want only ${{CLI_VERSION}}")
    extract = re.search(r"^\s*tar\s+-x", script, re.M)
    if ("uname -m" not in script or "openshell-checksums-sha256.txt" not in script
            or "sha256sum -c" not in script or not extract
            or script.index("sha256sum -c") > extract.start()):
        failures.append("the hook must pick the CLI asset by `uname -m` and verify it against "
                        "openshell-checksums-sha256.txt (sha256sum -c) before extracting it")
    # ...and it registers the profile this render holds, mounted from that ConfigMap.
    volume = next((v for v in pod_spec.get("volumes") or [] if v.get("name") == "profile"), None)
    mount = next((m for m in hook.get("volumeMounts") or [] if m.get("name") == "profile"), None)
    if profile_cm is not None and (
            (volume or {}).get("configMap", {}).get("name") != profile_cm["metadata"]["name"]
            or not profile_cm["metadata"]["name"].endswith("-inference-profile")):
        failures.append(f"the hook's profile volume {volume} is not the rendered ConfigMap "
                        f"{profile_cm['metadata']['name']}")
    if (mount or {}).get("mountPath") != "/profile" or "/profile/profile.yaml" not in script:
        failures.append(f"the hook does not read the profile from its mount: {mount}")
driver_env = {e["name"]: e.get("value") for e in driver_container(inference).get("env", [])}
sandbox_env = driver_env.get("OPENSHELL_KYMA_SANDBOX_ENV", "")
for wanted in ("ANTHROPIC_BASE_URL=http://gateway.llm.svc.cluster.local:8080/anthropic",
               "ANTHROPIC_MODEL=claude-opus-4-7"):
    if wanted not in sandbox_env.split(","):
        failures.append(f"sandboxes do not receive {wanted}")

env = rendered("good-7-env")
if env is not None and env.get("OPENSHELL_KYMA_SANDBOX_ENV") != (
        "OPTS=a=b,ANTHROPIC_BASE_URL=http://gateway.llm.svc.cluster.local:8080/anthropic,"
        "ANTHROPIC_MODEL=claude-opus-4-7"):
    failures.append("the provider's endpoint and model did not follow driver.sandboxEnv in "
                    f"OPENSHELL_KYMA_SANDBOX_ENV: {env.get('OPENSHELL_KYMA_SANDBOX_ENV')!r}")
# An endpoint without a port gets its scheme's default port; binaries pass through as set.
for name, host, port in (("good-7-https", "llm.example.org", 443), ("good-7-http", "llm.example.org", 80)):
    if rendered(name) is not None:
        _, rendered_profile = profile_of(docs(work / f"{name}.yaml"))
        if rendered_profile is None:
            failures.append(f"{name}: no provider profile ConfigMap rendered")
        else:
            check_endpoint(rendered_profile, host, port, name)
if rendered("good-7-binaries") is not None:
    _, rendered_profile = profile_of(docs(work / "good-7-binaries.yaml"))
    if (rendered_profile or {}).get("binaries") != ["/opt/agent/bin/python3", "/usr/bin/node"]:
        failures.append("inferenceProvider.binaries did not reach the profile exactly as set: "
                        f"{(rendered_profile or {}).get('binaries')}")
# A URL's credentials must never be echoed by the error that refuses them.
userinfo_err = work / "bad-7b-url-userinfo.err"
if userinfo_err.exists() and "secretpw" in userinfo_err.read_text():
    failures.append("bad-7b-url-userinfo: the render error echoes the credentials in inferenceProvider.baseUrl")

# 8. Remote access. The refused values are the bad-8-* cases (checked with the other
# bad-* cases above); these renders must succeed, and the removed APIRule is gone.
INGRESS_RENDERS = ("good-8-ingress", "good-8-services", "good-8-host", "good-8-cidr-edges",
                   "good-8-long-names", "good-8-rbac-roles", "good-8-oidc-default-roles",
                   "good-8-allow", "good-8-allow-services", "good-8-forwarded", "good-8-allow-forwarded")
for name in INGRESS_RENDERS:
    rendered(name)

def succeeded(name):
    return (work / f"{name}.rc").read_text() == "0"

if "gatewayApirule" in (yaml.safe_load(values) or {}):
    failures.append("values.yaml still has the removed gatewayApirule block")
if (chart / "templates" / "gateway-apirule.yaml").exists():
    failures.append("templates/gateway-apirule.yaml still exists; gatewayIngress replaces it")
if "gatewayIngress" not in (yaml.safe_load(values) or {}):
    failures.append("values.yaml has no gatewayIngress block")

def gateway_parts(name):
    """(gateway container, pod spec, the release's Service, the driver pod's NetworkPolicy)."""
    documents = docs(work / f"{name}.yaml")
    pod = driver_deployment(documents, name)["spec"]["template"]["spec"]
    gateway = next(c for c in pod["containers"] if c["name"] == "gateway")
    service = next(d for d in documents if d.get("kind") == "Service"
                   and any(p["name"] == "grpc" for p in d["spec"]["ports"]))
    policy = next((d for d in documents if d.get("kind") == "NetworkPolicy"
                   and d["metadata"]["name"].endswith("-driver")), None)
    return gateway, pod, service, policy

def flag(args, name):
    """The values of every occurrence of a gateway flag."""
    return [args[i + 1] for i, a in enumerate(args) if a == name and i + 1 < len(args)]

# The gateway's listener. Behind the ingress gateway it serves TLS on its usual port,
# without a client CA (the ingress gateway has no client certificate to present). It then
# reports https service URLs, which upstream's CLI prints with the gateway endpoint's port:
# https://<host>/ through the ingress. No privileged port, so no pod sysctl. With published
# service hosts it takes the service domain from a wildcard --server-san, and the Service
# adds an http-* port on the same listener.
LISTENER = {  # render -> (TLS, --server-san, Service ports on the listener)
    "render-shared-true": (False, [], {"grpc": 8080}),
    "good-8-ingress": (True, [], {"grpc": 8080}),
    "good-8-services": (True, ["*.example.org"], {"grpc": 8080, "http-services": 80}),
    "good-8-long-names": (True, ["*.example.org"], {"grpc": 8080, "http-services": 80}),
}
for name, (tls, sans, service_ports) in LISTENER.items():
    if name != "render-shared-true" and not succeeded(name):
        continue
    gateway, pod, service, policy = gateway_parts(name)
    args = gateway["args"]
    got = (flag(args, "--port"), [p["containerPort"] for p in gateway["ports"] if p["name"] == "grpc"],
           (pod.get("securityContext") or {}).get("sysctls"), flag(args, "--server-san"))
    if got != (["8080"], [8080], None, sans):
        failures.append(f"{name}: gateway (--port, grpc containerPort, pod sysctls, --server-san) is {got}, "
                        f"want {(['8080'], [8080], None, sans)}")
    got = (flag(args, "--tls-cert"), flag(args, "--tls-key"), "--tls-client-ca" in args, "--disable-tls" in args)
    want = ((["/etc/openshell-tls/server/tls.crt"], ["/etc/openshell-tls/server/tls.key"], False, False)
            if tls else ([], [], False, True))
    if got != want:
        failures.append(f"{name}: gateway TLS (--tls-cert, --tls-key, has --tls-client-ca, has --disable-tls) "
                        f"is {got}, want {want}")
    ports = {p["name"]: (p["port"], p["targetPort"]) for p in service["spec"]["ports"]
             if p["name"] in ("grpc", "http-services")}
    if ports != {n: (p, "grpc") for n, p in service_ports.items()}:
        failures.append(f"{name}: the Service's listener ports are {ports}, want {service_ports} -> grpc")
    allowed = [p["port"] for p in policy["spec"]["ingress"][0]["ports"]] if policy else []
    if 8080 not in allowed:
        failures.append(f"{name}: the driver pod's NetworkPolicy admits ports {allowed}, not the gateway's 8080")

# OIDC authorization flags. Upstream defaults the roles to openshell-admin/openshell-user,
# so authentication-only mode needs both passed empty; without authOnly or roles the
# chart passes neither and upstream's defaults apply.
OIDC_FLAGS = {  # render -> (--oidc-roles-claim, --oidc-admin-role, --oidc-user-role)
    "good-8-ingress": ([], [""], [""]),
    "good-8-rbac-roles": (["groups"], ["osh-admin"], ["osh-user"]),
    "good-8-oidc-default-roles": ([], [], []),
}
for name, want in OIDC_FLAGS.items():
    if not succeeded(name):
        continue
    args = gateway_parts(name)[0]["args"]
    got = (flag(args, "--oidc-roles-claim"), flag(args, "--oidc-admin-role"), flag(args, "--oidc-user-role"))
    if got != want or flag(args, "--oidc-issuer") != ["https://issuer.example"] \
            or flag(args, "--oidc-audience") != ["osh-client"]:
        failures.append(f"{name}: gateway OIDC flags (roles claim, admin role, user role) are {got}, want {want}, "
                        f"with issuer {flag(args, '--oidc-issuer')} and audience {flag(args, '--oidc-audience')}")

# The Istio objects. Routes live in the release namespace, policies on the ingress
# gateway in its own namespace, named for the release namespace so releases never collide.
# The ingress gateway checks no token: the OpenShell gateway is the only authenticator, as
# upstream intends (8b says why). The policies are source-address fences. Their action
# follows the gateway: DENY (default) for a gateway that lets everything through, where an
# ALLOW policy would make it deny every other application's hosts; ALLOW for a gateway that
# already allowlists. The CLI host gets a policy only where there is something to state:
# allowedCidrs, or ALLOW, which must admit the host. Service hosts are matched per workspace
# ("<workspace>--*"), never by the domain's wildcard, which would cover the CLI host and
# other applications.
INGRESS_KINDS = ("VirtualService", "DestinationRule", "RequestAuthentication", "AuthorizationPolicy")
SELECTOR = {"matchLabels": {"istio": "ingressgateway"}}
CIDRS = ["203.0.113.0/24", "2001:db8::/32"]

def service_host(workspaces):
    return (r"^(" + "|".join(workspaces) + r")--[a-z0-9]+(-[a-z0-9]+)*(--[a-z0-9]+(-[a-z0-9]+)*)?"
            r"\.example\.org(:[0-9]+)?$")

def ingress_objects(name):
    return {(d["kind"], d["metadata"]["namespace"], d["metadata"]["name"]): d["spec"]
            for d in docs(work / f"{name}.yaml") if d.get("kind") in INGRESS_KINDS}

def route(service, port, match=None):
    # No timeout field: Istio's default is no timeout, which the streaming RPCs need, and its
    # CRD validation rejects an explicit `0s` (live run on Kyma: "must be ... greater than 1ms").
    rule = {"route": [{"destination": {"host": service, "port": {"number": port}}}]}
    return [dict(match=[{"authority": {"regex": match}}], **rule) if match else rule]

def expected_ingress(release_ns, fullname, host, cidrs, services, action="DENY", workspaces=("default",),
                     forwarded=False):
    service = f"{fullname}.{release_ns}.svc.cluster.local"
    prefix = f"{release_ns}-{fullname}"
    # By default the address of the connection the ingress gateway accepted (ipBlocks): it is
    # the client's behind a load balancer that preserves it, and no header can change it. If it
    # is not the client's, nobody matches and the fence is closed, which shows at once. The
    # forwarded address (remoteIpBlocks) comes from X-Forwarded-For as far as the mesh trusts
    # forwarding hops; a mesh that trusts hops nothing in front fills lets any client name an
    # allowed address there, and the fence is open without a sign of it.
    blocks = ("remoteIpBlocks" if forwarded else "ipBlocks") if action == "ALLOW" else (
        "notRemoteIpBlocks" if forwarded else "notIpBlocks")
    want = {
        ("VirtualService", release_ns, f"{fullname}-gateway"): {
            "hosts": [host], "gateways": ["kyma-system/kyma-gateway"], "http": route(service, 8080)},
        # The ingress gateway re-encrypts to the gateway pod and verifies its certificate
        # against the chart CA and the Service name (upstream's backendTLSPolicy, for Istio).
        # exportTo keeps the rule from sandboxes with an Istio sidecar, which speak TLS themselves.
        ("DestinationRule", release_ns, f"{fullname}-gateway-tls"): {
            "host": service, "exportTo": ["istio-system"],
            "trafficPolicy": {"tls": {"mode": "SIMPLE", "credentialName": f"configmap://{release_ns}/{fullname}-gateway-ca",
                                      "sni": service, "subjectAltNames": [service]}}},
    }
    if cidrs or action == "ALLOW":
        # With and without a port: Istio matches hosts against the authority as sent.
        rule = {"to": [{"operation": {"hosts": [host, host + ":*"]}}]}
        if cidrs:
            rule["from"] = [{"source": {blocks: cidrs}}]
        want[("AuthorizationPolicy", "istio-system", f"{prefix}-openshell-cli")] = {
            "selector": SELECTOR, "action": action, "rules": [rule]}
    if services:
        want[("VirtualService", release_ns, f"{fullname}-sandbox-services")] = {
            "hosts": ["*.example.org"], "gateways": ["kyma-system/kyma-gateway"],
            "http": route(service, 80, service_host(workspaces))}
        want[("AuthorizationPolicy", "istio-system", f"{prefix}-openshell-services")] = {
            "selector": SELECTOR, "action": action,
            "rules": [{"from": [{"source": {blocks: cidrs}}],
                       "to": [{"operation": {"hosts": [w + "--*" for w in workspaces]}}]}]}
    return want

T = ("default", "t-openshell-driver-kyma")   # helm template's namespace and the fullname of release t
INGRESS_OBJECTS = {
    # DENY without allowedCidrs: nothing to deny, so no policy for the CLI host.
    "good-8-ingress": expected_ingress(*T, "openshell.example.org", None, False),
    "good-8-services": expected_ingress(*T, "openshell.example.org", CIDRS, True),
    "good-8-host": expected_ingress(*T, "osh.example.org", None, False),
    "good-8-long-names": expected_ingress("a-rather-long-release-namespace-name", "prod-sandboxes-openshell-driver-kyma",
                                          "openshell.example.org", CIDRS, True),
    # ALLOW without allowedCidrs: the rule has no source, it only admits the host.
    "good-8-allow": expected_ingress(*T, "openshell.example.org", None, False, action="ALLOW"),
    "good-8-allow-services": expected_ingress(*T, "openshell.example.org", CIDRS, True, action="ALLOW",
                                              workspaces=("default", "team-a")),
    "good-8-forwarded": expected_ingress(*T, "openshell.example.org", CIDRS, True, forwarded=True),
    "good-8-allow-forwarded": expected_ingress(*T, "openshell.example.org", CIDRS, True, action="ALLOW",
                                               forwarded=True),
}
for name, want in INGRESS_OBJECTS.items():
    if not succeeded(name):
        continue
    got = ingress_objects(name)
    for key in sorted(set(got) | set(want)):
        if got.get(key) != want.get(key):
            failures.append(f"{name}: {'/'.join(key)} is {got.get(key)}, want {want.get(key)}")
# The chart CA for the ingress gateway, as a ConfigMap in the release namespace. Istio reads
# a DestinationRule's `configmap://<namespace>/<name>` credential from any namespace and
# serves it to any proxy, because it holds only a public certificate (credentials
# resource.go and cluster_tls.go at Istio 1.30.4); the CA is under ca.crt. Upstream's
# certificate generator writes and reconciles that ConfigMap on every run of the PKI hook
# (--backend-ca-configmap-name, certgen.rs at the pinned tag), as upstream's chart does
# for its backendTLSPolicy. So the ingress gateway's namespace needs no CA Secret and no
# Job or RBAC of ours.
def check_ca(name, release_ns, fullname):
    documents = docs(work / f"{name}.yaml")
    job = next((d for d in documents if d.get("kind") == "Job" and d["metadata"]["name"].endswith("-jwt-pki-hook")), None)
    args = job["spec"]["template"]["spec"]["containers"][0]["args"] if job else []
    if f"--backend-ca-configmap-name={fullname}-gateway-ca" not in args:
        failures.append(f"{name}: the PKI hook does not write the CA ConfigMap {fullname}-gateway-ca: {args}")
    role = next((d for d in documents if d.get("kind") == "Role" and d["metadata"]["name"].endswith("-jwt-pki-hook")), None)
    rules = (role or {}).get("rules") or []
    if {"apiGroups": [""], "resources": ["configmaps"], "verbs": ["get", "create", "update"]} not in rules:
        failures.append(f"{name}: the PKI hook's Role cannot get, create and update the CA ConfigMap: {rules}")
    stray = sorted(f"{d['kind']} {d['metadata']['name']}" for d in documents
                   if "gateway-ca" in d["metadata"]["name"] and not d["metadata"]["name"].endswith("-jwt-pki-hook"))
    if stray:
        failures.append(f"{name}: objects of the removed CA copy hook are still rendered: {stray}")

for name, (ns, fullname) in (("good-8-ingress", T), ("good-8-long-names", (
        "a-rather-long-release-namespace-name", "prod-sandboxes-openshell-driver-kyma"))):
    if succeeded(name):
        check_ca(name, ns, fullname)
if rendered("good-8-pki-names") is not None:
    check_ca("good-8-pki-names", *T)
# Without remote access the PKI hook writes no CA ConfigMap and needs no ConfigMap rights.
default_job = next(d for d in docs(work / "render-shared-true.yaml") if d.get("kind") == "Job"
                   and d["metadata"]["name"].endswith("-jwt-pki-hook"))
if any(a.startswith("--backend-ca-configmap-name") for a in default_job["spec"]["template"]["spec"]["containers"][0]["args"]):
    failures.append("render-shared-true: the PKI hook writes a CA ConfigMap without gatewayIngress")

# The PKI hook mints the gateway's server certificate for the names clients verify it
# under: this release's Service (sandboxes, the provider hook, the ingress gateway) and
# loopback (a port-forward). Upstream's own defaults name a release called "openshell",
# so without these no client in the cluster could verify a gateway that serves TLS.
def pki_sans(name):
    job = next(d for d in docs(work / f"{name}.yaml") if d.get("kind") == "Job"
               and d["metadata"]["name"].endswith("-jwt-pki-hook"))
    return [a.split("=", 1)[1] for a in job["spec"]["template"]["spec"]["containers"][0]["args"]
            if a.startswith("--server-san=")]

for name, (ns, fullname) in (("render-shared-true", T), ("good-8-long-names", (
        "a-rather-long-release-namespace-name", "prod-sandboxes-openshell-driver-kyma"))):
    if name != "render-shared-true" and not succeeded(name):
        continue
    want = [fullname, f"{fullname}.{ns}", f"{fullname}.{ns}.svc", f"{fullname}.{ns}.svc.cluster.local",
            "localhost", "127.0.0.1"]
    if pki_sans(name) != want:
        failures.append(f"{name}: the PKI hook's --server-san are {pki_sans(name)}, want {want}")
# Nothing of it without gatewayIngress: not by default, and not with OIDC alone.
for name in ("render-shared-true", "good-8-oidc-default-roles"):
    stray = sorted("/".join(k) for k in ingress_objects(name)) + sorted(
        f"{d['kind']}/istio-system/{d['metadata']['name']}" for d in docs(work / f"{name}.yaml")
        if d["metadata"].get("namespace") == "istio-system")
    if stray:
        failures.append(f"{name}: gatewayIngress is off, but the chart rendered {stray}")
# The service-host pattern admits exactly <workspace>--<sandbox>[--<service>].<domain> of a
# listed workspace; nothing in any policy or route may be the domain's wildcard.
for workspaces, cases in (
        (("default",), (("default--web.example.org", True), ("default--my-app--admin.example.org:443", True),
                        ("team-a--web.example.org", False), ("openshell.example.org", False),
                        ("default--web.example.org.evil.test", False), ("default--web-example.org", False),
                        ("default--a--b--c.example.org", False), ("xdefault--web.example.org", False),
                        ("default--.example.org", False))),
        (("default", "team-a"), (("team-a--web.example.org", True), ("team--web.example.org", False),
                                 ("a--web.example.org", False)))):
    pattern = re.compile(service_host(workspaces))
    for host, want in cases:
        if bool(pattern.fullmatch(host)) != want:
            failures.append(f"with workspaces {workspaces} the service host pattern "
                            f"{'rejects' if want else 'accepts'} {host!r}")

# 8b. The cluster's ingress gateway is shared with every other application behind it, so
# nothing the chart renders may apply to it as a whole, in any render of this script.
# - No RequestAuthentication. It has no host scope: on the ingress gateway it makes Envoy
#   answer 401 to every Bearer token it cannot validate, on every host. In a live run that
#   broke another application's login and its API keys.
# - Every AuthorizationPolicy selects a workload, and every rule names hosts, none of them
#   by the domain's wildcard.
# - Its namespace gets nothing else: the chart CA reaches the ingress gateway as a ConfigMap
#   in the release namespace (check_ca above).
if re.search(r"^kind:\s*RequestAuthentication", templates, re.M):
    failures.append("a template renders a RequestAuthentication; the gateway validates tokens itself")
if "jwksUri" in ((yaml.safe_load(values) or {}).get("gateway") or {}).get("oidc", {}):
    failures.append("values.yaml still has gateway.oidc.jwksUri, which only fed the removed RequestAuthentication")
for path in sorted(work.glob("*.yaml")):
    rc = work / f"{path.stem}.rc"
    if rc.exists() and rc.read_text() != "0":
        continue
    for d in docs(path):
        where = f"{path.stem}: {d.get('kind')} {d['metadata'].get('name')}"
        if d.get("kind") == "RequestAuthentication":
            failures.append(f"{where}: a RequestAuthentication applies to every host of the workload it selects")
        if d["metadata"].get("namespace") == "istio-system" and d.get("kind") != "AuthorizationPolicy":
            failures.append(f"{where}: rendered into the ingress gateway's namespace, which gets only this "
                            "release's AuthorizationPolicies")
        if d.get("kind") != "AuthorizationPolicy":
            continue
        if not (d["spec"].get("selector") or {}).get("matchLabels"):
            failures.append(f"{where}: no workload selector")
        for rule in d["spec"].get("rules") or [{}]:
            entries = rule.get("to") or [{}]
            hosts = [h for t in entries for h in (t.get("operation") or {}).get("hosts") or []]
            # Every `to` entry needs hosts: the entries OR, so one without hosts would match
            # every host of the ingress gateway.
            if not hosts or any(not (t.get("operation") or {}).get("hosts") for t in entries) \
                    or any(h.startswith("*") for h in hosts):
                failures.append(f"{where}: a rule matches hosts {hosts}; every rule must name this release's "
                                "hosts, and a suffix wildcard covers other applications")

# 8c. The refusal names every server that is not HTTP on this ingress gateway, and no other.
if (work / "bad-8c-deny-tcp.err").exists():
    refusal = (work / "bad-8c-deny-tcp.err").read_text()
    for server, named in (("apps/db-gateway port 5432 (TCP)", True),
                          ("apps/passthrough port 443 (HTTPS, PASSTHROUGH)", True),
                          ("kyma-gateway", False), ("eastwest", False)):
        if (server in refusal) != named:
            failures.append(f"bad-8c-deny-tcp: the refusal {'does not name' if named else 'names'} {server}: "
                            + first_line(refusal))
for name in ("good-8c-deny-http", "good-8c-allow-tcp", "good-8c-deny-no-cidrs"):
    rendered(name)

# 9. The gateway's OCSF JSONL log: rendered into the gateway TOML as upstream's chart renders
# server.ocsfLog (its _toml.tpl at the pinned tag), with upstream's defaults; max_files only
# with daily rotation (the gateway refuses it otherwise); nothing without the value.
def gateway_toml(name):
    cm = next(d for d in docs(work / f"{name}.yaml") if d.get("kind") == "ConfigMap"
              and d["metadata"]["name"].endswith("-gateway-config"))
    return toml_tables(cm["data"]["gateway.toml"], name)

for name, want in (
        ("good-9-ocsf", {"path": "/tmp/gateway-ocsf.jsonl", "rotation": "daily", "max_files": 7,
                         "queue_capacity": 10000, "queue_max_bytes": 16777216}),
        ("good-9-ocsf-never", {"path": "/var/log/openshell/ocsf.jsonl", "rotation": "never",
                               "schema_version": "1.3", "queue_capacity": 500, "queue_max_bytes": 1048576})):
    if rendered(name) is None:
        continue
    got = gateway_toml(name).get("openshell.gateway.ocsf_log")
    if got != want:
        failures.append(f"{name}: [openshell.gateway.ocsf_log] is {got}, want {want}")
if "openshell.gateway.ocsf_log" in gateway_toml("render-shared-true"):
    failures.append("render-shared-true: the gateway TOML has an OCSF log without gateway.ocsfLog.enabled")
# 10. The gRPC rate limit lands in [openshell.gateway] under upstream's keys, and only when set.
if rendered("good-10-rate-limit") is not None:
    got = {k: v for k, v in gateway_toml("good-10-rate-limit").get("openshell.gateway", {}).items()
           if k.startswith("grpc_rate_limit")}
    if got != {"grpc_rate_limit_requests": 120, "grpc_rate_limit_window_seconds": 60}:
        failures.append(f"good-10-rate-limit: [openshell.gateway] rate limit is {got}, want 120 per 60 s")
if any(k.startswith("grpc_rate_limit") for k in gateway_toml("render-shared-true").get("openshell.gateway", {})):
    failures.append("render-shared-true: the gateway TOML has a gRPC rate limit without gateway.grpcRateLimit")
# 11. The credential storage key-encryption key, as upstream's chart renders it: the gateway
# TOML names the environment variable, the gateway container takes it from the Secret, and
# the chart generates that Secret (retained; the variable is a base64 32-byte key) unless
# one is named.
# Without it the gateway keeps its key in a file on the gateway-state emptyDir, so every
# pod restart makes the credentials it stored undecryptable.
KEK_ENV = "OPENSHELL_GATEWAY_CREDENTIAL_KEY_ENCRYPTION_KEY"
KEK_SECRET = "t-openshell-driver-kyma-credential-storage-key-encryption-key"

def kek_secrets(name):
    return [d for d in docs(work / f"{name}.yaml") if d.get("kind") == "Secret"
            and d["metadata"]["name"].endswith("-credential-storage-key-encryption-key")]

for name, secret_name, generated in (("render-shared-true", KEK_SECRET, True),
                                     ("good-11-kek-existing", "my-kek", False)):
    if name != "render-shared-true" and rendered(name) is None:
        continue
    storage = gateway_toml(name).get("openshell.gateway.credential_storage")
    if storage != {"key_encryption_key_env": KEK_ENV}:
        failures.append(f"{name}: [openshell.gateway.credential_storage] is {storage}, "
                        f"want key_encryption_key_env = {KEK_ENV}")
    gateway, _, _, _ = gateway_parts(name)
    want_env = {"name": KEK_ENV, "valueFrom": {"secretKeyRef": {"name": secret_name, "key": "key-encryption-key"}}}
    if want_env not in gateway.get("env", []):
        failures.append(f"{name}: the gateway container has no {KEK_ENV} from Secret {secret_name}: "
                        f"{gateway.get('env')}")
    secrets = kek_secrets(name)
    if not generated:
        if secrets:
            failures.append(f"{name}: an existingSecret is named, yet the chart renders its own KEK Secret")
        continue
    ok = len(secrets) == 1 and secrets[0]["metadata"]["name"] == KEK_SECRET and secrets[0].get("type") == "Opaque" \
        and (secrets[0]["metadata"].get("annotations") or {}).get("helm.sh/resource-policy") == "keep"
    try:
        # Secret data is base64 of what the variable holds, which the gateway decodes again.
        text = base64.b64decode(secrets[0]["data"]["key-encryption-key"], validate=True) if ok else b""
        key = base64.b64decode(text, validate=True)
    except (KeyError, ValueError):
        key = b""
    if not ok or len(key) != 32:
        failures.append(f"{name}: want one retained Opaque Secret {KEK_SECRET} whose key-encryption-key "
                        f"is a base64 32-byte key, got {[s['metadata'] for s in secrets]} (key {len(key)} bytes)")
if kek_secrets("rbac-shared-no-gateway"):
    failures.append("rbac-shared-no-gateway: a KEK Secret renders without the in-pod gateway")
# The extra volumes and mounts land on the pod and the gateway container, after the chart's own.
if rendered("good-9-ocsf-never") is not None:
    gateway, pod, _, _ = gateway_parts("good-9-ocsf-never")
    if {"name": "ocsf", "persistentVolumeClaim": {"claimName": "ocsf-log"}} not in pod["volumes"] \
            or {"name": "ocsf", "mountPath": "/var/log/openshell"} not in gateway["volumeMounts"]:
        failures.append("good-9-ocsf-never: gateway.extraVolumes/extraVolumeMounts did not reach the pod "
                        f"and the gateway container: {pod['volumes']} / {gateway['volumeMounts']}")
    driver = driver_container(docs(work / "good-9-ocsf-never.yaml"))
    if any(m.get("name") == "ocsf" for m in driver.get("volumeMounts", [])):
        failures.append("good-9-ocsf-never: the extra mount reached the driver container, not only the gateway")

# Upstream v0.1.11: the chart's gateway-tmp at /tmp unless an extra mount takes /tmp.
for name, own in (("good-9-ocsf", True), ("good-9-tmp-mount", False)):
    if rendered(name) is None:
        continue
    gateway, pod, _, _ = gateway_parts(name)
    tmp = [m["name"] for m in gateway["volumeMounts"] if m.get("mountPath") == "/tmp"]
    has_volume = any(v.get("name") == "gateway-tmp" for v in pod["volumes"])
    if tmp != (["gateway-tmp"] if own else ["scratch"]) or has_volume != own:
        failures.append(f"{name}: want /tmp on the gateway from {'gateway-tmp' if own else 'the extra mount only'}, "
                        f"got mounts {tmp}, gateway-tmp volume {has_volume}")

# 9. Cluster-scoped RBAC left to a cluster admin: no ClusterRole or ClusterRoleBinding of the
# driver, in any mode, and the namespaced Role and RoleBinding unchanged; names can be set.
def cluster_rbac(name):
    return sorted((d["kind"], d["metadata"]["name"]) for d in docs(work / f"{name}.yaml")
                  if d.get("kind") in ("ClusterRole", "ClusterRoleBinding")
                  and "helm.sh/hook" not in (d["metadata"].get("annotations") or {}))

def namespaced_rbac(name):
    return sorted((d["kind"], d["metadata"]["name"], json.dumps(d.get("rules") or d.get("roleRef"), sort_keys=True))
                  for d in docs(work / f"{name}.yaml") if d.get("kind") in ("Role", "RoleBinding")
                  and "helm.sh/hook" not in (d["metadata"].get("annotations") or {}))

for name, reference in (("good-9-no-cluster-rbac", "render-shared-false"),
                        ("good-9-no-cluster-rbac-managed", "render-managed-false")):
    if rendered(name) is None:
        continue
    if cluster_rbac(name):
        failures.append(f"{name}: rbac.clusterScoped.create=false, but the chart rendered {cluster_rbac(name)}")
    if namespaced_rbac(name) != namespaced_rbac(reference):
        failures.append(f"{name}: switching cluster RBAC off changed the namespaced Role/RoleBinding")
if not cluster_rbac("render-shared-true"):
    failures.append("render-shared-true: no ClusterRole/ClusterRoleBinding by default")
if rendered("good-9-cluster-rbac-names") is not None:
    documents = docs(work / "good-9-cluster-rbac-names.yaml")
    role = [d for d in documents if d.get("kind") == "ClusterRole" and d["metadata"]["name"] == "osh-driver"]
    binding = [d for d in documents if d.get("kind") == "ClusterRoleBinding"
               and d["metadata"]["name"] == "osh-driver-binding"]
    if len(role) != 1 or len(binding) != 1 or binding[0]["roleRef"]["name"] != "osh-driver":
        failures.append("good-9-cluster-rbac-names: rbac.clusterScoped.clusterRoleName/clusterRoleBindingName "
                        f"did not name the ClusterRole and its binding: {cluster_rbac('good-9-cluster-rbac-names')}")

# The provider hook under OIDC: it registers the gateway once with the client-credentials
# grant and then addresses it by name. --gateway-endpoint bypasses the registered gateway
# and its token, so it must not appear; the client secret reaches the CLI only through
# its environment, from the operator's Secret.
def hook_of(name):
    job = next(d for d in docs(work / f"{name}.yaml") if d.get("kind") == "Job"
               and d["metadata"]["name"].endswith("-inference-provider-hook"))
    container = job["spec"]["template"]["spec"]["containers"][0]
    return container.get("env", []), container["command"][-1]

if rendered("good-8-inference-oidc") is not None:
    env, script = hook_of("good-8-inference-oidc")
    literal = {e["name"]: e.get("value") for e in env}
    for key, want in (("OPENSHELL_NO_BROWSER", "1"), ("OIDC_ISSUER", "https://issuer.example"),
                      ("OIDC_CLIENT_ID", "osh-client"), ("OIDC_AUDIENCE", "osh-client")):
        if literal.get(key) != want:
            failures.append(f"good-8-inference-oidc: hook env {key}={literal.get(key)!r}, want {want!r}")
    secret = [e for e in env if e["name"] == "OPENSHELL_OIDC_CLIENT_SECRET"]
    ref = (secret[0].get("valueFrom") or {}).get("secretKeyRef") if len(secret) == 1 else None
    if len(secret) != 1 or "value" in secret[0] or ref != {"name": "oidc-client", "key": "client-secret"}:
        failures.append("good-8-inference-oidc: OPENSHELL_OIDC_CLIENT_SECRET must be exactly one secretKeyRef "
                        f"to gateway.oidc.clientCredentialsSecret with no literal value: {secret}")
    if re.search(r"\$\{?OPENSHELL_OIDC_CLIENT_SECRET\b", script):
        failures.append("good-8-inference-oidc: the hook script expands OPENSHELL_OIDC_CLIENT_SECRET; "
                        "the CLI must read it from its own environment")
    add = re.search(r'openshell gateway add "\$\{GATEWAY_URL\}" --name in-cluster(?:[^\n]*\\\n)*[^\n]*', script)
    if not add or any(f not in add.group(0) for f in
                      ('--oidc-issuer "${OIDC_ISSUER}"', '--oidc-client-id "${OIDC_CLIENT_ID}"',
                       '--oidc-audience "${OIDC_AUDIENCE}"')):
        failures.append("good-8-inference-oidc: the hook does not register the gateway with "
                        "`openshell gateway add ... --oidc-issuer --oidc-client-id --oidc-audience`")
    # `openshell gateway add` exits 0 after a failed client-credentials login and stores no
    # token (upstream openshell-cli commands/gateway.rs at the pinned tag); the hook must
    # notice right away, before the first call fails with an unrelated-looking error.
    token = 'oidc_token.json'
    if (token not in script or "client-credentials login" not in script
            or not (script.index("openshell gateway add") < script.index(token) < script.index("osh() {"))):
        failures.append("good-8-inference-oidc: the hook does not check, right after `openshell gateway add`, "
                        "that the client-credentials login stored a token (oidc_token.json)")
    if "--gateway-endpoint" in script or "openshell --gateway in-cluster" not in script:
        failures.append("good-8-inference-oidc: under OIDC the hook must address the registered gateway "
                        "(--gateway in-cluster), never --gateway-endpoint, which sends no token")
# The grant's client is gateway.oidc.clientCredentialsSecret.clientId when set, else the CLI's.
for name, want in (("good-8-inference-oidc", "osh-client"), ("good-8-inference-oidc-hook-client", "osh-hook"),
                   ("good-8-inference-oidc-only-hook-client", "osh-hook")):
    if name == "good-8-inference-oidc" and not succeeded(name):
        continue
    if name != "good-8-inference-oidc" and rendered(name) is None:
        continue
    got = {e["name"]: e.get("value") for e in hook_of(name)[0]}.get("OIDC_CLIENT_ID")
    if got != want:
        failures.append(f"{name}: the hook logs in as client {got!r}, want {want!r}")
# Against a gateway that serves TLS the hook dials https:// and trusts the chart CA: it
# mounts only ca.crt of the client TLS Secret (it presents no client certificate) and puts
# it where upstream's CLI reads a registered gateway's CA, once `gateway add` has registered
# the gateway. The health port stays plain HTTP. Without TLS none of it is rendered.
CA_DIR = 'ca_dir="${XDG_CONFIG_HOME:-${HOME}/.config}/openshell/gateways/in-cluster/mtls"'
CA_COPY = 'cp /pki/ca.crt "${ca_dir}/ca.crt"'
for name, tls in (("good-8-inference-oidc-tls", True), ("good-8-inference-oidc", False)):
    if rendered(name) is None:
        continue
    job = next(d for d in docs(work / f"{name}.yaml") if d.get("kind") == "Job"
               and d["metadata"]["name"].endswith("-inference-provider-hook"))
    pod = job["spec"]["template"]["spec"]
    env, script = hook_of(name)
    urls = {e["name"]: e.get("value") or "" for e in env}
    volume = [v for v in pod.get("volumes", []) if v.get("name") == "gateway-ca"]
    mount = [m for m in pod["containers"][0].get("volumeMounts", []) if m.get("name") == "gateway-ca"]
    if tls:
        ok = (urls.get("GATEWAY_URL", "").startswith("https://t-openshell-driver-kyma.")
              and volume == [{"name": "gateway-ca", "secret": {"secretName": "t-openshell-driver-kyma-client-tls",
                                                              "items": [{"key": "ca.crt", "path": "ca.crt"}]}}]
              and mount == [{"name": "gateway-ca", "mountPath": "/pki", "readOnly": True}]
              and CA_DIR in script and CA_COPY in script
              and script.index("openshell gateway add") < script.index(CA_COPY) < script.index("osh() {"))
    else:
        ok = (urls.get("GATEWAY_URL", "").startswith("http://t-openshell-driver-kyma.")
              and not volume and not mount and "/pki" not in script)
    if not ok or not urls.get("GATEWAY_HEALTH_URL", "").startswith("http://"):
        failures.append(f"{name}: with gateway TLS {'on' if tls else 'off'} the hook has GATEWAY_URL "
                        f"{urls.get('GATEWAY_URL')!r}, GATEWAY_HEALTH_URL {urls.get('GATEWAY_HEALTH_URL')!r}, "
                        f"CA volume {volume}, mount {mount}, CA copy in script: {CA_COPY in script}")
# Without OIDC nothing changes: no registration, no OIDC environment.
env, script = hook_of("rbac-inference")
if "gateway add" in script or '--gateway-endpoint "${GATEWAY_URL}"' not in script or any(
        e["name"].startswith(("OPENSHELL_OIDC", "OIDC_")) or e["name"] == "OPENSHELL_NO_BROWSER" for e in env):
    failures.append("rbac-inference: without OIDC the hook must dial --gateway-endpoint and carry no OIDC settings")

if failures:
    print("CHART_RENDER_FAIL:")
    for f in failures:
        print("  - " + f)
    sys.exit(1)
print("CHART_RENDER_OK")
PY

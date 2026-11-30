{{/*
The gateway TOML as a dict, rendered by openshell-driver-kyma.gatewayToml
(_toml.tpl), as upstream's chart renders its gatewayConfig. Keys are dotted TOML
table names, values the tables' keys. Returns JSON; gateway-config.yaml checks the
values first.

The dict starts from gatewayConfig (upstream's passthrough), its nested maps
normalised to dotted tables, so that a user table and the chart's table of the
same name render once. Chart values then fill only the keys the user left out
(tomlDefault), or set keys the chart owns (tomlOwned). The tables and keys the
chart owns through flags or the driver's environment are refused outright: the
gateway would silently override them, or the driver would never see them.
*/}}

{{/* tomlTableGuard (dict "config" $c "table" "openshell.gateway"): refuses a table the
chart writes that gatewayConfig set to something other than a map, directly or as a
key of its parent table. */}}
{{- define "openshell-driver-kyma.tomlTableGuard" -}}
{{- $parts := splitList "." .table -}}
{{- $parent := get .config (initial $parts | join ".") -}}
{{- $values := list -}}
{{- if hasKey .config .table -}}
{{- $values = append $values (get .config .table) -}}
{{- end -}}
{{- if and (gt (len $parts) 1) (kindIs "map" $parent) (hasKey $parent (last $parts)) -}}
{{- $values = append $values (get $parent (last $parts)) -}}
{{- end -}}
{{- range $value := $values -}}
{{- if not (or (kindIs "map" $value) (kindIs "invalid" $value)) -}}
{{- fail (printf "gatewayConfig %s must be a table (a map of keys), got the %s %q" $.table (kindOf $value) (toString $value)) -}}
{{- end -}}
{{- end -}}
{{- end -}}

{{/* tomlDefault (dict "config" $c "table" "openshell.gateway" "key" "name" "value" $v):
set table.key to value only when gatewayConfig left it out. */}}
{{- define "openshell-driver-kyma.tomlDefault" -}}
{{- include "openshell-driver-kyma.tomlTableGuard" . -}}
{{- $table := get .config .table | default dict -}}
{{- if not (hasKey $table .key) -}}
{{- $_ := set $table .key .value -}}
{{- end -}}
{{- $_ := set .config .table $table -}}
{{- end -}}

{{/* tomlOwned (dict "config" $c "table" "openshell.gateway" "key" "name" "value" $v
"valuePath" "gateway.x"): set table.key to value; gatewayConfig may repeat the
same value but not set another. valuePath names the chart value to use instead. */}}
{{- define "openshell-driver-kyma.tomlOwned" -}}
{{- include "openshell-driver-kyma.tomlTableGuard" . -}}
{{- $table := get .config .table | default dict -}}
{{- if and (hasKey $table .key) (ne (toJson (get $table .key)) (toJson .value)) -}}
{{- fail (printf "gatewayConfig must not set %s.%s; it is chart-owned (use %s instead)" .table .key .valuePath) -}}
{{- end -}}
{{- $_ := set $table .key .value -}}
{{- $_ := set .config .table $table -}}
{{- end -}}

{{/* tomlFlatten (dict "out" $out "user" $gatewayConfig "name" $tableName "table" $map):
write the table and every nested map in it to $out as dotted tables. A nested map
whose dotted name gatewayConfig also defines fails with upstream's message (its
_toml.tpl renders such a map inline, so it checks the same conflict before
serializing). A key containing a dot stays an inline table: as a table name it
would split into the wrong path. */}}
{{- define "openshell-driver-kyma.tomlFlatten" -}}
{{- $fields := dict -}}
{{- $hasNested := false -}}
{{- range $key, $value := .table -}}
{{- if and (kindIs "map" $value) (not (contains "." $key)) -}}
{{- $nested := printf "%s.%s" $.name $key -}}
{{- if hasKey $.user $nested -}}
{{- fail (printf "gatewayConfig defines %q both as a nested map and a dotted top-level table; use only the dotted top-level key" $nested) -}}
{{- end -}}
{{- $hasNested = true -}}
{{- include "openshell-driver-kyma.tomlFlatten" (dict "out" $.out "user" $.user "name" $nested "table" $value) -}}
{{- else -}}
{{- $_ := set $fields $key $value -}}
{{- end -}}
{{- end -}}
{{- if or $fields (not $hasNested) -}}
{{- $_ := set .out .name $fields -}}
{{- end -}}
{{- end -}}

{{- define "openshell-driver-kyma.gatewayConfigDict" -}}
{{- $user := .Values.gatewayConfig | default dict | deepCopy -}}
{{- $config := dict -}}
{{- range $name, $table := $user -}}
{{- if kindIs "map" $table -}}
{{- include "openshell-driver-kyma.tomlFlatten" (dict "out" $config "user" $user "name" $name "table" $table) -}}
{{- else -}}
{{- /* Arrays of tables, and anything else _toml.tpl refuses with its own message. */ -}}
{{- $_ := set $config $name $table -}}
{{- end -}}
{{- end -}}
{{- /* Chart-owned tables: the driver's socket and admission policy (the driver must
acknowledge the same policy), upstream's own driver (this chart's driver reads its
environment, so a table would do nothing), and the TLS paths the gateway takes as flags. */ -}}
{{- $ownedTables := dict
    "openshell.drivers.kyma" "it is chart-owned (use driver.socket, driver.allowDriverConfig and driver.resourceAdmission instead)"
    "openshell.drivers.kubernetes" "this chart's driver is configured by environment (driver.* values)"
    "openshell.gateway.tls" "it is chart-owned (use gateway.tls.* instead)"
    "openshell.gateway.spiffe_broker" "upstream's chart allows it only with supervisor_topology=gateway (a shared supervisor pool), which this chart does not run; use driver.providerSpiffeWorkloadApiSocket for per-sandbox SPIFFE identity"
    "openshell.supervisor.network" "upstream's gateway refuses additional_ca_bundle for a remote compute driver, and this chart's driver is one" -}}
{{- range $name := keys $config | sortAlpha -}}
{{- range $owned := keys $ownedTables | sortAlpha -}}
{{- if or (eq $name $owned) (hasPrefix (printf "%s." $owned) $name) -}}
{{- fail (printf "gatewayConfig must not set %s; %s" $owned (get $ownedTables $owned)) -}}
{{- end -}}
{{- end -}}
{{- end -}}
{{- /* Chart-owned keys the gateway takes as flags (a flag wins over the TOML, so the
key would silently do nothing). database_url is refused by _toml.tpl in every table. */ -}}
{{- $ownedKeys := dict
    "openshell.gateway" (dict
      "bind_address" "gateway.listenAddress and gateway.grpcPort"
      "health_bind_address" "gateway.listenAddress and gateway.healthPort"
      "metrics_bind_address" "gateway.listenAddress and gateway.metricsPort"
      "compute_driver" "driver.* values"
      "server_sans" "gateway.sandboxJwt.serverDnsNames")
    "openshell.gateway.oidc" (dict
      "issuer" "gateway.oidc.issuer"
      "audience" "gateway.oidc.audience"
      "roles_claim" "gateway.oidc.rolesClaim"
      "admin_role" "gateway.oidc.adminRole"
      "user_role" "gateway.oidc.userRole"
      "jwks_ttl_secs" "gateway.oidc.jwksTtl"
      "scopes_claim" "gateway.oidc.scopesClaim"
      "jwks_allowed_origins" "gateway.oidc.jwksAllowedOrigins"
      "dangerously_allow_insecure_http" "gateway.oidc.dangerouslyAllowInsecureHttp"
      "ca_bundle" "gateway.oidc.caConfigMapName") -}}
{{- range $tableName := keys $ownedKeys | sortAlpha -}}
{{- $table := get $config $tableName -}}
{{- if kindIs "map" $table -}}
{{- $owned := get $ownedKeys $tableName -}}
{{- range $key := keys $owned | sortAlpha -}}
{{- if hasKey $table $key -}}
{{- fail (printf "gatewayConfig must not set %s.%s; it is chart-owned (use %s instead)" $tableName $key (get $owned $key)) -}}
{{- end -}}
{{- end -}}
{{- end -}}
{{- end -}}
{{- include "openshell-driver-kyma.tomlDefault" (dict "config" $config "table" "openshell" "key" "version" "value" 2) -}}
{{- include "openshell-driver-kyma.tomlDefault" (dict "config" $config "table" "openshell.gateway" "key" "log_level" "value" .Values.driver.logLevel) -}}
{{- include "openshell-driver-kyma.tomlDefault" (dict "config" $config "table" "openshell.gateway" "key" "name" "value" (include "openshell-driver-kyma.gatewayName" .)) -}}
{{- include "openshell-driver-kyma.tomlDefault" (dict "config" $config "table" "openshell.gateway" "key" "policy_validation_failure_mode" "value" .Values.gateway.policyValidationFailureMode) -}}
{{- include "openshell-driver-kyma.tomlDefault" (dict "config" $config "table" "openshell.gateway" "key" "enable_loopback_service_http" "value" .Values.gateway.enableLoopbackServiceHttp) -}}
{{- /* Gateway-mediated sandbox service URLs (enable_gateway_service_routing). The
gateway defaults it on; upstream v0.1.10's chart turns it off for Kubernetes unless
asked. Here "" follows gatewayIngress.serviceHosts, the chart's way of publishing
those URLs, so an install that publishes them keeps them; true or false decides. */ -}}
{{- $published := include "openshell-driver-kyma.serviceHostsEnabled" . -}}
{{- $routing := .Values.gateway.enableGatewayServiceRouting -}}
{{- if or (kindIs "invalid" $routing) (eq (toString $routing) "") -}}
{{- $routing = eq $published "true" -}}
{{- else if not (kindIs "bool" $routing) -}}
{{- fail (printf "gateway.enableGatewayServiceRouting must be empty, true or false, got the %s %q." (kindOf $routing) (toString $routing)) -}}
{{- end -}}
{{- include "openshell-driver-kyma.tomlDefault" (dict "config" $config "table" "openshell.gateway" "key" "enable_gateway_service_routing" "value" $routing) -}}
{{- if and $published (eq (toString (get (get $config "openshell.gateway") "enable_gateway_service_routing")) "false") -}}
{{- fail "gatewayIngress.serviceHosts.enabled publishes `openshell service expose` URLs, which need gateway service routing; do not set gateway.enableGatewayServiceRouting (or gatewayConfig's openshell.gateway enable_gateway_service_routing) to false." -}}
{{- end -}}
{{- with .Values.gateway.serviceHostnameFormat -}}
{{- include "openshell-driver-kyma.tomlDefault" (dict "config" $config "table" "openshell.gateway" "key" "service_hostname_format" "value" .) -}}
{{- end -}}
{{- include "openshell-driver-kyma.tomlDefault" (dict "config" $config "table" "openshell.gateway" "key" "enable_websocket_tunnel" "value" .Values.gateway.enableWebsocketTunnel) -}}
{{- $rateRequests := int (.Values.gateway.grpcRateLimit.requests | default 0) -}}
{{- $rateWindow := int (.Values.gateway.grpcRateLimit.windowSeconds | default 0) -}}
{{- if gt $rateRequests 0 -}}
{{- include "openshell-driver-kyma.tomlDefault" (dict "config" $config "table" "openshell.gateway" "key" "grpc_rate_limit_requests" "value" $rateRequests) -}}
{{- include "openshell-driver-kyma.tomlDefault" (dict "config" $config "table" "openshell.gateway" "key" "grpc_rate_limit_window_seconds" "value" $rateWindow) -}}
{{- end -}}
{{- /* Who may call as a user. Computed (gateway.auth.allowUnauthenticatedUsers
null): true only when nothing authenticates callers, that is with neither an OIDC
issuer nor an effective client CA (TLS on and gateway.tls.clientCa.enabled, which
is when the chart passes --tls-client-ca). Without it every gRPC request would be rejected with
Unauthenticated/missing-authorization-header, `openshell sandbox create` from the
CLI included. With a client CA and no issuer the gateway enables mTLS user
authentication itself (upstream v0.1.4), so false makes it require the certificate.
This setting covers user calls only; supervisor->gateway calls authenticate
separately, via the driver's AuthenticateSandbox and (when enabled) the
sandbox-JWT issuer. */ -}}
{{- include "openshell-driver-kyma.tomlTableGuard" (dict "config" $config "table" "openshell.gateway.auth") -}}
{{- $fromConfig := hasKey (get $config "openshell.gateway.auth" | default dict) "allow_unauthenticated_users" -}}
{{- $authValues := .Values.gateway.auth | default dict -}}
{{- if not (kindIs "map" $authValues) -}}
{{- fail (printf "gateway.auth must be a map (e.g. {allowUnauthenticatedUsers: null}), got the %s %q." (kindOf $authValues) (toString $authValues)) -}}
{{- end -}}
{{- $allowUnauth := index $authValues "allowUnauthenticatedUsers" -}}
{{- if kindIs "invalid" $allowUnauth -}}
{{- $allowUnauth = and (not .Values.gateway.oidc.issuer) (not (and .Values.gateway.tls.enabled .Values.gateway.tls.clientCa.enabled)) -}}
{{- else if not (kindIs "bool" $allowUnauth) -}}
{{- fail (printf "gateway.auth.allowUnauthenticatedUsers must be a boolean (true or false) or null, got the %s %q." (kindOf $allowUnauth) (toString $allowUnauth)) -}}
{{- end -}}
{{- include "openshell-driver-kyma.tomlDefault" (dict "config" $config "table" "openshell.gateway.auth" "key" "allow_unauthenticated_users" "value" $allowUnauth) -}}
{{- include "openshell-driver-kyma.mtlsAuthGuard" (dict "config" $config "root" . "fromConfig" $fromConfig) -}}
{{- include "openshell-driver-kyma.publishAuthGuard" (dict "config" $config "root" .) -}}
{{- /* Provider credentials: an external credential driver
(gateway.credentialDrivers, or gatewayConfig's credential_drivers) owns its storage,
so, as upstream's chart, no credential_storage table then: its KEK variable is not
set in that mode. Otherwise the key-encryption key, from the Secret the gateway
container takes this variable from (gateway.credentialStorage). */ -}}
{{- $credentialDriver := include "openshell-driver-kyma.credentialDriver" . -}}
{{- if $credentialDriver -}}
{{- include "openshell-driver-kyma.tomlDefault" (dict "config" $config "table" "openshell.gateway" "key" "credential_drivers" "value" (list $credentialDriver)) -}}
{{- $_ := unset $config "openshell.gateway.credential_storage" -}}
{{- if eq $credentialDriver "kubernetes-secrets" -}}
{{- include "openshell-driver-kyma.tomlDefault" (dict "config" $config "table" "openshell.credential_drivers.kubernetes-secrets" "key" "namespace" "value" (include "openshell-driver-kyma.credentialSecretsNamespace" .)) -}}
{{- else if eq $credentialDriver "vault" -}}
{{- /* As upstream: the values fill keys gatewayConfig left out, only while
gateway.credentialDrivers.vault.enabled; the CA path is chart-owned, derived from
caConfigMapName whenever Vault is selected. */ -}}
{{- $vault := .Values.gateway.credentialDrivers.vault -}}
{{- if $vault.enabled -}}
{{- range $key, $value := dict "address" $vault.address "auth_method" $vault.authMethod "role" $vault.role -}}
{{- include "openshell-driver-kyma.tomlDefault" (dict "config" $config "table" "openshell.credential_drivers.vault" "key" $key "value" $value) -}}
{{- end -}}
{{- range $key, $value := dict "mount" $vault.mount "kv_version" $vault.kvVersion "kubernetes_auth_mount" $vault.kubernetesAuthMount
    "service_account_token_path" $vault.serviceAccountTokenPath "token_path" $vault.tokenPath -}}
{{- if $value -}}
{{- include "openshell-driver-kyma.tomlDefault" (dict "config" $config "table" "openshell.credential_drivers.vault" "key" $key "value" $value) -}}
{{- end -}}
{{- end -}}
{{- if $vault.timeoutSecs -}}
{{- include "openshell-driver-kyma.tomlDefault" (dict "config" $config "table" "openshell.credential_drivers.vault" "key" "timeout_secs" "value" (int $vault.timeoutSecs)) -}}
{{- end -}}
{{- end -}}
{{- if include "openshell-driver-kyma.vaultCaConfigMapName" . -}}
{{- $vaultTable := get $config "openshell.credential_drivers.vault" | default dict -}}
{{- $_ := set $vaultTable "ca_bundle" "/etc/openshell-tls/vault-ca/ca.crt" -}}
{{- $_ := set $config "openshell.credential_drivers.vault" $vaultTable -}}
{{- end -}}
{{- end -}}
{{- else -}}
{{- include "openshell-driver-kyma.tomlDefault" (dict "config" $config "table" "openshell.gateway.credential_storage" "key" "key_encryption_key_env" "value" "OPENSHELL_GATEWAY_CREDENTIAL_KEY_ENCRYPTION_KEY") -}}
{{- end -}}
{{- /* Only when sandboxJwt is enabled: paths to the signing material (mounted
from the JWT Secret) so the gateway can mint per-sandbox JWTs in IssueSandboxToken. */ -}}
{{- if .Values.gateway.sandboxJwt.enabled -}}
{{- range $key, $value := dict
    "signing_key_path" "/etc/openshell-jwt/signing.pem"
    "public_key_path" "/etc/openshell-jwt/public.pem"
    "kid_path" "/etc/openshell-jwt/kid"
    "gateway_id" (include "openshell-driver-kyma.gatewayId" .)
    "ttl_secs" .Values.gateway.sandboxJwt.ttlSecs -}}
{{- include "openshell-driver-kyma.tomlDefault" (dict "config" $config "table" "openshell.gateway.gateway_jwt" "key" $key "value" $value) -}}
{{- end -}}
{{- end -}}
{{- /* gateway.otlp: the gateway's OTLP trace export; no table without an endpoint. */ -}}
{{- with .Values.gateway.otlp.endpoint -}}
{{- include "openshell-driver-kyma.tomlDefault" (dict "config" $config "table" "openshell.gateway.otlp" "key" "endpoint" "value" .) -}}
{{- with $.Values.gateway.otlp.serviceName -}}
{{- include "openshell-driver-kyma.tomlDefault" (dict "config" $config "table" "openshell.gateway.otlp" "key" "service_name" "value" .) -}}
{{- end -}}
{{- end -}}
{{- /* gateway.ocsfLog: the gateway's OCSF audit events as JSONL. */ -}}
{{- $ocsf := .Values.gateway.ocsfLog -}}
{{- if $ocsf.enabled -}}
{{- range $key, $value := dict "path" $ocsf.path "rotation" $ocsf.rotation
    "queue_capacity" (int $ocsf.queueCapacity) "queue_max_bytes" (int $ocsf.queueMaxBytes) -}}
{{- include "openshell-driver-kyma.tomlDefault" (dict "config" $config "table" "openshell.gateway.ocsf_log" "key" $key "value" $value) -}}
{{- end -}}
{{- if eq (get (get $config "openshell.gateway.ocsf_log") "rotation") "daily" -}}
{{- include "openshell-driver-kyma.tomlDefault" (dict "config" $config "table" "openshell.gateway.ocsf_log" "key" "max_files" "value" (int $ocsf.maxFiles)) -}}
{{- end -}}
{{- with toString $ocsf.schemaVersion -}}
{{- include "openshell-driver-kyma.tomlDefault" (dict "config" $config "table" "openshell.gateway.ocsf_log" "key" "schema_version" "value" .) -}}
{{- end -}}
{{- end -}}
{{- /* gateway.metrics.tls: as upstream v0.1.8's _toml.tpl, the paths are where the
deployment mounts the Secrets, set whenever metrics TLS is on (over any
gatewayConfig value), and the table is dropped while it is off. gateway-config.yaml
checks the values first. */ -}}
{{- $metricsTls := dig "metrics" "tls" dict .Values.gateway -}}
{{- if $metricsTls.enabled -}}
{{- include "openshell-driver-kyma.tomlTableGuard" (dict "config" $config "table" "openshell.gateway.metrics_tls") -}}
{{- $metricsTlsConfig := get $config "openshell.gateway.metrics_tls" | default dict -}}
{{- $_ := set $metricsTlsConfig "cert_path" "/etc/openshell-metrics/server/tls.crt" -}}
{{- $_ := set $metricsTlsConfig "key_path" "/etc/openshell-metrics/server/tls.key" -}}
{{- if $metricsTls.clientCaSecretName -}}
{{- $_ := set $metricsTlsConfig "client_ca_path" "/etc/openshell-metrics/client-ca/ca.crt" -}}
{{- else -}}
{{- $_ := unset $metricsTlsConfig "client_ca_path" -}}
{{- end -}}
{{- $_ := set $metricsTlsConfig "require_client_auth" $metricsTls.requireClientCert -}}
{{- $_ := set $config "openshell.gateway.metrics_tls" $metricsTlsConfig -}}
{{- else -}}
{{- $_ := unset $config "openshell.gateway.metrics_tls" -}}
{{- end -}}
{{- /* Schema-v2 access path for an external compute driver reached over
--compute-driver-socket. The gateway also derives its resource-admission
policy from this table and requires the driver to acknowledge the same
policy, so both sides render from one value; the driver receives its
side as OPENSHELL_DRIVER_ADMISSION_CONFIG_JSON.
The admission policy and the driver's admission JSON render from one helper
(openshell-driver-kyma.admissionPolicy), so the two sides cannot disagree.
allow_driver_config comes from driver.allowDriverConfig, false by default as in
upstream's chart; resource_admission from driver.resourceAdmission, as upstream
renders it for its own driver. required_labels is a table of its own, so that
check-chart-render.sh's line reader can read it. */ -}}
{{- $policy := include "openshell-driver-kyma.admissionPolicy" . | fromJson -}}
{{- $_ := set $config "openshell.drivers.kyma" (dict "socket_path" .Values.driver.socket "allow_driver_config" $policy.allow_driver_config) -}}
{{- $_ := set $config "openshell.drivers.kyma.resource_admission" (dict "enabled" $policy.resource_admission.enabled) -}}
{{- if hasKey $policy.resource_admission "required_labels" -}}
{{- $_ := set $config "openshell.drivers.kyma.resource_admission.required_labels" $policy.resource_admission.required_labels -}}
{{- end -}}
{{- $config | toJson -}}
{{- end -}}
